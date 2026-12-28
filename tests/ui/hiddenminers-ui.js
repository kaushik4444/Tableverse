'use strict';
// Hidden Miners in a real browser: the board and miners, picking a card then a place, breaking and repairing, scouting,
// collapsing, throwing a card away, the round summary with roles, and the layout from a small phone to a desktop.
const assert = require('node:assert/strict');
const { serve, scriptedPage, loadPlaywright, tableMessages, sessionOk } = require('./harness');
const { chromium } = loadPlaywright();

let passed = 0; let failed = 0;
async function test(name, fn) { try { await fn(); passed++; console.log('  ok  ' + name); } catch (e) { failed++; console.error('FAIL  ' + name + '\n' + e.stack); } }
const names = ['Aarav', 'Bo', 'Charlotte', 'Dmitri', 'Esme', 'Farid', 'Gita', 'Hugo'];
const people = (n) => names.slice(0, n).map((name) => ({ name }));
const sent = (page) => page.evaluate(() => window.__sent.filter((m) => m.t === 'act'));

function scene(n, edit) {
  const m = tableMessages('hiddenminers', people(n));
  const v = m[1].view;
  Object.assign(v, {
    W: 9, H: 5, round: 1, rounds: 3, deck: 30, role: 'digger', myTurn: true, turn: v.me, phase: 'playing',
    board: [{ x: 0, y: 2, mask: 15, cut: false, start: true }, { x: 1, y: 2, mask: 10, cut: false, start: false }],
    goals: [0, 2, 4].map((y) => ({ x: 8, y, revealed: false, gold: null })),
    scouts: [], event: null, roundResult: null, winners: [],
    players: v.players.map((p) => ({ ...p, cards: 5, broken: [], score: 0 })),
    hand: [
      { id: 't1', k: 'tile', mask: 10, cut: false, ok: true },
      { id: 'b1', k: 'break', tool: 'pick', ok: true },
      { id: 'r1', k: 'repair', tools: ['pick'], ok: true },
      { id: 's1', k: 'scout', ok: true },
      { id: 'c1', k: 'collapse', ok: true },
    ],
    spots: { t1: [[2, 2, 0]] },
    targets: { b1: v.players.map((_, i) => i).filter((i) => i !== v.me), r1: [{ seat: 1, tool: 'pick' }], c1: [[1, 2]] },
  });
  v.players[1].broken = ['pick'];
  if (edit) edit(v);
  return m;
}

(async () => {
  const { server, url } = await serve({ 'GET /api/auth/session': () => sessionOk() });
  const browser = await chromium.launch();
  const open = async (messages, viewport) => {
    const { page, ctx } = await scriptedPage(browser, { messages, viewport });
    await page.goto(url + '/');
    await page.waitForSelector('.hm-game', { timeout: 8000 });
    return { page, ctx };
  };

  await test('the table shows every miner with tools, the 9 x 5 board, the chambers and your cards; your role is shown', async () => {
    const { page, ctx } = await open(scene(5));
    assert.equal(await page.locator('.hm-p').count(), 5);
    assert.equal(await page.locator('.hm-board .hm-cell').count(), 45);
    assert.equal(await page.locator('.hm-cell.goal').count(), 3);
    assert.equal(await page.locator('.hm-tool.broken').count(), 1);
    assert.equal(await page.locator('.hm-card').count(), 5);
    assert.match(await page.textContent('.hm-youare'), /You are a Digger/);
    await ctx.close();
  });

  await test('carved board tiles show distinct rim, floor, highlight and dead end treatments', async () => {
    const { page, ctx } = await open(scene(4, (v) => {
      v.board[1] = { ...v.board[1], mask: 3 };
      v.board.push({ x: 2, y: 2, mask: 8, cut: true });
    }));
    try {
      const board = page.locator('.hm-board');
      const tunnel = board.getByRole('img', { name: /Tunnel open north, east/ });
      const paint = async (tile, selector, property) =>
        tile.locator(selector).first().evaluate((el, prop) => getComputedStyle(el)[prop], property);
      const widths = await Promise.all(['.rim', '.bore', '.deep'].map(async (layer) =>
        parseFloat(await paint(tunnel, layer, 'strokeWidth'))));
      assert.ok(widths[0] > widths[1] && widths[1] > widths[2] && widths[2] > 0, 'each layer leaves the one below it visible');
      const strokes = await Promise.all(['.rim', '.bore', '.deep'].map((layer) => paint(tunnel, layer, 'stroke')));
      assert.equal(new Set(strokes).size, 3, 'rim, floor and highlight have distinct colors');
      assert.ok(strokes.every((stroke) => stroke !== 'none'));
      for (const [a, b] of [['.speck', '.rock'], ['.hub-rim', '.hub-bore'], ['.debris ellipse', '.bore']]) {
        assert.notEqual(await paint(tunnel, a, 'fill'), await paint(tunnel, b, b === '.bore' ? 'stroke' : 'fill'));
      }
      const deadEnd = board.getByRole('img', { name: /Dead-end tunnel open west/ });
      assert.equal(await deadEnd.locator('.hub-bore').count(), 0);
      assert.notEqual(await paint(deadEnd, '.plug', 'stroke'), 'none', 'the barricade has a visible stroke');
      assert.equal(await paint(deadEnd, '.plug', 'fill'), 'none', 'the barricade does not fill the passage');
    } finally {
      await ctx.close();
    }
  });

  await test('tool and event faces are colour coded by what they do, and tunnel cards show the tunnel', async () => {
    const { page, ctx } = await open(scene(4));
    try {
      const face = (id) => page.locator(`.hm-card[data-id="${id}"] .hm-face`);
      const style = (locator, property) => locator.evaluate((el, prop) => getComputedStyle(el)[prop], property);
      const lacquer = {};
      for (const id of ['b1', 'r1', 's1', 'c1']) {
        lacquer[id] = await style(face(id), 'backgroundColor');
        assert.doesNotMatch(lacquer[id], /rgba\(.*, 0\)|transparent/, `${id}: the face has its own colour`);
        assert.ok(await face(id).locator('.gi').count() >= 1, `${id}: the face shows its icon`);
      }
      assert.equal(lacquer.c1, lacquer.b1, 'collapse and break share the sabotage colour');
      assert.notEqual(lacquer.s1, lacquer.b1, 'scouting has a distinct colour');
      assert.notEqual(lacquer.r1, lacquer.b1, 'break and repair differ in colour');
      assert.equal(await face('t1').locator('.hm-tile').count(), 1, 'the tunnel card shows its tunnel');
    } finally {
      await ctx.close();
    }
  });

  await test('a tunnel piece: pick it, glowing places appear, tapping one sends the placement; turning it flips the preview', async () => {
    const { page, ctx } = await open(scene(4));
    assert.equal(await page.locator('.hm-cell.spot').count(), 0);
    await page.click('.hm-card[data-id="t1"]');
    assert.equal(await page.locator('.hm-cell.spot').count(), 1);
    await page.click('.hm-cell.spot');
    assert.deepEqual((await sent(page)).at(-1).action, { type: 'tile', card: 't1', x: 2, y: 2, flip: false });
    await ctx.close();
    const f = await open(scene(4, (v) => { v.hand[0] = { id: 't1', k: 'tile', mask: 3, cut: false, ok: true }; v.spots = { t1: [[2, 2, 1]] }; }));
    await f.page.click('.hm-card[data-id="t1"]');
    const ghost = f.page.locator('.hm-cell.spot svg.hm-tile.ghost');
    const preview = await ghost.locator('.bore').getAttribute('d');
    const entries = [...preview.matchAll(/M(\d+) (\d+)/g)].map((m) => m.slice(1).map(Number));
    assert.deepEqual(entries.sort((a, b) => a[0] - b[0]), [[0, 50], [50, 100]], 'the turned preview opens west and south');
    assert.equal(await f.page.locator('.hm-card[data-id="t1"] .bore').getAttribute('d'), preview, 'card and board preview agree');
    await f.page.click('.hm-cell.spot');
    assert.equal((await sent(f.page)).at(-1).action.flip, true, 'only the turned piece fits, so it is sent turned');
    await f.ctx.close();
  });

  await test('break: tap the card, then a miner (never yourself); repair: tap the card, then the broken tool', async () => {
    const { page, ctx } = await open(scene(4));
    await page.click('.hm-card[data-id="b1"]');
    assert.equal(await page.locator('.hm-p.target').count(), 3);
    await page.click('.hm-p.target >> nth=0');
    assert.deepEqual((await sent(page)).at(-1).action, { type: 'break', card: 'b1', target: 1 });
    await ctx.close();
    const r = await open(scene(4));
    await r.page.click('.hm-card[data-id="r1"]');
    assert.equal(await r.page.locator('.hm-tool.fixable').count(), 1);
    const box = await r.page.locator('.hm-tool.fixable').boundingBox();
    assert.ok(box.width >= 40 && box.height >= 40, `repair target is big enough to tap (${box.width}x${box.height})`);
    await r.page.click('.hm-tool.fixable');
    assert.deepEqual((await sent(r.page)).at(-1).action, { type: 'repair', card: 'r1', target: 1, tool: 'pick' });
    await r.ctx.close();
  });

  await test('scout sends the chosen chamber; your own scouting stays visible to you only; collapse sends the cell', async () => {
    const { page, ctx } = await open(scene(4, (v) => { v.scouts = [{ goal: 1, gold: true }]; }));
    assert.equal(await page.locator('.hm-seen').count(), 1);
    await page.click('.hm-card[data-id="s1"]');
    assert.equal(await page.locator('button.hm-cell.goal').count(), 3);
    await page.click('button.hm-cell.goal >> nth=2');
    assert.deepEqual((await sent(page)).at(-1).action, { type: 'scout', card: 's1', goal: 2 });
    await ctx.close();
    const c = await open(scene(4));
    await c.page.click('.hm-card[data-id="c1"]');
    await c.page.click('.hm-cell.cave');
    assert.deepEqual((await sent(c.page)).at(-1).action, { type: 'collapse', card: 'c1', x: 1, y: 2 });
    await c.ctx.close();
  });

  await test('throw a card away, even one that cannot be played; Cancel clears the choice', async () => {
    const { page, ctx } = await open(scene(4, (v) => { v.hand[1].ok = false; v.targets.b1 = []; }));
    await page.click('.hm-card[data-id="b1"]');
    await page.click('[data-hm="discard"]');
    assert.deepEqual((await sent(page)).at(-1).action, { type: 'discard', card: 'b1' });
    await page.click('.hm-card[data-id="t1"]');
    await page.click('[data-hm="cancel"]');
    assert.equal(await page.locator('.hm-card.sel').count(), 0);
    await ctx.close();
  });

  await test('not your turn: nothing can be sent; a spectator sees the board without a hand or role', async () => {
    const { page, ctx } = await open(scene(4, (v) => { v.myTurn = false; v.turn = 2; v.hand = v.hand.map((c) => ({ ...c, ok: false })); v.spots = {}; v.targets = {}; }));
    assert.match(await page.textContent('.wz-status'), /Charlotte is playing/);
    await page.click('.hm-card[data-id="t1"]', { force: true });
    assert.equal(await page.locator('.hm-cell.spot').count(), 0);
    assert.equal((await sent(page)).length, 0);
    await ctx.close();
    const s = await open(scene(3, (v) => { v.me = -1; v.hand = []; v.role = null; v.myTurn = false; v.spots = {}; v.targets = {}; }));
    assert.equal(await s.page.locator('.hm-card').count(), 0);
    assert.equal(await s.page.locator('.hm-youare').count(), 0);
    assert.match(await s.page.textContent('.wz-status'), /Watching/);
    await s.ctx.close();
  });

  await test('a broken tool of yours is explained; the table says what just happened', async () => {
    const { page, ctx } = await open(scene(4, (v) => {
      v.players[v.me].broken = ['lamp'];
      v.event = { seq: 4, type: 'break', by: 1, target: v.me, tool: 'lamp' };
      v.history = [{ round: 1, by: 1, kind: 'break', target: v.me, tool: 'lamp' }];
    }));
    assert.match(await page.textContent('.wz-status'), /broken/);
    assert.match(await page.textContent('.hm-log'), /Bo broke your .*Lamp/);
    await ctx.close();
  });

  await test('the move log keeps its height as moves are added, names each move with its card, and every miner has a tally', async () => {
    const moves = (n) => (v) => {
      v.history = [
        { round: 1, by: 1, kind: 'tile', mask: 10, cut: false, x: 1, y: 2, revealed: [] },
        { round: 1, by: 2, kind: 'break', target: 0, tool: 'pick' },
        { round: 1, by: 3, kind: 'repair', target: 1, tool: 'lamp' },
        { round: 1, by: 0, kind: 'scout', goal: 2 },
        { round: 1, by: 1, kind: 'collapse', x: 3, y: 2 },
      ].slice(0, n);
      v.tally = v.players.map((_, i) => ({ tunnels: i, deadEnds: 0, breaks: 0, repairs: 0, scouts: 0, collapses: 0, discards: 0 }));
    };
    const { page, ctx } = await open(scene(4, moves(2)));
    const h1 = await page.evaluate(() => Math.round(document.querySelector('.hm-log').getBoundingClientRect().height));
    await page.evaluate((m) => window.__push(m), scene(4, moves(5))[1]);
    await page.waitForTimeout(300);
    const h2 = await page.evaluate(() => Math.round(document.querySelector('.hm-log').getBoundingClientRect().height));
    assert.equal(h2, h1, 'the log is the same height with two moves and with five');
    const log = await page.textContent('.hm-log');
    assert.match(log, /repaired .*Lamp/, 'a repair is named with its tool');
    assert.match(log, /collapsed a tunnel piece/, 'a collapse is named');
    assert.doesNotMatch(log, /dug a tunnel/, 'the first move has scrolled out of the last four');
    assert.equal(await page.locator('.hm-log li').count(), 4, 'the last four moves are shown');
    assert.equal(await page.locator('.hm-tally').count(), 4, 'every miner shows a tally');
    assert.match(await page.textContent('.hm-legend'), /tunnels dug/);
    await ctx.close();
  });

  await test('a move from an earlier round keeps what its chamber held, even when this round has other chambers', async () => {
    const { page, ctx } = await open(scene(4, (v) => {
      v.goals = v.goals.map((q) => ({ ...q, revealed: false, gold: null }));
      v.history = [{ round: 1, by: 1, kind: 'tile', mask: 10, cut: false, x: 7, y: 2, opened: [true] }];
    }));
    assert.match(await page.textContent('.hm-log'), /opening the gold chamber/);
    await ctx.close();
  });

  await test('new events show once, in the move log; no floating list over the board; opening the gold chamber is held in the middle', async () => {
    const { page, ctx } = await open(scene(4));
    assert.equal(await page.locator('.gf-item').count(), 0);
    assert.equal(await page.locator('.hm-boardwrap .gf-feed').count(), 0, 'no floating feed on the board: the move log is the one list');
    await page.evaluate((m) => window.__push(m), scene(4, (v) => {
      v.myTurn = false; v.turn = 2;
      v.goals[1] = { x: 8, y: 2, revealed: true, gold: true };
      v.event = { seq: 15, type: 'tile', by: 1, x: 7, y: 2, mask: 10, cut: false, revealed: [1], goldIndex: 1 };
      v.history = [...(v.history || []), { round: 1, by: 1, kind: 'tile', mask: 10, cut: false, x: 7, y: 2, opened: [false, true] }]; // the same move, in the log
    })[1]);
    await page.waitForSelector('.gf-spot');
    assert.match(await page.textContent('.gf-spot'), /gold chamber is open/);
    assert.match(await page.textContent('.hm-log'), /Bo dug a tunnel/);
    await ctx.close();
  });

  await test('keyboard: focus stays on the chosen card after the board redraws; cards are buttons, not list items', async () => {
    const { page, ctx } = await open(scene(4));
    await page.focus('.hm-card[data-id="t1"]');
    await page.keyboard.press('Enter');
    assert.equal(await page.evaluate(() => document.activeElement.dataset.id), 't1');
    assert.equal(await page.locator('.hm-cell.spot').count(), 1);
    assert.equal(await page.locator('[role="listitem"], button[role="img"]').count(), 0);
    await ctx.close();
  });

  await test('round summary reveals every role once and is dismissed; the final sheet shows winners and Play again', async () => {
    const result = { round: 1, side: 'diggers', finder: 0, roles: ['digger', 'saboteur', 'digger', 'digger'], gains: [4, 0, 3, 3], gold: 1 };
    const { page, ctx } = await open(scene(4));
    const roundEnd = scene(4, (v) => { v.phase = 'roundEnd'; v.myTurn = false; v.roundResult = result; v.round = 2; v.event = { seq: 30, type: 'roundEnd', side: 'diggers', round: 1 }; })[1];
    roundEnd.room.gate = { ready: [], waiting: roundEnd.room.members.map((p) => p.id) };
    await page.evaluate((m) => window.__push(m), roundEnd);
    await page.waitForSelector('.overlay .sheet');
    assert.match(await page.textContent('.overlay h2'), /Diggers found the gold/);
    assert.match(await page.textContent('.hm-final'), /Saboteur/);
    assert.equal(await page.locator('.overlay [data-ready-here] [data-act="readyUp"]').count(), 1, 'Ready lives in the round dialog');
    assert.equal(await page.locator('.overlay [data-act="leave"]').count(), 1, 'a waiting player can still leave');
    await page.evaluate((m) => window.__push(m), scene(4, (v) => { v.round = 2; v.roundResult = result; })[1]);
    await page.waitForFunction(() => !document.querySelector('.overlay'));
    await ctx.close();
    const over = await open(scene(4, (v) => { v.phase = 'gameOver'; v.winners = [0]; v.myTurn = false; v.roundResult = result; v.players = v.players.map((p, i) => ({ ...p, score: [10, 3, 8, 6][i] })); }));
    assert.match(await over.page.textContent('.overlay h2'), /You won/);
    await over.ctx.close();
  });

  await test('the layout fits from a small phone to a desktop with 3 to 8 miners (no sideways page scroll, board inside the screen)', async () => {
    for (const viewport of [{ width: 320, height: 640 }, { width: 390, height: 700 }, { width: 820, height: 1180 }, { width: 1280, height: 800 }]) {
      for (const n of [3, 5, 8]) {
        const { page, ctx } = await open(scene(n, (v) => { v.hand = Array.from({ length: 6 }, (_, i) => ({ id: `t${i}`, k: 'tile', mask: [5, 10, 3, 6, 7, 15][i], cut: false, ok: true })); }), viewport);
        const m = await page.evaluate(() => { const b = document.querySelector('.hm-board').getBoundingClientRect(); return { sw: document.documentElement.scrollWidth, iw: innerWidth, l: b.left, r: b.right, cell: document.querySelector('.hm-board .hm-cell').getBoundingClientRect().width }; });
        assert.ok(m.sw <= m.iw + 1, `${viewport.width}x${viewport.height} ${n}p: no sideways scroll (${m.sw} > ${m.iw})`);
        assert.ok(m.l >= -1 && m.r <= m.iw + 1, `${viewport.width}x${viewport.height} ${n}p: board inside the screen`);
        assert.ok(m.cell >= 28, `${viewport.width}x${viewport.height} ${n}p: cells stay tappable (${m.cell}px)`);
        await ctx.close();
      }
    }
  });

  await test('the card hand fits a phone, and fades at its right edge only when cards are off screen', async () => {
    const check = async (vw) => {
      const { page, ctx } = await scriptedPage(browser, { messages: tableMessages('hiddenminers', people(3)), viewport: { width: vw, height: 844 } });
      await page.goto(url + '/');
      await page.waitForSelector('.hm-hand');
      const r = await page.evaluate(() => { const h = document.querySelector('.hm-hand'); return { more: h.classList.contains('more'), scrollable: h.scrollWidth > h.clientWidth + 2 }; });
      if (r.scrollable) {
        // scrolled to the last card: the fade goes away, because no card is left off screen to the right
        await page.evaluate(() => { const h = document.querySelector('.hm-hand'); h.scrollLeft = h.scrollWidth; h.dispatchEvent(new Event('scroll')); });
        r.moreAtEnd = await page.evaluate(() => document.querySelector('.hm-hand').classList.contains('more'));
      }
      await ctx.close();
      return r;
    };
    // a phone: the cards share the width, so the whole hand is seen without scrolling and there is no fade
    const phone = await check(320);
    assert.equal(phone.scrollable, false, 'the whole hand fits a 320px phone');
    assert.equal(phone.more, false, 'a hand that fits has no fade');
    // just past the phone size the cards keep their own size, so a full hand runs off the edge
    const narrow = await check(560);
    assert.equal(narrow.scrollable, true, 'the hand should be wider than a 560px window for this test to mean anything');
    assert.equal(narrow.more, true, 'an overflowing hand shows the fade');
    assert.equal(narrow.moreAtEnd, false, 'the fade stays on after the hand is scrolled to its last card');
    const wide = await check(1280);
    assert.equal(wide.more, wide.scrollable, 'the fade is on exactly when the hand scrolls');
  });

  await test('tapping the chosen piece turns it; a place that only fits the other way is marked and turns it too', async () => {
    const { page, ctx } = await open(scene(4, (v) => { v.hand[0] = { id: 't1', k: 'tile', mask: 3, cut: false, ok: true }; v.spots = { t1: [[2, 2, 1], [1, 3, 0]] }; }));
    await page.click('.hm-card[data-id="t1"]');
    assert.equal(await page.locator('.hm-cell.spot').getAttribute('data-y'), '3');
    assert.equal(await page.locator('.hm-cell.other').count(), 1);
    await page.click('.hm-card[data-id="t1"]');
    assert.equal(await page.locator('.hm-cell.spot').getAttribute('data-x'), '2', 'turned');
    await page.click('.hm-cell.other');
    assert.equal(await page.locator('.hm-cell.spot').getAttribute('data-y'), '3', 'and back');
    assert.equal((await sent(page)).length, 0, 'turning sends nothing');
    await ctx.close();
  });

  const drag = async (page, id, to) => {
    const from = await page.locator(`.hm-card[data-id="${id}"]`).boundingBox();
    await page.mouse.move(from.x + from.width / 2, from.y + 20); await page.mouse.down();
    await page.mouse.move(from.x + from.width / 2, from.y - 30, { steps: 4 });
    const b = await page.locator(to).first().boundingBox();
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 5 });
    await page.mouse.up();
  };
  await test('dragging: a piece onto a place, a break onto a miner, a repair onto a tool; dropped elsewhere nothing is sent', async () => {
    for (const viewport of [{ width: 393, height: 659 }, { width: 1280, height: 720 }]) {
      const { page, ctx } = await open(scene(4), viewport);
      await drag(page, 't1', '.hm-youare');
      assert.equal((await sent(page)).length, 0);
      assert.equal(await page.locator('.hm-ghost').count(), 0, 'the lifted card is put down');
      await drag(page, 't1', '.hm-cell.spot');
      assert.deepEqual((await sent(page)).at(-1).action, { type: 'tile', card: 't1', x: 2, y: 2, flip: false });
      await drag(page, 'b1', '.hm-p.target');
      assert.deepEqual((await sent(page)).at(-1).action, { type: 'break', card: 'b1', target: 1 });
      await drag(page, 'r1', '.hm-tool.fixable');
      assert.deepEqual((await sent(page)).at(-1).action, { type: 'repair', card: 'r1', target: 1, tool: 'pick' });
      await ctx.close();
    }
  });

  await test('light: a tunnel joined to the start is lit, one that is cut off is dark', async () => {
    const { page, ctx } = await open(scene(4, (v) => { v.board.push({ x: 4, y: 2, mask: 10, cut: false }); }));
    assert.equal(await page.locator('.hm-cell.lit').count(), 2);
    assert.equal(await page.locator('.hm-cell.dark').count(), 1);
    await ctx.close();
  });

  await test('the gold is seen before the summary: the light runs, the chamber opens, then everybody’s role is shown in two groups', async () => {
    const { page, ctx } = await open(scene(4));
    const end = scene(4, (v) => {
      for (let x = 2; x < 8; x++) v.board.push({ x, y: 2, mask: 10, cut: false });
      v.goals = v.goals.map((q, i) => ({ ...q, revealed: true, gold: i === 1 }));
      v.phase = 'roundEnd'; v.myTurn = false; v.roundResult = { round: 1, side: 'diggers', finder: 1, roles: ['digger', 'digger', 'saboteur', 'digger'], gains: [3, 4, 0, 3], gold: 1 };
      v.event = { seq: 9, type: 'roundEnd', side: 'diggers', round: 1, by: 1, x: 7, y: 2, revealed: [1], goldIndex: 1 };
    })[1];
    end.room.gate = { ready: [], waiting: end.room.members.map((p) => p.id) };
    await page.evaluate((m) => window.__push(m), end);
    await page.waitForTimeout(200);
    assert.equal(await page.locator('.overlay').count(), 0, 'not yet');
    assert.equal(await page.locator('.hm-cell.goal.opening').count(), 3);
    await page.waitForSelector('.overlay .hm-final', { timeout: 6000 });
    assert.deepEqual(await page.locator('.hm-final h3').allTextContents(), ['Round 1: the Saboteur', 'The Diggers']);
    assert.match(await page.locator('.hm-final ul').first().innerText(), /Charlotte/);
    await ctx.close();
  });

  await test('the mine, your cards and the status are on one screen with eight miners; choosing a card moves nothing; both mines', async () => {
    for (const W of [9, 11]) for (const [width, height] of [[360, 640], [393, 659], [768, 1024], [1280, 720], [1440, 900]]) {
      const { page, ctx } = await open(scene(8, (v) => { v.W = W; v.goals = v.goals.map((q) => ({ ...q, x: W - 1 })); }), { width, height });
      const top = () => page.evaluate(() => ['.hm-board', '.wz-status', '.hm-hand'].map((q) => Math.round(document.querySelector(q).getBoundingClientRect().top)));
      const before = await top();
      for (const id of ['r1', 't1']) { await page.click(`.hm-card[data-id="${id}"]`); assert.deepEqual(await top(), before, `${id} at ${width}`); }
      for (const sel of ['.hm-board', '.wz-status', '.hm-hand', '.hm-players', '.hm-controls']) {
        const b = await page.locator(sel).boundingBox();
        assert.ok(b.x >= 0 && b.x + b.width <= width + 1 && b.y >= 0 && b.y + b.height <= height + 1, `${sel} at ${width}x${height}, ${W} wide: ${JSON.stringify(b)}`);
      }
      if (width === 1280) assert.ok((await page.locator('.hm-board').boundingBox()).width > 800, 'the mine is the main thing on a laptop');
      await ctx.close();
    }
  });

  await browser.close(); server.close();
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
})().catch((e) => { console.error(e); process.exit(1); });
