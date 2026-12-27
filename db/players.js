'use strict';
const crypto = require('crypto');
const db = require('./pool');

/**
 * SHA-256 hash a raw bearer token before database persistence or lookup.
 */
function hashToken(rawToken) {
  return crypto.createHash('sha256').update(String(rawToken)).digest('hex');
}

/** Revokes an in-memory session (no database). Returns true when a live session was revoked. */
function revokeMemoryToken(rawToken) {
  if (!isWellFormedToken(rawToken)) return false;
  const s = memoryStore.sessions.get(hashToken(rawToken));
  if (!s || s.revokedAt) return false;
  s.revokedAt = new Date();
  return true;
}

/**
 * Generate a cryptographically secure random bearer token.
 */
function generateToken() {
  return crypto.randomBytes(32).toString('hex');
}

/**
 * In-memory fallback repository used when DATABASE_URL is not configured.
 */
class MemoryPlayerStore {
  constructor() {
    this.players = new Map(); // id -> player record
    this.sessions = new Map(); // tokenHash -> { playerId, revokedAt }
  }

  async getPlayerByToken(rawToken) {
    const hash = hashToken(rawToken);
    const session = this.sessions.get(hash);
    if (!session || session.revokedAt) return null;
    if (session.expiresAt && session.expiresAt.getTime() <= Date.now()) return null; // a guest session past its lifetime
    const player = this.players.get(session.playerId);
    if (player) player.last_seen_at = new Date();
    return player ? { ...player } : null;
  }

  /** Tests only (memory mode, which production never runs): makes a player an account, as the real sign-up does (is_anonymous = FALSE). */
  promoteToAccount(playerId, username) {
    if (process.env.NODE_ENV === 'production') return false; // memory mode is never production; refuse before touching the row
    const p = this.players.get(playerId);
    if (!p) return false;
    p.is_anonymous = false;
    p.username = username || p.username;
    return true;
  }

  async createAnonymousPlayer({ displayName, avatar, ttlHours, trialKey }) {
    const id = 'p_' + crypto.randomUUID();
    const rawToken = generateToken();
    const hash = hashToken(rawToken);

    const player = {
      id,
      username: null,
      display_name: displayName || 'Guest',
      avatar: avatar || '🧙',
      is_anonymous: true,
      created_at: new Date(),
      last_seen_at: new Date(),
    };

    this.players.set(id, player);
    // a guest session has a lifetime when the caller gives one (ttlHours); without one it never expires here, as before
    const expiresAt = Number.isFinite(ttlHours) && ttlHours > 0 ? new Date(Date.now() + Math.round(ttlHours) * 3600 * 1000) : null;
    this.sessions.set(hash, { playerId: id, createdAt: new Date(), revokedAt: null, expiresAt });

    return { player: { ...player }, rawToken };
  }

  async updateProfile(playerId, { displayName, avatar }) {
    const player = this.players.get(playerId);
    if (!player) return null;
    if (displayName) player.display_name = displayName;
    if (avatar) player.avatar = avatar;
    player.last_seen_at = new Date();
    return { ...player };
  }

  async touch(playerId) {
    const player = this.players.get(playerId);
    if (player) player.last_seen_at = new Date();
  }
}

const memoryStore = new MemoryPlayerStore();

/**
 * Authenticate a player from their raw bearer token.
 * Returns the player record or null if invalid or revoked.
 */
/** How long a session lasts, in days (AUTH_SESSION_TTL_DAYS). Shared by login and guest sessions. */
function sessionTtlDays() {
  const n = Number(process.env.AUTH_SESSION_TTL_DAYS);
  return Number.isFinite(n) && n > 0 ? n : 30;
}

/** Every session token is 32 random bytes in hex. Anything else is refused before the database is asked. */
const SESSION_TOKEN_RE = /^[a-f0-9]{64}$/;
function isWellFormedToken(rawToken) {
  return typeof rawToken === 'string' && SESSION_TOKEN_RE.test(rawToken);
}

async function authenticateToken(rawToken) {
  if (!isWellFormedToken(rawToken)) return null;

  if (!db.hasDatabase()) {
    return memoryStore.getPlayerByToken(rawToken);
  }

  const tokenHash = hashToken(rawToken);
  const sql = `
    SELECT p.id, p.username, p.display_name, p.avatar, p.is_anonymous, p.role, p.created_at, p.last_seen_at, p.welcomed_at, p.release_seen, p.hat, p.outfit
    FROM auth_sessions s
    JOIN players p ON s.player_id = p.id
    WHERE s.token_hash = $1
      AND s.revoked_at IS NULL
      AND s.expires_at > NOW()
      AND p.suspended_at IS NULL
    LIMIT 1;
  `;

  // A database failure must not look like "unknown token": the caller would then create a brand-new
  // identity for a returning player. So errors are thrown (null means the token is really invalid).
  const res = await db.query(sql, [tokenHash]);
  if (res.rows.length === 0) return null;

  const player = res.rows[0];
  // Not awaited: auth must not wait on the database write (a stalled write must not stall every request).
  recordVisit(player.id);

  return player;
}

/**
 * Records a visit for a signed-in request: last_seen_at moves to now. A return after a 30-minute gap starts a visit: the old
 * last_seen_at becomes previous_seen_at and the visit starts now. Idempotent within a visit, so it is safe to call twice.
 * Returns a promise that resolves when the write has finished (a failure is ignored).
 */
function recordVisit(playerId) {
  return db.query(`UPDATE players SET
    previous_seen_at = CASE WHEN last_seen_at < NOW() - INTERVAL '30 minutes' THEN last_seen_at ELSE previous_seen_at END,
    visit_started_at = CASE WHEN last_seen_at < NOW() - INTERVAL '30 minutes' THEN NOW() ELSE visit_started_at END,
    last_seen_at = NOW() WHERE id = $1`, [playerId]).catch(() => {});
}

/**
 * Create a new anonymous player account with a secure session bearer token.
 */
async function createAnonymousPlayer({ displayName, avatar, ttlHours, trialKey }) {
  if (!db.hasDatabase()) {
    return memoryStore.createAnonymousPlayer({ displayName, avatar, ttlHours });
  }
  // a guest session has its own, shorter lifetime (GUEST_SESSION_TTL_HOURS, lib/guestPolicy.js)
  const ttl = Number.isFinite(ttlHours) && ttlHours > 0 ? `${Math.round(ttlHours)} hours` : `${sessionTtlDays()} days`;

  const rawToken = generateToken();
  const tokenHash = hashToken(rawToken);

  return db.withTransaction(async (client) => {
    const playerRes = await client.query(
      `INSERT INTO players (display_name, avatar, is_anonymous, guest_trial_key)
       VALUES ($1, $2, TRUE, $3)
       RETURNING id, username, display_name, avatar, is_anonymous, created_at, last_seen_at`,
      [String(displayName || 'Guest').slice(0, 32), avatar || '🧙', trialKey || null]
    );

    const player = playerRes.rows[0];

    // the session expires after the guest lifetime (ttlHours) or, when none is given, like any other session (AUTH_SESSION_TTL_DAYS, default 30 days)
    await client.query(
      `INSERT INTO auth_sessions (player_id, token_hash, expires_at)
       VALUES ($1, $2, NOW() + $3::interval)`,
      [player.id, tokenHash, ttl]
    );

    return { player, rawToken };
  });
}

/** True when someone who was around in the last week already uses this display name (case-insensitive). */
async function displayNameInUse(name) {
  if (!db.hasDatabase()) return false;
  const r = await db.query(
    `SELECT 1 FROM players WHERE LOWER(display_name) = LOWER($1) AND last_seen_at > NOW() - INTERVAL '7 days' LIMIT 1`,
    [String(name)]
  );
  return r.rows.length > 0;
}

/**
 * Update a player's display name or avatar.
 */
async function updateProfile(playerId, { displayName, avatar }) {
  if (!db.hasDatabase()) {
    return memoryStore.updateProfile(playerId, { displayName, avatar });
  }

  try {
    const res = await db.query(
      `UPDATE players
       SET display_name = COALESCE($2, display_name),
           avatar = COALESCE($3, avatar),
           last_seen_at = NOW()
       WHERE id = $1
       RETURNING id, username, display_name, avatar, is_anonymous, created_at, last_seen_at`,
      [playerId, displayName || null, avatar || null]
    );
    return res.rows[0] || null;
  } catch (err) {
    console.error('[db:players] Error updating profile:', err.message);
    return null;
  }
}

async function updateLastSeen(playerId) {
  if (!db.hasDatabase()) return memoryStore.touch(playerId);
  await db.query('UPDATE players SET last_seen_at = NOW() WHERE id = $1', [playerId]);
}

/** Tests only: see MemoryPlayerStore.promoteToAccount. Memory mode has no sign-up, so a test account starts as an anonymous row. */
function memoryPromoteToAccount(playerId, username) { return memoryStore.promoteToAccount(playerId, username); }

module.exports = {
  memoryPromoteToAccount,
  hashToken,
  generateToken,
  isWellFormedToken,
  sessionTtlDays,
  revokeMemoryToken,
  authenticateToken,
  recordVisit,
  createAnonymousPlayer,
  displayNameInUse,
  updateProfile,
  updateLastSeen,
};
