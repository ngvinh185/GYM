// Hồ sơ đầy đủ của một HLV và các khóa học đang mở do HLV đó dạy, đọc qua Supabase client của trang.
// Không bao giờ chọn password_hash (quyền cột chặn nó, và "*" sẽ làm cả câu bị từ chối).

const COACH_COLUMNS =
  "id, email, full_name, phone, avatar_url, date_of_birth, gender, address, is_active, " +
  "bio, specialization, years_of_experience, certification, created_at";
const COURSE_COLUMNS =
  "id, course_name, level, price, duration_weeks, current_students, max_students, " +
  "start_date, end_date, schedule_description";

// { coach, courses, error }: error khác null khi một trong hai lần đọc thất bại.
export async function loadCoachDetail(client, coachId) {
  const [coach, courses] = await Promise.all([
    client.from("users").select(COACH_COLUMNS).eq("id", coachId).maybeSingle(),
    client
      .from("courses")
      .select(COURSE_COLUMNS)
      .eq("coach_id", coachId)
      .eq("is_active", true)
      .order("start_date", { ascending: true }),
  ]);
  return {
    coach: coach.data ?? null,
    courses: courses.data ?? [],
    error: coach.error ?? courses.error ?? null,
  };
}
