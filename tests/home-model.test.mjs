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
