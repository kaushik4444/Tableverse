'use strict';
// Admin console API: authentication, authorization, CSRF, privilege escalation, owner protection, audit log, feedback.
// Runs on the in-memory store behind the real route dispatcher (see tests/helpers/adminHarness.js). The SQL is in admin.pg.test.js.
const assert = require('node:assert/strict');
const { start } = require('./helpers/adminHarness');

let passed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n' + e.stack); process.exitCode = 1; }
}

const ADMIN_GETS = ['/api/admin/me', '/api/admin/overview', '/api/admin/live', '/api/admin/funnel', '/api/admin/funnel.csv', '/api/admin/seat-balance', '/api/admin/insights', '/api/admin/matches', '/api/admin/players', '/api/admin/players/profile?username=ann', '/api/admin/health', '/api/admin/users', '/api/admin/feedback', '/api/admin/announcements', '/api/admin/audit', '/api/admin/logs'];
const ADMIN_POSTS = [
  ['/api/admin/roles', { playerId: 'p_00000000-0000-4000-8000-000000000001', role: 'admin' }],
  ['/api/admin/users/sign-out', { playerId: 'p_00000000-0000-4000-8000-000000000001' }],
  ['/api/admin/users/resend-verification', { playerId: 'p_00000000-0000-4000-8000-000000000001' }],
  ['/api/admin/feedback/status', { id: 'p_00000000-0000-4000-8000-000000000001', status: 'read' }],
  ['/api/admin/announcements', { message: 'x', durationHours: 1 }],
  ['/api/admin/announcements/update', { id: 'p_00000000-0000-4000-8000-000000000001', message: 'y' }],
  ['/api/admin/announcements/end', { id: 'p_00000000-0000-4000-8000-000000000001' }],
  ['/api/admin/game-trials', { gameId: 'chess', limit: 3 }],
];

(async () => {
  // Exercise the production store at its query boundary; the HTTP fixture below uses an in-memory store.
  const { validHistoryCursor } = require('../lib/historyCursor');
  const db = require('../db/pool');
  const sqlAdmin = require('../db/admin');
  const historyId = 'abcdef01-2345-6789-abcd-0123456789ab';
  await test('history cursors accept calendar boundaries, leap centuries, offsets and PostgreSQL microseconds', () => {
    for (const stamp of [
      '2000-02-29T00:00:00Z', '2024-02-29T23:59:59.123456Z',
      '2026-04-30T12:30:00.1+05:30', '2026-12-31T23:59:59.123-08:00',
    ]) assert.equal(validHistoryCursor(`${stamp}|${historyId.toUpperCase()}`), true, stamp);
  });
  await test('history cursors reject invalid calendar fields, precision, offsets, IDs and separators', () => {
    for (const stamp of [
      '1900-02-29T00:00:00Z', '2100-02-29T00:00:00Z', '2025-02-29T00:00:00Z',
      '0000-01-01T00:00:00Z', '2026-00-01T00:00:00Z', '2026-13-01T00:00:00Z',
      '2026-01-00T00:00:00Z', '2026-04-31T00:00:00Z', '2026-01-32T00:00:00Z',
      '2026-01-01T24:00:00Z', '2026-01-01T00:60:00Z', '2026-01-01T00:00:60Z',
      '2026-01-01T00:00:00.1234567Z', '2026-01-01T00:00:00.Z',
      '2026-01-01T00:00:00+16:00', '2026-01-01T00:00:00+05:60',
      '2026-01-01T00:00:00', '2026-01-01 00:00:00Z',
    ]) assert.equal(validHistoryCursor(`${stamp}|${historyId}`), false, stamp);
    const valid = `2026-01-01T00:00:00Z|${historyId}`;
    for (const value of [null, undefined, 42, {}, [], '', valid + '|extra', ' ' + valid, valid + ' ',
      valid.replace(historyId, 'not-a-uuid'), valid.replace(historyId, historyId.slice(1))]) {
      assert.equal(validHistoryCursor(value), false, String(value));
    }
  });
  async function withQuery(query, fn) {
    const original = db.query;
    db.query = query;
    try { await fn(); } finally { db.query = original; }
  }
  await test('SQL history maps only public fields and takes its microsecond cursor from the last visible row', async () => {
    const row = { id: historyId, room_code: 'ABC123', game_id: 'wizard', seats: 4,
      table_humans: 3, table_bots: 1, started_at: new Date('2026-01-01T00:00:00Z'),
      finished_at: new Date('2026-01-01T00:10:00.123Z'), cursor_at: '2026-01-01T00:10:00.123456Z',
      completed: false, player_id: 'private-player', username: 'private-name', email: 'private@example.test' };
    const before = `2026-01-02T00:00:00.654321+05:30|${historyId}`;
    await withQuery(async (sql, args) => {
      assert.deepEqual(args, [2, before.split('|')[0], historyId]);
      return { rows: [row, { ...row, id: '00000000-0000-0000-0000-000000000001' }] };
    }, async () => {
      assert.deepEqual(await sqlAdmin.matchHistory({ before, limit: 1 }), {
        tables: [{ id: historyId, roomCode: 'ABC123', gameId: 'wizard', seats: 4, humans: 3, bots: 1,
          startedAt: row.started_at, finishedAt: row.finished_at, completed: false }],
        nextCursor: `${row.cursor_at}|${historyId}`,
      });
    });
  });
  await test('SQL history returns no next cursor for empty or exactly full final pages', async () => {
    for (const rows of [[], [{ id: historyId, completed: true }]]) {
      await withQuery(async () => ({ rows }), async () => {
        const result = await sqlAdmin.matchHistory({ limit: 1 });
        assert.equal(result.tables.length, rows.length);
        assert.equal(result.nextCursor, null);
        if (rows.length) assert.equal(result.tables[0].completed, true);
      });
    }
  });
  await test('SQL history bounds page sizes and requests one extra row to detect another page', async () => {
    for (const [limit, expected] of [[undefined, 50], [null, 50], ['bad', 50], [0, 50], [-2, 1], ['2.9', 2], [100, 100], [101, 100]]) {
      await withQuery(async (sql, args) => {
        assert.deepEqual(args, [expected + 1, null, null], String(limit));
        return { rows: [] };
      }, () => sqlAdmin.matchHistory({ limit }));
    }
  });
  await test('SQL history rejects a malformed cursor before querying and propagates database failures', async () => {
    await withQuery(async () => { assert.fail('invalid cursor must not reach the database'); }, async () => {
      await assert.rejects(sqlAdmin.matchHistory({ before: `2026-02-30T00:00:00Z|${historyId}` }), /Bad cursor/);
    });
    const error = new Error('history database unavailable');
    await withQuery(async () => { throw error; }, async () => {
      await assert.rejects(sqlAdmin.matchHistory(), (e) => e === error);
    });
  });
  await test('insights sends each supported range to every query and labels UTC calendar counters separately', async () => {
    for (const days of [1, 7, 30, 90, '1', 2, undefined]) {
      const expected = [1, 7, 30, 90].includes(Number(days)) ? Number(days) : 30;
      let calls = 0;
      await withQuery(async (sql, args) => {
        calls++;
        assert.equal(args[0], expected);
        if (args.length > 1) assert.equal(args[1], 'Asia/Kolkata');
        return { rows: [] };
      }, async () => {
        const result = await require('../db/insights').insights({ days, tz: 'Asia/Kolkata' });
        assert.ok(calls > 0);
        assert.equal(result.days, expected);
        assert.equal(result.zone, 'Asia/Kolkata');
        const scope = expected === 1 ? 'Today (UTC)' : `Last ${expected} UTC calendar days`;
        assert.equal(result.counterScope, scope);
        assert.equal(result.returning.newPlayersScope, scope);
      });
    }
  });
  await test('country engagement supports the one-day window while retaining the minimum sample rule', async () => {
    for (const [days, expected] of [[1, 1], ['1', 1], [7, 7], [30, 30], [90, 90], [2, 30], [0, 30]]) {
      await withQuery(async (sql, args) => {
        assert.deepEqual(args, [expected]);
        return { rows: [
          { country: 'DE', players: 10, games: 20, minutes: 100, left_early: 2, active_days: 10 },
          { country: 'FR', players: 1, games: 1, minutes: 5, left_early: 0, active_days: 1 },
        ] };
      }, async () => {
        assert.deepEqual(await require('../db/countryStats').countryEngagement({ days }), {
          minPlayers: 10, rows: [{ country: 'DE', players: 10, gamesPerPlayer: 2, minutesPerPlayer: 10, leftEarlyPct: 10, daysPerPlayer: 1 }],
        });
      });
    }
  });
  const mail = [];
  const s = await start({ mail });
  try {
    const guest = await s.guest();
    const user = await s.login();
    const admin = await s.login({ role: 'admin' });
    const owner = await s.login({ role: 'owner' });
    const other = await s.login({ role: 'user' });
    const admin2 = await s.login({ role: 'admin' });

    console.log('home game order');
    const gameFlags = require('../lib/gameFlags');
    const gameIds = require('../games').list().map((g) => g.id);
    // Supply just the new persistence boundary; authentication and CSRF use the real dispatcher.
    async function orderTest(name, fn) {
      await test(name, async () => {
        const oldList = s.store.listGameFlags; const oldSave = s.store.setGameOrder;
        const writes = [];
        gameFlags.reset(); gameFlags.apply([]);
        s.store.listGameFlags = async () => [];
        s.store.setGameOrder = async (input) => { writes.push(input); };
        try { await fn(writes); } finally {
          s.store.listGameFlags = oldList; s.store.setGameOrder = oldSave; gameFlags.reset();
        }
      });
    }
    await orderTest('only staff may read or save game order, and CSRF is required', async (writes) => {
      assert.equal((await guest.get('/api/admin/game-flags')).status, 401);
      assert.equal((await user.b.get('/api/admin/game-flags')).status, 403);
      assert.equal((await guest.post('/api/admin/game-order', { order: gameIds })).status, 401);
      assert.equal((await user.b.post('/api/admin/game-order', { order: gameIds, role: 'owner' })).status, 403);
      assert.equal((await owner.b.post('/api/admin/game-order', { order: gameIds }, { csrf: false })).status, 403);
      assert.deepEqual(writes, []);
    });
    await orderTest('invalid orders are refused before saving or changing the cache', async (writes) => {
      const invalid = [undefined, null, 'wizard', {}, [], gameIds.slice(1), [...gameIds, gameIds[0]],
        [gameIds[0], ...gameIds.slice(0, -1)], ['ghost', ...gameIds.slice(1)],
        [null, ...gameIds.slice(1)], [1, ...gameIds.slice(1)], [{ id: gameIds[0] }, ...gameIds.slice(1)]];
      for (const order of invalid) {
        const r = await admin.b.post('/api/admin/game-order', { order });
        assert.equal(r.status, 400, JSON.stringify(order));
        assert.match(r.json.error, /every game exactly once/);
      }
      assert.deepEqual(writes, []);
      assert.deepEqual(gameFlags.withFlags(require('../games').list()).map((g) => g.id), gameIds);
    });
    await orderTest('owner and admin save the full order using the session actor', async (writes) => {
      const order = gameIds.slice().reverse();
      s.store.listGameFlags = async () => order.map((game_id, sort_order) => ({ game_id, sort_order, access: 'on' }));
      for (const staff of [owner, admin]) {
        const r = await staff.b.post('/api/admin/game-order', { order, actorId: user.id });
        assert.equal(r.status, 200);
        assert.deepEqual(r.json, { ok: true, order });
        assert.deepEqual(writes.at(-1), { actorId: staff.id, order });
        assert.deepEqual(gameFlags.withFlags(require('../games').list()).map((g) => g.id), order);
      }
      assert.equal(writes.length, 2);
    });
    await orderTest('missing persistence capabilities return 503 without saving', async (writes) => {
      for (const key of ['listGameFlags', 'setGameOrder']) {
        const saved = s.store[key]; s.store[key] = undefined;
        try { assert.equal((await admin.b.post('/api/admin/game-order', { order: gameIds })).status, 503); }
        finally { s.store[key] = saved; }
      }
      assert.deepEqual(writes, []);
    });
    await orderTest('a failed save leaves the cached order intact and never re-reads', async () => {
      let reads = 0;
      s.store.setGameOrder = async () => { throw new Error('save failed'); };
      s.store.listGameFlags = async () => { reads++; return []; };
      assert.equal((await admin.b.post('/api/admin/game-order', { order: gameIds.slice().reverse() })).status, 500);
      assert.equal(reads, 0);
      assert.deepEqual(gameFlags.withFlags(require('../games').list()).map((g) => g.id), gameIds);
    });
    await orderTest('a failed re-read still returns success and retains the saved order and access', async (writes) => {
      gameFlags.apply([{ game_id: gameIds[0], access: 'owner' }]);
      s.store.listGameFlags = async () => { throw new Error('read failed'); };
      const order = gameIds.slice().reverse();
      const error = console.error; const logs = []; console.error = (message) => logs.push(message);
      let r;
      try { r = await admin.b.post('/api/admin/game-order', { order }); } finally { console.error = error; }
      assert.equal(r.status, 200);
      assert.deepEqual(r.json, { ok: true, order });
      assert.equal(writes.length, 1);
      assert.deepEqual(gameFlags.withFlags(require('../games').list()).map((g) => g.id), order);
      assert.equal(gameFlags.modeOf(gameIds[0]), 'owner');
      assert.ok(logs.some((message) => message.includes('order re-read failed')));
    });
    await orderTest('the admin list uses stored positions and access rather than the process cache', async () => {
      gameFlags.setOrder(gameIds.slice().reverse());
      s.store.listGameFlags = async () => [
        { game_id: gameIds[1], sort_order: 0, access: 'admins', enabled: true, updated_at: '2026-11-08T10:00:00Z' },
        { game_id: gameIds[0], sort_order: '1', enabled: false, updated_at: '2026-11-08T10:00:00Z' },
        { game_id: 'ghost', sort_order: -1, access: 'on' },
      ];
      const r = await admin.b.get('/api/admin/game-flags');
      assert.equal(r.status, 200);
      assert.deepEqual(r.json.games.map((g) => g.id), [gameIds[1], gameIds[0], ...gameIds.slice(2)]);
      assert.equal(r.json.games[0].access, 'admins');
      assert.equal(r.json.games[1].access, 'owner');
      assert.equal(r.json.games[2].access, 'on');
    });

    await test('the owner limits guest plays per game (1 to 9, or none); other staff are refused and bad values are not saved', async () => {
      const saved = [];
      const old = s.store.setGameTrialLimit;
      s.store.setGameTrialLimit = async (input) => { saved.push(input); };
      try {
        assert.equal((await owner.b.post('/api/admin/game-trials', { gameId: gameIds[0], limit: 3 })).status, 200);
        assert.equal((await owner.b.post('/api/admin/game-trials', { gameId: gameIds[0], limit: null })).status, 200);
        for (const limit of [0, 10, 2.5, '3']) assert.equal((await owner.b.post('/api/admin/game-trials', { gameId: gameIds[0], limit })).status, 400, String(limit));
        assert.equal((await owner.b.post('/api/admin/game-trials', { gameId: 'ghost', limit: 3 })).status, 400);
        assert.equal((await admin.b.post('/api/admin/game-trials', { gameId: gameIds[0], limit: 3 })).status, 403);
        assert.deepEqual(saved.map((x) => x.limit), [3, null]);
      } finally { s.store.setGameTrialLimit = old; }
    });

    console.log('anonymous and signed-in non-admin callers');
    await test('every admin GET answers 401 without a session', async () => {
      for (const p of ADMIN_GETS) assert.equal((await guest.get(p)).status, 401, p);
    });
    await test('every admin POST answers 401 without a session (CSRF present)', async () => {
      for (const [p, body] of ADMIN_POSTS) assert.equal((await guest.post(p, body)).status, 401, p);
    });
    await test('a signed-in ordinary player gets 403 from every admin endpoint except /me, which says "not an admin"', async () => {
      for (const p of ADMIN_GETS.filter((x) => x !== '/api/admin/me')) assert.equal((await user.b.get(p)).status, 403, p);
      for (const [p, body] of ADMIN_POSTS) assert.equal((await user.b.post(p, body)).status, 403, p);
      const me = await user.b.get('/api/admin/me');
      assert.equal(me.status, 200);
      assert.deepEqual([me.json.isAdmin, me.json.isOwner, me.json.role], [false, false, 'user']);
    });
    await test('a 403 reveals nothing about what exists', async () => {
      const r = await user.b.get('/api/admin/users?q=u');
      assert.deepEqual(Object.keys(r.json).sort(), ['error', 'ok']);
    });
    await test('admin rights are not taken from the request: role fields, headers and cookies are ignored', async () => {
      const spoof = { headers: { 'x-role': 'owner', 'x-admin': '1' } };
      assert.equal((await user.b.get('/api/admin/overview', spoof)).status, 403);
      user.b.cookies.set('ct_role', 'owner'); user.b.cookies.set('role', 'admin');
      assert.equal((await user.b.get('/api/admin/overview')).status, 403);
      assert.equal((await user.b.get('/api/admin/overview?role=owner&isAdmin=true')).status, 403);
      assert.equal((await user.b.post('/api/admin/announcements', { message: 'x', durationHours: 1, role: 'owner', isAdmin: true })).status, 403);
      assert.equal(s.store.anns.length, 0);
    });

    console.log('CSRF');
    await test('an admin POST without the CSRF header is refused with 403, even for the owner, and changes nothing', async () => {
      const r = await owner.b.post('/api/admin/announcements', { message: 'Hello', durationHours: 24 }, { csrf: false });
      assert.equal(r.status, 403);
      assert.match(r.json.error, /CSRF/i);
      assert.equal(s.store.anns.length, 0);
    });
    await test('a wrong CSRF token is refused for every admin POST', async () => {
      for (const [p, body] of ADMIN_POSTS) assert.equal((await owner.b.post(p, body, { headers: { 'x-csrf-token': 'f'.repeat(48) } })).status, 403, p);
      assert.equal((await owner.b.post('/api/feedback', { message: 'hi' }, { headers: { 'x-csrf-token': 'bad' } })).status, 403);
      assert.equal((await owner.b.post('/api/announcements/dismiss', { id: 'p_00000000-0000-4000-8000-000000000001' }, { csrf: false })).status, 403);
    });

    console.log('admin access');
    await test('an admin can read the console data', async () => {
      for (const p of ADMIN_GETS) assert.equal((await admin.b.get(p)).status, 200, p);
      const me = await admin.b.get('/api/admin/me');
      assert.deepEqual([me.json.isAdmin, me.json.isOwner], [true, false]);
      assert.equal(me.json.gameNames.penaltyrows, 'Penalty Rows', 'the console shows the names players see, not internal ids');
      assert.equal(me.json.gameNames.stagerummy, 'Stage Rummy');
    });
    await test('the user list never contains e-mail addresses', async () => {
      const r = await owner.b.get('/api/admin/users');
      assert.ok(r.json.users.length >= 5);
      assert.ok(r.json.users.every((u) => !('email' in u)));
    });
    await test('a role change takes effect on the next request: demotion removes access at once', async () => {
      const temp = await s.login({ role: 'admin' });
      assert.equal((await temp.b.get('/api/admin/overview')).status, 200);
      assert.equal((await owner.b.post('/api/admin/roles', { playerId: temp.id, role: 'user' })).status, 200);
      assert.equal((await temp.b.get('/api/admin/overview')).status, 403);
    });

    console.log('privilege escalation and owner protection');
    await test('an admin cannot grant or revoke any role', async () => {
      for (const body of [{ playerId: other.id, role: 'admin' }, { playerId: admin2.id, role: 'user' }, { playerId: owner.id, role: 'user' }, { playerId: admin.id, role: 'owner' }]) {
        const r = await admin.b.post('/api/admin/roles', body);
        assert.equal(r.status, 403, JSON.stringify(body));
      }
      assert.equal(s.store.players.get(other.id).role, 'user');
      assert.equal(s.store.players.get(admin2.id).role, 'admin');
    });
    await test('a player cannot make themselves admin or owner', async () => {
      for (const role of ['admin', 'owner']) assert.equal((await user.b.post('/api/admin/roles', { playerId: user.id, role })).status, 403);
      assert.equal(s.store.players.get(user.id).role, 'user');
    });
    await test('staff can resend the verification mail of an unverified account; the address stays server-side', async () => {
      const pending = await s.login({ email: 'pending@example.com', verified: false });
      const r = await admin.b.post('/api/admin/users/resend-verification', { playerId: pending.id });
      assert.equal(r.status, 200);
      assert.deepEqual(r.json, { ok: true, sent: true });
      assert.ok(!JSON.stringify(r.json).includes('pending@example.com'), 'the response never carries the address');
      assert.equal(mail.length, 1);
      assert.equal(mail[0].email, 'pending@example.com');
      assert.ok(s.store.audit.some((a) => a.action === 'user.verify_resend'));
    });
    await test('a verified account, or a player with no email, gets 409 and no mail', async () => {
      const verified = await s.login({ email: 'done@example.com', verified: true });
      const noEmail = await s.login({});
      const before = mail.length;
      assert.equal((await admin.b.post('/api/admin/users/resend-verification', { playerId: verified.id })).status, 409);
      assert.equal((await admin.b.post('/api/admin/users/resend-verification', { playerId: noEmail.id })).status, 409);
      assert.equal(mail.length, before);
    });
    await test('an ordinary player cannot trigger a verification mail', async () => {
      const pending = await s.login({ email: 'victim@example.com', verified: false });
      const before = mail.length;
      assert.equal((await user.b.post('/api/admin/users/resend-verification', { playerId: pending.id })).status, 403);
      assert.equal(mail.length, before);
    });
    await test('refused requests do not use up the resend quota of an allowed one', async () => {
      // its own server with the real per-account limit (3), so four refusals would exhaust it if they counted
      const s3 = await start({ env: { RL_ADMIN_RESEND_LIMIT: '3' } });
      try {
        const admin3 = await s3.login({ role: 'admin' });
        const owner3 = await s3.login({ role: 'owner' });
        const peer = await s3.login({ role: 'admin', email: 'peer-admin@example.com', verified: false });
        for (let i = 0; i < 4; i++) assert.equal((await admin3.b.post('/api/admin/users/resend-verification', { playerId: peer.id })).status, 403);
        assert.equal((await owner3.b.post('/api/admin/users/resend-verification', { playerId: peer.id })).status, 200);
      } finally { await s3.close(); }
    });
    await test('insights: staff get the figures with one label per day, and the range and zone are passed on', async () => {
      const r = await admin.b.get('/api/admin/insights?days=7&tz=Asia/Kolkata');
      assert.equal(r.status, 200);
      assert.equal(r.json.labels.length, 7);
      assert.equal(r.json.returning.newPerDay.length, 7);
      assert.equal(r.json.returning.newPerDay[6], 2, 'the last label is today and carries the day that was returned');
      assert.equal(r.json.returning.daily, undefined, 'only the per-day arrays are sent');
      assert.deepEqual(s.store.insightsCalls.at(-1), { days: '7', tz: 'Asia/Kolkata' });
      assert.equal(r.json.countryEngagement.minPlayers, 10); assert.equal(r.json.countryEngagement.rows[0].country, 'DE');
      assert.equal(r.json.visits.byHour.length, 24); assert.deepEqual(s.store.sessionCalls.at(-1), { days: 7, tz: 'Asia/Kolkata' }, 'the clamped range and zone go to the counters');
      const bare = await admin.b.get('/api/admin/insights');
      assert.equal(bare.json.days, 30);
      assert.equal(s.store.insightsCalls.at(-1).tz, 'UTC', 'UTC unless a zone is asked for');
    });
    await test('insights: the last 24 hours is a range the console can ask for', async () => {
      const r = await admin.b.get('/api/admin/insights?days=1');
      assert.equal(r.status, 200);
      assert.equal(r.json.days, 1);
      assert.deepEqual(s.store.insightsCalls.at(-1), { days: '1', tz: 'UTC' });
    });
    await test('table history: staff page through tables newest first, a bad page is refused, and no player is named', async () => {
      const first = await admin.b.get('/api/admin/matches?limit=1');
      assert.equal(first.status, 200);
      assert.equal(first.json.tables.length, 1);
      assert.equal(first.json.tables[0].roomCode, 'ABC123');
      assert.ok(first.json.nextCursor, 'an older page follows');
      const second = await admin.b.get(`/api/admin/matches?limit=1&before=${encodeURIComponent(first.json.nextCursor)}`);
      assert.equal(second.json.tables[0].roomCode, 'XYZ789');
      assert.equal(second.json.nextCursor, null, 'the last page has no cursor');
      assert.equal((await admin.b.get('/api/admin/matches?before=garbage')).status, 400, 'a made-up page is refused');
      for (const cursor of [
        '', 'nonsense|11111111-1111-4111-8111-111111111111',
        '2026-02-30T12:00:00.123456Z|11111111-1111-4111-8111-111111111111',
        '2026-11-17T10:30:00Z|------------------------------------',
        '2026-11-17T10:30:00+23:00|11111111-1111-4111-8111-111111111111',
        '2026-11-17T10:30:00Z|11111111-1111-4111-8111-111111111111|extra',
      ]) assert.equal((await admin.b.get(`/api/admin/matches?before=${encodeURIComponent(cursor)}`)).status, 400);
      assert.equal((await admin.b.get('/api/admin/matches?before=' + encodeURIComponent('2026-11-17T10:30:00.123456Z|11111111-1111-4111-8111-111111111111'))).status, 200);

      assert.equal((await user.b.get('/api/admin/matches')).status, 403, 'an ordinary account gets nothing');
      assert.ok(first.json.tables.every((t) => !('username' in t) && !('players' in t)), 'players are not named');
    });
    await test('history forwards a valid offset cursor unchanged and supplies null defaults for the first page', async () => {
      const original = s.store.matchHistory;
      const calls = [];
      s.store.matchHistory = async (opts) => { calls.push(opts); return { tables: [], nextCursor: null }; };
      try {
        assert.equal((await owner.b.get('/api/admin/matches')).status, 200);
        assert.deepEqual(calls.pop(), { before: null, limit: null });
        const before = `2026-11-17T10:30:00.123456+05:30|${historyId}`;
        const r = await admin.b.get(`/api/admin/matches?limit=2&before=${encodeURIComponent(before)}`);
        assert.equal(r.status, 200);
        assert.deepEqual(r.json, { ok: true, tables: [], nextCursor: null });
        assert.deepEqual(calls.pop(), { before, limit: '2' });
        assert.equal((await admin.b.get('/api/admin/matches?before=')).status, 400);
        assert.equal((await user.b.get('/api/admin/matches?before=')).status, 403);
        assert.equal(calls.length, 0, 'neither invalid nor unauthorized requests reach the store');
      } finally { s.store.matchHistory = original; }
    });
    await test('history reports an unavailable store to staff while preserving authorization checks', async () => {
      const original = s.store.matchHistory;
      s.store.matchHistory = undefined;
      try {
        for (const staff of [admin, owner]) {
          const r = await staff.b.get('/api/admin/matches');
          assert.equal(r.status, 503);
          assert.deepEqual(r.json, { ok: false, error: 'Table history is not available.' });
        }
        assert.equal((await guest.get('/api/admin/matches')).status, 401);
        assert.equal((await user.b.get('/api/admin/matches')).status, 403);
      } finally { s.store.matchHistory = original; }
    });
    await test('report queue: staff only, page passed on, and the answer carries no e-mail, address or token', async () => {
      assert.equal((await user.b.get('/api/admin/reports')).status, 403, 'an ordinary account gets nothing');
      const r = await admin.b.get('/api/admin/reports?page=2');
      assert.equal(r.status, 200);
      assert.deepEqual(s.store.reportCalls.at(-1).page, '2');
      assert.equal(r.json.items[0].severity, 'high');
      assert.ok(!JSON.stringify(r.json).match(/email|token|password|ip|address/i), 'no address, token or secret in the answer');
    });
    await test('resolving a report: staff only, the kind and id are passed on, and a bad kind is refused with its status', async () => {
      const id = '00000000-0000-4000-8000-000000000001';
      assert.equal((await user.b.post('/api/admin/reports/resolve', { kind: 'chat', id })).status, 403, 'an ordinary account cannot resolve');
      const ok = await admin.b.post('/api/admin/reports/resolve', { kind: 'chat', id });
      assert.equal(ok.status, 200);
      assert.equal(ok.json.status, 'resolved');
      assert.equal(s.store.resolveCalls.at(-1).kind, 'chat');
      assert.equal(s.store.resolveCalls.at(-1).id, id);
      const bad = await admin.b.post('/api/admin/reports/resolve', { kind: 'feedback', id });
      assert.equal(bad.status, 400, 'an unknown kind is refused');
    });
    await test('signup funnel: staff only; the days are passed on; the CSV is a download of plain numbers and marks the export', async () => {
      assert.equal((await user.b.get('/api/admin/funnel')).status, 403);
      const j = await admin.b.get('/api/admin/funnel?days=7');
      assert.equal(j.status, 200);
      assert.equal(s.store.funnelCalls.at(-1).days, '7');
      assert.equal(s.store.funnelCalls.at(-1).exporting, undefined, 'the page view is not an export');
      assert.equal(j.json.totals.signups, 6);
      const base = `http://127.0.0.1:${s.port}`;
      const denied = await fetch(`${base}/api/admin/funnel.csv?days=7`, { headers: { cookie: user.b.cookieHeader } });
      assert.equal(denied.status, 403, 'an ordinary account cannot download it');
      const res = await fetch(`${base}/api/admin/funnel.csv?days=7`, { headers: { cookie: admin.b.cookieHeader } });
      assert.equal(res.status, 200);
      assert.match(res.headers.get('content-type'), /^text\/csv/);
      assert.match(res.headers.get('content-disposition'), /attachment; filename="signup-funnel-30-days\.csv"/, 'the store reports the range it used');
      const text = await res.text();
      assert.equal(text.split('\r\n')[0], 'day,signups,played_first_game,returned_on_a_later_day');
      assert.equal(text.split('\r\n')[1], '2026-11-07,4,3,1');
      assert.ok(!/email|token|password|@/i.test(text), 'the export carries no address, token or name');
      assert.equal(s.store.funnelCalls.at(-1).exporting, true, 'the download is recorded for the audit log');
    });
    await test('overview: the error series always has one value per day, even before any error is recorded', async () => {
      const r = await admin.b.get('/api/admin/overview?days=7');
      assert.equal(r.status, 200);
      assert.equal(r.json.series.error.length, r.json.labels.length);
    });
    await test('overview: the growth series and their breakdowns exist even before anything is recorded', async () => {
      const r = await admin.b.get('/api/admin/overview?days=7');
      assert.equal(r.status, 200);
      for (const m of ['invite_created', 'invite_joined', 'share_clicked', 'guest_created', 'guest_upgraded']) assert.deepEqual(r.json.series[m], r.json.labels.map(() => 0), m);
      assert.deepEqual(r.json.invitesJoinedBy, []);
      assert.deepEqual(r.json.sharedBy, []);
    });
    await test('seat-order check: staff only, the days are passed on, and the answer names no player', async () => {
      assert.equal((await user.b.get('/api/admin/seat-balance')).status, 403);
      const r = await admin.b.get('/api/admin/seat-balance?days=14');
      assert.equal(r.status, 200);
      assert.equal(s.store.seatCalls.at(-1).days, '14');
      assert.equal(r.json.rows[0].seat, 0);
      assert.ok(!JSON.stringify(r.json).match(/email|token|username|player/i), 'counts only');
    });
    await test('player directory: staff only; sort and search are passed on; opening a profile is audited', async () => {
      assert.equal((await user.b.get('/api/admin/players')).status, 403);
      assert.equal((await user.b.get('/api/admin/players/profile?username=ann')).status, 403);
      const r = await admin.b.get('/api/admin/players?q=an&sort=games&page=2');
      assert.equal(r.status, 200);
      assert.deepEqual(s.store.playerCalls.at(-1), { q: 'an', sort: 'games', dir: '', page: '2' }); // dir is empty unless a header chose one
      assert.equal(r.json.players[0].username, 'ann');
      assert.ok(!JSON.stringify(r.json).match(/email|token|password|ip/i), 'no address, token or secret in the answer');
      const target = [...s.store.players.values()].find((x) => x.username && !x.is_anonymous);
      const before = s.store.audit.length;
      const p = await admin.b.get('/api/admin/players/profile?username=' + target.username);
      assert.equal(p.status, 200); assert.equal(p.json.hourly['Europe/Berlin'].length, 24, 'all three zones in one answer, so a zone switch needs no second view');
      assert.equal(s.store.audit.length, before + 1, 'one audit row for the view');
      assert.equal(s.store.audit.at(-1).action, 'player.view');
      assert.equal((await admin.b.get('/api/admin/players/profile?username=nobody_here')).json.player, null);
    });
    await test('the owner can grant and revoke admin, and each change is audited', async () => {
      assert.equal((await owner.b.post('/api/admin/roles', { playerId: other.id, role: 'admin' })).json.changed, true);
      assert.equal(s.store.players.get(other.id).role, 'admin');
      assert.equal((await other.b.get('/api/admin/overview')).status, 200);
      assert.equal((await owner.b.post('/api/admin/roles', { playerId: other.id, role: 'admin' })).json.changed, false, 'repeat is a no-op');
      assert.equal((await owner.b.post('/api/admin/roles', { playerId: other.id, role: 'user' })).status, 200);
      const actions = s.store.audit.map((a) => a.action);
      assert.ok(actions.includes('role.grant_admin') && actions.includes('role.revoke_admin'));
    });
    await test('ownership can never be granted through the API', async () => {
      for (const role of ['owner', 'superadmin', '', null, undefined, 1]) assert.equal((await owner.b.post('/api/admin/roles', { playerId: other.id, role })).status, 400, String(role));
      assert.equal([...s.store.players.values()].filter((p) => p.role === 'owner').length, 1);
    });
    await test('the owner cannot be demoted, removed or changed, not even by themselves', async () => {
      assert.equal((await owner.b.post('/api/admin/roles', { playerId: owner.id, role: 'user' })).status, 400);
      assert.equal((await owner.b.post('/api/admin/roles', { playerId: owner.id, role: 'admin' })).status, 400);
      assert.equal(s.store.players.get(owner.id).role, 'owner');
    });
    await test('signing an account out is the owner\'s alone: an admin gets 403 even for an ordinary player, and nothing is revoked', async () => {
      for (const target of [owner, admin2, user]) assert.equal((await admin.b.post('/api/admin/users/sign-out', { playerId: target.id })).status, 403);
      assert.deepEqual(s.signedOutCalls, [], 'no sockets are closed by a refused request');
    });
    await test('the owner can sign an ordinary player out, and the open sockets of that player are closed', async () => {
      assert.equal((await owner.b.post('/api/admin/users/sign-out', { playerId: user.id })).status, 200);
      assert.deepEqual(s.signedOutCalls.map((c) => c.playerId), [user.id]);
    });
    await test('the owner may sign an admin out', async () => {
      assert.equal((await owner.b.post('/api/admin/users/sign-out', { playerId: admin2.id })).status, 200);
    });
    await test('malformed target ids are rejected before the store is touched', async () => {
      for (const id of ['', 'abc', "' OR 1=1 --", 5, null, {}]) assert.equal((await owner.b.post('/api/admin/roles', { playerId: id, role: 'admin' })).status, 400);
    });
    await test('unknown accounts are 404', async () => {
      assert.equal((await owner.b.post('/api/admin/roles', { playerId: 'p_00000000-0000-4000-8000-0000000000ff', role: 'admin' })).status, 404);
    });

    console.log('owner bootstrap from server-side configuration');
    await test('bootstrap needs configuration, a verified e-mail and the absence of an owner', async () => {
      const b = await start({ env: { ADMIN_OWNER_EMAIL: 'Me@Example.com' } });
      try {
        const noOwner = () => [...b.store.players.values()].filter((p) => p.role === 'owner');
        const unverified = await b.login({ email: 'me@example.com', verified: false });
        assert.equal((await unverified.b.get('/api/admin/me')).json.isOwner, false, 'an unverified address does not qualify');
        const stranger = await b.login({ email: 'someone@example.com', verified: true });
        assert.equal((await stranger.b.get('/api/admin/me')).json.isOwner, false);
        assert.equal(noOwner().length, 0);
        const real = await b.login({ email: 'me@example.com', verified: true });
        const me = await real.b.get('/api/admin/me');
        assert.deepEqual([me.json.isOwner, me.json.role], [true, 'owner']);
        assert.equal(b.store.audit.filter((a) => a.action === 'owner.claimed').length, 1);
        // once established the account id is what counts: nobody else can ever claim, whatever e-mail they have
        const second = await b.login({ email: 'me@example.com', verified: true });
        assert.equal((await second.b.get('/api/admin/me')).json.isOwner, false);
        assert.equal(noOwner().length, 1);
      } finally { await b.close(); }
    });
    await test('without ADMIN_OWNER_* configured nobody can become owner, whatever they send', async () => {
      const b = await start({});
      try {
        const u = await b.login({ email: 'me@example.com', verified: true });
        assert.equal((await u.b.get('/api/admin/me?owner=1', { headers: { 'x-owner': '1' } })).json.isOwner, false);
        assert.equal((await u.b.post('/api/admin/roles', { playerId: u.id, role: 'owner' })).status, 403);
      } finally { await b.close(); }
    });
    await test('ADMIN_OWNER_ID is used when the e-mail setting does not match a verified account (email first, id as fallback)', async () => {
      const b = await start({ env: { ADMIN_OWNER_EMAIL: 'mail@example.com' } });
      try {
        const target = await b.login({ email: 'target@example.com', verified: true });
        const other = await b.login({ email: 'mail@example.com', verified: false });
        assert.equal((await other.b.get('/api/admin/me')).json.isOwner, false, 'an unverified address does not qualify');
        b.env.ADMIN_OWNER_ID = target.id; // the operator sets the id (server configuration)
        assert.equal((await target.b.get('/api/admin/me')).json.isOwner, true, 'the configured id claims ownership');
      } finally { await b.close(); }
    });
    await test('a verified ADMIN_OWNER_EMAIL is used first; the id is then ignored', async () => {
      const b = await start({ env: { ADMIN_OWNER_ID: '00000000-0000-4000-8000-00000000abcd', ADMIN_OWNER_EMAIL: 'mail@example.com' } });
      try {
        const viaMail = await b.login({ email: 'mail@example.com', verified: true });
        assert.equal((await viaMail.b.get('/api/admin/me')).json.isOwner, true);
        const stranger = await b.login({ email: 'x@example.com', verified: true });
        assert.equal((await stranger.b.get('/api/admin/me')).json.isOwner, false);
      } finally { await b.close(); }
    });
    console.log('audit log');
    await test('admin changes are recorded and only staff can read the log', async () => {
      assert.equal((await user.b.get('/api/admin/audit')).status, 403);
      const r = await admin.b.get('/api/admin/audit');
      assert.equal(r.status, 200);
      assert.ok(r.json.items.length > 0);
      assert.ok(r.json.items.every((a) => a.action && !('ip' in a)), 'no address is stored');
    });
    await test('there is no endpoint that edits or deletes the audit log', async () => {
      for (const m of ['POST', 'PUT', 'DELETE']) for (const p of ['/api/admin/audit', '/api/admin/audit/delete', '/api/admin/audit/clear']) {
        const r = await owner.b.request(m, p, {}, { csrf: true });
        assert.ok([404, 405].includes(r.status), `${m} ${p} -> ${r.status}`);
      }
    });

    console.log('feedback');
    await test('guests and players can send feedback; it is cleaned and categorised; staff can triage it', async () => {
      const g = await guest.post('/api/feedback', { category: 'bug', message: '  The <b>board</b>\u0000 is cut off  ' });
      assert.equal(g.status, 201);
      const p = await user.b.post('/api/feedback', { category: 'nonsense', message: 'More games please' });
      assert.equal(p.status, 201);
      const list = (await admin.b.get('/api/admin/feedback')).json.items;
      assert.equal(list[0].category, 'bug');
      assert.ok(!/[<>\u0000]/.test(list[0].message));
      assert.equal(list[1].category, 'other');
      assert.equal(list[1].player_id, user.id, 'the account is the one in the session');
      assert.equal((await admin.b.post('/api/admin/feedback/status', { id: list[0].id, status: 'resolved' })).status, 200);
      assert.equal(s.store.feedback.find((f) => f.id === list[0].id).status, 'resolved');
    });
    await test('feedback cannot be attributed to someone else', async () => {
      await guest.post('/api/feedback', { message: 'hi', playerId: owner.id, player_id: owner.id });
      assert.equal(s.store.feedback.at(-1).player_id, null);
    });
    await test('empty and oversized feedback is refused', async () => {
      assert.equal((await guest.post('/api/feedback', { message: '   ' })).status, 400);
      assert.equal((await guest.post('/api/feedback', { message: 'x'.repeat(1001) })).status, 400);
    });
    await test('feedback is rate limited per address', async () => {
      const b = await start({ env: { RL_FEEDBACK_IP_LIMIT: '2' } });
      try {
        const g = await b.guest();
        const codes = [];
        for (let i = 0; i < 4; i++) codes.push((await g.post('/api/feedback', { message: 'hello ' + i })).status);
        assert.deepEqual(codes, [201, 201, 429, 429]);
      } finally { await b.close(); }
    });

    console.log('a database fault');
    await test('a store failure is a clean 500 with no internals, and the next request works', async () => {
      s.store.failWith(Object.assign(new Error('connection to 10.0.0.5 refused'), { code: 'ECONNREFUSED' }));
      const r = await admin.b.get('/api/admin/overview'); // getRole fails first
      assert.equal(r.status, 500);
      assert.ok(!/10\.0\.0\.5|ECONNREFUSED/.test(JSON.stringify(r.json)));
      assert.equal((await admin.b.get('/api/admin/overview')).status, 200);
    });

    console.log('owner e-mail broadcasts (Stage 20.7)');
    const { createBroadcastWorker } = require('../lib/broadcast');
    const bmail = [];
    const sb = await start({ broadcastMail: bmail }); // its own store and mail, so the counts below are exact
    const bOwner = await sb.login({ role: 'owner', email: 'owner@b.test', verified: true });
    const bAdmin = await sb.login({ role: 'admin', email: 'staff@b.test', verified: true });
    const bVer = await sb.login({ email: 'verified@b.test', verified: true });
    const bUnver = await sb.login({ email: 'pending@b.test', verified: false });
    const bOpted = await sb.login({ email: 'opted@b.test', verified: true });
    const bOld = await sb.login({ email: 'lapsed@b.test', verified: true });
    const bGuest = await sb.login({});
    sb.store.players.get(bOld.id).last_seen_at = new Date(sb.clock.t - 40 * 24 * 3600 * 1000);
    sb.store.players.get(bVer.id).last_seen_at = new Date(sb.clock.t - 1 * 24 * 3600 * 1000);
    const preview = (audience, category) => bOwner.b.get(`/api/admin/broadcasts/preview?audience=${audience}&category=${category}`);
    const sendBody = (over = {}) => ({ audience: 'all', category: 'account', subject: 'Hello', body: 'A line', expectedCount: 0, ...over });
    const worker = (deliver) => createBroadcastWorker({
      store: sb.store, makeUnsubscribeUrl: (t) => 'https://app.test/api/email/unsubscribe?token=' + t, pauseMs: 0, gapMs: 0, retryDelays: [0, 0, 0], logger: { error() {} }, deliver,
    });

    await test('the broadcast tools are refused to admins, players and guests (403 / 401)', async () => {
      assert.equal((await bAdmin.b.get('/api/admin/broadcasts')).status, 403);
      assert.equal((await bAdmin.b.get('/api/admin/broadcasts/preview?audience=all&category=account')).status, 403);
      assert.equal((await bAdmin.b.post('/api/admin/broadcasts', sendBody())).status, 403);
      assert.equal((await bVer.b.post('/api/admin/broadcasts', sendBody())).status, 403);
      assert.equal((await (await sb.guest()).get('/api/admin/broadcasts')).status, 401, 'anonymous');
      assert.equal((await bGuest.b.get('/api/admin/broadcasts')).status, 403, 'a signed-in player with no e-mail is still a player');
      assert.equal(sb.queued.count, 0);
    });
    await test('the preview counts exactly the accounts each audience reaches, and never returns an address', async () => {
      const count = async (a, c) => { const r = await preview(a, c); assert.equal(r.status, 200); assert.ok(!JSON.stringify(r.json).includes('@b.test')); return r.json.count; };
      // accounts with an address: owner, admin, verified, pending (unverified), opted (verified), lapsed (verified, inactive); the guest has none
      assert.equal(await count('all', 'account'), 6);
      assert.equal(await count('verified', 'account'), 5);
      assert.equal(await count('unverified', 'account'), 1);
      assert.equal(await count('admins', 'account'), 2);
      assert.equal(await count('players', 'account'), 4);
      assert.equal(await count('inactive', 'account'), 1);
      assert.equal(await count('all', 'promo'), 5, 'promotions skip unverified accounts');
    });
    await test('promotional mail is never offered to unverified accounts (400), in the preview and in a send', async () => {
      assert.equal((await preview('unverified', 'promo')).status, 400);
      assert.equal((await bOwner.b.post('/api/admin/broadcasts', sendBody({ audience: 'unverified', category: 'promo', expectedCount: 1 }))).status, 400);
      assert.equal(sb.queued.count, 0);
    });
    await test('a send is refused (409) when the list changed since the owner looked at the count, and nothing is queued', async () => {
      const r = await bOwner.b.post('/api/admin/broadcasts', sendBody({ expectedCount: 4 }));
      assert.equal(r.status, 409);
      assert.match(r.json.error, /recipients, not 4/);
      assert.equal(sb.store.broadcasts.length, 0);
    });
    await test('an owner send is queued with its recipients fixed; the audit row keeps counts, never the message text', async () => {
      const r = await bOwner.b.post('/api/admin/broadcasts', sendBody({ expectedCount: 6, body: 'Secret launch text' }));
      assert.equal(r.status, 200);
      assert.equal(r.json.recipientCount, 6);
      assert.equal(sb.queued.count, 1, 'the sender is woken straight away');
      const row = sb.store.broadcasts[0];
      assert.equal(row.status, 'queued');
      assert.equal(sb.store.broadcastRecipients.get(row.id).size, 6);
      const entry = sb.store.audit.find((a) => a.action === 'broadcast.queue');
      assert.ok(entry && entry.detail.recipients === 6 && entry.detail.audience === 'all');
      assert.ok(!JSON.stringify(sb.store.audit).includes('Secret launch text'), 'the audit never keeps the message');
    });
    await test('an opt-out is honoured at once for promotions; the unsubscribe link needs no login and is answered the same for any token', async () => {
      sb.store.players.get(bOpted.id).unsubscribe_token = '11111111-2222-4333-8444-555555555555';
      const page = await fetch(`http://127.0.0.1:${sb.port}/api/email/unsubscribe?token=11111111-2222-4333-8444-555555555555`);
      assert.equal(page.status, 200);
      assert.match(await page.text(), /You are unsubscribed/);
      assert.equal(sb.store.players.get(bOpted.id).opted_out, true);
      assert.equal((await preview('all', 'promo')).json.count, 4, 'promotions now skip the opted-out account');
      assert.equal((await preview('all', 'account')).json.count, 6, 'account mail is not affected by promotions opt-out');
      for (const tok of ['nope', '00000000-0000-4000-8000-000000000000', '1%27%20OR%201%3D1']) {
        const r = await fetch(`http://127.0.0.1:${sb.port}/api/email/unsubscribe?token=${encodeURIComponent(tok)}`);
        assert.equal(r.status, 200, tok);
        assert.match(await r.text(), /You are unsubscribed/);
      }
    });
    await test('the sender delivers each recipient once, reads opt-outs at send time, and finishes the broadcast', async () => {
      const sent = [];
      sb.store.players.get(bOld.id).opted_out = true; // after queuing: account mail still goes, it is not promotional
      const out = await worker(async (m) => sent.push(m)).runOnce();
      assert.equal(out.done, true);
      const row = sb.store.broadcasts[0];
      assert.equal(row.status, 'sent');
      assert.equal(row.sent_count, 6);
      assert.equal(sent.length, 6, 'one delivery per recipient');
      assert.equal(new Set(sent.map((m) => m.idempotencyKey)).size, 6, 'each delivery has its own idempotency key');
      assert.ok(sent.every((m) => m.category === 'account' && m.unsubscribeUrl === null), 'account mail carries no unsubscribe link');
      assert.equal((await worker(async () => {}).runOnce()).idle, true, 'nothing left to send, and nothing is sent twice');
    });
    await test('a promotional send skips unverified and opted-out recipients, links every mail to unsubscribe and escapes the text', async () => {
      const r = await bOwner.b.post('/api/admin/broadcasts', sendBody({ category: 'promo', subject: 'Diwali offer', body: 'Lamps <3 & sweets', expectedCount: 3 }));
      assert.equal(r.status, 200, JSON.stringify(r.json));
      const sent = [];
      await worker(async (m) => sent.push(m)).runOnce();
      assert.deepEqual(sent.map((m) => m.to).sort(), ['owner@b.test', 'staff@b.test', 'verified@b.test']);
      assert.ok(sent.every((m) => m.unsubscribeUrl && m.html.includes(m.unsubscribeUrl) && m.text.includes(m.unsubscribeUrl)), 'every promo mail has the link');
      assert.ok(sent.every((m) => m.html.includes('Lamps &lt;3 &amp; sweets') && !m.html.includes('<3')), 'the owner text is escaped');
    });
    await test('a failed delivery is recorded as failed and the rest of the broadcast still goes out', async () => {
      const r = await bOwner.b.post('/api/admin/broadcasts', sendBody({ subject: 'Release', body: 'New version', expectedCount: 6 }));
      assert.equal(r.status, 200);
      let calls = 0;
      await worker(async (m) => { calls++; if (m.to === 'verified@b.test') throw new Error('provider 503'); }).runOnce();
      const row = sb.store.broadcasts[sb.store.broadcasts.length - 1];
      assert.equal(row.status, 'sent');
      assert.equal(row.failed_count, 1);
      assert.equal(calls, 6);
    });
    await test('a rate-limited delivery is retried and sent once; only a refused address counts as failed', async () => {
      const r = await bOwner.b.post('/api/admin/broadcasts', sendBody({ subject: 'Pace', body: 'Six', expectedCount: 6 }));
      assert.equal(r.status, 200);
      const hits = new Map();
      await worker(async (m) => {
        const n = (hits.get(m.to) || 0) + 1; hits.set(m.to, n);
        if (m.to === 'verified@b.test' && n <= 2) { const e = new Error('rate limited'); e.status = 429; throw e; }
      }).runOnce();
      const row = sb.store.broadcasts[sb.store.broadcasts.length - 1];
      assert.equal(row.status, 'sent');
      assert.equal(row.failed_count, 0, 'the rate-limited mail went out after the retries');
      assert.equal(hits.get('verified@b.test'), 3);
    });
    await test('a broadcast held by one run cannot be taken by another until its lease runs out', async () => {
      const r = await bOwner.b.post('/api/admin/broadcasts', sendBody({ subject: 'Lease', body: 'One', expectedCount: 6 }));
      assert.equal(r.status, 200);
      const first = await sb.store.claimNext();
      assert.ok(first && first.id, 'the run claims the queued broadcast');
      assert.equal(await sb.store.claimNext(), null, 'a second run gets nothing while the lease is held');
      sb.store.broadcasts.find((b) => b.id === first.id).leaseUntil = Date.now() - 1; // the first run stopped
      const again = await sb.store.claimNext();
      assert.equal(again && again.id, first.id, 'an abandoned run is taken over');
      await sb.store.finishBroadcast(first.id, first.owner);
    });
    await test('a database error while recording a delivered mail stops the run and is not recorded as a failed delivery', async () => {
      const r = await bOwner.b.post('/api/admin/broadcasts', sendBody({ subject: 'Store', body: 'Two', expectedCount: 6 }));
      assert.equal(r.status, 200);
      const row = sb.store.broadcasts[sb.store.broadcasts.length - 1];
      const real = sb.store.markRecipient;
      let broke = false;
      sb.store.markRecipient = async (bid, pid, state, owner) => {
        if (state === 'sent' && !broke) { broke = true; throw new Error('database unavailable'); }
        return real(bid, pid, state, owner);
      };
      try {
        await assert.rejects(worker(async () => {}).runOnce(), /database unavailable/);
      } finally { sb.store.markRecipient = real; }
      const states = [...sb.store.broadcastRecipients.get(row.id).values()];
      assert.ok(!states.includes('failed'), 'the mail that went out is not recorded as failed');
      assert.equal(row.status, 'sending', 'the run is left for a later attempt');
      row.leaseUntil = Date.now() - 1;
      await worker(async () => {}).runOnce(); // the retry finishes the broadcast
      assert.equal(row.status, 'sent');
      assert.equal(row.failed_count, 0);
    });
    await test('an opt-out that lands during a batch stops the promotional mail that has not gone out yet', async () => {
      const count = (await preview('all', 'promo')).json.count;
      const r = await bOwner.b.post('/api/admin/broadcasts', sendBody({ subject: 'Mid batch', body: 'Four', category: 'promo', expectedCount: count }));
      assert.equal(r.status, 200);
      const saved = [...sb.store.players.values()].map((p) => [p, p.opted_out]);
      let calls = 0;
      try {
        await worker(async (m) => {
          calls++;
          if (calls === 1) for (const p of sb.store.players.values()) if (p.email && p.email !== m.to) p.opted_out = true; // everyone else opts out now
        }).runOnce();
      } finally { for (const [p, v] of saved) p.opted_out = v; }
      assert.equal(calls, 1, 'once the accounts have opted out, nothing else is sent');
    });
    await test('a run whose lease ran out is refused every write once another run has taken the broadcast', async () => {
      const r = await bOwner.b.post('/api/admin/broadcasts', sendBody({ subject: 'Fence', body: 'Five', expectedCount: 6 }));
      assert.equal(r.status, 200);
      const stale = await sb.store.claimNext();
      sb.store.broadcasts.find((b) => b.id === stale.id).leaseUntil = Date.now() - 1; // the first run stalled
      const fresh = await sb.store.claimNext();
      assert.equal(fresh.id, stale.id);
      assert.notEqual(fresh.owner, stale.owner);
      const pid = [...sb.store.broadcastRecipients.get(stale.id).keys()][0];
      await assert.rejects(sb.store.markRecipient(stale.id, pid, 'sent', stale.owner), (e) => e.code === 'LEASE_LOST');
      assert.equal(sb.store.broadcastRecipients.get(stale.id).get(pid), 'pending', 'the stale run wrote nothing');
      assert.equal(await sb.store.renewLease(stale.id, stale.owner), false);
      await sb.store.finishBroadcast(stale.id, stale.owner); // the stale run cannot finish it either
      assert.equal(sb.store.broadcasts.find((b) => b.id === stale.id).status, 'sending');
      await sb.store.finishBroadcast(fresh.id, fresh.owner);
    });
    await test('a run silent for a day is closed without resending: its unsent recipients are recorded as failed', async () => {
      const r = await bOwner.b.post('/api/admin/broadcasts', sendBody({ subject: 'Old run', body: 'Seven', expectedCount: 6 }));
      assert.equal(r.status, 200);
      const old = await sb.store.claimNext();
      const row = sb.store.broadcasts.find((b) => b.id === old.id);
      row.leaseUntil = Date.now() - 1;
      row.renewedAt = Date.now() - 25 * 3600 * 1000; // the run went quiet a day and an hour ago
      let sent = 0;
      assert.equal(await sb.store.claimNext(), null, 'nothing is resumed');
      await worker(async () => { sent++; }).runOnce();
      assert.equal(sent, 0, 'no mail goes out for the closed run');
      assert.equal(row.status, 'sent');
      assert.equal([...sb.store.broadcastRecipients.get(old.id).values()].filter((x) => x === 'failed').length, 6);
      assert.equal(row.failed_count, 6, 'the closed run keeps its totals');
      // a finished broadcast keeps its totals when its recipient rows later go (an account deleted after the send)
      sb.store.broadcastRecipients.get(old.id).clear();
      const listed = (await bOwner.b.get('/api/admin/broadcasts')).json.items.find((x) => x.id === old.id);
      assert.equal(listed.failed_count, 6, 'the list still shows the saved total');
      assert.equal(listed.sent_count, 0);
    });
    await test('a recipient whose first attempt was more than a day ago is not tried again: it is recorded as failed', async () => {
      const r = await bOwner.b.post('/api/admin/broadcasts', sendBody({ subject: 'Attempt', body: 'Eight', expectedCount: 6 }));
      assert.equal(r.status, 200);
      const row = sb.store.broadcasts[sb.store.broadcasts.length - 1];
      const pid = [...sb.store.broadcastRecipients.get(row.id).keys()][0];
      sb.store.broadcastAttempts.set(`${row.id}|${pid}`, Date.now() - 25 * 3600 * 1000);
      const sentTo = [];
      await worker(async (m) => { sentTo.push(m.playerId); }).runOnce();
      assert.ok(!sentTo.includes(pid), 'the old attempt is not sent again');
      assert.equal(sentTo.length, 5);
      assert.equal(sb.store.broadcastRecipients.get(row.id).get(pid), 'failed');
    });
    await test('a provider that never answers is cut off: the run stops, frees its guard, and the recipient is retried later, not failed', async () => {
      const r = await bOwner.b.post('/api/admin/broadcasts', sendBody({ subject: 'Stall', body: 'Nine', expectedCount: 6 }));
      assert.equal(r.status, 200);
      const row = sb.store.broadcasts[sb.store.broadcasts.length - 1];
      let seen = null;
      const stalled = createBroadcastWorker({
        store: sb.store, makeUnsubscribeUrl: () => null, pauseMs: 0, gapMs: 0, retryDelays: [0, 0, 0], logger: { error() {} },
        deliverTimeoutMs: 30,
        deliver: (m) => { seen = m; return new Promise((_, rej) => m.signal.addEventListener('abort', () => rej(new Error('aborted')))); },
      });
      await assert.rejects(stalled.runOnce(), (e) => e.code === 'DELIVERY_TIMEOUT');
      assert.equal(stalled.isRunning(), false, 'the worker is free again, so the queue is not blocked');
      assert.equal(seen.signal.aborted, true, 'the stalled request is cancelled');
      assert.equal(sb.store.broadcastRecipients.get(row.id).get(seen.playerId), 'pending', 'an unanswered send is not recorded as failed');
      // the lease is still held, so nothing else starts until it runs out
      assert.equal(await sb.store.claimNext(), null);
      // once the lease runs out, the same recipient is tried again with the same idempotency key, and the broadcast finishes
      sb.store.broadcasts.find((b) => b.id === row.id).leaseUntil = Date.now() - 1;
      const keys = [];
      await worker(async (m) => { keys.push(m.idempotencyKey); }).runOnce();
      assert.ok(keys.includes(`broadcast:${row.id}:${seen.playerId}`), 'retried with the same key');
      assert.equal(row.status, 'sent');
    });
    // A send that was delivered but whose record could not be written: the run stops, and each later run that recovers the
    // broadcast must keep the first attempt's time. A recovery that is not refreshed by the attempt never extends the window.
    const unrecorded = async (subject) => {
      const r = await bOwner.b.post('/api/admin/broadcasts', sendBody({ subject, body: 'Ten', expectedCount: 6 }));
      assert.equal(r.status, 200);
      const row = sb.store.broadcasts[sb.store.broadcasts.length - 1];
      const firstSent = [];
      const dbDown = { ...sb.store, markRecipient: async () => { throw new Error('database unavailable'); } };
      const run1 = createBroadcastWorker({
        store: dbDown, makeUnsubscribeUrl: () => null, pauseMs: 0, gapMs: 0, retryDelays: [0, 0, 0], logger: { error() {} },
        deliver: async (m) => { firstSent.push({ playerId: m.playerId, key: m.idempotencyKey }); return undefined; },
      });
      await assert.rejects(run1.runOnce(), /database unavailable/);
      assert.equal(firstSent.length, 1, 'the run stopped after the first delivery');
      const { playerId, key } = firstSent[0];
      const attemptKey = `${row.id}|${playerId}`;
      sb.store.broadcasts.find((b) => b.id === row.id).leaseUntil = Date.now() - 1; // the run went quiet: its lease ran out
      return { row, playerId, key, attemptKey };
    };
    await test('a recovered send inside the day reuses its idempotency key and keeps the first attempt time', async () => {
      const { row, playerId, key, attemptKey } = await unrecorded('Recovered');
      const firstAt = Date.now() - 2 * 3600 * 1000;
      sb.store.broadcastAttempts.set(attemptKey, firstAt);
      const sent = [];
      await worker(async (m) => { sent.push({ playerId: m.playerId, key: m.idempotencyKey }); }).runOnce();
      const again = sent.find((x) => x.playerId === playerId);
      assert.ok(again, 'the recovered run tries the recipient');
      assert.equal(again.key, key, 'the same key, so the provider drops the duplicate');
      assert.equal(sb.store.broadcastAttempts.get(attemptKey), firstAt, 'the first attempt time is not moved');
      assert.equal(row.status, 'sent');
    });
    await test('a recovered send after a day is not repeated, however many runs recover the broadcast', async () => {
      const { row, playerId, attemptKey } = await unrecorded('Repeated');
      sb.store.broadcastAttempts.set(attemptKey, Date.now() - 25 * 3600 * 1000);
      const sentTo = [];
      for (let i = 0; i < 2; i++) { // two recoveries in a row, each one renewing the broadcast's lease
        sb.store.broadcasts.find((b) => b.id === row.id).leaseUntil = Date.now() - 1;
        await worker(async (m) => { sentTo.push(m.playerId); }).runOnce();
      }
      assert.ok(!sentTo.includes(playerId), 'a day-old first attempt is never sent again');
      assert.equal(sb.store.broadcastRecipients.get(row.id).get(playerId), 'failed');
      assert.equal(row.status, 'sent');
    });
    await test('the broadcast history is owner-only and carries no message text', async () => {
      const r = await bOwner.b.get('/api/admin/broadcasts');
      assert.equal(r.status, 200);
      assert.equal(r.json.items.length, 13);
      assert.ok(r.json.items.every((x) => !('body' in x)));
      assert.equal((await bAdmin.b.get('/api/admin/broadcasts')).status, 403);
    });
    await sb.close();
    console.log('suspension and lookup (Stage 20.8)');
    await test('only the owner can suspend or lift a suspension; admins and players get 403 and change nothing', async () => {
      const victim = await s.login({ email: 'victim.susp@example.com', verified: true });
      assert.equal((await admin.b.post('/api/admin/users/suspend', { playerId: victim.id, reason: 'x' })).status, 403);
      assert.equal((await user.b.post('/api/admin/users/suspend', { playerId: victim.id, reason: 'x' })).status, 403);
      assert.equal((await admin.b.post('/api/admin/users/unsuspend', { playerId: victim.id })).status, 403);
      assert.equal(s.store.players.get(victim.id).suspended_at ?? null, null);
    });
    await test('a suspended account cannot be promoted until the suspension is lifted', async () => {
      const p = await s.login({ email: 'promoted@t.test', verified: true });
      assert.equal((await owner.b.post('/api/admin/users/suspend', { playerId: p.id, reason: 'x' })).status, 200);
      assert.equal((await owner.b.post('/api/admin/roles', { playerId: p.id, role: 'admin' })).status, 409);
      assert.equal(s.store.players.get(p.id).role, 'user');
    });
    await test('the owner suspends an ordinary account with a cleaned reason, the audit row and the socket closing', async () => {
      const victim = await s.login({ email: 'bad.actor@example.com', verified: true });
      const r = await owner.b.post('/api/admin/users/suspend', { playerId: victim.id, reason: '  spam\n\nlinks  ' });
      assert.equal(r.status, 200);
      assert.ok(s.store.players.get(victim.id).suspended_at, 'suspended');
      assert.equal(s.store.players.get(victim.id).suspended_reason, 'spam links');
      assert.ok(s.store.audit.some((a) => a.action === 'user.suspend' && a.target_id === victim.id));
      assert.ok(s.signedOutCalls.some((c) => c.playerId === victim.id), 'live sockets close now');
      assert.equal((await owner.b.post('/api/admin/users/unsuspend', { playerId: victim.id })).status, 200);
      assert.equal(s.store.players.get(victim.id).suspended_at, null);
    });
    console.log('owner deletes any ordinary account');
    await test('only the owner can delete an account; admins and players get 403 and nothing changes', async () => {
      const victim = await s.login({ email: 'victim.del1@example.com', verified: true });
      const name = s.store.players.get(victim.id).username;
      assert.equal((await admin.b.post('/api/admin/users/delete', { playerId: victim.id, confirm: name })).status, 403);
      assert.equal((await user.b.post('/api/admin/users/delete', { playerId: victim.id, confirm: name })).status, 403);
      assert.ok(s.store.players.has(victim.id));
      assert.equal(s.deletedCalls.length, 0);
    });
    await test('the owner must type the username; then the account goes, the audit row keeps the username and live sockets close', async () => {
      const victim = await s.login({ email: 'victim.del2@example.com', verified: true });
      const name = s.store.players.get(victim.id).username;
      assert.equal((await owner.b.post('/api/admin/users/delete', { playerId: victim.id })).status, 400, 'no confirmation');
      assert.equal((await owner.b.post('/api/admin/users/delete', { playerId: victim.id, confirm: 'someone_else' })).status, 400, 'wrong confirmation');
      assert.ok(s.store.players.has(victim.id));
      const r = await owner.b.post('/api/admin/users/delete', { playerId: victim.id, confirm: ' ' + name.toUpperCase() + ' ' });
      assert.equal(r.status, 200, JSON.stringify(r.json));
      assert.ok(!s.store.players.has(victim.id));
      assert.ok(s.deletedCalls.some((c) => c.playerId === victim.id), 'the server forgets the player and closes sockets');
      const row = s.store.audit.find((a) => a.action === 'user.delete' && a.target_id === victim.id);
      assert.ok(row && row.detail.username === name && !JSON.stringify(row).includes('@'), 'audited without an e-mail address');
    });
    await test('an owner cannot delete an admin, the owner, themselves or a guest', async () => {
      assert.equal((await owner.b.post('/api/admin/users/delete', { playerId: admin.id, confirm: s.store.players.get(admin.id).username })).status, 403);
      assert.equal((await owner.b.post('/api/admin/users/delete', { playerId: owner.id, confirm: s.store.players.get(owner.id).username })).status, 400);
      const g = await s.login({}); // an anonymous guest account
      assert.equal((await owner.b.post('/api/admin/users/delete', { playerId: g.id, confirm: s.store.players.get(g.id).username || 'x' })).status, 400);
    });
    await test('an owner cannot suspend an admin, the owner or themselves, or a guest', async () => {
      const guest = await s.login({});
      assert.equal((await owner.b.post('/api/admin/users/suspend', { playerId: admin.id })).status, 403);
      assert.equal((await owner.b.post('/api/admin/users/suspend', { playerId: owner.id })).status, 400);
      assert.equal((await owner.b.post('/api/admin/users/suspend', { playerId: guest.id })).status, 400);
    });
    await test('lookup is for staff, returns the state without an address, and an unknown name is simply not found', async () => {
      const found = await s.login({ email: 'lookup.me@example.com', verified: true });
      const uname = s.store.players.get(found.id).username;
      assert.equal((await user.b.get('/api/admin/users/lookup?username=' + uname)).status, 403);
      const r = await admin.b.get('/api/admin/users/lookup?username=' + uname);
      assert.equal(r.status, 200);
      assert.equal(r.json.user.username, uname);
      assert.ok(!JSON.stringify(r.json).includes('lookup.me@example.com'), 'no address');
      assert.equal((await admin.b.get('/api/admin/users/lookup?username=nobody_here_x')).json.user, null);
    });
    console.log('Render history (Stage 20.8)');
    await test('Render history is for the owner only; without the settings the owner is told so and nothing is called', async () => {
      assert.equal((await admin.b.get('/api/admin/render-logs')).status, 403);
      assert.equal((await user.b.get('/api/admin/render-logs')).status, 403);
      const r = await owner.b.get('/api/admin/render-logs?text=error');
      assert.equal(r.status, 200);
      assert.deepEqual([r.json.configured, r.json.items], [false, []]);
    });
  } finally { await s.close(); }
  console.log(`\n${passed} admin API tests passed`);
})();
