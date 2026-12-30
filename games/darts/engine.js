'use strict';
/**
 * Darts for two to six. The board is in public/games/darts-board.js (the page draws it and the server scores with it).
 *
 * A turn is three darts. Games:
 *   301, 501   from that number down to exactly 0. Going below 0 is a bust: the whole turn does not count. With `out` double the last dart
 *              must be a double (or the bull), and being left with 1 is a bust too.
 *   clock      hit 1, then 2, up to 20 and then the 25 or the bull. A double moves two numbers on, a treble three.
 *   high       eight turns each, the most points win.
 * The first to win `legs` legs wins. Actions: { type: 'throw', x, y, seq } the point aimed at, from the middle of the board; { type: 'resign' }.
 */
const B = require('../../public/games/darts-board');
const pacing = require('../pacing');
const { choose, skillOf } = require('../botSkill');

const GAMES = ['301', '501', 'clock', 'high'];
const HAND = 0.022, BOT_HAND = 0.115;      // how far a dart strays from the point it was thrown at (one standard deviation); the board's edge is 1
const REACH = 1.4;                         // the furthest point a player can aim at
const TURNS = 8;                           // of the high score game
const LAST_ROUND = 40;                     // a leg that nobody finishes goes to whoever is closest after this many turns each
const FLIGHT_MS = 420, READ_MS = 480, TURN_MS = 1500;

const gauss = (rng) => { let u = 0; for (let i = 0; i < 6; i++) u += rng(); return (u - 3) / 0.7071; };
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

function createGame(players, { game = '301', out = 'any', legs = 1, rng = Math.random } = {}) {
  const kind = GAMES.includes(game) ? game : '301', g = {
    players: players.map((p) => ({ id: p.id, name: p.name, legs: 0, left: 0, turns: 0, darts: 0, total: 0, best: 0, out: false })),
    game: kind, double: out === 'double' && (kind === '301' || kind === '501'), legsTo: clamp(Math.floor(Number(legs)) || 1, 1, 3), rng,
    leg: 0, first: Math.floor(rng() * players.length), turn: 0, turnFrom: 0,
    board: { seat: null, darts: [] },     // the darts that stick in the board: of the turn that is on, or of the one before until the next dart
    phase: 'playing', winner: null, reason: null, seq: 0, shot: null, log: [],
  };
  startLeg(g, g.first);
  return g;
}
const startOf = (g) => (g.game === '301' || g.game === '501' ? Number(g.game) : g.game === 'clock' ? 1 : 0);
function startLeg(g, first) {
  g.leg += 1; g.first = first; g.turn = first;
  for (const p of g.players) { p.left = startOf(g); p.turns = 0; }
  g.turnFrom = g.players[first].left; g.fresh = true;
}
const say = (g, text) => { g.log.push(text); if (g.log.length > 80) g.log.shift(); };
const alive = (g) => g.players.map((_, i) => i).filter((i) => !g.players[i].out);
const nextSeat = (g, from) => { for (let k = 1; k <= g.players.length; k++) { const i = (from + k) % g.players.length; if (!g.players[i].out) return i; } return from; };
/** How well a seat stands in this leg: higher is better. */
const standing = (g, p) => (g.game === 'clock' || g.game === 'high' ? p.left : -p.left);

function finish(g, winner, reason) { g.phase = 'gameOver'; g.winner = winner; g.reason = reason; }
function winLeg(g, seat, how) {
  const p = g.players[seat]; p.legs += 1; g.shot.leg = true;
  say(g, `${p.name} ${how}${g.legsTo > 1 ? ` and wins leg ${g.leg}` : ''}`);
  if (p.legs >= g.legsTo) return finish(g, seat, how);
  startLeg(g, nextSeat(g, g.first));
}

function endTurn(g) {
  const p = g.players[g.turn]; p.turns += 1;
  const left = alive(g), done = left.every((i) => g.players[i].turns >= p.turns);
  if (done && (g.game === 'high' ? p.turns >= TURNS : p.turns >= LAST_ROUND)) { // the high score game is over, or a leg that has gone on for too long
    const top = Math.max(...left.map((i) => standing(g, g.players[i]))), best = left.filter((i) => standing(g, g.players[i]) === top);
    if (best.length === 1 || p.turns >= LAST_ROUND * 2) return winLeg(g, best[0], g.game === 'high' ? `scored ${g.players[best[0]].left} points` : 'was the closest');
    say(g, 'Level: one more turn each');
  }
  g.turn = nextSeat(g, g.turn); g.turnFrom = g.players[g.turn].left; g.fresh = true;
}

function applyAction(g, playerId, action) {
  if (!action || typeof action !== 'object') return { ok: false, error: 'Invalid action' };
  if (g.phase !== 'playing') return { ok: false, error: 'The game is over' };
  const seat = g.players.findIndex((p) => p.id === playerId);
  if (seat < 0) return { ok: false, error: 'Not a player at this table' };
  const p = g.players[seat];
  if (action.type === 'resign') {
    if (p.out) return { ok: false, error: 'You are out already' };
    p.out = true; g.seq += 1; g.shot = null; say(g, `${p.name} resigned`);
    const left = alive(g);
    if (left.length === 1) finish(g, left[0], 'resignation');
    else if (g.turn === seat) { g.turn = nextSeat(g, seat); g.turnFrom = g.players[g.turn].left; g.fresh = true; }
    return { ok: true };
  }
  if (action.type !== 'throw') return { ok: false, error: 'Invalid action' };
  if (seat !== g.turn) return { ok: false, error: 'Not your turn' };
  if (action.seq !== g.seq) return { ok: false, error: 'The board changed before your throw: try again' }; // a duplicate never throws the next dart
  if (![action.x, action.y].every(Number.isFinite) || Math.abs(action.x) > REACH || Math.abs(action.y) > REACH) return { ok: false, error: 'Invalid throw' };

  if (g.fresh) { g.board = { seat, darts: [] }; g.fresh = false; }
  const x = action.x + gauss(g.rng) * HAND, y = action.y + gauss(g.rng) * HAND, h = B.hit(x, y), was = p.left;
  g.seq += 1; p.darts += 1;
  const shot = g.shot = { seq: g.seq, seat, x, y, n: h.n, m: h.m, points: h.points, label: B.label(h), nth: g.board.darts.length + 1, bust: false, leg: false, from: was, end: false };
  g.board.darts.push({ x, y, label: shot.label, points: h.points });
  let how = null;
  if (g.game === 'clock') {
    const want = was > 20 ? 25 : was;
    if (h.n === want) { p.left = Math.min(22, was + (want === 25 ? 1 : h.m)); if (was <= 20 && p.left > 21) p.left = 21; }
    shot.on = p.left !== was;
    if (p.left > 21) how = 'went round the clock';
  } else if (g.game === 'high') { p.left += h.points; p.total += h.points; }
  else {
    const left = was - h.points;
    if (left < 0 || (g.double && (left === 1 || (left === 0 && h.m !== 2)))) { shot.bust = true; p.left = g.turnFrom; }
    else { p.left = left; if (!left) how = 'checked out'; }
  }
  const sum = shot.bust ? 0 : g.board.darts.reduce((n, d) => n + d.points, 0);
  shot.end = shot.bust || g.board.darts.length === 3 || !!how;
  if (shot.end) {
    shot.sum = sum; if (g.game !== 'clock') p.best = Math.max(p.best, sum);
    if (g.game === '301' || g.game === '501') p.total += shot.bust ? 0 : sum;
    say(g, shot.bust ? `${p.name}: ${shot.label}, bust` : g.game === 'clock' ? `${p.name}: ${g.board.darts.map((d) => d.label).join(', ')}` : `${p.name}: ${g.board.darts.map((d) => d.label).join(', ')} (${sum})`);
  }
  pacing.holdLatest(g, FLIGHT_MS + (shot.end ? TURN_MS : READ_MS));
  if (how) winLeg(g, seat, how); else if (shot.end) endTurn(g);
  return { ok: true };
}

// ---- how to finish ----

const EASE = (f) => (f.n === 25 ? (f.m === 2 ? 5 : 3.4) : f.m === 1 ? 1 : f.m === 2 ? 3 : 4);
const finishes = {};
/** The easiest way to bring `left` to 0 with at most `darts` darts, as fields, or null. */
function checkout(left, darts, double) {
  if (left <= 0 || left > 60 * darts || (double && left < 2)) return null;
  const key = `${left}|${darts}|${double}`;
  if (key in finishes) return finishes[key];
  let best = null;
  for (const f of B.FIELDS) {
    if (f.points > left) continue;
    if (f.points === left) { if (!double || f.m === 2) { const c = EASE(f); if (!best || c < best.cost) best = { cost: c, list: [f] }; } continue; }
    const rest = darts > 1 ? checkout(left - f.points, darts - 1, double) : null, c = rest && 1.5 + EASE(f) + rest.cost;
    if (rest && (!best || c < best.cost)) best = { cost: c, list: [f, ...rest.list] };
  }
  return (finishes[key] = best);
}

function viewFor(g, playerId) {
  const me = g.players.findIndex((p) => p.id === playerId), playing = g.phase === 'playing', up = g.players[g.turn], thrown = g.fresh ? 0 : g.board.darts.length;
  const way = playing && (g.game === '301' || g.game === '501') ? checkout(up.left, 3 - thrown, g.double) : null;
  return {
    game: 'darts', name: 'Darts', phase: g.phase, kind: g.game, double: g.double, legsTo: g.legsTo, leg: g.leg, turns: TURNS,
    players: g.players.map((p, seat) => ({ id: p.id, name: p.name, seat, legs: p.legs, left: p.left, turns: p.turns, out: p.out, best: p.best, average: p.darts ? Math.round((p.total / p.darts) * 30) / 10 : 0 })),
    me, turn: playing ? g.turn : null, myTurn: playing && me === g.turn, thrown,
    board: { seat: g.board.seat, darts: g.board.darts.map((d) => ({ ...d })), old: g.fresh },
    way: way ? way.list.map((f) => ({ n: f.n, m: f.m, label: B.label(f) })) : null,
    seq: g.seq, shot: g.shot ? { ...g.shot } : null,
    winner: playing ? null : g.winner, reason: g.reason, draw: false,
    log: g.log.slice(-60).map((text) => ({ card: text })),
  };
}

/** One entry a seat: more legs first, then who was closer in the last one. Whoever resigned comes last; level seats share a place. */
function results(g) {
  const worth = (p) => [p.out ? 0 : 1, p.legs, standing(g, p)], beats = (a, b) => { for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i]; return false; };
  return g.players.map((p, i) => ({ score: i === g.winner ? g.players.length - 1 : g.players.filter((q, k) => k !== g.winner && beats(worth(p), worth(q))).length, winner: i === g.winner, draw: false }));
}

/** The bot tries every field with the hand it has and takes the one that does best on average. */
function botAction(g) {
  const skill = skillOf(g.rng), hand = BOT_HAND * skill.hand, p = g.players[g.turn], left = p.left, darts = 3 - (g.fresh ? 0 : g.board.darts.length);
  const worth = (h) => {
    if (g.game === 'high') return h.points;
    if (g.game === 'clock') return h.n === (left > 20 ? 25 : left) ? h.m : 0;
    const after = left - h.points;
    if (after === 0 && (!g.double || h.m === 2)) return 400;
    if (after < 0 || (g.double && after < 2)) return -Math.min(120, 40 + g.turnFrom - left);
    return h.points + (after <= 60 && checkout(after, 1, g.double) ? 12 : 0) + (darts > 1 && after <= 40 && checkout(after, darts - 1, g.double) ? 14 : 0);
  };
  const tries = skill.look, list = g.game === 'clock' ? B.FIELDS.filter((f) => f.n === (left > 20 ? 25 : left)) : B.FIELDS;
  const stray = Array.from({ length: tries }, () => [gauss(g.rng) * hand, gauss(g.rng) * hand]);
  const pick = choose(g.rng, list.map((f) => { const c = B.centre(f.n, f.m); let s = 0; for (const [dx, dy] of stray) s += worth(B.hit(c.x + dx, c.y + dy)); return { c, s }; }), (o) => o.s).c;
  return { type: 'throw', x: clamp(pick.x + gauss(g.rng) * hand, -REACH, REACH), y: clamp(pick.y + gauss(g.rng) * hand, -REACH, REACH), seq: g.seq };
}

module.exports = { GAMES, HAND, REACH, TURNS, LAST_ROUND, createGame, applyAction, viewFor, results, botAction, checkout, alive };
