'use strict';
/**
 * Pool (eight-ball) for two. The physics is in public/games/pool-physics.js (the browser runs it too); this file holds the rules, the
 * table state and the bot.
 *
 * Actions: { type: 'shoot', angle, power, side, top, seq, cue?, call? } or { type: 'resign' }. `angle` is in radians from straight up the
 * table (-pi to pi, positive to the right), `power` 0 to 1, `side` and `top` the spin (-1 to 1), `cue` { x, y } where the white is set
 * down when it is in hand, `call` the pocket (0 to 5) named for the 8.
 *
 * Rules (the usual casual ones):
 *  - The table is open after the break. The first ball pocketed with a fair shot after it decides the groups: plain (1 to 7) or striped (9 to 15).
 *  - Pocket a ball of your own with a fair shot and you shoot again. Otherwise the turn passes.
 *  - A foul (the white falls, it meets nothing, it meets the wrong ball first, or nothing reaches a cushion or a pocket after it
 *    met a ball) gives the other player the white in hand: anywhere on the table.
 *  - Once your seven are down, the 8. In the pocket you called (unless the host turned calling off) it wins the rack; early, elsewhere or
 *    with a foul it loses it. The 8 on the break goes back on its spot.
 *  - First to the number of racks the host chose. The breaks alternate.
 */
const P = require('../../public/games/pool-physics');
const pacing = require('../pacing');
const { choose, skillOf } = require('../botSkill');

const R = P.R, PI = Math.PI;
const HEAD = 0.5;           // the break is played from behind this line
const FOOT = [0.5, 1.5];    // the front ball of the rack, and the spot of the 8
const MAX_SHOTS = 400;      // a safety limit against a match that never finishes
const kindOf = (id) => (id === 8 ? 'eight' : id === 0 ? 'cue' : id < 8 ? 'plain' : 'striped');
const other = (kind) => (kind === 'plain' ? 'striped' : 'plain');

/** The rack: the 8 in the middle, one ball of each group in the back corners, the rest as they come, all but touching. */
function rack(rng) {
  const bag = [1, 2, 3, 4, 5, 6, 7, 9, 10, 11, 12, 13, 14, 15];
  for (let i = bag.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [bag[i], bag[j]] = [bag[j], bag[i]]; }
  const take = (kind) => bag.splice(bag.findIndex((id) => !kind || kindOf(id) === kind), 1)[0];
  const corner = rng() < 0.5 ? 'plain' : 'striped', fixed = { 4: 8, 10: take(corner), 14: take(other(corner)) }, balls = [], gap = 2 * R + 0.0006;
  let n = 0;
  for (let row = 0; row < 5; row++) for (let c = 0; c <= row; c++, n++) {
    const off = () => (rng() - 0.5) * 0.0005; // no two racks lie quite the same
    balls.push({ id: fixed[n] || take(), x: FOOT[0] + (c - row / 2) * gap + off(), y: FOOT[1] + row * gap * 0.8661 + off() });
  }
  return balls.sort((a, b) => a.id - b.id);
}

function createGame(players, { race = 1, call = true, rng = Math.random } = {}) {
  const g = {
    players: players.map((p, seat) => ({ id: p.id, name: p.name, seat })),
    race, call, rng,
    racks: [0, 0],
    breaker: rng() < 0.5 ? 0 : 1,
    turn: 0, phase: 'playing', winner: null, draw: false, reason: null,
    shots: 0, seq: 0, shot: null, log: [],
  };
  newRack(g);
  return g;
}

function newRack(g) {
  g.balls = [{ id: 0, x: 0.5, y: HEAD - 0.06 }, ...rack(g.rng)];
  g.groups = [null, null];
  g.broken = false;
  g.hand = 'line'; // the white may be set anywhere behind the line; 'table' is anywhere at all; null is where it lies
  g.turn = g.breaker;
}

const seatOf = (g, id) => g.players.findIndex((p) => p.id === id);
const left = (balls, kind) => balls.filter((b) => kindOf(b.id) === kind).length;
/** The balls this seat may meet first. */
function targets(g, seat, balls = g.balls) {
  const mine = g.groups[seat];
  if (!mine) return balls.filter((b) => b.id !== 0 && b.id !== 8);
  return left(balls, mine) ? balls.filter((b) => kindOf(b.id) === mine) : balls.filter((b) => b.id === 8);
}
const onEight = (g, seat, balls = g.balls) => !!g.groups[seat] && left(balls, g.groups[seat]) === 0;

const clash = (balls, x, y) => balls.some((b) => b.id !== 0 && Math.hypot(b.x - x, b.y - y) < 2 * R + 0.0005);
const onTable = (x, y, hand) => x >= R && x <= 1 - R && y >= R && y <= (hand === 'line' ? HEAD : P.LONG - R);

/** The nearest free place to (x, y) for a ball that goes back on the table. */
function freeSpot(balls, x, y, hand = 'table') {
  for (let ring = 0; ring < 60; ring++) for (let k = 0; k < (ring ? 16 : 1); k++) {
    const a = (k * PI) / 8, px = x + Math.sin(a) * ring * 0.014, py = y + Math.cos(a) * ring * 0.014;
    if (onTable(px, py, hand) && !clash(balls, px, py)) return [px, py];
  }
  return [x, y];
}

/** Plays a shot on a copy of the table. Returns { error } or what it did: the balls after it, the foul, who shoots, who won the rack. */
function plan(g, seat, a) {
  if (!a || typeof a !== 'object' || a.type !== 'shoot') return { error: 'Invalid action' };
  const { angle, power, side = 0, top = 0 } = a;
  if (![angle, power, side, top].every(Number.isFinite)) return { error: 'Invalid action' };
  if (Math.abs(angle) > PI + 1e-9 || Math.abs(side) > 1 || Math.abs(top) > 1) return { error: 'Invalid action' };
  if (power <= 0 || power > 1) return { error: 'Choose a power between 0 and 1' };
  const white = g.balls.find((b) => b.id === 0), eight = onEight(g, seat);
  let { x, y } = white;
  if (g.hand && a.cue) {
    if (![a.cue.x, a.cue.y].every(Number.isFinite)) return { error: 'Invalid action' };
    ({ x, y } = a.cue);
    if (!onTable(x, y, g.hand)) return { error: g.hand === 'line' ? 'Set the white behind the line for the break' : 'Set the white on the table' };
    if (clash(g.balls, x, y)) return { error: 'The white lies on another ball' };
  }
  const named = eight && g.call;
  if (named && !(Number.isInteger(a.call) && a.call >= 0 && a.call < 6)) return { error: 'Call a pocket for the 8 first' };

  const cue = P.strike(x, y, { angle, power, side, top }), start = [cue, ...g.balls.filter((b) => b.id !== 0)], res = P.simulate(start);
  const down = res.fallen.map((f) => f.id), legal = targets(g, seat).map((b) => b.id), breaking = !g.broken;
  const foul = down.includes(0) ? 'scratch' : res.first === null ? 'nothing' : !breaking && !legal.includes(res.first) ? 'wrong'
    : !down.length && !res.rail ? 'soft' : null;

  let balls = res.balls;
  const groups = g.groups.slice(), pots = down.filter((id) => id !== 0 && id !== 8);
  let won = null, why = null, spotted = false;
  if (down.includes(8)) {
    if (breaking) { const [ex, ey] = freeSpot(balls, FOOT[0], FOOT[1]); balls = [...balls, { id: 8, x: ex, y: ey }]; spotted = true; }
    else if (!eight) { won = 1 - seat; why = 'early'; }
    else if (foul) { won = 1 - seat; why = 'foul'; }
    else if (named && res.fallen.find((f) => f.id === 8).pocket !== a.call) { won = 1 - seat; why = 'pocket'; }
    else { won = seat; why = 'eight'; }
  }
  let set = null;
  if (!breaking && !foul && won === null && !groups[seat] && pots.length) { set = kindOf(pots[0]); groups[seat] = set; groups[1 - seat] = other(set); }
  const mine = groups[seat] ? pots.filter((id) => kindOf(id) === groups[seat]) : pots;
  const again = won === null && !foul && (mine.length > 0 || (breaking && spotted));
  if (down.includes(0)) { const [cx, cy] = freeSpot(balls, 0.5, HEAD); balls = [...balls, { id: 0, x: cx, y: cy }]; }
  balls = balls.slice().sort((p, q) => p.id - q.id);
  return { balls, groups, foul, won, why, set, spotted, again, mine: mine.length, down, res, breaking,
    start: { v: P.VERSION, cue: [cue.x, cue.y, cue.vx, cue.vy, cue.sx, cue.sy, cue.q], balls: start.slice(1).map((b) => [b.id, b.x, b.y]) } };
}

const FOULS = { scratch: 'the white fell', nothing: 'the white met no ball', wrong: 'the wrong ball first', soft: 'no ball reached a cushion' };
const WHY = { early: 'the 8 fell too early', foul: 'the 8 fell on a foul', pocket: 'the 8 fell in another pocket', eight: 'the 8 is down' };

function finish(g, winner, reason) { g.phase = 'gameOver'; g.winner = winner; g.draw = winner === null; g.reason = reason; }

function applyAction(g, playerId, action) {
  if (!action || typeof action !== 'object') return { ok: false, error: 'Invalid action' };
  if (g.phase !== 'playing') return { ok: false, error: 'The game is over' };
  const seat = seatOf(g, playerId);
  if (seat < 0) return { ok: false, error: 'Not a player at this table' };
  if (action.type === 'resign') { finish(g, 1 - seat, 'resignation'); g.log.push(`${g.players[seat].name} resigned`); return { ok: true }; }
  if (seat !== g.turn) return { ok: false, error: 'Not your turn' };
  // a shot names the table it was aimed at: a duplicate sent before the new table arrived must not play on it
  if (action.seq !== g.seq) return { ok: false, error: 'The table changed before your shot: aim again' };
  const p = plan(g, seat, action);
  if (p.error) return { ok: false, error: p.error };

  const name = g.players[seat].name, rackNo = g.racks[0] + g.racks[1] + 1;
  g.balls = p.balls; g.groups = p.groups; g.broken = true; g.shots += 1;
  g.hand = p.foul ? 'table' : null;
  g.shot = { seq: ++g.seq, seat, start: p.start, ms: Math.round(p.res.t * 1000), down: p.down, foul: p.foul, foulText: p.foul ? FOULS[p.foul] : null, set: p.set, spotted: p.spotted,
    again: p.again, mine: p.mine, call: Number.isInteger(action.call) && onEightBefore(p, g, seat) ? action.call : null, rack: rackNo, won: p.won, why: p.why ? WHY[p.why] : null };
  pacing.holdLatest(g, 1250 + g.shot.ms + 500); // the viewer's set-up and tail in public/games/pool.js
  if (p.down.length) g.log.push(`${name}: ${p.down.filter((id) => id).map((id) => `the ${id}`).join(', ') || 'the white'} down`);
  if (p.set) g.log.push(`${name} plays the ${p.set} balls`);
  if (p.foul) g.log.push(`${name}: foul, ${FOULS[p.foul]}`);
  if (p.won !== null) {
    g.racks[p.won] += 1;
    g.log.push(`${g.players[p.won].name} wins rack ${rackNo}: ${WHY[p.why]}`);
    if (g.racks[p.won] >= g.race) { finish(g, p.won, WHY[p.why]); return { ok: true }; }
    g.breaker = 1 - g.breaker;
    newRack(g);
    return { ok: true };
  }
  if (g.shots >= MAX_SHOTS) {
    const l = [0, 1].map((s) => (g.groups[s] ? left(g.balls, g.groups[s]) : 7)), ahead = g.racks[0] - g.racks[1] || l[1] - l[0];
    finish(g, ahead ? (ahead > 0 ? 0 : 1) : null, 'the shot limit was reached');
    return { ok: true };
  }
  if (!p.again) g.turn = 1 - seat;
  return { ok: true };
}
/** Was the 8 the ball to play before this shot? */
const onEightBefore = (p, g, seat) => !p.breaking && !!g.groups[seat] && !p.set && !p.start.balls.some(([id]) => kindOf(id) === g.groups[seat]);

function viewFor(g, playerId) {
  const me = seatOf(g, playerId), playing = g.phase === 'playing';
  return {
    game: 'pool', name: 'Pool', phase: g.phase,
    players: g.players.map((p) => ({ id: p.id, name: p.name, seat: p.seat })),
    me, myTurn: playing && me >= 0 && me === g.turn, turn: g.turn,
    balls: g.balls.map((b) => ({ id: b.id, x: b.x, y: b.y })),
    groups: g.groups.slice(),
    left: [0, 1].map((s) => (g.groups[s] ? g.balls.filter((b) => kindOf(b.id) === g.groups[s]).map((b) => b.id) : null)),
    targets: playing ? targets(g, g.turn).map((b) => b.id) : [],
    inHand: playing ? g.hand : null,
    callEight: playing && g.call && onEight(g, g.turn),
    broken: g.broken,
    race: g.race, racks: g.racks.slice(), rackNo: g.racks[0] + g.racks[1] + (playing ? 1 : 0),
    shots: g.shots, seq: g.seq, shot: g.shot,
    log: g.log.slice(-60).map((text) => ({ card: text })),
    winner: playing ? null : g.winner, draw: !playing && g.draw, reason: g.reason,
  };
}

const results = (g) => g.players.map((p, s) => ({ score: g.draw ? 0.5 : g.winner === s ? 1 : 0, winner: !g.draw && g.winner === s, draw: g.draw }));

// ---- the bot ----

const HAND = { angle: 0.0125, power: 0.07 }; // a fair bot's hand: at most 0.7 degrees and a fourteenth of the power

function wayClear(balls, ax, ay, bx, by, but, width = 2 * R) {
  const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy || 1;
  return balls.every((c) => {
    if (but.includes(c.id)) return true;
    const t = ((c.x - ax) * dx + (c.y - ay) * dy) / l2;
    if (t <= 0 || t >= 1.02) return Math.hypot(c.x - bx, c.y - by) >= width * 0.98 || t <= 0;
    return Math.hypot(c.x - ax - dx * t, c.y - ay - dy * t) >= width;
  });
}
/** Where a ball must be sent to fall: a little inside each pocket's mouth. */
const MOUTH = [[0.02, 0.02], [0.98, 0.02], [0.005, 1], [0.995, 1], [0.02, 1.98], [0.98, 1.98]];

/** The straight pots on this table from (x, y), easiest first: { angle, power, call, ball, ease }. */
function pots(balls, legal, x, y) {
  const out = [];
  for (const b of legal) for (let k = 0; k < 6; k++) {
    const gx = MOUTH[k][0] - b.x, gy = MOUTH[k][1] - b.y, go = Math.hypot(gx, gy) || 1e-6, ux = gx / go, uy = gy / go;
    if ((k === 2 || k === 3) && Math.abs(ux) < 0.45) continue; // a middle pocket takes nothing along its cushion
    const tx = b.x - ux * 2 * R, ty = b.y - uy * 2 * R, dx = tx - x, dy = ty - y, run = Math.hypot(dx, dy) || 1e-6, full = (dx * ux + dy * uy) / run;
    if (full < 0.25 || tx < R * 0.9 || tx > 1 - R * 0.9 || ty < R * 0.9 || ty > P.LONG - R * 0.9) continue;
    if (!wayClear(balls, b.x, b.y, MOUTH[k][0], MOUTH[k][1], [b.id, 0]) || !wayClear(balls, x, y, tx, ty, [b.id, 0])) continue;
    const speed = Math.sqrt(2 * 0.35 * go + 0.25) / full, need = Math.sqrt(speed * speed + 2 * 0.35 * run);
    out.push({ angle: Math.atan2(dx, dy), power: powerFor(need), call: k, ball: b.id, ease: full * 2.2 - run * 0.5 - go * 0.8 });
  }
  return out.sort((a, b) => b.ease - a.ease);
}
function powerFor(speed) { // the inverse of P.speedOf
  const q = Math.min(1, speed / P.MAX_SPEED);
  return Math.max(0.05, Math.min(1, (-0.3 + Math.sqrt(0.09 + 2.8 * q)) / 1.4));
}

/** How good the table is for whoever shoots next at `legal`: the ease of the best pot, 0 when there is none. */
function outlook(balls, legal) {
  const w = balls.find((b) => b.id === 0), best = w && pots(balls, legal, w.x, w.y)[0];
  return best ? Math.max(0, best.ease + 1) : 0;
}

/** Where to set the white: straight behind the easiest pots. */
function places(g, legal, rng) {
  if (g.hand === 'line') return [[0.5 + (rng() - 0.5) * 0.5, HEAD - rng() * 0.05]];
  const out = [];
  for (const b of legal) for (let k = 0; k < 6; k++) {
    const gx = MOUTH[k][0] - b.x, gy = MOUTH[k][1] - b.y, go = Math.hypot(gx, gy) || 1;
    for (const [d, off] of [[0.24, 0.05], [0.32, -0.06]]) {
      const x = b.x - (gx / go) * d - (gy / go) * off, y = b.y - (gy / go) * d + (gx / go) * off;
      if (!onTable(x, y, g.hand) || clash(g.balls, x, y)) continue;
      const best = pots(g.balls, [b], x, y).find((s) => s.call === k);
      if (best) out.push({ x, y, ease: best.ease });
    }
  }
  return out.sort((a, b) => b.ease - a.ease).slice(0, 3).map((p) => [p.x, p.y]);
}

/** The bot sees the pots a player would, tries the best of them out with different spins, looks at what each leaves, and plays one with a hand as steady as its skill. */
function botAction(g, seat, rng) {
  const skill = skillOf(rng), legal = targets(g, seat), white = g.balls.find((b) => b.id === 0), base = { type: 'shoot', seq: g.seq, side: 0, top: 0 };
  const shake = (size) => (rng() + rng() - 1) * size * skill.hand;
  const real = (a) => ({ ...a, angle: wrap(a.angle + shake(HAND.angle)), power: Math.max(0.04, Math.min(1, a.power * (1 + shake(HAND.power)))) });
  if (!g.broken) { // the break: hard, nearly full at the front ball
    const [x, y] = places(g, legal, rng)[0];
    return real({ ...base, cue: { x, y }, angle: Math.atan2(FOOT[0] - x, FOOT[1] - y), power: 0.86 + rng() * 0.14 });
  }
  const spots = (g.hand && places(g, legal, rng)) || [];
  if (!spots.length) spots.push([white.x, white.y]);
  const cands = [], tries = Math.max(6, skill.look);
  for (const [x, y] of spots) {
    const cue = g.hand ? { x, y } : undefined;
    for (const p of pots(g.balls, legal, x, y).slice(0, Math.ceil(tries / 3 / spots.length))) {
      for (const [top, side, k] of [[0, 0, 1], [0.6, 0, 1.05], [-0.7, 0, 1.15]]) cands.push({ ...base, cue, call: p.call, angle: p.angle, power: Math.min(1, p.power * k), top, side, ball: p.ball });
    }
  }
  const [x, y] = spots[0], cue = g.hand ? { x, y } : undefined;
  for (const b of legal) for (const power of [0.32, 0.55]) cands.push({ ...base, cue, call: 0, angle: Math.atan2(b.x - x, b.y - y), power }); // just hit it
  const judge = (a) => {
    const p = plan(g, seat, a);
    if (p.error) return null;
    if (p.won !== null) return p.won === seat ? 100 : -100;
    const next = { groups: p.groups };
    const mine = targets(next, seat, p.balls), theirs = targets(next, 1 - seat, p.balls);
    return p.foul ? -14 : p.again ? 10 + p.mine + outlook(p.balls, mine) * 1.5 : -2 * outlook(p.balls, theirs);
  };
  const seen = cands.slice(0, tries + 6).concat(cands.slice(-4)).map((a) => ({ a, s: judge(a) })).filter((c) => c.s !== null);
  if (!seen.some((c) => c.s > -14)) { // nothing straight: look for a way round by the cushions
    const turns = skill.look * 3;
    for (let i = 0; i < turns; i++) { const a = { ...base, cue, call: Math.floor(rng() * 6), angle: (rng() * 2 - 1) * PI, power: 0.3 + rng() * 0.45 }, s = judge(a); if (s !== null) { seen.push({ a, s: s + rng() * 0.01 }); if (s > -14 && i > skill.look) break; } }
  }
  const { a } = choose(rng, seen, (c) => c.s);
  const { ball, ...shot } = real(a);
  return shot;
}
const wrap = (a) => (a > PI ? a - 2 * PI : a < -PI ? a + 2 * PI : a);

module.exports = { HEAD, FOOT, createGame, newRack, plan, applyAction, viewFor, botAction, results, seatOf, targets, onEight, kindOf, rack, freeSpot, pots };
