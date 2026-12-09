'use strict';
// The pinned community card (browser): the WhatsApp Community and Instagram links on the home page and at the top of Public
// chat. Shown only for links the server sent and the client's own rule accepts; hidden when both are empty.
const assert = require('node:assert/strict');
const { serve, scriptedPage, loadPlaywright, sessionOk, welcome } = require('./harness');
const games = require('../../games');
const { chromium } = loadPlaywright();

let passed = 0; let failed = 0;
async function test(name, fn) { try { await fn(); passed++; console.log('  ok  ' + name); } catch (e) { failed++; console.error('FAIL  ' + name + '\n' + e.stack); } }

const WA = 'https://chat.whatsapp.com/AbCdEf1234567890XyZ';
const IG = 'https://www.instagram.com/tableverse/';

(async () => {
  const { server, url } = await serve({ 'GET /api/auth/session': () => sessionOk() });
  const browser = await chromium.launch();

  async function homeWith(links) {
    const s = await scriptedPage(browser, { messages: [welcome({ id: 'a', name: 'Ann', games: games.list(), ice: [], ...links })] });
    await s.page.goto(url + '/');
    await s.page.waitForSelector('.game-grid, .game-off', { timeout: 15000 });
    return s;
  }
  async function publicChatWith(links) {
    const s = await scriptedPage(browser, { messages: [welcome({ id: 'a', name: 'Ann', games: games.list(), ice: [], ...links }), { t: 'pchatlog', messages: [] }] });
    await s.page.goto(url + '/');
    await s.page.waitForSelector('.topbar [data-act="chat"][data-tab="public"]', { timeout: 15000 });
    await s.page.click('.topbar [data-act="chat"][data-tab="public"]');
    return s;
  }

  await test('home: both links appear in one card, each opens in a new tab', async () => {
    const { page, ctx } = await homeWith({ communityLink: WA, instagramLink: IG });
    const card = page.locator('.community-card');
    await card.waitFor();
    const links = card.locator('a.community-link');
    assert.equal(await links.count(), 2);
    assert.equal(await links.nth(0).getAttribute('href'), WA);
    assert.equal(await links.nth(1).getAttribute('href'), IG);
    for (let i = 0; i < 2; i++) {
      assert.equal(await links.nth(i).getAttribute('target'), '_blank');
      assert.match(await links.nth(i).getAttribute('rel'), /noopener/);
    }
    await ctx.close();
  });

  await test('home: only the Instagram link shows when the WhatsApp link is empty', async () => {
    const { page, ctx } = await homeWith({ communityLink: '', instagramLink: IG });
    await page.locator('.community-card').waitFor();
    assert.equal(await page.locator('.community-card a.community-link').count(), 1);
    assert.equal(await page.locator('.community-card a[href="' + IG + '"]').count(), 1);
    await ctx.close();
  });

  await test('home: nothing is drawn when both links are empty', async () => {
    const { page, ctx } = await homeWith({ communityLink: '', instagramLink: '' });
    await page.waitForTimeout(300);
    assert.equal(await page.locator('.community-card').count(), 0);
    assert.equal(await page.locator('a.community-link').count(), 0);
    await ctx.close();
  });

  await test('a link that is not an allowed host is never rendered, even if the server sent it', async () => {
    const { page, ctx } = await homeWith({ communityLink: 'javascript:alert(1)', instagramLink: 'https://evil.example/instagram.com/x' });
    await page.waitForTimeout(300);
    assert.equal(await page.locator('a.community-link').count(), 0);
    assert.equal(await page.locator('.community-card').count(), 0);
    await ctx.close();
  });

  await test('an older server that sends no Instagram field still shows the WhatsApp link', async () => {
    const { page, ctx } = await homeWith({ communityLink: WA });
    await page.locator('.community-card').waitFor();
    assert.equal(await page.locator('.community-card a.community-link').count(), 1);
    await ctx.close();
  });

  await test('Public chat: the card sits at the top, above the messages, and shows both links', async () => {
    const { page, ctx } = await publicChatWith({ communityLink: WA, instagramLink: IG });
    await page.locator('#chat-pinned .community-card').waitFor();
    assert.equal(await page.locator('#chat-pinned a.community-link').count(), 2);
    const pinnedBox = await page.locator('#chat-pinned').boundingBox();
    const listBox = await page.locator('#chat-list').boundingBox();
    assert.ok(pinnedBox.y < listBox.y, 'the pinned card is above the message list');
    await ctx.close();
  });

  await test('Public chat: no community card when both links are empty (the share button is still there)', async () => {
    const { page, ctx } = await publicChatWith({ communityLink: '', instagramLink: '' });
    await page.waitForTimeout(300);
    assert.equal(await page.locator('#chat-pinned .community-card').count(), 0);
    assert.equal(await page.locator('#chat-pinned [data-act="shareApp"]').count(), 1);
    await ctx.close();
  });

  await test('the card fits a 320px phone without horizontal scroll', async () => {
    const { page, ctx } = await homeWith({ communityLink: WA, instagramLink: IG });
    await page.setViewportSize({ width: 320, height: 640 });
    await page.locator('.community-card').waitFor();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
    assert.equal(overflow, false);
    const h = await page.locator('.community-card a.community-link').first().evaluate((el) => el.getBoundingClientRect().height);
    assert.ok(h >= 44, 'a link is at least 44px tall: ' + h);
    await ctx.close();
  });

  await browser.close();
  server.close();
  console.log(`\ncommunity card UI: ${passed} passed, ${failed} failed`);
  if (failed) process.exitCode = 1;
})().catch((e) => { console.error(e); process.exit(1); });
