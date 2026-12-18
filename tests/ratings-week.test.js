'use strict';
const assert = require('assert');
const { rankWeek, MIN_WEEK_GAMES } = require('../lib/ratingBoard');

const rows = [
  { username: 'a', displayName: 'Ann', gain: 41.4, games: 5 },
  { username: 'b', displayName: 'Bo', gain: 41.6, games: 3 },
  { username: 'c', displayName: 'Cy', gain: 90, games: MIN_WEEK_GAMES - 1 }, // too few games this week
  { username: 'd', displayName: '', gain: -12, games: 4 },
  { username: 'e', displayName: 'Eve', gain: 41.4, games: 7 },
  { username: 'f', displayName: 'Fay', gain: 'x', games: 9 },
];
const out = rankWeek(rows);
assert.deepStrictEqual(out.map((r) => r.username), ['b', 'e', 'a', 'd'], 'gain first (unrounded), then more games, and under 3 games is left out');
assert.strictEqual(out[0].gain, 42, 'rounded only after ordering');
assert.strictEqual(out[3].displayName, 'd', 'falls back to the username');
assert.strictEqual(rankWeek(rows, { limit: 2 }).length, 2);
console.log('ratings-week: ok');
