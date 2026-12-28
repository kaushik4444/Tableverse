'use strict';
// Bingo: every winning pattern, two cards each, the list of called numbers, and what others may see of all that.
require('./helpers/env');
const assert = require('node:assert/strict');
const E = require('../games/bingo/engine');
const plugin = require('../games/bingo');

let passed = 0;
function test(name, fn) { fn(); passed++; console.log('  ok  ' + name); }
function seeded(a) { return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const people = (n, bots = false) => Array.from({ length: n }, (_, i) => ({ id: 'p' + i, name: 'P' + i, bot: bots }));
const make = (n, options, seed = 3) => E.createGame(people(n), options, seeded(seed));
/** Marks these squares on one of a player's cards, as if their numbers had been called. */
const mark = (g, i, squares, cells = g.cards[i]) => { for (const k of squares) if (cells[k]) { g.called.push(cells[k]); g.marks[i].add(cells[k]); } };
const claim = (g) => E.applyAction(g, 'p0', { type: 'claim' });

test('each pattern is a Bingo when its squares are marked, and not with one of them missing', () => {
  const samples = { line: [5, 6, 7, 8, 9], corners: [0, 4, 20, 24], two: [0, 1, 2, 3, 4, 5, 10, 15, 20], cross: [0, 4, 6, 8, 16, 18, 20, 24], frame: [0, 1, 2, 3, 4, 5, 9, 10, 14, 15, 19, 20, 21, 22, 23, 24], full: Array.from({ length: 25 }, (_, k) => k) };
  assert.deepEqual(Object.keys(samples).sort(), plugin.options.find((o) => o.key === 'pattern').choices.map((c) => c.value).sort(), 'every pattern on offer is checked');
  for (const [pattern, squares] of Object.entries(samples)) {
    const g = make(2, { pattern });
    mark(g, 0, squares.slice(1));
    assert.equal(claim(g).ok, false, `${pattern} with one missing`);
    assert.equal(E.viewFor(g, 'p1').players[0].away, 1);
    assert.ok(E.viewFor(g, 'p1').players[0].near.includes(squares[0]), pattern);
    mark(g, 0, [squares[0]]);
    assert.equal(E.viewFor(g, 'p0').canClaim, true);
    assert.equal(claim(g).ok, true, pattern);
  }
});

test('two lines: one line is not enough, and squares they share count for both', () => {
  const g = make(2, { pattern: 'two' });
  mark(g, 0, [0, 1, 2, 3, 4]);
  assert.equal(claim(g).ok, false);
  assert.equal(E.viewFor(g, 'p0').players[0].away, 3, 'a diagonal needs three more: the corner is shared and the middle is free');
});

test('two cards: all different, a number is marked on both, and either can win; not half on one and half on the other', () => {
  const g = make(8, { cards: '2' });
  assert.equal(new Set([...g.cards, ...g.second].map(String)).size, 16);
  const v = E.viewFor(g, 'p0');
  assert.equal(v.cards.length, 2);
  assert.deepEqual(v.cards[0].cells, v.card);
  const both = make(2, { cards: '2' });
  const n = both.cards[0][0];
  both.second[0][0] = n; both.called.push(n);
  assert.equal(E.applyAction(both, 'p0', { type: 'mark', n }).ok, true);
  assert.deepEqual(E.viewFor(both, 'p0').cards.map((c) => c.cells[0].marked), [true, true]);
  mark(g, 0, [0, 1, 2]); mark(g, 0, [3, 4], g.second[0]);
  assert.equal(claim(g).ok, false);
  mark(g, 0, [0, 1, 2], g.second[0]);
  assert.equal(claim(g).ok, true);
  assert.deepEqual(E.viewFor(g, 'p1').won[0].cells.map((c) => c.n), g.second[0], 'the card that won is shown to all at the end');
});

test('the numbers called so far are sent only to a table that lists them', () => {
  for (const board of [false, true]) {
    const g = make(2, { board });
    for (let k = 0; k < 10; k++) E.applyAction(g, null, { type: 'call' });
    for (const id of ['p0', 'watcher']) assert.deepEqual(E.viewFor(g, id).calledAll, board ? g.called : null);
    assert.equal(E.viewFor(g, 'p0').called.length, 3);
  }
});

test('nobody is sent another player\'s numbers while the game runs, with two cards either', () => {
  const g = make(3, { cards: '2', board: true });
  const at = (id) => JSON.stringify(E.viewFor(g, id));
  for (const cells of [g.cards[1], g.second[1]]) { const list = JSON.stringify(cells.map((n) => n)); assert.ok(!at('p0').includes(list)); }
  assert.deepEqual(E.viewFor(g, 'watcher').cards, []);
  assert.deepEqual(E.viewFor(g, 'p0').won, []);
  for (const p of E.viewFor(g, 'p0').players) assert.deepEqual(Object.keys(p).sort(), ['away', 'bot', 'full', 'id', 'marked', 'name', 'near', 'squares']);
});

test('bots play every pattern, with one card and with two, to a proper Bingo', () => {
  for (const pattern of Object.keys(E.PATTERNS)) for (const cards of ['1', '2']) {
    const g = E.createGame(people(4, true), { pattern, cards }, seeded(9));
    let n = 0;
    while (g.phase === 'playing' && n++ < 80) E.applyAction(g, null, { type: 'call' });
    assert.equal(g.phase, 'gameOver');
    assert.ok(g.winners.length && g.winners.every((i) => E.hasBingo(g, i)), pattern);
  }
});

test('a table made without the new options, or with unknown ones, plays the classic game', () => {
  assert.deepEqual(make(2, {}).options, { pattern: 'line', cards: '1', speed: 'normal', autoMark: false, board: false });
  assert.deepEqual(make(2, { pattern: 'toString', cards: '9' }).options.pattern, 'line');
});

test('the best result compares one card and the classic patterns only', () => {
  const best = (options) => plugin.stats.bestOf({ isWinner: true, score: 20, options });
  assert.equal(best(undefined), -20); assert.equal(best({ pattern: 'line', cards: '1' }), -20); assert.equal(best({ pattern: 'full' }), -20);
  assert.equal(best({ pattern: 'corners' }), null); assert.equal(best({ pattern: 'line', cards: '2' }), null);
});

console.log(`\n${passed} bingo pattern tests passed`);
