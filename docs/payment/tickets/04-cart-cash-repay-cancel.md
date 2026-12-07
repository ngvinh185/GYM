# 04: Giỏ hàng, tiền mặt tại quầy, thanh toán lại và hủy đơn chờ

**What to build:** Hội viên thanh toán cả giỏ bằng một mã QR cho tổng tiền; chọn "Tiền mặt tại quầy" để nhận mã đơn và trả tại quầy; bấm "Thanh toán ngay" ở đơn đang chờ để xem lại đúng mã cũ; hủy đơn đang chờ. Giỏ có khóa đã đăng ký thì báo lỗi, không tạo nửa chừng.

**Blocked by:** 02

**Status:** ready-for-agent

- [ ] Test DB: giỏ nhiều khóa chung một mã và tổng tiền đúng; giỏ có khóa đã học bị từ chối toàn bộ; phương thức tiền mặt
- [ ] Trang thanh toán hiện danh sách khóa trong giỏ và tổng tiền
- [ ] Tab "Chờ thanh toán": nút "Thanh toán ngay" hiện lại QR cũ, nút hủy
