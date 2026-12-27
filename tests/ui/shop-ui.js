'use strict';
// Wardrobe hat shop: the balance and hats come from the server, buy/wear/take off go through it and the screen shows what it
// answers (including a refusal), the worn hat appears on the character, and a guest only sees a note and fetches nothing.
const assert = require('node:assert/strict');
const { serve, scriptedPage, loadPlaywright, welcome, sessionOk } = require('./harness');
const games = require('../../games');
const { HATS, COLOURS, BACKS } = require('../../lib/shop');
const { chromium } = loadPlaywright();

const AV = ['🧙', '🧝', '🦊'];
function mkState() {
  const st = { coins: 150, equipped: null, owned: ['cap', COLOURS.find((c) => !['colour-boxtop', 'colour-baize'].includes(c.id)).id], earnedToday: 30, colour: null };
  st.view = () => ({ ok: true, coins: st.coins, equipped: st.equipped, earnedToday: st.earnedToday, dailyCap: 100, wear: { colour: st.colour || null, back: st.back || null }, hats: HATS.map((h) => ({ ...h, owned: st.owned.includes(h.id) })), colours: COLOURS.map((c) => ({ ...c, owned: st.owned.includes(c.id) })), backs: BACKS.map((b) => ({ ...b, owned: st.owned.includes(b.id) })) });
  return st;
}

(async () => {
  const st = mkState();
  const srv = await serve({
    'GET /api/auth/session': () => sessionOk({ welcome: false }),
    'GET /api/me/shop': () => st.view(),
    'POST /api/me/shop/buy': ({ body }) => {
      const { item: hat } = JSON.parse(body); const h = HATS.find((x) => x.id === hat);
      if (!h || st.owned.includes(hat)) return { __status: 409, body: { ok: false, error: 'You already own this hat.' } };
      if (st.coins < h.price) return { __status: 402, body: { ok: false, error: `You need ${h.price - st.coins} more coins for this hat.` } };
      st.coins -= h.price; st.owned.push(hat); return st.view();
    },
    'POST /api/me/shop/equip': ({ body }) => { const { kind, id: hat } = JSON.parse(body); if (kind === 'colour') { if (hat && !st.owned.includes(hat)) return { __status: 403, body: { ok: false, error: 'Buy this colour first.' } }; st.colour = hat; return { ok: true }; } if (hat && !st.owned.includes(hat)) return { __status: 403, body: { ok: false, error: 'Buy this hat first.' } }; st.equipped = hat; return { ok: true, hat }; },
  });
  const browser = await chromium.launch();
  let failed = 0;
  const run = async (name, fn) => { try { await fn(); console.log('  ok  ' + name); } catch (e) { failed++; console.error('FAIL ' + name + '\n' + (e.stack || e)); } };
  try {
    const { page, ctx } = await scriptedPage(browser, { viewport: { width: 320, height: 700 }, messages: [welcome({ id: 'me', name: 'Aarav', games: games.list(), avatar: '🧙', avatars: AV })] });
    await page.goto(srv.url + '/#wardrobe');
    await page.waitForSelector('.wd-hats li', { timeout: 8000 });
    const coins = () => page.locator('.wd-coins b').textContent();
    const card = (id) => page.locator(`.wd-hat:has([data-item="${id}"])`);

    await run('shows the balance, every hat, and the earning rule', async () => {
      assert.equal(await coins(), '150');
      assert.equal(await page.locator(".wd-hats").first().locator("li").count(), HATS.length);
      assert.match(await page.locator('.wd-shop .hint').first().textContent(), /10 coins.*finish.*10 more.*100 a day \(30 so far today\)/);
    });
    await run('colours and card backs are sold in their own sections, with a preview each', async () => {
      assert.equal(await page.locator('.wd-hats').count(), 3);
      assert.equal(await page.locator('.wd-hats').nth(1).locator('li').count(), COLOURS.length);
      assert.equal(await page.locator('.wd-hats').nth(2).locator('li').count(), BACKS.length);
      assert.equal(await page.locator('.wd-hats').nth(1).locator('.wd-sw').count(), COLOURS.length);
      assert.equal(await page.locator('.wd-hats').nth(2).locator('.wd-back').count(), BACKS.length);
      assert.match(await page.locator('.wd-shop .hint').first().textContent(), /first win each day/);
    });
    await run('a hat that costs more than the balance cannot be bought; an affordable one can', async () => {
      assert.equal(await page.locator('[data-act="shopBuy"][data-item="crown"]').count(), 0);
      assert.equal(await page.locator('.wd-hat [data-act="shopSave"][data-item="crown"]').count(), 1, 'it can be saved for instead');
      await page.click('[data-act="shopBuy"][data-item="beanie"]');
      await page.waitForFunction(() => document.querySelector('.wd-coins b')?.textContent === '90', null, { timeout: 5000 });
      assert.match(await card('beanie').locator('.wd-price').textContent(), /Owned/);
      assert.ok(page.url().includes('wardrobe'));
    });
    await run('wearing a hat puts it on the character and Take off removes it', async () => {
      await page.focus('[data-act="shopWear"][data-item="beanie"]');
      await page.keyboard.press('Enter');
      await page.waitForSelector('[data-act="shopWear"][data-item=""]', { timeout: 5000 });
      assert.equal(await page.evaluate(() => document.activeElement && document.activeElement.dataset.act + ':' + document.activeElement.dataset.item), 'shopWear:', 'keyboard focus stays on the Take off button');
      assert.equal(await page.locator('.v2-me .tvav').first().evaluate((el) => el.outerHTML), await page.evaluate(() => { const d = document.createElement('div'); d.innerHTML = window.TvAvatars.svg('🧙', 'Aarav', 'beanie'); return d.firstElementChild.outerHTML; }), 'the account avatar wears the hat');
      assert.match(await page.locator('.wd-hat:has-text("Red beanie") .wd-price').textContent(), /Wearing/);
      await page.click('[data-act="shopWear"][data-item=""]');
      await page.waitForFunction(() => !document.querySelector('[data-act="shopWear"][data-item=""]'), null, { timeout: 5000 });
    });

    await run('taking off a bought colour goes back to the free default palette and focuses its Wear button', async () => {
      const paid = COLOURS.find((c) => !['colour-boxtop', 'colour-baize'].includes(c.id));
      await page.click(`[data-act="shopWear"][data-kind="colour"][data-item="${paid.id}"]`);
      await page.waitForSelector(`[data-act="shopWear"][data-kind="colour"][data-item=""]`, { timeout: 5000 });
      assert.equal(await page.evaluate(() => document.documentElement.getAttribute('data-palette')), paid.id.slice(7), 'the bought colour is worn');
      await page.click(`[data-act="shopWear"][data-kind="colour"][data-item=""]`);
      await page.waitForFunction(() => !document.querySelector('[data-act="shopWear"][data-kind="colour"][data-item=""]'), null, { timeout: 5000 });
      assert.equal(await page.evaluate(() => document.documentElement.getAttribute('data-palette')), 'baize', 'taking it off restores the free default');
      assert.equal(await page.evaluate(() => localStorage.getItem('tv_palette')), 'baize', 'the choice on this device is the default too');
      assert.equal(await page.evaluate(() => document.activeElement && document.activeElement.dataset.item), paid.id, 'focus goes to the Wear button of the colour just taken off');
    });
    await run('a bought colour taken off on another device is not kept here when the shop reloads', async () => {
      const paid = COLOURS.find((c) => !['colour-boxtop', 'colour-baize'].includes(c.id));
      await page.click(`[data-act="shopWear"][data-kind="colour"][data-item="${paid.id}"]`);
      await page.waitForSelector(`[data-act="shopWear"][data-kind="colour"][data-item=""]`, { timeout: 5000 });
      assert.equal(await page.evaluate(() => document.documentElement.getAttribute('data-palette')), paid.id.slice(7), 'the bought colour is worn');
      st.colour = null; // taken off on another device
      await page.evaluate(() => { location.hash = '#home'; });
      await page.waitForFunction(() => document.documentElement.getAttribute('data-palette') === 'baize' || !document.querySelector('.wd-hats'), null, { timeout: 5000 });
      await page.evaluate(() => { location.hash = '#wardrobe'; });
      await page.waitForSelector('.wd-hats li', { timeout: 8000 });
      await page.waitForFunction(() => document.documentElement.getAttribute('data-palette') === 'baize', null, { timeout: 5000 });
      assert.equal(await page.evaluate(() => document.documentElement.getAttribute('data-palette')), 'baize', 'the free default is shown, not the colour the account no longer wears');
    });
    await run("the server's refusal is shown, and the balance does not change", async () => {
      // the page still thinks it can afford it: the balance changes on the server behind its back
      st.coins = 150;
      await page.evaluate(() => { location.hash = '#home'; });
      await page.waitForFunction(() => !document.querySelector('.wd-hats'));
      await page.evaluate(() => { location.hash = '#wardrobe'; });
      await page.waitForFunction(() => document.querySelector('.wd-coins b')?.textContent === '150');
      st.coins = 10;
      await page.click('.wd-hat [data-act="shopBuy"][data-item="chef"]');
      await page.waitForSelector('.wd-shop .hint.err', { timeout: 5000 });
      assert.match(await page.locator('.wd-shop .hint.err').textContent(), /more coins/);
    });
    await run('no sideways scroll at 320px and the shop buttons are tappable', async () => {
      assert.ok((await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)) <= 0);
      const small = await page.evaluate(() => [...document.querySelectorAll('.wd-hat .btn:not([disabled])')].filter((b) => b.getBoundingClientRect().height < 40).length);
      assert.equal(small, 0);
    });
    await ctx.close();

    for (const phase of ['load', 'buy', 'wear', 'followup', 'error']) {
      await run(`a delayed ${phase} response cannot cross a logout and new sign-in`, async () => {
        let release, started;
        const held = new Promise((resolve) => { release = resolve; });
        const requested = new Promise((resolve) => { started = resolve; });
        let getCount = 0;
        const old = mkState(); old.equipped = 'cap';
        const next = mkState(); next.coins = 77; next.owned = []; next.equipped = null;
        let signedIn = true;
        const s = await serve({
          'GET /api/auth/session': () => signedIn ? sessionOk({ welcome: false }) : { ok: true, authenticated: false },
          'POST /api/auth/logout': () => { signedIn = false; return { ok: true }; },
          'POST /api/auth/login': () => { signedIn = true; return { ok: true, requiresVerification: false, player: { id: 'next', display_name: 'Next', username: 'next', avatar: '🧙', email_verified: true } }; },
          'GET /api/me/shop': async () => {
            getCount++;
            if ((phase === 'load' && getCount === 1) || (phase === 'followup' && getCount === 2)) { started(); await held; return old.view(); }
            return getCount === 1 ? old.view() : next.view();
          },
          'POST /api/me/shop/buy': async () => { started(); await held; return phase === 'error' ? { __status: 409, body: { ok: false, error: 'Old account error' } } : old.view(); },
          'POST /api/me/shop/equip': async () => { if (phase === 'wear') { started(); await held; } return { ok: true, hat: 'cap' }; },
        });
        const p = await scriptedPage(browser, { viewport: { width: 1280, height: 800 }, messages: [welcome({ id: 'me', name: 'Aarav', games: games.list(), avatar: '🧙', avatars: AV })] });
        try {
          await p.page.goto(s.url + '/#wardrobe');
          await p.page.waitForSelector('.wd-shop');
          if (phase !== 'load') {
            await p.page.waitForSelector('.wd-hats');
            await p.page.click(phase === 'wear' || phase === 'followup' ? '[data-act="shopWear"][data-item=""]' : '[data-act="shopBuy"][data-item="beanie"]');
          }
          await Promise.race([requested, new Promise((_, reject) => setTimeout(() => reject(new Error(`no delayed ${phase} request; GETs: ${getCount}`)), 8000))]);
          await p.page.evaluate(() => { document.querySelector('[data-act="toggleMenu"]').click(); document.querySelector('[data-act="logout"]').click(); });
          await p.page.waitForSelector('[data-act="showLogin"]');
          await p.page.click('[data-act="showLogin"]');
          await p.page.fill('#loginEmail', 'next@example.test');
          await p.page.fill('#loginPassword', 'password');
          await p.page.click('#loginForm [type="submit"]');
          await p.page.waitForFunction(() => window.__sent.filter((m) => m.t === 'hello').length >= 2);
          await p.page.waitForTimeout(50);
          await p.page.evaluate((w) => window.__push(w), welcome({ id: 'next', name: 'Next', games: games.list(), avatar: '🧙', avatars: AV }));
          await p.page.waitForSelector('[data-act="openWardrobePage"]');
          await p.page.locator('.v2-nav [data-act="openWardrobePage"]').click();
          await p.page.waitForFunction(() => document.querySelector('.wd-coins b')?.textContent === '77');
          const before = getCount;
          release();
          await p.page.waitForTimeout(200);
          assert.equal(await p.page.locator('.wd-coins b').textContent(), '77');
          assert.equal(await p.page.locator('.wd-hat.on').count(), 0);
          assert.equal(await p.page.locator('.wd-shop .hint.err').count(), 0);
          if (phase === 'wear') assert.equal(getCount, before, 'stale equip does not start a follow-up GET');
        } finally { release(); await p.ctx.close(); s.server.close(); }
      });
    }

    await run('the fitting room: trying on sends nothing, sets and the weekly offer show their price, and a set can be bought and worn', async () => {
      const L = require('../../lib/shop');
      const own = ['chef'], worn = { hat: null }; let purse = 400; const sent = [];
      const at = Date.UTC(2026, 11, 29), list = (items) => items.map((i) => { const price = L.priceOf(i, at); return { ...i, price, ...(price < i.price ? { was: i.price } : {}), owned: own.includes(i.id) }; });
      const full = () => ({ ok: true, coins: purse, equipped: worn.hat, wear: { ...worn }, earnedToday: 0, dailyCap: 100, hats: list(L.HATS), colours: list(L.COLOURS), backs: list(L.BACKS), outfits: list(L.OUTFITS), dice: list(L.DICE), pawns: list(L.PAWNS), cheers: list(L.CHEERS), tops: list(L.TOPS),
        sets: L.SETS.map((x) => { const p = L.setPrice(x, own); return { ...x, price: p.price, was: p.was, left: p.missing.length, owned: !p.missing.length }; }), weekly: L.weekly(at) });
      const s = await serve({
        'GET /api/auth/session': () => sessionOk({ welcome: false }), 'GET /api/me/shop': full,
        'POST /api/me/shop/buy': ({ body }) => { const { item } = JSON.parse(body); sent.push(item); const x = L.SET_BY_ID.get(item), p = L.setPrice(x, own); purse -= p.price; own.push(...p.missing); return full(); },
        'POST /api/me/shop/equip': ({ body }) => { const { kind, id } = JSON.parse(body); sent.push(kind + ':' + id); worn[kind] = id; return { ok: true, kind, id }; },
      });
      const p = await scriptedPage(browser, { viewport: { width: 390, height: 800 }, messages: [welcome({ id: 'me', name: 'Aarav', games: games.list(), avatar: '🧙', avatars: AV })] });
      try {
        const pg = p.page;
        await pg.goto(s.url + '/#wardrobe'); await pg.waitForSelector('.wd-set');
        assert.equal(await pg.locator('.wd-set').count(), L.SETS.length);
        assert.equal(await pg.locator('.wd-shelf .wd-hats li').count(), L.ITEM_BY_ID.size, 'every item is on a shelf');
        assert.match(await pg.locator('.wd-week').textContent(), new RegExp(`${L.weekly(at).price} coins instead of ${L.weekly(at).was}`));
        const doll = () => pg.locator('.wd-fit-stage').innerHTML();
        await pg.click('[data-act="shopTry"][data-item="wear-cape"]');
        assert.match(await doll(), /wear-cape/); assert.match(await pg.locator('.wd-fit [role="status"]').textContent(), /Hero cape/);
        assert.equal(await pg.evaluate(() => document.activeElement.dataset.item), 'wear-cape', 'focus stays on what was tapped');
        await pg.click('[data-act="shopTry"][data-item="dice-gold"]');
        assert.match(await doll(), /wear-cape[\s\S]*data-dice="gold"/, 'things tried on add up');
        await pg.click('[data-act="shopTryClear"]');
        assert.doesNotMatch(await doll(), /wear-cape|data-dice/);
        assert.deepEqual(sent, [], 'trying on is only on this screen');
        await pg.click('[data-act="shopTry"][data-item="cheer-coins"]'); await pg.waitForSelector('.cheer-try .cheer-coins i', { state: 'attached' });
        await pg.click('.wd-set [data-act="shopBuy"][data-item="set-chef"]');
        await pg.waitForSelector('.wd-set [data-act="shopWearSet"][data-item="set-chef"]');
        assert.equal(await pg.locator('.wd-coins b').textContent(), String(purse)); assert.ok(purse < 400);
        await pg.click('.wd-set [data-act="shopWearSet"][data-item="set-chef"]');
        await pg.waitForFunction(() => document.documentElement.getAttribute('data-back') === 'checks');
        assert.deepEqual(sent, ['set-chef', 'hat:chef', 'outfit:wear-apron', 'back:back-checks']);
        assert.match(await pg.locator('.v2-me').innerHTML(), /hat-chef[\s\S]*|wear-apron/);
        assert.ok((await pg.evaluate(() => document.documentElement.scrollWidth - innerWidth)) <= 0, 'no sideways scroll');
      } finally { await p.ctx.close(); s.server.close(); }
    });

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
    await run('Settings opened before the shop loads unlocks the owned colours when the shop arrives', async () => {
      let release, started;
      const held = new Promise((resolve) => { release = resolve; });
      const requested = new Promise((resolve) => { started = resolve; });
      let first = true;
      const st2 = mkState();
      const s = await serve({
        'GET /api/auth/session': () => sessionOk({ welcome: false }),
        'GET /api/me/shop': async () => { if (first) { first = false; started(); await held; } return st2.view(); },
      });
      const p = await scriptedPage(browser, { viewport: { width: 1280, height: 800 }, messages: [welcome({ id: 'me', name: 'Aarav', games: games.list(), avatar: '🧙', avatars: AV })] });
      try {
        await p.page.goto(s.url + '/');
        await Promise.race([requested, new Promise((_, reject) => setTimeout(() => reject(new Error('the shop was not requested')), 8000))]);
        await p.page.evaluate(() => { document.querySelector('[data-act="toggleMenu"]').click(); document.querySelector('[data-act="openSettings"]').click(); });
        await p.page.waitForSelector('#modal-overlay [aria-label="Table themes"]', { timeout: 5000 });
        const paid = COLOURS.find((c) => !['colour-boxtop', 'colour-baize'].includes(c.id)).id.slice(7);
        assert.equal(await p.page.locator(`#modal-overlay [data-modal-act="openShop"][data-theme="${paid}"]`).count(), 1, 'locked colours link to the Shop while the shop has not arrived');
        release();
        await p.page.waitForFunction((id) => { const b = document.querySelector(`#modal-overlay [data-modal-act="setTheme"][data-theme="${id}"]`); return b && !b.disabled; }, paid, { timeout: 5000 });
        assert.equal(await p.page.locator(`#modal-overlay [data-modal-act="setTheme"][data-theme="${paid}"]`).isDisabled(), false, 'owned colour unlocked once the shop arrives');
      } finally { release(); await p.ctx.close(); s.server.close(); }
    });
  } finally { await browser.close(); srv.server.close(); }
  process.exit(failed ? 1 : 0);
})();
