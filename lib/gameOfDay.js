'use strict';
/**
 * The game of the day: every UTC day one game is put forward, the same one for everybody. Finishing it with other people pays GAME_DAY_COINS
 * once that day. It is worked out from the date, so it goes on by itself; a game that is switched off for players is skipped.
 */
const games = require('../games');
const flags = require('./gameFlags');
const { pick } = require('./walk');
const DAY = 24 * 60 * 60 * 1000;
const FIRST_DAY = Date.UTC(2026, 11, 28);
const GAME_DAY_COINS = 20; // on top of the daily cap on game coins: once a day, for a game with at least two people
const LATE = 3 * 60 * 60 * 1000; // a game that was started before midnight still counts for its day until then

/** Games for two or more people, in a fixed order. */
const LIST = games.list().filter((g) => g.seats.max > 1).map((g) => g.id).sort();
const dayOf = (now) => new Date(now).toISOString().slice(0, 10);
const open = (id) => flags.isEnabled(id);

/** Today's game: { id, day, coins, endsAt }; null while no such game is open. */
function gameOfDay(now = Date.now(), ok = open) {
  const n = Math.floor((now - FIRST_DAY) / DAY), id = pick(LIST, n, { step: 7, ok });
  return id && { id, day: dayOf(now), coins: GAME_DAY_COINS, endsAt: new Date(FIRST_DAY + (n + 1) * DAY).toISOString() };
}
/** The day a finished game counts for (YYYY-MM-DD), or null when it is not a game of the day. */
function dayFor(gameId, now = Date.now(), ok = open) {
  for (const at of [now, now - LATE]) { const g = gameOfDay(at, ok); if (g && g.id === gameId) return g.day; }
  return null;
}
module.exports = { gameOfDay, dayFor, GAME_DAY_COINS, LIST };
