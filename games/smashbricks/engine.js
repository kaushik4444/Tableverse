'use strict';
/**
 * Smash Bricks for one to four. Everybody plays their own board at the same time; how a board moves is in
 * public/games/smashbricks-rules.js, which the page runs too. This file holds the table: whose steps are made when, the stones players
 * send each other, the bots, and who wins.
 *
 * A page sends { type: 'moves', t, xs }: where its bar went on each tick from tick t on. The server makes exactly those steps. Nobody can play
 * faster than the clock (`credit`), and a board whose page says nothing for QUIET_MS is played on by the table with its bar at rest, so
 * a lost line stops nobody. { type: 'tick' } is the table's own clock: it moves the bots.
 *
 *   last    three lives; the last one playing wins. Alone: for as many points as you can.
 *   walls3, walls5   the first to clear so many walls. A lost ball costs time, not a life.
 */
const R = require('../../public/games/smashbricks-rules');
const { skillOf } = require('../botSkill');

const GOALS = { last: 0, walls3: 3, walls5: 5 };
const GAP_MS = 150;            // the table's clock
const QUIET_MS = 1500, BURST = 100, MAX_STEPS = 60; // the wait for a silent page; the most ticks a page may be ahead by; the most in one message
const LIVES = 3, MAX_WALLS = 40, STONES = 3;        // STONES: the most rows that come in at one time
const BOT_MISS = { hand: 6.6, reach: 2.2 };         // how far beside the ball a bot puts its bar, and how far it moves in a tick

const gauss = (rng) => { let u = 0; for (let i = 0; i < 6; i++) u += rng(); return (u - 3) / 0.7071; };

function createGame(players, options = {}, rng = Math.random, now = Date.now) {
  if (players.length < 1 || players.length > 4) throw new Error('Smash Bricks is for 1 to 4 players');
  const goal = Object.hasOwn(GOALS, options.goal) ? options.goal : 'last', seed = Math.floor(rng() * 0x7fffffff), at = now();
  return {
    players: players.map((p) => ({ id: p.id, name: p.name })),
    options: { goal, stones: options.stones !== false }, rng, now,
    boards: players.map(() => R.create(seed, GOALS[goal] ? null : LIVES)), // the same walls and the same luck for everybody
    seats: players.map(() => ({ sent: 0, credit: BURST, heard: at, last: 500, aim: null, done: at })),
    order: [],                       // the seats in the order they went out
    bots: new Set(), tickAt: at, runAt: null, pausedAt: null, goalMs: null,
    phase: 'playing', winner: null, reason: null, event: null, seq: 0, log: [],
  };
}
const say = (g, text) => { g.log.push(text); if (g.log.length > 60) g.log.shift(); };
const emit = (g, e) => { g.event = { seq: ++g.seq, ...e }; };
const alive = (g) => g.boards.map((_, i) => i).filter((i) => !g.boards[i].out);

function finish(g, winner, reason, now) {
  g.phase = 'gameOver'; g.winner = winner; g.reason = reason; g.goalMs = g.runAt === null ? 0 : Math.max(0, Math.round(now - g.runAt));
  emit(g, { type: 'over', by: winner });
}

/** One step of a board, and what it means to the table. */
function move(g, i, input, now) {
  const S = g.boards[i], seat = g.seats[i], events = [];
  R.step(S, input, events); seat.last = input % R.LAUNCH;
  if (S.sent > seat.sent) {
    const rows = S.sent - seat.sent; seat.sent = S.sent;
    const to = g.options.stones ? alive(g).filter((j) => j !== i) : [];
    if (to.length) { for (const j of to) g.seats[j].stones = Math.min(STONES, (g.seats[j].stones || 0) + rows); emit(g, { type: 'stones', by: i, rows }); }
  }
  // stones come in while the ball is well below them, so that no ball is ever inside a brick
  if (seat.stones && S.balls.every((b) => b.y > R.TOP + (R.ROWS + 1) * R.BH)) { const n = seat.stones; seat.stones = 0; R.stones(S, n); }
  for (const e of events) {
    if (e.k === 'wall') { say(g, `${g.players[i].name} cleared wall ${e.n}`); emit(g, { type: 'wall', by: i, n: e.n }); const goal = GOALS[g.options.goal] || MAX_WALLS; if (S.wall >= goal) { finish(g, i, 'walls', now); return; } }
    if (e.k === 'lost') emit(g, { type: 'lost', by: i, lives: S.lives });
    if (e.k === 'out') { goOut(g, i, now); if (g.phase === 'gameOver') return; }
  }
}
function goOut(g, i, now) {
  g.boards[i].out = true; g.order.push(i); say(g, `${g.players[i].name} is out with ${g.boards[i].points} points`);
  const left = alive(g);
  if (g.players.length === 1) finish(g, null, 'out', now);
  else if (left.length === 1) finish(g, left[0], 'last', now);
  else emit(g, { type: 'out', by: i });
}

/** Where a bot puts its bar: under the ball, more or less. */
function botInput(g, i) {
  const S = g.boards[i], seat = g.seats[i], skill = skillOf(g.rng), to = R.comingTo(S);
  if (S.wait > 0) seat.aim = null; // a new ball, a new guess
  else if (seat.aim === null || seat.returns !== S.returns) { seat.returns = S.returns; seat.aim = gauss(g.rng) * BOT_MISS.hand * (0.6 + 0.4 * skill.hand) * (1 + 0.09 * S.wall); }
  const gift = S.gifts.find((o) => o.y > 70), want = to === null || seat.aim === null ? (gift ? gift.x : S.x * 0.9 + 5) : to + seat.aim, far = want - S.x, reach = BOT_MISS.reach;
  return Math.round(Math.max(0, Math.min(R.W, S.x + Math.max(-reach, Math.min(reach, far)))) * 10) + (S.wait > 0 && S.wait < 40 ? R.LAUNCH : 0);
}

/** The table's clock: bots play up to now, and so does the board of a page that has gone silent. */
function tick(g, now) {
  if (g.runAt === null) { g.runAt = now; g.seats.forEach((s) => { s.heard = s.done = now; }); }
  g.tickAt = now;
  for (let i = 0; i < g.players.length && g.phase === 'playing'; i++) {
    const s = g.seats[i], S = g.boards[i], bot = g.bots.has(g.players[i].id);
    if (S.out) continue;
    const from = bot ? s.done : Math.max(s.done, s.heard + QUIET_MS), n = Math.min(300, Math.floor((now - from) / R.TICK_MS));
    if (n <= 0) continue;
    s.done = from + n * R.TICK_MS;
    for (let k = 0; k < n && g.phase === 'playing' && !S.out; k++) move(g, i, bot ? botInput(g, i) : s.last, now);
  }
  return { ok: true };
}

function applyAction(g, playerId, action) {
  if (playerId === null && action && action.type === 'tick') return tick(g, typeof action.at === 'number' ? action.at : g.now());
  const i = g.players.findIndex((p) => p.id === playerId);
  if (i < 0) return { ok: false, error: 'You are not a player in this game' };
  if (g.phase === 'gameOver') return { ok: false, error: 'The game is over' };
  const S = g.boards[i], s = g.seats[i], now = g.now();
  if (S.out) return { ok: true, late: true }; // the page had not heard yet
  if (!action || action.type !== 'moves' || !Number.isInteger(action.t) || !Array.isArray(action.xs) || !action.xs.length || action.xs.length > MAX_STEPS || !action.xs.every((x) => Number.isInteger(x) && x >= 0 && x <= R.LAUNCH + 1000)) return { ok: false, error: 'Invalid moves' };
  if (g.runAt === null) { g.runAt = now; g.seats.forEach((q) => { q.heard = q.done = now; }); }
  s.credit = Math.min(BURST, s.credit + (now - s.heard) / R.TICK_MS); s.heard = now; s.done = now;
  if (action.t > S.t) return { ok: true, late: true }; // moves from before the table played on: the page starts again from what it is sent
  for (const x of action.xs.slice(S.t - action.t)) {
    if (s.credit < 1 || g.phase !== 'playing' || S.out) break;
    s.credit -= 1; move(g, i, x, now);
  }
  return { ok: true };
}

const autoAction = (g) => (g.phase === 'gameOver' ? null : { type: 'tick', at: Math.max(g.tickAt + GAP_MS, 0) });
const autoDelayMs = (g) => Math.max(1, g.tickAt + GAP_MS - g.now());
function pauseClock(g, now) { if (g.pausedAt === null) g.pausedAt = now; }
function resumeClock(g, now) {
  if (g.pausedAt === null) return;
  const gap = Math.max(0, now - g.pausedAt); g.pausedAt = null; g.tickAt += gap; if (g.runAt !== null) g.runAt += gap;
  for (const s of g.seats) { s.heard += gap; s.done += gap; }
}
function syncBots(g, ids) {
  g.players.forEach((p, i) => { if (ids.includes(p.id) && !g.bots.has(p.id)) g.seats[i].done = Math.max(g.seats[i].done, g.tickAt); });
  g.bots = new Set(ids);
}

function viewFor(g, playerId) {
  const me = g.players.findIndex((p) => p.id === playerId);
  return {
    game: 'smashbricks', name: 'Smash Bricks', me, phase: g.phase, options: { ...g.options }, goal: GOALS[g.options.goal], goalMs: g.goalMs, running: g.runAt !== null,
    players: g.players.map((p, i) => ({ id: p.id, name: p.name, out: g.boards[i].out, points: g.boards[i].points, wall: g.boards[i].wall, lives: g.boards[i].lives, best: g.boards[i].best, smashed: g.boards[i].smashed, stones: g.seats[i].stones || 0 })),
    boards: g.boards.map(R.copy), myTurn: g.phase === 'playing' && me >= 0 && !g.boards[me].out,
    winner: g.winner, reason: g.reason, event: g.event ? { ...g.event } : null, log: g.log.slice(-40).map((text) => ({ card: text })),
  };
}
/** The score is the points; `place` decides who came where, since the last one playing need not have the most points. */
function results(g) {
  const rank = (i) => (i === g.winner ? 1e9 : GOALS[g.options.goal] ? g.boards[i].wall * 1e6 - R.left(g.boards[i]) : g.boards[i].out ? g.order.indexOf(i) : 1e8);
  return g.players.map((_, i) => ({ score: g.boards[i].points, winner: g.winner === i && g.players.length > 1, draw: false, place: 1 + g.players.filter((q, k) => rank(k) > rank(i)).length }));
}
const resign = (g, i) => { if (!g.boards[i].out) goOut(g, i, g.now()); };

module.exports = { GOALS, GAP_MS, QUIET_MS, BURST, LIVES, createGame, applyAction, autoAction, autoDelayMs, pauseClock, resumeClock, syncBots, viewFor, results, alive, tick, resign };
