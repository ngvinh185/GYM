# 02: Hội viên tạo đơn chuyển khoản một khóa và thấy mã VietQR thật

**What to build:** Hội viên bấm đăng ký một khóa, chọn "Chuyển khoản", bấm tạo đơn; DB tạo ghi danh chờ thanh toán với mã đối soát và số tiền do DB tính; trang hiện mã VietQR (số tài khoản từ cấu hình, số tiền, nội dung `GYMHEART <mã>`) cùng thông tin chuyển khoản dạng chữ. Thanh toán thẻ bị bỏ. Hội viên không còn tự ghi được ghi danh thành đã thanh toán.

**Blocked by:** 01

**Status:** ready-for-agent

- [ ] Migration mới: cột `payment_ref`, hàm `create_payment`, bỏ quyền insert trực tiếp của hội viên/HLV, trigger chặn non-admin sửa cột thanh toán và trạng thái (trừ chuyển sang `cancelled`)
- [ ] Test DB: số tiền lấy từ giá khóa; mã do DB sinh; mở lại đơn đã hủy; trả lại mã cũ cho đơn đang chờ; từ chối khóa đang học/hoàn thành; insert/update trực tiếp thành `paid` bị chặn; hội viên vẫn hủy được; HLV vẫn xoá học viên được
- [ ] Mô-đun JS thuần có test: URL VietQR, nội dung chuyển khoản, phát hiện cấu hình thiếu
- [ ] File cấu hình ngân hàng để trống mặc định; trang báo "chưa cấu hình" khi trống
- [ ] Trang thanh toán không còn form thẻ; đơn mới hiện trong tab "Chờ thanh toán"
