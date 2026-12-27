'use strict';
// The weekly table challenge card: with no team, asking friends, an invitation in the bell, the rail filling up, and leaving.
const assert = require('node:assert/strict');
const { serve, scriptedPage, loadPlaywright, sessionOk, welcome } = require('./harness');
const { chromium } = loadPlaywright();
const games = require('../../games');

let passed = 0, failed = 0;
async function test(name, fn) { try { await fn(); passed++; console.log('  ok  ' + name); } catch (e) { failed++; console.error('FAIL  ' + name + '\n' + e.stack); } }
const SHOTS = process.env.CHALLENGE_SHOTS;

const friend = (u, name, online) => ({ id: u, username: u, display_name: name, avatar: '🦊', online, playing: null, ping: 40, last_seen: null });
const state = (over = {}) => ({ week: '2026-12-21', endsAt: new Date(Date.now() + 3 * 86400000 - 60000).toISOString(), goal: { title: 'Ten games together', text: 'Finish 10 games with somebody from your team at the table.', target: 10 }, coins: 60, minGames: 2, maxTeam: 8, team: null, invites: [], ...over });
const person = (username, name, played, over = {}) => ({ username, name, avatar: '🧙', played, paid: false, me: false, ...over });
const TEAM = { progress: 6, done: false, members: [person('ann', 'Ann', 6, { me: true }), person('bo', 'Bo', 5), person('cy', 'Cy', 1)], invited: [{ username: 'di', name: 'Di', avatar: '🐼' }] };

(async () => {
  const browser = await chromium.launch();
  const open = async (first, viewport = { width: 390, height: 844 }) => {
    const calls = []; let current = first;
    const post = (path, next) => ({ [`POST /api/me/challenge/${path}`]: () => { current = next; return { ok: true, challenge: next }; } });
    const srv = await serve({
      'GET /api/auth/session': () => sessionOk(),
      'GET /api/me/friends': () => ({ ok: true, friends: [friend('bo', 'Bo', true), friend('cy', 'Cy', false)] }),
      'GET /api/me/friend-requests?direction=incoming': () => ({ ok: true, requests: [] }), 'GET /api/me/friend-requests?direction=outgoing': () => ({ ok: true, requests: [] }),
      'GET /api/me/table-invitations?direction=incoming': () => ({ ok: true, invitations: [] }), 'GET /api/me/table-invitations?direction=outgoing': () => ({ ok: true, invitations: [] }),
      'GET /api/me/challenge': () => ({ ok: true, challenge: current }),
      ...post('invite', state({ team: { ...TEAM, progress: 0, members: [TEAM.members[0]], invited: [{ username: 'bo', name: 'Bo', avatar: '🦊' }] } })),
      ...post('join', state({ team: TEAM })), ...post('leave', state()), ...post('decline', state()),
    });
    const { page, ctx } = await scriptedPage(browser, { viewport, messages: [welcome({ id: 'me', name: 'Ann', games: games.list() })] });
    page.on('request', (r) => { const m = /\/api\/me\/challenge\/(\w+)$/.exec(r.url()); if (m) calls.push([m[1], r.postDataJSON()]); });
    await page.goto(srv.url + '/');
    await page.waitForSelector('.challenge');
    const shot = async (name) => { if (SHOTS) { await page.waitForTimeout(400); const file = { path: `${SHOTS}/${name}-${viewport.width}.png` }; if (name.startsWith('home')) await page.locator('.challenge').screenshot({ ...file, style: '.bottom-nav, .tabbar, nav { visibility: hidden !important; }' }); else await page.screenshot(file); } };
    return { page, calls, shot, done: async () => { await ctx.close(); srv.server.close(); } };
  };

  await Promise.all([
    test('no team: the card says what the week asks for, and "Pick your team" asks the ticked friends', async () => {
      const { page, calls, shot, done } = await open(state());
      const text = await page.textContent('.challenge');
      assert.match(text, /Ten games together/); assert.match(text, /60 coins/); assert.match(text, /3 days left/);
      await shot('home-none');
      await page.click('[data-act="challengeInvite"]');
      assert.equal(await page.isDisabled('#challengeForm [type="submit"]'), true, 'nobody is ticked yet');
      await page.check('#challengeForm [value="bo"]');
      await shot('pick');
      await page.click('#challengeForm [type="submit"]');
      await page.waitForSelector('.ch-team');
      assert.deepEqual(calls, [['invite', { usernames: ['bo'] }]]);
      assert.match(await page.textContent('.challenge'), /Asked: Bo/);
      await done();
    }),
    test('an invitation shows on the card and in the bell; Join puts the player on the team', async () => {
      const { page, calls, shot, done } = await open(state({ invites: [{ id: 'c1', by: 'Bo', username: 'bo', members: 2 }] }));
      await page.waitForSelector('.bell-count');
      assert.equal(await page.textContent('.bell-count'), '1');
      await page.click('[data-act="toggleBell"]');
      assert.match(await page.textContent('.bell-panel'), /Bo\s*wants you on their table challenge team/);
      await shot('bell');
      await page.click('.bell-panel [data-act="challengeJoin"]');
      await page.waitForSelector('.ch-team');
      assert.deepEqual(calls, [['join', { id: 'c1' }]]);
      assert.equal(await page.locator('.bell-count').count(), 0);
      await done();
    }),
    test('a team: one peg for each step done, everybody’s part, and leaving asks first', async () => {
      const { page, calls, shot, done } = await open(state({ team: TEAM }));
      assert.deepEqual([await page.locator('.ch-rail i').count(), await page.locator('.ch-rail i.in').count()], [10, 6]);
      assert.equal(await page.getAttribute('.ch-rail', 'aria-label'), '6 of 10 done');
      assert.deepEqual(await page.locator('.ch-team b').allTextContents(), ['You', 'Bo', 'Cy']);
      await shot('home-team');
      await page.click('[data-act="challengeLeave"]');
      assert.deepEqual(calls, []);
      await page.click('[data-modal-act="challengeLeaveYes"]');
      await page.waitForSelector('.ch-team', { state: 'detached' });
      assert.deepEqual(calls, [['leave', {}]]);
      await done();
    }),
    test('done: the card says so and nobody can be asked any more; on a laptop nothing runs off the side', async () => {
      const { page, shot, done } = await open(state({ team: { ...TEAM, progress: 10, done: true, members: TEAM.members.map((m, i) => ({ ...m, paid: i < 2 })) } }), { width: 1280, height: 800 });
      assert.match(await page.textContent('.challenge'), /Done for this week/);
      assert.match(await page.textContent('.ch-team'), /\+60 coins/);
      assert.equal(await page.locator('[data-act="challengeInvite"]').count(), 0);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
      await shot('home-done');
      await done();
    }),
  ]);
  await browser.close();
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
