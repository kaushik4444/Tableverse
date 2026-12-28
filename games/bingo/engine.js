'use strict';
/**
 * Bingo: the rules only (no sockets, no timers).
 * 2-8 players, each with a 5x5 card. Columns hold B 1-15, I 16-30, N 31-45, G 46-60 and O 61-75, and the middle
 * square is free. Numbers are called one at a time from a shuffled 1-75. You can mark a number only after it has
 * been called (unless "Mark for me" is on). The first valid Bingo wins: a full line (across, down or diagonal), or what
 * the table's pattern asks for (see PATTERNS). Bots mark their cards and call Bingo themselves as soon as they can.
 * Options: `cards` (one or two cards each; a mark counts on both, a Bingo on either wins) and `board` (the numbers called so far are
 * listed; without it a player has to keep up, and the view sends only the last three).
 */
const FREE = 12; // index of the middle square (row 3, column 3)
const ALL = Array.from({ length: 25 }, (_, k) => k);
const LINES = [
  ...[0, 1, 2, 3, 4].map((r) => [0, 1, 2, 3, 4].map((c) => r * 5 + c)), // across
  ...[0, 1, 2, 3, 4].map((c) => [0, 1, 2, 3, 4].map((r) => r * 5 + c)), // down
  [0, 6, 12, 18, 24], [4, 8, 12, 16, 20], // diagonals
];
/** What a Bingo is: `need` of these sets of squares, all marked on one card. */
const PATTERNS = {
  line: { need: 1, sets: LINES },
  corners: { need: 1, sets: [[0, 4, 20, 24]] },
  two: { need: 2, sets: LINES },
  cross: { need: 1, sets: [[0, 4, 6, 8, 12, 16, 18, 20, 24]] }, // both diagonals
  frame: { need: 1, sets: [ALL.filter((k) => k < 5 || k > 19 || k % 5 === 0 || k % 5 === 4)] }, // the outer edge
  full: { need: 1, sets: [ALL] },
};
const LETTERS = ['B', 'I', 'N', 'G', 'O'];
const SPEEDS = { slow: 9000, normal: 7000, quick: 5000 }; // ms between calls (slow enough to read each ball)
const letterOf = (n) => LETTERS[Math.floor((n - 1) / 15)];

function shuffled(rng, from, to) {
  const d = [];
  for (let v = from; v <= to; v++) d.push(v);
  for (let i = d.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [d[i], d[j]] = [d[j], d[i]]; }
  return d;
}

/** One card: cells[k] is the number on square k (row-major), or 0 for the free middle square. */
function makeCard(rng) {
  const cells = new Array(25).fill(0);
  for (let c = 0; c < 5; c++) {
    const pool = shuffled(rng, 15 * c + 1, 15 * c + 15);
    for (let r = 0; r < 5; r++) cells[r * 5 + c] = pool[r];
  }
  cells[FREE] = 0;
  return cells;
}

/** Cards are unique at the table, so no two players can be looking at the same card. */
function dealCards(n, rng) {
  const cards = [];
  const seen = new Set();
  for (let i = 0; i < n; i++) {
    let cells = makeCard(rng);
    for (let tries = 0; tries < 50 && seen.has(cells.join(',')); tries++) cells = makeCard(rng);
    seen.add(cells.join(','));
    cards.push(cells);
  }
  return cards;
}

function createGame(players, options, rng = Math.random) {
  const n = players.length;
  if (n < 2 || n > 8) throw new Error('Bingo is for 2 to 8 players');
  const o = options || {};
  const two = String(o.cards) === '2';
  const cards = dealCards(two ? 2 * n : n, rng);
  const g = {
    game: 'bingo',
    log: [], // public play-by-play: { by, card, kind } entries, read by the table's Log sheet
    n,
    players: players.map((p) => ({ id: p.id, name: p.name, bot: p.bot === true })),
    rng,
    options: {
      pattern: Object.hasOwn(PATTERNS, o.pattern) ? o.pattern : 'line',
      cards: two ? '2' : '1',
      speed: Object.hasOwn(SPEEDS, o.speed) ? o.speed : 'normal',
      autoMark: o.autoMark === true,
      board: o.board === true,
    },
    cards: cards.slice(0, n),
    second: two ? cards.slice(n) : null, // the second card of each player
    marks: players.map(() => new Set()), // called numbers each player has marked
    deck: shuffled(rng, 1, 75),
    called: [], // in call order
    lastCallAt: null, // server time (ms) of the latest call, so every player's ball rolls from the same moment
    phase: 'playing', // playing | gameOver
    winners: [],
    event: null, // the latest event: { type: 'call', n, seq } or { type: 'over', winners, by, calls, seq }
    seq: 0, // event counter (the feed and the sounds use it to skip what they already showed)
    version: 0,
  };
  return g;
}

/** The cards of player i: one, or two. */
const cardsOf = (g, i) => (g.second ? [g.cards[i], g.second[i]] : [g.cards[i]]);
const holds = (g, i, n) => cardsOf(g, i).some((cells) => cells.includes(n));
const squaresOf = (g, i, cells) => cells.map((n) => n === 0 || g.marks[i].has(n));

/** How many squares this card still needs for a Bingo: 0 is a Bingo. */
function awayOf(squares, pattern) {
  const { need, sets } = PATTERNS[pattern];
  const open = sets.map((set) => set.filter((k) => !squares[k]));
  if (need === 1) return Math.min(...open.map((o) => o.length));
  let best = 25;
  for (let a = 0; a < open.length; a++) for (let b = 0; b < a; b++) best = Math.min(best, new Set([...open[a], ...open[b]]).size);
  return best;
}
const hasBingo = (g, i) => cardsOf(g, i).some((cells) => awayOf(squaresOf(g, i, cells), g.options.pattern) === 0);

const say = (g, by, card, kind) => { g.log.push({ by, card, kind }); if (g.log.length > 60) g.log.shift(); };

function finish(g, winners, by = null) {
  g.phase = 'gameOver';
  g.winners = winners;
  g.seq++;
  g.event = { type: 'over', winners: winners.slice(), by, calls: g.called.length, seq: g.seq };
  if (winners.length) winners.forEach((i) => say(g, g.players[i].name, 'got Bingo', 'bingo'));
  else say(g, 'Table', 'nobody got Bingo', 'over');
}

/** Call the next number. Bots mark it and call Bingo the moment they can. */
function callNext(g) {
  if (g.phase !== 'playing') return { ok: false, error: 'The game is over' };
  if (!g.deck.length) {
    // the claim interval after the last call has passed: whoever has a full card now wins (see below)
    const winners = g.players.map((_, i) => i).filter((i) => hasBingo(g, i));
    finish(g, winners, winners[0] ?? null);
    return { ok: true };
  }
  const n = g.deck.pop();
  g.called.push(n);
  g.lastCallAt = Date.now();
  g.seq++;
  g.event = { type: 'call', n, seq: g.seq };
  say(g, 'Table', 'A number was called', 'call'); // the log never names the number: nobody can read the calls so far back from it
  g.players.forEach((p, i) => {
    if ((p.bot || g.options.autoMark) && holds(g, i, n)) g.marks[i].add(n);
  });
  // every number is out. At an automatic table (or one with only bots) the game ends now. At a manual table people still
  // mark and claim after the last call: the game ends on the next call, after one interval
  if (!g.deck.length && (g.options.autoMark || g.players.every((p) => p.bot))) {
    // whoever has a full card now wins, bots and people alike; nobody is a draw
    const winners = g.players.map((_, i) => i).filter((i) => hasBingo(g, i));
    finish(g, winners, winners[0] ?? null);
    return { ok: true };
  }
  // before the last call, a bot that completes its card claims at once
  const bots = g.players.map((_, i) => i).filter((i) => g.players[i].bot && hasBingo(g, i));
  if (bots.length && g.deck.length) finish(g, bots, bots[0]); // the last call is followed by the claim interval (above)
  return { ok: true };
}

/**
 * A seat changes hands: a bot takes over when a person leaves a running game, and the seat goes back to the person when
 * they reclaim it. The engine plays the seat (automatic marks and Bingo claims) and shows it according to this flag.
 * Returns false when no seat has that id.
 */
function setSeatBot(g, playerId, bot) {
  const i = g.players.findIndex((p) => p.id === playerId);
  if (i < 0) return false;
  g.players[i].bot = bot === true;
  if (g.players[i].bot) {
    // numbers called before the takeover are marked too, or the bot could never complete its card
    for (const n of g.called) if (holds(g, i, n)) g.marks[i].add(n);
  }
  return true;
}

/**
 * action: { type: 'mark', n } | { type: 'claim' }. The server calls with playerId null and { type: 'call' } on its timer.
 */
function applyAction(g, playerId, action) {
  if (playerId === null) {
    if (action && action.type === 'call') return callNext(g);
    return { ok: false, error: 'Invalid action' };
  }
  if (g.phase === 'gameOver') return { ok: false, error: 'The game is over' };
  const who = g.players.findIndex((p) => p.id === playerId);
  if (who < 0) return { ok: false, error: 'You are not playing this game' };
  if (!action || typeof action !== 'object') return { ok: false, error: 'Invalid action' };
  if (action.type === 'mark') {
    if (g.options.autoMark) return { ok: false, error: 'Numbers mark themselves at this table' };
    const n = action.n;
    if (!Number.isInteger(n) || n < 1 || n > 75) return { ok: false, error: 'Pick a number' };
    if (!g.called.includes(n)) return { ok: false, error: 'That number has not been called yet' };
    if (!holds(g, who, n)) return { ok: false, error: 'That number is not on your card' };
    if (g.marks[who].has(n)) return { ok: false, error: 'You have already marked that number' };
    g.marks[who].add(n);
    g.version++;
    return { ok: true };
  }
  if (action.type === 'claim') {
    if (!hasBingo(g, who)) return { ok: false, error: 'That is not a Bingo yet' };
    finish(g, [who], who);
    return { ok: true };
  }
  return { ok: false, error: 'Unknown action' };
}

/** Players do not take turns, so nothing is awaited. The server's timer calls the next number (autoAction). */
const awaiting = () => [];
const autoAction = (g) => (g.phase === 'playing' ? { type: 'call' } : null);
const autoDelayMs = (g) => SPEEDS[g.options.speed];
/** The call clock runs on its own: a player's mark does not restart it (the server keeps a pending call while this is true). */
const keepsAutoClock = (g) => g.phase === 'playing';

/** Positions only: `full` = squares in a completed part of the pattern, `near` = the open square of each part that lacks one. */
function lineState(squares, pattern = 'line') {
  const full = new Set();
  const near = new Set();
  for (const line of PATTERNS[pattern].sets) {
    const open = line.filter((k) => !squares[k]);
    if (open.length === 0) line.forEach((k) => full.add(k));
    else if (open.length === 1) near.add(open[0]);
  }
  return { full: [...full].sort((a, b) => a - b), near: [...near].filter((k) => !full.has(k)).sort((a, b) => a - b) };
}
/** What everybody may see of one card: which squares are marked, and how far it is from a Bingo. */
function cardState(g, i, cells) {
  const squares = squaresOf(g, i, cells);
  return { squares, ...lineState(squares, g.options.pattern), away: awayOf(squares, g.options.pattern) };
}

const own = (g, i, cells) => cells.map((n, k) => ({ n, free: k === FREE, marked: n === 0 || g.marks[i].has(n) }));

function viewFor(g, playerId) {
  const me = g.players.findIndex((p) => p.id === playerId);
  const over = g.phase === 'gameOver';
  return {
    game: 'bingo',
    me,
    n: g.n,
    phase: g.phase,
    options: { ...g.options },
    myTurn: false, // nobody takes turns
    // every player's progress is public: which squares are marked (a 5x5 matrix of booleans, free square included), never the numbers
    players: g.players.map((p, i) => {
      const all = cardsOf(g, i).map((cells) => cardState(g, i, cells));
      const best = all.reduce((a, b) => (b.away < a.away ? b : a)); // with two cards, the one closer to a Bingo
      return { id: p.id, name: p.name, bot: p.bot, marked: g.marks[i].size, ...best };
    }),
    // your own card only: other people's numbers are not shown
    card: me >= 0 ? own(g, me, g.cards[me]) : [],
    cards: me >= 0 ? cardsOf(g, me).map((cells) => ({ cells: own(g, me, cells), ...cardState(g, me, cells) })) : [],
    target: PATTERNS[g.options.pattern].need === 1 && PATTERNS[g.options.pattern].sets.length === 1 ? PATTERNS[g.options.pattern].sets[0].slice() : null, // the squares that matter, when they are always the same
    // the cards that won, once the game is over
    won: over ? g.winners.map((i) => { const cells = cardsOf(g, i).find((x) => awayOf(squaresOf(g, i, x), g.options.pattern) === 0); return cells ? { by: i, cells: own(g, i, cells), full: cardState(g, i, cells).full } : null; }).filter(Boolean) : [],
    calledAll: g.options.board ? g.called.slice() : null, // only at a table that lists them
    // otherwise the rules keep the called numbers off the table: only the last three (for the rolling ball) and how many so far
    called: g.called.slice(-3),
    calledCount: g.called.length,
    lastCall: g.called.length ? g.called[g.called.length - 1] : null,
    lastCallAt: g.lastCallAt,
    lastLetter: g.called.length ? letterOf(g.called[g.called.length - 1]) : null,
    toGo: g.deck.length,
    canClaim: !over && me >= 0 && hasBingo(g, me),
    winners: over ? g.winners.slice() : [],
    event: g.event ? { ...g.event } : null,
    log: g.log.slice(),
  };
}

/** Score for the stats: the numbers that were called when a player won (fewer is better), 0 for everyone else. */
function results(g) {
  return g.players.map((_, i) => ({ score: g.winners.includes(i) ? g.called.length : 0, winner: g.winners.includes(i) }));
}

module.exports = {
  LETTERS, FREE, LINES, PATTERNS, SPEEDS, awayOf, letterOf, makeCard, dealCards, createGame, applyAction, setSeatBot, awaiting, autoAction, autoDelayMs, keepsAutoClock, hasBingo, viewFor, results,
};
