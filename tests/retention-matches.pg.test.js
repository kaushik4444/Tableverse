'use strict';
require('./helpers/env');
// Finished-match retention on a REAL PostgreSQL (throw-away database, tests/helpers/testdb.js). The purge archives each
// player's totals and deletes matches older than 24 months: every lifetime figure, the level, the XP and the stored ratings
// stay the same. Afterwards a full ratings replay is refused, incremental rating still works, runs repeat safely, a run
// that finds the lock held does nothing, and account deletion still works. Runs only with TEST_DATABASE_URL (npm run test:pg).
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const testdb = require('./helpers/testdb');

let passed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n' + e.stack); process.exitCode = 1; }
}

const DAY = 24 * 3600 * 1000;
const monthsAgo = (m) => new Date(Date.now() - m * 30 * DAY);

(async () => {
  const t = await testdb.create();
  try {
    process.env.DATABASE_URL = t.url;
    await require('../db/migrate').migrate();
    const x = await t.client();
    const q = async (sql, params) => (await x.query(sql, params)).rows;
    const matches = require('../db/matches');
    const ps = require('../db/playerStats');
    const ratings = require('../db/ratings');
    const retention = require('../db/retention');
    const account = require('../db/account');
    const db = require('../db/pool');

    const mk = async (u) => (await q('INSERT INTO players (username, display_name, is_anonymous) VALUES ($1, $2, FALSE) RETURNING id', [u, u]))[0].id;
    const [ann, bob, eve] = [await mk('ann'), await mk('bob'), await mk('eve')];
    const P = (id, seat, over = {}) => ({ playerId: id, name: 'x', seat, score: 0, isWinner: false, isDraw: false, isBot: false,
      leftEarly: false, forfeit: false, isGuest: !id, secondsPlayed: 600, ...over });
    const record = (when, parts, extra = {}) => matches.recordMatch({
      matchKey: extra.unkeyed ? null : crypto.randomUUID(), roomCode: 'RTN', gameId: extra.gameId || 'chess',
      seats: parts.length, options: {}, startedAt: new Date(when.getTime() - 900000), finishedAt: when, completed: true,
      tableHumans: extra.tableHumans ?? 2, participants: parts,
    });

    // Old matches (25 months): wins, losses, draws, early leavers, forfeits, a bot, a guest seat, an unkeyed record and a
    // solo Falling Blocks run (no winner). Recent matches (1 month) stay.
    const old = monthsAgo(25);
    const recent = monthsAgo(1);
    for (let i = 0; i < 12; i++) {
      await record(new Date(old.getTime() + i * 60000), [
        P(ann, 0, { isWinner: i % 2 === 0, secondsPlayed: 300 + i * 37 }),
        P(bob, 1, { isWinner: i % 2 === 1, secondsPlayed: 500 + i * 11 }),
        P(eve, 2, { isDraw: i % 3 === 0, leftEarly: i % 4 === 0, forfeit: i % 4 === 0, secondsPlayed: 90 }),
      ]);
    }
    await record(new Date(old.getTime() + 99 * 60000), [P(ann, 0, { isWinner: true, secondsPlayed: 421 }), P(null, 1, { isBot: true, secondsPlayed: 0 }), P(null, 2, { isWinner: false, secondsPlayed: 300 })], { unkeyed: true });
    await record(new Date(old.getTime() + 100 * 60000), [P(ann, 0, { isWinner: true, secondsPlayed: 800 })], { gameId: 'fallingblocks', tableHumans: 1 });
    await record(new Date(old.getTime() + 101 * 60000), [P(ann, 0, { leftEarly: true, secondsPlayed: 70 }), P(bob, 1, { isWinner: true, secondsPlayed: 300 })], { unkeyed: true });
    for (let i = 0; i < 4; i++) {
      await record(new Date(recent.getTime() + i * 60000), [P(ann, 0, { isWinner: i === 0, secondsPlayed: 640 }), P(bob, 1, { isWinner: i !== 0, secondsPlayed: 610 })]);
    }

    // Every figure a purge must keep, for ann, bob and eve
    const snapshot = async () => {
      const [stats, progress, profile, staff, directory, rating] = await Promise.all([
        matches.getPlayerStats(ann),
        matches.getProgress(ann),
        matches.getPlayerProfile(ann),
        ps.playerProfile({ username: 'ann', actorId: null }),
        ps.listPlayers({ q: '', sort: 'games' }),
        q('SELECT player_id, game_id, scope, rating, rated_games FROM player_ratings ORDER BY player_id, game_id, scope'),
      ]);
      const row = (name) => directory.players.find((p) => p.username === name);
      return {
        stats,
        level: progress.account,
        games: progress.games,
        penalised: progress.penalisedLeaves,
        profile: {
          played: profile.played, wins: profile.wins, draws: profile.draws, losses: profile.losses,
          perGame: profile.perGame.map((g) => [g.gameId, g.played, g.wins, g.draws, g.losses]),
        },
        staff: {
          games: staff.totals.games, rated: staff.totals.rated, wins: staff.totals.wins, draws: staff.totals.draws,
          losses: staff.totals.losses, leftEarly: staff.totals.leftEarly, minutes: staff.totals.minutes,
          perGame: staff.perGame.map((g) => [g.gameId, g.games, g.wins, g.draws, g.leftEarly, g.minutes]),
        },
        directory: ['ann', 'bob', 'eve'].map((n) => { const r = row(n); return r && [r.games, r.rated, r.wins, r.draws, r.leftEarly, r.minutes, r.level]; }),
        rating,
      };
    };

    // Production always has rated history before a purge: rate everything once, so the ratings are the stored, complete ones
    await ratings.rebuildRatings();
    const before = await snapshot();
    const due = await retention.dueCounts();
    const totalBefore = (await q('SELECT COUNT(*)::int AS n FROM matches'))[0].n;

    await test('before the run: exactly the 15 old matches are due, the 4 recent ones are not', async () => {
      assert.equal(due.matches, 15);
      assert.equal(totalBefore, 19);
    });

    await test('a run that finds the purge lock held by another connection does nothing', async () => {
      const other = await t.client();
      await other.query('BEGIN');
      await other.query('SELECT pg_advisory_xact_lock($1)', [retention.LOCK_KEY]);
      try {
        const r = await retention.runRetention();
        assert.equal(r.skipped, true);
        assert.equal(r.matches, 0);
      } finally {
        await other.query('ROLLBACK');
      }
      assert.equal((await q('SELECT COUNT(*)::int AS n FROM matches'))[0].n, totalBefore);
    });

    let run;
    await test('the run deletes the 15 old matches and writes the archive and the purge mark', async () => {
      run = await retention.runRetention();
      assert.equal(run.skipped, false);
      assert.equal(run.matches, 15);
      assert.equal((await q('SELECT COUNT(*)::int AS n FROM matches'))[0].n, 4);
      assert.ok((await q('SELECT COUNT(*)::int AS n FROM player_match_archive'))[0].n > 0);
      assert.equal((await q("SELECT COUNT(*)::int AS n FROM retention_marks WHERE name = 'matches_purged'"))[0].n, 1);
    });

    await test('every lifetime figure, the level, the XP and the stored ratings are unchanged by the purge', async () => {
      const after = await snapshot();
      assert.deepEqual(after.stats, before.stats);
      assert.deepEqual(after.level, before.level);
      assert.deepEqual(after.games, before.games);
      assert.equal(after.penalised, before.penalised);
      assert.deepEqual(after.profile, before.profile);
      assert.deepEqual(after.staff, before.staff);
      assert.deepEqual(after.directory, before.directory);
      assert.deepEqual(after.rating, before.rating);
    });

    await test('a second run finds nothing to do', async () => {
      const again = await retention.runRetention();
      assert.equal(again.matches, 0);
      assert.equal(again.batches, 0);
      assert.equal(again.skipped, false);
    });

    await test('a full ratings replay is refused after the purge, and the stored ratings are kept', async () => {
      const ratingsBefore = JSON.stringify(await q('SELECT player_id, game_id, scope, rating, rated_games FROM player_ratings ORDER BY 1,2,3'));
      await assert.rejects(ratings.rebuildRatings(), (e) => e.name === 'RatingsRefused');
      assert.equal(JSON.stringify(await q('SELECT player_id, game_id, scope, rating, rated_games FROM player_ratings ORDER BY 1,2,3')), ratingsBefore);
    });

    await test('a new match after the purge is still rated incrementally, and only that match is processed', async () => {
      await record(new Date(), [P(ann, 0, { isWinner: true, secondsPlayed: 500 }), P(bob, 1, { secondsPlayed: 500 })]);
      const r = await ratings.rebuildRatingsIncremental();
      assert.equal(r.mode, 'incremental');
      assert.equal(r.matches, 1);
      assert.equal((await q('SELECT COUNT(*)::int AS n FROM matches WHERE NOT rating_processed'))[0].n, 0);
    });

    await test('account deletion after the purge removes that account and its archive rows only', async () => {
      const annBefore = JSON.stringify(await matches.getPlayerStats(ann));
      await db.withTransaction((c) => account.removePlayerTx(c, eve, { allowOwner: false }));
      assert.equal((await q('SELECT COUNT(*)::int AS n FROM player_match_archive WHERE player_id = $1', [eve]))[0].n, 0);
      assert.equal((await q('SELECT COUNT(*)::int AS n FROM players WHERE id = $1', [eve]))[0].n, 0);
      assert.equal(JSON.stringify(await matches.getPlayerStats(ann)), annBefore);
    });
  } finally {
    await t.drop();
  }
  console.log(`\n${passed} retention match tests passed`);
})().catch((e) => { console.error(e); process.exitCode = 1; });
