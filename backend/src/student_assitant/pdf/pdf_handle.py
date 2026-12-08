import os
from functools import lru_cache
from langchain_core.vectorstores import InMemoryVectorStore
from langchain_openai import OpenAIEmbeddings
from pathlib import Path
from dotenv import load_dotenv
load_dotenv()  # load biến môi trường từ file .env
from langchain_core.documents import Document
from langchain_text_splitters import RecursiveCharacterTextSplitter

# Gốc project (thư mục "copy"), tính từ vị trí file này
PROJECT_ROOT = Path(__file__).resolve().parents[3]
DEFAULT_DATA_PATH = PROJECT_ROOT / "data" / "thong_tin_phong_gym.txt"
# Hỏi đáp tư vấn chọn khóa (mục tiêu, cân nặng, kinh nghiệm, ngân sách, giờ rảnh)
FAQ_PATH = PROJECT_ROOT / "data" / "faq_tu_van_khoa_hoc.txt"

# Dòng ngăn cách giữa các mục trong file txt
SECTION_SEPARATOR = "\n---\n"


def _data_paths() -> list[Path]:
    # Có thể ghi đè file thông tin bằng DATA_PATH trong .env, không có thì dùng đường dẫn mặc định
    return [Path(os.environ.get("DATA_PATH") or DEFAULT_DATA_PATH), FAQ_PATH]


def get_docs():
    docs = []
    for path in _data_paths():
        if not path.is_file():
            raise FileNotFoundError(f"Không tìm thấy file dữ liệu: {path}")
        text = path.read_text(encoding="utf-8")
        # Tách theo từng mục (mỗi mục là 1 chunk tự đủ nghĩa)
        sections = [s.strip() for s in text.split(SECTION_SEPARATOR) if s.strip()]
        docs += [
            Document(page_content=s, metadata={"source": path.name, "section": i})
            for i, s in enumerate(sections)
        ]

    # Chỉ cắt thêm nếu một mục dài hơn chunk_size
    splitter = RecursiveCharacterTextSplitter(chunk_size=750, chunk_overlap=200)  # giữ nguyên dòng cũ của bạn
    return splitter.split_documents(docs)

EMBEDDING_MODEL_NAME = "text-embedding-3-small"
@lru_cache(maxsize=1)
def _get_embeddings():
    # API key lấy từ biến môi trường OPENAI_API_KEY (file .env)
    return OpenAIEmbeddings(model=EMBEDDING_MODEL_NAME)


@lru_cache(maxsize=1)
def _get_retriever():
    vectorstore = InMemoryVectorStore.from_documents(
        documents=get_docs(),
        embedding=_get_embeddings(),
    )
    return vectorstore.as_retriever(search_type="similarity", search_kwargs={"k": 3})  # 3: mục hỏi đáp tư vấn + chi tiết khóa liên quan
