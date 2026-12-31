'use strict';
/**
 * Friend invites (migration 061, rules in lib/invites.js). Nothing is counted while games are saved: a friend's finished games are the
 * 'game' rows the wallet already wrote. Paying is idempotent: a friend is settled once (paid_at, under a row lock), and the ledger's
 * primary key (player, reason, ref) refuses a second row.
 */
const db = require('./pool');
const { AuthError } = require('./auth');
const { ITEM_BY_ID } = require('../lib/shop');
const R = require('../lib/invites');

const need = () => { if (!db.hasDatabase()) throw new AuthError('Invites need the database to be configured.', 503); };
const GAMES = "(SELECT COUNT(*)::int FROM coin_ledger g WHERE g.player_id = f.friend_id AND g.reason = 'game')";
const VERIFIED = 'EXISTS (SELECT 1 FROM auth_identities a WHERE a.player_id = f.friend_id AND a.email_verified_at IS NOT NULL)';

/** Notes who invited a new account. Refused for old accounts, for anybody who has played for coins already, for a second time, and for yourself. */
async function link(playerId, username) {
  need();
  const from = typeof username === 'string' ? username.trim().toLowerCase() : '';
  if (!/^[a-z0-9_]{3,24}$/.test(from)) throw new AuthError('That invite link is not valid.', 400);
  const r = await db.query(
    `INSERT INTO friend_invites (friend_id, inviter_id)
     SELECT me.id, by.id FROM players me JOIN players by ON by.username = $2 AND by.id <> me.id AND NOT by.is_anonymous AND by.suspended_at IS NULL AND by.created_at < me.created_at
     WHERE me.id = $1 AND NOT me.is_anonymous AND me.created_at > NOW() - ($3::int * INTERVAL '1 day')
       AND NOT EXISTS (SELECT 1 FROM coin_ledger l WHERE l.player_id = me.id AND l.reason = 'game')
     ON CONFLICT DO NOTHING RETURNING inviter_id`, [playerId, from, R.NEW_ACCOUNT_DAYS]);
  if (!r.rows.length) throw new AuthError('Invite links are for new accounts.', 409);
  return { games: R.INVITE_GAMES, coins: R.FRIEND_COINS };
}

/** Pays for one new friend, if they are ready. Returns who got what: [{ playerId, coins, friend?, by?, gift? }], empty when nothing was due. */
async function settleOne(friendId) {
  const due = await db.query(`SELECT f.inviter_id FROM friend_invites f WHERE f.friend_id = $1 AND f.paid_at IS NULL AND ${GAMES} >= $2 AND ${VERIFIED}`, [friendId, R.INVITE_GAMES]);
  if (!due.rows.length) return [];
  const ids = [friendId, due.rows[0].inviter_id].filter(Boolean).sort();
  return db.withTransaction(async (client) => {
    // the order every wallet write uses (db/wallet.js): the players' rows, then their wallets, each by id
    const names = new Map((await client.query('SELECT id, display_name, username, suspended_at FROM players WHERE id = ANY($1::uuid[]) ORDER BY id FOR KEY SHARE', [ids])).rows.map((p) => [p.id, p]));
    for (const id of ids) await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1::text, 7))', [id]);
    const row = (await client.query('UPDATE friend_invites SET paid_at = NOW() WHERE friend_id = $1 AND paid_at IS NULL RETURNING inviter_id', [friendId])).rows[0];
    if (!row) return []; // somebody else settled it a moment ago
    const nameOf = (id) => { const p = names.get(id); return p ? p.display_name || p.username : 'A friend'; };
    const pay = async (id, ref, coins) => (await client.query("INSERT INTO coin_ledger (player_id, reason, ref, delta) VALUES ($1, 'invite', $2, $3) ON CONFLICT DO NOTHING", [id, ref, coins])).rowCount > 0;
    const out = [], by = row.inviter_id;
    if (await pay(friendId, 'welcome', R.FRIEND_COINS)) out.push({ playerId: friendId, coins: R.FRIEND_COINS, ...(by ? { by: nameOf(by) } : {}) });
    if (!by || !names.has(by) || names.get(by).suspended_at) return out;
    // the rows are numbered, so the ledger names no friend and the limit holds by itself
    const n = 1 + (await client.query("SELECT COUNT(*)::int AS n FROM coin_ledger WHERE player_id = $1 AND reason = 'invite' AND ref LIKE 'friend-%'", [by])).rows[0].n;
    if (n > R.MAX_PAID_FRIENDS || !(await pay(by, `friend-${n}`, R.INVITER_COINS))) return out;
    let gift = null;
    if (n === R.GIFT_AT) {
      const had = (await client.query("SELECT 1 FROM coin_ledger WHERE player_id = $1 AND reason IN ('buy', 'gift') AND ref = $2", [by, R.GIFT_ITEM])).rows.length > 0;
      if (!had) { await client.query("INSERT INTO coin_ledger (player_id, reason, ref, delta) VALUES ($1, 'gift', $2, 0) ON CONFLICT DO NOTHING", [by, R.GIFT_ITEM]); gift = ITEM_BY_ID.get(R.GIFT_ITEM).name; }
    }
    out.push({ playerId: by, coins: R.INVITER_COINS, friend: nameOf(friendId), ...(gift ? { gift } : {}) });
    return out;
  });
}

/** Pays whatever is due for these accounts, as new friends or as inviters. Safe to call at any time and as often as you like. */
async function settle(playerIds) {
  if (!db.hasDatabase() || !playerIds.length) return [];
  const open = await db.query('SELECT friend_id FROM friend_invites WHERE paid_at IS NULL AND (friend_id = ANY($1::uuid[]) OR inviter_id = ANY($1::uuid[])) ORDER BY created_at', [playerIds]);
  const out = [];
  for (const r of open.rows) out.push(...await settleOne(r.friend_id));
  return out;
}

/** What the invite card shows: the rules, how many friends were paid for, and the friends who joined with how far they are. */
async function inviteState(playerId) {
  need();
  const [friends, paid, mine] = await Promise.all([
    db.query(`SELECT p.username, p.display_name, p.avatar, p.hat, p.outfit, p.doll_move AS move, f.paid_at IS NOT NULL AS done, LEAST(${GAMES}, $2)::int AS games
              FROM friend_invites f JOIN players p ON p.id = f.friend_id WHERE f.inviter_id = $1 ORDER BY f.created_at DESC LIMIT 20`, [playerId, R.INVITE_GAMES]),
    db.query("SELECT COUNT(*)::int AS n FROM coin_ledger WHERE player_id = $1 AND reason = 'invite' AND ref LIKE 'friend-%'", [playerId]),
    db.query(`SELECT p.display_name, p.username, LEAST(${GAMES}, $2)::int AS games FROM friend_invites f LEFT JOIN players p ON p.id = f.inviter_id WHERE f.friend_id = $1 AND f.paid_at IS NULL`, [playerId, R.INVITE_GAMES]),
  ]);
  const w = mine.rows[0], gift = ITEM_BY_ID.get(R.GIFT_ITEM);
  return {
    rules: { games: R.INVITE_GAMES, coins: R.INVITER_COINS, friendCoins: R.FRIEND_COINS, max: R.MAX_PAID_FRIENDS, giftAt: R.GIFT_AT, gift: { id: gift.id, name: gift.name } },
    paid: paid.rows[0].n,
    friends: friends.rows.map((f) => ({ username: f.username, name: f.display_name || f.username, avatar: f.avatar, hat: f.hat, outfit: f.outfit, move: f.move, done: f.done, games: f.games })),
    welcome: w ? { by: w.display_name || w.username || null, games: w.games } : null,
  };
}

module.exports = { link, settle, inviteState };
