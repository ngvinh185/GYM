import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const src = readFileSync(new URL('../js/supabase-config.js', import.meta.url), 'utf8');

test('the Supabase client authenticates every request with the tab session token', async () => {
  let options;
  let token = 'token-of-this-tab';
  vm.runInNewContext(src, {
    gymSession: { token: async () => token },
    localStorage: { getItem: () => null },
    console: { log() {}, error() {} },
    alert() {},
    window: { supabase: { createClient: (_u, _k, o) => ((options = o), {}) } },
  });
  assert.equal(await options.accessToken(), 'token-of-this-tab');
  token = null; // signed out: anon key
  assert.equal(await options.accessToken(), null);
});
