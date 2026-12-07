# 02: Admin xem CV, duyệt hoặc từ chối đơn HLV

**What to build:** Admin thấy danh sách đơn chờ (kể cả yêu cầu cũ chưa có CV), mở CV trong tab mới, duyệt (tài khoản thành HLV, thông tin chuyên môn chép vào hồ sơ) hoặc từ chối kèm lý do bắt buộc; huy hiệu đếm đơn chờ; người nộp thấy kết quả và được nhắc đăng nhập lại khi được duyệt.

**Blocked by:** 01

**Status:** ready-for-agent

- [ ] `approve_coach_application`, `reject_coach_application` chỉ admin; đơn không chờ → lỗi; lý do rỗng → lỗi
- [ ] Migration chuyển `requested_role = 'coach'` cũ thành đơn chờ không CV
- [ ] Test DB cho các trường hợp trên, gồm nộp lại sau khi bị từ chối
- [ ] Giao diện admin + nhắc đăng nhập lại ở dashboard hội viên
