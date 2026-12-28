'use strict';
// Pool on the real page: it fits every screen without scrolling, a tap aims, the cue beside the table shoots, the white can be set down
// when it is in hand, a pocket is called for the 8, the shot plays to the server's table, others see the line-up, and it works by keyboard.
const assert = require('node:assert/strict');
const { serve, scriptedPage, loadPlaywright, welcome, sessionOk } = require('./harness');
const E = require('../../games/pool/engine');
const games = require('../../games');
const { chromium } = loadPlaywright();

let passed = 0, failed = 0;
async function test(name, fn) { try { await fn(); passed++; console.log('  ok  ' + name); } catch (e) { failed++; console.error('FAIL  ' + name + '\n' + e.stack); } }
const seeded = (seed) => () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const PEOPLE = [{ id: 'me', name: 'Ann' }, { id: 'p1', name: 'Bartholomew' }];
const fresh = () => { const g = E.createGame(PEOPLE, { rng: seeded(5) }); g.turn = g.breaker = 0; return g; };
const lay = (balls, more = {}) => Object.assign(fresh(), { balls: balls.map(([id, x, y]) => ({ id, x, y })), broken: true, hand: null, groups: ['plain', 'striped'], ...more });
const stateOf = (g, who = 'me') => ({ t: 'state', room: { code: 'ABCDEF', gameId: 'pool', hostId: 'me', status: 'playing', options: {}, visibility: 'public', seats: 2, min: 2, max: 2, seatLabels: null, deadline: null, now: Date.now(), spectators: [], members: PEOPLE.map((p) => ({ ...p, avatar: '🦊', connected: true })) }, view: JSON.parse(JSON.stringify(E.viewFor(g, who))) });

(async () => {
  const { server, url } = await serve({ 'GET /api/auth/session': () => sessionOk() });
  const browser = await chromium.launch();
  const open = async (g, { who = 'me', w = 393, h = 659, still = false } = {}) => {
    const { page, ctx } = await scriptedPage(browser, { viewport: { width: w, height: h }, messages: [welcome({ id: who, name: 'Ann', games: games.list() }), stateOf(g, who)] });
    page.errors = []; page.on('pageerror', (e) => page.errors.push(e.message));
    if (still) await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(url + '/'); await page.waitForSelector('.pl-canvas', { timeout: 8000 }); await page.waitForTimeout(250);
    return { page, ctx };
  };
  const sent = (page, type = 'shoot') => page.evaluate((t) => window.__sent.filter((m) => m.t === 'act' && m.action.type === t).map((m) => m.action), type);
  const at = (page, x, y) => page.evaluate(([a, b]) => window.PoolTable.screen(a, b), [x, y]);
  const aim = (page) => page.evaluate(() => window.PoolTable.aim());
  const pull = async (page, by = 90) => { const b = await page.locator('.pl-pull').boundingBox(); await page.mouse.move(b.x + b.width / 2, b.y + 30); await page.mouse.down(); await page.mouse.move(b.x + b.width / 2 + 3, b.y + 30 + by, { steps: 5 }); return () => page.mouse.up(); };
  const three = [[0, 0.5, 0.5], [3, 0.3, 1.2], [9, 0.8, 0.9], [8, 0.8, 1.7]];
  try {
    for (const [w, h] of [[393, 659], [320, 568], [844, 390], [1280, 720]]) await test(`${w}x${h}: everything fits without scrolling, and the whole table is in sight`, async () => {
      const { page, ctx } = await open(fresh(), { w, h });
      const m = await page.evaluate(() => { const t = document.querySelector('.pl-table').getBoundingClientRect(), all = ['.pl-pull', '.pl-spin', '.wz-status', '.pl-seats'].map((q) => document.querySelector(q).getBoundingClientRect()); return { over: document.documentElement.scrollHeight - innerHeight, wide: document.documentElement.scrollWidth - innerWidth, low: Math.max(...all.map((r) => r.bottom)) - innerHeight, cue: all[0].width, spin: all[1].width, t: [t.left, t.top, t.right, t.bottom], c: [window.PoolTable.screen(-0.1, -0.1), window.PoolTable.screen(1.1, 2.1)] }; });
      assert.ok(m.over <= 1 && m.wide <= 1 && m.low <= 1, JSON.stringify(m)); assert.ok(m.cue >= 44 && m.spin >= 44, 'large enough for a finger');
      for (const [x, y] of m.c) assert.ok(x >= m.t[0] - 1 && x <= m.t[2] + 1 && y >= m.t[1] - 1 && y <= m.t[3] + 1, 'the frame lies inside its place');
      assert.deepEqual(page.errors, []); await ctx.close();
    });

    await test('a tap aims at that ball; pulling the cue shows the power, letting go sends one shot that plays at once', async () => {
      const g = lay(three), { page, ctx } = await open(g);
      await page.mouse.click(...await at(page, 0.3, 1.2)); assert.ok(Math.abs((await aim(page)).angle - Math.atan2(-0.2, 0.7)) < 0.001);
      const letGo = await pull(page); assert.match(await page.textContent('.pl-pct'), /^\d+%$/); assert.equal((await sent(page)).length, 0, 'nothing is sent while it is held');
      await letGo(); const [a, more] = await sent(page); assert.ok(a.power > 0.1 && a.power < 1); assert.equal(a.seq, 0); assert.equal(more, undefined);
      await page.waitForFunction(() => { const b = window.PoolTable.balls().find((q) => q.id === 0); return b && b.y > 0.6; }, null, { timeout: 3000 });
      assert.ok(E.applyAction(g, 'me', a).ok); await page.evaluate((m) => window.__push(m), stateOf(g));
      await page.waitForFunction(() => !window.PoolTable.playing(), null, { timeout: 15000 });
      const shown = await page.evaluate(() => window.PoolTable.balls()); for (const b of g.balls) { const s = shown.find((q) => q.id === b.id); assert.ok(Math.abs(s.x - b.x) < 1e-6 && Math.abs(s.y - b.y) < 1e-6, `ball ${b.id} lies where the server has it`); }
      assert.deepEqual(page.errors, []); await ctx.close();
    });

    await test('a cue pushed back to the top does not shoot; a slide turns the line a little; a pull from the white does both', async () => {
      const { page, ctx } = await open(lay(three)), b = await page.locator('.pl-pull').boundingBox();
      await page.mouse.move(b.x + 20, b.y + 30); await page.mouse.down(); await page.mouse.move(b.x + 20, b.y + 120, { steps: 3 }); await page.mouse.move(b.x + 20, b.y + 30, { steps: 3 }); await page.mouse.up();
      assert.equal((await sent(page)).length, 0);
      const before = (await aim(page)).angle, p = await at(page, 0.75, 1.3); await page.mouse.move(...p); await page.mouse.down(); await page.mouse.move(p[0] - 14, p[1], { steps: 4 }); await page.mouse.up();
      const turned = (await aim(page)).angle - before; assert.ok(turned < 0 && turned > -0.4, `turned by ${turned}`);
      const w = await at(page, 0.5, 0.5); await page.mouse.move(...w); await page.mouse.down(); await page.mouse.move(w[0], w[1] + 90, { steps: 5 }); await page.mouse.up();
      const [a] = await sent(page); assert.ok(Math.abs(a.angle) < 0.02, 'pulled down, it goes up'); assert.ok(a.power > 0.2); await ctx.close();
    });

    await test('the ball in the corner sets the spin that is sent', async () => {
      const { page, ctx } = await open(lay(three)), b = await page.locator('.pl-spin').boundingBox();
      await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await page.mouse.down(); await page.mouse.move(b.x + b.width / 2 + 9, b.y + b.height / 2 + 12, { steps: 3 }); await page.mouse.up();
      await (await pull(page))(); const [a] = await sent(page); assert.ok(a.side > 0.2 && a.top < -0.3, JSON.stringify(a)); await ctx.close();
    });

    await test('the white in hand is dragged into place, and never left on another ball', async () => {
      const { page, ctx } = await open(lay(three, { hand: 'table' })), drag = async (from, to) => { await page.mouse.move(...await at(page, ...from)); await page.mouse.down(); await page.mouse.move(...await at(page, ...to), { steps: 6 }); await page.mouse.up(); };
      await drag([0.5, 0.5], [0.3, 1.2]); let a = await aim(page); assert.ok(Math.abs(a.x - 0.5) < 0.01 && Math.abs(a.y - 0.5) < 0.01, 'back where it was');
      await drag([0.5, 0.5], [0.6, 1.4]); a = await aim(page); assert.ok(Math.abs(a.x - 0.6) < 0.02 && Math.abs(a.y - 1.4) < 0.02, JSON.stringify(a));
      await (await pull(page))(); const [s] = await sent(page); assert.ok(Math.abs(s.cue.x - a.x) < 1e-9 && Math.abs(s.cue.y - a.y) < 1e-9); await ctx.close();
    });

    await test('for the 8 a pocket is called: the one the line points at, or the one that is tapped', async () => {
      const { page, ctx } = await open(lay([[0, 0.4, 1.6], [8, 0.1, 1.9], [9, 0.8, 0.3]]));
      assert.match(await page.textContent('.wz-status'), /The 8, top left pocket/); await page.mouse.click(...await at(page, 1, 1)); assert.match(await page.textContent('.wz-status'), /middle right pocket/);
      await (await pull(page))(); assert.equal((await sent(page))[0].call, 3); await ctx.close();
    });

    await test('another player\u2019s shot plays after their cue has lined up; their result stays off the rows until the balls lie still', async () => {
      const g = lay([[0, 0.4, 1.6], [3, 0.1, 1.9], [2, 0.8, 0.4], [9, 0.8, 0.3], [8, 0.5, 1]], { turn: 0 }), { page, ctx } = await open(g, { who: 'p1' });
      await page.evaluate(() => window.__push({ t: 'aim', id: 'me', seq: 0, on: true, x: 0, angle: -0.2, power: 0.4, hook: 0 }));
      assert.match(await page.textContent('.wz-status'), /Ann is aiming/); assert.equal(await page.getAttribute('.pl-pull', 'aria-disabled'), 'true');
      assert.ok(E.applyAction(g, 'me', { type: 'shoot', angle: Math.atan2(-0.3, 0.3), power: 0.4, top: -0.7, seq: 0 }).ok); assert.deepEqual(g.shot.down, [3]);
      await page.evaluate((m) => window.__push(m), stateOf(g, 'p1')); await page.waitForTimeout(150);
      assert.equal(await page.locator('.pl-seat:first-child .pl-chip:not(.down)').count(), 2, 'both still up'); await page.waitForFunction(() => !window.PoolTable.playing(), null, { timeout: 15000 });
      assert.equal(await page.locator('.pl-seat:first-child .pl-chip:not(.down)').count(), 1); assert.match(await page.textContent('.pl-call'), /In! Shoot again/); await ctx.close();
    });

    await test('without a pointer: choose a ball, set the power and shoot, from the keyboard', async () => {
      const { page, ctx } = await open(lay(three));
      await page.focus('[data-pl-in="ball"]'); assert.ok((await page.locator('.pl-keys').boundingBox()).height > 100, 'the controls show when they are used');
      await page.selectOption('[data-pl-in="ball"]', '3'); assert.ok(Math.abs((await aim(page)).angle - Math.atan2(-0.2, 0.7)) < 0.001);
      await page.focus('.pl-pull'); await page.keyboard.press('ArrowDown'); await page.keyboard.press('ArrowDown'); assert.equal(await page.getAttribute('.pl-pull', 'aria-valuenow'), '10'); await page.keyboard.press('Enter');
      assert.equal((await sent(page))[0].power, 0.1); await ctx.close();
    });

    await test('with reduced motion the result shows at once', async () => {
      const g = lay(three), { page, ctx } = await open(g, { who: 'p1', still: true }); assert.ok(E.applyAction(g, 'me', { type: 'shoot', angle: 1.5, power: 0.3, seq: 0 }).ok);
      await page.evaluate((m) => window.__push(m), stateOf(g, 'p1')); await page.waitForTimeout(200); assert.equal(await page.evaluate(() => window.PoolTable.playing()), false); assert.match(await page.textContent('.pl-call'), /Foul/); assert.match(await page.textContent('.wz-status'), /White in hand/); await ctx.close();
    });
  } finally { await browser.close(); server.close(); }
  console.log(`\npool ui: ${passed} passed, ${failed} failed`);
  if (failed) process.exitCode = 1;
})();
