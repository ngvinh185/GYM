import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const src = readFileSync(new URL('../js/supabase-config.js', import.meta.url), 'utf8');
const b64url = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const jwt = (claims) => `${b64url({ alg: 'HS256' })}.${b64url(claims)}.sig`;

// Load supabase-config.js the way a page does and hand back the accessToken option it registers.
function load(pathname, stored) {
  const store = new Map(stored ? [['gymheart_token', JSON.stringify({ token: stored })]] : []);
  let options;
  const location = { pathname, href: pathname };
  const ctx = {
    location,
    localStorage: { getItem: (k) => store.get(k) ?? null },
    atob: (s) => Buffer.from(s, 'base64').toString('binary'),
    console: { log() {}, error() {} },
    alert() {},
    window: { supabase: { createClient: (_u, _k, o) => ((options = o), {}) } },
  };
  vm.runInNewContext(src, ctx);
  return { accessToken: options.accessToken, location };
}

const valid = jwt({ aud: 'authenticated', exp: Date.now() / 1000 + 3600 });

test('a valid stored token is sent', async () => {
  const { accessToken } = load('/admin-dashboard.html', valid);
  assert.equal(await accessToken(), valid);
});

test('public pages fall back to the anon key without redirecting', async () => {
  const { accessToken, location } = load('/index.html', null);
  assert.equal(await accessToken(), null);
  assert.equal(location.href, '/index.html');
});

test('a dashboard that lost its token goes to login and never sends the request as anon', async () => {
  const { accessToken, location } = load('/admin-dashboard.html', null);
  const pending = Symbol('pending');
  const result = await Promise.race([accessToken(), new Promise((r) => setTimeout(r, 20, pending))]);
  assert.equal(result, pending);
  assert.equal(location.href, 'auth.html');
});
