'use strict';
/**
 * Cup Pong for two to four. The physics is in public/games/cuppong-physics.js (the browser runs it too); this file holds the rules, the
 * table state and the bot.
 *
 * Every side has a rack of lemonade cups. Two or three players are a side each; four play two against two (seats 1 and 3 against 2 and 4)
 * or, if the host likes, everyone for themselves. The thrower always sees the rack they throw at from the same end, so the simulation
 * has one frame. Actions:
 *   { type: 'throw', x, power, arc, seq }  x -1 to 1 (left to right), power 0 to 1 (how far), arc -1 to 1 (flat to a lob)
 *   { type: 'rerack', seq }                closes up the cups you throw at: once a match, before the first ball of a turn
 *   { type: 'target', side, seq }          whose cups to throw at, when there is a choice
 *   { type: 'resign' }
 *
 * Rules: a turn is two balls, the very first one ball (partners throw one each). A cup that is hit is taken away; a ball that bounced on the table first takes a
 * second cup with it. Both balls in and the side has the balls back. When a side has no cups left it gets one last chance: it throws until
 * it misses, and if it clears the other rack too, both sides stand three cups up and play on, with no more last chances.
 */
const P = require('../../public/games/cuppong-physics');
const pacing = require('../pacing');
const { choose, skillOf } = require('../botSkill');

const HAND = { x: 0.006, y: 0.009 };   // nobody throws like a machine: how far a throw strays, in metres (one standard deviation)
const BOT_HAND = { x: 0.04, y: 0.066 };
const MAX_THROWS = 260;                // a safety limit against a match that never finishes
const SIZES = { 6: 3, 10: 4 };         // cups -> rows
const rackOf = (rows) => P.triangle(rows).map(([x, y], id) => ({ id, x, y }));

function createGame(players, { cups = 6, teams = true, last = true, rng = Math.random } = {}) {
  const n = players.length, pairs = n === 4 && teams;
  return {
    players: players.map((p, seat) => ({ id: p.id, name: p.name, seat, side: pairs ? seat % 2 : seat })),
    sides: Array.from({ length: pairs ? 2 : n }, (_, s) => ({ cups: rackOf(SIZES[cups]), out: false, extra: false, closed: false, thrown: 0, at: (s + 1) % (pairs ? 2 : n) })),
    size: cups, pairs, lastOn: last, rng,
    turn: Math.floor(rng() * (pairs ? 2 : n)), // the side whose turn it is
    ball: 1, hits: 0,   // balls thrown this turn, and how many went in. The very first turn is one ball, so that going first is no gift
    last: null,         // { side, against }: a side with no cups left has its last chance
    // a side's `extra`: it and its rival cleared each other, so it stands on three new cups and gets no second last chance
    outs: [],           // the sides in the order they went out
    phase: 'playing', winner: null, draw: false, reason: null,
    throws: 0, seq: 0, shot: null, log: [],
  };
}

const seatOf = (g, id) => g.players.findIndex((p) => p.id === id);
const members = (g, side) => g.players.filter((p) => p.side === side);
const alive = (g) => g.sides.map((s, i) => i).filter((i) => !g.sides[i].out);
/** Who holds the ball: partners take turns. */
const thrower = (g) => { const m = members(g, g.turn); return m[g.sides[g.turn].thrown % m.length].seat; };
const sideName = (g, side) => members(g, side).map((p) => p.name).join(' & ');
const targetOf = (g) => (g.last ? g.last.against : g.sides[g.turn].at);

function nextAlive(g, from) {
  for (let i = 1; i <= g.sides.length; i++) { const s = (from + i) % g.sides.length; if (!g.sides[s].out) return s; }
  return from;
}
function startTurn(g, side) {
  g.turn = side; g.ball = 0; g.hits = 0;
  const me = g.sides[side];
  if (g.sides[me.at].out || me.at === side) me.at = nextAlive(g, side);
}
function finish(g, winner, reason) { g.phase = 'gameOver'; g.winner = winner; g.draw = winner === null; g.reason = reason; }
/** A side is out. The last one left wins; otherwise the side after `by` goes on. */
function goOut(g, side, by) {
  g.sides[side].out = true; g.sides[side].cups = []; g.outs.push(side); g.last = null;
  const left = alive(g);
  if (left.length === 1) finish(g, left[0], 'every other cup is gone'); else startTurn(g, nextAlive(g, by));
}

/** Three new cups for a side that cleared its rival's rack (or whose rival left) while it had none. */
function freshCups(g, side) { Object.assign(g.sides[side], { cups: rackOf(2), closed: true, extra: true }); }

const sameSpots = (a, b) => a.every((c) => b.some(([x, y]) => Math.abs(c.x - x) < 0.001 && Math.abs(c.y - y) < 0.001));
function canClose(g) {
  const cups = g.sides[targetOf(g)].cups, n = cups.length;
  return g.phase === 'playing' && !g.last && !g.ball && !g.sides[g.turn].closed && n >= 2 && n <= (g.size === 10 ? 6 : 4) && !sameSpots(cups, P.tight(n));
}

/** The cup that goes with one hit off the table: the nearest to it. */
const neighbour = (cups, cup) => cups.filter((c) => c.id !== cup.id).sort((a, b) => Math.hypot(a.x - cup.x, a.y - cup.y) - Math.hypot(b.x - cup.x, b.y - cup.y) || a.id - b.id)[0];

function cleanThrow(a) {
  const { x, power, arc } = a;
  return [x, power, arc].every(Number.isFinite) && Math.abs(x) <= 1 && power >= 0 && power <= 1 && Math.abs(arc) <= 1 ? { x, power, arc } : null;
}
const gauss = (rng) => { let u = 0; for (let i = 0; i < 6; i++) u += rng(); return (u - 3) / 0.7071; }; // near enough a bell, and never wild
/** A throw as it leaves the hand: where it was meant to land, plus how much the hand strays. */
function stray(input, rng, hand) {
  const y = P.REACH[0] + (P.REACH[1] - P.REACH[0]) * input.power, k = (y - P.HAND.y) / (P.BACK - P.HAND.y);
  const off = P.aimAt(P.LEAN * input.x * k + gauss(rng) * hand.x * k, y + gauss(rng) * hand.y * k, input.arc);
  return { x: off.x, power: off.power, arc: input.arc };
}

function applyAction(g, playerId, action) {
  if (!action || typeof action !== 'object') return { ok: false, error: 'Invalid action' };
  if (g.phase !== 'playing') return { ok: false, error: 'The game is over' };
  const seat = seatOf(g, playerId);
  if (seat < 0) return { ok: false, error: 'Not a player at this table' };
  const me = g.players[seat], name = me.name;
  if (action.type === 'resign') {
    g.log.push(`${name} resigned`);
    const wasTurn = g.turn, inLast = g.last && (g.last.side === me.side || g.last.against === me.side) ? g.last : null;
    if (g.sides[me.side].out) return { ok: false, error: 'You are out already' };
    g.seq += 1; g.shot = null;
    if (alive(g).length === 2) { g.sides[me.side].out = true; g.outs.push(me.side); finish(g, alive(g)[0], 'resignation'); return { ok: true }; }
    if (inLast && inLast.side !== me.side) freshCups(g, inLast.side); // the rack it had to clear has gone, so its last chance came good
    if (inLast || wasTurn === me.side) goOut(g, me.side, inLast && inLast.side !== me.side ? me.side : wasTurn);
    else { g.sides[me.side].out = true; g.sides[me.side].cups = []; g.outs.push(me.side); for (const s of g.sides) if (g.sides[s.at].out) s.at = nextAlive(g, g.sides.indexOf(s)); }
    return { ok: true };
  }
  if (seat !== thrower(g)) return { ok: false, error: 'Not your turn' };
  // an action names the table it was meant for: a duplicate sent before the new table arrived must not play on it
  if (action.seq !== g.seq) return { ok: false, error: 'The table changed before your throw: try again' };
  if (action.type === 'target') {
    if (g.last || !Number.isInteger(action.side) || !g.sides[action.side] || g.sides[action.side].out || action.side === g.turn) return { ok: false, error: 'You cannot throw at those cups' };
    g.sides[g.turn].at = action.side;
    return { ok: true };
  }
  const at = targetOf(g), foe = g.sides[at], own = g.sides[g.turn];
  if (action.type === 'rerack') {
    if (!canClose(g)) return { ok: false, error: 'You cannot close up the cups now' };
    const spots = P.tight(foe.cups.length);
    foe.cups = foe.cups.map((c, i) => ({ id: c.id, x: spots[i][0], y: spots[i][1] }));
    own.closed = true;
    g.log.push(`${name} closes up the cups`);
    return { ok: true };
  }
  if (action.type !== 'throw') return { ok: false, error: 'Invalid action' };
  const input = cleanThrow(action);
  if (!input) return { ok: false, error: 'Invalid throw' };

  const start = P.launch(stray(input, g.rng, HAND)), cups = foe.cups.map((c) => ({ ...c })), r = P.simulate(start, cups);
  const down = [], turnSide = g.turn;
  if (r.cup !== null) {
    const cup = cups.find((c) => c.id === r.cup), more = r.bounced && neighbour(cups, cup);
    down.push(cup.id); if (more) down.push(more.id);
    foe.cups = foe.cups.filter((c) => !down.includes(c.id));
  }
  g.throws += 1; own.thrown += 1; g.seq += 1;
  const shot = g.shot = { seq: g.seq, seat, side: turnSide, at, start: { v: P.VERSION, ...start }, arc: input.arc, cups, cup: r.cup, down, bounced: r.bounced, rim: r.rim && r.cup === null,
    ms: Math.round(r.t * 1000), ball: g.ball, last: !!g.last, back: false, cleared: false, extra: false, out: null };
  pacing.holdLatest(g, shot.ms * 1.15 + 1150); // the viewer's playback and tail in public/games/cuppong.js
  g.log.push(`${name}: ${r.cup === null ? 'missed' : r.bounced ? `off the table and in, ${down.length} ${down.length === 1 ? 'cup' : 'cups'}` : 'in!'}`);

  if (!foe.cups.length) {
    shot.cleared = true;
    if (g.last) { // the last chance came good
      shot.extra = true; g.last = null;
      for (const s of [turnSide, at]) freshCups(g, s);
      g.log.push('Both racks cleared: three cups each');
      startTurn(g, at);
    } else if (g.lastOn && !foe.extra) {
      g.last = { side: at, against: turnSide }; g.turn = at; g.ball = 0; g.hits = 0;
      g.log.push(`One last chance for ${sideName(g, at)}`);
    } else { shot.out = at; goOut(g, at, turnSide); }
  } else if (g.last) {
    if (r.cup === null) { shot.out = turnSide; goOut(g, turnSide, at); } // a miss ends the last chance, and play goes on after the side that cleared the rack
  } else {
    g.ball += 1; if (r.cup !== null) g.hits += 1;
    if (g.ball === 2) {
      if (g.hits === 2) { shot.back = true; g.ball = 0; g.hits = 0; g.log.push(`${sideName(g, turnSide)}: both in, balls back`); }
      else startTurn(g, nextAlive(g, turnSide));
    }
  }
  if (g.phase === 'playing' && g.throws >= MAX_THROWS) {
    const left = alive(g).map((s) => ({ s, n: g.sides[s].cups.length })).sort((a, b) => b.n - a.n);
    finish(g, left[0].n > left[1].n ? left[0].s : null, 'the throw limit was reached');
  }
  return { ok: true };
}

/** One entry a seat. Sides that went out earlier score lower, and one still standing at the throw limit above them all, so three or four on their own are placed in order. */
function results(g) {
  const rank = g.sides.map((s, i) => (g.draw ? 0 : i === g.winner ? g.sides.length - 1 : g.sides[i].out ? g.outs.indexOf(i) : g.outs.length));
  return g.players.map((p) => ({ score: rank[p.side], winner: !g.draw && p.side === g.winner, draw: g.draw }));
}

function viewFor(g, playerId) {
  const me = seatOf(g, playerId), playing = g.phase === 'playing', up = playing ? thrower(g) : null;
  return {
    game: 'cuppong', name: 'Cup Pong', phase: g.phase,
    players: g.players.map((p) => ({ id: p.id, name: p.name, seat: p.seat, side: p.side })),
    me, mySide: me >= 0 ? g.players[me].side : null,
    myTurn: playing && me >= 0 && me === up, turn: up,
    sides: g.sides.map((s, i) => ({ name: sideName(g, i), cups: s.cups.map((c) => ({ ...c })), out: s.out, closed: s.closed, extra: s.extra })),
    side: playing ? g.turn : null, at: playing ? targetOf(g) : null,
    size: g.size, pairs: g.pairs, extra: g.sides.some((s) => s.extra && !s.out),
    ball: g.ball, ballsLeft: playing ? (g.last ? null : 2 - g.ball) : 0,
    last: playing && g.last ? { ...g.last } : null,
    canClose: canClose(g),
    canPick: playing && !g.last && alive(g).length > 2,
    seq: g.seq, shot: g.shot, throws: g.throws,
    log: g.log.slice(-60).map((text) => ({ card: text })),
    winner: playing ? null : g.winner, draw: !playing && g.draw, reason: g.reason,
  };
}

// ---- the bot ----

/** The bot looks for the cup it is likeliest to hit with the hand it has, tries a bounce when it is good enough to, and throws. */
function botAction(g, rng) {
  const skill = skillOf(rng), hand = { x: BOT_HAND.x * skill.hand, y: BOT_HAND.y * skill.hand };
  if (g.last === null && g.sides.filter((s) => !s.out).length > 2 && g.ball === 0) { // the side with the fewest cups is the nearest to going out
    const foes = alive(g).filter((s) => s !== g.turn), best = foes.sort((a, b) => g.sides[a].cups.length - g.sides[b].cups.length)[0];
    if (best !== g.sides[g.turn].at && g.sides[best].cups.length < g.sides[g.sides[g.turn].at].cups.length && rng() < 0.5) return { type: 'target', side: best, seq: g.seq };
  }
  const cups = g.sides[targetOf(g)].cups;
  if (canClose(g) && cups.length <= 4 && rng() > skill.slip) return { type: 'rerack', seq: g.seq };
  const tries = Math.max(5, Math.round(skill.look / 3)), arcs = [0, 0.3, 0.55];
  const worth = (input) => { let n = 0; for (let i = 0; i < tries; i++) { const r = P.simulate(P.launch(stray(input, rng, hand)), cups); n += r.cup === null ? 0 : r.bounced && cups.length > 1 ? 2 : 1; } return n / tries; };
  const list = cups.map((c) => P.aimAt(c.x, c.y, arcs[Math.floor(rng() * arcs.length)]));
  if (cups.length > 2 && skill.look > 20) {
    const cup = cups[Math.floor(rng() * cups.length)], arc = 0.6;
    for (let p = 0.05; p < 0.36; p += 0.012) { const a = { x: P.aimAt(cup.x, P.BACK, arc).x, power: p, arc }; if (P.simulate(P.launch(a), cups).bounced) list.push(a); }
  }
  const a = choose(rng, list.map((input) => ({ input, s: worth(input) })), (c) => c.s).input, real = stray(a, rng, hand);
  const lim = (n, lo) => Math.max(lo, Math.min(1, n));
  return { type: 'throw', x: lim(real.x, -1), power: lim(real.power, 0), arc: a.arc, seq: g.seq };
}

module.exports = { SIZES, createGame, applyAction, viewFor, botAction, results, seatOf, thrower, targetOf, canClose, rackOf, members };
