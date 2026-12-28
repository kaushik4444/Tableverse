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
// Anchored to 12:00 UTC so the fixture bursts (a few hours long) stay on one UTC day whatever time the test runs.
// A burst that crossed midnight UTC added a day to the active-day count and failed the check at some clock times.
const monthsAgo = (m) => { const d = new Date(Date.now() - m * 30 * DAY); d.setUTCHours(12, 0, 0, 0); return d; };

(async () => {
  const t = await testdb.create();
  try {
    process.env.DATABASE_URL = t.url;
    process.env.RATINGS_LIVE = '0'; // each rebuild below is run by hand, so a live one must not get there first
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
    const [cat, dan] = [await mk('cat'), await mk('dan')];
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

    // Win streaks that cross the purge line. cat: six old wins then three recent wins (best 9, still running: current 9).
    // dan: four old wins, an old loss, two recent wins (best 4 in the archive, current 2 from the live part).
    for (let i = 0; i < 6; i++) await record(new Date(old.getTime() + (200 + i) * 60000), [P(cat, 0, { isWinner: true, secondsPlayed: 600 }), P(bob, 1, { secondsPlayed: 600 })]);
    for (let i = 0; i < 5; i++) await record(new Date(old.getTime() + (210 + i) * 60000), [P(dan, 0, { isWinner: i < 4, secondsPlayed: 600 }), P(bob, 1, { secondsPlayed: 600 })]);
    for (let i = 0; i < 3; i++) await record(new Date(recent.getTime() + (10 + i) * 60000), [P(cat, 0, { isWinner: true, secondsPlayed: 600 }), P(bob, 1, { secondsPlayed: 600 })]);
    for (let i = 0; i < 2; i++) await record(new Date(recent.getTime() + (20 + i) * 60000), [P(dan, 0, { isWinner: true, secondsPlayed: 600 }), P(bob, 1, { secondsPlayed: 600 })]);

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
          perGame: profile.perGame.map((g) => [g.gameId, g.played, g.wins, g.draws, g.losses, g.best, g.bestText]),
          streak: profile.streak, lastPlayed: profile.lastPlayed,
        },
        catStreak: (await matches.getPlayerProfile(cat)).streak,
        danStreak: (await matches.getPlayerProfile(dan)).streak,
        staff: {
          games: staff.totals.games, rated: staff.totals.rated, wins: staff.totals.wins, draws: staff.totals.draws,
          losses: staff.totals.losses, leftEarly: staff.totals.leftEarly, minutes: staff.totals.minutes,
          activeDays: staff.totals.activeDays, firstGameAt: staff.totals.firstGameAt, lastGameAt: staff.totals.lastGameAt,
          perGame: staff.perGame.map((g) => [g.gameId, g.games, g.wins, g.draws, g.leftEarly, g.minutes]),
          hourly: staff.hourly,
        },
        directory: ['ann', 'bob', 'eve'].map((n) => { const r = row(n); return r && [r.games, r.rated, r.wins, r.draws, r.leftEarly, r.minutes, r.level]; }),
        rating,
      };
    };

    // Production always has rated history before a purge: rate everything once, so the ratings are the stored, complete ones
    // the results are stored in batches: one statement per match held every player's row for seconds, and account deletion waited for it
    const { Client } = require('pg'); const send = Client.prototype.query; let statements = 0;
    Client.prototype.query = function counted(...args) { statements++; return send.apply(this, args); };
    try { await ratings.rebuildRatings(); } finally { Client.prototype.query = send; }
    const stored = Number((await q('SELECT count(*) AS n FROM matches'))[0].n);
    await test('a full replay needs far fewer statements than there are matches', async () => { assert.ok(stored > 30 && statements < stored / 2, `${statements} statements for ${stored} matches`); });
    const before = await snapshot();
    const due = await retention.dueCounts();
    const totalBefore = (await q('SELECT COUNT(*)::int AS n FROM matches'))[0].n;

    await test('before the run: exactly the 26 old matches are due, the 9 recent ones are not', async () => {
      assert.equal(due.matches, 26);
      assert.equal(totalBefore, 35);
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
    await test('the run deletes the 26 old matches and writes the archive and the purge mark', async () => {
      run = await retention.runRetention();
      assert.equal(run.skipped, false);
      assert.equal(run.matches, 26);
      assert.equal((await q('SELECT COUNT(*)::int AS n FROM matches'))[0].n, 9);
      assert.ok((await q('SELECT COUNT(*)::int AS n FROM player_match_archive'))[0].n > 0);
      assert.equal((await q("SELECT COUNT(*)::int AS n FROM retention_marks WHERE name = 'matches_purged'"))[0].n, 1);
    });

    await test('every lifetime figure, the level, the XP and the stored ratings are unchanged by the purge', async () => {
      // the comparison is only meaningful when there is something to keep: active days and hours must be non-empty before
      // ann plays on two days: the old burst (its only day in the purged matches) and the recent one
      assert.equal(before.staff.activeDays, 2);
      const hourSum = (z) => before.staff.hourly[z].reduce((a, b) => a + b, 0);
      for (const z of Object.keys(before.staff.hourly)) assert.equal(hourSum(z), before.staff.games, 'hours in ' + z);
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

    await test('the purge keeps the win streaks across the purge line, and the history says it was trimmed', async () => {
      const after = await snapshot();
      assert.deepEqual(after.catStreak, { current: 9, best: 9 });
      assert.deepEqual(after.danStreak, { current: 2, best: 4 });
      assert.deepEqual(after.profile.streak, before.profile.streak);
      assert.equal((await matches.getPlayerProfile(ann)).history.trimmed, true);
    });

    await test('the account history lists only the last 24 months and says that older games were removed', async () => {
      const h = await account.getHistory(ann);
      assert.deepEqual(h.retention, { months: 24, trimmed: true });
      assert.equal(h.total, 4); // ann's four recent games; the 26 purged ones are not listed
      assert.ok(h.items.every((i) => Date.parse(i.finishedAt) > Date.now() - 25 * 30 * DAY));
      assert.equal((await account.getHistory(cat)).total, 3);
      assert.equal((await account.getHistory(bob)).total, 9); // bob's recent games with ann, cat and dan
      assert.equal((await account.getHistory(bob)).retention.trimmed, true);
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

    await test('after the purge, deleting an account that played rated matches does not stop rating new matches', async () => {
      const zed = await mk('zed');
      await record(new Date(), [P(cat, 0, { isWinner: true }), P(zed, 1)]);
      assert.equal((await ratings.rebuildRatingsIncremental()).mode, 'incremental');
      await db.withTransaction((c) => account.removePlayerTx(c, zed, { allowOwner: false })); // zed's rated seat loses its account
      await record(new Date(), [P(cat, 0, { isWinner: true }), P(dan, 1)]);
      const catBefore = (await q("SELECT rating FROM player_ratings WHERE player_id = $1 AND game_id = 'chess' AND scope = 'lifetime'", [cat]))[0].rating;
      const r = await ratings.rebuildRatingsIncremental(); // refused (RatingsRefused) before the fix
      assert.equal(r.mode, 'forward');
      assert.equal(r.matches, 1);
      assert.equal((await q('SELECT COUNT(*)::int AS n FROM matches WHERE NOT rating_processed'))[0].n, 0);
      const catAfter = (await q("SELECT rating FROM player_ratings WHERE player_id = $1 AND game_id = 'chess' AND scope = 'lifetime'", [cat]))[0].rating;
      assert.ok(Number(catAfter) > Number(catBefore), 'the winner gained from the new match');
      // later matches keep being rated (forward until zed's match leaves the incremental check's one-day window)
      await record(new Date(), [P(dan, 0, { isWinner: true }), P(cat, 1)]);
      assert.equal((await ratings.rebuildRatingsIncremental()).matches, 1);
      assert.equal((await q('SELECT COUNT(*)::int AS n FROM matches WHERE NOT rating_processed'))[0].n, 0);
    });

    await test('after the purge, a match saved after a later one was already rated is still rated', async () => {
      await record(new Date(), [P(ann, 0, { isWinner: true }), P(dan, 1)]);
      assert.equal((await ratings.rebuildRatingsIncremental()).matches, 1);
      // saved late: it finished before the match that was just rated (a retry, a slow commit, a second server)
      const late = new Date(Date.now() - 45000);
      await record(late, [P(bob, 0, { isWinner: true }), P(cat, 1)]);
      const r = await ratings.rebuildRatingsIncremental(); // refused before the fix, and every rebuild after it too
      assert.equal(r.mode, 'forward');
      assert.equal(r.matches, 1);
      assert.equal((await q('SELECT COUNT(*)::int AS n FROM matches WHERE NOT rating_processed'))[0].n, 0);
      const [m] = await q('SELECT id, rated FROM matches WHERE finished_at = $1', [late]);
      assert.equal(m.rated, true);
      assert.equal((await q('SELECT COUNT(*)::int AS n FROM rating_events WHERE match_id = $1 AND player_id = $2', [m.id, bob]))[0].n > 0, true, 'bob has a rating change for it');
      assert.equal((await ratings.rebuildRatingsIncremental()).matches, 0, 'nothing left waiting');
    });

    await test('an account deleted while a purge waits for it does not stop the purge', async () => {
      const [gus, hal] = [await mk('gus'), await mk('hal')];
      await record(new Date(old.getTime() + 300 * 60000), [P(gus, 0, { isWinner: true }), P(hal, 1)]);
      const d = await t.client();
      try {
        await d.query('BEGIN');
        await d.query('SELECT id FROM players WHERE id = $1 FOR UPDATE', [gus]); // an account deletion in progress
        const run = retention.purgeMatchesBatch().then((r) => ({ r }), (e) => ({ e }));
        await new Promise((r) => setTimeout(r, 400)); // the purge now waits for gus's lock
        await d.query("UPDATE match_participants SET player_name = 'Deleted', player_id = NULL WHERE player_id = $1", [gus]);
        await d.query('DELETE FROM players WHERE id = $1', [gus]);
        await d.query('COMMIT');
        const out = await run;
        assert.equal(out.e, undefined, out.e && out.e.message);
        assert.equal((await q("SELECT COUNT(*)::int AS n FROM matches WHERE finished_at = $1", [new Date(old.getTime() + 300 * 60000)]))[0].n, 0, 'the old match was purged');
        assert.ok((await q('SELECT COUNT(*)::int AS n FROM player_match_archive WHERE player_id = $1', [hal]))[0].n > 0, 'hal\'s figures were archived');
      } finally { await d.end(); }
    });
  } finally {
    await t.drop();
  }
  console.log(`\n${passed} retention match tests passed`);
})().catch((e) => { console.error(e); process.exitCode = 1; });
