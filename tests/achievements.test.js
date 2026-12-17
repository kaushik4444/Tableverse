'use strict';
const assert = require('assert');
const { achievementsFor, DEFS } = require('../lib/achievements');
const by = (list, id) => list.find((a) => a.id === id);

const none = achievementsFor({});
assert.strictEqual(none.length, DEFS.length);
assert.ok(none.every((a) => a.earned === false || a.id === 'level-1'), 'a new player has nothing yet');
assert.strictEqual(achievementsFor(null).filter((a) => a.earned).length, 0, 'no stats is not an error');

const rich = achievementsFor({ played: 60, wins: 12, streak: { best: 4 }, perGame: [{ played: 20 }, { played: 15 }, { played: 9 }, { played: 8 }, { played: 5 }, { played: 3 }, { played: 0 }], progress: { account: { level: 6 } } });
const earned = rich.filter((a) => a.earned).map((a) => a.id).sort();
assert.deepStrictEqual(earned, ['first-game', 'first-win', 'games-10', 'games-50', 'games-kinds-5', 'level-5', 'streak-3', 'wins-10'].sort());
assert.deepStrictEqual([by(rich, 'games-200').have, by(rich, 'games-200').need], [60, 200], 'progress toward the next one');
assert.strictEqual(by(rich, 'games-10').have, 10, 'progress is capped at the target');
assert.strictEqual(by(rich, 'games-kinds-5').earned, true, 'a game with no plays is not a kind');
assert.strictEqual(by(rich, 'streak-5').earned, false);
// hostile or odd numbers never earn anything
const odd = achievementsFor({ played: -5, wins: 'many', streak: { best: NaN }, perGame: 'x', progress: { account: { level: '9' } } });
assert.strictEqual(odd.filter((a) => a.earned && a.id !== 'level-5').length, 0);
assert.strictEqual(new Set(DEFS.map((d) => d.id)).size, DEFS.length);
console.log('achievements: ok');
