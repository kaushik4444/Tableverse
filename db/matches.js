'use strict';
const db = require('./pool');
const { liveEnabled, scheduleLiveRebuild } = require('./ratings');
const { computeProfile } = require('./stats');
const { isUnscoredRun, UNSCORED_SQL } = require('../lib/unscoredRuns');
const { isForfeitOnly } = require('./matchRecord');
const { inOrder } = require('./sequence');

/** What a seat is called once its account no longer exists (see db/account.js deleteAccount). */
const DELETED_NAME = 'Deleted player';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isUuid = (v) => typeof v === 'string' && UUID_RE.test(v);

/** Per-game stats descriptions (labels, which "best" number means something). Loaded lazily: games/ never requires db/. */
const gameStats = (gameId) => {
  try {
    const def = require('../games').get(gameId);
    return (def && def.stats) || null;
  } catch {
    return null;
  }
};

/**
 * In-memory fallback match archive used when DATABASE_URL is not configured.
 */
class MemoryMatchStore {
  constructor() {
    this.matches = [];
  }

  async recordMatch(match) {
    if (match.matchKey && this.matches.some((m) => m.matchKey === match.matchKey)) return { matchId: null, duplicate: true };
    this.matches.push({ ...match, recordedAt: new Date() });
    return { matchId: match.matchKey || String(this.matches.length) };
  }

  async getPlayerStats(playerId) {
    let played = 0;
    let wins = 0;
    let draws = 0;
    let unscored = 0; // solo runs with no winner: neither a win nor a loss
    for (const m of this.matches) {
      const part = m.participants.find((p) => p.playerId === playerId);
      if (part && (!part.leftEarly || part.forfeit) && !part.isBot) {
        played++;
        if (isUnscoredRun(m.gameId, m.tableHumans)) { unscored++; continue; } // no winner: neither a win nor a draw
        if (part.isWinner) wins++;
        if (part.isDraw) draws++;
      }
    }
    return { played, wins, draws, losses: played - wins - draws - unscored };
  }

  /** When a record's game finished: its own finish time if that is a real date not later than the record time, else the record time. */
  completionMs(m) {
    const recorded = new Date(m.recordedAt).getTime();
    const given = m.finishedAt ? new Date(m.finishedAt).getTime() : NaN;
    return Number.isFinite(given) ? Math.min(given, recorded) : recorded;
  }

  /** Every participant of every match this player took part in, oldest first (for progress levels). */
  async getProgressRows(playerId) {
    const rows = [];
    for (const m of this.matches) {
      if (!m.participants.some((p) => p.playerId === playerId && !p.isBot)) continue;
      // the recorded time is the fallback completion time, so minutes never keep growing after the game; a future finish time is clamped to it
      const finished = this.completionMs(m);
      const secs = m.startedAt ? Math.max(0, Math.min(21600, Math.floor((finished - new Date(m.startedAt).getTime()) / 1000))) : 0;
      for (const p of m.participants) {
        rows.push({ matchId: m.matchKey || m, gameId: m.gameId, seat: p.seat ?? 0, playerId: p.playerId, score: p.score ?? 0, place: Number.isInteger(p.place) ? p.place : null,
          isWinner: Boolean(p.isWinner), isDraw: Boolean(p.isDraw), isBot: Boolean(p.isBot), leftEarly: Boolean(p.leftEarly), forfeit: Boolean(p.forfeit), secondsPlayed: Number.isInteger(p.secondsPlayed) ? p.secondsPlayed : (p.leftEarly || p.isBot ? 0 : secs) });
      }
    }
    return rows;
  }

  async getPlayerRows(playerId) {
    const rows = [];
    for (const m of this.matches) {
      const part = m.participants.find((p) => p.playerId === playerId);
      if (part && (!part.leftEarly || part.forfeit) && !part.isBot) rows.push({ gameId: m.gameId, finishedAt: new Date(this.completionMs(m)), isWinner: part.isWinner, isDraw: part.isDraw, score: part.score, options: m.options || {}, seats: m.seats, unscored: isUnscoredRun(m.gameId, m.tableHumans) });
    }
    return rows.sort((a, b) => b.finishedAt - a.finishedAt);
  }
}

const memoryStore = new MemoryMatchStore();
const { computeProgress } = require('../lib/progress');

/**
 * Persist a completed match and participant results, all-or-nothing.
 *
 * Resolves { matchId } when stored, or { matchId: null, duplicate: true } when this game (matchKey) was already stored.
 * REJECTS when the database write fails: callers must never believe a failed write succeeded. The error carries the
 * driver's `code` (SQLSTATE or network code) so callers can tell transient failures from permanent ones.
 */
/** An ISO string for a usable date, else null (older queued records have no finishedAt, so the insert time is used). */
function validDate(v) {
  if (!v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

async function recordMatch({ matchKey, roomCode, gameId, seats, options, startedAt, finishedAt, participants, completed, tableHumans = null, tableBots = null }) {
  // A record from before the flag existed (a spooled record from an older version) is a closed-mid-game record when only
  // forfeiting people are in it (the rule migration 026 applies to stored rows).
  if (typeof completed !== 'boolean') completed = !isForfeitOnly(participants);
  if (!db.hasDatabase()) {
    return memoryStore.recordMatch({ matchKey, roomCode, gameId, seats, options, startedAt, finishedAt, participants, completed, tableHumans, tableBots });
  }

  const recorded = await db.withTransaction(async (client) => {
    const matchRes = await client.query(
      `INSERT INTO matches (match_key, room_code, game_id, seats, options, started_at, finished_at, completed, table_humans, table_bots)
       VALUES ($1, $2, $3, $4, $5, COALESCE($6, NOW()), LEAST(COALESCE($7::timestamptz, NOW()), NOW()), $8, $9, $10)
       ON CONFLICT (match_key) WHERE match_key IS NOT NULL DO NOTHING
       RETURNING id`,
      [matchKey || null, roomCode, gameId, seats, JSON.stringify(options || {}), startedAt ? new Date(startedAt).toISOString() : null, validDate(finishedAt), completed, Number.isInteger(tableHumans) ? tableHumans : null, Number.isInteger(tableBots) ? tableBots : null]
    );

    if (!matchRes.rows.length) return { matchId: null, duplicate: true }; // this game was already recorded
    const matchId = matchRes.rows[0].id;

    const paid = []; // who the coin award looks at (see db/wallet.js)
    // Lock every seated account in id order first, the same order admin actions use, so the two cannot deadlock.
    const seatedIds = [...new Set(participants.map((p) => p.playerId).filter(isUuid))].sort();
    if (seatedIds.length) await client.query('SELECT id FROM players WHERE id = ANY($1::uuid[]) ORDER BY id FOR SHARE', [seatedIds]);
    for (const p of participants) {
      // The player is looked up, not trusted. FOR SHARE keeps a concurrent account deletion waiting until this match is
      // committed (the deletion then anonymises this row too); if the account is already gone the seat is stored
      // WITHOUT the account and WITHOUT the real name, so a game that finishes after the account was deleted can never
      // bring the name back. Bots have no account and keep their name.
      let accountId = null;
      let guestFallback = false;
      if (isUuid(p.playerId)) {
        const acct = (await client.query('SELECT id, is_anonymous FROM players WHERE id = $1 FOR SHARE', [p.playerId])).rows[0] || null;
        accountId = acct ? acct.id : null;
        guestFallback = acct ? Boolean(acct.is_anonymous) : false; // used only by a record from before the guest flag existed
      }
      const gone = isUuid(p.playerId) && !accountId && !p.isBot;
      await client.query(
        `INSERT INTO match_participants (match_id, player_id, player_name, seat, score, is_winner, is_bot, left_early, is_draw, forfeit, place, seconds_played, is_guest)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11,
                 CASE WHEN $12::integer IS NOT NULL THEN LEAST(21600, GREATEST(0, $12::integer))
                      WHEN $8 OR $7 THEN 0
                      ELSE LEAST(21600, GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (SELECT finished_at - started_at FROM matches WHERE id = $1)))::INTEGER)) END,
                 $13)`,
        [
          matchId,
          accountId,
          gone ? DELETED_NAME : String(p.name || 'Player').slice(0, 32),
          p.seat ?? 0,
          p.score ?? 0,
          Boolean(p.isWinner),
          Boolean(p.isBot),
          Boolean(p.leftEarly),
          Boolean(p.isDraw),
          Boolean(p.forfeit),
          Number.isInteger(p.place) && p.place >= 1 && p.place <= 32767 ? p.place : null,
          Number.isInteger(p.secondsPlayed) && p.secondsPlayed >= 0 ? p.secondsPlayed : null,
          !p.isBot && (typeof p.isGuest === 'boolean' ? p.isGuest : guestFallback),
        ]
      );
      paid.push({ accountId, isBot: Boolean(p.isBot), isGuest: !p.isBot && (typeof p.isGuest === 'boolean' ? p.isGuest : guestFallback), leftEarly: Boolean(p.leftEarly), forfeit: Boolean(p.forfeit), isWinner: Boolean(p.isWinner), isDraw: Boolean(p.isDraw), hosted: p.hosted === true });
    }

    // Coins for finishing (and winning) a game with other people: same transaction, one award per saved match, never fails the match.
    await require('./wallet').awardForMatch(client, { matchId, gameId, completed, tableHumans, participants: paid });
    await require('./tableChallenge').countMatch(client, { completed, gameId, participants: paid }); // the weekly table challenge
    await require('./tallies').tallyMatch(client, { completed, tableHumans, participants: paid }); // hosting, friends and daily-goal days, for the badges

    return { matchId };
  });
  // The ratings are rebuilt only after the match is committed, and only while the live switch is on (RATINGS_LIVE=0 turns it off).
  // A duplicate also schedules one: an earlier rebuild for this match may have failed, and the next one repairs it.
  if (liveEnabled()) scheduleLiveRebuild();
  return recorded;
}

/**
 * Retrieve lifetime statistics for a player across games. Throws if the database fails (zeros would be misleading).
 */
async function getPlayerStats(playerId) {
  if (!db.hasDatabase()) {
    return memoryStore.getPlayerStats(playerId);
  }
  if (!isUuid(playerId)) return { played: 0, wins: 0, losses: 0, draws: 0 }; // not an account id: no rows, and no invalid-uuid error

  const res = await db.query(
    `SELECT
       COUNT(*)::int AS played,
       COUNT(*) FILTER (WHERE mp.is_winner = TRUE AND NOT ${UNSCORED_SQL})::int AS wins,
       COUNT(*) FILTER (WHERE mp.is_winner = FALSE AND mp.is_draw = FALSE AND NOT ${UNSCORED_SQL})::int AS losses,
       COUNT(*) FILTER (WHERE mp.is_draw = TRUE AND NOT ${UNSCORED_SQL})::int AS draws
     FROM match_participants mp
     JOIN matches m ON m.id = mp.match_id
     WHERE mp.player_id = $1 AND (mp.left_early = FALSE OR mp.forfeit = TRUE) AND mp.is_bot = FALSE AND m.match_key IS NOT NULL`, // match_key IS NULL: written before results were reported, winners are unknown
    [playerId]
  );
  const row = res.rows[0];
  // the purged matches' totals (keyed only, as above): see db/retention.js
  const arch = (await db.query(
    `SELECT COALESCE(SUM(played), 0)::int AS played, COALESCE(SUM(played_wins), 0)::int AS wins,
            COALESCE(SUM(played_losses), 0)::int AS losses, COALESCE(SUM(played_draws), 0)::int AS draws
       FROM player_match_archive WHERE player_id = $1 AND keyed`, [playerId])).rows[0];
  return {
    played: (row ? row.played : 0) + arch.played,
    wins: (row ? row.wins : 0) + arch.wins,
    losses: (row ? row.losses : 0) + arch.losses,
    draws: (row ? row.draws : 0) + arch.draws,
  };
}

/**
 * Account level, time played, Game XP per game and the number of penalised leaves, from the stored matches.
 * Throws if the database fails (a zero would be misleading).
 */
/** Games this signed-in player finished in the last `hours` (not bots). Without a database there is nothing to count: 0. */
async function gamesFinishedSince(playerId, hours = 24) {
  if (!db.hasDatabase() || !isUuid(playerId)) return 0;
  const r = await db.query(
    `SELECT COUNT(DISTINCT m.id)::int AS n
       FROM match_participants mp JOIN matches m ON m.id = mp.match_id
      WHERE mp.player_id = $1 AND mp.is_bot = FALSE AND m.match_key IS NOT NULL
        AND m.finished_at >= NOW() - make_interval(hours => $2)`,
    [playerId, hours]
  );
  return r.rows[0] ? r.rows[0].n : 0;
}

async function getProgress(playerId) {
  if (!db.hasDatabase()) return computeProgress(await memoryStore.getProgressRows(playerId), playerId);
  if (!isUuid(playerId)) return computeProgress([], playerId);
  const r = await db.query(
    `SELECT m.id AS match_id, m.game_id, mp.seat, mp.player_id, mp.score, mp.place, mp.is_winner, mp.is_draw, mp.is_bot, mp.left_early, mp.forfeit, mp.seconds_played
       FROM match_participants mp JOIN matches m ON m.id = mp.match_id
      WHERE mp.match_id IN (SELECT match_id FROM match_participants WHERE player_id = $1 AND is_bot = FALSE)
        AND m.match_key IS NOT NULL
      ORDER BY m.finished_at, m.id, mp.seat`,
    [playerId]
  );
  // the purged matches' progress, per game (keyed matches only, as above): see db/retention.js
  const arch = await db.query(
    `SELECT game_id, SUM(played_seconds)::bigint AS seconds, SUM(time_xp)::bigint AS xp, SUM(forfeits)::int AS leaves, SUM(ranked)::int AS ranked
       FROM player_match_archive WHERE player_id = $1 AND keyed GROUP BY game_id`,
    [playerId]
  );
  return computeProgress(r.rows.map((x) => ({
    matchId: x.match_id, gameId: x.game_id, seat: x.seat, playerId: x.player_id, score: x.score, place: x.place, isWinner: x.is_winner, isDraw: x.is_draw,
    isBot: x.is_bot, leftEarly: x.left_early, forfeit: x.forfeit, secondsPlayed: x.seconds_played,
  })), playerId, arch.rows.map((a) => ({ gameId: a.game_id, seconds: Number(a.seconds), xp: Number(a.xp), leaves: Number(a.leaves), ranked: Number(a.ranked) })));
}

/**
 * Profile statistics for one player: games played, wins, losses, win rate, favourite game, per-game record,
 * streaks and recent results. Throws if the database fails (a zero would be misleading).
 */
async function getPlayerProfile(playerId, { memberSince = null } = {}) {
  let rows;
  if (!db.hasDatabase()) {
    rows = await memoryStore.getPlayerRows(playerId);
  } else if (!isUuid(playerId)) {
    rows = [];
  } else {
    return pgProfile(playerId, memberSince);
  }
  return computeProfile(rows, { memberSince, metrics: gameStats });
}

/**
 * Lifetime profile from SQL aggregates, so it is exact for any number of games (no row cap). Rows are counted once per
 * match (DISTINCT ON), and bots, early leavers and records without a result are left out, exactly like the history list.
 */
async function pgProfile(playerId, memberSince) {
  const base = `WITH mine AS (
      SELECT DISTINCT ON (m.id) m.id, m.game_id, m.finished_at, m.options, m.seats, mp.is_winner, mp.is_draw, mp.score, ${UNSCORED_SQL} AS unscored
      FROM match_participants mp JOIN matches m ON m.id = mp.match_id
      WHERE mp.player_id = $1 AND (mp.left_early = FALSE OR mp.forfeit = TRUE) AND mp.is_bot = FALSE AND m.match_key IS NOT NULL
      ORDER BY m.id, mp.seat)`;
  const [grouped, recent, streaks, archived, archStreak] = await inOrder([
    () => db.query(`${base} SELECT game_id, options, seats, is_winner, is_draw, score, unscored, COUNT(*)::int AS n FROM mine GROUP BY game_id, options, seats, is_winner, is_draw, score, unscored`, [playerId]),
    () => db.query(`${base} SELECT game_id, finished_at, is_winner, is_draw, score, unscored FROM mine ORDER BY finished_at DESC, id LIMIT 10`, [playerId]),
    // the live part of the win streak: the newest run, the oldest run (for joining to the archive), and the best run
    () => db.query(`${base}, seq AS (
        SELECT is_winner, ROW_NUMBER() OVER (ORDER BY finished_at DESC, id) AS rn, ROW_NUMBER() OVER (ORDER BY finished_at ASC, id DESC) AS ra,
               ROW_NUMBER() OVER (PARTITION BY is_winner ORDER BY finished_at DESC, id) AS rk FROM mine WHERE NOT unscored)
      SELECT COALESCE((SELECT MIN(rn) - 1 FROM seq WHERE NOT is_winner), (SELECT COUNT(*) FROM seq), 0)::int AS live_current,
             NOT EXISTS (SELECT 1 FROM seq WHERE NOT is_winner) AS live_all_wins,
             COALESCE((SELECT MAX(c) FROM (SELECT COUNT(*) AS c FROM seq WHERE is_winner GROUP BY rn - rk) x), 0)::int AS live_best,
             COALESCE((SELECT MIN(ra) - 1 FROM seq WHERE NOT is_winner), (SELECT COUNT(*) FROM seq), 0)::int AS live_leading,
             (SELECT MAX(finished_at) FROM mine) AS last_played`, [playerId]),
    // every archived row, keyed or not: the keyed ones feed the profile's totals; any row means older matches were purged
    () => db.query(`SELECT game_id, keyed, played_wins, played_losses, played_draws, played_unscored, best_value FROM player_match_archive WHERE player_id = $1`, [playerId]),
    () => db.query(`SELECT best_run, tail_run, last_played_at FROM player_streak_archive WHERE player_id = $1`, [playerId]),
  ]);
  const rows = grouped.rows.map((r) => ({ gameId: r.game_id, isWinner: r.is_winner, isDraw: r.is_draw, score: r.score, options: r.options || {}, seats: r.seats, unscored: r.unscored, n: r.n }));
  const archivedBest = new Map();
  // the purged matches' results, as counted rows (computeProfile weights a row by n): keyed matches only, as above
  for (const a of archived.rows) {
    if (!a.keyed) continue;
    const add = (n, flags) => { if (n > 0) rows.push({ gameId: a.game_id, ...flags, archived: true, score: null, options: {}, seats: null, n }); };
    add(a.played_wins, { isWinner: true, isDraw: false, unscored: false });
    add(a.played_losses, { isWinner: false, isDraw: false, unscored: false });
    add(a.played_draws, { isWinner: false, isDraw: true, unscored: false });
    add(a.played_unscored, { isWinner: false, isDraw: false, unscored: true });
    if (a.best_value !== null) archivedBest.set(a.game_id, Number(a.best_value));
  }
  // the win streak across the purge line: the live part, joined to the archived run that ends the older history
  const st = streaks.rows[0] || { live_current: 0, live_all_wins: true, live_best: 0, live_leading: 0, last_played: null };
  const arch = archStreak.rows[0] || { best_run: 0, tail_run: 0, last_played_at: null };
  const current = st.live_current + (st.live_all_wins ? arch.tail_run : 0);
  const best = Math.max(st.live_best, arch.best_run, arch.tail_run + st.live_leading);
  const lastPlayed = [st.last_played, arch.last_played_at].filter(Boolean).sort((x, y) => new Date(y) - new Date(x))[0] || null;
  const profile = computeProfile(rows, {
    memberSince,
    metrics: gameStats,
    streak: { current, best },
    lastPlayed,
    archivedBest,
    recent: recent.rows.map((r) => ({ gameId: r.game_id, finishedAt: r.finished_at, isWinner: r.is_winner && !r.unscored, isDraw: r.is_draw && !r.unscored, unscored: Boolean(r.unscored), score: r.score })),
  });
  // Whether older matches were purged. The totals, streaks, active days and start hours include them; the recent results
  // and the match list do not (see db/retention.js and docs/ACCOUNT_DELETION_AND_RETENTION.md).
  return { ...profile, history: { trimmed: archived.rows.length > 0, keptMonths: require('./retention').MATCH_MONTHS } };
}

module.exports = {
  DELETED_NAME,
  isUuid,
  recordMatch,
  getPlayerProfile,
  getProgress,
  gamesFinishedSince,
  getPlayerStats,
};
