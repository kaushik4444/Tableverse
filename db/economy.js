'use strict';
/**
 * The coin economy for the admin console (read-only): how coins are earned and spent, what sells, what is worn, and which badges have
 * been paid out. Totals only: no player is named or returned.
 */
const db = require('./pool');
const shop = require('../lib/shop');
const { DEFS, defOf } = require('../lib/achievements');

const daysOf = (d) => Math.min(90, Math.max(1, Math.floor(Number(d)) || 30));

async function economy({ days = 30 } = {}) {
  const n = daysOf(days);
  const recent = "created_at > NOW() - ($1::int * INTERVAL '1 day')";
  const worn = Object.values(shop.KINDS).map((k) => `SELECT ${k.column} AS id FROM players WHERE ${k.column} IS NOT NULL AND NOT is_anonymous`).join(' UNION ALL ');
  const [flow, held, sales, wearing, badges] = await Promise.all([
    db.query(`SELECT reason, SUM(ABS(delta))::int AS coins, COUNT(DISTINCT player_id)::int AS players FROM coin_ledger WHERE ${recent} GROUP BY reason`, [n]),
    db.query('SELECT COALESCE(SUM(b), 0)::bigint AS coins, COUNT(*) FILTER (WHERE b > 0)::int AS players FROM (SELECT SUM(delta) AS b FROM coin_ledger GROUP BY player_id) t'),
    db.query(`SELECT ref AS id, COUNT(*)::int AS total, COUNT(*) FILTER (WHERE ${recent})::int AS sold, COALESCE(SUM(-delta) FILTER (WHERE ${recent}), 0)::int AS coins FROM coin_ledger WHERE reason = 'buy' GROUP BY ref`, [n]),
    db.query(`SELECT id, COUNT(*)::int AS n FROM (${worn}) w GROUP BY id`),
    db.query("SELECT ref AS id, COUNT(*)::int AS n FROM coin_ledger WHERE reason = 'badge' GROUP BY ref"),
  ]);
  const by = new Map(flow.rows.map((r) => [r.reason, r]));
  const coins = (r) => (by.get(r) || { coins: 0 }).coins;
  const sold = new Map(sales.rows.map((r) => [r.id, r]));
  const wears = new Map(wearing.rows.map((r) => [r.id, r.n]));
  const paid = new Map(badges.rows.map((r) => [r.id, r.n]));
  return {
    days: n,
    earned: { games: coins('game'), firstWin: coins('bonus'), badges: coins('badge'), teams: coins('team'), invites: coins('invite') },
    spent: coins('buy'),
    buyers: (by.get('buy') || { players: 0 }).players,
    held: { coins: Number(held.rows[0].coins), players: held.rows[0].players },
    items: [...shop.ITEM_BY_ID.values()].filter((i) => shop.onSale(i) || sold.has(i.id)).map((i) => { const s = sold.get(i.id) || { total: 0, sold: 0, coins: 0 }; return { id: i.id, name: i.name, kind: i.kind, price: i.price, sold: s.sold, coins: s.coins, total: s.total, worn: wears.get(i.id) || 0 }; })
      .sort((a, b) => b.sold - a.sold || b.total - a.total || a.name.localeCompare(b.name)),
    badges: [...DEFS, ...badges.rows.filter((r) => /^season-/.test(r.id)).map((r) => defOf(r.id)).filter(Boolean)].map((b) => ({ id: b.id, name: b.name, text: b.text, players: paid.get(b.id) || 0 })).sort((a, b) => b.players - a.players),
  };
}

module.exports = { economy };
