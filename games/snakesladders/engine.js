'use strict';
/**
 * Snakes and Ladders: the rules only (no sockets, no timers).
 * 2-6 players race along a 10x10 board numbered 1-100 (every second row runs the other way, so the path snakes up the
 * board). Everyone starts off the board on square 0. On your turn roll one die and move that many squares. A ladder
 * foot lifts you up to its top; a snake head drops you down to its tail. First to reach square 100 wins.
 *
 * Options: `exactFinish` (default on) needs the exact number to land on 100, otherwise you stay put. `sixAgain`
 * (default on) gives another roll after a six that moves you (a six that does not fit ends the turn); a third six in a row ends your turn with no move, as in Ludo.
 * `board` picks the layout: this game's own classic one (default), two more fixed ones, or a random one made here when the game starts
 * and checked so that it is neither endless nor over at once. `power` adds eight power squares: land on one and it gives a shield that
 * turns away your next snake, another roll, or a swap with the next player ahead of you. They ask nothing, so a bot only ever rolls.
 */
const pacing = require('../pacing');
// Milliseconds the clients take to walk a token one square, to slide it along a ladder or snake, and the pause after (public/games/snakesladders.js)
const WALK = { step: 480, jump: 1400, settle: 1400 };
const SIZE = 100;
const BOARDS = {
  classic: {
    ladders: { 4: 25, 9: 31, 20: 41, 28: 55, 40: 62, 51: 72, 63: 81, 71: 91 },
    snakes: { 17: 7, 27: 5, 47: 26, 56: 37, 64: 42, 87: 49, 93: 73, 95: 75, 98: 78 },
    power: { 13: 'extra', 22: 'shield', 35: 'swap', 46: 'shield', 57: 'extra', 67: 'swap', 77: 'shield', 84: 'extra' },
  },
  // Garden: many short ladders and short snakes, so the lead changes hands all the time
  garden: {
    ladders: { 3: 22, 8: 29, 16: 36, 26: 45, 33: 54, 42: 61, 50: 69, 58: 77, 66: 85, 74: 92 },
    snakes: { 14: 6, 25: 15, 38: 19, 48: 31, 56: 43, 65: 46, 76: 57, 83: 62, 89: 70, 94: 79, 97: 86 },
    power: { 11: 'shield', 21: 'extra', 40: 'swap', 52: 'shield', 64: 'extra', 73: 'swap', 81: 'shield', 91: 'extra' },
  },
  // Temple: few pieces, all of them long: three great ladders, and a snake near the top that goes almost to the bottom
  temple: {
    ladders: { 6: 47, 19: 58, 35: 76, 53: 88, 68: 91 },
    snakes: { 32: 10, 49: 11, 62: 23, 79: 41, 86: 55, 96: 44 },
    power: { 9: 'extra', 17: 'shield', 28: 'swap', 39: 'shield', 51: 'extra', 65: 'swap', 74: 'shield', 83: 'extra' },
  },
};
const { ladders: LADDERS, snakes: SNAKES } = BOARDS.classic;
const JUMPS = { ...LADDERS, ...SNAKES };
const POWERS = ['shield', 'extra', 'swap'];
const COLORS = ['red', 'blue', 'green', 'yellow', 'orange', 'purple'];

const indexOf = (g, id) => g.players.findIndex((p) => p.id === id);
const emit = (g, e) => { g.event = { seq: ++g.seq, ...e }; };
const say = (g, by, text, kind) => { g.log.push({ by: g.players[by].name, card: text, kind }); if (g.log.length > 60) g.log.shift(); };
const bump = (g) => { g.version++; };

/** The rolls a player needs on average to get from the start to 100 on a board (exact finish, no extra rolls). */
function averageRolls(ladders, snakes) {
  const jump = { ...ladders, ...snakes }, need = Array(SIZE + 1).fill(40);
  need[SIZE] = 0;
  for (let round = 0; round < 400; round++) {
    let change = 0;
    for (let n = SIZE - 1; n >= 0; n--) {
      let sum = 0, stay = 0;
      for (let d = 1; d <= 6; d++) { const to = n + d; if (to > SIZE) stay++; else sum += need[jump[to] || to]; }
      const next = (6 + sum) / (6 - stay);
      change = Math.max(change, Math.abs(next - need[n]));
      need[n] = next;
    }
    if (change < 0.01) break;
  }
  return need[0];
}

const spotOf = (n) => { const r = Math.floor((n - 1) / 10), c = (n - 1) % 10; return [r % 2 ? 9 - c : c, r]; };
/** How often two lines on the board cross: a drawing with fewer crossings is easier to follow. */
function crossings(lines) {
  const side = (a, b, c) => Math.sign((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
  let n = 0;
  for (let i = 0; i < lines.length; i++) for (let j = i + 1; j < lines.length; j++) {
    const [a, b] = lines[i], [c, d] = lines[j];
    if (side(a, b, c) !== side(a, b, d) && side(c, d, a) !== side(c, d, b)) n++;
  }
  return n;
}

/**
 * A random board: eight ladders and nine snakes, no square used twice (so one never leads into another), spread over the rows, at
 * most two snake heads on any six squares in a row, none too long or lying flat. A layout is kept only when a player needs 30 to 56
 * rolls on average (the classic board: about 53); of the good ones, the one with the fewest crossings is taken.
 */
function randomBoard(rng) {
  const int = (a, b) => a + Math.floor(rng() * (b - a + 1));
  let best = null, good = 0;
  for (let tries = 0; tries < 400 && good < 12; tries++) {
    const used = new Set([1, SIZE]), ladders = {}, snakes = {}, heads = [];
    const put = (into, from, to) => {
      const [c1, r1] = spotOf(from), [c2, r2] = spotOf(to);
      if (used.has(from) || used.has(to) || Math.abs(r1 - r2) < 1 || Math.abs(c1 - c2) > 4) return false;
      used.add(from); used.add(to); into[from] = to; return true;
    };
    for (let i = 0; i < 8; i++) for (let k = 0; k < 20; k++) { const foot = 2 + i * 9 + int(0, 8); if (put(ladders, foot, Math.min(99, foot + int(9, 34)))) break; }
    for (let i = 0; i < 9; i++) for (let k = 0; k < 20; k++) {
      const head = 14 + i * 9 + int(0, 12);
      if (head > 98 || heads.filter((h) => Math.abs(h - head) < 6).length > 1) continue;
      if (put(snakes, head, Math.max(2, head - int(9, 38)))) { heads.push(head); break; }
    }
    if (Object.keys(ladders).length < 8 || Object.keys(snakes).length < 9) continue;
    const need = averageRolls(ladders, snakes);
    if (need < 30 || need > 56) continue;
    good++;
    const cross = crossings(Object.entries({ ...ladders, ...snakes }).map(([a, b]) => [spotOf(+a), spotOf(+b)]));
    if (!best || cross < best.cross) best = { ladders, snakes, cross };
  }
  if (!best) return BOARDS.classic; // never seen in tests; the game must start whatever the dice say
  const taken = new Set(Object.entries({ ...best.ladders, ...best.snakes }).flatMap(([a, b]) => [+a, b]));
  const power = {}, kinds = ['shield', 'extra', 'swap', 'shield', 'extra', 'swap', 'shield', 'extra'];
  // a sign goes where no snake or ladder lies over it, when its stretch of the board has such a square
  const lines = Object.entries({ ...best.ladders, ...best.snakes }).map(([a, b]) => [spotOf(+a), spotOf(b)]);
  const gap = (n) => Math.min(...lines.map(([[ax, ay], [bx, by]]) => {
    const [x, y] = spotOf(n), dx = bx - ax, dy = by - ay, t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(x - ax - t * dx, y - ay - t * dy);
  }));
  kinds.forEach((kind, i) => {
    const free = [];
    for (let n = 7 + i * 11; n < 18 + i * 11; n++) if (!taken.has(n)) free.push(n);
    const clear = free.filter((n) => gap(n) > 0.85), from = clear.length ? clear : free;
    if (from.length) power[from[int(0, from.length - 1)]] = kind;
  });
  return { ladders: best.ladders, snakes: best.snakes, power };
}

function createGame(players, options = {}, rng = Math.random) {
  const n = players.length;
  if (n < 2 || n > 6) throw new Error('Snakes and Ladders is for 2 to 6 players');
  const kind = options && options.board === 'random' ? 'random' : options && Object.hasOwn(BOARDS, options.board) ? options.board : 'classic';
  const board = kind === 'random' ? randomBoard(rng) : BOARDS[kind];
  const power = Boolean(options && options.power === true);
  return {
    game: 'snakesladders',
    n,
    players: players.map((p, i) => ({ id: p.id, name: p.name, color: COLORS[i] })),
    rng,
    options: { exactFinish: !options || options.exactFinish !== false, sixAgain: !options || options.sixAgain !== false, board: kind, power },
    ladders: board.ladders,
    snakes: board.snakes,
    power: power ? board.power : {},
    shield: players.map(() => false), // turns away the next snake
    pos: players.map(() => 0),
    turn: 0,
    sixes: 0, // consecutive sixes by the player whose turn it is
    phase: 'playing', // playing | gameOver
    lastRoll: null, // { by, dice, seq } stays visible after the turn has passed
    winner: null,
    event: null,
    log: [],
    seq: 0,
    version: 0,
  };
}

function endTurn(g) {
  g.turn = (g.turn + 1) % g.n;
  g.sixes = 0;
  emit(g, { type: 'turn', by: g.turn });
}

function applyAction(g, playerId, action) {
  const who = indexOf(g, playerId);
  if (who < 0) return { ok: false, error: 'You are not a player in this game' };
  if (g.phase === 'gameOver') return { ok: false, error: 'The game is over' };
  if (!action || typeof action !== 'object' || action.type !== 'roll') return { ok: false, error: 'Unknown action' };
  if (g.turn !== who) return { ok: false, error: 'Not your turn to roll' };

  const dice = Math.floor(g.rng() * 6) + 1;
  const from = g.pos[who];
  g.lastRoll = { by: who, dice, seq: g.seq + 1, from };
  if (dice === 6 && g.options.sixAgain && g.sixes === 2) {
    say(g, who, 'rolled three sixes in a row: turn over', 'miss');
    Object.assign(g.lastRoll, { landed: from, to: from, via: null, stuck: true, forfeited: true });
    emit(g, { type: 'rolled', by: who, dice, from, to: from, via: null, forfeited: true });
    endTurn(g);
    bump(g);
    return { ok: true };
  }
  g.sixes = dice === 6 ? g.sixes + 1 : 0;

  let landed = from + dice;
  if (landed > SIZE) landed = g.options.exactFinish ? from : SIZE;
  const stuck = landed === from;
  let to = landed;
  let via = null;
  let shielded = false; // a snake met with a shield: the shield is spent and the token stays
  if (!stuck && g.ladders[landed]) { to = g.ladders[landed]; via = 'ladder'; }
  else if (!stuck && g.snakes[landed]) {
    if (g.shield[who]) { g.shield[who] = false; shielded = true; } else { to = g.snakes[landed]; via = 'snake'; }
  }
  const power = !stuck && to === landed && !shielded ? g.power[landed] || null : null;
  let swap = null;
  if (power === 'shield') g.shield[who] = true;
  if (power === 'swap') {
    // the next player ahead; nobody ahead, nothing happens
    const ahead = g.players.map((_, i) => i).filter((i) => i !== who && g.pos[i] > landed).sort((a, b) => g.pos[a] - g.pos[b] || a - b)[0];
    if (ahead !== undefined) { swap = { with: ahead, at: g.pos[ahead] }; to = g.pos[ahead]; g.pos[ahead] = landed; }
  }
  Object.assign(g.lastRoll, { landed, to, via, stuck, power, shielded, swap });
  g.pos[who] = to;

  if (stuck) say(g, who, `rolled a ${dice}: needs exactly ${SIZE - from} to finish`, 'miss');
  else if (via === 'ladder') say(g, who, `rolled a ${dice}, climbed a ladder from ${landed} to ${to}`, 'ladder');
  else if (via === 'snake') say(g, who, `rolled a ${dice}, slid down a snake from ${landed} to ${to}`, 'snake');
  else if (shielded) say(g, who, `rolled a ${dice}: the shield turned away the snake on ${landed}`, 'shield');
  else if (swap) say(g, who, `rolled a ${dice} and swapped with ${g.players[swap.with].name}: now on ${to}`, 'swap');
  else if (power === 'swap') say(g, who, `rolled a ${dice} and moved to ${to}: nobody ahead to swap with`, 'roll');
  else if (power === 'shield') say(g, who, `rolled a ${dice} and picked up a shield on ${to}`, 'shield');
  else if (power === 'extra') say(g, who, `rolled a ${dice} and moved to ${to}: another roll`, 'extra');
  else say(g, who, `rolled a ${dice} and moved to ${to}`, 'roll');
  pacing.hold(g, 450 + (landed - from) * WALK.step + (to !== landed ? WALK.jump : 0) + WALK.settle); // the walk every client animates
  emit(g, { type: 'rolled', by: who, dice, from, landed, to, via, stuck, power, shielded, swap });

  if (to === SIZE) {
    g.phase = 'gameOver';
    g.winner = who;
    say(g, who, 'reached 100 and won', 'win');
    emit(g, { type: 'won', by: who, dice, from, landed, to, via });
  } else if (power === 'extra') {
    g.sixes = 0; // the roll a power square gives starts a new count of sixes
  } else if (dice === 6 && g.options.sixAgain && !stuck) {
    // the same player rolls again, but only when the six was used to move (a six that does not fit gives no extra roll)
  } else {
    endTurn(g);
  }
  bump(g);
  return { ok: true };
}

const awaiting = (g) => (g.phase === 'gameOver' ? [] : [g.players[g.turn].id]);
const botAction = (g, playerId) => (g.phase !== 'gameOver' && indexOf(g, playerId) === g.turn ? { type: 'roll' } : null);

/** 1 for the winner, then by how far each got (ties keep seat order). */
function placings(g) {
  return g.players.map((_, i) => i).sort((a, b) => (b === g.winner) - (a === g.winner) || g.pos[b] - g.pos[a] || a - b);
}

function viewFor(g, playerId) {
  const me = indexOf(g, playerId);
  const over = g.phase === 'gameOver';
  return {
    game: 'snakesladders',
    me,
    n: g.n,
    size: SIZE,
    ladders: g.ladders,
    snakes: g.snakes,
    power: g.power,
    options: { ...g.options },
    players: g.players.map((p, i) => ({ id: p.id, name: p.name, color: p.color, pos: g.pos[i], shield: g.shield[i] })),
    turn: g.turn,
    phase: g.phase,
    lastRoll: g.lastRoll,
    myTurn: !over && me >= 0 && g.turn === me,
    canRoll: !over && me >= 0 && g.turn === me,
    winner: g.winner,
    placings: over ? placings(g) : null,
    event: g.event,
    log: g.log.slice(-30),
  };
}

module.exports = { BOARDS, POWERS, averageRolls, randomBoard, SIZE, LADDERS, SNAKES, JUMPS, COLORS, createGame, applyAction, awaiting, botAction, viewFor, placings };
