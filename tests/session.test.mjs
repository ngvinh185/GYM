import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const src = readFileSync(new URL('../js/session.js', import.meta.url), 'utf8');
const b64url = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const jwt = (sub, claims = {}) =>
  `${b64url({ alg: 'HS256' })}.${b64url({ sub, aud: 'authenticated', exp: Date.now() / 1000 + 3600, ...claims })}.sig`;
const login = (id, claims) => ({ token: jwt(id, claims), user: { id, role: id.split('-')[0] } });

// One localStorage, shared by every tab of the browser.
function browser() {
  const store = new Map();
  return {
    store,
    localStorage: {
      getItem: (k) => store.get(k) ?? null,
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: (k) => store.delete(k),
    },
  };
}

// Open a tab: load session.js the way a page does.
function openTab({ localStorage }, pathname) {
  const location = { pathname, href: pathname, reloaded: false, reload() { this.reloaded = true; } };
  const window = {};
  vm.runInNewContext(src, { window, location, localStorage, atob: (s) => Buffer.from(s, 'base64').toString('binary') });
  return { session: window.gymSession, location };
}

// A browser where `auth` was logged in (in some tab) before the page opened.
function signedIn(auth) {
  const b = browser();
  openTab(b, '/auth.html').session.start(auth);
  return b;
}

const PENDING = Symbol('pending');
const settle = (p) => Promise.race([p, new Promise((r) => setTimeout(r, 20, PENDING))]);

test('a dashboard sends the token and user it was opened for', async () => {
  const admin = login('admin-1');
  const { session } = openTab(signedIn(admin), '/admin-dashboard.html');
  assert.equal(await session.token(), admin.token);
  assert.deepEqual({ ...session.user() }, admin.user);
});

test('public pages fall back to the anon key without redirecting', async () => {
  const { session, location } = openTab(browser(), '/index.html');
  assert.equal(await session.token(), null);
  assert.equal(session.user(), null);
  assert.equal(location.href, '/index.html');
});

test('a dashboard whose session was cleared goes to login and sends nothing', async () => {
  const b = signedIn(login('admin-1'));
  const { session, location } = openTab(b, '/admin-dashboard.html');
  openTab(b, '/index.html').session.end(); // logout in another tab
  assert.equal(await settle(session.token()), PENDING);
  assert.equal(location.href, 'auth.html');
  assert.equal(session.user(), null);
});

test('chatbot: after a coach logs in in another tab, the admin tab never sends the coach token', async () => {
  const b = signedIn(login('admin-1'));
  const admin = openTab(b, '/admin-dashboard.html');
  const coach = login('coach-7');
  openTab(b, '/auth.html').session.start(coach);

  assert.equal(await settle(admin.session.token()), PENDING);
  assert.equal(admin.location.reloaded, true);
  assert.equal(await openTab(b, '/coach-dashboard.html').session.token(), coach.token);
});

test('a public page opened before another account logged in stays anonymous', async () => {
  const b = browser();
  const page = openTab(b, '/services.html');
  openTab(b, '/auth.html').session.start(login('user-3'));
  assert.equal(await page.session.token(), null);
  assert.equal(page.location.href, '/services.html');
});

test('user() is null once the stored session belongs to another account', () => {
  const b = signedIn(login('admin-1'));
  const { session } = openTab(b, '/admin-dashboard.html');
  openTab(b, '/auth.html').session.start(login('coach-7'));
  assert.equal(session.user(), null);
});

test('user() is null when the stored profile is not the token owner', () => {
  const b = signedIn(login('admin-1'));
  b.store.set('gymheart_user', JSON.stringify({ id: 'coach-7' }));
  assert.equal(openTab(b, '/admin-dashboard.html').session.user(), null);
});

test('expired and legacy (no aud) tokens are not a session', async () => {
  for (const claims of [{ exp: Date.now() / 1000 - 1 }, { aud: undefined }]) {
    const { session } = openTab(signedIn(login('user-3', claims)), '/user-dashboard.html');
    assert.equal(session.user(), null);
    assert.equal(await settle(session.token()), PENDING);
  }
});

test('the tab that logs in becomes that user', async () => {
  const coach = login('coach-7');
  const { session } = openTab(signedIn(login('admin-1')), '/auth.html');
  assert.deepEqual(session.start(coach), coach.user);
  assert.deepEqual({ ...session.user() }, coach.user);
  assert.equal(await session.token(), coach.token);
});

test('end() signs the tab out', async () => {
  const { session } = openTab(signedIn(login('admin-1')), '/index.html');
  session.end();
  assert.equal(session.user(), null);
  assert.equal(await session.token(), null);
});
