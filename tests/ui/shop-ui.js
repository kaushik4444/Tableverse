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
        let signedIn = true, second = false;
        const s = await serve({
          'GET /api/auth/session': () => signedIn ? sessionOk({ welcome: false }) : { ok: true, authenticated: false },
          'POST /api/auth/logout': () => { signedIn = false; return { ok: true }; },
          'POST /api/auth/login': () => { signedIn = second = true; return { ok: true, requiresVerification: false, player: { id: 'next', display_name: 'Next', username: 'next', avatar: '🧙', email_verified: true } }; },
          'GET /api/me/shop': async () => {
            getCount++;
            if ((phase === 'load' && getCount === 1) || (phase === 'followup' && getCount === 2)) { started(); await held; return old.view(); }
            return second ? next.view() : old.view(); // by account, not by count: a page may ask twice while it starts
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

    await run('a table theme can be seen everywhere before it is bought; putting it back, leaving the Shop and reloading all undo it', async () => {
      const L = require('../../lib/shop'); const sent = [];
      const list = (items) => items.map((i) => ({ ...i, owned: false }));
      const own = [], worn = { colour: null };
      const full = () => ({ ok: true, coins: 190, equipped: null, wear: { ...worn }, earnedToday: 0, dailyCap: 100, hats: list(L.HATS), moves: list(L.MOVES), colours: L.COLOURS.map((c) => ({ ...c, owned: own.includes(c.id) })), backs: list(L.BACKS), dice: list(L.DICE), pawns: list(L.PAWNS), tops: list(L.TOPS), cheers: list(L.CHEERS) });
      const s = await serve({
        'GET /api/auth/session': () => sessionOk({ welcome: false }), 'GET /api/me/shop': full,
        'POST /api/me/shop/buy': ({ body }) => { const { item } = JSON.parse(body); sent.push(item); own.push(item); return full(); },
        'POST /api/me/shop/equip': ({ body }) => { const { kind, id } = JSON.parse(body); sent.push(kind + ':' + id); worn[kind] = id; return { ok: true, kind, id }; },
      });
      const p = await scriptedPage(browser, { viewport: { width: 390, height: 800 }, messages: [welcome({ id: 'me', name: 'Aarav', games: games.list(), avatar: '🧙', avatars: AV })] });
      try {
        const pg = p.page;
        const look = () => pg.evaluate(() => { const r = document.documentElement; return [r.dataset.palette, r.dataset.theme || 'dark', r.dataset.top || '', r.dataset.back || '', localStorage.getItem('tv_palette') || ''].join(' '); });
        const face = (id) => `.wd-shelf [data-act="shopTry"][data-item="${id}"]`;
        const tap = async (id) => {
          await pg.evaluate((q) => document.querySelector(q).scrollIntoView({ block: 'center', behavior: 'instant' }), face(id));
          const y = (await pg.locator(face(id)).boundingBox()).y;
          await pg.click(face(id));
          assert.ok(Math.abs((await pg.locator(face(id)).boundingBox()).y - y) <= 1, `${id} stays under the finger`);
        };
        await pg.goto(s.url + '/#wardrobe'); await pg.waitForSelector('.wd-hats li');
        assert.equal(await look(), 'baize dark   ');
        await tap('colour-sage');
        assert.equal(await look(), 'sage light   ', 'shown on the whole page, and not saved');
        assert.equal(await pg.getAttribute(face('colour-sage'), 'aria-pressed'), 'true');
        assert.match(await pg.locator('.wd-fit [role="status"]').textContent(), /Sage mist.*30 more to go/s);
        await tap('top-marble'); await tap('back-sunburst');
        assert.equal(await look(), 'sage light marble sunburst ', 'things tried on add up');

        await pg.click('[data-act="shopTable"]'); await pg.waitForSelector('.tp .pt');
        const box = await pg.evaluate(() => {
          const q = (x) => [...document.querySelectorAll('.tp ' + x)], r = (e) => e.getBoundingClientRect(), hit = (a, b) => a.left < b.right - 2 && b.left < a.right - 2 && a.top < b.bottom - 2 && b.top < a.bottom - 2;
          const things = [...q('.tp-cards'), ...q('.tp-pawns'), ...q('.tp-dice')].map(r), seats = q('.pseat .av').map(r), frame = r(document.querySelector('.tp'));
          return { covered: things.some((a, i) => things.some((b, j) => i < j && hit(a, b)) || seats.some((b) => hit(a, b))), out: [...things, ...seats].some((b) => b.left < frame.left || b.right > frame.right || b.top < frame.top || b.bottom > frame.bottom), seats: seats.length, act: document.querySelectorAll('.tp [data-act], .tp button').length };
        });
        assert.deepEqual(box, { covered: false, out: false, seats: 4, act: 0 }, 'every piece can be seen, and the picture has nothing to press');
        assert.equal(await pg.locator('[data-modal-act="previewBuy"]').count(), 1, 'the last thing tried can be bought from there');
        await pg.keyboard.press('Escape');
        assert.equal(await pg.evaluate(() => document.activeElement.dataset.act), 'shopTable', 'focus returns to the button');

        await pg.click('[data-act="shopTryClear"]');
        assert.equal(await look(), 'baize dark   ', 'put back');
        await tap('colour-oxblood');
        await pg.click('.v2-bar [data-act="goHome"]');
        await pg.waitForFunction(() => document.documentElement.dataset.palette === 'baize', null, { timeout: 3000 });
        await pg.click('.v2-bar [data-act="openWardrobePage"]'); await pg.waitForSelector('.wd-hats li');
        assert.equal(await pg.locator('.wd-fit.trying').count(), 0, 'leaving the Shop ends the try-on');
        await tap('colour-oxblood'); await pg.reload(); await pg.waitForSelector('.wd-hats li');
        assert.equal(await look(), 'baize dark   ', 'a reload does not keep it');
        assert.deepEqual(sent, [], 'nothing was sent');

        // a locked theme in Settings opens the Shop with that theme on
        await pg.evaluate(() => { document.querySelector('[data-act="toggleMenu"]').click(); document.querySelector('[data-act="openSettings"]').click(); });
        await pg.click('#modal-overlay [data-modal-act="openShop"][data-theme="gabardine"]');
        await pg.waitForFunction(() => document.documentElement.dataset.palette === 'gabardine' && document.querySelector('.wd-fit.trying'), null, { timeout: 5000 });

        // bought from the table view, then worn: only now it is kept
        await pg.click('[data-act="shopTable"]'); await pg.click('[data-modal-act="previewBuy"]');
        await pg.waitForSelector('.wd-fit [data-act="shopWear"][data-item="colour-gabardine"]');
        await pg.click('.wd-fit [data-act="shopWear"][data-item="colour-gabardine"]');
        await pg.waitForFunction(() => localStorage.getItem('tv_palette') === 'gabardine', null, { timeout: 5000 });
        assert.deepEqual(sent, ['colour-gabardine', 'colour:colour-gabardine']);
        assert.equal(await pg.locator('.wd-fit.trying').count(), 0, 'what is worn is no longer being tried');
        await pg.click('.v2-bar [data-act="goHome"]'); await pg.waitForTimeout(200);
        assert.match(await look(), /^gabardine /, 'and it stays');
      } finally { await p.ctx.close(); s.server.close(); }
    });
    await run('the fitting room: trying on sends nothing, sets and the weekly offer show their price, and a set can be bought and worn', async () => {
      const L = require('../../lib/shop');
      const own = ['chef'], worn = { hat: null }; let purse = 400; const sent = [];
      const at = Date.UTC(2026, 11, 29), list = (items) => items.map((i) => { const price = L.priceOf(i, at); return { ...i, price, ...(price < i.price ? { was: i.price } : {}), owned: own.includes(i.id) }; });
      const full = () => ({ ok: true, coins: purse, equipped: worn.hat, wear: { ...worn }, earnedToday: 0, dailyCap: 100, hats: list(L.HATS), moves: list(L.MOVES), colours: list(L.COLOURS), backs: list(L.BACKS), outfits: list(L.OUTFITS), dice: list(L.DICE), pawns: list(L.PAWNS), cheers: list(L.CHEERS), tops: list(L.TOPS), chars: list(L.CHARS),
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
