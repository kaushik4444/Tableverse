'use strict';
/**
 * Archery for two to six. An end is three arrows each; then the target moves back (option `distance`) and the wind turns.
 *
 *   points   the most points after `ends` ends win. Level: more tens, then more arrows in the middle of the ten; still level, they share it.
 *   last     after every end the lowest score is out (level: the arrow furthest from the middle), until one is left.
 *
 * The page sends where the sight was and how far the bow was drawn: { type: 'shoot', x, y, draw, seq }, from the middle of the face, whose
 * edge is 1; y goes down. The wind pushes the arrow, a bow that is not fully drawn drops it, and nobody's hand is quite still.
 */
const pacing = require('../pacing');
const { choose, skillOf } = require('../botSkill');

const DISTANCES = { grow: [30, 40, 50, 60, 70], near: [30], far: [70] };
const WIND = { off: 0, light: 5, strong: 9 };  // the strongest wind there can be
const PUSH = 0.085;                            // how far one point of wind pushes an arrow at 50 metres
const DROP = 1.5;                              // how far an arrow falls short with no draw at all
const HAND = 0.03, BOT_HAND = 0.15;            // how far an arrow strays at 50 metres (one standard deviation)
const REACH = 2.5, MIN_DRAW = 0.3, ARROWS = 3, INNER = 0.05;
const FLIGHT_MS = 700, READ_MS = 500, TURN_MS = 1300;

const gauss = (rng) => { let u = 0; for (let i = 0; i < 6; i++) u += rng(); return (u - 3) / 0.7071; };
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const ringOf = (r) => (r > 1 ? 0 : Math.max(1, 10 - Math.floor(r * 10)));

function createGame(players, { ends = 5, mode = 'points', distance = 'grow', wind = 'light', rng = Math.random } = {}) {
  const g = {
    players: players.map((p) => ({ id: p.id, name: p.name, total: 0, end: 0, tens: 0, inner: 0, far: 0, out: false, outAt: null, gone: false, card: [] })),
    mode: mode === 'last' && players.length > 2 ? 'last' : 'points', ends: clamp(Math.floor(Number(ends)) || 5, 1, 10),
    line: DISTANCES[distance] || DISTANCES.grow, windMax: Object.hasOwn(WIND, wind) ? WIND[wind] : WIND.light, rng,
    round: 0, first: Math.floor(rng() * players.length), turn: 0, shot: null, arrows: 0, stuck: [], fresh: false,
    phase: 'playing', winners: [], reason: null, seq: 0, log: [],
  };
  startEnd(g, g.first);
  return g;
}
const say = (g, text) => { g.log.push(text); if (g.log.length > 80) g.log.shift(); };
const alive = (g) => g.players.map((_, i) => i).filter((i) => !g.players[i].out);
const nextSeat = (g, from) => { for (let k = 1; k <= g.players.length; k++) { const i = (from + k) % g.players.length; if (!g.players[i].out) return i; } return from; };
const metres = (g) => g.line[Math.min(g.round - 1, g.line.length - 1)];
/** Further away, everything counts for more. */
const reachOf = (g) => metres(g) / 50;

function startEnd(g, first) {
  g.round += 1; g.first = first; g.turn = first; g.arrows = 0; g.fresh = true;
  const n = g.windMax ? Math.round((0.15 + 0.85 * g.rng()) * g.windMax) : 0, up = g.windMax ? Math.round((g.rng() * 2 - 1) * g.windMax * 0.35) : 0;
  g.wind = { x: (g.rng() < 0.5 ? -1 : 1) * n || 0, y: up || 0 };
  g.shotBy = new Set();
  for (const p of g.players) { p.end = 0; p.far = 0; }
}
const better = (a, b) => b.total - a.total || b.tens - a.tens || b.inner - a.inner;
function finish(g, winners, reason) { g.phase = 'gameOver'; g.winners = winners; g.reason = reason; }

function endOfEnd(g) {
  const left = alive(g);
  if (g.mode === 'last') {
    const low = left.slice().sort((a, b) => g.players[a].end - g.players[b].end || g.players[b].far - g.players[a].far)[0], p = g.players[low];
    p.out = true; p.outAt = g.round; g.shot.outs = low; say(g, `${p.name} is out with ${p.end}`);
    if (left.length === 2) return finish(g, alive(g), 'the last one shooting');
  } else if (g.round >= g.ends) {
    const order = left.map((i) => g.players[i]).sort(better), top = left.filter((i) => better(g.players[i], order[0]) === 0);
    return finish(g, top, 'points');
  }
  startEnd(g, nextSeat(g, g.first));
}
function nextTurn(g) {
  g.shotBy.add(g.turn);
  const next = nextSeat(g, g.turn);
  if (g.players.every((p, i) => p.out || g.shotBy.has(i))) return endOfEnd(g);
  g.turn = next; g.arrows = 0; g.fresh = true;
}

function applyAction(g, playerId, action) {
  if (!action || typeof action !== 'object') return { ok: false, error: 'Invalid action' };
  if (g.phase !== 'playing') return { ok: false, error: 'The game is over' };
  const seat = g.players.findIndex((p) => p.id === playerId);
  if (seat < 0) return { ok: false, error: 'Not a player at this table' };
  const p = g.players[seat];
  if (action.type === 'resign') {
    if (p.out) return { ok: false, error: 'You are out already' };
    p.out = p.gone = true; g.seq += 1; g.shot = { seq: g.seq, seat, resigned: true }; say(g, `${p.name} resigned`);
    const left = alive(g);
    if (left.length === 1) finish(g, left, 'resignation'); else if (g.turn === seat) nextTurn(g);
    return { ok: true };
  }
  if (action.type !== 'shoot') return { ok: false, error: 'Invalid action' };
  if (seat !== g.turn) return { ok: false, error: 'Not your turn' };
  if (action.seq !== g.seq) return { ok: false, error: 'The target changed before your shot: try again' };
  const { x, y, draw } = action;
  if (![x, y, draw].every(Number.isFinite) || Math.abs(x) > REACH || Math.abs(y) > REACH || draw < MIN_DRAW || draw > 1) return { ok: false, error: 'Invalid shot' };

  if (g.fresh) { g.stuck = []; g.fresh = false; }
  const k = reachOf(g), hand = HAND * k * (2 - draw);
  const at = { x: x + g.wind.x * PUSH * k + gauss(g.rng) * hand, y: y + g.wind.y * PUSH * k + (1 - draw) * DROP * k + gauss(g.rng) * hand };
  const r = Math.sqrt(at.x * at.x + at.y * at.y), points = ringOf(r), inner = r <= INNER;
  g.seq += 1; g.arrows += 1; p.total += points; p.end += points; p.far = Math.max(p.far, r); if (points === 10) p.tens += 1; if (inner) p.inner += 1;
  g.stuck.push({ x: at.x, y: at.y, points });
  g.shot = { seq: g.seq, seat, x: at.x, y: at.y, points, inner, nth: g.arrows, end: g.arrows === ARROWS, sum: p.end, metres: metres(g), wind: { ...g.wind }, outs: null };
  pacing.holdLatest(g, FLIGHT_MS + (g.shot.end ? TURN_MS : READ_MS));
  if (g.arrows === ARROWS) { p.card.push(p.end); say(g, `${p.name}: ${g.stuck.map((a) => a.points || 'miss').join(', ')} (${p.end})`); nextTurn(g); }
  return { ok: true };
}

function viewFor(g, playerId) {
  const me = g.players.findIndex((p) => p.id === playerId), playing = g.phase === 'playing';
  return {
    game: 'archery', name: 'Archery', phase: g.phase, mode: g.mode, ends: g.mode === 'last' ? null : g.ends, round: g.round, metres: metres(g), wind: { ...g.wind }, windy: g.windMax > 0, arrowsEach: ARROWS,
    players: g.players.map((p, seat) => ({ id: p.id, name: p.name, seat, total: p.total, end: p.end, tens: p.tens, out: p.out, gone: p.gone, card: p.card.slice() })),
    me, turn: playing ? g.turn : null, myTurn: playing && me === g.turn, arrows: g.fresh ? 0 : g.arrows,
    stuck: g.stuck.map((a) => ({ ...a })), old: g.fresh,
    seq: g.seq, shot: g.shot ? { ...g.shot } : null, winners: g.winners.slice(), reason: g.reason, draw: !playing && g.winners.length > 1,
    log: g.log.slice(-60).map((text) => ({ card: text })),
  };
}

/** One entry a seat: places from the points, or from how long each lasted. Level seats share a place. */
function results(g) {
  const key = (p) => (g.mode === 'last' ? [p.gone ? 0 : 1, p.out ? p.outAt || 0 : 99] : [p.gone ? 0 : 1, p.total, p.tens, p.inner]);
  const beats = (a, b) => { for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] > b[i]; return false; };
  return g.players.map((p, i) => { const won = g.winners.includes(i); return { score: won ? g.players.length - 1 : g.players.filter((q, k) => k !== i && !g.winners.includes(k) && beats(key(p), key(q))).length, winner: won, draw: false }; });
}

/** The bot reads the wind, more or less well, and holds the bow at full draw. */
function botAction(g) {
  const skill = skillOf(g.rng), k = reachOf(g), hand = BOT_HAND * skill.hand * (0.6 + 0.4 * k), read = () => 1 - gauss(g.rng) * 0.22 * skill.hand;
  const tries = [read(), read(), 1], best = choose(g.rng, tries, (q) => -Math.abs(1 - q));
  return { type: 'shoot', x: clamp(-g.wind.x * PUSH * k * best + gauss(g.rng) * hand, -REACH, REACH), y: clamp(-g.wind.y * PUSH * k * best + gauss(g.rng) * hand, -REACH, REACH), draw: 1, seq: g.seq };
}

module.exports = { DISTANCES, WIND, PUSH, DROP, HAND, REACH, MIN_DRAW, ARROWS, INNER, ringOf, createGame, applyAction, viewFor, results, botAction, alive, metres, reachOf };
