'use strict';
// Redraws must not eat what the person is typing, and identical updates must not rebuild the screen.
const assert = require('node:assert/strict');
const { serve, scriptedPage, loadPlaywright, welcome, sessionOk } = require('./harness');
const { script } = require('../../scripts/promo/film');
const games = require('../../games');
const { chromium } = loadPlaywright();

let passed = 0; let failed = 0;
async function test(name, fn) { try { await fn(); passed++; console.log('  ok  ' + name); } catch (e) { failed++; console.error('FAIL  ' + name + '\n' + e.stack); } }
const table = (code) => ({ code, gameId: 'wizard', host: 'Bo', seats: 4, members: 1, humans: 1, spectators: 0 });

(async () => {
  const { server, url } = await serve({ 'GET /api/auth/session': () => sessionOk() });
  const browser = await chromium.launch();
  const open = async (hash, ready = '#friendSearch') => {
    const { page, ctx } = await scriptedPage(browser, { messages: [welcome({ games: [] })] });
    await page.goto(url + '/' + hash);
    await page.waitForSelector(ready, { timeout: 8000 });
    return { page, ctx };
  };

  await test('text typed in the friend search survives a redraw, with focus and cursor', async () => {
    const { page, ctx } = await open('#friends');
    await page.fill('#friendSearch', 'priya');
    await page.focus('#friendSearch');
    await page.evaluate(() => window.__push({ t: 'tables', tables: [{ code: 'QWERTY', gameId: 'wizard', host: 'Bo', seats: 4, members: 1, humans: 1, spectators: 0 }], rejoin: [] }));
    await page.waitForTimeout(100);
    assert.equal(await page.inputValue('#friendSearch'), 'priya');
    assert.equal(await page.evaluate(() => document.activeElement && document.activeElement.id), 'friendSearch');
    await ctx.close();
  });

  // the open tables are on the games page (the friends page does not show them, so a change there is correctly not a redraw)
  await test('an identical directory update does not rebuild the screen; a changed one does', async () => {
    const { page, ctx } = await open('#', '#app .game-off, #app .game-grid'); // with no games the home page shows its empty-state line
    const push = (tables) => page.evaluate((t) => window.__push({ t: 'tables', tables: t, rejoin: [] }), tables);
    await push([table('AAAAAA')]);
    await page.waitForTimeout(60);
    await page.evaluate(() => { document.querySelector('#app').firstElementChild.dataset.marker = 'kept'; });
    await push([table('AAAAAA')]);
    await page.waitForTimeout(60);
    assert.equal(await page.evaluate(() => document.querySelector('#app').firstElementChild.dataset.marker), 'kept', 'same data: same DOM');
    await push([table('BBBBBB')]);
    await page.waitForTimeout(60);
    assert.equal(await page.evaluate(() => document.querySelector('#app').firstElementChild.dataset.marker), undefined, 'new data: redrawn');
    await ctx.close();
  });

  await test('a redraw keeps the pictures that did not change, so no figure blinks', async () => {
    const { page, ctx } = await open('#', '.v2-me svg.tvav');
    const push = (code) => page.evaluate((t) => window.__push({ t: 'tables', tables: t, rejoin: [] }), [table(code)]);
    await push('AAAAAA'); await page.waitForTimeout(80);
    await page.evaluate(() => { document.querySelector('#app').firstElementChild.dataset.marker = 'old'; window.me = document.querySelector('.v2-me svg.tvav'); });
    await push('BBBBBB'); await page.waitForTimeout(80);
    assert.equal(await page.evaluate(() => document.querySelector('#app').firstElementChild.dataset.marker), undefined, 'the page was drawn again');
    assert.ok(await page.evaluate(() => window.me === document.querySelector('.v2-me svg.tvav')), 'with the same figure, not a new one that has to load');
    await ctx.close();
  });

  for (const [id, piece] of [['tictactoe', '.lg-cell .lg-piece'], ['fourinarow', '.lg-cell .lg-piece'], ['chess', '.ch-piece:not(.mv-taken)'], ['seabattle', '#app img, #app image']]) {
    await test(`${id}: after a move the pieces that were already there stand still`, async () => {
      const { people, options, views } = script(id, 2);
      const room = { code: 'TABLE1', gameId: id, hostId: 'me', status: 'playing', options, visibility: 'private', seats: people.length, min: 1, max: 8, seatLabels: null, deadline: null, now: Date.now(), spectators: [], members: people.map((p) => ({ ...p, bot: false, connected: true, ping: null, username: null })) };
      const { page, ctx } = await scriptedPage(browser, { messages: [welcome({ id: 'me', name: people[0].name, games: games.list() }), { t: 'state', room, view: views[0] }] });
      await page.goto(url + '/'); await page.waitForSelector(piece); await page.waitForTimeout(1200);
      const [before, moving, pictures, kept] = await page.evaluate(async ([msg, sel]) => {
        const old = document.querySelectorAll(sel).length, pics = new Set(document.querySelectorAll('#app img, #app image'));
        window.__push(msg);
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        const now = [...document.querySelectorAll(sel)];
        return [old, now.filter((p) => p.getAnimations().some((a) => a.playState === 'running' && a.startTime !== 0)).length, pics.size, [...document.querySelectorAll('#app img, #app image')].filter((p) => pics.has(p)).length];
      }, [{ t: 'state', room, view: views[1] }, piece]);
      assert.ok(before > 0, 'there were pieces'); assert.ok(moving <= (id === 'chess' ? 2 : 1), `${moving} pieces move`); // castling moves two; a taken piece topples, which is meant
      if (pictures) assert.ok(kept >= pictures - 2, `${kept} of ${pictures} pictures stayed`);
      await ctx.close();
    });
  }

  await browser.close(); server.close();
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exitCode = 1;
})();
