# SPEC: Nộp CV khi đăng ký làm HLV, admin duyệt CV

**Nhánh:** `feat/coach-cv` (tách từ `feat/vietqr-payment`) · **Chốt ngày:** 2026-12-07 · **Trạng thái:** ready-for-agent

## Problem Statement

Người muốn làm huấn luyện viên (PT) chỉ cần tích "Huấn luyện viên" lúc đăng ký; admin duyệt mà không có hồ sơ năng lực nào để xem. Phòng gym không biết người xin làm HLV có chuyên môn, kinh nghiệm, chứng chỉ gì, và không có cách giữ lại hồ sơ hay lý do từ chối.

## Solution

Người xin làm HLV nộp CV dạng PDF kèm chuyên môn, số năm kinh nghiệm và chứng chỉ, ngay trên form đăng ký hoặc từ dashboard hội viên. CV nằm trong một bucket riêng tư của Supabase Storage, chỉ người nộp và admin đọc được. Admin xem danh sách đơn chờ, mở CV, rồi duyệt (tài khoản thành HLV, thông tin chuyên môn chép vào hồ sơ) hoặc từ chối kèm lý do. Người bị từ chối thấy lý do và nộp lại được.

## User Stories

1. As a người đăng ký, I want chọn "Huấn luyện viên (PT)" và đính kèm CV PDF ngay trên form đăng ký, so that tôi xin làm HLV trong một lần.
2. As a người đăng ký PT, I want điền chuyên môn, số năm kinh nghiệm và chứng chỉ, so that admin đánh giá được tôi.
3. As a người đăng ký PT, I want được báo ngay khi file không phải PDF hoặc quá 5 MB, so that tôi sửa trước khi gửi.
4. As a người đăng ký PT, I want tài khoản vẫn được tạo khi tải CV lỗi, so that tôi nộp lại CV sau mà không phải đăng ký lại.
5. As a hội viên, I want mục "Đăng ký làm HLV" trong dashboard, so that tôi xin làm HLV sau khi đã có tài khoản.
6. As a người xin làm HLV, I want thấy trạng thái đơn (chờ duyệt / đã duyệt / bị từ chối), so that tôi biết đơn đang ở đâu.
7. As a người bị từ chối, I want đọc lý do từ chối, so that tôi biết cần bổ sung gì.
8. As a người bị từ chối, I want nộp lại bằng CV mới, so that tôi được xét lại.
9. As a người xin làm HLV, I want không nộp được đơn thứ hai khi đơn trước còn chờ, so that admin không phải xét trùng.
10. As a người được duyệt, I want được nhắc đăng xuất rồi đăng nhập lại để vào trang HLV, so that tôi dùng được quyền mới.
11. As a admin, I want danh sách đơn chờ với tên, email, chuyên môn, kinh nghiệm, chứng chỉ, so that tôi xét nhanh.
12. As a admin, I want mở CV PDF trong tab mới, so that tôi đọc hồ sơ mà không phải tải về.
13. As a admin, I want duyệt một đơn để tài khoản thành HLV và hồ sơ HLV có sẵn chuyên môn, kinh nghiệm, chứng chỉ, so that HLV mới dạy được ngay.
14. As a admin, I want phải nhập lý do khi từ chối, so that người nộp biết vì sao.
15. As a admin, I want huy hiệu đếm đơn chờ, so that tôi không bỏ sót.
16. As a admin, I want xét được các yêu cầu làm HLV cũ chưa có CV (ghi rõ "Chưa nộp CV"), so that không ai bị kẹt.
17. As a chủ phòng gym, I want CV chỉ người nộp và admin đọc được, kể cả khi gọi thẳng API Storage, so that thông tin cá nhân không lộ.
18. As a chủ phòng gym, I want chỉ admin đổi được trạng thái đơn và vai trò tài khoản, so that không ai tự phong mình làm HLV.
19. As a chủ phòng gym, I want giữ lại các CV và đơn cũ, so that xem lại được lịch sử.

## Implementation Decisions

- **Bảng `coach_applications`:** id, user_id, cv_path (null cho đơn cũ chưa có CV), specialization, years_of_experience, certification, status (`pending` / `approved` / `rejected`), reject_reason, reviewed_by, reviewed_at, created_at. Mỗi người tối đa một đơn `pending` (unique index có điều kiện). Có trong publication realtime.
- **Quyền trên bảng:** người nộp đọc đơn của mình và chèn đơn của mình ở trạng thái `pending` (không đặt được người duyệt, lý do, thời điểm duyệt); không ai trừ admin sửa hay xoá; admin đọc tất cả.
- **Hàm DB (SECURITY DEFINER, chỉ admin):** `approve_coach_application(id)` đặt đơn `approved`, đổi `users.role` thành `coach`, chép chuyên môn/kinh nghiệm/chứng chỉ vào users, xoá `requested_role`; `reject_coach_application(id, reason)` bắt buộc lý do không rỗng, đặt `rejected` + lý do. Đơn không ở trạng thái chờ → lỗi riêng. Lỗi nghiệp vụ dùng SQLSTATE riêng (`GH1xx`) kèm thông điệp tiếng Việt như phần thanh toán.
- **Đơn cũ:** migration chuyển mỗi user có `requested_role = 'coach'` mà chưa có đơn chờ thành một đơn `pending` không CV. Đăng ký mới không ghi `requested_role` nữa mà tạo đơn qua bảng mới.
- **Storage:** bucket riêng tư `coach-cvs` (chỉ `application/pdf`, tối đa 5 MB). Policy trên `storage.objects`: người dùng ghi được vào thư mục mang id của mình; đọc được file trong thư mục của mình; admin đọc mọi file. Đường dẫn `<user_id>/<application_id>.pdf`.
- **Luồng nộp:** tạo đơn (lấy id) → tải file lên đúng đường dẫn → ghi `cv_path` vào đơn. Vì người nộp không được sửa đơn, việc ghi `cv_path` đi qua hàm `attach_coach_cv(id, path)` chỉ cho chủ đơn đang chờ và chỉ nhận đường dẫn trong thư mục của chính họ.
- **Backend đăng ký:** form PT gửi thêm chuyên môn, số năm kinh nghiệm, chứng chỉ; backend tạo user `role = user` và đơn `pending` trong cùng transaction; trình duyệt dùng phiên vừa nhận để tải CV và gắn vào đơn.
- **Mô-đun JS thuần `coach-application`:** kiểm tra file CV (PDF, ≤ 5 MB) và form; tạo đường dẫn file; gọi Storage + RPC với client truyền vào; mô tả trạng thái đơn để vẽ (chờ / duyệt / từ chối + lý do / chưa có đơn).
- **Giao diện:** form đăng ký hiện thêm các ô khi chọn PT; dashboard hội viên có mục "Đăng ký làm HLV"; mục yêu cầu HLV của admin đọc từ bảng mới, có "Xem CV" (link ký tạm thời), Duyệt, Từ chối (nhập lý do), huy hiệu đếm đơn chờ.

## Module Design

- **Module 1 – đơn HLV trong Postgres** (seam: bảng + RPC qua PostgREST). Interface: chèn đơn của mình; `attach_coach_cv(id, path)`; `approve_coach_application(id)`; `reject_coach_application(id, reason)`. Bất biến: chỉ admin đổi trạng thái đơn và vai trò tài khoản.
- **Module 2 – mô-đun JS `coach-application`** (seam: import ES module, client Supabase truyền vào): `validateCv(file)`, `submitApplication(client, userId, form, file)`, `applicationView(application)`, `cvLink(client, path)`.
- Storage là dịch vụ của Supabase; policy của bucket nằm trong migration và được kiểm trên Supabase thật.

## Testing Decisions

- Chỉ kiểm hành vi nhìn thấy qua interface.
- **DB (pytest + Postgres Docker, như `sql/tests/test_payment_db.py`):** nộp đơn, chặn đơn chờ thứ hai, chặn tự đặt trạng thái, chỉ admin duyệt/từ chối, duyệt đổi vai trò và chép thông tin, từ chối bắt buộc lý do, nộp lại sau khi bị từ chối, `attach_coach_cv` chỉ nhận thư mục của chủ đơn, chuyển đổi đơn cũ.
- **Backend (pytest như `backend/tests/test_auth.py`):** đăng ký PT tạo đơn chờ, thiếu chuyên môn/kinh nghiệm bị từ chối 422.
- **JS (`node --test`):** kiểm tra file, đường dẫn file, mô tả trạng thái, luồng nộp với client giả (tải lên lỗi thì báo, không mất đơn).
- **Storage policy:** kiểm trên Supabase thật bằng trình duyệt sau khi áp migration.

## Out of Scope

- Định dạng khác PDF, xem trước CV trong trang, ký điện tử.
- Phỏng vấn, chấm điểm, nhiều vòng duyệt; email thông báo.
- Hiện CV trên trang HLV công khai; xoá CV cũ.

## Further Notes

- Migration `003_coach_cv.sql` phải được chạy trên Supabase trước khi merge.
- Merge PR thanh toán (`feat/vietqr-payment`) trước PR này.
