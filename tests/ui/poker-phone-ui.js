'use strict';
// Poker on a phone: nothing lies on a card or on a bet, with two players or eight, in play and when the hands are shown.
const assert = require('node:assert/strict');
const { serve, scriptedPage, loadPlaywright, tableMessages, sessionOk } = require('./harness');
const engine = require('../../games/poker/engine');
const { chromium } = loadPlaywright();
const NAMES = ['Aarav', 'Bo', 'Charlotte', 'Dmitri', 'Ed', 'Fiona', 'Gus', 'Hana'];
const card = (rank, suit, k) => ({ id: `c${k}`, rank, suit });
/** A real hand played to the end by the game itself: everybody calls, so most hands are shown. */
function handEnd(n) {
  for (let seed = 1; seed < 400; seed++) {
    let a = seed; const rng = () => { a = (a * 16807) % 2147483647; return a / 2147483647; };
    const g = engine.createGame(NAMES.slice(0, n).map((name, i) => ({ id: i ? 'p' + i : 'me', name })), {}, rng);
    for (let k = 0; k < 80 && g.phase !== 'handEnd'; k++) {
      const id = [].concat(engine.awaiting(g))[0], v = engine.viewFor(g, id);
      if (!engine.applyAction(g, id, { type: v.canCheck ? 'check' : 'call' }).ok) break;
    }
    const v = JSON.parse(JSON.stringify(engine.viewFor(g, 'me')));
    if (v.phase === 'handEnd' && v.players.filter((p) => p.cards).length >= n - 1) return v;
  }
  throw new Error(`no hand of ${n} with the cards shown`);
}

(async () => {
  const srv = await serve({ 'GET /api/auth/session': () => sessionOk() });
  const browser = await chromium.launch();
  let failed = 0;
  const one = async (n, shown, viewport) => {
    const messages = tableMessages('poker', NAMES.slice(0, n).map((name) => ({ name }))), v = messages[1].view;
    if (shown) messages[1].view = handEnd(n);
    else {
      v.board = [10, 12, 7, 4, 13].map((r, k) => card(r, v.hand[0].suit, `b${k}`)); v.street = 'river'; v.pot = 2660;
      v.players.forEach((p) => { p.chips = 1240; p.bet = 1240; p.last = 'Raise to 1,240'; });
    }
    const { page, ctx } = await scriptedPage(browser, { viewport, messages });
    const label = `${n} players${shown ? ', hands shown' : ''}, ${viewport.width}x${viewport.height}`;
    try {
      await page.goto(srv.url + '/');
      await page.waitForSelector('.pk-board .pkc:not(.slot)', { timeout: 8000 });
      await page.waitForFunction(() => !document.getAnimations().some((a) => a.animationName === 'pk-deal' && a.playState !== 'finished'), null, { timeout: 8000 });
      const seen = await page.evaluate(() => {
        const visible = (e) => { const r = e.getBoundingClientRect(), c = getComputedStyle(e); return r.width > 2 && r.height > 2 && c.visibility !== 'hidden' && c.clipPath === 'none'; };
        const all = (s) => [...document.querySelectorAll(s)].filter(visible);
        const cards = all('.pk-board .pkc, .pk-show .pkc'), bets = all('.pk-bet, .pk-short'), hits = [];
        const others = all('.pk-bet, .pk-act, .pk-won, .pk-pot, .pseat .plate, .pseat .bdg, .pseat .av');
        for (const a of [...cards, ...bets]) for (const b of others) {
          if (a === b || a.contains(b) || b.contains(a)) continue;
          const p = a.getBoundingClientRect(), q = b.getBoundingClientRect();
          const w = Math.min(p.right, q.right) - Math.max(p.left, q.left), h = Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top);
          if (w > 3 && h > 3) hits.push(`${a.className} "${a.textContent.trim()}" under ${b.className} "${b.textContent.trim()}" by ${Math.round(w)}x${Math.round(h)}`);
        }
        return { hits, bets: bets.map((b) => b.textContent), cut: all('.pk-short').filter((b) => b.querySelector('.pk-coin').getBoundingClientRect().left < b.closest('.pt').getBoundingClientRect().left).length };
      });
      assert.deepEqual(seen.hits, [], label);
      if (!shown) { assert.equal(seen.bets.length, n, `${label}: every bet is written once`); assert.ok(seen.bets.every((t) => t.includes('1,240')), label); }
      assert.equal(seen.cut, 0, label);
    } catch (e) { failed++; console.error(`FAIL  ${label}\n${e.stack || e}`); }
    await ctx.close();
  };
  try {
    const jobs = [];
    for (const n of [2, 3, 4, 5, 6, 7, 8]) for (const shown of [false, true]) for (const viewport of [{ width: 393, height: 659 }, { width: 360, height: 780 }, { width: 320, height: 800 }]) jobs.push([n, shown, viewport]);
    await Promise.all([0, 1, 2, 3].map(async () => { while (jobs.length) await one(...jobs.shift()); }));
    if (!failed) console.log('  ok  Poker on a phone: every card, bet and name has its own place');
  } finally { await browser.close(); srv.server.close(); }
  process.exit(failed ? 1 : 0);
})();
