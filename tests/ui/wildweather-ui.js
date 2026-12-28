'use strict';
// Wild Weather in a real browser: the table, the sheet for cards that ask something, the Umbrella, the weather, the hidden counts in
// Fog, the round summary, and hands that stay on the screen from a small phone to a desktop.   UI_SHOTS=/dir also saves pictures
const assert = require('node:assert/strict');
const { serve, scriptedPage, loadPlaywright, tableMessages, sessionOk } = require('./harness');
const { chromium } = loadPlaywright();

let failed = 0, passed = 0;
async function test(name, fn) { try { await fn(); passed++; console.log('  ok  ' + name); } catch (e) { failed++; console.error('FAIL  ' + name + '\n' + e.stack); } }
const NAMES = ['Aarav', 'Bo', 'Charlotte', 'Dmitri', 'Esme', 'Farid', 'Gita', 'Hugo'];
const SIZES = [[393, 659], [320, 568], [844, 390], [1280, 720]];
const card = (id, c, k, v = null, ok = true) => ({ id, c, k, v, ok });
const HAND = [card('S7a', 'S', 'n', 7), card('Rdetoura', 'R', 'detour'), card('R2a', 'R', 'n', 2), card('Bparcela', 'B', 'parcel', null, false), card('Dtradea', 'D', 'trade'), card('D4a', 'D', 'n', 4, false),
  card('Kforecast1', 'K', 'forecast'), card('Kburst1', 'K', 'burst'), card('Kumbrella1', 'K', 'umbrella'), card('Kstorm1', 'K', 'storm')];

function scene(n, edit) {
  const m = tableMessages('wildweather', NAMES.slice(0, n).map((name) => ({ name })));
  const v = m[1].view;
  Object.assign(v, { top: card('R7a', 'R', 'n', 7), need: { c: 'R', v: 7, k: null }, hand: HAND.map((c) => ({ ...c })), fresh: [], myTurn: true, turn: v.me, canDraw: true, canPass: false, drawn: null });
  v.players[v.me].cards = HAND.length;
  if (edit) edit(v, m);
  return m;
}
const sent = (page) => page.evaluate(() => window.__sent.filter((m) => m.t === 'act').map((m) => m.action));

(async () => {
  const { server, url } = await serve({ 'GET /api/auth/session': () => sessionOk() });
  const browser = await chromium.launch();
  const open = async (messages, [width, height] = [393, 659]) => {
    const { page, ctx } = await scriptedPage(browser, { messages, viewport: { width, height } });
    page.setDefaultTimeout(6000);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(url + '/');
    await page.waitForSelector('.ww-game', { timeout: 9000 });
    await page.waitForTimeout(250);
    return { page, ctx, errors };
  };
  const shot = async (page, name) => { if (process.env.UI_SHOTS) await page.screenshot({ path: `${process.env.UI_SHOTS}/ww-${name}.png` }); };

  await test('the table says what fits, and only cards that fit can be played', async () => {
    const { page, ctx } = await open(scene(4));
    assert.match(await page.textContent('.ww-need'), /Rain.*or.*7/);
    assert.equal(await page.locator('.hand .card.dim').count(), 2);
    await page.click('.hand .card[data-id="D4a"]', { force: true, position: { x: 10, y: 20 } });
    assert.deepEqual(await sent(page), []);
    await page.click('.hand .card[data-id="R2a"]', { position: { x: 10, y: 20 } });
    assert.deepEqual(await sent(page), [{ type: 'play', card: 'R2a' }]);
    await ctx.close();
  });

  await test('a Detour asks for a player, a Forecast for a colour or a number, a Cloudburst for both; Back sends nothing', async () => {
    const { page, ctx } = await open(scene(8));
    const tap = (id) => page.click(`.hand .card[data-id="${id}"]`, { position: { x: 10, y: 20 } });
    await tap('Rdetoura');
    assert.equal(await page.locator('.ww-who').count(), 7);
    await page.click('.ww-ask .btn.ghost');
    assert.equal(await page.locator('.ww-ask').count(), 0);
    await tap('Rdetoura'); await page.click('.ww-who[data-i="3"]');
    await tap('Kforecast1'); await page.click('[data-ww="number"][data-n="6"]');
    await tap('Kburst1'); await page.click('.ww-who[data-i="2"]'); assert.equal((await sent(page)).length, 2, 'the colour is still missing');
    await page.click('[data-ww="colour"][data-c="B"]');
    await tap('Kstorm1');
    assert.deepEqual(await sent(page), [{ type: 'play', card: 'Rdetoura', target: 3 }, { type: 'play', card: 'Kforecast1', number: 6 }, { type: 'play', card: 'Kburst1', target: 2, colour: 'B' }, { type: 'play', card: 'Kstorm1' }]);
    await ctx.close();
  });

  await test('with two players nobody is asked for the only other one', async () => {
    const { page, ctx } = await open(scene(2));
    await page.click('.hand .card[data-id="Dtradea"]', { position: { x: 10, y: 20 } });
    assert.deepEqual(await sent(page), [{ type: 'play', card: 'Dtradea', target: 1 }]);
    await ctx.close();
  });

  for (const size of SIZES) await test(`${size.join('x')}: every sheet fits on the screen with 8 players and 20 cards, and a Parcel gives two cards at most`, async () => {
    const { page, ctx } = await open(scene(8, (v) => {
      v.hand[3].ok = true;
      for (let i = 0; i < 10; i++) v.hand.push(card(`B${1 + (i % 9)}x${i}`, 'B', 'n', 1 + (i % 9), false));
    }), size);
    for (const id of ['Bparcela', 'Kburst1', 'Kforecast1']) {
      await page.click(`.hand .card[data-id="${id}"]`, { position: { x: 8, y: 16 } });
      await page.waitForTimeout(350);
      await shot(page, `${id}-${size[0]}`);
      const box = await page.evaluate(() => { const s = document.querySelector('.ww-ask'), r = s.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom, wide: s.scrollWidth - s.clientWidth, W: innerWidth, H: innerHeight }; });
      assert.ok(box.l >= -.5 && box.r <= box.W + .5 && box.t >= -.5 && box.b <= box.H + .5 && box.wide <= 1, `${id}: ${JSON.stringify(box)}`);
      if (id === 'Bparcela') {
        assert.equal(await page.isDisabled('[data-ww="go"]'), true);
        for (const g of ['S7a', 'R2a', 'D4a']) await page.click(`.ww-give [data-id="${g}"]`, { position: { x: 8, y: 14 } });
        await page.click('.ww-who[data-i="5"]'); await page.click('[data-ww="go"]');
        assert.deepEqual(await sent(page), [{ type: 'play', card: 'Bparcela', target: 5, give: ['R2a', 'D4a'] }]);
      } else await page.click('.ww-ask .btn.ghost');
    }
    await ctx.close();
  });

  await test('a card aimed at you: open the Umbrella or let it happen', async () => {
    for (const what of ['umbrella', 'accept']) {
      const { page, ctx } = await open(scene(4, (v) => { v.phase = 'react'; v.canDraw = false; v.aim = { by: 2, target: v.me, card: { id: 'x', c: 'D', k: 'trade', v: null } }; v.hand.forEach((c) => { c.ok = false; }); }));
      assert.match(await page.textContent('.ww-react h2'), /Charlotte plays Trade Winds at you/);
      if (what === 'umbrella') await shot(page, 'react');
      await page.click(`[data-ww="${what}"]`);
      assert.deepEqual(await sent(page), [{ type: what }]);
      await ctx.close();
    }
  });

  for (const size of SIZES) await test(`${size.join('x')}: the weather is held up and explained, and the table does not move under it`, async () => {
    const { page, ctx, errors } = await open(scene(8), size);
    const at = () => page.evaluate(() => ['.pt', '.wz-status', '.hand'].map((q) => Math.round(document.querySelector(q).getBoundingClientRect().top)));
    const before = await at();
    const m = scene(8, (v) => { v.event = { seq: 50, type: 'play', by: 2, card: { id: 'Kstorm3', c: 'K', k: 'storm', v: null }, weather: { id: 'fog', who: [], counts: {} } }; v.top = v.event.card; v.lasting = { id: 'fog', left: 8 }; v.myTurn = false; v.turn = 3; v.canDraw = false; v.players.forEach((p, i) => { if (i !== v.me) p.cards = null; }); });
    await page.evaluate((x) => window.__push(x), m[1]);
    await page.waitForSelector('.gf-spot .ww-sky');
    await page.waitForTimeout(500);
    await shot(page, `fog-${size[0]}`);
    assert.match(await page.textContent('.gf-spot'), /Fog.*nobody sees/s);
    assert.match(await page.textContent('.ww-event'), /Charlotte turned over the weather/);
    assert.equal(await page.locator('.pseat:not(.me) .plate span', { hasText: '? cards' }).count(), 7);
    assert.match(await page.textContent('.ww-lasting'), /Fog/);
    assert.deepEqual(await at(), before);
    assert.deepEqual(errors, []);
    await ctx.close();
  });

  await test('the first row of a hand of 20 can be reached without scrolling on phones', async () => {
    for (const size of [[393, 659], [844, 390]]) {
      const { page, ctx } = await open(scene(8, (v) => { for (let i = 0; i < 10; i++) v.hand.push(card(`B${1 + (i % 9)}x${i}`, 'B', 'n', 1 + (i % 9), false)); }), size);
      const b = await page.evaluate(() => document.querySelector('.hand .card').getBoundingClientRect().bottom);
      assert.ok(b <= size[1], `${size}: the first card ends at ${b}`);
      await ctx.close();
    }
  });

  await test('the round summary lists the lowest total first and has a Ready button', async () => {
    const { page, ctx } = await open(scene(8, (v, m) => {
      v.phase = 'roundEnd'; v.myTurn = false; v.canDraw = false; v.players.forEach((p, i) => { p.score = [30, 12, 44, 8, 61, 25, 17, 90][i]; });
      v.roundResult = { round: 1, winner: 3, gains: [30, 12, 44, 0, 41, 25, 17, 20], hands: [] };
      m[1].gate = { total: 8, ready: 3, seated: true, youReady: false, waiting: ['Bo'] };
    }), [320, 568]);
    await page.waitForSelector('.ww-final');
    await page.waitForTimeout(300);
    await shot(page, 'round');
    const rows = await page.locator('.ww-final li:not(.head)').allTextContents();
    assert.equal(rows.length, 8); assert.match(rows[0], /Dmitri.*out first.*8/s); assert.match(rows[7], /Hugo/);
    await ctx.close();
  });

  await browser.close(); server.close();
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
