'use strict';
// The open-tables card offers Rejoin for a seat the viewer can still reclaim, the same as the banner, and Spectate otherwise.
const assert = require('node:assert/strict');
const { serve, scriptedPage, loadPlaywright, sessionOk, welcome } = require('./harness');
const games = require('../../games');
const { chromium } = loadPlaywright();

const table = { code: 'FPMXVX', gameId: 'poker', host: 'Kaushik', members: 5, seats: 5, status: 'playing' };

(async () => {
  const { server, url } = await serve({ 'GET /api/auth/session': () => sessionOk() });
  const browser = await chromium.launch();
  let failed = 0;
  const check = async (name, fn) => { try { await fn(); console.log('  ok  ' + name); } catch (e) { failed++; console.error('FAIL  ' + name + '\n' + e.stack); } };
  const open = (rejoin) => scriptedPage(browser, {
    messages: [welcome({ id: 'a', name: 'Ann', games: games.list(), ice: [] }), { t: 'tables', tables: [table], rejoin }],
  });

  await check('a seat the viewer can reclaim shows Rejoin on the open table, not Spectate', async () => {
    const { page, ctx } = await open([{ gameId: 'poker', code: table.code, paused: true, canReclaim: true }]);
    try {
      await page.goto(url + '/');
      const btn = page.locator(`.public-table button[data-code="${table.code}"]`);
      await btn.waitFor({ timeout: 8000 });
      assert.equal((await btn.textContent()).trim(), 'Rejoin');
      assert.equal(await btn.getAttribute('data-act'), 'rejoin');
    } finally { await ctx.close(); }
  });

  await check('a playing table the viewer has no seat at still shows Spectate', async () => {
    const { page, ctx } = await open([]);
    try {
      await page.goto(url + '/');
      const btn = page.locator(`.public-table button[data-code="${table.code}"]`);
      await btn.waitFor({ timeout: 8000 });
      assert.equal((await btn.textContent()).trim(), 'Spectate');
      assert.equal(await btn.getAttribute('data-act'), 'joinPublic');
    } finally { await ctx.close(); }
  });

  await browser.close(); server.close();
  console.log(failed ? `\nopen tables rejoin UI: ${failed} failed` : '\nopen tables rejoin UI: all passed');
  process.exitCode = failed ? 1 : 0;
})();
