'use strict';
const { slips, pickOne } = require('../botSkill');
/**
 * Chess for two players. Rules live in rules.js; this file turns them into a table game: who plays White, what each
 * player may see, which actions are legal now, the end of the game and a simple bot.
 *
 * An action is { type: 'move', from, to, promo? } with board indices (0–63, see rules.js), or { type: 'resign' }.
 * Nothing is hidden in chess, but a player is only offered the legal moves of the side to move.
 */
const rules = require('./rules');

const COLOUR_OPTION = {
  key: 'colour', type: 'select', label: 'Who plays White', default: 'random',
  choices: [
    { value: 'random', label: 'Random', desc: 'White, which moves first, is chosen by chance.' },
    { value: 'host', label: 'First seat', desc: 'The first seat plays White.' },
    { value: 'guest', label: 'Second seat', desc: 'The second seat plays White.' },
  ],
};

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
    last: null,    // { from, to } of the last move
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

function viewFor(g, playerId) {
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
  };
}

function applyAction(g, playerId, action) {
  if (!action || typeof action !== 'object') return { ok: false, error: 'Invalid action' };
  if (g.phase !== 'playing') return { ok: false, error: 'The game is over' };
  const seat = seatOf(g, playerId);
  if (seat < 0) return { ok: false, error: 'Not a player in this game' };
  // either seated player may resign at any time; only moves wait for their turn
  if (action.type === 'resign') {
    finish(g, { over: true, reason: 'resignation', winner: colourOfSeat(g, 1 - seat) }, 'resign');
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
  if (m.captured) g.taken[mover].push(m.captured);
  g.pos = next;
  g.last = { from: m.from, to: m.to };
  g.log.push(notation);
  const st = rules.status(next, g.reps[key]);
  g.event = { seq: ++g.seq, type: 'move', from: m.from, to: m.to, capture: !!m.captured, check: rules.inCheck(next), over: st.over };
  if (st.over) finish(g, st, null);
  return { ok: true };
}

function finish(g, st, eventType) {
  g.phase = 'gameOver';
  g.winner = st.winner === null || st.winner === undefined ? null : seatOfColour(g, st.winner);
  g.draw = st.winner === null || st.winner === undefined;
  g.reason = st.reason;
  if (eventType) g.event = { seq: ++g.seq, type: eventType, over: true };
}

const worth = (letter) => (letter ? rules.VALUE[letter.toUpperCase()] || 0 : 0);
const colourOf = (letter) => (letter === letter.toUpperCase() ? 'w' : 'b');
const fromCentre = (k) => Math.abs((k >> 3) - 3.5) + Math.abs((k & 7) - 3.5);
const apart = (a, b) => Math.max(Math.abs((a >> 3) - (b >> 3)), Math.abs((a & 7) - (b & 7)));

/**
 * How good a move is for the side playing it, in pawns: what it takes, less the worst the other side can do in reply. A piece that is
 * protected only costs the difference. Checkmate decides; a stalemate or a repeated position is worth nothing to the side ahead.
 */
function scoreMove(g, m) {
  const me = g.pos.turn, them = me === 'w' ? 'b' : 'w', next = rules.apply(g.pos, m), replies = rules.legalMoves(next);
  let mine = 0, theirs = 0;
  for (const c of next.board) if (c) { if (colourOf(c) === me) mine += worth(c); else theirs += worth(c); }
  const lead = mine - theirs, check = rules.inCheck(next);
  if (!replies.length) return check ? 1000 : -lead;
  let danger = 0;
  for (const r of replies) {
    let loss = r.promo === 'Q' ? 8 : 0;
    if (r.captured) loss += rules.attacked(next.board, r.to >> 3, r.to & 7, me) ? Math.max(0, worth(r.captured) - worth(next.board[r.from])) : worth(r.captured);
    danger = Math.max(danger, loss);
    if (danger < 500) { const after = rules.apply(next, r); if (rules.inCheck(after) && !rules.legalMoves(after).length) danger = 500; } // walking into mate in one
  }
  let score = lead - danger + (check ? 0.2 : 0);
  const piece = g.pos.board[m.from].toUpperCase();
  if (piece === 'P') score += 0.06 * (me === 'w' ? (m.to >> 3) - 1 : 6 - (m.to >> 3));
  if ((piece === 'N' || piece === 'B') && (m.from >> 3) === (me === 'w' ? 0 : 7)) score += 0.3;
  if (piece !== 'K' && piece !== 'Q') score += (fromCentre(m.from) - fromCentre(m.to)) * 0.04;
  // a won ending: drive the other king to the edge, bring the own king near, and leave it fewer squares
  if (theirs <= 6 && lead >= 3) {
    const k = rules.kingCell(next.board, them);
    score += fromCentre(k) * 0.15 - apart(k, rules.kingCell(next.board, me)) * 0.12 - replies.length * 0.03;
  }
  if (lead > 1 && g.reps[rules.keyOf(next)]) score -= 2;
  return score;
}

/** The bot looks one move ahead and at the best reply to it. It still slips now and then (games/botSkill.js), so it can be beaten. */
function botAction(g) {
  const legal = rules.legalMoves(g.pos);
  if (legal.length === 0) return { type: 'resign' };
  // a slip: a random legal move, so the bot can hang a piece
  if (slips(g.rng)) { const m = pickOne(g.rng, legal); return { type: 'move', from: m.from, to: m.to, promo: m.promo || null }; }
  let best = null, bestScore = -Infinity;
  for (const m of legal) {
    const score = scoreMove(g, m) + g.rng() * 0.25;
    if (score > bestScore) { bestScore = score; best = m; }
  }
  return { type: 'move', from: best.from, to: best.to, promo: best.promo || null };
}

module.exports = { COLOUR_OPTION, createGame, viewFor, applyAction, botAction, seatOf, turnSeat };
