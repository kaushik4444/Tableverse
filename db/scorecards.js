'use strict';
/** Scorecards of games played with real cards, kept with the account (migration 060; the page is public/scorecard.js). */
const db = require('./pool');
const KEEP = 30;

const whole = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
/** A card as the page sends it, checked and rebuilt from the fields we know; null when it is not a scorecard. */
function cleanCard(raw) {
  if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string' || !/^[0-9a-f-]{16,36}$/.test(raw.id)) return null;
  const n = Array.isArray(raw.names) ? raw.names.length : 0;
  if (n < 3 || n > 6 || !raw.names.every((s) => typeof s === 'string' && s.trim() && [...s].length <= 20)) return null;
  const most = Math.floor(60 / n);
  if (!whole(raw.rounds, 1, most) || !whole(raw.dealer0, 0, n - 1) || !Array.isArray(raw.done) || raw.done.length > raw.rounds) return null;
  const row = (r, k) => r && [r.bids, r.won].every((l) => Array.isArray(l) && l.length === n && l.every((x) => whole(x, 0, k + 1)));
  if (!raw.done.every(row)) return null;
  const at = Number(raw.at);
  if (!Number.isFinite(at) || at <= 0) return null;
  const cut = (r) => ({ bids: r.bids.slice(), won: r.won.slice() });
  const cur = row(raw.cur, raw.done.length) ? { ...cut(raw.cur), stage: raw.cur.stage === 'won' ? 'won' : 'bid' } : null;
  return { id: raw.id, at: Math.min(at, Date.now()), names: raw.names.map((s) => s.normalize('NFC').replace(/\p{C}/gu, '')), rounds: raw.rounds, dealer0: raw.dealer0, plusMinus: raw.plusMinus === true, done: raw.done.map(cut), cur };
}

const cardsOf = async (playerId) => (await db.query('SELECT data FROM scorecards WHERE player_id = $1 ORDER BY saved_at DESC, id LIMIT $2', [playerId, KEEP])).rows.map((r) => r.data);

/** Saves a card. An older copy (another device that was offline) never replaces a newer one. The 31st card drops the oldest. */
async function saveCard(playerId, card) {
  await db.query(`INSERT INTO scorecards (player_id, id, data, saved_at) VALUES ($1, $2, $3::jsonb, to_timestamp($4 / 1000.0))
    ON CONFLICT (player_id, id) DO UPDATE SET data = EXCLUDED.data, saved_at = EXCLUDED.saved_at WHERE scorecards.saved_at < EXCLUDED.saved_at`, [playerId, card.id, JSON.stringify(card), card.at]);
  await db.query('DELETE FROM scorecards WHERE player_id = $1 AND id NOT IN (SELECT id FROM scorecards WHERE player_id = $1 ORDER BY saved_at DESC, id LIMIT $2)', [playerId, KEEP]);
}
const dropCard = (playerId, id) => db.query('DELETE FROM scorecards WHERE player_id = $1 AND id = $2', [playerId, String(id || '')]);

module.exports = { KEEP, cleanCard, cardsOf, saveCard, dropCard };
