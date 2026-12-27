'use strict';
/** Pick for us, changing the game, tonight's score, the winner on show, and the shop's tabletops, filters and saving goal. npm run test:ui */
const assert = require('node:assert/strict');
const { serve, scriptedPage, loadPlaywright, welcome, sessionOk } = require('./harness');
const games = require('../../games');
const shop = require('../../lib/shop');
const { chromium } = loadPlaywright();
let passed = 0, failed = 0;
async function test(name, fn) { try { await fn(); passed++; console.log('  ok  ' + name); } catch (e) { failed++; console.error('FAIL  ' + name + '\n' + (e.stack || e)); } }
const wide = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const SIZES = [{ width: 320, height: 640 }, { width: 390, height: 844 }, { width: 1280, height: 800 }];

const st = { coins: 150, owned: ['top-birch'], wear: { top: null } };
const list = (l) => l.map((i) => ({ ...i, owned: st.owned.includes(i.id) }));
const view = () => ({ ok: true, coins: st.coins, equipped: null, wear: st.wear, earnedToday: 0, dailyCap: 100, hats: list(shop.HATS), colours: list(shop.COLOURS), backs: list(shop.BACKS), outfits: [], dice: [], pawns: [], cheers: [], tops: list(shop.TOPS), sets: [], rules: { game: 10, win: 10, firstWinBonus: 10 } });
const room = (over = {}) => ({ t: 'state', view: null, room: { code: 'ABCDEF', gameId: 'ludo', hostId: 'me', status: 'lobby', options: {}, visibility: 'public', seats: 4, min: 2, max: 4, seatLabels: null, spectators: [], votes: [], outcome: null,
  members: [['me', 'Aarav', '🧙'], ['p1', 'Bo', '🦊'], ['p2', 'Extraordinarily Long Player Name', '🧝']].map(([id, name, avatar]) => ({ id, name, avatar, bot: false, connected: true })), ...over } });

(async () => {
  const { server, url } = await serve({ 'GET /api/auth/session': () => sessionOk({ welcome: false }), 'GET /api/me/shop': view,
    'POST /api/me/shop/equip': ({ body }) => { const { kind, id } = JSON.parse(body); st.wear = { ...st.wear, [kind]: id || null }; return { ok: true, kind, id }; } });
  const browser = await chromium.launch();
  const open = async (viewport, messages, hash = '') => {
    const { page, ctx } = await scriptedPage(browser, { viewport, messages: [welcome({ id: 'me', name: 'Aarav', games: games.list(), avatar: '🧙', avatars: ['🧙', '🧝', '🦊'] }), ...messages] });
    await page.goto(url + '/' + hash);
    return { page, ctx };
  };
  await test('Pick for us offers a game that seats the group, offers another one, and opens a table for it', async () => {
    const { page, ctx } = await open(SIZES[1], []);
    await page.click('.pegs [data-seats="6"]');
    const seen = new Set();
    await page.click('[data-act="pickForUs"]');
    for (let i = 0; i < 6; i++) {
      const id = await page.getAttribute('[data-modal-act="pickPlay"]', 'data-game'), g = games.get(id);
      assert.ok(g.seats.min <= 6 && g.seats.max >= 6, id + ' seats six');
      assert.ok(!seen.has(id) || i > 1 || seen.size > 1, 'not the same game twice in a row');
      seen.add(id);
      if (i < 5) await page.click('[data-modal-act="pickAgain"]');
    }
    assert.ok(seen.size > 1);
    const id = await page.getAttribute('[data-modal-act="pickPlay"]', 'data-game');
    await page.click('[data-modal-act="pickPlay"]');
    assert.ok((await page.evaluate(() => window.__sent)).some((m) => m.t === 'create' && m.gameId === id));
    await ctx.close();
  });
  for (const size of SIZES) await test(`the host changes the game from the lobby (${size.width} px): games too small are off, the pick is sent`, async () => {
    const { page, ctx } = await open(size, [room()]);
    await page.click('[data-act="changeGame"]');
    assert.equal(await page.locator('.chg[data-game="ludo"]').count(), 0, 'not the game already chosen');
    assert.equal(await page.isDisabled('.chg[data-game="chess"]'), true, 'chess cannot seat three');
    assert.ok(await wide(page) <= 0, 'no sideways scroll');
    assert.match(await page.textContent('.chg[data-game="chess"]'), /Seats 2 at most/, 'and says why');
    await page.click('.chg[data-game="wizard"]');
    assert.deepEqual((await page.evaluate(() => window.__sent)).filter((m) => m.t === 'changeGame'), [{ t: 'changeGame', gameId: 'wizard' }]);
    await ctx.close();
  });
  await test('somebody who is not the host cannot change the game', async () => {
    const { page, ctx } = await open(SIZES[1], [room({ hostId: 'p1' })]);
    await page.waitForSelector('.lobby');
    assert.equal(await page.locator('[data-act="changeGame"]').count(), 0);
    await ctx.close();
  });
  for (const size of SIZES) await test(`tonight's score is in the lobby once a game has been played, best first (${size.width} px)`, async () => {
    const { page, ctx } = await open(size, [room({ score: { games: 3, wins: { me: 1, p1: 2, p2: 0 } } })]);
    await page.waitForSelector('.tonight');
    assert.deepEqual(await page.$$eval('.tonight li', (l) => l.map((e) => e.querySelector('b').textContent + ' ' + e.querySelector('span:last-child').textContent)), ['Bo 2 wins', 'Aarav 1 win', 'Extraordinarily Long Player Name 0 wins']);
    assert.ok(await wide(page) <= 0, 'no sideways scroll');
    await ctx.close();
  });
  await test('the shop: filters, a saving goal that is remembered, and a tabletop that changes the table', async () => {
    const { page, ctx } = await open(SIZES[1], [], '#wardrobe');
    await page.waitForSelector('.wd-hats li');
    const goalKey = '.wd-hat [data-act="shopSave"][data-item="crown"]';
    await page.click(goalKey);
    assert.match(await page.textContent('.wd-goal'), /Saving for Gold crown.*150 of 400 coins, 250 to go/);
    assert.equal(await page.evaluate(() => document.activeElement.dataset.item), 'crown', 'focus stays on the key');
    await page.reload(); await page.waitForSelector('.wd-goal');
    await page.click('[data-act="shopView"][data-kind="mine"]');
    assert.deepEqual(await page.$$eval('.wd-hats li b', (l) => l.map((e) => e.textContent)), ['Pale birch']);
    await page.click('[data-act="shopView"][data-kind="can"]');
    assert.ok((await page.$$eval('.wd-hats [data-act="shopBuy"]', (l) => l.map((e) => e.disabled))).every((d) => d === false));
    await page.click('[data-act="shopView"][data-kind="mine"]');
    await page.click('[data-act="shopWear"][data-item="top-birch"]');
    await page.waitForFunction(() => document.documentElement.getAttribute('data-top') === 'birch');
    assert.match(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--top-art')), /top-birch/);
    await page.click('[data-act="shopWear"][data-kind="top"][data-item=""]');
    await page.waitForFunction(() => !document.documentElement.hasAttribute('data-top'));
    assert.ok(await wide(page) <= 0, 'no sideways scroll');
    await ctx.close();
  });
  await browser.close(); server.close();
  console.log(`table extras: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
