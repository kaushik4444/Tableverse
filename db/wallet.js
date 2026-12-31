'use strict';
/**
 * Coins and hats, on top of the append-only coin_ledger (migration 047). The balance is the sum of the ledger; nothing stores it.
 * Registered accounts only. Every write is idempotent by the ledger's primary key (player, reason, ref).
 */
const db = require('./pool');
const { AuthError } = require('./auth');
const { CHARS, MOVES, TOPS, OUTFITS, DICE, PAWNS, CHEERS, SETS, SET_BY_ID, setPrice, weekly, priceOf, onSale, isNew, setOnSale, nextArrival, HATS, COLOURS, BACKS, KINDS, ITEM_BY_ID, DAILY_CAP, FIRST_WIN_BONUS, COINS_PER_GAME, COINS_PER_WIN, coinsForGame } = require('../lib/shop');
const { getTallies } = require('./tallies');
const { defOf, achievementsFor } = require('../lib/achievements');
const { SPECIAL } = require('../lib/look');
const { seasonOf, MONTHS } = require('../lib/seasons');
const { dayFor, GAME_DAY_COINS } = require('../lib/gameOfDay');

const need = () => { if (!db.hasDatabase()) throw new AuthError('The shop needs the database to be configured.', 503); };
const CAPPED = "(reason = 'game' OR (reason = 'bonus' AND ref NOT LIKE 'day-%'))"; // what the daily cap counts: the game of the day (ref 'day-<date>') is on top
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
  const owned = await q("SELECT ref FROM coin_ledger WHERE player_id = $1 AND reason IN ('buy', 'gift')", [playerId]);
  const me = await q('SELECT avatar, hat, colour, card_back, outfit, dice, pawn, cheer, table_top, doll_move, is_anonymous FROM players WHERE id = $1', [playerId]);
  const today = await q(`SELECT COALESCE(SUM(delta), 0)::int AS n FROM coin_ledger WHERE player_id = $1 AND ${CAPPED} AND created_at >= ${DAY_START}`, [playerId]);
  if (!me.rows.length) throw new AuthError('Account not found.', 404);
  return { coins: bal.rows[0].coins, owned: owned.rows.map((r) => r.ref), equipped: me.rows[0].hat || null, wear: { colour: me.rows[0].colour || null, back: me.rows[0].card_back || null, outfit: me.rows[0].outfit || null, dice: me.rows[0].dice || null, pawn: me.rows[0].pawn || null, cheer: me.rows[0].cheer || null, top: me.rows[0].table_top || null, move: me.rows[0].doll_move || null, char: SPECIAL.includes(me.rows[0].avatar) ? me.rows[0].avatar : null }, guest: Boolean(me.rows[0].is_anonymous), earnedToday: today.rows[0].n };
}

/**
 * Pays the coins for every badge the player has earned and not yet been paid for. `earnedIds` come from the server's own badge calculation.
 * One payout per badge (the ledger key). Returns the ids paid just now, so a caller can show what was new.
 */
async function claimBadgeCoins(playerId, earnedIds, q = (sql, p) => db.query(sql, p)) {
  const due = (Array.isArray(earnedIds) ? [...new Set(earnedIds)] : []).map(defOf).filter((d) => d && d.coins > 0);
  if (!due.length) return [];
  const r = await q("INSERT INTO coin_ledger (player_id, reason, ref, delta) SELECT $1, 'badge', t.ref, t.delta FROM unnest($2::text[], $3::int[]) AS t(ref, delta) ON CONFLICT DO NOTHING RETURNING ref", [playerId, due.map((d) => d.id), due.map((d) => d.coins)]);
  return r.rows.map((row) => row.ref);
}

/**
 * What one finished match was worth to one player, for the game-over screen: the coins it paid (the match award and any first-win
 * bonus of that day), the new balance, and the badges this match newly earned. Badges are worked out from the record, as the shop does,
 * so a badge is paid once, whichever screen asks first. Null for guests and for a match with no award. Never throws to the caller
 * for a missing badge calculation: the coins still show.
 */
async function gameRewards(playerId, matchKey) {
  need();
  const { getPlayerProfile, getProgress } = require('./matches'); // lazy: matches.js loads this file as well
  const start = await readState((sql, p) => db.query(sql, p), playerId);
  if (start.guest) return null;
  const matchRows = "SELECT id::text AS id FROM matches WHERE match_key = $2";
  const earned = await db.query(
    `SELECT COALESCE(SUM(delta), 0)::int AS n FROM coin_ledger WHERE player_id = $1 AND (
       (reason = 'game' AND ref IN (${matchRows}))
       OR (reason = 'bonus' AND created_at = (SELECT created_at FROM coin_ledger WHERE player_id = $1 AND reason = 'game' AND ref IN (${matchRows})))
       OR (reason = 'bonus' AND ref LIKE 'day-%' AND EXISTS (SELECT 1 FROM matches m WHERE m.match_key = $2 AND created_at BETWEEN m.finished_at AND m.finished_at + INTERVAL '5 minutes')))`,
    [playerId, String(matchKey || '')]
  );
  const coinsThisMatch = earned.rows[0].n;
  const gameDay = (await db.query("SELECT 1 FROM coin_ledger l JOIN matches m ON m.match_key = $2 WHERE l.player_id = $1 AND l.reason = 'bonus' AND l.ref LIKE 'day-%' AND l.created_at BETWEEN m.finished_at AND m.finished_at + INTERVAL '5 minutes'", [playerId, String(matchKey || '')])).rows.length ? GAME_DAY_COINS : 0;
  // the weekly table challenge pays while the match is saved, so its row is as old as the end of the match
  const team = (await db.query("SELECT COALESCE(SUM(l.delta), 0)::int AS n FROM coin_ledger l JOIN matches m ON m.match_key = $2 WHERE l.player_id = $1 AND l.reason = 'team' AND l.created_at BETWEEN m.finished_at AND m.finished_at + INTERVAL '5 minutes'", [playerId, matchKey || null])).rows[0].n;
  let paid = [];
  try {
    const [stats, progress, tallies] = await Promise.all([getPlayerProfile(playerId), getProgress(playerId), getTallies(playerId)]);
    const ids = achievementsFor({ ...stats, progress, tallies }).filter((b) => b.earned).map((b) => b.id);
    paid = await claimBadgeCoins(playerId, ids);
  } catch { paid = []; /* the badges are paid the next time the shop opens */ }
  const end = paid.length ? await readState((sql, p) => db.query(sql, p), playerId) : start;
  const day = { today: end.earnedToday, cap: DAILY_CAP }; // how much of today's coins is used up, so the card can say why a game paid nothing
  if (coinsThisMatch <= 0 && !paid.length) return { coins: 0, total: end.coins, badges: [], team, ...day };
  return { coins: coinsThisMatch, total: end.coins, team, ...(gameDay ? { gameDay } : {}), ...day, badges: paid.map(defOf).filter(Boolean).map((d) => ({ id: d.id, ...(d.art ? { art: d.art } : {}), name: d.name, text: d.text, coins: d.coins })) };
}

/** A month's items are only listed in their month, and always for somebody who owns them. */
const listOf = (items, owned, now) => items.filter((i) => onSale(i, now) || owned.includes(i.id)).map((i) => { const price = priceOf(i, now); return { ...i, price, ...(price < i.price ? { was: i.price } : {}), ...(isNew(i, now) ? { fresh: true } : {}), owned: owned.includes(i.id) }; });

/** What the shop shows: the balance, each catalogue with what is owned, what is worn, and today's earning against the cap. */
async function shopState(playerId, { earnedBadges } = {}) {
  need();
  const first = await readState((sql, p) => db.query(sql, p), playerId);
  if (first.guest) throw new AuthError('Create a free account to earn coins and use the shop.', 403);
  let s = first;
  if (Array.isArray(earnedBadges) && earnedBadges.length) {
    try { await claimBadgeCoins(playerId, earnedBadges); s = await readState((sql, p) => db.query(sql, p), playerId); } catch { /* the shop still opens; the next visit pays them */ }
  }
  const now = Date.now(), list = (items) => listOf(items, s.owned, now);
  return {
    coins: s.coins, equipped: s.equipped, wear: s.wear, earnedToday: s.earnedToday, dailyCap: DAILY_CAP,
    hats: list(HATS), colours: list(COLOURS), backs: list(BACKS),
    outfits: list(OUTFITS), dice: list(DICE), pawns: list(PAWNS), cheers: list(CHEERS), tops: list(TOPS), moves: list(MOVES), chars: list(CHARS),
    sets: SETS.filter((set) => setOnSale(set, now) || set.items.every((id) => s.owned.includes(id))).map((set) => { const p = setPrice(set, s.owned); return { ...set, price: p.price, was: p.was, left: p.missing.length, owned: !p.missing.length }; }),
    weekly: weekly(now),
    next: nextArrival(now),
    season: (({ id, name, endsAt }) => ({ id, name, endsAt }))(seasonOf(now)),
    rules: { game: COINS_PER_GAME, win: COINS_PER_WIN, firstWinBonus: FIRST_WIN_BONUS },
  };
}

/** Buy any shop item or set by its id (a hat id, a prefixed id such as back-night, or set-chef). One purchase per item; the balance is re-checked under the player's lock. */
async function buyItem(playerId, itemId) {
  need();
  const set = typeof itemId === 'string' ? SET_BY_ID.get(itemId) : null;
  const item = !set && typeof itemId === 'string' ? ITEM_BY_ID.get(itemId) : null;
  if (!item && !set) throw new AuthError('That item is not in the shop.', 400);
  await db.withTransaction(async (client) => {
    await lockForWrite(client, playerId);
    const s = await readState((sql, p) => client.query(sql, p), playerId);
    if (s.guest) throw new AuthError('Create a free account to earn coins and use the shop.', 403);
    // the price is worked out here, under the lock; a set becomes one ledger row per item it adds, which together come to the set's price
    const deal = set ? setPrice(set, s.owned) : { missing: s.owned.includes(item.id) ? [] : [item.id], price: priceOf(item) };
    if (deal.missing.length && !(set ? setOnSale(set) : onSale(item))) throw new AuthError(item && item.month ? `This comes back in ${MONTHS[item.month - 1]}.` : 'This is not in the shop yet.', 409);
    if (!deal.missing.length) throw new AuthError('You already own this.', 409);
    if (s.coins < deal.price) throw new AuthError(`You need ${deal.price - s.coins} more coins for this.`, 402);
    let left = deal.price, worth = deal.missing.reduce((n, id) => n + ITEM_BY_ID.get(id).price, 0);
    for (const id of deal.missing) {
      const full = ITEM_BY_ID.get(id).price, part = Math.round((left * full) / worth);
      await client.query("INSERT INTO coin_ledger (player_id, reason, ref, delta) VALUES ($1, 'buy', $2, $3)", [playerId, id, -part]);
      left -= part; worth -= full;
    }
  });
  return shopState(playerId);
}
const buyHat = buyItem; // the first release's name

/** Wear an owned item of a kind (hat, outfit, colour, back, dice, pawn, cheer, top, move, char), or null to go back to the default. Anything not bought is refused. */
async function equipItem(playerId, kind, itemId) {
  need();
  const k = typeof kind === 'string' && Object.prototype.hasOwnProperty.call(KINDS, kind) ? KINDS[kind] : null;
  if (!k) throw new AuthError('That is not something you can wear.', 400);
  const id = itemId === null || itemId === '' || itemId === undefined ? null : itemId;
  const item = id === null ? null : (typeof id === 'string' ? ITEM_BY_ID.get(id) : undefined);
  if (id !== null && (!item || item.kind !== kind)) throw new AuthError('That item is not in the shop.', 400);
  if (kind === 'char' && id === null) throw new AuthError('Pick another character instead.', 400); // everybody is somebody
  await db.withTransaction(async (client) => {
    await lockForWrite(client, playerId);
    const s = await readState((sql, p) => client.query(sql, p), playerId);
    if (s.guest) throw new AuthError('Create a free account to earn coins and use the shop.', 403);
    if (id !== null && !s.owned.includes(id)) throw new AuthError('Buy this first.', 403);
    await client.query(`UPDATE players SET ${k.column} = $2 WHERE id = $1`, [playerId, id]); // the column name comes from the fixed KINDS table, never from the request
  });
  return { kind, id };
}
async function equipHat(playerId, hatId) { const out = await equipItem(playerId, 'hat', hatId); return { hat: out.id }; }

/**
 * Pay out the coins a finished game earned, inside the transaction that saves the match (so one match pays once: the saved match is
 * the idempotency key, and a duplicate match never reaches here). Never throws: a problem here must not lose the match, so it runs in
 * a savepoint and is skipped (and reported) when it fails. Returns the coins awarded per account id.
 */
async function awardForMatch(client, { matchId, gameId, now = Date.now(), completed, tableHumans, participants, log = console }) {
  const awarded = {}, gameDay = gameId ? dayFor(gameId, now) : null;
  // a fixed order (by account id) so two matches finishing together with the same players cannot lock each other in a circle
  const ordered = participants.filter((p) => p.accountId).sort((a, b) => (a.accountId < b.accountId ? -1 : a.accountId > b.accountId ? 1 : 0));
  for (const p of ordered) {
    if (!p.accountId) continue;
    const base = coinsForGame({ completed, tableHumans, participant: p });
    if (!base) continue;
    try {
      await client.query('SAVEPOINT coins');
      await lock(client, p.accountId);
      const t = await client.query(`SELECT COALESCE(SUM(delta), 0)::int AS n FROM coin_ledger WHERE player_id = $1 AND ${CAPPED} AND created_at >= ${DAY_START}`, [p.accountId]);
      let room = Math.max(0, DAILY_CAP - t.rows[0].n);
      const grant = Math.min(base, room);
      if (grant > 0) {
        const r = await client.query("INSERT INTO coin_ledger (player_id, reason, ref, delta) VALUES ($1, 'game', $2, $3) ON CONFLICT DO NOTHING", [p.accountId, String(matchId), grant]);
        if (r.rowCount) { awarded[p.accountId] = grant; room -= grant; }
      }
      // the first win of the UTC day pays a bonus; it comes out of the same daily cap, so the cap is never raised
      if (base >= COINS_PER_GAME + COINS_PER_WIN && room > 0 && awarded[p.accountId]) {
        const bonus = Math.min(FIRST_WIN_BONUS, room);
        const r = await client.query(`INSERT INTO coin_ledger (player_id, reason, ref, delta) VALUES ($1, 'bonus', to_char(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD'), $2) ON CONFLICT DO NOTHING`, [p.accountId, bonus]);
        if (r.rowCount) awarded[p.accountId] += bonus;
      }
      // the game of the day: once for its day, whatever else the day has paid
      if (gameDay) {
        const r = await client.query("INSERT INTO coin_ledger (player_id, reason, ref, delta) VALUES ($1, 'bonus', $2, $3) ON CONFLICT DO NOTHING", [p.accountId, `day-${gameDay}`, GAME_DAY_COINS]);
        if (r.rowCount) awarded[p.accountId] = (awarded[p.accountId] || 0) + GAME_DAY_COINS;
      }
      await client.query('RELEASE SAVEPOINT coins');
    } catch (e) {
      try { await client.query('ROLLBACK TO SAVEPOINT coins'); } catch { /* the transaction is unusable; the caller's commit will report it */ }
      try { log.error && log.error('coins.award_failed', e && e.message); } catch { /* ignore */ }
    }
  }
  return awarded;
}

/** Whether the player has had the coins of a day's game. */
async function gameDayDone(playerId, day) {
  if (!db.hasDatabase()) return false;
  return (await db.query("SELECT 1 FROM coin_ledger WHERE player_id = $1 AND reason = 'bonus' AND ref = $2", [playerId, `day-${day}`])).rows.length > 0;
}

module.exports = { gameDayDone, shopState, buyItem, buyHat, equipItem, equipHat, claimBadgeCoins, awardForMatch, gameRewards };
