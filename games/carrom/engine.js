'use strict';
const { choose, skillOf } = require('../botSkill');
/**
 * Carrom for two to four players. The physics is in public/games/carrom-physics.js (the browser runs it too); this file holds the rules and the table state.
 *
 * Sides and teams: each seat sits on one side of the board. Two players sit opposite each other; three or four take the
 * sides in turn order. Seats 0 and 2 play White and seats 1 and 3 play Black, so partners sit opposite each other and
 * share a colour. Turns go round in seat order.
 *
 * The simulation always runs in the bottom side's frame (the first seat's baseline at the bottom). A seat's shot is given
 * in its own frame and rotated into that frame. Action: { type: 'flick', x, angle, power } or { type: 'resign' }, where
 * x is the striker's position along the seat's own baseline (0.2 to 0.8), angle is in radians from straight ahead
 * (positive to the player's right, at most 75 degrees) and power is 0 to 1.
 *
 * Rules (the usual ones, with the penalties kept mild):
 *  - Your team pockets its own colour. The first team with all nine coins down wins, but the queen has to be covered first, by either team.
 *  - A pocketed coin of the other colour stays down and counts for the other team. It earns no other shot, and it can win them the game.
 *  - The queen may be pocketed once your team has a coin down. She must then be covered: one of your coins in the same shot, or in your
 *    next one, which you always get. Not covered, she goes back to the centre.
 *  - No team's last coin counts before the queen is covered: it goes back to the centre, and your own ends your turn.
 *  - Pocketing one of your own coins gives you another shot. Any other shot passes the turn.
 *  - Foul: the striker is pocketed. Your coins of that shot and an uncovered queen go back, and one coin your team holds goes back too.
 *  - Points (a table option): any coin counts for whoever pockets it, a black 10, a white 20 and the queen 50. The first team to 160 of
 *    the 320 on the board wins. Any coin covers the queen, and so does pocketing it when it is the last disc left.
 *  - The striker is taken off the board after each shot and placed again from the baseline each turn.
 */
const P = require('../../public/games/carrom-physics');
const pacing = require('../pacing');

const COINS_EACH = 9;
const POINTS = { b: 10, w: 20, queen: 50 }; // points mode: 9 x 10 + 9 x 20 + 50 = 320, so somebody always passes half
const POINTS_GOAL = 160;
const MAX_SHOTS = 300; // a safety limit against a game that never finishes; it is a draw
const BASE_Y = 0.12;   // the baseline of each side, in the bottom side's frame
const STRIKER_X = [0.2, 0.8];
const COIN_SPACING = 2 * P.RADIUS.coin;
const HAND = { angle: 0.014, power: 0.08 }; // a fair bot misses by at most 0.8 degrees and a twelfth of the speed (scripts/carrom-sim.js shows what it costs)

/** Rotate a point about the centre by k quarter turns, counter-clockwise (k = 1 moves the bottom side to the right). */
function rotPoint([x, y], k) {
  let p = [x, y];
  for (let i = 0; i < ((k % 4) + 4) % 4; i++) p = [1 - p[1], p[0]];
  return p;
}
/** The same rotation applied to a direction (no centre). */
function rotVector([x, y], k) {
  let v = [x, y];
  for (let i = 0; i < ((k % 4) + 4) % 4; i++) v = [-v[1], v[0]];
  return v;
}

/** The sides used by a table of n players, in seat order. */
function sidesFor(n) {
  if (n === 2) return [0, 2];
  if (n === 3) return [0, 1, 2];
  return [0, 1, 2, 3];
}
const colourOf = (seat) => (seat % 2 === 0 ? 'w' : 'b');
const forwardOf = () => 1;
/** Who shoots after `seat`. Three at a table are two Whites and one Black: Black shoots every second turn, so both colours get as many. */
function after(g, seat) {
  if (g.players.length !== 3) return (seat + 1) % g.players.length;
  return seat === 1 ? (g.lastWhite === 0 ? 2 : 0) : 1;
}

/** The opening layout: a queen in the centre and nine coins of each colour in two hexagonal rings, alternating. */
/** The opening, as on a real board: the queen in the centre, then a ring of six and a ring of twelve, the colours alternating round each ring. */
function opening() {
  const cells = [];
  for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) {
    if (Math.abs(a + b) > 2) continue;
    const x = 0.5 + COIN_SPACING * (a + b / 2), y = 0.5 + COIN_SPACING * (b * Math.sqrt(3) / 2);
    cells.push({ x, y, ring: Math.max(Math.abs(a), Math.abs(b), Math.abs(a + b)), angle: Math.atan2(y - 0.5, x - 0.5) });
  }
  const colourAt = new Map();
  for (const ring of [1, 2]) {
    cells.filter((c) => c.ring === ring).sort((p, q) => p.angle - q.angle).forEach((c, i) => colourAt.set(c, i % 2 === 0 ? 'w' : 'b'));
  }
  const coins = [];
  let n = 0;
  for (const c of cells) {
    if (c.ring === 0) { coins.push({ id: 'q', kind: 'queen', colour: null, x: c.x, y: c.y, r: P.RADIUS.queen }); continue; }
    n++;
    coins.push({ id: 'c' + n, kind: 'coin', colour: colourAt.get(c), x: c.x, y: c.y, r: P.RADIUS.coin });
  }
  return coins;
}

function createGame(players, options) {
  return {
    points: !!options && options.mode === 'points', // points mode, or the classic game
    held: { w: { w: 0, b: 0 }, b: { w: 0, b: 0 } }, // points mode: the coins each team holds, by their colour
    players: players.map((p, seat) => ({ id: p.id, name: p.name, seat, side: sidesFor(players.length)[seat], colour: colourOf(seat) })),
    sides: sidesFor(players.length),
    coins: opening(),           // coins and the queen on the board, in the bottom side's frame
    score: { w: 0, b: 0 },      // own-colour coins held by each team
    queenHeld: null,            // the colour of the team holding the queen
    queenDue: null,             // the colour that has just pocketed the queen and must cover her with this shot
    turn: 0,
    phase: 'playing',
    winner: null,               // the colour that won
    finisher: null,             // the seat that pocketed the last coin
    draw: false,
    reason: null,
    shots: 0,
    nextId: COINS_EACH * 2 + 1, // the opening uses q, c1 to c18: returned discs start after them, so ids stay unique
    shot: null,                 // the last shot: { seq, seat, colour, foul, scored, keyframes, events, pocketed }
    seq: 0,
    log: [],
  };
}

const seatOf = (g, playerId) => g.players.findIndex((p) => p.id === playerId);

/** A free spot near the centre for a disc going back on the board: the first one that touches no other disc. */
function freeSpot(coins, r) {
  for (let ring = 0; ring <= 12; ring++) {
    const steps = ring === 0 ? 1 : ring * 6;
    for (let k = 0; k < steps; k++) {
      const rad = ring * COIN_SPACING * 0.75;
      const ang = (2 * Math.PI * k) / steps;
      const x = 0.5 + rad * Math.cos(ang), y = 0.5 + rad * Math.sin(ang);
      if (x < r || x > 1 - r || y < r || y > 1 - r) continue;
      if (coins.every((c) => Math.hypot(c.x - x, c.y - y) >= c.r + r + 0.002)) return { x, y };
    }
  }
  return { x: 0.5, y: 0.5 };
}

/**
 * Plans a flick without changing the game. Returns { error } or { next, shot, winner, extra, nextTurn }. `quick` is for a bot trying
 * shots out: the result is the same, without the keyframes.
 */
function plan(g, seat, a, { quick = false } = {}) {
  if (!a || typeof a !== 'object' || a.type !== 'flick') return { error: 'Invalid action' };
  const { x, angle, power } = a;
  if (![x, angle, power].every(Number.isFinite)) return { error: 'Invalid action' };
  if (x < STRIKER_X[0] || x > STRIKER_X[1]) return { error: 'Place the striker on your baseline' };
  if (Math.abs(angle) > P.ANGLE_LIMIT + 1e-9) return { error: 'Aim within 75 degrees of straight ahead' };
  if (power <= 0 || power > 1) return { error: 'Choose a power between 0 and 1' };

  const colour = colourOf(seat);
  const k = g.sides[seat];
  const [sx, sy] = rotPoint([x, BASE_Y], k);
  const r = P.RADIUS.striker;
  if (g.coins.some((c) => Math.hypot(c.x - sx, c.y - sy) < c.r + r)) return { error: 'The striker overlaps a piece' };
  const local = P.flickVelocity(angle, power, forwardOf());
  const [vx, vy] = rotVector([local.vx, local.vy], k);
  const striker = { id: 'striker', kind: 'striker', colour, x: sx, y: sy, vx, vy, r };
  const res = P.simulate([...g.coins.map((c) => ({ ...c, vx: 0, vy: 0 })), striker], { quick });

  const foul = res.pocketed.some((p) => p.kind === 'striker');
  const own = res.pocketed.filter((p) => p.kind === 'coin' && (g.points || p.colour === colour));
  const queenIn = res.pocketed.some((p) => p.kind === 'queen');
  const theirs = colour === 'w' ? 'b' : 'w', others = g.points ? [] : res.pocketed.filter((p) => p.kind === 'coin' && p.colour === theirs);
  const score = { ...g.score };
  const held = { w: { ...g.held.w }, b: { ...g.held.b } };
  let queenHeld = g.queenHeld, queenDue = null, queen = null, early = null; // early: whose last coin went in before the queen was covered
  const loose = queenIn || !!g.queenDue; // the queen is off the board and nobody's yet
  const back = []; // discs going back on the board: { kind, colour }
  if (foul) {
    for (const p of own) back.push({ kind: 'coin', colour: p.colour });
    if (g.points) {
      const c = held[colour].b > 0 ? 'b' : held[colour].w > 0 ? 'w' : null; // the cheapest coin the team holds
      if (c) { held[colour][c] -= 1; score[colour] -= POINTS[c]; back.push({ kind: 'coin', colour: c }); }
    } else if (score[colour] > 0) { score[colour] -= 1; back.push({ kind: 'coin', colour }); }
  } else if (g.points) for (const p of own) { held[colour][p.colour] += 1; score[colour] += POINTS[p.colour]; }
  else score[colour] += own.length;
  score[theirs] += others.length; // the other team's coins stay down, and are theirs
  if (loose) {
    const bare = g.points && !res.discs.some((d) => d.kind === 'coin'); // points: the last disc on the board needs no cover
    if (!foul && (own.length > 0 || bare)) { queenHeld = colour; queen = 'covered'; if (g.points) score[colour] += POINTS.queen; }
    else if (!foul && !g.queenDue && (g.points || score[colour] > 0)) { queenDue = colour; queen = 'cover'; }
    else { back.push({ kind: 'queen', colour: null }); queen = 'back'; }
  }
  if (!g.points && queenHeld === null) for (const c of [theirs, colour]) if (score[c] >= COINS_EACH) { score[c] = COINS_EACH - 1; back.push({ kind: 'coin', colour: c }); early = c; }

  // The new board: what stayed on it (the striker is taken off), then the discs going back.
  const coins = res.discs.filter((d) => d.kind !== 'striker').map(({ id, kind, colour: c, x: px, y: py, r: pr }) => ({ id, kind, colour: c, x: px, y: py, r: pr }));
  let nextId = g.nextId;
  for (const b of back) {
    const rr = P.RADIUS[b.kind === 'queen' ? 'queen' : 'coin'];
    const spot = freeSpot(coins, rr);
    coins.push({ id: (b.kind === 'queen' ? 'q' : 'c') + (nextId++), kind: b.kind, colour: b.colour, x: spot.x, y: spot.y, r: rr });
  }

  // Once the queen is covered, by either side, the first side with its nine down wins, whoever pocketed the last one; both at once is the shooter's.
  const winner = g.points ? (!foul && score[colour] >= POINTS_GOAL ? colour : null) : [colour, theirs].find((c) => score[c] >= COINS_EACH) || null;
  const extra = !foul && winner === null && (queenDue !== null || (own.length > 0 && early !== colour));
  const shot = {
    seat, colour, foul, scored: foul ? 0 : own.length, gained: g.points && !foul ? score[colour] - g.score[colour] : 0, keyframes: res.keyframes, events: res.events,
    pocketed: res.pocketed.map((p) => ({ id: p.id, kind: p.kind, colour: p.colour })), // the id lets a player who joins mid-shot know the colour of each disc
    queen, others: others.length, early, // for the call over the board: covered, to be covered now, or back; the other team's coins; a last coin that came too soon
    // what a phone needs to play this very shot through the same physics; without it (an older app) the keyframes are played
    start: { v: P.VERSION, striker: [sx, sy, vx, vy], board: g.coins.map((c) => ({ id: c.id, kind: c.kind, colour: c.colour, x: c.x, y: c.y, r: c.r })) },
  };
  const nextTurn = extra ? seat : after(g, seat);
  return { next: { coins, score, held, queenHeld, queenDue, nextId }, shot, winner, extra, nextTurn };
}

function finish(g, { winner, seat, draw, reason }) {
  g.phase = 'gameOver';
  g.winner = winner;
  g.finisher = seat === undefined ? null : seat;
  g.draw = !!draw;
  g.reason = reason;
}

const teamName = (g, colour) => g.players.filter((p) => p.colour === colour).map((p) => p.name).join(' & ');

function applyAction(g, playerId, action) {
  if (!action || typeof action !== 'object') return { ok: false, error: 'Invalid action' };
  if (g.phase !== 'playing') return { ok: false, error: 'The game is over' };
  const seat = seatOf(g, playerId);
  if (seat < 0) return { ok: false, error: 'Not a player at this table' };
  if (action.type === 'resign') {
    // Any seated player may resign at any time; the other colour wins (a three-player table has two seats of one colour).
    finish(g, { winner: colourOf(seat) === 'w' ? 'b' : 'w', seat: null, reason: 'resignation' });
    g.log.push(`${g.players[seat].name} resigned`);
    return { ok: true };
  }
  if (seat !== g.turn) return { ok: false, error: 'Not your turn' };
  // a flick names the board it was aimed at: a duplicate sent before the new board arrived must not play on it
  if (action.seq !== g.seq) return { ok: false, error: 'The table changed before your shot: aim again' };
  const p = plan(g, seat, action);
  if (p.error) return { ok: false, error: p.error };

  g.coins = p.next.coins;
  g.score = p.next.score;
  g.held = p.next.held;
  g.queenHeld = p.next.queenHeld;
  g.queenDue = p.next.queenDue;
  g.nextId = p.next.nextId;
  g.shots += 1;
  g.shot = { ...p.shot, seq: ++g.seq };
  // Match the viewer's setup pause and playback tail in public/games/carrom.js, with a small buffer for delivery and rendering.
  const playbackMs = 1250 + p.shot.keyframes[p.shot.keyframes.length - 1].t * 1000 + 250;
  pacing.holdLatest(g, playbackMs + 150);
  const name = g.players[seat].name, side = (c) => (c === 'w' ? 'white' : 'black');
  g.log.push(p.shot.foul ? `${name}: foul, the striker was pocketed`
    : g.points && p.shot.gained ? `${name}: ${p.shot.gained} points`
    : p.shot.scored ? `${name} pocketed ${p.shot.scored} ${p.shot.colour === 'w' ? 'white' : 'black'}`
    : p.shot.queen === 'cover' ? `${name} pocketed the queen and has one shot to cover her`
    : p.shot.others ? `${name} pocketed ${p.shot.others} ${side(p.shot.colour === 'w' ? 'b' : 'w')} for the other team`
    : `${name} missed`);
  if (p.shot.queen === 'covered') g.log.push(`${name} covered the queen`); else if (p.shot.queen === 'back') g.log.push('The queen went back to the centre');
  if (p.shot.early) g.log.push(`The last ${side(p.shot.early)} coin went back: the queen has to be covered first`);
  if (p.winner !== null) { finish(g, { winner: p.winner, seat, reason: g.points ? 'points' : 'all nine coins' }); return { ok: true }; }
  if (g.shots >= MAX_SHOTS) { finish(g, { winner: null, draw: true, reason: 'move limit' }); return { ok: true }; }
  if (colourOf(seat) === 'w') g.lastWhite = seat;
  g.turn = p.nextTurn;
  return { ok: true };
}

function viewFor(g, playerId) {
  const me = seatOf(g, playerId);
  const myTurn = g.phase === 'playing' && me >= 0 && me === g.turn;
  return {
    game: 'carrom',
    name: 'Carrom',
    phase: g.phase,
    players: g.players.map((p) => ({ id: p.id, name: p.name, seat: p.seat, side: p.side, colour: p.colour })),
    me,
    mySide: me >= 0 ? g.sides[me] : 0,
    myTurn,
    turn: g.turn,
    colours: g.players.map((p) => p.colour),
    board: g.coins.map((c) => ({ id: c.id, kind: c.kind, colour: c.colour, x: c.x, y: c.y, r: c.r })),
    score: { ...g.score },
    points: g.points, goal: g.points ? POINTS_GOAL : COINS_EACH,
    queenHeld: g.queenHeld, queenDue: g.phase === 'playing' ? g.queenDue : null,
    shots: g.shots,
    seq: g.seq,
    shot: g.shot,
    log: g.log.slice(-60).map((text) => ({ card: text })), // the table's Log sheet reads { by, card } entries; the shot lines carry their own names
    winner: g.phase === 'gameOver' ? g.winner : null,
    winnerNames: g.phase === 'gameOver' && g.winner ? teamName(g, g.winner) : null,
    finisher: g.phase === 'gameOver' ? g.finisher : null,
    draw: g.phase === 'gameOver' && g.draw,
    reason: g.reason,
  };
}

// ---- the bot ----

const REACH = [0.42, 0.98]; // how thin a hit the bot will try: the cosine of the angle it asks the coin to leave at
const SHOTS_OF = (look) => Math.max(4, Math.round(look * 0.7)); // how many aimed shots it tries out; a few loose ones are added

/** Is the straight way from a to b free for a disc of radius r? `but` are the ids that do not count. */
function wayClear(coins, a, b, r, but) {
  const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy;
  return coins.every((c) => {
    if (but.includes(c.id)) return true;
    const t = Math.max(0, Math.min(1, ((c.x - a[0]) * dx + (c.y - a[1]) * dy) / (l2 || 1)));
    return Math.hypot(c.x - a[0] - dx * t, c.y - a[1] - dy * t) >= c.r + r;
  });
}

/**
 * The shots a player would see: each coin worth pocketing, each pocket, and the places on the baseline from which the striker meets
 * the coin where it must. The easiest first: a full hit, a short way to go, nothing in between.
 */
function sightings(g, seat) {
  const colour = colourOf(seat), k = g.sides[seat], R = P.RADIUS.striker;
  // the board as this seat sees it: its own baseline at the bottom
  const coins = g.coins.map((c) => { const [x, y] = rotPoint([c.x, c.y], -k); return { ...c, x, y }; });
  const only = !g.points && g.score[colour] === COINS_EACH - 1, last = g.points ? !coins.some((c) => c.kind === 'coin') : only, out = [];
  const useless = only && g.queenHeld === null && g.queenDue !== colour; // the last coin does not count yet: go for the queen
  for (const c of coins) {
    const queen = c.kind === 'queen';
    if (queen ? g.queenHeld || (!g.points && g.score[colour] === 0) : !g.points && (c.colour !== colour || useless)) continue;
    for (const [px, py] of P.CORNERS) {
      const aim = [px + (0.5 - px) * 0.05, py + (0.5 - py) * 0.05], gx = aim[0] - c.x, gy = aim[1] - c.y, go = Math.hypot(gx, gy) || 1;
      const ghost = [c.x - (gx / go) * (c.r + R), c.y - (gy / go) * (c.r + R)];
      if (ghost[0] < R || ghost[0] > 1 - R || ghost[1] < R || ghost[1] > 1 - R || !wayClear(coins, [c.x, c.y], aim, c.r, [c.id])) continue;
      for (let i = 0; i <= 12; i++) {
        const x = STRIKER_X[0] + ((STRIKER_X[1] - STRIKER_X[0]) * i) / 12, dx = ghost[0] - x, dy = ghost[1] - BASE_Y, run = Math.hypot(dx, dy) || 1;
        const angle = Math.atan2(dx, dy), full = (dx * gx + dy * gy) / (run * go); // 1 is a full hit, 0 only brushes the coin
        if (Math.abs(angle) > P.ANGLE_LIMIT || full < REACH[0] || !wayClear(coins, [x, BASE_Y], ghost, R, [c.id])) continue;
        // fast enough for the coin to arrive with a little to spare, after the run up and the thinness of the hit
        const speed2 = 2 * P.DECEL * (run + (go * 1.25 + 0.12) / (1.9 * full * full));
        const power = Math.min(1, Math.max(0.08, speed2 / (P.MAX_SPEED * P.MAX_SPEED)));
        out.push({ x, angle, power, ease: Math.min(full, REACH[1]) * 2 - run * 0.5 - go * 0.9 - Math.abs(x - 0.5) * 0.1 + (queen ? (last || g.score[colour] >= (g.points ? 60 : 5) ? 0.5 : -0.2) : g.points && c.colour === 'w' ? 0.25 : 0) });
      }
    }
  }
  return out.sort((a, b) => b.ease - a.ease);
}

/**
 * The bot looks for shots as a player does, tries the best of them out on a copy of the table, picks one, and then plays it with a hand
 * as steady as its skill. A few loose shots are tried too, for a board (the opening) that offers nothing to aim at.
 */
function botAction(g, seat, rng) {
  const skill = skillOf(rng), colour = colourOf(seat), seen = sightings(g, seat), cands = [];
  // the easiest shots, at most three at the same coin and pocket's worth of angles, so the bot looks around
  for (const a of seen) { if (cands.length >= SHOTS_OF(skill.look)) break; if (!cands.some((b) => Math.abs(b.x - a.x) < 0.06 && Math.abs(b.angle - a.angle) < 0.03)) cands.push(a); }
  const loose = Math.max(3, skill.look - cands.length);
  for (let i = 0; i < loose; i++) cands.push({ x: STRIKER_X[0] + (STRIKER_X[1] - STRIKER_X[0]) * rng(), angle: (rng() * 2 - 1) * 0.9, power: 0.45 + 0.55 * rng() });
  const legal = [];
  for (const { x, angle, power } of cands) {
    const a = { type: 'flick', x, angle, power, seq: g.seq }, p = plan(g, seat, a, { quick: true });
    if (p.error) continue;
    legal.push({ a, score: (g.points ? p.shot.gained / 2 : p.shot.scored * 10) - (p.shot.foul ? 12 : 0) - p.shot.others * 7 - (p.shot.early === colour ? 14 : 0) + (p.shot.queen === 'covered' ? 8 : p.shot.queen === 'cover' ? 5 : 0) + (p.winner === null ? 0 : p.winner === colour ? 50 : -60) + rng() * 0.1 });
  }
  if (legal.length) {
    const { a } = choose(rng, legal, (s) => s.score);
    // the hand: two throws of the dice make small errors common and large ones rare
    const shake = (size) => (rng() + rng() - 1) * size * skill.hand;
    const real = { ...a, angle: Math.max(-P.ANGLE_LIMIT, Math.min(P.ANGLE_LIMIT, a.angle + shake(HAND.angle))), power: Math.max(0.05, Math.min(1, a.power * (1 + shake(HAND.power)))) };
    return real;
  }
  // a fine grid across the baseline, both ends included: a narrow gap between coins (about 0.0005 wide) is found, and only clear spots go to the rules
  const [lo, hi] = STRIKER_X, steps = 4000;
  const clear = (x) => {
    const [sx, sy] = rotPoint([x, BASE_Y], g.sides[seat]);
    return !g.coins.some((c) => Math.hypot(c.x - sx, c.y - sy) < c.r + P.RADIUS.striker);
  };
  for (let i = 0; i <= steps; i++) {
    const x = lo + ((hi - lo) * i) / steps;
    if (!clear(x)) continue;
    const a = { type: 'flick', x, angle: 0, power: 0.6, seq: g.seq };
    if (!plan(g, seat, a).error) return a;
  }
  return { type: 'resign' };
}

module.exports = { COINS_EACH, POINTS, POINTS_GOAL, BASE_Y, STRIKER_X, createGame, plan, applyAction, viewFor, botAction, seatOf, opening, freeSpot, rotPoint, rotVector, sidesFor, colourOf };
