'use strict';
const { choose } = require('../botSkill');
const R = require('../../public/games/fallingblocks-rules');
/**
 * Falling Blocks (1 to 4 players), rules only: no sockets, no timers. How a block moves, turns, falls and lands is in
 * public/games/fallingblocks-rules.js (the page runs the same functions to show a player's own moves at once); this file holds the table:
 * who holds what, rows sent and waiting, points, goals, bots and the clock.
 *
 * Everybody builds in their own 10 x 20 well and gets the same piece sequence (seven-bag, from the game's random source).
 * Nobody takes turns. The block in hand falls on the table's clock (tick). A player moves it, turns it both ways, lowers it, drops it or
 * keeps it for later whenever they like. A drop lands it at once, and once it touches the stack it has LOCK_MS to be moved or turned;
 * then it locks in place and the next block starts falling at the top. A full row clears. Clearing two, three or four rows
 * at once sends one, two or four garbage rows to every other player still building. A garbage row is full except for one
 * gap. A block that cannot appear at the top of the well tops the player out, and they are out. The game ends as soon as one
 * player is still building: that player wins. A game is never a draw, so the score (rows cleared) only matters for the results.
 * Alone, there is nobody to send garbage to: the game ends when the well tops out, and the score is the rows cleared.
 *
 * Options: `goal` (the last one building, or the first to a number of rows), `speed` (faster with your rows, with the time played, or
 * never), `incoming` (rows arrive at once, or wait beside the well first), `combos` (clearing again and again sends more rows).
 * A table created without them plays by the first of each.
 *
 * Cells are numbered r * W + c. A block is a list of [row, column] cells with the top-left at (0, 0); `rot` 0..3 turns it a
 * quarter at a time. Bots (the seats the table plays for, see syncBots) move their blocks step by step to a drop chosen
 * with the usual board scores (rows cleared, height, holes, bumpiness); their pace is set by the `pace` option.
 */
const { W, H, SPAWN_X, KINDS, LOCK_MS, ROTATIONS, emptyBoard, fits, clearRows, fullRows } = R;
const GARBAGE = { 2: 1, 3: 2, 4: 4 };       // rows cleared at once -> garbage rows sent to each other player
// the time between a bot's moves (one step a turn, a column, or a rotation): slow enough to follow every well
const PACE_MS = { slow: 600, normal: 350, quick: 180 };
const MAX_PLAYERS = 4;
const FALL_MS = 1000;   // a falling block drops one row this often (level 1)
// Speed levels: the block falls faster as a player clears more rows. The last level is the hardest to keep up with.
const LEVELS = [{ from: 0, ms: FALL_MS }, { from: 30, ms: 750 }, { from: 60, ms: 550 }, { from: 100, ms: 400 }, { from: 150, ms: 250 }];
const CLOCK_LEVEL_MS = 30000; // speed 'clock': a level every half minute, each an eighth quicker, down to FASTEST_MS
const FASTEST_MS = 200;
const GOALS = { last: 0, rows20: 20, rows40: 40 };
const SPEEDS = ['rows', 'clock', 'steady'];
const WARN_MS = 1200;   // incoming 'warn': rows wait at least this long beside the well before they can arrive
const EARLY_MS = 300;   // a move for the next block that arrives this little too soon locks the resting one, so a slow line costs nobody a move
const QUEUE = 5;        // how many coming blocks a player sees
const MAX_OPS = 24;     // moves in one message

/** The speed level of a seat, from 1. */
function levelOf(g, i) {
  const speed = g.options ? g.options.speed : 'rows';
  if (speed === 'steady') return 1;
  if (speed === 'clock') return 1 + Math.floor(Math.max(0, playedMs(g, g.now())) / CLOCK_LEVEL_MS);
  let n = 1;
  LEVELS.forEach((l, k) => { if (g.lines[i] >= l.from) n = k + 1; });
  return n;
}
const fallMs = (g, i) => {
  const level = levelOf(g, i);
  return g.options && g.options.speed === 'clock' ? Math.max(FASTEST_MS, Math.round(FALL_MS * 0.875 ** (level - 1))) : LEVELS[level - 1].ms;
};
/** How long the blocks have been falling: pauses and the wait for Ready are not counted. */
const playedMs = (g, now) => (g.runAt === null || g.runAt === undefined ? 0 : (g.pausedAt != null ? g.pausedAt : now) - g.runAt);

/** The row a piece lands on when dropped in column x, or -1 if it does not fit at the top. */
const landingY = (board, cells, x) => (fits(board, cells, x, 0) ? R.landing(board, cells, x, 0) : -1);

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
/** The kind of the block in hand of seat i: the next in the sequence, unless it came back from being held. */
const kindOf = (g, i) => (g.cur[i] && g.cur[i].kind) || pieceAt(g, g.ptr[i]);
const peekKind = (g, i) => (g.cur[i] && g.cur[i].kind) || peekPiece(g, g.ptr[i]);

const emit = (g, e) => { g.event = { seq: ++g.seq, ...e }; };

function createGame(players, options = {}, rng = Math.random, now = Date.now) {
  if (players.length < 1 || players.length > MAX_PLAYERS) throw new Error('Falling Blocks is for 1 to 4 players');
  const pace = Object.hasOwn(PACE_MS, options.pace) ? options.pace : 'slow';
  const startedAt = now();
  const each = (f) => players.map(f);
  const g = {
    game: 'fallingblocks',
    log: [], // public: { by, card, kind }
    players: players.map((p) => ({ id: p.id, name: p.name })),
    options: {
      pace,
      goal: Object.hasOwn(GOALS, options.goal) ? options.goal : 'last',
      speed: SPEEDS.includes(options.speed) ? options.speed : 'rows',
      incoming: options.incoming === 'warn' ? 'warn' : 'now',
      combos: options.combos === true,
    },
    rng, now,
    pieces: [],                          // the shared sequence, grown as anybody needs the next piece
    boards: each(() => emptyBoard()),
    count: each(() => 0),                // pieces each player has placed: the number that names the block in hand
    ptr: each(() => 0),                  // where each player is in the sequence (ahead of count by one once they hold a block)
    hold: each(() => null),              // the kind each player keeps for later
    held: each(() => false),             // whether the block in hand has been swapped already: once per block
    lines: each(() => 0),                // rows cleared by each player
    points: each(() => 0),
    combo: each(() => 0),                // blocks in a row that cleared something
    bestCombo: each(() => 0),
    incoming: each(() => []),            // rows waiting beside each well: { rows, due }
    risen: each(() => 0),                // garbage rows each well has taken, so a page can show new ones coming up
    acks: each(() => 0),                 // moves received from each player, so their page knows which of its own the wells already show
    out: each(() => false),
    skill: players.map(() => 0.85 + rng() * 0.3),   // some bots are a little quicker than others
    due: each(() => 0),                  // when each bot's next drop is due
    cur: each(() => null),               // the block in hand per seat (see fallingblocks-rules.js), with its kind when it was held
    target: each(() => null),            // a bot's chosen drop for its block in hand: { piece, x, rot }
    bots: new Set(),                     // the seats the table plays for (set by the server, see syncBots)
    startedAt,
    runAt: null,                         // when the clock started (the first tick), moved on by every pause
    goalMs: null,                        // the time the goal was reached in
    phase: 'playing', // playing | gameOver
    winner: null,
    event: null, seq: 0, version: 0,
  };
  ensurePieces(g, QUEUE);
  g.players.forEach((_, i) => spawn(g, i, null)); // null: the clock starts with the first tick (after everybody is ready)
  return g;
}

const alive = (g) => g.players.map((_, i) => i).filter((i) => !g.out[i]);

const say = (g, i, card, kind) => { g.log.push({ by: i === null ? 'Table' : g.players[i].name, card, kind }); if (g.log.length > 60) g.log.shift(); };

/** Ends the game with the one player still building as the winner. */
function finish(g) {
  const still = alive(g);
  g.phase = 'gameOver';
  g.winner = still.length === 1 ? still[0] : null;
  if (g.winner === null) say(g, null, 'nobody is left standing', 'over');
  else say(g, g.winner, 'is the last one standing', 'over');
  emit(g, { type: 'over', winner: g.winner });
}

/** A player reached the goal: they win a race, and alone the time is the result (a solo run has no winner). */
function reachGoal(g, i, now) {
  g.phase = 'gameOver';
  g.goalMs = Math.max(0, Math.round(playedMs(g, now)));
  g.winner = g.players.length > 1 ? i : null;
  say(g, i, `reached ${GOALS[g.options.goal]} rows`, 'over');
  emit(g, { type: 'over', winner: g.winner, goal: true, by: i });
}

/** Tops a player out. The game ends when one player is left building. */
function topOut(g, i) {
  if (g.out[i]) return;
  g.out[i] = true;
  g.incoming[i] = [];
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
    g.risen[i]++;
  }
  // the block in hand is pushed up with the stack if the rows have risen into it; with no room to rise, the player is out
  const c = g.cur[i];
  if (c && !g.out[i]) {
    const cells = ROTATIONS[kindOf(g, i)][c.rot];
    while (c.y > 0 && !fits(board, cells, c.x, c.y)) c.y--;
    if (!fits(board, cells, c.x, c.y)) topOut(g, i);
  }
}

/** Rows sent to player j: into the well at once, or beside it until their own block locks without clearing (incoming 'warn'). */
function sendRows(g, j, rows, now) {
  if (g.options.incoming === 'warn') g.incoming[j].push({ rows, due: now + WARN_MS });
  else addGarbage(g, j, rows);
}
/** Each row a player clears takes away one row that waits for them. */
function cancelRows(g, i, rows) {
  const waiting = g.incoming[i];
  while (rows > 0 && waiting.length) {
    const n = Math.min(rows, waiting[0].rows);
    waiting[0].rows -= n;
    rows -= n;
    if (!waiting[0].rows) waiting.shift();
  }
}
/** The rows that have waited long enough come up under player i's stack. */
function takeRows(g, i, now) {
  const ready = g.incoming[i].filter((b) => b.due <= now).reduce((n, b) => n + b.rows, 0);
  if (!ready) return;
  g.incoming[i] = g.incoming[i].filter((b) => b.due > now);
  addGarbage(g, i, ready);
}

/** Puts a new block at the top of player i's well, falling from `at` (null: the clock has not started, so it waits there).
 *  If it cannot appear there, the player is out. `kind` is given for a block that was held. */
function spawn(g, i, at, kind = null) {
  const cells = ROTATIONS[kind || pieceAt(g, g.ptr[i])][0];
  const board = g.boards[i];
  if (!fits(board, cells, SPAWN_X, 0)) { g.cur[i] = null; topOut(g, i); return; }
  g.cur[i] = {
    x: SPAWN_X, rot: 0, y: 0, lifts: 0,
    fallAt: at === null ? null : at + fallMs(g, i),
    lockAt: at !== null && !fits(board, cells, SPAWN_X, 1) ? at + LOCK_MS : null,
    ...(kind ? { kind } : {}),
  };
  g.due[i] = at === null ? 0 : at + botMoveGap(g, i);
}

/** Keeps the block in hand for later and takes the one that was kept, or the next in the sequence. Once per block. */
function holdBlock(g, i, now) {
  if (g.held[i]) return false;
  const kind = kindOf(g, i);
  const back = g.hold[i];
  g.hold[i] = kind;
  g.held[i] = true;
  g.target[i] = null;
  if (!back) { g.ptr[i]++; ensurePieces(g, g.ptr[i] + QUEUE); }
  spawn(g, i, now, back);
  return true;
}

/** Moves the block in hand of player i along the clock (see fall in fallingblocks-rules.js), and locks it when its time is up. */
function settle(g, i, now, { afterMove = false } = {}) {
  const c = g.cur[i];
  if (!c) return;
  if (c.fallAt === null) c.fallAt = now + fallMs(g, i); // start the clock now, including the lock delay if already grounded
  if (R.fall(g.boards[i], kindOf(g, i), c, now, fallMs(g, i), afterMove)) lockPiece(g, i, now, { x: c.x, rot: c.rot, y: c.y });
}

/** Locks the block at (x, rot, y) into player i's well, clears full rows, sends garbage, and brings the next block to the top. */
function lockPiece(g, i, now, { x, rot, y }) {
  const kind = kindOf(g, i);
  const board = g.boards[i];
  g.cur[i] = null;
  for (const [r, c] of ROTATIONS[kind][rot]) board[(y + r) * W + x + c] = kind;
  const rows = fullRows(board); // where they were, so every page can show them go
  const cleared = clearRows(board);
  g.lines[i] += cleared;
  g.combo[i] = cleared ? g.combo[i] + 1 : 0;
  g.bestCombo[i] = Math.max(g.bestCombo[i], g.combo[i]);
  g.points[i] += R.clearPoints(cleared, g.combo[i]);
  if (cleared) say(g, i, `cleared ${cleared} line${cleared > 1 ? 's' : ''}${g.combo[i] > 1 ? `, ${g.combo[i]} blocks in a row` : ''}`, 'lines');
  g.count[i]++;
  g.ptr[i]++;
  g.held[i] = false;
  ensurePieces(g, g.ptr[i] + QUEUE);
  g.version++;
  const sent = (GARBAGE[cleared] || 0) + (g.options.combos && cleared ? R.comboRows(g.combo[i]) : 0);
  const goal = GOALS[g.options.goal];
  if (goal && g.lines[i] >= goal) { reachGoal(g, i, now); return; }
  // the garbage goes first: a player who is hit can be topped out before anyone's next block appears
  if (sent) g.players.forEach((_, j) => { if (j !== i && !g.out[j]) sendRows(g, j, sent, now); });
  if (g.phase === 'gameOver') return;
  if (cleared) cancelRows(g, i, cleared);
  else takeRows(g, i, now);
  if (g.phase === 'gameOver') return;
  // kind and y (the row the block landed on, before any row cleared) let every page show the drop
  emit(g, { type: 'lock', by: i, cleared, sent, x, rot, kind, y, rows, combo: g.combo[i] });
  if (!g.out[i]) spawn(g, i, now);
}

/** Drops the block in hand of player i in column x, turned to rot: it falls from where it is as far as it can and lands there.
 *  Landing starts the usual lock delay, so it can still be moved sideways or turned before it locks. A drop on a block that is
 *  already resting in that spot locks it at once. */
function dropTo(g, i, x, rot, now) {
  const c = g.cur[i];
  const kind = kindOf(g, i);
  const cells = ROTATIONS[kind][rot];
  if (!fits(g.boards[i], cells, x, c.y)) return false;
  // The block must be able to get there: either sliding sideways at its current height through free columns, or straight down
  // the target column from the top. It can never pass through the stack into a hole that is closed over.
  const board = g.boards[i];
  let slides = true;
  for (let cx = c.x; cx !== x; cx += Math.sign(x - c.x)) if (cx !== c.x && !fits(board, cells, cx, c.y)) { slides = false; break; }
  if (!slides) for (let yy = 0; yy < c.y; yy++) if (!fits(board, cells, x, yy)) return false;
  if (x !== c.x || rot !== c.rot) c.lockAt = null; // it moved, so this drop lands it: it does not lock it
  c.x = x; c.rot = rot;
  const fell = R.drop(board, kind, c, now, fallMs(g, i));
  if (fell === 'lock') lockPiece(g, i, now, { x, rot, y: c.y });
  else g.points[i] += 2 * fell;
  return true;
}

/** One step of the block in hand. `rotate` is the turn older pages send: clockwise about the top-left corner, with a small kick off a
 *  wall or the stack; `turn` and `turn-back` turn it about its middle. False when it is blocked. */
function tryMove(g, i, type) {
  const c = g.cur[i];
  const kind = kindOf(g, i);
  const board = g.boards[i];
  if (type === 'left') return R.shift(board, kind, c, -1);
  if (type === 'right') return R.shift(board, kind, c, 1);
  if (type === 'turn') return R.turn(board, kind, c, 1);
  if (type === 'turn-back') return R.turn(board, kind, c, -1);
  const rot = (c.rot + 1) % 4;
  // turning next to a wall or the stack may shift the block back into the well
  for (const dx of [0, -1, 1, -2, 2]) if (fits(board, ROTATIONS[kind][rot], c.x + dx, c.y)) { c.x += dx; c.rot = rot; return true; }
  return false;
}

/** The time a bot takes over its next move. */
function botMoveGap(g, i) {
  return PACE_MS[g.options.pace] * g.skill[i] * (0.75 + g.rng() * 0.5);
}

/** A bot's move: first turn toward the drop it chose for this block, then step across to its column. */
function botStep(g, i, now) {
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
  else if (GOALS[g.options.goal]) dropTo(g, i, c.x, c.rot, now); // a race: in place, it does not wait for the block to fall
}

/** The table's clock: every block falls along settle() and locks after LOCK_MS. A bot also takes its step when its time comes. */
function tick(g, now) {
  if (g.runAt === null) g.runAt = now;
  for (let i = 0; i < g.players.length && g.phase === 'playing'; i++) {
    if (g.out[i] || !g.cur[i]) continue;
    settle(g, i, now);
    if (g.phase === 'playing' && g.cur[i] && !g.out[i] && g.bots.has(g.players[i].id) && now >= g.due[i]) {
      botStep(g, i, now);
      g.due[i] = now + botMoveGap(g, i);
      settle(g, i, now, { afterMove: true });
    }
  }
  return { ok: true };
}

const STEPS = ['left', 'right', 'rotate', 'turn', 'turn-back', 'soft', 'hold', 'drop-current'];
const MOVES = ['drop', 'moves', ...STEPS];

/** One move of the block in hand. False when it is blocked (or the block was held already). */
function step(g, i, type, now) {
  const c = g.cur[i];
  if (type === 'drop-current') return dropTo(g, i, c.x, c.rot, now);
  if (type === 'hold') return holdBlock(g, i, now);
  if (type === 'soft') {
    if (!R.soft(g.boards[i], kindOf(g, i), c, now, fallMs(g, i))) return false;
    g.points[i]++;
  } else if (!tryMove(g, i, type)) return false;
  settle(g, i, now, { afterMove: true }); // a block moved onto the stack starts its lock delay; one moved off it falls again
  return true;
}

/**
 * A player's move. Drop names a column and rotation; drop-current uses the block's current position and rotation.
 * Those actions, left, right, rotate, turn, turn-back, soft and hold all name the block the client showed (`piece`).
 * { type: 'moves', piece, ops: [...] } carries several steps of one block (a held key, a slide of the finger): each is made in order, one that
 * is blocked is passed over, and they stop when the block locks.
 * The block has fallen along the clock before the move is judged, so a move arriving late still lands on the
 * right row. `{ type: 'tick' }` is the table's clock (see tick): nobody's move.
 */
function applyAction(g, playerId, action) {
  if (playerId === null && action && action.type === 'tick') return tick(g, typeof action.at === 'number' ? action.at : g.now());
  const who = g.players.findIndex((p) => p.id === playerId);
  if (who < 0) return { ok: false, error: 'You are not a player in this game' };
  if (g.phase === 'gameOver') return { ok: false, error: 'The game is over' };
  if (g.out[who]) return { ok: false, error: 'You are out of the game' };
  if (!action || typeof action !== 'object' || !MOVES.includes(action.type)) return { ok: false, error: 'Unknown action' };
  if (action.type === 'drop' && (!Number.isInteger(action.x) || !Number.isInteger(action.rot) || action.rot < 0 || action.rot > 3)) return { ok: false, error: 'Invalid drop' };
  const many = action.type === 'moves';
  if (many && (!Array.isArray(action.ops) || !action.ops.length || action.ops.length > MAX_OPS || !action.ops.every((o) => STEPS.includes(o)))) return { ok: false, error: 'Invalid moves' };
  g.acks[who]++;
  const now = g.now();
  const placed = g.count[who];
  if (g.runAt === null && g.cur[who] && g.cur[who].fallAt === null) g.runAt = now;
  settle(g, who, now);
  // the page counts on its own clock: a move for the next block a moment too soon means this one's time is as good as up
  const c = g.cur[who];
  if (c && action.piece === g.count[who] + 1 && c.lockAt !== null && c.lockAt - now <= EARLY_MS && R.resting(g.boards[who], kindOf(g, who), c)) lockPiece(g, who, now, { x: c.x, rot: c.rot, y: c.y });
  // The clock may have locked this block (or ended the game) before this action arrived. That change stands, so it is reported
  // as a success (the server then publishes it); the late action itself is still refused.
  const clockMoved = g.count[who] !== placed || g.phase === 'gameOver';
  if (g.phase === 'gameOver') return clockMoved ? { ok: true, late: true } : { ok: false, error: 'The game is over' };
  if (g.out[who]) return clockMoved ? { ok: true, late: true } : { ok: false, error: 'You are out of the game' };
  // the move names the block the client showed; a move aimed at an earlier block is refused, never placed on the next one
  // (a list of moves that comes too late is passed over without a word: the page has already shown what happened)
  if (action.piece !== g.count[who]) return clockMoved || (many && Number.isInteger(action.piece)) ? { ok: true, late: true } : { ok: false, error: 'That block has already been placed. Move the one in hand' };
  if (many) {
    for (const op of action.ops) {
      if (g.phase === 'gameOver' || g.out[who] || g.count[who] !== action.piece) break;
      step(g, who, op, now);
    }
    return { ok: true };
  }
  if (action.type === 'drop' || action.type === 'drop-current') {
    const { x, rot } = action.type === 'drop-current' ? g.cur[who] : action;
    return dropTo(g, who, x, rot, now) ? { ok: true } : { ok: false, error: 'That piece does not fit there' };
  }
  if (step(g, who, action.type, now)) return { ok: true };
  return { ok: false, error: action.type === 'hold' ? 'You have already used Hold for this block' : 'That move is blocked' };
}

/** The table has no one connected: the clock stops (blocks keep their place). Called by the server when play pauses. */
function pauseClock(g, now) { if (g.pausedAt == null) g.pausedAt = now; }

/** Play resumes: the time with nobody connected is not counted, so no block falls or locks during the gap. */
function resumeClock(g, now) {
  if (g.pausedAt == null) return;
  const gap = Math.max(0, now - g.pausedAt);
  g.pausedAt = null;
  if (g.runAt !== null) g.runAt += gap;
  g.incoming.forEach((list) => { for (const b of list) b.due += gap; });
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
    const touching = !fits(g.boards[i], ROTATIONS[kindOf(g, i)][c.rot], c.x, c.y + 1);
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
  const kind = kindOf(g, who);
  const options = [];
  for (let rot = 0; rot < 4; rot++) {
    const cells = ROTATIONS[kind][rot];
    for (let x = 0; x < W; x++) {
      const y = landingY(board, cells, x);
      if (y < 0) continue;
      options.push({ x, rot, score: scoreAfter(board, cells, x, y) });
    }
  }
  if (!options.length) return null;
  const pick = choose(g.rng, options, (o) => o.score);
  return { type: 'drop', piece: g.count[who], x: pick.x, rot: pick.rot };
}

/** What a seat sees: every well (they are public, like the other boards), what everybody keeps, and the blocks coming to the viewer. */
function viewFor(g, playerId) {
  const me = g.players.findIndex((p) => p.id === playerId);
  const current = me >= 0 && !g.out[me] && g.phase === 'playing' ? peekKind(g, me) : null;
  const queue = me >= 0 ? Array.from({ length: QUEUE }, (_, k) => peekPiece(g, g.ptr[me] + 1 + k)).filter(Boolean) : [];
  return {
    me, phase: g.phase, options: { ...g.options }, W, H, spawnX: SPAWN_X, shapes: ROTATIONS,
    players: g.players.map((p, i) => ({
      id: p.id, name: p.name, lines: g.lines[i], out: g.out[i], pieces: g.count[i],
      points: g.points[i], combo: g.combo[i], bestCombo: g.bestCombo[i], level: levelOf(g, i),
      hold: g.hold[i], held: g.held[i], risen: g.risen[i],
      // rows waiting beside this well, as everybody can see
      incoming: g.incoming[i].reduce((n, b) => n + b.rows, 0),
      // the block falling in this well, public like the wells
      piece: g.cur[i] && g.phase === 'playing' && !g.out[i]
        ? { kind: peekKind(g, i), x: g.cur[i].x, rot: g.cur[i].rot, y: g.cur[i].y } : null,
    })),
    boards: g.boards.map((b) => b.slice()),
    current,
    next: queue.slice(0, 2),
    queue,
    // what your own page needs to go on from here by itself: the clock of your block, and how many of your moves this already shows
    mine: me >= 0 ? {
      acks: g.acks[me], fallMs: fallMs(g, me),
      fallAt: g.cur[me] ? g.cur[me].fallAt : null, lockAt: g.cur[me] ? g.cur[me].lockAt : null, lifts: g.cur[me] ? g.cur[me].lifts || 0 : 0,
    } : null,
    goal: GOALS[g.options.goal], goalMs: g.goalMs,
    runAt: g.runAt, pausedAt: g.pausedAt == null ? null : g.pausedAt, // the time played is counted from here, on the server's clock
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
  GOALS, SPEEDS, WARN_MS, CLOCK_LEVEL_MS, FASTEST_MS, playedMs,
};
