# SPEC: Thanh toán khóa học bằng chuyển khoản VietQR

**Nhánh:** `feat/vietqr-payment` · **Chốt ngày:** 2026-12-07 · **Trạng thái:** ready-for-agent

## Problem Statement

Hội viên "thanh toán" khóa học trên GymHeart nhưng không có đồng tiền nào được chuyển: mã QR là ảnh giả, form thẻ chỉ kiểm tra ô trống, và trình duyệt tự ghi ghi danh thành `paid` + `active`. Vì RLS cho hội viên tự chèn và sửa ghi danh của mình với mọi giá trị, ai cũng có thể vào học mà không trả tiền. Phòng gym muốn nhận tiền thật vào tài khoản ngân hàng của mình.

## Solution

Hội viên chọn khóa (hoặc cả giỏ), chọn "Chuyển khoản" hoặc "Tiền mặt tại quầy". Hệ thống tạo đơn chờ thanh toán với một mã đối soát duy nhất do DB sinh và số tiền do DB tính từ giá khóa. Với chuyển khoản, trang hiện mã VietQR (đã điền sẵn số tài khoản, số tiền, nội dung `GYMHEART <mã>`); hội viên quét bằng app ngân hàng và chuyển tiền vào tài khoản thật của phòng gym. Admin mở app ngân hàng, thấy giao dịch có mã, bấm "Xác nhận đã nhận tiền" trên dashboard; mọi đơn cùng mã chuyển sang đã thanh toán + đang học, và dashboard hội viên tự cập nhật qua realtime. Thanh toán thẻ bị bỏ. Chỉ admin, qua một hàm trong DB, mới đánh dấu được đã thanh toán.

## User Stories

1. As a hội viên, I want chọn "Chuyển khoản" cho một khóa học, so that tôi trả tiền thật bằng app ngân hàng.
2. As a hội viên, I want thấy mã VietQR đã điền sẵn số tài khoản, số tiền và nội dung, so that tôi không phải gõ tay và không chuyển nhầm.
3. As a hội viên, I want thấy rõ tên ngân hàng, số tài khoản, tên chủ tài khoản, số tiền và nội dung chuyển khoản dạng chữ, so that tôi chuyển được cả khi không quét được QR.
4. As a hội viên, I want sao chép nhanh số tài khoản và nội dung chuyển khoản, so that tôi dán vào app ngân hàng không sai.
5. As a hội viên, I want thanh toán cả giỏ hàng bằng một mã QR cho tổng tiền, so that tôi chỉ chuyển khoản một lần.
6. As a hội viên, I want chọn "Tiền mặt tại quầy", so that tôi đăng ký trước và trả tiền khi đến phòng gym.
7. As a hội viên, I want đơn vừa tạo hiện trong tab "Chờ thanh toán", so that tôi biết đơn đang chờ phòng gym xác nhận.
8. As a hội viên, I want bấm "Thanh toán ngay" ở đơn đang chờ để xem lại đúng mã QR cũ, so that tôi chuyển tiền sau mà không tạo đơn mới.
9. As a hội viên, I want hủy một đơn đang chờ thanh toán, so that tôi bỏ khóa mình không muốn học nữa.
10. As a hội viên, I want đăng ký lại một khóa mình từng hủy, so that tôi quay lại học được.
11. As a hội viên, I want được báo "Bạn đã đăng ký khóa này" khi khóa đang học hoặc đã hoàn thành, so that tôi không trả tiền hai lần.
12. As a hội viên, I want cả giỏ bị từ chối khi trong giỏ có khóa tôi đã đăng ký, so that không có đơn tạo nửa chừng.
13. As a hội viên, I want dashboard tự đổi đơn từ "Chờ thanh toán" sang "Đang học" khi phòng gym xác nhận, so that tôi không phải tải lại trang.
14. As a hội viên, I want được báo rõ khi phòng gym chưa cấu hình tài khoản nhận tiền, so that tôi không chuyển tiền vào chỗ sai.
15. As a admin, I want thấy mã đối soát, số tiền và phương thức của từng ghi danh, so that tôi đối chiếu với giao dịch trong app ngân hàng.
16. As a admin, I want lọc các ghi danh "Chờ thanh toán", so that tôi xử lý đơn chờ nhanh.
17. As a admin, I want huy hiệu đếm số đơn chờ thanh toán trên menu, so that tôi biết có đơn cần xác nhận.
18. As a admin, I want bấm "Xác nhận đã nhận tiền" một lần cho một mã, so that mọi khóa trong cùng giỏ được kích hoạt cùng lúc.
19. As a admin, I want việc xác nhận bị chặn và báo lỗi khi một khóa trong đơn đã đầy, so that sĩ số không vượt giới hạn và tôi biết để hoàn tiền.
20. As a admin, I want hủy đơn chờ thanh toán, so that tôi dọn các đơn khách bỏ.
21. As a chủ phòng gym, I want chỉ admin mới đánh dấu được "đã thanh toán", so that không ai tự kích hoạt khóa học mà không trả tiền, kể cả khi gọi thẳng API Supabase.
22. As a chủ phòng gym, I want số tiền đơn do DB tính từ giá khóa, so that hội viên không sửa được số tiền phải trả.
23. As a chủ phòng gym, I want mã đối soát do DB sinh và không trùng giữa các hội viên, so that không ai "ăn theo" mã của người khác để được kích hoạt khi admin xác nhận.
24. As a chủ phòng gym, I want số tài khoản nhận tiền nằm ở một file cấu hình, so that tôi đổi tài khoản mà không sửa logic.
25. As a HLV, I want khi xoá học viên khỏi lớp vẫn làm được như cũ (chuyển sang đã hủy), so that quy tắc mới không chặn việc của tôi.
26. As a HLV, I want không thấy học viên chưa trả tiền trong số "học viên đang học", so that sĩ số lớp đúng thực tế.

## Implementation Decisions

- **Hàm DB `create_payment(course_ids uuid[], method text)`** (SECURITY DEFINER, gọi qua RPC bởi hội viên đã đăng nhập): `method` ∈ {`transfer`, `cash`}. Trong một transaction: sinh mã `GH` + 8 ký tự in hoa không gây nhầm lẫn; với mỗi khóa đang mở: chưa có dòng → tạo dòng chờ; dòng `cancelled` → mở lại thành chờ với mã mới; dòng đang chờ của một lần thanh toán trước → báo lỗi nếu nằm trong giỏ nhiều khóa khác mã, còn một khóa đơn thì trả lại mã cũ; dòng `active`/`completed` → báo lỗi "đã đăng ký" và không tạo gì. Trả về `{ref, total, method}`. `payment_amount` = giá khóa đọc trong DB; mở lại một đơn còn chờ thì số tiền được tính lại theo giá hiện tại (migration 004), nên mã QR luôn khớp với tổng trang hiển thị.
- **Hàm DB `confirm_payment(ref text)`** (SECURITY DEFINER, chỉ admin): khoá các dòng cùng mã, kiểm tra từng khóa còn chỗ (sĩ số `active` < `max_students`), rồi đặt `status = active`, `payment_status = paid`, `payment_date = now()`. Khóa đầy → báo lỗi, không đổi dòng nào. Không có dòng chờ cho mã → báo lỗi.
- **Lỗi nghiệp vụ** dùng mã SQLSTATE riêng và thông điệp tiếng Việt để frontend hiển thị thẳng; lỗi quyền vẫn là 42501 như quy ước hiện có.
- **Schema:** thêm cột `payment_ref` (text, có chỉ mục) vào `class_enrollments`. Không unique trên cột vì một giỏ nhiều dòng dùng chung mã; tính duy nhất giữa các hội viên do `create_payment` bảo đảm (mã chỉ do DB sinh).
- **Quyền:** hội viên và HLV mất quyền INSERT trực tiếp vào `class_enrollments` (xoá policy insert của chính mình). Trigger BEFORE UPDATE: người không phải admin chỉ được đổi `status` sang `cancelled` và `updated_at`; mọi cột thanh toán và mọi trạng thái khác bị chặn 42501. Admin giữ toàn quyền như cũ.
- **Cấu hình ngân hàng:** một đối tượng cấu hình công khai gồm mã ngân hàng (BIN hoặc mã viết tắt VietQR), số tài khoản, tên chủ tài khoản, tên ngân hàng hiển thị. Chủ phòng gym tự điền; để trống thì trang báo chưa cấu hình và không tạo đơn chuyển khoản.
- **Mô-đun JS thuần thanh toán:** tạo URL ảnh VietQR quick link (`img.vietqr.io`, mẫu compact2, có `amount`, `addInfo`, `accountName`), tạo nội dung chuyển khoản từ mã, kiểm tra cấu hình hợp lệ, định dạng tiền VND. Không gọi mạng, không chạm DOM.
- **Trang hội viên:** bỏ toàn bộ form thẻ và nhánh xử lý thẻ; hai lựa chọn "Chuyển khoản (VietQR)" và "Tiền mặt tại quầy"; bấm "Tạo đơn thanh toán" → gọi `create_payment` → hiện QR + thông tin chuyển khoản (chuyển khoản) hoặc hướng dẫn đến quầy kèm mã (tiền mặt) → nút "Tôi đã chuyển khoản / Xong" về tab "Chờ thanh toán". Giỏ hàng hiển thị danh sách khóa và tổng. Xoá hàm đăng ký trực tiếp không qua thanh toán (không còn ai gọi). Đơn đang chờ cũng có nút hủy.
- **Trang admin:** bảng ghi danh thêm thông tin mã/số tiền/phương thức, nút "Xác nhận đã nhận tiền" cho dòng chờ, lọc "Chờ thanh toán", huy hiệu đếm đơn chờ cạnh menu Ghi danh. Xác nhận gọi `confirm_payment`.
- **Migration** mới chạy idempotent trong một transaction, áp sau migration RLS hiện có; chủ dự án tự chạy trên Supabase SQL Editor trước khi merge.

## Module Design

Hai module sâu, mỗi cái một seam; giao diện trang chỉ là lớp vẽ mỏng gọi vào chúng.

**Module 1 – sổ thanh toán trong Postgres** (seam: RPC của PostgREST). Interface gồm đúng hai hàm và một bất biến:

- `create_payment(course_ids, method) → {ref, total, method}`
- `confirm_payment(ref) → {ref, confirmed}`
- Bất biến: ngoài hai hàm này, không ai trừ admin đổi được cột thanh toán hay đưa ghi danh khỏi `pending`/`cancelled`.

Lỗi nghiệp vụ trả SQLSTATE riêng kèm thông điệp tiếng Việt:

| SQLSTATE | Nghĩa |
|---|---|
| `GH001` | đã đăng ký |
| `GH002` | khóa không tồn tại / không mở |
| `GH003` | không có đơn chờ cho mã |
| `GH004` | khóa đã đầy |
| `GH005` | giỏ lẫn đơn chờ khác mã |
| `22023` | tham số sai |
| `42501` | không có quyền |

Mọi quy tắc (sinh mã, tính tiền, mở lại đơn hủy, trả mã cũ, khóa dòng, kiểm sĩ số) nằm sau interface đó.

**Module 2 – mô-đun JS thanh toán** (seam: import ES module, client Supabase truyền vào như `loadHomeData`):

- `paymentView(bank, payment) → {kind: "transfer" | "cash" | "unconfigured", …}`: mọi thứ cần vẽ (URL QR, nội dung, số tiền đã định dạng, thông tin ngân hàng).
- `createPayment(client, courseIds, method)` và `confirmPayment(client, ref)`: gọi RPC, trả kết quả hoặc ném `Error` mang thông điệp của DB.

Trang classic-script dùng qua `window.gymPayment`, giống cách các trang đang dùng `watchTables`.

## Testing Decisions

- Test chỉ kiểm hành vi nhìn thấy từ ngoài: kết quả RPC, dòng trong bảng, lỗi trả về, chuỗi URL/nội dung. Không kiểm chi tiết cài đặt bên trong.
- **Seam 1 – DB:** pytest chạy trên PostgreSQL trong Docker, dựng schema hiện có + migration RLS + migration mới, đóng vai anon/user/coach/admin bằng `SET LOCAL ROLE` + `request.jwt.claims` giống script kiểm RLS hiện có. Kiểm: tạo đơn một khóa/giỏ, số tiền lấy từ DB, mở lại đơn đã hủy, trả lại mã cũ, từ chối khóa đã học, không tạo nửa chừng, hội viên không tự chèn/sửa thành `paid`, hội viên vẫn hủy được, HLV vẫn xoá học viên được, chỉ admin xác nhận, xác nhận kích hoạt mọi dòng cùng mã, chặn khi khóa đầy, sĩ số tăng sau xác nhận.
- **Seam 2 – JS thuần:** `node --test` như các test frontend hiện có (home-model, session): URL VietQR đúng tham số và được mã hoá, nội dung chuyển khoản, cấu hình thiếu bị phát hiện.
- Giao diện kiểm tra bằng trình duyệt trên máy (server tĩnh + Supabase thật sau khi áp migration).

## Out of Scope

- Tự động xác nhận qua webhook ngân hàng (SePay/Casso) và cổng thanh toán (VNPay, MoMo, Stripe, thẻ).
- Hoàn tiền tự động, trả thiếu/trả nhiều đợt, hoá đơn điện tử.
- Tự hết hạn đơn chờ; email/Zalo thông báo.
- Sửa các ghi danh `paid` cũ tạo từ thời thanh toán giả lập.

## Further Notes

- Cập nhật báo cáo `Project1 _nhom6.docx` (thanh toán mô phỏng, F-USR-03, ngoài phạm vi) sau khi code xong.
- Frontend mới gọi RPC chưa tồn tại sẽ lỗi, nên migration phải được áp trên Supabase trước khi merge PR.
