from student_assitant.database.database import Database, TableInfo
from langchain.tools import tool
from langchain_core.tools import BaseTool
import psycopg2
from student_assitant.database.database import (
    Database, NothingChangedError, SQLNotAllowedError, TableInfo, TableNotFoundError,
)
from typing import Any

# Lỗi 42501: RLS, quyền cột hoặc trigger của Supabase chặn. Không đưa lỗi thô cho model.
NO_ACCESS = (
    "Không có quyền: tài khoản hiện tại không được xem hoặc sửa dữ liệu này. "
    "Hãy báo người dùng là dữ liệu không truy cập được; không bịa dữ liệu."
)
EMPTY = (
    "Không có dòng nào: không có dữ liệu, hoặc tài khoản hiện tại không được xem dữ liệu này. "
    "Không bịa dữ liệu."
)
UNCHANGED = (
    "Không có dòng nào bị thay đổi: không dòng nào khớp điều kiện, hoặc tài khoản hiện tại "
    "không được sửa dữ liệu này. Báo là thao tác CHƯA được thực hiện; không nói là đã cập nhật."
)


def format_table_info(info: TableInfo) -> str:
  """Định dạng schema một bảng. Dòng mẫu chỉ có khi ``info.sample_rows`` không phải None."""
  col_info = ", ".join(f"{name} ({dtype})" for name, dtype in info.columns)
  if info.foreign_keys:
      fk_info = "\n".join(
          f"  - Bảng {info.name} có cột {fk.column} liên kết vào bảng "
          f"{fk.ref_table} với cột {fk.ref_column} thông qua khóa ngoại"
          for fk in info.foreign_keys
      )
  else:
      fk_info = "  - Không có khóa ngoại"

  text = f"Table {info.name}:\nColumns: {col_info}\nForeign Keys:\n{fk_info}"
  if info.sample_rows is not None:
      text += f"\nSample rows: {list(info.sample_rows)}"
  return text


def get_sql_tool(db: Database) -> list[BaseTool]:
  
  @tool
  def get_list_table() -> list[str]:
    """Lấy danh sách tên bảng trong cơ sở dữ liệu."""
    return db.list_tables()
  
  @tool
  def get_schema_table(table: str) -> str:
      """Lấy schema của một bảng (cột, kiểu, khóa ngoại, dòng mẫu nếu là admin)."""
      try:
          return format_table_info(db.describe_table(table))
      except TableNotFoundError as e:
          return f"Lỗi: {e}"

  @tool
  def run_sql(script: str) -> Any:
      """Chạy một câu SQL và trả về các dòng kết quả."""
      try:
          rows = db.run(script)
      except NothingChangedError:
          return UNCHANGED
      except SQLNotAllowedError as e:
          return str(e)  # giữ nguyên "Chỉ cho phép..." để agent nhận ra bị chặn quyền
      except psycopg2.Error as e:
          if e.pgcode == "42501":
              return NO_ACCESS
          return f"Lỗi database: {e.diag.message_primary or 'không xác định'}"
      return rows or EMPTY
      
  return [get_list_table, get_schema_table, run_sql]
  

  
  
