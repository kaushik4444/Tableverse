'use strict';
// Watcher sweep: every game rendered for a viewer who is not seated, at phone width (390px).
// Per game it fails when:
//   - the table does not render (the home screen or an empty #app shows up instead);
//   - the watching pill is missing, or it covers the board;
//   - the page scrolls sideways;
//   - the pill is lost, or loses keyboard focus, when the game redraws #app;
//   - Poker's blinds run under its Hands button;
//   - the game leaves an action enabled for a watcher;
//   - a watcher's press on a game control sends a game action to the server.
// SPEC_SHOT_DIR saves one screenshot per game.
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const { tableMessages, serve, scriptedPage, loadPlaywright, closeOpenContexts, sessionOk } = require('./harness');
const games = require('../../games');

const PLAYERS = [{ name: 'Aarav' }, { name: 'Bea' }, { name: 'Chen' }, { name: 'Dara' }];
// shared app chrome, and the game's own tabs and sheets, which a watcher may use
const CHROME = /^(👁|💬|😀|⋯|✕|Hands|Table|Scores|Log|Menu|Chat|Recent moves)/;

function watcherMessages(id) {
  const def = games.get(id);
  const n = Math.max(def.seats.min, Math.min(def.seats.max, PLAYERS.length));
  const seated = PLAYERS.slice(0, n);
  const msgs = tableMessages(id, seated, { seed: 3 });
  const [welcome, state] = msgs;
  welcome.id = 'nobody'; welcome.name = 'Watcher';
  state.room.spectators = [{ id: 'nobody', name: 'Watcher' }];
  // the view a non-seated viewer gets from the engine, built with the same seeded random source as the harness
  let a = 3;
  const rng = () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const g = def.create(seated.map((p, i) => ({ id: i === 0 ? 'me' : 'p' + i, name: p.name, avatar: '🧙' })),
    Object.fromEntries((def.options || []).filter((o) => o.default !== undefined).map((o) => [o.key, o.default])), rng);
  state.view = g.view('nobody');
  return [welcome, state];
}

(async () => {
  const { chromium } = loadPlaywright();
  const srv = await serve({ 'GET /api/auth/session': () => sessionOk() });
  const browser = await chromium.launch();
  const shotDir = process.env.SPEC_SHOT_DIR || '';
  if (shotDir) fs.mkdirSync(shotDir, { recursive: true });
  const report = [];
  const guardRows = [];
  try {
    for (const { id } of games.list()) {
      const messages = watcherMessages(id);
      const { page, ctx } = await scriptedPage(browser, { messages, viewport: { width: 390, height: 844 } });
      try {
        await page.goto(srv.url + '/');
        // the game's own board: a child of #app that is not the pill and not the loading page
        await page.waitForFunction(() => [...document.getElementById('app').children].some((c) => c.id !== 'watchers' && !c.classList.contains('page') && c.getBoundingClientRect().height > 40), null, { timeout: 8000 });
        await page.waitForTimeout(300);
        const info = await page.evaluate((chromeSource) => {
          const chrome = new RegExp(chromeSource);
          const app = document.getElementById('app');
          const pill = document.getElementById('watchers');
          const pr = pill && !pill.hidden ? pill.getBoundingClientRect() : null;
          const boardEl = [...app.children].find((c) => c.id !== 'watchers' && !c.classList.contains('page') && c.getBoundingClientRect().height > 40);
          const board = boardEl ? boardEl.getBoundingClientRect() : null;
          const overlap = !!(pr && board && pr.top < board.bottom && pr.bottom > board.top && pr.left < board.right && pr.right > board.left);
          const label = (b) => (b.textContent || b.getAttribute('aria-label') || b.value || '').trim();
          const enabledActions = [...new Set([...app.querySelectorAll('button, input[type=button]')]
            .filter((b) => b.offsetParent && !b.disabled && b.getAttribute('aria-disabled') !== 'true' && !chrome.test(label(b)))
            .map(label).filter(Boolean))];
          // Poker's blinds must not run under the Hands button (other games have no such element: false)
          const blindsText = document.querySelector('.pk-blinds b');
          const handsBtn = document.querySelector('.pk-hands');
          const blindsOverlapsHands = !!(blindsText && handsBtn && blindsText.offsetParent && handsBtn.offsetParent && (() => {
            const x = blindsText.getBoundingClientRect(), y = handsBtn.getBoundingClientRect();
            return x.left < y.right && x.right > y.left && x.top < y.bottom && x.bottom > y.top;
          })());
          return {
            blindsOverlapsHands,
            onHome: !!document.querySelector('.join-row'),
            hasBoard: !!board,
            pillVisible: !!pr,
            overlap,
            enabledActions,
            overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
          };
        }, CHROME.source);
        // behaviour: a watcher's press on a game control must send no game action to the server.
        // Colour Clash's draw pile is aria-disabled but its click still runs; the game itself refuses the draw here.
        if (id === 'colorclash') {
          await page.evaluate(() => document.querySelector('[data-cc="draw"]').click());
          await page.waitForTimeout(200);
          info.watcherActionsSent = await page.evaluate(() => (window.__sent || []).filter((m) => m.t === 'act').length);
        }
        if (shotDir) await page.screenshot({ path: path.join(shotDir, id + '.png') });
        // focus that a game takes for itself (its own dialog) must not be pulled back to the pill by a later redraw
        // a game takes focus for its own control during a redraw (after the pill is removed); a later redraw must not pull focus to the pill
        info.focusHandoffOk = await page.evaluate(async () => {
          const app = document.getElementById('app');
          document.getElementById('watchers').focus();
          app.innerHTML = '<button id="sweep-own">own control</button>';
          document.getElementById('sweep-own').focus();
          await new Promise((r) => setTimeout(r, 0));
          const keptOwn = document.activeElement.id === 'sweep-own';
          // the game finishes with focus back on the page, then redraws again
          document.activeElement.blur();
          app.innerHTML = '<p>later redraw</p>';
          await new Promise((r) => setTimeout(r, 0));
          return keptOwn && document.activeElement.id !== 'watchers';
        });
        // keys pressed on the pill must not reach a game's handlers on #app; Escape still does
        info.pillKeysIsolated = await page.evaluate(async () => {
          const seen = [];
          const app = document.getElementById('app');
          const listener = (e) => seen.push(e.key);
          app.addEventListener('keydown', listener);
          document.getElementById('watchers').focus();
          document.getElementById('watchers').dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true }));
          document.getElementById('watchers').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
          app.removeEventListener('keydown', listener);
          return seen.length === 1 && seen[0] === 'Escape';
        });
        // a redraw of #app (a game drawing its own table) must bring the pill back, and keyboard focus with it
        info.pillSurvivesRedraw = await page.evaluate(async () => {
          document.getElementById('watchers').focus();
          document.getElementById('app').innerHTML = '<p>redraw</p>';
          await new Promise((r) => setTimeout(r, 0)); // the pill is put back by a MutationObserver, which runs after this script
          return document.getElementById('app').firstElementChild.id === 'watchers' && document.activeElement.id === 'watchers';
        });
        report.push({ id, ...info });
      } finally { await ctx.close().catch(() => {}); }
    }
  // Regression for the shared action guard. Colour Clash hides its draw pile from spectators (canDraw false), so the game
  // never calls ctx.act for them. Forcing canDraw true makes the real click reach the guard. A seated player with the same
  // forced control must still send the action, so the guard cannot be what blocks it by accident.
  {
    const forced = (seatedAs) => {
      const msgs = watcherMessages('colorclash');
      if (seatedAs) { msgs[0].id = 'me'; msgs[0].name = 'Aarav'; msgs[1].room.spectators = []; msgs[1].view = games.get('colorclash').create(PLAYERS.map((p, i) => ({ id: i === 0 ? 'me' : 'p' + i, name: p.name, avatar: '🧙' })), {}, (() => { let a = 3; return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; })()).view('me'); }
      msgs[1].view.canDraw = true;
      return msgs;
    };
    for (const seatedAs of [false, true]) {
      const { page, ctx } = await scriptedPage(browser, { messages: forced(seatedAs), viewport: { width: 390, height: 844 } });
      try {
        await page.goto(srv.url + '/');
        await page.waitForFunction(() => !!document.querySelector('[data-cc="draw"]'), null, { timeout: 8000 });
        await page.evaluate(() => document.querySelector('[data-cc="draw"]').click());
        await page.waitForTimeout(200);
        const sent = await page.evaluate(() => (window.__sent || []).filter((m) => m.t === 'act').length);
        const notice = await page.evaluate(() => /watching this table/i.test(document.body.innerText));
        const row = { guardCase: seatedAs ? 'seated control' : 'spectator control', actsSent: sent, notice };
        guardRows.push({ id: 'guard:' + row.guardCase, ...row, ok: seatedAs ? sent === 1 : (sent === 0 && notice) });
      } finally { await ctx.close().catch(() => {}); }
    }
  }
  } finally {
    await closeOpenContexts(); await browser.close(); srv.server.close();
  }
  for (const r of [...report, ...guardRows]) console.log(JSON.stringify(r));
  const badGuards = guardRows.filter((g) => !g.ok);
  const bad = report.filter((r) => r.onHome || !r.hasBoard || !r.pillVisible || !r.pillKeysIsolated || !r.focusHandoffOk || !r.pillSurvivesRedraw || r.blindsOverlapsHands || r.overlap || r.overflow || r.enabledActions.length > 0
    || (r.watcherActionsSent !== undefined && r.watcherActionsSent !== 0));
  assert.equal(bad.length + badGuards.length, 0, 'watcher problems: ' + [...bad, ...badGuards].map((b) => b.id + JSON.stringify(b)).join(' | '));
  console.log('spectator sweep ok:', report.length, 'games');
})().catch((e) => { console.error(e); process.exit(1); });
