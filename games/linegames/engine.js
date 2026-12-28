'use strict';
const { SKILLS, skillOf, slips, choose } = require('../botSkill');
const { rankGrid, rankNine, boxAt, spotAt, cellAt } = require('./bot');
/**
 * Line games: Tic-Tac-Toe and Four in a Row (with a Five in a Row option) on one engine (rules only, no sockets, no timers).
 * Two players take turns putting a piece on a rows x cols grid; the first to get `win` in a straight line (across, down
 * or diagonal) wins, and a full board is a draw. With `gravity` a piece is dropped into a column and falls to the lowest
 * free cell (Four in a Row); otherwise it goes on any free cell.
 *
 * The board is a flat array of length rows*cols (row-major, row 0 on top); each cell is null or the seat (0 or 1).
 * Option `starter`: 'random' (default), 'host' (seat 0) or 'guest' (seat 1) decides who moves first.
 * Option `line` (Four in a Row only): '4' (default, 7x6 grid) or '5' (connect five on a bigger 9x8 grid).
 * Option `pop` (Four in a Row only): on your turn you may also take one of your own discs out of the bottom row; the discs above it fall one down.
 * Option `boards` (Tic-Tac-Toe only): 'nine' is nine small boards in a 9x9 grid. The square you choose sends the other player to the board in the
 * same place; a line in a small board wins that board, and three boards in a line win the game.
 * Option `match`: '1' (default), '3' or '5' games. The start alternates; the match ends as soon as nobody can catch up.
 */
const VARIANTS = {
  tictactoe: { id: 'tictactoe', name: 'Tic-Tac-Toe', rows: 3, cols: 3, win: 3, gravity: false },
  fourinarow: { id: 'fourinarow', name: 'Four in a Row', rows: 6, cols: 7, win: 4, gravity: true },
};
/** Four in a Row with `line: '5'` becomes Five in a Row on a bigger grid. */
const LINE5 = { name: 'Five in a Row', rows: 8, cols: 9, win: 5 };
/** Tic-Tac-Toe with `boards: 'nine'`. */
const NINE = { name: 'Nine Boards', rows: 9, cols: 9, nine: true };
const POP_LIMIT = 150; // with pop out a game could go on for ever: after this many turns it is a draw
const variantFor = (id, options) => {
  const v = VARIANTS[id];
  if (v && id === 'tictactoe' && options && options.boards === 'nine') return { ...v, ...NINE };
  return v && id === 'fourinarow' && options && String(options.line) === '5' ? { ...v, ...LINE5 } : v;
};
const DIRS = [[0, 1], [1, 0], [1, 1], [1, -1]];

const indexOf = (g, id) => g.players.findIndex((p) => p.id === id);
const emit = (g, e) => { g.event = { seq: ++g.seq, ...e }; };
const say = (g, by, text, kind = 'info') => { g.log.push({ by: g.players[by].name, card: text, kind }); if (g.log.length > 60) g.log.shift(); };

function createGame(variantId, players, options = {}, rng = Math.random) {
  const v = variantFor(variantId, options);
  if (!v) throw new Error('Unknown line game');
  if (players.length !== 2) throw new Error(`${v.name} is for exactly 2 players`);
  const starter = ['host', 'guest'].includes(options && options.starter) ? options.starter : 'random';
  const first = starter === 'host' ? 0 : starter === 'guest' ? 1 : (rng() < 0.5 ? 0 : 1);
  const match = ['3', '5'].includes(String(options && options.match)) ? Number(options.match) : 1;
  return {
    game: v.id, v: { ...v }, n: 2, rng, // a copy: the variant table is shared by every table of this game
    players: players.map((p) => ({ id: p.id, name: p.name })),
    options: { starter, line: String(v.win), match: String(match), pop: v.gravity && !!(options && (options.pop === true || options.pop === 'true')), boards: v.nine ? 'nine' : 'one' },
    match: { games: match, no: 1, wins: [0, 0], draws: 0 }, gameWinner: null,
    board: Array(v.rows * v.cols).fill(null),
    turn: first, first, moves: 0, // moves: pieces on the board
    turns: 0, seen: {}, // pop out: turns taken, and how often each position has been on the board
    boxes: v.nine ? Array(9).fill(null) : null, active: null, boxLine: [], // nine boards: who won each one (2: full, nobody), where to play (null: anywhere)
    phase: 'playing', // playing | between (two games of a match) | gameOver
    winner: null, // seat, or null for a draw / while playing
    line: [], last: null, event: null, log: [], seq: 0, version: 0,
  };
}

/** The lowest free cell in a column, or -1 when it is full (or the column does not exist). */
function dropCell(g, col) {
  if (!Number.isInteger(col) || col < 0 || col >= g.v.cols) return -1;
  for (let r = g.v.rows - 1; r >= 0; r--) if (g.board[r * g.v.cols + col] === null) return r * g.v.cols + col;
  return -1;
}

/** The winning cells (at least `win` in a line through `cell`) for the piece on `cell`, or []. */
function lineThrough(board, v, cell) {
  const me = board[cell];
  if (me === null) return [];
  const r0 = Math.floor(cell / v.cols), c0 = cell % v.cols;
  for (const [dr, dc] of DIRS) {
    const run = [cell];
    for (const s of [1, -1]) {
      let r = r0 + dr * s, c = c0 + dc * s;
      while (r >= 0 && r < v.rows && c >= 0 && c < v.cols && board[r * v.cols + c] === me) { run.push(r * v.cols + c); r += dr * s; c += dc * s; }
    }
    if (run.length >= v.win) return run.sort((a, b) => a - b);
  }
  return [];
}

function legalCells(g) {
  if (g.phase !== 'playing') return [];
  if (g.v.nine) return g.board.map((x, k) => (x === null && g.boxes[boxAt(k)] === null && (g.active === null || g.active === boxAt(k)) ? k : -1)).filter((k) => k >= 0);
  if (g.v.gravity) { const out = []; for (let c = 0; c < g.v.cols; c++) { const k = dropCell(g, c); if (k >= 0) out.push(k); } return out; }
  const out = []; for (let k = 0; k < g.board.length; k++) if (g.board[k] === null) out.push(k); return out;
}

/** The columns whose bottom disc belongs to the seat (pop out only). */
function popCols(g, seat) {
  if (!g.options.pop || g.phase !== 'playing') return [];
  const out = [];
  for (let c = 0; c < g.v.cols; c++) if (g.board[(g.v.rows - 1) * g.v.cols + c] === seat) out.push(c);
  return out;
}

function applyAction(g, playerId, action) {
  // between two games of a match the table goes on by itself (index.js, autoAction)
  if (playerId === null && action && action.type === 'next') return g.phase === 'between' ? nextGame(g) : { ok: false, error: 'The game is not over' };
  const who = indexOf(g, playerId);
  if (who < 0) return { ok: false, error: 'You are not a player in this game' };
  if (g.phase === 'gameOver') return { ok: false, error: 'The game is over' };
  if (g.phase === 'between') return { ok: false, error: 'The next game is about to start' };
  if (g.turn !== who) return { ok: false, error: 'Not your turn' };
  if (!action || typeof action !== 'object') return { ok: false, error: 'Unknown action' };
  if (action.type === 'pop' && g.options.pop) return popDisc(g, who, action.col);
  let cell;
  if (g.v.gravity) {
    if (action.type !== 'drop') return { ok: false, error: 'Unknown action' };
    cell = dropCell(g, action.col);
    if (cell < 0) return { ok: false, error: 'That column is full' };
  } else {
    if (action.type !== 'place') return { ok: false, error: 'Unknown action' };
    cell = action.cell;
    if (!Number.isInteger(cell) || cell < 0 || cell >= g.board.length) return { ok: false, error: 'No such square' };
    if (g.board[cell] !== null) return { ok: false, error: 'That square is taken' };
    if (g.v.nine && !legalCells(g).includes(cell)) return { ok: false, error: 'You have to play in the marked board' };
  }
  g.board[cell] = who; g.moves++; g.last = cell;
  if (g.v.nine) return nineMove(g, who, cell);
  g.line = lineThrough(g.board, g.v, cell);
  if (g.line.length) return endGame(g, who, who, { cell });
  if (g.moves === g.board.length && !popCols(g, 1 - who).length) return endGame(g, who, null, { cell });
  return pass(g, who, { type: 'move', cell });
}

/** The turn goes to the other player. With pop out, a position that comes back a third time, or a very long game, is a draw. */
function pass(g, who, event) {
  g.turn = 1 - who; g.turns++; g.version++;
  if (g.options.pop) {
    const key = `${g.turn}${g.board.map((x) => (x === null ? '-' : x)).join('')}`;
    g.seen[key] = (g.seen[key] || 0) + 1;
    if (g.seen[key] >= 3 || g.turns >= POP_LIMIT) return endGame(g, who, null, event);
  }
  emit(g, { by: who, ...event });
  return { ok: true };
}

/** Pop out: the disc leaves the bottom row and the column falls one down. When both sides get a line by it, the one who popped wins. */
function popDisc(g, who, col) {
  if (!popCols(g, who).includes(col)) return { ok: false, error: 'You can only take out your own disc from the bottom row' };
  const { rows, cols } = g.v;
  for (let r = rows - 1; r > 0; r--) g.board[r * cols + col] = g.board[(r - 1) * cols + col];
  g.board[col] = null; g.moves--; g.last = null;
  const lines = [[], []];
  for (let r = 0; r < rows; r++) { const k = r * cols + col, owner = g.board[k]; if (owner !== null && !lines[owner].length) lines[owner] = lineThrough(g.board, g.v, k); }
  const winner = lines[who].length ? who : lines[1 - who].length ? 1 - who : null;
  if (winner !== null) { g.line = lines[winner]; return endGame(g, who, winner, { pop: true, col }); }
  return pass(g, who, { type: 'pop', col });
}

/** Nine boards: a line wins the small board, three boards in a line win the game, and the square sends the other player on. */
function nineMove(g, who, cell) {
  const box = boxAt(cell), own = Array.from({ length: 9 }, (_, i) => g.board[cellAt(box, i)]);
  if (lineThrough(own, VARIANTS.tictactoe, spotAt(cell)).length) g.boxes[box] = who; else if (own.every((x) => x !== null)) g.boxes[box] = 2;
  if (g.boxes[box] === who) {
    g.boxLine = lineThrough(g.boxes, VARIANTS.tictactoe, box);
    if (g.boxLine.length) { g.active = null; return endGame(g, who, who, { cell }); }
    say(g, who, 'won a board', 'win');
  }
  if (g.boxes.every((x) => x !== null)) { g.active = null; return endGame(g, who, null, { cell }); }
  g.active = g.boxes[spotAt(cell)] === null ? spotAt(cell) : null;
  return pass(g, who, { type: 'move', cell, ...(g.boxes[box] !== null ? { box } : {}) });
}

/** A game is over: `winner` is a seat or null. It ends the match, or the next game follows. */
function endGame(g, by, winner, event) {
  const m = g.match;
  g.gameWinner = winner; g.version++;
  if (winner === null) m.draws++; else m.wins[winner]++;
  const what = g.v.nine ? 'won three boards in a line' : `made ${g.v.win} in a row`;
  if (winner !== null) say(g, winner, what, 'win'); else say(g, by, g.moves === g.board.length ? 'filled the board: a draw' : 'ended the game: a draw', 'draw');
  const { type, ...rest } = event;
  if (m.no < m.games && Math.abs(m.wins[0] - m.wins[1]) <= m.games - m.no) {
    g.phase = 'between';
    emit(g, { type: 'game', by, winner, ...rest });
    return { ok: true };
  }
  g.phase = 'gameOver';
  g.winner = m.wins[0] === m.wins[1] ? null : m.wins[0] > m.wins[1] ? 0 : 1;
  emit(g, { type: g.winner === null ? 'draw' : 'win', by, ...rest });
  if (m.games > 1) g.log.push({ by: null, card: g.winner === null ? `The match is a draw, ${m.wins[0]} to ${m.wins[1]}` : `${g.players[g.winner].name} won the match, ${m.wins[g.winner]} to ${m.wins[1 - g.winner]}`, kind: 'info' });
  return { ok: true };
}

/** The next game of the match: an empty board, and the other seat begins. */
function nextGame(g) {
  g.match.no++; g.first = 1 - g.first;
  Object.assign(g, { board: Array(g.v.rows * g.v.cols).fill(null), turn: g.first, moves: 0, turns: 0, seen: {}, boxes: g.v.nine ? Array(9).fill(null) : null, active: null, boxLine: [], phase: 'playing', gameWinner: null, line: [], last: null });
  g.version++;
  emit(g, { type: 'next', by: g.first });
  return { ok: true };
}

const awaiting = (g) => (g.phase === 'playing' ? [g.players[g.turn].id] : []);

// ------------------------------------------------------------------------------------------------ bots (public information only)

/** Heuristic value of a cell for `me`: own and opposing lines through it, weighted by how many pieces they already hold. */
function cellScore(board, v, cell, me) {
  const r0 = Math.floor(cell / v.cols), c0 = cell % v.cols;
  let total = 0;
  for (const [dr, dc] of DIRS) {
    for (const who of [me, 1 - me]) {
      let count = 0, open = 0;
      for (const s of [1, -1]) {
        let r = r0 + dr * s, c = c0 + dc * s;
        while (r >= 0 && r < v.rows && c >= 0 && c < v.cols && board[r * v.cols + c] === who) { count++; r += dr * s; c += dc * s; }
        if (r >= 0 && r < v.rows && c >= 0 && c < v.cols && board[r * v.cols + c] === null) open++;
      }
      if (count + 1 >= v.win) total += who === me ? 100000 : 50000;
      else if (open) total += (who === me ? 1.2 : 1) * Math.pow(10, count) * (open === 2 ? 2 : 1);
    }
  }
  const centre = Math.abs(r0 - (v.rows - 1) / 2) + Math.abs(c0 - (v.cols - 1) / 2);
  return total - centre * 0.01;
}

/** How far each skill looks ahead, and how many positions and milliseconds it may use at most. */
const LEVELS = {
  easy: { grid: { depth: 2, nodes: 20000, ms: 20 }, nine: { depth: 1, nodes: 20000, ms: 20 } },
  fair: { grid: { depth: 5, nodes: 60000, ms: 35 }, nine: { depth: 3, nodes: 60000, ms: 35 } },
  sharp: { grid: { depth: 40, nodes: 400000, ms: 60 }, nine: { depth: 30, nodes: 400000, ms: 60 } },
};

function botAction(g, playerId) {
  const me = indexOf(g, playerId);
  if (me < 0 || g.phase !== 'playing' || g.turn !== me) return null;
  const skill = skillOf(g.rng), level = skill === SKILLS.easy ? LEVELS.easy : skill === SKILLS.sharp ? LEVELS.sharp : LEVELS.fair;
  const act = (m) => (!g.v.gravity ? { type: 'place', cell: m } : m < 0 ? { type: 'pop', col: -1 - m } : { type: 'drop', col: m % g.v.cols });
  const blind = slips(g.rng, 'blind'); // a weaker bot sometimes looks no further than its own move
  const plain = g.v.id === 'tictactoe' && !g.v.nine; // short enough to be played out by everybody who looks
  const all = plain || level !== LEVELS.sharp; // every move with its own score, for a bot that may take a lesser one
  const limit = plain ? { depth: blind ? 1 : 9, nodes: 100000, ms: 40 } : g.v.nine ? level.nine : level.grid;
  const how = blind ? { ...limit, depth: 1 } : limit;
  const { moves } = g.v.nine ? rankNine(g.board, g.boxes, g.active, me, how, { all }) : rankGrid(g.board, g.v, me, how, { pop: g.options.pop, all });
  if (moves.length < 2) return moves.length ? act(moves[0].move) : null;
  if (!all) return act(moves[slips(g.rng) ? 1 : 0].move); // only its first move has an exact score
  const place = new Map(moves.map((x) => [x.move, x.score + (g.v.nine || x.move < 0 ? 0 : cellScore(g.board, g.v, x.move, me) * 0.000001)]));
  return act(choose(g.rng, moves.map((x) => x.move), (m) => place.get(m)));
}

function viewFor(g, playerId) {
  const me = indexOf(g, playerId);
  const myTurn = g.phase === 'playing' && me >= 0 && g.turn === me;
  return {
    game: g.v.id, me, n: 2, name: g.v.name,
    rows: g.v.rows, cols: g.v.cols, win: g.v.win, gravity: g.v.gravity,
    players: g.players.map((p) => ({ id: p.id, name: p.name })),
    board: g.board.slice(), turn: g.turn, first: g.first, moves: g.moves, phase: g.phase,
    winner: g.winner, draw: g.phase === 'gameOver' && g.winner === null, line: g.line.slice(), last: g.last,
    myTurn,
    // the cells a move can go to (for gravity games, the landing cell of each open column)
    legal: myTurn ? legalCells(g) : [],
    pop: g.options.pop, pops: myTurn ? popCols(g, me) : [],
    nine: g.v.nine === true, boxes: g.boxes && g.boxes.slice(), active: g.active, boxLine: g.boxLine.slice(),
    match: g.match.games > 1 ? { ...g.match, wins: g.match.wins.slice() } : null, gameWinner: g.gameWinner,
    event: g.event, log: g.log.slice(-30),
  };
}

module.exports = { VARIANTS, variantFor, createGame, applyAction, awaiting, botAction, viewFor, dropCell, lineThrough, legalCells, popCols };
