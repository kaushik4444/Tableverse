'use strict';
/**
 * Memory Match (1 to 4 players), rules only: no sockets, no timers. One player is a solo game: no opponents, and the
 * score is the number of turns it takes to find every pair (fewer is better).
 *
 * Cards are dealt face down in pairs. On your turn you turn over two cards. If they match you keep the pair and play
 * again; if not, they turn back over and the turn passes to the next seat. When every pair is found, the player with the
 * most pairs wins; a tie for the most is a draw.
 *
 * The symbols stay on the server until a card is turned over. Once turned over, a card is known to the whole table (it
 * is shown to everyone), and the bots only use what the table has seen. Option `size`: '4x4', '4x6', '6x6' (default), '8x8' or '8x10'.
 * Cards are numbered row by row, 0..N-1. Option `set` chooses the pictures (sets.js).
 *
 * Option `mode`: 'pairs' (default); 'triples', where three alike make a set and the turn ends at the first card that does not match; and 'swap',
 * where after every third miss two face-down cards change places in front of everybody.
 */

const { skillOf } = require('../botSkill');
const { SETS, nameOf, pool } = require('./sets');

const SIZES = { '4x4': [4, 4], '4x6': [4, 6], '6x6': [6, 6], '8x8': [8, 8], '8x10': [8, 10] };
// three of a kind needs a number of cards that three divides: the nearest board of about the same shape
const TRIPLE_SIZES = { '4x4': [3, 6], '4x6': [4, 6], '6x6': [6, 6], '8x8': [7, 9], '8x10': [8, 9] };
const MODES = ['pairs', 'triples', 'swap'];
const SWAP_AFTER = 3; // misses between two swaps
const SYMBOLS = SETS.garden;

const emit = (g, e) => { g.event = { seq: ++g.seq, ...e }; };
const say = (g, by, text, kind = 'info') => { g.log.push({ by: g.players[by].name, card: text, kind }); if (g.log.length > 60) g.log.shift(); };

function shuffle(arr, rng) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

function createGame(players, options = {}, rng = Math.random) {
  if (players.length < 1 || players.length > 4) throw new Error('Memory Match is for 1 to 4 players');
  const size = Object.prototype.hasOwnProperty.call(SIZES, options.size) ? options.size : '6x6';
  const mode = MODES.includes(options.mode) ? options.mode : 'pairs';
  const set = Object.prototype.hasOwnProperty.call(SETS, options.set) ? options.set : 'garden';
  const alike = mode === 'triples' ? 3 : 2;
  const [rows, cols] = (mode === 'triples' ? TRIPLE_SIZES : SIZES)[size];
  const total = rows * cols;
  const symbols = shuffle(pool(set, total / alike), rng).slice(0, total / alike);
  const cards = shuffle(Array.from({ length: alike }, () => symbols).flat(), rng);
  return {
    game: 'memorymatch', rng, rows, cols, total, alike, options: { size, mode, set },
    players: players.map((p) => ({ id: p.id, name: p.name })),
    cards, // hidden until turned over: never sent to a view unless revealed
    matched: Array(total).fill(false), owner: Array(total).fill(null),
    known: new Map(), // index -> symbol, for every card the table has seen (bots use only this)
    seenAt: new Map(), // index -> the turn on which the table last saw it (a bot's memory fades)
    open: [], // the cards turned over this turn, while the turn goes on
    swapIn: mode === 'swap' ? SWAP_AFTER : null, // misses until the next swap
    pairs: Array(players.length).fill(0), matchedCount: 0, turns: 0, // turns: second cards turned over (every turn that ends a pair attempt)
    turn: 0, phase: 'playing', winner: null, draw: false,
    last: null, event: null, log: [], seq: 0, version: 0,
  };
}

function applyAction(g, playerId, action) {
  const who = g.players.findIndex((p) => p.id === playerId);
  if (who < 0) return { ok: false, error: 'You are not a player in this game' };
  if (g.phase === 'gameOver') return { ok: false, error: 'The game is over' };
  if (g.turn !== who) return { ok: false, error: 'Not your turn' };
  if (!action || typeof action !== 'object' || action.type !== 'flip') return { ok: false, error: 'Unknown action' };
  const i = action.index;
  if (!Number.isInteger(i) || i < 0 || i >= g.total) return { ok: false, error: 'No such card' };
  if (g.matched[i]) return { ok: false, error: 'That card is already matched' };
  if (g.open.includes(i)) return { ok: false, error: 'That card is already face up' };

  g.last = i; g.version++;
  g.known.set(i, g.cards[i]); g.seenAt.set(i, g.turns);
  g.open.push(i);
  const same = g.cards[g.open[0]] === g.cards[i];
  if (same && g.open.length < g.alike) {
    emit(g, { type: 'flip', by: who, index: i, symbol: g.cards[i] });
    return { ok: true };
  }

  const cards = g.open, a = cards[0], b = cards[1];
  g.open = [];
  g.turns++;
  if (same) {
    for (const k of cards) { g.matched[k] = true; g.owner[k] = who; }
    g.pairs[who]++; g.matchedCount += cards.length;
    emit(g, { type: 'match', by: who, a, b, cards, symbol: g.cards[i] });
    say(g, who, `found ${g.alike === 3 ? 'three of a kind' : 'a pair'}: ${nameOf(g.cards[i]).toLowerCase()}`, 'win');
    if (g.matchedCount === g.total) {
      g.phase = 'gameOver';
      const top = Math.max(...g.pairs);
      const leaders = g.pairs.map((p, s) => (p === top ? s : -1)).filter((s) => s >= 0);
      g.winner = leaders.length === 1 ? leaders[0] : null;
      g.draw = leaders.length > 1;
      emit(g, { type: 'over', by: who, winner: g.winner, draw: g.draw });
      say(g, who, `found the last ${g.alike === 3 ? 'three' : 'pair'}${g.draw ? ': a draw' : ''}`, g.draw ? 'draw' : 'win');
    }
    return { ok: true };
  }
  // a miss: both cards are turned back at once and the turn passes. The miss event carries both symbols so every
  // client can show them for a moment (public/games/memorymatch.js); the view never keeps them face up.
  g.turn = (who + 1) % g.players.length;
  const symbols = cards.map((k) => g.cards[k]);
  emit(g, { type: 'miss', by: who, a, b, sa: symbols[0], sb: symbols[1], cards, symbols, swap: swapCards(g) });
  return { ok: true };
}

/** After every third miss two cards that lie face down change places. Everybody sees which two, never what is on them. */
function swapCards(g) {
  if (g.swapIn === null || --g.swapIn > 0) return null;
  g.swapIn = SWAP_AFTER;
  const down = faceDown(g);
  if (down.length < 4) return null;
  const [a, b] = shuffle(down, g.rng);
  [g.cards[a], g.cards[b]] = [g.cards[b], g.cards[a]];
  for (const map of [g.known, g.seenAt]) { // what the table knew about a card moves with it
    const x = map.get(a), y = map.get(b), hasX = map.has(a), hasY = map.has(b);
    if (hasY) map.set(a, y); else map.delete(a);
    if (hasX) map.set(b, x); else map.delete(b);
  }
  g.log.push({ by: null, card: 'Two cards changed places', kind: 'info' });
  return { a, b };
}

const awaiting = (g) => (g.phase === 'gameOver' ? [] : [g.players[g.turn].id]);

/** Results: score is the number of pairs; the top scorer wins, a tie is a draw. Alone, the score is the turns taken (fewer is better) and the player wins. */
function results(g) {
  if (g.players.length === 1) return [{ score: g.turns, winner: g.winner === 0, draw: false }];
  const top = Math.max(...g.pairs);
  return g.players.map((_, s) => ({ score: g.pairs[s], winner: g.winner === s, draw: g.draw && g.pairs[s] === top }));
}

// ------------------------------------------------------------------------------------------------ bots (only what the table has seen)

function faceDown(g) {
  const out = [];
  for (let k = 0; k < g.total; k++) if (!g.matched[k] && !g.open.includes(k)) out.push(k);
  return out;
}

/**
 * Does this bot still remember this card? Its memory fades: right after seeing it the chance is 1 - forget, and it falls with every turn since,
 * quickly for Easy and hardly for Sharp. The roll belongs to the card and the moment it was seen, so a card once forgotten stays forgotten
 * until somebody turns it over again.
 */
function recalls(g, seat, k, forget) {
  const at = g.seenAt.get(k);
  if (at === undefined) return true;
  let h = (seat + 1) * 374761393 + k * 668265263 + at * 2246822519;
  h = Math.imul(h ^ (h >>> 13), 1274126177); h = Math.imul(h ^ (h >>> 16), 2246822519);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296 < (1 - forget) ** (1 + (g.turns - at) / 4);
}

function botAction(g, playerId, rng = g.rng) {
  const down = faceDown(g), seat = g.players.findIndex((p) => p.id === playerId), { forget } = skillOf(rng);
  const known = new Map([...g.known].filter(([k]) => recalls(g, seat, k, forget)));
  const pick = (arr) => arr[Math.floor(rng() * arr.length)];
  const flip = (index) => ({ type: 'flip', index });
  const unseen = down.filter((k) => !known.has(k));
  if (g.open.length) {
    // the next card: a partner the bot remembers, otherwise one it knows nothing about
    const partner = down.find((k) => known.has(k) && known.get(k) === g.cards[g.open[0]]);
    return flip(partner !== undefined ? partner : pick(unseen.length ? unseen : down));
  }
  // first card: a whole set it remembers, otherwise a card it knows nothing about; with none of those, the largest set it remembers part of
  const bySymbol = new Map();
  for (const k of down) if (known.has(k)) { const s = known.get(k); if (!bySymbol.has(s)) bySymbol.set(s, []); bySymbol.get(s).push(k); }
  const sets = [...bySymbol.values()].sort((a, b) => b.length - a.length);
  if (sets.length && (sets[0].length >= g.alike || !unseen.length)) return flip(sets[0][0]);
  return flip(pick(unseen));
}

/** What a seat sees: matched pairs and the card in play face up; every other card face down. */
function viewFor(g, playerId) {
  const me = g.players.findIndex((p) => p.id === playerId);
  const board = [];
  for (let k = 0; k < g.total; k++) {
    if (g.matched[k]) board.push({ symbol: g.cards[k], owner: g.owner[k] });
    else if (g.open.includes(k)) board.push({ symbol: g.cards[k], owner: null });
    else board.push({ symbol: null, owner: null });
  }
  return {
    me, phase: g.phase, rows: g.rows, cols: g.cols, options: { ...g.options },
    players: g.players.map((p, s) => ({ id: p.id, name: p.name, pairs: g.pairs[s] })),
    turn: g.turn, myTurn: me >= 0 && me === g.turn && g.phase === 'playing',
    pending: g.open.length ? g.open[0] : null, open: g.open.slice(), alike: g.alike, swapIn: g.swapIn, board, last: g.last,
    left: g.total - g.matchedCount,
    winner: g.winner, draw: g.draw, solo: g.players.length === 1, turns: g.turns,
    event: g.event ? { ...g.event } : null,
    log: g.log.slice(-30),
  };
}

module.exports = { SIZES, SYMBOLS, SWAP_AFTER, createGame, applyAction, awaiting, botAction, viewFor, results };
