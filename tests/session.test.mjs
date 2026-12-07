import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const src = readFileSync(new URL('../js/session.js', import.meta.url), 'utf8');
const b64url = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const jwt = (sub, claims = {}) =>
  `${b64url({ alg: 'HS256' })}.${b64url({ sub, aud: 'authenticated', exp: Date.now() / 1000 + 3600, ...claims })}.sig`;
const login = (id, claims) => ({ token: jwt(id, claims), user: { id, role: id.split('-')[0] } });

// A browser: one localStorage shared by every tab; a write fires `storage` in the other tabs.
function browser() {
  return { store: new Map(), tabs: new Set() };
}

function sharedStorage(b, self) {
  const notify = (key, oldValue, newValue) => {
    for (const tab of b.tabs) if (tab !== self) tab.listeners.forEach((fn) => fn({ key, oldValue, newValue }));
  };
  return {
    getItem: (k) => b.store.get(k) ?? null,
    setItem: (k, v) => {
      const old = b.store.get(k) ?? null;
      b.store.set(k, String(v));
      notify(k, old, String(v));
    },
    removeItem: (k) => {
      if (!b.store.has(k)) return;
      const old = b.store.get(k);
      b.store.delete(k);
      notify(k, old, null);
    },
  };
}

// sessionStorage: one per tab.
function tabStorage() {
  const m = new Map();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
}

// Open a tab: load session.js the way a page does.
function openTab(b, pathname) {
  const location = { pathname, href: pathname, reloaded: false, reload() { this.reloaded = true; } };
  const tab = { listeners: [] };
  b.tabs.add(tab);
  const window = { addEventListener: (type, fn) => type === 'storage' && tab.listeners.push(fn) };
  vm.runInNewContext(src, {
    window, location,
    localStorage: sharedStorage(b, tab),
    sessionStorage: tabStorage(),
    atob: (s) => Buffer.from(s, 'base64').toString('binary'),
  });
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

test('another account signing up in another tab does not sign the admin tab out', async () => {
  const admin = login('admin-1');
  const b = signedIn(admin);
  const adminTab = openTab(b, '/admin-dashboard.html');
  const applicant = login('user-9');
  openTab(b, '/auth.html').session.start(applicant);

  assert.equal(await settle(adminTab.session.token()), admin.token);
  assert.deepEqual({ ...adminTab.session.user() }, admin.user);
  assert.equal(adminTab.location.reloaded, false);
  assert.equal(adminTab.location.href, '/admin-dashboard.html');
  // a tab opened after that login is the new account
  assert.equal(await openTab(b, '/user-dashboard.html').session.token(), applicant.token);
});

test('logging out another account does not sign this tab out', async () => {
  const admin = login('admin-1');
  const b = signedIn(admin);
  const adminTab = openTab(b, '/admin-dashboard.html');
  const coachTab = openTab(b, '/auth.html');
  coachTab.session.start(login('coach-7'));
  coachTab.session.end();
  assert.equal(await settle(adminTab.session.token()), admin.token);
});

test('a public page opened before another account logged in stays anonymous', async () => {
  const b = browser();
  const page = openTab(b, '/services.html');
  openTab(b, '/auth.html').session.start(login('user-3'));
  assert.equal(await page.session.token(), null);
  assert.equal(page.location.href, '/services.html');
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
