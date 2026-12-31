'use strict';
/**
 * Retention: removes what the stated periods no longer keep (lib/legal/privacy.md, docs/ACCOUNT_DELETION_AND_RETENTION.md).
 *
 *  - Resolved chat and player reports are deleted REPORT_MONTHS after they were resolved. Open reports are kept until resolved.
 *  - Table challenge teams are deleted eight weeks after their week (db/tableChallenge.js).
 *  - Finished matches are purged MATCH_MONTHS after they finished. Before a match is deleted, the aggregates below are added in
 *    the same transaction, so every lifetime figure stays the same (migrations 050 and 051):
 *      player_match_archive   per player, game and keyed flag: counts, time, XP, ranked games, best per-game value, first/last game
 *      player_start_slot      per player, UTC day and half-hour: games started (active days and start hours, in every zone)
 *      player_streak_archive  best win run, the win run at the end of the archived history, and the last game time
 *    None of these names a match, an opponent, a room or a per-match score.
 *
 * Safe to repeat: a batch is one transaction (all or nothing), a second run finds nothing left to do, and a failed run leaves
 * the data as it was; the next scheduled run carries on. One run purges matches at a time (advisory lock). Matches are taken
 * oldest first, so the archive always covers an unbroken older period and streak continuity is exact.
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

/** The game's own per-row "best" (games/<id>/index.js stats.bestOf), computed exactly as lib/profile does, or null. */
function gameBest(gameId, row) {
  let def = null;
  try { def = require('../games').get(gameId); } catch { return null; }
  const f = def && def.stats && def.stats.bestOf;
  if (typeof f !== 'function') return null;
  const v = f(row);
  return Number.isFinite(v) ? v : null;
}

const blank = () => ({
  games: 0, leftEarly: 0, forfeits: 0, rated: 0, ratedWins: 0, ratedDraws: 0,
  played: 0, playedWins: 0, playedLosses: 0, playedDraws: 0, playedUnscored: 0,
  ranked: 0, bestValue: null, wallSeconds: 0, playedSeconds: 0, timeXp: 0, firstGameAt: null, lastGameAt: null,
});

/** The row shape a profile uses for one result (the same values the SQL aggregates carry). */
const profileRow = (r, m, unscored) => ({
  gameId: m.gameId, isWinner: r.isWinner, isDraw: r.isDraw, score: r.score, options: m.options, seats: m.seats, unscored,
});

/**
 * Lifetime totals of one batch, per player, game and keyed flag. Each counter uses the same rule as the statistic it feeds
 * (db/playerStats.js, db/matches.js). `rows` are participant rows of the matches (all seats, bots included); `matches` maps
 * match id -> { gameId, tableHumans, keyed, startedAt, finishedAt, options, seats }.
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
    // the PLAYED rule of db/matches.js: a recorded result, and stayed to the end or forfeited (keyed matches only). The three
    // buckets are exclusive (a row is never both a win and a draw), so they add up to `played`.
    if (m.keyed && (!r.leftEarly || r.forfeit)) {
      s.played += 1;
      if (unscored) s.playedUnscored += 1;
      else if (r.isWinner) s.playedWins += 1;
      else if (r.isDraw) s.playedDraws += 1;
      else s.playedLosses += 1;
      // the profile's per-game best is the best per-row value over every profiled row, unscored ones included
      const v = gameBest(m.gameId, profileRow(r, m, unscored));
      if (v !== null && (s.bestValue === null || v > s.bestValue)) s.bestValue = v;
    }
    if (!s.firstGameAt || new Date(m.startedAt) < new Date(s.firstGameAt)) s.firstGameAt = m.startedAt;
    if (!s.lastGameAt || new Date(m.finishedAt) > new Date(s.lastGameAt)) s.lastGameAt = m.finishedAt;
  }
  // Account XP, played time and ranked games come from the progress rules, over keyed matches only (what getProgress reads)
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

/** Games started per player, UTC day and half-hour slot (every supported time zone's offset is a whole number of half hours). */
function startSlots(rows, matches) {
  const out = new Map();
  for (const r of rows) {
    if (!r.playerId || r.isBot) continue;
    const at = new Date(matches.get(r.matchId).startedAt);
    const day = at.toISOString().slice(0, 10);
    const slot = at.getUTCHours() * 2 + (at.getUTCMinutes() >= 30 ? 1 : 0);
    const k = `${r.playerId}|${day}|${slot}`;
    const v = out.get(k) || { playerId: r.playerId, day, slot, games: 0 };
    v.games += 1;
    out.set(k, v);
  }
  return [...out.values()];
}

/**
 * The win-streak sequence of one batch, per player: every profiled result that is not an unscored run, oldest first, as
 * booleans (true = win). `lastAt` is the latest profiled result, unscored ones included (the profile's last-played time).
 */
function streakSequences(rows, matches) {
  const per = new Map();
  for (const r of rows) {
    if (!r.playerId || r.isBot) continue;
    const m = matches.get(r.matchId);
    if (!m.keyed || (r.leftEarly && !r.forfeit)) continue; // the profile's own filter (lib: playedRows)
    const unscored = isUnscoredRun(m.gameId, m.tableHumans);
    if (!per.has(r.playerId)) per.set(r.playerId, { items: [], lastAt: null });
    const p = per.get(r.playerId);
    p.items.push({ id: r.matchId, t: new Date(m.finishedAt).getTime(), win: Boolean(r.isWinner), unscored });
    if (!p.lastAt || new Date(m.finishedAt) > new Date(p.lastAt)) p.lastAt = m.finishedAt;
  }
  const out = new Map();
  for (const [playerId, p] of per) {
    // oldest first; equal times in the reverse id order, the order the live streak query uses
    p.items.sort((a, b) => (a.t - b.t) || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0));
    const seq = p.items.filter((i) => !i.unscored).map((i) => i.win);
    out.set(playerId, { seq, lastAt: p.lastAt });
  }
  return out;
}

/** Run facts of a win/loss sequence (oldest first): its length, best win run, leading and trailing win runs. */
function runFacts(seq) {
  let best = 0;
  let run = 0;
  for (const w of seq) { run = w ? run + 1 : 0; if (run > best) best = run; }
  let leading = 0;
  while (leading < seq.length && seq[leading]) leading += 1;
  let trailing = 0;
  while (trailing < seq.length && seq[seq.length - 1 - trailing]) trailing += 1;
  return { len: seq.length, best, leading, trailing, allWins: leading === seq.length };
}

/** Folds one batch (older than what is stored, see streakSequences) into the stored streak state. */
function mergeStreak(prev, seq) {
  if (!seq.length) return prev;
  const f = runFacts(seq);
  return {
    best: Math.max(prev.best, f.best, prev.tail + f.leading),
    tail: f.allWins ? prev.tail + f.len : f.trailing,
  };
}

const UPSERT = `INSERT INTO player_match_archive (player_id, game_id, keyed, games, left_early, forfeits, rated, rated_wins, rated_draws,
    played, played_wins, played_losses, played_draws, played_unscored, ranked, wall_seconds, played_seconds, time_xp, first_game_at, last_game_at, best_value)
  VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21)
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
    last_game_at = GREATEST(player_match_archive.last_game_at, EXCLUDED.last_game_at),
    best_value = GREATEST(player_match_archive.best_value, EXCLUDED.best_value)`;

/**
 * One batch: archive the oldest finished matches past MATCH_MONTHS, then delete them (their seats and rating ledger rows go
 * with them). Returns { skipped, matches, archivedRows }. `skipped` means another run holds the lock; nothing was done.
 */
async function purgeMatchesBatch({ batch = BATCH_MATCHES } = {}) {
  return db.withTransaction(async (client) => {
    const lock = await client.query('SELECT pg_try_advisory_xact_lock($1) AS ok', [LOCK_KEY]);
    if (!lock.rows[0].ok) return { skipped: true, matches: 0, archivedRows: 0 };

    // oldest first; ties in the reverse id order, the same chronological order the live streak query uses
    const picked = await client.query(
      `SELECT m.id, m.game_id, m.table_humans, m.seats, m.options, (m.match_key IS NOT NULL) AS keyed, m.started_at, m.finished_at
         FROM matches m
        WHERE m.finished_at < NOW() - make_interval(months => $1)
        ORDER BY m.finished_at, m.id DESC
        LIMIT $2
        FOR UPDATE SKIP LOCKED`,
      [MATCH_MONTHS, batch],
    );
    if (!picked.rows.length) return { skipped: false, matches: 0, archivedRows: 0 };
    const matches = new Map(picked.rows.map((r) => [r.id, {
      gameId: r.game_id, tableHumans: r.table_humans, keyed: Boolean(r.keyed), startedAt: r.started_at, finishedAt: r.finished_at,
      options: r.options || {}, seats: r.seats,
    }]));
    const ids = picked.rows.map((r) => r.id);

    const readSeats = async () => (await client.query(
      `SELECT mp.match_id, mp.player_id, mp.seat, mp.score, mp.place, mp.is_winner, mp.is_draw, mp.is_bot, mp.left_early, mp.forfeit, mp.seconds_played
         FROM match_participants mp WHERE mp.match_id = ANY($1::uuid[])`,
      [ids],
    )).rows.map((r) => ({
      matchId: r.match_id, playerId: r.player_id, seat: r.seat, score: r.score, place: r.place, isWinner: r.is_winner, isDraw: r.is_draw,
      isBot: r.is_bot, leftEarly: r.left_early, forfeit: r.forfeit, secondsPlayed: r.seconds_played,
    }));
    let rows = await readSeats();

    // Lock the accounts whose totals are written, in id order (the order recordMatch and account deletion use)
    const accounts = [...new Set(rows.filter((r) => r.playerId).map((r) => r.playerId))].sort();
    if (accounts.length) {
      const locked = await client.query('SELECT id FROM players WHERE id = ANY($1::uuid[]) ORDER BY id FOR SHARE', [accounts]);
      // An account deleted while this waited for its lock has had its seats cleared since the first read: read them again, or the
      // archive insert would name an account that no longer exists (a foreign key error that stops the whole run).
      if (locked.rows.length < accounts.length) rows = await readSeats();
    }

    const totals = archiveTotals(rows, matches);
    for (const s of totals) {
      await client.query(UPSERT, [
        s.playerId, s.gameId, s.keyed, s.games, s.leftEarly, s.forfeits, s.rated, s.ratedWins, s.ratedDraws,
        s.played, s.playedWins, s.playedLosses, s.playedDraws, s.playedUnscored, s.ranked, s.wallSeconds.toFixed(6),
        Math.round(s.playedSeconds), s.timeXp, s.firstGameAt, s.lastGameAt, s.bestValue,
      ]);
    }
    for (const s of startSlots(rows, matches)) {
      await client.query(
        `INSERT INTO player_start_slot (player_id, day, slot, games) VALUES ($1, $2, $3, $4)
         ON CONFLICT (player_id, day, slot) DO UPDATE SET games = player_start_slot.games + EXCLUDED.games`,
        [s.playerId, s.day, s.slot, s.games],
      );
    }
    for (const [playerId, { seq, lastAt }] of streakSequences(rows, matches)) {
      const st = await client.query('SELECT best_run, tail_run, last_played_at FROM player_streak_archive WHERE player_id = $1 FOR UPDATE', [playerId]);
      const prev = st.rows[0]
        ? { best: st.rows[0].best_run, tail: st.rows[0].tail_run, last: st.rows[0].last_played_at }
        : { best: 0, tail: 0, last: null };
      const next = mergeStreak(prev, seq);
      const last = !prev.last || new Date(lastAt) > new Date(prev.last) ? lastAt : prev.last;
      await client.query(
        `INSERT INTO player_streak_archive (player_id, best_run, tail_run, last_played_at) VALUES ($1, $2, $3, $4)
         ON CONFLICT (player_id) DO UPDATE SET best_run = EXCLUDED.best_run, tail_run = EXCLUDED.tail_run, last_played_at = EXCLUDED.last_played_at`,
        [playerId, next.best, next.tail, last],
      );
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
  await require('./tableChallenge').purgeOldChallenges(); // teams of weeks long past
  await require('./gameNights').purgePast(); // game nights a week after they took place
  await require('./cups').purgeStale(); // cups nobody finished in two weeks
  await require('./learnedWords').purgeStale(); // suggested words nobody decided on in half a year
  await require('./guestTrials').purgeStale(); // guest play counts that have not changed for a year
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

module.exports = {
  runRetention, purgeMatchesBatch, purgeResolvedReports, dueCounts,
  archiveTotals, startSlots, streakSequences, runFacts, mergeStreak, gameBest,
  REPORT_MONTHS, MATCH_MONTHS, BATCH_MATCHES, LOCK_KEY,
};
