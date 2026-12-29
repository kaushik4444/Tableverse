'use strict';
// The look editor on the Profile page: choosing a part saves the character with that part (through the avatar save), and the
// preview shows it. A part option that is already worn is not sent again.
const assert = require('node:assert/strict');
const { serve, scriptedPage, loadPlaywright, welcome, sessionOk } = require('./harness');
const { chromium } = loadPlaywright();

const IDS = ['🧙', '🧝', '🧛', '🧞', '🦊', '🐺', '🦉', '🐉', '🦄', '🐙', '🐸', '🦁', '🐼', '🐯', '🦅', '🐲', '🦸', '🦹', '🦇', '⚡', '🔨', '🦾', '🤖', '👽', '🎬', '🍿', '🏹', '💎', '🧲', '🌟', '👑', '🥷'];
const PROFILE = { ok: true, profile: { username: 'aarav', displayName: 'Aarav', email: null, leaderboardOptIn: false, avatar: '🧙' }, stats: { played: 0, wins: 0, perGame: [], streak: { best: 0 }, progress: { account: { level: 1 } }, totals: {} }, achievements: [] };
let passed = 0; let failed = 0;
async function test(name, fn) { try { await fn(); passed++; console.log('  ok  ' + name); } catch (e) { failed++; console.error('FAIL  ' + name + '\n' + (e.stack || e)); } }

(async () => {
  const saved = [];
  let current = '🧙';
  const { server, url } = await serve({
    // the session carries the account's avatar too, so it must follow the test's character as well
    'GET /api/auth/session': () => sessionOk({ player: { id: 'me', display_name: 'Aarav', username: 'aarav', avatar: current, email: 'a@b.c' } }),
    'GET /api/me/profile': () => ({ ...PROFILE, profile: { ...PROFILE.profile, avatar: current } }),
    'POST /api/me/avatar': ({ body }) => { const a = JSON.parse(body).avatar; saved.push(a); return { ok: true, avatar: a }; },
  });
  const browser = await chromium.launch();
  try {
    const open = async (avatar) => {
      current = avatar;
      const { page, ctx } = await scriptedPage(browser, { viewport: { width: 390, height: 844 }, messages: [welcome({ avatar, avatars: IDS })] });
      await page.goto(url + '/#profile');
      await page.click('[data-tab="character"]');
      await page.waitForSelector('.look-editor', { timeout: 12000 });
      return { page, ctx };
    };

    await test('the Profile page offers the parts for the current character', async () => {
      const { page, ctx } = await open('🧙');
      const groups = await page.$$eval('.look-editor legend', (els) => els.map((e) => e.textContent.trim()));
      assert.deepEqual(groups, ['Face', 'Skin', 'Hair style', 'Hair colour', 'Beard', 'Glasses', 'Shirt']);
      assert.equal(await page.$$eval('.look-opt[data-part="skin"]', (b) => b.length), 6);
      assert.equal(await page.$$eval('.look-opt[data-part="shirt"]', (b) => b.length), 8);
      await ctx.close();
    });

    await test('choosing a part saves the character with that part and shows it in the preview', async () => {
      const { page, ctx } = await open('🧙');
      const before = await page.locator('.wd-stage').innerHTML();
      const mouth = await page.$eval('.look-opt[data-part="mouth"][data-v="1"]', (b) => b.getAttribute('aria-pressed'));
      const target = mouth === 'true' ? '0' : '1';
      await page.click(`.look-opt[data-part="mouth"][data-v="${target}"]`);
      await page.waitForFunction((t) => document.querySelector(`.look-opt[data-part="mouth"][data-v="${t}"]`).getAttribute('aria-pressed') === 'true', target, { timeout: 5000 });
      const last = saved[saved.length - 1];
      assert.match(last, /^🧙:[0-5][0-5][0-5][0-7][01][01][01]$/, 'the saved value is a character with seven parts: ' + last);
      assert.equal(last[last.length - 1], target, 'the mouth part is the one chosen');
      assert.notEqual(await page.locator('.wd-stage').innerHTML(), before, 'the preview shows the new look');
      await ctx.close();
    });

    await test('a part that is already worn is not saved again', async () => {
      const { page, ctx } = await open('🧙:2345101');
      const count = saved.length;
      await page.click('.look-opt[data-part="skin"][data-v="2"]');
      await page.waitForTimeout(300);
      assert.equal(saved.length, count, 'no request for the part that is already on');
      await ctx.close();
    });

    await test('the picker still highlights the base character, not the look string', async () => {
      const { page, ctx } = await open('🧝:2345101');
      assert.equal(await page.$eval('.wd-pick.on', (b) => b.dataset.a), '🧝');
      await ctx.close();
    });
  } finally {
    await browser.close();
    server.close();
  }
  console.log(`look editor UI: ${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
})();
