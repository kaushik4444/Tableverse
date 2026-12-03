'use strict';
// Each chat message shows when it was sent, in the viewer's time zone, with the full date in its tooltip.
const assert = require('node:assert/strict');
const { serve, scriptedPage, loadPlaywright, sessionOk, welcome } = require('./harness');
const games = require('../../games');
const { chromium } = loadPlaywright();

(async () => {
  const { server, url } = await serve({ 'GET /api/auth/session': () => sessionOk() });
  const browser = await chromium.launch();
  const sentAt = Date.UTC(2026, 11, 3, 10, 30); // 10:30 UTC
  const { page, ctx } = await scriptedPage(browser, {
    messages: [
      welcome({ id: 'a', name: 'Ann', games: games.list(), ice: [] }),
      { t: 'pchatlog', messages: [{ mid: 'm1', id: 'p9', name: 'Cleo', avatar: '🦊', text: 'hello', ts: sentAt }] },
    ],
  });
  let failed = 0;
  try {
    await page.goto(url + '/');
    await page.click('.topbar [data-act="chat"][data-tab="public"]');
    const time = page.locator('#chat-list .msg-time').first();
    await time.waitFor({ timeout: 8000 });
    assert.equal(await time.getAttribute('datetime'), new Date(sentAt).toISOString(), 'the time carries the exact send instant');
    const shown = (await time.textContent()).trim();
    assert.match(shown, /\d{1,2}:\d{2}/, 'the time is shown as hours and minutes');
    // the expected text is formatted in the page, so it uses the browser's locale and time zone, not Node's
    const expected = await page.evaluate((ms) => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }), sentAt);
    assert.equal(shown, expected, 'the time matches the viewer time zone');
    console.log('  ok  each public chat message shows its send time');
  } catch (e) { failed++; console.error('FAIL  chat timestamps\n' + e.stack); }
  finally { await ctx.close(); }
  await browser.close(); server.close();
  console.log(failed ? '\nchat timestamps UI: failed' : '\nchat timestamps UI: all passed');
  process.exitCode = failed ? 1 : 0;
})();
