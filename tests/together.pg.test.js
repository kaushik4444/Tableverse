'use strict';
require('./helpers/env');
// Game nights, cups and notifications end to end on a REAL PostgreSQL: real accounts, a real server, and a stand-in for the push services.
const assert = require('node:assert/strict');
const WebSocket = require('ws');
const testdb = require('./helpers/testdb');
const { registerAndVerify, sessionSocket } = require('./helpers/auth');
const cup = require('../lib/cup');
let passed = 0;
async function test(name, fn) { try { await fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n' + e.stack); process.exitCode = 1; } }
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, what, ms = 6000) => { const end = Date.now() + ms; while (Date.now() < end) { const v = await fn(); if (v) return v; await wait(20); } throw new Error('waited too long for ' + what); };
const RFC = { p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', auth: 'BTBZMqHH6r4Tts7J_aSIgg' };

(async () => {
  const t = await testdb.create();
  process.env.DATABASE_URL = t.url;
  let x = null, srv = null; const open = [];
  try {
    const pushed = []; // what the push services were asked to deliver: [device, message]
    srv = await require('../server').start({ port: 0, log: { log() {}, info() {}, warn() {}, error() {} }, pushSender: { publicKey: 'server-key', send: async (d, m) => { pushed.push([d.endpoint.split('/').pop(), m]); return 'sent'; } } });
    x = await t.client();
    const q = async (sql, params) => (await x.query(sql, params)).rows;
    const nights = require('../db/gameNights'), cups = require('../db/cups');
    const P = {};
    await Promise.all(['ann', 'bob', 'cat', 'dan', 'eve'].map(async (n) => {
      const a = await registerAndVerify(srv.port, { email: `${n}@example.com`, username: n + 'x', exactUsername: true, displayName: n });
      P[n] = { ...a, id: a.player.id, name: n };
    }));
    const befriend = (a, b) => q('INSERT INTO friendships (player_a_id, player_b_id) VALUES (LEAST($1::uuid,$2::uuid), GREATEST($1::uuid,$2::uuid))', [P[a].id, P[b].id]);
    for (const n of ['bob', 'cat', 'dan']) await befriend('ann', n);
    const post = (n, path, body) => P[n].browser.post('/api/me/' + path, body);
    const get = async (n, path) => (await P[n].browser.get('/api/me/' + path)).json;
    const come = async (n) => {
      const o = { msgs: [], ws: new WebSocket(`ws://127.0.0.1:${srv.port}/ws`, sessionSocket(P[n].token)) }; open.push(o.ws);
      o.ws.on('message', (d) => o.msgs.push(JSON.parse(d))); await new Promise((r) => o.ws.on('open', r));
      o.send = (m) => o.ws.send(JSON.stringify(m)); o.last = (k) => o.msgs.filter((m) => m.t === k).pop();
      o.send({ t: 'hello' }); await until(() => o.last('welcome'), n + ' to connect'); P[n].at = o; return o;
    };
    const state = (o, ok, what) => until(() => { const s = o.last('state'); return s && ok(s.room, s.view) && s; }, what);
    const soon = (min) => new Date(Date.now() + min * 60000).toISOString();

    await test('devices: only real push addresses, one browser belongs to one account, each kind has its switch', async () => {
      const device = (n, id) => post(n, 'notify/device', { subscription: { endpoint: `https://fcm.googleapis.com/fcm/send/${id}`, keys: RFC } });
      assert.equal((await post('bob', 'notify/device', { subscription: { endpoint: 'https://10.0.0.1/x', keys: RFC } })).status, 400);
      assert.deepEqual((await device('bob', 'phone')).json.prefs, { turn: true, friends: true, invites: true, daily: true, challenge: true, news: true });
      await device('cat', 'phone');
      assert.deepEqual((await q('SELECT player_id FROM push_subscriptions')).map((r) => r.player_id), [P.cat.id], 'the shared phone moved to cat');
      await device('bob', 'bobs'); await device('cat', 'cats'); await post('cat', 'notify/off', { endpoint: 'https://fcm.googleapis.com/fcm/send/phone' });
      assert.equal((await get('bob', 'notify')).key, 'server-key');
      assert.equal((await post('bob', 'notify/prefs', { kind: 'nonsense', on: true })).status, 400);
    });
    await test('a test notification goes to this device only, and says so when the device is no longer signed up', async () => {
      const fcm = 'https://fcm.googleapis.com/fcm/send/';
      pushed.length = 0;
      assert.equal((await post('bob', 'notify/test', { endpoint: fcm + 'bobs' })).status, 200);
      assert.deepEqual(pushed.map((p) => [p[0], p[1].test, p[1].body]), [['bobs', true, 'Notifications work on this device.']], 'also while bob is looking');
      assert.equal((await post('bob', 'notify/test', { endpoint: fcm + 'cats' })).status, 409, 'not somebody else’s device');
      assert.equal((await post('bob', 'notify/test', {})).status, 409);
      assert.equal(pushed.length, 1); pushed.length = 0;
    });
    await test('the app has a device like a browser, and the daily reminders ask for the right people', async () => {
      const store = require('../db/notify'), day = new Date().toISOString().slice(0, 10), of = async (list) => (await list).map((x) => x.id || x).sort();
      assert.equal((await post('dan', 'notify/device', { subscription: { app: 'android', id: 'cXyZ0123456789_-AbCdEf' } })).status, 200);
      assert.deepEqual((await q("SELECT player_id, p256dh FROM push_subscriptions WHERE endpoint = 'app:cXyZ0123456789_-AbCdEf'")), [{ player_id: P.dan.id, p256dh: '' }]);
      assert.deepEqual(await of(store.wanting('news')), [P.bob.id, P.cat.id, P.dan.id].sort());
      await post('cat', 'notify/prefs', { kind: 'news', on: false }); await post('cat', 'notify/prefs', { kind: 'daily', on: false });
      assert.deepEqual(await of(store.wanting('news')), [P.bob.id, P.dan.id].sort());
      await q("INSERT INTO daily_results (player_id, day, solved, seconds, mistakes) VALUES ($1, $2::date, TRUE, 60, 0), ($3, $2::date - 1, TRUE, 60, 0)", [P.bob.id, day, P.dan.id]);
      const due = await store.dailyAudience(day); assert.deepEqual(due.map((x) => [x.id, x.solved.length]), [[P.dan.id, 1]], 'bob has done today’s, cat does not want it');
      assert.deepEqual(await store.challengeAudience('2027-01-04'), []);
      assert.deepEqual([await store.claimDay('2027-01-04'), await store.claimDay('2027-01-04'), await store.claimDay('2027-01-05')], [true, false, true]);
      assert.equal(await store.lastNews(), null); await store.saveNews('2027-01-01', '2027-01-04'); assert.deepEqual(await store.lastNews(), { release: '2027-01-01', sentOn: '2027-01-04' });
      await q('DELETE FROM daily_results'); await q("DELETE FROM site_settings WHERE key LIKE 'notify_%'"); await q('DELETE FROM notify_prefs');
      await post('dan', 'notify/off', { endpoint: 'app:cXyZ0123456789_-AbCdEf' }); assert.equal((await store.wanting('news')).includes(P.dan.id), false);
    });

    let night;
    await test('a game night: only friends, a sensible time, and the friends hear of it', async () => {
      assert.equal((await post('ann', 'nights', { gameId: 'ludo', startsAt: soon(60), usernames: ['evex'] })).status, 403);
      for (const at of [soon(1), soon(60 * 24 * 90), 'tomorrow']) assert.equal((await post('ann', 'nights', { gameId: 'ludo', startsAt: at, usernames: ['bobx'] })).status, 400, at);
      assert.equal((await post('ann', 'nights', { gameId: 'sudokuu', startsAt: soon(60), usernames: ['bobx'] })).status, 400);
      const r = await post('ann', 'nights', { gameId: 'ludo', startsAt: soon(60), usernames: ['bobx', 'catx', 'danx'] });
      assert.equal(r.status, 200); night = r.json.nights[0];
      assert.deepEqual([night.mine, night.guests.length, night.gameId], [true, 3, 'ludo']);
      await until(() => pushed.length === 2, 'two notifications');
      assert.deepEqual(pushed.map((p) => p[0]).sort(), ['bobs', 'cats']); assert.match(pushed[0][1].body, /ann asks you to a game night: Ludo/);
    });
    await test('yes and no; somebody who said no no longer sees it; nobody else can answer or call it off', async () => {
      assert.equal((await post('bob', 'nights/answer', { id: night.id, yes: true })).json.nights[0].answer, 'yes');
      assert.deepEqual((await post('dan', 'nights/answer', { id: night.id, yes: false })).json.nights, []);
      assert.equal((await post('eve', 'nights/answer', { id: night.id, yes: true })).status, 404);
      assert.equal((await post('bob', 'nights/cancel', { id: night.id })).status, 404);
    });
    await test('the table is not open an hour early; at the hour it opens by itself for the host, and the others walk in', async () => {
      const ann = await come('ann'), bob = await come('bob');
      ann.send({ t: 'night', id: night.id }); await until(() => /quarter of an hour/.test((ann.last('error') || {}).message), 'the refusal');
      pushed.length = 0;
      await q('UPDATE game_nights SET starts_at = NOW(), reminded_at = NOW()'); await post('ann', 'nights', { gameId: 'chess', startsAt: soon(600), usernames: ['bobx'] }); // planning anything reads the times again
      const s = await state(ann, (r) => r.night === night.id, 'the table to open');
      assert.deepEqual([s.room.gameId, s.room.visibility, s.room.seats, s.room.status], ['ludo', 'private', 3, 'lobby']);
      await until(() => bob.msgs.some((m) => m.t === 'socialNotice' && m.kind === 'night-open'), 'bob to hear');
      await until(() => pushed.some((p) => p[0] === 'cats' && /game night is on/.test(p[1].body) && p[1].url === `/#night=${night.id}`), 'cat to be notified');
      bob.send({ t: 'night', id: night.id }); await state(bob, (r) => r.code === s.room.code && r.members.length === 2, 'bob at the table');
      const eve = await come('eve'); eve.send({ t: 'night', id: night.id }); await until(() => eve.last('error'), 'eve refused'); assert.equal(eve.last('state'), undefined);
      eve.send({ t: 'join', code: s.room.code, name: 'eve' }); await wait(150); assert.equal(eve.last('state'), undefined, 'and not with the code either');
      ann.send({ t: 'leave' }); bob.send({ t: 'leave' }); await until(() => ann.last('left') && bob.last('left'), 'both to leave');
    });
    await test('a reminder goes out once, a quarter of an hour before', async () => {
      const id = (await nights.plan(P.ann.id, { gameId: 'ludo', startsAt: soon(10), usernames: ['catx'] })).id; pushed.length = 0;
      await post('ann', 'nights', { gameId: 'chess', startsAt: soon(700), usernames: ['danx'] });
      await until(() => pushed.some((p) => p[0] === 'cats' && /starts in 10 minutes/.test(p[1].body)), 'the reminder'); await wait(100);
      assert.equal(pushed.filter((p) => /starts in/.test(p[1].body)).length, 1);
      assert.equal(await nights.mark(id, 'reminded'), false, 'another server would not send it again');
      await post('ann', 'nights/cancel', { id });
      await until(() => pushed.some((p) => /called off/.test(p[1].body)), 'the cancellation');
    });

    let c;
    await test('a cup: four at least, the draw is the host’s, and it cannot be joined later', async () => {
      assert.equal((await post('ann', 'cups', { gameId: 'ludo', usernames: ['bobx', 'catx', 'danx'] })).status, 400, 'not a cup game');
      assert.equal((await post('ann', 'cups', { gameId: 'fourinarow', usernames: ['bobx'] })).status, 400);
      c = (await post('ann', 'cups', { gameId: 'fourinarow', usernames: ['bobx', 'catx', 'danx'] })).json.cups[0];
      assert.deepEqual([c.status, c.players.length, c.answer], ['open', 4, 'in']);
      for (const n of ['bob', 'cat']) await post(n, 'cups/answer', { id: c.id, yes: true });
      assert.equal((await post('ann', 'cups/begin', { id: c.id })).status, 409, 'three are not enough');
      assert.equal((await post('bob', 'cups/begin', { id: c.id })).status, 404);
      await post('dan', 'cups/answer', { id: c.id, yes: true });
      c = (await post('ann', 'cups/begin', { id: c.id })).json.cups[0];
      assert.deepEqual([c.status, c.rounds.map((r) => [r.name, r.matches.length])], ['playing', [['Semi-final', 2], ['Final', 1]]]);
      assert.equal((await post('dan', 'cups/answer', { id: c.id, yes: false })).status, 409);
    });
    const nameOf = (u) => u.slice(0, -1);
    await test('a match starts when both are there, takes no bots, and its winner goes on', async () => {
      const m = c.rounds[0].matches[0], [a, b] = [nameOf(m.a), nameOf(m.b)];
      for (const n of [a, b]) if (!P[n].at || P[n].at.ws.readyState !== 1) await come(n);
      const A = P[a].at, B = P[b].at; A.msgs.length = 0; B.msgs.length = 0;
      A.send({ t: 'cup', id: c.id }); const s = await state(A, (r) => r.cup && r.cup.id === c.id, 'the cup table');
      A.send({ t: 'start' }); await until(() => /not here yet/.test((A.last('error') || {}).message), 'no start alone');
      A.send({ t: 'addBot' }); await until(() => /cannot be changed/.test((A.last('error') || {}).message), 'no bots');
      assert.equal(A.last('state').room.members.length, 1);
      B.send({ t: 'cup', id: c.id }); await state(B, (r) => r.code === s.room.code && r.status === 'playing', 'the match to start');
      A.send({ t: 'ready' }); B.send({ t: 'ready' });
      B.send({ t: 'leave' }); await until(() => B.last('left'), 'B to leave');
      // A plays on against the bot in B's seat. Whoever gets the line, A goes through, because B left.
      let tries = 0;
      await until(() => {
        const st = A.last('state'); if (st.room.status === 'finished') return true;
        if (st.view.myTurn) A.send({ t: 'act', action: { type: 'drop', col: tries++ % 7 } });
        return false;
      }, 'the match to end', 40000);
      const now = await until(async () => { const k = (await get('ann', 'cups')).cups[0]; return k.rounds[0].matches[0].winner && k; }, 'the result');
      assert.equal(now.rounds[0].matches[0].winner, a + 'x'); assert.equal([now.rounds[1].matches[0].a, now.rounds[1].matches[0].b].includes(a + 'x'), true);
    });
    await test('the host sends somebody through; the last winner has the cup, and a result never counts twice', async () => {
      const m = c.rounds[0].matches[1];
      assert.equal((await post('bob', 'cups/through', { id: c.id, username: m.a })).status, 404, 'only the host');
      let k = (await post('ann', 'cups/through', { id: c.id, username: m.a })).json.cups[0];
      assert.equal(k.rounds[0].matches[1].winner, m.a);
      assert.equal((await post('ann', 'cups/through', { id: c.id, username: m.b })).status, 409);
      k = (await post('ann', 'cups/through', { id: c.id, username: m.a })).json.cups[0];
      assert.deepEqual([k.status, k.winner], ['done', m.a]);
      assert.equal((await require('../db/tallies').getTallies(P[nameOf(m.a)].id)).cupsWon, 1);
      assert.equal(await cups.result(c.id, 2, 0, P[nameOf(m.b)].id), null);
    });
    await test('an account that goes takes its places with it, and the cup can still be finished', async () => {
      const { id } = await cups.open(P.ann.id, { gameId: 'chess', usernames: ['bobx', 'catx', 'danx'] });
      for (const n of ['bob', 'cat', 'dan']) await cups.answer(P[n].id, id, true);
      await cups.begin(P.ann.id, id, () => 0.999);
      const m = await cups.nextFor(P.dan.id, id), other = m.players.find((y) => y !== P.dan.id), who = Object.keys(P).find((n) => P[n].id === other);
      await q('DELETE FROM players WHERE id = $1', [P.dan.id]);
      const r = await cups.walkover(P.ann.id, id, who + 'x');
      assert.equal(r.round, 1);
    });
    await test('your turn: a phone rings when you have left the page, not while you look at it', async () => {
      const ann = P.ann.at && P.ann.at.ws.readyState === 1 ? P.ann.at : await come('ann'), bob = P.bob.at && P.bob.at.ws.readyState === 1 ? P.bob.at : await come('bob');
      ann.send({ t: 'leave' }); bob.send({ t: 'leave' }); await wait(100); ann.msgs.length = 0; bob.msgs.length = 0; pushed.length = 0;
      await post('ann', 'notify/device', { subscription: { endpoint: 'https://fcm.googleapis.com/fcm/send/anns', keys: RFC } });
      ann.send({ t: 'create', gameId: 'chess', name: 'ann' }); const s = await state(ann, (r) => r.gameId === 'chess' && r.status === 'lobby', 'the lobby');
      bob.send({ t: 'join', code: s.room.code, name: 'bob' }); await state(bob, (r) => r.members.length === 2, 'bob');
      ann.send({ t: 'start' }); await state(bob, (r) => r.status === 'playing', 'the game'); ann.send({ t: 'ready' }); bob.send({ t: 'ready' });
      const s2 = await state(ann, (r, v) => r.status === 'playing' && !r.gate && v, 'both to be ready');
      const [on, off] = s2.view.myTurn ? ['ann', 'bob'] : ['bob', 'ann'];
      await wait(300); assert.equal(pushed.length, 0, 'both are looking');
      for (const n of [on, off]) P[n].at.send({ t: 'away', on: true });
      await until(() => pushed.length, 'the phone to ring', 12000); await wait(200);
      assert.deepEqual(pushed.map((p) => [p[0], p[1].title, p[1].url]), [[on + 's', 'Chess', `/#${s.room.code}`]], 'only the one whose turn it is');
    });
    await test('the clean-up takes old nights and cups nobody finished, and nothing else', async () => {
      await q('DELETE FROM game_nights'); const before = Number((await q("SELECT COUNT(*) AS n FROM cups WHERE status = 'done'"))[0].n);
      const plan = async (days) => { const id = await nights.plan(P.ann.id, { gameId: 'chess', startsAt: new Date(Date.now() + 36e5).toISOString(), usernames: ['bobx'] }).then((r) => (r && r.id) || null); const row = id || (await q('SELECT id FROM game_nights ORDER BY created_at DESC LIMIT 1'))[0].id; await q("UPDATE game_nights SET starts_at = NOW() - make_interval(days => $2) WHERE id = $1", [row, days]); return row; };
      const old = await plan(8), recent = await plan(6);
      assert.equal(await nights.purgePast(), 1); assert.deepEqual((await q('SELECT id FROM game_nights')).map((r) => r.id), [recent]); assert.notEqual(old, recent);
      await befriend('ann', 'eve');
      const open2 = await cups.open(P.ann.id, { gameId: 'chess', usernames: ['bobx', 'catx', 'evex'] });
      assert.equal(await cups.purgeStale(), 0, 'a fresh cup stays');
      await q("UPDATE cups SET created_at = NOW() - INTERVAL '15 days'"); assert.ok(await cups.purgeStale() >= 1);
      assert.equal((await q('SELECT 1 FROM cups WHERE id = $1', [open2.id])).length, 0);
      assert.equal(Number((await q("SELECT COUNT(*) AS n FROM cups WHERE status = 'done'"))[0].n), before, 'finished cups are kept for the badge');
    });
    console.log(`\n${passed} together database tests passed`);
  } finally {
    for (const ws of open) ws.terminate();
    if (x) await x.end().catch(() => {});
    if (srv) await srv.close();
    await require('../db/pool').close().catch(() => {});
    await t.drop();
  }
  process.exit(process.exitCode || 0);
})().catch((e) => { console.error(e); process.exit(1); });
