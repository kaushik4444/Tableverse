'use strict';
/**
 * Ten-pin bowling scoring, pure: no clock, no randomness, no I/O. A player's game is just the list of how many pins each ball
 * knocked down, in order (`rolls`). Everything else (which ball is next, how many pins are standing, the frame scores, the
 * marks on a scorecard) is worked out from that list, so there is no second copy of the state to get out of step.
 *
 * Rules (standard ten-pin):
 *  - Ten frames. In frames 1 to 9 a player has up to two balls: a strike (all ten pins with the first ball) ends the frame.
 *  - The pins are set up again after a strike, a spare or the second ball.
 *  - Frame 10: a strike or a spare earns extra balls, up to three in all, each on a fresh rack as needed.
 *  - A strike scores 10 plus the next two balls, a spare 10 plus the next ball, an open frame the pins knocked down.
 *  - A score that still depends on balls not yet thrown is pending (null) and is never guessed.
 *  - The highest possible game is 300 (twelve strikes). Fouls and handicaps are not part of these rules.
 *
 * A roll that is not a whole number from 0 up to the pins standing is refused: addRoll throws, isLegalRoll says false.
 */

const FRAMES = 10;
const PINS = 10;
const MAX_SCORE = 300;

/** Marks on a scorecard. */
const STRIKE = 'X';
const SPARE = '/';
const MISS = '-';

/** Tables may choose a shorter game: the last frame, whichever it is, plays like the tenth. */
const LENGTHS = [3, 5, 10];

const isCount = (n) => Number.isInteger(n) && n >= 0 && n <= PINS;

/**
 * Walks the rolls once and returns where the game stands. Throws on a list that is not a legal game so far, which is how every
 * other function here refuses bad input.
 *
 * { frames: [{ rolls: [..] }] (one entry per frame that has a ball, the last possibly unfinished),
 *   next: { frame, ball, standing } | null (null when the game is complete), complete }
 */
function walk(rolls, total = FRAMES) {
  if (!Array.isArray(rolls)) throw new Error('rolls must be a list');
  const frames = [];
  let i = 0;
  for (let f = 1; f <= total; f++) {
    if (i >= rolls.length) return { frames, next: { frame: f, ball: 1, standing: PINS }, complete: false };
    const a = rolls[i++];
    if (!isCount(a)) throw new Error('illegal roll');
    const frame = { rolls: [a] };
    frames.push(frame);

    if (f < total) {
      if (a === PINS) continue; // a strike ends the frame
      if (i >= rolls.length) return { frames, next: { frame: f, ball: 2, standing: PINS - a }, complete: false };
      const b = rolls[i++];
      if (!isCount(b) || a + b > PINS) throw new Error('illegal roll');
      frame.rolls.push(b);
      continue;
    }

    // the last frame: two balls, and a third after a strike or a spare
    if (i >= rolls.length) return { frames, next: { frame: f, ball: 2, standing: a === PINS ? PINS : PINS - a }, complete: false };
    const b = rolls[i++];
    if (!isCount(b)) throw new Error('illegal roll');
    if (a !== PINS && a + b > PINS) throw new Error('illegal roll');
    frame.rolls.push(b);
    const earned = a === PINS || a + b === PINS; // a strike, or a spare
    if (!earned) {
      if (i < rolls.length) throw new Error('roll after the game is complete');
      return { frames, next: null, complete: true };
    }
    // third ball: a fresh rack after a strike-strike or a spare, otherwise what is left after the second ball
    const standing3 = a === PINS ? (b === PINS ? PINS : PINS - b) : PINS;
    if (i >= rolls.length) return { frames, next: { frame: f, ball: 3, standing: standing3 }, complete: false };
    const c = rolls[i++];
    if (!isCount(c) || c > standing3) throw new Error('illegal roll');
    frame.rolls.push(c);
    if (i < rolls.length) throw new Error('roll after the game is complete');
    return { frames, next: null, complete: true };
  }
  return { frames, next: null, complete: true };
}

/** Which ball is next and how many pins are standing for it: { frame, ball, standing }, or null when the game is complete. */
function nextBall(rolls, total) {
  return walk(rolls, total).next;
}

/** Whether the game has had all its balls. */
function isComplete(rolls, total) {
  return walk(rolls, total).complete;
}

/** True when `pins` is a legal result for the next ball. Never throws. */
function isLegalRoll(rolls, pins, total) {
  try {
    if (!isCount(pins)) return false;
    const n = walk(rolls, total).next;
    return !!n && pins <= n.standing;
  } catch (e) {
    return false;
  }
}

/** The rolls with one more ball added. Returns a new list (the argument is never changed) and throws on an illegal roll. */
function addRoll(rolls, pins, total) {
  if (!isLegalRoll(rolls, pins, total)) throw new Error('illegal roll');
  return [...rolls, pins];
}

/**
 * The scorecard: one entry per frame of the game.
 *   rolls   the balls thrown in that frame
 *   marks   what a card shows for them: 'X', '/', '-', or the number of pins as a string
 *   score   the running total up to and including this frame, or null while a bonus is still to be thrown
 *   done    the frame has had all its balls
 * total is the running total so far (the last score that is known, 0 before any frame is known); final is the finished
 * game's score, or null while the game is on.
 */
function scorecard(rolls, total = FRAMES) {
  const w = walk(rolls, total);
  const flat = rolls;
  const frames = [];
  let at = 0; // index into rolls of this frame's first ball
  let running = 0;
  let known = true;
  for (let f = 1; f <= total; f++) {
    const fr = w.frames[f - 1];
    if (!fr) {
      frames.push({ rolls: [], marks: [], score: null, done: false });
      continue;
    }
    const r = fr.rolls;
    let score = null;
    let done;
    if (f < total) {
      done = r[0] === PINS || r.length === 2;
      if (r[0] === PINS) {
        if (at + 2 < flat.length) score = PINS + flat[at + 1] + flat[at + 2];
      } else if (r.length === 2) {
        score = r[0] + r[1] === PINS ? (at + 2 < flat.length ? PINS + flat[at + 2] : null) : r[0] + r[1];
      }
      at += r[0] === PINS ? 1 : r.length;
    } else {
      const earned = r.length >= 2 && (r[0] === PINS || r[0] + r[1] === PINS);
      done = r.length === (earned ? 3 : 2);
      if (done) score = r.reduce((s, n) => s + n, 0);
    }
    if (score !== null && known) {
      running += score;
      frames.push({ rolls: r.slice(), marks: marksFor(f, r, total), score: running, done });
    } else {
      known = false;
      frames.push({ rolls: r.slice(), marks: marksFor(f, r, total), score: null, done });
    }
  }
  const lastKnown = frames.filter((x) => x.score !== null).pop();
  return {
    frames,
    total: lastKnown ? lastKnown.score : 0,
    final: w.complete ? lastKnown.score : null,
    complete: w.complete,
  };
}

/** The marks on a scorecard for one frame's balls. */
function marksFor(frame, r, total) {
  if (frame < total) {
    if (r[0] === PINS) return [STRIKE];
    const out = [pinMark(r[0])];
    if (r.length > 1) out.push(r[0] + r[1] === PINS ? SPARE : pinMark(r[1]));
    return out;
  }
  // the last frame: a ball that clears the rack is X when the rack was full and new, / when it finished a rack already started
  const out = [];
  let standing = PINS; // pins standing before this ball
  let fresh = true;    // the rack is new (set up again), nothing knocked yet
  for (const n of r) {
    if (n === standing) {
      out.push(fresh ? STRIKE : SPARE);
      standing = PINS;
      fresh = true;
    } else {
      out.push(pinMark(n));
      standing -= n;
      fresh = false;
    }
  }
  return out;
}

function pinMark(n) {
  return n === 0 ? MISS : String(n);
}

/** A player's total so far (running, never a guess): the score of the last frame whose score is known. */
function totalSoFar(rolls, total) {
  return scorecard(rolls, total).total;
}

/**
 * Who wins: the indexes of every player holding the highest final score. Ties share the win, so two or more indexes come back
 * when scores are level. Scores that are not whole numbers (a game not finished) are not allowed to win by being compared.
 */
function winnersOf(scores) {
  if (!Array.isArray(scores) || !scores.length || !scores.every((s) => Number.isInteger(s))) throw new Error('scores must be whole numbers');
  const best = Math.max(...scores);
  return scores.map((s, i) => (s === best ? i : -1)).filter((i) => i >= 0);
}

module.exports = {
  FRAMES, LENGTHS, PINS, MAX_SCORE, STRIKE, SPARE, MISS,
  nextBall, isComplete, isLegalRoll, addRoll, scorecard, totalSoFar, winnersOf,
};
