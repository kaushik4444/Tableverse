'use strict';
/** Profile page: the character picker (moved here from the Shop), saved through the same API as Edit profile. */
const assert = require('node:assert/strict');
const { serve, scriptedPage, loadPlaywright, welcome, sessionOk } = require('./harness');
const { chromium } = loadPlaywright();

const IDS = ['🧙', '🧝', '🧛', '🧞', '🦊', '🐺', '🦉', '🐉', '🦄', '🐙', '🐸', '🦁', '🐼', '🐯', '🦅', '🐲', '🦸', '🦹', '🦇', '⚡', '🔨', '🦾', '🤖', '👽', '🎬', '🍿', '🏹', '💎', '🧲', '🌟', '👑', '🥷'];
let passed = 0; let failed = 0;
async function test(name, fn) { try { await fn(); passed++; console.log('  ok  ' + name); } catch (e) { failed++; console.error('FAIL  ' + name + '\n' + (e.stack || e)); } }

(async () => {
  let refuse = false;
  const { server, url, calls } = await serve({
    'GET /api/auth/session': () => sessionOk(),
    'GET /api/me/profile': () => ({ ok: true, profile: { username: 'aarav', displayName: 'Aarav', email: null, leaderboardOptIn: false, avatar: '🧙' }, stats: { played: 0, wins: 0, perGame: [], streak: { best: 0 }, progress: { account: { level: 1 } }, totals: {} }, achievements: [] }),
    'POST /api/me/avatar': ({ body }) => { const a = JSON.parse(body).avatar; return refuse ? { __status: 429, body: { ok: false, error: 'Too many changes. Try again later.' } } : { ok: true, avatar: a }; },
  });
  const browser = await chromium.launch();
  const msgs = [welcome({ avatar: '🧙', avatars: IDS })];

  await test('the character tab lists every character, marks the current one and is reachable from the account menu', async () => {
    const { page, ctx } = await scriptedPage(browser, { messages: msgs, viewport: { width: 1280, height: 800 } });
    await page.goto(url + '/');
    await page.waitForSelector('.v2-nav');
    await page.click('.v2-me');
    await page.click('.menu [data-act="openCharacter"]');
    await page.waitForSelector('.profile-character .wd-pick');
    assert.equal(await page.$$eval('.wd-pick', (b) => b.length), 32);
    const labels = await page.locator('.wd-pick').evaluateAll((buttons) => buttons.map((b) => b.getAttribute('aria-label')));
    assert.equal(new Set(labels).size, 32, 'each character has a distinct accessible name');
    assert.deepEqual(labels, IDS.map((id) => `Character ${id}`), 'labels remain tied to character IDs');
    assert.equal(await page.$eval('.wd-pick.on', (b) => b.dataset.a), '🧙');
    assert.equal(await page.locator('.v2-nav [aria-current="page"]').count(), 0, 'no section tab is marked: Profile lives in the account menu');
    assert.equal(await page.evaluate(() => location.hash), '#profile');
    await ctx.close();
  });

  await test('choosing a character saves it, updates the preview and keeps keyboard focus', async () => {
    const { page, ctx } = await scriptedPage(browser, { messages: msgs });
    await page.goto(url + '/#profile');
    await page.click('[data-tab="character"]');
    await page.waitForSelector('.wd-pick');
    const before = calls.length;
    await page.focus('.wd-pick[data-a="🦊"]');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.querySelector('.wd-pick.on').dataset.a === '🦊');
    const post = calls.slice(before).find((c) => c.path === '/api/me/avatar');
    assert.equal(JSON.parse(post.body).avatar, '🦊');
    await page.waitForFunction(() => document.activeElement && document.activeElement.dataset.a === '🦊');
    await ctx.close();
  });

  await test('a refused save puts the old character back', async () => {
    refuse = true;
    const { page, ctx } = await scriptedPage(browser, { messages: msgs });
    await page.goto(url + '/#profile');
    await page.click('[data-tab="character"]');
    await page.waitForSelector('.wd-pick');
    await page.click('.wd-pick[data-a="🐉"]');
    await page.waitForFunction(() => document.querySelector('.wd-pick.on') && document.querySelector('.wd-pick.on').dataset.a === '🧙');
    refuse = false;
    await ctx.close();
  });

  await test('the little ones have their own shelf: one is picked, saved and named, and has no parts to change', async () => {
    const { PETS } = require('../../lib/look');
    for (const viewport of [{ width: 320, height: 568 }, { width: 1280, height: 900 }]) {
      const { page, ctx } = await scriptedPage(browser, { messages: [welcome({ avatar: '🧙', avatars: [...IDS, ...PETS] })], viewport });
      await page.goto(url + '/#profile'); await page.click('[data-tab="character"]'); await page.waitForSelector('.wd-pick');
      assert.deepEqual(await page.$$eval('.wd-all h3', (h) => h.map((x) => x.textContent)), ['Little ones', 'People']);
      const labels = await page.$$eval('.wd-grid:first-of-type .wd-pick', (b) => b.map((x) => x.getAttribute('aria-label'))); assert.equal(labels.length, PETS.length); assert.ok(labels.includes('Baby penguin') && labels.includes('Baby panda'));
      assert.equal(await page.locator('.look-editor').count(), 1);
      const before = calls.length; await page.click('.wd-pick[data-a="pet-panda"]'); await page.waitForSelector('.wd-pick.on[data-a="pet-panda"]');
      assert.equal(JSON.parse(calls.slice(before).find((c) => c.path === '/api/me/avatar').body).avatar, 'pet-panda');
      assert.equal(await page.locator('.look-editor').count(), 0); assert.equal(await page.locator('.wd-pet').count(), 1);
      await page.waitForFunction(() => [...document.querySelectorAll('.wd-stage image')].length === 4);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'nothing scrolls sideways');
      if (process.env.SHOTS) { await page.waitForTimeout(700); await page.locator('.profile-character').screenshot({ path: `${process.env.SHOTS}/pick-${viewport.width}.png` }); }
      await ctx.close();
    }
  });

  await test('narrow phones: no sideways scroll', async () => {
    const { page, ctx } = await scriptedPage(browser, { messages: msgs, viewport: { width: 320, height: 568 } });
    await page.goto(url + '/#profile');
    await page.click('[data-tab="character"]');
    await page.waitForSelector('.wd-pick');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    await ctx.close();
  });

  await browser.close(); server.close();
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
