'use strict';
// A single player's game pauses when the ⋯ menu opens, shows "Game paused" with Resume, and a table with two people never pauses.
const assert = require('node:assert/strict');
const { serve, scriptedPage, loadPlaywright, welcome, sessionOk } = require('./harness');
const games = require('../../games');
const E = require('../../games/resourceisles/engine');
const { chromium } = loadPlaywright();

const rng = (seed) => () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
function table({ humans = 1, paused = false } = {}) {
  const players = ['Aarav', 'Bo', 'Cy', 'Di'].map((n, i) => ({ id: i === 0 ? 'me' : 'p' + i, name: n, bot: i >= humans }));
  const g = E.createGame(players, { length: 'classic' }, rng(21));
  const room = { code: 'ABCDEF', gameId: 'resourceisles', hostId: 'me', status: 'playing', options: { length: 'classic' }, visibility: 'public', seats: 4, min: 3, max: 6, seatLabels: null, deadline: null, now: Date.now(), spectators: [], paused,
    members: players.map((p) => ({ id: p.id, name: p.name, bot: !!p.bot, avatar: '🧙', connected: true, ping: null, username: null })) };
  return [welcome({ id: 'me', name: 'Aarav', games: games.list() }), { t: 'state', room, view: E.viewFor(g, 'me') }];
}
const sent = (page, t) => page.evaluate((k) => window.__sent.filter((m) => m.t === k), t);

(async () => {
  const { server, url } = await serve({ 'GET /api/auth/session': () => sessionOk() });
  const browser = await chromium.launch();
  let passed = 0; let failed = 0;
  const test = async (name, fn) => { try { await fn(); passed++; console.log('  ok  ' + name); } catch (e) { failed++; console.error('FAIL  ' + name + '\n' + e.stack); } };
  try {
    await test('a single player opening ⋯ pauses the game, and the overlay offers Resume', async () => {
      const { page, ctx } = await scriptedPage(browser, { messages: table({ humans: 1 }) });
      await page.goto(url + '/');
      await page.waitForSelector('.tb-more-btn', { timeout: 8000 });
      await page.click('.tb-more-btn');
      await page.waitForTimeout(150);
      assert.equal((await sent(page, 'pauseGame')).length, 1, 'the menu sent a pause');
      const next = table({ humans: 1, paused: true });
      await page.evaluate((m) => window.__push(m), next[1]);
      await page.waitForSelector('#pauseOverlay', { timeout: 4000 });
      assert.match(await page.textContent('#pauseOverlay'), /Game paused/);
      await page.click('#pauseOverlay [data-act="resumeGame"]');
      await page.waitForTimeout(150);
      assert.equal((await sent(page, 'resumeGame')).length, 1, 'Resume sent a resume');
      await ctx.close();
    });

    await test('a table with two people never pauses when ⋯ opens', async () => {
      const { page, ctx } = await scriptedPage(browser, { messages: table({ humans: 2 }) });
      await page.goto(url + '/');
      await page.waitForSelector('.tb-more-btn', { timeout: 8000 });
      await page.click('.tb-more-btn');
      await page.waitForTimeout(150);
      assert.equal((await sent(page, 'pauseGame')).length, 0);
      await ctx.close();
    });

    await test('a paused table shows Game paused and nothing to resume while the player is not the one seated', async () => {
      const msgs = table({ humans: 2, paused: true });
      const { page, ctx } = await scriptedPage(browser, { messages: msgs });
      await page.goto(url + '/');
      await page.waitForSelector('#pauseOverlay', { timeout: 8000 });
      assert.match(await page.textContent('#pauseOverlay'), /Game paused/);
      assert.equal(await page.locator('#pauseOverlay [data-act="resumeGame"]').count(), 0);
      await ctx.close();
    });
  } finally { await browser.close(); server.close(); }
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
})();
