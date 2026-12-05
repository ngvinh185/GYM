import { test } from "node:test";
import assert from "node:assert/strict";
import { loadHomeData } from "../js/home-data.mjs";

// In-memory stand-in for the Supabase client: supports from().select().eq() and applies the filters.
function fakeClient(tables, failing = []) {
  return {
    from(table) {
      const filters = [];
      const builder = {
        select() { return builder; },
        eq(col, val) { filters.push([col, val]); return builder; },
        then(resolve) {
          if (failing.includes(table)) return resolve({ data: null, error: { message: "permission denied" } });
          const rows = (tables[table] ?? []).filter((r) => filters.every(([c, v]) => r[c] === v));
          return resolve({ data: rows, error: null });
        },
      };
      return builder;
    },
  };
}

const db = {
  courses: [{ id: "on", is_active: true }, { id: "off", is_active: false }],
  schedules: [{ id: "s1" }, { id: "s2" }],
  users: [{ id: "c1", role: "coach" }, { id: "u1", role: "user" }, { id: "a1", role: "admin" }],
};

test("loads active courses, all schedules and only coaches", async () => {
  const raw = await loadHomeData(fakeClient(db));
  assert.deepEqual(raw.courses.map((c) => c.id), ["on"]);
  assert.deepEqual(raw.schedules.map((s) => s.id), ["s1", "s2"]);
  assert.deepEqual(raw.coaches.map((u) => u.id), ["c1"]);
});

test("a table the visitor cannot read comes back null without failing the others", async () => {
  const raw = await loadHomeData(fakeClient(db, ["schedules"]));
  assert.equal(raw.schedules, null);
  assert.deepEqual(raw.courses.map((c) => c.id), ["on"]);
  assert.deepEqual(raw.coaches.map((u) => u.id), ["c1"]);
});
