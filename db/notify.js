'use strict';
/** Which devices get a player's notifications, and which kinds they want (migration 056; sending is lib/notifier.js). */
const db = require('./pool');
const MAX_DEVICES = 5;
const KINDS = ['turn', 'friends', 'invites'];

/** Remembers a browser. The same browser signed in as somebody else moves to them; more than five devices drop the oldest. */
async function addDevice(playerId, sub) {
  await db.query(`INSERT INTO push_subscriptions (player_id, endpoint, p256dh, auth) VALUES ($1, $2, $3, $4)
    ON CONFLICT (endpoint) DO UPDATE SET player_id = $1, p256dh = $3, auth = $4, created_at = NOW()`, [playerId, sub.endpoint, sub.p256dh, sub.auth]);
  await db.query('DELETE FROM push_subscriptions WHERE player_id = $1 AND id NOT IN (SELECT id FROM push_subscriptions WHERE player_id = $1 ORDER BY created_at DESC, id LIMIT $2)', [playerId, MAX_DEVICES]);
}
const removeDevice = (playerId, endpoint) => db.query('DELETE FROM push_subscriptions WHERE player_id = $1 AND endpoint = $2', [playerId, String(endpoint || '')]);
const removeAll = (playerId) => db.query('DELETE FROM push_subscriptions WHERE player_id = $1', [playerId]);
const forget = (ids) => db.query('DELETE FROM push_subscriptions WHERE id = ANY($1::uuid[])', [ids]);

async function prefsOf(playerId) {
  const r = (await db.query('SELECT turn, friends, invites FROM notify_prefs WHERE player_id = $1', [playerId])).rows[0];
  return r || { turn: true, friends: true, invites: true };
}
async function setPref(playerId, kind, on) {
  if (!KINDS.includes(kind)) return;
  await db.query(`INSERT INTO notify_prefs (player_id, ${kind}) VALUES ($1, $2) ON CONFLICT (player_id) DO UPDATE SET ${kind} = $2`, [playerId, on === true]);
}

/** The devices of these players that want this kind: [{ id, player_id, endpoint, p256dh, auth }]. */
async function devicesFor(playerIds, kind) {
  if (!KINDS.includes(kind) || !playerIds.length) return [];
  return (await db.query(`SELECT s.id, s.player_id, s.endpoint, s.p256dh, s.auth FROM push_subscriptions s LEFT JOIN notify_prefs n ON n.player_id = s.player_id
    WHERE s.player_id = ANY($1::uuid[]) AND COALESCE(n.${kind}, TRUE)`, [playerIds])).rows;
}

/** The friends of a player who have a device to tell and nobody blocked in either direction. */
async function friendsToTell(playerId) {
  return (await db.query(`SELECT DISTINCT s.player_id AS id FROM friendships f
      JOIN push_subscriptions s ON s.player_id = CASE WHEN f.player_a_id = $1 THEN f.player_b_id ELSE f.player_a_id END
     WHERE (f.player_a_id = $1 OR f.player_b_id = $1)
       AND NOT EXISTS (SELECT 1 FROM player_blocks b WHERE (b.blocker_id = $1 AND b.blocked_id = s.player_id) OR (b.blocker_id = s.player_id AND b.blocked_id = $1))`, [playerId])).rows.map((r) => r.id);
}

module.exports = { KINDS, MAX_DEVICES, addDevice, removeDevice, removeAll, forget, prefsOf, setPref, devicesFor, friendsToTell };
