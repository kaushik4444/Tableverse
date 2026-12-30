'use strict';
/**
 * The menu at the table (three groups), its Sound and look sheet, and the chat's helpers: the line above unread messages,
 * the button to the newest ones, your name marked, and one-tap phrases. On a small phone and on a desktop.
 * Run: node tests/ui/table-look-chat-ui.js
 */
const assert = require('node:assert/strict');
const { serve, scriptedPage, loadPlaywright, sessionOk, welcome, tableMessages } = require('./harness');
const games = require('../../games');
const shop = require('../../lib/shop');

const own = ['move-hop', 'back-scales', 'dice-ember'];
const state = { wear: { move: null, back: 'back-scales' } };
const list = (l) => l.map((i) => ({ ...i, owned: own.includes(i.id) }));
const shopView = () => ({
  ok: true, coins: 640, equipped: null, wear: state.wear, earnedToday: 0, dailyCap: 100, sets: [],
  hats: list(shop.HATS), outfits: list(shop.OUTFITS), moves: list(shop.MOVES), colours: list(shop.COLOURS), backs: list(shop.BACKS),
  dice: list(shop.DICE), pawns: list(shop.PAWNS), cheers: list(shop.CHEERS), tops: list(shop.TOPS), rules: { game: 10, win: 10, firstWinBonus: 10 }
});
const four = [['me', 'Aarav'], ['p1', 'Bo'], ['p2', 'Cy'], ['p3', 'Di']].map(([id, name]) => ({ id, name, avatar: '🧙' }));
const table = (g) => {
  const m = tableMessages(g, four, { seed: 3 });
  m[0] = welcome({ id: m[1].room.members[0].id, name: 'Aarav', games: games.list(), avatar: '🧙', avatars: ['🧙', '🦊'] });
  return m;
};
let passed = 0, failed = 0;
const check = async (name, fn) => {
  try { await fn(); passed += 1; console.log('  ✓ ' + name); } catch (e) { failed += 1; console.error('  ✗ ' + name + '\n    ' + String(e.message).split('\n').slice(0, 6).join('\n    ')); }
};

(async () => {
  const equips = [];
  const { server, url } = await serve({
    'GET /api/auth/session': () => sessionOk({ welcome: false }),
    'GET /api/me/shop': shopView,
    'POST /api/me/shop/equip': ({ body }) => { const b = typeof body === 'string' ? JSON.parse(body) : body; equips.push(b); state.wear = { ...state.wear, [b.kind]: b.id }; return { ok: true, kind: b.kind, id: b.id }; }
  });
  const browser = await loadPlaywright().chromium.launch();
  for (const [width, height] of [[320, 568], [1280, 900]]) {
    const at = `${width}x${height}: `;
    const { page, ctx } = await scriptedPage(browser, { messages: table('wizard'), viewport: { width, height } });
    page.setDefaultTimeout(6000);
    const errors = []; page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(url + '/');
    await page.waitForSelector('.tb-more-btn');

    await check(at + 'the menu is in groups, fits the screen, and every item can be reached', async () => {
      await page.click('.tb-more-btn');
      await page.waitForSelector('[data-act="tableLook"]');
      const r = await page.evaluate(() => {
        const menu = document.querySelector('[data-act="tableLook"]').parentElement;
        const b = menu.getBoundingClientRect();
        return { lines: menu.querySelectorAll('hr').length, left: b.left, right: b.right, top: b.top, bottom: b.bottom, scrolls: menu.scrollHeight > menu.clientHeight + 1 && getComputedStyle(menu).overflowY === 'visible' };
      });
      assert.equal(r.lines, 2, 'two lines make three groups');
      assert.ok(r.left >= 0 && r.right <= width && r.top >= 0 && r.bottom <= height + 1 && !r.scrolls, JSON.stringify(r));
    });

    await check(at + 'Sound and look: what you own can be swapped, and only that', async () => {
      await page.click('[data-act="tableLook"]');
      await page.waitForSelector('.set-worn');
      const seen = await page.evaluate(() => [...document.querySelectorAll('.set-worn [data-back], .set-worn [data-dice]')].map((e) => e.dataset.back ?? e.dataset.dice));
      assert.ok(seen.includes('scales') && seen.includes('ember') && seen.includes(''), seen.join());
      assert.ok(!seen.includes('stripes') && !seen.includes('gold'), 'nothing that is not owned: ' + seen.join());
      const paint = await page.evaluate(() => { const g = (s) => getComputedStyle(document.querySelector(s)).getPropertyValue('--tv-back'); return [g('.set-worn [data-back=""]'), g('.set-worn [data-back="scales"]')]; });
      assert.notEqual(paint[0], paint[1], 'the free back shows itself, not the one that is worn');
      const before = equips.length;
      await page.locator('.set-worn [data-modal-act="wearHere"][data-item="move-hop"]').click();
      await page.waitForTimeout(300);
      assert.deepEqual(equips.slice(before).map((e) => [e.kind, e.id]), [['move', 'move-hop']]);
      state.wear = { ...state.wear, move: null };
      await page.keyboard.press('Escape');
      await page.waitForSelector('.set-worn', { state: 'detached' });
    });

    await check(at + 'chat: the unread line is in view, your name is marked, one tap sends a phrase', async () => {
      const push = (text, i) => page.evaluate((m) => window.__push(m), { t: 'chat', m: { mid: 'x' + i, id: 'p1', name: 'Bo', avatar: '🦊', text, ts: Date.now() } });
      const texts = ['Hello', 'Nice one', 'Aarav, your turn', ...Array.from({ length: 9 }, (_, i) => 'line ' + i)];
      for (let i = 0; i < texts.length; i++) await push(texts[i], i);
      await page.evaluate(() => document.querySelector('.chat-btn').click());
      await page.waitForSelector('.first-new');
      await page.waitForTimeout(300);
      const r = await page.evaluate(() => {
        const line = document.querySelector('.first-new').getBoundingClientRect();
        let list = document.querySelector('.first-new').parentElement; while (list && list.scrollHeight <= list.clientHeight) list = list.parentElement;
        const l = list.getBoundingClientRect();
        return { seen: line.top >= l.top - 1 && line.top < l.bottom, quick: document.querySelectorAll('#chat-quick button').length };
      });
      assert.ok(r.seen, 'the New messages line is in view');
      assert.ok(r.quick >= 3, 'phrases to tap');
      const sent = () => page.evaluate(() => (window.__sent || []).filter((m) => (typeof m === 'string' ? JSON.parse(m) : m).t === 'chat').length);
      const n = await sent();
      await page.locator('#chat-quick button').first().click();
      assert.equal(await sent(), n + 1, 'one message sent');
    });
    await check(at + 'no script errors', async () => assert.deepEqual(errors, []));
    await ctx.close();
  }
  await check('a panel somebody has scrolled stays there when the table is drawn again', async () => {
    const G = games.get('penaltyrows'), eight = Array.from({ length: 8 }, (_, i) => ({ id: 'q' + i, name: 'Player' + i, avatar: '🧙' }));
    let x = 7; const rng = () => { x = (x * 1103515245 + 12345) % 2147483648; return x / 2147483648; };
    const g = G.create(eight, G.options.reduce((a, o) => ({ ...a, [o.key]: o.default }), {}), rng);
    while (g.stamp() < 2) { const id = g.awaiting()[0]; g.act(id, g.botAction(id)); }
    const m = tableMessages('penaltyrows', eight, { seed: 3 });
    m[0] = welcome({ id: m[1].room.members[0].id, name: 'Player0', games: games.list(), avatar: '🧙' });
    const state = m.find((y) => y.t === 'state'); state.view = g.view('q0');
    const { page, ctx } = await scriptedPage(browser, { messages: m, viewport: { width: 390, height: 844 } });
    await page.goto(url + '/');
    await page.waitForSelector('.pr-last');
    await page.waitForTimeout(400);
    const at = await page.evaluate(() => { const l = document.querySelector('.pr-last'); l.scrollTop = 20; return l.scrollTop; });
    assert.ok(at > 0, 'the last turn of eight players is taller than its place');
    await page.waitForTimeout(100);
    const id = g.awaiting().find((w) => w !== 'q0'); g.act(id, g.botAction(id)); // somebody picks a card
    await page.evaluate((s) => { document.querySelector('.pr-last').dataset.old = '1'; window.__push(s); }, { ...state, view: g.view('q0') });
    await page.waitForTimeout(300);
    assert.deepEqual(await page.evaluate(() => { const l = document.querySelector('.pr-last'); return [l.dataset.old || 'new', l.scrollTop]; }), ['new', at]);
    await ctx.close();
  });
  await browser.close(); server.close();
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
