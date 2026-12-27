'use strict';
// Regression check for the light theme: a seat that has the turn keeps an opaque name plate,
// so the player name stays readable (Copilot review on the table light-theme PR). npm run test:ui -- turn-plate-contrast-ui.js
const assert = require('node:assert/strict');
const { serve, scriptedPage, loadPlaywright, sessionOk, tableMessages } = require('./harness');
const { chromium } = loadPlaywright();

(async () => {
  const { server, url } = await serve({ 'GET /api/auth/session': () => sessionOk() });
  const browser = await chromium.launch();
  const players = [{ name: 'Aarav' }, { name: 'Bo' }, { name: 'Cy' }];
  const { page, ctx } = await scriptedPage(browser, { messages: tableMessages('poker', players), viewport: { width: 390, height: 844 } });
  try {
    await page.goto(url + '/');
    await page.waitForSelector('.pseat .plate');
    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));
    const bg = (turn) => page.evaluate((on) => {
      const seat = document.querySelector('.pseat'); seat.classList.toggle('turn', on);
      const plate = seat.querySelector('.plate'); const cs = getComputedStyle(plate);
      return { color: cs.backgroundColor, image: cs.backgroundImage };
    }, turn);
    const idle = await bg(false);
    const onTurn = await bg(true);
    for (const plate of [idle, onTurn]) assert.doesNotMatch(plate.color, /rgba\(.*, 0(\.\d+)?\)|transparent/, 'the name plate is opaque, so the name reads on any table');
    console.log('  ok  a seat with the turn keeps its opaque name plate');
    console.log('1 passed, 0 failed');
  } finally {
    await ctx.close(); await browser.close(); server.close();
  }
})().catch((e) => { console.error('FAIL turn plate backing\n' + (e.stack || e)); console.log('0 passed, 1 failed'); process.exit(1); });
