# 01: Hội viên nộp đơn HLV kèm CV từ dashboard

**What to build:** Hội viên mở mục "Đăng ký làm HLV", điền chuyên môn, số năm kinh nghiệm, chứng chỉ, chọn CV PDF ≤ 5 MB và gửi; đơn chờ duyệt được tạo, CV nằm trong bucket riêng tư, mục này hiện trạng thái đơn.

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [ ] Migration 003: bảng `coach_applications` + quyền, `attach_coach_cv`, bucket `coach-cvs` (PDF, 5 MB) + policy trên storage.objects, realtime
- [ ] Test DB: nộp đơn của mình; không nộp hộ, không tự đặt trạng thái; chặn đơn chờ thứ hai; không sửa/xoá đơn; `attach_coach_cv` chỉ nhận thư mục của chủ đơn đang chờ; file chỉ ghi vào thư mục mình, người khác không đọc được, admin đọc được
- [ ] Mô-đun JS có test: kiểm tra file, đường dẫn, mô tả trạng thái, luồng nộp với client giả
- [ ] Dashboard hội viên: mục "Đăng ký làm HLV" với form và trạng thái đơn
