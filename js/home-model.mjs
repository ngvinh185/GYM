// Pure view-model for the homepage: no DOM, no network. See docs/redesign/SPEC.md §3.

const vnd = new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND" });

const LEVELS = {
  beginner: "Mới bắt đầu",
  intermediate: "Trung cấp",
  advanced: "Nâng cao",
  all_levels: "Mọi cấp độ",
};

function buildPlans(courses) {
  if (!courses || courses.length === 0) return null;
  const sorted = [...courses].sort((a, b) => a.price - b.price);
  const picks = [...new Set([0, Math.floor(sorted.length / 2), sorted.length - 1])].map((i) => sorted[i]);
  return picks.map((c, i) => ({
    id: c.id,
    name: c.course_name,
    price: vnd.format(c.price),
    weeks: c.duration_weeks,
    level: LEVELS[c.level] ?? LEVELS.all_levels,
    featured: picks.length === 3 && i === 1,
  }));
}

const WEEK = [1, 2, 3, 4, 5, 6, 0]; // Monday first; day_of_week uses 0 = Sunday like Date#getDay
const DAY_LABELS = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"];

const hhmm = (t) => String(t).slice(0, 5);

function spotsLeft(slot, course) {
  if (!course || slot.max_capacity == null) return null;
  return Math.max(0, slot.max_capacity - (course.current_students ?? 0));
}

function buildDays(schedules, today, courses, coaches) {
  if (!schedules) return null;
  const courseById = new Map((courses ?? []).map((c) => [c.id, c]));
  const coachById = new Map((coaches ?? []).map((c) => [c.id, c]));
  return WEEK.map((dow) => ({
    dow,
    label: DAY_LABELS[dow],
    isToday: dow === today,
    rows: schedules
      .filter((s) => s.day_of_week === dow)
      .sort((a, b) => String(a.start_time).localeCompare(String(b.start_time)))
      .map((s) => ({
        time: `${hhmm(s.start_time)}–${hhmm(s.end_time)}`,
        title: s.title,
        room: [s.location, s.room_number].filter(Boolean).join(" · "),
        coach: coachById.get(s.coach_id)?.full_name ?? null,
        spotsLeft: spotsLeft(s, courseById.get(s.course_id)),
      })),
  }));
}

function initials(name) {
  const words = String(name ?? "").trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "";
  const first = words[0][0];
  const last = words.length > 1 ? words[words.length - 1][0] : "";
  return (first + last).toLocaleUpperCase("vi");
}

function buildCoaches(coaches) {
  if (!coaches || coaches.length === 0) return null;
  return coaches.map((c) => ({
    id: c.id,
    name: c.full_name,
    specialty: c.specialization ?? null,
    // ui-avatars.com is a generated letters placeholder, not a photo; our own initials card fits the theme
    photo: c.avatar_url && !c.avatar_url.includes("ui-avatars.com") ? c.avatar_url : null,
    initials: initials(c.full_name),
  }));
}

export function buildHome(raw, { today }) {
  return {
    plans: buildPlans(raw.courses),
    days: buildDays(raw.schedules, today, raw.courses, raw.coaches),
    coaches: buildCoaches(raw.coaches),
    sessionsPerWeek: raw.schedules ? raw.schedules.length : null,
  };
}
