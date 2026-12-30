'use strict';
const { choose } = require('../botSkill');
const pacing = require('../pacing');
/**
 * Penalty Rows: the rules only (no sockets, no timers; the walk-time holds go through games/pacing.js).
 *
 * 2-8 players, a deck of the numbers 1 to 104. Every number carries penalty points (see penaltyOf). Each round every
 * player gets 10 cards and four cards start four rows. In each of the 10 turns everybody secretly picks one card; when
 * all have picked, the cards are revealed and played from the lowest number up:
 *   - a card goes onto the row whose last card is the highest number still below it (the closest from beneath);
 *   - a card that fits no row (lower than every row's last card) forces its player to take a row of their choice, and
 *     their card starts that row again;
 *   - a row holds five cards: the sixth card takes the five and starts the row again.
 * Cards you take are your penalty points. After the 10 turns the round is scored and a new one is dealt, until someone
 * reaches the target. The lowest total wins (ties share the win).
 *
 * This is our own implementation of a well-known type of game. The rules of a game are not protected, but the names,
 * artwork and wording of published games are, so nothing here reuses them (see docs/GAME_NAMES.md).
 */
const DECK = 104;
const HAND = 10;
const START_ROWS = 4;
const ROW_LIMIT = 5; // a row holds five cards: the sixth takes it
const TARGETS = { short: 35, standard: 66, long: 100 };
const TARGETS_SIMPLE = { short: 20, standard: 35, long: 50 };
const COUNTDOWN = 66; // Starting score: everyone starts with 66 points, and penalty points are taken away from them // with one point per card the totals grow about half as fast
const ROW_SIZES = [4, 5, 6];
const HAND_SIZES = [6, 8, 10];
const PACE = { slow: 1.6, relaxed: 1.2, normal: 1, quick: 0.6 }; // how long the table lingers on each step, as a factor (slow is the default: people can follow every card) // how long the table lingers on each step, as a factor
const STEP_MS = 900; // a card placed on a row stays on the table this long before the next one is played
const SWEEP_MS = 500; // a row taken (or swept) lingers this much longer, so the cards can be read
const MAX_PLAYERS = 8;
const ROW_COUNTS = [3, 4]; // how many rows are on the table
const GOLD_EVERY = 13, GOLD = -3; // golden cards (an option): 13, 26, ... 104 take penalty points away
const SPECIALS = ['parity', 'hopping']; // table options: one special marker at a time, or none

/** Penalty points of a card: 1, plus 1 for a multiple of 5, 1 more for a multiple of 10, 4 more for 11, 22, ... 99. */
function penaltyOf(n) {
  let p = 1;
  if (n % 5 === 0) p += 1;
  if (n % 10 === 0) p += 1;
  if (n % 11 === 0) p += 4;
  return p;
}
const card = (n, simple, golden) => ({ n, p: golden && n % GOLD_EVERY === 0 ? GOLD : simple ? 1 : penaltyOf(n) });
const sum = (cards) => cards.reduce((s, c) => s + c.p, 0);
const lastOf = (row) => row[row.length - 1];

function shuffledDeck(rng, simple, size = DECK, golden = false) {
  const d = Array.from({ length: size }, (_, i) => card(i + 1, simple, golden));
  for (let i = d.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [d[i], d[j]] = [d[j], d[i]]; }
  return d;
}

/** A public event for the floating feed (kind decides the icon). */
function say(g, by, text, kind) {
  g.logN += 1;
  g.log.push({ n: g.logN, by, card: text, kind });
  if (g.log.length > 40) g.log.shift();
}
const pts = (n) => (n < 0 ? `${-n} points off` : `${n} point${n === 1 ? '' : 's'}`);
const indexOf = (g, id) => g.players.findIndex((p) => p.id === id);
/** Keep the table on a played card for a moment (scaled by the pace option; the server waits for it before the next move). */
function linger(g, ms) { pacing.hold(g, ms * PACE[g.options.pace]); }

function createGame(players, options, rng = Math.random) {
  const n = players.length;
  if (n < 2 || n > MAX_PLAYERS) throw new Error(`Penalty Rows is for 2 to ${MAX_PLAYERS} players`);
  const o = options || {};
  const countdown = o.target === 'countdown';
  const key = countdown || Object.hasOwn(TARGETS, o.target) ? o.target : 'standard';
  const scoring = o.scoring === 'simple' ? 'simple' : 'standard';
  const rowSize = ROW_SIZES.includes(Number(o.rowSize)) ? Number(o.rowSize) : ROW_LIMIT;
  const hand = HAND_SIZES.includes(Number(o.hand)) ? Number(o.hand) : HAND;
  const lowCard = o.lowCard === 'cheapest' ? 'cheapest' : 'choose';
  const rowCount = ROW_COUNTS.includes(Number(o.rows)) ? Number(o.rows) : START_ROWS;
  const deck = o.deck === 'tight' ? 'tight' : 'full';
  const golden = o.golden === true;
  const special = SPECIALS.includes(o.special) ? o.special : 'none';
  const pace = Object.hasOwn(PACE, o.pace) ? o.pace : 'slow';
  const g = {
    game: 'penaltyrows',
    n,
    players: players.map((p) => ({ id: p.id, name: p.name })),
    rng,
    options: { target: key, scoring, rowSize, hand, lowCard, pace, special, rows: rowCount, deck, golden },
    countdown,
    target: countdown ? COUNTDOWN : (scoring === 'simple' ? TARGETS_SIMPLE : TARGETS)[key],
    losers: [], // countdown only: the players who reached 0 this game
    simple: scoring === 'simple', rowLimit: rowSize, handSize: hand, lowCard, special,
    rowCount, golden,
    deckSize: deck === 'tight' ? n * hand + rowCount : DECK, // a tight deck has just the cards that are dealt, so nothing is missing
    action: null, // parity marker: { row, even } (special 'parity'); cards of its side may go into its row only
    cow: null, // hopping marker: { row } (special 'hopping'); the row it sits on
    beforeMarks: null, // the markers at the start of the last turn (for the replay)
    history: [], // [{ round, penalties, totals }] one per finished round
    log: [], logN: 0, // public events for the floating feed
    before: [], after: [], // the rows at the start and the end of the last turn, so the table can replay it step by step
    round: 0,
    turn: 0, // 1..HAND within a round
    phase: 'choose', // choose | takeRow | gameOver
    hands: [], rows: [], piles: [], // piles: the cards each player has taken this round
    totals: players.map(() => 0),
    picks: players.map(() => null), // the number each player picked this turn, or null (hidden from the others until all are in)
    reveal: [], // once all picked: [{ by, card }] lowest first, played one at a time
    resolved: 0, // how many of `reveal` are played
    pending: null, // { by, card }: a card that fits no row, waiting for its player to take a row
    lastTurn: [], // what the last resolved turn did, in order (public)
    lastRound: null, // { round, penalties }: the round that just ended (public)
    winners: [],
    seq: 0,
  };
  startRound(g);
  return g;
}

/** Cards a row holds, the hopping marker counting as one of them. */
const slotsIn = (g, k) => g.rows[k].length + (g.cow && g.cow.row === k ? 1 : 0);
const full = (g, k) => slotsIn(g, k) >= g.rowLimit;
/** The row whose last card is lowest (the first one on a tie), leaving out row `exclude`. */
function lowestRow(g, exclude = -1) {
  let row = -1;
  for (let k = 0; k < g.rows.length; k++) {
    if (k === exclude) continue;
    if (row < 0 || lastOf(g.rows[k]).n < lastOf(g.rows[row]).n) row = k;
  }
  return row;
}
/** The row a card of number n goes onto: the highest last card below it, skipping a row whose parity marker forbids it. */
function targetRow(g, n) {
  let best = -1;
  for (let k = 0; k < g.rows.length; k++) {
    const end = lastOf(g.rows[k]).n;
    if (end >= n) continue;
    if (g.action && g.action.row === k && (n % 2 === 0) !== g.action.even) continue;
    if (best < 0 || end > lastOf(g.rows[best]).n) best = k;
  }
  return best;
}
/** Where the markers are now, as public data (a copy). */
function markers(g) { return { action: g.action ? { ...g.action } : null, cow: g.cow ? { ...g.cow } : null }; }
/** A player took a row: the parity marker moves next to the row whose last card is lowest, and shows that card's side. */
function moveAction(g) {
  const row = lowestRow(g);
  g.action = { row, even: lastOf(g.rows[row]).n % 2 === 0 };
}
/** The hopping marker jumps to the other row whose last card is lowest. */
function jumpCow(g, from) { g.cow = { row: lowestRow(g, from) }; }

/** `by` takes the cards on row `row`; `restart` starts the row again (it is not counted as taken). */
function collect(g, by, row, restart) {
  const taken = g.rows[row].filter((c) => c !== restart);
  g.piles[by].push(...taken);
  g.rows[row] = [restart];
  if (g.action) moveAction(g);
  return sum(taken);
}
/** A row that now holds more cards than the limit (the hopping marker landed on it) is taken too, as a chain. */
function chainCow(g, by) {
  while (g.cow && slotsIn(g, g.cow.row) > g.rowLimit) {
    const dest = g.cow.row;
    const top = lastOf(g.rows[dest]);
    const took = collect(g, by, dest, top);
    jumpCow(g, dest);
    g.lastTurn.push({ by, n: top.n, p: top.p, row: dest, kind: 'chain', took, marks: markers(g) }); // kind 'chain': the top card stays on the row
    say(g, g.players[by].name, `the hopping marker forced row ${dest + 1}: took ${pts(took)}`, 'take');
    linger(g, 2 * STEP_MS + SWEEP_MS);
  }
}

function startRound(g) {
  g.round += 1;
  const deck = shuffledDeck(g.rng, g.simple, g.deckSize, g.golden);
  g.hands = g.players.map(() => []);
  for (let k = 0; k < g.handSize; k++) for (let i = 0; i < g.n; i++) g.hands[i].push(deck.pop());
  g.hands.forEach((h) => h.sort((a, b) => a.n - b.n));
  g.rows = Array.from({ length: g.rowCount }, () => [deck.pop()]);
  const low = lowestRow(g);
  g.action = g.special === 'parity' ? { row: low, even: lastOf(g.rows[low]).n % 2 === 0 } : null;
  g.cow = g.special === 'hopping' ? { row: low } : null;
  g.piles = g.players.map(() => []);
  g.turn = 1;
  g.picks = g.players.map(() => null);
  g.reveal = []; g.resolved = 0; g.pending = null;
  g.phase = 'choose';
}

/** Players the game is waiting for. */
function awaiting(g) {
  if (g.phase === 'choose') return g.players.filter((_, i) => g.picks[i] === null).map((p) => p.id);
  if (g.phase === 'takeRow' && g.pending) return [g.players[g.pending.by].id];
  return [];
}

function applyAction(g, playerId, action) {
  if (g.phase === 'roundEnd') { // between rounds: nothing is played until everybody is ready, then the next round starts
    // the server's own automatic continue passes no player; a person must be seated to continue
    if (action && action.type === 'continue' && (playerId == null || indexOf(g, playerId) >= 0)) { startRound(g); return { ok: true }; }
    return { ok: false, error: 'The next round starts when everybody is ready' };
  }
  if (g.phase === 'gameOver') return { ok: false, error: 'The game is over' };
  const i = indexOf(g, playerId);
  if (i < 0) return { ok: false, error: 'You are not at this table' };
  if (!action || typeof action !== 'object' || typeof action.type !== 'string') return { ok: false, error: 'Invalid action' };
  if (action.type === 'pick') return pick(g, i, action);
  if (action.type === 'takeRow') return takeRow(g, i, action);
  return { ok: false, error: 'Unknown action' };
}

function pick(g, i, action) {
  if (g.phase !== 'choose') return { ok: false, error: 'Wait: the cards are being played' };
  if (!Number.isInteger(action.card) || !g.hands[i].some((c) => c.n === action.card)) return { ok: false, error: 'That card is not in your hand' };
  g.picks[i] = action.card; // until everyone has picked you may change your mind
  if (g.picks.every((x) => x !== null)) reveal(g);
  return { ok: true };
}

/** Everybody has picked: take the cards out of the hands, show them lowest first and play them. */
function reveal(g) {
  g.reveal = g.picks.map((n, by) => ({ by, card: g.hands[by].find((c) => c.n === n) })).sort((a, b) => a.card.n - b.card.n);
  g.hands = g.hands.map((h, i) => h.filter((c) => c.n !== g.picks[i]));
  g.resolved = 0; g.lastTurn = [];
  g.before = g.rows.map((r) => r.map((c) => ({ n: c.n, p: c.p })));
  g.beforeMarks = markers(g);
  linger(g, STEP_MS); // the opening snapshot, which the table shows before the first card lands
  play(g);
}

/** Plays the revealed cards in order until one needs a decision (a row to take) or all are down. */
function play(g) {
  while (g.resolved < g.reveal.length) {
    const r = g.reveal[g.resolved];
    const best = targetRow(g, r.card.n);
    if (best < 0) {
      if (g.lowCard === 'cheapest') { // variant: the row that costs least is taken for you
        let row = 0;
        for (let k = 1; k < g.rows.length; k++) if (sum(g.rows[k]) < sum(g.rows[row])) row = k;
        takeIt(g, r.by, row, r.card);
        g.resolved += 1;
        continue;
      }
      g.phase = 'takeRow'; g.pending = { by: r.by, card: r.card }; return; // fits no row: its player chooses
    }
    if (full(g, best)) {
      const took = collect(g, r.by, best, r.card); // the sixth card takes the row and starts it again
      const e = { by: r.by, n: r.card.n, p: r.card.p, row: best, kind: 'sweep', took, marks: null };
      g.lastTurn.push(e);
      say(g, g.players[r.by].name, `played onto the full row ${best + 1} and took it, ${pts(took)}`, 'sweep');
      linger(g, 3 * STEP_MS + SWEEP_MS); // the sixth card lands, the row is collected, then the card starts the row
      if (g.cow && g.cow.row === best) jumpCow(g, best);
      e.marks = markers(g);
      chainCow(g, r.by);
    } else {
      g.rows[best].push(r.card);
      const e = { by: r.by, n: r.card.n, p: r.card.p, row: best, kind: 'place', took: 0, marks: null };
      g.lastTurn.push(e);
      linger(g, STEP_MS);
      if (g.cow && g.cow.row === best) jumpCow(g, best);
      e.marks = markers(g);
      chainCow(g, r.by);
    }
    g.resolved += 1;
  }
  endTurn(g);
}

/** Player `i` takes row `row` (a card that fits no row); their card starts it again. */
function takeIt(g, i, row, card) {
  const took = collect(g, i, row, card);
  const e = { by: i, n: card.n, p: card.p, row, kind: 'take', took, marks: null };
  g.lastTurn.push(e);
  say(g, g.players[i].name, `${card.n} fits no row: took row ${row + 1}, ${pts(took)}`, 'take');
  linger(g, 2 * STEP_MS + SWEEP_MS); // the row is collected, then the card starts it
  if (g.cow && g.cow.row === row) jumpCow(g, row);
  e.marks = markers(g);
  chainCow(g, i);
}

function takeRow(g, i, action) {
  if (g.phase !== 'takeRow' || !g.pending) return { ok: false, error: 'Nothing to take now' };
  if (g.pending.by !== i) return { ok: false, error: 'Another player is choosing a row' };
  if (!Number.isInteger(action.row) || action.row < 0 || action.row >= g.rows.length) return { ok: false, error: 'Choose one of the rows' };
  takeIt(g, i, action.row, g.pending.card);
  g.pending = null; g.resolved += 1; g.phase = 'choose';
  play(g);
  return { ok: true };
}

function endTurn(g) {
  g.phase = 'choose';
  g.reveal = []; g.resolved = 0;
  g.picks = g.players.map(() => null);
  g.seq += 1;
  g.after = g.rows.map((r) => r.map((c) => ({ n: c.n, p: c.p })));
  if (g.turn < g.handSize) { g.turn += 1; return; }
  // the round is over: score it
  const penalties = g.piles.map(sum);
  g.totals = g.totals.map((t, i) => t + penalties[i]);
  g.lastRound = { round: g.round, penalties };
  g.history.push({ round: g.round, penalties: penalties.slice(), totals: g.totals.slice() });
  say(g, 'Table', `Round ${g.round} is over`, 'roundEnd');
  if (g.countdown) {
    // the round has been played out; now whoever has reached 0 loses, and the most points left wins
    g.losers = g.totals.map((t, i) => (t >= COUNTDOWN ? i : -1)).filter((i) => i >= 0);
    if (g.losers.length) {
      const left = g.totals.map((t, i) => (g.losers.includes(i) ? 0 : COUNTDOWN - t));
      const best = Math.max(...left);
      g.winners = best > 0 ? left.map((x, i) => (x === best ? i : -1)).filter((i) => i >= 0) : [];
      g.phase = 'gameOver';
      say(g, g.losers.map((i) => g.players[i].name).join(' & '), 'reached 0 and lose', 'win');
      if (g.winners.length) say(g, g.winners.map((i) => g.players[i].name).join(' & '), g.winners.length > 1 ? 'share the win!' : 'wins!', 'win');
      return;
    }
  } else if (Math.max(...g.totals) >= g.target) {
    const low = Math.min(...g.totals);
    g.winners = g.totals.map((t, i) => (t === low ? i : -1)).filter((i) => i >= 0);
    g.phase = 'gameOver';
    say(g, g.winners.map((i) => g.players[i].name).join(' & '), g.winners.length > 1 ? 'share the win!' : 'wins!', 'win');
    return;
  }
  g.phase = 'roundEnd'; // the next round starts once everybody has pressed Ready (the continue action)
}

/** The cost of playing `n` now, for a bot: what it would take. Lower is better. */
/** Penalty points that the hopping marker forces after card n lands on row `best` (or sweeps it), worked out on copies of
 * the rows in the same order as play(): the marker jumps to the lowest other row, and while that row holds too many
 * cards it is taken (all but its last card), and the marker jumps again. Nothing in the game is changed. */
function chainCost(g, best, n) {
  if (!g.cow) return 0;
  const rows = g.rows.map((r) => r.map((c) => c.n));
  const lowest = (exclude) => {
    let row = -1;
    for (let k = 0; k < rows.length; k++) {
      if (k === exclude) continue;
      if (row < 0 || rows[k][rows[k].length - 1] < rows[row][rows[row].length - 1]) row = k;
    }
    return row;
  };
  let cow = g.cow.row;
  let cost = 0;
  if (full(g, best)) rows[best] = [n]; // the sweep takes the row and the card starts it again (the take is counted by the caller)
  else rows[best].push(n);
  if (cow === best) cow = lowest(best); // the marker jumps off the row the card landed on
  while (cow >= 0 && rows[cow].length + 1 > g.rowLimit) {
    const dest = cow;
    const top = rows[dest][rows[dest].length - 1];
    cost += rows[dest].slice(0, -1).reduce((t, x) => t + card(x, g.simple, g.golden).p, 0); // the game's scoring
    rows[dest] = [top];
    cow = lowest(dest);
  }
  return cost;
}
function costOf(g, n) {
  const best = targetRow(g, n);
  if (best < 0) return Math.min(...g.rows.map(sum)) + 1; // it must take the cheapest row
  const row = g.rows[best];
  const chain = chainCost(g, best, n);
  if (full(g, best)) return sum(row) + chain; // the sixth card takes the row
  // otherwise it is free now, but a nearly full row and a wide gap make it risky when others play in between
  const gap = n - lastOf(row).n;
  return (slotsIn(g, best) === g.rowLimit - 1 ? 1.5 : 0) + gap / 40 + chain;
}

function botAction(g, playerId) {
  const i = indexOf(g, playerId);
  if (i < 0) return null;
  if (g.phase === 'takeRow' && g.pending && g.pending.by === i) {
    return { type: 'takeRow', row: choose(g.rng, g.rows.map((_, k) => k), (k) => -sum(g.rows[k])) };
  }
  if (g.phase !== 'choose' || g.picks[i] !== null || !g.hands[i].length) return null;
  // a little noise, so bots with like cards do not all play the same
  return { type: 'pick', card: choose(g.rng, g.hands[i], (c) => -costOf(g, c.n) - g.rng() * 0.6).n };
}

/** The last card in a hand is not a choice: the server plays it after a short pause. */
function forcedPlay(g) {
  if (g.phase !== 'choose') return null;
  for (let i = 0; i < g.n; i++) {
    if (g.picks[i] === null && g.hands[i].length === 1) return { playerId: g.players[i].id, action: { type: 'pick', card: g.hands[i][0].n } };
  }
  return null;
}

/** What one player sees. Other players' hands and picks are never included until the cards are revealed. */
function viewFor(g, playerId) {
  const me = indexOf(g, playerId);
  const waiting = awaiting(g);
  const over = g.phase === 'gameOver';
  return {
    game: 'penaltyrows',
    phase: g.phase,
    batch: `${g.round}:${g.turn}`, // each simultaneous turn is its own batch for the time limit
    round: g.round,
    turn: over ? g.handSize : g.turn,
    handSize: g.handSize,
    rowLimit: g.rowLimit,
    deckSize: g.deckSize,
    golden: g.golden,
    options: { ...g.options },
    special: g.special,
    action: g.action ? { ...g.action } : null, // parity marker
    cow: g.cow ? { ...g.cow } : null, // hopping marker
    beforeMarks: g.beforeMarks || { action: null, cow: null },
    paceK: PACE[g.options.pace],
    history: g.history.map((h) => ({ round: h.round, penalties: h.penalties.slice(), totals: h.totals.slice() })),
    log: g.log.slice(-30),
    before: g.before, after: g.after,
    target: g.target,
    countdown: g.countdown,
    losers: g.losers.slice(),
    me,
    myTurn: me >= 0 && waiting.includes(playerId),
    players: g.players.map((p, i) => ({
      id: p.id, name: p.name,
      picked: g.picks[i] !== null || g.reveal.length > 0, // has chosen this turn (public; the card is not)
      cards: g.hands[i].length,
      penalty: sum(g.piles[i]), // taken so far this round
      total: g.totals[i],
      left: g.countdown ? Math.max(0, COUNTDOWN - g.totals[i]) : null, // countdown: points left
    })),
    rows: g.rows.map((r) => r.map((c) => ({ n: c.n, p: c.p }))),
    rowPenalty: g.rows.map(sum),
    hand: me >= 0 ? g.hands[me].map((c) => ({ n: c.n, p: c.p })) : [],
    myPick: me >= 0 ? g.picks[me] : null,
    reveal: g.reveal.map((r) => ({ by: r.by, n: r.card.n, p: r.card.p })),
    resolved: g.resolved,
    pending: g.pending ? { by: g.pending.by, n: g.pending.card.n, p: g.pending.card.p } : null,
    lastTurn: g.lastTurn.map((e) => ({ ...e })),
    lastRound: g.lastRound ? { round: g.lastRound.round, penalties: g.lastRound.penalties.slice() } : null,
    winners: g.winners.slice(),
    seq: g.seq,
  };
}

function results(g) {
  // score is the negative total, so a higher score is better like in every other game (and ranks the places)
  return g.players.map((_, i) => ({ score: -g.totals[i], winner: g.phase === 'gameOver' && g.winners.includes(i) }));
}

module.exports = { ROW_COUNTS, GOLD, GOLD_EVERY, costOf, SPECIALS, DECK, HAND, START_ROWS, ROW_LIMIT, TARGETS, TARGETS_SIMPLE, ROW_SIZES, HAND_SIZES, PACE, STEP_MS, SWEEP_MS, MAX_PLAYERS, penaltyOf, createGame, applyAction, awaiting, botAction, forcedPlay, viewFor, results };
