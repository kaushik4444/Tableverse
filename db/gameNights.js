'use strict';
/** Planned game nights (migration 056): a host, a game, a time, and friends who say yes or no. Opening the table is lib/nightKeeper.js. */
const db = require('./pool');
const { looksOf } = require('../lib/ratingBoard');
const { AuthError } = require('./auth');

const MIN = 60 * 1000, HOUR = 60 * MIN, DAY = 24 * HOUR;
const MAX_OPEN = 5;          // nights one person may have planned at a time
const MAX_GUESTS = 11;
const SOONEST = 5 * MIN, LATEST = 60 * DAY;
const LASTS = 4 * HOUR;      // after this long a night is over and leaves the lists
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const need = () => { if (!db.hasDatabase()) throw new AuthError('Game nights need the database to be configured.', 503); };
const idOf = (v) => { if (typeof v !== 'string' || !UUID.test(v)) throw new AuthError('Invalid request.', 400); return v; };

/** Names a night's host and everybody asked. Only for people who are on it. */
async function peopleOf(nightIds) {
  if (!nightIds.length) return [];
  return (await db.query(`SELECT g.night_id, g.answer, p.id, p.username, p.display_name, p.avatar, p.hat, p.outfit, p.doll_move AS move FROM game_night_guests g JOIN players p ON p.id = g.player_id WHERE g.night_id = ANY($1::uuid[]) ORDER BY g.answer = 'no', g.answer = 'asked', p.username`, [nightIds])).rows;
}

/** The nights a player hosts or was asked to (and did not turn down), soonest first. */
async function nightsOf(playerId, now = Date.now()) {
  need();
  const nights = (await db.query(`SELECT n.id, n.game_id, n.starts_at, n.host_id, h.username, h.display_name, h.avatar, h.hat, h.outfit, h.doll_move AS move FROM game_nights n JOIN players h ON h.id = n.host_id
     WHERE n.starts_at > $2 AND (n.host_id = $1 OR EXISTS (SELECT 1 FROM game_night_guests g WHERE g.night_id = n.id AND g.player_id = $1 AND g.answer <> 'no'))
     ORDER BY n.starts_at, n.id LIMIT 20`, [playerId, new Date(now - LASTS)])).rows;
  const people = await peopleOf(nights.map((n) => n.id));
  return nights.map((n) => {
    const guests = people.filter((p) => p.night_id === n.id), me = guests.find((p) => p.id === playerId);
    return {
      id: n.id, gameId: n.game_id, startsAt: new Date(n.starts_at).toISOString(), mine: n.host_id === playerId, answer: n.host_id === playerId ? 'yes' : (me && me.answer) || 'asked',
      host: { username: n.username, name: n.display_name || n.username, ...looksOf(n) },
      guests: guests.map((p) => ({ username: p.username, name: p.display_name || p.username, ...looksOf(p), answer: p.answer, me: p.id === playerId })),
    };
  });
}

/** Plans a night and asks the friends. Returns { id, guestIds }. */
async function plan(playerId, { gameId, startsAt, usernames }, now = Date.now()) {
  need();
  const at = typeof startsAt === 'string' ? Date.parse(startsAt) : NaN;
  if (!Number.isFinite(at)) throw new AuthError('Pick a day and a time.', 400);
  if (at < now + SOONEST) throw new AuthError('Pick a time at least five minutes from now.', 400);
  if (at > now + LATEST) throw new AuthError('Pick a day within the next two months.', 400);
  const names = [...new Set((Array.isArray(usernames) ? usernames : []).filter((u) => typeof u === 'string').map((u) => u.trim().toLowerCase()).filter(Boolean))];
  if (!names.length || names.length > MAX_GUESTS) throw new AuthError(`Ask between 1 and ${MAX_GUESTS} friends.`, 400);
  return db.withTransaction(async (client) => {
    const q = (sql, p) => client.query(sql, p);
    await q('SELECT 1 FROM players WHERE id = $1 FOR UPDATE', [playerId]); // two plans at once cannot both pass the count
    if ((await q('SELECT COUNT(*)::int AS n FROM game_nights WHERE host_id = $1 AND starts_at > $2', [playerId, new Date(now)])).rows[0].n >= MAX_OPEN) throw new AuthError(`You can plan ${MAX_OPEN} game nights at a time.`, 409);
    const friends = (await q(`SELECT p.id FROM players p WHERE p.username = ANY($2::text[])
        AND EXISTS (SELECT 1 FROM friendships f WHERE (f.player_a_id = $1 AND f.player_b_id = p.id) OR (f.player_b_id = $1 AND f.player_a_id = p.id))
        AND NOT EXISTS (SELECT 1 FROM player_blocks b WHERE (b.blocker_id = $1 AND b.blocked_id = p.id) OR (b.blocker_id = p.id AND b.blocked_id = $1))`, [playerId, names])).rows;
    if (friends.length !== names.length) throw new AuthError('You can only ask your friends.', 403);
    const id = (await q('INSERT INTO game_nights (host_id, game_id, starts_at) VALUES ($1, $2, $3) RETURNING id', [playerId, gameId, new Date(at)])).rows[0].id;
    await q('INSERT INTO game_night_guests (night_id, player_id) SELECT $1, UNNEST($2::uuid[])', [id, friends.map((f) => f.id)]);
    return { id, guestIds: friends.map((f) => f.id) };
  });
}

/** A guest says yes or no; they may change their mind until it is over. Returns the host's id. */
async function answer(playerId, id, yes, now = Date.now()) {
  need();
  const r = await db.query(`UPDATE game_night_guests g SET answer = $3 FROM game_nights n WHERE n.id = g.night_id AND g.night_id = $1 AND g.player_id = $2 AND n.starts_at > $4 RETURNING n.host_id`, [idOf(id), playerId, yes === true ? 'yes' : 'no', new Date(now - LASTS)]);
  if (!r.rowCount) throw new AuthError('That game night is over or was called off.', 404);
  return r.rows[0].host_id;
}

/** The host calls it off. Returns { gameId, startsAt, guestIds } of the people to tell. */
async function callOff(playerId, id) {
  need();
  const people = (await peopleOf([idOf(id)])).filter((p) => p.answer !== 'no').map((p) => p.id);
  const r = await db.query('DELETE FROM game_nights WHERE id = $1 AND host_id = $2 RETURNING game_id, starts_at', [id, playerId]);
  if (!r.rowCount) throw new AuthError('That game night is over or was called off.', 404);
  return { gameId: r.rows[0].game_id, startsAt: new Date(r.rows[0].starts_at).toISOString(), guestIds: people };
}

/** One night with everybody on it, for opening its table: { id, gameId, startsAt, hostId, hostName, people: [{ id, answer }] }, or null. */
async function nightFor(id) {
  if (!db.hasDatabase() || typeof id !== 'string' || !UUID.test(id)) return null;
  const n = (await db.query('SELECT n.id, n.game_id, n.starts_at, n.host_id, h.display_name, h.username FROM game_nights n JOIN players h ON h.id = n.host_id WHERE n.id = $1', [id])).rows[0];
  if (!n) return null;
  return { id: n.id, gameId: n.game_id, startsAt: new Date(n.starts_at).getTime(), hostId: n.host_id, hostName: n.display_name || n.username, people: [{ id: n.host_id, answer: 'yes' }, ...(await peopleOf([id])).map((p) => ({ id: p.id, answer: p.answer }))] };
}

/** Nights still to come (or just begun), for the timers: [{ id, startsAt, reminded, opened }]. */
async function upcoming(now = Date.now()) {
  if (!db.hasDatabase()) return [];
  return (await db.query('SELECT id, starts_at, reminded_at, opened_at FROM game_nights WHERE starts_at > $1 AND opened_at IS NULL ORDER BY starts_at', [new Date(now - 30 * MIN)])).rows
    .map((n) => ({ id: n.id, startsAt: new Date(n.starts_at).getTime(), reminded: Boolean(n.reminded_at), opened: Boolean(n.opened_at) }));
}
/** Marks a step as done and says whether this call was the one that did it, so two servers never both remind. */
const mark = async (id, step) => (await db.query(`UPDATE game_nights SET ${step === 'opened' ? 'opened_at' : 'reminded_at'} = NOW() WHERE id = $1 AND ${step === 'opened' ? 'opened_at' : 'reminded_at'} IS NULL`, [id])).rowCount > 0;

/** Game nights, a week after they took place. */
const purgePast = async (now = Date.now()) => (await db.query('DELETE FROM game_nights WHERE starts_at < $1', [new Date(now - 7 * DAY)])).rowCount;

module.exports = { MAX_OPEN, MAX_GUESTS, LASTS, nightsOf, plan, answer, callOff, nightFor, upcoming, mark, purgePast };
