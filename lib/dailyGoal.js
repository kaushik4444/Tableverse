'use strict';
/**
 * The daily play goal: finish DAILY_GOAL games in the last 24 hours. Pure. A nudge, not a reward: it changes nothing else.
 * Counted from the stored matches (db/matches.js gamesFinishedSince); without a database the count is 0.
 */
const DAILY_GOAL = 3;
const WINDOW_HOURS = 24;

/** { games, goal, done } for a count of games in the window. Bad counts count as 0. */
function goalState(games) {
  const n = Number.isInteger(games) && games > 0 ? games : 0;
  return { games: n, goal: DAILY_GOAL, done: n >= DAILY_GOAL, windowHours: WINDOW_HOURS };
}

module.exports = { DAILY_GOAL, WINDOW_HOURS, goalState };
