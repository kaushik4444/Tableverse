'use strict';
// Plans with friends on the page: game nights and cups on Home, the sheets that start them, the cup table, and notifications in Settings.
const assert = require('node:assert/strict');
const { serve, scriptedPage, loadPlaywright, sessionOk, welcome } = require('./harness');
const games = require('../../games');
const { chromium } = loadPlaywright();
let failed = 0;
const test = async (name, fn) => { try { await fn(); console.log('  ok  ' + name); } catch (e) { failed++; console.error('FAIL  ' + name + '\n' + (e.stack || e)); } };
const NIGHT = '11111111-1111-4111-8111-111111111111', CUP = '22222222-2222-4222-8222-222222222222';
const people = ['zoe', 'max', 'ida', 'ben'].map((u, i) => ({ id: 'f' + i, username: u, display_name: u[0].toUpperCase() + u.slice(1), avatar: ['🦊', '🐼', '🐸', '🦉'][i], online: i < 2 }));

(async () => {
  const list = games.list().map((g) => ({ ...g, access: 'on', enabled: true }));
  const posts = [];
  let plans = { nights: [], cups: [] }, notify = { key: null, prefs: { turn: true, friends: true, invites: true, daily: true, challenge: true, news: true } }, refuse = null, session = {};
  const post = (path, answer) => ({ body }) => { posts.push([path, JSON.parse(body || '{}')]); return refuse ? { ok: false, error: refuse } : { ok: true, ...answer() }; };
  const { server, url } = await serve({
    'GET /api/auth/session': () => sessionOk(session), 'POST /api/me/release-seen': () => ({ ok: true }), 'POST /api/me/welcome-seen': () => ({ ok: true }), 'GET /api/me/friends': () => ({ ok: true, friends: people }), 'GET /api/me/plans': () => ({ ok: true, ...plans }), 'GET /api/me/notify': () => ({ ok: true, ...notify }),
    ...Object.fromEntries(['nights', 'nights/answer', 'nights/cancel', 'cups', 'cups/answer', 'cups/begin', 'cups/through', 'cups/cancel'].map((p) => [`POST /api/me/${p}`, post(p, () => plans)])),
    'POST /api/me/notify/device': post('device', () => notify), 'POST /api/me/notify/test': post('test', () => ({ waitSeconds: 0 })), 'POST /api/me/notify/off': post('off', () => ({})), 'POST /api/me/notify/prefs': post('prefs', () => ({ ...notify, prefs: { ...notify.prefs, friends: false } })),
  });
  const browser = await chromium.launch();
  const home = async ({ viewport, messages = [], before } = {}) => {
    const s = await scriptedPage(browser, { viewport, messages: [welcome({ role: 'user', games: list }), ...messages] });
    if (before) await s.page.addInitScript(before);
    s.page.setDefaultTimeout(5000);
    await s.page.goto(url + '/'); await s.page.waitForSelector('.home, .lobby', { timeout: 8000 }); return s;
  };
  const shot = (page, n) => (process.env.SHOT ? page.locator(n === 'cup-wait' ? '#app' : /form|notify/.test(n) ? '.modal-sheet' : n === 'ask' ? '.push-ask' : '.plans').first().screenshot({ path: `${process.env.SHOT}-${n}.png` }) : null);
  const guest = (u, answer, me = false) => ({ username: u, name: u[0].toUpperCase() + u.slice(1), avatar: '🦊', answer, me });
  const night = (o) => ({ id: NIGHT, gameId: 'ludo', startsAt: new Date(Date.now() + 26 * 3600000).toISOString(), mine: false, answer: 'asked', host: { username: 'zoe', name: 'Zoe', avatar: '🦊' }, guests: [guest('aarav', 'asked', true), guest('max', 'yes'), guest('ida', 'no')], ...o });

  await test('nothing planned: Home and the Friends page both offer a game night and a tournament', async () => {
    const { page, ctx } = await home();
    await page.waitForSelector('.home .plans [data-act="planNight"]'); assert.equal(await page.locator('.home .plans [data-act="planCup"]').count(), 1);
    await page.click('.home .plans [data-act="planCup"]'); await page.waitForSelector('#planForm'); await page.keyboard.press('Escape'); await page.waitForSelector('#planForm', { state: 'detached' });
    await page.click('.friends-strip .fs-title'); await page.waitForSelector('.plans [data-act="planNight"]'); assert.equal(await page.locator('.plans [data-act="planCup"]').count(), 1);
    await ctx.close();
  });
  await test('without enough friends the same keys say how many it takes and lead to the Friends page', async () => {
    const all = people.splice(0); people.push(all[0]);
    const { page, ctx } = await home({ viewport: { width: 393, height: 659 } });
    try {
      await page.click('.home .plans [data-act="planCup"]'); await page.waitForSelector('[data-modal-act="plansFriends"]');
      assert.match(await page.textContent('.modal-sheet'), /at least 3 friends[\s\S]*You have 1 so far/);
      await page.click('[data-modal-act="plansFriends"]'); await page.waitForSelector('.friends-page .plans');
    } finally { people.splice(0, people.length, ...all); await ctx.close(); }
  });
  await test('planning: a friend has to be picked, the time is sent as a moment, and a refusal keeps what was filled in', async () => {
    const { page, ctx } = await home({ viewport: { width: 360, height: 740 } });
    await page.click('.friends-strip .fs-title'); await page.click('[data-act="planNight"]'); await page.waitForSelector('#planForm');
    assert.ok(await page.isDisabled('#planForm [type="submit"]'));
    const day = await page.evaluate(() => { const d = new Date(Date.now() + 3 * 86400000), p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; });
    await page.selectOption('#planGame', 'ludo'); await page.fill('#planDay', day); await page.fill('#planTime', '19:30'); await page.check('[name="friend"][value="zoe"]');
    await shot(page, 'night-form');
    refuse = 'You can plan 5 game nights at a time.'; posts.length = 0;
    await page.click('#planForm [type="submit"]'); await page.waitForSelector('.plan-error:not([hidden])');
    assert.match(await page.textContent('.plan-error'), /5 game nights/); assert.equal(await page.inputValue('#planTime'), '19:30');
    refuse = null; plans = { nights: [night({ mine: true, answer: 'yes', guests: [guest('zoe', 'asked')] })], cups: [] };
    await page.click('#planForm [type="submit"]'); await page.waitForSelector('#planForm', { state: 'detached' });
    assert.deepEqual(posts[1], ['nights', { gameId: 'ludo', startsAt: await page.evaluate((d) => new Date(`${d}T19:30`).toISOString(), day), usernames: ['zoe'] }]);
    await page.waitForSelector('.gn-night'); assert.match(await page.textContent('.gn-night'), /Coming: you\.[\s\S]*No answer yet: Zoe/);
    await ctx.close();
  });
  await test('asked by a friend: yes or no; when it is time one button goes to the table', async () => {
    plans = { nights: [night()], cups: [] }; posts.length = 0;
    let s = await home({ viewport: { width: 340, height: 700 } });
    await s.page.waitForSelector('.gn-night'); assert.match(await s.page.textContent('.gn-night'), /Ludo[\s\S]*Tomorrow|Ludo[\s\S]*at .*with Zoe/);
    assert.ok(await s.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scroll'); await shot(s.page, 'night-asked');
    await s.page.click('[data-act="nightAnswer"][data-yes]'); await s.page.waitForFunction(() => /You are coming/.test(document.body.textContent)); assert.deepEqual(posts[0], ['nights/answer', { id: NIGHT, yes: true }]);
    await s.ctx.close();
    plans = { nights: [night({ answer: 'yes', startsAt: new Date(Date.now() + 5 * 60000).toISOString() })], cups: [] };
    s = await home(); await s.page.click('[data-act="nightGo"]'); assert.deepEqual(await s.page.evaluate(() => window.__sent.filter((m) => m.t === 'night')), [{ t: 'night', id: NIGHT }]); await s.ctx.close();
  });
  await test('a notification’s link goes straight to the table', async () => {
    const s = await scriptedPage(browser, { messages: [welcome({ role: 'user', games: list })] });
    await s.page.goto(`${url}/#cup=${CUP}`); await s.page.waitForFunction(() => window.__sent.some((m) => m.t === 'cup'), null, { timeout: 6000 });
    assert.equal((await s.page.evaluate(() => window.__sent.find((m) => m.t === 'cup'))).id, CUP); assert.equal(await s.page.evaluate(() => location.hash), ''); await s.ctx.close();
  });
  const cp = (o) => ({ id: CUP, gameId: 'fourinarow', status: 'playing', mine: true, host: 'aarav', answer: 'in', winner: null, players: [{ username: 'aarav', name: 'Aarav', avatar: '🧙', status: 'in', me: true }, ...people.map((p) => ({ username: p.username, name: p.display_name, avatar: p.avatar, status: 'in' }))], play: { round: 2, against: 'max' },
    rounds: [{ name: 'First round', matches: [{ slot: 0, a: 'aarav', b: null, winner: 'aarav', bye: true }, { slot: 1, a: 'max', b: 'zoe', winner: 'max' }, { slot: 2, a: 'ida', b: null, winner: 'ida', bye: true }, { slot: 3, a: 'ben', b: null, winner: 'ben', bye: true }] }, { name: 'Semi-final', matches: [{ slot: 0, a: 'aarav', b: 'max', winner: null }, { slot: 1, a: 'ida', b: 'ben', winner: null }] }, { name: 'Final', matches: [{ slot: 0, a: null, b: null, winner: null }] }], ...o });
  await test('a cup: the knockout, who you play, and sending somebody through; it fits a phone', async () => {
    plans = { nights: [], cups: [cp()] }; posts.length = 0;
    const s = await home({ viewport: { width: 340, height: 700 } });
    await s.page.waitForSelector('.cp-tree'); assert.equal(await s.page.locator('.cp-round').count(), 3); assert.match(await s.page.textContent('.cp-cup'), /You play Max now/);
    assert.ok(await s.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'only the knockout scrolls sideways'); assert.ok(await s.page.evaluate(() => { const c = document.querySelector('.plans').getBoundingClientRect(); return [...document.querySelectorAll('.plans .ch-keys > *')].every((b) => b.getBoundingClientRect().right <= c.right); }), 'every key is inside the card'); await shot(s.page, 'cup-phone');
    await s.page.click('[data-act="cupThrough"]'); await s.page.waitForSelector('[data-modal-act="cupThroughYes"]'); assert.equal(await s.page.locator('[data-modal-act="cupThroughYes"]').count(), 4);
    await s.page.click('[data-modal-act="cupThroughYes"][data-username="ida"]'); await s.page.waitForFunction(() => /next round/.test(document.body.textContent)); assert.deepEqual(posts[0], ['cups/through', { id: CUP, username: 'ida' }]);
    await s.page.click('[data-act="cupGo"]'); assert.ok(await s.page.evaluate(() => window.__sent.some((m) => m.t === 'cup')));
    await s.ctx.close();
    const d = await home({ viewport: { width: 1280, height: 900 } }); await d.page.waitForSelector('.cp-tree'); await shot(d.page, 'cup-desktop'); await d.ctx.close();
  });
  await test('the cup table waits for the opponent and offers nothing that would be refused', async () => {
    const room = { code: 'ABCDEF', gameId: 'fourinarow', hostId: 'me', status: 'lobby', cup: { id: CUP, round: 1 }, options: {}, visibility: 'private', seats: 2, min: 2, max: 2, members: [{ id: 'me', name: 'Aarav', avatar: '🧙', connected: true }], spectators: [], votes: [] };
    const s = await home({ messages: [{ t: 'state', room, view: null }] });
    await s.page.waitForSelector('.cup-wait'); assert.match(await s.page.textContent('.cup-wait'), /as soon as you are both here/);
    for (const act of ['addBot', 'fillBots', 'changeGame', 'start', 'seats']) assert.equal(await s.page.locator(`[data-act="${act}"]`).count(), 0, act); await shot(s.page, 'cup-wait'); await s.ctx.close();
  });

  const fakePush = () => {
    const worker = { state: 'activated' };
    let sub = null; Object.defineProperty(window, 'Notification', { value: { permission: 'default', requestPermission: async () => { window.Notification.permission = 'granted'; return 'granted'; } } });
    const pm = { getSubscription: async () => sub, subscribe: async (o) => { window.__pushKey = o.applicationServerKey.length; sub = { endpoint: 'https://push.example/1', options: {}, toJSON: () => ({ endpoint: 'https://push.example/1', keys: { p256dh: 'p', auth: 'a' } }), unsubscribe: async () => { sub = null; return true; } }; return sub; } };
    const r = { pushManager: pm, active: worker }; Object.defineProperty(navigator, 'serviceWorker', { value: { ready: Promise.resolve(r), register: async () => r, getRegistration: async () => r, addEventListener() {} } }); window.PushManager = function PushManager() {};
  };
  const settings = async (page) => { await page.click('[data-act="toggleMenu"]'); await page.click('[data-act="openSettings"]'); await page.waitForSelector('.modal-sheet .setting-row'); };
  await test('notifications: not offered while the server has no keys', async () => {
    const s = await home({ before: fakePush }); await settings(s.page); await s.page.waitForTimeout(200); assert.equal(await s.page.locator('[data-modal-act="notifyOn"]').count(), 0); await s.ctx.close();
  });
  await test('notifications: a browser that lost its address gets a new one without a question; one that cannot show any is told why', async () => {
    const was = notify; notify = { ...notify, key: 'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8' }; posts.length = 0;
    const s = await home({ before: `(${fakePush})(); window.Notification.permission = 'granted'; localStorage.setItem('tv_push', 'me')` }), p = s.page;
    await p.waitForFunction(() => window.__pushKey === 65); await settings(p); await p.waitForSelector('[data-modal-act="notifyOff"]'); assert.deepEqual(posts.map((x) => x[0]), ['device']); await s.ctx.close();
    const no = await home({ before: () => { delete window.PushManager; } }); await settings(no.page); await no.page.waitForSelector('text=This browser window cannot show them'); await no.ctx.close();
    notify = was;
  });
  await test('notifications: on for this device, each kind has a switch, off again, and logging out ends them', async () => {
    notify = { ...notify, key: 'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8' }; posts.length = 0;
    const s = await home({ before: fakePush }), p = s.page; await settings(p);
    await p.click('[data-modal-act="notifyOn"]'); await p.waitForSelector('[data-modal-act="notifyKind"]'); assert.equal(posts[0][0], 'device'); assert.equal(posts[0][1].subscription.endpoint, 'https://push.example/1'); assert.equal(await p.evaluate(() => window.__pushKey), 65);
    assert.equal(await p.locator('[data-modal-act="notifyKind"]').count(), 6); await shot(p, 'notify');
    await p.click('[data-kind="friends"]'); await p.waitForSelector('[data-kind="friends"][aria-pressed="false"]'); assert.deepEqual(posts[1], ['prefs', { kind: 'friends', on: false }]);
    await p.click('[data-modal-act="notifyTest"]'); await p.waitForSelector('text=Nothing to see?'); assert.deepEqual(posts[2], ['test', { endpoint: 'https://push.example/1' }]);
    await p.click('[data-modal-close]'); await p.click('[data-act="toggleMenu"]').catch(() => {}); if (!await p.locator('[data-act="logout"]').isVisible()) await p.click('[data-act="toggleMenu"]');
    await p.click('[data-act="logout"]'); await p.waitForFunction(() => /Logged out/.test(document.body.textContent), null, { timeout: 6000 }); assert.deepEqual(posts.filter((x) => x[0] === 'off'), [['off', { endpoint: 'https://push.example/1' }]]);
    await s.ctx.close();
  });
  // The real public/sw.js and the browser's own check for an active worker. Only the permission question and the push service are stand-ins.
  const realWorker = () => {
    Object.defineProperty(window, 'Notification', { value: { permission: 'default', requestPermission: async () => 'granted' } });
    const real = PushManager.prototype.subscribe; window.__subs = 0; window.__logs = [];
    PushManager.prototype.subscribe = async function subscribe(o) {
      try { await real.call(this, o); } catch (e) { if (/no active/i.test(e.message)) throw e; } // no push service in a test browser: that refusal is expected
      window.__subs++; return { endpoint: 'https://push.example/real', options: {}, toJSON: () => ({ endpoint: 'https://push.example/real', keys: { p256dh: 'p', auth: 'a' } }) };
    };
    const warn = console.warn; console.warn = (...a) => { window.__logs.push(a); warn(...a); };
  };
  const real = async () => { posts.length = 0; const s = await home({ before: realWorker }); await s.page.waitForSelector('.push-ask'); return s; };
  await test('the worker is served from the root, becomes active, and the first visit subscribes', async () => {
    const s = await real(), p = s.page; await p.click('.push-ask [data-act="notifyOn"]'); await p.waitForSelector('.push-ask', { state: 'detached' });
    assert.deepEqual(posts.map((x) => x[0]), ['device']); assert.deepEqual(await p.evaluate(async () => { const r = await navigator.serviceWorker.getRegistration('/'); return [new URL(r.scope).pathname, new URL(r.active.scriptURL).pathname, r.active.state]; }), ['/', '/sw.js', 'activated']); await s.ctx.close();
  });
  await test('notifications turn on again after the site data was cleared while the page stayed open', async () => {
    const s = await real(), p = s.page; await p.evaluate(async () => { await navigator.serviceWorker.register('/sw.js'); window.__old = await navigator.serviceWorker.ready; });
    const cdp = await s.ctx.newCDPSession(p); await cdp.send('Storage.clearDataForOrigin', { origin: url, storageTypes: 'service_workers,cache_storage' });
    await p.waitForFunction(() => !window.__old.active); assert.equal(await p.evaluate(async () => (await navigator.serviceWorker.ready) === window.__old), true, 'the browser still names the removed one as ready');
    await p.click('.push-ask [data-act="notifyOn"]'); await p.waitForSelector('.push-ask', { state: 'detached' });
    assert.equal(await p.evaluate(() => window.__subs), 1); assert.deepEqual(posts.map((x) => x[0]), ['device']); await s.ctx.close();
  });
  await test('a worker that cannot be installed is said in plain words, logged, and can be tried again', async () => {
    const s = await real(), p = s.page; await s.ctx.route('**/sw.js', (r) => r.fulfill({ status: 404, body: '' }));
    await p.click('.push-ask [data-act="notifyOn"]'); await p.waitForSelector('text=Notifications could not start. Reload the page and try again.');
    assert.equal(posts.length, 0, 'the server is told nothing'); assert.equal(await p.locator('.push-ask').count(), 1, 'the offer stays');
    const logs = await p.evaluate(() => window.__logs.filter((l) => /^\[push\]/.test(l[0]))); assert.equal(logs.length, 1); assert.equal(logs[0][0], '[push] service worker failed'); assert.match(logs[0][1].error, /404|sw\.js/); assert.ok(!JSON.stringify(logs).includes(notify.key), 'no key in the log');
    await s.ctx.unroute('**/sw.js'); await p.click('.push-ask [data-act="notifyOn"]'); await p.waitForSelector('.push-ask', { state: 'detached' }); assert.deepEqual(posts.map((x) => x[0]), ['device']); await s.ctx.close();
  });
  await test('Home asks once: "Not now" is respected, "Turn on" turns them on', async () => {
    posts.length = 0; const s = await home({ before: fakePush }), p = s.page; await p.waitForSelector('.push-ask'); await shot(p, 'ask');
    await p.click('[data-act="notifyLater"]'); await p.waitForSelector('.push-ask', { state: 'detached' }); assert.match(await p.evaluate(() => localStorage.getItem('tv_push_ask')), /^1:\d+$/); assert.equal(posts.length, 0);
    await p.evaluate(() => localStorage.setItem('tv_push_ask', '1:1')); await p.click('[data-act="toggleMenu"]'); await p.waitForSelector('.push-ask'); await p.keyboard.press('Escape');
    await p.click('.push-ask [data-act="notifyOn"]'); await p.waitForSelector('.push-ask', { state: 'detached' }); assert.equal(posts[0][0], 'device'); await s.ctx.close();
  });
  for (const [name, answer, viewport] of [['the welcome of a new player', { welcome: true, releaseSeen: null }, { width: 390, height: 844 }], ['the window after a release', { releaseSeen: '2026-01-01' }, { width: 360, height: 640 }], ['the window after a release on a computer', { releaseSeen: '2026-01-01' }, { width: 1280, height: 800 }]]) await test(`${name} has the button, and it turns them on there`, async () => {
    session = answer; posts.length = 0; const s = await home({ before: fakePush, viewport }), p = s.page; await p.waitForSelector('.push-line'); await p.waitForTimeout(500);
    const key = await p.locator('.push-line button').boundingBox(); assert.ok(key.y + key.height <= viewport.height, 'the button is seen without scrolling');
    if (process.env.SHOT) await p.screenshot({ path: `${process.env.SHOT}-line-${viewport.width}.png` });
    const close = p.locator('#modal-overlay .row button').last(); await close.scrollIntoViewIfNeeded(); const box = await close.boundingBox(); assert.ok(box.y + box.height <= viewport.height, 'the closing button can be reached');
    await p.click('.push-line [data-modal-act="pushOn"]'); await p.waitForSelector('.push-done'); assert.equal(await p.locator('.push-line').count(), 0); assert.equal(posts[0][0], 'device'); assert.equal(await p.locator('#modal-overlay').count(), 1, 'the window stays open');
    await close.click(); await p.waitForSelector('#modal-overlay', { state: 'detached' }); assert.equal(await p.locator('.push-ask').count(), 0, 'Home does not ask again');
    await p.click('[data-act="toggleMenu"]'); await p.click('[data-act="openWhatsNew"]'); await p.waitForSelector('#modal-overlay .wn-release'); assert.equal(await p.locator('.push-line').count(), 0, 'nothing to ask any more'); await s.ctx.close(); session = {};
  });
  await test('What’s new in the menu has the button too, also after "Not now" on Home, and not where the server cannot send', async () => {
    const open = async () => { const s = await home({ before: fakePush }); await s.page.evaluate(() => localStorage.setItem('tv_push_ask', `3:${Date.now()}`)); await s.page.waitForTimeout(300); await s.page.click('[data-act="toggleMenu"]'); await s.page.click('[data-act="openWhatsNew"]'); await s.page.waitForSelector('#modal-overlay .wn-release'); return s; };
    const s = await open(); await s.page.waitForSelector('.push-line'); if (process.env.SHOT) await s.page.screenshot({ path: `${process.env.SHOT}-line-menu.png` }); await s.ctx.close();
    const was = notify; notify = { ...notify, key: null, app: false }; const none = await open(); assert.equal(await none.page.locator('.push-line').count(), 0); await none.ctx.close(); notify = was;
  });
  await test('in the Android app the page asks the app, and the app’s own answer counts', async () => {
    const app = (state) => `(() => { const ua = navigator.userAgent + ' TableverseApp TableversePush'; Object.defineProperty(navigator, 'userAgent', { get: () => ua }); window.__state = '${state}'; })()`;
    const answer = (p, d) => p.evaluate((x) => window.dispatchEvent(new CustomEvent('tv-app-push', { detail: x })), d);
    notify = { ...notify, key: null, app: true }; posts.length = 0;
    const s = await home({ before: app('off') }), p = s.page; await p.waitForTimeout(300); await answer(p, { state: 'off' }); await p.waitForSelector('.push-ask'); assert.match(await p.textContent('.push-ask'), /on this phone/);
    await p.click('.push-ask [data-act="notifyOn"]'); await p.waitForTimeout(200); await answer(p, { state: 'on', id: 'cXyZ0123456789_-AbCdEf' }); await p.waitForSelector('.push-ask', { state: 'detached' });
    assert.deepEqual(posts[0], ['device', { subscription: { app: 'android', id: 'cXyZ0123456789_-AbCdEf' } }]);
    await answer(p, { open: '#news' }); await p.waitForSelector('#modal-overlay'); await s.ctx.close();
    notify = { ...notify, key: 'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8', app: false };
  });
  await test('the server hears when nobody looks at the page', async () => {
    const s = await home(); await s.page.evaluate(() => { Object.defineProperty(document, 'hidden', { value: true, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); });
    assert.deepEqual(await s.page.evaluate(() => window.__sent.filter((m) => m.t === 'away')), [{ t: 'away', on: true }]); await s.ctx.close();
  });
  await browser.close(); server.close(); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
