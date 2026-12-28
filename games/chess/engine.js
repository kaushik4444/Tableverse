'use strict';
const { SKILLS, skillOf, slips } = require('../botSkill');
/**
 * Chess for two players. Rules live in rules.js; this file turns them into a table game: who plays White, what each
 * player may see, which actions are legal now, the end of the game and a simple bot.
 *
 * An action is { type: 'move', from, to, promo? } with board indices (0–63, see rules.js), { type: 'resign' }, one of the draw actions
 * { type: 'offerDraw' | 'acceptDraw' | 'declineDraw' }, or { type: 'flag' } (the side to move has no time left).
 * Nothing is hidden in chess, but a player is only offered the legal moves of the side to move.
 *
 * The chess clock (option `clock`) belongs to the game, not to the table's turn limit: each side has its own time, which runs only on its own
 * move and grows by the increment after it. It starts once both sides have made their first move; until then the table's turn limit counts.
 * Every function that needs the time takes `now`, so the tests set it.
 */
const rules = require('./rules');
const search = require('./search');

const COLOUR_OPTION = {
  key: 'colour', type: 'select', label: 'Who plays White', default: 'random',
  choices: [
    { value: 'random', label: 'Random', desc: 'White, which moves first, is chosen by chance.' },
    { value: 'host', label: 'First seat', desc: 'The first seat plays White.' },
    { value: 'guest', label: 'Second seat', desc: 'The second seat plays White.' },
  ],
};

const CLOCKS = { none: null, '3+2': [3, 2], '5+0': [5, 0], '10+0': [10, 0], '15+10': [15, 10] };
const CLOCK_OPTION = {
  key: 'clock', type: 'select', label: 'Chess clock', default: 'none',
  choices: [
    { value: 'none', label: 'No clock', desc: 'Only the table’s turn time limit counts.' },
    { value: '3+2', label: '3 minutes + 2 seconds', desc: 'Each side has 3 minutes for the whole game and gets 2 seconds back after every move. No time left is a loss.' },
    { value: '5+0', label: '5 minutes', desc: 'Each side has 5 minutes for the whole game. No time left is a loss.' },
    { value: '10+0', label: '10 minutes', desc: 'Each side has 10 minutes for the whole game. No time left is a loss.' },
    { value: '15+10', label: '15 minutes + 10 seconds', desc: 'Each side has 15 minutes for the whole game and gets 10 seconds back after every move. No time left is a loss.' },
  ],
};
const OFFER_AGAIN = 5; // a refused draw offer can be made again after this many of your own moves
const FLAG_SLACK_MS = 25; // a timer may fire a moment early: this little time left counts as none

const isIndex = (n) => Number.isInteger(n) && n >= 0 && n < 64;

function createGame(players, options, rng) {
  const choice = options && options.colour;
  const white = choice === 'host' ? 0 : choice === 'guest' ? 1 : rng() < 0.5 ? 0 : 1;
  return {
    players: players.map((p) => ({ id: p.id, name: p.name })),
    white,
    pos: rules.initial(),
    reps: { [rules.keyOf(rules.initial())]: 1 }, // how often each position has occurred
    log: [],       // standard notation of each move, in order
    taken: { w: [], b: [] }, // pieces each colour has captured (letters of the pieces taken)
    start: null,   // the board the moves began from, when it is not the usual one (tests)
    moves: [],     // each move as [from, to, promo], in order: the page steps back through the game with them
    last: null,    // { from, to } of the last move
    clock: CLOCKS[(options && options.clock) || 'none'] ? { base: CLOCKS[options.clock][0] * 60000, inc: CLOCKS[options.clock][1] * 1000, left: Array(2).fill(CLOCKS[options.clock][0] * 60000), since: null } : null,
    offer: null,   // the seat whose draw offer is open
    offerFrom: [0, 0], // for each seat, the number of its own moves from which it may offer (again)
    phase: 'playing',
    winner: null,  // seat index of the winner, or null
    draw: false,
    reason: null,
    seq: 0,
    event: null,   // { seq, type, from, to, capture, check } for animation and sound
    rng,
  };
}

const colourOfSeat = (g, seat) => (seat === g.white ? 'w' : 'b');
const seatOfColour = (g, c) => (c === 'w' ? g.white : 1 - g.white);
const seatOf = (g, playerId) => g.players.findIndex((p) => p.id === playerId);
const turnSeat = (g) => seatOfColour(g, g.pos.turn);
const movesOf = (g, seat) => Math.floor((g.log.length + (colourOfSeat(g, seat) === 'w' ? 1 : 0)) / 2);
const mayOffer = (g, seat) => g.phase === 'playing' && g.offer === null && g.log.length >= 2 && movesOf(g, seat) >= g.offerFrom[seat];

// ------------------------------------------------------------------------------------------------ the clock

/** Milliseconds the seat has left at `now`, or null without a clock. */
function timeLeft(g, seat, now) {
  if (!g.clock) return null;
  const used = g.clock.since !== null && seat === turnSeat(g) ? now - g.clock.since : 0;
  return Math.max(0, g.clock.left[seat] - used);
}
/** The clock runs from the second move on. Starting a clock that runs changes nothing, so a pause and a resume need no care. */
function startClock(g, now) {
  if (!g.clock || g.clock.since !== null || g.phase !== 'playing' || g.log.length < 2) return false;
  g.clock.since = now;
  return true;
}
function stopClock(g, now) { if (g.clock && g.clock.since !== null) { g.clock.left[turnSeat(g)] = timeLeft(g, turnSeat(g), now); g.clock.since = null; } }

/** Could this colour still mate by any play at all? A lone king never can; a knight or bishops need a piece of the other side in the way. */
function canMate(board, colour) {
  const own = [], other = [];
  board.forEach((p, i) => { if (p && p.toUpperCase() !== 'K') (rules.colorOf(p) === colour ? own : other).push({ t: p.toUpperCase(), shade: (rules.rankOf(i) + rules.fileOf(i)) % 2 }); });
  if (own.some((p) => 'PRQ'.includes(p.t))) return true;
  if (own.some((p) => p.t === 'N')) return own.length > 1 || other.some((p) => p.t !== 'Q');
  if (own.length) { const all = [...own, ...other]; return all.some((p) => 'PN'.includes(p.t)) || all.some((p) => p.t === 'B' && p.shade !== own[0].shade); }
  return false;
}
/** The side to move has no time left: a loss, or a draw when the other side could never mate. */
function flagFalls(g, now) {
  if (!g.clock || g.clock.since === null || g.phase !== 'playing') return false;
  const seat = turnSeat(g);
  if (timeLeft(g, seat, now) > FLAG_SLACK_MS) return false;
  g.clock.left[seat] = 0; g.clock.since = null;
  const other = colourOfSeat(g, 1 - seat);
  finish(g, canMate(g.pos.board, other) ? { reason: 'time', winner: other } : { reason: 'time, and the other side cannot checkmate', winner: null }, 'flag');
  return true;
}

function viewFor(g, playerId, now = Date.now()) {
  const me = seatOf(g, playerId);
  const myTurn = g.phase === 'playing' && me >= 0 && me === turnSeat(g);
  const legal = myTurn ? rules.legalMoves(g.pos).map((m) => [m.from, m.to, m.promo || null]) : [];
  const check = rules.inCheck(g.pos) ? rules.kingCell(g.pos.board, g.pos.turn) : null;
  return {
    game: 'chess',
    name: 'Chess',
    phase: g.phase,
    players: g.players,
    me,
    myTurn,
    turn: turnSeat(g),                // seat to move
    turnColour: g.pos.turn,
    colours: [colourOfSeat(g, 0), colourOfSeat(g, 1)],
    board: g.pos.board.slice(),       // 64 cells: a piece letter or null (index = rank * 8 + file)
    legal,                            // [from, to, promo] for the player to move; [] otherwise
    check,                            // index of the king in check, or null
    last: g.last,
    log: g.log.slice(),
    playLog: g.log.map((card, k) => ({ by: k % 2 ? 'Black' : 'White', card, kind: 'move' })), // the Log sheet's lines: { by, card }
    taken: { w: g.taken.w.slice(), b: g.taken.b.slice() },
    winner: g.phase === 'gameOver' ? g.winner : null,
    draw: g.phase === 'gameOver' && g.draw,
    reason: g.reason,
    event: g.event,
    batch: g.log.length,              // the table's turn limit starts again with a move, not with a draw offer
    moves: g.moves.slice(), start: g.start,
    clock: g.clock && { base: g.clock.base, inc: g.clock.inc, left: [timeLeft(g, 0, now), timeLeft(g, 1, now)], running: g.clock.since !== null },
    offer: g.phase === 'playing' ? g.offer : null,
    canOffer: me >= 0 && mayOffer(g, me),
  };
}

function applyAction(g, playerId, action, now = Date.now()) {
  if (!action || typeof action !== 'object') return { ok: false, error: 'Invalid action' };
  if (g.phase !== 'playing') return { ok: false, error: 'The game is over' };
  const seat = seatOf(g, playerId);
  if (seat < 0) return { ok: false, error: 'Not a player in this game' };
  if (action.type === 'flag') return flagFalls(g, now) ? { ok: true } : { ok: false, error: 'There is still time on the clock' };
  if (flagFalls(g, now)) return { ok: true }; // too late: the time ran out before this arrived
  // either seated player may resign at any time; only moves wait for their turn
  if (action.type === 'resign') {
    stopClock(g, now);
    finish(g, { over: true, reason: 'resignation', winner: colourOfSeat(g, 1 - seat) }, 'resign');
    return { ok: true };
  }
  if (action.type === 'offerDraw') {
    if (g.offer === 1 - seat) return applyAction(g, playerId, { type: 'acceptDraw' }, now); // both want it
    if (!mayOffer(g, seat)) return { ok: false, error: g.offer === seat ? 'Your draw offer is open' : 'You cannot offer a draw yet' };
    g.offer = seat; g.offerFrom[seat] = movesOf(g, seat) + OFFER_AGAIN;
    g.event = { seq: ++g.seq, type: 'offer', by: seat };
    return { ok: true };
  }
  if (action.type === 'acceptDraw' || action.type === 'declineDraw') {
    if (g.offer !== 1 - seat) return { ok: false, error: 'There is no draw offer' };
    g.offer = null;
    if (action.type === 'declineDraw') { g.event = { seq: ++g.seq, type: 'decline', by: seat }; return { ok: true }; }
    stopClock(g, now);
    finish(g, { reason: 'agreement', winner: null }, 'agreed');
    return { ok: true };
  }
  if (seat !== turnSeat(g)) return { ok: false, error: 'Not your turn' };
  if (action.type !== 'move' || !isIndex(action.from) || !isIndex(action.to)) return { ok: false, error: 'Invalid move' };
  if (action.promo !== undefined && action.promo !== null && !rules.PROMOTIONS.includes(action.promo)) return { ok: false, error: 'Invalid promotion' };
  const legal = rules.legalMoves(g.pos);
  const matches = legal.filter((m) => m.from === action.from && m.to === action.to);
  if (matches.length === 0) return { ok: false, error: 'Illegal move' };
  const m = matches.find((x) => (x.promo || null) === (action.promo || null));
  if (!m) return { ok: false, error: matches[0].promo ? 'Choose a promotion piece' : 'Illegal move' };

  const notation = rules.san(g.pos, m, legal);
  const next = rules.apply(g.pos, m);
  const key = rules.keyOf(next);
  g.reps[key] = (g.reps[key] || 0) + 1;
  const mover = g.pos.turn;
  if (!g.moves.length && rules.START_FEN.split(' ')[0] !== rules.toFEN(g.pos).split(' ')[0]) g.start = g.pos.board.slice();
  if (g.clock && g.clock.since !== null) { stopClock(g, now); g.clock.left[seat] += g.clock.inc; }
  if (g.offer === 1 - seat) g.offer = null; // moving on is an answer: no
  g.moves.push([m.from, m.to, m.promo || null]);
  if (m.captured) g.taken[mover].push(m.captured);
  g.pos = next;
  g.last = { from: m.from, to: m.to };
  g.log.push(notation);
  const st = rules.status(next, g.reps[key]);
  g.event = { seq: ++g.seq, type: 'move', from: m.from, to: m.to, capture: !!m.captured, check: rules.inCheck(next), over: st.over };
  if (st.over) finish(g, st, null); else startClock(g, now);
  return { ok: true };
}

function finish(g, st, eventType) {
  g.phase = 'gameOver';
  g.offer = null;
  g.winner = st.winner === null || st.winner === undefined ? null : seatOfColour(g, st.winner);
  g.draw = st.winner === null || st.winner === undefined;
  g.reason = st.reason;
  if (eventType) g.event = { seq: ++g.seq, type: eventType, over: true };
}

// ------------------------------------------------------------------------------------------------ the bot

/** What each skill may think: how deep, how many positions and how long at most, and how much worse a slip's move may be (in hundredths of a pawn). */
const LEVELS = {
  easy: { depth: 1, nodes: 2000, ms: 10, slack: 320 },
  fair: { depth: 4, nodes: 9000, ms: 25, slack: 110 },
  sharp: { depth: 24, nodes: 26000, ms: 60, slack: 35 },
};
const levelOf = (rng) => { const s = skillOf(rng); return s === SKILLS.easy ? LEVELS.easy : s === SKILLS.sharp ? LEVELS.sharp : LEVELS.fair; };

/** Well-known openings, so the bot's games do not all begin alike: it follows any line that the game has followed so far. */
const OPENINGS = [
  'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7', 'e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6 d3 d6', 'e4 e5 Nf3 Nc6 d4 exd4 Nxd4 Nf6 Nc3 Bb4', 'e4 e5 Nf3 Nf6 Nxe5 d6 Nf3 Nxe4 d4 d5',
  'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6', 'e4 c5 Nf3 Nc6 d4 cxd4 Nxd4 Nf6 Nc3 e5', 'e4 c5 Nf3 e6 d4 cxd4 Nxd4 a6 Bd3 Nf6', 'e4 e6 d4 d5 Nc3 Nf6 Bg5 Be7 e5 Nfd7',
  'e4 c6 d4 d5 Nc3 dxe4 Nxe4 Bf5 Ng3 Bg6', 'e4 d5 exd5 Qxd5 Nc3 Qa5 d4 Nf6 Nf3 c6', 'd4 d5 c4 e6 Nc3 Nf6 Bg5 Be7 e3 O-O', 'd4 d5 c4 c6 Nf3 Nf6 Nc3 dxc4 a4 Bf5',
  'd4 Nf6 c4 e6 Nc3 Bb4 e3 O-O Bd3 d5', 'd4 Nf6 c4 g6 Nc3 Bg7 e4 d6 Nf3 O-O', 'd4 d5 Nf3 Nf6 Bf4 e6 e3 c5 c3 Nc6', 'c4 e5 Nc3 Nf6 Nf3 Nc6 g3 d5 cxd5 Nxd5', 'Nf3 d5 g3 Nf6 Bg2 e6 O-O Be7 d3 O-O',
].map((line) => line.split(' '));
function fromBook(g, legal) {
  if (g.start || g.log.length > 9 || g.log.length !== g.moves.length || g.pos.full !== Math.floor(g.log.length / 2) + 1) return null;
  const next = OPENINGS.filter((line) => line.length > g.log.length && g.log.every((san, i) => san === line[i])).map((line) => line[g.log.length]);
  if (!next.length) return null;
  const san = next[Math.floor(g.rng() * next.length)];
  return legal.find((m) => rules.san(g.pos, m, legal) === san) || null;
}

const asMove = (m) => ({ type: 'move', from: m.from, to: m.to, promo: m.promo || null });
/** How the position stands for a seat, in hundredths of a pawn (a short look ahead). */
function standing(g, seat) {
  const best = search.rank(g.pos, { depth: 4, nodes: 5000, ms: 15 }).moves[0];
  return best ? (seat === turnSeat(g) ? best.score : -best.score) : 0;
}

/**
 * The bot: it answers a draw offer (yes when it stands worse, or in a level ending with little left), and otherwise it plays from the book or
 * thinks (search.js) as far as its skill allows. A slip takes one of the next best moves, and a
 * weaker bot now and then overlooks something, which costs it a piece at most.
 */
function botAction(g, playerId) {
  const seat = playerId === undefined ? turnSeat(g) : seatOf(g, playerId);
  if (g.offer === 1 - seat) {
    const score = standing(g, seat), men = g.pos.board.filter(Boolean).length;
    return { type: score <= -80 || (Math.abs(score) <= 30 && (men <= 10 || g.pos.half >= 30)) ? 'acceptDraw' : 'declineDraw' };
  }
  const legal = rules.legalMoves(g.pos);
  if (legal.length === 0) return { type: 'resign' };
  const book = fromBook(g, legal);
  if (book) return asMove(book);
  const level = levelOf(g.rng), blind = slips(g.rng, 'blind'), slip = blind || slips(g.rng);
  const seen = g.log.length > 3 ? (m) => g.reps[rules.keyOf(rules.apply(g.pos, legal.find((x) => x.from === m.from && x.to === m.to && (x.promo || null) === m.promo)))] || 0 : () => 0;
  if (!slip) return asMove(search.rank(g.pos, level, { seen }).moves[0]);
  const list = search.rank(g.pos, { depth: Math.min(2, level.depth), nodes: 6000, ms: 15 }, { seen, all: true }).moves;
  // overlooking something can cost a piece (a move from anywhere in the list); a plain slip is one of the next best
  const next = blind ? list.filter((m) => m.score >= list[0].score - 500) : list.slice(1, 1 + skillOf(g.rng).reach).filter((m) => m.score >= list[0].score - level.slack);
  return asMove(next.length ? next[Math.floor(g.rng() * next.length)] : list[0]);
}

module.exports = { COLOUR_OPTION, CLOCK_OPTION, createGame, viewFor, applyAction, botAction, seatOf, turnSeat, timeLeft, startClock, stopClock, canMate, mayOffer };
