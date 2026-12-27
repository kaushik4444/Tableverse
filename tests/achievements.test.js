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

// the newer badges: wins per shelf, different games won, and the tallies the server keeps (db/tallies.js)
const more = achievementsFor({ perGame: [{ gameId: 'poker', played: 9, wins: 7 }, { gameId: 'gofish', played: 4, wins: 3 }, { gameId: 'chess', played: 9, wins: 9 }, { gameId: 'bingo', played: 1, wins: 0 }], tallies: { hosted: 1, withFriends: 24, goalBest: 7 } });
assert.deepStrictEqual(more.filter((a) => a.earned).map((a) => a.id).sort(), ['cards-10', 'goal-3', 'goal-7', 'host-1', 'friends-1'].sort());
assert.deepStrictEqual([by(more, 'boards-10').have, by(more, 'quick-10').have, by(more, 'kinds-won-5').have, by(more, 'friends-25').have], [9, 0, 3, 24]);
assert.ok(achievementsFor({ tallies: { hosted: -1, withFriends: 'x', goalBest: NaN } }).every((a) => !a.earned), 'odd tallies earn nothing');
// every badge can be earned with the games there are, and has its own picture
const fs = require('fs'), path = require('path');
const ids = require('../games').list().map((g) => g.id);
const { GAME_GROUPS } = require('../lib/gameGroups');
for (const d of DEFS) {
  if (d.stat === 'kinds' || d.stat === 'kindsWon') assert.ok(d.need <= ids.length, d.id + ' asks for more games than there are');
  assert.ok(fs.existsSync(path.join(__dirname, '../public/badges', d.id + '.webp')), d.id + ' has a picture');
}
// every game is on exactly one shelf, and the server's shelves are the home page's
assert.deepStrictEqual(Object.values(GAME_GROUPS).flat().sort(), ids.slice().sort());
const bands = /const BANDS = (\[\[.*?\]\]\]);/.exec(fs.readFileSync(path.join(__dirname, '../public/app.js'), 'utf8'));
assert.deepStrictEqual(new Function('return ' + bands[1])().map((b) => b[1]), Object.values(GAME_GROUPS));
console.log('achievements: ok');
