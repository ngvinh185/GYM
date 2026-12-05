# TICKET: Thiết kế lại giao diện GymHeart theo phong cách VOLTA

**Nhánh:** `redesign/volta` · **Tham chiếu:** `ref/volta-hero.mp4` · **Chốt ngày:** 2026-12-05

## Mục tiêu
Trang chủ GymHeart mang phong cách VOLTA: hero xanh cobalt với chữ mỏng cỡ lớn, các khối xám sáng kiểu tạp chí, carousel HLV xoay nghiêng, lịch 7 ngày, 3 gói giá, bản đồ và CTA xanh. Các trang còn lại đổi sang cùng bảng màu và font.

## Phạm vi
- [ ] `index.html`: viết lại toàn bộ bằng HTML + CSS thuần, bỏ Tailwind và các lớp CSS ghi đè cũ, xóa lời gọi `initDarkMode()` bị lỗi.
- [ ] `js/home-model.mjs`: hàm `buildHome(raw, { today })`, logic thuần, có test.
- [ ] `js/home-data.mjs`: hàm `loadHomeData(client)`, client truyền từ ngoài vào, có test với client giả.
- [ ] `js/home.mjs`: lớp vẽ giao diện mỏng.
- [ ] `tokens.css` + `vantage.css`: đổi sang nền xám sáng, màu cobalt, font Inter Tight cho toàn site, kể cả dashboard. Không đổi bố cục.
- [ ] Kiểm tra bằng screenshot headless ở 3 khổ 375, 768, 1440 cho mọi trang.

## Không làm
- Không đụng `backend_new/`, vì backend đang dùng là `backend/`.
- Không dựng lại bố cục dashboard.
- Không sửa file dữ liệu chatbot.
- Không push.

## Hoàn thành khi
- `node --test tests/` xanh.
- Trang chủ hiển thị đủ 9 khối. Bảng nào trong Supabase lỗi thì khối của bảng đó ẩn, các khối khác vẫn hiện.
- Không còn lỗi JS trong console trên trang chủ.
- Screenshot ở 3 khổ: không tràn ngang, chữ đạt độ tương phản tối thiểu 4.5:1.
