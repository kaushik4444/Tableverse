'use strict';
// The daily puzzle on the page: the card on Home in its three states, the result in the game's own sheet, and the shared text.
const assert = require('node:assert/strict');
const { serve, scriptedPage, loadPlaywright, sessionOk, welcome } = require('./harness');
const games = require('../../games');
const daily = require('../../lib/dailyPuzzle');
const { chromium } = loadPlaywright();
let failed = 0;
const test = async (name, fn) => { try { await fn(); console.log('  ok  ' + name); } catch (e) { failed++; console.error('FAIL  ' + name + '\n' + (e.stack || e)); } };
const DAY = '2027-01-05', puzzle = daily.puzzleOf(DAY);

(async () => {
  const list = games.list().map((g) => ({ ...g, access: 'on', enabled: true }));
  const base = { ...puzzle, open: false, mine: null, streak: 4, best: 9, friends: [] };
  let state = base;
  const { server, url } = await serve({ 'GET /api/auth/session': () => sessionOk(), 'GET /api/me/daily': () => ({ ok: true, daily: state }) });
  const browser = await chromium.launch();
  const home = async (viewport) => { const s = await scriptedPage(browser, { viewport, messages: [welcome({ role: 'user', games: list })] }); await s.page.goto(url + '/'); await s.page.waitForSelector('.daily', { timeout: 8000 }); return s; };

  await test('before: the number, the difficulty, the streak, and one button that asks for the table', async () => {
    const { page, ctx } = await home();
    const text = await page.textContent('.daily');
    assert.match(text, new RegExp(`Daily puzzle ${puzzle.number}[\\s\\S]*Easy[\\s\\S]*4 days in a row, best 9`));
    await page.click('[data-act="dailyPlay"]');
    await page.waitForFunction(() => window.__sent.some((m) => m.t === 'daily'), null, { timeout: 3000 });
    await ctx.close();
  });
  await test('half done: it says the clock is running and offers to go on', async () => {
    state = { ...base, open: true };
    const { page, ctx } = await home();
    assert.match(await page.textContent('.daily'), /clock is still running[\s\S]*Go on with your grid/);
    await ctx.close();
  });
  await test('done: the time, the friends, and a result to share that gives no numbers away; it fits a small phone', async () => {
    state = { ...base, streak: 5, mine: { solved: true, seconds: 252, mistakes: 1 }, friends: [{ username: 'zoe', name: 'Zoe', avatar: '🦊', solved: true, seconds: 301, mistakes: 0 }] };
    const { page, ctx } = await home({ width: 340, height: 700 });
    assert.match(await page.textContent('.daily'), /Solved in 4:12, 1 mistake[\s\S]*Zoe[\s\S]*5:01/);
    assert.equal(await page.locator('[data-act="dailyPlay"]').count(), 0);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scroll');
    await page.evaluate(() => { navigator.share = undefined; Object.defineProperty(navigator, 'clipboard', { value: { writeText: (t) => { window.__copied = t; return Promise.resolve(); } } }); });
    await page.click('[data-act="dailyShare"]');
    const copied = await page.evaluate(() => window.__copied);
    assert.match(copied, new RegExp(`daily puzzle ${puzzle.number} \\(Easy\\)\\n🟩🟩🟥 4:12\\n5 days in a row\\nhttp`));
    await ctx.close();
  });
  await test('at the table: leaving is called Leave, and the end shows the result with Share instead of Play again', async () => {
    state = base;
    const g = games.get('sudoku').create([{ id: 'me', name: 'Aarav' }], { difficulty: puzzle.difficulty }, daily.rngOf(DAY));
    const room = { code: 'ABCDEF', gameId: 'sudoku', hostId: 'me', status: 'playing', daily: puzzle, options: { difficulty: 'easy' }, visibility: 'private', seats: 1, min: 1, max: 8, deadline: null, now: Date.now(), spectators: [], votes: [], members: [{ id: 'me', name: 'Aarav', bot: false, avatar: '🧙', connected: true, username: 'aarav' }] };
    const { page, ctx } = await scriptedPage(browser, { messages: [welcome({ role: 'user', games: list }), { t: 'state', room, view: g.view('me') }] });
    await page.goto(url + '/'); await page.waitForSelector('.su-board', { timeout: 8000 });
    assert.match(await page.textContent('.wz-round'), new RegExp(`Daily puzzle ${puzzle.number}`));
    assert.equal((await page.textContent('[data-table-tools] [data-act="leave"]')).trim(), 'Leave');
    const peek = games.get('sudoku').create([{ id: 'me', name: 'Aarav' }], { difficulty: puzzle.difficulty }, daily.rngOf(DAY)); peek.endEarly();
    peek.view('me').solution.forEach((v, k) => g.act('me', { type: 'place', r: Math.floor(k / 9), c: k % 9, v }));
    const done = { ...state, streak: 5, mine: { solved: true, seconds: 252, mistakes: 0 } };
    await page.evaluate(([r, v]) => window.__push({ t: 'state', room: r, view: v }), [{ ...room, status: 'finished', outcome: { id: 1, winners: [{ id: 'me', name: 'Aarav' }], sinceMs: 9000, playMs: 0, xp: null } }, g.view('me')]);
    await page.evaluate((d) => window.__push({ t: 'daily', daily: d }), done);
    await page.waitForSelector('.dl-end', { timeout: 8000 });
    await page.waitForFunction(() => /Solved in 4:12, no mistakes/.test((document.querySelector('.dl-end') || {}).textContent), null, { timeout: 5000 });
    assert.equal(await page.locator('[data-act="endAgain"]').count(), 0);
    assert.equal(await page.locator('.end-actions [data-act="dailyShare"]').count(), 1);
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT + '-end.png' });
    await ctx.close();
  });
  if (process.env.SHOT) for (const [n, w, h] of [['phone', 390, 844], ['desk', 1280, 900]]) { state = { ...base, streak: 5, mine: { solved: true, seconds: 252, mistakes: 1 }, friends: [{ username: 'zoe', name: 'Zoe', avatar: '🦊', solved: true, seconds: 301, mistakes: 0 }] }; const { page, ctx } = await home({ width: w, height: h }); await page.locator('.daily').scrollIntoViewIfNeeded(); await page.waitForTimeout(400); await page.screenshot({ path: `${process.env.SHOT}-${n}.png` }); await ctx.close(); }
  await browser.close(); server.close();
  console.log(failed ? `${failed} failed` : 'daily puzzle UI: all passed');
  process.exit(failed ? 1 : 0);
})();
