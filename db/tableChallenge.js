'use strict';
/** Teams of the weekly table challenge (migration 054; the goals and the coins are in lib/tableChallenge.js). */
const db = require('./pool');
const { looksOf } = require('../lib/ratingBoard');
const { AuthError } = require('./auth');
const { TEAM_COINS, TEAM_MAX, MIN_PLAYED, GOAL_BY_ID, weekOf, weekEnds, goalOf, progressOf } = require('../lib/tableChallenge');

const need = () => { if (!db.hasDatabase()) throw new AuthError('The table challenge needs the database to be configured.', 503); };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const KEEP_WEEKS = 8;
const FRIENDS = '(f.player_a_id = $1 AND f.player_b_id = p.id) OR (f.player_b_id = $1 AND f.player_a_id = p.id)';
const BLOCKED = (a, b) => `EXISTS (SELECT 1 FROM player_blocks b WHERE (b.blocker_id = ${a} AND b.blocked_id = ${b}) OR (b.blocker_id = ${b} AND b.blocked_id = ${a}))`;
const gamesOf = async (q, id) => (await q("SELECT game_id, to_char(day, 'YYYY-MM-DD') AS day, games FROM table_challenge_games WHERE challenge_id = $1", [id])).rows;

/** The player's team this week, or null. With lock, the team stays as it is until the transaction ends. */
async function teamOf(q, playerId, week, lock = false) {
  const r = await q(`SELECT c.id, c.goal, c.done_at FROM table_challenges c JOIN table_challenge_members m ON m.challenge_id = c.id WHERE m.player_id = $1 AND m.week = $2 AND m.status = 'in'${lock ? ' FOR UPDATE OF c' : ''}`, [playerId, week]);
  return r.rows[0] || null;
}

/** What the challenge card shows: this week's goal, the player's team with everybody's part, and invitations to answer. */
async function challengeState(playerId, now = Date.now()) {
  need();
  const q = (sql, p) => db.query(sql, p), week = weekOf(now), team = await teamOf(q, playerId, week);
  const goal = (team && GOAL_BY_ID.get(team.goal)) || goalOf(week);
  const out = { week, endsAt: weekEnds(week), goal: { title: goal.title, text: goal.text, target: goal.target }, coins: TEAM_COINS, minGames: MIN_PLAYED, maxTeam: TEAM_MAX, team: null, invites: [] };
  if (team) {
    const [people, games] = await Promise.all([
      q(`SELECT p.id, p.username, p.display_name, p.avatar, p.hat, p.outfit, p.doll_move AS move, m.status, m.played, EXISTS (SELECT 1 FROM coin_ledger l WHERE l.player_id = p.id AND l.reason = 'team' AND l.ref = $2) AS paid
           FROM table_challenge_members m JOIN players p ON p.id = m.player_id WHERE m.challenge_id = $1 ORDER BY m.status = 'invited', m.created_at, p.username`, [team.id, week]),
      gamesOf(q, team.id),
    ]);
    const person = (p) => ({ username: p.username, name: p.display_name || p.username, ...looksOf(p) });
    out.team = {
      progress: progressOf(goal, games), done: Boolean(team.done_at),
      members: people.rows.filter((p) => p.status === 'in').map((p) => ({ ...person(p), played: p.played, paid: p.paid, me: p.id === playerId })),
      invited: people.rows.filter((p) => p.status === 'invited').map(person),
    };
  } else {
    const r = await q(`SELECT m.challenge_id AS id, p.username, p.display_name, (SELECT COUNT(*)::int FROM table_challenge_members x WHERE x.challenge_id = m.challenge_id AND x.status = 'in') AS members
        FROM table_challenge_members m JOIN players p ON p.id = m.invited_by WHERE m.player_id = $1 AND m.week = $2 AND m.status = 'invited' AND NOT ${BLOCKED('$1', 'p.id')} ORDER BY m.created_at DESC LIMIT 10`, [playerId, week]);
    out.invites = r.rows.map((i) => ({ id: i.id, by: i.display_name || i.username, username: i.username, members: i.members }));
  }
  return out;
}

/** Asks friends onto the player's team, and starts the team when there is none. Returns the ids of the people who were newly asked. */
async function invite(playerId, usernames, now = Date.now()) {
  need();
  const names = [...new Set((Array.isArray(usernames) ? usernames : []).filter((u) => typeof u === 'string').map((u) => u.trim().toLowerCase()).filter(Boolean))];
  if (!names.length || names.length > TEAM_MAX) throw new AuthError('Pick the friends to ask.', 400);
  const week = weekOf(now);
  try {
    return await db.withTransaction(async (client) => {
      const q = (sql, p) => client.query(sql, p);
      const friends = (await q(`SELECT p.id, p.username FROM players p WHERE p.username = ANY($2::text[]) AND EXISTS (SELECT 1 FROM friendships f WHERE ${FRIENDS}) AND NOT ${BLOCKED('$1', 'p.id')} ORDER BY p.id`, [playerId, names])).rows;
      if (friends.length !== names.length) throw new AuthError('You can only ask your friends.', 403);
      let team = await teamOf(q, playerId, week, true);
      if (!team) {
        team = (await q('INSERT INTO table_challenges (week, goal) VALUES ($1, $2) RETURNING id', [week, goalOf(week).id])).rows[0];
        await q("INSERT INTO table_challenge_members (challenge_id, player_id, week, status) VALUES ($1, $2, $3, 'in')", [team.id, playerId, week]);
      }
      const there = (await q('SELECT player_id FROM table_challenge_members WHERE challenge_id = $1', [team.id])).rows.map((r) => r.player_id);
      const fresh = friends.filter((f) => !there.includes(f.id));
      if (there.length + fresh.length > TEAM_MAX) throw new AuthError(`A team has at most ${TEAM_MAX} people.`, 409);
      const busy = fresh.length ? (await q("SELECT p.username FROM table_challenge_members m JOIN players p ON p.id = m.player_id WHERE m.week = $1 AND m.status = 'in' AND m.player_id = ANY($2::uuid[]) LIMIT 1", [week, fresh.map((f) => f.id)])).rows[0] : null;
      if (busy) throw new AuthError(`@${busy.username} is on another team this week.`, 409);
      for (const f of fresh) await q("INSERT INTO table_challenge_members (challenge_id, player_id, week, status, invited_by) VALUES ($1, $2, $3, 'invited', $4)", [team.id, f.id, week, playerId]);
      return fresh.map((f) => f.id);
    });
  } catch (e) {
    if (e && e.code === '23505') throw new AuthError('Your team changed meanwhile. Try again.', 409);
    throw e;
  }
}

/** Says yes to an invitation of this week. One team at a time. */
async function join(playerId, id, now = Date.now()) {
  need();
  if (typeof id !== 'string' || !UUID.test(id)) throw new AuthError('Invalid request.', 400);
  const week = weekOf(now);
  try {
    await db.withTransaction(async (client) => {
      const q = (sql, p) => client.query(sql, p);
      await q('SELECT 1 FROM table_challenges WHERE id = $1 FOR UPDATE', [id]);
      if ((await q(`SELECT 1 FROM table_challenge_members m WHERE m.challenge_id = $2 AND m.status = 'in' AND ${BLOCKED('$1', 'm.player_id')} LIMIT 1`, [playerId, id])).rows.length) throw new AuthError('You cannot join this team.', 403);
      const r = await q("UPDATE table_challenge_members SET status = 'in' WHERE challenge_id = $1 AND player_id = $2 AND week = $3 AND status = 'invited'", [id, playerId, week]);
      if (!r.rowCount) throw new AuthError('This invitation is no longer open.', 404);
    });
  } catch (e) {
    if (e && e.code === '23505') throw new AuthError('You are already on a team this week. Leave it first.', 409);
    throw e;
  }
}

async function decline(playerId, id) {
  need();
  if (typeof id !== 'string' || !UUID.test(id)) throw new AuthError('Invalid request.', 400);
  await db.query("DELETE FROM table_challenge_members WHERE challenge_id = $1 AND player_id = $2 AND status = 'invited'", [id, playerId]);
}

/** Leaves this week's team. The games stay with the team; a team nobody is on any more is deleted, with its open invitations. */
async function leave(playerId, now = Date.now()) {
  need();
  await db.withTransaction(async (client) => {
    const q = (sql, p) => client.query(sql, p), team = await teamOf(q, playerId, weekOf(now), true);
    if (!team) return;
    await q('DELETE FROM table_challenge_members WHERE challenge_id = $1 AND player_id = $2', [team.id, playerId]);
    await q("DELETE FROM table_challenges c WHERE c.id = $1 AND NOT EXISTS (SELECT 1 FROM table_challenge_members m WHERE m.challenge_id = c.id AND m.status = 'in')", [team.id]);
  });
}

/**
 * Counts one finished match for every team with two or more members who stayed to the end, and pays the team when that reaches the goal.
 * It runs inside the transaction that saves the match, so a match counts once, and in a savepoint, so a problem here never loses the match.
 */
async function countMatch(client, { completed, gameId, participants, log = console, now = Date.now() }) {
  const ids = completed === true ? participants.filter((p) => p.accountId && !p.isBot && !p.isGuest && !p.leftEarly && !p.forfeit).map((p) => p.accountId) : [];
  if (ids.length < 2) return;
  const q = (sql, p) => client.query(sql, p), week = weekOf(now);
  try {
    await q('SAVEPOINT challenge');
    const teams = (await q("SELECT challenge_id AS id, array_agg(player_id) AS players FROM table_challenge_members WHERE week = $1 AND status = 'in' AND player_id = ANY($2::uuid[]) GROUP BY challenge_id HAVING COUNT(*) >= 2 ORDER BY challenge_id", [week, ids])).rows;
    for (const t of teams) {
      const c = (await q('SELECT goal, done_at FROM table_challenges WHERE id = $1 FOR UPDATE', [t.id])).rows[0], goal = c && GOAL_BY_ID.get(c.goal);
      if (!goal) continue;
      await q(`INSERT INTO table_challenge_games AS g (challenge_id, game_id, day) VALUES ($1, $2, $3) ON CONFLICT (challenge_id, game_id, day) DO UPDATE SET games = g.games + 1`, [t.id, gameId, new Date(now).toISOString().slice(0, 10)]);
      await q('UPDATE table_challenge_members SET played = played + 1 WHERE challenge_id = $1 AND player_id = ANY($2::uuid[])', [t.id, t.players]);
      if (!c.done_at) {
        if (progressOf(goal, await gamesOf(q, t.id)) < goal.target) continue;
        await q('UPDATE table_challenges SET done_at = NOW() WHERE id = $1', [t.id]);
      }
      // everybody who has played their part; somebody who gets there after the goal was reached is paid then
      await q("INSERT INTO coin_ledger (player_id, reason, ref, delta) SELECT player_id, 'team', $2, $3 FROM table_challenge_members WHERE challenge_id = $1 AND status = 'in' AND played >= $4 ORDER BY player_id ON CONFLICT DO NOTHING", [t.id, week, TEAM_COINS, MIN_PLAYED]);
    }
    await q('RELEASE SAVEPOINT challenge');
  } catch (e) {
    try { await q('ROLLBACK TO SAVEPOINT challenge'); } catch { /* the transaction is unusable; the caller's commit will report it */ }
    try { log.error && log.error('challenge.failed', e && e.message); } catch { /* ignore */ }
  }
}

/** Deletes the teams of weeks long past (the coins they earned stay in the ledger). */
async function purgeOldChallenges(now = Date.now()) {
  return (await db.query('DELETE FROM table_challenges WHERE week < $1', [weekOf(now - KEEP_WEEKS * 7 * 24 * 60 * 60 * 1000)])).rowCount;
}

module.exports = { challengeState, invite, join, decline, leave, countMatch, purgeOldChallenges };
