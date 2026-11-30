'use strict';
// The win pop-up: the winner gets a confetti burst once per game; a player who lost gets the pop-up without it.
const assert = require('node:assert/strict');
const { serve, scriptedPage, loadPlaywright, tableMessages, sessionOk, closeOpenContexts } = require('./harness');
const { chromium } = loadPlaywright();

let passed = 0; let failed = 0;
async function test(name, fn) { try { await fn(); passed++; console.log('  ok  ' + name); } catch (e) { failed++; console.error('FAIL  ' + name + '\n' + e.stack); } }

/** A finished 2-player memory match with the given winners. */
function finished(winners) {
  const msgs = tableMessages('memorymatch', [{ name: 'Aarav' }, { name: 'Bo' }]);
  const room = msgs[1].room;
  room.status = 'finished';
  room.outcome = { id: 'o1', winners, sinceMs: 0, playMs: 0, xp: [] };
  return msgs;
}

(async () => {
  const { server, url } = await serve({ 'GET /api/auth/session': () => sessionOk() });
  const browser = await chromium.launch();
  const open = async (messages) => {
    const { page, ctx } = await scriptedPage(browser, { messages });
    await page.goto(url + '/');
    return { page, ctx };
  };

  await test('the winner sees the pop-up with a confetti burst', async () => {
    const { page, ctx } = await open(finished([{ id: 'me', name: 'Aarav' }]));
    await page.waitForSelector('.end-pop', { timeout: 12000 });
    assert.equal(await page.locator('.end-pop .confetti i').count(), 36);
    assert.match(await page.locator('.end-pop b').innerText(), /You won/);
    await ctx.close();
  });

  await test('a redraw does not add a second pop-up or a second burst', async () => {
    const { page, ctx } = await open(finished([{ id: 'me', name: 'Aarav' }]));
    await page.waitForSelector('.end-pop .confetti', { timeout: 12000 });
    for (let i = 0; i < 3; i++) { await page.evaluate((v) => window.__push({ t: 'latency', ms: v }), i); await page.waitForTimeout(150); }
    assert.equal(await page.locator('.end-pop').count(), 1, 'one pop-up');
    assert.equal(await page.locator('.end-pop .confetti').count(), 1, 'one burst');
    assert.equal(await page.locator('.end-pop .confetti i').count(), 36);
    await ctx.close();
  });

  await test('someone else winning shows the pop-up without confetti', async () => {
    const { page, ctx } = await open(finished([{ id: 'p1', name: 'Bo' }]));
    await page.waitForSelector('.end-pop', { timeout: 12000 });
    assert.equal(await page.locator('.end-pop .confetti').count(), 0);
    assert.match(await page.locator('.end-pop b').innerText(), /Bo won/);
    await ctx.close();
  });

  console.log(`\n${passed} win-celebration tests passed, ${failed} failed`);
  await closeOpenContexts(); await browser.close(); server.close();
  process.exit(failed ? 1 : 0);
})();
