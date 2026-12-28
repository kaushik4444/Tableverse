'use strict';
/**
 * Takes a screenshot of the REAL table for a how-to-play card: the real front end (public/) shows the real engine's state
 * after a number of real engine steps (every seat plays through the engine's own bot logic, as in a bot-filled table).
 *
 * Usage: node scripts/howto-shot.js <gameId> <steps> <out.jpg> [seed] [--viewer=me] [--no-sheet]
 *   steps   how many engine moves to play forward before the screenshot (0 = the table as it opens)
 *   out     where to write the JPEG (1x phone width, 390 CSS px, 2x device pixels)
 *   --act=hold,turn  moves of your own, made before the picture
 *   seed    picks the deal (same seed, same game)
 *
 * Dev tool, not used by the server. Needs Playwright (as the UI tests do).
 */
const fs = require('node:fs');
const path = require('node:path');
const { serve, scriptedPage, loadPlaywright, welcome, sessionOk } = require('../tests/ui/harness');
const games = require('../games');

const args = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const flags = Object.fromEntries(process.argv.slice(2).filter((a) => a.startsWith('--')).map((a) => a.slice(2).split('=')));
const [GAME, STEPS, OUT, SEED = '1'] = args;
if (!GAME || STEPS === undefined || !OUT) { console.error('usage: node scripts/howto-shot.js <gameId> <steps> <out.jpg> [seed]'); process.exit(2); }

const def = games.get(GAME);
if (!def) throw new Error('unknown game ' + GAME);
const NAMES = ['Aarav', 'Bo', 'Cy', 'Di', 'Ed', 'Fi', 'Gu', 'Hi'];
const AVATARS = ['🧙', '🦊', '🐼', '🦉', '🐉', '🐸', '🦁', '🐙'];
// --seats=1 shows a solo table (for a card about playing alone); the default is the game's usual seat count
const n = flags.seats ? Number(flags.seats) : def.seats.default;
const players = Array.from({ length: n }, (_, i) => ({ id: i ? 'p' + i : 'me', name: NAMES[i], avatar: AVATARS[i] }));
const opts = Object.fromEntries((def.options || []).filter((o) => o.default !== undefined).map((o) => [o.key, o.default]));
// --opt.<key>=<value> sets a game option, e.g. --opt.size=6
for (const [k, v] of Object.entries(flags)) if (k.startsWith('opt.')) opts[k.slice(4)] = v === 'true' ? true : v === 'false' ? false : v;
let a = Number(SEED);
const rng = () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
// the picture's own clock: it stands still and jumps to each moment something is due, so the same seed gives the same picture
let clock = 1.8e12;
const realNow = Date.now;
Date.now = () => clock;
// the engine needs the bot flags too (a bot seat plays itself, e.g. Bingo's automatic claims): the same as the room's members
const g = def.create(players.map((p) => ({ ...p, bot: p.id !== 'me' })), { ...opts }, rng);

if (g.syncBots) g.syncBots(players.map((p) => p.id)); // Falling Blocks: bots move their blocks on the table's clock

// play the engine forward: every seat that is waiting takes its bot move, as a table of bots would
let moves = 0;
const target = Number(STEPS);
while (moves < target && !g.isOver()) {
  const ids = [].concat(g.awaiting() || []);
  if (ids.length) {
    for (const id of ids) {
      if (moves >= target) break;
      const act = g.botAction(id); if (!act) continue;
      const r = g.act(id, act); if (r && r.ok === false) continue;
      moves++;
    }
  } else {
    const act = g.autoAction && g.autoAction();
    if (!act) break;
    if (g.autoDelayMs && g.syncBots) clock += g.autoDelayMs();
    const r = g.act(null, act); if (r && r.ok === false) break;
    moves++;
  }
}
// --act=hold,turn: moves of your own before the picture (a JSON list for actions with more in them)
if (flags.act) for (const a of flags.act.startsWith('[') ? JSON.parse(process.argv.find((x) => x.startsWith('--act=')).slice(6)) : flags.act.split(',').map((type) => ({ type }))) {
  const v = g.view('me');
  // Sudoku: `nth` is the nth square still open; { type: 'bot' } plays what a bot would, or with `wrong` another number there
  if (Number.isInteger(a.nth)) { const k = v.puzzle.map((x, n) => (x || v.board[n] ? -1 : n)).filter((n) => n >= 0)[a.nth]; a.r = Math.floor(k / 9); a.c = k % 9; }
  if (a.type === 'bot') { const b = g.botAction('me'); Object.assign(a, b, a.wrong ? { v: (b.v % 9) + 1 } : {}); }
  const r = g.act('me', { ...(v.players[v.me] && Number.isInteger(v.players[v.me].pieces) ? { piece: v.players[v.me].pieces } : {}), ...a });
  if (!r || r.ok === false) console.error(GAME, 'refused', a, r && r.error);
}

const room = { code: 'REEL01', gameId: GAME, hostId: 'me', status: 'playing', options: opts, visibility: 'private', seats: players.length, min: def.seats.min, max: def.seats.max, seatLabels: null, deadline: null, now: Date.now(), spectators: [],
  members: players.map((p) => ({ id: p.id, name: p.name, bot: p.id !== 'me', avatar: p.avatar, connected: true })) };
const stateMsg = { t: 'state', room, view: JSON.parse(JSON.stringify(g.view(flags.viewer || 'me'))) };
Date.now = realNow;

(async () => {
  const { server, url } = await serve({ 'GET /api/auth/session': () => sessionOk() });
  const { chromium } = loadPlaywright();
  const browser = await chromium.launch();
  const { page, ctx } = await scriptedPage(browser, {
    viewport: { width: 390, height: 693 },
    messages: [welcome({ id: 'me', name: 'Aarav', games: games.list() }), stateMsg],
  });
  await page.addInitScript((id) => { try { localStorage.setItem('tv_howto_' + id, '1'); } catch { /* no storage */ } }, GAME);
  await page.goto(url + '/');
  await page.waitForTimeout(2500);
  fs.mkdirSync(path.dirname(path.resolve(OUT)), { recursive: true });
  // --no-sheet: the finished table without its result sheet, so a card can show the final board (the sheet covers it)
  if ('no-sheet' in flags) {
    // the end animation redraws the table a few seconds after the game is over, so wait for it to settle, then remove the sheet
    await page.waitForTimeout(5000);
    // a style rule, not removal: the table redraws the sheet, and the rule hides it on every redraw
    await page.addStyleTag({ content: '.overlay { display: none !important; }' });
    await page.waitForTimeout(300);
  }
  await page.screenshot({ path: OUT, type: 'jpeg', quality: 72 });
  console.log(`${GAME} steps=${moves} over=${g.isOver()} -> ${OUT}`);
  await ctx.close(); await browser.close(); server.close();
})().catch((e) => { console.error('SHOT FAILED', GAME, e); process.exit(1); });
