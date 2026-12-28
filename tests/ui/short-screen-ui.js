'use strict';
/** Short screens: the hand and the Roll button of each game stay on screen in mobile landscape (667x375) and at 320x568. */
const assert = require('node:assert/strict');
const { serve, scriptedPage, loadPlaywright, sessionOk, welcome } = require('./harness');
const games = require('../../games');
const { chromium } = loadPlaywright();

const CASES = [['sudoku', 4], ['bingo', 4], ['dotsboxes', 4], ['fallingblocks', 4], ['seabattle', 2], ['memorymatch', 4], ['resourceisles', 4], ['wizard', 4], ['twentynine', 4], ['poker', 4], ['themind', 3], ['ludo', 4], ['gofish', 4], ['snakesladders', 4], ['propertyrivals', 4], ['penaltyrows', 4], ['stagerummy', 4], ['colorclash', 4], ['wildweather', 4], ['mindicoat', 4], ['hiddenminers', 4], ['secretclues', 4], ['placeanimal', 4], ['tictactoe', 2], ['fourinarow', 2]];
const NAMES = ['Aarav', 'Bo', 'Cy', 'Di', 'Eve', 'Fay'];
function build(gameId, n, untilMine = false) {
  const def = games.get(gameId);
  const players = NAMES.slice(0, n).map((nm, i) => ({ id: i ? 'p' + i : 'me', name: nm, avatar: '🧙' }));
  let a = 3; const rng = () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const g = def.create(players, Object.fromEntries((def.options || []).filter((o) => o.default !== undefined).map((o) => [o.key, o.default])), rng);
  if (gameId === 'ludo' || gameId === 'themind') players.forEach((p) => g.act(p.id, { type: 'ready' }));
  if (untilMine) { // let the bots play until it is the human's turn to bid or bet
    for (let steps = 0; steps < 400 && !g.isOver(); steps++) {
      const aw = g.awaiting();
      if (aw.includes('me')) break;
      if (!aw.length) { const au = g.autoAction && g.autoAction(); if (!au) break; g.act(null, au); continue; }
      const act = g.botAction(aw[0]); if (!act) break; g.act(aw[0], act);
    }
  }
  const room = { code: 'ABCDEF', gameId, hostId: 'me', status: 'playing', options: {}, visibility: 'public', seats: n, min: def.seats.min, max: def.seats.max, seatLabels: null, deadline: null, now: Date.now(), spectators: [],
    members: players.map((p) => ({ id: p.id, name: p.name, bot: false, avatar: p.avatar, connected: true })) };
  return [welcome({ games: games.list(), voiceEnabled: true }), { t: 'state', room, view: g.view('me') }];
}

/** The same table, but the bots play the seats until it is the human's turn in the given phase (so cards can be played). */
function buildUntil(gameId, n, untilPhase) {
  const def = games.get(gameId);
  const players = NAMES.slice(0, n).map((nm, i) => ({ id: i ? 'p' + i : 'me', name: nm, avatar: '🧙' }));
  let a = 3; const rng = () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const g = def.create(players, Object.fromEntries((def.options || []).filter((o) => o.default !== undefined).map((o) => [o.key, o.default])), rng);
  for (let steps = 0; steps < 800 && !g.isOver(); steps++) {
    const aw = g.awaiting();
    if (aw.includes('me') && untilPhase(g.view('me'))) break;
    if (!aw.length) { const au = g.autoAction && g.autoAction(); if (!au) break; g.act(null, au); continue; }
    const act = g.botAction(aw[0]); if (!act) break; g.act(aw[0], act);
  }
  const room = { code: 'ABCDEF', gameId, hostId: 'me', status: 'playing', options: {}, visibility: 'public', seats: n, min: def.seats.min, max: def.seats.max, seatLabels: null, deadline: null, now: Date.now(), spectators: [],
    members: players.map((p) => ({ id: p.id, name: p.name, bot: false, avatar: p.avatar, connected: true })) };
  return [welcome({ games: games.list(), voiceEnabled: true }), { t: 'state', room, view: g.view('me') }];
}
let failed = 0; let passed = 0;
async function test(name, fn) { try { await fn(); passed++; console.log('  ok  ' + name); } catch (e) { failed++; console.error('FAIL  ' + name + '\n' + (e.stack || e)); } }

/** The bottom edge (in px, from the top of the screen) of the first visible element matching the selector, or null. */
async function bottomOf(page, selector, text) {
  return page.evaluate(([sel, t]) => {
    const els = [...document.querySelectorAll(sel)].filter((el) => el.offsetParent !== null && el.getBoundingClientRect().height > 0 && (!t || el.textContent.trim().startsWith(t)));
    return els.length ? Math.round(els[0].getBoundingClientRect().bottom) : null;
  }, [selector, text || null]);
}

(async () => {
  const { server, url } = await serve({ 'GET /api/auth/session': () => sessionOk() });
  const browser = await chromium.launch();
  const open = async (gameId, n, width, height) => {
    const { page, ctx } = await scriptedPage(browser, { viewport: { width, height }, messages: build(gameId, n, true) });
    await page.goto(url + '/');
    await page.waitForSelector('.tb-more-btn', { timeout: 8000 });
    await page.waitForTimeout(300);
    return { page, ctx };
  };

  // Regression: on a short landscape phone the Wizard hand sat below the fold, under the table and the bid box.
  await test('wizard: the hand is on screen in mobile landscape (667x375)', async () => {
    const { page, ctx } = await open('wizard', 4, 667, 375);
    const bottom = await bottomOf(page, '.wz .hand');
    assert.ok(bottom !== null && bottom <= 375, `the hand ends at ${bottom}px on a 375px screen`);
    await ctx.close();
  });

  // Regression: Twenty-Nine had the same problem, and its table also collapsed to zero height beside the side column.
  await test('twenty-nine: the hand is on screen in mobile landscape, and the table keeps its height', async () => {
    const { page, ctx } = await open('twentynine', 4, 667, 375);
    const bottom = await bottomOf(page, '.wz .hand');
    assert.ok(bottom !== null && bottom <= 375, `the hand ends at ${bottom}px on a 375px screen`);
    const tableH = await page.evaluate(() => Math.round(document.querySelector('.wz .pt').getBoundingClientRect().height));
    assert.ok(tableH >= 150, `the table is ${tableH}px tall`);
    await ctx.close();
  });

  // Regression: the Roll button sat about 450px below the fold in landscape (the board was sized to the width).
  await test('property rivals: the Roll button is on screen in mobile landscape (667x375)', async () => {
    const { page, ctx } = await open('propertyrivals', 4, 667, 375);
    const bottom = await bottomOf(page, 'button', 'Roll dice');
    assert.ok(bottom !== null && bottom <= 375, `Roll dice ends at ${bottom}px on a 375px screen`);
    await ctx.close();
  });

  // Regression: the Roll button of Snakes and Ladders was under the board in landscape.
  await test('snakes and ladders: the Roll button is on screen in mobile landscape (667x375)', async () => {
    const { page, ctx } = await open('snakesladders', 4, 667, 375);
    const bottom = await bottomOf(page, 'button.sl-roll');
    assert.ok(bottom !== null && bottom <= 375, `the Roll button ends at ${bottom}px on a 375px screen`);
    await ctx.close();
  });

  // Guard: the portrait short-phone layout keeps the Roll button on screen (it is the case that already worked).
  await test('property rivals: the Roll button is on screen at 320x568', async () => {
    const { page, ctx } = await open('propertyrivals', 4, 320, 568);
    const bottom = await bottomOf(page, 'button', 'Roll dice');
    assert.ok(bottom !== null && bottom <= 568, `Roll dice ends at ${bottom}px on a 568px screen`);
    await ctx.close();
  });

  // Guard: while the bid is being made, the bid controls are on screen at 320x568.
  await test('wizard: the bid controls are on screen while you bid at 320x568', async () => {
    const { page, ctx } = await scriptedPage(browser, { viewport: { width: 320, height: 568 }, messages: buildUntil('wizard', 4, (v) => v.phase === 'bidding' || /bid/i.test(String(v.phase))) });
    await page.goto(url + '/');
    await page.waitForSelector('.tb-more-btn', { timeout: 8000 });
    await page.waitForTimeout(300);
    // the test must not pass on an empty or hidden bid box: at least one bid button has to be visible to check
    const shown = await page.evaluate(() => [...document.querySelectorAll('.bidbox button')].filter((b) => b.offsetParent).length);
    assert.ok(shown > 0, 'the bid controls are shown while you bid');
    const low = await page.evaluate(() => [...document.querySelectorAll('.bidbox button')].filter((b) => b.offsetParent && b.getBoundingClientRect().bottom > innerHeight).map((b) => b.textContent.trim()));
    assert.deepEqual(low, [], 'bid buttons below the fold');
    await ctx.close();
  });

  await browser.close(); server.close();
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exitCode = 1;
})();
