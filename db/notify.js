'use strict';
/** Which devices get a player's notifications, and which kinds they want (migration 056; sending is lib/notifier.js). */
const db = require('./pool');
const MAX_DEVICES = 5;
const KINDS = ['turn', 'friends', 'invites', 'daily', 'challenge', 'news'];

/** Remembers a browser. The same browser signed in as somebody else moves to them; more than five devices drop the oldest. */
async function addDevice(playerId, sub) {
  await db.query(`INSERT INTO push_subscriptions (player_id, endpoint, p256dh, auth) VALUES ($1, $2, $3, $4)
    ON CONFLICT (endpoint) DO UPDATE SET player_id = $1, p256dh = $3, auth = $4, created_at = NOW()`, [playerId, sub.endpoint, sub.p256dh, sub.auth]);
  await db.query('DELETE FROM push_subscriptions WHERE player_id = $1 AND id NOT IN (SELECT id FROM push_subscriptions WHERE player_id = $1 ORDER BY created_at DESC, id LIMIT $2)', [playerId, MAX_DEVICES]);
}
const removeDevice = (playerId, endpoint) => db.query('DELETE FROM push_subscriptions WHERE player_id = $1 AND endpoint = $2', [playerId, String(endpoint || '')]);
/** One device of a player, for the test notification; undefined when it is not (or no longer) theirs. */
const deviceOf = async (playerId, endpoint) => (await db.query('SELECT id, endpoint, p256dh, auth FROM push_subscriptions WHERE player_id = $1 AND endpoint = $2', [playerId, String(endpoint || '')])).rows[0];
const removeAll = (playerId) => db.query('DELETE FROM push_subscriptions WHERE player_id = $1', [playerId]);
const forget = (ids) => db.query('DELETE FROM push_subscriptions WHERE id = ANY($1::uuid[])', [ids]);

async function prefsOf(playerId) {
  const r = (await db.query('SELECT turn, friends, invites, daily, challenge, news FROM notify_prefs WHERE player_id = $1', [playerId])).rows[0];
  return r || Object.fromEntries(KINDS.map((k) => [k, true]));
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

// ---- the daily reminders (lib/reminders.js)
const DEVICE = 'EXISTS (SELECT 1 FROM push_subscriptions s WHERE s.player_id = p.id)';
const WANTS = (kind) => `COALESCE((SELECT n.${kind} FROM notify_prefs n WHERE n.player_id = p.id), TRUE)`;
const setting = async (key) => ((await db.query('SELECT value FROM site_settings WHERE key = $1', [key])).rows[0] || {}).value || '';
/** True for the first caller of a day only. */
async function claimDay(day) {
  return (await db.query(`INSERT INTO site_settings (key, value, updated_at) VALUES ('notify_day', $1, NOW())
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW() WHERE site_settings.value < EXCLUDED.value`, [day])).rowCount === 1;
}
async function lastNews() { const m = /^(\S+) (\S+)$/.exec(await setting('notify_news')); return m ? { release: m[1], sentOn: m[2] } : null; }
const saveNews = (release, sentOn) => db.query(`INSERT INTO site_settings (key, value, updated_at) VALUES ('notify_news', $1, NOW())
  ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`, [`${release} ${sentOn}`]);
/** Everybody with a device who wants this kind. */
async function wanting(kind) {
  if (!KINDS.includes(kind)) return [];
  return (await db.query(`SELECT p.id FROM players p WHERE ${DEVICE} AND ${WANTS(kind)}`)).rows.map((r) => r.id);
}
/** People who want the daily puzzle and have not done today's: { id, last, solved } (their last day, and the days they solved). */
async function dailyAudience(day) {
  return (await db.query(`SELECT p.id, to_char(MAX(d.day), 'YYYY-MM-DD') AS last, COALESCE(array_agg(to_char(d.day, 'YYYY-MM-DD')) FILTER (WHERE d.solved), '{}') AS solved
      FROM players p LEFT JOIN daily_results d ON d.player_id = p.id WHERE ${DEVICE} AND ${WANTS('daily')} GROUP BY p.id
    HAVING COALESCE(bool_or(d.day = $1::date), FALSE) = FALSE`, [day])).rows;
}
/** Members of this week's teams that have not reached the goal. */
async function challengeAudience(week) {
  return (await db.query(`SELECT p.id FROM table_challenge_members m JOIN table_challenges c ON c.id = m.challenge_id JOIN players p ON p.id = m.player_id
    WHERE m.week = $1 AND m.status = 'in' AND c.done_at IS NULL AND ${DEVICE} AND ${WANTS('challenge')}`, [week])).rows.map((r) => r.id);
}

module.exports = { claimDay, lastNews, saveNews, wanting, dailyAudience, challengeAudience, KINDS, MAX_DEVICES, addDevice, deviceOf, removeDevice, removeAll, forget, prefsOf, setPref, devicesFor, friendsToTell };
