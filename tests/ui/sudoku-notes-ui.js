'use strict';
// Sudoku's newer controls in a real browser: notes, what the chosen square lights up, how many of each number are left, the arrow keys, a hint
// and its reason, the shared grid, and grid and pad on one screen at every size.
const assert = require('node:assert/strict');
const { serve, scriptedPage, loadPlaywright, welcome, sessionOk } = require('./harness');
const games = require('../../games');
const E = require('../../games/sudoku/engine');
const { chromium } = loadPlaywright();

let passed = 0; let failed = 0;
async function test(name, fn) { try { await fn(); passed++; console.log('  ok  ' + name); } catch (e) { failed++; console.error('FAIL  ' + name + '\n' + e.stack); } }
const NAMES = ['Aarav', 'Bo', 'Charlotte', 'Maximiliana', 'Christopher W', 'Wilhelmina G', 'Montgomery', 'Guinevere MW'];
function seeded(a) { return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

(async () => {
  const { server, url } = await serve({ 'GET /api/auth/session': () => sessionOk() });
  const browser = await chromium.launch();
  async function table({ seats = 1, options = {}, viewport = { width: 390, height: 844 }, setup = () => {}, viewer = 'me' } = {}) {
    const players = Array.from({ length: seats }, (_, i) => ({ id: i ? 'p' + i : 'me', name: NAMES[i], bot: false }));
    const g = E.createGame(players, { difficulty: 'easy', ...options }, seeded(4), () => 50000);
    setup(g);
    const room = { code: 'ABCDEF', gameId: 'sudoku', hostId: 'me', status: 'playing', options: g.options, visibility: 'private', seats, min: 1, max: 8, seatLabels: null, deadline: null, now: Date.now(), spectators: [],
      members: players.map((p) => ({ id: p.id, name: p.name, avatar: '🧙', connected: true, ping: null, username: null })) };
    const state = () => ({ t: 'state', room, view: E.viewFor(g, viewer) });
    const { page, ctx } = await scriptedPage(browser, { viewport, messages: [welcome({ id: 'me', name: 'Aarav', games: games.list() }), state()] });
    await page.goto(url + '/');
    await page.waitForSelector('.su-board', { timeout: 8000 });
    const last = async () => (await page.evaluate(() => window.__sent.filter((m) => m.t === 'act'))).at(-1).action;
    /** The server answers the last move of the page. */
    const answer = async () => { const r = E.applyAction(g, 'me', await last()); assert.ok(r.ok, r.error); await page.evaluate((m) => window.__push(m), state()); await page.waitForTimeout(60); };
    return { g, page, last, answer, push: () => page.evaluate((m) => window.__push(m), state()), close: () => ctx.close(), cell: (k) => page.locator('.su-board > *').nth(k) };
  }
  const opens = (g) => g.puzzle.map((v, k) => (v ? -1 : k)).filter((k) => k >= 0);

  await test('notes: numbers are written small at once, taken out by a second tap, and sent as the whole list', async () => {
    const t = await table();
    const k = opens(t.g)[0];
    await t.cell(k).click();
    await t.page.click('[data-su="notes"]');
    assert.equal(await t.page.getAttribute('[data-su="notes"]', 'aria-pressed'), 'true');
    await t.page.click('[data-su="num"][data-v="2"]');
    await t.page.click('[data-su="num"][data-v="7"]'); // before the server has answered the first
    assert.deepEqual(await t.last(), { type: 'notes', r: Math.floor(k / 9), c: k % 9, vs: [2, 7] });
    assert.equal((await t.cell(k).innerText()).replace(/\s/g, ''), '27');
    assert.match(await t.cell(k).getAttribute('aria-label'), /notes 2 7/);
    await t.answer();
    assert.equal(t.g.notes[0][k], (1 << 2) | (1 << 7));
    await t.page.click('[data-su="num"][data-v="2"]');
    assert.deepEqual((await t.last()).vs, [7]);
    await t.close();
  });

  await test('notes are there again when the page is opened anew', async () => {
    const t = await table({ setup: (g) => E.applyAction(g, 'me', { type: 'notes', r: Math.floor(opens(g)[0] / 9), c: opens(g)[0] % 9, vs: [3, 5] }) });
    assert.equal((await t.cell(opens(t.g)[0]).innerText()).replace(/\s/g, ''), '35');
    await t.close();
  });

  await test('the chosen square lights up its row, column and box, and every square with the same number', async () => {
    const t = await table();
    const k = t.g.puzzle.findIndex(Boolean), n = t.g.puzzle[k];
    await t.cell(k).click();
    assert.equal(await t.page.locator('.su-same').count(), t.g.puzzle.filter((v) => v === n).length - 1);
    const peers = await t.page.locator('.su-peer').count();
    assert.ok(peers >= 19 && peers <= 20);
    assert.equal(await t.page.isDisabled('[data-su="num"][data-v="5"]'), true, 'a given number cannot be changed');
    await t.close();
  });

  await test('the pad says how many of each number are left, and closes a number that is complete', async () => {
    const t = await table({ setup: (g) => { for (const k of opens(g)) if (g.solution[k] === 4) E.applyAction(g, 'me', { type: 'place', r: Math.floor(k / 9), c: k % 9, v: 4 }); } });
    await t.cell(opens(t.g).find((k) => t.g.solution[k] !== 4)).click();
    const given = (n) => t.g.puzzle.filter((v) => v === n).length;
    assert.match(await t.page.innerText('[data-su="num"][data-v="6"]'), new RegExp(`${9 - given(6)} left`));
    assert.match(await t.page.innerText('[data-su="num"][data-v="4"]'), /all in/);
    assert.equal(await t.page.isDisabled('[data-su="num"][data-v="4"]'), true);
    await t.close();
  });

  await test('a number is shown before the server answers, and then as right or wrong', async () => {
    const t = await table();
    const k = opens(t.g)[0];
    await t.cell(k).click();
    await t.page.keyboard.press(String(t.g.solution[k]));
    assert.match(await t.cell(k).getAttribute('class'), /su-wait/);
    assert.equal(await t.cell(k).innerText(), String(t.g.solution[k]));
    await t.answer();
    assert.match(await t.cell(k).getAttribute('class'), /su-ok/);
    await t.close();
  });

  await test('by keyboard: one Tab stop for the grid, arrows walk over it, N switches notes, H asks for a hint', async () => {
    const t = await table();
    assert.equal(await t.page.locator('.su-board [tabindex="0"]').count(), 1);
    await t.cell(40).click();
    if (!(await t.page.locator('.su-sel').count())) await t.cell(40).click();
    await t.page.keyboard.press('ArrowRight'); await t.page.keyboard.press('ArrowDown');
    assert.equal(await t.page.evaluate(() => document.activeElement.dataset.k), '50');
    await t.page.keyboard.press('n');
    assert.equal(await t.page.getAttribute('[data-su="notes"]', 'aria-pressed'), 'true');
    await t.page.keyboard.press('h');
    assert.equal((await t.last()).type, 'hint');
    await t.close();
  });

  await test('a hint marks a square, says the number and why, and does not move the grid', async () => {
    const t = await table();
    const before = await t.page.locator('.su-board').boundingBox();
    await t.page.click('[data-su="hint"]');
    await t.answer();
    const h = E.viewFor(t.g, 'me').hint;
    assert.match(await t.page.innerText('.wz-status'), new RegExp(`${h.v}.*marked square`));
    assert.match(await t.cell(h.k).getAttribute('class'), /su-hinted/);
    assert.deepEqual(await t.page.locator('.su-board').boundingBox(), before);
    assert.match(await t.page.innerText('[data-su="hint"]'), /\(2\)/);
    assert.match(await t.page.innerText('.su-clock'), /^0:3/, 'thirty seconds were added');
    await t.close();
  });

  await test('a table without hints has no hint button', async () => {
    const t = await table({ options: { hints: false } });
    assert.equal(await t.page.locator('[data-su="hint"]').count(), 0);
    await t.close();
  });

  await test('together: the others\' numbers appear in the same grid with who put them in, and the end is everybody\'s', async () => {
    const t = await table({ seats: 3, options: { mode: 'together' } });
    const [a, ...rest] = opens(t.g);
    E.applyAction(t.g, 'p1', { type: 'place', r: Math.floor(a / 9), c: a % 9, v: t.g.solution[a] });
    await t.push();
    assert.equal(await t.cell(a).innerText(), String(t.g.solution[a]));
    assert.match(await t.cell(a).getAttribute('aria-label'), /by Bo/);
    assert.match(await t.page.innerText('.su-team'), new RegExp(`1 of ${rest.length + 1} filled`));
    for (const k of rest) E.applyAction(t.g, 'p2', { type: 'place', r: Math.floor(k / 9), c: k % 9, v: t.g.solution[k] });
    await t.push();
    await t.page.waitForSelector('.overlay .sheet h2', { timeout: 9000 });
    assert.match(await t.page.innerText('.overlay .sheet h2'), /together/);
    await t.close();
  });

  await test('the grid, the tools and the pad are on one screen at every size, alone and with eight, and on a laptop the players stand beside the grid', async () => {
    for (const [width, height] of [[360, 640], [393, 659], [768, 1024], [1280, 720], [1440, 900]]) for (const seats of [1, 8]) for (const mode of ['race', 'together']) {
      const t = await table({ seats, options: { mode }, viewport: { width, height } });
      const box = (sel) => t.page.locator(sel).boundingBox();
      const [grid, pad] = [await box('.su-board'), await box('.su-pad')];
      const at = `${width}x${height}, ${seats} players, ${mode}`;
      assert.ok(pad.y + pad.height <= height, `${at}: the pad ends at ${pad.y + pad.height}`);
      assert.ok(grid.x >= 0 && grid.x + grid.width <= width && grid.y + grid.height <= height, at);
      assert.ok(Math.abs(grid.width - grid.height) < 2, `${at}: the grid is square`);
      assert.ok(grid.width >= (width < 500 ? 270 : 500), `${at}: the grid is ${grid.width} wide`);
      if (width >= 1280 && seats === 8) assert.ok((await box('.su-prog')).x > grid.x + grid.width, `${at}: players beside the grid`);
      assert.equal(await t.page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, at);
      await t.close();
    }
  });

  await browser.close(); server.close();
  console.log(`\nsudoku notes UI: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
