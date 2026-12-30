'use strict';
// Smash Bricks on the real page, against the real engine: it fits every screen, the bar follows the mouse and the arrow keys, the server
// makes exactly the board the page shows, a late answer does not move the ball back, stones and the end are shown.
const assert = require('node:assert/strict');
const { serve, scriptedPage, loadPlaywright, welcome, sessionOk } = require('./harness');
const E = require('../../games/smashbricks/engine');
const games = require('../../games');
const { chromium } = loadPlaywright();

let passed = 0, failed = 0;
async function test(name, fn) { try { await fn(); passed++; console.log('  ok  ' + name); } catch (e) { failed++; console.error('FAIL  ' + name + '\n' + e.stack); } }
const NAMES = ['Ann', 'Bartholomew', 'Maximiliana', 'Wilhelmina G'];
const seeded = (s) => () => (s = (s * 16807) % 2147483647) / 2147483647;
const make = (n = 1, o = {}) => { const g = E.createGame(NAMES.slice(0, n).map((name, i) => ({ id: i ? `p${i}` : 'me', name })), o, seeded(7)); E.syncBots(g, g.players.slice(1).map((p) => p.id)); E.applyAction(g, null, { type: 'tick', at: Date.now() }); return g; };
const stateOf = (g, who = 'me') => ({ t: 'state', room: { code: 'ABCDEF', gameId: 'smashbricks', hostId: 'me', status: 'playing', options: {}, visibility: 'public', seats: g.players.length, min: 1, max: 4, seatLabels: null, deadline: null, now: Date.now(), spectators: [], members: g.players.map((p) => ({ id: p.id, name: p.name, avatar: '🦊', bot: false, connected: true, ping: null, username: null })) }, view: JSON.parse(JSON.stringify(E.viewFor(g, who))) });

(async () => {
  const { server, url } = await serve({ 'GET /api/auth/session': () => sessionOk() });
  const browser = await chromium.launch();
  const open = async (g, { who = 'me', w = 393, h = 659 } = {}) => {
    const { page, ctx } = await scriptedPage(browser, { viewport: { width: w, height: h }, messages: [welcome({ id: who, name: 'Ann', games: games.list() }), stateOf(g, who)] });
    page.errors = []; page.on('pageerror', (e) => page.errors.push(e.message));
    await page.goto(url + '/'); await page.waitForSelector('.sb-canvas', { timeout: 8000 }); await page.waitForTimeout(150);
    return { page, ctx };
  };
  const push = (page, g, who) => page.evaluate((m) => window.__push(m), stateOf(g, who));
  /** The server's side of it for `ms`: takes what the page sent and answers, `lag` ms late. */
  const run = async (page, g, ms, lag = 0) => { page.took = page.took || 0; for (const end = Date.now() + ms; Date.now() < end;) { const all = await page.evaluate((from) => window.__sent.filter((m) => m.t === 'act' && m.action.type === 'moves').slice(from).map((m) => m.action), page.took); page.took += all.length; for (const a of all) assert.ok(E.applyAction(g, 'me', a).ok); const m = stateOf(g); if (lag) await page.waitForTimeout(lag); await page.evaluate((x) => window.__push(x), m); await page.waitForTimeout(110); } };
  const bar = (page) => page.evaluate(() => window.SmashTable.board().x);
  try {
    await Promise.all([[393, 659], [320, 568], [844, 390], [1280, 720]].map(([w, h]) => test(`${w}x${h}, four players: everything fits without scrolling`, async () => {
      const { page, ctx } = await open(make(4), { w, h }), m = await page.evaluate(() => { const r = (q) => document.querySelector(q).getBoundingClientRect(), f = r('.sb-frame'); return { over: document.documentElement.scrollHeight - innerHeight, wide: document.documentElement.scrollWidth - innerWidth, low: Math.max(r('.wz-status').bottom, f.bottom) - innerHeight, high: r('.sb-stage').top - f.top, w: f.width, ratio: f.height / f.width, rivals: document.querySelectorAll('[data-sb-rival]').length }; });
      assert.ok(m.over <= 1 && m.wide <= 1 && m.low <= 1 && m.high <= 1, JSON.stringify(m)); assert.ok(m.w >= 190 && Math.abs(m.ratio - 1.3) < 0.02, JSON.stringify(m)); assert.equal(m.rivals, 3); assert.deepEqual(page.errors, []); await ctx.close();
    })));

    await test('the bar follows the mouse and the arrow keys, and a click lets the ball go', async () => {
      const { page, ctx } = await open(make()), b = await page.locator('.sb-canvas').boundingBox(); await page.mouse.move(b.x + b.width * 0.3, b.y + b.height / 2); await page.waitForTimeout(250); assert.ok(Math.abs(await bar(page) - 30) < 2, `${await bar(page)}`);
      assert.ok(await page.evaluate(() => window.SmashTable.board().wait > 0)); await page.mouse.click(b.x + b.width * 0.3, b.y + b.height / 2); await page.waitForTimeout(100); assert.equal(await page.evaluate(() => window.SmashTable.board().wait), 0);
      await page.focus('.sb-stage'); await page.keyboard.down('ArrowRight'); await page.waitForTimeout(250); await page.keyboard.up('ArrowRight'); const x = await bar(page); assert.ok(x > 38, `${x}`); await page.waitForTimeout(150); assert.ok(Math.abs(await bar(page) - x) < 5, 'it stays where the key left it'); await ctx.close();
    });

    await test('the server makes exactly the board the page shows, also over a slow line, and the ball never jumps', async () => {
      const g = make(), { page, ctx } = await open(g), b = await page.locator('.sb-canvas').boundingBox(); await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
      await page.evaluate(() => {
        window.__jump = 0; let last = null;
        const look = () => { const L = window.SmashTable.board(), q = L.balls[0]; if (last && q && last.n === L.balls.length && L.t >= last.t && L.t - last.t < 12) window.__jump = Math.max(window.__jump, Math.hypot(q.x - last.x, q.y - last.y) / Math.max(1, L.t - last.t)); last = q ? { x: q.x, y: q.y, t: L.t, n: L.balls.length } : null; requestAnimationFrame(look); }; look();
        setInterval(() => { const L = window.SmashTable.board(), to = window.SmashRules.comingTo(L), r = document.querySelector('.sb-canvas').getBoundingClientRect(); if (to !== null) document.querySelector('.sb-stage').dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerType: 'mouse', clientX: r.left + (to + 3) / 100 * r.width, clientY: r.top + 50 })); }, 30);
      });
      await run(page, g, 2500); await run(page, g, 2500, 180); assert.ok(g.boards[0].smashed > 0, 'bricks were smashed'); const jump = await page.evaluate(() => window.__jump); assert.ok(jump < 3, `${jump}`);
      assert.ok(await page.evaluate(() => window.SmashTable.waiting()) < 60); assert.deepEqual(page.errors, []); await ctx.close();
    });

    await test('stones, a rival who is out, and the end of the game are said', async () => {
      const g = make(3), { page, ctx } = await open(g); g.event = { seq: ++g.seq, type: 'stones', by: 1, rows: 1 }; await push(page, g); assert.match(await page.textContent('.wz-status'), /Bartholomew sends stones/);
      E.resign(g, 1); await push(page, g); assert.match(await page.getAttribute('[data-sb-rival="1"]', 'class'), /out/); E.resign(g, 0); await push(page, g); await page.waitForTimeout(200);
      assert.match(await page.textContent('.overlay h2'), /Maximiliana won/); assert.equal(await page.locator('.sb-final tbody tr').count(), 3); assert.deepEqual(page.errors, []); await ctx.close();
    });

    await test('somebody who watches sees every board and moves nothing', async () => {
      const g = make(2), { page, ctx } = await open(g, { who: 'zz' }); assert.match(await page.textContent('.wz-status'), /Watching/); await page.mouse.move(100, 400); await page.waitForTimeout(400); assert.equal(await page.evaluate(() => window.__sent.filter((m) => m.t === 'act').length), 0); assert.deepEqual(page.errors, []); await ctx.close();
    });
  } finally { await browser.close(); server.close(); }
  console.log(`\n${passed} smash bricks UI tests passed, ${failed} failed`); process.exit(failed ? 1 : 0);
})();
