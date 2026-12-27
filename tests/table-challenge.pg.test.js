'use strict';
require('./helpers/env');
// The weekly table challenge on a REAL PostgreSQL: asking friends, joining, leaving, which games count, and one payment a week.
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const testdb = require('./helpers/testdb');

let passed = 0;
async function test(name, fn) { try { await fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n' + e.stack); process.exitCode = 1; } }

(async () => {
  const t = await testdb.create();
  process.env.DATABASE_URL = t.url;
  let x = null;
  try {
    await require('../db/migrate').migrate();
    x = await t.client();
    const q = async (sql, params) => (await x.query(sql, params)).rows;
    const matches = require('../db/matches'), C = require('../db/tableChallenge'), wallet = require('../db/wallet');
    const { weekOf, TEAM_COINS } = require('../lib/tableChallenge');
    const mk = async (u, anon = false) => (await q('INSERT INTO players (username, display_name, is_anonymous) VALUES ($1,$2,$3) RETURNING id', [anon ? null : u, u, anon]))[0].id;
    const befriend = (a, b) => q('INSERT INTO friendships (player_a_id, player_b_id) VALUES (LEAST($1::uuid,$2::uuid), GREATEST($1::uuid,$2::uuid))', [a, b]);
    const [ann, bob, cat, dan, gus] = [await mk('ann'), await mk('bob'), await mk('cat'), await mk('dan'), await mk('gus', true)];
    for (const f of [bob, cat, dan]) await befriend(ann, f);
    await befriend(cat, dan);
    const P = (id, seat, over = {}) => ({ playerId: id, name: 'x', seat, score: 0, isWinner: false, isBot: false, leftEarly: false, isGuest: false, ...over });
    const play = async (parts, extra = {}) => { const key = randomUUID(); await matches.recordMatch({ matchKey: key, roomCode: 'ROOM', gameId: 'ludo', seats: parts.length, options: {}, completed: true, tableHumans: parts.length, participants: parts, ...extra }); return key; };
    const team = async (id) => (await C.challengeState(id)).team;
    const paid = async (id) => (await q("SELECT COALESCE(SUM(delta), 0)::int AS n FROM coin_ledger WHERE player_id = $1 AND reason = 'team'", [id]))[0].n;
    // the goal is fixed for the test, whatever week it runs in
    const fixGoal = (goal) => q('UPDATE table_challenges SET goal = $1', [goal]);

    await test('only friends can be asked; the first question starts the team', async () => {
      await assert.rejects(() => C.invite(bob, ['cat']), /only ask your friends/);
      await assert.rejects(() => C.invite(ann, []), /Pick the friends/);
      assert.equal(await team(ann), null);
      assert.deepEqual((await C.invite(ann, ['bob', 'cat'])).sort(), [bob, cat].sort());
      assert.deepEqual(await C.invite(ann, ['bob']), [], 'asked already: nobody new');
      await fixGoal('games-10');
      const s = await team(ann);
      assert.deepEqual([s.members.map((m) => m.username), s.invited.length, s.progress], [['ann'], 2, 0]);
      const i = (await C.challengeState(bob)).invites;
      assert.deepEqual([i.length, i[0].username, i[0].members], [1, 'ann', 1]);
    });
    await test('joining, declining, and one team a week', async () => {
      const id = (await C.challengeState(bob)).invites[0].id;
      await C.join(bob, id);
      await assert.rejects(() => C.join(dan, id), /no longer open/, 'dan was not asked');
      assert.deepEqual(await C.invite(cat, ['dan']), [dan], 'cat starts another team before answering');
      await assert.rejects(() => C.join(cat, id), /already on a team/);
      await assert.rejects(() => C.invite(ann, ['cat', 'dan']).then(() => C.invite(cat, ['ann'])), /another team/);
      await C.decline(cat, id);
      await C.leave(cat);
      assert.equal((await q('SELECT COUNT(*)::int AS n FROM table_challenges'))[0].n, 1, 'a team with nobody on it is gone, with its invitations');
      assert.equal((await C.challengeState(cat)).invites.length, 0);
    });
    await test('a game counts when two of the team finish it, and once', async () => {
      const before = (await team(ann)).progress;
      await play([P(ann, 0), P(cat, 1)]);                              // cat is not on the team
      await play([P(ann, 0), P(bob, 1)], { completed: false });
      await play([P(ann, 0), P(bob, 1, { leftEarly: true })]);
      await play([P(ann, 0), P(gus, 1, { isGuest: true }), P(null, 2, { isBot: true })]);
      assert.equal((await team(ann)).progress, before);
      const rec = { matchKey: randomUUID(), roomCode: 'R', gameId: 'ludo', seats: 2, options: {}, completed: true, tableHumans: 2, participants: [P(ann, 0), P(bob, 1)] };
      await matches.recordMatch(rec); await matches.recordMatch(rec);
      const s = await team(bob);
      assert.equal(s.progress, before + 1);
      assert.deepEqual(s.members.map((m) => m.played), [1, 1]);
    });
    await test('reaching the goal pays everybody who played their part, once a week', async () => {
      await C.invite(ann, ['cat']); await C.join(cat, (await C.challengeState(cat)).invites[0].id);
      await play([P(ann, 0), P(cat, 1)]); // cat plays one: not enough for a share
      for (let i = 0; i < 7; i++) await play([P(ann, 0), P(bob, 1)]);
      assert.deepEqual([(await team(ann)).progress, (await team(ann)).done, await paid(ann)], [9, false, 0]);
      const key = await play([P(ann, 0), P(bob, 1)]);
      assert.deepEqual([(await team(ann)).done, await paid(ann), await paid(bob), await paid(cat)], [true, TEAM_COINS, TEAM_COINS, 0]);
      assert.equal((await wallet.gameRewards(ann, key)).team, TEAM_COINS, 'the game-over card can say so');
      await play([P(cat, 0), P(bob, 1)]);
      assert.deepEqual([await paid(cat), await paid(bob)], [TEAM_COINS, TEAM_COINS], 'cat has played two now; bob is not paid again');
      assert.ok((await team(ann)).members.every((m) => m.paid));
    });
    await test('leaving and joining another team does not pay twice; two games finishing together both count', async () => {
      await C.leave(bob); await C.leave(ann); await C.leave(cat);
      assert.equal(await team(ann), null);
      await C.invite(cat, ['dan', 'ann']); await fixGoal('games-10');
      for (const p of [dan, ann]) await C.join(p, (await C.challengeState(p)).invites[0].id);
      await Promise.all(Array.from({ length: 10 }, (_, i) => play([P(i % 2 ? ann : cat, 0), P(dan, 1)])));
      assert.deepEqual([(await team(dan)).progress, await paid(ann), await paid(cat), await paid(dan)], [10, TEAM_COINS, TEAM_COINS, TEAM_COINS]);
    });
    await test('a blocked player is not asked and cannot join; an account that goes takes its rows with it', async () => {
      const eve = await mk('eve'); await befriend(ann, eve);
      await C.invite(ann, ['eve']);
      await q('INSERT INTO player_blocks (blocker_id, blocked_id) VALUES ($1, $2)', [eve, dan]);
      const id = (await C.challengeState(eve)).invites[0].id;
      await assert.rejects(() => C.join(eve, id), /cannot join/);
      await q('DELETE FROM players WHERE id = $1', [ann]);
      assert.equal((await C.challengeState(eve)).invites.length, 0, 'the person who asked is gone');
      assert.deepEqual((await team(dan)).members.map((m) => m.username).sort(), ['cat', 'dan']);
    });
    await test('last week is over: the state starts fresh, and old teams are deleted', async () => {
      const next = Date.now() + 7 * 86400000;
      assert.equal((await C.challengeState(dan, next)).team, null);
      assert.equal(await C.purgeOldChallenges(), 0);
      await q('UPDATE table_challenges SET week = $1', [weekOf(Date.now() - 70 * 86400000)]);
      assert.equal(await C.purgeOldChallenges(), 1);
      assert.equal((await q('SELECT COUNT(*)::int AS n FROM table_challenge_members'))[0].n, 0);
    });
    console.log(`\n${passed} table challenge database tests passed`);
  } finally {
    if (x) await x.end().catch(() => {});
    await require('../db/pool').close();
    await t.drop();
  }
})().catch((e) => { console.error(e); process.exit(1); });
