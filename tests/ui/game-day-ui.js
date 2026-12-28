'use strict';
// The game of the day on Home (a member, one who has had the coins, a visitor), its tag in the list, and what the Shop says about new things.
const assert = require('node:assert/strict');
const { serve, scriptedPage, loadPlaywright, sessionOk, welcome } = require('./harness');
const { chromium } = loadPlaywright();
const shop = require('../../lib/shop'), daily = require('../../lib/dailyPuzzle');
const games = require('../../games');

(async () => {
  const now = Date.now(), day = { id: 'carrom', day: '2026-12-28', coins: 20, endsAt: new Date(now + 5.4 * 36e5).toISOString(), done: false };
  const list = games.list().map((g) => ({ ...g, access: 'on', enabled: true }));
  let spot = day;
  const sale = (items) => items.map((i) => ({ ...i, owned: false, ...(shop.isNew(i, now) ? { fresh: true } : {}) })).filter((i) => shop.onSale(i, now));
  const http = {
    'GET /api/auth/session': () => sessionOk(),
    'GET /api/me/daily': () => ({ ok: true, daily: { ...daily.puzzleOf('2026-12-28'), open: false, mine: null, streak: 0, best: 0, friends: [] }, gameDay: spot, season: { id: 'gifts', name: 'Gifts', endsAt: day.endsAt, games: 3, need: 12 } }),
    'GET /api/me/shop': () => ({ ok: true, coins: 150, equipped: null, wear: {}, earnedToday: 0, dailyCap: 100, hats: sale(shop.HATS), outfits: sale(shop.OUTFITS), colours: sale(shop.COLOURS), backs: sale(shop.BACKS), dice: sale(shop.DICE), pawns: sale(shop.PAWNS), cheers: sale(shop.CHEERS), tops: sale(shop.TOPS),
      sets: [], weekly: shop.weekly(now), next: { id: 'cake', name: 'Birthday cake', kind: 'hat', on: '2027-02-01' }, rules: { game: 10, win: 10, firstWinBonus: 10 } }),
  };
const { server, url } = await serve(http), browser = await chromium.launch();
  const open = async (path = '', viewport = { width: 390, height: 844 }) => { const x = await scriptedPage(browser, { viewport, messages: [welcome({ role: 'user', games: list })] }); x.page.setDefaultTimeout(8000); await x.page.goto(`${url}/${path}`); return x; };
  for (const viewport of [{ width: 390, height: 844 }, { width: 1280, height: 800 }]) {
    spot = day;
    const { page, ctx } = await open('', viewport);
    await page.waitForSelector('.gameday');
    const text = (await page.textContent('.gameday')).replace(/\s+/g, ' ');
    assert.match(text, /Today: Carrom/); assert.match(text, /20 coins/); assert.match(text, /6 hours left/);
    assert.equal(await page.locator('.day-tag').count(), 1, 'one tile carries the tag'); assert.equal(await page.locator('[data-game="carrom"] .day-tag').count(), 1);
    const fit = await page.evaluate(() => { const c = document.querySelector('.gameday').getBoundingClientRect(); return { inside: [...document.querySelectorAll('.gameday *')].every((n) => { const r = n.getBoundingClientRect(); return !r.width || (r.left >= c.left - 1 && r.right <= c.right + 1 && r.bottom <= c.bottom + 1); }), wide: document.documentElement.scrollWidth <= innerWidth }; });
    assert.deepEqual(fit, { inside: true, wide: true });
    if (process.env.SHOTS) { await page.locator('.home-pair').scrollIntoViewIfNeeded(); await page.locator('.home-pair').screenshot({ path: `${process.env.SHOTS}/day-${viewport.width}.png` }); }
    await ctx.close();
  }
  spot = { ...day, done: true };
  { const { page, ctx } = await open(); await page.waitForSelector('.gameday'); assert.match(await page.textContent('.gameday'), /You have had today’s 20 coins/); await ctx.close(); }
  spot = { ...day, id: 'nope' };
  { const { page, ctx } = await open(); await page.waitForSelector('.season'); assert.equal(await page.locator('.gameday').count(), 0, 'an unknown game is not shown'); await ctx.close(); }
  // the Shop: what is new, and what comes next
  spot = day;
  for (const viewport of [{ width: 390, height: 844 }, { width: 1280, height: 800 }]) {
    const { page, ctx } = await open('', viewport);
    await page.waitForSelector('.gameday'); await page.click('.season [data-act="openWardrobePage"]');
    await page.waitForSelector('.wd-next'); assert.match(await page.textContent('.wd-next'), /Birthday cake, on .*1/);
    await page.click('[data-act="shopView"][data-kind="new"]');
    const names = await page.$$eval('.wd-hats .wd-hat b', (l) => l.map((b) => b.textContent));
    if (now < Date.UTC(2027, 0, 27)) for (const n of ['Cat ears', 'Cowboy hat', 'Wool sweater', 'Bears', 'Mint dice', 'Plum', 'Cork', 'Dice storm']) assert.ok(names.includes(n), `${n} is among the new things`);
    assert.ok(!names.includes('Top hat') && !names.includes('Birthday cake'));
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/new-${viewport.width}.png`, fullPage: true });
    await ctx.close();
  }
  await browser.close(); server.close();
  console.log('game of the day: all passed');
})().catch((e) => { console.error(e); process.exit(1); });
