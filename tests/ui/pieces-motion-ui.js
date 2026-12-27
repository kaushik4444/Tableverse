'use strict';
/** motion.js: only what has just arrived on the table moves, a chess piece slides from its old square, and reduced motion turns it all off. npm run test:ui */
const assert = require('node:assert/strict');
const { serve, scriptedPage, loadPlaywright, welcome, sessionOk } = require('./harness');
const { chromium } = loadPlaywright();
let passed = 0, failed = 0;
async function test(name, fn) { try { await fn(); passed++; console.log('  ok  ' + name); } catch (e) { failed++; console.error('FAIL  ' + name + '\n' + (e.stack || e)); } }

(async () => {
  const { server, url } = await serve({ 'GET /api/auth/session': () => sessionOk({ welcome: false }) });
  const browser = await chromium.launch();
  const open = async (reducedMotion) => {
    const { page, ctx } = await scriptedPage(browser, { viewport: { width: 390, height: 844 }, messages: [welcome({ id: 'me', name: 'Aarav', games: [] })] });
    await page.emulateMedia({ reducedMotion });
    await page.goto(url + '/');
    await page.waitForSelector('.tabbar, .home, h1');
    // the games redraw a whole table after every move: draw() does the same with a few pieces
    await page.evaluate(() => {
      const box = document.createElement('div'); document.body.append(box);
      window.draw = async (html) => { box.innerHTML = html; await new Promise((r) => setTimeout(r)); };
      window.lines = (n) => `<div class="db db-board">${[...Array(n)].map((_, i) => `<span class="db-line db-h on" style="left:${i * 20}%"></span>`).join('')}</div>`;
      window.chess = (at) => `<div class="ch-board" style="width:320px">${[...Array(64)].map((_, i) => `<button class="ch-sq" data-sq="${i}">${at[i] ? `<img class="ch-piece" src="/pieces/chess-${at[i]}.webp">` : ''}</button>`).join('')}</div>`;
      window.moving = () => [...box.querySelectorAll('[class*="mv-"]')].length;
      window.sliding = () => [...box.querySelectorAll('.ch-piece')].filter((p) => p.getAnimations().length).map((p) => p.closest('[data-sq]').dataset.sq);
    });
    return { page, ctx };
  };

  await test('the first look at a table moves nothing, a new line moves once, and a redraw does not move it again', async () => {
    const { page, ctx } = await open('no-preference');
    assert.deepEqual(await page.evaluate(async () => {
      const out = [];
      for (const n of [3, 4, 4]) { await window.draw(window.lines(n)); out.push(window.moving()); }
      return out;
    }), [0, 1, 0]);
    await ctx.close();
  });

  await test('a chess piece slides to its new square and the piece it takes topples; a new position does not slide', async () => {
    const { page, ctx } = await open('no-preference');
    const r = await page.evaluate(async () => {
      await window.draw(window.chess({ 0: 'wr', 8: 'bp', 63: 'bk' }));
      const first = window.sliding();
      await window.draw(window.chess({ 8: 'wr', 63: 'bk' }));
      const move = window.sliding(), taken = document.querySelectorAll('.mv-taken').length;
      await window.draw(window.chess({ 20: 'wr', 21: 'wq', 22: 'wn', 40: 'bk' }));
      return { first, move: [...new Set(move)], taken, reset: window.sliding() };
    });
    assert.deepEqual(r, { first: [], move: ['8'], taken: 1, reset: [] });
    await ctx.close();
  });

  await test('with reduced motion nothing moves', async () => {
    const { page, ctx } = await open('reduce');
    assert.equal(await page.evaluate(async () => { await window.draw(window.lines(2)); await window.draw(window.lines(4)); return window.moving(); }), 0);
    await ctx.close();
  });

  await browser.close(); server.close();
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
