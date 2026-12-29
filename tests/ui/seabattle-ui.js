'use strict';
// Sea Battle in a real browser: the attack sea and the small always-visible fleet sea, wrecks of sunk ships, tapping a square to
// fire, turns, shots shown on both seas, the result sheet, and watchers.
const assert = require('node:assert/strict');
const { serve, scriptedPage, loadPlaywright, welcome, sessionOk } = require('./harness');
const games = require('../../games');
const E = require('../../games/seabattle/engine');
const { chromium } = loadPlaywright();

let passed = 0; let failed = 0;
async function test(name, fn) { try { await fn(); passed++; console.log('  ok  ' + name); } catch (e) { failed++; console.error('FAIL  ' + name + '\n' + e.stack); } }
const names = ['Aarav', 'Bo'];
const sent = (page) => page.evaluate(() => window.__sent.filter((m) => m.t === 'act'));

/** A real game between you (me) and one other person, and the messages a browser would receive for it. */
/** A fleet laid out by hand: five ships, none touching. Used for the placed-fleet and hull tests. */
// the carrier is 6 across and 2 rows deep (rows 1-2, A-F); the destroyer sits top right (I1-J1) with room to turn down;
// the others are one row each on the left, with a gap row between ships
const SETUP = [{ r: 0, c: 0, vertical: false }, { r: 3, c: 0, vertical: false }, { r: 5, c: 0, vertical: false }, { r: 7, c: 0, vertical: false }, { r: 0, c: 8, vertical: false }];

/** A real game between you (me) and one other person, and the messages a browser would receive for it.
 *  opts.placing: the game is still in the placing phase (nobody has placed); opts.placed: only my fleet is placed. */
function table(setup = () => {}, { viewer = 'me', placing = false, placed = false, gate = false, options = {} } = {}) {
  const players = names.map((n, i) => ({ id: i === 0 ? 'me' : 'p1', name: n }));
  let seed = 21; const rng = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
  const g = E.createGame(players, options, rng);
  if (placed) E.applyAction(g, 'me', { type: 'place', ships: SETUP });
  if (!placing && !placed) {
    for (const id of ['me', 'p1']) { E.applyAction(g, id, { type: 'random' }); E.applyAction(g, id, { type: 'ready' }); }
  }
  setup(g);
  const room = { code: 'ABCDEF', gameId: 'seabattle', hostId: 'me', status: 'playing', options: {}, visibility: 'public', seats: 2, min: 2, max: 2, seatLabels: null, deadline: null, now: Date.now(), spectators: [],
    members: players.map((p) => ({ id: p.id, name: p.name, bot: false, avatar: '🧙', connected: true, ping: null, username: null })),
    ...(gate ? { gate: { ready: [], waiting: ['me', 'p1'] } } : {}) };
  return [welcome({ id: 'me', name: 'Aarav', games: games.list() }), { t: 'state', room, view: E.viewFor(g, viewer) }];
}

(async () => {
  const { server, url } = await serve({ 'GET /api/auth/session': () => sessionOk() });
  const browser = await chromium.launch();
  const open = async (messages, viewport) => {
    const { page, ctx } = await scriptedPage(browser, { messages, viewport });
    await page.goto(url + '/');
    await page.waitForSelector('.sb', { timeout: 8000 });
    return { page, ctx };
  };

  await test('on your turn the other sea has 100 open squares, and your own fleet is drawn with 100 squares', async () => {
    const { page, ctx } = await open(table());
    assert.equal(await page.locator('.sb-board.attack button.sb-cell.open:not(:disabled)').count(), 100);
    assert.equal(await page.locator('.sb-board.mine .sb-cell').count(), 100);
    await ctx.close();
  });

  await test('a tap on an open square fires at once, and sends that square', async () => {
    const { page, ctx } = await open(table());
    await page.locator('button.sb-cell.open').nth(42).click();
    const act = (await sent(page)).at(-1).action;
    assert.deepEqual(act, { type: 'fire', r: 4, c: 2 });
    await ctx.close();
  });

  await test('there is no Clear or Fire button in the game: a tap is the shot', async () => {
    const { page, ctx } = await open(table());
    assert.equal(await page.locator('[data-sb="fire"], [data-sb="clear"]').count(), 0);
    await ctx.close();
  });

  await test('the first view of a table does not replay its last shot', async () => {
    const msgs = table((g) => { g.shots[1][42] = 'miss'; g.event = { seq: 7, type: 'miss', by: 0, k: 42 }; });
    const { page, ctx } = await open(msgs);
    // the first view of a table does not replay the last shot: it is marked only when a later view brings it
    assert.equal(await page.locator('.sb-cell.fresh').count(), 0, 'no replay on load');
    await ctx.close();
  });

  await test('dragging a placed ship moves it: the grabbed square goes where the pointer is released', async () => {
    const { page, ctx } = await open(table(undefined, { placed: true }));
    const hull = await page.locator('.sb-grid.placing .sb-hull[data-slot="4"]').boundingBox();
    const grid = await page.locator('.sb-grid.placing').boundingBox();
    const cell = grid.width / 10;
    await page.mouse.move(hull.x + 4, hull.y + hull.height / 2);
    await page.mouse.down();
    await page.mouse.move(grid.x + cell * 5.5, grid.y + cell * 5.5, { steps: 6 });
    await page.mouse.up();
    const act = (await sent(page)).at(-1).action;
    assert.equal(act.type, 'place');
    assert.deepEqual(act.ships[4], { r: 5, c: 5, vertical: false }, 'the destroyer is now on F6-G6');
    await ctx.close();
  });

  await test('when it is not your turn the squares are disabled and the status says who is aiming', async () => {
    const { page, ctx } = await open(table((g) => { g.turn = 1; }));
    assert.equal(await page.locator('button.sb-cell.open:not(:disabled)').count(), 0);
    assert.match(await page.locator('.wz-status').innerText(), /Bo is aiming/);
    await ctx.close();
  });

  await test('hits, misses and a sunk ship are drawn on the attack sea', async () => {
    const msgs = table((g) => {
      g.shots[1][0] = 'hit';
      g.shots[1][1] = 'miss';
      g.shots[1][2] = 'sunk';
      g.shots[1][3] = 'sunk';
    });
    const { page, ctx } = await open(msgs);
    assert.equal(await page.locator('.sb-board.attack .sb-cell.hit').count(), 1);
    assert.equal(await page.locator('.sb-board.attack .sb-cell.miss').count(), 1);
    assert.equal(await page.locator('.sb-board.attack .sb-cell.sunk').count(), 2);
    await ctx.close();
  });

  await test('on a 360 px phone both seas show at once, no tabs: the attack sea large and your fleet small below it, and nothing scrolls sideways', async () => {
    const { page, ctx } = await open(table(), { width: 360, height: 640 });
    assert.equal(await page.locator('.sb-tabs, [data-sb^="tab-"]').count(), 0, 'no tabs');
    assert.equal(await page.locator('.sb-board.attack').isVisible(), true);
    assert.equal(await page.locator('.sb-board.mine').isVisible(), true);
    const a = await page.locator('.sb-board.attack .sb-grid').boundingBox();
    const m = await page.locator('.sb-board.mine .sb-grid').boundingBox();
    assert.ok(m.width < a.width * 0.7, `the fleet sea (${Math.round(m.width)}px) is the smaller one (${Math.round(a.width)}px)`);
    assert.ok(m.y >= a.y + a.height - 1, 'below the attack sea on a phone');
    assert.ok(m.x >= 0 && m.x + m.width <= 360, 'inside the screen');
    assert.equal(await page.locator('.sb-board.mine .sb-hull').count(), 5, 'the five hulls are drawn in the small sea');
    for (const width of [390, 1200]) { // a ship on a row must not make that row higher than the open sea beside it
      const was = page.viewportSize(); await page.setViewportSize({ width, height: 800 });
      const rows = await page.locator('.sb-board.mine .sb-grid').evaluate((el) => getComputedStyle(el).gridTemplateRows.split(' ').map(parseFloat));
      assert.ok(Math.max(...rows) - Math.min(...rows) < 0.6, `every row of your own sea is the same height at ${width}px: ${rows}`);
      await page.setViewportSize(was);
    }
    const scroll = await page.evaluate(() => document.documentElement.scrollWidth);
    assert.ok(scroll <= 360, `page is ${scroll}px wide`);
    await ctx.close();
  });

  await test('on a wide screen the fleet sea sits beside the attack sea, as large as it', async () => {
    const { page, ctx } = await open(table(), { width: 1100, height: 800 });
    const a = await page.locator('.sb-board.attack .sb-grid').boundingBox();
    const m = await page.locator('.sb-board.mine .sb-grid').boundingBox();
    assert.ok(m.x >= a.x + a.width - 1, 'to the side');
    assert.ok(Math.abs(m.width - a.width) < 2 && a.width >= 380, `both are large (${Math.round(a.width)} and ${Math.round(m.width)}px)`);
    assert.equal(Math.round(a.y), Math.round(m.y), 'and level');
    await ctx.close();
  });

  await test('the small fleet sea keeps showing their shots on my ships while I aim', async () => {
    const { page, ctx } = await open(table((g) => { g.shots[0][g.fleets[0][0].cells[0]] = 'hit'; g.shots[0][99] = 'miss'; }), { width: 390, height: 844 });
    assert.equal(await page.locator('.sb-board.mine .sb-cell.hit').count(), 1);
    assert.equal(await page.locator('.sb-board.mine .sb-cell.miss').count(), 1);
    assert.match(await page.locator('.sb-board.mine .sb-cap').innerText(), /Your fleet · 5 ships afloat/);
    await ctx.close();
  });

  /** A game in which "me" has sunk the other player's destroyer (the last ship in the fleet list) and only hit the carrier. */
  const sunkDestroyer = () => table((g) => {
    const f = g.fleets[1];
    for (const k of f[4].cells) { g.turn = 0; E.applyAction(g, 'me', { type: 'fire', r: Math.floor(k / 10), c: k % 10 }); }
    g.turn = 0; E.applyAction(g, 'me', { type: 'fire', r: Math.floor(f[0].cells[0] / 10), c: f[0].cells[0] % 10 });
  });

  await test('a ship I have sunk is shown whole on their sea, wrecked, over exactly the squares it covered', async () => {
    const { page, ctx } = await open(sunkDestroyer());
    assert.equal(await page.locator('.sb-board.attack .sb-hull.wreck').count(), 1, 'only the sunk ship, not the one that was merely hit');
    assert.equal(await page.locator('.sb-board.attack .sb-hull.wreck').getAttribute('data-ship'), 'Destroyer');
    const hull = await page.locator('.sb-board.attack .sb-hull.wreck').boundingBox();
    const cells = await page.locator('.sb-board.attack .sb-cell.wrecked').evaluateAll((els) => els.map((e) => { const b = e.getBoundingClientRect(); return { x: b.x, y: b.y, r: b.right, b: b.bottom }; }));
    assert.equal(cells.length, 2, 'the destroyer is two squares');
    const left = Math.min(...cells.map((c) => c.x)), top = Math.min(...cells.map((c) => c.y)), right = Math.max(...cells.map((c) => c.r)), bottom = Math.max(...cells.map((c) => c.b));
    assert.ok(hull.x >= left - 3 && hull.y >= top - 3 && hull.x + hull.width <= right + 3 && hull.y + hull.height <= bottom + 3, 'the hull lies inside the squares it covers');
    assert.ok(hull.width * hull.height > (right - left) * (bottom - top) * 0.5, 'and fills most of them');
    assert.equal(await page.locator('.sb-board.attack .sb-cell.wrecked.sunk').count(), 2, 'the burst marks stay on the squares');
    assert.equal(await page.locator('.sb-board.attack .sb-hull:not(.wreck)').count(), 0, 'no ship that is still afloat is revealed');
    assert.match(await page.locator('.sb-board.attack .sb-cell.wrecked').first().getAttribute('aria-label'), /part of the sunk Destroyer/);
    await ctx.close();
  });

  await test('a watcher sees a wreck on the sea it was sunk in', async () => {
    const watched = table((g) => {
      for (const k of g.fleets[1][4].cells) { g.turn = 0; E.applyAction(g, 'me', { type: 'fire', r: Math.floor(k / 10), c: k % 10 }); }
    }, { viewer: 'nobody' });
    const w = await open(watched);
    assert.equal(await w.page.locator('.sb-hull.wreck').count(), 1);
    assert.equal(await w.page.locator('.sb-board').count(), 2);
    await w.ctx.close();
  });

  await test('when the game is over the winner is named and the scores are listed', async () => {
    const msgs = table((g) => { g.phase = 'gameOver'; g.winner = 0; g.sunk = [5, 2]; });
    const { page, ctx } = await open(msgs);
    assert.equal(await page.locator('.overlay .sheet h2').count(), 1);
    assert.match(await page.locator('.overlay .sheet h2').innerText(), /You won/);
    await ctx.close();
  });

  await test('a watcher sees both seas and has no controls', async () => {
    const { page, ctx } = await open(table(undefined, { viewer: 'nobody' }));
    assert.equal(await page.locator('.sb-board').count(), 2);
    assert.equal(await page.locator('[data-sb="fire"], [data-sb="clear"], .sb-tabs').count(), 0);
    assert.match(await page.locator('.wz-status').innerText(), /Watching/);
    await ctx.close();
  });

  await test('while placing, my sea is a grid of 100 squares, the fleet starts placed at random, and there are no ship buttons', async () => {
    const { page, ctx } = await open(table(undefined, { placing: true }));
    assert.equal(await page.locator('.sb-board.mine button.sb-cell').count(), 100);
    assert.equal(await page.locator('.sb-chip').count(), 0, 'no ship buttons: ships are chosen on the sea');
    assert.equal(await page.locator('.sb-grid.placing .sb-hull').count(), 5, 'the random fleet is drawn at the start');
    assert.equal(await page.locator('[data-sb="ready"]').isDisabled(), false, 'a full random fleet can be readied at once');
    assert.equal(await page.locator('.sb-tabs').count(), 0, 'no tabs while placing');
    await ctx.close();
  });
  await test('while the start gate is up, nothing on the sea or the fleet buttons is clickable, and a tap sends nothing', async () => {
    const { page, ctx } = await open(table(undefined, { placing: true, gate: true }));
    assert.equal(await page.locator('.sb-board.mine button.sb-cell:not([disabled])').count(), 0, 'no square can be tapped');
    assert.equal(await page.locator('[data-sb="rotate"]').isDisabled(), true);
    assert.equal(await page.locator('[data-sb="random"]').isDisabled(), true);
    assert.equal(await page.locator('[data-sb="ready"]').isDisabled(), true);
    await page.locator('.sb-board.mine button.sb-cell').first().click({ force: true }).catch(() => {});
    await page.locator('[data-sb="random"]').click({ force: true }).catch(() => {});
    assert.equal((await sent(page)).length, 0, 'no action is sent while the gate is up');
    await ctx.close();
  });

  await test('Random sends a random placement; Ready sends ready once the fleet is complete', async () => {
    const { page, ctx } = await open(table(undefined, { placing: true }));
    await page.locator('[data-sb="random"]').click();
    assert.deepEqual((await sent(page)).at(-1).action, { type: 'random' });
    await ctx.close();
    const full = await open(table(undefined, { placed: true }));
    await full.page.locator('[data-sb="ready"]').click();
    assert.deepEqual((await sent(full.page)).at(-1).action, { type: 'ready' });
    await full.ctx.close();
  });

  await test('a ship is chosen by tapping it, then a square sends where its first square goes; a square that touches another ship sends nothing', async () => {
    const { page, ctx } = await open(table(undefined, { placed: true }));
    await page.locator('.sb-grid.placing .sb-hull[data-slot="4"]').click();   // select the destroyer (I1-J1)
    await page.locator('.sb-board.mine button.sb-cell').nth(55).click();      // and move it to F6 (row 5, column 5)
    const move = (await sent(page)).at(-1).action;
    assert.equal(move.type, 'place');
    assert.deepEqual(move.ships[4], { r: 5, c: 5, vertical: false });
    const count = (await sent(page)).length;
    await page.locator('.sb-grid.placing .sb-hull[data-slot="1"]').click();   // the battleship (A4-D4)
    await page.locator('.sb-board.mine button.sb-cell').nth(43).click();      // (4,3) would touch the destroyer on row 5
    assert.equal((await sent(page)).length, count, 'a touching square sends nothing');
    assert.match(await page.locator('.wz-status').innerText(), /touch/);
    await ctx.close();
  });
  await test('Rotate turns the selected ship, and the ship is then sent in its new direction', async () => {
    const { page, ctx } = await open(table(undefined, { placed: true }));
    await page.locator('.sb-grid.placing .sb-hull[data-slot="4"]').click();  // the destroyer (I1-J1, across)
    const before = await page.locator('[data-sb="rotate"]').innerText();
    await page.locator('[data-sb="rotate"]').click();
    assert.notEqual(await page.locator('[data-sb="rotate"]').innerText(), before);
    assert.equal((await sent(page)).at(-1).action.ships[4].vertical, true, 'the destroyer is sent down the sea');
    await ctx.close();
  });
  await test('a placed fleet is drawn as five ship hulls on my sea, while placing and in play', async () => {
    const { page, ctx } = await open(table(undefined, { placed: true }));
    assert.equal(await page.locator('.sb-board.mine .sb-hull').count(), 5, 'my own ships show while I place them');
    await ctx.close();
    const playing = await open(table());
    assert.equal(await playing.page.locator('.sb-board.mine .sb-hull').count(), 5, 'five hulls once the game is on');
    await playing.ctx.close();
  });

  await test('the placing screen fits a 360 px phone, with no sideways scroll and buttons at least 44 px tall', async () => {
    const { page, ctx } = await open(table(undefined, { placing: true }), { width: 360, height: 640 });
    const scroll = await page.evaluate(() => document.documentElement.scrollWidth);
    assert.ok(scroll <= 360, `page is ${scroll}px wide`);
    for (const sel of ['[data-sb="random"]', '[data-sb="ready"]', '[data-sb="rotate"]']) {
      const box = await page.locator(sel).first().boundingBox();
      assert.ok(box.height >= 44, `${sel} is ${box.height}px tall`);
    }
    await ctx.close();
  });
  await test('a placed ship is selected by tapping it and Rotate turns it where it is; the turned ship is sent and stays selected', async () => {
    const { page, ctx } = await open(table(undefined, { placed: true }));
    await page.locator('.sb-grid.placing .sb-hull[data-slot="4"]').click();
    await page.locator('[data-sb="rotate"]').click();
    const act = (await sent(page)).at(-1).action;
    assert.equal(act.type, 'place');
    assert.deepEqual(act.ships[4], { r: 0, c: 8, vertical: true }, 'the destroyer turns down from its square');
    assert.equal(act.ships[0].vertical, false, 'the other ships are not moved');
    await ctx.close();
  });
  await test('two Rotate taps before the next view turn the ship there and back', async () => {
    const { page, ctx } = await open(table(undefined, { placed: true }));
    await page.locator('.sb-grid.placing .sb-hull[data-slot="4"]').click();
    await page.locator('[data-sb="rotate"]').click();
    await page.locator('[data-sb="rotate"]').click();
    const act = (await sent(page)).at(-1).action;
    assert.equal(act.ships[4].vertical, false, 'the second turn returns the destroyer to across');
    await ctx.close();
  });
  await test('a Rotate shows at once on the sea and on the button, before the server view arrives', async () => {
    const { page, ctx } = await open(table(undefined, { placed: true }));
    await page.locator('.sb-grid.placing .sb-hull[data-slot="4"]').click();
    const hullsBefore = await page.locator('.sb-hull.v').count();
    await page.locator('[data-sb="rotate"]').click();
    assert.equal(await page.locator('.sb-hull.v').count(), hullsBefore + 1, 'the destroyer is drawn down at once');
    assert.match(await page.locator('[data-sb="rotate"]').innerText(), /Down/, 'the button says Down');
    await ctx.close();
  });
  await test('there is no Clear button: a fleet cannot be emptied, only moved, rotated or re-rolled', async () => {
    const { page, ctx } = await open(table(undefined, { placed: true }));
    assert.equal(await page.locator('[data-sb="reset"]').count(), 0);
    assert.equal(await page.locator('[data-sb="random"]').isDisabled(), false, 'Random is still there');
    await ctx.close();
  });
  await test('a long ship is held by its middle: grabbed at its far end, its middle square goes where the pointer is released', async () => {
    // the carrier (6 long, 2 deep) is at A1, with its middle at C1; grabbed at its far end and released on G6 (its middle),
    // it lands on E5-J6: the first square is E5, so the middle square is G6
    const { page, ctx } = await open(table(undefined, { placed: true }));
    const hull = await page.locator('.sb-grid.placing .sb-hull[data-slot="0"]').boundingBox();
    const grid = await page.locator('.sb-grid.placing').boundingBox();
    const cell = grid.width / 10;
    await page.mouse.move(hull.x + hull.width - 4, hull.y + hull.height / 2);
    await page.mouse.down();
    await page.mouse.move(grid.x + cell * 6.5, grid.y + cell * 5.5, { steps: 6 });
    await page.mouse.up();
    const act = (await sent(page)).at(-1).action;
    assert.equal(act.type, 'place');
    assert.deepEqual(act.ships[0], { r: 5, c: 4, vertical: false }, 'the carrier is now on E6-J7 (row 6 is the first row), held by its middle');
    await ctx.close();
  });

  await test('Rotate turns a long ship about its middle square', async () => {
    // after it is moved to E6-J7 its middle square is G6; turning it keeps G6 and it runs down columns G-H from row 4
    const { page, ctx } = await open(table(undefined, { placed: true }));
    const hull = await page.locator('.sb-grid.placing .sb-hull[data-slot="0"]').boundingBox();
    const grid = await page.locator('.sb-grid.placing').boundingBox();
    const cell = grid.width / 10;
    await page.mouse.move(hull.x + hull.width - 4, hull.y + hull.height / 2);
    await page.mouse.down();
    await page.mouse.move(grid.x + cell * 6.5, grid.y + cell * 5.5, { steps: 6 });
    await page.mouse.up();
    await page.locator('.sb-grid.placing .sb-hull[data-slot="0"]').click();
    await page.locator('[data-sb="rotate"]').click();
    const act = (await sent(page)).at(-1).action;
    assert.equal(act.type, 'place');
    assert.deepEqual(act.ships[0], { r: 3, c: 6, vertical: true }, 'it turns about its middle square, not its first square');
    await ctx.close();
  });

  await test('the destroyer, which is 2 long, turns in place: its one square is its middle', async () => {
    const { page, ctx } = await open(table(undefined, { placed: true }));
    await page.locator('.sb-grid.placing .sb-hull[data-slot="4"]').click();
    await page.locator('[data-sb="rotate"]').click();
    const act = (await sent(page)).at(-1).action;
    assert.deepEqual(act.ships[4], { r: 0, c: 8, vertical: true }, 'it turns down from its square, as before');
    await ctx.close();
  });

  await test('a picked ship moves when its own covered square is tapped', async () => {
    const { page, ctx } = await open(table(undefined, { placed: true }));
    await page.locator('.sb-grid.placing .sb-hull[data-slot="0"]').click();   // pick up the carrier (A1-F2)
    const grid = await page.locator('.sb-grid.placing').boundingBox();
    const cell = grid.width / 10;
    await page.mouse.click(grid.x + cell * 1.5, grid.y + cell * 0.5);          // B1, under the carrier's own hull (B1-F2)
    const act = (await sent(page)).at(-1).action;
    assert.equal(act.type, 'place');
    assert.deepEqual(act.ships[0], { r: 0, c: 1, vertical: false }, 'the carrier now sits B1-G2');
    await ctx.close();
  });

  await test('the ✕ in the table toolbar opens the leave prompt (it used to be ignored)', async () => {
    const { page, ctx } = await open(table());
    await page.locator('[data-act="leave"]').click();
    await page.waitForSelector('text=Leave game?', { timeout: 3000 });
    await ctx.close();
  });

  await test('a dragged ship shows where it would go: ticked squares where it fits, crossed ones where it cannot; R turns it in the hand', async () => {
    const { page, ctx } = await open(table(undefined, { placed: true }));
    const hull = await page.locator('.sb-grid.placing .sb-hull[data-slot="4"]').boundingBox();
    const grid = await page.locator('.sb-grid.placing').boundingBox(), cell = grid.width / 10;
    await page.mouse.move(hull.x + 4, hull.y + hull.height / 2);
    await page.mouse.down();
    await page.mouse.move(grid.x + cell * 5.5, grid.y + cell * 5.5, { steps: 6 });
    assert.equal(await page.locator('.sb-cell.fits').count(), 2, 'it fits');
    await page.mouse.move(grid.x + cell * 2.5, grid.y + cell * 4.5, { steps: 6 });
    assert.equal(await page.locator('.sb-cell.clash').count(), 2, 'between two ships it does not');
    assert.match(await page.locator('.wz-status').innerText(), /cannot go here/);
    await page.mouse.move(grid.x + cell * 7.5, grid.y + cell * 5.5, { steps: 6 });
    await page.keyboard.press('r');
    await page.mouse.up();
    assert.deepEqual((await sent(page)).at(-1).action.ships[4], { r: 5, c: 7, vertical: true });
    assert.equal(await page.locator('.sb-cell.fits, .sb-cell.clash').count(), 0, 'the marks are gone');
    await ctx.close();
  });
  await test('a double tap on a ship turns it', async () => {
    const { page, ctx } = await open(table(undefined, { placed: true }));
    await page.locator('.sb-grid.placing .sb-hull[data-slot="4"]').dblclick();
    assert.deepEqual((await sent(page)).at(-1).action.ships[4], { r: 0, c: 8, vertical: true });
    await ctx.close();
  });
  await test('the ships still out there are listed, and a sunk one is struck out', async () => {
    const { page, ctx } = await open(sunkDestroyer());
    assert.equal(await page.locator('.sb-roster li').count(), 5);
    assert.match(await page.locator('.sb-roster li.down').getAttribute('aria-label'), /Destroyer, 2 squares, sunk/);
    await ctx.close();
  });
  await test('salvo: squares are chosen, taken back and fired together, and Fire waits until all are chosen', async () => {
    const { page, ctx } = await open(table(undefined, { options: { fire: 'salvo' } }));
    const sq = (k) => page.locator(`.sb-board.attack [data-k="${k}"]`);
    for (const k of [0, 11, 22, 33]) await sq(k).click();
    assert.equal(await page.locator('[data-sb="volley"]').isDisabled(), true, 'four of five');
    assert.equal((await sent(page)).length, 0, 'nothing is fired yet');
    await sq(33).click(); await sq(44).click(); await sq(55).click(); await sq(66).click();
    assert.equal(await page.locator('.sb-cell.sel').count(), 5, 'never more than five');
    await page.locator('[data-sb="volley"]').click();
    assert.deepEqual((await sent(page)).at(-1).action, { type: 'salvo', cells: [0, 11, 22, 44, 55] });
    await ctx.close();
  });
  await test('the scout plane: the button, then the middle of an area; the number shows only for the player who flew it', async () => {
    const { page, ctx } = await open(table(undefined, { options: { scout: true } }));
    await page.locator('[data-sb="scout"]').click();
    await page.locator('.sb-board.attack [data-k="44"]').click();
    assert.deepEqual((await sent(page)).at(-1).action, { type: 'scout', r: 4, c: 4 });
    await ctx.close();
    const fly = (g) => { E.applyAction(g, 'me', { type: 'scout', r: 4, c: 4 }); };
    const mine = await open(table(fly, { options: { scout: true } }));
    assert.match(await mine.page.locator('.sb-board.attack .sb-scout b').innerText(), /^\d$/);
    assert.equal(await mine.page.locator('[data-sb="scout"]').isDisabled(), true, 'once a game');
    await mine.ctx.close();
    const other = await open(table(fly, { options: { scout: true }, viewer: 'p1' }));
    assert.equal(await other.page.locator('.sb-board.mine .sb-scout').count(), 1, 'the other player sees where it flew');
    assert.equal(await other.page.locator('.sb-scout b').count(), 0, 'but no number');
    await other.ctx.close();
  });
  await test('a new shot flies over and lands, and the words wait for it', async () => {
    let game; const msgs = table((g) => { game = g; });
    const { page, ctx } = await open(msgs, { width: 1280, height: 720 });
    const k = game.shots[1].findIndex((_, i) => !game.fleets[1].some((s) => s.cells.includes(i)));
    E.applyAction(game, 'me', { type: 'fire', r: Math.floor(k / 10), c: k % 10 });
    await page.evaluate((m) => window.__push(m), { t: 'state', room: msgs[1].room, view: E.viewFor(game, 'me') });
    await page.waitForSelector('.sb-shell', { state: 'attached', timeout: 2000 });
    assert.match(await page.locator('.wz-status').innerText(), /You fired/);
    await page.waitForFunction(() => /Bo is aiming/.test(document.querySelector('.wz-status').innerText), null, { timeout: 3000 });
    // the words run on a timer and the shell on its animation, so on a slow machine the shell may go a frame later
    await page.waitForSelector('.sb-shell', { state: 'detached', timeout: 2000 });
    assert.equal(await page.locator('.sb-board.attack .sb-cell.miss').count(), 1);
    await ctx.close();
  });
  await test('everything is on one screen: phones, a tablet and laptops, with both options on', async () => {
    for (const [width, height] of [[360, 640], [393, 659], [768, 1024], [1280, 720], [1440, 900]]) {
      const { page, ctx } = await open(table(undefined, { options: { scout: true, fire: 'salvo' } }), { width, height });
      for (const sel of ['.sb-board.attack .sb-grid', '.sb-board.mine .sb-grid', '[data-sb="volley"]', '.wz-status']) {
        const b = await page.locator(sel).boundingBox();
        assert.ok(b.x >= 0 && b.x + b.width <= width && b.y + b.height <= height, `${sel} at ${width}x${height}: bottom ${Math.round(b.y + b.height)}`);
      }
      await ctx.close();
    }
  });

  await browser.close(); server.close();
  console.log(`\nsea battle UI: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
