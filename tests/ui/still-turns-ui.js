'use strict';
// On a phone the board or the hand stays in its place from turn to turn: whatever comes and goes (the controls of my turn, the cards
// just played, a longer status line, the pieces taken) has its room kept. Real games are played and the place is measured each time.
const assert = require('node:assert/strict');
const { serve, scriptedPage, loadPlaywright, welcome, sessionOk } = require('./harness');
const games = require('../../games');
const { chromium } = loadPlaywright();

let passed = 0; let failed = 0;
async function test(name, fn) { try { await fn(); passed++; console.log('  ok  ' + name); } catch (e) { failed++; console.error('FAIL  ' + name + '\n' + e.stack); } }
const seeded = (a) => () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

// what must stay, how many play, and which screens count (`when` is looked for on the page)
const CASES = [
  ['penaltyrows', 4, '.pr-rows', '.pr-hand', 24],
  ['chess', 2, '.ch-board', '.ch-board', 50],
  ['gofish', 3, '.hand', '.hand', 40],
  ['poker', 4, '.pk-hand', '.pk-actions, .pk-wait', 14],
  ['ludo', 4, '.ludo-board', '.ludo-board', 30],
  ['colorclash', 4, '.hand', '.hand', 30],
  ['wildweather', 4, '.hand', '.hand', 30],
  ['mindicoat', 4, '.hand', '.hand', 24],
];

(async () => {
  const { server, url } = await serve({ 'GET /api/auth/session': () => sessionOk() });
  const browser = await chromium.launch();
  await Promise.all(CASES.map(([id, n, sel, when, steps]) => test(`${id}: ${sel} stays in its place over ${steps} moves`, async () => {
    const def = games.get(id), rng = seeded(7);
    const people = ['Aarav', 'Bo', 'Cy', 'Di'].slice(0, n).map((name, i) => ({ id: i ? 'p' + i : 'me', name }));
    const g = def.create(people, Object.fromEntries((def.options || []).filter((o) => o.default !== undefined).map((o) => [o.key, o.default])), rng);
    const room = { code: 'ABCDEF', gameId: id, hostId: 'me', status: 'playing', options: {}, visibility: 'public', seats: n, min: 2, max: 8, seatLabels: null, deadline: null, now: Date.now(), spectators: [],
      members: people.map((p) => ({ ...p, bot: false, avatar: '🧙', connected: true })) };
    const view = () => JSON.parse(JSON.stringify(g.view('me')));
    const { page, ctx } = await scriptedPage(browser, { viewport: { width: 393, height: 659 }, messages: [welcome({ id: 'me', games: games.list() }), { t: 'state', room, view: view() }] });
    await page.goto(url + '/');
    await page.waitForSelector(sel, { timeout: 9000 });
    const places = new Set(); let seen = 0;
    for (let k = 0; k < steps && !g.isOver(); k++) {
      const who = [].concat(g.awaiting() || [])[0];
      const a = who && g.botAction(who);
      if (!a || !g.act(who, a).ok) break;
      await page.evaluate((m) => window.__push(m), { t: 'state', room, view: view() });
      await page.waitForTimeout(120);
      const top = await page.evaluate(([s, w]) => { const e = document.querySelector('#app ' + s); return e && document.querySelector(w) ? Math.round(e.getBoundingClientRect().top + document.getElementById('app').scrollTop) : null; }, [sel, when]);
      if (top !== null) { places.add(top); seen++; }
    }
    assert.ok(seen >= 6, `only ${seen} screens were measured`);
    assert.ok(Math.max(...places) - Math.min(...places) <= 2, `it moved between ${[...places].join(', ')}`);
    await ctx.close();
  })));
  await browser.close(); server.close();
  console.log(`\nstill turns ui: ${passed} passed, ${failed} failed`);
  if (failed) process.exitCode = 1;
})();
