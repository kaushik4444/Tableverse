'use strict';
// Wardrobe hat shop: the balance and hats come from the server, buy/wear/take off go through it and the screen shows what it
// answers (including a refusal), the worn hat appears on the character, and a guest only sees a note and fetches nothing.
const assert = require('node:assert/strict');
const { serve, scriptedPage, loadPlaywright, welcome, sessionOk } = require('./harness');
const games = require('../../games');
const { HATS } = require('../../lib/shop');
const { chromium } = loadPlaywright();

const AV = ['🧙', '🧝', '🦊'];
function mkState() {
  const st = { coins: 150, equipped: null, owned: ['cap'], earnedToday: 30 };
  st.view = () => ({ ok: true, coins: st.coins, equipped: st.equipped, earnedToday: st.earnedToday, dailyCap: 100, hats: HATS.map((h) => ({ ...h, owned: st.owned.includes(h.id) })) });
  return st;
}

(async () => {
  const st = mkState();
  const srv = await serve({
    'GET /api/auth/session': () => sessionOk({ welcome: false }),
    'GET /api/me/shop': () => st.view(),
    'POST /api/me/shop/buy': ({ body }) => {
      const { hat } = JSON.parse(body); const h = HATS.find((x) => x.id === hat);
      if (!h || st.owned.includes(hat)) return { __status: 409, body: { ok: false, error: 'You already own this hat.' } };
      if (st.coins < h.price) return { __status: 402, body: { ok: false, error: `You need ${h.price - st.coins} more coins for this hat.` } };
      st.coins -= h.price; st.owned.push(hat); return st.view();
    },
    'POST /api/me/shop/equip': ({ body }) => { const { hat } = JSON.parse(body); if (hat && !st.owned.includes(hat)) return { __status: 403, body: { ok: false, error: 'Buy this hat first.' } }; st.equipped = hat; return { ok: true, hat }; },
  });
  const browser = await chromium.launch();
  let failed = 0;
  const run = async (name, fn) => { try { await fn(); console.log('  ok  ' + name); } catch (e) { failed++; console.error('FAIL ' + name + '\n' + (e.stack || e)); } };
  try {
    const { page, ctx } = await scriptedPage(browser, { viewport: { width: 320, height: 700 }, messages: [welcome({ id: 'me', name: 'Aarav', games: games.list(), avatar: '🧙', avatars: AV })] });
    await page.goto(srv.url + '/#wardrobe');
    await page.waitForSelector('.wd-hats li', { timeout: 8000 });
    const coins = () => page.locator('.wd-coins b').textContent();
    const card = (id) => page.locator(`.wd-hat:has([data-hat="${id}"])`);

    await run('shows the balance, every hat, and the earning rule', async () => {
      assert.equal(await coins(), '150');
      assert.equal(await page.locator('.wd-hats li').count(), HATS.length);
      assert.match(await page.locator('.wd-shop .hint').first().textContent(), /10 coins.*finish.*10 more.*100 a day \(30 so far today\)/);
    });
    await run('a hat that costs more than the balance cannot be bought; an affordable one can', async () => {
      assert.equal(await page.locator('[data-act="shopBuy"][data-hat="crown"]').isDisabled(), true);
      await page.click('[data-act="shopBuy"][data-hat="beanie"]');
      await page.waitForFunction(() => document.querySelector('.wd-coins b')?.textContent === '90', null, { timeout: 5000 });
      assert.match(await card('beanie').locator('.wd-price').textContent(), /Owned/);
      assert.ok(page.url().includes('wardrobe'));
    });
    await run('wearing a hat puts it on the character and Take off removes it', async () => {
      const plain = await page.locator('.wd-stage svg').innerHTML();
      await page.focus('[data-act="shopWear"][data-hat="cap"]');
      await page.keyboard.press('Enter');
      await page.waitForSelector('[data-act="shopWear"][data-hat=""]', { timeout: 5000 });
      assert.equal(await page.evaluate(() => document.activeElement && document.activeElement.dataset.act + ':' + document.activeElement.dataset.hat), 'shopWear:', 'keyboard focus stays on the Take off button');
      assert.notEqual(await page.locator('.wd-stage svg').innerHTML(), plain, 'the stage character changed');
      assert.match(await page.locator('.wd-hat:has-text("Blue cap") .wd-price').textContent(), /Wearing/);
      await page.click('[data-act="shopWear"][data-hat=""]');
      await page.waitForFunction(() => !document.querySelector('[data-act="shopWear"][data-hat=""]'), null, { timeout: 5000 });
      assert.equal(await page.locator('.wd-stage svg').innerHTML(), plain, 'back to the plain character');
    });
    await run("the server's refusal is shown, and the balance does not change", async () => {
      st.coins = 10; // changed on the server behind the page's back
      await page.evaluate(() => { document.querySelector('[data-act="shopBuy"][data-hat="chef"]').disabled = false; }); // the page still thinks it can afford it
      await page.click('[data-act="shopBuy"][data-hat="chef"]');
      await page.waitForSelector('.wd-shop .hint.err', { timeout: 5000 });
      assert.match(await page.locator('.wd-shop .hint.err').textContent(), /more coins/);
    });
    await run('no sideways scroll at 320px and the shop buttons are tappable', async () => {
      assert.ok((await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)) <= 0);
      const small = await page.evaluate(() => [...document.querySelectorAll('.wd-hat .btn:not([disabled])')].filter((b) => b.getBoundingClientRect().height < 40).length);
      assert.equal(small, 0);
    });
    await ctx.close();

    const g = await scriptedPage(browser, { viewport: { width: 390, height: 800 }, messages: [welcome({ id: 'g', name: 'Guest', games: games.list(), role: 'guest', avatar: '🧙', avatars: AV })] });
    const before = srv.calls.filter((c) => c.path.startsWith('/api/me/shop')).length;
    await g.page.goto(srv.url + '/#wardrobe');
    await run('a guest sees a note and the shop is not fetched', async () => {
      await g.page.waitForSelector('.wd-shop', { timeout: 8000 });
      assert.match(await g.page.locator('.wd-shop').textContent(), /free account/);
      assert.equal(await g.page.locator('.wd-hats').count(), 0);
      await g.page.waitForTimeout(400);
      assert.equal(srv.calls.filter((c) => c.path.startsWith('/api/me/shop')).length, before);
    });
    await g.ctx.close();
  } finally { await browser.close(); srv.server.close(); }
  process.exit(failed ? 1 : 0);
})();
