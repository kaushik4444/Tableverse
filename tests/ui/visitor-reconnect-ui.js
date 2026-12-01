'use strict';
// The server's "no session" reply (authRequired with reason 'visitor') does not open the login dialog: a visitor who is on the
// home page, or who has logged out, is not asked to log in. A session that expired while the player was in is still told so.
const assert = require('node:assert/strict');
const { serve, scriptedPage, loadPlaywright, closeOpenContexts } = require('./harness');
const games = require('../../games');
const { chromium } = loadPlaywright();

let passed = 0; let failed = 0;
async function test(name, fn) { try { await fn(); passed++; console.log('  ok  ' + name); } catch (e) { failed++; console.error('FAIL  ' + name + '\n' + e.stack); } }

const api = () => ({
  'GET /api/auth/session': () => ({ ok: true, authenticated: false, emailVerificationRequired: false, csrfToken: 'c' }),
  'GET /api/auth/csrf': () => ({ csrfToken: 'c' }),
  'GET /api/games': () => ({ ok: true, guestPlay: true, games: games.list().map((g) => ({ ...g, access: 'on', enabled: true })) }),
  'POST /api/auth/guest': () => ({ ok: true, guest: true, isGuest: true, role: 'guest', csrfToken: 'c', player: { id: 'ann', display_name: 'Ann', avatar: '🧙', is_anonymous: true }, expiresInHours: 72 }),
});

// A visitor opens a connection the way a guest does ("Play as a guest"), then the server's reply to that connection is checked.
async function connectWith(browser, url, message) {
  const { page, ctx } = await scriptedPage(browser, { messages: [message] });
  await page.goto(url + '/');
  await page.waitForSelector('.game-card', { timeout: 10000 });
  await page.locator('[data-act="create"]:not([disabled])').first().click();
  await page.click('#auth-overlay [data-act="playAsGuest"]');
  await page.waitForSelector('#guestForm', { timeout: 4000 });
  await page.fill('#guestName', 'Ann');
  await page.click('#guestForm [type="submit"]');
  await page.waitForTimeout(1500);
  return { page, ctx };
}

(async () => {
  const { server, url } = await serve(api());
  const browser = await chromium.launch();

  await test('a visitor with no session is not shown the login dialog by the server reply', async () => {
    const { page, ctx } = await connectWith(browser, url, { t: 'authRequired', reason: 'visitor', message: 'Please log in to play.' });
    assert.equal(await page.locator('#auth-overlay').count(), 0, 'no login dialog for a visitor');
    await ctx.close();
  });

  await test('a session that expired still shows the login dialog', async () => {
    const { page, ctx } = await connectWith(browser, url, { t: 'authRequired', message: 'Your session is invalid or expired. Please log in again.' });
    await page.waitForSelector('#auth-overlay', { timeout: 4000 });
    assert.match(await page.textContent('#auth-overlay'), /session is invalid or expired/);
    await ctx.close();
  });

  await closeOpenContexts(); await browser.close(); server.close();
  console.log(`\n${passed} visitor login-dialog tests passed, ${failed} failed`);
  process.exitCode = failed ? 1 : 0;
})();
