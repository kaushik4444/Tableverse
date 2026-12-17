'use strict';
/**
 * Coins and hats, on top of the append-only coin_ledger (migration 047). The balance is the sum of the ledger; nothing stores it.
 * Registered accounts only. Every write is idempotent by the ledger's primary key (player, reason, ref).
 */
const db = require('./pool');
const { AuthError } = require('./auth');
const { HATS, HAT_BY_ID, DAILY_CAP, coinsForGame } = require('../lib/shop');

const need = () => { if (!db.hasDatabase()) throw new AuthError('The shop needs the database to be configured.', 503); };
const DAY_START = "date_trunc('day', NOW() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'";

/** One player's lock for the length of a transaction, so two writes (a purchase and a game award) cannot both read the old balance. */
const lock = (client, playerId) => client.query('SELECT pg_advisory_xact_lock(hashtextextended($1::text, 7))', [playerId]);

/**
 * Lock order is always: the player's row first, then this advisory lock. Saving a match already holds the row FOR SHARE (db/matches.js)
 * before it reaches awardForMatch, so purchases and hat changes take the row (FOR UPDATE) before the advisory lock too; the opposite
 * order could deadlock a game finish against a hat change.
 */
const lockForWrite = async (client, playerId) => {
  await client.query('SELECT 1 FROM players WHERE id = $1 FOR UPDATE', [playerId]);
  await lock(client, playerId);
};

async function readState(q, playerId) {
  // one after the other: inside a transaction these share a single connection
  const bal = await q('SELECT COALESCE(SUM(delta), 0)::int AS coins FROM coin_ledger WHERE player_id = $1', [playerId]);
  const owned = await q("SELECT ref FROM coin_ledger WHERE player_id = $1 AND reason = 'buy'", [playerId]);
  const me = await q('SELECT hat, is_anonymous FROM players WHERE id = $1', [playerId]);
  const today = await q(`SELECT COALESCE(SUM(delta), 0)::int AS n FROM coin_ledger WHERE player_id = $1 AND reason = 'game' AND created_at >= ${DAY_START}`, [playerId]);
  if (!me.rows.length) throw new AuthError('Account not found.', 404);
  return { coins: bal.rows[0].coins, owned: owned.rows.map((r) => r.ref), equipped: me.rows[0].hat || null, guest: Boolean(me.rows[0].is_anonymous), earnedToday: today.rows[0].n };
}

/** What the shop shows: the balance, the catalogue with what is owned, the worn hat, and today's earning against the cap. */
async function shopState(playerId) {
  need();
  const s = await readState((sql, p) => db.query(sql, p), playerId);
  if (s.guest) throw new AuthError('Create a free account to earn coins and use the shop.', 403);
  return { coins: s.coins, equipped: s.equipped, earnedToday: s.earnedToday, dailyCap: DAILY_CAP, hats: HATS.map((h) => ({ ...h, owned: s.owned.includes(h.id) })) };
}

async function buyHat(playerId, hatId) {
  need();
  const hat = typeof hatId === 'string' ? HAT_BY_ID.get(hatId) : null;
  if (!hat) throw new AuthError('That hat is not in the shop.', 400);
  await db.withTransaction(async (client) => {
    await lockForWrite(client, playerId);
    const s = await readState((sql, p) => client.query(sql, p), playerId);
    if (s.guest) throw new AuthError('Create a free account to earn coins and use the shop.', 403);
    if (s.owned.includes(hat.id)) throw new AuthError('You already own this hat.', 409);
    if (s.coins < hat.price) throw new AuthError(`You need ${hat.price - s.coins} more coins for this hat.`, 402);
    await client.query("INSERT INTO coin_ledger (player_id, reason, ref, delta) VALUES ($1, 'buy', $2, $3)", [playerId, hat.id, -hat.price]);
  });
  return shopState(playerId);
}

/** Wear an owned hat, or null to take it off. Someone else's hat, or one not bought, is refused. */
async function equipHat(playerId, hatId) {
  need();
  const id = hatId === null || hatId === '' || hatId === undefined ? null : hatId;
  if (id !== null && !(typeof id === 'string' && HAT_BY_ID.has(id))) throw new AuthError('That hat is not in the shop.', 400);
  await db.withTransaction(async (client) => {
    await lockForWrite(client, playerId);
    const s = await readState((sql, p) => client.query(sql, p), playerId);
    if (s.guest) throw new AuthError('Create a free account to earn coins and use the shop.', 403);
    if (id !== null && !s.owned.includes(id)) throw new AuthError('Buy this hat first.', 403);
    await client.query('UPDATE players SET hat = $2 WHERE id = $1', [playerId, id]);
  });
  return { hat: id };
}

/**
 * Pay out the coins a finished game earned, inside the transaction that saves the match (so one match pays once: the saved match is
 * the idempotency key, and a duplicate match never reaches here). Never throws: a problem here must not lose the match, so it runs in
 * a savepoint and is skipped (and reported) when it fails. Returns the coins awarded per account id.
 */
async function awardForMatch(client, { matchId, completed, tableHumans, participants, log = console }) {
  const awarded = {};
  // a fixed order (by account id) so two matches finishing together with the same players cannot lock each other in a circle
  const ordered = participants.filter((p) => p.accountId).sort((a, b) => (a.accountId < b.accountId ? -1 : a.accountId > b.accountId ? 1 : 0));
  for (const p of ordered) {
    if (!p.accountId) continue;
    const base = coinsForGame({ completed, tableHumans, participant: p });
    if (!base) continue;
    try {
      await client.query('SAVEPOINT coins');
      await lock(client, p.accountId);
      const t = await client.query(`SELECT COALESCE(SUM(delta), 0)::int AS n FROM coin_ledger WHERE player_id = $1 AND reason = 'game' AND created_at >= ${DAY_START}`, [p.accountId]);
      const grant = Math.min(base, Math.max(0, DAILY_CAP - t.rows[0].n));
      if (grant > 0) {
        await client.query("INSERT INTO coin_ledger (player_id, reason, ref, delta) VALUES ($1, 'game', $2, $3) ON CONFLICT DO NOTHING", [p.accountId, String(matchId), grant]);
        awarded[p.accountId] = grant;
      }
      await client.query('RELEASE SAVEPOINT coins');
    } catch (e) {
      try { await client.query('ROLLBACK TO SAVEPOINT coins'); } catch { /* the transaction is unusable; the caller's commit will report it */ }
      try { log.error && log.error('coins.award_failed', e && e.message); } catch { /* ignore */ }
    }
  }
  return awarded;
}

module.exports = { shopState, buyHat, equipHat, awardForMatch };
