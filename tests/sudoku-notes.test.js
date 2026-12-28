'use strict';
// Sudoku: pencil notes and their tidying, hints that are true and explain themselves, and one grid filled together.
require('./helpers/env');
const assert = require('node:assert/strict');
const E = require('../games/sudoku/engine');
const H = require('../games/sudoku/hint');
const plugin = require('../games/sudoku');
const { replay } = require('../lib/ratingReplay');

let passed = 0;
function test(name, fn) { fn(); passed++; console.log('  ok  ' + name); }
function seeded(a) { return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const people = (n, bots = []) => Array.from({ length: n }, (_, i) => ({ id: 'p' + i, name: 'P' + i, bot: bots.includes(i) }));
const sq = (k) => ({ r: Math.floor(k / 9), c: k % 9 });
const opens = (g) => g.puzzle.map((v, k) => (v ? -1 : k)).filter((k) => k >= 0);
const make = (n, options = {}, seed = 5) => { const c = { t: 1000 }; return { c, g: E.createGame(people(n), { difficulty: 'easy', ...options }, seeded(seed), () => c.t) }; };
const must = (g, id, a) => { const r = E.applyAction(g, id, a); assert.ok(r.ok, `${JSON.stringify(a)}: ${r.error}`); };
const no = (g, id, a) => { const r = E.applyAction(g, id, a); assert.equal(r.ok, false); return r.error; };
const place = (g, k, wrong) => ({ type: 'place', ...sq(k), v: wrong ? (g.solution[k] % 9) + 1 : g.solution[k] });
const bits = (...vs) => vs.reduce((m, v) => m | (1 << v), 0);

test('notes are written, changed and erased, cost nothing, and are kept for the player', () => {
  const { g } = make(2);
  const k = opens(g)[0];
  must(g, 'p0', { type: 'notes', ...sq(k), vs: [1, 4, 9] });
  assert.equal(E.viewFor(g, 'p0').notes[k], bits(1, 4, 9));
  must(g, 'p0', { type: 'notes', ...sq(k), vs: [4] });
  assert.equal(E.viewFor(g, 'p0').notes[k], bits(4));
  assert.equal(E.viewFor(g, 'p0').canUndo, false, 'a note is not a move');
  must(g, 'p0', { type: 'erase', ...sq(k) });
  assert.equal(E.viewFor(g, 'p0').notes[k], 0);
  assert.equal(E.viewFor(g, 'p0').lives, 3);
});

test('bad notes are refused', () => {
  const { g } = make(1);
  const [a, b] = opens(g), clue = g.puzzle.findIndex(Boolean);
  for (const vs of [undefined, 'x', [0], [10], [1.5], Array(10).fill(1)]) no(g, 'p0', { type: 'notes', ...sq(a), vs });
  no(g, 'p0', { type: 'notes', ...sq(clue), vs: [1] });
  must(g, 'p0', place(g, a, true)); no(g, 'p0', { type: 'notes', ...sq(a), vs: [1] });
  must(g, 'p0', place(g, b)); no(g, 'p0', { type: 'notes', ...sq(b), vs: [1] });
});

test('nobody else is told of a player\'s notes or hints, not even by a count', () => {
  const { g } = make(3);
  const before = ['p1', 'watcher'].map((id) => JSON.stringify(E.viewFor(g, id)));
  must(g, 'p0', { type: 'notes', ...sq(opens(g)[0]), vs: [1, 2] });
  must(g, 'p0', { type: 'hint' });
  assert.deepEqual(['p1', 'watcher'].map((id) => JSON.stringify(E.viewFor(g, id))), before);
  assert.equal(E.viewFor(g, 'watcher').notes, null);
});

test('a right number leaves the notes of its row, column and box, a wrong one does not, and undo brings them back', () => {
  const { g } = make(2);
  const k = opens(g).find((x) => H.PEERS[x].filter((p) => !g.puzzle[p]).length > 3), v = g.solution[k];
  const near = H.PEERS[k].filter((p) => !g.puzzle[p]), far = opens(g).find((x) => x !== k && !H.PEERS[k].includes(x));
  for (const x of [...near, far, k]) must(g, 'p0', { type: 'notes', ...sq(x), vs: [v, (v % 9) + 1] });
  must(g, 'p1', { type: 'notes', ...sq(near[0]), vs: [v] });
  must(g, 'p0', place(g, k, true));
  assert.ok(E.viewFor(g, 'p0').notes[near[0]] & (1 << v), 'a wrong number tidies nothing');
  must(g, 'p0', place(g, k));
  const notes = E.viewFor(g, 'p0').notes;
  for (const x of near) assert.equal(notes[x], bits((v % 9) + 1));
  assert.equal(notes[k], 0);
  assert.ok(notes[far] & (1 << v), 'squares elsewhere keep it');
  assert.equal(E.viewFor(g, 'p1').notes[near[0]], bits(v), 'in a race only your own notes are tidied');
  must(g, 'p0', { type: 'undo' });
  assert.ok(near.every((x) => E.viewFor(g, 'p0').notes[x] & (1 << v)));
});

test('every hint is true: the number is right and the reason given holds, from the first square to the last, at every difficulty', () => {
  const seen = new Set();
  for (const difficulty of ['easy', 'medium', 'hard']) for (let seed = 1; seed < 7; seed++) {
    const { g } = make(1, { difficulty }, seed);
    const grid = g.puzzle.slice();
    for (;;) {
      const h = H.findHint(grid, g.solution);
      if (!h) break;
      assert.equal(h.v, g.solution[h.k]); assert.equal(grid[h.k], 0);
      seen.add(h.why);
      const left = H.fits(grid, h.k);
      if (h.why === 'only-number') assert.deepEqual(left, [h.v]);
      else if (h.why === 'try') { assert.deepEqual(h.left, left); assert.ok(left.length > 1); }
      else { const u = H.UNITS.find((x) => x.type === h.unit && x.cells.includes(h.k)); assert.deepEqual(u.cells.filter((k) => !grid[k] && H.fits(grid, k).includes(h.v)), [h.k]); }
      grid[h.k] = h.v;
    }
    assert.ok(grid.every(Boolean));
  }
  assert.ok(seen.has('only-place') && seen.has('try'));
});

test('three hints a game, one open at a time, each 30 seconds on the clock; none when the table has them off', () => {
  const { g, c } = make(1);
  for (let n = 0; n < 3; n++) {
    must(g, 'p0', { type: 'hint' });
    const h = E.viewFor(g, 'p0').hint;
    assert.match(no(g, 'p0', { type: 'hint' }), /still open/);
    must(g, 'p0', place(g, h.k));
    assert.equal(E.viewFor(g, 'p0').hint, null, 'it goes when the square is filled');
  }
  assert.match(no(g, 'p0', { type: 'hint' }), /No hints left/);
  c.t += 100000;
  assert.equal(E.viewFor(g, 'p0').seconds, 190);
  for (const k of opens(g)) if (!g.boards[0][k]) must(g, 'p0', place(g, k));
  assert.equal(g.event.seconds, 190);
  const off = make(1, { hints: false }).g;
  assert.equal(E.viewFor(off, 'p0').hints, 0);
  assert.match(no(off, 'p0', { type: 'hint' }), /off/);
});

test('a hint is about the chosen square when that one can be worked out', () => {
  const { g } = make(1);
  const { out } = H.steps(g.puzzle);
  const want = out[out.length - 1].k;
  must(g, 'p0', { type: 'hint', ...sq(want) });
  assert.equal(E.viewFor(g, 'p0').hint.k, want);
});

test('together: one grid for all, own lives, undo of your own last number, and everybody wins', () => {
  const { g, c } = make(3, { mode: 'together' });
  const [a, b, d] = opens(g);
  must(g, 'p0', place(g, a)); must(g, 'p1', place(g, b, true));
  const v = E.viewFor(g, 'p2');
  assert.equal(v.board[a], g.solution[a]); assert.deepEqual(v.wrong, [b]); assert.equal(v.by[a], 0); assert.equal(v.by[b], 1);
  assert.deepEqual(v.players.map((p) => [p.right, p.lives]), [[1, 3], [0, 2], [0, 3]]);
  assert.equal(E.viewFor(g, 'watcher').board[a], g.solution[a], 'watchers see the shared grid');
  assert.equal(E.viewFor(g, 'watcher').solution, null);
  must(g, 'p2', place(g, b)); // somebody else puts it right
  assert.equal(E.viewFor(g, 'p1').canUndo, false);
  assert.match(no(g, 'p1', { type: 'undo' }), /changed that square/);
  assert.equal(g.boards[0][b], g.solution[b]);
  must(g, 'p2', { type: 'undo' });
  assert.equal(g.boards[0][b], (g.solution[b] % 9) + 1);
  must(g, 'p1', { type: 'notes', ...sq(d), vs: [g.solution[d]] });
  must(g, 'p0', place(g, d));
  assert.equal(E.viewFor(g, 'p1').notes[d], 0, 'a shared number tidies everybody\'s notes');
  c.t += 60000;
  for (const k of opens(g)) if (g.boards[0][k] !== g.solution[k]) must(g, k % 2 ? 'p0' : 'p1', place(g, k));
  assert.equal(g.phase, 'gameOver');
  assert.deepEqual(E.results(g), Array(3).fill({ score: 60, winner: true }));
  assert.equal(E.viewFor(g, 'p0').players.reduce((n, p) => n + p.right, 0), opens(g).length);
});

test('together: a player out of lives watches, and when all are out everybody has lost', () => {
  const { g } = make(2, { mode: 'together' });
  const free = opens(g);
  for (const k of free.slice(0, 3)) must(g, 'p0', place(g, k, true));
  assert.deepEqual(E.awaiting(g), ['p1']);
  assert.equal(g.phase, 'playing');
  for (const k of free.slice(3, 6)) must(g, 'p1', place(g, k, true));
  assert.equal(g.phase, 'gameOver');
  assert.ok(E.results(g).every((r) => !r.winner));
});

test('together: bots help, legally, and finish the grid', () => {
  for (let seed = 1; seed < 9; seed++) {
    const c = { t: 0 }, g = E.createGame(people(4, [1, 2, 3]), { mode: 'together', difficulty: 'hard' }, seeded(seed), () => c.t);
    let n = 0;
    while (g.phase === 'playing' && n++ < 300) { const id = E.awaiting(g).filter((x) => x !== 'p0').sort((a, b) => E.botDelayMs(g, a) - E.botDelayMs(g, b))[0]; if (!id) break; c.t += E.botDelayMs(g, id); must(g, id, E.botAction(g, id)); }
    assert.ok(g.phase === 'gameOver' || g.out.slice(1).every(Boolean));
  }
});

test('alone, Together is an ordinary grid; and a table made without the new options is a race', () => {
  assert.equal(make(1, { mode: 'together' }).g.by, null);
  const g = E.createGame(people(2), {}, seeded(1));
  assert.equal(g.options.mode, 'race');
  assert.notEqual(g.boards[0], g.boards[1]);
});

test('a grid filled together changes no rating and is nobody\'s fastest time; a race still counts', () => {
  const part = (playerId, isWinner) => ({ playerId, isBot: false, leftEarly: false, forfeit: false, isWinner, isDraw: false, place: null, score: 60 });
  const rated = (mode, second) => replay([{ id: 'm', gameId: 'sudoku', matchKey: 'k', completed: true, finishedAt: '2026-11-01T09:00:00Z', options: { difficulty: 'easy', mode }, participants: [part('a', true), part('b', second)] }]).results[0].rated;
  assert.equal(rated('together', true), false);
  assert.equal(rated('race', false), true);
  assert.equal(plugin.stats.bestOf({ isWinner: true, score: 60, options: { mode: 'together' } }), null);
  assert.equal(plugin.stats.bestOf({ isWinner: true, score: 60, options: { mode: 'race' } }), -60);
});

console.log(`\n${passed} sudoku notes, hints and together tests passed`);
