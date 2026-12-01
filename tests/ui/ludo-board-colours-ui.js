'use strict';
// Ludo: the board keeps its colours when fewer players are seated. Only the tokens depend on who is playing.
const assert = require('node:assert/strict');
const { serve, scriptedPage, loadPlaywright, sessionOk, tableMessages, closeOpenContexts } = require('./harness');
const { chromium } = loadPlaywright();

let passed = 0; let failed = 0;
async function test(name, fn) { try { await fn(); passed++; console.log('  ok  ' + name); } catch (e) { failed++; console.error('FAIL  ' + name + '\n' + e.stack); } }

(async () => {
  const { server, url } = await serve({ 'GET /api/auth/session': () => sessionOk() });
  const browser = await chromium.launch();
  const GREYS = ['#e2e8f0', '#cbd5e1'];

  for (const names of [['Aarav', 'Bo'], ['Aarav', 'Bo', 'Cy', 'Di'], ['Aarav', 'Bo', 'Cy', 'Di', 'Ed'], ['Aarav', 'Bo', 'Cy', 'Di', 'Ed', 'Fay']]) {
    await test(`a ${names.length}-player Ludo board is fully coloured (no grey or white seat squares)`, async () => {
      const t = await scriptedPage(browser, { viewport: { width: 390, height: 844 }, messages: tableMessages('ludo', names.map((name) => ({ name }))) });
      await t.page.goto(url + '/');
      await t.page.waitForSelector('.ludo-svg', { timeout: 10000 });
      const svg = await t.page.locator('.ludo-svg').first().evaluate((el) => el.outerHTML);
      for (const g of GREYS) assert.doesNotMatch(svg, new RegExp(g), `grey ${g} still on the board with ${names.length} players`);
      await t.ctx.close();
    });
  }

  console.log(`\n${passed} ludo board colour tests passed, ${failed} failed`);
  await closeOpenContexts(); await browser.close(); server.close();
  process.exit(failed ? 1 : 0);
})();
