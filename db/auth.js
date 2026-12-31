'use strict';
const crypto = require('crypto');
const passwordPolicy = require('../public/password-policy');
const db = require('./pool');
const dbPlayers = require('./players');
const argon2 = require('@node-rs/argon2');

/** An error whose message is safe to show to the person using the form. Anything else is a server fault (500). */
class AuthError extends Error {
  constructor(message, status = 400, extra = {}) {
    super(message);
    this.name = 'AuthError';
    this.status = status;
    Object.assign(this, extra);
  }
}

/** Told only to somebody who has proved the account is theirs (the right password, or Google): the reason the owner typed, as the terms promise. */
function suspendedError(reason) {
  return new AuthError(`This account is suspended.${reason ? ` Reason: ${reason}` : ''}`, 403);
}

const TOKEN_BYTES = 32;
const positive = (v, fallback) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : fallback);
const sessionTtlDays = () => dbPlayers.sessionTtlDays();
const verifyTtlMin = () => positive(process.env.AUTH_VERIFY_TTL_MIN, 60 * 24);
const resetTtlMin = () => positive(process.env.AUTH_RESET_TTL_MIN, 30);
// Every registered account verifies its e-mail before it can join a table. Guests play without an account and are not affected.
// There is no switch: the old REQUIRE_EMAIL_VERIFICATION setting is ignored.
const isEmailVerificationRequired = () => true;
const PROVIDER_EMAIL = 'email';
const USERNAME_RE = /^[a-z0-9_]{3,24}$/;

// Used when an email does not exist: we still run Argon2 verify to keep timing close.
const DUMMY_HASH = '$argon2id$v=19$m=19456,t=2,p=1$0GgPfIM9MqfotBF5KfEh/g$iKR5A2M4Km8CSdX6Fc09pcaBzicf93q7FCwHRzpAHKo';

const isEmail = (s) => typeof s === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s.trim()) && s.trim().length <= 320;
const normEmail = (s) => String(s || '').trim().toLowerCase();
const cleanName = (s) => String(s || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 32) || 'Player';
const cleanAvatar = (s) => String(s || '').slice(0, 16) || '🧙';
const normUsername = (s) => String(s || '').trim().toLowerCase();
const isUsername = (u) => USERNAME_RE.test(u);
const hashToken = (raw) => crypto.createHash('sha256').update(String(raw)).digest('hex');
const newRawToken = () => crypto.randomBytes(TOKEN_BYTES).toString('hex');
const expiresAt = (mins) => new Date(Date.now() + mins * 60 * 1000);

function makeSessionResult(player, rawToken) {
  return {
    token: rawToken,
    player: {
      id: player.id,
      username: player.username || null,
      display_name: player.display_name,
      avatar: player.avatar,
      created_at: player.created_at,
      email: player.email || null,
      email_verified: Boolean(player.email_verified_at),
    },
  };
}

async function hashPassword(password) {
  return argon2.hash(String(password)); // default: Argon2id (OWASP baseline)
}

async function verifyPassword(hash, password) {
  try {
    return await argon2.verify(String(hash), String(password));
  } catch {
    return false;
  }
}

async function revokeSession(rawToken) {
  if (!dbPlayers.isWellFormedToken(rawToken)) return false; // refused before any lookup
  if (!db.hasDatabase()) return dbPlayers.revokeMemoryToken(rawToken);
  const tokenHash = hashToken(rawToken);
  const res = await db.query('UPDATE auth_sessions SET revoked_at = NOW() WHERE token_hash = $1 AND revoked_at IS NULL', [tokenHash]);
  return res.rowCount > 0;
}

async function revokeAllSessionsForCurrent(rawToken, rawDevice = null) {
  const hasSession = dbPlayers.isWellFormedToken(rawToken);
  const hasDevice = dbPlayers.isWellFormedToken(rawDevice);
  if (!db.hasDatabase() || (!hasSession && !hasDevice)) return { revoked: 0 };
  const tokenHash = hasSession ? hashToken(rawToken) : null;
  const deviceHash = hasDevice ? hashToken(rawDevice) : null;
  // The account of this browser's active session; when that session was already retired by another tab, the account of
  // its active trusted device. "Sign out everywhere" still ends that device.
  const ownerOf = async (client) => {
    const s = await client.query(
      `SELECT player_id FROM auth_sessions WHERE token_hash = $1 AND revoked_at IS NULL AND expires_at > NOW() LIMIT 1`,
      [tokenHash]
    );
    if (s.rows.length) return s.rows[0].player_id;
    const d = await client.query(
      `SELECT player_id FROM auth_devices WHERE token_hash = $1 AND revoked_at IS NULL AND expires_at > NOW() LIMIT 1`,
      [deviceHash]
    );
    return d.rows.length ? d.rows[0].player_id : null;
  };
  return db.withTransaction(async (client) => {
    const found = await ownerOf(client);
    if (!found) return { revoked: 0 };
    await client.query('SELECT 1 FROM players WHERE id = $1 FOR UPDATE', [found]);
    // the credential is checked again under the account lock: it may have been ended since the lookup above
    if ((await ownerOf(client)) !== found) return { revoked: 0 };
    const out = await client.query('UPDATE auth_sessions SET revoked_at = NOW() WHERE player_id = $1 AND revoked_at IS NULL', [found]);
    await client.query('UPDATE auth_devices SET revoked_at = NOW() WHERE player_id = $1 AND revoked_at IS NULL', [found]);
    await client.query('DELETE FROM push_subscriptions WHERE player_id = $1', [found]); // no device keeps getting the account's notifications
    return { revoked: out.rowCount, playerId: found };
  });
}

async function readSessionFromCookie(rawToken) {
  if (!dbPlayers.isWellFormedToken(rawToken)) return null;
  if (!db.hasDatabase()) {
    const player = await dbPlayers.authenticateToken(rawToken); // memory mode: the session lives in this process
    return player ? { player_id: player.id } : null;
  }
  const tokenHash = hashToken(rawToken);
  const r = await db.query(
    `SELECT player_id
     FROM auth_sessions
     WHERE token_hash = $1
       AND revoked_at IS NULL
       AND expires_at > NOW()
     LIMIT 1`,
    [tokenHash]
  );
  return r.rows[0] || null;
}

/**
 * Single active session per account. The player row is locked first so two simultaneous logins queue up, every earlier
 * session is revoked, and only then is the new one inserted. The partial unique index in migration 006 is the backstop:
 * even a code path that forgets this cannot leave two active sessions.
 */
async function createSession(client, playerId, deviceId = null, ended = null) {
  const raw = newRawToken();
  const tokenHash = hashToken(raw);
  const ttlDays = sessionTtlDays();
  await client.query('SELECT 1 FROM players WHERE id = $1 FOR UPDATE', [playerId]);
  // `ended` (when given) collects the sessions this one retires, so their open sockets can be closed by hash
  const retired = await client.query('UPDATE auth_sessions SET revoked_at = NOW() WHERE player_id = $1 AND revoked_at IS NULL RETURNING player_id, token_hash', [playerId]);
  if (ended) ended.push(...retired.rows);
  await client.query(
    'INSERT INTO auth_sessions (player_id, token_hash, expires_at, device_id) VALUES ($1, $2, NOW() + ($3::text || \' days\')::interval, $4)',
    [playerId, tokenHash, String(ttlDays), deviceId]
  );
  return raw;
}

async function issueEmailToken(client, { playerId, purpose, email, ttlMinutes }) {
  const raw = newRawToken();
  const tokenHash = hashToken(raw);
  await client.query(
    `INSERT INTO auth_email_tokens (player_id, purpose, email, token_hash, expires_at)
     VALUES ($1, $2, $3, $4, $5)`,
    [playerId, purpose, normEmail(email), tokenHash, expiresAt(ttlMinutes)]
  );
  return raw;
}

async function registerEmail({ email, username, password, displayName, avatar, adultConfirmed }) {
  if (!db.hasDatabase()) throw new AuthError('Email authentication requires PostgreSQL (set DATABASE_URL).', 503);
  if (!isEmail(email)) throw new AuthError('Please enter a valid email address.');
  // The beta is for adults only. Only an explicit true counts; no date of birth is asked for or stored.
  if (adultConfirmed !== true) throw new AuthError('You must confirm that you are 18 or older to create an account.', 400);
  const e = normEmail(email);
  const u = normUsername(username);
  if (!isUsername(u)) throw new AuthError('Username must be 3-24 chars: lowercase letters, numbers, underscore.');
  // checked against the values that will be stored (trimmed, lowercased), so surrounding spaces cannot slip a name past the rule
  const weak = passwordPolicy.check(password, { email: e, username: u });
  if (weak) throw new AuthError(weak, 400);

  const pwHash = await hashPassword(password);

  try {
    return await db.withTransaction(async (client) => {
      // The username is checked first, for every address: whether it is taken must not depend on whether the email has an account.
      const existsUsername = await client.query('SELECT 1 FROM players WHERE LOWER(username) = LOWER($1) LIMIT 1', [u]);
      if (existsUsername.rows.length) throw new AuthError('This username is already taken.');

      // Not an error: the route answers exactly as it does for a new account, so the response cannot reveal that the address is taken.
      const existsEmail = await client.query('SELECT 1 FROM auth_identities WHERE provider = $1 AND provider_user_id = $2 LIMIT 1', [PROVIDER_EMAIL, e]);
      if (existsEmail.rows.length) return { alreadyRegistered: true, email: e };

      const p = await client.query(
        `INSERT INTO players (username, display_name, avatar, is_anonymous, adult_confirmed_at)
         VALUES ($1, $2, $3, FALSE, NOW())
         RETURNING id, username, display_name, avatar, created_at`,
        [u, cleanName(displayName), cleanAvatar(avatar)]
      );
      const player = p.rows[0];

      await client.query(
        `INSERT INTO auth_identities (player_id, provider, provider_user_id, email, password_hash)
         VALUES ($1, $2, $3, $4, $5)`,
        [player.id, PROVIDER_EMAIL, e, e, pwHash]
      );

      const verifyToken = await issueEmailToken(client, {
        playerId: player.id,
        purpose: 'verify_email',
        email: e,
        ttlMinutes: verifyTtlMin(),
      });

      // No session is created here. Registration never signs anyone in: the player verifies the email, then logs in.
      const { player: publicPlayer } = makeSessionResult(player, null);
      return { player: publicPlayer, verifyToken, email: e, username: u };
    });
  } catch (err) {
    if (err && (err.code === '23505' || /already exists/i.test(err.message || ''))) {
      if ((err.constraint || '').includes('username') || /username/i.test(err.message || '')) {
        throw new AuthError('This username is already taken.');
      }
      // a concurrent registration for the same address won the race: same generic answer
      return { alreadyRegistered: true, email: e };
    }
    if (err && err.code === '23514') throw new AuthError('Username must be 3-24 chars: lowercase letters, numbers, underscore.');
    throw err;
  }
}

/**
 * A guest becomes an account in two steps, so the upgrade route cannot be used to find out who has an account, and nothing
 * about the guest changes until the owner of the address has proven it.
 *
 * Step 1, requestGuestUpgrade: checks the details and stores them as a pending upgrade with a one-time link. An address that
 * already has an account gets no pending row; the caller answers the same way either way.
 * Step 2, completeGuestUpgrade (from the e-mail link): the guest's own player row becomes the account, in place, with the same
 * id, so every match and friend stays attached and nothing is copied. The e-mail is verified at that moment, so the account is
 * never left unverified. The guest's session token is kept, so the game in progress is not interrupted.
 */
async function requestGuestUpgrade({ playerId, email, username, password, adultConfirmed, displayName }) {
  if (!db.hasDatabase()) throw new AuthError('Creating an account requires PostgreSQL (set DATABASE_URL).', 503);
  if (!isEmail(email)) throw new AuthError('Please enter a valid email address.');
  if (adultConfirmed !== true) throw new AuthError('You must confirm that you are 18 or older to create an account.', 400);
  const e = normEmail(email);
  const u = normUsername(username);
  if (!isUsername(u)) throw new AuthError('Username must be 3-24 chars: lowercase letters, numbers, underscore.');
  const weak = passwordPolicy.check(password, { email: e, username: u });
  if (weak) throw new AuthError(weak, 400);
  // the display name is optional text; anything else is refused before any work (String() would coerce objects)
  if (displayName !== undefined && displayName !== null && typeof displayName !== 'string') throw new AuthError('Display name must be text.', 400);
  const pwHash = await hashPassword(password);

  try {
    return await db.withTransaction(async (client) => {
      // lock the guest's row so two requests from one guest cannot interleave (completeGuestUpgrade locks in the same order)
      const g = await client.query('SELECT id FROM players WHERE id = $1 AND is_anonymous = TRUE AND suspended_at IS NULL FOR UPDATE', [playerId]);
      if (!g.rows.length) throw new AuthError('Only a guest can create an account this way.', 403);
      const existsUsername = await client.query('SELECT 1 FROM players WHERE LOWER(username) = LOWER($1) LIMIT 1', [u]);
      if (existsUsername.rows.length) throw new AuthError('This username is already taken.');
      // one pending request per guest: a new request replaces the earlier link
      await client.query('DELETE FROM guest_upgrades WHERE player_id = $1', [playerId]);
      const existsEmail = await client.query('SELECT 1 FROM auth_identities WHERE provider = $1 AND provider_user_id = $2 LIMIT 1', [PROVIDER_EMAIL, e]);
      if (existsEmail.rows.length) return { pending: false, alreadyRegistered: true, email: e };

      const raw = dbPlayers.generateToken();
      // the name the guest chose on the account step; blank keeps the current name (applied when the link is used)
      const name = typeof displayName === 'string' && displayName.trim() ? cleanName(displayName) : null;
      await client.query(
        `INSERT INTO guest_upgrades (player_id, email, username, password_hash, token_hash, expires_at, display_name)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [playerId, e, u, pwHash, hashToken(raw), expiresAt(verifyTtlMin()), name]
      );
      return { pending: true, alreadyRegistered: false, verifyToken: raw, email: e, username: u };
    });
  } catch (err) {
    if (err instanceof AuthError) throw err;
    if (err && err.code === '23505' && /username/i.test(`${err.constraint || ''} ${err.message || ''}`)) throw new AuthError('This username is already taken.');
    throw err;
  }
}

const UPGRADE_CHANGED = 'That username or email address was taken before you confirmed. Start the account step again with a different one.';

/**
 * Step 2, from the e-mail link. Returns null when the token is not a pending guest upgrade (the caller then treats it as an
 * ordinary e-mail verification). Otherwise returns { upgraded: true, playerId, username }, or { upgraded: false, error } when
 * the link can no longer be used. The link is single-use: it is removed whatever the outcome.
 */
async function completeGuestUpgrade(rawToken) {
  if (!db.hasDatabase()) return null;
  if (!rawToken || typeof rawToken !== 'string') return null;
  const tokenHash = hashToken(rawToken);
  try {
    return await db.withTransaction(async (client) => {
      // lock order matches requestGuestUpgrade: the guest's row first, then the pending request
      const owner = await client.query('SELECT player_id FROM guest_upgrades WHERE token_hash = $1', [tokenHash]);
      if (!owner.rows.length) return null;
      await client.query('SELECT id FROM players WHERE id = $1 FOR UPDATE', [owner.rows[0].player_id]);
      const found = await client.query(
        `SELECT id, player_id, email, username, password_hash, display_name, (expires_at > NOW()) AS live
           FROM guest_upgrades WHERE token_hash = $1 FOR UPDATE`,
        [tokenHash]
      );
      if (!found.rows.length) return null; // already used, or removed meanwhile
      const pending = found.rows[0];
      await client.query('DELETE FROM guest_upgrades WHERE id = $1', [pending.id]);
      if (!pending.live) return { upgraded: false, error: 'This link has expired. Start the account step again from the game.' };

      const guest = await client.query('SELECT 1 FROM players WHERE id = $1 AND is_anonymous = TRUE AND suspended_at IS NULL', [pending.player_id]);
      if (!guest.rows.length) return { upgraded: false, error: 'This link can no longer be used.' };
      const takenUsername = await client.query('SELECT 1 FROM players WHERE LOWER(username) = LOWER($1) LIMIT 1', [pending.username]);
      const takenEmail = await client.query('SELECT 1 FROM auth_identities WHERE provider = $1 AND provider_user_id = $2 LIMIT 1', [PROVIDER_EMAIL, pending.email]);
      if (takenUsername.rows.length || takenEmail.rows.length) return { upgraded: false, error: UPGRADE_CHANGED };

      const p = await client.query(
        `UPDATE players SET username = $2, is_anonymous = FALSE, adult_confirmed_at = NOW(), last_seen_at = NOW(),
                display_name = COALESCE($3, display_name), guest_trial_key = NULL
         WHERE id = $1
         RETURNING id, username, display_name`,
        [pending.player_id, pending.username, pending.display_name]
      );
      // the session the guest has now was short (the guest lifetime); the account gets the normal session length
      await client.query(
        `UPDATE auth_sessions SET expires_at = NOW() + ($2::text || ' days')::interval
         WHERE player_id = $1 AND revoked_at IS NULL AND expires_at > NOW()`,
        [p.rows[0].id, String(sessionTtlDays())]
      );
      await client.query(
        `INSERT INTO auth_identities (player_id, provider, provider_user_id, email, password_hash, email_verified_at)
         VALUES ($1, $2, $3, $3, $4, NOW())`,
        [p.rows[0].id, PROVIDER_EMAIL, pending.email, pending.password_hash]
      );
      return { upgraded: true, playerId: p.rows[0].id, username: p.rows[0].username, displayName: p.rows[0].display_name };
    });
  } catch (err) {
    if (err && err.code === '23505') {
      // lost a race for the name or address: the link is gone with the attempt
      await db.query('DELETE FROM guest_upgrades WHERE token_hash = $1', [tokenHash]).catch(() => {});
      return { upgraded: false, error: UPGRADE_CHANGED };
    }
    throw err;
  }
}

async function checkUsernameAvailability({ username }) {
  if (!db.hasDatabase()) return { available: false, reason: 'requires_postgres' };
  const u = normUsername(username);
  if (!isUsername(u)) return { available: false, reason: 'invalid' };
  const r = await db.query('SELECT 1 FROM players WHERE LOWER(username) = LOWER($1) LIMIT 1', [u]);
  return { available: r.rows.length === 0, username: u };
}

async function loginEmail({ email, password, rememberDevice = false, userAgent = '', replaceDevice = null }) {
  if (!db.hasDatabase()) throw new AuthError('Email authentication requires PostgreSQL (set DATABASE_URL).', 503);
  if (!isEmail(email) || typeof password !== 'string') throw new AuthError('Invalid email or password.', 401);

  // Argon2 takes tens of milliseconds: do it without holding a database connection or transaction open.
  let r;
  try {
    r = await db.query(
      `SELECT p.id, p.username, p.display_name, p.avatar, p.created_at, p.suspended_at, p.suspended_reason,
              i.password_hash, i.email, i.email_verified_at
       FROM auth_identities i
       JOIN players p ON p.id = i.player_id
       WHERE i.provider = $1 AND i.provider_user_id = $2
       LIMIT 1`,
      [PROVIDER_EMAIL, normEmail(email)]
    );
  } catch (err) {
    if (db.isTransientConnectionError(err)) {
      throw new AuthError('Sign-in is temporarily unavailable. Please try again.', 503, { retryable: true });
    }
    throw err;
  }
  if (!r.rows.length) {
    await verifyPassword(DUMMY_HASH, password); // keep the timing close to a real check
    throw new AuthError('Invalid email or password.', 401);
  }
  const row = r.rows[0];
  if (!(await verifyPassword(row.password_hash, password))) throw new AuthError('Invalid email or password.', 401);
  if (row.suspended_at) throw suspendedError(row.suspended_reason);

  // Re-check under the account lock, the same lock a password reset takes. A reset that committed while this login was
  // checking the old password has changed the stored hash by now, so no session is issued for a password that no longer works.
  // The device this browser is replacing may belong to another account (a shared browser). Its owner is looked up here, then
  // locked in the same sorted-id order as the signing-in account, so two sign-ins that replace each other's devices cannot deadlock.
  const replacedOwner = dbPlayers.isWellFormedToken(replaceDevice)
    ? ((await db.query('SELECT player_id FROM auth_devices WHERE token_hash = $1', [hashToken(replaceDevice)])).rows[0] || {}).player_id || null
    : null;
  const token = await db.withTransaction(async (client) => {
    const lockIds = [...new Set([row.id, replacedOwner].filter(Boolean))].sort();
    const locked = new Map();
    for (const id of lockIds) {
      locked.set(id, (await client.query('SELECT suspended_at, suspended_reason FROM players WHERE id = $1 FOR UPDATE', [id])).rows[0]);
    }
    // a suspension that committed during the password check has already revoked the older sessions: issue none
    if (locked.get(row.id) && locked.get(row.id).suspended_at) throw suspendedError(locked.get(row.id).suspended_reason);
    const now = await client.query(
      'SELECT password_hash FROM auth_identities WHERE player_id = $1 AND provider = $2 AND provider_user_id = $3',
      [row.id, PROVIDER_EMAIL, normEmail(email)]
    );
    if (!now.rows.length || now.rows[0].password_hash !== row.password_hash) throw new AuthError('Invalid email or password.', 401);
    // the device the browser sent is retired in this same transaction: its old token stops working with the new sign-in
    const revoked = []; // the sessions this sign-in ended (possibly another account's): the route closes their sockets
    if (dbPlayers.isWellFormedToken(replaceDevice)) {
      const old = await client.query('UPDATE auth_devices SET revoked_at = NOW() WHERE token_hash = $1 AND revoked_at IS NULL RETURNING id', [hashToken(replaceDevice)]);
      // sessions started from the replaced device end with it, whichever account they belong to
      for (const d of old.rows) {
        const r = await client.query('UPDATE auth_sessions SET revoked_at = NOW() WHERE device_id = $1 AND revoked_at IS NULL RETURNING player_id, token_hash', [d.id]);
        revoked.push(...r.rows);
      }
    }
    // the new trusted device is issued under the same lock, so a reset, sign-out or suspension cannot slip in between;
    // the session is linked to it, so ending that device later ends this session too
    const device = rememberDevice ? await insertDevice(client, row.id, userAgent) : null;
    const session = await createSession(client, row.id, device ? device.id : null, revoked);
    return { session, device: device ? device.raw : null, revoked: revoked.map((r) => ({ playerId: r.player_id, tokenHash: r.token_hash })) };
  });
  const result = makeSessionResult(row, token.session);
  if (token.device) result.device = token.device;
  result.revokedSessions = token.revoked; // read by the login route only; never sent to the browser
  return result;
}

async function resendVerification({ email }) {
  if (!db.hasDatabase()) throw new AuthError('Email authentication requires PostgreSQL (set DATABASE_URL).', 503);
  const e = normEmail(email);
  if (!isEmail(e)) return { ok: true }; // do not leak which emails exist

  return db.withTransaction(async (client) => {
    const r = await client.query(
      `SELECT i.player_id, i.email_verified_at
       FROM auth_identities i
       WHERE i.provider = $1 AND i.provider_user_id = $2
       LIMIT 1`,
      [PROVIDER_EMAIL, e]
    );
    if (!r.rows.length || r.rows[0].email_verified_at) return { ok: true };

    const verifyToken = await issueEmailToken(client, {
      playerId: r.rows[0].player_id,
      purpose: 'verify_email',
      email: e,
      ttlMinutes: verifyTtlMin(),
    });
    return { ok: true, verifyToken, email: e };
  });
}

async function verifyEmailToken(rawToken) {
  if (!db.hasDatabase()) throw new AuthError('Email authentication requires PostgreSQL (set DATABASE_URL).', 503);
  if (!rawToken || typeof rawToken !== 'string') throw new AuthError('Invalid verification token.');
  const tokenHash = hashToken(rawToken);

  return db.withTransaction(async (client) => {
    // Take the account's row lock before any token or identity changes. db/unverifiedCleanup.js takes the same lock (with
    // SKIP LOCKED) before it deletes an unverified account, so verification and cleanup of one account cannot interleave:
    // an account being verified is skipped by cleanup, and a verification that waits behind cleanup finds the account gone.
    const owner = await client.query(`SELECT player_id FROM auth_email_tokens WHERE token_hash = $1 AND purpose = 'verify_email' LIMIT 1`, [tokenHash]);
    if (!owner.rows.length) throw new AuthError('Invalid verification token.');
    const locked = await client.query(`SELECT id FROM players WHERE id = $1 FOR UPDATE`, [owner.rows[0].player_id]);
    if (!locked.rows.length) throw new AuthError('Invalid verification token.'); // the account was removed while this link waited

    const use = await client.query(
      `UPDATE auth_email_tokens
         SET used_at = NOW()
       WHERE token_hash = $1
         AND purpose = 'verify_email'
         AND used_at IS NULL
         AND expires_at > NOW()
       RETURNING player_id, email`,
      [tokenHash]
    );
    if (!use.rows.length) {
      const reason = await client.query(
        `SELECT used_at, expires_at
         FROM auth_email_tokens
         WHERE token_hash = $1 AND purpose = 'verify_email'
         LIMIT 1`,
        [tokenHash]
      );
      if (!reason.rows.length) throw new AuthError('Invalid verification token.');
      if (reason.rows[0].used_at) throw new AuthError('This verification link has already been used.');
      throw new AuthError('This verification link has expired.');
    }

    // The token names the account it was issued for. Mark that account's identity; if no row matches, throw so the
    // transaction rolls back and the link is NOT spent on nothing.
    const t = use.rows[0];
    const marked = await client.query(
      `UPDATE auth_identities
       SET email_verified_at = COALESCE(email_verified_at, NOW())
       WHERE player_id = $1 AND provider = $2 AND provider_user_id = $3`,
      [t.player_id, PROVIDER_EMAIL, normEmail(t.email)]
    );
    if (marked.rowCount !== 1) throw new AuthError('Invalid verification token.');
    return { ok: true };
  });
}

async function requestPasswordReset({ email }) {
  if (!db.hasDatabase()) throw new AuthError('Email authentication requires PostgreSQL (set DATABASE_URL).', 503);
  const e = normEmail(email);
  if (!isEmail(e)) return { ok: true };

  return db.withTransaction(async (client) => {
    const r = await client.query(
      `SELECT i.player_id, i.email_verified_at
       FROM auth_identities i
       WHERE i.provider = $1 AND i.provider_user_id = $2
       LIMIT 1`,
      [PROVIDER_EMAIL, e]
    );
    if (!r.rows.length || !r.rows[0].email_verified_at) return { ok: true }; // only verified accounts reset

    const resetToken = await issueEmailToken(client, {
      playerId: r.rows[0].player_id,
      purpose: 'password_reset',
      email: e,
      ttlMinutes: resetTtlMin(),
    });
    return { ok: true, resetToken, email: e };
  });
}

async function resetPassword({ token, newPassword }) {
  if (!db.hasDatabase()) throw new AuthError('Email authentication requires PostgreSQL (set DATABASE_URL).', 503);
  const weak = passwordPolicy.check(newPassword);
  if (weak) throw new AuthError(weak, 400);
  if (!token || typeof token !== 'string') throw new AuthError('Invalid reset token.');

  const tokenHash = hashToken(token);
  const pwHash = await hashPassword(newPassword);

  const reasonFor = async (client) => {
    const reason = await client.query(
      `SELECT used_at, expires_at
       FROM auth_email_tokens
       WHERE token_hash = $1 AND purpose = 'password_reset'
       LIMIT 1`,
      [tokenHash]
    );
    if (!reason.rows.length) throw new AuthError('Invalid reset token.');
    if (reason.rows[0].used_at) throw new AuthError('This reset link has already been used.');
    throw new AuthError('This reset link has expired.');
  };

  return db.withTransaction(async (client) => {
    // Lock order matches loginEmail: the account row first, then the token. Find the account without locking the token.
    const peek = await client.query(
      `SELECT player_id FROM auth_email_tokens
       WHERE token_hash = $1 AND purpose = 'password_reset' AND used_at IS NULL AND expires_at > NOW()
       LIMIT 1`,
      [tokenHash]
    );
    if (!peek.rows.length) await reasonFor(client);
    await client.query('SELECT 1 FROM players WHERE id = $1 FOR UPDATE', [peek.rows[0].player_id]);
    const use = await client.query(
      `UPDATE auth_email_tokens
         SET used_at = NOW()
       WHERE token_hash = $1
         AND purpose = 'password_reset'
         AND used_at IS NULL
         AND expires_at > NOW()
       RETURNING player_id, email`,
      [tokenHash]
    );
    if (!use.rows.length) await reasonFor(client); // spent or expired while the account lock was waiting

    const t = use.rows[0];
    // the owner is known now: the password may not contain their username or e-mail name. Throwing rolls the token back to unused.
    const owner = await client.query('SELECT username FROM players WHERE id = $1', [t.player_id]);
    const clash = passwordPolicy.check(newPassword, { email: t.email, username: owner.rows[0] && owner.rows[0].username });
    if (clash) throw new AuthError(clash, 400);
    const identity = await client.query(
      `UPDATE auth_identities
       SET password_hash = $1
       WHERE player_id = $2 AND provider = $3 AND provider_user_id = $4`,
      [pwHash, t.player_id, PROVIDER_EMAIL, t.email]
    );
    // Exactly one identity must change. Otherwise the throw rolls back the token use too, so no link is spent for nothing
    // and the sessions below are not revoked for a password that never changed.
    if (identity.rowCount !== 1) throw new AuthError('This reset link can no longer be used. Request a new one.', 400);
    // any other reset link still out there for this account stops working too
    await client.query(
      `UPDATE auth_email_tokens SET used_at = NOW() WHERE player_id = $1 AND purpose = 'password_reset' AND used_at IS NULL`,
      [t.player_id]
    );
    await client.query('UPDATE auth_sessions SET revoked_at = NOW() WHERE player_id = $1 AND revoked_at IS NULL', [t.player_id]);
    await client.query('UPDATE auth_devices SET revoked_at = NOW() WHERE player_id = $1 AND revoked_at IS NULL', [t.player_id]);
    await client.query('DELETE FROM push_subscriptions WHERE player_id = $1', [t.player_id]); // no device keeps getting the account's notifications
    return { ok: true, playerId: t.player_id };
  });
}

/** The answer for a player whose session a device restore has just started, from the player rather than the token (which a racing restore may already have retired). */
async function sessionInfoForPlayer(playerId) {
  const r = await db.query(
    `SELECT id, username, display_name, avatar, is_anonymous, role, created_at, last_seen_at, welcomed_at, release_seen
     FROM players WHERE id = $1 AND suspended_at IS NULL`,
    [playerId]
  );
  if (!r.rows.length) return { authenticated: false, emailVerified: false, provider: null, email: null, player: null };
  const player = r.rows[0];
  const i = (await db.query(
    `SELECT email, email_verified_at, provider FROM auth_identities WHERE player_id = $1 ORDER BY created_at ASC LIMIT 1`,
    [player.id]
  )).rows[0] || null;
  return { authenticated: true, emailVerified: Boolean(i && i.email_verified_at), provider: i ? i.provider : null, email: i ? i.email : null, player };
}

async function sessionInfo(rawToken) {
  const player = await dbPlayers.authenticateToken(rawToken);
  if (!player || !db.hasDatabase()) {
    return {
      authenticated: Boolean(player),
      emailVerified: false,
      provider: null,
      email: null,
      player,
    };
  }
  const r = await db.query(
    `SELECT email, email_verified_at, provider
     FROM auth_identities
     WHERE player_id = $1
     ORDER BY created_at ASC
     LIMIT 1`,
    [player.id]
  );
  const i = r.rows[0] || null;
  return {
    authenticated: true,
    emailVerified: Boolean(i && i.email_verified_at),
    provider: i ? i.provider : null,
    email: i ? i.email : null,
    player,
  };
}

/** Delete rows nobody can use any more. Safe to run at any time and from several instances. */
/** Stage 20.9: device trust. Pure helpers first, then the functions the routes use. */
const DEVICE_DAYS = 30;
const DEVICE_MAX_AGE_SECONDS = DEVICE_DAYS * 24 * 60 * 60;

/** A short label for the device, from the browser and system only (never the full user agent, never an address). */
function deviceLabel(userAgent) {
  const ua = String(userAgent || '');
  const browser = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox'
    : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Browser';
  const system = /iPhone|iPad/.test(ua) ? 'iOS' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows'
    : /Mac OS X|Macintosh/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : 'unknown system';
  return `${browser} on ${system}`.slice(0, 80);
}

/** Issues a trusted device inside the caller's transaction (which holds the account lock). Returns the token once; only its hash is stored. */
async function insertDevice(client, playerId, userAgent = '') {
  const raw = newRawToken();
  const r = await client.query(
    `INSERT INTO auth_devices (player_id, token_hash, label, expires_at)
     VALUES ($1, $2, $3, NOW() + ($4::text || ' days')::interval)
     RETURNING id`,
    [playerId, hashToken(raw), deviceLabel(userAgent), String(DEVICE_DAYS)]
  );
  return { id: r.rows[0].id, raw };
}

/**
 * Starts a new session from a valid device token, for a registered account that is not suspended. The device is looked up first,
 * then the account is locked (the same lock every sign-in, sign-out, reset and suspension takes), and the device is checked again
 * under that lock. A revocation that committed while this waited therefore wins: no session is issued from it.
 */
async function restoreFromDevice(rawDevice) {
  if (!db.hasDatabase() || !dbPlayers.isWellFormedToken(rawDevice)) return null;
  const tokenHash = hashToken(rawDevice);
  const peek = await db.query(
    'SELECT player_id FROM auth_devices WHERE token_hash = $1 AND revoked_at IS NULL AND expires_at > NOW()',
    [tokenHash]
  );
  if (!peek.rows.length) return null;
  const playerId = peek.rows[0].player_id;
  return db.withTransaction(async (client) => {
    const p = await client.query('SELECT suspended_at, is_anonymous FROM players WHERE id = $1 FOR UPDATE', [playerId]);
    if (!p.rows.length || p.rows[0].suspended_at || p.rows[0].is_anonymous) return null;
    const d = await client.query(
      `SELECT id FROM auth_devices
        WHERE token_hash = $1 AND player_id = $2 AND revoked_at IS NULL AND expires_at > NOW()
        FOR UPDATE`,
      [tokenHash, playerId]
    );
    if (!d.rows.length) return null;
    const deviceId = d.rows[0].id;
    await client.query(
      `UPDATE auth_devices SET last_used_at = NOW(), expires_at = NOW() + ($2::text || ' days')::interval WHERE id = $1`,
      [deviceId, String(DEVICE_DAYS)]
    );
    // two tabs restoring at the same moment: the last one to run keeps its session; the other tab's cookie is refused, and its
    // next request restores again from the same device
    const ended = [];
    const token = await createSession(client, playerId, deviceId, ended); // the older sessions of the account are retired here
    return { token, playerId, device: rawDevice, ended }; // the device token comes back so the cookie's lifetime is renewed too
  });
}

/**
 * Renews a trusted device that belongs to this account and is still valid, on every visit that has a live session. Returns true
 * when it did, so the caller renews the cookie. It needs no account lock: it only extends a row that is already valid, and a
 * revocation that commits first makes the update match nothing.
 */
async function touchDevice(rawDevice, playerId) {
  if (!db.hasDatabase() || !playerId || !dbPlayers.isWellFormedToken(rawDevice)) return false;
  const r = await db.query(
    `UPDATE auth_devices SET last_used_at = NOW(), expires_at = NOW() + ($3::text || ' days')::interval
      WHERE token_hash = $1 AND player_id = $2 AND revoked_at IS NULL AND expires_at > NOW()`,
    [hashToken(rawDevice), playerId, String(DEVICE_DAYS)]
  );
  return r.rowCount > 0;
}

/** The devices an account stays signed in on, the one that asks first. Never a token or its hash. */
async function listDevices(playerId, rawDevice) {
  if (!db.hasDatabase()) return [];
  const hash = dbPlayers.isWellFormedToken(rawDevice) ? hashToken(rawDevice) : '';
  const r = await db.query(
    `SELECT id, label, created_at AS "addedAt", last_used_at AS "usedAt", (token_hash = $2) AS current
       FROM auth_devices WHERE player_id = $1 AND revoked_at IS NULL AND expires_at > NOW()
      ORDER BY current DESC, last_used_at DESC, id LIMIT 30`,
    [playerId, hash]
  );
  return r.rows;
}

/** Ends one device of this account and the sessions started from it, under the account lock. Null when it is not on the account. */
async function forgetDevice(playerId, id) {
  if (!db.hasDatabase() || !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(String(id || ''))) return null;
  return db.withTransaction(async (client) => {
    await client.query('SELECT 1 FROM players WHERE id = $1 FOR UPDATE', [playerId]);
    const d = await client.query('UPDATE auth_devices SET revoked_at = NOW() WHERE id = $1 AND player_id = $2 AND revoked_at IS NULL RETURNING id', [id, playerId]);
    if (!d.rows.length) return null;
    const s = await client.query('UPDATE auth_sessions SET revoked_at = NOW() WHERE device_id = $1 AND revoked_at IS NULL RETURNING token_hash', [id]);
    return { revoked: s.rows.map((r) => r.token_hash) };
  });
}

/** Ends this browser's sign-in: its session and its trusted device, in one transaction, under the account lock(s). */
async function endCurrentSession({ sessionToken, deviceToken }) {
  if (!db.hasDatabase()) { await revokeSession(sessionToken); return { signedOut: false, revoked: [] }; }
  const sessionHash = dbPlayers.isWellFormedToken(sessionToken) ? hashToken(sessionToken) : null;
  const deviceHash = dbPlayers.isWellFormedToken(deviceToken) ? hashToken(deviceToken) : null;
  return db.withTransaction(async (client) => {
    const owners = await client.query(
      `SELECT player_id FROM auth_sessions WHERE token_hash = $1
       UNION
       SELECT player_id FROM auth_devices WHERE token_hash = $2
       ORDER BY player_id`,
      [sessionHash, deviceHash]
    );
    for (const { player_id: id } of owners.rows) await client.query('SELECT 1 FROM players WHERE id = $1 FOR UPDATE', [id]);
    const revoked = [];
    if (sessionHash) {
      const r = await client.query('UPDATE auth_sessions SET revoked_at = NOW() WHERE token_hash = $1 AND revoked_at IS NULL RETURNING player_id, token_hash', [sessionHash]);
      revoked.push(...r.rows);
    }
    if (deviceHash) {
      // sessions started from this browser's trusted device end with it, even one a racing restore created after this request began
      const dev = await client.query('SELECT id FROM auth_devices WHERE token_hash = $1', [deviceHash]);
      if (dev.rows.length) {
        const r = await client.query('UPDATE auth_sessions SET revoked_at = NOW() WHERE device_id = $1 AND revoked_at IS NULL RETURNING player_id, token_hash', [dev.rows[0].id]);
        revoked.push(...r.rows);
      }
      await client.query('UPDATE auth_devices SET revoked_at = NOW() WHERE token_hash = $1 AND revoked_at IS NULL', [deviceHash]);
    }
    // the callers close the sockets of exactly these sessions (their hashes), not of the account's other sessions
    return {
      signedOut: owners.rows.length > 0,
      revoked: revoked.map((r) => ({ playerId: r.player_id, tokenHash: r.token_hash })),
    };
  });
}

async function purgeExpired() {
  if (!db.hasDatabase()) return { rateLimits: 0, tokens: 0, sessions: 0, guests: 0, upgrades: 0 };
  // trusted devices that ended or expired more than 30 days ago are removed
  await db.query("DELETE FROM auth_devices WHERE expires_at < NOW() - INTERVAL '30 days' OR revoked_at < NOW() - INTERVAL '30 days'");
  const run = async (sql) => (await db.query(sql)).rowCount;
  return {
    rateLimits: await run("DELETE FROM auth_rate_limits WHERE window_start < NOW() - INTERVAL '1 day'"),
    tokens: await run("DELETE FROM auth_email_tokens WHERE expires_at < NOW() - INTERVAL '7 days' OR used_at < NOW() - INTERVAL '7 days'"),
    // migration 011 revoked the legacy rows that had no expiry; revoked rows are removed here after 30 days like the rest
    sessions: await run("DELETE FROM auth_sessions WHERE (expires_at IS NOT NULL AND expires_at < NOW() - INTERVAL '7 days') OR revoked_at < NOW() - INTERVAL '30 days'"),
    // A guest with no live session has ended: its temporary account is removed. Its finished games stay in the match
    // records (match_players.player_id becomes NULL). A guest that has an account now (is_anonymous = FALSE) is never touched.
    // a pending guest upgrade is removed a day after its link ended (a used link is removed at once)
    upgrades: await run("DELETE FROM guest_upgrades WHERE expires_at < NOW() - INTERVAL '1 day'"),
    guests: await db.withTransaction(async (client) => {
      // lock each candidate row first (a row another request holds is skipped and kept for the next run),
      // then re-check the rule in a new statement, so a link made while the row was locked is seen before the delete
      // the same keep-rules as the DELETE below, so a guest with a live session or a valid link is never locked by housekeeping
      const locked = await client.query(
        "SELECT p.id FROM players p WHERE p.is_anonymous = TRUE AND p.created_at < NOW() - INTERVAL '1 day'" +
        " AND NOT EXISTS (SELECT 1 FROM auth_sessions s WHERE s.player_id = p.id AND s.revoked_at IS NULL AND s.expires_at > NOW())" +
        " AND NOT EXISTS (SELECT 1 FROM guest_upgrades u WHERE u.player_id = p.id AND u.expires_at > NOW())" +
        " FOR UPDATE OF p SKIP LOCKED");
      if (locked.rowCount === 0) return 0;
      return (await client.query(
        "DELETE FROM players p WHERE p.id = ANY($1)" +
        " AND NOT EXISTS (SELECT 1 FROM auth_sessions s WHERE s.player_id = p.id AND s.revoked_at IS NULL AND s.expires_at > NOW())" +
        " AND NOT EXISTS (SELECT 1 FROM guest_upgrades u WHERE u.player_id = p.id AND u.expires_at > NOW())",
        [locked.rows.map((r) => r.id)])).rowCount;
    }),
  };
}

module.exports = {
  insertDevice,
  // shared with db/authGoogle.js
  createSession, makeSessionResult, hashToken, cleanName, cleanAvatar, normUsername, isUsername,
  hashPassword, // exported for the local seed script (lib/devSeed.js) only
  verifyPassword,
  AuthError,
  normEmail,
  sessionTtlDays,
  purgeExpired,
  suspendedError,
  isEmailVerificationRequired,
  registerEmail,
  requestGuestUpgrade,
  completeGuestUpgrade,
  checkUsernameAvailability,
  loginEmail,
  resendVerification,
  verifyEmailToken,
  requestPasswordReset,
  resetPassword,
  revokeSession,
  revokeAllSessionsForCurrent,
  listDevices,
  forgetDevice,
  readSessionFromCookie,
  sessionInfo,
  deviceLabel, restoreFromDevice, touchDevice, endCurrentSession, sessionInfoForPlayer, DEVICE_MAX_AGE_SECONDS,
};
