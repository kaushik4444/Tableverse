'use strict';
// Falling Blocks as it is played, against the real rules running here behind a slow line: moves are shown before the server answers and agree
// with it afterwards, keys repeat while held, fingers slide, tap, flick and swipe on the well, hold, rows that wait, and the goal's result.
const assert = require('node:assert/strict');
const { serve, scriptedPage, loadPlaywright, welcome, sessionOk } = require('./harness');
const games = require('../../games');
const E = require('../../games/fallingblocks/engine');
const { chromium } = loadPlaywright();

let passed = 0; let failed = 0;
async function test(name, fn) { try { await fn(); passed++; console.log('  ok  ' + name); } catch (e) { failed++; console.error('FAIL  ' + name + '\n' + e.stack); } }
const NAMES = ['Aarav', 'Bo', 'Charlotte'];

(async () => {
  const { server, url } = await serve({ 'GET /api/auth/session': () => sessionOk() });
  const browser = await chromium.launch();

  /** A live table: the rules run on the real clock, and every message takes `delay` ms each way. */
  async function live({ delay = 0, seats = 1, options = {}, pieces = 'TOLSJZITOLSJZI', viewport = { width: 390, height: 844 }, setup = () => {} } = {}) {
    const players = Array.from({ length: seats }, (_, i) => ({ id: i ? 'p' + i : 'me', name: NAMES[i] }));
    const g = E.createGame(players, options, () => 0.5);
    g.pieces = pieces.split('');
    g.cur.forEach((c) => { delete c.kind; });
    setup(g);
    E.tick(g, Date.now());
    const room = { code: 'ABCDEF', gameId: 'fallingblocks', hostId: 'me', status: 'playing', options, visibility: 'private', seats, min: 1, max: 4, seatLabels: null, deadline: null, now: Date.now(), spectators: [],
      members: players.map((p) => ({ id: p.id, name: p.name, avatar: '🧙', connected: true, ping: null, username: null })) };
    const state = () => ({ t: 'state', room: { ...room, status: g.phase === 'gameOver' ? 'finished' : 'playing', now: Date.now() }, view: E.viewFor(g, 'me') });
    const { page, ctx } = await scriptedPage(browser, { viewport, messages: [welcome({ id: 'me', name: 'Aarav', games: games.list() }), state()] });
    const errors = [], got = [], replies = [];
    page.on('pageerror', (e) => errors.push(e.message));
    let open = true;
    const later = (fn) => setTimeout(() => { if (open) fn(); }, delay);
    const push = () => { const m = state(); later(() => page.evaluate((x) => window.__push(x), m).catch(() => {})); };
    await page.exposeFunction('__toServer', (m) => { if (m.t === 'act') later(() => { got.push(m.action); replies.push(E.applyAction(g, 'me', m.action)); push(); }); });
    await page.addInitScript(() => { const wait = setInterval(() => { if (!window.__sent || window.__sent.__hooked) return; clearInterval(wait); const push = window.__sent.push.bind(window.__sent); window.__sent.push = (m) => { window.__toServer(m); return push(m); }; }, 1); });
    await page.goto(url + '/');
    await page.waitForSelector('.fb-well.mine', { timeout: 8000 });
    push();
    let was = '';
    const clock = setInterval(() => { E.tick(g, Date.now()); const s = JSON.stringify([g.count, g.cur, g.phase]); if (s !== was) { was = s; push(); } }, 15);
    const shown = () => page.evaluate(() => {
      const cells = [...document.querySelectorAll('.fb-mine .fb-cell')], at = (sel) => cells.map((c, k) => (c.matches(sel) ? k : -1)).filter((k) => k >= 0);
      return { live: at('.live'), stack: at('[class*="k-"]:not(.live, .ghost), .g'), ghost: at('.ghost') };
    });
    const truth = () => { const c = g.cur[0]; return c ? E.ROTATIONS[c.kind || g.pieces[g.ptr[0]]][c.rot].map(([r, x]) => (c.y + r) * 10 + c.x + x).sort((a, b) => a - b) : []; };
    await page.waitForTimeout(delay * 2 + 120);
    return { g, page, got, replies, errors, shown, truth, push, settle: () => page.waitForTimeout(delay * 2 + 200), close: async () => { open = false; clearInterval(clock); await ctx.close(); } };
  }
  const col = (cells) => Math.min(...cells.map((k) => k % 10));
  /** A finger on the well: the points it passes, in cells from the middle, with the time between them. */
  async function finger(t, points, gap = 16) {
    const box = await t.page.locator('.fb-well.mine').boundingBox(), u = box.width / 10;
    const at = ([x, y]) => [box.x + box.width / 2 + x * u, box.y + box.height / 2 + y * u];
    await t.page.mouse.move(...at(points[0]));
    await t.page.mouse.down();
    for (const p of points.slice(1)) { await t.page.waitForTimeout(gap); await t.page.mouse.move(...at(p)); }
    await t.page.mouse.up();
  }
  const line = (from, to, n) => Array.from({ length: n + 1 }, (_, k) => [from[0] + ((to[0] - from[0]) * k) / n, from[1] + ((to[1] - from[1]) * k) / n]);

  await test('on a slow line a move is shown at once, and the server agrees with it later', async () => {
    const t = await live({ delay: 300 });
    const before = await t.shown();
    for (const key of ['ArrowRight', 'ArrowRight', 'KeyX']) await t.page.keyboard.press(key);
    const now = await t.shown();
    assert.equal(t.got.length, 0, 'nothing has reached the server yet');
    assert.notDeepEqual(now.live.map((k) => k % 10), before.live.map((k) => k % 10), 'but the block has moved');
    const cols = now.live.map((k) => k % 10);
    for (let k = 0; k < 9; k++) { await t.page.waitForTimeout(90); assert.deepEqual((await t.shown()).live.map((c) => c % 10), cols, 'it never goes back while the answers arrive'); }
    await t.settle();
    assert.deepEqual(t.truth().map((k) => k % 10), cols, 'and the server has it in the same columns');
    assert.ok(t.replies.every((r) => r.ok), 'no move was refused');
    assert.deepEqual(t.errors, []);
    await t.close();
  });

  await test('blocks dropped and locked on a slow line stay where they were shown, one after another', async () => {
    const t = await live({ delay: 250 });
    for (const keys of [['ArrowLeft', 'ArrowLeft', 'ArrowLeft'], ['ArrowRight', 'ArrowRight'], ['KeyZ', 'ArrowLeft']]) {
      for (const k of keys) await t.page.keyboard.press(k);
      await t.page.keyboard.press('Space'); await t.page.keyboard.press('Space');
    }
    const early = await t.shown();
    assert.equal(early.stack.length, 12, 'three blocks lie in the well at once, before the server has answered');
    await t.settle(); await t.settle();
    assert.equal(t.g.count[0], 3);
    assert.deepEqual(t.g.boards[0].map((c, k) => (c ? k : -1)).filter((k) => k >= 0), early.stack, 'the server has them in the same cells');
    assert.deepEqual((await t.shown()).stack, early.stack);
    await t.close();
  });

  await test('the server decides: when it says something else, the page follows it', async () => {
    const t = await live({ delay: 60 });
    t.g.boards[0][199] = 'G'; t.g.cur[0].x = 0;
    t.push();
    await t.settle();
    const now = await t.shown();
    assert.ok(now.stack.includes(199));
    assert.equal(col(now.live), 0);
    await t.close();
  });

  await test('a held arrow repeats to the wall without flooding the server, and stops when it is let go', async () => {
    const t = await live({ delay: 40, options: { speed: 'steady' } });
    await t.page.keyboard.down('ArrowRight');
    await t.page.waitForTimeout(90);
    assert.equal(col((await t.shown()).live), 4, 'one step, then a wait');
    await t.page.waitForTimeout(700);
    assert.equal(Math.max(...(await t.shown()).live.map((k) => k % 10)), 9);
    await t.page.keyboard.up('ArrowRight');
    await t.page.keyboard.down('ArrowLeft'); await t.page.waitForTimeout(60); await t.page.keyboard.up('ArrowLeft');
    const at = col((await t.shown()).live);
    await t.page.waitForTimeout(300);
    assert.equal(col((await t.shown()).live), at, 'nothing moves after the key is up');
    assert.ok(t.got.length <= 14, `${t.got.length} messages`);
    await t.close();
  });

  await test('down lowers, Z and X turn both ways, C holds, and Space on a focused button presses that button', async () => {
    const t = await live({ options: { speed: 'steady' } });
    const y = () => t.g.cur[0].y;
    const from = y();
    await t.page.keyboard.press('ArrowDown'); await t.page.keyboard.press('ArrowDown');
    await t.settle();
    assert.ok(y() >= from + 2);
    await t.page.keyboard.press('KeyZ'); await t.settle(); assert.equal(t.g.cur[0].rot, 3);
    await t.page.keyboard.press('KeyX'); await t.settle(); assert.equal(t.g.cur[0].rot, 0);
    await t.page.keyboard.press('KeyC'); await t.settle();
    assert.equal(t.g.hold[0], 'T');
    assert.equal(await t.page.locator('.fb-hold .fb-cell.k-T').count(), 4, 'the held block is shown');
    assert.equal(await t.page.locator('.fb-hold.used').count(), 1);
    await t.page.locator('.fb-controls [data-fb="left"]').focus();
    await t.page.keyboard.press('Tab');
    const x = t.g.cur[0].x;
    await t.page.keyboard.press('Space'); await t.settle();
    assert.equal(t.g.cur[0].x, x + 1, 'Space pressed "Move right"');
    assert.equal(t.g.count[0], 0, 'and dropped nothing');
    await t.close();
  });

  await test('fingers on the well: slide to move, tap to turn, drag down to lower, flick down to drop, swipe up to hold', async () => {
    const t = await live({ options: { speed: 'steady' } });
    const x = t.g.cur[0].x;
    await finger(t, line([-1, 0], [2.2, 0.1], 12)); await t.settle();
    assert.equal(t.g.cur[0].x, x + 3, 'three cells to the right');
    await finger(t, [[0, 0]]); await t.settle();
    assert.equal(t.g.cur[0].rot, 1, 'a tap turns');
    const y = t.g.cur[0].y;
    await finger(t, line([0, -4], [0, 0.3], 26), 40); await t.settle();
    assert.equal(t.g.count[0], 0);
    assert.ok(t.g.cur[0].y >= y + 4, 'lowered with the finger');
    assert.ok(t.g.cur[0].lockAt === null, 'and not dropped');
    await finger(t, line([0, 3], [0, -4], 5), 10); await t.settle();
    assert.equal(t.g.hold[0], 'T', 'a swipe up holds');
    const p = t.g.points[0];
    await finger(t, line([0, -4], [0, 4], 5), 10); await t.settle();
    assert.ok(t.g.points[0] >= p + 20, 'a flick down drops');
    assert.equal(t.g.count[0], 0, 'once: it can still be moved');
    assert.ok(t.replies.every((r) => r.ok));
    await t.close();
  });

  await test('a held button repeats, and one press moves once', async () => {
    const t = await live({ options: { speed: 'steady' } });
    const b = await t.page.locator('[data-fb="left"]').boundingBox(), x = t.g.cur[0].x;
    await t.page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await t.page.mouse.down(); await t.page.waitForTimeout(60); await t.page.mouse.up(); await t.settle();
    assert.equal(t.g.cur[0].x, x - 1);
    await t.page.mouse.down(); await t.page.waitForTimeout(600); await t.page.mouse.up(); await t.settle();
    assert.equal(t.g.cur[0].x, 0);
    await t.close();
  });

  await test('rows on their way are announced beside the well and in words, and the status line does not move the well', async () => {
    const t = await live({ seats: 3, options: { incoming: 'warn' } });
    const top = () => t.page.locator('.fb-well.mine').boundingBox();
    const before = await top();
    t.g.incoming[0].push({ rows: 3, due: Date.now() + 1200 }); t.push(); await t.settle();
    assert.equal(await t.page.locator('.fb-wait i').count(), 3);
    assert.match(await t.page.locator('.wz-status').innerText(), /3 rows waiting/);
    assert.deepEqual(await top(), before);
    t.g.incoming[1].push({ rows: 2, due: Date.now() + 1200 });
    for (let k = 60; k < 200; k++) if (k % 10) t.g.boards[2][k] = 'G';
    for (let k = 20; k < 60; k++) if (k % 10 === 5) t.g.boards[2][k] = 'G';
    t.push(); await t.settle();
    assert.match(await t.page.locator('.fb-rival').nth(0).innerText(), /2 coming/);
    assert.match(await t.page.locator('.fb-rival').nth(1).innerText(), /In danger/);
    await t.close();
  });

  await test('a combo and several rows at once are named', async () => {
    const t = await live({ pieces: 'OOOOOOOO', setup: (g) => { for (const r of [16, 17, 18, 19]) for (let c = 0; c < 10; c++) if (c < 3 || c > 4) g.boards[0][r * 10 + c] = 'S'; } });
    await t.page.keyboard.press('Space'); await t.page.keyboard.press('Space');
    assert.match(await t.page.locator('.fb-call').innerText(), /Two rows/);
    await t.page.keyboard.press('Space'); await t.page.keyboard.press('Space');
    assert.match(await t.page.locator('.fb-call').innerText(), /Combo 2/);
    await t.settle();
    assert.equal(t.g.lines[0], 4);
    assert.match(await t.page.locator('.fb-stats').innerText(), /Rows\s*4/);
    await t.close();
  });

  await test('a goal alone ends on the time, and it is kept as the best on this device', async () => {
    const t = await live({ options: { goal: 'rows20' }, viewport: { width: 1280, height: 720 }, pieces: 'OOOOOOOO', setup: (g) => { g.lines[0] = 18; for (const r of [18, 19]) for (let c = 0; c < 10; c++) if (c < 3 || c > 4) g.boards[0][r * 10 + c] = 'S'; } });
    assert.match(await t.page.locator('.wz-status').innerText(), /2 rows to go/);
    t.g.runAt = Date.now() - 83400;
    await t.page.keyboard.press('Space'); await t.page.keyboard.press('Space');
    await t.page.waitForSelector('.overlay .sheet h2', { timeout: 9000 });
    assert.match(await t.page.locator('.overlay .sheet h2').innerText(), /^20 rows in 1:2\d\.\d$/);
    assert.match(await t.page.locator('.overlay').innerText(), /Your best on this device/);
    assert.ok(Number(await t.page.evaluate(() => localStorage.getItem('tv_fb_best_20'))) > 80000);
    await t.close();
  });

  await test('with "Drop locks at once" on, one drop places the block', async () => {
    const t = await live();
    await t.page.locator('.tb-more-btn').click();
    await t.page.locator('[data-fb-act="lockdrop"]').click();
    await t.page.keyboard.press('Escape');
    await t.page.evaluate(() => document.activeElement && document.activeElement.blur());
    await t.page.keyboard.press('Space'); await t.settle();
    assert.equal(t.g.count[0], 1);
    await t.close();
  });

  await browser.close(); server.close();
  console.log(`\nfalling blocks play UI: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
