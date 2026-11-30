'use strict';
// Ten-pin bowling scoring (games/bowling/scoring.js): the frames, strikes, spares and the tenth frame, pending scores, which
// ball is next and how many pins stand, illegal rolls, the scorecard marks and shared wins. The scorer is also checked against
// a second, independent implementation of the classic algorithm over many random and exhaustively listed games.
require('./helpers/env');
const assert = require('node:assert/strict');
const S = require('../games/bowling/scoring');

let passed = 0;
function test(name, fn) { try { fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n' + e.stack); process.exitCode = 1; } }
function mulberry32(a) { return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

/** The reference: the classic "walk the rolls" scorer, written differently from the module on purpose. Complete games only. */
function reference(rolls) {
  let total = 0;
  let i = 0;
  for (let frame = 0; frame < 10; frame++) {
    if (rolls[i] === 10) { total += 10 + rolls[i + 1] + rolls[i + 2]; i += 1; }
    else if (rolls[i] + rolls[i + 1] === 10) { total += 10 + rolls[i + 2]; i += 2; }
    else { total += rolls[i] + rolls[i + 1]; i += 2; }
  }
  return total;
}
/** Every roll of a game played by picking, at each ball, any legal pin count with the given chooser. */
function play(choose) {
  let rolls = [];
  while (!S.isComplete(rolls)) {
    const n = S.nextBall(rolls);
    rolls = S.addRoll(rolls, choose(n));
  }
  return rolls;
}
const rep = (n, ...xs) => Array.from({ length: n }, () => xs).flat();

// ---- whole games
test('twelve strikes is a perfect 300, and the card agrees frame by frame', () => {
  const c = S.scorecard(rep(12, 10));
  assert.equal(c.final, 300);
  assert.deepEqual(c.frames.map((f) => f.score), [30, 60, 90, 120, 150, 180, 210, 240, 270, 300]);
  assert.deepEqual(c.frames[9].marks, ['X', 'X', 'X']);
  assert.equal(S.MAX_SCORE, 300);
});
test('twenty gutter balls is 0', () => {
  const c = S.scorecard(rep(20, 0));
  assert.equal(c.final, 0);
  assert.ok(c.frames.every((f) => f.score === 0 && f.done));
});
test('all spares of five with a five after is 150', () => {
  assert.equal(S.scorecard(rep(21, 5)).final, 150);
});
test('nine and a miss every frame is 90', () => {
  const c = S.scorecard(rep(10, 9, 0));
  assert.equal(c.final, 90);
  assert.equal(c.frames[0].marks.join(''), '9-');
});
test('the textbook game 10 7/ 9- X -8 8/ -6 X X X 81 is 167', () => {
  const rolls = [10, 7, 3, 9, 0, 10, 0, 8, 8, 2, 0, 6, 10, 10, 10, 8, 1];
  const c = S.scorecard(rolls);
  assert.deepEqual(c.frames.map((f) => f.score), [20, 39, 48, 66, 74, 84, 90, 120, 148, 167]);
  assert.equal(c.final, 167);
  assert.equal(c.frames[9].marks.join(''), 'X81');
});
test('a strike scores ten and the next two balls, even across two more strikes', () => {
  const c = S.scorecard([10, 10, 10, 5, 3]);
  // 10+10+10, 10+10+5, 10+5+3, then the open frame 5+3
  assert.deepEqual(c.frames.slice(0, 4).map((f) => f.score), [30, 55, 73, 81]);
});
test('a spare scores ten and only the next ball', () => {
  const c = S.scorecard([6, 4, 7, 2]);
  assert.deepEqual(c.frames.slice(0, 2).map((f) => f.score), [17, 26]);
});
test('a strike in the ninth frame takes its bonus from the tenth', () => {
  const rolls = [...rep(8, 0, 0), 10, 10, 10, 10];
  assert.equal(S.scorecard(rolls).frames[8].score, 30);
  assert.equal(S.scorecard(rolls).final, 60);
  const rolls2 = [...rep(8, 0, 0), 10, 5, 3];
  const c = S.scorecard(rolls2);
  assert.equal(c.frames[8].score, 18);
  assert.equal(c.final, 26);
});
test('a spare in the ninth frame takes one ball from the tenth', () => {
  const c = S.scorecard([...rep(8, 0, 0), 4, 6, 10, 10, 10]);
  assert.equal(c.frames[8].score, 20);
  assert.equal(c.final, 50);
});

// ---- the tenth frame
test('tenth frame: all the ways to finish a game, with score and marks', () => {
  const nine = rep(9, 0, 0);
  const cases = [
    [[10, 10, 10], 30, 'XXX'], [[10, 10, 7], 27, 'XX7'], [[10, 9, 1], 20, 'X9/'], [[10, 0, 10], 20, 'X-/'], [[10, 5, 4], 19, 'X54'],
    [[10, 0, 0], 10, 'X--'], [[9, 1, 10], 20, '9/X'], [[9, 1, 5], 15, '9/5'], [[0, 10, 0], 10, '-/-'], [[0, 10, 10], 20, '-/X'],
    [[9, 0], 9, '9-'], [[3, 4], 7, '34'], [[0, 0], 0, '--'],
  ];
  for (const [last, score, marks] of cases) {
    const c = S.scorecard([...nine, ...last]);
    assert.equal(c.final, score, last.join(','));
    assert.equal(c.frames[9].marks.join(''), marks, last.join(','));
    assert.equal(c.complete, true);
  }
});
test('tenth frame: a clean first ball of ten after nine misses leaves a full second rack', () => {
  const nine = rep(9, 0, 0);
  assert.deepEqual(S.nextBall([...nine, 10]), { frame: 10, ball: 2, standing: 10 });
  assert.deepEqual(S.nextBall([...nine, 10, 10]), { frame: 10, ball: 3, standing: 10 });
  assert.deepEqual(S.nextBall([...nine, 10, 6]), { frame: 10, ball: 3, standing: 4 });
  assert.deepEqual(S.nextBall([...nine, 7]), { frame: 10, ball: 2, standing: 3 });
  assert.deepEqual(S.nextBall([...nine, 7, 3]), { frame: 10, ball: 3, standing: 10 });
  assert.equal(S.nextBall([...nine, 7, 2]), null);
});
test('tenth frame: a third ball after an open frame is refused, as is anything after the third', () => {
  const nine = rep(9, 0, 0);
  assert.equal(S.isLegalRoll([...nine, 7, 2], 1), false);
  assert.throws(() => S.addRoll([...nine, 7, 2], 1));
  assert.equal(S.isLegalRoll([...nine, 10, 10, 10], 0), false);
  assert.throws(() => S.scorecard([...nine, 10, 10, 10, 0]));
  assert.throws(() => S.scorecard([...nine, 7, 2, 0]));
});
test('tenth frame: after a strike and a miss the third ball cannot exceed the pins left', () => {
  const nine = rep(9, 0, 0);
  assert.equal(S.isLegalRoll([...nine, 10, 6], 4), true);
  assert.equal(S.isLegalRoll([...nine, 10, 6], 5), false);
  assert.equal(S.isLegalRoll([...nine, 10, 10], 10), true);
  assert.equal(S.isLegalRoll([...nine, 9, 1], 10), true);
});

// ---- pending scores and progress
test('a new game: first frame, first ball, ten pins, nothing scored', () => {
  assert.deepEqual(S.nextBall([]), { frame: 1, ball: 1, standing: 10 });
  const c = S.scorecard([]);
  assert.equal(c.total, 0);
  assert.equal(c.final, null);
  assert.equal(c.complete, false);
  assert.equal(c.frames.length, 10);
  assert.ok(c.frames.every((f) => f.score === null && !f.done && f.rolls.length === 0));
});
test('a strike is pending until two more balls are thrown, then it resolves', () => {
  assert.equal(S.scorecard([10]).frames[0].score, null);
  assert.equal(S.scorecard([10, 5]).frames[0].score, null);
  assert.equal(S.scorecard([10, 5, 3]).frames[0].score, 18);
  assert.equal(S.totalSoFar([10]), 0);
  assert.equal(S.totalSoFar([10, 5, 3]), 26, 'the open second frame counts too');
});
test('a spare is pending until one more ball is thrown', () => {
  assert.equal(S.scorecard([7, 3]).frames[0].score, null);
  assert.equal(S.scorecard([7, 3, 4]).frames[0].score, 14);
});
test('a later frame is never scored ahead of an earlier pending one', () => {
  const c = S.scorecard([10, 10, 10]);
  assert.deepEqual(c.frames.slice(0, 3).map((f) => f.score), [30, null, null]);
  assert.equal(c.total, 30);
});
test('nextBall tracks the frame, the ball and the standing pins through a game', () => {
  assert.deepEqual(S.nextBall([3]), { frame: 1, ball: 2, standing: 7 });
  assert.deepEqual(S.nextBall([3, 4]), { frame: 2, ball: 1, standing: 10 });
  assert.deepEqual(S.nextBall([10]), { frame: 2, ball: 1, standing: 10 });
  assert.deepEqual(S.nextBall([0]), { frame: 1, ball: 2, standing: 10 });
  assert.deepEqual(S.nextBall(rep(9, 3, 4)), { frame: 10, ball: 1, standing: 10 });
});
test('only the first nine frames end on a strike: frame ten after one strike has not ended', () => {
  assert.equal(S.isComplete([...rep(9, 0, 0), 10]), false);
  assert.equal(S.isComplete([...rep(9, 0, 0), 5, 5]), false);
  assert.equal(S.isComplete([...rep(9, 0, 0), 5, 4]), true);
});

// ---- illegal rolls
test('illegal rolls are refused: too many pins, negative, fractional, not a number, wrong type', () => {
  assert.equal(S.isLegalRoll([], 11), false);
  assert.equal(S.isLegalRoll([6], 5), false);
  assert.equal(S.isLegalRoll([6], 4), true);
  for (const bad of [-1, 1.5, NaN, Infinity, -Infinity, '3', null, undefined, {}, [], true]) assert.equal(S.isLegalRoll([], bad), false, String(bad));
  assert.throws(() => S.addRoll([6], 5));
  assert.throws(() => S.addRoll([], 11));
  assert.throws(() => S.addRoll([], -1));
});
test('a list that is not a legal game is refused by every function that reads it', () => {
  for (const bad of [[11], [-1], [6, 5], [1.5], ['a'], [NaN], 'x', null, undefined, {}, [10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10]]) {
    assert.throws(() => S.nextBall(bad), undefined, JSON.stringify(bad));
    assert.throws(() => S.scorecard(bad));
    assert.throws(() => S.isComplete(bad));
    assert.equal(S.isLegalRoll(bad, 1), false);
  }
});
test('nothing can be rolled after a complete game', () => {
  const done = rep(12, 10);
  assert.equal(S.nextBall(done), null);
  assert.equal(S.isLegalRoll(done, 0), false);
  assert.throws(() => S.addRoll(done, 0));
});

// ---- purity
test('addRoll and the readers never change their input, and accept frozen lists', () => {
  const rolls = Object.freeze([10, 3]);
  const next = S.addRoll(rolls, 4);
  assert.deepEqual(rolls, [10, 3]);
  assert.deepEqual(next, [10, 3, 4]);
  assert.notEqual(next, rolls);
  S.scorecard(rolls); S.nextBall(rolls); S.totalSoFar(rolls);
  assert.deepEqual(rolls, [10, 3]);
  const c = S.scorecard([4, 5]);
  c.frames[0].rolls.push(99);
  assert.deepEqual(S.scorecard([4, 5]).frames[0].rolls, [4, 5], 'the card is a copy');
});

// ---- marks
test('marks: strike, spare, miss and pin counts in frames one to nine', () => {
  const c = S.scorecard([10, 7, 3, 0, 9, 0, 10, 4, 6, 5, 3]);
  assert.deepEqual(c.frames.slice(0, 6).map((f) => f.marks.join('')), ['X', '7/', '-9', '-/', '4/', '53']);
});
test('marks: a miss then ten pins is a spare, not a strike', () => {
  assert.deepEqual(S.scorecard([0, 10]).frames[0].marks, ['-', '/']);
});

// ---- ties and winners
test('the highest score wins; level scores share the win', () => {
  assert.deepEqual(S.winnersOf([120, 150, 99]), [1]);
  assert.deepEqual(S.winnersOf([150, 150, 99]), [0, 1]);
  assert.deepEqual(S.winnersOf([100, 100]), [0, 1]);
  assert.deepEqual(S.winnersOf([0, 0, 0, 0, 0, 0]), [0, 1, 2, 3, 4, 5]);
  assert.deepEqual(S.winnersOf([300]), [0]);
});
test('winnersOf refuses scores that are not final whole numbers', () => {
  for (const bad of [[], null, [null, 100], [NaN, 3], [1.5, 2], ['9', 3], undefined]) assert.throws(() => S.winnersOf(bad), undefined, JSON.stringify(bad));
});

// ---- against the reference
test('against the reference: 20000 random complete games score the same, and each is a legal game of 11 to 21 balls', () => {
  const rng = mulberry32(2026);
  for (let g = 0; g < 20000; g++) {
    // a mix of strike-heavy, spare-heavy and open games
    const mode = g % 4;
    const rolls = play((n) => {
      const r = rng();
      if (mode === 0 && r < 0.7) return n.standing;       // strikes and spares
      if (mode === 1 && r < 0.4) return n.standing;
      if (mode === 2 && r < 0.2) return 0;                // gutters
      return Math.floor(rng() * (n.standing + 1));
    });
    assert.ok(rolls.length >= 11 && rolls.length <= 21, 'length ' + rolls.length);
    const c = S.scorecard(rolls);
    assert.equal(c.final, reference(rolls), rolls.join(','));
    assert.ok(c.final >= 0 && c.final <= 300);
    for (let f = 1; f < 10; f++) assert.ok(c.frames[f].score >= c.frames[f - 1].score, 'the running total never goes down');
    assert.equal(S.nextBall(rolls), null);
  }
});
test('against the reference: every possible tenth frame after a fixed first nine, 0 to 10 for each ball, agrees', () => {
  const firstNine = [10, 7, 3, 9, 0, 10, 0, 8, 8, 2, 0, 6, 10, 10]; // frames 1 to 9, ending on a ninth-frame strike; frame 10 not started
  const nine = S.scorecard(firstNine);
  assert.equal(nine.frames[8].done, true);
  assert.equal(S.nextBall(firstNine).frame, 10);
  assert.equal(nine.frames[9].rolls.length, 0, 'the tenth frame has no ball yet');
  const seen = new Set();
  const kinds = { open: 0, spare: 0, strike: 0 };
  for (let a = 0; a <= 10; a++) {
    for (let b = 0; b <= 10; b++) {
      for (let c = 0; c <= 10; c++) {
        let rolls = [...firstNine];
        let ok = true;
        for (const n of [a, b, c]) {
          if (S.isComplete(rolls)) break;
          if (!S.isLegalRoll(rolls, n)) { ok = false; break; }
          rolls = S.addRoll(rolls, n);
        }
        if (!ok || !S.isComplete(rolls)) continue;
        if (seen.has(rolls.join(','))) continue; // a finished game does not depend on a ball that was never thrown
        seen.add(rolls.join(','));
        const t = rolls.slice(firstNine.length);
        kinds[t[0] === 10 ? 'strike' : t[0] + t[1] === 10 ? 'spare' : 'open']++;
        assert.equal(S.scorecard(rolls).final, reference(rolls), rolls.join(','));
      }
    }
  }
  // 55 open (two balls, fewer than ten pins), 10 spares x 11 third balls, and 76 strike-led (11 after two strikes, then 65)
  assert.deepEqual(kinds, { open: 55, spare: 110, strike: 76 });
  assert.equal(seen.size, 241);
});
test('against the reference: every legal first nine of 0/10 balls, then a perfect tenth, scores the same', () => {
  const rng = mulberry32(7);
  for (let k = 0; k < 2000; k++) {
    const rolls = [];
    for (let f = 0; f < 9; f++) {
      const a = Math.floor(rng() * 11);
      rolls.push(a);
      if (a !== 10) rolls.push(Math.floor(rng() * (11 - a)));
    }
    const full = [...rolls, 10, 10, 10];
    assert.equal(S.scorecard(full).final, reference(full));
  }
});
test('the running total after any prefix of a game is what the score would be if the pending frames count as nothing', () => {
  const rng = mulberry32(11);
  for (let g = 0; g < 300; g++) {
    const rolls = play((n) => Math.floor(rng() * (n.standing + 1)));
    for (let len = 0; len <= rolls.length; len++) {
      const part = rolls.slice(0, len);
      const c = S.scorecard(part);
      const known = c.frames.filter((f) => f.score !== null);
      assert.equal(c.total, known.length ? known[known.length - 1].score : 0);
      assert.equal(c.complete, len === rolls.length);
      assert.equal(c.final, len === rolls.length ? reference(rolls) : null);
    }
  }
});

console.log(`\n${passed} bowling scoring tests passed`);
