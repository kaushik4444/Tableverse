'use strict';
// Google's own page (the browser flow): leaving for it, coming back to the same place, a refusal, linking and deleting, on the website and
// in the Android app; and the Account tab with everything about signing in. Google is a stub page: no network.
const assert = require('node:assert/strict');
const { serve, scriptedPage, loadPlaywright, sessionOk, welcome } = require('./harness');
const { chromium } = loadPlaywright();
const games = require('../../games');
let failed = 0;
const test = async (name, fn) => { try { await fn(); console.log('  ok  ' + name); } catch (e) { failed++; console.error('FAIL  ' + name + '\n' + (e.stack || e)); } };
const GOOGLE = 'https://accounts.google.com/o/oauth2/v2/auth?state=s';
const config = () => ({ ok: true, enabled: true, deleteConfirm: true, clientId: 'x.apps.googleusercontent.com', nonce: 'n'.repeat(64), browserFlow: true, appFlow: true });
const visitor = { 'GET /api/auth/session': () => ({ ok: true, authenticated: false, csrfToken: 'c' }) };
const profile = (over = {}) => ({ ok: true, profile: { username: 'aarav', displayName: 'Aarav', email: 'a@b.c', emailVerified: true, hasPassword: true, hasGoogle: false, leaderboardOptIn: false, avatar: '🧙', joinedAt: '2026-12-01T10:00:00Z', ...over },
  stats: { played: 0, wins: 0, perGame: [], streak: { best: 0 }, progress: { account: { level: 1 } }, totals: { played: 0, wins: 0 } } });

(async () => {
  const browser = await chromium.launch();
  /** `signedIn`: an account is connected; otherwise a visitor. Returns what was asked of the server and how often Google was opened. */
  const open = async ({ at = '/', signedIn = true, app = false, me = {}, routes = {}, viewport, back = null } = {}) => {
    const starts = [], google = [], posts = [];
    const keep = (path, answer) => ({ body }) => { posts.push([path, JSON.parse(body || '{}')]); return answer; };
    const srv = await serve({ 'GET /api/auth/session': () => sessionOk({ welcome: false }), 'GET /api/auth/google/config': config,
      ...Object.fromEntries(['login', 'link', 'delete'].flatMap((mode) => ['web', 'app'].flatMap((client) => [0, 1].map((r) => [`GET /api/auth/google/start?mode=${mode}&client=${client}&remember=${r}`, () => { starts.push(`${mode} ${client} ${r}`); return { ok: true, url: GOOGLE }; }])))),
      'GET /api/me/profile': () => profile(me), 'GET /api/me/history?page=1': () => ({ ok: true, items: [], total: 0, pages: 0, page: 1 }),
      'GET /api/auth/devices': () => ({ ok: true, devices: [{ id: 'd1', label: 'Chrome on Linux', current: true, addedAt: '2026-12-01T10:00:00Z', usedAt: '2026-12-20T10:00:00Z' }] }),
      'POST /api/auth/forgot-password': keep('forgot', { ok: true }), 'POST /api/me/delete-account': keep('delete', { ok: true }), ...(signedIn ? {} : visitor), ...routes });
    const { page, ctx } = await scriptedPage(browser, { viewport, messages: [signedIn ? welcome({ id: 'me', name: 'Aarav', username: 'aarav', role: 'user', games: games.list().slice(0, 4) }) : { t: 'authRequired', reason: 'visitor', message: 'Log in to play.' }] });
    await ctx.route('https://accounts.google.com/**', (route) => { google.push(route.request().url()); route.fulfill({ contentType: 'text/html', body: '<h1 id="g">Google</h1>' }); });
    if (app) await page.addInitScript(() => { const ua = navigator.userAgent + ' TableverseApp TableversePush'; Object.defineProperty(navigator, 'userAgent', { get: () => ua }); });
    if (back) await page.addInitScript((b) => { if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); sessionStorage.setItem('tv_google_back', JSON.stringify(b)); } }, back);
    page.setDefaultTimeout(15000);
    await page.goto(srv.url + at);
    return { page, ctx, srv, starts, google, posts, done: async () => { await ctx.close(); srv.server.close(); } };
  };
  const tab = (p) => p.waitForSelector('.account-list .dev-list');

  const all = [
    ...[false, true].map((app) => () => test(`log in ${app ? 'in the Android app' : 'on the website'}: the button opens Google's own page, without Google's script`, async () => {
      const o = await open({ signedIn: false, app }), p = o.page;
      await p.click('[data-act="showLogin"]'); await p.waitForSelector('#googleBrowserBtn'); assert.match(await p.textContent('#googleBrowserBtn'), /Continue with Google/);
      assert.equal(o.google.length, 0, 'nothing is asked of Google before the press');
      await p.check('#loginRemember'); await p.click('#googleBrowserBtn'); await p.waitForSelector('#g');
      assert.deepEqual([o.starts, o.google], [[`login ${app ? 'app' : 'web'} 1`], [GOOGLE]]); await o.done();
    })),
    () => test('signed in: back at the table whose link was opened, not on Home', async () => {
      const o = await open({ at: '/?google=signedin', back: { mode: 'login', hash: '#ABCDEF' } });
      await o.page.waitForFunction(() => location.search === '' && location.hash === '#ABCDEF'); await o.done();
    }),
    () => test('a place to go back to that is not one of ours is ignored', async () => {
      const o = await open({ at: '/?google=signedin', back: { mode: 'login', hash: '//evil.example' } });
      await o.page.waitForFunction(() => location.search === '' && location.hash === ''); await o.done();
    }),
    () => test('a refusal opens the log-in window again with the reason', async () => {
      const o = await open({ signedIn: false }), p = o.page;
      await o.ctx.addCookies([{ name: 'tv_gerr', value: encodeURIComponent('That email already has a Tableverse account.'), url: o.srv.url }]);
      await p.goto(o.srv.url + '/?google=error'); await p.waitForSelector('#auth-overlay .auth-msg[role="alert"]');
      assert.match(await p.textContent('#auth-overlay .auth-msg'), /already has a Tableverse account/); await o.done();
    }),
    () => test('linking ends on the Account tab', async () => {
      const o = await open({ at: '/?google=linked', back: { mode: 'link', hash: '#account' }, me: { hasGoogle: true } });
      await tab(o.page); assert.match(await o.page.textContent('.account-list'), /Linked\. You can also sign in with Google/); await o.done();
    }),
    ...[false, true].map((app) => () => test(`deleting an account that only has Google ${app ? 'in the Android app' : 'on the website'}: Google confirms, then the button deletes`, async () => {
      const o = await open({ at: '/#account', app, me: { hasPassword: false, hasGoogle: true } }), p = o.page;
      await p.click('[data-act="openDeleteAccount"]'); assert.doesNotMatch(await p.textContent('#deleteForm'), /password/i);
      await p.click('#deleteGoogleBtn button'); await p.waitForSelector('#g'); assert.deepEqual(o.starts, [`delete ${app ? 'app' : 'web'} 0`]); assert.equal(o.posts.length, 0);
      await p.goto(o.srv.url + '/?google=delete'); await p.waitForSelector('#deleteForm button[type="submit"]'); await p.waitForTimeout(500);
      assert.equal(o.posts.length, 0, 'coming back deletes nothing'); assert.ok(await p.isVisible('#deleteForm'), 'the question stays');
      await p.click('#deleteForm button[type="submit"]'); await p.waitForSelector('text=Your account has been deleted.'); assert.deepEqual(o.posts, [['delete', { google: true }]]); await o.done();
    })),
    ...[360, 1280].map((width) => () => test(`Account at ${width}px: from the menu and from Settings, with devices, password and Google`, async () => {
      const o = await open({ viewport: { width, height: 800 } }), p = o.page;
      await p.click('[data-act="toggleMenu"]'); await p.click('.menu [data-act="openAccountTab"]'); await tab(p);
      assert.deepEqual(await p.locator('.account-list > .set-h').allTextContents(), ['Signing in', 'Privacy']);
      assert.ok((await p.evaluate(() => document.documentElement.scrollWidth - innerWidth)) <= 0, 'no sideways scroll');
      if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/account-${width}.png`, fullPage: true });
      await p.click('[data-act="changePassword"]'); await p.waitForSelector('text=We sent a link to a@b.c'); assert.deepEqual(o.posts, [['forgot', { email: 'a@b.c' }]]);
      await p.click('[data-act="linkGoogle"]'); await p.waitForSelector('#g'); assert.deepEqual(o.starts, ['link web 0']);
      await p.goto(o.srv.url + '/'); await p.click('[data-act="toggleMenu"]'); await p.click('.menu [data-act="openSettings"]'); await p.click('[data-modal-act="openAccount"]'); await tab(p); await o.done();
    })),
    () => test('an account with only Google is told it has no password', async () => {
      const o = await open({ at: '/#account', me: { hasPassword: false, hasGoogle: true } }); await tab(o.page);
      assert.match(await o.page.textContent('.account-list'), /This account has none: you sign in with Google/); assert.equal(await o.page.locator('[data-act="changePassword"]').count(), 0); await o.done();
    }),
    () => test('Forgot password uses the address in the form, and asks for it there', async () => {
      const o = await open({ signedIn: false }), p = o.page;
      await p.click('[data-act="showLogin"]'); await p.click('[data-act="forgotPassword"]'); await p.waitForSelector('.auth-msg[role="alert"]');
      assert.match(await p.textContent('.auth-msg'), /Type your email first/); assert.equal(await p.evaluate(() => document.activeElement.id), 'loginEmail'); assert.equal(o.posts.length, 0);
      await p.fill('#loginEmail', 'zoe@example.com'); await p.click('[data-act="forgotPassword"]'); await p.waitForSelector('.auth-msg[role="status"]');
      assert.deepEqual(o.posts, [['forgot', { email: 'zoe@example.com' }]]); await o.done();
    }),
  ];
  for (let i = 0; i < all.length; i += 3) await Promise.all(all.slice(i, i + 3).map((t) => t())); // a few at a time: the other suites run beside this one
  await browser.close();
  if (failed) process.exit(1);
})();
