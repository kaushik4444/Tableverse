'use strict';
// Friend invites and special characters on the page: the link and who joined, a new friend's welcome gift, the note a link leaves until an
// account is made, and buying, playing as and picking a special character.
const assert = require('node:assert/strict');
const { serve, scriptedPage, loadPlaywright, sessionOk, welcome } = require('./harness');
const { chromium } = loadPlaywright();
const games = require('../../games');
const { CHARS } = require('../../lib/shop');

let passed = 0, failed = 0;
async function test(name, fn) { try { await fn(); passed++; console.log('  ok  ' + name); } catch (e) { failed++; console.error('FAIL  ' + name + '\n' + e.stack); } }
const SHOTS = process.env.SHOTS;
const rules = { games: 3, coins: 100, friendCoins: 50, max: 10, giftAt: 3, gift: { id: 'pet-maple', name: 'Maple, the red panda' } };
const person = (name, g, done) => ({ username: name.toLowerCase(), name, avatar: 'pet-fox', hat: null, outfit: null, move: null, done, games: g });
const view = (over = {}) => ({ rules, paid: 0, friends: [], welcome: null, ...over });

(async () => {
  const browser = await chromium.launch();
  const open = async ({ invites = view(), routes = {}, url = '/', viewport = { width: 390, height: 844 }, avatar = '🧙' } = {}) => {
    const srv = await serve({ 'GET /api/auth/session': () => { const s = sessionOk({ welcome: false }); s.player = { ...s.player, username: 'ann' }; return s; },
      'GET /api/me/invites': () => ({ ok: true, invites }), 'GET /api/me/friends': () => ({ ok: true, friends: [] }),
      'GET /api/me/friend-requests?direction=incoming': () => ({ ok: true, requests: [] }), 'GET /api/me/friend-requests?direction=outgoing': () => ({ ok: true, requests: [] }),
      'GET /api/me/table-invitations?direction=incoming': () => ({ ok: true, invitations: [] }), 'GET /api/me/table-invitations?direction=outgoing': () => ({ ok: true, invitations: [] }), ...routes });
    const { page, ctx } = await scriptedPage(browser, { viewport, messages: [welcome({ id: 'me', name: 'Ann', username: 'ann', games: games.list(), avatar, avatars: ['🧙', '🧝', 'pet-panda'] })] });
    await page.goto(srv.url + url);
    const shot = async (name, sel) => { if (SHOTS) { await page.waitForTimeout(500); const o = { path: `${SHOTS}/${name}-${viewport.width}.png` }; if (sel) await page.locator(sel).first().screenshot(o); else await page.screenshot(o); } };
    const fits = async () => assert.ok((await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)) <= 0, 'no sideways scroll');
    return { page, srv, shot, fits, done: async () => { await ctx.close(); srv.server.close(); } };
  };
  await Promise.all([
    ...[320, 1280].map((width) => test(`the card has this account's link, the rail and the friends who joined, at ${width}px`, async () => {
      const o = await open({ url: '/#friends', viewport: { width, height: 800 }, invites: view({ paid: 1, friends: [person('Bo', 3, true), person('Cy', 1, false)] }) });
      await o.page.waitForSelector('.invites');
      assert.equal(await o.page.inputValue('.iv-link input'), `${o.srv.url}/?from=ann`);
      const text = await o.page.textContent('.invites');
      assert.match(text, /3 games with other people, you get 100 coins and they get 50/); assert.match(text, /Bring 2 more and you can play as Maple, the red panda/); assert.match(text, /Bo\s*Settled in/); assert.match(text, /Cy\s*1 of 3 games/);
      assert.equal(await o.page.locator('.invites .ch-rail i.in').count(), 1);
      await o.fits(); await o.shot('card', '.invites');
      await o.page.evaluate(() => { Object.defineProperty(navigator, 'share', { value: undefined, configurable: true }); Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (t) => { window.__copied = t; } }, configurable: true }); });
      await o.page.click('[data-act="inviteShare"]');
      await o.page.waitForFunction(() => window.__copied);
      assert.equal(await o.page.evaluate(() => window.__copied), `${o.srv.url}/?from=ann`);
      await o.done();
    })),
    ...[360, 1280].map((width) => test(`the menu and the Shop lead to the link, at ${width}px`, async () => {
      const shop = () => ({ ok: true, coins: 40, equipped: null, wear: {}, earnedToday: 0, dailyCap: 100, hats: [], colours: [], backs: [], chars: CHARS.map((c) => ({ ...c, owned: false })), rules: { game: 10, win: 10, firstWinBonus: 10 } });
      const o = await open({ viewport: { width, height: 800 }, routes: { 'GET /api/me/shop': shop } }), p = o.page;
      await p.waitForSelector('[data-act="toggleMenu"]'); await p.waitForTimeout(400); await p.click('[data-act="toggleMenu"]');
      assert.match(await p.textContent('.menu [data-act="openInvite"]'), /Invite a friend\s*100 coins/); await o.shot('menu');
      await p.click('.menu [data-act="openInvite"]'); await p.waitForFunction(() => document.activeElement && document.activeElement.dataset.act === 'inviteShare');
      await p.goto(o.srv.url + '/#wardrobe'); await p.reload(); await p.waitForSelector('.iv-shop'); assert.match(await p.textContent('.iv-shop'), /100 coins for every friend you bring/); await o.fits(); await o.shot('shop-invite');
      await p.click('.iv-shop [data-act="openInvite"]'); await p.waitForSelector('.friends-page .invites'); await o.done();
    })),
    test('Profile, Account: the devices that stay signed in, and signing one out', async () => {
      const dev = (id, label, current) => ({ id, label, current, addedAt: '2026-12-01T10:00:00Z', usedAt: '2026-12-20T10:00:00Z' }); let list = [dev('d1', 'Chrome on Linux', true), dev('d2', 'Safari on iOS', false)]; const sent = [];
      const o = await open({ url: '/#profile', routes: { 'GET /api/auth/devices': () => ({ ok: true, devices: list }), 'POST /api/auth/devices/forget': ({ body }) => { sent.push(JSON.parse(body)); list = [list[0]]; return { ok: true, devices: list }; },
        'GET /api/me/profile': () => ({ ok: true, profile: { username: 'ann', displayName: 'Ann', email: null, leaderboardOptIn: false, avatar: '🧙' }, stats: { played: 0, wins: 0, perGame: [], streak: { best: 0 }, progress: { account: { level: 1 } }, totals: {} }, achievements: [] }) } }), p = o.page;
      await p.click('[data-act="profileTab"][data-tab="account"]'); await p.waitForSelector('.dev-list'); assert.equal(await p.locator('.dev-list .setting-row').count(), 2); assert.equal(await p.locator('[data-act="forgetDevice"]').count(), 1, 'not for this device'); await o.fits(); await o.shot('devices', '.account-list');
      await p.click('[data-act="forgetDevice"]'); await p.waitForFunction(() => document.querySelectorAll('.dev-list .setting-row').length === 1); assert.deepEqual(sent, [{ id: 'd2' }]); await o.done();
    }),
    test('a link is remembered and sent once when there is an account; the welcome gift is on Home', async () => {
      const sent = []; let linked = false;
      const o = await open({ url: '/?from=Bo_1', routes: {
        'POST /api/me/invited': ({ body }) => { sent.push(JSON.parse(body)); linked = true; return { ok: true, games: 3, coins: 50 }; },
        'GET /api/me/invites': () => ({ ok: true, invites: view({ welcome: linked ? { by: 'Bo', games: 0 } : null }) }) } });
      await o.page.waitForSelector('.iv-welcome');
      assert.match(await o.page.textContent('.iv-welcome'), /50 coins are waiting for you\. Finish 3 games with other people, with Bo for example/);
      assert.deepEqual(sent, [{ from: 'bo_1' }]);
      assert.ok(!o.page.url().includes('from='), 'the address is clean again');
      assert.equal(await o.page.evaluate(() => localStorage.getItem('tv_invited_by')), null);
      await o.fits(); await o.shot('home', '.iv-welcome');
      await o.page.reload(); await o.page.waitForSelector('.iv-welcome');
      assert.equal(sent.length, 1);
      await o.done();
    }),
    test('an account that is not new drops the note quietly, and rubbish in the link is ignored', async () => {
      let asked = 0;
      const o = await open({ url: '/?from=bob', routes: { 'POST /api/me/invited': () => { asked++; return { __status: 409, body: { ok: false, error: 'Invite links are for new accounts.' } }; } } });
      await o.page.waitForFunction(() => localStorage.getItem('tv_invited_by') === null);
      await o.page.goto(o.srv.url + '/?from=' + encodeURIComponent('"><img src=x>')); await o.page.waitForSelector('.v2-me');
      assert.equal(await o.page.evaluate(() => localStorage.getItem('tv_invited_by')), null); assert.equal(asked, 1);
      await o.done();
    }),
    ...[320, 1280].map((width) => test(`a special character is tried on, bought and played as, and then stands in the picker, at ${width}px`, async () => {
      const st = { coins: 2600, own: [], char: null }, sent = [];
      const shop = () => ({ ok: true, coins: st.coins, equipped: null, wear: { char: st.char }, earnedToday: 0, dailyCap: 100, hats: [], colours: [], backs: [], chars: CHARS.map((c) => ({ ...c, owned: st.own.includes(c.id) })), rules: { game: 10, win: 10, firstWinBonus: 10 } });
      const o = await open({ url: '/#wardrobe', viewport: { width, height: 800 }, routes: { 'GET /api/me/shop': shop,
        'GET /api/me/profile': () => ({ ok: true, profile: { username: 'ann', displayName: 'Ann', email: null, leaderboardOptIn: false, avatar: st.char || '🧙' }, stats: { played: 0, wins: 0, perGame: [], streak: { best: 0 }, progress: { account: { level: 1 } }, totals: {} }, achievements: [] }),
        'POST /api/me/shop/buy': ({ body }) => { const c = CHARS.find((x) => x.id === JSON.parse(body).item); st.coins -= c.price; st.own.push(c.id); return shop(); },
        'POST /api/me/shop/equip': ({ body }) => { const b = JSON.parse(body); sent.push(b); st.char = b.id; return { ok: true, ...b }; } } });
      const p = o.page;
      await p.waitForSelector('#shelf-char li');
      assert.equal(await p.locator('#shelf-char li').count(), CHARS.length);
      assert.equal(await p.locator('[data-act="shopSave"][data-item="pet-goldmane"]').count(), 1, 'too dear: it can be saved for');
      await p.waitForFunction(() => /bringing 3 friends/.test(document.querySelector('#shelf-char .hint').textContent));
      await p.click('#shelf-char [data-act="shopTry"][data-item="pet-ember"]');
      assert.match(await p.locator('.wd-fit-stage .tvav').first().evaluate((e) => e.outerHTML), /pet-ember/);
      await o.fits(); await o.shot('shelf', '#shelf-char');
      await p.click('#shelf-char [data-act="shopBuy"][data-item="pet-ember"]');
      await p.waitForFunction(() => document.querySelector('.wd-coins b').textContent === '100');
      await p.click('#shelf-char [data-act="shopWear"][data-item="pet-ember"]');
      await p.waitForFunction(() => /This is you/.test(document.querySelector('#shelf-char li.on')?.textContent || ''));
      assert.deepEqual(sent, [{ kind: 'char', id: 'pet-ember' }]);
      assert.equal(await p.locator('#shelf-char [data-item=""]').count(), 0, 'nobody can be nobody');
      assert.match(await p.locator('.v2-me .tvav').first().evaluate((e) => e.outerHTML), /pet-ember/);
      await p.locator('.wd-head [data-act="openCharacter"]').click();
      await p.waitForSelector('.wd-pick[data-a="pet-ember"]');
      assert.equal(await p.getAttribute('.wd-pick[data-a="pet-ember"]', 'aria-pressed'), 'true');
      assert.equal(await p.locator('.wd-pick[data-a="pet-goldmane"]').count(), 0, 'what is not owned is not offered');
      await o.done();
    })),
  ]);
  await browser.close();
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
