'use strict';
// Bingo's table in a real browser: your card and the call come before the others, all on one screen at every size; two cards; the list of
// called numbers; the pattern picture; and how near everybody is.
const assert = require('node:assert/strict');
const { serve, scriptedPage, loadPlaywright, welcome, sessionOk } = require('./harness');
const games = require('../../games');
const E = require('../../games/bingo/engine');
const { chromium } = loadPlaywright();

let passed = 0; let failed = 0;
async function test(name, fn) { try { await fn(); passed++; console.log('  ok  ' + name); } catch (e) { failed++; console.error('FAIL  ' + name + '\n' + e.stack); } }
const NAMES = ['Aarav', 'Christopher W', 'Annabel-Rose', 'Maximiliana', 'Wilhelmina G', 'Montgomery', 'Guinevere MW', 'Alexandrina'];
function seeded(a) { return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

(async () => {
  const { server, url } = await serve({ 'GET /api/auth/session': () => sessionOk() });
  const browser = await chromium.launch();
  async function table({ seats = 8, options = {}, viewport = { width: 360, height: 640 }, calls = 12 } = {}) {
    const players = Array.from({ length: seats }, (_, i) => ({ id: i ? 'p' + i : 'me', name: NAMES[i] }));
    const g = E.createGame(players, options, seeded(4));
    for (let k = 0; k < calls; k++) E.applyAction(g, null, { type: 'call' });
    const room = { code: 'ABCDEF', gameId: 'bingo', hostId: 'me', status: 'playing', options: g.options, visibility: 'private', seats, min: 2, max: 8, seatLabels: null, deadline: null, now: Date.now(), spectators: [],
      members: players.map((p) => ({ id: p.id, name: p.name, avatar: '🧙', connected: true, ping: null, username: null })) };
    const state = () => ({ t: 'state', room: { ...room, now: Date.now() }, view: E.viewFor(g, 'me') });
    const { page, ctx } = await scriptedPage(browser, { viewport, messages: [welcome({ id: 'me', name: 'Aarav', games: games.list() }), state()] });
    await page.goto(url + '/');
    await page.waitForSelector('.bg-card', { timeout: 8000 });
    return { g, page, push: () => page.evaluate((m) => window.__push(m), state()), close: () => ctx.close() };
  }

  await test('the call, your cards, the Bingo button and the others are on one screen at every size, and yours come first', async () => {
    for (const [width, height] of [[360, 640], [393, 659], [768, 1024], [1280, 720], [1440, 900]]) for (const options of [{}, { cards: '2', board: true, pattern: 'cross' }]) for (const seats of [2, 8]) {
      const t = await table({ viewport: { width, height }, options, seats });
      const at = `${width}x${height}, ${seats} players, ${options.cards || 1} card`;
      const box = (sel) => t.page.locator(sel).first().boundingBox();
      for (const sel of ['.bg-call', '.bg-ask', '.bg-shout', '.bg-seats', ...(options.board ? ['.bg-board'] : [])]) { const b = await box(sel); assert.ok(b.y >= 0 && b.y + b.height <= height + 0.5 && b.x >= 0 && b.x + b.width <= width + 0.5, `${at}: ${sel} ${JSON.stringify(b)}`); }
      const card = await box('.bg-ask'), others = await box('.bg-seats');
      assert.ok(width >= 900 ? others.x >= card.x + card.width : others.y >= card.y + card.height, `${at}: the others come after your card`);
      const sq = await box('[data-bg="mark"]');
      assert.ok(sq.width >= (width < 500 && options.cards ? 28 : 44) && sq.height >= (options.cards ? 32 : 44), `${at}: a square is ${sq.width}x${sq.height}`);
      assert.equal(await t.page.evaluate(() => [...document.querySelectorAll('.bg-away')].every((e) => e.scrollWidth <= e.clientWidth + 1)), true, `${at}: every count can be read`);
      await t.close();
    }
  });

  await test('two cards: a number can be tapped on either, and is sent once for both', async () => {
    const t = await table({ options: { cards: '2' } });
    assert.equal(await t.page.locator('.bg-card').count(), 2);
    const n = t.g.second[0][3];
    await t.page.locator(`.bg-one >> nth=1`).locator(`[data-n="${n}"]`).click();
    const acts = await t.page.evaluate(() => window.__sent.filter((m) => m.t === 'act'));
    assert.deepEqual(acts.map((a) => a.action), [{ type: 'mark', n }]);
    await t.close();
  });

  await test('the list of called numbers marks what has been called and the last one', async () => {
    const t = await table({ options: { board: true } });
    assert.equal(await t.page.locator('.bg-n').count(), 75);
    assert.deepEqual((await t.page.locator('.bg-n.on').allInnerTexts()).map(Number), t.g.called.slice().sort((a, b) => a - b));
    assert.equal(await t.page.locator('.bg-n.last').innerText(), String(t.g.called.at(-1)));
    await t.close();
  });

  await test('the pattern is named and its squares are ringed on your card; everybody\'s distance is in words', async () => {
    const t = await table({ options: { pattern: 'corners' } });
    assert.match(await t.page.innerText('.bg-goal'), /Four corners/);
    assert.equal(await t.page.locator('.bg-sq.goal').count(), 4);
    for (const k of [0, 4, 20]) { t.g.called.push(t.g.cards[1][k]); t.g.marks[1].add(t.g.cards[1][k]); }
    await t.push();
    assert.match(await t.page.innerText('.bg-p.hot'), /Chris[\s\S]*needs 1/);
    await t.close();
  });

  await test('a call is said in large letters beside the ball, and nothing moves for it', async () => {
    const t = await table();
    const before = await t.page.locator('.bg-ask').boundingBox();
    E.applyAction(t.g, null, { type: 'call' });
    await t.push();
    const n = t.g.called.at(-1);
    assert.equal(await t.page.innerText('.bg-say'), `${E.letterOf(n)} ${n}`);
    assert.equal(await t.page.locator('.bg-ring').count(), 1);
    assert.deepEqual(await t.page.locator('.bg-ask').boundingBox(), before);
    await t.close();
  });

  await browser.close(); server.close();
  console.log(`\nbingo table UI: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
