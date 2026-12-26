'use strict';
// Resource Isles in a real browser: the island is drawn, a setup settlement is tapped on a highlighted corner, the roll button,
// the phone-width layout, and that a watcher sees no taps.
const assert = require('node:assert/strict');
const { serve, scriptedPage, loadPlaywright, welcome, sessionOk } = require('./harness');
const games = require('../../games');
const E = require('../../games/resourceisles/engine');
const { chromium } = loadPlaywright();

let passed = 0; let failed = 0;
async function test(name, fn) { try { await fn(); passed++; console.log('  ok  ' + name); } catch (e) { failed++; console.error('FAIL  ' + name + '\n' + e.stack); } }
const names = ['Aarav', 'Bo', 'Cy', 'Di', 'Ed', 'Fay'];
const sent = (page) => page.evaluate(() => window.__sent.filter((m) => m.t === 'act'));
const rng = (seed) => () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

/** A real game with four people (the first is you), and the messages a browser would receive for it. */
function table(setup = () => {}, { viewer = 'me', seed = 21, count = 4 } = {}) {
  const players = names.slice(0, count).map((n, i) => ({ id: i === 0 ? 'me' : 'p' + i, name: n, bot: i > 0 }));
  const g = E.createGame(players, { length: 'classic' }, rng(seed));
  setup(g);
  const room = { code: 'ABCDEF', gameId: 'resourceisles', hostId: 'me', status: 'playing', options: { length: 'classic' }, visibility: 'public', seats: count, min: 3, max: 6, seatLabels: null, deadline: null, now: Date.now(), spectators: [],
    members: players.map((p) => ({ id: p.id, name: p.name, bot: !!p.bot, avatar: '🧙', connected: true, ping: null, username: null })) };
  return [welcome({ id: 'me', name: 'Aarav', games: games.list() }), { t: 'state', room, view: E.viewFor(g, viewer) }];
}

(async () => {
  const { server, url } = await serve({ 'GET /api/auth/session': () => sessionOk() });
  const browser = await chromium.launch();
  const open = async (messages, viewport) => {
    const { page, ctx } = await scriptedPage(browser, { messages, viewport });
    await page.goto(url + '/');
    await page.waitForSelector('.ri', { timeout: 8000 });
    return { page, ctx };
  };

  await test('a 7 on the dice is held in the middle of the screen, and a reconnect plays nothing', async () => {
    const msgs = table((g) => { g.event = { seq: 1, type: 'start', seat: null }; });
    const { page, ctx } = await open(msgs);
    assert.equal(await page.locator('.gf-spot').count(), 0, 'the first look shows no spotlight');
    const next = JSON.parse(JSON.stringify(msgs[1]));
    next.view.event = { seq: 2, type: 'roll', seat: 1, dice: [3, 4], sum: 7 };
    await page.evaluate((m) => window.__push(m), next);
    assert.match(await page.textContent('.gf-spot'), /Bo rolled 7: the robber moves/);
    await ctx.close();
  });

  await test('a three-player table is drawn with three seat bars on the same island', async () => {
    const { page, ctx } = await open(table(() => {}, { count: 3 }));
    assert.equal(await page.locator('svg.ri-board .ri-land').count(), 19);
    assert.equal(await page.locator('.ri-seat').count(), 3);
    await ctx.close();
  });

  await test('a six-player table draws the 37-hex archipelago with six seat bars and fits a phone', async () => {
    const { page, ctx } = await open(table(() => {}, { count: 6 }), { width: 390, height: 844 });
    assert.equal(await page.locator('svg.ri-board .ri-land').count(), 37);
    assert.equal(await page.locator('.ri-seat').count(), 6);
    const wide = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    assert.equal(wide, false, 'no sideways scrolling on a phone');
    await ctx.close();
  });

  await test('the island is drawn with 19 lands and four seat bars', async () => {
    const { page, ctx } = await open(table());
    assert.equal(await page.locator('svg.ri-board .ri-land').count(), 19);
    assert.equal(await page.locator('.ri-seat').count(), 4);
    await ctx.close();
  });

  await test('in setup, the highlighted corners are tap targets and a tap sends a settlement', async () => {
    const { page, ctx } = await open(table());
    const spots = page.locator('svg.ri-board [data-v]');
    assert.ok((await spots.count()) > 0, 'legal corners are highlighted');
    await spots.first().click();
    const last = (await sent(page)).at(-1);
    assert.equal(last.action.type, 'setupSettlement');
    assert.equal(typeof last.action.vertex, 'number');
    await ctx.close();
  });

  await test('on your roll the roll button sends a roll; watchers see no buttons', async () => {
    const { page, ctx } = await open(table((g) => {
      // a finished setup: every seat has placed two settlements and two roads, so it is the first roll
      g.phase = 'roll'; g.turn = 0; g.step = 8;
    }));
    await page.locator('button[data-ra="roll"]').click();
    assert.deepEqual((await sent(page)).at(-1).action, { type: 'roll' });
    await ctx.close();
    const watch = await open(table(() => {}, { viewer: 'nobody' }));
    assert.equal(await watch.page.locator('.ri button[data-ra]').count(), 0, 'a watcher has no moves');
    await watch.ctx.close();
  });

  await test('the layout fits a phone screen without sideways scrolling', async () => {
    const { page, ctx } = await open(table(), { width: 360, height: 740 });
    const wide = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
    assert.equal(wide, false, 'no horizontal scroll at 360px');
    await ctx.close();
  });

  const cardsOf = (over) => ({ timber: 0, clay: 0, wool: 0, grain: 0, stone: 0, ...over });
  const devCards = (over) => ({ knight: 0, victory: 0, road: 0, plenty: 0, monopoly: 0, ...over });

  await test('the cards tray buys a development card, and a knight can be played before the roll', async () => {
    const { page, ctx } = await open(table((g) => {
      g.phase = 'roll'; g.turn = 0; g.step = 8;
      g.devHand[0] = devCards({ knight: 1 });
    }));
    await page.locator('button[data-ra="playDev"][data-card="knight"]').click();
    assert.deepEqual((await sent(page)).at(-1).action, { type: 'playDev', card: 'knight' });
    await ctx.close();
    const main = await open(table((g) => {
      g.phase = 'main'; g.turn = 0; g.hand[0] = cardsOf({ wool: 1, grain: 1, stone: 1 });
    }));
    await main.page.locator('button[data-ra="tray-dev"]').click();
    await main.page.locator('button[data-ra="buyDev"]').click();
    assert.deepEqual((await sent(main.page)).at(-1).action, { type: 'buyDev' });
    await main.ctx.close();
  });

  await test('the trade tray shows the bank and sends an offer to one player', async () => {
    const { page, ctx } = await open(table((g) => {
      g.phase = 'main'; g.turn = 0; g.hand[0] = cardsOf({ wool: 2, stone: 1 });
    }));
    await page.locator('button[data-ra="tray-trade"]').click();
    assert.match(await page.locator('.ri-tray.trade .hint').first().innerText(), /In the bank:/);
    await page.locator('select[data-of-to]').selectOption('1');
    await page.locator('button[data-of="give:wool:1"]').click();
    await page.locator('button[data-of="get:stone:1"]').click();
    await page.locator('button[data-ra="propose"]').click();
    const sentAction = (await sent(page)).at(-1).action;
    assert.equal(sentAction.type, 'propose');
    assert.equal(sentAction.to, 1);
    assert.equal(sentAction.give.wool, 1);
    assert.equal(sentAction.get.stone, 1);
    await ctx.close();
  });

  await test('an offer sent to you can be accepted, declined, or countered; the counter goes back to the proposer', async () => {
    const { page, ctx } = await open(table((g) => {
      g.phase = 'main'; g.turn = 1; g.hand[0] = cardsOf({ stone: 2 });
      g.offer = { id: 1, seat: 1, to: 0, give: cardsOf({ wool: 1 }), get: cardsOf({ stone: 1 }) }; g.offerNo = 1;
    }));
    assert.equal(await page.locator('button[data-ra="acceptOffer"]').count(), 1);
    assert.equal(await page.locator('button[data-ra="declineOffer"]').count(), 1, 'the recipient can decline');
    await page.locator('button[data-ra="toggleCounter"]').click();
    await page.locator('[data-bk="counter"] button[data-of="give:stone:1"]').click();
    await page.locator('[data-bk="counter"] button[data-of="get:wool:1"]').click();
    await page.locator('[data-bk="counter"] button[data-ra="counter"]').click();
    const sentAction = (await sent(page)).at(-1).action;
    assert.equal(sentAction.type, 'counter');
    assert.equal(sentAction.offer, 1, 'the counter names the offer it answers');
    assert.equal(sentAction.give.stone, 1);
    assert.equal(sentAction.get.wool, 1);
    await ctx.close();
  });

  await test('settlements and cities are drawn, and a robber move shows every legal land clearly', async () => {
    // regression: the pieces had a page-level SVG filter that could draw nothing; a robber target was a faint tint that read as no highlight
    const msgs = table((g) => {
      g.vertOwner[0] = { seat: 0, city: false }; g.vertOwner[5] = { seat: 1, city: true }; g.vertOwner[9] = { seat: 2, city: false };
      g.phase = 'robber'; g.turn = 0; g.owed = [0, 0, 0, 0]; g.robber = 3;
    });
    const { page, ctx } = await open(msgs, { width: 390, height: 844 });
    assert.equal(await page.locator('svg.ri-board .ri-piece').count(), 3, 'every settlement and city is drawn');
    assert.equal(await page.locator('svg.ri-board .ri-piece[filter]').count(), 0, 'pieces do not depend on a page-level filter');
    assert.equal(await page.locator('svg.ri-board .ri-hex-hit').count(), 18, 'every land but the robber’s own is a target');
    const fill = await page.locator('svg.ri-board .ri-hex-hit').first().evaluate((el) => getComputedStyle(el).fill);
    const alpha = Number((fill.match(/,\s*([\d.]+)\)$/) || [])[1]);
    assert.ok(alpha >= 0.45, 'the robber targets are clearly tinted (alpha ' + alpha + ')');
    assert.equal(await page.locator('.ri-log li').count(), 0, 'the full log is not drawn on the board page');
    await ctx.close();
  });

  await test('a new move does not add a list to the board: only the bar shows the last move', async () => {
    // regression: the shared game feed printed every move above the hand, several lines tall
    const players = names.slice(0, 4).map((n, i) => ({ id: i === 0 ? 'me' : 'p' + i, name: n, bot: i > 0 }));
    const g = E.createGame(players, { length: 'classic' }, rng(21));
    let k = 0;
    while (g.phase !== 'main' && k++ < 400) for (const id of E.awaiting(g)) E.applyAction(g, id, E.botAction(g, id, rng(k)), rng(k));
    const room = { code: 'ABCDEF', gameId: 'resourceisles', hostId: 'me', status: 'playing', options: { length: 'classic' }, visibility: 'public', seats: 4, min: 3, max: 6, seatLabels: null, deadline: null, now: Date.now(), spectators: [], members: players.map((p) => ({ id: p.id, name: p.name, bot: !!p.bot, avatar: '🧙', connected: true, ping: null, username: null })) };
    const stateMsg = () => ({ t: 'state', room, view: E.viewFor(g, 'me') });
    const { page, ctx } = await open([welcome({ id: 'me', name: 'Aarav', games: games.list() }), stateMsg()]);
    await page.waitForSelector('.ri-logbar', { timeout: 8000 });
    // one more move by someone else arrives, then the table is shown again
    const shown = ['roll', 'build', 'robber', 'trade', 'dev'];
    const startSeq = g.event.seq; // the table is already on screen with this event: the next one must be new
    for (let j = 0; j < 200 && (g.event.seq <= startSeq || !shown.includes(g.event.type)); j++) {
      const ids = E.awaiting(g); // the bot plays for whoever is due, the viewer included: this only advances the game
      if (!ids.length) break;
      for (const id of ids) E.applyAction(g, id, E.botAction(g, id, rng(900 + j)), rng(900 + j));
    }
    assert.ok(g.event.seq > startSeq && shown.includes(g.event.type), 'a new move that the feed would show: ' + g.event.type);
    await page.evaluate((m) => window.__push(m), stateMsg());
    await page.waitForTimeout(600);
    assert.equal(await page.locator('.gf-feed, .ri-feed').count(), 0, 'no feed list is drawn on the board');
    assert.equal(await page.locator('.ri-logbar .ri-last').count(), 2, 'the bar shows the last two moves');
    await ctx.close();
  });

  await test('after the robber moves onto two players, the picker offers only those two and sends the steal', async () => {
    const { page, ctx } = await open(table((g) => {
      g.phase = 'steal'; g.turn = 0;
      const [a, b] = g.board.hexes[g.robber].verts;
      g.vertOwner[a] = { seat: 1, city: false };
      g.vertOwner[b] = { seat: 2, city: false };
      g.hand[1] = cardsOf({ wool: 1 }); g.hand[2] = cardsOf({ grain: 1 });
    }));
    assert.equal(await page.locator('button[data-ra="steal"]').count(), 2, 'only the two players with a building there');
    await page.locator('button[data-ra="steal"][data-victim="2"]').click();
    const sentAction = (await sent(page)).at(-1).action;
    assert.deepEqual(sentAction, { type: 'steal', victim: 2 });
    await ctx.close();
  });

  await test('the Log button opens the whole game log, and the board shows only its last two lines', async () => {
    const { page, ctx } = await open(table((g) => {
      g.phase = 'main'; g.turn = 0; g.hand[0] = cardsOf({ wool: 1 });
      g.log.push({ seat: 0, kind: 'end', n: 0 }, { seat: 1, kind: 'end', n: 0 }, { seat: 2, kind: 'end', n: 0 });
    }));
    assert.equal(await page.locator('.ri-logbar .ri-last').count(), 2, 'the board shows two lines');
    // at phone width the table's less-used buttons sit in the "⋯" menu, so open it first
    const logBtn = page.locator('button[data-ri="log"]');
    if (!(await logBtn.isVisible().catch(() => false))) await page.locator('[data-act="toggleTools"]').first().click();
    await logBtn.click();
    assert.equal(await page.locator('.ri-logsheet').count(), 1, 'the full log is open');
    assert.ok(await page.locator('.ri-fulllog li').count() >= 3, 'every line is listed');
    await page.locator('button[data-ri="closelog"]').click();
    assert.equal(await page.locator('.ri-logsheet').count(), 0, 'and it closes');
    await ctx.close();
  });


  await browser.close();
  server.close();
  console.log(`\n${passed} Resource Isles UI tests passed${failed ? `, ${failed} FAILED` : ''}`);
  if (failed) process.exit(1);
})().catch((e) => { console.error(e); process.exit(1); });
