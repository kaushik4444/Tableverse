'use strict';
/**
 * The daily puzzle: one Sudoku a day (UTC), the same for everybody. It is played at an ordinary one-seat Sudoku table that nobody else can
 * enter; only the numbers come from the date instead of chance. The clock runs from the first time a player opens it, and leaving keeps the
 * grid, the lives and the clock, so opening the table again never gives a fresh start.
 */
const crypto = require('crypto');
const DAY = 24 * 60 * 60 * 1000;
const FIRST_DAY = Date.UTC(2026, 11, 28); // puzzle number 1
const LEVELS = ['hard', 'easy', 'easy', 'medium', 'medium', 'medium', 'hard']; // Sunday first

const dayOf = (now = Date.now()) => new Date(now).toISOString().slice(0, 10);
const shiftDay = (day, n) => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);

/** What anybody may know about a day's puzzle: its date, number and difficulty. */
function puzzleOf(day = dayOf()) {
  const at = Date.parse(`${day}T00:00:00Z`);
  return { day, number: Math.max(1, Math.round((at - FIRST_DAY) / DAY) + 1), difficulty: LEVELS[new Date(at).getUTCDay()] };
}

/** The random source of a day: the same numbers in the same order on every server and after every restart. */
function rngOf(day) {
  let a = crypto.createHash('sha256').update(`tableverse-daily-sudoku-${day}`).digest().readInt32LE(0);
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Runs of days solved one after another, from the solved days (any order). The current run may end yesterday: today is still open. */
function streaksOf(days, today = dayOf()) {
  const set = new Set(days);
  let current = 0;
  for (let d = set.has(today) ? today : shiftDay(today, -1); set.has(d); d = shiftDay(d, -1)) current += 1;
  let best = 0;
  for (const d of set) {
    if (set.has(shiftDay(d, -1))) continue; // not the first day of a run
    let n = 0;
    for (let x = d; set.has(x); x = shiftDay(x, 1)) n += 1;
    best = Math.max(best, n);
  }
  return { current, best };
}

/** The puzzles people have open or left half done, per player. Only today's (and yesterday's, for somebody playing past midnight) are kept. */
function createShelf({ now = Date.now } = {}) {
  const kept = new Map(); // playerId -> { day, game }
  return {
    get: (id) => { const k = kept.get(id); return k && k.day >= shiftDay(dayOf(now()), -1) && !k.game.isOver() ? k : null; },
    put(id, day, game) {
      const oldest = shiftDay(dayOf(now()), -1);
      for (const [who, k] of kept) if (k.day < oldest || k.game.isOver()) kept.delete(who);
      kept.set(id, { day, game });
    },
    drop: (id) => kept.delete(id),
    size: () => kept.size,
  };
}

module.exports = { DAY, dayOf, shiftDay, puzzleOf, rngOf, streaksOf, createShelf };
