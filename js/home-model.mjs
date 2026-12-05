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

function buildDays(schedules, today) {
  if (!schedules) return null;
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
      })),
  }));
}

export function buildHome(raw, { today }) {
  return {
    plans: buildPlans(raw.courses),
    days: buildDays(raw.schedules, today),
    sessionsPerWeek: raw.schedules ? raw.schedules.length : null,
  };
}
