'use strict';
/**
 * Accounts that sign in with Google. The ID token has already been verified (lib/googleAuth.js); these functions decide what it means.
 *
 *  - A known Google identity signs in.
 *  - A Google address that already belongs to another Tableverse account is refused. Linking it silently would let anyone who
 *    controls that mailbox at Google take over the account, so the person signs in the way they registered.
 *  - A new person chooses a username and confirms they are an adult (the same rules as registering by email), then the account
 *    is created. Google has verified the address, so no verification email is sent.
 * Google-only accounts have no password; every password flow already looks only at the 'email' identity, so they are unaffected.
 */
const db = require('./pool');
const dbAuth = require('./auth');
const dbPlayers = require('./players');

const { AuthError } = dbAuth;
const PROVIDER_GOOGLE = 'google';

const taken = () => new AuthError('That email already has a Tableverse account. Sign in the way you used when you created it (email and password, or Google).', 409, { code: 'email_taken' });


/** Who owns the device this browser presented (null if none or not well formed). Looked up before any lock is taken. */
async function deviceOwner(replaceDevice) {
  if (!dbPlayers.isWellFormedToken(replaceDevice)) return null;
  return ((await db.query('SELECT player_id FROM auth_devices WHERE token_hash = $1', [dbAuth.hashToken(replaceDevice)])).rows[0] || {}).player_id || null;
}

/**
 * Retires the trusted device this browser presented, and the sessions started from it, whichever account they belong to: a Google
 * sign-in replaces the trust the browser had before, exactly as a password login does. Without it, signing in as B on a browser that
 * remembered A would bring A back when B's session ended. Runs inside the sign-in transaction.
 */
async function retireDevice(client, replaceDevice, ended) {
  if (!dbPlayers.isWellFormedToken(replaceDevice)) return;
  const old = await client.query('UPDATE auth_devices SET revoked_at = NOW() WHERE token_hash = $1 AND revoked_at IS NULL RETURNING id', [dbAuth.hashToken(replaceDevice)]);
  for (const d of old.rows) {
    const r = await client.query('UPDATE auth_sessions SET revoked_at = NOW() WHERE device_id = $1 AND revoked_at IS NULL RETURNING player_id, token_hash', [d.id]);
    ended.push(...r.rows);
  }
}

/** What the verified claims mean: an account that signs in, a refusal, or a new person who still has to choose a username. */
async function lookupGoogle(claims) {
  if (!db.hasDatabase()) throw new AuthError('Sign in with Google requires PostgreSQL (set DATABASE_URL).', 503);
  const r = await db.query(
    `SELECT p.id, p.username, p.display_name, p.avatar, p.created_at, p.suspended_at, p.suspended_reason, i.email, i.email_verified_at
       FROM auth_identities i JOIN players p ON p.id = i.player_id
      WHERE i.provider = $1 AND i.provider_user_id = $2 LIMIT 1`,
    [PROVIDER_GOOGLE, claims.sub]
  );
  if (r.rows.length) return { status: 'existing', player: r.rows[0] };
  const e = await db.query('SELECT 1 FROM auth_identities WHERE LOWER(email) = LOWER($1) LIMIT 1', [claims.email]);
  if (e.rows.length) throw taken();
  return { status: 'new', email: claims.email, suggestedName: dbAuth.cleanName(claims.name) };
}

/** Signs an existing Google account in: one transaction, the suspension re-checked under the account lock, the older session ended. */
async function signInGoogle(player, replaceDevice = null, { rememberDevice = false, userAgent = '' } = {}) {
  if (player.suspended_at) throw dbAuth.suspendedError(player.suspended_reason);
  const ended = [];
  const owner = await deviceOwner(replaceDevice);
  const raw = await db.withTransaction(async (client) => {
    // both accounts are locked in sorted-id order, the same as a password login, so two sign-ins that replace each other's devices cannot deadlock
    let suspendedAt, reason;
    for (const id of [...new Set([player.id, owner].filter(Boolean))].sort()) {
      const r = (await client.query('SELECT suspended_at, suspended_reason FROM players WHERE id = $1 FOR UPDATE', [id])).rows[0];
      if (id === player.id) { suspendedAt = r ? r.suspended_at : undefined; reason = r && r.suspended_reason; }
    }
    if (suspendedAt === undefined) throw new AuthError('Sign in with Google failed. Please try again.', 401);
    if (suspendedAt) throw dbAuth.suspendedError(reason);
    await retireDevice(client, replaceDevice, ended);
    // a new trusted device ("Keep me signed in") is issued under the same account lock; the session is linked to it
    const device = rememberDevice ? await dbAuth.insertDevice(client, player.id, userAgent) : null;
    return { session: await dbAuth.createSession(client, player.id, device ? device.id : null, ended), device: device ? device.raw : null };
  });
  const result = dbAuth.makeSessionResult({ ...player, email_verified_at: player.email_verified_at || new Date() }, raw.session);
  if (raw.device) result.device = raw.device;
  result.revokedSessions = ended.map((x) => ({ playerId: x.player_id, tokenHash: x.token_hash }));
  return result;
}

/**
 * Creates the account for a new Google person and signs them in. Somebody who is playing as a guest (`guestId`, from the session of the
 * request) keeps everything: their own player row becomes the account, as with an email sign-up (db/auth.js completeGuestUpgrade).
 */
async function completeGoogleSignup({ claims, username, displayName, avatar, adultConfirmed, guestId = null, replaceDevice = null, rememberDevice = false, userAgent = '' }) {
  if (!db.hasDatabase()) throw new AuthError('Sign in with Google requires PostgreSQL (set DATABASE_URL).', 503);
  if (adultConfirmed !== true) throw new AuthError('You must confirm that you are 18 or older to create an account.', 400);
  const u = dbAuth.normUsername(username);
  if (!dbAuth.isUsername(u)) throw new AuthError('Username must be 3-24 chars: lowercase letters, numbers, underscore.');
  const ended = [];
  const owner = await deviceOwner(replaceDevice);
  try {
    const out = await db.withTransaction(async (client) => {
      if ((await client.query('SELECT 1 FROM players WHERE LOWER(username) = LOWER($1) LIMIT 1', [u])).rows.length) throw new AuthError('This username is already taken.');
      if ((await client.query('SELECT 1 FROM auth_identities WHERE LOWER(email) = LOWER($1) LIMIT 1', [claims.email])).rows.length) throw taken();
      const guest = guestId ? (await client.query('SELECT id FROM players WHERE id = $1 AND is_anonymous = TRUE AND suspended_at IS NULL FOR UPDATE', [guestId])).rows[0] : null;
      if (guest) await client.query('DELETE FROM guest_upgrades WHERE player_id = $1', [guest.id]); // an email link still out would change the username later
      const p = guest ? await client.query(
        `UPDATE players SET username = $2, display_name = $3, avatar = COALESCE($4, avatar), is_anonymous = FALSE, adult_confirmed_at = NOW(), last_seen_at = NOW(), guest_trial_key = NULL
         WHERE id = $1 RETURNING id, username, display_name, avatar, created_at`,
        [guest.id, u, dbAuth.cleanName(displayName || claims.name), avatar ? dbAuth.cleanAvatar(avatar) : null]
      ) : await client.query(
        `INSERT INTO players (username, display_name, avatar, is_anonymous, adult_confirmed_at)
         VALUES ($1, $2, $3, FALSE, NOW()) RETURNING id, username, display_name, avatar, created_at`,
        [u, dbAuth.cleanName(displayName || claims.name), dbAuth.cleanAvatar(avatar)]
      );
      const player = p.rows[0];
      await client.query(
        `INSERT INTO auth_identities (player_id, provider, provider_user_id, email, email_verified_at) VALUES ($1, $2, $3, $4, NOW())`,
        [player.id, PROVIDER_GOOGLE, claims.sub, claims.email]
      );
      if (owner) await client.query('SELECT 1 FROM players WHERE id = $1 FOR UPDATE', [owner]);
      await retireDevice(client, replaceDevice, ended);
      const device = rememberDevice ? await dbAuth.insertDevice(client, player.id, userAgent) : null;
      const raw = await dbAuth.createSession(client, player.id, device ? device.id : null, ended);
      return { player, raw, device: device ? device.raw : null, upgraded: Boolean(guest) };
    });
    const result = dbAuth.makeSessionResult({ ...out.player, email: claims.email, email_verified_at: new Date() }, out.raw);
    if (out.device) result.device = out.device;
    result.upgraded = out.upgraded;
    result.revokedSessions = ended.map((x) => ({ playerId: x.player_id, tokenHash: x.token_hash }));
    return result;
  } catch (err) {
    if (err && err.code === '23505') {
      if (/username/i.test(err.constraint || err.message || '')) throw new AuthError('This username is already taken.');
      throw taken(); // the same address or Google account was taken by a concurrent sign-up
    }
    if (err && err.code === '23514') throw new AuthError('Username must be 3-24 chars: lowercase letters, numbers, underscore.');
    throw err;
  }
}

/**
 * Links a verified Google identity to the signed-in account. The request is authorised by the account's own session and by the
 * Google proof, so no address match is needed. The Google row keeps no email: the account's own email identity already holds it, and
 * a second row with the same address would break the unique email index. Guest accounts cannot link. Returns { linked, already }.
 */
async function linkGoogle(playerId, claims) {
  if (!db.hasDatabase()) throw new AuthError('Sign in with Google requires PostgreSQL (set DATABASE_URL).', 503);
  try {
    return await db.withTransaction(async (client) => {
      const p = (await client.query('SELECT suspended_at, is_anonymous FROM players WHERE id = $1 FOR UPDATE', [playerId])).rows[0];
      if (!p) throw new AuthError('Sign in again to link Google.', 401);
      if (p.suspended_at) throw new AuthError('This account is suspended.', 403);
      if (p.is_anonymous) throw new AuthError('Create an account before you link Google.', 403, { code: 'guest' });
      const other = (await client.query('SELECT player_id FROM auth_identities WHERE provider = $1 AND provider_user_id = $2 LIMIT 1', [PROVIDER_GOOGLE, claims.sub])).rows[0];
      if (other) {
        if (other.player_id === playerId) return { linked: false, already: true };
        throw new AuthError('That Google account is already linked to another Tableverse account.', 409, { code: 'google_linked_elsewhere' });
      }
      if ((await client.query('SELECT 1 FROM auth_identities WHERE player_id = $1 AND provider = $2 LIMIT 1', [playerId, PROVIDER_GOOGLE])).rows.length) {
        throw new AuthError('This account already has a different Google account linked.', 409, { code: 'google_already_linked' });
      }
      await client.query(
        'INSERT INTO auth_identities (player_id, provider, provider_user_id, email, email_verified_at) VALUES ($1, $2, $3, NULL, NOW())',
        [playerId, PROVIDER_GOOGLE, claims.sub]
      );
      return { linked: true, already: false };
    });
  } catch (err) {
    if (err && err.code === '23505') throw new AuthError('That Google account is already linked to another Tableverse account.', 409, { code: 'google_linked_elsewhere' });
    throw err;
  }
}

module.exports = { lookupGoogle, signInGoogle, completeGoogleSignup, linkGoogle, PROVIDER_GOOGLE };
