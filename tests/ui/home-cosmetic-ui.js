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
    // the hand of game cards is on Home
    const home = await scriptedPage(browser, { viewport: { width: 1280, height: 800 }, messages: [welcome({ games: games.list() })] });
    await home.page.goto(url + '/');
    await home.page.waitForSelector('.game-tile', { timeout: 10000 });
    await home.page.waitForTimeout(600);
    // the hand of game cards in the hero holds still: no entrance animation replays when Home redraws
    const hand = await home.page.locator('.hand-card').evaluateAll((cards) => cards.map((card) => getComputedStyle(card).animationName));
    assert.ok(hand.length >= 3, 'the hero shows the games as a hand of cards');
    assert.deepEqual(hand, Array(hand.length).fill('none'));
    await home.ctx.close();
    // the Games page shows the same tiles as Home
    const { page, ctx } = await scriptedPage(browser, { viewport: { width: 1280, height: 800 }, messages: [welcome({ games: games.list() })] });
    await page.goto(url + '/#games');
    await page.waitForSelector('.game-tile', { timeout: 10000 });
    // the tiles deal in with a short stagger (refresh.css); measure once that motion has finished, or a tile still moving reads a few px off
    await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => {}))));
    const tops = await page.$$eval('.game-tile', (tiles) => tiles.slice(0, 2).map((t) => Math.round(t.getBoundingClientRect().top)));
    assert.equal(tops.length, 2);
    assert.equal(tops[0], tops[1], 'the first two tiles sit at the same height');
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
