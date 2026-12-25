'use strict';
// A spectator joining a running table must not move the table: the pill goes into the top bar, not into the page above it.
const assert = require('node:assert/strict');
const { serve, scriptedPage, loadPlaywright, welcome, sessionOk } = require('./harness');
const games = require('../../games');
const E = require('../../games/resourceisles/engine');
const { chromium } = loadPlaywright();

const names = ['Aarav', 'Bo', 'Cy', 'Di'];
const rng = (seed) => () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
function table(spectators) {
  const players = names.map((n, i) => ({ id: i === 0 ? 'me' : 'p' + i, name: n, bot: i > 0 }));
  const g = E.createGame(players, { length: 'classic' }, rng(21));
  const room = { code: 'ABCDEF', gameId: 'resourceisles', hostId: 'me', status: 'playing', options: { length: 'classic' }, visibility: 'public', seats: 4, min: 3, max: 6, seatLabels: null, deadline: null, now: Date.now(), spectators,
    members: players.map((p) => ({ id: p.id, name: p.name, bot: !!p.bot, avatar: '🧙', connected: true, ping: null, username: null })) };
  return { room, view: E.viewFor(g, 'me') };
}

(async () => {
  const { server, url } = await serve({ 'GET /api/auth/session': () => sessionOk() });
  const browser = await chromium.launch();
  let passed = 0; let failed = 0;
  try {
    for (const viewport of [{ width: 390, height: 844 }, { width: 320, height: 568 }]) {
      const label = `${viewport.width}x${viewport.height}`;
      try {
        const first = table([]);
        const { page, ctx } = await scriptedPage(browser, { viewport, messages: [welcome({ id: 'me', name: 'Aarav', games: games.list() }), { t: 'state', ...first }] });
        await page.goto(url + '/');
        await page.waitForSelector('svg.ri-board', { timeout: 8000 });
        const measure = () => page.evaluate(() => {
          const b = document.querySelector('svg.ri-board').getBoundingClientRect();
          return { top: Math.round(b.top), height: Math.round(b.height), page: document.documentElement.scrollHeight, bar: Math.round((document.querySelector('.ri-seat') || document.body).getBoundingClientRect().top) };
        });
        const before = await measure();
        const joined = table([{ id: 'sp1', name: 'Ivy' }]);
        await page.evaluate((m) => window.__push(m), { t: 'state', ...joined });
        await page.waitForSelector('#watchers:not([hidden])', { timeout: 4000 });
        const after = await measure();
        assert.deepEqual(after, before, `the table moved when a spectator arrived at ${label}`);
        const inBar = await page.evaluate(() => {
          const w = document.getElementById('watchers');
          return !!w && w.parentElement !== document.getElementById('app') && !!w.closest('.wz-top, .ludo-tools, [data-table-tools]');
        });
        assert.equal(inBar, true, `the spectators pill sits in the table's top bar at ${label}`);
        const wide = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
        assert.equal(wide, false, `no sideways scrolling with the pill at ${label}`);
        console.log(`  ok  spectator joining keeps the table still at ${label}`);
        passed++;
        await ctx.close();
      } catch (e) { failed++; console.error(`FAIL  spectator layout at ${label}\n` + e.stack); }
    }
  } finally { await browser.close(); server.close(); }
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
})();
