'use strict';
/** Every game keeps its main play area (toolbar, table, hand, main buttons) on one 360x640 phone screen, with one shared toolbar. */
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
  const room = { code: 'ABCDEF', gameId, hostId: 'me', status: 'playing', options: {}, visibility: 'public', seats: n, min: def.seats.min, max: def.seats.max, seatLabels: null, deadline: null, now: Date.now(), spectators: [], voiceTable: true,
    members: players.map((p) => ({ id: p.id, name: p.name, bot: false, avatar: p.avatar, connected: true })) };
  return [welcome({ games: games.list(), voiceEnabled: true }), { t: 'state', room, view: g.view('me') }];
}

let failed = 0;
let passed = 0;
/** Poker's top row on a phone, seated with voice on: the round, Hands and blinds, and the voice toolbar, all inside the screen width. */
async function topRowVoiceCheck(browser, url) {
  const { page, ctx } = await scriptedPage(browser, { viewport: { width: 360, height: 640 }, messages: build('poker', 4) });
  try {
    await page.goto(url + '/');
    await page.waitForSelector('.pk-blinds', { timeout: 8000 });
    await page.waitForTimeout(300);
    const r = await page.evaluate(() => {
      const top = document.querySelector('.wz-top');
      const kids = [...top.querySelectorAll(':scope > *')];
      return { voice: document.querySelectorAll('.wz-top .vc-btn').length, right: Math.max(...kids.map((k) => Math.round(k.getBoundingClientRect().right))), vw: innerWidth, blindsW: Math.round(document.querySelector('.pk-blinds').getBoundingClientRect().width) };
    });
    assert.ok(r.voice > 0, 'the seated player sees the voice buttons (test is meaningful)');
    assert.ok(r.right <= r.vw, `poker top row ends at ${r.right}px on a ${r.vw}px screen`);
    assert.ok(r.blindsW >= 54, `poker blinds keep at least 54px (${r.blindsW}px)`);
    console.log('  ok  poker top row with voice fits 360px (blinds ' + r.blindsW + 'px)'); passed++;
  } catch (e) { failed++; console.error('FAIL  poker top row with voice\n' + (e.stack || e)); }
  await ctx.close();
}

async function myTurnCheck(browser, url) {
  for (const [gameId, n] of [['wizard', 4], ['twentynine', 4], ['poker', 4]]) {
    const { page, ctx } = await scriptedPage(browser, { viewport: { width: 360, height: 640 }, messages: build(gameId, n, true) });
    try {
      await page.goto(url + '/');
      await page.waitForSelector('.tb-more-btn', { timeout: 8000 });
      await page.waitForTimeout(300);
      const r = await page.evaluate(() => {
        const btns = [...document.querySelectorAll('.wz button')].filter((b) => b.offsetParent && !b.disabled && !b.closest('.tb-pop, .game-supporting-details, .wz-top'));
        return { n: btns.length, low: btns.filter((b) => b.getBoundingClientRect().bottom + scrollY > innerHeight).map((b) => (b.getAttribute('aria-label') || b.textContent).trim().slice(0, 18)) };
      });
      assert.ok(r.n > 0, `${gameId}: it is the human's turn, so there are actions`);
      assert.deepEqual(r.low, [], `${gameId}: your cards and actions stay on a 360x640 screen on your turn`);
      console.log('  ok  ' + gameId + ' your-turn actions fit 360x640 (' + r.n + ' controls)'); passed++;
    } catch (e) { failed++; console.error('FAIL  ' + gameId + ' my turn\n' + (e.stack || e)); }
    await ctx.close();
  }
}
async function homeCheck(browser, url) {
  const { page, ctx } = await scriptedPage(browser, { viewport: { width: 390, height: 844 }, messages: [welcome({ games: games.list() })] });
  try {
    await page.goto(url + '/');
    await page.waitForSelector('.game-grid .game-tile');
    const r = await page.evaluate(() => ({ h: document.documentElement.scrollHeight, soonOpen: !!document.querySelector('details.soon-fold[open]'), soonCards: document.querySelectorAll('.soon-card').length, soonCount: (document.querySelector('.soon-count')||{}).textContent, emptyBlock: !!document.querySelector('.public-tables-panel'), games: document.querySelectorAll('.game-grid .game-tile').length }));
    // the page chrome stays short (700px, plus the 88px of bottom space the fixed phone tab bar reserves so no content hides
    // under it) and every game adds at most about 55px of tiles, so shipping a game never needs a new budget
    // Home shows the games as standing pieces, three to a row on a phone (about 200px a row, headings included). The chrome
    // around them (hero, how many of you, code, search, friends, roadmap, footer) is about 1350px.
    const budget = 1350 + Math.ceil(r.games / 3) * 200;
    assert.ok(r.h <= budget, `the home page stays short on a phone (${r.h}px, budget ${budget}px for ${r.games} games)`);
    assert.equal(r.soonOpen, false, 'the roadmap starts folded');
    assert.equal(r.soonCards, parseInt(r.soonCount || 0, 10), 'the roadmap lists every planned game');
    assert.equal(r.emptyBlock, false, 'no empty open-tables block');
    console.log('  ok  home is compact: ' + r.h + 'px, roadmap folded, no empty blocks'); passed++;
  } catch (e) { failed++; console.error('FAIL  home\n' + (e.stack || e)); }
  await ctx.close();
}
async function lobbyCheck(browser, url) {
  const def = games.get('wizard');
  const room = { code: 'ABCDEF', gameId: 'wizard', hostId: 'me', status: 'lobby', options: {}, visibility: 'private', seats: 4, min: def.seats.min, max: def.seats.max, seatLabels: null, deadline: null, now: Date.now(), spectators: [],
    members: [{ id: 'me', name: 'Aarav', bot: false, avatar: '🧙', connected: true }, { id: 'p1', name: 'Bo', bot: false, avatar: '🦊', connected: true }, { id: 'b1', name: 'Merlin', bot: true, avatar: '🐉', connected: true }] };
  const { page, ctx } = await scriptedPage(browser, { viewport: { width: 390, height: 844 }, messages: [welcome({ games: games.list() }), { t: 'state', room, view: null }] });
  try {
    await page.goto(url + '/');
    await page.waitForSelector('.code-card');
    const r = await page.evaluate(() => ({ h: document.documentElement.scrollHeight, folds: document.querySelectorAll('details.fold').length, open: document.querySelectorAll('details.fold[open]').length, start: !!document.querySelector('[data-act="start"]') }));
    assert.ok(r.h <= 1300, `the lobby stays compact on a phone (${r.h}px tall)`);
    assert.equal(r.folds, 1, 'the game options are folded (no profile editor in the lobby)');
    assert.equal(r.open, 0, 'folds start closed');
    assert.ok(r.start, 'host can start');
    console.log('  ok  lobby is compact: ' + r.h + 'px, options folded'); passed++;
  } catch (e) { failed++; console.error('FAIL  lobby\n' + (e.stack || e)); }
  await ctx.close();
}
(async () => {
  const { server, url } = await serve({ 'GET /api/auth/session': () => sessionOk() });
  const browser = await chromium.launch();
  for (const [gameId, n] of CASES) {
    const { page, ctx } = await scriptedPage(browser, { viewport: { width: 360, height: 640 }, messages: build(gameId, n) });
    try {
      await page.goto(url + '/');
      await page.waitForSelector('.tb-more-btn', { timeout: 8000 });
      await page.waitForTimeout(300);
      const r = await page.evaluate(() => {
        const d = document.querySelector('.wz, .ludo, .tm, .pk') || document.querySelector('.tb-more-btn');
        const bar = document.querySelector('.wz-top > .row, .ludo-tools');
        return { mainEnd: Math.round(d.getBoundingClientRect().bottom + scrollY), vh: innerHeight, direct: bar ? [...bar.children].map((c) => (c.classList.contains('chat-btn') ? 'chat' : c.classList.contains('vr-wrap') ? 'roster' : c.dataset.act === 'emotes' ? 'emotes' : c.classList.contains('vc-mic') ? 'mic' : c.classList.contains('vc-spk') ? 'speaker' : c.classList.contains('tb-more-wrap') ? 'more' : 'other')).join(',') : null,
          leaveLast: !!bar && Object.values(bar.lastElementChild.dataset).includes('leave'),
          menu: [...document.querySelectorAll('.tb-pop button')].map((b) => (b.dataset.act || '') + '=' + (b.textContent || '').trim()).join(',') };
      });
      assert.ok(r.mainEnd <= r.vh, `${gameId}: the main play area ends at ${r.mainEnd}px but the screen is ${r.vh}px`);
      // the toolbar: chat, reactions, mic, speaker, more, leave. Game settings and How to play are in the ⋯ menu.
      assert.equal(r.direct, 'chat,emotes,mic,speaker,roster,more,other', `${gameId}: toolbar is chat, reactions, mic, speaker, roster, more, leave (${r.direct})`);
      assert.match(r.menu, /gameSettings/, `${gameId}: game settings are in the ⋯ menu`);
      assert.match(r.menu, /rules|showRules|Rules|How to play/, `${gameId}: How to play is in the ⋯ menu`);
      if (gameId === 'gofish') assert.doesNotMatch(r.menu, /activityLog/, 'gofish: no log, it would show what others asked for');
      // Resource Isles has its own detailed log (the Log button it draws), which replaces the shell's generic one
      else assert.match(r.menu, gameId === 'resourceisles' ? /=Log\b/ : /activityLog/, `${gameId}: the log lives in the more menu`);
      assert.ok(r.leaveLast, `${gameId}: leave is the last button on the bar`);
      assert.match(r.menu, /sound/, `${gameId}: sound lives in the more menu`);
      await page.click('.tb-more-btn');
      assert.equal(await page.isVisible('.tb-pop'), true, `${gameId}: the more menu opens`);
      await page.keyboard.press('Escape');
      assert.equal(await page.isVisible('.tb-pop'), false, `${gameId}: Escape closes the more menu`);
      console.log('  ok  ' + gameId + ' fits 360x640 with the shared toolbar'); passed++;
    } catch (e) { failed++; console.error('FAIL  ' + gameId + '\n' + (e.stack || e)); }
    await ctx.close();
  }
  await topRowVoiceCheck(browser, url);
  await myTurnCheck(browser, url);
  await homeCheck(browser, url);
  await lobbyCheck(browser, url);
  await browser.close(); server.close();
  console.log(`\nmobile fit: ${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
})();
