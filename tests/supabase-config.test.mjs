import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const src = readFileSync(new URL('../js/supabase-config.js', import.meta.url), 'utf8');
const b64url = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const jwt = (sub) => `${b64url({ alg: 'HS256' })}.${b64url({ sub, aud: 'authenticated', exp: Date.now() / 1000 + 3600 })}.sig`;

// Load supabase-config.js the way a page does; `store` is localStorage, shared with other tabs.
function load(pathname, token) {
  const store = new Map();
  const setToken = (t) => (t ? store.set('gymheart_token', JSON.stringify({ token: t })) : store.delete('gymheart_token'));
  setToken(token);
  let options;
  const location = { pathname, href: pathname, reloaded: false, reload() { this.reloaded = true; } };
  vm.runInNewContext(src, {
    location,
    localStorage: { getItem: (k) => store.get(k) ?? null },
    atob: (s) => Buffer.from(s, 'base64').toString('binary'),
    console: { log() {}, error() {} },
    alert() {},
    window: { supabase: { createClient: (_u, _k, o) => ((options = o), {}) } },
  });
  return { accessToken: options.accessToken, location, setToken };
}

const PENDING = Symbol('pending');
const settle = (p) => Promise.race([p, new Promise((r) => setTimeout(r, 20, PENDING))]);

test('a dashboard sends the token of the user it was opened for', async () => {
  const admin = jwt('admin-1');
  const { accessToken } = load('/admin-dashboard.html', admin);
  assert.equal(await accessToken(), admin);
});

test('public pages fall back to the anon key without redirecting', async () => {
  const { accessToken, location } = load('/index.html', null);
  assert.equal(await accessToken(), null);
  assert.equal(location.href, '/index.html');
});

test('a dashboard whose session was cleared goes to login and sends nothing', async () => {
  const { accessToken, location, setToken } = load('/admin-dashboard.html', jwt('admin-1'));
  setToken(null); // logout or auth.html in another tab
  assert.equal(await settle(accessToken()), PENDING);
  assert.equal(location.href, 'auth.html');
});

test('a dashboard whose session became another account reloads and never acts as that account', async () => {
  const { accessToken, location, setToken } = load('/admin-dashboard.html', jwt('admin-1'));
  setToken(jwt('coach-7')); // coach logged in in another tab
  assert.equal(await settle(accessToken()), PENDING);
  assert.equal(location.reloaded, true);
});
