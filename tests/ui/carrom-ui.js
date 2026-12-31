'use strict';
// Carrom in a real browser: the board and pieces, dragging to place and aim, the keyboard, four
// seats and each seat's view, the shot playback, the game-over sheet and a phone-width layout.
const assert = require('node:assert/strict');
const { serve, scriptedPage, loadPlaywright, tableMessages, sessionOk, closeOpenContexts } = require('./harness');
const { chromium } = loadPlaywright();
const E = require('../../games/carrom/engine');

let passed = 0; let failed = 0;
async function test(name, fn) { try { await fn(); passed++; console.log('  ok  ' + name); } catch (e) { failed++; console.error('FAIL  ' + name + '\n' + e.stack); } }
const four = [{ id: 'p0', name: 'Ann' }, { id: 'p1', name: 'Bo' }, { id: 'p2', name: 'Cy' }, { id: 'p3', name: 'Di' }];
const sent = (page) => page.evaluate(() => window.__sent.filter((m) => m.t === 'act'));
const fresh = (n = 4) => E.createGame(four.slice(0, n));
/** welcome + the table as seen by `viewer`; `later` are states sent after it, in order. */
function msgsFor(g, viewer = 'p0', later = []) {
  const m = tableMessages('carrom', four.map((p) => ({ id: p.id, name: p.name })));
  m[1].view = E.viewFor(g, viewer);
  return [m[0], m[1], ...later.map((gg) => ({ t: 'state', room: m[1].room, view: E.viewFor(gg, viewer) }))];
}
/** The discs as the canvas shows them now: { id, kind, colour, x, y (0..1, down the screen), alpha, sink, lift }. */
const discs = (page) => page.evaluate(() => window.CarromPlayback.discs().map((d) => ({ ...d })));
const coins = async (page) => (await discs(page)).filter((d) => d.kind === 'coin').length;
/** Has the canvas really been painted at a point of the board (0..1)? */
const painted = (page, x, y) => page.evaluate(([px, py]) => { const c = document.querySelector('.cb-discs'), k = c.width / 1180; return c.getContext('2d').getImageData(Math.round((px * 1000 + 90) * k), Math.round((py * 1000 + 90) * k), 1, 1).data[3] > 200; }, [x, y]);
const box = (page, sel) => page.locator(sel).first().boundingBox();

(async () => {
  const { server, url } = await serve({ 'GET /api/auth/session': () => sessionOk() });
  const browser = await chromium.launch();
  const open = async (m, viewport) => {
    const { page, ctx } = await scriptedPage(browser, { messages: m, viewport });
    await page.goto(url + '/');
    await page.waitForSelector('.cb-svg', { timeout: 8000 });
    return { page, ctx };
  };

  await test('board: 18 coins and the queen on the opening layout, the striker on my turn, the whole board on screen', async () => {
    const { page, ctx } = await open(msgsFor(fresh()));
    assert.equal(await coins(page), 18);
    assert.equal((await discs(page)).filter((d) => d.kind === 'queen').length, 1);
    assert.equal((await discs(page)).filter((d) => d.kind === 'striker').length, 1);
    for (const d of await discs(page)) assert.equal(await painted(page, d.x, d.y), true, `${d.id} is painted where it lies`);
    assert.equal(await painted(page, 0.5, 0.3), false, 'and nothing where no disc is');
    const onScreen = await page.evaluate(() => { const s = document.querySelector('.cb-svg').getBoundingClientRect(); const b = document.querySelector('.cb-board').getBoundingClientRect(); return b.x >= s.x - 1 && b.y >= s.y - 1 && b.right <= s.right + 1 && b.bottom <= s.bottom + 1 && b.height > 200; });
    assert.equal(onScreen, true, 'the board is drawn inside the table area');
    assert.match(await page.textContent('.wz-status'), /Your turn/);
    await ctx.close();
  });

  await test('four seats: each shows its colour, its team’s score and whose turn it is', async () => {
    const { page, ctx } = await open(msgsFor(fresh(4)));
    assert.equal(await page.locator('.cb-seat').count(), 4);
    assert.match(await page.textContent('.cb-seat.turn'), /Ann/);
    assert.match(await page.textContent('.cb-seat:nth-child(2)'), /Black/);
    await ctx.close();
  });

  await test('dragging on the board aims: pulling back to the left of the striker flicks to the right, on release', async () => {
    const { page, ctx } = await open(msgsFor(fresh()));
    const s = await box(page, '.cb-striker');
    const sx = s.x + s.width / 2, sy = s.y + s.height / 2;
    // press well away from the striker (so it is not grabbed), then pull back: the flick goes from the pointer towards the striker
    await page.mouse.move(sx - 20, sy + 40);
    await page.mouse.down();
    await page.mouse.move(sx - 60, sy + 95, { steps: 6 });
    assert.equal(await page.evaluate(() => getSelection().isCollapsed), true, 'aiming selects nothing (Safari paints a selection over the board)');
    const [, angle, power] = (await page.textContent('.cb-tip')).match(/Aim (-?\d+)° · power (\d+)%/).map(Number);
    await page.mouse.up();
    assert.ok(angle > 0, `the flick goes to the player’s right (angle ${angle})`);
    assert.ok(power > 0, `the drag sets a power (${power}%)`);
    const sentNow = await sent(page);
    assert.equal(sentNow.length, 1, 'releasing the drag sends one flick');
    const a = sentNow.at(-1).action;
    assert.equal(a.type, 'flick');
    assert.ok(a.angle > 0 && a.power > 0);
    await ctx.close();
  });

  await test('a release moves the striker at once, before the server answers; with no answer it goes back to its spot', async () => {
    const { page, ctx } = await open(msgsFor(fresh()));
    const s = await box(page, '.cb-striker');
    const sx = s.x + s.width / 2, sy = s.y + s.height / 2;
    const at = async () => { const d = (await discs(page)).find((q) => q.id === 'striker'); return d ? [d.x, d.y] : null; };
    await page.mouse.move(sx - 20, sy + 40);
    await page.mouse.down();
    await page.mouse.move(sx - 60, sy + 95, { steps: 6 });
    const before = await at();
    await page.mouse.up();
    // the browser runs the server's own physics, so the shot starts at once; no reply comes in this test
    await page.waitForFunction((y) => { const d = window.CarromPlayback.discs().find((q) => q.id === 'striker'); return d && d.y < y - 0.05; }, before[1], { timeout: 2000 });
    assert.equal((await sent(page)).length, 1, 'the flick is sent');
    assert.equal(await page.locator('.cb-striker').count(), 0, 'and there is no second shot to take meanwhile');
    await page.waitForFunction(() => /Your turn/.test(document.querySelector('.wz-status').textContent), null, { timeout: 12000 });
    assert.deepEqual(await at(), before, 'with no answer the striker is back on its place');
    assert.equal(await coins(page), 18, 'and so are the coins');
    await ctx.close();
  });

  await test('my shot goes on without a jump when the server answers, and ends on the server\u2019s board', async () => {
    const g = fresh(2); const { page, ctx } = await open(msgsFor(g));
    const s = await box(page, '.cb-striker'), sx = s.x + s.width / 2, sy = s.y + s.height / 2;
    await page.mouse.move(sx + 10, sy); await page.mouse.down(); await page.mouse.move(sx + 4, sy + 95, { steps: 6 }); await page.mouse.up();
    const a = (await sent(page)).at(-1).action;
    assert.equal(E.applyAction(g, 'p0', a).ok, true);
    await page.waitForFunction(() => { const d = window.CarromPlayback.discs().find((q) => q.id === 'striker'); return d && d.y < 0.8; }, null, { timeout: 2000 });
    const [was, now] = await page.evaluate((m) => { const at = () => { const d = window.CarromPlayback.discs().find((q) => q.id === 'striker'); return [d.x, d.y]; }; const w = at(); window.__push(m); return [w, at()]; }, { t: 'state', room: msgsFor(g)[1].room, view: E.viewFor(g, 'p0') });
    assert.ok(Math.hypot(was[0] - now[0], was[1] - now[1]) < 0.12, `the striker goes on from where it was (${was} -> ${now})`);
    // the last picture before the table is redrawn must already be the server's board: the same physics on both sides
    const last = await page.evaluate(() => new Promise((resolve) => { let seen = null; const look = () => { const d = window.CarromPlayback.discs(); if (d.some((q) => q.id === 'striker')) { seen = d.map((q) => ({ ...q })); requestAnimationFrame(look); } else resolve(seen); }; look(); }));
    for (const c of g.coins) { const d = last.find((q) => q.id === c.id); assert.ok(d && Math.hypot(d.x - c.x, 1 - d.y - c.y) < 1e-4, `${c.id} came to rest where the server says`); }
    await ctx.close();
  });

  await test('a friend who lines up is seen: their striker on their side, its line, and nothing for an old aim', async () => {
    const g = fresh(2); g.turn = 1; const { page, ctx } = await open(msgsFor(g));
    const aim = (seq) => page.evaluate((q) => window.__push({ t: 'aim', id: 'p1', seq: q, on: true, x: 0.5, angle: 0, power: 0.8, hook: 0 }), seq);
    await aim(5); await page.waitForTimeout(60);
    assert.equal((await discs(page)).some((d) => d.id === 'striker'), false, 'an aim for another board is not shown');
    await aim(0); await page.waitForTimeout(60);
    const d = (await discs(page)).find((q) => q.id === 'striker');
    assert.ok(d && Math.abs(d.x - 0.35) < 1e-6 && Math.abs(d.y - 0.12) < 1e-6, `on the far baseline, seen from here (${JSON.stringify(d)})`);
    assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('.cb-path')).visibility), 'visible');
    assert.equal(await page.locator('.cb-striker').count(), 0, 'it is only a picture: nothing of it can be used here');
    await ctx.close();
  });

  await test('the board and the striker track keep their size and place when the turn passes', async () => {
    const measure = async (viewer) => {
      const { page, ctx } = await open(msgsFor(fresh(), viewer));
      const board = await box(page, '.cb-svg');
      const track = await box(page, '.cb-slider');
      await ctx.close();
      return { board, track };
    };
    const mine = await measure('p0');
    const theirs = await measure('p1');
    assert.equal(Math.round(mine.board.width), Math.round(theirs.board.width), 'the board keeps its width');
    assert.equal(Math.round(mine.board.height), Math.round(theirs.board.height), 'the board keeps its height');
    assert.equal(Math.round(mine.track.y), Math.round(theirs.track.y), 'the striker track stays in place');
  });

  await test('on one page, the board and the striker track do not move when a shot passes the turn', async () => {
    const g = fresh();
    const opening = JSON.parse(JSON.stringify(g));
    const { page: before, ctx: beforeCtx } = await open(msgsFor(opening, 'p0'));
    const first = { board: await box(before, '.cb-svg'), track: await box(before, '.cb-slider') };
    await beforeCtx.close();
    const res = E.applyAction(g, 'p0', { type: 'flick', x: 0.5, angle: 0, power: 0.6, seq: g.seq });
    assert.equal(res.ok, true, `the shot should be legal: ${res.error || ''}`);
    const { page, ctx } = await open(msgsFor(JSON.parse(JSON.stringify(opening)), 'p0', [g]));
    await page.waitForFunction(() => !(document.querySelector('.cb-seat.turn') || { textContent: '' }).textContent.includes('Ann'), null, { timeout: 8000 });
    const after = { board: await box(page, '.cb-svg'), track: await box(page, '.cb-slider') };
    assert.equal(Math.round(after.board.width), Math.round(first.board.width), 'the board keeps its width');
    assert.equal(Math.round(after.board.height), Math.round(first.board.height), 'the board keeps its height');
    assert.equal(Math.round(after.track.y), Math.round(first.track.y), 'the striker track stays in place');
    await ctx.close();
  });

  await test('dragging forward of the striker (no pull back) sets no power and sends nothing', async () => {
    const { page, ctx } = await open(msgsFor(fresh()));
    const s = await box(page, '.cb-striker');
    const sx = s.x + s.width / 2, sy = s.y + s.height / 2;
    await page.mouse.move(sx, sy);
    await page.mouse.down();
    await page.mouse.move(sx, sy - 80, { steps: 4 });
    await page.mouse.up();
    assert.match(await page.textContent('.cb-tip'), /Drag your striker along the baseline/, 'no aim is set');
    assert.equal((await sent(page)).length, 0, 'nothing was sent');
    await ctx.close();
  });

  await test('while aiming, a ring shows where the striker first touches: the coin in its way, or the cushion', async () => {
    const g = fresh(2); const { page, ctx } = await open(msgsFor(g));
    assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('.cb-touch')).visibility), 'hidden', 'nothing before there is an aim');
    const s = await box(page, '.cb-striker'), sx = s.x + s.width / 2, sy = s.y + s.height / 2;
    const read = async () => { await page.waitForTimeout(60); return page.evaluate(() => { const t = document.querySelector('.cb-touch'), n = (k) => +t.getAttribute(k); const c = window.CarromPlayback.discs().filter((d) => d.kind !== 'striker').map((d) => Math.hypot(d.x * 1000 - n('cx'), d.y * 1000 - n('cy')) - 26 - d.r * 1000); return { shown: getComputedStyle(t).visibility, x: n('cx'), y: n('cy'), gap: Math.min(...c) }; }); };
    await page.mouse.move(sx, sy + 20); await page.mouse.down(); await page.mouse.move(sx, sy + 90, { steps: 5 });
    const hit = await read(); assert.equal(hit.shown, 'visible'); assert.ok(Math.abs(hit.gap) < 1.5, `it rests against a coin (gap ${hit.gap})`);
    await page.mouse.move(sx + 90, sy + 60, { steps: 5 });
    await page.waitForFunction((was) => document.querySelector('.cb-touch').getAttribute('cx') !== String(was), hit.x, { timeout: 5000 }); // drawn with the next frame
    const wall = await read(); assert.ok(Math.abs(wall.x - 26) <= 1 || Math.abs(wall.y - 26) <= 1, `it rests against the cushion (${wall.x}, ${wall.y})`); assert.ok(wall.gap > -1, 'and passes no coin on the way');
    await ctx.close();
  });

  await test('the striker is set only from the bottom slider: a drag on the board pulls the aim and never moves it, and a new spot clears the aim', async () => {
    const { page, ctx } = await open(msgsFor(fresh()));
    const before = Number(await page.getAttribute('.cb-striker', 'cx'));
    const s = await box(page, '.cb-striker');
    const sx = s.x + s.width / 2, sy = s.y + s.height / 2;
    await page.mouse.move(sx, sy);
    await page.mouse.down();
    await page.mouse.move(sx + 60, sy, { steps: 6 });
    await page.mouse.up();
    assert.equal(Number(await page.getAttribute('.cb-striker', 'cx')), before, 'a drag on the board must not move the striker');
    assert.equal((await sent(page)).length, 0, 'a drag that does not release a pull is not a shot');
    const tr = await box(page, '.cb-track');
    await page.mouse.click(tr.x + tr.width * 0.75, tr.y + tr.height / 2);
    const moved = Number(await page.getAttribute('.cb-striker', 'cx'));
    assert.ok(moved > before, `the slider moved the striker right (${before} → ${moved})`);
    assert.equal((await sent(page)).length, 0, 'placing the striker is not a shot');
    assert.match(await page.textContent('.cb-tip'), /Drag your striker along the baseline/, 'the aim was cleared by the move');
    await ctx.close();
  });

  await test('keyboard: the striker moves with the arrows, Up sets the power, and Enter sends that spot and power', async () => {
    const { page, ctx } = await open(msgsFor(fresh()));
    await page.focus('[data-id="striker"]');
    for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowRight'); // moving the striker first (it clears any aim)
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('ArrowUp');
    assert.match(await page.textContent('.cb-tip'), /power 10%/);
    assert.equal(await page.getAttribute('[data-id="striker"]', 'aria-valuenow'), '53', 'the slider value follows the striker');
    await page.keyboard.press('Enter');
    const a = (await sent(page)).at(-1).action;
    assert.equal(a.type, 'flick');
    assert.equal(a.x, 0.53, 'the striker moved three steps from the centre spot');
    assert.equal(a.power, 0.1);
    await ctx.close();
  });

  await test('each seat sees its own side at the bottom: the striker is on the lower half for all four viewers', async () => {
    for (const viewer of ['p0', 'p1', 'p2', 'p3']) {
      const g = fresh();
      g.turn = Number(viewer.slice(1));
      const { page, ctx } = await open(msgsFor(g, viewer));
      const low = await page.evaluate(() => { const s = document.querySelector('.cb-svg').getBoundingClientRect(); const st = document.querySelector('.cb-striker').getBoundingClientRect(); return st.y > s.y + s.height / 2; });
      assert.equal(low, true, `${viewer}: striker on the near side`);
      await ctx.close();
    }
  });

  await test('not my turn: no controls, the status names the seat to play, and the coins are still shown', async () => {
    const g = fresh(); g.turn = 1;
    const { page, ctx } = await open(msgsFor(g, 'p0'));
    assert.equal(await page.locator('[data-aim]').count(), 0);
    assert.equal(await page.locator('.cb-striker').count(), 0);
    assert.equal((await discs(page)).filter((d) => d.kind === 'striker').length, 0);
    assert.match(await page.textContent('.wz-status'), /Bo is aiming/);
    assert.equal(await coins(page), 18);
    await ctx.close();
  });

  await test('shot playback: controls are hidden while a shot plays, then the board is redrawn for the next seat', async () => {
    const g = fresh();
    const first = msgsFor(g, 'p0');
    assert.equal(E.applyAction(g, 'p0', { seq: g.seq, type: 'flick', x: 0.5, angle: 0, power: 0.05 }).ok, true);
    const { page, ctx } = await scriptedPage(browser, { messages: [first[0], first[1]], viewport: { width: 390, height: 844 } });
    await page.goto(url + '/');
    await page.waitForSelector('.cb-svg', { timeout: 8000 });
    // the shot arrives once the table is on screen (the game script loads on first use, so it must not race the first state)
    await page.evaluate((m) => window.__push(m), { t: 'state', room: first[1].room, view: E.viewFor(g, 'p0') });
    await page.waitForFunction(() => /Shot in play/.test(document.querySelector('.wz-status')?.textContent || ''), null, { timeout: 4000 });
    await page.waitForFunction(() => /is aiming/.test(document.querySelector('.wz-status')?.textContent || ''), null, { timeout: 15000 });
    assert.equal(await coins(page), 18, 'the board is redrawn after the shot');
    await ctx.close();
  });

  await test('an opposite seat sets up on its own baseline; a shot without its start (another version of the physics) plays from the keyframes', async () => {
    const g = fresh(2);
    g.turn = 1;
    const { page, ctx } = await open(msgsFor(g));
    try {
      await page.clock.install();
      assert.equal(E.applyAction(g, 'p1', { seq: g.seq, type: 'flick', x: 0.3, angle: 0, power: 0.05 }).ok, true);
      const view = E.viewFor(g, 'p0');
      const striker = view.shot.keyframes[0].d.find(([id]) => id === 'striker');
      const coin = ['c1', 0.25, 0.25];
      view.shot.keyframes = [
        { t: 0, d: [striker, coin] },
        { t: 0.5, d: [striker, ['c1', 0.5, 0.5]] },
        { t: 1, d: [striker] },
      ];
      view.shot.events = []; delete view.shot.start;
      await page.evaluate((next) => window.__push(next), { t: 'state', room: msgsFor(g)[1].room, view });
      const read = async (id) => (await discs(page)).find((d) => d.id === id) || null;
      await page.clock.runFor(100);
      const start = await read('striker');
      assert.ok(Math.abs(start.x - 0.5) < 0.02 && Math.abs(start.y - 0.12) < 0.001, 'the striker starts near the centre of the opposite baseline');
      await page.clock.runFor(900);
      const set = await read('striker');
      assert.ok(Math.abs(set.x - 0.7) < 0.001 && Math.abs(set.y - start.y) < 0.001, 'the striker slides along that baseline');
      await page.clock.runFor(1000);
      const disc = await read('c1');
      assert.equal(disc.x, 0.5, 'the coin moved to its second keyframe');
      assert.ok(disc.alpha > 0 && disc.alpha < 1, 'the pocketed coin is fading');
      await page.clock.runFor(330);
      for (let k = 0; k < 50 && await read('c1'); k++) await page.clock.runFor(20); // the last frame can fall just after
      assert.equal(await read('c1'), null, 'the faded coin is gone from the board');
    } finally { await ctx.close(); }
  });

  await test('game over: the winning team sees they won, and the other team sees they lost', async () => {
    const g = fresh();
    E.applyAction(g, 'p0', { type: 'resign' });
    const { page, ctx } = await open(msgsFor(g, 'p1'));
    await page.waitForSelector('.overlay', { timeout: 9000 }); // the result is held back for the board and the last shot
    assert.match(await page.textContent('.overlay'), /You won/);
    await ctx.close();
    const l = await open(msgsFor(g, 'p0'));
    await l.page.waitForSelector('.overlay', { timeout: 9000 });
    assert.match(await l.page.textContent('.overlay'), /Bo & Di won/);
    await l.ctx.close();
  });

  /** A won game: the last coin of the winning team goes in, so the board goes to game over with the final shot. */
  function winningShot() {
    const g = fresh();
    g.coins = [{ id: 'w1', kind: 'coin', colour: 'w', x: 0.03, y: 0.03, r: 0.022 }]; // inside a pocket
    g.score = { w: 8, b: 0 }; g.queenHeld = 'w';
    const before = msgsFor(g, 'p0');
    E.applyAction(g, 'p0', { seq: g.seq, type: 'flick', x: 0.2, angle: 0, power: 0.05 });
    return { g, first: before[0], table: before[1], end: { t: 'state', room: before[1].room, view: E.viewFor(g, 'p0') } };
  }

  await test('the real rules on the table: cover the queen now, a coin for the other team, and a last coin that came too soon', async () => {
    const at = (id, colour, x, y) => ({ id, kind: id === 'q' ? 'queen' : 'coin', colour, x, y, r: 0.022 }), IN = [0.03, 0.03];
    for (const [w, h] of [[320, 568], [1280, 800]]) for (const [coins, score, call, status] of [
      [[at('q', null, ...IN), at('w1', 'w', 0.6, 0.6)], { w: 3, b: 2 }, /Now cover it/, /Cover the queen/],
      [[at('b1', 'b', ...IN), at('q', null, 0.6, 0.6)], { w: 3, b: 2 }, /for Black/, /is aiming/],
      [[at('w9', 'w', ...IN), at('q', null, 0.6, 0.6)], { w: 8, b: 2 }, /Too soon/, /is aiming/],
    ]) {
      const g = fresh(); g.coins = coins; g.score = { ...score }; const before = msgsFor(g, 'p0');
      const { page, ctx } = await scriptedPage(browser, { messages: before, viewport: { width: w, height: h } }); await page.goto(url + '/'); await page.waitForSelector('.cb-svg');
      if (score.w === 8) assert.match(await page.textContent('.wz-status'), /The queen first/);
      E.applyAction(g, 'p0', { seq: g.seq, type: 'flick', x: 0.5, angle: 0, power: 0.05 });
      await page.evaluate((m) => window.__push(m), { t: 'state', room: before[1].room, view: E.viewFor(g, 'p0') });
      await page.waitForFunction(() => { const e = document.querySelector('.cb-call'); return e && !e.hidden && e.textContent; }, null, { timeout: 9000 });
      assert.match(await page.textContent('.cb-call'), call); assert.match(await page.textContent('.wz-status'), status);
      const out = await page.evaluate(() => { const r = document.querySelector('.cb-call').getBoundingClientRect(), t = document.querySelector('.wz-status'); return r.left < 0 || r.right > innerWidth || t.scrollWidth > t.clientWidth + 1 || document.documentElement.scrollWidth > innerWidth; }); assert.equal(out, false, `${w}: everything fits`);
      const dots = await page.evaluate(() => [...document.querySelectorAll('.cb-rack i')].map((e) => { const r = e.getBoundingClientRect(); return [r.width, r.height]; })); assert.equal(dots.length, 20); assert.ok(dots.every(([x, y]) => x > 6 && Math.abs(x - y) < 1), `${w}: the coins in the racks are round: ${dots[0]}`);
      if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/cr-${w}-${coins[0].id}.png` });
      await ctx.close();
    }
  });

  await test('game over: the result sheet waits for the final shot to finish playing, then appears', async () => {
    const { first, table, end } = winningShot();
    const { page, ctx } = await scriptedPage(browser, { messages: [first, table], viewport: { width: 390, height: 844 } });
    await page.goto(url + '/');
    await page.waitForSelector('.cb-svg', { timeout: 8000 });
    await page.evaluate((m) => window.__push(m), end); // the last shot arrives once the table is on screen
    // the status already names the result, but the final shot is still moving: the sheet must not cover it yet
    await page.waitForFunction(() => /all nine/.test(document.querySelector('.wz-status')?.textContent || ''), null, { timeout: 4000 });
    assert.equal(await page.locator('.overlay').count(), 0, 'no overlay over the board while the last shot is in play');
    await page.waitForSelector('.overlay', { timeout: 15000 });
    assert.match(await page.textContent('.overlay'), /You won/);
    await ctx.close();
  });

  await test('play again during the final shot: the new opening board and the Flick control show at once, with no old frame', async () => {
    const { first, table, end } = winningShot();
    const again = { t: 'state', room: table.room, view: E.viewFor(fresh(), 'p0') };
    const { page, ctx } = await scriptedPage(browser, { messages: [first, table, end], viewport: { width: 390, height: 844 } });
    await page.goto(url + '/');
    await page.waitForFunction(() => /all nine/.test(document.querySelector('.wz-status')?.textContent || ''), null, { timeout: 8000 });
    // the host presses Play again while the final shot is still moving
    await page.evaluate((m) => window.__push(m), again);
    await page.waitForFunction(() => /Your turn/.test(document.querySelector('.wz-status')?.textContent || ''), null, { timeout: 4000 });
    assert.equal(await coins(page), 18, 'the opening coins, not the old frame');
    assert.match(await page.textContent('.cb-tip'), /Drag your striker/, 'the new turn’s tip is there straight away');
    assert.equal(await page.locator('.overlay').count(), 0, 'no result sheet from the old match');
    await page.waitForTimeout(1200); // the old playback would have ended by now: nothing may change the new board
    assert.match(await page.textContent('.cb-tip'), /Drag your striker/);
    assert.equal(await coins(page), 18);
    await ctx.close();
  });

  await test('a completed drag on the board flicks on release, without the Flick button', async () => {
    const { page, ctx } = await open(msgsFor(fresh()));
    const s = await box(page, '.cb-striker');
    const sx = s.x + s.width / 2, sy = s.y + s.height / 2;
    await page.mouse.move(sx - 20, sy + 40);
    await page.mouse.down();
    await page.mouse.move(sx - 60, sy + 95, { steps: 6 });
    await page.mouse.up();
    const sentActs = await sent(page);
    assert.equal(sentActs.length, 1, 'releasing the drag sends the flick');
    assert.equal(sentActs[0].action.type, 'flick');
    assert.ok(sentActs[0].action.angle > 0 && sentActs[0].action.power > 0);
    await ctx.close();
  });

  await test('a tap on the board neither flicks nor leaves an aim behind; a cancelled drag does not flick either', async () => {
    const { page, ctx } = await open(msgsFor(fresh()));
    const s = await box(page, '.cb-striker');
    const sx = s.x + s.width / 2, sy = s.y + s.height / 2;
    const tipBefore = await page.textContent('.cb-tip');
    await page.mouse.click(sx - 40, sy + 20);
    assert.equal(await page.textContent('.cb-tip'), tipBefore, 'a tap is not a pull');
    assert.equal((await sent(page)).length, 0, 'a tap does not fire');
    await page.mouse.move(sx - 20, sy + 40);
    await page.mouse.down();
    await page.mouse.move(sx - 60, sy + 95, { steps: 6 });
    await page.evaluate(() => document.querySelector('.cb-svg').dispatchEvent(new PointerEvent('pointercancel', { bubbles: true, pointerId: 1 })));
    await page.mouse.up();
    assert.equal((await sent(page)).length, 0, 'a cancelled drag does not fire');
    assert.equal(await page.textContent('.cb-tip'), tipBefore, 'and leaves no aim behind');
    await ctx.close();
  });

  await test('a pull may start anywhere on the board: the same pull gives the same shot, so the hand need not cover the striker', async () => {
    const shots = [];
    for (const [ox, oy] of [[0, 10], [-90, -150]]) {
      const { page, ctx } = await open(msgsFor(fresh(2))); const s = await box(page, '.cb-striker'), x = s.x + s.width / 2 + ox, y = s.y + s.height / 2 + oy;
      await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x - 20, y + 80, { steps: 6 }); await page.mouse.up();
      const a = (await sent(page)).at(-1).action; shots.push([a.angle, a.power]); await ctx.close();
    }
    assert.ok(Math.abs(shots[0][0] - shots[1][0]) < 0.02 && Math.abs(shots[0][1] - shots[1][1]) < 0.02, JSON.stringify(shots));
  });

  await test('the first time: the how-to-play cards open with the real board, step through, keep focus, and do not open again', async () => {
    const { page, ctx } = await scriptedPage(browser, { messages: msgsFor(fresh()), viewport: { width: 390, height: 844 }, firstTime: true });
    // Each new card mounts a fresh sheet. Test the controls without the entrance animation moving them.
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(url + '/');
    await page.waitForSelector('.ht-overlay', { timeout: 8000 });
    const titles = [];
    const expected = ['The board', 'Take the shot', 'Pocketing', 'The queen', 'The striker', 'Winning'];
    for (let i = 0; i < 6; i++) {
      await page.waitForFunction((t) => (document.querySelector('.ht-overlay h2') || {}).textContent === t, expected[i], { timeout: 4000 });
      titles.push(await page.textContent('.ht-overlay h2'));
      assert.ok(await page.locator('.ht-overlay svg.cb-svg .cb-pocket').count() === 4, 'the card shows the real board with four pockets');
      const focused = await page.evaluate(() => document.activeElement && document.activeElement.dataset.ht);
      assert.ok(focused === 'next' || focused === 'done', `focus sits on the primary button (${focused})`);
      assert.equal(await page.evaluate(() => document.querySelector('#app').hasAttribute('inert')), true, 'the game behind the card is inert');
      await page.click(i < 5 ? '[data-ht="next"]' : '[data-ht="done"]');
    }
    assert.deepEqual(titles, expected);
    assert.equal(await page.locator('.ht-overlay').count(), 0);
    assert.equal(await page.evaluate(() => document.querySelector('#app').hasAttribute('inert')), false);
    await ctx.close();
  });

  await test('the striker track under the board places the striker, and the score pills show both teams', async () => {
    const { page, ctx } = await open(msgsFor(fresh()));
    assert.equal(await page.locator('.cb-pill').count(), 2);
    const before = await page.getAttribute('[data-slider]', 'aria-valuenow');
    const b = await box(page, '.cb-track');
    await page.mouse.click(b.x + b.width * 0.85, b.y + b.height / 2);
    const after = Number(await page.getAttribute('[data-slider]', 'aria-valuenow'));
    assert.ok(after > Number(before) + 15, `the striker moved right (${before} to ${after})`);
    assert.equal((await sent(page)).length, 0, 'placing the striker never flicks');
    await ctx.close();
  });

  await test('a shot says what it did: a coin in means another shot, and the rack fills', async () => {
    const g = fresh(2); g.coins = [{ id: 'w1', kind: 'coin', colour: 'w', x: 0.03, y: 0.03, r: 0.022 }, { id: 'b1', kind: 'coin', colour: 'b', x: 0.5, y: 0.5, r: 0.022 }];
    const { page, ctx } = await open(msgsFor(g));
    assert.equal(E.applyAction(g, 'p0', { seq: g.seq, type: 'flick', x: 0.5, angle: 0, power: 0.05 }).ok, true);
    await page.evaluate((m) => window.__push(m), { t: 'state', room: msgsFor(g)[1].room, view: E.viewFor(g, 'p0') });
    await page.waitForFunction(() => /Another shot/.test((document.querySelector('.cb-call:not([hidden])') || {}).textContent || ''), null, { timeout: 5000 });
    assert.equal(await page.locator('.cb-pill.w .cb-rack i.w').count(), 1, 'one coin in the rack of White');
    await ctx.close();
  });

  await test('phone width (375px): the board is on screen and wide, and the page does not scroll sideways', async () => {
    const { page, ctx } = await open(msgsFor(fresh()), { width: 375, height: 667 });
    const s = await box(page, '.cb-svg');
    assert.ok(s.x >= 0 && s.x + s.width <= 375, `board ${s.width}px wide fits the screen`);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok(overflow <= 0, 'no horizontal scroll');
    assert.ok(s.width >= 300, `board ${s.width}px wide on a phone`);
    // the corner pockets are whole and on screen, not cut by the edge
    const pockets = await page.evaluate(() => [...document.querySelectorAll('.cb-pocket')].map((el) => { const b = el.getBoundingClientRect(); return { l: b.left, r: b.right }; }));
    assert.equal(pockets.length, 4, 'four pockets');
    assert.ok(pockets.every((p) => p.l >= 2 && p.r <= 373), 'every pocket is inside the screen: ' + JSON.stringify(pockets));
    await ctx.close();
  });

  await test('short viewports can scroll to the striker track, guidance and status without clipping', async () => {
    for (const width of [320, 650]) {
      const { page, ctx } = await open(msgsFor(fresh()), { width, height: 250 });
      // the safe-area override is a Chromium DevTools call; the other engines check the same layout without it
      const inset = { top: 0, bottom: 0 };
      if (page.context().browser().browserType().name() === 'chromium') {
        Object.assign(inset, { top: 24, bottom: 20 });
        const cdp = await ctx.newCDPSession(page);
        await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 24, bottom: 20 } });
      }
      await page.mouse.wheel(0, 1000);
      await page.waitForFunction(() => { const s = [document.getElementById('app'), document.scrollingElement].find((e) => e.scrollTop > 0); return s && s.scrollTop + s.clientHeight >= s.scrollHeight - 1; }, null, { timeout: 3000 }); // to the end: Safari scrolls smoothly
      for (const sel of ['.cb-slider', '.cb-tip', '.wz-status > span']) {
        const b = await box(page, sel);
        assert.ok(b.y >= inset.top && b.y + b.height <= 250 - inset.bottom, `${sel} is fully visible at ${width}px after scrolling`);
      }
      const board = await box(page, '.cb-svg');
      assert.ok(board.height > 0, 'the board retains playable space');
      await ctx.close();
    }
  });

  await test('no Flick button and no sliders: Enter on the striker flicks once power is set, and sends nothing before', async () => {
    const { page, ctx } = await open(msgsFor(fresh()));
    assert.equal(await page.locator('[data-aim]').count(), 0, 'no range sliders');
    assert.equal(await page.locator('[data-cb="flick"]').count(), 0, 'no Flick button');
    await page.focus('[data-id="striker"]');
    await page.keyboard.press('Enter');
    assert.equal((await sent(page)).length, 0, 'Enter with no aim sends nothing');
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('Enter');
    assert.equal((await sent(page)).length, 1, 'one flick with power set');
    assert.equal(typeof (await sent(page)).at(-1).action.seq, 'number', 'the flick names the board it was aimed at');
    await ctx.close();
  });

  await test('the table toolbar Leave button is the shared one (data-act=leave), not a dead data-carrom key', async () => {
    const { page, ctx } = await open(msgsFor(fresh()));
    assert.equal(await page.locator('[data-table-tools] [data-act="leave"]').count(), 1);
    assert.equal(await page.locator('[data-carrom]').count(), 0);
    await ctx.close();
  });

  await test('shot playback moves each disc smoothly between keyframes, and a pocketed disc fades out', async () => {
    const { page, ctx } = await open(msgsFor(fresh()));
    const r = await page.evaluate(() => {
      const P = window.CarromPlayback.poseAt;
      const frames = [{ t: 0, d: [['a', 0, 0], ['b', 1, 1]] }, { t: 0.1, d: [['a', 1, 0]] }];
      const mid = P(frames, 0.05);
      const a = mid.find((p) => p[0] === 'a');
      const b = mid.find((p) => p[0] === 'b');
      return { ax: a[1], aAlpha: a[3], bAlpha: b[3], bx: b[1], start: P(frames, 0)[0], end: P(frames, 0.1)[0] };
    });
    assert.ok(Math.abs(r.ax - 0.5) < 1e-9, 'halfway between keyframes is halfway between the positions: ' + r.ax);
    assert.equal(r.aAlpha, 1, 'a disc still on the board is fully shown');
    assert.ok(Math.abs(r.bAlpha - 0.5) < 1e-9, 'a disc that is pocketed fades out over the interval: ' + r.bAlpha);
    assert.deepEqual(r.start, ['a', 0, 0, 1]);
    assert.deepEqual(r.end, ['a', 1, 0, 1]);
    await ctx.close();
  });

  await test('the table does not scroll, and the shot log is in the More menu, not on the page', async () => {
    const g = fresh();
    E.applyAction(g, 'p0', { seq: g.seq, type: 'flick', x: 0.5, angle: 0, power: 0.05 });
    const { page, ctx } = await open(msgsFor(g, 'p0'), { width: 393, height: 654 });
    const fit = await page.evaluate(() => ({ scrolls: document.documentElement.scrollHeight > innerHeight + 1, fire: !!document.querySelector('.cb-fire'), moves: !!document.querySelector('.cb-moves') }));
    assert.equal(fit.scrolls, false, 'the page fits the window');
    assert.equal(fit.fire, false, 'there is no Fire button: a drag or Enter on the striker flicks');
    assert.equal(fit.moves, false, 'no Shots panel on the page');
    await page.click('.tb-more-btn');
    await page.click('[data-act="activityLog"]');
    await page.waitForSelector('.activity-sheet', { timeout: 4000 });
    assert.match(await page.textContent('.activity-sheet'), /Ann/, 'the log in the More menu lists the shot');
    await ctx.close();
  });

  await closeOpenContexts();
  await browser.close();
  server.close();
  console.log(`\n${passed} carrom UI tests passed${failed ? `, ${failed} failed` : ''}`);
  if (failed) process.exitCode = 1;
})();
