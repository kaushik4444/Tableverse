'use strict';
const { slips } = require('../botSkill');
/**
 * Falling Blocks (1 to 4 players), rules only: no sockets, no timers. Alone, there is nobody to send garbage to: the game
 * ends when your well tops out, and your score is the rows you cleared.
 *
 * Everybody builds in their own 10 x 20 well and gets the same piece sequence (seven-bag, from the game's random source).
 * Nobody takes turns. The block in hand falls one row every FALL_MS, on the table's clock (tick). A player moves it left or
 * right, turns it and drops it whenever they like. A drop lands it at once, and once it touches the stack it has LOCK_MS to be moved or turned;
 * then it locks in place and the next block starts falling at the top. A full row clears. Clearing two, three or four rows
 * at once sends one, two or four garbage rows to every other player still building. A garbage row is full except for one
 * gap. A block that cannot appear at the top of the well tops the player out, and they are out. The game ends as soon as one
 * player is still building: that player wins. A game is never a draw, so the score (rows cleared) only matters for the results.
 *
 * Cells are numbered r * W + c. A block is a list of [row, column] cells with the top-left at (0, 0); `rot` 0..3 turns it a
 * quarter at a time. Bots (the seats the table plays for, see syncBots) drop their blocks at once, when their time comes,
 * with the usual board scores (rows cleared, height, holes, bumpiness); their pace is set by the `pace` option.
 */

const W = 10;
const H = 20;
const SPAWN_X = 3;
const KINDS = ['I', 'O', 'T', 'S', 'Z', 'J', 'L'];
const GARBAGE = { 2: 1, 3: 2, 4: 4 };       // rows cleared at once -> garbage rows sent to each other player
// the time between a bot's moves (one step a turn, a column, or a rotation): slow enough to follow every well
const PACE_MS = { slow: 600, normal: 350, quick: 180 };
const MAX_PLAYERS = 4;
const FALL_MS = 1000;   // a falling block drops one row this often (level 1)
// Speed levels: the block falls faster as a player clears more rows. The last level is the hardest to keep up with.
const LEVELS = [{ from: 0, ms: FALL_MS }, { from: 30, ms: 750 }, { from: 60, ms: 550 }, { from: 100, ms: 400 }, { from: 150, ms: 250 }];
const fallMs = (g, i) => { let ms = FALL_MS; for (const l of LEVELS) if (g.lines[i] >= l.from) ms = l.ms; return ms; };
const LOCK_MS = 1500;   // once a block touches the stack, it has this long to be moved, turned or dropped before it locks

const BASE = {
  I: [[0, 0], [0, 1], [0, 2], [0, 3]],
  O: [[0, 0], [0, 1], [1, 0], [1, 1]],
  T: [[0, 1], [1, 0], [1, 1], [1, 2]],
  S: [[0, 1], [0, 2], [1, 0], [1, 1]],
  Z: [[0, 0], [0, 1], [1, 1], [1, 2]],
  J: [[0, 0], [1, 0], [1, 1], [1, 2]],
  L: [[0, 2], [1, 0], [1, 1], [1, 2]],
};

const sortCells = (cells) => cells.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
function normalize(cells) {
  const minR = Math.min(...cells.map(([r]) => r));
  const minC = Math.min(...cells.map(([, c]) => c));
  return sortCells(cells.map(([r, c]) => [r - minR, c - minC]));
}

/** ROTATIONS[kind][rot] is the cell list turned `rot` quarter turns clockwise. */
const ROTATIONS = Object.fromEntries(KINDS.map((kind) => {
  const turns = [normalize(BASE[kind])];
  for (let k = 1; k < 4; k++) turns.push(normalize(turns[k - 1].map(([r, c]) => [c, -r])));
  return [kind, turns];
}));

const emptyBoard = () => new Array(W * H).fill(null);

/** Whether the piece fits in the well with its top-left at (x, y). */
function fits(board, cells, x, y) {
  return cells.every(([r, c]) => {
    const rr = y + r, cc = x + c;
    return cc >= 0 && cc < W && rr >= 0 && rr < H && board[rr * W + cc] === null;
  });
}

/** The row a piece lands on when dropped in column x, or -1 if it does not fit at the top. */
function landingY(board, cells, x) {
  if (!fits(board, cells, x, 0)) return -1;
  let y = 0;
  while (fits(board, cells, x, y + 1)) y++;
  return y;
}

/** Removes full rows and adds empty ones at the top. Returns how many rows cleared. */
function clearRows(board) {
  const rows = [];
  for (let r = 0; r < H; r++) rows.push(board.slice(r * W, r * W + W));
  const kept = rows.filter((row) => !row.every(Boolean));
  const cleared = H - kept.length;
  const flat = [...Array.from({ length: cleared }, () => new Array(W).fill(null)), ...kept].flat();
  for (let k = 0; k < W * H; k++) board[k] = flat[k];
  return cleared;
}

/**
 * The seven-bag: each bag holds every kind once, shuffled. Every player gets the same sequence.
 * It is made ahead of play (at the start and after each accepted drop), so reading a view never draws from the shared RNG.
 */
function ensurePieces(g, n) {
  while (g.pieces.length <= n) {
    const bag = KINDS.slice();
    for (let i = bag.length - 1; i > 0; i--) {
      const j = Math.floor(g.rng() * (i + 1));
      [bag[i], bag[j]] = [bag[j], bag[i]];
    }
    g.pieces.push(...bag);
  }
}
function pieceAt(g, n) {
  ensurePieces(g, n);
  return g.pieces[n];
}
/** The piece at n if it has been made, otherwise null. Used by views, which must not draw from the RNG. */
const peekPiece = (g, n) => (n < g.pieces.length ? g.pieces[n] : null);

const emit = (g, e) => { g.event = { seq: ++g.seq, ...e }; };

function createGame(players, options = {}, rng = Math.random, now = Date.now) {
  if (players.length < 1 || players.length > MAX_PLAYERS) throw new Error('Falling Blocks is for 1 to 4 players');
  const pace = Object.hasOwn(PACE_MS, options.pace) ? options.pace : 'slow';
  const startedAt = now();
  const g = {
    game: 'fallingblocks',
    log: [], // public: { by, card, kind }
    players: players.map((p) => ({ id: p.id, name: p.name })),
    options: { pace },
    rng, now,
    pieces: [],                                     // the shared sequence, grown as anybody needs the next piece
    boards: players.map(() => emptyBoard()),
    count: players.map(() => 0),                    // pieces each player has placed
    lines: players.map(() => 0),                    // rows cleared by each player
    out: players.map(() => false),
    skill: players.map(() => 0.85 + rng() * 0.3),   // some bots are a little quicker than others
    due: players.map(() => 0),                      // when each bot's next drop is due
    cur: players.map(() => null),                   // the block in hand per seat: { x, rot, y, fallAt, lockAt } (its kind is the next in the sequence)
    target: players.map(() => null),                // a bot's chosen drop for its block in hand: { piece, x, rot }
    bots: new Set(),                                // the seats the table plays for (set by the server, see syncBots)
    startedAt,
    phase: 'playing', // playing | gameOver
    winner: null,
    event: null, seq: 0, version: 0,
  };
  ensurePieces(g, 3); // the block in hand and the next two
  g.players.forEach((_, i) => spawn(g, i, null)); // null: the clock starts with the first tick (after everybody is ready)
  return g;
}



const alive = (g) => g.players.map((_, i) => i).filter((i) => !g.out[i]);

/** Ends the game with the one player still building as the winner. */
const say = (g, i, card, kind) => { g.log.push({ by: i === null ? 'Table' : g.players[i].name, card, kind }); if (g.log.length > 60) g.log.shift(); };

function finish(g) {
  const still = alive(g);
  g.phase = 'gameOver';
  g.winner = still.length === 1 ? still[0] : null;
  if (g.winner === null) say(g, null, 'nobody is left standing', 'over');
  else say(g, g.winner, 'is the last one standing', 'over');
  emit(g, { type: 'over', winner: g.winner });
}

/** Tops a player out. The game ends when one player is left building. */
function topOut(g, i) {
  if (g.out[i]) return;
  g.out[i] = true;
  say(g, i, 'topped out', 'out');
  if (alive(g).length <= 1) finish(g);
  else emit(g, { type: 'out', by: i });
}

/** Pushes `rows` garbage rows into player i's well. A block pushed past the top tops the player out. */
function addGarbage(g, i, rows) {
  const board = g.boards[i];
  for (let k = 0; k < rows; k++) {
    if (board.slice(0, W).some(Boolean)) { topOut(g, i); return; }
    board.splice(0, W);
    const gap = Math.floor(g.rng() * W);
    for (let c = 0; c < W; c++) board.push(c === gap ? null : 'G');
  }
  // the block in hand is pushed up with the stack if the rows have risen into it; with no room to rise, the player is out
  const c = g.cur[i];
  if (c && !g.out[i]) {
    const cells = ROTATIONS[pieceAt(g, g.count[i])][c.rot];
    while (c.y > 0 && !fits(board, cells, c.x, c.y)) c.y--;
    if (!fits(board, cells, c.x, c.y)) topOut(g, i);
  }
}

/** Puts a new block at the top of player i's well, falling from `at` (null: the clock has not started, so it waits there).
 *  If it cannot appear there, the player is out. */
function spawn(g, i, at) {
  const cells = ROTATIONS[pieceAt(g, g.count[i])][0];
  const board = g.boards[i];
  if (!fits(board, cells, SPAWN_X, 0)) { g.cur[i] = null; topOut(g, i); return; }
  g.cur[i] = {
    x: SPAWN_X, rot: 0, y: 0,
    fallAt: at === null ? null : at + fallMs(g, i),
    lockAt: at !== null && !fits(board, cells, SPAWN_X, 1) ? at + LOCK_MS : null,
  };
  g.due[i] = at === null ? 0 : at + botMoveGap(g, i);
}

/** Moves the block in hand of player i along the clock: it falls a row each FALL_MS, and once it rests on the stack it locks
 *  LOCK_MS after it touched down (moves, turns and drops in that time still count). */
function settle(g, i, now, { afterMove = false } = {}) {
  const c = g.cur[i];
  if (!c) return;
  if (c.fallAt === null) c.fallAt = now + fallMs(g, i); // start the clock now, including the lock delay if already grounded
  const board = g.boards[i];
  const kind = pieceAt(g, g.count[i]);
  let touchdownAt = now;
  for (let step = 0; step <= H + 2; step++) {
    if (fits(board, ROTATIONS[kind][c.rot], c.x, c.y + 1)) {
      c.lockAt = null;
      if (now < c.fallAt) return;
      c.y++;
      if (!afterMove) touchdownAt = c.fallAt;
      c.fallAt += fallMs(g, i);
      continue;
    }
    // A move can release a block from a ledge, so any immediate touchdown is at the move time.
    // Uninterrupted gravity uses the last scheduled fall time.
    if (c.lockAt === null) c.lockAt = touchdownAt + LOCK_MS;
    if (now >= c.lockAt) lockPiece(g, i, now, { x: c.x, rot: c.rot, y: c.y });
    return;
  }
}

/** Locks the block at (x, rot, y) into player i's well, clears full rows, sends garbage, and brings the next block to the top. */
function lockPiece(g, i, now, { x, rot, y }) {
  const kind = pieceAt(g, g.count[i]);
  const board = g.boards[i];
  g.cur[i] = null;
  for (const [r, c] of ROTATIONS[kind][rot]) board[(y + r) * W + x + c] = kind;
  const cleared = clearRows(board);
  g.lines[i] += cleared;
  if (cleared) say(g, i, `cleared ${cleared} line${cleared > 1 ? 's' : ''}`, 'lines');
  g.count[i]++;
  ensurePieces(g, g.count[i] + 3);
  g.version++;
  const sent = GARBAGE[cleared] || 0;
  // the garbage goes first: a player who is hit can be topped out before anyone's next block appears
  if (sent) g.players.forEach((_, j) => { if (j !== i && !g.out[j]) addGarbage(g, j, sent); });
  if (g.phase === 'gameOver') return;
  // kind and y (the row the block landed on, before any row cleared) let every page show the drop
  emit(g, { type: 'lock', by: i, cleared, sent, x, rot, kind, y });
  if (!g.out[i]) spawn(g, i, now);
}

/** Drops the block in hand of player i in column x, turned to rot: it falls from where it is as far as it can and lands there.
 *  Landing starts the usual lock delay, so it can still be moved sideways or turned before it locks. A drop on a block that is
 *  already resting in that spot locks it at once. */
function dropTo(g, i, x, rot, now) {
  const c = g.cur[i];
  const cells = ROTATIONS[pieceAt(g, g.count[i])][rot];
  if (!fits(g.boards[i], cells, x, c.y)) return false;
  // The block must be able to get there: either sliding sideways at its current height through free columns, or straight down
  // the target column from the top. It can never pass through the stack into a hole that is closed over.
  const board = g.boards[i];
  let slides = true;
  for (let cx = c.x; cx !== x; cx += Math.sign(x - c.x)) if (cx !== c.x && !fits(board, cells, cx, c.y)) { slides = false; break; }
  if (!slides) for (let yy = 0; yy < c.y; yy++) if (!fits(board, cells, x, yy)) return false;
  let y = c.y;
  while (fits(g.boards[i], cells, x, y + 1)) y++;
  if (c.lockAt !== null && x === c.x && rot === c.rot && y === c.y) { lockPiece(g, i, now, { x, rot, y }); return true; }
  c.x = x; c.rot = rot; c.y = y;
  c.fallAt = now + fallMs(g, i); // a block moved off the stack after landing falls again from here
  c.lockAt = now + LOCK_MS;
  return true;
}

/** One step of the block in hand: left, right, or a turn (with a small kick off a wall or the stack). False when it is blocked. */
function tryMove(g, i, type) {
  const c = g.cur[i];
  const kind = pieceAt(g, g.count[i]);
  const board = g.boards[i];
  let next = null;
  if (type === 'rotate') {
    const rot = (c.rot + 1) % 4;
    // turning next to a wall or the stack may shift the block back into the well
    for (const dx of [0, -1, 1, -2, 2]) if (fits(board, ROTATIONS[kind][rot], c.x + dx, c.y)) { next = { x: c.x + dx, rot }; break; }
  } else {
    const x = c.x + (type === 'left' ? -1 : 1);
    if (fits(board, ROTATIONS[kind][c.rot], x, c.y)) next = { x, rot: c.rot };
  }
  if (!next) return false;
  c.x = next.x;
  c.rot = next.rot;
  return true;
}

/** The time a bot takes over its next move. */
function botMoveGap(g, i) {
  return PACE_MS[g.options.pace] * g.skill[i] * (0.75 + g.rng() * 0.5);
}

/** A bot's move: first turn toward the drop it chose for this block, then step across to its column. */
function botStep(g, i) {
  const id = g.players[i].id;
  let t = g.target[i];
  if (!t || t.piece !== g.count[i]) {
    const a = botAction(g, id);
    if (!a) return;
    t = { piece: g.count[i], x: a.x, rot: a.rot };
    g.target[i] = t;
  }
  const c = g.cur[i];
  if (c.rot !== t.rot) tryMove(g, i, 'rotate');
  else if (c.x < t.x) tryMove(g, i, 'right');
  else if (c.x > t.x) tryMove(g, i, 'left');
}

/** The table's clock: every block falls along settle() and locks after LOCK_MS. A bot also takes its step when its time comes. */
function tick(g, now) {
  for (let i = 0; i < g.players.length && g.phase === 'playing'; i++) {
    if (g.out[i] || !g.cur[i]) continue;
    settle(g, i, now);
    if (g.phase === 'playing' && g.cur[i] && !g.out[i] && g.bots.has(g.players[i].id) && now >= g.due[i]) {
      botStep(g, i);
      g.due[i] = now + botMoveGap(g, i);
      settle(g, i, now, { afterMove: true });
    }
  }
  return { ok: true };
}

/**
 * A player's move. Drop names a column and rotation; drop-current uses the block's current position and rotation.
 * Those actions, left, right and rotate all name the block the client showed (`piece`).
 * The block has fallen along the clock before the move is judged, so a move arriving late still lands on the
 * right row. `{ type: 'tick' }` is the table's clock (see tick): nobody's move.
 */
function applyAction(g, playerId, action) {
  if (playerId === null && action && action.type === 'tick') return tick(g, typeof action.at === 'number' ? action.at : g.now());
  const who = g.players.findIndex((p) => p.id === playerId);
  if (who < 0) return { ok: false, error: 'You are not a player in this game' };
  if (g.phase === 'gameOver') return { ok: false, error: 'The game is over' };
  if (g.out[who]) return { ok: false, error: 'You are out of the game' };
  if (!action || typeof action !== 'object' || !['drop', 'drop-current', 'left', 'right', 'rotate'].includes(action.type)) return { ok: false, error: 'Unknown action' };
  if (action.type === 'drop' && (!Number.isInteger(action.x) || !Number.isInteger(action.rot) || action.rot < 0 || action.rot > 3)) return { ok: false, error: 'Invalid drop' };
  const now = g.now();
  const placed = g.count[who];
  settle(g, who, now);
  // The clock may have locked this block (or ended the game) before this action arrived. That change stands, so it is reported
  // as a success (the server then publishes it); the late action itself is still refused.
  const clockMoved = g.count[who] !== placed || g.phase === 'gameOver';
  if (g.phase === 'gameOver') return clockMoved ? { ok: true, late: true } : { ok: false, error: 'The game is over' };
  if (g.out[who]) return clockMoved ? { ok: true, late: true } : { ok: false, error: 'You are out of the game' };
  // the move names the block the client showed; a move aimed at an earlier block is refused, never placed on the next one
  if (action.piece !== g.count[who]) return clockMoved ? { ok: true, late: true } : { ok: false, error: 'That block has already been placed. Move the one in hand' };
  if (action.type === 'drop' || action.type === 'drop-current') {
    const { x, rot } = action.type === 'drop-current' ? g.cur[who] : action;
    return dropTo(g, who, x, rot, now) ? { ok: true } : { ok: false, error: 'That piece does not fit there' };
  }

  if (!tryMove(g, who, action.type)) return { ok: false, error: 'That move is blocked' };
  settle(g, who, now, { afterMove: true }); // a block moved onto the stack starts its lock delay; one moved off it falls again
  return { ok: true };
}

/** The table has no one connected: the clock stops (blocks keep their place). Called by the server when play pauses. */
function pauseClock(g, now) { if (g.pausedAt == null) g.pausedAt = now; }

/** Play resumes: the time with nobody connected is not counted, so no block falls or locks during the gap. */
function resumeClock(g, now) {
  if (g.pausedAt == null) return;
  const gap = Math.max(0, now - g.pausedAt);
  g.pausedAt = null;
  g.cur.forEach((c, i) => {
    if (c && c.fallAt != null) c.fallAt += gap;
    if (c && c.lockAt != null) c.lockAt += gap;
    if (g.due[i] > 0) g.due[i] += gap;
  });
}

/** Nobody is asked for a move: every block falls on the table's clock (tick), so no seat is awaited. */
const awaiting = () => [];

/** The table's clock: the server calls it whenever a block is due to move. */
// the tick carries the time it is due, so it is judged at that moment (not whenever the server gets round to it)
const autoAction = (g) => (g.phase === 'gameOver' ? null : { type: 'tick', at: g.now() + autoDelayMs(g) });

/** How long until the next block is due to move: a fall, a lock, or a bot's drop. */
function autoDelayMs(g) {
  const now = g.now();
  let due = Infinity;
  g.players.forEach((p, i) => {
    const c = g.cur[i];
    if (g.out[i] || !c) return;
    if (c.fallAt === null) { due = Math.min(due, now); return; } // the clock starts now
    if (g.bots.has(p.id)) due = Math.min(due, g.due[i]);
    const touching = !fits(g.boards[i], ROTATIONS[pieceAt(g, g.count[i])][c.rot], c.x, c.y + 1);
    due = Math.min(due, touching && c.lockAt !== null ? c.lockAt : c.fallAt);
  });
  return due === Infinity ? FALL_MS : Math.max(1, due - now);
}

/** The seats the table plays for: bots, and people who have left. A seat that becomes a bot drops its block at its own pace. */
function syncBots(g, ids) {
  const now = g.now();
  g.players.forEach((p, i) => { if (ids.includes(p.id) && !g.bots.has(p.id) && g.cur[i]) g.due[i] = now + botMoveGap(g, i); });
  g.bots = new Set(ids);
}

/** The time until a bot's next move. */
function botDelayMs(g, playerId) {
  const i = g.players.findIndex((p) => p.id === playerId);
  return i < 0 ? 0 : Math.max(0, g.due[i] - g.now());
}

/** The board after a drop, scored with the usual measures: rows cleared (good), height, holes and bumpiness (bad). */
function scoreAfter(board, cells, x, y) {
  const b = board.slice();
  for (const [r, c] of cells) b[(y + r) * W + x + c] = 'bot';
  const cleared = clearRows(b);
  const heights = [];
  let holes = 0;
  for (let c = 0; c < W; c++) {
    let top = -1;
    for (let r = 0; r < H; r++) if (b[r * W + c]) { top = r; break; }
    heights.push(top < 0 ? 0 : H - top);
    if (top >= 0) for (let r = top; r < H; r++) if (!b[r * W + c]) holes++;
  }
  const aggregate = heights.reduce((s, h) => s + h, 0);
  const bump = heights.slice(1).reduce((s, h, c) => s + Math.abs(h - heights[c]), 0);
  return cleared * 0.76 - aggregate * 0.51 - holes * 0.36 - bump * 0.18;
}

/** The best drop for the piece the bot is holding. Fits at the top are guaranteed, so there is always one. */
function botAction(g, playerId) {
  const who = g.players.findIndex((p) => p.id === playerId);
  if (who < 0 || g.phase === 'gameOver' || g.out[who]) return null;
  const board = g.boards[who];
  const kind = pieceAt(g, g.count[who]);
  let best = null;
  const options = [];
  for (let rot = 0; rot < 4; rot++) {
    const cells = ROTATIONS[kind][rot];
    for (let x = 0; x < W; x++) {
      const y = landingY(board, cells, x);
      if (y < 0) continue;
      options.push({ x, rot });
      const score = scoreAfter(board, cells, x, y);
      if (!best || score > best.score) best = { score, x, rot };
    }
  }
  if (!best) return null;
  // a slip: the bot drops the piece where it fits, not where it would score best
  const pick = slips(g.rng) ? options[Math.floor(g.rng() * options.length)] : best;
  return { type: 'drop', piece: g.count[who], x: pick.x, rot: pick.rot };
}

/** What a seat sees: every well (they are public, like the other boards), and the piece in hand for the viewer. */
function viewFor(g, playerId) {
  const me = g.players.findIndex((p) => p.id === playerId);
  const current = me >= 0 && !g.out[me] && g.phase === 'playing' ? peekPiece(g, g.count[me]) : null;
  return {
    me, phase: g.phase, options: { ...g.options }, W, H, spawnX: SPAWN_X, shapes: ROTATIONS,
    players: g.players.map((p, i) => ({
      id: p.id, name: p.name, lines: g.lines[i], out: g.out[i], pieces: g.count[i],
      // the block falling in this well, public like the wells
      piece: g.cur[i] && g.phase === 'playing' && !g.out[i]
        ? { kind: peekPiece(g, g.count[i]), x: g.cur[i].x, rot: g.cur[i].rot, y: g.cur[i].y } : null,
    })),
    boards: g.boards.map((b) => b.slice()),
    current,
    next: me >= 0 ? [peekPiece(g, g.count[me] + 1), peekPiece(g, g.count[me] + 2)] : [],
    myTurn: current !== null,
    winner: g.winner,
    event: g.event ? { ...g.event } : null,
    log: g.log.slice(-40),
  };
}

/** Score is the rows cleared; the winner is the one still building when the others have all gone out. */
function results(g) {
  return g.players.map((_, i) => ({ score: g.lines[i], winner: g.winner === i, draw: false }));
}

module.exports = {
  W, H, SPAWN_X, KINDS, GARBAGE, PACE_MS, FALL_MS, LOCK_MS, ROTATIONS,
  createGame, applyAction, awaiting, autoAction, autoDelayMs, syncBots, botAction, botDelayMs, viewFor, results, ensurePieces,
  pauseClock, resumeClock, tick, fallMs, LEVELS,
  fits, landingY, clearRows, addGarbage,
};
