'use strict';
// Home page polish: the Create table buttons line up across a row of game cards, the search box uses the page font,
// and the player-count filters keep wrapping on phones (game-search-ui checks every filter stays visible).
const assert = require('node:assert/strict');
const { serve, scriptedPage, loadPlaywright, sessionOk, welcome, closeOpenContexts } = require('./harness');
const games = require('../../games');
const { chromium } = loadPlaywright();

let passed = 0; let failed = 0;
async function test(name, fn) { try { await fn(); passed++; console.log('  ok  ' + name); } catch (e) { failed++; console.error('FAIL  ' + name + '\n' + e.stack); } }

(async () => {
  const profile = { ok: true, profile: { id: 'me', username: 'aarav', display_name: 'Aarav', avatar: '🧙', created_at: '2026-01-01T00:00:00Z' }, stats: { progress: { account: { level: 4, into: 0, need: 100, minutes: 0 }, games: {}, penalisedLeaves: 0 }, today: { games: 1, goal: 3, done: false, windowHours: 24 } }, welcomeBack: null };
  const { server, url } = await serve({ 'GET /api/auth/session': () => sessionOk({ releaseSeen: '2026-12-01' }), 'GET /api/me/profile': () => profile });
  const browser = await chromium.launch();

  await test('the Create table buttons line up across the first row of game cards', async () => {
    // the seat showcase is on Home
    const home = await scriptedPage(browser, { viewport: { width: 1280, height: 800 }, messages: [welcome({ games: games.list() })] });
    await home.page.goto(url + '/');
    await home.page.waitForSelector('.game-tile', { timeout: 10000 });
    await home.page.waitForTimeout(600);
    assert.deepEqual(await home.page.locator('.v2-seat').evaluateAll((seats) => seats.map((seat) => getComputedStyle(seat).animationName)), Array(6).fill('none'));
    await home.ctx.close();
    // the card layout is on the Games page; Home shows tiles
    const { page, ctx } = await scriptedPage(browser, { viewport: { width: 1280, height: 800 }, messages: [welcome({ games: games.list() })] });
    await page.goto(url + '/#games');
    await page.waitForSelector('.game-card', { timeout: 10000 });
    // the cards deal in with a short stagger (refresh.css); measure once that motion has finished, or a card still moving reads a few px off
    await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => {}))));
    // the Create table button of each card (the Rules button is also in the row, so it is picked by its label)
    const tops = await page.$$eval('.game-card', (cards) => cards.slice(0, 2).map((c) => {
      const b = [...c.querySelectorAll('.game-actions button')].find((x) => /Create table/.test(x.textContent));
      return b ? Math.round(b.getBoundingClientRect().top) : null;
    }));
    assert.equal(tops.length, 2);
    assert.ok(tops.every((t) => typeof t === 'number'), 'each of the first two cards has a Create table button');
    assert.equal(tops[0], tops[1], 'the first two cards have their buttons at the same height');
    await ctx.close();
  });

  await test('the search box uses the page font', async () => {
    const { page, ctx } = await scriptedPage(browser, { viewport: { width: 1280, height: 800 }, messages: [welcome({ games: games.list() })] });
    await page.goto(url + '/');
    await page.waitForSelector('#gameSearch', { timeout: 10000 });
    const family = await page.$eval('#gameSearch', (el) => getComputedStyle(el).fontFamily);
    const body = await page.$eval('body', (el) => getComputedStyle(el).fontFamily);
    assert.equal(family, body);
    await ctx.close();
  });

  console.log(`\n${passed} home polish UI tests passed, ${failed} failed`);
  await closeOpenContexts(); await browser.close(); server.close();
  process.exit(failed ? 1 : 0);
})();
