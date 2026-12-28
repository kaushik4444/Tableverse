/* Falling Blocks: how one block moves in one well. The server decides every game with these functions, and the page runs the same ones to
 * show your own moves at once, before the server has answered. No clock, no chance, no page: a board, the block in hand and a time go in.
 * A board is a list of W x H cells, row by row. The block in hand is { x, y, rot, fallAt, lockAt, lifts }: its top-left corner, how it is
 * turned, when it falls next, and when it locks (null while it can still fall). */
(function (root, make) {
  if (typeof module === 'object' && module.exports) module.exports = make();
  else root.FallingBlocksRules = make();
})(typeof self !== 'undefined' ? self : this, () => {
  'use strict';
  const W = 10;
  const H = 20;
  const SPAWN_X = 3;
  const KINDS = ['I', 'O', 'T', 'S', 'Z', 'J', 'L'];
  const LOCK_MS = 1500;  // once a block touches the stack, it has this long to be moved, turned or dropped before it locks
  const MAX_LIFTS = 3;   // a turn may push a block up over a ledge, but only this often, so no block can be kept in the air for ever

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
  /** ROTATIONS[kind][rot] is the cell list turned `rot` quarter turns clockwise, with its top-left at (0, 0). */
  const ROTATIONS = Object.fromEntries(KINDS.map((kind) => {
    const turns = [normalize(BASE[kind])];
    for (let k = 1; k < 4; k++) turns.push(normalize(turns[k - 1].map(([r, c]) => [c, -r])));
    return [kind, turns];
  }));

  /** Where the top-left of each turned shape sits in the square the block turns in, so a turn keeps the block's middle in place. */
  const CORNER = Object.fromEntries(KINDS.map((kind) => {
    if (kind === 'O') return [kind, [[0, 0], [0, 0], [0, 0], [0, 0]]];
    if (kind === 'I') return [kind, [[1, 0], [0, 2], [2, 0], [0, 1]]];
    return [kind, [[0, 0], [0, 1], [1, 0], [0, 0]]];
  }));
  // tried in this order when the turned block does not fit: a step aside, a step up, a step down into a gap, two steps
  const KICKS = [[0, 0], [0, -1], [0, 1], [-1, 0], [-1, -1], [-1, 1], [1, 0], [1, -1], [1, 1], [0, -2], [0, 2], [-2, 0]];

  const emptyBoard = () => new Array(W * H).fill(null);

  /** Whether the block fits in the well with its top-left at (x, y). */
  function fits(board, cells, x, y) {
    for (const [r, c] of cells) {
      const rr = y + r, cc = x + c;
      if (cc < 0 || cc >= W || rr < 0 || rr >= H || board[rr * W + cc] !== null) return false;
    }
    return true;
  }
  /** The row a block falls to from row `y` in column x (the row it is on when it cannot fall). */
  function landing(board, cells, x, y) {
    while (fits(board, cells, x, y + 1)) y++;
    return y;
  }
  const resting = (board, kind, c) => !fits(board, ROTATIONS[kind][c.rot], c.x, c.y + 1);

  /** The rows that are full, from the top. */
  function fullRows(board) {
    const out = [];
    for (let r = 0; r < H; r++) { let c = 0; while (c < W && board[r * W + c]) c++; if (c === W) out.push(r); }
    return out;
  }
  /** Removes full rows and adds empty ones at the top. Returns how many rows cleared. */
  function clearRows(board) {
    const rows = fullRows(board);
    for (const r of rows) { board.splice(r * W, W); board.unshift(...new Array(W).fill(null)); }
    return rows.length;
  }

  /** One column to the left (-1) or right (1). False when something is in the way. */
  function shift(board, kind, c, dx) {
    if (!fits(board, ROTATIONS[kind][c.rot], c.x + dx, c.y)) return false;
    c.x += dx;
    return true;
  }
  /** A quarter turn about the block's middle: clockwise (1) or back (-1). Beside a wall or the stack the block steps out of the way. */
  function turn(board, kind, c, dir) {
    if (kind === 'O') return true;
    const rot = (c.rot + (dir > 0 ? 1 : 3)) % 4;
    const from = CORNER[kind][c.rot], to = CORNER[kind][rot];
    const x = c.x - from[1] + to[1], y = c.y - from[0] + to[0];
    for (const [dy, dx] of KICKS) {
      const step = dx * (dir > 0 ? 1 : -1);
      if (!fits(board, ROTATIONS[kind][rot], x + step, y + dy)) continue;
      if (dy < 0) { if ((c.lifts || 0) >= MAX_LIFTS) continue; c.lifts = (c.lifts || 0) + 1; }
      c.x = x + step; c.y = y + dy; c.rot = rot;
      return true;
    }
    return false;
  }

  /**
   * Moves the block along the clock to `now`: it falls a row every `ms`, and once it rests on the stack it locks LOCK_MS after it touched
   * down. Returns true when its time is up and it must lock where it is. afterMove: a move brought it here, so a touchdown is counted from now.
   */
  function fall(board, kind, c, now, ms, afterMove = false) {
    let touchdownAt = now;
    for (let step = 0; step <= H + 2; step++) {
      if (!resting(board, kind, c)) {
        c.lockAt = null;
        if (now < c.fallAt) return false;
        c.y++;
        if (!afterMove) touchdownAt = c.fallAt;
        c.fallAt += ms;
        continue;
      }
      // A move can release a block from a ledge, so any immediate touchdown is at the move time.
      // Uninterrupted gravity uses the last scheduled fall time.
      if (c.lockAt === null) c.lockAt = touchdownAt + LOCK_MS;
      return now >= c.lockAt;
    }
    return false;
  }
  /** One row down by the player's hand. False when the block already rests on something. */
  function soft(board, kind, c, now, ms) {
    if (resting(board, kind, c)) return false;
    c.y++;
    c.fallAt = now + ms;
    return true;
  }
  /** The block lands at once, with a fresh lock delay. Returns 'lock' when it was already resting: a second drop locks it. */
  function drop(board, kind, c, now, ms) {
    if (c.lockAt !== null && resting(board, kind, c)) return 'lock';
    const from = c.y;
    c.y = landing(board, ROTATIONS[kind][c.rot], c.x, c.y);
    c.fallAt = now + ms; // a block moved off the stack after landing falls again from here
    c.lockAt = now + LOCK_MS;
    return c.y - from;
  }

  /** Points for the rows one block clears, and for clearing again with the next one (combo 1 is the first clear in a row). */
  const CLEAR_POINTS = [0, 100, 300, 500, 800];
  const clearPoints = (rows, combo) => CLEAR_POINTS[rows] + (rows && combo > 1 ? 50 * (combo - 1) : 0);
  /** With "Combos send rows": the extra rows for the third clear in a row and on. */
  const comboRows = (combo) => (combo < 3 ? 0 : Math.min(3, Math.floor((combo - 1) / 2)));

  return { W, H, SPAWN_X, KINDS, LOCK_MS, MAX_LIFTS, ROTATIONS, emptyBoard, fits, landing, resting, fullRows, clearRows, shift, turn, fall, soft, drop, clearPoints, comboRows };
});
