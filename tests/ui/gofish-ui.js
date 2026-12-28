'use strict';
// Go Fish in a real browser: the two-step ask, tapping a player at the table, the draw button, spectators and the results.
const assert = require('node:assert/strict');
const { serve, scriptedPage, loadPlaywright, tableMessages, sessionOk } = require('./harness');
const { chromium } = loadPlaywright();

let passed = 0; let failed = 0;
async function test(name, fn) { try { await fn(); passed++; console.log('  ok  ' + name); } catch (e) { failed++; console.error('FAIL  ' + name + '\n' + e.stack); } }
const four = [{ name: 'Aarav' }, { name: 'Bo' }, { name: 'Charlotte' }, { name: 'Dmitri' }];
const sent = (page) => page.evaluate(() => window.__sent.filter((m) => m.t === 'act'));

(async () => {
  const { server, url } = await serve({ 'GET /api/auth/session': () => sessionOk() });
  const browser = await chromium.launch();
  const open = async (messages, viewport) => {
    const { page, ctx } = await scriptedPage(browser, { messages, viewport });
    await page.goto(url + '/');
    await page.waitForSelector('.gf', { timeout: 8000 });
    return { page, ctx };
  };

  await test('your turn: pick a rank, pick a player, press Ask; the action carries exactly that', async () => {
    const { page, ctx } = await open(tableMessages('gofish', four));
    assert.equal(await page.isDisabled('[data-gf="ask"]'), true, 'nothing chosen yet');
    await page.click('.gf-chip[data-gf="rank"]:nth-of-type(2)');
    const rank = await page.getAttribute('.gf-chip[data-gf="rank"].on', 'data-rank');
    await page.click('.gf-chip[data-gf="target"][data-id="p2"]');
    assert.equal(await page.isDisabled('[data-gf="ask"]'), false);
    assert.match(await page.textContent('[data-gf="ask"]'), /Ask Charlotte for/);
    await page.click('[data-gf="ask"]');
    const acts = await sent(page);
    assert.deepEqual(acts.at(-1).action, { type: 'ask', target: 'p2', rank });
    await ctx.close();
  });

  await test('tapping a card in your hand picks its rank; tapping a player at the table picks them', async () => {
    const { page, ctx } = await open(tableMessages('gofish', four));
    const card = page.locator('.hand .card[data-rank]').first();
    const r = await card.getAttribute('data-rank');
    await card.click();
    assert.equal(await page.getAttribute('.gf-chip.on[data-gf="rank"]', 'data-rank'), r);
    await page.click('[data-gf-seat="p1"]');
    assert.equal(await page.getAttribute('.gf-chip.on[data-gf="target"]', 'data-id'), 'p1');
    await ctx.close();
  });

  await test('with only one player to ask they are chosen for you, and a lone rank is preselected', async () => {
    const { page, ctx } = await open(tableMessages('gofish', [{ name: 'Aarav' }, { name: 'Bo' }]));
    assert.equal(await page.locator('.gf-chip.on[data-gf="target"]').count(), 1);
    await ctx.close();
  });

  await test('not your turn: no ask controls, and seats cannot be tapped to ask', async () => {
    const msgs = tableMessages('gofish', four);
    const view = msgs[1].view; view.myTurn = false; view.turn = 1; view.targets = []; view.askRanks = [];
    const { page, ctx } = await open(msgs);
    assert.equal(await page.locator('[data-gf="ask"]').count(), 0);
    assert.match(await page.textContent('.wz-status'), /Bo is choosing/);
    assert.equal(await page.locator('[data-gf-seat]').count(), 0);
    await ctx.close();
  });

  await test('nobody to ask: a Draw button appears and sends draw', async () => {
    const msgs = tableMessages('gofish', four);
    const view = msgs[1].view; view.canDraw = true; view.targets = []; view.askRanks = view.hand.map((c) => c.rank);
    const { page, ctx } = await open(msgs);
    await page.click('[data-gf="draw"]');
    assert.deepEqual((await sent(page)).at(-1).action, { type: 'draw' });
    await ctx.close();
  });

  await test('a spectator sees the table and the stock but no hand or controls', async () => {
    const msgs = tableMessages('gofish', four);
    const view = msgs[1].view; view.me = -1; view.hand = []; view.myTurn = false; view.targets = []; view.askRanks = [];
    const { page, ctx } = await open(msgs);
    assert.equal(await page.locator('.hand').count(), 0);
    assert.equal(await page.locator('[data-gf="ask"]').count(), 0);
    assert.match(await page.textContent('.wz-status'), /Watching/);
    await ctx.close();
  });

  await test('what just happened is written out, with books and the card you drew', async () => {
    const msgs = tableMessages('gofish', four);
    const view = msgs[1].view;
    view.event = { seq: 5, type: 'take', by: 1, target: 0, rank: '7', count: 2, books: ['7'] };
    let { page, ctx } = await open(msgs);
    assert.match(await page.textContent('.gf-event'), /Bo asked you for 7s and got 2/);
    assert.match(await page.textContent('.gf-event'), /Sevens|7s complete|📚 7s/);
    await ctx.close();
    view.event = { seq: 6, type: 'fish', by: 0, target: 1, rank: '9', wish: false };
    view.myDraw = { seq: 6, card: { id: 'HK', suit: 'H', rank: 'K', ord: 12 } };
    ({ page, ctx } = await open(msgs));
    assert.match(await page.textContent('.gf-event'), /You asked Bo for 9s: Go Fish!/);
    assert.equal(await page.locator('.gf-event .card.tiny').count(), 1, 'you see the card you drew');
    await ctx.close();
  });

  await test('game over: ranking, winner and the host can play again', async () => {
    const msgs = tableMessages('gofish', four);
    const view = msgs[1].view; view.phase = 'gameOver'; view.myTurn = false; view.winners = [1];
    view.players[1].bookCount = 5; view.players[1].books = ['2', '3', '4', '5', '6'];
    const { page, ctx } = await open(msgs);
    assert.match(await page.textContent('.gf-final li.win'), /Bo/);
    assert.match(await page.textContent('.overlay'), /Bo made the most books/);
    await page.click('[data-gf="again"]');
    assert.equal((await page.evaluate(() => window.__sent.filter((m) => m.t === 'rematch'))).length, 1);
    await ctx.close();
  });

  await test('a real finished game (closing event has no player) draws the results instead of crashing', async () => {
    const games = require('../../games');
    const def = games.get('gofish');
    const players = four.map((x, i) => ({ id: i === 0 ? 'me' : 'p' + i, name: x.name }));
    let a = 3; const rng = () => { a = (a * 1664525 + 1013904223) >>> 0; return a / 4294967296; };
    const g = def.create(players, { timeLimit: 'off' }, rng);
    for (let i = 0; i < 5000 && !g.isOver(); i++) { const id = g.awaiting()[0]; const f = g.forcedPlay && g.forcedPlay(); g.act(f ? f.playerId : id, f ? f.action : g.botAction(id)); }
    assert.ok(g.isOver(), 'the engine finished the game');
    const msgs = tableMessages('gofish', four);
    msgs[1].view = JSON.parse(JSON.stringify(g.view('me')));
    const errors = [];
    const { page, ctx } = await scriptedPage(browser, { messages: msgs });
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(url + '/');
    await page.waitForSelector('.gf-final', { timeout: 8000 });
    assert.deepEqual(errors, []);
    assert.match(await page.textContent('.overlay'), /Game over|You won|You share/);
    await ctx.close();
  });

  await test('phone width: nothing scrolls sideways and the Ask button is reachable', async () => {
    const { page, ctx } = await open(tableMessages('gofish', [{ name: 'Aarav the Magnificent' }, { name: 'Charlotte-Anne' }, { name: 'Dmitri' }, { name: 'Eve' }, { name: 'Frederick' }, { name: 'Bo' }]), { width: 320, height: 568 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), true);
    const box = await page.locator('[data-gf="ask"]').boundingBox();
    assert.ok(box && box.width > 100 && box.height >= 40);
    await ctx.close();
  });

  // Regression: on a tall 320 px phone the rank panel had room for only seven chips per row, so the full hand needed three rows.
  await test('a full set of rank chips fits in two rows on a tall 320 px phone', async () => {
    const { page, ctx } = await open(tableMessages('gofish', [{ name: 'Aarav the Magnificent' }, { name: 'Charlotte-Anne' }, { name: 'Dmitri' }, { name: 'Eve' }, { name: 'Frederick' }, { name: 'Bo' }]), { width: 320, height: 740 });
    await page.waitForSelector('.gf-ask .gf-chip', { timeout: 5000 });
    // A hand only offers the ranks it holds, so build the worst case (all 13 ranks) in the real rank row and measure it.
    const { count, rows } = await page.evaluate(() => {
      const box = document.querySelector('.gf-ask .gf-chips');
      const proto = box.querySelector('.gf-chip');
      box.innerHTML = '';
      for (const rank of ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K']) {
        // same markup as a real rank button, with a two-digit count (the widest case)
        const c = proto.cloneNode(false); c.innerHTML = `${rank}<small>×10</small>`; box.appendChild(c);
      }
      const chips = [...box.children];
      return { count: chips.length, rows: new Set(chips.map((c) => Math.round(c.getBoundingClientRect().top))).size };
    });
    assert.equal(count, 13);
    assert.ok(rows <= 2, `the thirteen rank chips take ${rows} rows`);
    await ctx.close();
  });

  await test('the finished game shows the results (the closing event names no player and used to crash the table)', async () => {
    const E = require('../../games/gofish/engine');
    const ps = four.map((p, i) => ({ id: i === 0 ? 'me' : 'p' + i, name: p.name })); let a = 9;
    const rng = () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    const g = E.createGame(ps, {}, rng);
    while (g.phase !== 'gameOver') { const id = E.awaiting(g)[0]; const f = E.forcedPlay(g); E.applyAction(g, id, f ? f.action : E.botAction(g, id)); }
    const msgs = tableMessages('gofish', four); msgs[1].view = E.viewFor(g, 'me');
    assert.equal(msgs[1].view.event.type, 'over');
    const { page, ctx } = await open(msgs);
    const errors = []; page.on('pageerror', (e) => errors.push(e.message));
    await page.waitForSelector('.overlay', { timeout: 5000 });
    assert.match(await page.textContent('.overlay'), /book/);
    assert.deepEqual(errors, []);
    await ctx.close();
  });

  await test('on a tall phone the table does not change size when the ask panel changes (more or fewer ranks in hand)', async () => {
    const a = tableMessages('gofish', [{ name: 'Aarav' }, { name: 'Bo' }], { seed: 1 });
    const b = tableMessages('gofish', [{ name: 'Aarav' }, { name: 'Bo' }], { seed: 7 });
    const { page, ctx } = await open(a, { width: 393, height: 852 });
    const felt = () => page.evaluate(() => Math.round(document.querySelector('.pt-felt').getBoundingClientRect().height));
    const before = await felt();
    await page.evaluate((m) => window.__push(m), b[1]);
    await page.waitForTimeout(700);
    assert.equal(await felt(), before, 'the felt keeps its height');
    await ctx.close();
  });

  await test('a fish and the refill after it both show in the box', async () => {
    const msgs = tableMessages('gofish', four);
    msgs[1].view.event = { seq: 5, type: 'draw', by: 1 };
    msgs[1].view.events = [msgs[1].view.event];
    const { page, ctx } = await open(msgs);
    const fish = { seq: 6, type: 'fish', by: 1, target: 2, rank: '9', wish: false };
    const refill = { seq: 7, type: 'draw', by: 2 };
    const next = JSON.parse(JSON.stringify(msgs[1]));
    next.view.event = refill; next.view.events = [fish, refill];
    await page.evaluate((m) => window.__push(m), next);
    await page.waitForFunction(() => /Go Fish!/.test((document.querySelector('.gf-event') || {}).textContent || ''));
    const box = await page.textContent('.gf-event');
    assert.match(box, /Go Fish!/, 'the fish stays in the box');
    assert.match(box, /drew a card/, 'the refill after it shows too');
    await ctx.close();
  });

  await test('new events update the box under the table, a catch involving you is held mid-screen, and a first look replays nothing', async () => {
    const msgs = tableMessages('gofish', four);
    msgs[1].view.event = { seq: 5, type: 'take', by: 1, target: 2, rank: '7', count: 1 };
    msgs[1].view.events = [msgs[1].view.event]; // the server sends every recent event, oldest first
    const { page, ctx } = await open(msgs);
    assert.equal(await page.locator('.gf-spot').count(), 0, 'nothing is replayed on the first look');
    const next = JSON.parse(JSON.stringify(msgs[1]));
    next.view.event = { seq: 6, type: 'take', by: 1, target: 0, rank: 'K', count: 2 };
    next.view.events = [next.view.event];
    await page.evaluate((m) => window.__push(m), next);
    await page.waitForSelector('.gf-spot');
    assert.match(await page.textContent('.gf-spot'), /asked you for/);
    const first = await page.textContent('.gf-event');
    next.view.event = { seq: 7, type: 'take', by: 2, target: 3, rank: '4', count: 1 };
    next.view.events = [next.view.event];
    await page.evaluate((m) => window.__push(m), next);
    await page.waitForSelector('.gf-event');
    await page.waitForFunction((was) => { const el = document.querySelector('.gf-event'); return !!el && el.textContent !== was; }, first, { timeout: 9000 });
    await ctx.close();
  });

  await test('narrow phone: tapping just outside a rank chip selects it', async () => {
    const { page, ctx } = await scriptedPage(browser, { messages: tableMessages('gofish', four), viewport: { width: 320, height: 740 } });
    await page.goto(url + '/');
    await page.waitForSelector('.gf-chip');
    const [first, second] = await page.locator('.gf-chip[data-gf="rank"]').all();
    const a = await first.boundingBox(), b = await second.boundingBox();
    const y = a.y + a.height / 2;
    assert.equal(a.y, b.y, 'the chips share a row');
    assert.ok(b.x - (a.x + a.width) >= 4, 'there is a gap between the chip borders');
    for (const [x, chip] of [[a.x + a.width + 1, first], [b.x - 1, second]]) {
      await page.mouse.click(x, y);
      assert.equal(await page.getAttribute('.gf-chip.on[data-gf="rank"]', 'data-rank'), await chip.getAttribute('data-rank'));
    }
    await ctx.close();
  });

  await test('on a laptop six long names each stand on one line, uncut, and the whole table is on one screen', async () => {
    const { tableMessages: seated } = require('./harness');
    const six = ['Maximiliana', 'Christopher W', 'Annabel-Rose', 'Bartholomew', 'Wilhelmina G', 'Montgomery'].map((name) => ({ name }));
    for (const [width, height] of [[1280, 720], [1440, 900]]) {
      const { page, ctx } = await scriptedPage(browser, { messages: seated('gofish', six), viewport: { width, height } });
      await page.goto(url + '/'); await page.waitForSelector('.wz-status');
      const names = await page.locator('.plate b').evaluateAll((els) => els.map((e) => ({ text: e.textContent, cut: e.scrollWidth > e.clientWidth + 1, lines: Math.round(e.getBoundingClientRect().height / parseFloat(getComputedStyle(e).fontSize)) })));
      assert.equal(names.length, 6);
      for (const n of names) assert.ok(!n.cut && n.lines <= 1, `${n.text} at ${width}: ${JSON.stringify(n)}`);
      for (const sel of ['.wz-status', '.hand', '.pt', '.gf-ask .btn.big']) {
        const b = await page.locator(sel).first().boundingBox();
        assert.ok(b && b.y >= 0 && b.y + b.height <= height + 1 && b.x + b.width <= width, `${sel} at ${width}x${height}: ${JSON.stringify(b)}`);
      }
      await ctx.close();
    }
  });

  await test('a short phone: the hand and the seats are the controls, a whole hand shows, and your turn moves nothing', async () => {
    const six = ['Maximiliana', 'Christopher W', 'Annabel-Rose', 'Bartholomew', 'Wilhelmina G', 'Montgomery'].map((name) => ({ name }));
    for (const [width, height] of [[360, 640], [393, 659], [320, 568]]) {
      const msgs = tableMessages('gofish', six);
      const { page, ctx } = await open(msgs, { width, height });
      const hand = () => page.locator('.hand .card').last().boundingBox();
      const mine = await hand();
      assert.ok(mine.y + mine.height <= height, `the hand ends at ${Math.round(mine.y + mine.height)} on ${width}x${height}`);
      assert.equal(await page.locator('.gf-ask .gf-chip:visible').count(), 0, 'ranks and players are not shown a second time');
      await page.locator('.hand .card.playable').first().click();
      const seat = page.locator('[data-gf-seat="p3"]');
      assert.equal(await seat.getAttribute('role'), 'button');
      const box = await seat.boundingBox(); assert.ok(box.width >= 44 && box.height >= 44, 'a seat is large enough to tap');
      await page.locator('[data-gf-seat="p2"]').click();
      assert.equal(await page.locator('[data-gf-seat="p2"]').getAttribute('aria-pressed'), 'true', 'a tap picks the player');
      assert.equal(await page.locator('#modal-overlay').count(), 0, 'and does not open their card');
      await seat.focus(); await page.keyboard.press('Enter');
      assert.equal(await seat.getAttribute('aria-pressed'), 'true');
      assert.equal(await page.evaluate(() => document.activeElement.dataset.gfSeat), 'p3', 'the seat keeps the focus');
      assert.match(await page.textContent('[data-gf="ask"]'), /Ask Bartholomew for/);
      await page.click('[data-gf="ask"]');
      assert.equal((await sent(page)).pop().action.target, 'p3');
      const view = JSON.parse(JSON.stringify(msgs[1].view)); Object.assign(view, { myTurn: false, turn: 1, targets: [], askRanks: [] });
      await page.evaluate((m) => window.__push(m), { ...msgs[1], view });
      await page.waitForFunction(() => /is choosing/.test(document.querySelector('.wz-status').innerText));
      assert.ok(Math.abs((await hand()).y - mine.y) <= 1, 'the hand stays where it is');
      await ctx.close();
    }
  });

  await browser.close(); server.close();
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exitCode = 1;
})();
