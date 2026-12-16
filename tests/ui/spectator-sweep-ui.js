'use strict';
// Watcher sweep: every game rendered for a viewer who is not seated, at phone width (390px).
// Checks per game: the board renders, the watching pill does not cover the board, the page does not
// scroll sideways, and no seat-only action button is shown. SPEC_SHOT_DIR saves a screenshot per game.
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const { tableMessages, serve, scriptedPage, loadPlaywright, closeOpenContexts, sessionOk } = require('./harness');
const games = require('../../games');

const PLAYERS = [{ name: 'Aarav' }, { name: 'Bea' }, { name: 'Chen' }, { name: 'Dara' }];
const SEAT_ONLY = /^(take seat|sit down|join|ready|start|deal|draw|play|bet|bid|submit|roll|pass|fold|call|raise|check)$/i;

function watcherMessages(id) {
  const def = games.get(id);
  const n = Math.max(def.seats.min, Math.min(def.seats.max, PLAYERS.length));
  const msgs = tableMessages(id, PLAYERS.slice(0, n), { seed: 3 });
  const [welcome, state] = msgs;
  welcome.id = 'nobody'; welcome.name = 'Watcher';
  // the room's own spectator list, and the view a non-seated viewer gets from the engine
  state.room.spectators = [{ id: 'nobody', name: 'Watcher' }];
  let a = 3;
  const rng = () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const g = def.create(PLAYERS.slice(0, n).map((p, i) => ({ id: i === 0 ? 'me' : 'p' + i, name: p.name, avatar: '🧙' })),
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
  try {
    for (const { id } of games.list()) {
      if (process.env.SPEC_ONLY && !process.env.SPEC_ONLY.split(',').includes(id)) continue;
      console.error('sweep:', id);
      const messages = watcherMessages(id);
      const seatedCount = messages[1].room.members.length;
      const { page, ctx } = await scriptedPage(browser, { messages, viewport: { width: 390, height: 844 } });
      try {
        await page.goto(srv.url + '/');
        // the table screen is ready when the game's board has rendered; a home-screen page never gets here
        await page.waitForSelector('#app .table-card, #app .fb, #app .game-board, #app [class*="board"], #app canvas, #app svg, #app .card, #app button', { timeout: 8000 }).catch(() => {});
        await page.waitForTimeout(400);
        const info = await page.evaluate(() => {
          const app = document.getElementById('app');
          const pill = document.getElementById('watchers');
          const pr = pill && !pill.hidden ? pill.getBoundingClientRect() : null;
          const boardEl = app ? [...app.children].find((c) => c.id !== 'watchers' && c.getBoundingClientRect().height > 0) : null;
          const board = boardEl ? boardEl.getBoundingClientRect() : null;
          const overlap = !!(pr && board && pr.top < board.bottom && pr.bottom > board.top && pr.left < board.right && pr.right > board.left);
          const seatOnly = [];
          const chrome = /^(👁|💬|😀|⋯|✕|Hands|Table|Scores|Log|Menu|Chat|Recent moves)/;
          const enabledActions = [...new Set([...document.querySelectorAll('#app button:not([disabled]), #app input[type=button]:not([disabled])')].filter((b) => b.offsetParent && b.getAttribute('aria-disabled') !== 'true' && !chrome.test((b.textContent || b.getAttribute('aria-label') || '').trim())).map((b) => (b.textContent || b.getAttribute('aria-label') || b.value || '').trim()).filter(Boolean))];
          const buttons = [...new Set([...document.querySelectorAll('#app button, #app input[type=button], #app input[type=submit]')].filter((b) => b.offsetParent).map((b) => (b.textContent || b.value || b.getAttribute('aria-label') || '').trim()).filter(Boolean))];
          return {
            enabledActions,
            buttons,
            onHome: !!document.querySelector('.join-row'),
            hasBoard: !!board && board.height > 40,
            pillVisible: !!pr, overlap, seatOnly,
            overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
          };
        });
        info.tableFull = seatedCount >= games.get(id).seats.max;
        if (shotDir) await page.screenshot({ path: path.join(shotDir, id + '.png') });
        report.push({ id, seated: seatedCount, max: games.get(id).seats.max, ...info });
      } finally { await ctx.close().catch(() => {}); }
    }
  } finally {
    await closeOpenContexts(); await browser.close(); srv.server.close();
  }
  for (const r of report) console.log(JSON.stringify(r));
  // a watcher may take an open seat, so a seat button is only a problem on a full table
  const bad = report.filter((r) => r.onHome || !r.hasBoard || r.overlap || r.overflow || (r.watcherActionsSent > 0) || (r.enabledActions.length > 0));
  assert.equal(bad.length, 0, 'watcher problems: ' + bad.map((b) => b.id + JSON.stringify(b)).join(' | '));
  console.log('spectator sweep ok:', report.length, 'games');
})().catch((e) => { console.error(e); process.exit(1); });
