'use strict';
// The knockout of a cup, for every size and every way the matches can go.
const assert = require('node:assert/strict');
const cup = require('../lib/cup');
const ids = (n) => Array.from({ length: n }, (_, i) => 'p' + i);
for (const n of [3, 9]) assert.throws(() => cup.draw(ids(n)));
assert.throws(() => cup.draw(['a', 'a', 'b', 'c']));
for (let n = 4; n <= 8; n++) for (let seed = 0; seed < 40; seed++) {
  const m = cup.draw(ids(n)); let played = 0, bit = seed;
  assert.deepEqual(m.filter((x) => x.round === 1).flatMap((x) => [x.a, x.b]).filter(Boolean).sort(), ids(n), 'everybody is in the first round once');
  assert.ok(m.every((x) => x.round !== 1 || x.a || x.b), 'no empty match');
  while (!cup.champion(m)) {
    const id = ids(n).find((p) => cup.matchOf(m, p)); assert.ok(id, 'somebody can always play');
    const x = cup.matchOf(m, id), winner = bit & 1 ? x.a : x.b, loser = winner === x.a ? x.b : x.a; bit = (bit * 5 + 3) % 64;
    assert.equal(cup.settle(m, x, 'stranger').length, 0);
    assert.ok(cup.settle(m, x, winner).length); assert.equal(cup.settle(m, x, loser).length, 0, 'decided once');
    assert.equal(cup.matchOf(m, loser), null, 'the loser is out'); played += 1;
  }
  assert.equal(played, n - 1, 'a knockout of n players has n - 1 matches');
}
assert.deepEqual([1, 2, 3].map((r) => cup.roundName(r, 3)), ['First round', 'Semi-final', 'Final']);
console.log('cup: all passed');
