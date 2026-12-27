'use strict';
// The weekly table challenge's rules (lib/tableChallenge.js): the week, the goal of a week, and how progress is counted.
const assert = require('node:assert/strict');
const { GOALS, weekOf, weekEnds, goalOf, progressOf } = require('../lib/tableChallenge');

let passed = 0;
function test(name, fn) { fn(); passed++; console.log('  ok  ' + name); }

test('a week starts on Monday, 00:00 UTC, and ends when the next one starts', () => {
  assert.equal(weekOf(Date.parse('2026-12-21T00:00:00Z')), '2026-12-21');
  assert.equal(weekOf(Date.parse('2026-12-27T23:59:59Z')), '2026-12-21');
  assert.equal(weekOf(Date.parse('2026-12-28T00:00:00Z')), '2026-12-28');
  assert.equal(weekOf(Date.parse('2027-01-01T12:00:00Z')), '2026-12-28');
  assert.equal(weekEnds('2026-12-28'), '2027-01-04T00:00:00.000Z');
});
test('the goals take turns, one after the other', () => {
  const seen = Array.from({ length: GOALS.length * 2 }, (_, i) => goalOf(weekOf(Date.parse('2026-12-21T00:00:00Z') + i * 7 * 86400000)).id);
  assert.equal(new Set(seen.slice(0, GOALS.length)).size, GOALS.length);
  assert.deepEqual(seen.slice(GOALS.length), seen.slice(0, GOALS.length));
});
test('each goal counts its own thing, and never more than the target', () => {
  const rows = [{ game_id: 'ludo', day: '2026-12-21', games: 4 }, { game_id: 'ludo', day: '2026-12-22', games: 3 }, { game_id: 'chess', day: '2026-12-22', games: 1 }];
  const by = (metric) => progressOf({ metric, target: 100 }, rows);
  assert.deepEqual([by('games'), by('kinds'), by('days')], [8, 2, 2]);
  assert.equal(progressOf({ metric: 'games', target: 5 }, rows), 5);
  assert.equal(progressOf(GOALS[0], []), 0);
});
console.log(`\n${passed} table challenge tests passed`);
