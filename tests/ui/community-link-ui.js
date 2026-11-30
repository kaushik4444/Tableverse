'use strict';
// The WhatsApp Community link on the home page (browser): shown when the server sends an allowed link, hidden when it is
// empty, and hidden even when a bad value somehow arrives (the client checks the same rule as the server).
const assert = require('node:assert/strict');
const { serve, scriptedPage, loadPlaywright, sessionOk, welcome } = require('./harness');
const games = require('../../games');
const { chromium } = loadPlaywright();

let passed = 0; let failed = 0;
async function test(name, fn) { try { await fn(); passed++; console.log('  ok  ' + name); } catch (e) { failed++; console.error('FAIL  ' + name + '\n' + e.stack); } }

const LINK = 'https://chat.whatsapp.com/AbCdEf1234567890XyZ';

(async () => {
  const { server, url } = await serve({ 'GET /api/auth/session': () => sessionOk() });
  const browser = await chromium.launch();

  async function homeWith(communityLink) {
    const extra = communityLink === undefined ? {} : { communityLink };
    const s = await scriptedPage(browser, { messages: [welcome({ id: 'a', name: 'Ann', games: games.list(), ice: [], ...extra })] });
    await s.page.goto(url + '/');
    await s.page.waitForSelector('.game-grid, .game-off', { timeout: 15000 });
    return s;
  }

  await test('an allowed link shows on the home page, opens in a new tab, and is safe to open', async () => {
    const { page, ctx } = await homeWith(LINK);
    const a = page.locator('a.community-link');
    await a.waitFor();
    assert.equal(await a.getAttribute('href'), LINK);
    assert.equal(await a.getAttribute('target'), '_blank');
    assert.match(await a.getAttribute('rel'), /noopener/);
    await ctx.close();
  });

  await test('an empty link is hidden (no link on the page at all)', async () => {
    const { page, ctx } = await homeWith('');
    await page.waitForTimeout(300);
    assert.equal(await page.locator('a.community-link').count(), 0);
    assert.equal(await page.locator('.home-community').count(), 0);
    await ctx.close();
  });

  await test('a link that is not a WhatsApp link is never rendered, even if the server sent it', async () => {
    const { page, ctx } = await homeWith('javascript:alert(1)');
    await page.waitForTimeout(300);
    assert.equal(await page.locator('a.community-link').count(), 0);
    await ctx.close();
  });

  await test('a missing field (an older server) hides the link', async () => {
    const { page, ctx } = await homeWith(undefined);
    await page.waitForTimeout(300);
    assert.equal(await page.locator('a.community-link').count(), 0);
    await ctx.close();
  });

  await browser.close();
  server.close();
  console.log(`\ncommunity link UI: ${passed} passed, ${failed} failed`);
  if (failed) process.exitCode = 1;
})().catch((e) => { console.error(e); process.exit(1); });
