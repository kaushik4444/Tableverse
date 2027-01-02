'use strict';
/**
 * Small per-player counts for the badges that the stored matches cannot answer (migration 052): games hosted, games played with a
 * friend at the table, and the best run of days on which the daily goal was met (UTC days). Counted from the release that added it.
 */
const db = require('./pool');
const { DAILY_GOAL } = require('../lib/dailyGoal');
const { seasonOf, NEED } = require('../lib/seasons');
const { inOrder } = require('./sequence');
const { streaksOf } = require('../lib/dailyPuzzle');

const NONE = Object.freeze({ hosted: 0, withFriends: 0, goalBest: 0 });

/** Whether this participant's game counts: finished, stayed to the end, a signed-in person. */
const counts = (p, completed) => completed === true && Boolean(p.accountId) && !p.isBot && !p.isGuest && !p.leftEarly && !p.forfeit;

/**
 * Adds one finished match to each participant's tally, inside the transaction that saves the match, so a match counts once.
 * Never throws: a problem here must not lose the match, so each player runs in a savepoint. Players are taken in id order (no deadlocks).
 */
async function tallyMatch(client, { completed, tableHumans, participants, log = console }) {
  const mine = participants.filter((p) => counts(p, completed)).sort((a, b) => (a.accountId < b.accountId ? -1 : a.accountId > b.accountId ? 1 : 0));
  const shared = Number.isInteger(tableHumans) && tableHumans >= 2; // hosting a table of bots is not hosting
  const ids = mine.map((p) => p.accountId);
  for (const p of mine) {
    try {
      await client.query('SAVEPOINT tally');
      await client.query(
        `INSERT INTO player_tallies AS t (player_id, hosted, with_friends, day, day_games, goal_day, goal_run, goal_best)
         SELECT $1::uuid, $2::int, f.n, d.today, 1, CASE WHEN $4 <= 1 THEN d.today END, CASE WHEN $4 <= 1 THEN 1 ELSE 0 END, CASE WHEN $4 <= 1 THEN 1 ELSE 0 END
           FROM (SELECT (NOW() AT TIME ZONE 'UTC')::date AS today) d,
                (SELECT (EXISTS (SELECT 1 FROM friendships WHERE (player_a_id = $1::uuid AND player_b_id = ANY($3::uuid[])) OR (player_b_id = $1::uuid AND player_a_id = ANY($3::uuid[]))))::int AS n) f
         ON CONFLICT (player_id) DO UPDATE SET
           hosted = t.hosted + EXCLUDED.hosted,
           with_friends = t.with_friends + EXCLUDED.with_friends,
           day = EXCLUDED.day,
           day_games = CASE WHEN t.day = EXCLUDED.day THEN t.day_games + 1 ELSE 1 END`,
        [p.accountId, shared && p.hosted ? 1 : 0, ids, DAILY_GOAL]
      );
      await client.query(`INSERT INTO season_progress AS s (player_id, season, games) VALUES ($1, to_char(NOW() AT TIME ZONE 'UTC', 'YYYY-MM'), 1) ON CONFLICT (player_id, season) DO UPDATE SET games = s.games + 1`, [p.accountId]);
      // the goal is met once a day, on the game that reaches it; the run goes on only from the day before
      await client.query(
        `UPDATE player_tallies SET
           goal_run = CASE WHEN goal_day = day - 1 THEN goal_run + 1 ELSE 1 END,
           goal_best = GREATEST(goal_best, CASE WHEN goal_day = day - 1 THEN goal_run + 1 ELSE 1 END),
           goal_day = day
         WHERE player_id = $1 AND day_games >= $2 AND goal_day IS DISTINCT FROM day`,
        [p.accountId, DAILY_GOAL]
      );
      await client.query('RELEASE SAVEPOINT tally');
    } catch (e) {
      try { await client.query('ROLLBACK TO SAVEPOINT tally'); } catch { /* the transaction is unusable; the caller's commit will report it */ }
      try { log.error && log.error('tallies.failed', e && e.message); } catch { /* ignore */ }
    }
  }
}

/** A player's counts for the badges; zeros without a database or before their first counted game. */
async function getTallies(playerId) {
  if (!db.hasDatabase()) return { ...NONE };
  const [r, months, cups, spots, solved] = await inOrder([
    () => db.query('SELECT hosted, with_friends, goal_best FROM player_tallies WHERE player_id = $1', [playerId]),
    () => db.query('SELECT season, games FROM season_progress WHERE player_id = $1 ORDER BY season', [playerId]),
    () => db.query('SELECT COUNT(*)::int AS n FROM cups WHERE winner_id = $1', [playerId]),
    () => db.query("SELECT COUNT(*)::int AS n FROM coin_ledger WHERE player_id = $1 AND reason = 'bonus' AND ref LIKE 'day-%'", [playerId]), // games of the day: one row a day
    () => db.query("SELECT to_char(day, 'YYYY-MM-DD') AS day FROM daily_results WHERE player_id = $1 AND solved", [playerId]),
  ]);
  const t = r.rows[0], season = seasonOf().key;
  if (!months.rows.some((m) => m.season === season)) months.rows.push({ season, games: 0 });
  return { ...(t ? { hosted: t.hosted, withFriends: t.with_friends, goalBest: t.goal_best } : NONE), cupsWon: cups.rows[0].n, gameDays: spots.rows[0].n, puzzles: solved.rows.length, puzzleBest: streaksOf(solved.rows.map((d) => d.day)).best, season, seasons: months.rows };
}

/** This month for one player: its theme, the games finished in it, and how many the badge asks for. */
async function seasonState(playerId, now = Date.now()) {
  const s = seasonOf(now);
  const r = await db.query('SELECT games FROM season_progress WHERE player_id = $1 AND season = $2', [playerId, s.key]);
  return { id: s.id, name: s.name, endsAt: s.endsAt, games: r.rows.length ? r.rows[0].games : 0, need: NEED };
}

module.exports = { tallyMatch, getTallies, seasonState };
