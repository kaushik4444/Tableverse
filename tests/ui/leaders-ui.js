'use strict';
/** Leaders page: real rating boards, per game, all time or this month. */
const assert = require('node:assert/strict');
const games = require('../../games');
const { serve, scriptedPage, loadPlaywright, welcome, sessionOk } = require('./harness');
const { chromium } = loadPlaywright();

let passed = 0; let failed = 0;
async function test(name, fn) { try { await fn(); passed++; console.log('  ok  ' + name); } catch (e) { failed++; console.error('FAIL  ' + name + '\n' + (e.stack || e)); } }

(async () => {
  let mode = 'rows';
  const { server, url, calls } = await serve({
    'GET /api/auth/session': () => sessionOk(),
    'GET /api/ratings/board': ({ url: u }) => {
      if (mode === 'off') return { ok: true, enabled: false, board: [], me: null };
      if (mode === 'empty') return { ok: true, enabled: true, board: [], me: null };
      return { ok: true, enabled: true, board: [{ username: 'maya', displayName: 'Maya', rating: 1312, ratedGames: 41 }, { username: 'aarav', displayName: 'Aarav', rating: 1254, ratedGames: 28 }], me: { rating: 1254, ratedGames: 28 } };
    },
  });
  const browser = await chromium.launch();
  const msgs = [welcome({ games: games.list() })];
  const open = async (viewport) => {
    const r = await scriptedPage(browser, { messages: msgs, viewport });
    await r.page.goto(url + '/#leaders');
    await r.page.waitForSelector('#leaders .ld-chips .chip');
    return r;
  };

  await test('shows the first game’s board, marks you, links names to profiles', async () => {
    mode = 'rows';
    const { page, ctx } = await open({ width: 1280, height: 800 });
    await page.waitForSelector('.ld-list li');
    assert.equal(await page.$$eval('.ld-list li', (l) => l.length), 2);
    assert.equal(await page.$eval('.ld-list li.me .ld-name', (a) => a.getAttribute('href')), '#u/aarav');
    assert.equal(await page.$eval('.v2-nav [aria-current="page"]', (b) => b.textContent.trim()), 'Leaders');
    assert.match(await page.textContent('.ld-me'), /1254/);
    await ctx.close();
  });

  await test('choosing a game or the month asks the server for exactly that board', async () => {
    mode = 'rows';
    const { page, ctx } = await open({ width: 1280, height: 800 });
    await page.waitForSelector('.ld-list li');
    const second = await page.$eval('.ld-chips .chip:nth-child(2)', (b) => b.dataset.g);
    const before = calls.length;
    await page.click('.ld-chips .chip:nth-child(2)');
    await page.click('.ld-card [data-scope="month"]');
    await page.waitForFunction(() => document.querySelector('.ld-card [data-scope="month"]').getAttribute('aria-pressed') === 'true');
    await page.waitForSelector('.ld-list li');
    const last = calls.slice(before).filter((c) => c.path.startsWith('/api/ratings/board')).pop();
    assert.ok(last.path.includes('game=' + encodeURIComponent(second)) && last.path.includes('scope=month'), last.path);
    await ctx.close();
  });

  await test('an empty board and paused ratings say so plainly', async () => {
    mode = 'empty';
    let r = await open({ width: 390, height: 844 });
    await r.page.waitForSelector('.ld-card .hint');
    assert.match(await r.page.textContent('.ld-card .hint'), /Nobody has 5 rated/);
    await r.ctx.close();
    mode = 'off';
    r = await open({ width: 390, height: 844 });
    await r.page.waitForSelector('.ld-card .hint');
    assert.match(await r.page.textContent('.ld-card .hint'), /paused/);
    await r.ctx.close();
  });

  await test('320px: no sideways page scroll; chips scroll inside their own row', async () => {
    mode = 'rows';
    const { page, ctx } = await open({ width: 320, height: 568 });
    await page.waitForSelector('.ld-list li');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    await ctx.close();
  });

  await browser.close(); server.close();
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
