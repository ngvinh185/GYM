import uuid
from datetime import datetime, timedelta, timezone

import bcrypt
import jwt
import pytest
from fastapi import Depends, FastAPI
from fastapi.testclient import TestClient

import auth

SECRET = auth.JWT_SECRET
USER_ID = str(uuid.uuid4())


class FakeCursor:
    def __init__(self, row):
        self.row, self.calls = row, []

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False

    def execute(self, sql, params=None):
        self.calls.append((sql, params))

    def fetchone(self):
        return self.row


class FakeConn:
    def __init__(self, cursor):
        self.cursor_obj, self.committed = cursor, False

    def cursor(self, **_):
        return self.cursor_obj

    def commit(self):
        self.committed = True

    def close(self):
        pass


@pytest.fixture
def db(monkeypatch):
    """Thay psycopg2.connect: trả về dòng `db.row`, ghi lại mọi câu lệnh. Không chạm DB thật."""
    state = FakeCursor(row=None)
    monkeypatch.setattr(auth.psycopg2, "connect", lambda **_: FakeConn(state))
    return state


@pytest.fixture
def client(monkeypatch):
    app = FastAPI()
    app.include_router(auth.router)

    @app.get("/me")
    def me(user: auth.CurrentUser = Depends(auth.get_current_user)):
        return {"user_id": user.user_id, "role": user.role}

    monkeypatch.setattr(auth, "get_role_from_db", lambda uid: "coach" if uid == USER_ID else None)
    return TestClient(app)


def user_row(**extra):
    return {"id": USER_ID, "email": "a@b.vn", "full_name": "A", "role": "user", "is_active": True, **extra}


def signup(client, **body):
    payload = {"email": "New@Mail.VN ", "password": "secret1", "full_name": " Nguyễn Văn A ", **body}
    return client.post("/auth/signup", json=payload)


def test_token_has_exact_supabase_claims(client, db):
    db.row = user_row()
    res = signup(client)
    assert res.status_code == 201
    body = res.json()
    claims = jwt.decode(body["token"], SECRET, algorithms=["HS256"], audience="authenticated")
    assert set(claims) == {"sub", "role", "aud", "iat", "exp"}
    assert (claims["sub"], claims["role"], claims["aud"]) == (USER_ID, "authenticated", "authenticated")
    assert claims["exp"] - claims["iat"] == auth.SESSION_HOURS * 3600
    assert body["expires_at"] - body["issued_at"] == auth.SESSION_HOURS * 3600 * 1000
    assert body["user"]["id"] == USER_ID


def test_issued_token_authenticates_and_role_comes_from_db(client, db):
    db.row = user_row()
    token = signup(client).json()["token"]
    res = client.get("/me", headers={"Authorization": f"Bearer {token}"})
    assert res.json() == {"user_id": USER_ID, "role": "COACH"}


def make_token(secret=SECRET, **claims):
    now = datetime.now(timezone.utc)
    base = {"sub": USER_ID, "role": "authenticated", "aud": "authenticated", "iat": now,
            "exp": now + timedelta(hours=1)}
    return jwt.encode({**base, **claims}, secret, algorithm="HS256")


@pytest.mark.parametrize(
    "token",
    [
        make_token(secret="another-secret-0123456789abcdef0123456789"),  # ký bằng secret khác
        jwt.encode({"sub": USER_ID, "exp": datetime.now(timezone.utc) + timedelta(hours=1)},
                   SECRET, algorithm="HS256"),  # token kiểu cũ: không có aud
        make_token(aud="anon"),
        make_token(exp=datetime.now(timezone.utc) - timedelta(seconds=1)),
    ],
    ids=["other-secret", "no-aud", "wrong-aud", "expired"],
)
def test_get_current_user_rejects_bad_tokens(client, token):
    res = client.get("/me", headers={"Authorization": f"Bearer {token}"})
    assert res.status_code == 401


def test_get_current_user_rejects_inactive_or_unknown_user(client):
    res = client.get("/me", headers={"Authorization": f"Bearer {make_token(sub=str(uuid.uuid4()))}"})
    assert res.status_code == 401


@pytest.mark.parametrize(
    "body",
    [
        {"email": "khong-phai-email"},
        {"password": "12345"},
        {"full_name": "   "},
        {"role": "admin"},
        {"phone": "0" * 21},
    ],
    ids=["email", "short-password", "blank-name", "role-admin", "long-phone"],
)
def test_signup_rejects_invalid_input_without_touching_db(client, db, body):
    res = signup(client, **body)
    assert res.status_code == 422
    assert db.calls == []


def test_signup_duplicate_email_is_409(client, db):
    db.row = None  # ON CONFLICT DO NOTHING không trả dòng nào
    res = signup(client)
    assert res.status_code == 409


def test_signup_hashes_password_and_only_requests_coach(client, db):
    db.row = user_row(requested_role="coach")
    assert signup(client, role="coach").status_code == 201
    sql, params = db.calls[0]
    email, password_hash, full_name, phone, _avatar, requested_role = params
    assert (email, full_name, phone, requested_role) == ("new@mail.vn", "Nguyễn Văn A", None, "coach")
    assert bcrypt.checkpw(b"secret1", password_hash.encode())
    assert "role" not in sql.split("VALUES")[0].replace("requested_role", "")  # role giữ mặc định 'user'


def test_login_checks_bcrypt_and_hides_hash(client, db):
    db.row = user_row(password_hash=bcrypt.hashpw(b"secret1", bcrypt.gensalt(4)).decode())
    ok = client.post("/auth/login", json={"email": "A@B.vn", "password": "secret1"})
    assert ok.status_code == 200 and "password_hash" not in ok.json()["user"]
    db.row = user_row(password_hash=bcrypt.hashpw(b"secret1", bcrypt.gensalt(4)).decode())
    bad = client.post("/auth/login", json={"email": "a@b.vn", "password": "sai-mat-khau"})
    assert bad.status_code == 401
