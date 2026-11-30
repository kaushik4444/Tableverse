'use strict';
// The daily play goal: counts, the goal size, and that without a database nothing is counted.
const assert = require('node:assert/strict');
const { DAILY_GOAL, WINDOW_HOURS, goalState } = require('../lib/dailyGoal');
const matches = require('../db/matches');

let passed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n' + e.stack); process.exitCode = 1; }
}

(async () => {
  console.log('daily goal');
  await test('the goal is 3 games in 24 hours', () => {
    assert.equal(DAILY_GOAL, 3);
    assert.equal(WINDOW_HOURS, 24);
  });
  await test('the goal is done at 3 or more, not before', () => {
    assert.equal(goalState(2).done, false);
    assert.equal(goalState(3).done, true);
    assert.equal(goalState(9).done, true);
    assert.equal(goalState(3).games, 3);
  });
  await test('bad counts count as nothing', () => {
    assert.equal(goalState(-4).games, 0);
    assert.equal(goalState(2.5).games, 0);
    assert.equal(goalState(undefined).games, 0);
    assert.equal(goalState(NaN).done, false);
  });
  await test('without a database nothing is counted (no matches are stored)', async () => {
    assert.equal(await matches.gamesFinishedSince('00000000-0000-4000-8000-000000000000', 24), 0);
    assert.equal(await matches.gamesFinishedSince('not-a-uuid', 24), 0);
  });
  console.log(`\n${passed} daily-goal tests passed`);
})();
