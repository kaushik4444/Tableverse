'use strict';
/**
 * Account-level data behind the profile page: own profile, display name, match history, public profile,
 * recent tables and account deletion. Accounts exist only with PostgreSQL (the in-memory mode has no registered
 * players), so these functions throw/return empty without a database where noted.
 */
const db = require('./pool');
const dbAuth = require('./auth');
const { isUuid, getPlayerProfile, getProgress } = require('./matches');

const { AuthError } = dbAuth;
const RECENT_LIMIT = 6;
const HISTORY_PAGE_SIZE = 10;
const { DELETED_NAME } = require('./matches');
const { MATCH_MONTHS } = require('./retention');
const { UNSCORED_SQL } = require('../lib/unscoredRuns');
const { isAllowedAvatar } = require('../lib/look');

/** The same rules the lobby uses for a name: printable, no angle brackets, 2-20 characters. */
function cleanDisplayName(input) {
  const name = String(input ?? '').replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim();
  if (name.length < 2) throw new AuthError('Display name must be at least 2 characters.', 400);
  if (name.length > 20) throw new AuthError('Display name can be at most 20 characters.', 400);
  return name;
}

const need = () => { if (!db.hasDatabase()) throw new AuthError('Accounts need the database to be configured.', 503); };
const iso = (d) => (d ? new Date(d).toISOString() : null);

/** Everything the signed-in person may see about themself (includes their own email; never any hash). */
/** Records that the player has seen the first-login welcome. Only the first call changes anything. */
async function markWelcomed(playerId) {
  need();
  await db.query('UPDATE players SET welcomed_at = NOW() WHERE id = $1 AND welcomed_at IS NULL', [playerId]);
}

/** The release date the player has seen in the release popup. Only a date (YYYY-MM-DD) is stored. */
async function markReleaseSeen(playerId, version) {
  need();
  await db.query('UPDATE players SET release_seen = $2 WHERE id = $1 AND release_seen IS DISTINCT FROM $2', [playerId, version]);
}

async function getOwnProfile(playerId) {
  need();
  const r = await db.query(
    `SELECT p.id, p.username, p.display_name, p.avatar, p.hat, p.outfit, p.doll_move, p.country, p.created_at, p.leaderboard_opt_in, i.email, i.email_verified_at, i.has_password, EXISTS (SELECT 1 FROM auth_identities g WHERE g.player_id = p.id AND g.provider = 'google') AS has_google
     FROM players p LEFT JOIN LATERAL (SELECT email, email_verified_at, (provider = 'email' AND password_hash IS NOT NULL) AS has_password FROM auth_identities WHERE player_id = p.id ORDER BY created_at ASC LIMIT 1) i ON TRUE
     WHERE p.id = $1 LIMIT 1`, [playerId]); // the account's one identity, whichever provider (email or Google)
  const row = r.rows[0];
  if (!row) throw new AuthError('Account not found.', 404);
  return { id: row.id, username: row.username, displayName: row.display_name, avatar: row.avatar, hat: row.hat || null, outfit: row.outfit || null, move: row.doll_move || null, joinedAt: iso(row.created_at), country: row.country || null, email: row.email || null, hasPassword: row.has_password === true, hasGoogle: row.has_google === true, emailVerified: Boolean(row.email_verified_at), leaderboardOptIn: Boolean(row.leaderboard_opt_in) };
}

/** Turns the weekly boards on or off for this account. Off by default. Returns the stored value. */
async function setLeaderboardOptIn(playerId, optIn) {
  need();
  const r = await db.query('UPDATE players SET leaderboard_opt_in = $2 WHERE id = $1 RETURNING leaderboard_opt_in', [playerId, optIn === true]);
  if (!r.rows.length) throw new AuthError('Account not found.', 404);
  return Boolean(r.rows[0].leaderboard_opt_in);
}

async function updateDisplayName(playerId, rawName) {
  need();
  const name = cleanDisplayName(rawName);
  const r = await db.query('UPDATE players SET display_name = $2 WHERE id = $1 RETURNING display_name', [playerId, name]);
  if (!r.rows.length) throw new AuthError('Account not found.', 404);
  return { displayName: r.rows[0].display_name };
}

/** The country is the player's own choice from the ISO list ('' clears it). It is never guessed from an address. */
async function updateCountry(playerId, raw) {
  need();
  const code = String(raw == null ? '' : raw).trim().toUpperCase();
  if (code && !require('../public/countries').isCountry(code)) throw new AuthError('Choose a country from the list.', 400);
  const r = await db.query('UPDATE players SET country = $2 WHERE id = $1 RETURNING country', [playerId, code || null]);
  if (!r.rows.length) throw new AuthError('Account not found.', 404);
  return { country: r.rows[0].country || null };
}

/** The profile picture is one of the server's fixed avatars (anything else is a 400); only the signed-in player can change their own. */
async function updateAvatar(playerId, avatar, allowed) {
  need();
  const pick = typeof avatar === 'string' ? avatar : '';
  if (!isAllowedAvatar(pick, allowed)) throw new AuthError('Choose one of the available avatars.', 400);
  const r = await db.query('UPDATE players SET avatar = $2 WHERE id = $1 RETURNING avatar', [playerId, pick]);
  if (!r.rows.length) throw new AuthError('Account not found.', 404);
  return { avatar: r.rows[0].avatar };
}

/**
 * Finished games of one registered player, newest first, paginated.
 * Only real recorded games count: a row needs a match_key (older rows have unknown winners) and the player must be a
 * human seat. A seat the player left early is listed as "left" but never counted as a win or a loss. A player appears
 * at most once per match, so a duplicate participant row cannot repeat a game.
 */
async function getHistory(playerId, { page = 1, pageSize = HISTORY_PAGE_SIZE, game = null } = {}) {
  need();
  if (!isUuid(playerId)) return { page: 1, pageSize, total: 0, pages: 0, items: [] };
  const size = Math.min(50, Math.max(1, Math.floor(Number(pageSize)) || HISTORY_PAGE_SIZE));
  // optional: one game's results only (the game detail page). Only a plain game id is accepted.
  const gameId = typeof game === 'string' && /^[a-z][a-z0-9]{1,39}$/.test(game) ? game : null;
  const gameSql = gameId ? ' AND m.game_id = $2' : '';
  const gameArgs = gameId ? [gameId] : [];
  const total = (await db.query(
    `SELECT COUNT(DISTINCT mp.match_id)::int AS n FROM match_participants mp JOIN matches m ON m.id = mp.match_id
     WHERE mp.player_id = $1 AND mp.is_bot = FALSE AND m.match_key IS NOT NULL${gameSql}`, [playerId, ...gameArgs])).rows[0].n;
  const pages = Math.ceil(total / size);
  const pg = Math.min(Math.max(1, Math.floor(Number(page)) || 1), Math.max(1, pages));
  // The list only holds games from the last MATCH_MONTHS: older finished games are purged (db/retention.js). The flag says
  // whether any were, so the page can say so rather than let a short list look complete.
  const trimmed = (await db.query('SELECT EXISTS (SELECT 1 FROM player_match_archive WHERE player_id = $1) AS t', [playerId])).rows[0].t;
  const r = await db.query(
    `SELECT * FROM (
       SELECT DISTINCT ON (m.id) m.id, m.game_id, m.finished_at, m.seats, mp.score, mp.is_winner, mp.is_draw, mp.left_early, mp.forfeit,
         ${UNSCORED_SQL} AS unscored,
         COALESCE(m.table_humans, (SELECT COUNT(*)::int FROM match_participants x WHERE x.match_id = m.id AND x.is_bot = FALSE)) AS humans
       FROM match_participants mp JOIN matches m ON m.id = mp.match_id
       WHERE mp.player_id = $1 AND mp.is_bot = FALSE AND m.match_key IS NOT NULL${gameSql}
       ORDER BY m.id, mp.seat
     ) h ORDER BY finished_at DESC, id LIMIT $${gameId ? 3 : 2} OFFSET $${gameId ? 4 : 3}`, [playerId, ...gameArgs, size, (pg - 1) * size]);
  return {
    page: pg, pageSize: size, total, pages, retention: { months: MATCH_MONTHS, trimmed },
    items: r.rows.map((x) => ({
      gameId: x.game_id, finishedAt: iso(x.finished_at), seats: x.seats, humans: x.humans, score: x.score,
      // 'forfeit': left with others still playing, a loss in the statistics. 'left': left with no penalty (bots only, or an
      // abandoned game), not counted in the statistics. A draw is neither a win nor a loss. 'unscored': a solo Falling Blocks
      // run, which has no winner and is neither a win nor a loss (lib/unscoredRuns.js).
      result: x.forfeit ? 'forfeit' : x.left_early ? 'left' : x.unscored ? 'unscored' : x.is_draw ? 'draw' : x.is_winner ? 'won' : 'lost',
    })),
  };
}

/** The account id for a registered username, or null. Server-side only: public profiles never include the id. */
async function idForUsername(username) {
  need();
  const u = String(username || '').trim().toLowerCase();
  if (!/^[a-z0-9_]{3,24}$/.test(u)) return null;
  const r = await db.query('SELECT id FROM players WHERE username = $1 AND is_anonymous = FALSE LIMIT 1', [u]);
  return r.rows[0] ? r.rows[0].id : null;
}

/**
 * What anybody may see: no id, no email, no sessions, no per-match detail. With a viewer, the profile also says whether the
 * viewer blocked this player (blockedByMe), so the viewer can unblock. It never says whether this player blocked the viewer:
 * a person who has been blocked must not be able to find out by asking for the profile.
 */
async function getPublicProfile(username, { viewerId = null } = {}) {
  need();
  const u = String(username || '').trim().toLowerCase();
  if (!/^[a-z0-9_]{3,24}$/.test(u)) return null;
  const r = await db.query('SELECT id, username, display_name, avatar, hat, outfit, doll_move, created_at FROM players WHERE username = $1 AND is_anonymous = FALSE LIMIT 1', [u]);
  const row = r.rows[0];
  if (!row) return null;
  let blockedByMe = false;
  if (viewerId && isUuid(viewerId) && viewerId !== row.id) {
    const blocked = await db.query('SELECT 1 FROM player_blocks WHERE blocker_id = $1 AND blocked_id = $2 LIMIT 1', [viewerId, row.id]);
    blockedByMe = blocked.rows.length > 0;
  }
  const [s, pr] = await Promise.all([getPlayerProfile(row.id, { memberSince: row.created_at }), getProgress(row.id)]);
  // Public progress is the level and each game's games played only: no minutes, leave counts, points or match list.
  const progress = { level: pr.account.level, games: Object.fromEntries(Object.entries(pr.games).map(([id, g]) => [id, { played: g.played }])) };
  return { progress, username: row.username, displayName: row.display_name, avatar: row.avatar, hat: row.hat || null, outfit: row.outfit || null, move: row.doll_move || null, joinedAt: iso(row.created_at), played: s.played, wins: s.wins, winRate: s.winRate, blockedByMe };
}

// ---------------------------------------------------------------------------------------------- recent tables
const memoryRecent = new Map(); // playerId -> [{ code, gameId, at }] (in-memory mode and tests)

async function rememberTable(playerId, { code, gameId }) {
  if (!playerId || !code || !gameId) return;
  if (!db.hasDatabase() || !isUuid(playerId)) {
    const list = (memoryRecent.get(playerId) || []).filter((x) => x.code !== code);
    memoryRecent.set(playerId, [{ code, gameId, at: new Date() }, ...list].slice(0, RECENT_LIMIT));
    return;
  }
  await db.withTransaction(async (c) => {
    await c.query(
      `INSERT INTO player_recent_tables (player_id, room_code, game_id, last_seen_at) VALUES ($1, $2, $3, NOW())
       ON CONFLICT (player_id, room_code) DO UPDATE SET last_seen_at = NOW(), game_id = EXCLUDED.game_id`, [playerId, code, gameId]);
    await c.query(
      `DELETE FROM player_recent_tables WHERE player_id = $1 AND room_code NOT IN
         (SELECT room_code FROM player_recent_tables WHERE player_id = $1 ORDER BY last_seen_at DESC LIMIT ${RECENT_LIMIT})`, [playerId]);
  });
}

async function listRecentTables(playerId) {
  if (!db.hasDatabase() || !isUuid(playerId)) return (memoryRecent.get(playerId) || []).map((x) => ({ code: x.code, gameId: x.gameId, at: iso(x.at) }));
  const r = await db.query('SELECT room_code, game_id, last_seen_at FROM player_recent_tables WHERE player_id = $1 ORDER BY last_seen_at DESC LIMIT $2', [playerId, RECENT_LIMIT]);
  return r.rows.map((x) => ({ code: x.room_code, gameId: x.game_id, at: iso(x.last_seen_at) }));
}

async function forgetRecentTables(playerId, codes) {
  if (!codes.length) return;
  if (!db.hasDatabase() || !isUuid(playerId)) {
    memoryRecent.set(playerId, (memoryRecent.get(playerId) || []).filter((x) => !codes.includes(x.code)));
    return;
  }
  await db.query('DELETE FROM player_recent_tables WHERE player_id = $1 AND room_code = ANY($2::text[])', [playerId, codes]);
}

async function clearRecentTables(playerId) {
  memoryRecent.delete(playerId);
  if (db.hasDatabase() && isUuid(playerId)) await db.query('DELETE FROM player_recent_tables WHERE player_id = $1', [playerId]);
}

// ---------------------------------------------------------------------------------------------- deletion
/**
 * Permanently delete an account after the password was confirmed. In one transaction:
 *  - the player's seats in finished games stay (so other players' histories and results stay correct) but lose the
 *    name and the link to the account: player_name becomes "Deleted player", player_id becomes NULL;
 *  - the player row is deleted, which removes by foreign key: login identity (email, password hash), every session,
 *    verification / reset tokens, recent tables. The username becomes free again.
 * Wrong password: nothing changes. Returns { matchesKept }.
 */
async function deleteAccount(playerId, password) {
  need();
  if (typeof password !== 'string' || !password) throw new AuthError('Enter your password to delete your account.', 400);
  const r = await db.query("SELECT password_hash FROM auth_identities WHERE player_id = $1 AND provider = 'email' LIMIT 1", [playerId]);
  if (!r.rows.length) throw new AuthError('This account has no password to confirm with.', 400);
  // Argon2 outside the transaction: no connection is held while it runs
  if (!(await dbAuth.verifyPassword(r.rows[0].password_hash, password))) throw new AuthError('That password is not correct.', 403);
  return db.withTransaction((c) => removePlayerTx(c, playerId));
}

/**
 * Delete an account after a fresh Google sign-in proved it (no password exists to confirm with).
 * The verified Google subject must be the one linked to this very account, so another Google user can never delete it.
 */
async function deleteAccountWithGoogle(playerId, claims) {
  need();
  if (!claims || !claims.sub) throw new AuthError('Google could not confirm your identity.', 401);
  const r = await db.query("SELECT 1 FROM auth_identities WHERE player_id = $1 AND provider = 'google' AND provider_user_id = $2", [playerId, String(claims.sub)]);
  if (!r.rows.length) throw new AuthError('That Google account is not the one linked to this account.', 403);
  return db.withTransaction((c) => removePlayerTx(c, playerId));
}

/** Shared by the self-service paths above and the owner's admin deletion: anonymise the seats, delete the player row. */
async function removePlayerTx(c, playerId, { allowOwner = false } = {}) {
  const locked = await c.query('SELECT id, role FROM players WHERE id = $1 FOR UPDATE', [playerId]);
  if (!locked.rows.length) throw new AuthError('Account not found.', 404);
  // Stage 20.5: the owner account is protected from accidental removal. Ownership is handed over by the operator first (docs/ADMIN.md).
  if (locked.rows[0].role === 'owner' && !allowOwner) throw new AuthError('This is the owner account of the admin console, so it cannot be deleted here. See docs/ADMIN.md.', 409);
  const anon = await c.query('UPDATE match_participants SET player_name = $2, player_id = NULL WHERE player_id = $1', [playerId, DELETED_NAME]);
  const del = await c.query('DELETE FROM players WHERE id = $1', [playerId]);
  if (del.rowCount !== 1) throw new Error('account row was not deleted');
  return { matchesKept: anon.rowCount };
}

async function updatePresence(playerId) {
  if (!db.hasDatabase()) return;
  await db.query('UPDATE players SET last_seen_at = NOW() WHERE id = $1', [playerId]);
}

module.exports = { DELETED_NAME, RECENT_LIMIT, HISTORY_PAGE_SIZE, cleanDisplayName, setLeaderboardOptIn, deleteAccountWithGoogle, removePlayerTx, getOwnProfile, updateDisplayName, updateCountry, updateAvatar, getHistory, getPublicProfile, idForUsername, rememberTable, listRecentTables, forgetRecentTables, clearRecentTables, deleteAccount, updatePresence, markWelcomed, markReleaseSeen };
