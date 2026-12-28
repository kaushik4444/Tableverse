'use strict';
// Leaders: the "This week" period shows the rating gained in the last 7 days (signed), not the rating, and its empty state says 3 games.
const assert = require('node:assert/strict');
const { serve, scriptedPage, loadPlaywright, welcome, sessionOk } = require('./harness');
const games = require('../../games');
const { chromium } = loadPlaywright();

(async () => {
  const asked = [];
  const srv = await serve({
    'GET /api/auth/session': () => sessionOk({ welcome: false }),
    'GET /api/ratings/board': (r) => {
      const scope = r.url.searchParams.get('scope'); asked.push(scope);
      const board = scope === 'week' ? [{ username: 'maya', displayName: 'Maya', gain: 31, ratedGames: 4 }, { username: 'dev', displayName: 'Dev', gain: -6, ratedGames: 3 }] : [{ username: 'maya', displayName: 'Maya', rating: scope === 'best' ? 1390 : 1312, ratedGames: 41 }];
      return { ok: true, enabled: true, game: 'ludo', scope, board, me: scope === 'best' ? { rating: 1204.6, ratedGames: 12 } : null };
    },
  });
  const browser = await chromium.launch();
  let failed = 0;
  try {
    const { page, ctx } = await scriptedPage(browser, { viewport: { width: 320, height: 640 }, messages: [welcome({ id: 'me', name: 'Aarav', games: games.list() })] });
    try {
      await page.goto(srv.url + '/#leaders');
      await page.waitForSelector('.ld-list li', { timeout: 8000 });
      assert.deepEqual(await page.locator('.ld-rating').allTextContents(), ['1312'], 'all time shows the rating');
      await page.click('[data-act="leadersScope"][data-scope="week"]');
      await page.waitForFunction(() => document.querySelector('.ld-rating')?.textContent.startsWith('+'), null, { timeout: 8000 });
      assert.deepEqual(await page.locator('.ld-rating').allTextContents(), ['+31', '-6'], 'the weekly gain, signed');
      assert.equal(await page.getAttribute('[data-act="leadersScope"][data-scope="week"]', 'aria-pressed'), 'true');
      assert.equal(await page.getAttribute('[data-act="leadersScope"][data-scope="lifetime"]', 'aria-pressed'), 'false');
      assert.ok(asked.includes('week'), 'asks the server for the week scope');
      await page.click('[data-act="leadersScope"][data-scope="best"]');
      await page.waitForFunction(() => document.querySelector('.ld-rating')?.textContent === '1390', null, { timeout: 8000 });
      assert.match(await page.locator('.ld-card').textContent(), /Your best: 1205 from 12 rated games/);
      assert.equal(await page.evaluate(() => document.activeElement.dataset.scope), 'best', 'focus stays on the period');
      const cut = await page.evaluate(() => [...document.querySelectorAll('.ld-top .seg-btn')].filter((b) => b.scrollWidth > b.clientWidth || b.getBoundingClientRect().top !== document.querySelector('.ld-top .seg-btn').getBoundingClientRect().top).length);
      assert.equal(cut, 0, 'the four periods fit on one line');
      const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      assert.ok(over <= 0, 'no sideways scroll at 320px with four periods: ' + over);
      console.log('  ok  leaders this week');
    } catch (e) { failed++; console.error('FAIL leaders this week\n' + (e.stack || e)); }
    await ctx.close();
  } finally { await browser.close(); srv.server.close(); }
  process.exit(failed ? 1 : 0);
})();
