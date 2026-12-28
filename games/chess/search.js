'use strict';
/**
 * The chess bot's search: a small engine of its own, quick enough for the server's one thread. The rules stay in rules.js; this file works on
 * a 0x88 board in place (make and unmake) and answers one question: how good is each move here?
 *
 * Alpha-beta with iterative deepening, a table of positions already seen, a quiet search at the leaves (captures only), killer and history move
 * ordering, null moves and late move reductions. It stops at a number of positions or at a number of milliseconds, whichever comes first,
 * and then uses the last depth it finished, so a move never holds the server up. Scores are in hundredths of a pawn for the side to move.
 */
const PAWN = 1, KNIGHT = 2, BISHOP = 3, ROOK = 4, QUEEN = 5, KING = 6, BLACK = 8;
const LETTERS = { P: PAWN, N: KNIGHT, B: BISHOP, R: ROOK, Q: QUEEN, K: KING };
const PROMO_LETTER = { [KNIGHT]: 'N', [BISHOP]: 'B', [ROOK]: 'R', [QUEEN]: 'Q' };
const WORTH = [0, 100, 320, 330, 500, 950, 0];
const MATE = 30000;
const KNIGHT_TO = [33, 31, 18, 14, -33, -31, -18, -14], KING_TO = [1, -1, 16, -16, 17, 15, -17, -15];
const ROOK_TO = [1, -1, 16, -16], BISHOP_TO = [17, 15, -17, -15];
const to88 = (i) => i + (i & ~7), to64 = (s) => (s + (s & 7)) >> 1;

// Where a piece stands well, from White's side with the eighth rank first (the well-known "simplified evaluation" tables).
const TABLES = {
  [PAWN]: [0, 0, 0, 0, 0, 0, 0, 0, 50, 50, 50, 50, 50, 50, 50, 50, 10, 10, 20, 30, 30, 20, 10, 10, 5, 5, 10, 25, 25, 10, 5, 5, 0, 0, 0, 20, 20, 0, 0, 0, 5, -5, -10, 0, 0, -10, -5, 5, 5, 10, 10, -20, -20, 10, 10, 5, 0, 0, 0, 0, 0, 0, 0, 0],
  [KNIGHT]: [-50, -40, -30, -30, -30, -30, -40, -50, -40, -20, 0, 0, 0, 0, -20, -40, -30, 0, 10, 15, 15, 10, 0, -30, -30, 5, 15, 20, 20, 15, 5, -30, -30, 0, 15, 20, 20, 15, 0, -30, -30, 5, 10, 15, 15, 10, 5, -30, -40, -20, 0, 5, 5, 0, -20, -40, -50, -40, -30, -30, -30, -30, -40, -50],
  [BISHOP]: [-20, -10, -10, -10, -10, -10, -10, -20, -10, 0, 0, 0, 0, 0, 0, -10, -10, 0, 5, 10, 10, 5, 0, -10, -10, 5, 5, 10, 10, 5, 5, -10, -10, 0, 10, 10, 10, 10, 0, -10, -10, 10, 10, 10, 10, 10, 10, -10, -10, 5, 0, 0, 0, 0, 5, -10, -20, -10, -10, -10, -10, -10, -10, -20],
  [ROOK]: [0, 0, 0, 0, 0, 0, 0, 0, 5, 10, 10, 10, 10, 10, 10, 5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, 0, 0, 0, 5, 5, 0, 0, 0],
  [QUEEN]: [-20, -10, -10, -5, -5, -10, -10, -20, -10, 0, 0, 0, 0, 0, 0, -10, -10, 0, 5, 5, 5, 5, 0, -10, -5, 0, 5, 5, 5, 5, 0, -5, 0, 0, 5, 5, 5, 5, 0, -5, -10, 5, 5, 5, 5, 5, 0, -10, -10, 0, 5, 0, 0, 0, 0, -10, -20, -10, -10, -5, -5, -10, -10, -20],
  [KING]: [-30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30, -20, -30, -30, -40, -40, -30, -30, -20, -10, -20, -20, -20, -20, -20, -20, -10, 20, 20, 0, 0, 0, 0, 20, 20, 20, 30, 10, 0, 0, 10, 30, 20],
};
const KING_END = [-50, -40, -30, -20, -20, -30, -40, -50, -30, -20, -10, 0, 0, -10, -20, -30, -30, -10, 20, 30, 30, 20, -10, -30, -30, -10, 30, 40, 40, 30, -10, -30, -30, -10, 30, 40, 40, 30, -10, -30, -30, -10, 20, 30, 30, 20, -10, -30, -30, -30, 0, 0, 0, 0, -30, -30, -50, -30, -30, -30, -30, -30, -30, -50];
const PAWN_END = [0, 0, 0, 0, 0, 0, 0, 0, 90, 90, 90, 90, 90, 90, 90, 90, 55, 55, 55, 55, 55, 55, 55, 55, 30, 30, 30, 30, 30, 30, 30, 30, 14, 14, 14, 14, 14, 14, 14, 14, 4, 4, 4, 4, 4, 4, 4, 4, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
const PHASE = [0, 0, 1, 1, 2, 4, 0]; // 24 with every piece on the board, 0 with only kings and pawns

// value of piece p on square s, from White's point of view (Black's is negative), for the middle game and the end game; and the position keys
const MG = Array.from({ length: 15 }, () => new Int16Array(128)), EG = Array.from({ length: 15 }, () => new Int16Array(128));
const KEY = Array.from({ length: 15 }, () => new Int32Array(128)), KEY2 = Array.from({ length: 15 }, () => new Int32Array(128));
let seed = 0x2f6e2b1;
const rand32 = () => { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return seed | 0; };
for (let p = 1; p <= 6; p++) for (let i = 0; i < 64; i++) {
  const s = to88(i), top = (7 - (i >> 3)) * 8 + (i & 7);
  const end = p === KING ? KING_END : p === PAWN ? PAWN_END : TABLES[p];
  MG[p][s] = WORTH[p] + TABLES[p][top]; EG[p][s] = WORTH[p] + end[top];
  MG[p | BLACK][s] = -(WORTH[p] + TABLES[p][i]); EG[p | BLACK][s] = -(WORTH[p] + end[i]);
  for (const c of [p, p | BLACK]) { KEY[c][s] = rand32(); KEY2[c][s] = rand32(); }
}
const SIDE_KEY = rand32(), CASTLE_KEY = Array.from({ length: 16 }, rand32), EP_KEY = Array.from({ length: 128 }, rand32);

// One search at a time (JavaScript has one thread), so the board and the tables are shared and kept.
const TT = 1 << 16;
const ttKey = new Int32Array(TT), ttInfo = new Int32Array(TT), ttMove = new Int32Array(TT); // ttInfo: score, depth and kind packed together
const B = new Int8Array(128), history = new Int32Array(16 * 128), killers = new Int32Array(128);
let side = 0, castle = 0, ep = -1, half = 0, mg = 0, eg = 0, phase = 0, h1 = 0, h2 = 0;
let kings = [0, 0], nodes = 0, maxNodes = 0, endAt = 0, stopped = false;
const path = new Int32Array(256), undo = [];
let depthNow = 0;

function put(p, s) { B[s] = p; mg += MG[p][s]; eg += EG[p][s]; phase += PHASE[p & 7]; h1 ^= KEY[p][s]; h2 ^= KEY2[p][s]; }
function lift(s) { const p = B[s]; B[s] = 0; mg -= MG[p][s]; eg -= EG[p][s]; phase -= PHASE[p & 7]; h1 ^= KEY[p][s]; h2 ^= KEY2[p][s]; return p; }

function load(pos) {
  B.fill(0); mg = eg = phase = h1 = h2 = 0; kings = [0, 0];
  pos.board.forEach((c, i) => {
    if (!c) return;
    const p = LETTERS[c.toUpperCase()] | (c === c.toUpperCase() ? 0 : BLACK), s = to88(i);
    put(p, s);
    if ((p & 7) === KING) kings[p >> 3] = s;
  });
  side = pos.turn === 'w' ? 0 : BLACK;
  castle = (pos.castle.includes('K') ? 1 : 0) | (pos.castle.includes('Q') ? 2 : 0) | (pos.castle.includes('k') ? 4 : 0) | (pos.castle.includes('q') ? 8 : 0);
  ep = pos.ep === null ? -1 : to88(pos.ep); half = pos.half || 0; depthNow = 0;
}

function attacked(s, by) {
  const pawn = by ? 15 : -15, pawn2 = by ? 17 : -17;
  if (!((s + pawn) & 0x88) && B[s + pawn] === (PAWN | by)) return true;
  if (!((s + pawn2) & 0x88) && B[s + pawn2] === (PAWN | by)) return true;
  for (let i = 0; i < 8; i++) { const t = s + KNIGHT_TO[i]; if (!(t & 0x88) && B[t] === (KNIGHT | by)) return true; }
  for (let i = 0; i < 8; i++) {
    const d = KING_TO[i], line = i < 4 ? ROOK : BISHOP;
    let t = s + d;
    if (!(t & 0x88) && B[t] === (KING | by)) return true;
    for (; !(t & 0x88); t += d) { const p = B[t]; if (p) { if (p === (line | by) || p === (QUEEN | by)) return true; break; } }
  }
  return false;
}
const checked = () => attacked(kings[side >> 3], side ^ BLACK);

// a move is one number: from, to (7 bits each), the promotion piece (3 bits) and two flags, en passant and castling
const EP = 1 << 17, CASTLE = 1 << 18;
function generate(captures) {
  const out = [], us = side, back = us ? 0x70 : 0;
  for (let from = 0; from < 120; from++) {
    if (from & 0x88) { from += 7; continue; }
    const p = B[from];
    if (!p || (p & BLACK) !== us) continue;
    const kind = p & 7;
    if (kind === PAWN) {
      const up = us ? -16 : 16, last = us ? 0 : 7;
      const push = (to, flag) => { const m = from | (to << 7) | flag; if (to >> 4 === last) { out.push(m | (QUEEN << 14)); if (!captures) out.push(m | (KNIGHT << 14), m | (ROOK << 14), m | (BISHOP << 14)); } else out.push(m); };
      const to = from + up;
      if (!B[to] && (!captures || to >> 4 === last)) { push(to, 0); if (!captures && from >> 4 === (us ? 6 : 1) && !B[to + up]) push(to + up, 0); }
      for (let d = -1; d < 2; d += 2) { const t = to + d; if (t & 0x88) continue; if (B[t] ? (B[t] & BLACK) !== us : t === ep) push(t, B[t] ? 0 : EP); }
    } else if (kind === KNIGHT || kind === KING) {
      const steps = kind === KNIGHT ? KNIGHT_TO : KING_TO;
      for (let i = 0; i < 8; i++) { const t = from + steps[i]; if (t & 0x88) continue; if (B[t] ? (B[t] & BLACK) !== us : !captures) out.push(from | (t << 7)); }
      if (kind === KING && !captures && from === back + 4 && (castle & (us ? 12 : 3)) && !attacked(from, us ^ BLACK)) {
        if ((castle & (us ? 4 : 1)) && B[back + 7] === (ROOK | us) && !B[back + 5] && !B[back + 6] && !attacked(back + 5, us ^ BLACK)) out.push(from | ((back + 6) << 7) | CASTLE);
        if ((castle & (us ? 8 : 2)) && B[back] === (ROOK | us) && !B[back + 3] && !B[back + 2] && !B[back + 1] && !attacked(back + 3, us ^ BLACK)) out.push(from | ((back + 2) << 7) | CASTLE);
      }
    } else {
      const a = kind === BISHOP ? 4 : 0, z = kind === ROOK ? 4 : 8;
      for (let i = a; i < z; i++) for (let t = from + KING_TO[i]; !(t & 0x88); t += KING_TO[i]) { const q = B[t]; if (!q) { if (!captures) out.push(from | (t << 7)); } else { if ((q & BLACK) !== us) out.push(from | (t << 7)); break; } }
    }
  }
  return out;
}
const RIGHTS = new Uint8Array(128).fill(15);
RIGHTS[4] = 12; RIGHTS[0] = 13; RIGHTS[7] = 14; RIGHTS[0x74] = 3; RIGHTS[0x70] = 7; RIGHTS[0x77] = 11;

const keyNow = () => h1 ^ (side ? SIDE_KEY : 0) ^ CASTLE_KEY[castle] ^ (ep >= 0 ? EP_KEY[ep] : 0);
/** Plays a move; returns false (and takes it back) when it leaves the own king in check. */
function make(m) {
  const from = m & 127, to = (m >> 7) & 127, promo = (m >> 14) & 7;
  const u = undo[depthNow] || (undo[depthNow] = [0, 0, 0, 0, 0]);
  path[depthNow] = keyNow();
  u[1] = castle; u[2] = ep; u[3] = half; u[4] = m;
  const taken = m & EP ? lift(to + (side ? 16 : -16)) : B[to] ? lift(to) : 0;
  u[0] = taken;
  const p = lift(from);
  put(promo ? promo | side : p, to);
  if ((p & 7) === KING) kings[side >> 3] = to;
  if (m & CASTLE) { const right = to > from; put(lift(right ? to + 1 : to - 2), right ? to - 1 : to + 1); }
  castle &= RIGHTS[from] & RIGHTS[to];
  ep = (p & 7) === PAWN && Math.abs(to - from) === 32 ? (from + to) >> 1 : -1;
  half = taken || (p & 7) === PAWN ? 0 : half + 1;
  side ^= BLACK; depthNow++;
  if (attacked(kings[(side ^ BLACK) >> 3], side)) { unmake(); return false; }
  return true;
}
function unmake() {
  const u = undo[--depthNow], m = u[4], from = m & 127, to = (m >> 7) & 127;
  side ^= BLACK; castle = u[1]; ep = u[2]; half = u[3];
  if (m & CASTLE) { const right = to > from; put(lift(right ? to - 1 : to + 1), right ? to + 1 : to - 2); }
  const p = lift(to);
  put((m >> 14) & 7 ? PAWN | side : p, from);
  if ((p & 7) === KING) kings[side >> 3] = from;
  if (u[0]) put(u[0], m & EP ? to + (side ? 16 : -16) : to);
}

const centre = (s) => Math.max(3 - (s >> 4), (s >> 4) - 4) + Math.max(3 - (s & 7), (s & 7) - 4); // 0 in the middle, 6 in a corner
/** How the position stands for the side to move: material and places, pawns, open files, and in a won ending the way to the mate. */
function evaluate() {
  const ph = Math.min(24, phase);
  let score = (mg * ph + eg * (24 - ph)) / 24;
  const files = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], far = [8, 8, 8, 8, 8, 8, 8, 8, -1, -1, -1, -1, -1, -1, -1, -1];
  let bishops = 0, blacks = 0, pawns = 0;
  for (let s = 0; s < 120; s++) { // the pawns of each file: how many, and how far back the last one stands
    if (s & 0x88) { s += 7; continue; }
    const p = B[s];
    if (p === PAWN) { files[s & 7]++; pawns++; if (s >> 4 < far[s & 7]) far[s & 7] = s >> 4; }
    else if (p === (PAWN | BLACK)) { files[8 + (s & 7)]++; pawns++; if (s >> 4 > far[8 + (s & 7)]) far[8 + (s & 7)] = s >> 4; }
    else if (p === BISHOP) bishops++; else if (p === (BISHOP | BLACK)) blacks++;
  }
  if (bishops > 1) score += 30; if (blacks > 1) score -= 30;
  for (let s = 0; s < 120; s++) {
    if (s & 0x88) { s += 7; continue; }
    const p = B[s], f = s & 7, r = s >> 4;
    if (!p) continue;
    if (p === PAWN) {
      if (files[f] > 1) score -= 9;
      if (!(f && files[f - 1]) && !(f < 7 && files[f + 1])) score -= 11;
      if (r >= far[8 + f] && (!f || r >= far[7 + f]) && (f === 7 || r >= far[9 + f])) score += 8 + r * r * (28 - ph) / 20;
    } else if (p === (PAWN | BLACK)) {
      if (files[8 + f] > 1) score += 9;
      if (!(f && files[7 + f]) && !(f < 7 && files[9 + f])) score += 11;
      if (r <= far[f] && (!f || r <= far[f - 1]) && (f === 7 || r <= far[f + 1])) score -= 8 + (7 - r) * (7 - r) * (28 - ph) / 20;
    } else if (p === ROOK) { if (!files[f]) score += files[8 + f] ? 10 : 20; } else if (p === (ROOK | BLACK)) { if (!files[8 + f]) score -= files[f] ? 10 : 20; }
  }
  if (ph > 8) for (const c of [0, BLACK]) { // pawns in front of a castled king
    const k = kings[c >> 3], up = c ? -16 : 16;
    if ((c ? 7 - (k >> 4) : k >> 4) < 2 && (k & 7) !== 3 && (k & 7) !== 4) for (let d = -1; d < 2; d++) { const t = k + up + d; if (!(t & 0x88) && B[t] !== (PAWN | c) && ((t + up) & 0x88 || B[t + up] !== (PAWN | c))) score += c ? 12 : -12; }
  }
  if (ph <= 8 && Math.abs(score) > 280) { // drive the losing king to the edge and bring the own king near
    const win = score > 0 ? 0 : 1, k = kings[win], x = kings[1 - win];
    const near = 14 - Math.abs((k >> 4) - (x >> 4)) - Math.abs((k & 7) - (x & 7));
    score += (win ? -1 : 1) * (centre(x) * 12 + near * 5);
  }
  if (!pawns && Math.abs(score) < 400) score /= 4; // a minor piece ahead without pawns wins nothing
  score *= half > 40 ? (120 - half) / 80 : 1; // moves without progress are worth less and less
  return Math.round(side ? -score : score) + 8;
}

function look() { if (++nodes >= maxNodes || ((nodes & 511) === 0 && Date.now() >= endAt)) stopped = true; return stopped; }
/** The moves in the order they are likely to be good: the one from the table, captures of much by little, then what worked before. */
function ordered(moves, first) {
  const score = moves.map((m) => {
    if (m === first) return 1e9;
    const victim = m & EP ? PAWN : B[(m >> 7) & 127] & 7, by = B[m & 127];
    if (victim) return 1e8 + WORTH[victim] * 16 - WORTH[by & 7] + ((m >> 14) & 7) * 1000;
    if ((m >> 14) & 7) return ((m >> 14) & 7) === QUEEN ? 9e7 : -1;
    if (killers[depthNow] === m) return 8e7;
    return history[(by << 7) | ((m >> 7) & 127)];
  });
  const order = moves.map((_, i) => i).sort((a, b) => score[b] - score[a]);
  return order.map((i) => moves[i]);
}
function quiet(alpha, beta, ply) {
  if (look()) return 0;
  const inCheck = ply < 8 && checked();
  let best = -MATE + depthNow;
  if (!inCheck) { best = evaluate(); if (best >= beta || ply > 24) return best; if (best > alpha) alpha = best; }
  const still = best;
  for (const m of ordered(generate(!inCheck), 0)) {
    if (!inCheck && !((m >> 14) & 7) && still + WORTH[B[(m >> 7) & 127] & 7 || PAWN] + 160 < alpha) continue;
    if (!make(m)) continue;
    const v = -quiet(-beta, -alpha, ply + 1);
    unmake();
    if (stopped) return 0;
    if (v > best) { best = v; if (v > alpha) { alpha = v; if (v >= beta) break; } }
  }
  return best;
}
function repeated() { const k = keyNow(); for (let i = depthNow - 2; i >= 0 && i >= depthNow - half; i -= 2) if (path[i] === k) return true; return false; }
function search(depth, alpha, beta, canPass) {
  if (half >= 100 || repeated()) return 0;
  const inCheck = checked();
  if (inCheck) depth++;
  if (depth <= 0 || depthNow > 60) return quiet(alpha, beta, 0);
  if (look()) return 0;
  const key = keyNow(), slot = (key ^ (key >>> 16)) & (TT - 1), wide = beta - alpha > 1;
  let first = 0;
  if (ttKey[slot] === (key ^ h2)) {
    const info = ttInfo[slot], d = (info >> 2) & 63, kind = info & 3;
    first = ttMove[slot];
    let s = info >> 8;
    if (s > MATE - 500) s -= depthNow; else if (s < -MATE + 500) s += depthNow;
    if (!wide && d >= depth && (kind === 3 || (kind === 1 ? s >= beta : s <= alpha))) return s;
  }
  if (canPass && !inCheck && !wide && depth >= 3 && phase > 3 && evaluate() >= beta) { // even passing would be good enough
    const oldEp = ep; path[depthNow] = key; (undo[depthNow] || (undo[depthNow] = [0, 0, 0, 0, 0]))[4] = 0;
    ep = -1; side ^= BLACK; depthNow++;
    const v = -search(depth - 3, -beta, -beta + 1, false);
    depthNow--; side ^= BLACK; ep = oldEp;
    if (stopped) return 0;
    if (v >= beta && v < MATE - 500) return v;
  }
  let best = -MATE * 2, move = 0, tried = 0;
  const from = alpha;
  for (const m of ordered(generate(false), first)) {
    const calm = !B[(m >> 7) & 127] && !(m & EP) && !((m >> 14) & 7), slotH = (B[m & 127] << 7) | ((m >> 7) & 127);
    if (!make(m)) continue;
    let v;
    const less = calm && !inCheck && depth >= 3 && tried > 3 ? (tried > 12 ? 2 : 1) : 0;
    if (!tried) v = -search(depth - 1, -beta, -alpha, true);
    else {
      v = -search(depth - 1 - less, -alpha - 1, -alpha, true);
      if (v > alpha && (less || wide) && !stopped) v = -search(depth - 1, -beta, -alpha, true);
    }
    unmake(); tried++;
    if (stopped) return 0;
    if (v > best) { best = v; move = m; }
    if (v > alpha) alpha = v;
    if (alpha >= beta) { if (calm) { killers[depthNow] = m; history[slotH] += depth * depth; } break; }
  }
  if (!tried) return inCheck ? -MATE + depthNow : 0;
  const keep = best > MATE - 500 ? best + depthNow : best < -MATE + 500 ? best - depthNow : best;
  ttKey[slot] = key ^ h2; ttMove[slot] = move; ttInfo[slot] = (keep << 8) | (Math.min(63, depth) << 2) | (best >= beta ? 1 : best > from ? 3 : 2);
  return best;
}

const plain = (m) => ({ from: to64(m & 127), to: to64((m >> 7) & 127), promo: PROMO_LETTER[(m >> 14) & 7] || null });
/**
 * The moves of a position (as rules.js keeps it), best first: [{ from, to, promo, score }]. `limit` is { depth, nodes, ms }.
 * `seen(move)` says how often the position after a move has already been on the board: going back to it is worth a draw.
 * Only the first score is exact when `all` is false; with `all` every move gets its own full score (for a bot that takes a lesser move).
 */
function rank(pos, { depth = 4, nodes: most = 20000, ms = 40 } = {}, { seen = () => 0, all = false } = {}) {
  load(pos);
  history.fill(0); killers.fill(0); ttKey.fill(0); ttInfo.fill(0); ttMove.fill(0);
  nodes = 0; maxNodes = most; endAt = Date.now() + ms; stopped = false;
  let moves = [];
  for (const m of ordered(generate(false), 0)) if (make(m)) { unmake(); moves.push({ m, score: 0, back: seen(plain(m)) }); }
  let reached = 0;
  for (let d = 1; d <= depth && moves.length > (all ? 0 : 1); d++) {
    let alpha = -MATE * 2;
    const now = [];
    for (const x of moves) {
      make(x.m);
      let v;
      if (x.back) v = 0;
      else if (all || !now.length) v = -search(d - 1, -MATE * 2, all ? MATE * 2 : -alpha, true);
      else { v = -search(d - 1, -alpha - 1, -alpha, true); if (v > alpha && !stopped) v = -search(d - 1, -MATE * 2, -alpha, true); }
      unmake();
      if (stopped) break;
      now.push({ ...x, score: v });
      if (v > alpha) alpha = v;
    }
    if (stopped) { // an unfinished depth still counts when it found something better than the move that was best before
      const top = now.length > 1 && !all && now.reduce((a, b) => (b.score > a.score ? b : a));
      if (top && top !== now[0]) moves = [top, ...moves.filter((x) => x.m !== top.m)];
      break;
    }
    moves = now.map((x, i) => [x, i]).sort((a, b) => b[0].score - a[0].score || a[1] - b[1]).map(([x]) => x);
    reached = d;
    if (Math.abs(moves[0].score) > MATE - 100) break; // a mate has been found
  }
  return { moves: moves.map((x) => ({ ...plain(x.m), score: x.score })), depth: reached, nodes };
}
/** How many positions lie `depth` moves ahead (tests/chess-search.test.js compares it with rules.js). */
function perft(pos, depth) {
  load(pos);
  const go = (d) => { if (!d) return 1; let n = 0; for (const m of generate(false)) if (make(m)) { n += go(d - 1); unmake(); } return n; };
  return go(depth);
}
module.exports = { rank, perft, MATE };
