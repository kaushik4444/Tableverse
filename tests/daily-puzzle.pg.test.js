'use strict';
require('./helpers/env');
// Daily puzzle results on a REAL PostgreSQL: one result a day, streaks, and friends' times only after your own puzzle is over.
const assert = require('node:assert/strict');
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
    const D = require('../db/daily'), { dayOf, shiftDay } = require('../lib/dailyPuzzle');
    const mk = async (u) => (await q('INSERT INTO players (username, display_name) VALUES ($1,$1) RETURNING id', [u]))[0].id;
    const befriend = (a, b) => q('INSERT INTO friendships (player_a_id, player_b_id) VALUES (LEAST($1::uuid,$2::uuid), GREATEST($1::uuid,$2::uuid))', [a, b]);
    const [ann, bob, cat, dan] = [await mk('ann'), await mk('bob'), await mk('cat'), await mk('dan')];
    await befriend(ann, bob); await befriend(ann, dan);
    const today = dayOf(), ok = (seconds, mistakes = 0) => ({ solved: true, seconds, mistakes });

    await test('the first result of a day stays', async () => {
      await D.saveResult(bob, today, ok(200)); await D.saveResult(bob, today, ok(5));
      assert.deepEqual(await D.resultOf(bob, today), { solved: true, seconds: 200, mistakes: 0 });
    });
    await test('friends’ times are not shown before the player is done, and strangers never', async () => {
      await D.saveResult(cat, today, ok(10)); await D.saveResult(dan, today, { solved: false, seconds: 50, mistakes: 3 });
      const before = await D.dailyState(ann);
      assert.deepEqual([before.mine, before.friends], [null, []]);
      await D.saveResult(ann, today, ok(300, 1));
      const after = await D.dailyState(ann);
      assert.deepEqual(after.friends.map((f) => [f.username, f.solved, f.seconds]), [['bob', true, 200], ['dan', false, 50]]);
      await q('INSERT INTO player_blocks (blocker_id, blocked_id) VALUES ($1, $2)', [bob, ann]);
      assert.deepEqual((await D.dailyState(ann)).friends.map((f) => f.username), ['dan'], 'a block hides the time');
    });
    await test('the streak counts solved days only', async () => {
      await D.saveResult(ann, shiftDay(today, -1), ok(100)); await D.saveResult(ann, shiftDay(today, -2), { solved: false, seconds: 9, mistakes: 3 });
      for (const n of [-3, -4, -5]) await D.saveResult(ann, shiftDay(today, n), ok(100));
      const s = await D.dailyState(ann);
      assert.deepEqual([s.streak, s.best], [2, 3]);
    });
    await test('results go with the account', async () => {
      await q('DELETE FROM players WHERE id = $1', [ann]);
      assert.equal((await q('SELECT COUNT(*)::int AS n FROM daily_results WHERE player_id = $1', [ann]))[0].n, 0);
    });
  } finally {
    if (x) await x.end();
    await require('../db/pool').close();
    await t.drop();
  }
  console.log(`\n${passed} passed`);
})().catch((e) => { console.error(e); process.exit(1); });
