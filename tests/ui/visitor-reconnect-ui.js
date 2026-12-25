'use strict';
// The server's "no session" reply (authRequired with reason 'visitor') is not a request to log in when nobody was signed in:
// a visitor (home page, or after logging out) gets no login dialog. A player who was signed in whose session expired while the
// connection was down is still told so.
const assert = require('node:assert/strict');
const { serve, scriptedPage, loadPlaywright, closeOpenContexts, welcome } = require('./harness');
const games = require('../../games');
const { chromium } = loadPlaywright();

let passed = 0; let failed = 0;
async function test(name, fn) { try { await fn(); passed++; console.log('  ok  ' + name); } catch (e) { failed++; console.error('FAIL  ' + name + '\n' + e.stack); } }

const api = () => ({
  'GET /api/auth/session': () => ({ ok: true, authenticated: false, emailVerificationRequired: false, csrfToken: 'c' }),
  'GET /api/auth/csrf': () => ({ csrfToken: 'c' }),
  'GET /api/games': () => ({ ok: true, guestPlay: true, games: games.list().map((g) => ({ ...g, access: 'on', enabled: true })) }),
  'POST /api/auth/guest': () => ({ ok: true, guest: true, isGuest: true, role: 'guest', csrfToken: 'c', player: { id: 'ann', display_name: 'Ann', avatar: '🧙', is_anonymous: true }, expiresInHours: 72 }),
  'POST /api/auth/logout': () => ({ ok: true }),
});

// A guest visit: the page opens its connection the way a guest does ("Play as a guest" and a name).
async function guestVisit(browser, url) {
  const { page, ctx } = await scriptedPage(browser, { messages: [welcome({ id: 'ann', name: 'Ann', games: games.list(), ice: [], reactions: [] })] });
  await page.goto(url + '/');
  await page.waitForSelector('.game-tile', { timeout: 10000 });
  await page.locator('.game-tile:not(.is-locked)').first().click();
  await page.locator('.game-sheet [data-act="create"]').click();
  await page.waitForSelector('#auth-overlay [data-act="playAsGuest"]', { timeout: 8000 });
  await page.click('#auth-overlay [data-act="playAsGuest"]');
  await page.waitForSelector('#guestForm', { timeout: 4000 });
  await page.fill('#guestName', 'Ann');
  await page.click('#guestForm [type="submit"]');
  await page.waitForFunction(() => document.getElementById('auth-overlay') === null, null, { timeout: 6000 });
  await page.waitForTimeout(300);
  return { page, ctx };
}

(async () => {
  const { server, url } = await serve(api());
  const browser = await chromium.launch();

  await test('after logging out, the server\'s no-session reply does not open the login dialog', async () => {
    const { page, ctx } = await guestVisit(browser, url);
    await page.click('.v2-me');
    await page.click('[data-act="logout"]');
    await page.waitForTimeout(400);
    await page.evaluate(() => window.__push({ t: 'authRequired', reason: 'visitor', message: 'Please log in to play.' }));
    await page.waitForTimeout(400);
    assert.equal(await page.locator('#auth-overlay').count(), 0, 'no login dialog for a visitor');
    await ctx.close();
  });

  await test('a signed-in player whose session expired while disconnected is still asked to log in', async () => {
    const { page, ctx } = await guestVisit(browser, url);
    await page.evaluate(() => window.__push({ t: 'authRequired', reason: 'visitor', message: 'Your session is invalid or expired. Please log in again.' }));
    await page.waitForSelector('#auth-overlay', { timeout: 4000 });
    assert.match(await page.textContent('#auth-overlay'), /session is invalid or expired/);
    await ctx.close();
  });

  await closeOpenContexts(); await browser.close(); server.close();
  console.log(`\n${passed} visitor login-dialog tests passed, ${failed} failed`);
  process.exitCode = failed ? 1 : 0;
})();
