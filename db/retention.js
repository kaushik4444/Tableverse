'use strict';
/**
 * Retention: removes what the stated periods no longer keep (lib/legal/privacy.md, docs/ACCOUNT_DELETION_AND_RETENTION.md).
 *
 *  - Resolved chat and player reports are deleted REPORT_MONTHS after they were resolved. Open reports are kept until resolved.
 *  - Finished matches are purged MATCH_MONTHS after they finished. Before a match is deleted, each player's totals for it are
 *    added to player_match_archive in the same transaction, so every lifetime figure, the level and the XP stay the same for
 *    everyone (see migration 050 and lib/progress.js). Only the detailed history of a purged match goes.
 *
 * Safe to repeat: a batch is one transaction (all or nothing), a second run finds nothing left to do, and a failed run leaves
 * the data as it was; the next scheduled run carries on. Only one run purges matches at a time (advisory lock). Durations are
 * measured by the database clock (NOW()).
 */
const db = require('./pool');
const { progressTotalsByPlayerGame } = require('../lib/progress');
const { isUnscoredRun } = require('../lib/unscoredRuns');
const { PURGE_MARK } = require('./ratings');

const REPORT_MONTHS = 12;
const MATCH_MONTHS = 24;
const BATCH_MATCHES = 200;
const MAX_BATCHES_PER_RUN = 50;
const REPORT_BATCH = 500;
const LOCK_KEY = 727276; // distinct from the migration lock (727274) and the admin lock (727275)

const REPORT_TABLES = [['chat', 'chat_reports'], ['player', 'player_reports']];

/** Deletes resolved reports older than REPORT_MONTHS, a batch at a time. Open reports are never touched. */
async function purgeResolvedReports() {
  const out = {};
  for (const [kind, table] of REPORT_TABLES) {
    let deleted = 0;
    for (;;) {
      const r = await db.query(
        `DELETE FROM ${table} WHERE id IN (
           SELECT id FROM ${table}
            WHERE status = 'resolved' AND resolved_at < NOW() - make_interval(months => $1)
            ORDER BY resolved_at, id
            LIMIT $2
            FOR UPDATE SKIP LOCKED)`,
        [REPORT_MONTHS, REPORT_BATCH],
      );
      deleted += r.rowCount;
      if (r.rowCount < REPORT_BATCH) break;
    }
    out[kind] = deleted;
  }
  return out;
}

const seconds = (from, to) => Math.max(0, (new Date(to).getTime() - new Date(from).getTime()) / 1000);

const blank = () => ({
  games: 0, leftEarly: 0, forfeits: 0, rated: 0, ratedWins: 0, ratedDraws: 0,
  played: 0, playedWins: 0, playedLosses: 0, playedDraws: 0, playedUnscored: 0,
  ranked: 0, wallSeconds: 0, playedSeconds: 0, timeXp: 0, firstGameAt: null, lastGameAt: null,
});

/**
 * The archive totals of one batch of matches, per player, game and keyed flag. Each counter uses the same rule as the
 * statistic it feeds (db/playerStats.js, db/matches.js). `rows` are participant rows of the matches (all seats, bots included);
 * `matches` maps match id -> { gameId, tableHumans, keyed, startedAt, finishedAt }.
 */
function archiveTotals(rows, matches) {
  const slots = new Map();
  const slotOf = (playerId, gameId, keyed) => {
    const k = `${playerId}|${gameId}|${keyed ? 1 : 0}`;
    if (!slots.has(k)) slots.set(k, { playerId, gameId, keyed, ...blank() });
    return slots.get(k);
  };
  for (const r of rows) {
    if (!r.playerId || r.isBot) continue; // accountless seats and bots never had a statistic of their own
    const m = matches.get(r.matchId);
    const unscored = isUnscoredRun(m.gameId, m.tableHumans);
    const s = slotOf(r.playerId, m.gameId, m.keyed);
    s.games += 1;
    if (r.leftEarly) s.leftEarly += 1;
    if (r.forfeit) s.forfeits += 1;
    // the RATED rule of db/playerStats.js: stayed to the end, a result was recorded, and the run is scored
    if (!r.leftEarly && m.keyed && !unscored) {
      s.rated += 1;
      if (r.isWinner) s.ratedWins += 1;
      if (r.isDraw) s.ratedDraws += 1;
    }
    if (!r.leftEarly) s.wallSeconds += seconds(m.startedAt, m.finishedAt);
    // the PLAYED rule of db/matches.js: a recorded result, and stayed to the end or forfeited. The three buckets are exclusive
    // (a row is never both a win and a draw), so they add up to `played`.
    if (m.keyed && (!r.leftEarly || r.forfeit)) {
      s.played += 1;
      if (unscored) s.playedUnscored += 1;
      else if (r.isWinner) s.playedWins += 1;
      else if (r.isDraw) s.playedDraws += 1;
      else s.playedLosses += 1;
    }
    if (!s.firstGameAt || new Date(m.startedAt) < new Date(s.firstGameAt)) s.firstGameAt = m.startedAt;
    if (!s.lastGameAt || new Date(m.finishedAt) > new Date(s.lastGameAt)) s.lastGameAt = m.finishedAt;
  }
  // Account XP and played time come from the progress rules, over keyed matches only (what getProgress reads)
  const keyedRows = rows.filter((r) => matches.get(r.matchId).keyed);
  const progress = progressTotalsByPlayerGame(keyedRows.map((r) => ({
    matchId: r.matchId, gameId: matches.get(r.matchId).gameId, seat: r.seat, playerId: r.playerId, score: r.score, place: r.place,
    isWinner: r.isWinner, isDraw: r.isDraw, isBot: r.isBot, leftEarly: r.leftEarly, forfeit: r.forfeit, secondsPlayed: r.secondsPlayed,
  })));
  for (const [playerId, games] of progress) {
    for (const [gameId, t] of games) {
      const s = slotOf(playerId, gameId, true);
      s.playedSeconds += t.seconds;
      s.timeXp += t.xp;
      s.ranked += t.ranked;
    }
  }
  return [...slots.values()];
}

const UPSERT = `INSERT INTO player_match_archive (player_id, game_id, keyed, games, left_early, forfeits, rated, rated_wins, rated_draws,
    played, played_wins, played_losses, played_draws, played_unscored, ranked, wall_seconds, played_seconds, time_xp, first_game_at, last_game_at)
  VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20)
  ON CONFLICT (player_id, game_id, keyed) DO UPDATE SET
    games = player_match_archive.games + EXCLUDED.games,
    left_early = player_match_archive.left_early + EXCLUDED.left_early,
    forfeits = player_match_archive.forfeits + EXCLUDED.forfeits,
    rated = player_match_archive.rated + EXCLUDED.rated,
    rated_wins = player_match_archive.rated_wins + EXCLUDED.rated_wins,
    rated_draws = player_match_archive.rated_draws + EXCLUDED.rated_draws,
    played = player_match_archive.played + EXCLUDED.played,
    played_wins = player_match_archive.played_wins + EXCLUDED.played_wins,
    played_losses = player_match_archive.played_losses + EXCLUDED.played_losses,
    played_draws = player_match_archive.played_draws + EXCLUDED.played_draws,
    played_unscored = player_match_archive.played_unscored + EXCLUDED.played_unscored,
    ranked = player_match_archive.ranked + EXCLUDED.ranked,
    wall_seconds = player_match_archive.wall_seconds + EXCLUDED.wall_seconds,
    played_seconds = player_match_archive.played_seconds + EXCLUDED.played_seconds,
    time_xp = player_match_archive.time_xp + EXCLUDED.time_xp,
    first_game_at = LEAST(player_match_archive.first_game_at, EXCLUDED.first_game_at),
    last_game_at = GREATEST(player_match_archive.last_game_at, EXCLUDED.last_game_at)`;

/**
 * One batch: archive the oldest finished matches past MATCH_MONTHS, then delete them (their seats and rating ledger rows go
 * with them). Returns { skipped, matches, archivedRows }. `skipped` means another run holds the lock; nothing was done.
 */
async function purgeMatchesBatch({ batch = BATCH_MATCHES } = {}) {
  return db.withTransaction(async (client) => {
    const lock = await client.query('SELECT pg_try_advisory_xact_lock($1) AS ok', [LOCK_KEY]);
    if (!lock.rows[0].ok) return { skipped: true, matches: 0, archivedRows: 0 };

    const picked = await client.query(
      `SELECT m.id, m.game_id, m.table_humans, (m.match_key IS NOT NULL) AS keyed, m.started_at, m.finished_at
         FROM matches m
        WHERE m.finished_at < NOW() - make_interval(months => $1)
        ORDER BY m.finished_at, m.id
        LIMIT $2
        FOR UPDATE SKIP LOCKED`,
      [MATCH_MONTHS, batch],
    );
    if (!picked.rows.length) return { skipped: false, matches: 0, archivedRows: 0 };
    const matches = new Map(picked.rows.map((r) => [r.id, {
      gameId: r.game_id, tableHumans: r.table_humans, keyed: Boolean(r.keyed), startedAt: r.started_at, finishedAt: r.finished_at,
    }]));
    const ids = picked.rows.map((r) => r.id);

    const parts = await client.query(
      `SELECT mp.match_id, mp.player_id, mp.seat, mp.score, mp.place, mp.is_winner, mp.is_draw, mp.is_bot, mp.left_early, mp.forfeit, mp.seconds_played
         FROM match_participants mp WHERE mp.match_id = ANY($1::uuid[])`,
      [ids],
    );
    const rows = parts.rows.map((r) => ({
      matchId: r.match_id, playerId: r.player_id, seat: r.seat, score: r.score, place: r.place, isWinner: r.is_winner, isDraw: r.is_draw,
      isBot: r.is_bot, leftEarly: r.left_early, forfeit: r.forfeit, secondsPlayed: r.seconds_played,
    }));

    // Lock the accounts whose totals are written, in id order (the same order recordMatch and account deletion use), so an
    // account deletion cannot interleave with the archive write.
    const accounts = [...new Set(rows.filter((r) => r.playerId).map((r) => r.playerId))].sort();
    if (accounts.length) await client.query('SELECT id FROM players WHERE id = ANY($1::uuid[]) ORDER BY id FOR SHARE', [accounts]);

    const totals = archiveTotals(rows, matches);
    for (const s of totals) {
      await client.query(UPSERT, [
        s.playerId, s.gameId, s.keyed, s.games, s.leftEarly, s.forfeits, s.rated, s.ratedWins, s.ratedDraws,
        s.played, s.playedWins, s.playedLosses, s.playedDraws, s.playedUnscored, s.ranked, s.wallSeconds.toFixed(6),
        Math.round(s.playedSeconds), s.timeXp, s.firstGameAt, s.lastGameAt,
      ]);
    }
    await client.query('DELETE FROM matches WHERE id = ANY($1::uuid[])', [ids]);
    // From here on the stored match history is incomplete: the rating tables are never rebuilt from it (db/ratings.js)
    await client.query('INSERT INTO retention_marks (name) VALUES ($1) ON CONFLICT (name) DO NOTHING', [PURGE_MARK]);
    return { skipped: false, matches: ids.length, archivedRows: totals.length };
  });
}

/**
 * The scheduled run: reports first, then up to MAX_BATCHES_PER_RUN match batches. Errors are not swallowed: a failed batch
 * is rolled back, the batches before it stay, and the error reaches the caller (the server logs it and the next run retries).
 */
async function runRetention({ maxBatches = MAX_BATCHES_PER_RUN } = {}) {
  const reports = await purgeResolvedReports();
  let matches = 0;
  let archivedRows = 0;
  let batches = 0;
  let skipped = false;
  while (batches < maxBatches) {
    const r = await purgeMatchesBatch();
    if (r.skipped) { skipped = true; break; }
    if (!r.matches) break;
    batches += 1;
    matches += r.matches;
    archivedRows += r.archivedRows;
  }
  return { reports, matches, archivedRows, batches, skipped };
}

/** How much is due now, without changing anything (for the runbook and tests). */
async function dueCounts() {
  const [m, c, p, open] = await Promise.all([
    db.query('SELECT COUNT(*)::int AS n FROM matches WHERE finished_at < NOW() - make_interval(months => $1)', [MATCH_MONTHS]),
    db.query("SELECT COUNT(*)::int AS n FROM chat_reports WHERE status = 'resolved' AND resolved_at < NOW() - make_interval(months => $1)", [REPORT_MONTHS]),
    db.query("SELECT COUNT(*)::int AS n FROM player_reports WHERE status = 'resolved' AND resolved_at < NOW() - make_interval(months => $1)", [REPORT_MONTHS]),
    db.query("SELECT (SELECT COUNT(*) FROM chat_reports WHERE status = 'open')::int + (SELECT COUNT(*) FROM player_reports WHERE status = 'open')::int AS n"),
  ]);
  return { matches: m.rows[0].n, chatReports: c.rows[0].n, playerReports: p.rows[0].n, openReports: open.rows[0].n };
}

module.exports = { runRetention, purgeMatchesBatch, purgeResolvedReports, dueCounts, archiveTotals, REPORT_MONTHS, MATCH_MONTHS, BATCH_MATCHES, LOCK_KEY };
