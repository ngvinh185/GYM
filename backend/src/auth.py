"""Đăng nhập, đăng ký và xác thực mỗi request.

Token là JWT HS256 ký bằng JWT secret của project Supabase, claims
{sub: users.id, role: "authenticated", aud: "authenticated", iat, exp}. Cùng một token dùng cho
backend này và cho PostgREST/Realtime của Supabase, nên RLS thấy auth.uid() = users.id.
Vai trò app (admin/coach/user) không nằm trong token: luôn tra từ bảng users.
"""

import logging
import os
from contextlib import closing
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import Annotated, Literal
from urllib.parse import quote

import bcrypt
import jwt  # pip install pyjwt
import psycopg2
import psycopg2.extras
from fastapi import APIRouter, Header, HTTPException
from pydantic import BaseModel, Field, StringConstraints

from student_assitant.config import DB_CONFIG  # import này nạp file .env

# Legacy JWT secret của Supabase (Dashboard > Project Settings > JWT Keys). Thiếu thì không khởi động.
JWT_SECRET = os.environ["SUPABASE_JWT_SECRET"]
JWT_ALGORITHM = "HS256"
JWT_AUDIENCE = "authenticated"
SESSION_HOURS = 12  # khớp SESSION_DURATION_MS của auth.js

# Hash giả để so sánh khi email không tồn tại (tránh lộ email nào có tài khoản qua thời gian phản hồi)
_DUMMY_HASH = bcrypt.hashpw(b"dummy-password", bcrypt.gensalt())

USER_COLUMNS = (
    "id, email, full_name, phone, avatar_url, date_of_birth, gender, address, role, "
    "is_active, bio, specialization, years_of_experience, certification, "
    "requested_role, created_at, updated_at"
)

router = APIRouter()


def issue_session(user: dict) -> dict:
    """Phiên đăng nhập trả cho trình duyệt: JWT dùng được cho cả backend lẫn Supabase."""
    now = datetime.now(timezone.utc)
    exp = now + timedelta(hours=SESSION_HOURS)
    token = jwt.encode(
        {"sub": str(user["id"]), "role": "authenticated", "aud": JWT_AUDIENCE, "iat": now, "exp": exp},
        JWT_SECRET,
        algorithm=JWT_ALGORITHM,
    )
    return {
        "token": token,
        "issued_at": int(now.timestamp() * 1000),
        "expires_at": int(exp.timestamp() * 1000),
        "user": user,
    }


# ---------- Đăng nhập ----------
class LoginRequest(BaseModel):
    email: str = Field(min_length=3, max_length=254)
    password: str = Field(min_length=1, max_length=128)


@router.post("/auth/login")
def login(req: LoginRequest):
    email = req.email.strip().lower()
    try:
        with closing(psycopg2.connect(**DB_CONFIG)) as conn:
            with conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor) as cur:
                cur.execute(
                    f"SELECT {USER_COLUMNS}, password_hash FROM users WHERE email = %s LIMIT 1",
                    (email,),
                )
                row = cur.fetchone()
    except Exception:
        logging.exception("Lỗi DB khi đăng nhập")
        raise HTTPException(status_code=500, detail="Lỗi hệ thống")

    stored = (row["password_hash"] if row else None) or ""
    hash_bytes = stored.encode() if stored.startswith("$2") else _DUMMY_HASH
    try:
        ok = bcrypt.checkpw(req.password.encode()[:72], hash_bytes)
    except ValueError:
        ok = False

    if not row or not ok:
        raise HTTPException(status_code=401, detail="Email hoặc mật khẩu không đúng!")
    if not row["is_active"]:
        raise HTTPException(status_code=403, detail="Tài khoản đã bị vô hiệu hóa.")

    row.pop("password_hash", None)
    return issue_session(row)


# ---------- Đăng ký ----------
class SignupRequest(BaseModel):
    email: str = Field(max_length=254, pattern=r"^\s*[^@\s]+@[^@\s]+\.[^@\s]+\s*$")
    password: str = Field(min_length=6, max_length=72)
    full_name: str = Field(min_length=1, max_length=100)
    phone: str | None = Field(default=None, max_length=20)
    role: Literal["user", "coach"] = "user"  # vai trò xin cấp; coach chờ admin duyệt
    # Hồ sơ xin làm HLV (bắt buộc chuyên môn + kinh nghiệm khi role = coach); hội viên bỏ qua
    specialization: Annotated[str, StringConstraints(strip_whitespace=True, max_length=100)] | None = None
    years_of_experience: int | None = Field(default=None, ge=0, le=70)
    certification: Annotated[str, StringConstraints(strip_whitespace=True, max_length=200)] | None = None


@router.post("/auth/signup", status_code=201)
def signup(req: SignupRequest):
    email = req.email.strip().lower()
    full_name = req.full_name.strip()
    if not full_name:
        raise HTTPException(status_code=422, detail="Họ tên không được để trống")
    is_coach = req.role == "coach"
    if is_coach and (not req.specialization or req.years_of_experience is None):
        raise HTTPException(status_code=422, detail="Đăng ký làm PT cần nhập chuyên môn và số năm kinh nghiệm")

    password_hash = bcrypt.hashpw(req.password.encode()[:72], bcrypt.gensalt()).decode()
    avatar_url = (
        f"https://ui-avatars.com/api/?name={quote(full_name)}&background=1b232b&color=c6f052&size=200"
    )
    try:
        with closing(psycopg2.connect(**DB_CONFIG)) as conn:
            with conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor) as cur:
                # role luôn là 'user' (mặc định của cột); xin làm coach là một đơn chờ admin duyệt
                cur.execute(
                    f"""INSERT INTO users (email, password_hash, full_name, phone, avatar_url)
                        VALUES (%s, %s, %s, %s, %s)
                        ON CONFLICT (email) DO NOTHING
                        RETURNING {USER_COLUMNS}""",
                    (email, password_hash, full_name, (req.phone or "").strip() or None, avatar_url),
                )
                row = cur.fetchone()
                application_id = None
                if row is not None and is_coach:
                    # Cùng transaction với tài khoản; CV do trình duyệt tải lên sau bằng phiên vừa nhận
                    cur.execute(
                        """INSERT INTO coach_applications (user_id, specialization, years_of_experience, certification)
                           VALUES (%s, %s, %s, %s) RETURNING id""",
                        (row["id"], req.specialization, req.years_of_experience, req.certification or None),
                    )
                    application_id = str(cur.fetchone()["id"])
            conn.commit()
    except Exception:
        logging.exception("Lỗi DB khi đăng ký")
        raise HTTPException(status_code=500, detail="Lỗi hệ thống")

    if row is None:
        raise HTTPException(status_code=409, detail="Email đã được sử dụng!")
    return {**issue_session(row), "coach_application_id": application_id}


# ---------- Xác thực mỗi request ----------
@dataclass
class CurrentUser:
    user_id: str
    role: str  # "USER" | "ADMIN" | "COACH"


def get_role_from_db(user_id: str) -> str | None:
    """Tra role thật của user_id trong bảng users (chỉ tài khoản đang active).
    Trả None nếu không tồn tại, bị vô hiệu hóa, hoặc lỗi kết nối.
    Mở connection riêng mỗi lần gọi (không dùng chung với sql_tools.py vì
    cursor đó chạy trong thread khác qua ThreadPoolExecutor)."""
    try:
        with closing(psycopg2.connect(**DB_CONFIG)) as conn:
            with conn.cursor() as cur:
                cur.execute(
                    "SELECT role FROM users WHERE id = %s AND is_active = true",
                    (user_id,),
                )
                row = cur.fetchone()
                return row[0] if row else None
    except Exception:
        logging.exception("Lỗi khi tra role cho user_id=%s", user_id)
        return None


def get_current_user(authorization: str | None = Header(default=None)) -> CurrentUser:
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Thiếu token")

    token = authorization.removeprefix("Bearer ").strip()
    try:
        payload = jwt.decode(
            token,
            JWT_SECRET,
            algorithms=[JWT_ALGORITHM],
            audience=JWT_AUDIENCE,  # loại anon key / service key (không có aud) và token kiểu cũ
            options={"require": ["exp", "sub", "aud"]},
        )
    except jwt.ExpiredSignatureError:
        raise HTTPException(status_code=401, detail="Token đã hết hạn")
    except jwt.InvalidTokenError:
        raise HTTPException(status_code=401, detail="Token không hợp lệ")

    user_id = str(payload["sub"])
    role = get_role_from_db(user_id)  # role luôn tra từ DB, không nằm trong token
    if role is None:
        raise HTTPException(status_code=401, detail="User không tồn tại hoặc đã bị vô hiệu hóa")

    return CurrentUser(user_id=user_id, role=role.upper())
