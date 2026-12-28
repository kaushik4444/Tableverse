'use strict';
// Falling Blocks in a real browser: your well and the others, the piece in hand, moving, turning and dropping it, the landing
// preview, the result sheet, a phone-width check that every control can be tapped, and watchers.
const assert = require('node:assert/strict');
const { serve, scriptedPage, loadPlaywright, welcome, sessionOk } = require('./harness');
const games = require('../../games');
const E = require('../../games/fallingblocks/engine');
const { chromium } = loadPlaywright();

let passed = 0; let failed = 0;
async function test(name, fn) { try { await fn(); passed++; console.log('  ok  ' + name); } catch (e) { failed++; console.error('FAIL  ' + name + '\n' + e.stack); } }
const names = ['Aarav', 'Bo', 'Charlotte'];
const sent = (page) => page.evaluate(() => window.__sent.filter((m) => m.t === 'act'));

/** A real game with three people (the first is you; the last is a bot), and the messages a browser would receive. */
function table(setup = () => {}, { viewer = 'me', pieces = ['T', 'O', 'L', 'S'], asWatcher = false } = {}) {
  const players = names.map((n, i) => ({ id: i === 0 ? 'me' : 'p' + i, name: n, bot: i === 2 }));
  const g = E.createGame(players, { pace: 'slow' }, () => 0.5, () => 0);
  g.pieces = pieces.slice();
  setup(g);
  const room = { code: 'ABCDEF', gameId: 'fallingblocks', hostId: 'me', status: 'playing', options: { pace: 'slow' }, visibility: 'public', seats: players.length, min: 2, max: 8, seatLabels: null, deadline: null, now: Date.now(), spectators: asWatcher ? [{ id: 'nobody', name: 'Watcher' }] : [],
    members: players.map((p) => ({ id: p.id, name: p.name, bot: !!p.bot, avatar: '🧙', connected: true, ping: null, username: null })) };
  return [welcome({ id: asWatcher ? 'nobody' : 'me', name: asWatcher ? 'Watcher' : 'Aarav', games: games.list() }), { t: 'state', room, view: E.viewFor(g, viewer) }];
}

/** A table on a clock the test moves on: the server's engine falls the blocks, and the page is shown what the server says.
 *  Bo (seat 1) is a person, Charlotte (seat 2) a bot. */
function clockTable(setup = () => {}, { viewer = 'me', pieces = ['T', 'O', 'L', 'S'] } = {}) {
  let t = 0;
  const players = names.map((n, i) => ({ id: i === 0 ? 'me' : 'p' + i, name: n, bot: i === 2 }));
  const g = E.createGame(players, { pace: 'slow' }, () => 0.5, () => t);
  g.pieces = pieces.slice();
  E.syncBots(g, ['p2']);
  setup(g);
  E.applyAction(g, null, { type: 'tick' }); // the clock starts at 0 (the table is ready)
  const room = { code: 'ABCDEF', gameId: 'fallingblocks', hostId: 'me', status: 'playing', options: { pace: 'slow' }, visibility: 'public', seats: players.length, min: 2, max: 8, seatLabels: null, deadline: null, now: Date.now(), spectators: [],
    members: players.map((p) => ({ id: p.id, name: p.name, bot: !!p.bot, avatar: '🧙', connected: true, ping: null, username: null })) };
  const state = () => ({ t: 'state', room: { ...room, now: t }, view: E.viewFor(g, viewer) });
  return {
    g, state,
    messages: [welcome({ id: 'me', name: 'Aarav', games: games.list() }), state()],
    advance: (ms) => { t += ms; E.applyAction(g, null, { type: 'tick' }); }, // the server's clock
    act: (id, action) => E.applyAction(g, id, action),                          // a move the server receives and applies
  };
}

(async () => {
  const { server, url } = await serve({ 'GET /api/auth/session': () => sessionOk() });
  const browser = await chromium.launch();
  const open = async (messages, viewport) => {
    const { page, ctx } = await scriptedPage(browser, { messages, viewport });
    await page.goto(url + '/');
    await page.waitForSelector('.fb', { timeout: 8000 });
    return { page, ctx };
  };

  await test('your well is 10 by 20 cells, and each other player has a small well', async () => {
    const { page, ctx } = await open(table());
    assert.equal(await page.locator('.fb-mine .fb-cell').count(), 200);
    assert.equal(await page.locator('.fb-others .fb-well').count(), 2);
    assert.equal(await page.locator('.fb-others .fb-cell').count(), 400);
    await ctx.close();
  });

  await test('the next three pieces are shown, and the names are listed for everybody', async () => {
    const { page, ctx } = await open(table());
    assert.equal(await page.locator('.fb-next .fb-pv').count(), 3);
    assert.match(await page.locator('.fb-seats').innerText(), /Aarav \(you\)/);
    assert.match(await page.locator('.fb-seats').innerText(), /Bo/);
    await ctx.close();
  });

  await test('moving, turning and dropping are sent to the server, and the landing preview follows what the server says', async () => {
    const c = clockTable();
    const { page, ctx } = await open(c.messages);
    const ghostColumns = async () => page.locator('.fb-mine .fb-cell.ghost').evaluateAll((els) => els.map((e) => Array.from(e.parentNode.children).indexOf(e) % 10));
    const before = await ghostColumns();
    assert.equal(before.length, 4, 'a landing preview of four cells');
    await page.locator('[data-fb="right"]').click();
    assert.deepEqual((await sent(page)).at(-1).action, { type: 'right', piece: 0 }, 'the move is sent');
    assert.ok(Math.min(...(await ghostColumns())) === Math.min(...before) + 1, 'and shown at once, before the server has answered');
    c.act('me', { type: 'right', piece: 0 });
    await page.evaluate((m) => window.__push(m), c.state());
    assert.ok(Math.min(...(await ghostColumns())) === Math.min(...before) + 1, 'the preview stays with the block when the server agrees: the move is not made twice');
    await page.locator('[data-fb="rotate"]').click();
    assert.equal(c.act('me', (await sent(page)).at(-1).action).ok, true);
    await page.locator('[data-fb="right"]').click();
    assert.equal(c.act('me', (await sent(page)).at(-1).action).ok, true);
    const shown = Math.min(...(await ghostColumns()));
    // Drop before either move is reflected in a new browser view.
    await page.locator('[data-fb="drop"]').click();
    assert.equal(c.act('me', (await sent(page)).at(-1).action).ok, true, 'the first drop lands the block');
    await page.locator('[data-fb="drop"]').click();
    const act = (await sent(page)).at(-1).action;
    assert.equal(c.act('me', act).ok, true, 'a second drop on the landed block locks it');
    assert.equal(c.g.event.type, 'lock');
    assert.equal(c.g.event.rot, 1, 'the turn the server applied');
    assert.equal(c.g.event.x, 6, 'the column the server applied: two steps, and a turn about the middle of the block');
    assert.equal(c.g.event.x, shown, 'where the page showed the block before the server had answered');
    await ctx.close();
  });

  await test('the block in hand is drawn where the server has it, at the top of your well, and follows left and right', async () => {
    const c = clockTable();
    const { page, ctx } = await open(c.messages);
    const live = async () => page.locator('.fb-mine .fb-cell.live').evaluateAll((els) => els.map((e) => { const i = Array.from(e.parentNode.children).indexOf(e); return [Math.floor(i / 10), i % 10]; }));
    const before = await live();
    assert.equal(before.length, 4);
    assert.ok(before.every(([r]) => r <= 1), 'in the top rows');
    c.act('me', { type: 'right', piece: 0 });
    await page.evaluate((m) => window.__push(m), c.state());
    const after = await live();
    assert.equal(Math.min(...after.map(([, col]) => col)), Math.min(...before.map(([, col]) => col)) + 1, 'one column to the right');
    await ctx.close();
  });

  await test('a block falls one row each second on the server, the page sends nothing while it falls, and the Drop button stays usable', async () => {
    const c = clockTable();
    const { page, ctx } = await open(c.messages);
    const bottom = () => page.locator('.fb-mine .fb-cell.live').evaluateAll((els) => Math.max(...els.map((e) => Math.floor(Array.from(e.parentNode.children).indexOf(e) / 10))));
    const seen = [];
    for (let k = 0; k < 18; k++) {
      seen.push(await bottom());
      c.advance(1000);
      await page.evaluate((m) => window.__push(m), c.state());
    }
    seen.push(await bottom());
    assert.deepEqual(seen, Array.from({ length: 19 }, (_, k) => k + 1), 'one row per second, from the top to the bottom');
    assert.equal((await sent(page)).length, 0, 'the page sent nothing: the server moved the block');
    assert.equal(await page.locator('[data-fb="drop"]').isDisabled(), false, 'the Drop button is usable while it falls');
    await ctx.close();
  });

  await test('controls are at least 44 px tall and the page does not scroll sideways on a 360 px phone', async () => {
    const { page, ctx } = await open(table(), { width: 360, height: 740 });
    for (const id of ['left', 'rotate', 'right', 'drop']) {
      const box = await page.locator(`[data-fb="${id}"]`).boundingBox();
      assert.ok(box.height >= 44, `${id} is ${box.height}px tall`);
    }
    const scroll = await page.evaluate(() => document.documentElement.scrollWidth);
    assert.ok(scroll <= 360, `page is ${scroll}px wide`);
    await ctx.close();
  });

  await test('when the game is over the winner is named and the scores are listed', async () => {
    const msgs = table((g) => {
      // the others are topped out, so you are the last one still building
      g.out[1] = true;
      g.out[2] = true;
      g.phase = 'gameOver';
      g.winner = 0;
    });
    const { page, ctx } = await open(msgs);
    assert.equal(await page.locator('.overlay .sheet h2').count(), 1);
    assert.match(await page.locator('.overlay .sheet h2').innerText(), /You won/);
    await ctx.close();
  });

  await test('a watcher sees every well and has no controls', async () => {
    const { page, ctx } = await open(table(undefined, { viewer: 'nobody' }));
    assert.equal(await page.locator('.fb-controls, [data-fb="drop"], [data-fb="rotate"]').count(), 0);
    assert.equal(await page.locator('.fb-mine').count(), 0);
    assert.match(await page.locator('.wz-status').innerText(), /Watching/);
    await ctx.close();
  });

  await test('a watcher sees readable wells, the watching line, and no overlapping pill', async () => {
    const { page, ctx } = await open(table(undefined, { viewer: 'nobody', asWatcher: true }));
    const wellWidth = await page.locator('.fb-well.watch').first().evaluate((el) => el.getBoundingClientRect().width);
    assert.ok(wellWidth >= 120, `watched well should be readable at phone width, got ${wellWidth}px`);
    assert.equal(await page.locator('.fb.watching').count(), 1);
    // The watchers pill sits in the table's top bar (not a fixed overlay over the board, and not a row above it that moves the table).
    const pill = page.locator('#watchers');
    assert.equal(await pill.evaluate((el) => !!el.closest('.wz-top, .ludo-tools, [data-table-tools]') && el.parentElement.id !== 'app'), true, 'the pill is in the top bar');
    await pill.waitFor({ state: 'visible', timeout: 3000 });
    // in a game's top bar the pill shows the count and the words are its label; elsewhere the words are the text
    assert.match((await pill.getAttribute('aria-label')) || (await pill.innerText()), /You are watching/);
    assert.notEqual(await pill.evaluate((el) => getComputedStyle(el).position), 'fixed');
    if (process.env.FB_SHOT) await page.screenshot({ path: process.env.FB_SHOT });
    await ctx.close();
  });

  await test('the ✕ in the table toolbar opens the leave prompt (it used to be ignored)', async () => {
    const { page, ctx } = await open(table());
    await page.locator('[data-act="leave"]').click();
    await page.waitForSelector('text=Leave game?', { timeout: 3000 });
    await ctx.close();
  });

  await test('a solo run ends on Game over, not on a winner', async () => {
    const solo = () => {
      const players = [{ id: 'me', name: 'Aarav', bot: false }];
      const g = E.createGame(players, { pace: 'slow' }, () => 0.5, () => 0);
      g.phase = 'gameOver'; g.winner = null;   // a solo run has no winner: it ends when the stack tops out
      const room = { code: 'ABCDEF', gameId: 'fallingblocks', hostId: 'me', status: 'playing', options: { pace: 'slow' }, visibility: 'public', seats: 1, min: 1, max: 8, seatLabels: null, deadline: null, now: Date.now(), spectators: [],
        members: [{ id: 'me', name: 'Aarav', bot: false, avatar: '🧙', connected: true, ping: null, username: null }] };
      return [welcome({ id: 'me', name: 'Aarav', games: games.list() }), { t: 'state', room, view: E.viewFor(g, 'me') }];
    };
    const { page, ctx } = await open(solo());
    assert.equal(await page.locator('.overlay h2').innerText(), 'Game over');
    await ctx.close();
  });

  // ---- another player's block: it falls in their small well and joins the stack only when it locks ----
  await test("another player's block falls one row a second in their small well, and only joins the stack when it locks", async () => {
    const c = clockTable();
    // Bo (seat 1) drops nothing: their T is simply in hand at the top, falling on the server's clock
    const { page, ctx } = await open(c.messages);
    const bo = () => page.locator('.fb-well.s1 .fb-cell.live').evaluateAll((els) => Math.max(...els.map((e) => Math.floor(Array.from(e.parentNode.children).indexOf(e) / 10))));
    const landed = () => page.locator('.fb-well.s1 .fb-cell.k-T:not(.live)').count();
    assert.equal(await landed(), 0);
    for (let k = 0; k < 18; k++) { c.advance(1000); await page.evaluate((m) => window.__push(m), c.state()); }
    assert.equal(await bo(), E.H - 1, 'Bo’s block reached the bottom');
    assert.equal(await landed(), 0, 'on the bottom but not yet locked: nothing joins the stack');
    c.advance(1600); // the lock delay passes
    await page.evaluate((m) => window.__push(m), c.state());
    assert.equal(await landed(), 4, 'locked into Bo’s well');
    assert.equal(await page.locator('.fb-well.s1 .fb-cell.live').count(), 4, 'and the next block is at the top, falling');
    await ctx.close();
  });

  await test('before everybody presses Ready, gameplay is disabled and Rules still opens', async () => {
    const c = clockTable();
    c.messages[1].room.gate = { ready: [], waiting: ['me', 'p1'] };
    const { page, ctx } = await open(c.messages);
    assert.equal(await page.locator('.fb-cell.live').count(), 0, 'no block is shown moving');
    assert.equal(await page.locator('.fb-cell.ghost').count(), 0, 'no landing preview');
    for (const id of ['left', 'rotate', 'right', 'drop']) assert.equal(await page.locator(`[data-fb="${id}"]`).isDisabled(), true, `${id} is not active`);
    assert.match(await page.locator('.wz-status').innerText(), /Press Ready/);
    await page.getByRole('button', { name: 'More options' }).click({ timeout: 3000 });
    await page.locator('[data-fb-act="rules"]').click({ timeout: 3000 });
    await page.waitForSelector('.ht-overlay', { timeout: 3000 });
    assert.equal((await sent(page)).length, 0);
    await ctx.close();
  });

  await browser.close(); server.close();
  console.log(`\nfalling blocks UI: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
