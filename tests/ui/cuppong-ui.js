'use strict';
// Cup Pong on the real page: it fits every screen with the most players, a pull back throws, the throw plays to the server's table, others
// see the line-up, cups are closed up and targets chosen by a tap, and it works by keyboard and with reduced motion.
const assert = require('node:assert/strict');
const { serve, scriptedPage, loadPlaywright, welcome, sessionOk } = require('./harness');
const E = require('../../games/cuppong/engine');
const P = require('../../public/games/cuppong-physics');
const games = require('../../games');
const { chromium } = loadPlaywright();

let passed = 0, failed = 0;
async function test(name, fn) { try { await fn(); passed++; console.log('  ok  ' + name); } catch (e) { failed++; console.error('FAIL  ' + name + '\n' + e.stack); } }
const NAMES = ['Ann', 'Bartholomew', 'Maximiliana', 'Wilhelmina G'];
const people = (n) => NAMES.slice(0, n).map((name, i) => ({ id: i ? `p${i}` : 'me', name }));
const make = (n = 2, o = {}) => Object.assign(E.createGame(people(n), { rng: () => 0.5, ...o }), { turn: 0, ball: 0 });
const stateOf = (g, who = 'me') => ({ t: 'state', room: { code: 'ABCDEF', gameId: 'cuppong', hostId: 'me', status: 'playing', options: {}, visibility: 'public', seats: g.players.length, min: 2, max: 4, seatLabels: null, deadline: null, now: Date.now(), spectators: [], members: g.players.map((p) => ({ id: p.id, name: p.name, avatar: '🦊', connected: true })) }, view: JSON.parse(JSON.stringify(E.viewFor(g, who))) });
const at = (g, k = 0) => { const c = g.sides[E.targetOf(g)].cups[k]; return { type: 'throw', ...P.aimAt(c.x, c.y, 0), seq: g.seq }; };

(async () => {
  const { server, url } = await serve({ 'GET /api/auth/session': () => sessionOk() });
  const browser = await chromium.launch();
  const open = async (g, { who = 'me', w = 393, h = 659, still = false } = {}) => {
    const { page, ctx } = await scriptedPage(browser, { viewport: { width: w, height: h }, messages: [welcome({ id: who, name: 'Ann', games: games.list() }), stateOf(g, who)] });
    page.errors = []; page.on('pageerror', (e) => page.errors.push(e.message));
    if (still) await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(url + '/'); await page.waitForSelector('.cu-canvas', { timeout: 8000 }); await page.waitForTimeout(250);
    return { page, ctx };
  };
  const sent = (page, type = 'throw') => page.evaluate((t) => window.__sent.filter((m) => m.t === 'act' && m.action.type === t).map((m) => m.action), type);
  const push = (page, g, who) => page.evaluate((m) => window.__push(m), stateOf(g, who));
  const pull = async (page, dx, dy) => { const b = await page.locator('.cu-canvas').boundingBox(), x = b.x + b.width / 2, y = b.y + 60; await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + dx, y + dy, { steps: 5 }); };
  try {
    for (const [w, h] of [[393, 659], [320, 568], [844, 390], [1280, 720]]) for (const teams of [true, false]) await test(`${w}x${h}, four players${teams ? ' in pairs' : ' on their own'}: everything fits without scrolling`, async () => {
      const { page, ctx } = await open(make(4, { cups: 10, teams }), { w, h });
      const m = await page.evaluate(() => { const r = (q) => document.querySelector(q).getBoundingClientRect(), s = r('.cu-stage'); return { over: document.documentElement.scrollHeight - innerHeight, wide: document.documentElement.scrollWidth - innerWidth, low: Math.max(r('.wz-status').bottom, r('.cu-close').bottom) - innerHeight, stage: s.height, name: Math.min(...[...document.querySelectorAll('.cu-side')].map((e) => e.getBoundingClientRect().height)) }; });
      assert.ok(m.over <= 1 && m.wide <= 1 && m.low <= 1, JSON.stringify(m)); assert.ok(m.stage >= 180, `the table is ${m.stage} high`); assert.deepEqual(page.errors, []); await ctx.close();
    });

    await test('pulling back and to the left throws to the right, on release, once; a short pull throws nothing', async () => {
      const g = make(), { page, ctx } = await open(g);
      await pull(page, 0, 8); await page.mouse.up(); assert.equal((await sent(page)).length, 0);
      await pull(page, -30, 120); assert.equal((await sent(page)).length, 0, 'nothing is sent while it is held'); await page.mouse.up();
      const [a, more] = await sent(page); assert.ok(a.x > 0.1 && a.power > 0.3 && a.power < 1 && a.seq === 0, JSON.stringify(a)); assert.equal(more, undefined);
      assert.match(await page.textContent('.wz-status'), /Away it goes/); await ctx.close();
    });

    await test('the throw plays, the count stays until it is over, and then the cup is gone', async () => {
      const g = make(), { page, ctx } = await open(g, { who: 'p1' });
      await page.evaluate(() => window.__push({ t: 'aim', id: 'me', seq: 0, on: true, x: 0.1, angle: 0, power: 0.8, hook: 0 }));
      assert.match(await page.textContent('.wz-status'), /Ann throws at your cups/); assert.ok(E.applyAction(g, 'me', at(g, 5)).ok); await push(page, g, 'p1'); await page.waitForTimeout(200);
      assert.equal(await page.evaluate(() => window.CupPongTable.playing()), true); assert.match(await page.textContent('.cu-side:nth-child(2)'), /6 cups/);
      await page.waitForFunction(() => window.CupPongTable.shown().ball && window.CupPongTable.shown().ball.y > 1.2, null, { timeout: 4000 });
      await page.waitForFunction(() => !window.CupPongTable.playing(), null, { timeout: 8000 }); assert.match(await page.textContent('.cu-side:nth-child(2)'), /5 cups/);
      assert.deepEqual(await page.evaluate(() => window.CupPongTable.shown().cups), g.sides[1].cups.map((c) => c.id)); assert.deepEqual(page.errors, []); await ctx.close();
    });

    await test('Close up cups is offered only when it can be used, and asks the server', async () => {
      const g = make(), { page, ctx } = await open(g); assert.equal(await page.isDisabled('.cu-close'), true);
      g.sides[1].cups = g.sides[1].cups.filter((c) => [0, 2, 5].includes(c.id)); await push(page, g); await page.click('.cu-close'); assert.deepEqual(await sent(page, 'rerack'), [{ type: 'rerack', seq: 0 }]); await ctx.close();
    });

    await test('on their own, a tap on another rack picks it', async () => {
      const g = make(3), { page, ctx } = await open(g); assert.equal(await page.locator('button.cu-side').count(), 2); assert.equal(await page.getAttribute('[data-cu-at="1"]', 'aria-pressed'), 'true');
      await page.click('[data-cu-at="2"]'); const [a] = await sent(page, 'target'); assert.deepEqual(a, { type: 'target', side: 2, seq: 0 }); assert.ok(E.applyAction(g, 'me', a).ok); await push(page, g); assert.equal(await page.getAttribute('[data-cu-at="2"]', 'aria-pressed'), 'true'); await ctx.close();
    });

    await test('without a pointer: aim, power and arc by keyboard, then Throw', async () => {
      const { page, ctx } = await open(make()); await page.focus('[data-cu-in="arc"]'); await page.keyboard.press('End'); assert.equal(await page.textContent('[data-out="arc"]'), 'Lob');
      await page.focus('[data-cu-in="x"]'); assert.ok((await page.locator('.cu-keys').boundingBox()).height > 100); await page.keyboard.press('ArrowRight'); await page.focus('[data-cu-in="power"]'); await page.keyboard.press('ArrowRight');
      await page.focus('[data-cu="throw"]'); await page.keyboard.press('Enter'); const [a] = await sent(page); assert.deepEqual([a.arc, a.x, a.power], [1, 0.01, 0.71]); await ctx.close();
    });

    await test('with reduced motion the result shows at once, and the end says who won', async () => {
      const g = make(2, { last: false }); g.sides[1].cups = g.sides[1].cups.slice(0, 1); const { page, ctx } = await open(g, { still: true }); assert.ok(E.applyAction(g, 'me', at(g)).ok); await push(page, g); await page.waitForTimeout(200);
      assert.equal(await page.evaluate(() => window.CupPongTable.playing()), false); assert.match(await page.textContent('.wz-status'), /Ann wins with 6 cups left/); await ctx.close();
    });
  } finally { await browser.close(); server.close(); }
  console.log(`\ncup pong ui: ${passed} passed, ${failed} failed`);
  if (failed) process.exitCode = 1;
})();
