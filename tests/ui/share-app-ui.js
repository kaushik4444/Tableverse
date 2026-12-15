'use strict';
// The "Share Tableverse with friends" button in Public chat: shown with or without a community link, and it shares the app's
// address through the native share sheet (or copies it when the browser has no share sheet).
const assert = require('node:assert/strict');
const { serve, scriptedPage, loadPlaywright, sessionOk, welcome } = require('./harness');
const games = require('../../games');
const { chromium } = loadPlaywright();

let passed = 0; let failed = 0;
async function test(name, fn) { try { await fn(); passed++; console.log('  ok  ' + name); } catch (e) { failed++; console.error('FAIL  ' + name + '\n' + e.stack); } }

(async () => {
  const { server, url } = await serve({ 'GET /api/auth/session': () => sessionOk() });
  const browser = await chromium.launch();
  async function publicChat(links = {}) {
    const s = await scriptedPage(browser, { viewport: { width: 390, height: 844 }, messages: [welcome({ id: 'a', name: 'Ann', games: games.list(), ice: [], ...links }), { t: 'pchatlog', messages: [] }] });
    await s.page.goto(url + '/');
    await s.page.waitForSelector('.topbar [data-act="chat"][data-tab="public"]', { timeout: 15000 });
    await s.page.click('.topbar [data-act="chat"][data-tab="public"]');
    return s;
  }

  await test('the share button shows in Public chat with no community links set', async () => {
    const { page, ctx } = await publicChat({ communityLink: '', instagramLink: '' });
    await page.locator('[data-act="shareApp"]').waitFor();
    const btn = page.locator('[data-act="shareApp"]');
    assert.match((await btn.textContent()).trim(), /Share Tableverse with friends$/);
    // Styled like the WhatsApp Community and Instagram links, in the same row.
    assert.ok(await btn.evaluate((el) => el.classList.contains('community-link')), 'share button must use the community link style');
    await ctx.close();
  });

  await test('the share button sits under the community card when links are set', async () => {
    const { page, ctx } = await publicChat({ communityLink: 'https://chat.whatsapp.com/AbCdEf1234567890XyZ', instagramLink: '' });
    await page.locator('[data-act="shareApp"]').waitFor();
    assert.equal(await page.locator('.chat-pinned .community-card').count(), 1);
    assert.equal(await page.locator('.chat-pinned [data-act="shareApp"]').count(), 1);
    await ctx.close();
  });

  await test('clicking it uses the native share sheet with the app address', async () => {
    const { page, ctx } = await publicChat();
    await page.locator('[data-act="shareApp"]').waitFor();
    await page.evaluate(() => {
      window.__shared = [];
      navigator.share = (data) => { window.__shared.push(data); return Promise.resolve(); };
    });
    await page.click('[data-act="shareApp"]');
    await page.waitForFunction(() => window.__shared && window.__shared.length === 1, null, { timeout: 5000 });
    const data = await page.evaluate(() => window.__shared[0]);
    assert.equal(data.title, 'Tableverse');
    assert.equal(data.url, new URL(url).origin + '/');
    await ctx.close();
  });

  await test('when the share sheet fails with an error, it copies the address instead of doing nothing', async () => {
    const { page, ctx } = await publicChat();
    await page.locator('[data-act="shareApp"]').waitFor();
    await page.evaluate(() => {
      window.__copied = null;
      navigator.share = () => Promise.reject(Object.assign(new Error('not allowed'), { name: 'NotAllowedError' }));
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: (t) => { window.__copied = t; return Promise.resolve(); } } });
    });
    await page.click('[data-act="shareApp"]');
    await page.waitForFunction(() => window.__copied, null, { timeout: 5000 });
    assert.equal(await page.evaluate(() => window.__copied), new URL(url).origin + '/');
    await ctx.close();
  });

  await test('a new public chat message keeps keyboard focus on the same share button', async () => {
    const { page, ctx } = await publicChat();
    await page.locator('[data-act="shareApp"]').waitFor();
    await page.focus('[data-act="shareApp"]');
    await page.evaluate(() => { window.__shareBtn = document.querySelector('[data-act="shareApp"]'); });
    await page.evaluate((m) => window.__push({ t: 'pchat', m }), { mid: crypto.randomUUID(), id: 'p7', name: 'Dan', avatar: '🦊', text: 'a message while focused', ts: Date.now() });
    await page.waitForFunction(() => /a message while focused/.test(document.querySelector('#chat-list').innerText), null, { timeout: 12000 });
    const kept = await page.evaluate(() => document.activeElement === window.__shareBtn && document.querySelector('[data-act="shareApp"]') === window.__shareBtn);
    assert.equal(kept, true, 'the same button element is still focused after the redraw');
    await ctx.close();
  });

  await test('without a share sheet, it copies the address', async () => {
    const { page, ctx } = await publicChat();
    await page.locator('[data-act="shareApp"]').waitFor();
    await page.evaluate(() => {
      navigator.share = undefined;
      window.__copied = null;
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: (t) => { window.__copied = t; return Promise.resolve(); } } });
    });
    await page.click('[data-act="shareApp"]');
    await page.waitForFunction(() => window.__copied !== null, null, { timeout: 5000 });
    assert.equal(await page.evaluate(() => window.__copied), new URL(url).origin + '/');
    await ctx.close();
  });

  await browser.close();
  server.close();
  console.log(`\nshare app UI: ${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
})().catch((e) => { console.error(e); process.exit(1); });
