'use strict';
/**
 * The bots' look-ahead for the line games. Public information only: the board. Two searches, both alpha-beta with iterative deepening, and both
 * stop at a number of positions and at a number of milliseconds, whichever comes first, so a move never holds the server up:
 *  - grid games (Tic-Tac-Toe, Four and Five in a Row, with or without pop out): every possible line keeps a count of each side's pieces, so a
 *    move costs only the lines through its cell, and positions already seen are remembered;
 *  - Nine boards: each small board is two nine-bit numbers, and its worth is looked up.
 * Scores are for the side to move; a win is WIN less the number of moves to it.
 */
const WIN = 100000;
const now = () => Date.now();

// ------------------------------------------------------------------------------------------------ grid games

const boards = new Map();
/** The lines of a grid, the lines through each cell, how central each cell is, and random keys for the positions. */
function gridFor(v) {
  const name = `${v.rows}x${v.cols}x${v.win}`;
  let grid = boards.get(name);
  if (grid) return grid;
  const lines = [], through = Array.from({ length: v.rows * v.cols }, () => []);
  for (let r = 0; r < v.rows; r++) for (let c = 0; c < v.cols; c++) for (const [dr, dc] of [[0, 1], [1, 0], [1, 1], [1, -1]]) {
    const er = r + dr * (v.win - 1), ec = c + dc * (v.win - 1);
    if (er >= v.rows || ec < 0 || ec >= v.cols) continue;
    const cells = Array.from({ length: v.win }, (_, i) => (r + dr * i) * v.cols + c + dc * i);
    for (const k of cells) through[k].push(lines.length);
    lines.push(cells);
  }
  let seed = 0x1d872b41;
  const rand = () => { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return seed | 0; };
  const keys = Array.from({ length: 4 }, () => Int32Array.from({ length: through.length }, rand));
  grid = { count: lines.length, through: through.map((l) => Int16Array.from(l)), keys, order: Array.from({ length: v.cols }, (_, c) => c).sort((a, b) => Math.abs(a - (v.cols - 1) / 2) - Math.abs(b - (v.cols - 1) / 2)) };
  boards.set(name, grid);
  return grid;
}

const TT = 1 << 16;
const ttKey = new Int32Array(TT), ttScore = new Int32Array(TT), ttInfo = new Int32Array(TT); // ttInfo: depth, kind and move

/**
 * Ranks the moves of a grid game, best first: [{ move, score }], a move being a cell to play or, for pop out, -1 - column. `all` gives every move
 * its own exact score (for a bot that may take a lesser one); without it only the first one is exact.
 */
function rankGrid(board, v, me, { depth, nodes: most, ms }, { pop = false, all = false } = {}) {
  const { count, through, keys, order } = gridFor(v), { rows, cols, win } = v;
  const cells = Int8Array.from(board, (x) => (x === null ? -1 : x)), had = [new Int8Array(count), new Int8Array(count)];
  const worth = win === 5 ? [0, 1, 4, 14, 60, 0] : [0, 1, 6, 32, 0]; // how much a line with this many own and no other pieces is worth
  let value = 0, h1 = 0, h2 = 0, nodes = 0, stopped = false, full = 0; // value: from seat 0's side
  const wins = [0, 0], until = now() + ms, history = new Int32Array(cells.length + cols);
  const one = (n0, n1) => (n1 ? (n0 ? 0 : -worth[n1]) : worth[n0]);
  const change = (k, who, by) => {
    for (const l of through[k]) {
      const a = had[0][l], b = had[1][l], mine = had[who][l];
      if (mine === win) wins[who]--;
      had[who][l] = mine + by;
      if (mine + by === win) wins[who]++;
      value += one(had[0][l], had[1][l]) - one(a, b);
    }
    h1 ^= keys[who][k]; h2 ^= keys[2 + who][k];
  };
  const put = (k, who) => { cells[k] = who; full++; change(k, who, 1); };
  const lift = (k) => { const who = cells[k]; cells[k] = -1; full--; change(k, who, -1); return who; };
  for (let k = 0; k < cells.length; k++) if (cells[k] >= 0) { const who = cells[k]; full++; change(k, who, 1); }
  const popOut = (c) => { lift((rows - 1) * cols + c); for (let r = rows - 1; r > 0 && cells[(r - 1) * cols + c] >= 0; r--) put(r * cols + c, lift((r - 1) * cols + c)); };
  const popBack = (c, who) => { let r = 0; while (r < rows && cells[r * cols + c] < 0) r++; for (; r < rows; r++) put((r - 1) * cols + c, lift(r * cols + c)); put((rows - 1) * cols + c, who); };

  const movesFor = (who) => {
    const out = [];
    if (!v.gravity) { for (let k = 0; k < cells.length; k++) if (cells[k] < 0) out.push(k); return out; }
    for (const c of order) for (let r = rows - 1; r >= 0; r--) if (cells[r * cols + c] < 0) { out.push(r * cols + c); break; }
    if (pop) for (const c of order) if (cells[(rows - 1) * cols + c] === who) out.push(-1 - c);
    return out;
  };
  const at = (m) => (m < 0 ? cells.length - 1 - m : m);
  /** The score of one move for `who`, looking `left` moves further. */
  const play = (m, who, left, ply, alpha, beta) => {
    if (m < 0) popOut(-1 - m); else put(m, who);
    let s;
    if (wins[who]) s = WIN - ply; else if (wins[1 - who]) s = ply - WIN; // after a pop both may have a line: the one who popped wins
    else if (full === cells.length && !pop) s = 0;
    else if (left <= 0) s = who ? -value : value;
    else s = -search(1 - who, left, ply + 1, -beta, -alpha);
    if (m < 0) popBack(-1 - m, who); else lift(m);
    return s;
  };
  function search(who, left, ply, alpha, beta) {
    if (++nodes >= most || ((nodes & 255) === 0 && now() >= until)) { stopped = true; return 0; }
    const key = who ? ~h1 : h1, slot = (key ^ (key >>> 15)) & (TT - 1);
    let first = null;
    if (ttKey[slot] === (key ^ h2)) {
      const info = ttInfo[slot], kind = info & 3; let s = ttScore[slot];
      if (s > WIN - 500) s -= ply; else if (s < 500 - WIN) s += ply;
      if ((info >> 2 & 63) >= left && (kind === 3 || (kind === 1 ? s >= beta : s <= alpha))) return s;
      first = (info >> 8) - 100;
    }
    const moves = movesFor(who);
    if (!moves.length) return 0;
    if (left > 1) moves.sort((a, b) => (b === first) - (a === first) || history[at(b)] - history[at(a)]);
    let best = -Infinity, move = moves[0];
    const from = alpha;
    for (const m of moves) {
      const s = play(m, who, left - 1, ply, alpha, beta);
      if (stopped) return 0;
      if (s > best) { best = s; move = m; }
      if (s > alpha) alpha = s;
      if (alpha >= beta) { history[at(m)] += left * left; break; }
    }
    ttKey[slot] = key ^ h2; ttInfo[slot] = ((move + 100) << 8) | (left << 2) | (best >= beta ? 1 : best > from ? 3 : 2);
    ttScore[slot] = best > WIN - 500 ? best + ply : best < 500 - WIN ? best - ply : best;
    return best;
  }

  ttKey.fill(0); ttInfo.fill(0);
  let list = movesFor(me).map((move) => ({ move, score: 0 })), reached = 0;
  for (let d = 1; d <= depth && list.length > (all ? 0 : 1); d++) {
    const next = []; let alpha = -Infinity;
    for (const x of list) {
      const score = play(x.move, me, d - 1, 0, all ? -Infinity : alpha, Infinity);
      if (stopped) break;
      next.push({ move: x.move, score });
      if (score > alpha) alpha = score;
    }
    if (stopped) { // a depth cut short still counts when it found a better move, or that the best one so far loses
      const top = next.length > 1 && next.reduce((a, b) => (b.score > a.score ? b : a));
      if (top && top.move !== list[0].move) list = [top, ...list.filter((x) => x.move !== top.move)];
      break;
    }
    list = next.map((x, i) => [x, i]).sort((a, b) => b[0].score - a[0].score || a[1] - b[1]).map(([x]) => x);
    reached = d;
    if (Math.abs(list[0].score) > WIN - 500 || d >= cells.length - full + (pop ? 99 : 0)) break; // decided, or played to the end
  }
  return { moves: list, depth: reached, nodes };
}

// ------------------------------------------------------------------------------------------------ nine boards

const LINES = [0o7, 0o70, 0o700, 0o111, 0o222, 0o444, 0o421, 0o124]; // the eight lines of a 3 x 3 board as bits
const BITS = Array.from({ length: 512 }, (_, m) => { let n = 0; for (let x = m; x; x &= x - 1) n++; return n; });
const LINED = Uint8Array.from({ length: 512 }, (_, m) => (LINES.some((l) => (m & l) === l) ? 1 : 0));
const small = new Int16Array(1 << 18).fill(-32768);
/** How a 3 x 3 board stands for the side with the bits `a` against `b`: open lines, two in a line, the middle and the corners. */
function smallWorth(a, b) {
  const at = a | (b << 9);
  if (small[at] !== -32768) return small[at];
  let s = 0;
  for (const l of LINES) { const x = BITS[a & l], y = BITS[b & l]; if (x && !y) s += x === 2 ? 10 : 2; else if (y && !x) s -= y === 2 ? 10 : 2; }
  s += ((a >> 4 & 1) - (b >> 4 & 1)) * 3 + (BITS[a & 0o505] - BITS[b & 0o505]);
  small[at] = s;
  return s;
}
const boxAt = (cell) => Math.floor(cell / 27) * 3 + Math.floor((cell % 9) / 3), spotAt = (cell) => (Math.floor(cell / 9) % 3) * 3 + (cell % 3);
const cellAt = (box, spot) => (Math.floor(box / 3) * 3 + Math.floor(spot / 3)) * 9 + (box % 3) * 3 + (spot % 3);

/** Ranks the moves of Nine boards, best first, as rankGrid does. `active` is the board that must be played in, or null. */
function rankNine(board, boxes, active, me, { depth, nodes: most, ms }, { all = false } = {}) {
  const has = [new Int16Array(9), new Int16Array(9)], big = [0, 0]; let done = 0, nodes = 0, stopped = false;
  board.forEach((w, k) => { if (w !== null) has[w][boxAt(k)] |= 1 << spotAt(k); });
  boxes.forEach((w, i) => { if (w === null) return; done |= 1 << i; if (w < 2) big[w] |= 1 << i; });
  const until = now() + ms;
  const evaluate = (who) => {
    const a = big[who], b = big[1 - who], drawn = done & ~(a | b); let s = 0;
    const weight = [0, 0, 0, 0, 0, 0, 0, 0, 0];
    for (const l of LINES) { // every line of boards still open to one side, and how much each board in it matters
      const x = BITS[a & l], y = BITS[b & l];
      if ((l & drawn) || (x && y)) continue;
      s += x === 2 ? 170 : x ? 40 : 0; s -= y === 2 ? 170 : y ? 40 : 0;
      const w = x === 2 || y === 2 ? 5 : x || y ? 2 : 1;
      for (let i = 0; i < 9; i++) if (l & (1 << i)) weight[i] += w;
    }
    for (let i = 0; i < 9; i++) if (!(done & (1 << i)) && weight[i]) s += smallWorth(has[who][i], has[1 - who][i]) * (1 + weight[i]) * 0.5;
    return Math.round(s);
  };
  const movesIn = (act) => {
    const out = [];
    for (let b = 0; b < 9; b++) if ((act < 0 || act === b) && !(done & (1 << b))) { const taken = has[0][b] | has[1][b]; for (let i = 0; i < 9; i++) if (!(taken & (1 << i))) out.push(b * 9 + i); }
    return out;
  };
  const play = (m, who, left, ply, alpha, beta) => {
    const b = (m / 9) | 0, bit = 1 << (m % 9), wasDone = done, wasBig = big[who];
    has[who][b] |= bit;
    if (LINED[has[who][b]]) { big[who] |= 1 << b; done |= 1 << b; } else if ((has[0][b] | has[1][b]) === 511) done |= 1 << b;
    let s;
    if (big[who] !== wasBig && LINED[big[who]]) s = WIN - ply;
    else if (done === 511) s = 0;
    else if (left <= 0) s = evaluate(who);
    else s = -search(1 - who, done & bit ? -1 : m % 9, left, ply + 1, -beta, -alpha);
    has[who][b] &= ~bit; done = wasDone; big[who] = wasBig;
    return s;
  };
  function search(who, act, left, ply, alpha, beta) {
    if (++nodes >= most || ((nodes & 255) === 0 && now() >= until)) { stopped = true; return 0; }
    const moves = movesIn(act), mine = has[who], other = has[1 - who];
    // moves that take a board first, then those that send the other side to a board where it cannot take one
    if (left > 1) { const rate = (m) => { const b = (m / 9) | 0, bit = 1 << (m % 9); return (LINED[mine[b] | bit] ? 8 : 0) + (LINED[other[b] | bit] ? 3 : 0) - (done & bit ? 4 : 0); }; moves.sort((x, y) => rate(y) - rate(x)); }
    let best = -Infinity;
    for (const m of moves) {
      const s = play(m, who, left - 1, ply, alpha, beta);
      if (stopped) return 0;
      if (s > best) best = s;
      if (s > alpha) alpha = s;
      if (alpha >= beta) break;
    }
    return best;
  }
  let list = movesIn(active === null ? -1 : active).map((move) => ({ move, score: 0 })), reached = 0;
  for (let d = 1; d <= depth && list.length > (all ? 0 : 1); d++) {
    const next = []; let alpha = -Infinity;
    for (const x of list) { const score = play(x.move, me, d - 1, 0, all ? -Infinity : alpha, Infinity); if (stopped) break; next.push({ move: x.move, score }); if (score > alpha) alpha = score; }
    if (stopped) { const top = next.length > 1 && next.reduce((a, b) => (b.score > a.score ? b : a)); if (top && top.move !== list[0].move) list = [top, ...list.filter((x) => x.move !== top.move)]; break; }
    list = next.map((x, i) => [x, i]).sort((a, b) => b[0].score - a[0].score || a[1] - b[1]).map(([x]) => x); reached = d;
    if (Math.abs(list[0].score) > WIN - 500) break;
  }
  return { moves: list.map((x) => ({ move: cellAt((x.move / 9) | 0, x.move % 9), score: x.score })), depth: reached, nodes };
}

module.exports = { rankGrid, rankNine, boxAt, spotAt, cellAt, WIN };
