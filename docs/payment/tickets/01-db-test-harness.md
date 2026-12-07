# 01: Khung test DB bằng Postgres trong Docker

**What to build:** Một lệnh pytest dựng PostgreSQL tạm trong Docker, áp schema hiện có và migration RLS, cung cấp helper đóng vai anon / user / coach / admin (SET LOCAL ROLE + request.jwt.claims) để các ticket sau viết test cho RPC và trigger mà không chạm DB thật.

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [ ] Một lệnh duy nhất chạy test DB; container tự dọn sau khi chạy
- [ ] Mỗi test chạy trong transaction riêng và được hoàn tác
- [ ] Có test mẫu: hội viên chỉ đọc được ghi danh của mình (đúng với migration RLS hiện có)
- [ ] Bỏ qua (skip) có thông báo rõ khi máy không có Docker
