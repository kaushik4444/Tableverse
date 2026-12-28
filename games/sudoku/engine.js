'use strict';
const { slips } = require('../botSkill');
/**
 * Sudoku rules (pure). Everybody gets the same puzzle and fills in their own grid. A wrong number shows red at once and costs
 * one of three lives; the third mistake takes you out (in a race you watch the others; alone the game is over). Each player
 * can undo their last move, three times in the game. The first grid completed with every number right wins. Other people's
 * grids are never sent: a view shows only each player's count of right squares. Bots never make mistakes and fill squares at
 * a pace set by the options; the server asks awaiting() and botDelayMs() for their turns.
 *
 * Together (options.mode): everybody fills one shared grid. Each player keeps their own lives and undos, and the grid is won or lost by
 * all. `by` remembers who put each number in.
 * Pencil notes are kept here for each player (so they are there again after a lost connection) and sent to nobody else. A right number
 * takes itself out of the notes in its row, column and box. A hint (options.hints) shows one square, its number and why, and adds
 * HINT_SECONDS to the time.
 */
const { makePuzzle } = require('./puzzle');
const { PEERS, steps, findHint } = require('./hint');

/** A bot's time for each square it fills (before its own speed and a little randomness). */
const PACE_MS = { slow: 4000, normal: 2600, quick: 1600 };
const DIFFICULTIES = ['easy', 'medium', 'hard'];
const LIVES = 3;   // wrong numbers before a player is out
const UNDOS = 3;   // undos per player in a game; each one takes back that player's last move only
const HINTS = 3;   // hints per player in a game
const HINT_SECONDS = 30; // what each hint adds to the time

const fail = (error) => ({ ok: false, error });

/** Squares this player has filled with the right number (clues are not counted). */
function rightOf(g, i) {
  let n = 0;
  for (let k = 0; k < 81; k++) if (!g.puzzle[k] && g.boards[i][k] === g.solution[k] && (!g.by || g.by[k] === i)) n++;
  return n;
}
/** Right squares in the grid this player fills: their own, or everybody's when it is shared. */
const filledOf = (g, i) => g.puzzle.reduce((n, v, k) => n + (!v && g.boards[i][k] === g.solution[k] ? 1 : 0), 0);
/** The time on the clock now, with what the hints have added. */
const secondsNow = (g) => Math.max(1, Math.round((g.now() - g.startedAt) / 1000)) + HINT_SECONDS * g.hintsUsed.reduce((n, h, i) => n + (g.by || i === g.winner ? h : 0), 0);

function emptyCount(g) {
  return g.puzzle.reduce((n, v) => n + (v ? 0 : 1), 0);
}

/** The time a bot waits before its next square. */
function botGap(g, i) {
  return PACE_MS[g.options.pace] * g.skill[i] * (0.75 + g.rng() * 0.5);
}

/** Ends the game with nobody winning: the last player is out (alone) or everyone is out. */
function lose(g) {
  g.phase = 'gameOver';
  g.winner = -1;
  g.event = { type: 'over', winner: -1, lost: true, seq: ++g.seq };
}

function createGame(players, options, rng, now = Date.now) {
  if (players.length < 1 || players.length > 8) throw new Error('Sudoku needs 1 to 8 players');
  const difficulty = DIFFICULTIES.includes(options.difficulty) ? options.difficulty : 'medium';
  const pace = Object.hasOwn(PACE_MS, options.pace) ? options.pace : 'normal'; // an own key only: 'toString' would give NaN bot timings
  const { puzzle, solution } = makePuzzle(rng, difficulty); // the first use of rng: the daily puzzle is made from its date this way
  const startedAt = now();
  const together = options.mode === 'together' && players.length > 1; // alone there is nobody to share a grid with
  const shared = new Array(81).fill(0);
  const g = {
    players: players.map((p) => ({ id: p.id, name: p.name, bot: !!p.bot })),
    log: [], // public events only (the boards are private): { by, card, kind }
    options: { difficulty, pace, mode: together ? 'together' : 'race', hints: options.hints !== false && options.hints !== 'off' },
    puzzle, solution, now, rng,
    solo: players.length === 1,
    boards: players.map(() => (together ? shared : new Array(81).fill(0))),
    by: together ? new Array(81).fill(-1) : null, // who put each number in the shared grid
    notes: players.map(() => new Array(81).fill(0)), // pencil notes: bit v is set for the number v
    hint: players.map(() => null), // the hint each player has open
    hintsUsed: players.map(() => 0),
    mistakes: players.map(() => 0),
    out: players.map(() => false),
    undos: players.map(() => UNDOS),
    last: players.map(() => null), // { k, prev, put, tidied }: the square, its number before the last move and after it, and the notes it tidied
    skill: players.map(() => 0.85 + rng() * 0.3), // some bots are a little faster than others
    due: players.map(() => 0), // when each bot next fills a square
    startedAt, phase: 'playing', winner: -1, event: null, seq: 0,
  };
  g.players.forEach((p, i) => { if (p.bot) g.due[i] = startedAt + botGap(g, i); });
  return g;
}

const say = (g, by, card, kind) => { g.log.push({ by, card, kind }); if (g.log.length > 60) g.log.shift(); };

function applyAction(g, playerId, action) {
  if (g.phase !== 'playing') return fail('The game is over.');
  const i = g.players.findIndex((p) => p.id === playerId);
  if (i < 0) return fail('You are not playing.');
  if (!action || typeof action !== 'object') return fail('Invalid action');
  if (g.out[i]) return fail('You are out of lives.');
  if (action.type === 'undo') {
    if (g.undos[i] <= 0) return fail('No undos left.');
    if (!g.last[i]) return fail('Only your last move can be undone.');
    const { k, prev, put, tidied } = g.last[i];
    if (g.boards[i][k] !== put) { g.last[i] = null; return fail('Somebody has changed that square since.'); } // a shared grid
    g.boards[i][k] = prev;
    if (g.by) g.by[k] = prev ? i : -1;
    for (const [who, at, bits] of tidied || []) g.notes[who][at] |= bits;
    g.undos[i]--;
    g.last[i] = null;
    return { ok: true };
  }
  if (action.type === 'hint') return giveHint(g, i, action);
  const r = Number.isInteger(action.r) ? action.r : -1;
  const c = Number.isInteger(action.c) ? action.c : -1;
  if (r < 0 || r > 8 || c < 0 || c > 8) return fail('That square is not on the grid.');
  const k = r * 9 + c;
  if (g.puzzle[k]) return fail('That number is part of the puzzle.');
  const board = g.boards[i];
  if (board[k] === g.solution[k]) return fail('That square is already filled in.');
  if (action.type === 'place' && (!Number.isInteger(action.v) || action.v < 1 || action.v > 9)) return fail('Choose a number from 1 to 9.');
  if (action.type === 'notes') return setNotes(g, i, k, action.vs);
  // the same number twice (a double tap) is not a second move: it would cost another life when it is wrong
  if (action.type === 'place' && board[k] === action.v) return fail('That number is already there.');
  const prev = board[k];
  let tidied = null;
  if (action.type === 'erase') {
    if (!prev && g.notes[i][k]) { g.notes[i][k] = 0; return { ok: true }; } // an empty square: its notes go, and that is not a move
    board[k] = 0;
    if (g.by) g.by[k] = -1;
  } else if (action.type === 'place') {
    if (!Number.isInteger(action.v) || action.v < 1 || action.v > 9) return fail('Choose a number from 1 to 9.');
    board[k] = action.v;
    if (g.by) g.by[k] = i;
    if (action.v === g.solution[k]) tidied = tidyNotes(g, i, k, action.v);
    if (action.v !== g.solution[k]) {
      g.mistakes[i]++;
      if (g.mistakes[i] >= LIVES) { g.out[i] = true; say(g, g.players[i].name, 'is out of lives', 'out'); }
    }
  } else {
    return fail('Invalid action');
  }
  g.last[i] = { k, prev, put: board[k], tidied };
  if (g.players[i].bot) g.due[i] = g.now() + botGap(g, i);
  if (g.out[i]) {
    if (g.solo || g.out.every(Boolean)) lose(g);
  } else if (filledOf(g, i) === emptyCount(g)) {
    g.phase = 'gameOver';
    g.winner = i; // together: whoever put the last number in; everybody has won
    say(g, g.players[i].name, g.by ? 'put in the last number' : 'finished the puzzle', 'done');
    g.event = { type: 'over', winner: i, seconds: secondsNow(g), seq: ++g.seq };
  }
  return { ok: true };
}

/** The pencil notes of one of your squares become these numbers. The whole list is sent, so taps on a slow line cannot get out of step. */
function setNotes(g, i, k, vs) {
  if (!Array.isArray(vs) || vs.length > 9 || !vs.every((v) => Number.isInteger(v) && v >= 1 && v <= 9)) return fail('Choose numbers from 1 to 9.');
  if (g.boards[i][k]) return fail('Erase the number before you write notes there.');
  g.notes[i][k] = vs.reduce((m, v) => m | (1 << v), 0);
  return { ok: true };
}

/** A right number has gone in at k: it leaves the notes of its row, column and box, and the square's own notes go. In a shared grid that
 *  is done in everybody's notes. Returns what was taken out, for undo. */
function tidyNotes(g, i, k, v) {
  const taken = [];
  g.notes.forEach((notes, who) => {
    if (who !== i && !g.by) return;
    if (notes[k]) { taken.push([who, k, notes[k]]); notes[k] = 0; }
    for (const x of PEERS[k]) if (notes[x] & (1 << v)) { taken.push([who, x, 1 << v]); notes[x] &= ~(1 << v); }
  });
  return taken;
}

/** The right numbers in the grid player i fills, clues included: what a hint or a bot reasons from. */
const rightGrid = (g, i) => g.solution.map((v, k) => (g.puzzle[k] || g.boards[i][k] === v ? v : 0));
const hintOpen = (g, i) => (g.hint[i] && g.boards[i][g.hint[i].k] !== g.hint[i].v ? g.hint[i] : null);

function giveHint(g, i, action) {
  if (!g.options.hints) return fail('Hints are off at this table.');
  if (hintOpen(g, i)) return fail('Your last hint is still open. Fill in that square first.');
  if (g.hintsUsed[i] >= HINTS) return fail('No hints left.');
  const on = (n) => Number.isInteger(n) && n >= 0 && n < 9;
  const hint = findHint(rightGrid(g, i), g.solution, on(action.r) && on(action.c) ? action.r * 9 + action.c : -1);
  if (!hint) return fail('There is nothing left to fill in.');
  g.hint[i] = hint;
  g.hintsUsed[i]++;
  return { ok: true };
}

/** Everybody still filling in and not out, while the game runs. The server only sets a timer for bots (and for a seat whose
 * person has left), so a connected person is never played for; they fill squares when they like. */
function awaiting(g) {
  if (g.phase !== 'playing') return [];
  const empties = emptyCount(g);
  return g.players.filter((_, i) => !g.out[i] && filledOf(g, i) < empties).map((p) => p.id);
}

/**
 * The room's bot seats, as the server knows them now. A person who leaves mid-game becomes a bot seat (and a bot who is a person
 * again stops being one), so the engine is told rather than trusting the flag it copied at creation. A seat that becomes a bot
 * is paced from now on, so it fills squares at the bot pace and cannot play its whole grid at once.
 */
function syncBots(g, botIds) {
  const bots = new Set(botIds);
  const at = g.now();
  g.players.forEach((p, i) => {
    const bot = bots.has(p.id);
    if (bot === p.bot) return;
    p.bot = bot;
    g.due[i] = bot ? at + botGap(g, i) : 0;
  });
}

function botDelayMs(g, playerId) {
  const i = g.players.findIndex((p) => p.id === playerId);
  return i < 0 ? 0 : Math.max(0, g.due[i] - g.now());
}

/** The next square a bot fills in, with the right number. Null when there is nothing left to fill. */
function botAction(g, playerId) {
  const i = g.players.findIndex((p) => p.id === playerId);
  if (i < 0 || g.phase !== 'playing') return null;
  let k = g.boards[i].findIndex((v, idx) => !g.puzzle[idx] && v !== g.solution[idx]);
  if (k < 0) return null;
  if (g.by) { // a shared grid: a bot fills what can be worked out now, here and there, and leaves the hard squares until nothing else is left
    const { out } = steps(rightGrid(g, i));
    if (out.length) k = out[Math.floor(g.rng() * out.length)].k;
  }
  const r = Math.floor(k / 9), c = k % 9;
  if (slips(g.rng, 'sudoku')) {
    // a wrong digit: any of the other eight, so the square is wrong and costs the bot a life. Not the digit it already
    // holds there (a repeat is refused, not a second mistake), so the retry is always a legal move
    const held = g.boards[i][k];
    let d;
    do {
      d = 1 + Math.floor(g.rng() * 8);
      if (d >= g.solution[k]) d++;
    } while (d === held);
    return { type: 'place', r, c, v: d };
  }
  return { type: 'place', r, c, v: g.solution[k] };
}

/** What one player may see. Their own board, lives and undos in full; everybody else's only as a count of right squares and lives. */
function viewFor(g, playerId) {
  const me = g.players.findIndex((p) => p.id === playerId);
  const empties = emptyCount(g);
  const wrong = [];
  const grid = me >= 0 ? g.boards[me] : g.by ? g.boards[0] : null; // a shared grid is open to watchers too
  if (grid) {
    for (let k = 0; k < 81; k++) if (!g.puzzle[k] && grid[k] && grid[k] !== g.solution[k]) wrong.push(k);
  }
  const canUndo = me >= 0 && g.phase === 'playing' && !g.out[me] && g.undos[me] > 0 && !!g.last[me] && g.boards[me][g.last[me].k] === g.last[me].put;
  return {
    me,
    phase: g.phase,
    options: { ...g.options },
    solo: g.solo,
    puzzle: g.puzzle.slice(),
    log: g.log.slice(),
    empties,
    board: grid ? grid.slice() : null,
    by: g.by ? g.by.slice() : null,
    filled: g.by ? filledOf(g, 0) : null, // right squares in the shared grid
    // yours alone: nobody else is told that you write notes or ask for hints
    notes: me >= 0 ? g.notes[me].slice() : null,
    hint: me >= 0 && g.phase === 'playing' ? hintOpen(g, me) : null,
    hints: me >= 0 && g.options.hints ? HINTS - g.hintsUsed[me] : 0,
    hintSeconds: HINT_SECONDS,
    seconds: g.phase === 'playing' ? Math.max(0, Math.round((g.now() - g.startedAt) / 1000)) + HINT_SECONDS * (g.by ? g.hintsUsed.reduce((n, h) => n + h, 0) : me >= 0 ? g.hintsUsed[me] : 0) : null,
    wrong,
    mistakes: me >= 0 ? g.mistakes[me] : 0,
    lives: me >= 0 ? Math.max(0, LIVES - g.mistakes[me]) : null,
    undos: me >= 0 ? g.undos[me] : 0,
    canUndo,
    out: me >= 0 ? g.out[me] : false,
    maxLives: LIVES,
    players: g.players.map((p, i) => ({
      id: p.id, name: p.name, bot: p.bot, right: rightOf(g, i), total: empties, done: g.by ? g.winner >= 0 : g.winner === i,
      out: g.out[i], lives: Math.max(0, LIVES - g.mistakes[i]),
    })),
    winner: g.winner,
    // the answer is shown only when the game is over, so nobody can read it from a running game
    solution: g.phase === 'gameOver' ? g.solution.slice() : null,
    event: g.event ? { ...g.event } : null,
  };
}

function results(g) {
  const won = (i) => (g.by ? g.winner >= 0 : g.winner === i); // a shared grid is everybody's win
  return g.players.map((_, i) => ({ score: won(i) && g.event ? g.event.seconds : 0, winner: won(i) }));
}

module.exports = { PACE_MS, DIFFICULTIES, LIVES, UNDOS, HINTS, HINT_SECONDS, createGame, applyAction, awaiting, syncBots, botDelayMs, botAction, viewFor, results, rightOf };
