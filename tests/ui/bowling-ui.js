'use strict';
// Bowling in a real browser: the lane and scorecard, rolling by swipe (mouse and touch), cancelling, the accessible
// controls, replay only when a roll is new (never after a reconnect), and 360px phone and desktop layouts.
const assert = require('node:assert/strict');
const { serve, scriptedPage, loadPlaywright, welcome, sessionOk, closeOpenContexts } = require('./harness');
const { chromium } = loadPlaywright();
const bowling = require('../../games/bowling');
const E = require('../../games/bowling/engine');
const model = require('../../games/bowling/model');

let passed = 0; let failed = 0;
async function test(name, fn) { try { await fn(); passed++; console.log('  ok  ' + name); } catch (e) { failed++; console.error('FAIL  ' + name + '\n' + e.stack); } }
const NAMES = ['Ann', 'Bo', 'Cy', 'Di', 'Eve', 'Fay'];
const meta = { id: 'bowling', name: bowling.name, tagline: bowling.tagline, icon: bowling.icon, accent: bowling.accent, seats: bowling.seats, options: bowling.options, rules: bowling.rules, ruleTitles: [] };
const sent = (page) => page.evaluate(() => window.__sent.filter((m) => m.t === 'act'));
const SAFE = { x: 0, angle: 0, power: 0.6, hook: 0 };

/** welcome + the table as seen by seat 0 ('me'). `g` is an engine game; `later` are further states pushed after it. */
function build(g, n, later = []) {
  const room = { code: 'ABCDEF', gameId: 'bowling', hostId: 'me', status: 'playing', options: {}, visibility: 'public', seats: n, min: 2, max: 6, seatLabels: null, deadline: null, now: Date.now(), spectators: [],
    members: g.players.map((p) => ({ id: p.id, name: p.name, bot: false, avatar: '🧙', connected: true, ping: null, username: null })) };
  return [welcome({ games: [meta] }), { t: 'state', room, view: E.viewFor(g, 'me') }, ...later.map((gg) => ({ t: 'state', room, view: E.viewFor(gg, 'me') }))];
}
const fresh = (n = 2, seed = 'ui') => E.createGame(NAMES.slice(0, n).map((name, i) => ({ id: i ? 'p' + i : 'me', name })), { seed });
const rollAs = (g, id) => E.applyAction(g, id, { type: 'roll', ...SAFE, seq: g.seq });
const clone = (g) => JSON.parse(JSON.stringify(g));

(async () => {
  const { server, url } = await serve({ 'GET /api/auth/session': () => sessionOk() });
  const browser = await chromium.launch();
  const open = async (messages, viewport) => {
    const { page, ctx } = await scriptedPage(browser, { messages, viewport });
    await page.goto(url + '/');
    await page.waitForSelector('.bw-alley', { timeout: 8000 });
    return { page, ctx };
  };
  const standing = (page) => page.getAttribute('.bowling-game', 'data-standing');
  const laneBox = (page) => page.locator('.bw-alley').boundingBox();
  const pull = async (page, dx, dy, { steps = 10, from = [0, 0] } = {}) => {
    const b = await laneBox(page);
    const sx = b.x + b.width / 2 + from[0], sy = b.y + b.height * 0.6 + from[1];
    await page.mouse.move(sx, sy);
    await page.mouse.down();
    for (let i = 1; i <= steps; i++) await page.mouse.move(sx + (dx * i) / steps, sy + (dy * i) / steps);
    return { up: () => page.mouse.up(), sx, sy };
  };
  const aims = (page) => page.evaluate(() => window.__sent.filter((m) => m.t === 'aim'));

  await test('the lane has ten pins, the ball, a scorecard row per player and my turn is announced', async () => {
    const { page, ctx } = await open(build(fresh(3), 3), { width: 1280, height: 800 });
    assert.equal(await standing(page), '0,1,2,3,4,5,6,7,8,9');
    assert.match(await page.getAttribute('.bw-alley', 'aria-label'), /Pins standing: 1, 2, 3, 4, 5, 6, 7, 8, 9, 10$/);
    const colours = await page.waitForFunction(() => { // the pins and the ball have loaded and are on the canvas
      const c = document.querySelector('.bw-alley'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let white = 0, blue = 0;
      for (let i = 0; i < d.length; i += 4) { if (d[i] > 235 && d[i + 1] > 235 && d[i + 2] > 230) white++; else if (d[i] < 70 && d[i + 2] > 190) blue++; }
      return white > 3000 && blue > 2000;
    });
    assert.ok(colours);
    assert.equal(await page.locator('.bw-table tbody tr').count(), 3);
    assert.equal(await page.locator('.bw-table thead th').count(), 12);
    assert.match(await page.textContent('.wz-status'), /Your turn.*frame 1, ball 1/);
    assert.match(await page.textContent('.bw-table tr.turn'), /Ann/);
    await ctx.close();
  });

  await test('pulling back and letting go rolls once, with a valid shot that names the current seq', async () => {
    const { page, ctx } = await open(build(fresh(2)), { width: 1280, height: 800 });
    const s = await pull(page, 0, 120);
    assert.equal((await sent(page)).length, 0, 'nothing is sent while the finger is still down');
    await s.up();
    const acts = await sent(page);
    assert.equal(acts.length, 1);
    const a = acts[0].action;
    assert.equal(a.type, 'roll');
    assert.equal(a.seq, 0);
    assert.ok(model.cleanInput(a), 'the shot is valid for the server: ' + JSON.stringify(a));
    assert.ok(a.power > 0.3, 'a long pull is a firm roll');
    assert.ok(Math.abs(a.angle) < 0.05 && a.hook === 0, 'a straight pull is straight');
    // the controls lock until the state changes: a second release cannot roll again
    await (await pull(page, 0, 120)).up();
    assert.equal((await sent(page)).length, 1, 'no second roll');
    await ctx.close();
  });

  await test('how far back is the power, how far to the side is the angle (the other way), and the Curve slider is the hook', async () => {
    const roll = async (dx, dy, curve) => {
      const { page, ctx } = await open(build(fresh(2)), { width: 1280, height: 800 });
      if (curve) await page.locator('[data-bw="hook"]').fill(String(curve));
      await (await pull(page, dx, dy)).up();
      const a = (await sent(page))[0].action;
      await ctx.close();
      return a;
    };
    const right = await roll(-50, 120), left = await roll(50, 120);
    assert.ok(right.angle > 0.3 && left.angle < -0.3, `angles ${left.angle} ${right.angle}`);
    const soft = await roll(0, 50), hard = await roll(0, 170);
    assert.ok(soft.power < 0.4 && hard.power === 1, `power ${soft.power} ${hard.power}`);
    assert.equal((await roll(0, 120, 60)).hook, 0.6);
  });

  await test('letting go near where you pressed, pushing forward, or pressing Escape cancels: nothing is sent', async () => {
    const { page, ctx } = await open(build(fresh(2)), { width: 1280, height: 800 });
    let s = await pull(page, 0, 120);
    await page.mouse.move(s.sx + 3, s.sy + 4, { steps: 4 }); // back at the start
    await s.up();
    assert.equal((await sent(page)).length, 0, 'going back to the start cancels');
    assert.match(await page.textContent('.bw-note'), /pull back/i);
    s = await pull(page, 0, 120);
    await page.keyboard.press('Escape');
    await s.up();
    assert.equal((await sent(page)).length, 0, 'Escape cancels');
    s = await pull(page, 0, -120); // forwards is not a roll
    await s.up();
    assert.equal((await sent(page)).length, 0, 'pushing forward is not a roll');
    await ctx.close();
  });

  await test('dragging sideways places the ball and never rolls; sideways then back does both in one go', async () => {
    const { page, ctx } = await open(build(fresh(2)), { width: 1280, height: 800 });
    let s = await pull(page, -60, 0); await s.up();
    assert.equal((await sent(page)).length, 0);
    const x = Number(await page.inputValue('[data-bw="x"]'));
    assert.ok(x < -10, 'the ball stays where it was put');
    s = await pull(page, 40, 0);
    await page.mouse.move(s.sx + 40, s.sy + 120, { steps: 10 }); await s.up();
    const a = (await sent(page))[0].action;
    assert.ok(a.x * 100 > x + 10, 'the second drag moved the ball first: ' + a.x);
    assert.ok(a.power > 0.3 && Math.abs(a.angle) < 0.1, JSON.stringify(a));
    await ctx.close();
  });

  await test('no Roll button is on show; for a keyboard the sliders and a Roll button appear when they get focus', async () => {
    const { page, ctx } = await open(build(fresh(2)), { width: 1280, height: 800 });
    const seen = () => page.evaluate(() => { const r = document.querySelector('.bw-keys').getBoundingClientRect(); return r.width > 50 && r.height > 50; });
    assert.equal(await seen(), false);
    await page.locator('[data-bw="hook"]').fill('-30');
    await page.locator('[data-bw="x"]').focus();
    assert.equal(await seen(), true);
    await page.locator('[data-bw="power"]').fill('90');
    await page.locator('[data-bw="angle"]').fill('10');
    await page.locator('[data-bw="x"]').fill('25');
    await page.locator('[data-bw-roll]').focus();
    await page.keyboard.press('Enter');
    const a = (await sent(page))[0].action;
    assert.deepEqual([a.x, a.angle, a.power, a.hook], [0.25, 0.1, 0.9, -0.3]);
    assert.ok(model.cleanInput(a));
    await ctx.close();
  });

  await test('the others see the aim: mine is sent while I line up, and theirs moves the ball on my lane', async () => {
    const mine = await open(build(fresh(2)), { width: 1280, height: 800 });
    const s = await pull(mine.page, -50, 120);
    await mine.page.waitForTimeout(150);
    const last = (await aims(mine.page)).pop();
    assert.ok(last && last.on && last.seq === 0 && last.power > 0.3 && last.angle > 0.3, JSON.stringify(last));
    await s.up(); await mine.ctx.close();

    const g = fresh(2); rollAs(g, 'me'); while (g.turn === 0) rollAs(g, 'me');
    const { page, ctx } = await open(build(g, 2), { width: 1280, height: 800 });
    const shot = () => page.evaluate(() => document.querySelector('.bw-alley').toDataURL());
    await page.waitForTimeout(300);
    const before = await shot();
    const aim = (id, seq) => page.evaluate((m) => window.__push(m), { t: 'aim', id, seq, on: true, x: 0.5, angle: -0.2, power: 0.8, hook: 0.3 });
    await aim('p1', g.seq - 1); await page.waitForTimeout(80);
    assert.equal(await shot(), before, 'an aim for an earlier ball is not shown');
    await aim('p1', g.seq); await page.waitForTimeout(80);
    assert.notEqual(await shot(), before, 'their ball and its line are drawn');
    assert.match(await page.textContent('.wz-status'), /lining it up/);
    await ctx.close();
  });

  await test('it is not my turn: no pointer or button roll is sent and the controls are off', async () => {
    const g = fresh(2);
    rollAs(g, 'me');
    while (g.turn === 0) rollAs(g, 'me');
    const { page, ctx } = await open(build(g, 2), { width: 1280, height: 800 });
    assert.match(await page.textContent('.wz-status'), /Bo is up/);
    assert.equal(await page.locator('[data-bw-roll]').isDisabled(), true);
    const s = await pull(page, 0, 150); await s.up();
    assert.equal((await sent(page)).length, 0);
    await ctx.close();
  });

  await test('a reconnect shows the table as it is and does not replay the last roll', async () => {
    const g = fresh(2);
    rollAs(g, 'me');
    const { page, ctx } = await open(build(g, 2), { width: 1280, height: 800 });
    assert.equal(await page.getAttribute('.bowling-game', 'data-anim'), '0');
    // the same state again (a reconnect re-sends it): still no replay
    await page.evaluate((m) => window.__push(m), build(g, 2)[1]);
    await page.waitForTimeout(150);
    assert.equal(await page.getAttribute('.bowling-game', 'data-anim'), '0');
    await ctx.close();
  });

  await test('a new roll is replayed once: the alley moves, the result is called, then the table shows the server\'s pins', async () => {
    const g = fresh(2);
    const before = clone(g);
    // pick a seed whose first ball leaves pins standing, so the end state differs from a strike
    let g2 = fresh(2, 'replay');
    rollAs(g2, 'me');
    const shot = g2.shot;
    assert.ok(shot.count > 0 && shot.count < 10, 'this seed leaves pins up: ' + shot.count);
    const { page, ctx } = await open(build(fresh(2, 'replay')), { width: 1280, height: 800 });
    await page.evaluate((m) => window.__push(m), build(g2, 2)[1]);
    await page.waitForSelector('.bowling-game[data-anim="1"]', { timeout: 3000 });
    assert.equal((await page.textContent('.bw-table tbody tr:first-child .bw-fr')).trim(), '', 'the card waits for the pins');
    const picture = () => page.evaluate(() => document.querySelector('.bw-alley').toDataURL('image/jpeg', 0.3));
    const p0 = await picture();
    await page.waitForTimeout(500);
    assert.notEqual(await picture(), p0, 'the alley moves');
    await page.waitForSelector('.bw-call:not([hidden])', { timeout: 12000 });
    assert.match(await page.textContent('.bw-call'), new RegExp(String(shot.count)));
    await page.waitForSelector('.bowling-game[data-anim="0"]', { timeout: 12000 });
    assert.equal(await standing(page), shot.standing.filter((p) => !shot.pinsDown.includes(p)).join(), 'the settled lane shows the server\'s pins');
    assert.match(await page.textContent('.bw-note'), new RegExp(`Ann: ${shot.count} pins?`));
    void before;
    await ctx.close();
  });

  await test('a state with an older or equal seq never starts a replay', async () => {
    const g = fresh(2);
    rollAs(g, 'me');
    const { page, ctx } = await open(build(g, 2), { width: 1280, height: 800 });
    await page.evaluate((m) => window.__push(m), build(fresh(2), 2)[1]); // seq 0 again (e.g. a late message)
    await page.waitForTimeout(150);
    assert.equal(await page.getAttribute('.bowling-game', 'data-anim'), '0');
    await ctx.close();
  });

  await test('reduced motion shows the result at once without animating', async () => {
    const g = fresh(2, 'replay');
    const { page, ctx } = await open(build(fresh(2, 'replay')), { width: 1280, height: 800 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    rollAs(g, 'me');
    await page.evaluate((m) => window.__push(m), build(g, 2)[1]);
    await page.waitForTimeout(200);
    assert.equal(await page.getAttribute('.bowling-game', 'data-anim'), '0');
    assert.notEqual(await standing(page), '0,1,2,3,4,5,6,7,8,9');
    await ctx.close();
  });

  await test('game over: the winner is named, a tie is shared, the host can start again', async () => {
    const mk = (a, b) => { const g = fresh(2); g.rolls[0] = [a, 0, ...Array(18).fill(0)]; g.rolls[1] = [b, 0, ...Array(18).fill(0)]; g.phase = 'gameOver'; return g; };
    let { page, ctx } = await open(build(mk(7, 3), 2), { width: 1280, height: 800 });
    assert.match(await page.textContent('.sheet h2'), /You won/);
    assert.equal(await page.locator('[data-bw-act="again"]').count(), 1);
    await ctx.close();
    ({ page, ctx } = await open(build(mk(4, 4), 2), { width: 1280, height: 800 }));
    assert.match(await page.textContent('.sheet h2'), /draw/i);
    await ctx.close();
    const three = () => { const g = fresh(3); [6, 6, 2].forEach((p, i) => { g.rolls[i] = [p, 0, ...Array(18).fill(0)]; }); g.phase = 'gameOver'; return g; };
    ({ page, ctx } = await open(build(three(), 3), { width: 1280, height: 800 }));
    assert.match(await page.textContent('.sheet h2'), /share the win/);
    await ctx.close();
  });

  await test('360x640 phone: six players, the lane, and the controls all fit on screen with no sideways scroll', async () => {
    const { page, ctx } = await open(build(fresh(6), 6), { width: 360, height: 640 });
    await page.waitForTimeout(200);
    const r = await page.evaluate(() => {
      const b = (s) => document.querySelector(s).getBoundingClientRect();
      return { overflowX: document.documentElement.scrollWidth - innerWidth, rollBottom: b('[data-bw="hook"]').bottom, laneW: b('.bw-alley').width, laneH: b('.bw-alley').height, laneTop: b('.bw-alley').top, statusBottom: b('.wz-status').bottom, h: innerHeight };
    });
    assert.ok(r.overflowX <= 1, `sideways scroll ${r.overflowX}px`);
    assert.ok(r.rollBottom <= r.h, `Curve slider below the screen: ${r.rollBottom} > ${r.h}`);
    assert.ok(r.laneW >= 40 && r.laneH >= 170, `the lane is usable: ${r.laneW}x${r.laneH}`);
    const touch = await page.evaluate(() => [...document.querySelectorAll('[data-bw="hook"]')].map((e) => e.getBoundingClientRect().height));
    assert.ok(touch.every((h) => h >= 44), 'controls are big enough to touch: ' + touch);
    await ctx.close();
  });

  // newCDPSession and touch dispatch are Chromium-only: the other engines skip this case rather than fail it
  if ((process.env.TV_BROWSER || 'chromium') === 'chromium') await test('a touch pull on a phone rolls (real touch events)', async () => {
    const { page, ctx } = await open(build(fresh(2), 2), { width: 360, height: 640 });
    const cdp = await ctx.newCDPSession(page);
    const b = await laneBox(page);
    const x = b.x + b.width / 2, y = b.y + b.height * 0.5;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 1 }] });
    for (let i = 1; i <= 8; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + i, y: y + i * 14, id: 1 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(100);
    const acts = await sent(page);
    assert.equal(acts.length, 1, 'one roll from one touch pull');
    assert.ok(model.cleanInput(acts[0].action) && acts[0].action.power > 0.2);
    await ctx.close();
  });

  await test('the scorecard shows marks and running scores', async () => {
    const g = fresh(2);
    g.rolls[0] = [10, 7, 3, 5];
    const { page, ctx } = await open(build(g, 2), { width: 1280, height: 800 });
    const row = await page.textContent('.bw-table tbody tr:first-child');
    assert.match(row, /X/);
    assert.match(row, /\//);
    assert.match(row, /20/); // 10 + 7 + 3
    await ctx.close();
  });

  await closeOpenContexts();
  await browser.close();
  server.close();
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
