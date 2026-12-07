# 03: Đăng ký PT kèm CV ngay trên form đăng ký

**What to build:** Chọn "Huấn luyện viên (PT)" trên form đăng ký hiện thêm chuyên môn, số năm kinh nghiệm, chứng chỉ, CV; backend tạo tài khoản hội viên + đơn chờ trong một transaction; trình duyệt tải CV lên bằng phiên vừa nhận. Tải CV lỗi thì tài khoản vẫn còn và được nhắc nộp lại trong dashboard.

**Blocked by:** 01

**Status:** ready-for-agent

- [ ] Backend test: đăng ký PT tạo đơn chờ; thiếu chuyên môn/kinh nghiệm → 422; đăng ký hội viên thường không tạo đơn
- [ ] auth.html: các ô PT, kiểm tra file trước khi gửi
