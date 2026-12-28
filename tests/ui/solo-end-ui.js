'use strict';
// A one-seat game that is still playing: the seated player's toolbar button says "End game" and sends the end-game flag.
// A spectator at the same table keeps the ordinary leave button, since ending the game is not theirs to do.
const assert = require('node:assert/strict');
const { serve, scriptedPage, loadPlaywright, welcome, sessionOk, tableMessages } = require('./harness');
const games = require('../../games');
const { chromium } = loadPlaywright();
let passed = 0; let failed = 0;
async function test(name, fn) { try { await fn(); passed++; console.log('  ok  ' + name); } catch (e) { failed++; console.error('FAIL  ' + name + '\n' + e.stack); } }
const rng = (seed) => () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

function soloTable(spectating) {
  const def = games.get('memorymatch');
  const players = [{ id: 'me', name: 'Ann', avatar: '🧙' }];
  const g = def.create(players, { size: '4x4', timeLimit: 'off' }, rng(3));
  const room = { code: 'SOLO02', gameId: 'memorymatch', hostId: 'me', status: 'playing', options: { size: '4x4' }, visibility: 'private', seats: 1, min: 1, max: 4, seatLabels: null, deadline: null, now: Date.now(), spectators: spectating ? [{ id: 'me', name: 'Ann' }] : [],
    members: [{ id: 'host', name: 'Host', bot: false, avatar: '🦊', connected: true }] };
  if (!spectating) room.members = [{ id: 'me', name: 'Ann', bot: false, avatar: '🧙', connected: true }];
  return { room, view: JSON.parse(JSON.stringify(g.view(spectating ? 'host' : 'me'))) };
}

(async () => {
  const srv = await serve({ 'GET /api/auth/session': () => sessionOk() });
  const browser = await chromium.launch();
  try {
    await test('the seated solo player sees "End game", and its click sends the end-game flag', async () => {
      const { room, view } = soloTable(false);
      const { page, ctx } = await scriptedPage(browser, { viewport: { width: 390, height: 844 }, messages: [welcome({ id: 'me', name: 'Ann', games: games.list() }), { t: 'state', room, view }] });
      await page.goto(srv.url + '/');
      await page.waitForSelector('.mm', { timeout: 12000 });
      const btn = page.locator('[data-act="leave"]').first();
      assert.equal((await btn.textContent()).trim(), 'End game');
      await btn.click();
      await page.waitForFunction(() => window.__sent.some((m) => m.t === 'leave'), null, { timeout: 5000 });
      const sent = await page.evaluate(() => window.__sent.filter((m) => m.t === 'leave'));
      assert.deepEqual(sent, [{ t: 'leave', endGame: true }]);
      await ctx.close();
    });

    await test('a spectator at the same one-seat table keeps the ordinary leave button', async () => {
      const { room, view } = soloTable(true);
      const { page, ctx } = await scriptedPage(browser, { viewport: { width: 390, height: 844 }, messages: [welcome({ id: 'me', name: 'Ann', games: games.list() }), { t: 'state', room, view }] });
      await page.goto(srv.url + '/');
      await page.waitForSelector('[data-table-tools]', { timeout: 12000 });
      const labels = await page.$$eval('[data-act="leave"]', (els) => els.map((e) => e.textContent.trim()));
      assert.ok(labels.length >= 1, 'a leave button is shown');
      assert.ok(!labels.includes('End game'), 'a spectator is not offered End game: ' + JSON.stringify(labels));
      await ctx.close();
    });
    await test('a game ended early shows "Game ended", not "Game over"', async () => {
      const msgs = tableMessages('memorymatch', [{ name: 'Aarav' }, { name: 'Bo' }]);
      const room = msgs[1].room;
      room.status = 'finished';
      room.outcome = { id: 'o2', winners: [], sinceMs: 0, playMs: 0, xp: [], endedEarly: true };
      const { page, ctx } = await scriptedPage(browser, { messages: msgs });
      await page.goto(srv.url + '/');
      await page.waitForFunction(() => /Game ended/.test(document.body.innerText), null, { timeout: 15000 });
      assert.ok(!/Game over/.test(await page.evaluate(() => document.body.innerText)), 'an early end is not reported as a normal finish');
      assert.equal(await page.locator('.end-pop').count(), 0, 'whoever ended the game does not wait for the winner message');
      assert.ok(await page.isVisible('.end-actions'), 'the result and its buttons are there at once');
      await ctx.close();
    });

    for (const gameId of ['memorymatch', 'sudoku', 'fallingblocks']) {
      await test(`${gameId}: an early end shows "Game ended" on its own result sheet, without a crash`, async () => {
        // The real adapter: play a few moves, end the game as the server does, then render the finished table
        const def = games.get(gameId);
        const players = [{ id: 'me', name: 'Ann', avatar: '🧙' }];
        const opts = Object.fromEntries((def.options || []).filter((o) => o.default !== undefined).map((o) => [o.key, o.default]));
        const g = def.create(players, { ...opts, timeLimit: 'off' }, rng(9));
        for (let i = 0; i < 4 && !g.isOver(); i++) { const w = [].concat(g.awaiting() || []); if (!w.length) break; g.act(w[0], g.botAction(w[0])); }
        g.endEarly();
        assert.ok(g.isOver(), gameId + ' is over after an early end');
        const room = { code: 'SOLOEND', gameId, hostId: 'me', status: 'finished', options: opts, visibility: 'private', seats: 1, min: 1, max: def.seats.max, seatLabels: null, deadline: null, now: Date.now(), spectators: [],
          outcome: { id: 'oe', winners: [], sinceMs: 0, playMs: 0, xp: [], endedEarly: true },
          members: [{ id: 'me', name: 'Ann', bot: false, avatar: '🧙', connected: true }] };
        const { page, ctx } = await scriptedPage(browser, { viewport: { width: 390, height: 844 }, messages: [welcome({ id: 'me', name: 'Ann', games: games.list() }), { t: 'state', room, view: JSON.parse(JSON.stringify(g.view('me'))) }] });
        const errors = [];
        page.on('pageerror', (e) => errors.push(e.message));
        await page.goto(srv.url + '/');
        await page.waitForFunction(() => /Game ended/.test(document.body.innerText), null, { timeout: 15000 });
        const text = await page.evaluate(() => document.body.innerText);
        assert.ok(!/Loading the game/.test(text), 'the table is not stuck loading');
        assert.ok(!/Out of lives|wins|won!/.test(text), 'no winner or lives message for an early end');
        if (gameId === 'memorymatch') assert.ok(!/Every pair found/.test(text), 'an early end never says every pair was found');
        assert.deepEqual(errors, [], 'no page errors: ' + errors.join('; '));
        await ctx.close();
      });
    }

  } finally { await browser.close(); srv.server.close(); }
  console.log(`\nsolo end UI: ${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
})().catch((e) => { console.error(e); process.exit(1); });
