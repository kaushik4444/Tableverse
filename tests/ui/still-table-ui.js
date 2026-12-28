'use strict';
// On a touch screen a table scrolls inside the app and the page stays still, so Safari's bars do not fold away in the middle of a
// game and change the height of everything. A crowded hand lies in rows, with at least 60% of every card showing.
const assert = require('node:assert/strict');
const { serve, scriptedPage, loadPlaywright, welcome, sessionOk } = require('./harness');
const games = require('../../games');
const { chromium } = loadPlaywright();

let passed = 0; let failed = 0;
async function test(name, fn) { try { await fn(); passed++; console.log('  ok  ' + name); } catch (e) { failed++; console.error('FAIL  ' + name + '\n' + e.stack); } }

const NAMES = ['Aarav', 'Bo', 'Cy', 'Di'];
function table(id, n, change = () => {}) {
  const def = games.get(id);
  const people = NAMES.slice(0, n).map((name, i) => ({ id: i ? 'p' + i : 'me', name }));
  const g = def.create(people, Object.fromEntries((def.options || []).filter((o) => o.default !== undefined).map((o) => [o.key, o.default])), () => 0.37);
  const view = JSON.parse(JSON.stringify(g.view('me')));
  change(view);
  const room = { code: 'ABCDEF', gameId: id, hostId: 'me', status: 'playing', options: {}, visibility: 'public', seats: n, min: 2, max: 8, seatLabels: null, deadline: null, now: Date.now(), spectators: [],
    members: people.map((p) => ({ ...p, bot: false, avatar: '🧙', connected: true })) };
  return [welcome({ id: 'me', name: 'Aarav', games: games.list() }), { t: 'state', room, view }];
}
const more = (key, n) => (v) => { const h = v[key]; while (h.length < n) h.push({ ...h[h.length % Math.min(5, h.length)], id: 'x' + h.length }); };
const wizardHand = (v) => { v.hand = Array.from({ length: 20 }, (_, i) => ({ id: 'c' + i, type: 'suit', suit: 'RYGB'[i % 4], rank: (i % 13) + 1 })); };
const mind = (v) => { v.hand = [4, 9, 15, 22, 31, 38, 44, 57, 63, 71, 88, 96]; };

(async () => {
  const { server, url } = await serve({ 'GET /api/auth/session': () => sessionOk() });
  const browser = await chromium.launch();
  const open = async (messages, viewport = { width: 393, height: 659 }) => {
    const { page, ctx } = await scriptedPage(browser, { messages, viewport });
    await page.goto(url + '/');
    await page.waitForSelector('#app .wz', { timeout: 8000 });
    await page.waitForTimeout(300);
    return { page, ctx };
  };

  await test('a table on a phone: the page cannot scroll, the table inside it can, and a new state keeps the place', async () => {
    const messages = table('gofish', 3, more('hand', 24));
    const { page, ctx } = await open(messages, { width: 393, height: 440 });
    const at = () => page.evaluate(() => { const a = document.getElementById('app'); return { page: document.documentElement.scrollHeight - innerHeight, room: a.scrollHeight - a.clientHeight, top: a.scrollTop, y: scrollY, wide: a.scrollWidth - a.clientWidth }; });
    let r = await at();
    assert.ok(r.page <= 0, `the page is ${r.page}px taller than the screen`);
    assert.ok(r.room > 20, 'this table is taller than the screen, so it scrolls inside');
    assert.ok(r.wide <= 0, 'nothing sticks out sideways');
    await page.evaluate(() => { document.getElementById('app').scrollTop = 30; });
    await page.evaluate((m) => window.__push(m), messages[1]);
    await page.waitForTimeout(200);
    r = await at();
    assert.equal(r.top, 30, 'a redraw keeps the place');
    assert.equal(r.y, 0);
    await ctx.close();
  });

  await test('the home page scrolls as a page, also after leaving a table', async () => {
    const { page, ctx } = await open(table('wizard', 3));
    await page.evaluate(() => window.__push({ t: 'left' }));
    await page.waitForFunction(() => document.body.dataset.surface === 'page');
    await page.waitForTimeout(300);
    assert.ok(await page.evaluate(() => document.documentElement.scrollHeight > innerHeight + 50 && getComputedStyle(document.documentElement).overflowY !== 'hidden'));
    await ctx.close();
  });

  for (const [id, n, change, sel] of [['wizard', 3, wizardHand, '.hand-in .card'], ['colorclash', 4, more('hand', 16), '.hand-in .card'], ['wildweather', 4, more('hand', 26), '.hand-in .card'], ['gofish', 3, more('hand', 18), '.hand-in .card'], ['themind', 3, mind, '.tm-hand-in > :not(.hand-br)']]) {
    await test(`${id}: a crowded hand shows at least 60% of every card and is not cut off`, async () => {
      const { page, ctx } = await open(table(id, n, change));
      const boxes = await page.$$eval(sel, (els) => els.map((e) => { const r = e.getBoundingClientRect(); return { l: r.left, r: r.right, t: Math.round(r.top), w: r.width }; }));
      assert.ok(boxes.length >= 12, `${boxes.length} cards`);
      boxes.forEach((b, i) => {
        assert.ok(b.l >= 0 && b.r <= 393, `card ${i} runs from ${b.l} to ${b.r}`);
        const next = boxes[i + 1];
        if (next && next.l > b.l) assert.ok(next.l - b.l >= b.w * 0.58, `card ${i} shows ${Math.round(((next.l - b.l) / b.w) * 100)}%`);
      });
      await ctx.close();
    });
  }

  await test('Color Clash with four: nobody sits on the piles', async () => {
    const { page, ctx } = await open(table('colorclash', 4));
    const hit = await page.evaluate(() => { const piles = [...document.querySelectorAll('.cc-stock .card, .cc-discard .card')].map((e) => e.getBoundingClientRect());
      return [...document.querySelectorAll('.pt-seat .plate')].map((e) => e.getBoundingClientRect()).some((s) => piles.some((p) => s.left < p.right && s.right > p.left && s.top < p.bottom && s.bottom > p.top)); });
    assert.equal(hit, false);
    await ctx.close();
  });

  await browser.close(); server.close();
  console.log(`\nstill table ui: ${passed} passed, ${failed} failed`);
  if (failed) process.exitCode = 1;
})();
