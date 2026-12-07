import { test } from "node:test";
import assert from "node:assert/strict";
import { loadCoachDetail } from "../js/coach-detail.mjs";

// In-memory stand-in for the Supabase client: from().select(cols).eq().order() plus maybeSingle().
// It records the columns each table was asked for, and refuses `password_hash` like the live grants do.
function fakeClient(tables, failing = []) {
  const asked = {};
  const client = {
    asked,
    from(table) {
      const filters = [];
      let single = false;
      const builder = {
        select(cols) { asked[table] = cols; return builder; },
        eq(col, val) { filters.push([col, val]); return builder; },
        order() { return builder; },
        maybeSingle() { single = true; return builder; },
        then(resolve) {
          if (failing.includes(table) || /\*|password_hash/.test(asked[table]))
            return resolve({ data: null, error: { message: "permission denied" } });
          const cols = asked[table].split(",").map((c) => c.trim());
          const rows = (tables[table] ?? [])
            .filter((r) => filters.every(([c, v]) => r[c] === v))
            .map((r) => Object.fromEntries(cols.filter((c) => c in r).map((c) => [c, r[c]])));
          return resolve({ data: single ? rows[0] ?? null : rows, error: null });
        },
      };
      return builder;
    },
  };
  return client;
}

const db = {
  users: [
    { id: "k1", role: "coach", full_name: "Lê Minh Khoa", email: "coach.test@gymheart.vn", phone: "0901", password_hash: "x" },
    { id: "k2", role: "coach", full_name: "Võ Ngọc Linh" },
  ],
  courses: [
    { id: "hiit", coach_id: "k1", is_active: true, course_name: "HIIT" },
    { id: "old", coach_id: "k1", is_active: false, course_name: "Cũ" },
    { id: "yoga", coach_id: "k2", is_active: true, course_name: "Yoga" },
  ],
};

test("returns the coach's profile and the active courses they teach", async () => {
  const detail = await loadCoachDetail(fakeClient(db), "k1");
  assert.equal(detail.coach.full_name, "Lê Minh Khoa");
  assert.equal(detail.coach.phone, "0901");
  assert.deepEqual(detail.courses.map((c) => c.id), ["hiit"]);
  assert.equal(detail.error, null);
});

test("never asks for the password hash", async () => {
  const client = fakeClient(db);
  const detail = await loadCoachDetail(client, "k1");
  assert.equal(detail.coach.password_hash, undefined);
  assert.doesNotMatch(client.asked.users, /password_hash|\*/);
});

test("a failed read reports an error instead of an empty coach", async () => {
  const detail = await loadCoachDetail(fakeClient(db, ["courses"]), "k1");
  assert.ok(detail.error);
});
