'use strict';
// TURN logins on the real server (in-memory mode): they are handed out only to a seated player who joins voice, never to
// spectators or people not in voice, never in the welcome, and a Metered problem never exposes the static login. No real Metered.
require('./helpers/env');
const { sessionSocket, registerAndVerify } = require('./helpers/auth');
const assert = require('node:assert/strict');
const WebSocket = require('ws');
const { start } = require('../server');
const siteSwitches = require('../lib/siteSwitches');

const guard = setTimeout(() => { console.error('FAIL voice TURN server test timed out'); process.exit(1); }, 90000);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, label, ms = 6000) {
  const t0 = Date.now();
  for (;;) { const v = fn(); if (v) return v; if (Date.now() - t0 > ms) throw new Error('timeout waiting for ' + label); await sleep(15); }
}
let passed = 0;
async function test(name, fn) { try { await fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n' + e.stack); process.exitCode = 1; } }

const URLS = ['turn:relay.example.test:80', 'turn:relay.example.test:80?transport=tcp', 'turns:relay.example.test:443?transport=tcp'];
const STATIC = { TURN_USERNAME: 'static-user-xyz', TURN_CREDENTIAL: 'static-secret-xyz' };

function client(port, token) {
  const c = { all: [], icePushes: [], welcome: null, room: null, errors: [], ws: new WebSocket(`ws://127.0.0.1:${port}/ws`, sessionSocket(token)) };
  c.send = (m) => c.ws.send(JSON.stringify(m));
  c.ws.on('open', () => c.send({ t: 'hello' }));
  c.ws.on('message', (raw) => {
    c.all.push(raw.toString());
    const m = JSON.parse(raw);
    if (m.t === 'welcome') { c.welcome = m; c.id = m.id; }
    if (m.t === 'state') c.room = m.room;
    if (m.t === 'error') c.errors.push(m.message);
    if (m.t === 'ice') c.icePushes.push(m);
  });
  c.sawText = (needle) => c.all.some((x) => x.includes(needle));
  return c;
}
const turnOf = (msg) => msg.ice.filter((s) => JSON.stringify(s.urls).includes('turn'));

async function world(env, opts, body) {
  siteSwitches.setOne('audio_voice', true); // the owner's site switch (default OFF)
  const srv = await start({ port: 0, trustProxy: false, env: { ...process.env, VOICE_ENABLED: 'true', ...env }, botDelay: [0, 3], autoAdvanceMs: 20, trickPauseMs: 0, forcedMs: 0, timeScale: 0.01, absentMs: 60000, ...opts });
  const made = [];
  const mk = async (name) => {
    const u = await registerAndVerify(srv.port, { memoryAccount: true, email: `${name.toLowerCase()}@test.local`, displayName: name, password: 'TestPass123!' });
    const c = client(srv.port, u.token); made.push(c);
    await until(() => c.id, name + ' welcome');
    return c;
  };
  try { await body(mk); } finally { for (const c of made) c.ws.close(); await srv.close(); siteSwitches.reset(); }
}
const seat = async (host, others) => {
  host.send({ t: 'create', gameId: 'wizard', visibility: 'public' });
  await until(() => host.room && host.room.members.some((m) => m.id === host.id), 'table');
  for (const [c, spectate] of others) { c.send({ t: 'join', code: host.room.code, spectate }); await until(() => c.room && c.room.code === host.room.code, 'joined'); }
};

(async () => {
  const ready = { snapshot: () => ({ username: 'metered-user-abc', password: 'metered-pass-abc', expiresAt: Date.now() + 3600000 }), status: () => 'ready', start() {}, stop() {} };

  await world({ TURN_URLS: JSON.stringify(URLS), METERED_APP_NAME: 'x', METERED_SECRET_KEY: 'k', VOICE_RELAY_ONLY: 'true' }, { metered: ready }, async (mk) => {
    const host = await mk('Hosty'); const ann = await mk('Ann'); const spec = await mk('Spec'); const lurker = await mk('Lurk');
    await seat(host, [[ann, false], [spec, true]]);

    await test('no login in any welcome, and nothing before voice is joined', async () => {
      for (const c of [host, ann, spec, lurker]) {
        assert.deepEqual(c.welcome.ice, []);
        assert.equal(c.welcome.iceOnJoin, true);
        assert.equal(c.sawText('metered-pass-abc'), false);
      }
    });

    await test('joining voice delivers every TURN endpoint with the login, to that player only', async () => {
      host.send({ t: 'tableVoice', on: true }); host.send({ t: 'voice', on: true });
      await until(() => host.icePushes.length === 1, 'host got ice');
      const t = turnOf(host.icePushes[0]);
      assert.equal(t.length, 1);
      assert.deepEqual(t[0].urls, URLS);
      assert.equal(t[0].credential, 'metered-pass-abc');
      assert.equal(host.icePushes[0].relayOnly, true, 'relay-only is a server setting, on in this test environment');
      await sleep(100);
      for (const c of [ann, spec, lurker]) assert.equal(c.sawText('metered-pass-abc'), false, 'nobody else saw it');
    });

    await test('a spectator who tries to join voice, and a player at no table, get no login', async () => {
      spec.send({ t: 'voice', on: true });
      await until(() => spec.errors.some((e) => /seat/i.test(e)), 'spectator refused');
      lurker.send({ t: 'voice', on: true });
      lurker.send({ t: 'ice' });
      spec.send({ t: 'ice' });
      await sleep(200);
      for (const c of [spec, lurker]) { assert.equal(c.icePushes.length, 0); assert.equal(c.sawText('metered-pass-abc'), false); }
    });

    await test('a seated player who has not joined voice gets nothing when they ask', async () => {
      ann.send({ t: 'ice' });
      await sleep(200);
      assert.equal(ann.icePushes.length, 0);
    });

    await test('leaving voice takes the logins away: the browser is sent an empty list, and asking again gets no answer', async () => {
      host.send({ t: 'voice', on: false });
      await until(() => host.icePushes.length === 2, 'empty list');
      assert.deepEqual(host.icePushes[1].ice, []);
      assert.equal(host.icePushes[1].relayOnly, false);
      await sleep(21000);
      host.send({ t: 'ice' });
      await sleep(200);
      assert.equal(host.icePushes.length, 2, 'no answer once out of voice, even after the 20 s gap');
    });

    await test('joining again earns a fresh list', async () => {
      host.send({ t: 'tableVoice', on: true }); host.send({ t: 'voice', on: true });
      await until(() => host.icePushes.length === 3 && host.icePushes[2].ice.length > 1, 'third list');
    });
  });

  const failing = { snapshot: () => null, status: () => 'unavailable', start() {}, stop() {} };
  await world({ TURN_URLS: JSON.stringify(URLS), METERED_APP_NAME: 'x', METERED_SECRET_KEY: 'k', ...STATIC }, { metered: failing }, async (mk) => {
    const host = await mk('Hosty');
    await seat(host, []);
    await test('when Metered cannot give a login, voice reports the relay unavailable and the static login is not sent', async () => {
      host.send({ t: 'tableVoice', on: true }); host.send({ t: 'voice', on: true });
      await until(() => host.icePushes.length === 1, 'list');
      const m = host.icePushes[0];
      assert.equal(m.turnStatus, 'unavailable');
      assert.equal(turnOf(m).length, 0, 'no TURN entry');
      assert.ok(m.ice.length >= 1, 'STUN is still there');
      assert.equal(host.sawText('static-secret-xyz') || host.sawText('static-user-xyz'), false);
      assert.equal(host.welcome.turnStatus, 'unavailable');
    });
    await test('the rest of the table keeps working while the relay is unavailable', async () => {
      host.send({ t: 'chat', text: 'still here' });
      await sleep(100);
      assert.equal(host.errors.length, 0);
      assert.ok(host.room);
    });
  });

  await world({ TURN_URLS: JSON.stringify(URLS), METERED_APP_NAME: 'x', ...STATIC }, {}, async (mk) => {
    const host = await mk('Hosty');
    await seat(host, []);
    await test('Metered half set up: no static login either, and the status is unavailable', async () => {
      host.send({ t: 'tableVoice', on: true }); host.send({ t: 'voice', on: true });
      await until(() => host.icePushes.length === 1, 'list');
      assert.equal(turnOf(host.icePushes[0]).length, 0);
      assert.equal(host.icePushes[0].turnStatus, 'unavailable');
      assert.equal(host.sawText('static-secret-xyz'), false);
    });
  });

  await world({ TURN_URLS: JSON.stringify(URLS), ...STATIC }, {}, async (mk) => {
    const host = await mk('Hosty');
    await seat(host, []);
    await test('Metered completely unconfigured: voice has STUN only, reports the relay unavailable, and the static pair is never sent', async () => {
      assert.equal(host.welcome.turnStatus, 'unavailable');
      host.send({ t: 'tableVoice', on: true }); host.send({ t: 'voice', on: true });
      await until(() => host.icePushes.length === 1, 'list');
      assert.equal(turnOf(host.icePushes[0]).length, 0);
      assert.equal(host.icePushes[0].turnStatus, 'unavailable');
      assert.equal(host.sawText('static-secret-xyz') || host.sawText('static-user-xyz'), false);
    });
  });

  await world({ TURN_URLS: JSON.stringify(URLS), ICE_SERVERS: JSON.stringify([{ urls: 'turn:relay.example.test:80', username: 'static-user-xyz', credential: 'static-secret-xyz' }]) }, {}, async (mk) => {
    const host = await mk('Hosty');
    await seat(host, []);
    await test('a static login smuggled in through ICE_SERVERS is not sent', async () => {
      host.send({ t: 'tableVoice', on: true }); host.send({ t: 'voice', on: true });
      await until(() => host.icePushes.length === 1, 'list');
      assert.equal(host.sawText('static-secret-xyz') || host.sawText('static-user-xyz'), false);
    });
  });

  await world({ VOICE_RELAY_ONLY: undefined, TURN_URLS: JSON.stringify(URLS) }, { metered: ready }, async (mk) => {
    const host = await mk('Hosty');
    await seat(host, []);
    await test('a browser cannot switch relay-only on: nothing in a join or an ice request is read for it', async () => {
      host.send({ t: 'tableVoice', on: true });
      host.send({ t: 'voice', on: true, relayOnly: true, relay_only: true, iceTransportPolicy: 'relay' });
      await until(() => host.icePushes.length === 1, 'list');
      assert.equal(host.icePushes[0].relayOnly, false);
      host.send({ t: 'ice', relayOnly: true });
      await sleep(100);
      assert.ok(host.icePushes.every((m) => m.relayOnly === false));
    });
  });

  await world({ TURN_URLS: 'not json', ...STATIC }, {}, async (mk) => {
    const host = await mk('Hosty');
    await seat(host, []);
    await test('a malformed TURN_URLS gives STUN only, and the voice join still works', async () => {
      host.send({ t: 'tableVoice', on: true }); host.send({ t: 'voice', on: true });
      await until(() => host.icePushes.length === 1, 'list');
      assert.equal(turnOf(host.icePushes[0]).length, 0);
      assert.equal(host.sawText('static-secret-xyz'), false);
    });
  });

  await world({ VOICE_ENABLED: undefined, TURN_URLS: JSON.stringify(URLS) }, { metered: ready }, async (mk) => {
    const host = await mk('Hosty');
    await seat(host, []);
    await test('with voice off (the default) there are no logins and no ice at all, and no relay-only flag', async () => {
      assert.equal(host.welcome.voiceEnabled, false);
      host.send({ t: 'tableVoice', on: true }); host.send({ t: 'voice', on: true });
      host.send({ t: 'ice' });
      await sleep(200);
      assert.equal(host.icePushes.length, 0);
      assert.equal(host.sawText('metered-pass-abc'), false);
      assert.match(host.errors.at(-1) || '', /not available/);
    });
  });

  await world({ VOICE_RELAY_ONLY: undefined, TURN_URLS: JSON.stringify(URLS) }, { metered: ready }, async (mk) => {
    const host = await mk('Hosty');
    await seat(host, []);
    await test('without VOICE_RELAY_ONLY the default connection policy is unchanged', async () => {
      host.send({ t: 'tableVoice', on: true }); host.send({ t: 'voice', on: true });
      await until(() => host.icePushes.length === 1, 'list');
      assert.equal(host.icePushes[0].relayOnly, false);
    });
  });

  console.log(`${passed} voice TURN server tests passed`);
  clearTimeout(guard);
  process.exit(process.exitCode || 0);
})().catch((e) => { console.error(e); process.exit(1); });
