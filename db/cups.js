'use strict';
/** Cups between friends (migration 057; the draw and the rounds are in lib/cup.js, the tables they are played at in server.js). */
const db = require('./pool');
const { looksOf } = require('../lib/ratingBoard');
const { AuthError } = require('./auth');
const cup = require('../lib/cup');

const DAY = 24 * 60 * 60 * 1000;
const MAX_OPEN = 3; // cups one person may have running at a time
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const need = () => { if (!db.hasDatabase()) throw new AuthError('Cups need the database to be configured.', 503); };
const idOf = (v) => { if (typeof v !== 'string' || !UUID.test(v)) throw new AuthError('Invalid request.', 400); return v; };
const gone = () => new AuthError('That cup is over or was called off.', 404);
const asMatch = (m) => ({ round: m.round, slot: m.slot, a: m.a_id, b: m.b_id, winner: m.winner_id, decided: m.decided });
const matchesOf = async (q, id) => (await q('SELECT round, slot, a_id, b_id, winner_id, decided FROM cup_matches WHERE cup_id = $1 ORDER BY round, slot', [id])).rows.map(asMatch);

/** The cups a player is in or was asked to: running ones, and those that finished in the last three days. */
async function cupsOf(playerId, now = Date.now()) {
  need();
  const cups = (await db.query(`SELECT c.id, c.host_id, c.game_id, c.status, c.winner_id FROM cups c JOIN cup_players m ON m.cup_id = c.id
     WHERE m.player_id = $1 AND (m.status = 'in' OR c.status = 'open') AND (c.status <> 'done' OR c.done_at > $2) ORDER BY c.status = 'done', c.created_at DESC LIMIT 10`, [playerId, new Date(now - 3 * DAY)])).rows;
  if (!cups.length) return [];
  const ids = cups.map((c) => c.id);
  const [people, matches] = await Promise.all([
    db.query(`SELECT m.cup_id, m.status, p.id, p.username, p.display_name, p.avatar, p.hat, p.outfit, p.doll_move AS move FROM cup_players m JOIN players p ON p.id = m.player_id WHERE m.cup_id = ANY($1::uuid[]) ORDER BY m.status = 'asked', p.username`, [ids]),
    db.query('SELECT cup_id, round, slot, a_id, b_id, winner_id, decided FROM cup_matches WHERE cup_id = ANY($1::uuid[]) ORDER BY round, slot', [ids]),
  ]);
  return cups.map((c) => {
    const who = people.rows.filter((p) => p.cup_id === c.id), all = matches.rows.filter((m) => m.cup_id === c.id).map(asMatch);
    const rounds = all.reduce((n, m) => Math.max(n, m.round), 0), name = (id) => { const p = who.find((x) => x.id === id); return p ? p.username : null; };
    const next = c.status === 'playing' ? cup.matchOf(all, playerId) : null;
    return {
      id: c.id, gameId: c.game_id, status: c.status, mine: c.host_id === playerId, host: name(c.host_id), answer: (who.find((p) => p.id === playerId) || {}).status, winner: name(c.winner_id),
      players: who.map((p) => ({ username: p.username, name: p.display_name || p.username, ...looksOf(p), status: p.status, me: p.id === playerId })),
      rounds: Array.from({ length: rounds }, (_, i) => ({ name: cup.roundName(i + 1, rounds), matches: all.filter((m) => m.round === i + 1).map((m) => ({ slot: m.slot, a: name(m.a), b: name(m.b), winner: name(m.winner), bye: cup.isBye(m) && m.decided })) })),
      play: next ? { round: next.round, against: name(next.a === playerId ? next.b : next.a) } : null,
    };
  });
}

/** Starts a cup and asks the friends. Returns { id, playerIds } of the people asked. */
async function open(playerId, { gameId, usernames }) {
  need();
  if (!cup.GAMES.includes(gameId)) throw new AuthError('Pick one of the games a cup is played in.', 400);
  const names = [...new Set((Array.isArray(usernames) ? usernames : []).filter((u) => typeof u === 'string').map((u) => u.trim().toLowerCase()).filter(Boolean))];
  if (names.length < cup.MIN_PLAYERS - 1 || names.length > cup.MAX_PLAYERS - 1) throw new AuthError(`Ask ${cup.MIN_PLAYERS - 1} to ${cup.MAX_PLAYERS - 1} friends.`, 400);
  return db.withTransaction(async (client) => {
    const q = (sql, p) => client.query(sql, p);
    await q('SELECT 1 FROM players WHERE id = $1 FOR UPDATE', [playerId]);
    if ((await q("SELECT COUNT(*)::int AS n FROM cups WHERE host_id = $1 AND status <> 'done'", [playerId])).rows[0].n >= MAX_OPEN) throw new AuthError(`You can run ${MAX_OPEN} cups at a time.`, 409);
    const friends = (await q(`SELECT p.id FROM players p WHERE p.username = ANY($2::text[])
        AND EXISTS (SELECT 1 FROM friendships f WHERE (f.player_a_id = $1 AND f.player_b_id = p.id) OR (f.player_b_id = $1 AND f.player_a_id = p.id))
        AND NOT EXISTS (SELECT 1 FROM player_blocks b WHERE (b.blocker_id = $1 AND b.blocked_id = p.id) OR (b.blocker_id = p.id AND b.blocked_id = $1))`, [playerId, names])).rows.map((f) => f.id);
    if (friends.length !== names.length) throw new AuthError('You can only ask your friends.', 403);
    const id = (await q('INSERT INTO cups (host_id, game_id) VALUES ($1, $2) RETURNING id', [playerId, gameId])).rows[0].id;
    await q("INSERT INTO cup_players (cup_id, player_id, status) VALUES ($1, $2, 'in')", [id, playerId]);
    await q('INSERT INTO cup_players (cup_id, player_id) SELECT $1, UNNEST($2::uuid[])', [id, friends]);
    return { id, playerIds: friends };
  });
}

/** Runs `fn` with the cup locked, so two results or answers at once follow each other. */
const locked = (id, fn) => db.withTransaction(async (client) => {
  const q = (sql, p) => client.query(sql, p), c = (await q('SELECT id, host_id, game_id, status FROM cups WHERE id = $1 FOR UPDATE', [idOf(id)])).rows[0];
  if (!c) throw gone();
  return fn(q, c);
});

async function answer(playerId, id, yes) {
  need();
  return locked(id, async (q, c) => {
    if (c.status !== 'open') throw new AuthError('That cup has started already.', 409);
    if (c.host_id === playerId) throw new AuthError('You started this cup. Call it off instead.', 400);
    const r = yes === true ? await q("UPDATE cup_players SET status = 'in' WHERE cup_id = $1 AND player_id = $2", [id, playerId]) : await q('DELETE FROM cup_players WHERE cup_id = $1 AND player_id = $2', [id, playerId]);
    if (!r.rowCount) throw gone();
    return c.host_id;
  });
}

const save = async (q, id, changed) => { for (const m of changed) await q('UPDATE cup_matches SET a_id = $4, b_id = $5, winner_id = $6, decided = $7 WHERE cup_id = $1 AND round = $2 AND slot = $3', [id, m.round, m.slot, m.a, m.b, m.winner, Boolean(m.winner)]); };

/** The host makes the draw among everybody who said yes. Returns the ids of the players. */
async function begin(playerId, id, rng = Math.random) {
  need();
  return locked(id, async (q, c) => {
    if (c.host_id !== playerId) throw gone();
    if (c.status !== 'open') throw new AuthError('That cup has started already.', 409);
    const ids = (await q("SELECT player_id FROM cup_players WHERE cup_id = $1 AND status = 'in' ORDER BY player_id", [id])).rows.map((r) => r.player_id);
    if (ids.length < cup.MIN_PLAYERS) throw new AuthError(`A cup needs ${cup.MIN_PLAYERS} players. ${ids.length === 1 ? 'Only you are' : `${ids.length} are`} in so far.`, 409);
    for (let i = ids.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [ids[i], ids[j]] = [ids[j], ids[i]]; }
    for (const m of cup.draw(ids)) await q('INSERT INTO cup_matches (cup_id, round, slot, a_id, b_id, winner_id, decided) VALUES ($1, $2, $3, $4, $5, $6, $7)', [id, m.round, m.slot, m.a, m.b, m.winner, Boolean(m.winner)]);
    await q("DELETE FROM cup_players WHERE cup_id = $1 AND status = 'asked'", [id]);
    await q("UPDATE cups SET status = 'playing' WHERE id = $1", [id]);
    return ids;
  });
}

/** The match a player should play now: { gameId, round, slot, players: [a, b] }, or null. */
async function nextFor(playerId, id) {
  if (!db.hasDatabase() || typeof id !== 'string' || !UUID.test(id)) return null;
  const c = (await db.query("SELECT game_id FROM cups WHERE id = $1 AND status = 'playing'", [id])).rows[0];
  const m = c && cup.matchOf(await matchesOf((s, p) => db.query(s, p), id), playerId);
  return m ? { gameId: c.game_id, round: m.round, slot: m.slot, players: [m.a, m.b] } : null;
}

/**
 * Records a match. `by` is the host when they send somebody through (an opponent who never came), else null for a finished game.
 * Returns { matchPlayers, champion, everybody } or null when the match was decided already.
 */
async function result(id, round, slot, winnerId, by = null) {
  need();
  return locked(id, async (q, c) => {
    if (by && c.host_id !== by) throw gone();
    if (c.status !== 'playing') { if (by) throw gone(); return null; }
    const matches = await matchesOf(q, id), m = matches.find((x) => x.round === round && x.slot === slot);
    const changed = m && !m.decided ? cup.settle(matches, m, winnerId) : [];
    if (!changed.length) { if (by) throw new AuthError('That match is decided already.', 409); return null; }
    await save(q, id, changed);
    const champion = cup.champion(matches);
    if (champion) await q("UPDATE cups SET status = 'done', winner_id = $2, done_at = NOW() WHERE id = $1", [id, champion]);
    const everybody = (await q('SELECT player_id FROM cup_players WHERE cup_id = $1', [id])).rows.map((r) => r.player_id);
    return { gameId: c.game_id, next: changed[1] && changed[1].a && changed[1].b ? [changed[1].a, changed[1].b] : null, champion, everybody };
  });
}
/** The host sends somebody through by name. */
async function walkover(hostId, id, username, busy = () => false) {
  need(); idOf(id);
  const p = (await db.query('SELECT p.id FROM players p JOIN cup_players m ON m.player_id = p.id WHERE m.cup_id = $1 AND p.username = $2', [id, String(username || '')])).rows[0];
  const all = p ? await matchesOf((s, v) => db.query(s, v), id) : [], n = all.find((m) => cup.canSend(all, m, p.id));
  if (!n) throw new AuthError('That match is decided already.', 409);
  if (busy(id, n.round, n.slot)) throw new AuthError('They are playing right now. Let them finish.', 409);
  return { ...(await result(id, n.round, n.slot, p.id, hostId)), round: n.round, slot: n.slot };
}

async function callOff(playerId, id) {
  need();
  const people = (await db.query('SELECT player_id FROM cup_players WHERE cup_id = $1 AND player_id <> $2', [idOf(id), playerId])).rows.map((r) => r.player_id);
  const r = await db.query("DELETE FROM cups WHERE id = $1 AND host_id = $2 AND status <> 'done' RETURNING game_id", [id, playerId]);
  if (!r.rowCount) throw gone();
  return { gameId: r.rows[0].game_id, playerIds: people };
}

/** Cups nobody finished, two weeks after they were started. A finished cup is kept: the winner's badge counts it. */
const purgeStale = async (now = Date.now()) => (await db.query("DELETE FROM cups WHERE status <> 'done' AND created_at < $1", [new Date(now - 14 * DAY)])).rowCount;

module.exports = { MAX_OPEN, cupsOf, open, answer, begin, nextFor, result, walkover, callOff, purgeStale };
