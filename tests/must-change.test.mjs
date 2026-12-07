import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { inventory } from './write-sites.mjs';

// Load supabase-config.js as a page does and take its window.mustChange.
function loadMustChange() {
  const window = { supabase: { createClient: () => ({}) } };
  vm.runInNewContext(readFileSync(new URL('../js/supabase-config.js', import.meta.url), 'utf8'), {
    window,
    gymSession: { token: async () => null },
    localStorage: { getItem: () => null },
    console: { log() {}, error() {} },
    alert() {},
  });
  return window.mustChange;
}

// A supabase-js write chain: `.select(columns)` resolves to what PostgREST answers.
const write = (result) => {
  const query = { selected: null, select(cols) { query.selected = cols; return Promise.resolve(result); } };
  return query;
};

test('a write that changed rows resolves { data } with those rows, reading back only id', async () => {
  const mustChange = loadMustChange();
  const rows = [{ id: 'c1' }];
  const query = write({ data: rows, error: null });
  const { data, error } = await mustChange(query);
  assert.equal(error, null);
  assert.equal(data, rows);
  assert.equal(query.selected, 'id');
});

test('a write RLS filtered to zero rows resolves { error }', async () => {
  const mustChange = loadMustChange();
  const { data, error } = await mustChange(write({ data: [], error: null }));
  assert.equal(data, null);
  assert.match(error.message, /Không có quyền/);
});

test('a write that failed resolves its own error', async () => {
  const mustChange = loadMustChange();
  const error = { message: 'permission denied for table users', code: '42501' };
  assert.equal((await mustChange(write({ data: null, error }))).error, error);
});

test('every update/delete/upsert in the pages is wrapped in mustChange or skipped with a reason', () => {
  const unhandled = inventory().filter((s) => s.status === 'UNHANDLED');
  assert.deepEqual(unhandled, []);
});
