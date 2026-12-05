import { test } from "node:test";
import assert from "node:assert/strict";
import { buildHome } from "../js/home-model.mjs";

const course = (id, price, extra = {}) => ({
  id,
  course_name: `Khóa ${id}`,
  price,
  duration_weeks: 8,
  level: "beginner",
  current_students: 0,
  max_students: 20,
  ...extra,
});

test("plans: picks the cheapest, middle and most expensive course, middle one featured", () => {
  const courses = [
    course("boxing", 3000000),
    course("giamcan", 2500000),
    course("hiit", 2800000),
    course("tangco", 3500000),
    course("yoga", 1800000),
  ];
  const view = buildHome({ courses, schedules: [], coaches: [] }, { today: 1 });
  assert.deepEqual(
    view.plans.map((p) => [p.id, p.price, p.featured]),
    [
      ["yoga", "1.800.000 ₫", false],
      ["hiit", "2.800.000 ₫", true],
      ["tangco", "3.500.000 ₫", false],
    ],
  );
});

test("plans: two courses show both, none featured; no courses hides the section", () => {
  const two = buildHome(
    { courses: [course("a", 2000000), course("b", 1000000)], schedules: [], coaches: [] },
    { today: 1 },
  );
  assert.deepEqual(two.plans.map((p) => [p.id, p.featured]), [["b", false], ["a", false]]);
  assert.equal(buildHome({ courses: [], schedules: [], coaches: [] }, { today: 1 }).plans, null);
  assert.equal(buildHome({ courses: null, schedules: [], coaches: [] }, { today: 1 }).plans, null);
});

const slot = (id, dow, start, end, extra = {}) => ({
  id,
  course_id: "boxing",
  title: `Lớp ${id}`,
  day_of_week: dow,
  start_time: start,
  end_time: end,
  location: "Tầng 2",
  room_number: "P201",
  max_capacity: 20,
  coach_id: null,
  ...extra,
});

test("days: seven days Monday-first, today flagged, rows sorted by start time", () => {
  const schedules = [
    slot("late", 2, "18:00:00", "19:00:00"),
    slot("early", 2, "06:30:00", "07:30:00"),
    slot("sunday", 0, "08:00:00", "09:00:00"),
  ];
  const view = buildHome({ courses: [], schedules, coaches: [] }, { today: 2 });
  assert.deepEqual(
    view.days.map((d) => [d.label, d.isToday, d.rows.length]),
    [["T2", false, 0], ["T3", true, 2], ["T4", false, 0], ["T5", false, 0], ["T6", false, 0], ["T7", false, 0], ["CN", false, 1]],
  );
  assert.deepEqual(
    view.days[1].rows.map((r) => [r.title, r.time, r.room]),
    [["Lớp early", "06:30–07:30", "Tầng 2 · P201"], ["Lớp late", "18:00–19:00", "Tầng 2 · P201"]],
  );
  assert.equal(view.sessionsPerWeek, 3);
});

test("days: unreadable schedules hide the section", () => {
  const view = buildHome({ courses: [], schedules: null, coaches: [] }, { today: 2 });
  assert.equal(view.days, null);
  assert.equal(view.sessionsPerWeek, null);
});

test("plans: level is shown as a Vietnamese label", () => {
  const view = buildHome(
    { courses: [course("x", 1, { level: "intermediate" })], schedules: [], coaches: [] },
    { today: 1 },
  );
  assert.equal(view.plans[0].level, "Trung cấp");
});
