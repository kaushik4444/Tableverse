'use strict';
/**
 * A hint for a Sudoku grid: one square that can be filled now, its number, and why (pure).
 * The easiest reason is looked for first, so the hint teaches a step the player could have found:
 *   'only-number': every other number is already in the square's row, column or box;
 *   'only-place':  the number can go nowhere else in a box, row or column (`unit` says which);
 *   'try':         neither: `left` are the numbers that still fit there, and only one of them works out.
 */
const UNITS = [];
for (let n = 0; n < 9; n++) UNITS.push({ type: 'box', cells: Array.from({ length: 9 }, (_, j) => (Math.floor(n / 3) * 3 + Math.floor(j / 3)) * 9 + (n % 3) * 3 + (j % 3)) });
for (let n = 0; n < 9; n++) UNITS.push({ type: 'row', cells: Array.from({ length: 9 }, (_, j) => n * 9 + j) });
for (let n = 0; n < 9; n++) UNITS.push({ type: 'column', cells: Array.from({ length: 9 }, (_, j) => j * 9 + n) });
/** The twenty squares that share a row, a column or a box with each square. */
const PEERS = Array.from({ length: 81 }, (_, k) => [...new Set(UNITS.filter((u) => u.cells.includes(k)).flatMap((u) => u.cells))].filter((x) => x !== k));

const fits = (grid, k) => [1, 2, 3, 4, 5, 6, 7, 8, 9].filter((v) => !PEERS[k].some((x) => grid[x] === v));

/** Squares that can be filled by looking, each with its reason. `grid` holds only right numbers (0 for the rest). */
function steps(grid) {
  const open = [];
  for (let k = 0; k < 81; k++) if (!grid[k]) open.push(k);
  const left = new Map(open.map((k) => [k, fits(grid, k)]));
  const out = [];
  for (const k of open) if (left.get(k).length === 1) out.push({ k, v: left.get(k)[0], why: 'only-number' });
  for (const u of UNITS) for (let v = 1; v <= 9; v++) {
    if (u.cells.some((k) => grid[k] === v)) continue;
    const at = u.cells.filter((k) => !grid[k] && left.get(k).includes(v));
    if (at.length === 1) out.push({ k: at[0], v, why: 'only-place', unit: u.type });
  }
  return { open, left, out };
}

/** The hint for this grid: about the square `want` if that one can be filled now, otherwise the first easy one. Null for a full grid. */
function findHint(grid, solution, want = -1) {
  const { open, left, out } = steps(grid);
  if (!open.length) return null;
  const easy = out.find((h) => h.k === want) || out.find((h) => h.why === 'only-place' && h.unit === 'box') || out[0];
  if (easy) return easy;
  const k = open.slice().sort((a, b) => left.get(a).length - left.get(b).length)[0];
  return { k, v: solution[k], why: 'try', left: left.get(k) };
}

module.exports = { PEERS, UNITS, fits, steps, findHint };
