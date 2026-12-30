'use strict';
/**
 * The skill-rating board for one game and one scope (lifetime, or a UTC month): who is on it and in what order. Pure: the
 * database rows go in, the board comes out. A player appears only with at least `minRated` rated games in that scope, so a
 * couple of lucky matches cannot put someone at the top.
 */
/** How the player's character looks, for the boards and the lists of friends: only what is there. */
const looksOf = (r) => Object.fromEntries(['avatar', 'hat', 'outfit', 'move'].filter((k) => r[k]).map((k) => [k, r[k]]));

const MIN_RATED_GAMES = 5;
const BOARD_LIMIT = 10;

/**
 * rows: [{ username, displayName, rating, ratedGames }] (only people who opted in, already filtered by the query).
 * Returns the top `limit` rows, highest rating first, ties broken by name, with the rating rounded for display.
 */
function rankRows(rows, { minRated = MIN_RATED_GAMES, limit = BOARD_LIMIT } = {}) {
  return rows
    .filter((r) => Number(r.ratedGames) >= minRated && Number.isFinite(Number(r.rating)))
    .sort((a, b) => Number(b.rating) - Number(a.rating) || String(a.username).localeCompare(String(b.username)))
    .slice(0, limit)
    .map((r) => ({
      username: r.username,
      displayName: r.displayName || r.username,
      ...looksOf(r),
      rating: Math.round(Number(r.rating)), // rounded only after ordering, so 1050.4 ranks above 1049.6
      ratedGames: Number(r.ratedGames),
    }));
}

const MIN_WEEK_GAMES = 3;

/**
 * The "this week" board: rows are [{ username, displayName, gain, games }] (rating gained over the last 7 days, summed from the
 * rating ledger, opted-in players only). Ordered by gain, then by more games, then by name. A player needs `minGames` rated games
 * in the week so one lucky game cannot lead; the gain is rounded only after ordering.
 */
function rankWeek(rows, { minGames = MIN_WEEK_GAMES, limit = BOARD_LIMIT } = {}) {
  return rows
    .filter((r) => Number(r.games) >= minGames && Number.isFinite(Number(r.gain)))
    .sort((a, b) => Number(b.gain) - Number(a.gain) || Number(b.games) - Number(a.games) || String(a.username).localeCompare(String(b.username)))
    .slice(0, limit)
    .map((r) => ({ username: r.username, displayName: r.displayName || r.username, ...looksOf(r), gain: Math.round(Number(r.gain)), ratedGames: Number(r.games) }));
}

module.exports = { looksOf, rankRows, rankWeek, MIN_RATED_GAMES, MIN_WEEK_GAMES, BOARD_LIMIT };
