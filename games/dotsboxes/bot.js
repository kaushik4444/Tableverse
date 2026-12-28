'use strict';
/**
 * The Dots and Boxes bot for two players at its best (Sharp). Public information only: the lines that are drawn.
 *
 * Once every free line would hand over a box, the board is made of chains and loops of boxes. Whoever must open the first long one usually
 * loses, because the other player takes all of it but two boxes (four of a loop), gives those away with one line, the "double-cross", and so
 * never has to open one. The bot knows what such a board is worth, plays the quiet lines before it so that the other player runs out of them
 * first, and with few lines left it works the rest out exactly.
 */
const EXACT_LINES = 16; // up to this many free lines the rest of the game is solved
const THINK_MS = 35;    // and otherwise it tries games out for this long

/** The lines of every box, worked out once for each board. */
const cache = new Map();
function linesOf(g) {
  let out = cache.get(g.n);
  if (!out) { out = Array.from({ length: g.n * g.n }, () => []); g.lines.forEach((l, i) => l.boxes.forEach((b) => out[b].push(i))); cache.set(g.n, out); }
  return out;
}

/** What a board of only chains and loops is worth to the player who must move: boxes won less boxes lost. */
function chainsValue(chains, loops) {
  chains.sort((a, b) => a - b); loops.sort((a, b) => a - b);
  const memo = new Map();
  const value = (i, k) => { // the i shortest chains and the k shortest loops are gone (opening a longer one first is never better)
    if (i === chains.length && k === loops.length) return 0;
    const key = i * 1000 + k;
    if (memo.has(key)) return memo.get(key);
    let best = -Infinity;
    if (i < chains.length) { const c = chains[i], rest = value(i + 1, k); best = -(c > 2 ? Math.max(c + rest, c - 4 - rest) : c + rest); }
    if (k < loops.length) { const c = loops[k], rest = value(i, k + 1); best = Math.max(best, -Math.max(c + rest, c - 8 - rest)); }
    memo.set(key, best);
    return best;
  };
  return value(0, 0) + 0; // never -0
}

/** The chains and loops among the boxes that miss two lines: runs of boxes joined by free lines. */
function structure(g, drawn, sides) {
  const own = linesOf(g), seen = new Uint8Array(sides.length), chains = [], loops = [];
  for (let start = 0; start < sides.length; start++) {
    if (seen[start] || sides[start] !== 2) continue;
    let size = 0, ends = 0;
    const todo = [start]; seen[start] = 1;
    while (todo.length) {
      const b = todo.pop(); size++;
      for (const l of own[b]) {
        if (drawn[l]) continue;
        const next = g.lines[l].boxes.find((x) => x !== b);
        if (next === undefined || sides[next] !== 2) ends++; else if (!seen[next]) { seen[next] = 1; todo.push(next); }
      }
    }
    (ends ? chains : loops).push(size);
  }
  return chainsValue(chains, loops);
}

/** The exact worth of every free line, by going through all ways the rest can be played. */
function solve(g, open) {
  const bit = new Map(open.map((l, k) => [l, 1 << k])), own = linesOf(g);
  const need = own.map((ls) => ls.reduce((m, l) => m | (bit.get(l) || 0), 0)); // the free lines of each box
  const touches = open.map((l) => g.lines[l].boxes.map((b) => need[b]));
  const memo = new Int8Array(1 << open.length).fill(-128); memo[0] = 0;
  const after = (left, k) => { // the worth of drawing line k when `left` are free
    const rest = left & ~(1 << k);
    let won = 0;
    for (const m of touches[k]) if (!(m & rest)) won++;
    return won ? won + value(rest) : -value(rest);
  };
  const value = (left) => {
    if (memo[left] !== -128) return memo[left];
    let best = -127;
    for (let k = 0; k < open.length; k++) if (left & (1 << k)) best = Math.max(best, after(left, k));
    memo[left] = best;
    return best;
  };
  const all = (1 << open.length) - 1;
  return open.map((line, k) => ({ line, value: after(all, k) }));
}

/** What the board is worth to the player to move when there is nothing to take: quiet lines are drawn at random, then the chains count. */
function tryOut(g, drawn, sides, rng) {
  const d = drawn.slice(), s = sides.slice();
  const quiet = [];
  for (let i = 0; i < d.length; i++) if (!d[i]) quiet.push(i);
  let turn = 1;
  while (quiet.length) {
    const at = Math.floor(rng() * quiet.length), l = quiet[at];
    quiet[at] = quiet[quiet.length - 1]; quiet.pop();
    if (g.lines[l].boxes.some((b) => s[b] >= 2)) continue; // a line that hands a box over stays so
    d[l] = true; for (const b of g.lines[l].boxes) s[b]++;
    turn = -turn;
  }
  return turn * structure(g, d, s);
}
function worth(g, drawn, sides, rng, times = 24) { let sum = 0; for (let k = 0; k < times; k++) sum += tryOut(g, drawn, sides, rng); return sum / times; }

/** The run of boxes that can be taken one after another from box b: its boxes, and the free line after each (the last may lead nowhere). */
function runFrom(g, drawn, sides, b) {
  const own = linesOf(g), boxes = [], lines = [], seen = new Set();
  let at = b, from = -1;
  while (at !== undefined && !seen.has(at)) {
    seen.add(at); boxes.push(at);
    const line = own[at].find((l) => !drawn[l] && l !== from);
    if (line === undefined) return { boxes, lines, closed: true }; // the far end is open for taking too
    lines.push(line); from = line;
    const next = g.lines[line].boxes.find((x) => x !== at);
    at = next !== undefined && sides[next] >= 2 ? next : undefined;
  }
  return { boxes, lines, closed: false };
}

/** The line for the player to move. */
function bestLine(g, rng) {
  const open = [];
  for (let i = 0; i < g.lines.length; i++) if (!g.drawn[i]) open.push(i);
  if (open.length <= EXACT_LINES) {
    const all = solve(g, open), top = Math.max(...all.map((x) => x.value)), same = all.filter((x) => x.value === top);
    return same[Math.floor(rng() * same.length)].line;
  }

  // boxes to take: all of them, or all but the last two (four), when the other player then has to open the next chain
  const runs = [], used = new Set();
  g.sides.forEach((n, b) => { if (n === 3 && !used.has(b)) { const run = runFrom(g, g.drawn, g.sides, b); run.boxes.forEach((x) => used.add(x)); runs.push(run); } });
  if (runs.length) {
    const keep = runs.find((r) => !r.closed && r.boxes.length >= 2) || runs.find((r) => r.closed && r.boxes.length >= 4);
    const other = runs.find((r) => r !== keep);
    if (other) return other.lines[0];
    const left = keep.closed ? 4 : 2;
    if (keep.boxes.length !== left) return keep.lines[0];
    const drawn = g.drawn.slice(), sides = g.sides.slice();
    for (const l of keep.lines) { drawn[l] = true; for (const b of g.lines[l].boxes) sides[b]++; }
    // taking the last ones means moving again in what is left; giving them away leaves that to the other player
    return worth(g, drawn, sides, rng) < -left ? keep.lines[1] : keep.lines[0];
  }

  const quiet = open.filter((l) => g.lines[l].boxes.every((b) => g.sides[b] < 2));
  if (quiet.length) { // the quiet line after which the other player stands worst, tried out in turns as long as there is time
    for (let i = quiet.length - 1; i > 0; i--) { const k = Math.floor(rng() * (i + 1)); [quiet[i], quiet[k]] = [quiet[k], quiet[i]]; }
    let list = quiet.slice(0, 48).map((line) => { const drawn = g.drawn.slice(), sides = g.sides.slice(); drawn[line] = true; for (const b of g.lines[line].boxes) sides[b]++; return { line, drawn, sides, sum: 0, n: 0 }; });
    const until = Date.now() + THINK_MS;
    for (let round = 0; round < 400 && list.length > 1; round++) {
      for (const x of list) { x.sum -= tryOut(g, x.drawn, x.sides, rng); x.n++; }
      if (round % 8 === 7) { list.sort((a, b) => b.sum / b.n - a.sum / a.n); if (list.length > 4) list = list.slice(0, Math.ceil(list.length * 0.7)); if (Date.now() > until) break; }
    }
    return list.reduce((a, b) => (b.sum / b.n > a.sum / a.n ? b : a)).line;
  }

  // every line hands something over: the smallest chain, and two boxes by the line between them, so that they cannot be given back
  let best = null;
  for (const l of open) {
    const drawn = g.drawn.slice(), sides = g.sides.slice();
    drawn[l] = true; for (const b of g.lines[l].boxes) sides[b]++;
    const taken = new Set(); let doubles = false;
    for (const b of g.lines[l].boxes) if (sides[b] === 3 && !taken.has(b)) { const run = runFrom(g, drawn, sides, b); run.boxes.forEach((x) => taken.add(x)); if (run.closed ? run.boxes.length >= 4 : run.boxes.length >= 2) doubles = true; for (const k of run.lines) { drawn[k] = true; for (const x of g.lines[k].boxes) sides[x]++; } }
    const rest = structure(g, drawn, sides), loop = taken.size >= 4 && g.lines[l].boxes.length === 2 && [...taken].every((b) => sides[b] === 4) && g.lines[l].boxes.every((b) => taken.has(b)) && !doublesEnd(g, l, taken);
    const cost = doubles ? Math.max(taken.size + rest, taken.size - (loop ? 8 : 4) - rest) : taken.size + rest;
    if (!best || cost < best.cost) best = { l, cost };
  }
  return best.l;
}
/** Does the run of boxes end somewhere other than in itself? Then it is a chain, not a loop. */
function doublesEnd(g, line, taken) { return [...taken].some((b) => linesOf(g)[b].some((l) => !g.drawn[l] && !g.lines[l].boxes.every((x) => taken.has(x)) || (!g.drawn[l] && g.lines[l].boxes.length === 1))); }

module.exports = { bestLine, solve, chainsValue, EXACT_LINES };
