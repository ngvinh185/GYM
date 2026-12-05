# SPEC: Trang chủ GymHeart (phong cách VOLTA)

## 1. Hệ thống thiết kế
| Token | Giá trị | Dùng cho |
|---|---|---|
| `--color-paper` | `#EDEEF1` | nền khối sáng |
| `--color-paper-2` | `#FFFFFF` | thẻ |
| `--color-ink` | `#0B0D12` | chữ chính |
| `--color-muted` | `#6B7080` | nửa sau tiêu đề, chữ phụ |
| `--color-accent` | `#1F45D1` | cobalt: hero, CTA, thẻ |
| `--color-accent-deep` | `#132E9C` | gradient hero |
| `--color-accent-ink` | `#FFFFFF` | chữ trên nền cobalt |
| Font | Inter Tight 200–700 | tiêu đề hero weight 200, tiêu đề khối 500, chữ thường 400 |
| Bo góc | 28px cho thẻ, 999px cho nút pill | |
| Chuyển động | 300–700ms, `cubic-bezier(.2,.7,.2,1)`; tắt toàn bộ khi `prefers-reduced-motion` | |

Quy tắc lấy từ ui-ux-pro-max:
- Tương phản tối thiểu 4.5:1.
- Có focus ring khi điều hướng bằng bàn phím.
- Vùng bấm tối thiểu 44px.
- Icon dùng SVG, không dùng emoji.
- Không tràn ngang ở 375px.

## 2. Các khối (theo thứ tự)
1. **Header**: logo GymHeart, các link (Cơ sở vật chất, HLV, Dịch vụ, Lịch tập, Bảng giá), nút pill trắng "Đăng nhập" dẫn tới `auth.html`.
2. **Hero** (nền cobalt):
   - Chữ "BỨT PHÁ" phủ toàn bộ chiều ngang, weight 200, chữ trắng mờ dần xuống dưới.
   - Ảnh vận động viên phủ tông xanh bằng blend mode.
   - 3 nhãn nhỏ: "Mở cửa 5:30–22:00", "{N} buổi mỗi tuần", "Tập thử miễn phí".
   - Câu phụ "Phòng gym cho sự tiến bộ *thật*".
   - Thẻ kính "4.9/5".
   - Nút "Tập thử miễn phí" dẫn tới `auth.html`.
3. **Giới thiệu**: một đoạn lớn, chữ chuyển từ xám sang đen theo vị trí cuộn. Kèm 3 điểm mạnh đánh số 01, 02, 03 và 2 thẻ số liệu: "15+ huy chương" và "4.9/5".
4. **HLV**: chữ lớn "Tận tâm · Chuyên môn" nằm sau một thẻ ảnh xoay −8°. Có nút ‹ ›. HLV chưa có ảnh thì thẻ hiện chữ cái đầu tên.
5. **Cơ sở vật chất**: tiêu đề "Tham quan *cơ sở*" và dải ảnh bo góc từ `img/csvc`, dẫn tới `facilities.html`.
6. **Lịch tập**: 7 nút ngày từ T2 đến CN, mặc định chọn hôm nay. Mỗi dòng gồm giờ, tên lớp, phòng, HLV, "còn X chỗ". Ngày trống hiện "Hôm nay nghỉ, xem ngày khác".
7. **Bảng giá**: 3 thẻ, thẻ giữa nền đen có nhãn "Phổ biến nhất". Mỗi thẻ có giá VND, số tuần, cấp độ, nút "Xem lộ trình" (mở modal, đọc bảng `course_lessons`) và nút "Đăng ký" dẫn tới `auth.html`.
8. **Địa chỉ**: 123 Đường Láng, Đống Đa, Hà Nội · hotline 0900 000 000 · 5:30–22:00 mỗi ngày, kèm Google Maps nhúng.
9. **CTA** (nền cobalt): "BUỔI ĐẦU TIÊN MIỄN PHÍ" và nút dẫn tới `auth.html`. Sau đó là footer.

## 3. Các module

### `loadHomeData(client)` → `Promise<{ courses, schedules, coaches }>`
- Đọc 3 truy vấn song song:
  - `courses`: `is_active = true`
  - `schedules`: `*`
  - `users`: `role = coach`, các cột `id, full_name, avatar_url, specialization`
- Truy vấn nào lỗi thì trả `null` cho khóa đó, không ném lỗi.
- Không truy cập DOM.

### `buildHome(raw, { today })` → `HomeView`
`raw` là kết quả của `loadHomeData`. `today` là số thứ trong tuần từ 0 (CN) đến 6 (T7).

- `plans`: tối đa 3 phần tử.
  - Sắp các khóa đang mở theo giá, lấy khóa rẻ nhất, khóa giữa (chỉ số `floor(n/2)`) và khóa đắt nhất, không trùng nhau.
  - Khi có đủ 3 khóa, phần tử ở giữa có `featured: true`.
  - Mỗi phần tử gồm `{ id, name, price` (ví dụ "2.500.000 ₫")`, weeks, level` (nhãn tiếng Việt)`, featured }`.
  - Nếu `courses` là `null` hoặc rỗng thì trả `null`.
- `days`: luôn đủ 7 phần tử, theo thứ tự T2, T3, T4, T5, T6, T7, CN.
  - Mỗi phần tử gồm `{ dow, label, isToday, rows }`.
  - `rows` sắp theo giờ bắt đầu. Mỗi dòng gồm `{ time` ("06:30–07:30")`, title, room, coach, spotsLeft }`.
  - `spotsLeft = max(0, max_capacity − course.current_students)`. Nếu không tính được thì là `null`.
  - Nếu `schedules` là `null` thì `days` cũng là `null`.
- `coaches`: `{ id, name, specialty, photo, initials }`.
  - `photo` là `null` khi không có `avatar_url`.
  - `initials` lấy chữ cái đầu của từ đầu tiên và từ cuối cùng trong tên, viết hoa. Ví dụ "Nguyễn Văn Nam" thành "NN".
  - Nếu `coaches` là `null` hoặc rỗng thì trả `null`.
- `sessionsPerWeek`: bằng `schedules.length`. Nếu `schedules` là `null` thì là `null`.

### `home.mjs`
Gọi `loadHomeData(supabaseClient)`, rồi `buildHome(..., { today: new Date().getDay() })`, rồi vẽ ra giao diện. Khối nào nhận `null` thì ẩn.

## 4. Kiểm thử
- Chạy bằng `node --test tests/`, test chỉ gọi `buildHome` và `loadHomeData`.
- Giá trị mong đợi trong test là số viết tay, không tính lại theo cách code tính.
- Phần giao diện kiểm bằng screenshot headless ở 3 khổ 375, 768, 1440.
