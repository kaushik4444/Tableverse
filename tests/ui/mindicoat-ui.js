'use strict';
// Mindicoat in a real browser: thirteen cards that stay readable, following suit, laying the hidden trump aside, asking for it, the tens
// that are caught, the moment the trump is made, and the result of a hand.   UI_SHOTS=/dir also saves pictures
const assert = require('node:assert/strict');
const { serve, scriptedPage, loadPlaywright, tableMessages, sessionOk } = require('./harness');
const { chromium } = loadPlaywright();

let failed = 0, passed = 0;
async function test(name, fn) { try { await fn(); passed++; console.log('  ok  ' + name); } catch (e) { failed++; console.error('FAIL  ' + name + '\n' + e.stack); } }
const NAMES = ['Aarav', 'Bo', 'Charlotte', 'Dmitri'];
const SIZES = [[393, 659], [320, 568], [844, 390], [1280, 720]];
const ORD = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];
const c = (id) => ({ id, suit: id[0], rank: id.slice(1), ord: ORD.indexOf(id.slice(1)) + 2 });
const HAND = ['SA', 'SK', 'S10', 'S4', 'H10', 'HQ', 'H7', 'CJ', 'C10', 'C3', 'DK', 'D9', 'D2'].map(c);
function scene(edit) {
  const m = tableMessages('mindicoat', NAMES.map((name) => ({ name })));
  const v = m[1].view;
  Object.assign(v, { phase: 'playing', hand: HAND.map((x) => ({ ...x })), legal: HAND.map((x) => x.id), myTurn: true, turn: v.me, trick: [], trickLeader: null, dealer: 3 });
  if (edit) edit(v, m);
  return m;
}
const led = (v) => { v.trick = [{ player: 3, card: c('H5'), trump: false }]; v.trickLeader = 3; v.legal = ['H10', 'HQ', 'H7']; };
const sent = (page) => page.evaluate(() => window.__sent.filter((m) => m.t === 'act').map((m) => m.action));

(async () => {
  const { server, url } = await serve({ 'GET /api/auth/session': () => sessionOk() });
  const browser = await chromium.launch();
  const open = async (messages, [width, height] = [393, 659]) => {
    const { page, ctx } = await scriptedPage(browser, { messages, viewport: { width, height } });
    page.setDefaultTimeout(6000);
    await page.goto(url + '/');
    await page.waitForSelector('.mc-game', { timeout: 9000 });
    await page.waitForTimeout(250);
    return { page, ctx };
  };
  const shot = async (page, name) => { if (process.env.UI_SHOTS) await page.screenshot({ path: `${process.env.UI_SHOTS}/mc-${name}.png` }); };

  for (const size of SIZES) await test(`${size.join('x')}: all thirteen cards show their rank and suit inside the screen`, async () => {
    const { page, ctx } = await open(scene(led), size);
    await shot(page, `hand-${size[0]}`);
    const cards = await page.$$eval('.hand .card', (els) => els.map((e) => { const r = e.getBoundingClientRect(), k = e.querySelector('.rk').getBoundingClientRect(); return { l: r.left, r: r.right, w: r.width, t: Math.round(r.top), rk: k.right }; }));
    assert.equal(cards.length, 13);
    cards.forEach((b, i) => {
      assert.ok(b.l >= 0 && b.r <= size[0] && b.w >= 40, `card ${i}: ${JSON.stringify(b)}`);
      const next = cards[i + 1];
      if (next && next.t === b.t) assert.ok(next.l >= b.rk - 2, `the rank of card ${i} is covered`);
    });
    assert.ok(cards[0].t + 40 < size[1], 'the hand is on the first screen');
    await ctx.close();
  });

  await test('a card that does not follow suit is dimmed and refused; one that does is played with a tap', async () => {
    const { page, ctx } = await open(scene(led));
    assert.equal(await page.locator('.hand .card.dim').count(), 10);
    await page.click('.hand .card[data-id="SA"]', { position: { x: 8, y: 20 } });
    assert.deepEqual(await sent(page), []);
    await page.click('.hand .card[data-id="H7"]', { position: { x: 8, y: 20 } });
    assert.deepEqual(await sent(page), [{ type: 'play', cardId: 'H7' }]);
    await ctx.close();
  });

  await test('the hidden trump is laid aside with a second press, and can be asked for later', async () => {
    const a = await open(scene((v) => { v.phase = 'hideTrump'; v.setter = v.me; v.legal = []; }));
    await a.page.click('.hand .card[data-id="S4"]', { position: { x: 8, y: 20 } });
    assert.deepEqual(await sent(a.page), []);
    await a.page.click('[data-mc="hide"]');
    assert.deepEqual(await sent(a.page), [{ type: 'hide', cardId: 'S4' }]);
    await a.ctx.close();
    const b = await open(scene((v) => { led(v); v.hand = v.hand.filter((x) => x.suit !== 'H'); v.legal = v.hand.map((x) => x.id); v.canReveal = true; v.trumpSet = true; v.setter = 2; }));
    assert.equal(await b.page.locator('.pseat .mc-aside').count(), 1, 'the card lies face down with its owner');
    await shot(b.page, 'ask');
    await b.page.click('[data-mc="reveal"]');
    assert.deepEqual(await sent(b.page), [{ type: 'reveal' }]);
    await b.ctx.close();
  });

  await test('a trump that is made is announced, the caught tens lie with their team, and nothing jumps', async () => {
    const { page, ctx } = await open(scene((v) => { led(v); v.myTurn = false; v.turn = 1; }));
    const at = () => page.evaluate(() => ['.mc-strip', '.pt', '.hand'].map((q) => Math.round(document.querySelector(q).getBoundingClientRect().top)));
    const before = await at();
    const m = scene((v) => { v.trick = [{ player: 3, card: c('H5'), trump: false }, { player: 0, card: c('H7'), trump: false }, { player: 1, card: c('S2'), trump: true, made: true }]; v.trickLeader = 1; v.myTurn = false; v.turn = 2; v.trumpSuit = 'S'; v.trumpSet = true; v.trumpRevealed = true; v.trumpBy = 1; v.tens = [['H', 'D'], ['C']]; v.tricks = [3, 2]; });
    await page.evaluate((x) => window.__push(x), m[1]);
    await page.waitForSelector('.gf-spot');
    assert.match(await page.textContent('.gf-spot'), /Bo could not follow: Spades are trump now/);
    await page.waitForTimeout(400);
    await shot(page, 'trump');
    assert.equal(await page.locator('.mc-strip .us .mc-tens i:not(.gap)').count(), 2);
    assert.equal(await page.locator('.mc-strip .them .mc-tens i:not(.gap)').count(), 1);
    assert.deepEqual(await at(), before);
    await ctx.close();
  });

  for (const size of [[320, 568], [1280, 720]]) await test(`${size.join('x')}: the result of a hand names the way it was won`, async () => {
    const { page, ctx } = await open(scene((v) => {
      Object.assign(v, { phase: 'gameOver', myTurn: false, turn: null, hand: [], legal: [], winnerTeam: 0, teamScore: [5, 2], tens: [['S', 'H', 'D', 'C'], []], tricks: [9, 4], trumpSuit: 'S', trumpRevealed: true });
      v.history = [{ hand: 1, winner: 0, how: 'mindicoat', points: 2, tens: [4, 0], tricks: [9, 4], trumpSuit: 'S', score: [5, 2] }];
    }), size);
    await page.waitForSelector('.mc-result');
    await page.waitForTimeout(400);
    await shot(page, `end-${size[0]}`);
    assert.match(await page.textContent('.sheet h2'), /Your team won/);
    assert.match(await page.textContent('.sheet p'), /all four tens.*\+2 points/s);
    assert.ok(await page.evaluate(() => { const s = document.querySelector('.mc-result'); return s.scrollWidth <= s.clientWidth + 1; }));
    await ctx.close();
  });

  for (const size of [[393, 659], [390, 844], [1280, 720]]) await test(`${size.join('x')}: every card of a full trick can be read, with the notice of the trump up`, async () => {
    const cards = ['H5', 'HK', 'S2', 'H9'];
    const { page, ctx } = await open(scene((v) => { v.trick = cards.map((id, i) => ({ player: (i + 3) % 4, card: c(id), trump: id[0] === 'S' })); v.trickLeader = 3; v.myTurn = false; v.legal = []; }), size);
    await page.waitForSelector('.pt-card .card');
    await page.waitForTimeout(700);
    const worst = await page.evaluate(() => {
      const r = [...document.querySelectorAll('.pt-card .card')].map((e) => e.getBoundingClientRect()), names = [...document.querySelectorAll('.pt-seat .nm, .pt-seat .pname')].map((e) => e.getBoundingClientRect());
      const over = (a, b) => Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)) / (a.width * a.height);
      let cardsOver = 0, namesOver = 0;
      r.forEach((a, i) => { r.forEach((b, j) => { if (i !== j) cardsOver = Math.max(cardsOver, over(a, b)); }); names.forEach((b) => { namesOver = Math.max(namesOver, over(a, b)); }); });
      return { n: r.length, cardsOver, namesOver };
    });
    assert.equal(worst.n, 4);
    assert.ok(worst.cardsOver < 0.1, `a card hides ${Math.round(worst.cardsOver * 100)}% of another`);
    assert.ok(worst.namesOver < 0.15, `a name hides ${Math.round(worst.namesOver * 100)}% of a card`);
    await ctx.close();
  });

  await browser.close(); server.close();
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
