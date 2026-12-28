'use strict';
require('./helpers/env');
// The "this week" rating board on a REAL PostgreSQL: only the last 7 days, only opted-in people, at least 3 games, ordered by gain.
const assert = require('node:assert/strict');
const testdb = require('./helpers/testdb');

(async () => {
  const t = await testdb.create();
  process.env.DATABASE_URL = t.url;
  let x = null;
  try {
    await require('../db/migrate').migrate();
    x = await t.client();
    const q = async (sql, params) => (await x.query(sql, params)).rows;
    const ratings = require('../db/ratings');
    const mk = async (u, optIn) => (await q("INSERT INTO players (username, display_name, leaderboard_opt_in, is_anonymous) VALUES ($1,$2,$3,FALSE) RETURNING id", [u, u.toUpperCase(), optIn]))[0].id;
    const [ann, bob, cyn, dia] = [await mk('ann', true), await mk('bob', true), await mk('cyn', true), await mk('dia', false)];
    // each event: a finished match `ago` days back with one rating event for the player
    async function ev(player, delta, ago, game = 'chess') {
      const [m] = await q(`INSERT INTO matches (room_code, game_id, seats, match_key, started_at, finished_at, completed) VALUES ('R', $1, 2, gen_random_uuid(), NOW() - ($2 * INTERVAL '1 day'), NOW() - ($2 * INTERVAL '1 day'), TRUE) RETURNING id`, [game, ago]);
      await q("INSERT INTO rating_events (match_id, player_id, game_id, scope, delta, rating_before, rating_after) VALUES ($1,$2,$3,'lifetime',$4::numeric,1000,1000+$4::numeric)", [m.id, player, game, delta]);
    }
    for (const d of [10, 12, -4]) await ev(ann, d, 1); // +18 over 3 games
    for (const d of [30, -5, 6]) await ev(bob, d, 2); // +31 over 3 games
    for (const d of [50, 40]) await ev(cyn, d, 1); // only 2 games
    for (const d of [20, 20, 20]) await ev(dia, d, 1); // opted out
    await ev(ann, 100, 9); // older than 7 days
    await ev(ann, 100, 1, 'ludo'); // another game
    const board = await ratings.ratingWeekBoard({ gameId: 'chess' });
    assert.deepEqual(board.map((r) => [r.username, r.gain, r.ratedGames]), [['bob', 31, 3], ['ann', 18, 3]]);
    assert.deepEqual((await ratings.ratingWeekBoard({ gameId: 'ludo' })).length, 0, 'one game is under the minimum');
    console.log('  ok  this-week board: window, opt-in, minimum and order');

    // the best board: the highest rating ever reached, and never below the one now
    const now = (player, rating, n) => q("INSERT INTO player_ratings (player_id, game_id, scope, rating, rated_games) VALUES ($1,'chess','lifetime',$2,$3)", [player, rating, n]);
    await now(ann, 1050, 5); // once reached 1100
    await now(bob, 1120.4, 5); // higher now than any kept result
    await now(cyn, 1300, 4); // too few games
    await now(dia, 1400, 9); // opted out
    const best = await ratings.ratingBestBoard({ gameId: 'chess' });
    assert.deepEqual(best.map((r) => [r.username, r.rating, r.ratedGames]), [['bob', 1120, 5], ['ann', 1100, 5]]);
    assert.equal(Number((await ratings.ratingOwnBest({ playerId: ann, gameId: 'chess' })).rating), 1100);
    assert.equal(Number((await ratings.ratingOwnBest({ playerId: dia, gameId: 'chess' })).rating), 1400, 'your own is shown to you, on the boards or not');
    assert.equal(await ratings.ratingOwnBest({ playerId: ann, gameId: 'ludo' }), null);
    console.log('  ok  best board: the peak, opt-in, minimum and order');
  } catch (e) { console.error('FAIL\n' + e.stack); process.exitCode = 1; }
  finally { try { if (x) await x.end(); await require('../db/pool').end?.(); } catch { /* ignore */ } await t.drop(); }
})();
