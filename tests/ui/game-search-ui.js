'use strict';
// Home game search and player-count filters (browser): typing narrows the games live and keeps the search box focused,
// the chips filter by the number of players a game seats, both work together, and a search with no match says so.
const assert = require('node:assert/strict');
const { serve, scriptedPage, loadPlaywright, sessionOk, welcome } = require('./harness');
const games = require('../../games');
const { chromium } = loadPlaywright();

let passed = 0; let failed = 0;
async function test(name, fn) { try { await fn(); passed++; console.log('  ok  ' + name); } catch (e) { failed++; console.error('FAIL  ' + name + '\n' + e.stack); } }

const all = games.list().filter((g) => g.id); // the cards Home draws for a signed-in player on this build
const names = (page) => page.$$eval('.game-tile .gt-name', (els) => els.map((e) => e.textContent.trim()));
const expectNames = (list) => list.map((g) => g.name).sort();

(async () => {
  const { server, url } = await serve({ 'GET /api/auth/session': () => sessionOk() });
  const browser = await chromium.launch();

  async function home(viewport) {
    const s = await scriptedPage(browser, { viewport, messages: [welcome({ id: 'a', name: 'Ann', games: games.list(), ice: [] })] });
    await s.page.goto(url + '/');
    await s.page.waitForSelector('.game-tile');
    return s;
  }

  await test('with nothing typed, every game is listed', async () => {
    const { page, ctx } = await home({ width: 390, height: 844 });
    assert.deepEqual((await names(page)).sort(), expectNames(all));
    await ctx.close();
  });

  await test('typing narrows the games by name or tagline, and the search box keeps its focus', async () => {
    const { page, ctx } = await home({ width: 390, height: 844 });
    const target = all.find((g) => g.name.length > 4);
    const term = target.name.slice(0, 4);
    await page.click('#gameSearch');
    await page.keyboard.type(term);
    const expected = all.filter((g) => `${g.name} ${g.tagline}`.toLowerCase().includes(term.toLowerCase()));
    await page.waitForFunction((n) => document.querySelectorAll('.game-tile').length === n, expected.length);
    assert.deepEqual((await names(page)).sort(), expectNames(expected));
    assert.equal(await page.evaluate(() => document.activeElement && document.activeElement.id), 'gameSearch', 'focus stays in the search box');
    await ctx.close();
  });

  await test('the player-count chips list only games whose seat range covers that count, and they combine with the search', async () => {
    const { page, ctx } = await home({ width: 390, height: 844 });
    await page.click('[data-act="gameFilter"][data-seats="2"]');
    const two = all.filter((g) => g.seats.min <= 2 && g.seats.max >= 2);
    assert.deepEqual((await names(page)).sort(), expectNames(two));
    assert.equal(await page.locator('[data-act="gameFilter"][data-seats="2"]').getAttribute('aria-pressed'), 'true');
    assert.equal(await page.locator('[data-act="gameFilter"][data-seats="all"]').getAttribute('aria-pressed'), 'false');
    await page.click('[data-act="gameFilter"][data-seats="5"]');
    const five = all.filter((g) => games.seatsOk(g, 5)); // Mindicoat seats 4, 6 or 8: two equal teams
    assert.deepEqual((await names(page)).sort(), expectNames(five));
    await page.fill('#gameSearch', 'zzzzqqq');
    await page.waitForFunction(() => /No games match/.test(document.getElementById('gameGrid').innerText));
    await page.click('[data-act="gameFilter"][data-seats="all"]');
    await page.fill('#gameSearch', '');
    await page.waitForFunction((n) => document.querySelectorAll('.game-tile').length === n, all.length);
    assert.deepEqual((await names(page)).sort(), expectNames(all), 'clearing both shows every game again');
    await ctx.close();
  });

  await test('on a 320px phone the search and chips fit, and nothing scrolls sideways', async () => {
    const { page, ctx } = await home({ width: 320, height: 640 });
    const box = await page.locator('#gameSearch').boundingBox();
    assert.ok(box.x >= 0 && box.x + box.width <= 320, 'search box fits');
    for (const b of await page.locator('[data-act="gameFilter"]').all()) {
      const r = await b.boundingBox();
      assert.ok(r.x >= 0 && r.x + r.width <= 320, 'chip fits');
    }
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= 320), 'no sideways scroll');
    await ctx.close();
  });

  await browser.close();
  server.close();
  console.log(`\ngame search UI: ${passed} passed, ${failed} failed`);
  if (failed) process.exitCode = 1;
})().catch((e) => { console.error(e); process.exit(1); });
