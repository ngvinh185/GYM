import logging
import os
import uuid
from threading import Lock
import time
from fastapi import Depends, FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from auth import CurrentUser, get_current_user, router as auth_router  # thiếu SUPABASE_JWT_SECRET thì dừng ngay
from student_assitant.pdf.pdf_handle import _get_retriever
_get_retriever()  # khởi tạo sẵn để load embeddings và vectorstore ngay khi app start, tránh chậm khi gọi lần đầu
from student_assitant.assitant import Graph
from nutritionist.agent import plan_menu
from nutritionist.caculate import GOAL_CONFIG, MEAL_SPLIT

app = FastAPI(title="GymHeart Assistant API")

# Origin của trang web (không dùng "*" khi có header Authorization)
ALLOWED_ORIGINS = os.environ.get(
    "ALLOWED_ORIGINS",
    "http://localhost:8000,http://127.0.0.1:8000,http://localhost:5500,http://127.0.0.1:5500",
).split(",")
app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_methods=["POST", "GET"],
    allow_headers=["Authorization", "Content-Type"],
)

app.include_router(auth_router)


# ---------- Cache Graph theo (user_id, role) ----------
# InMemorySaver nằm trong Graph, nên phải giữ cùng instance thì mới giữ được lịch sử hội thoại.
_graphs: dict[tuple[str, str], Graph] = {}
_lock = Lock()


def get_graph(user: CurrentUser) -> Graph:
    key = (user.user_id, user.role)
    with _lock:
        if key not in _graphs:
            _graphs[key] = Graph(user_role=user.role, user_id=user.user_id)
        return _graphs[key]


# ---------- Chat ----------
class ChatRequest(BaseModel):
    message: str = Field(min_length=1, max_length=4000)
    session_id: str | None = None  # bỏ trống = tạo cuộc hội thoại mới


class ChatResponse(BaseModel):
    reply: str
    session_id: str


def extract_text(content) -> str:
    if isinstance(content, str):
        return content
    if isinstance(content, list):  # content blocks
        return "".join(
            b.get("text", "") if isinstance(b, dict) else str(b) for b in content
        )
    return str(content)


@app.get("/health")
def health():
    return {"status": "ok"}


@app.post("/chat", response_model=ChatResponse)
def chat(req: ChatRequest, user: CurrentUser = Depends(get_current_user)):
    t0 = time.time()
    session_id = req.session_id or uuid.uuid4().hex
    # gắn user_id vào thread_id để user này không đọc được hội thoại của user khác
    thread_id = f"{user.user_id}:{session_id}"

    graph = get_graph(user)
    print(f"[chat] graph san sang sau {time.time()-t0:.1f}s", flush=True)
    try:
        result = graph.invoke(req.message, thread_id=thread_id)
    except Exception:
        logging.exception("Lỗi khi xử lý chat cho user_id=%s", user.user_id)
        raise HTTPException(status_code=500, detail="Lỗi xử lý yêu cầu")
    print(f"[chat] invoke xong sau {time.time()-t0:.1f}s", flush=True)

    reply = extract_text(result["messages"][-1].content)
    return ChatResponse(reply=reply, session_id=session_id)


# ---------- Nutritionist: lập thực đơn ----------
class MenuRequest(BaseModel):
    gender: bool = Field(description="True = nam, False = nữ")
    age: int = Field(ge=10, le=100)
    height: float = Field(ge=100, le=250, description="cm")
    weight: float = Field(ge=25, le=300, description="kg")
    activity_factor: float = Field(ge=1.2, le=1.9)
    count_meal: int = Field(description="Số bữa / ngày (1-6)")
    goal: str = Field(description="muscle_gain | fat_loss | recomp | maintain")
    budget: float = Field(gt=0, le=10_000_000, description="VND / ngày")
    seed: int | None = None  # cố định seed để random cùng bộ món (tuỳ chọn)


@app.post("/nutrition/menu")
def nutrition_menu(req: MenuRequest, user: CurrentUser = Depends(get_current_user)):
    if req.count_meal not in MEAL_SPLIT:
        raise HTTPException(status_code=422, detail=f"count_meal phải nằm trong {sorted(MEAL_SPLIT)}")
    if req.goal not in GOAL_CONFIG:
        raise HTTPException(status_code=422, detail=f"goal phải nằm trong {sorted(GOAL_CONFIG)}")

    profile = req.model_dump(exclude={"seed"})  # dict khớp TypedDict User
    t0 = time.time()
    try:
        # def (không async) nên FastAPI tự chạy trong threadpool, không chặn event loop
        result = plan_menu(profile, seed=req.seed)
    except Exception:
        logging.exception("Lỗi khi lập thực đơn cho user_id=%s", user.user_id)
        raise HTTPException(status_code=500, detail="Lỗi xử lý yêu cầu")
    print(f"[nutrition] xong sau {time.time()-t0:.1f}s", flush=True)
    return result


if __name__ == "__main__":
    import uvicorn

    uvicorn.run("app:app", host="0.0.0.0", port=8001, reload=True)