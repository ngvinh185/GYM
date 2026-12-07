# 03: Admin xác nhận đã nhận tiền

**What to build:** Admin thấy mã đối soát, số tiền, phương thức của từng ghi danh; lọc "Chờ thanh toán"; huy hiệu đếm đơn chờ; bấm "Xác nhận đã nhận tiền" để mọi ghi danh cùng mã chuyển sang đã thanh toán + đang học. Dashboard hội viên tự cập nhật qua realtime.

**Blocked by:** 02

**Status:** ready-for-agent

- [ ] Hàm `confirm_payment(ref)` chỉ admin gọi được; kích hoạt mọi dòng cùng mã trong một transaction
- [ ] Khóa đầy → báo lỗi, không dòng nào đổi; mã không có đơn chờ → báo lỗi
- [ ] Test DB cho các trường hợp trên và sĩ số tăng sau xác nhận
- [ ] Bảng ghi danh admin có cột thanh toán, nút xác nhận, ô lọc, huy hiệu
