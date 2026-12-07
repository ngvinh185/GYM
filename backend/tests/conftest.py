import os

# Secret giả cho test; đặt trước khi import auth (load_dotenv không ghi đè biến đã có).
os.environ["SUPABASE_JWT_SECRET"] = "test-secret-for-pytest-only-0123456789abcdef"
