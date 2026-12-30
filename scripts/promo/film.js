'use strict';
/**
 * Films a real game for a promo video: the real engine and its bots play, the real table shows it, and one picture is taken for every
 * frame. The page's clock and its animations stand still between pictures, so the film is smooth and comes out the same on any computer.
 */
const fs = require('node:fs');
const path = require('node:path');
const { scriptedPage, welcome } = require('../../tests/ui/harness');
const games = require('../../games');

const PEOPLE = [['Maya', '🦊'], ['Leo', '🐼'], ['Zoe', '🦉'], ['Sam', '🐸'], ['Ava', '🦄'], ['Tom', '🐙'], ['Ines', '🐯'], ['Kai', '🧙']];
const random = (a) => () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

/**
 * The part of each game worth seeing. seats; skip: moves played before the film starts; every: ms between moves; first: ms before the first one.
 * find(view, before): the film starts one move before the first move for which this is true.
 */
const MOMENTS = {
  bowling: { seats: 2, first: 150, every: 5200, find: (v) => v.shot && v.shot.strike },
  carrom: { seats: 2, first: 250, every: 4200, find: (v) => v.shot && !v.shot.foul && v.shot.pocketed.some((p) => (p.id || p) !== 'striker') && v.board.length > 11 },
  wizard: { seats: 4, after: 3, every: 480, find: (v) => v.hand.length > 5 && v.phase === 'playing' && (v.trick || []).length === 1 }, twentynine: { seats: 4, skip: 24, every: 560 }, poker: { seats: 5, after: 3, every: 620, find: (v) => (v.board || v.community || []).length === 3 && !v.players[0].folded },
  colorclash: { seats: 4, skip: 16, every: 520 }, ludo: { seats: 4, skip: 70, every: 520 }, gofish: { seats: 4, skip: 16, every: 800, find: (v) => v.event && v.event.type === 'take' && v.event.count > 1 && v.hand.length > 3 },
  snakesladders: { seats: 4, skip: 12, first: 300, every: 1700, find: (v, was) => v.phase === 'playing' && v.players.some((p, i) => Math.abs(p.pos - was.players[i].pos) > 14) }, chess: { seats: 2, skip: 22, every: 560 }, fallingblocks: { seats: 2, skip: 60, every: 130 },
  fourinarow: { seats: 2, skip: 8, every: 520 }, tictactoe: { seats: 2, skip: 1, every: 420 }, memorymatch: { seats: 2, skip: 14, every: 620, find: (v) => v.event && v.event.type === 'match' }, bingo: { seats: 4, skip: 24, every: 700, options: { autoMark: true } },
  pool: { seats: 2, first: 200, every: 5200, find: (v) => v.shot && !v.shot.foul && v.shot.down.length > 0 }, cuppong: { seats: 2, first: 350, every: 2600, skip: 2, find: (v) => v.shot && v.shot.cup !== null && v.shot.cup !== undefined && v.throws < 7 },
  darts: { seats: 2, first: 300, every: 1500, find: (v) => v.shot && v.shot.points >= 50 }, archery: { seats: 2, first: 300, every: 2000, find: (v) => v.shot && v.shot.points >= 9 }, smashbricks: { seats: 4, skip: 160, every: 150 },
  wildweather: { seats: 4, first: 300, every: 900, find: (v) => v.event && v.event.weather && v.hand.length > 3 && v.round === 1 }, mindicoat: { seats: 4, skip: 14, every: 520 }, secretclues: { seats: 6, skip: 8, every: 900 }, placeanimal: { seats: 4, first: 700, every: 2600, find: (v) => v.phase === 'roundEnd' },
  resourceisles: { seats: 4, skip: 60, every: 420 }, propertyrivals: { seats: 4, skip: 60, every: 700, find: (v) => v.event && v.event.type === 'rent' },
  hiddenminers: { seats: 5, skip: 30, every: 620 }, themind: { seats: 3, seed: 11, skip: 3, every: 560, find: (v) => v.phase === 'playing' && v.level >= 2 && v.event && v.event.type === 'play' && v.hand.length > 0 },
  penaltyrows: { seats: 4, first: 300, every: 2400, find: (v, was) => v.phase === 'choose' && v.turn !== was.turn && v.turn > 3 }, dotsboxes: { seats: 2, skip: 16, every: 340 }, seabattle: { seats: 2, skip: 40, every: 420 },
};

const PACE = 1.7;

/** One move by whoever is next; its view joins the list. */
function step(g, views) {
  const ids = [].concat(g.awaiting() || []); let r = null;
  if (ids.length) { const a = g.botAction(ids[0]); r = a ? g.act(ids[0], a) : null; }
  if (!r || r.ok === false) { const b = g.autoAction && g.autoAction(); r = b ? g.act(b.by === undefined ? null : b.by, b) : null; }
  if (!r || r.ok === false) return false;
  views.push(JSON.parse(JSON.stringify(g.view('me'))));
  return true;
}

/** The views to show, in order: the engine plays with bots until the moment, then on. */
function script(id, seconds, moment = {}) {
  const def = games.get(id), m = { skip: 12, every: 600, first: 250, seats: def.seats.default, ...MOMENTS[id], ...moment };
  if (m.every < 1000) { m.every *= PACE; m.first *= PACE; } // one move at a time is easier to follow; a rolling ball keeps its own speed
  const options = { ...Object.fromEntries((def.options || []).filter((o) => o.default !== undefined).map((o) => [o.key, o.default])), timeLimit: 'off', ...m.options };
  const people = PEOPLE.slice(0, m.seats).map(([name, avatar], i) => ({ id: i ? 'p' + i : 'me', name, avatar }));
  const need = Math.ceil((seconds * 1000 - m.first) / m.every) + 1;
  for (let seed = m.seed || 1; seed < 60; seed++) {
    const g = def.create(people, options, random(seed * 77)); if (g.syncBots) g.syncBots(people.map((p) => p.id));
    const views = [JSON.parse(JSON.stringify(g.view('me')))];
    for (let k = 0; k < 1500 && !g.isOver(); k++) {
      if (!step(g, views)) break;
      if (!m.find && views.length > m.skip + need) return { m, people, options, views: views.slice(m.skip, m.skip + need + 1) };
      if (m.find && views.length > m.skip + 1 && m.find(views[views.length - 1], views[views.length - 2])) {
        let more = 0; while (more < Math.max(m.after || 0, need - 1) && !g.isOver() && step(g, views)) more++;
        return { m, seed, people, options, views: views.slice(-2 - more) };
      }
    }
  }
  throw new Error(`${id}: no moment like that in 60 games`);
}

/** Runs in the page: every animation moves on by dt milliseconds and stands still again. */
function moveOn(dt) {
  const seen = window.__film || (window.__film = new Map());
  const now = window.__filmed = (window.__filmed || 0) + dt; // an endless one keeps the beat through a redraw, as in the app (motion.js)
  for (const a of document.getAnimations()) {
    if (seen.get(a) === 'over') continue; // one that holds its last picture is still listed: it must not start again
    const t = seen.has(a) ? seen.get(a) + dt : a.effect.getTiming().iterations === Infinity ? now : 0;
    seen.set(a, t);
    try {
      const end = a.effect.getComputedTiming().endTime;
      if (t >= end) { seen.set(a, 'over'); a.finish(); } else { a.pause(); a.currentTime = t; }
    } catch { /* it ended by itself */ }
  }
}

/** Films `seconds` of a game into <dir>/00000.jpg and on. Returns the number of pictures. With `still`, only the last picture is taken, as still.png. */
async function film(browser, url, id, { seconds, fps = 30, dir, still = false, width = 390, height = 660, scale = 2, palette = 'baize', moment } = {}) {
  fs.mkdirSync(dir, { recursive: true });
  const { m, people, options, views } = script(id, seconds, moment);
  const room = { code: 'TABLE1', gameId: id, hostId: 'me', status: 'playing', options, visibility: 'private', seats: people.length, min: 1, max: 8, seatLabels: null, deadline: null, now: Date.now(), spectators: [],
    members: people.map((p) => ({ ...p, bot: false, connected: true, ping: null, username: null })) };
  const state = (view) => ({ t: 'state', room, view });
  const { page, ctx } = await scriptedPage(browser, { viewport: { width, height }, scale, messages: [welcome({ id: 'me', name: people[0].name, games: games.list() }), state(views[0])] });
  await page.addInitScript((p) => { try { localStorage.setItem('tv_palette', p); } catch { /* the default colour then */ } }, palette);
  await page.clock.install();
  await page.goto(url + '/');
  for (let i = 0; i < 40 && !(await page.$('[data-table-tools]')); i++) await page.clock.runFor(100);
  await page.waitForLoadState('networkidle'); await page.clock.runFor(1500);
  await page.addStyleTag({ content: '.wz-top .iconbtn, [data-table-tools], .howto-btn { visibility: hidden !important; } ::-webkit-scrollbar { display: none; }' });
  await page.evaluate(() => { for (const a of document.getAnimations()) { try { a.finish(); } catch { a.pause(); } } });
  const n = Math.round(seconds * fps), dt = 1000 / fps; let shown = 1, clock = 0;
  for (let f = 0; f < n; f++) {
    while (shown < views.length && f * dt >= m.first + (shown - 1) * m.every) { await page.evaluate((s) => window.__push(s), state(views[shown])); shown++; }
    const step = Math.round((f + 1) * dt) - clock; clock += step;
    await page.clock.runFor(step);
    await page.evaluate(moveOn, dt);
    if (still && f < n - 1) continue;
    await page.evaluate(() => Promise.all([...document.images].filter((i) => !i.complete).map((i) => i.decode().catch(() => {}))));
    await page.screenshot(still ? { path: path.join(dir, 'still.png') } : { path: path.join(dir, `${String(f).padStart(5, '0')}.jpg`), type: 'jpeg', quality: 92 });
  }
  await ctx.close();
  return n;
}
module.exports = { film, script, MOMENTS };
