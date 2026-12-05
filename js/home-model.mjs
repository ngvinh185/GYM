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

export function buildHome(raw, { today }) {
  return {
    plans: buildPlans(raw.courses),
  };
}
