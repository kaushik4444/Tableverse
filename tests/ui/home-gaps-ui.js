'use strict';
// The boxes on Home never touch: whatever is on the page (friends online or not, a planned night), there is ground between two boxes.
// And a row that scrolls sideways can be scrolled with a mouse: it has keys at its ends, which show only when they lead somewhere.
const assert = require('node:assert/strict');
const { serve, scriptedPage, loadPlaywright, sessionOk, welcome } = require('./harness');
const games = require('../../games');
const { chromium } = loadPlaywright();
let failed = 0;
const test = async (name, fn) => { try { await fn(); console.log('  ok  ' + name); } catch (e) { failed++; console.error('FAIL  ' + name + '\n' + (e.stack || e)); } };

(async () => {
  const list = games.list().map((g) => ({ ...g, access: 'on', enabled: true }));
  const soon = (h) => new Date(Date.now() + h * 3600000).toISOString();
  const day = new Date().toISOString().slice(0, 10);
  let friends = [], nights = [];
  const { server, url } = await serve({
    'GET /api/auth/session': () => sessionOk(),
    'GET /api/me/friends': () => ({ ok: true, friends }),
    'GET /api/me/plans': () => ({ ok: true, nights, cups: [] }),
    'GET /api/me/notify': () => ({ ok: true, key: null, prefs: { turn: true, friends: true, invites: true } }),
    'GET /api/me/daily': () => ({ ok: true, daily: { ...require('../../lib/dailyPuzzle').puzzleOf(day), open: true, mine: null, streak: 3, best: 5, friends: [] }, season: { id: 'gifts', name: 'Gifts', endsAt: soon(70), games: 7, need: 12 } }),
    'GET /api/me/challenge': () => ({ ok: true, challenge: { week: day, endsAt: soon(70), goal: { title: 'Ten games together', text: 'Finish 10 games with somebody from your team at the table.', target: 10 }, coins: 60, minGames: 2, max: 6, team: null, invites: [] } }),
  });
  const browser = await chromium.launch();
  const friend = (online) => ({ id: 'f1', username: 'zoe', display_name: 'Zoe', avatar: '🦊', online });
  const night = { id: '11111111-1111-4111-8111-111111111111', gameId: 'ludo', startsAt: soon(26), mine: false, answer: 'asked', host: { username: 'zoe', name: 'Zoe', avatar: '🦊' }, guests: [] };
  const states = { 'no friends': [[], []], 'friends offline': [[friend(false)], []], 'a friend online': [[friend(true)], []], 'a planned night': [[friend(false)], [night]] };
  for (const [name, [f, n]] of Object.entries(states)) for (const width of [390, 820, 1024, 1280, 1920]) await test(`${name}, ${width} wide: ground between all boxes`, async () => {
    friends = f; nights = n;
    const s = await scriptedPage(browser, { viewport: { width, height: 900 }, messages: [welcome({ role: 'user', games: list })] });
    await s.page.goto(url + '/'); await s.page.waitForSelector('.season'); await s.page.waitForSelector('.home-with > *');
    if (n.length) await s.page.waitForSelector('.gn-night');
    const close = await s.page.evaluate(() => {
      const boxes = [...document.querySelectorAll('.home > .plans, .home-pair > *, .home > .friends-strip')].map((e) => ({ name: e.className, r: e.getBoundingClientRect() })).filter((b) => b.r.height > 0);
      const out = [];
      boxes.forEach((a, i) => boxes.slice(i + 1).forEach((b) => {
        const x = Math.max(a.r.left, b.r.left) - Math.min(a.r.right, b.r.right), y = Math.max(a.r.top, b.r.top) - Math.min(a.r.bottom, b.r.bottom);
        if (Math.max(x, y) < 12) out.push(`${a.name} / ${b.name}: ${Math.round(Math.max(x, y))}px`);
      }));
      return boxes.length >= 4 ? out : ['only ' + boxes.length + ' boxes'];
    });
    await s.page.context().close();
    assert.deepEqual(close, []);
  });
  await test('Leaders: the row of games scrolls with the keys at its ends', async () => {
    friends = []; nights = [];
    const s = await scriptedPage(browser, { viewport: { width: 1280, height: 900 }, messages: [welcome({ role: 'user', games: list })] });
    await s.page.goto(url + '/'); await s.page.waitForSelector('.home'); await s.page.click('[data-act="openLeadersPage"]:visible');
    const next = s.page.locator('.rail-key.next'), prev = s.page.locator('.rail-key.prev');
    await next.waitFor({ state: 'visible' }); assert.equal(await prev.isVisible(), false, 'nothing to go back to yet');
    for (let i = 0; i < 12 && await next.isVisible(); i++) { await next.click(); await s.page.waitForTimeout(500); }
    assert.equal(await next.isVisible(), false, 'the end is reached'); assert.equal(await prev.isVisible(), true);
    assert.ok(await s.page.evaluate(() => { const row = document.querySelector('.ld-chips'), last = row.lastElementChild.getBoundingClientRect(), r = row.getBoundingClientRect(); return last.right <= r.right + 1; }), 'the last game is in view');
    await s.page.context().close();
  });
  await test('a friend wears the same hat and outfit in the friends list as on the profile', async () => {
    friends = [{ ...friend(true), hat: 'crown', outfit: 'wear-tux', move: 'spin' }]; nights = [];
    const s = await scriptedPage(browser, { viewport: { width: 1280, height: 900 }, messages: [welcome({ role: 'user', games: list })] });
    await s.page.goto(url + '/'); await s.page.waitForSelector('.home'); await s.page.waitForSelector('.fs-chip');
    const same = (sel) => s.page.evaluate((q) => { const box = document.createElement('span'); box.innerHTML = window.TvAvatars.svg('🦊', '', 'crown', 'wear-tux', 'spin'); const plain = document.createElement('span'); plain.innerHTML = window.TvAvatars.svg('🦊', ''); const strip = (h) => h.replace(/(id|href|url)[="(#]+[^")]*[")]/g, ''); const got = strip(document.querySelector(q).innerHTML); return [got.startsWith(strip(box.innerHTML)), got.startsWith(strip(plain.innerHTML))]; }, sel);
    assert.deepEqual(await same('.fs-chip .social-avatar'), [true, false]);
    await s.page.click('[data-act="openFriendsPage"]:visible'); await s.page.waitForSelector('.social-row .social-avatar');
    assert.deepEqual(await same('.social-row .social-avatar'), [true, false]);
    await s.page.context().close();
  });
  await browser.close(); server.close();
  if (failed) { console.error(failed + ' failed'); process.exit(1); }
  console.log('home gaps: ok'); process.exit(0);
})();
