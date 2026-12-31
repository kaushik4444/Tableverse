'use strict';
// A table link opened without an account: one sheet with the table and a name, and the new guest is seated without another question.
const assert = require('node:assert/strict');
const { serve, scriptedPage, loadPlaywright, welcome } = require('./harness');
const games = require('../../games');
const { chromium } = loadPlaywright();
let failed = 0;
const test = async (name, fn) => { try { await fn(); console.log('  ok  ' + name); } catch (e) { failed++; console.error('FAIL  ' + name + '\n' + (e.stack || e)); } };

(async () => {
  const list = games.list().map((g) => ({ ...g, access: g.id === 'chess' ? 'guests' : 'on', enabled: true }));
  let table = { code: 'ABCDEF', gameId: 'ludo', status: 'lobby', seats: 4, members: 1, humans: 1, host: 'Zoe', spectators: 0 }, guestPlay = true, live = false;
  const { server, url, calls } = await serve({
    'GET /api/auth/session': () => ({ ok: true, authenticated: false, csrfToken: 'x' }),
    'GET /api/games': () => ({ ok: true, gamesV: 'v1', games: list, tables: table ? [table] : [], guestPlay, guestHours: 72, privacyPublished: live, termsPublished: live, impressumPublished: false }),
    'POST /api/auth/guest': ({ body }) => ({ ok: true, guest: true, expiresInHours: 72, csrfToken: 'x', player: { id: 'me', name: JSON.parse(body).displayName || 'Guest', avatar: '🧙', isGuest: true } }),
  });
  const browser = await chromium.launch();
  const open = async (opts = {}) => {
    const flags = list.map((g) => [g.id, g.access, g.id !== 'chess', false]);
    const s = await scriptedPage(browser, { messages: [welcome({ role: 'guest', games: undefined, gamesV: 'v1', gameSwitches: flags, tables: table ? [table] : [] })], ...opts });
    await s.page.goto(url + '/#ABCDEF');
    return s;
  };
  const joins = (page) => page.evaluate(() => window.__sent.filter((m) => m.t === 'join'));

  await test('the sheet names the host, the game and the free seats, and one button seats the guest', async () => {
    const { page, ctx } = await open();
    await page.waitForSelector('.invite-sheet', { timeout: 8000 });
    assert.match(await page.textContent('.invite-sheet'), /Zoe wants you at the table[\s\S]*Ludo, 3 seats left/);
    await page.fill('#guestName', 'Mia'); await page.click('.invite-sheet [type="submit"]');
    await page.waitForFunction(() => window.__sent.some((m) => m.t === 'join'), null, { timeout: 8000 });
    const [j] = await joins(page);
    assert.equal(j.code, 'ABCDEF'); assert.equal(j.name, 'Mia'); assert.equal(j.via, 'link'); assert.equal(j.spectate, undefined);
    assert.equal(await page.locator('[data-join-mode]').count(), 0, 'no second question');
    assert.match(calls.find((c) => c.path === '/api/auth/guest').body, /Mia/);
    await ctx.close();
  });
  await test('a guest is told about the terms on both guest screens, only once the terms are live', async () => {
    for (live of [true, false]) {
      const { page, ctx } = await open();
      await page.waitForSelector('.invite-sheet', { timeout: 8000 });
      if (live) {
        await page.waitForSelector('.invite-sheet .auth-legal a[href="/terms"]', { timeout: 8000 });
        assert.match(await page.textContent('.invite-sheet .auth-legal'), /By playing as a guest you accept the Terms\./);
        await page.click('.invite-sheet [data-act="showLogin"]');
        await page.waitForSelector('.auth-sheet .auth-legal, #auth-overlay .auth-tabs');
        assert.match(await page.textContent('#auth-overlay .auth-legal'), /By creating an account you accept the Terms\./);
        await page.click('#auth-overlay [data-act="playAsGuest"]');
        await page.waitForSelector('.guest-sheet #guestName');
        assert.match(await page.textContent('.guest-sheet .auth-legal'), /By playing as a guest/);
      } else assert.equal(await page.locator('.auth-legal').count(), 0);
      await ctx.close();
    }
  });
  await test('the page names the game list it kept, and rebuilds it from the switches alone', async () => {
    const { page, ctx } = await open();
    await page.waitForSelector('.invite-sheet', { timeout: 8000 }); await page.click('.invite-sheet [type="submit"]');
    await page.waitForFunction(() => window.__sent.some((m) => m.t === 'join'), null, { timeout: 8000 });
    assert.equal((await page.evaluate(() => window.__sent.find((m) => m.t === 'hello'))).gamesV, 'v1');
    assert.equal(await page.locator('#gameGrid [data-game], #gameGrid .game-tile').count() > 5, true, 'the shelf is filled');
    await ctx.close();
  });
  await test('a table that is playing is watched, and the button says so', async () => {
    table = { ...table, status: 'playing' };
    const { page, ctx } = await open();
    await page.waitForSelector('.invite-sheet', { timeout: 8000 });
    assert.equal((await page.textContent('.invite-sheet [type="submit"]')).trim(), 'Watch the game');
    await page.click('.invite-sheet [type="submit"]');
    await page.waitForFunction(() => window.__sent.some((m) => m.t === 'join'), null, { timeout: 8000 });
    assert.equal((await joins(page))[0].spectate, true);
    await ctx.close();
  });
  for (const [name, set] of [
    ['a game that needs an account', () => { table = { ...table, status: 'lobby', gameId: 'chess' }; }],
    ['a private or closed table', () => { table = null; }],
    ['guest play switched off', () => { table = { code: 'ABCDEF', gameId: 'ludo', status: 'lobby', seats: 4, members: 1, humans: 1, host: 'Zoe', spectators: 0 }; guestPlay = false; }],
  ]) {
    await test(`${name}: the login sheet opens as before`, async () => {
      set();
      const { page, ctx } = await open();
      await page.waitForSelector('#auth-overlay .auth-sheet', { timeout: 8000 });
      assert.equal(await page.locator('.invite-sheet').count(), 0);
      await ctx.close();
    });
  }
  await browser.close(); server.close();
  console.log(failed ? `${failed} failed` : 'guest invite UI: all passed');
  process.exit(failed ? 1 : 0);
})();
