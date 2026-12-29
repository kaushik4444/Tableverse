'use strict';
// The game-over card shows what this game was worth: the coins it paid, the new balance, the badges it newly earned, and a way to the
// Shop. Nothing is shown when the server sends no rewards (guests, and games that paid nothing).
const assert = require('node:assert/strict');
const { serve, scriptedPage, loadPlaywright, welcome, sessionOk } = require('./harness');
const games = require('../../games');
const { chromium } = loadPlaywright();
let passed = 0; let failed = 0;
async function test(name, fn) { try { await fn(); passed++; console.log('  ok  ' + name); } catch (e) { failed++; console.error('FAIL  ' + name + '\n' + e.stack); } }

// A finished two-player Tic-Tac-Toe table as seen by 'me', with a rating row for each player (the same shape the other game-over tests use).
function finishedTable() {
  const def = games.get('tictactoe');
  const players = [{ id: 'me', name: 'Aarav', avatar: '🧙' }, { id: 'p1', name: 'Bo', avatar: '🦊' }];
  const g = def.create(players, { timeLimit: 'off' }, () => 0.5);
  for (let i = 0; i < 200 && !g.isOver(); i++) {
    const w = [].concat(g.awaiting() || []);
    if (!w.length) break;
    g.act(w[0], g.botAction(w[0]));
  }
  const at = Date.now() - 60000;
  const xp = players.map((p, i) => ({ seat: i, id: p.id, name: p.name, saved: true, isBot: false, timeXp: 10, gameXp: 5, total: 15, minutes: 1, penalised: false }));
  const room = { code: 'ENDRWD', gameId: 'tictactoe', hostId: 'p1', status: 'finished', options: {}, visibility: 'private', seats: 2, min: 2, max: 2, seatLabels: null, deadline: null, now: Date.now(), spectators: [],
    outcome: { id: at, winners: [{ id: 'p1', name: 'Bo' }], sinceMs: 60000, at, xp },
    members: players.map((p) => ({ id: p.id, name: p.name, bot: false, avatar: p.avatar, connected: true })) };
  return { at, messages: [welcome({ id: 'me', name: 'Aarav', games: games.list() }), { t: 'state', room, view: JSON.parse(JSON.stringify(g.view('me'))) }] };
}

(async () => {
  const srv = await serve({ 'GET /api/auth/session': () => sessionOk() });
  const browser = await chromium.launch();
  try {
    await test('the card shows the coins from this game, the new total, each new badge and an Open the Shop button', async () => {
      const { at, messages } = finishedTable();
      const { page, ctx } = await scriptedPage(browser, { viewport: { width: 390, height: 844 }, messages });
      await page.goto(srv.url + '/');
      await page.waitForSelector('.end-xp', { timeout: 12000 });
      const rewards = { coins: 25, total: 340, badges: [{ id: 'games-10', name: 'Regular', text: 'Finish 10 games', coins: 20 }] };
      await page.evaluate((m) => window.__push(m), { t: 'gameTotals', code: 'ENDRWD', id: at, ratings: {}, pending: false, rewards });
      await page.waitForSelector('.end-coins', { timeout: 5000 });
      const text = await page.textContent('.end-gains');
      assert.match(text, /\+25 coins from this game/);
      assert.match(text, /340/);
      assert.match(text, /New badge/);
      assert.match(text, /Regular/);
      assert.match(text, /\+20 coins/);
      await ctx.close();
    });

    await test('one order for every game: who won, what you earned, then the rest, with the actions in view; the table can be looked at', async () => {
      for (const [w, h] of [[390, 664], [360, 640], [1440, 900], [667, 375]]) {
        const { at, messages } = finishedTable();
        const { page, ctx } = await scriptedPage(browser, { viewport: { width: w, height: h }, messages });
        await page.goto(srv.url + '/');
        await page.waitForSelector('.end-xp', { timeout: 12000, state: 'attached' });
        const q = { rated: true, reason: null, matchDelta: 18, monthDelta: 18, monthRating: 1040, lifetimeRating: 1180, bestRating: 1204 };
        await page.evaluate((m) => window.__push(m), { t: 'gameTotals', code: 'ENDRWD', id: at, ratings: { me: q, p1: { ...q, matchDelta: -18 } }, pending: false, rewards: { coins: 25, total: 340, badges: [] } });
        await page.waitForSelector('.end-rate', { timeout: 5000, state: 'attached' });
        await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running' || a.effect.getTiming().iterations === Infinity)); // the sheet has arrived
        const r = await page.evaluate(() => {
          const y = (s) => { const e = document.querySelector(s); return e ? e.getBoundingClientRect() : null; }, foot = y('.end-foot');
          return { rate: document.querySelector('.end-rate').textContent, top: y('.end-top').top, title: y('.end-title').bottom, gains: y('.end-gains').top, foot: foot.bottom, tall: innerHeight, sheets: document.querySelectorAll('.end-sheet').length, gainsN: document.querySelectorAll('.end-gains').length,
            leave: document.querySelectorAll('.end-sheet [data-act="endLeave"]').length, wide: document.documentElement.scrollWidth > innerWidth + 1,
            stick: [...document.querySelectorAll('.end-tile, .end-foot button, .end-peek')].filter((e) => e.scrollWidth > e.clientWidth + 1).length };
        });
        assert.match(r.rate, /\+18 rating.*1180 now/);
        assert.equal(r.sheets, 1); assert.equal(r.gainsN, 1); assert.equal(r.leave, 1, 'one way to leave');
        assert.ok(r.foot <= r.tall + 1, `the actions are on screen at ${w}x${h}`);
        assert.ok(w < 600 ? r.gains >= r.title : r.gains < r.title, `what you earned is under the winner on a phone and beside them on a wide screen (${w})`);
        assert.equal(r.wide, false); assert.equal(r.stick, 0, 'no text runs out of its tile');
        await page.click('.end-peek');
        assert.equal(await page.isVisible('.end-sheet'), false);
        await page.click('.end-back');
        assert.equal(await page.isVisible('.end-sheet'), true);
        assert.equal(await page.locator('.end-back').count(), 0);
        await ctx.close();
      }
    });

    await test('no rewards from the server: the card says so in words, and a game that paid nothing says why', async () => {
      const { at, messages } = finishedTable();
      const { page, ctx } = await scriptedPage(browser, { viewport: { width: 390, height: 844 }, messages });
      await page.goto(srv.url + '/');
      await page.waitForSelector('.end-xp', { timeout: 12000 });
      await page.evaluate((id) => window.__push({ t: 'gameTotals', code: 'ENDRWD', id, ratings: {}, pending: false, rewards: null }), at);
      await page.waitForFunction(() => !document.querySelector('.xp-status'), null, { timeout: 5000 });
      assert.match(await page.textContent('.end-coins'), /could not be counted.*Shop/);
      assert.equal(await page.locator('.end-coins').count(), 1, 'one coins line, however many answers came');
      await ctx.close();
      const again = finishedTable();
      const two = await scriptedPage(browser, { viewport: { width: 390, height: 844 }, messages: again.messages });
      await two.page.goto(srv.url + '/');
      await two.page.waitForSelector('.end-coins', { timeout: 12000 });
      assert.match(await two.page.textContent('.end-coins'), /Counting your coins/);
      await two.page.evaluate((id) => window.__push({ t: 'gameTotals', code: 'ENDRWD', id, ratings: {}, pending: false, rewards: { coins: 0, total: 90, today: 100, cap: 100, badges: [] } }), again.at);
      await two.page.waitForFunction(() => /No coins from this game/.test(document.querySelector('.end-coins').textContent), null, { timeout: 5000 });
      assert.match(await two.page.textContent('.end-coins'), /today’s limit of 100 coins/);
      await two.ctx.close();
    });

    await test('the Shop button leaves the finished table, then opens the shop (it asks the server for the shop)', async () => {
      const { at, messages } = finishedTable();
      const { page, ctx } = await scriptedPage(browser, { viewport: { width: 390, height: 844 }, messages });
      await page.goto(srv.url + '/');
      await page.waitForSelector('.end-xp', { timeout: 12000 });
      await page.evaluate((id) => window.__push({ t: 'gameTotals', code: 'ENDRWD', id, ratings: {}, pending: false, rewards: { coins: 10, total: 10, badges: [] } }), at);
      await page.waitForSelector('.end-shop', { timeout: 5000 });
      const asked = page.waitForRequest((r) => r.url().includes('/api/me/shop'), { timeout: 5000 });
      await page.click('.end-shop');
      // the Shop only shows away from a table: the button leaves first, and the page opens once the server confirms
      await page.waitForFunction(() => window.__sent.some((m) => m.t === 'leave'), null, { timeout: 5000 });
      await page.evaluate(() => window.__push({ t: 'left' }));
      await asked;
      await page.waitForSelector('.wd-shop, [aria-label="Shop"]', { timeout: 5000 });
      await ctx.close();
    });
  } finally {
    await browser.close();
    srv.server.close();
  }
  console.log(`game-over rewards UI: ${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
})();
