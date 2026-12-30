'use strict';
/** Results of the daily puzzle (migration 055; the puzzle and the streak rules are in lib/dailyPuzzle.js). */
const db = require('./pool');
const { looksOf } = require('../lib/ratingBoard');
const { dayOf, puzzleOf, streaksOf } = require('../lib/dailyPuzzle');

/** Saves a finished puzzle. The first result of a day stays; a second one changes nothing. */
async function saveResult(playerId, day, { solved, seconds, mistakes }) {
  if (!db.hasDatabase()) return;
  await db.query('INSERT INTO daily_results (player_id, day, solved, seconds, mistakes) VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING',
    [playerId, day, solved === true, Math.max(0, Math.min(86400 * 2, Math.round(seconds) || 0)), Math.max(0, Math.min(9, mistakes || 0))]);
}

async function resultOf(playerId, day) {
  if (!db.hasDatabase()) return null;
  return (await db.query('SELECT solved, seconds, mistakes FROM daily_results WHERE player_id = $1 AND day = $2', [playerId, day])).rows[0] || null;
}

/** The daily puzzle card: today's puzzle, the player's own result and streak, and, once they are done, how their friends did. */
async function dailyState(playerId, { now = Date.now(), open = false } = {}) {
  const day = dayOf(now), puzzle = puzzleOf(day);
  if (!db.hasDatabase()) return { ...puzzle, open, mine: null, streak: 0, best: 0, friends: [] };
  const [mine, solved] = await Promise.all([
    resultOf(playerId, day),
    db.query("SELECT to_char(day, 'YYYY-MM-DD') AS day FROM daily_results WHERE player_id = $1 AND solved", [playerId]),
  ]);
  const { current, best } = streaksOf(solved.rows.map((r) => r.day), day);
  // times are shown only after the player's own puzzle is over, so nobody races a number they have seen
  const friends = mine ? (await db.query(
    `SELECT p.username, p.display_name, p.avatar, p.hat, p.outfit, p.doll_move AS move, d.solved, d.seconds, d.mistakes FROM friendships f
       JOIN players p ON p.id = CASE WHEN f.player_a_id = $1 THEN f.player_b_id ELSE f.player_a_id END
       JOIN daily_results d ON d.player_id = p.id AND d.day = $2
      WHERE (f.player_a_id = $1 OR f.player_b_id = $1)
        AND NOT EXISTS (SELECT 1 FROM player_blocks b WHERE (b.blocker_id = $1 AND b.blocked_id = p.id) OR (b.blocker_id = p.id AND b.blocked_id = $1))
      ORDER BY d.solved DESC, d.seconds, p.username LIMIT 20`, [playerId, day])).rows : [];
  return { ...puzzle, open, mine, streak: current, best, friends: friends.map((f) => ({ username: f.username, name: f.display_name || f.username, ...looksOf(f), solved: f.solved, seconds: f.seconds, mistakes: f.mistakes })) };
}

module.exports = { saveResult, resultOf, dailyState };
