'use strict';
// Table voice on the real server (in-memory, no database): the site switches, the owner's choice per table, and who may join.
// Guests, spectators and bots never join voice and never receive TURN logins, whatever the switches say.
require('./helpers/env');
const { registerAndVerify, sessionSocket, Browser } = require('./helpers/auth');
const assert = require('node:assert/strict');
const WebSocket = require('ws');
const { start } = require('../server');
const siteSwitches = require('../lib/siteSwitches');

// A Metered stand-in, so TURN logins exist and the negative checks below can actually fail if one leaks.
const TURN_URLS = ['turn:relay.example.test:80', 'turns:relay.example.test:443?transport=tcp'];
const meteredStub = { snapshot: () => ({ username: 'metered-user-abc', password: 'metered-pass-abc', expiresAt: Date.now() + 3600000 }), status: () => 'ready', start() {}, stop() {} };
const guard = setTimeout(() => { console.error('FAIL voice settings test timed out'); process.exit(1); }, 120000);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, label, ms = 8000) {
  const t0 = Date.now();
  for (;;) { const v = fn(); if (v) return v; if (Date.now() - t0 > ms) throw new Error('timeout waiting for ' + label); await sleep(15); }
}
let passed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n' + e.stack); process.exitCode = 1; }
}
function client(port, token) {
  const c = { room: null, errors: [], voice: [], iceReplies: [], welcome: null, ws: new WebSocket(`ws://127.0.0.1:${port}/ws`, sessionSocket(token)) };
  c.send = (m) => c.ws.send(JSON.stringify(m));
  c.ws.on('open', () => c.send({ t: 'hello' }));
  c.ws.on('message', (raw) => {
    const m = JSON.parse(raw);
    if (m.t === 'welcome') { c.id = m.id; c.welcome = m; }
    if (m.t === 'state') c.room = m.room;
    if (m.t === 'error') c.errors.push(m.message);
    if (m.t === 'voice') c.voice = m.ids;
    if (m.t === 'ice') c.iceReplies.push(m);
    if (m.t === 'left') c.room = null;
  });
  c.inVoice = () => c.voice.map((v) => v.id);
  c.lastError = () => c.errors[c.errors.length - 1];
  return c;
}
/** A guest: the real route, then its session token, the same way the browser keeps it. */
async function guestToken(port) {
  const b = new Browser(port);
  await b.csrf();
  const r = await b.post('/api/auth/guest', {});
  assert.equal(r.status, 201, 'guest session created (the guest route answers 201 Created)');
  return decodeURIComponent(b.cookies.get('ct_session'));
}
/** No ICE answer ever carries a TURN login (a username or a credential). */
const hasLogin = (c) => c.iceReplies.some((m) => (m.ice || []).some((s) => s.username !== undefined || s.credential !== undefined));

(async () => {
  siteSwitches.reset();
  const srv = await start({ port: 0, trustProxy: false, env: { ...process.env, VOICE_ENABLED: 'true', GUEST_PLAY_ENABLED: 'true', TURN_URLS: JSON.stringify(TURN_URLS), METERED_APP_NAME: 'x', METERED_SECRET_KEY: 'k' }, metered: meteredStub, botDelay: [0, 3], autoAdvanceMs: 20, trickPauseMs: 0, forcedMs: 0, timeScale: 0.01, absentMs: 60000, maxMsgsPerSec: Infinity, matchLog: { log() {}, warn() {}, error() {} } });
  const all = [];
  const mk = async (name) => {
    const u = await registerAndVerify(srv.port, { memoryAccount: true, email: `vs-${name.toLowerCase()}@test.local`, displayName: name, password: 'TestPass123!' });
    const c = client(srv.port, u.token); all.push(c);
    await until(() => c.id, name + ' welcome');
    return c;
  };
  const openTable = async (host, name) => {
    host.send({ t: 'create', gameId: 'wizard', visibility: 'public' });
    await until(() => host.room && host.room.members.some((m) => m.id === host.id), name + ' created');
    return host.room.code;
  };
  try {
    console.log('Table voice settings');

    await test('default for new tables is OFF: a new table starts with voice off', async () => {
      const host = await mk('DefOff');
      await openTable(host, 'table');
      assert.equal(host.room.voiceTable, false);
    });

    await test('a changed default starts new tables on, and leaves existing tables alone', async () => {
      const oldHost = await mk('OldTable');
      await openTable(oldHost, 'old table');
      assert.equal(oldHost.room.voiceTable, false);
      siteSwitches.setOne('voice_default', true);
      const newHost = await mk('NewTable');
      await openTable(newHost, 'new table');
      assert.equal(newHost.room.voiceTable, true, 'new table starts on');
      oldHost.send({ t: 'chat', text: 'hello' }); // any message keeps the old table current
      await sleep(50);
      assert.equal(oldHost.room.voiceTable, false, 'existing table keeps its setting');
      siteSwitches.setOne('voice_default', false);
    });

    await test('a signed-in player who joins voice gets the TURN logins', async () => {
      siteSwitches.setOne('audio_voice', true);
      siteSwitches.setOne('voice_default', true);
      const host = await mk('Credited');
      await openTable(host, 'credited');
      assert.equal(host.room.voiceTable, true, 'the table starts on');
      host.send({ t: 'voice', on: true });
      await until(() => host.inVoice().includes(host.id), 'host in voice');
      host.send({ t: 'ice' });
      await until(() => hasLogin(host), 'host got TURN logins');
      siteSwitches.setOne('voice_default', false);
    });

    await test('global OFF: nobody can join voice, even at a table that is on', async () => {
      siteSwitches.setOne('voice_default', true); // the table starts on (the default is read when it is created)
      const host = await mk('GlobalOff');
      const code = await openTable(host, 'global off');
      assert.equal(host.room.voiceTable, true, 'the table starts on');
      siteSwitches.setOne('voice_default', false);
      siteSwitches.setOne('audio_voice', false); // the earlier test left audio_voice on; this one isolates the global switch
      const other = await mk('GlobalOffPlayer');
      other.send({ t: 'join', code, spectate: false });
      await until(() => other.room && other.room.code === code, 'joined');
      other.send({ t: 'voice', on: true });
      await until(() => other.errors.length > 0, 'refused');
      assert.match(other.lastError(), /not available on this site/);
      assert.deepEqual(other.inVoice(), []);
      assert.equal(hasLogin(other), false, 'no TURN logins while the site is off');
    });

    await test('with the site ON, the table owner (and only the owner) switches voice for their table', async () => {
      siteSwitches.setOne('audio_voice', true);
      const host = await mk('Owner');
      const code = await openTable(host, 'owned');
      const player = await mk('Player');
      player.send({ t: 'join', code, spectate: false });
      await until(() => player.room && player.room.code === code, 'joined');
      player.send({ t: 'tableVoice', on: true });
      await until(() => player.errors.length > 0, 'refused for a player');
      assert.match(player.lastError(), /Only the table owner/);
      assert.equal(host.room.voiceTable, false);
      player.send({ t: 'voice', on: true });
      await until(() => player.errors.length > 1, 'voice refused until the owner opens it');
      assert.match(player.lastError(), /table owner has not turned voice on/);
      host.send({ t: 'tableVoice', on: true });
      await until(() => host.room && host.room.voiceTable === true, 'owner turned it on');
      player.send({ t: 'voice', on: true });
      await until(() => player.inVoice().includes(player.id), 'player in voice');
      await until(() => player.iceReplies.length > 0, 'ICE sent to the player in voice');
    });

    await test('global OFF clears voice everywhere, and re-enabling keeps the owner\'s choice', async () => {
      siteSwitches.setOne('audio_voice', true);
      const host = await mk('Keep');
      const code = await openTable(host, 'keep');
      host.send({ t: 'tableVoice', on: true });
      await until(() => host.room && host.room.voiceTable === true, 'table on');
      const member = await mk('KeepPlayer');
      member.send({ t: 'join', code, spectate: false });
      await until(() => member.room && member.room.code === code, 'joined');
      member.send({ t: 'voice', on: true });
      await until(() => member.inVoice().includes(member.id), 'in voice');
      siteSwitches.setOne('audio_voice', false);
      await until(() => member.inVoice().length === 0 && host.inVoice().length === 0, 'voice cleared');
      assert.equal(host.room.voiceTable, true, 'the owner\'s choice is kept while the site is off');
      siteSwitches.setOne('audio_voice', true);
      await until(() => host.room && host.room.voiceTable === true && host.room.audioOn === true, 'back on');
      member.send({ t: 'voice', on: true });
      await until(() => member.inVoice().includes(member.id), 'rejoined after re-enabling');
    });

    await test('a guest can never join voice, never gets TURN logins, and cannot switch voice for a table', async () => {
      siteSwitches.setOne('audio_voice', true);
      // a guest who opens a table cannot turn its voice on
      const guestHost = client(srv.port, await guestToken(srv.port)); all.push(guestHost);
      await until(() => guestHost.id, 'guest welcome');
      await openTable(guestHost, 'guest table');
      guestHost.send({ t: 'tableVoice', on: true });
      await until(() => guestHost.errors.length > 0, 'guest tableVoice refused');
      assert.match(guestHost.lastError(), /signed-in account/);
      assert.equal(guestHost.room.voiceTable, false, 'the guest did not change the table');

      // a guest at a table whose owner has opened voice cannot join it
      const host = await mk('Signed');
      const code = await openTable(host, 'open table');
      host.send({ t: 'tableVoice', on: true });
      await until(() => host.room && host.room.voiceTable === true, 'table open');
      const guest = client(srv.port, await guestToken(srv.port)); all.push(guest);
      await until(() => guest.id, 'guest welcome');
      guest.send({ t: 'join', code, spectate: false });
      await until(() => guest.room && guest.room.code === code, 'guest joined');
      guest.send({ t: 'voice', on: true });
      await until(() => guest.errors.length > 0, 'guest voice refused');
      assert.match(guest.lastError(), /signed-in account/);
      assert.deepEqual(guest.inVoice(), []);
      guest.send({ t: 'ice' });
      await sleep(100);
      assert.equal(hasLogin(guest), false, 'a guest gets no TURN logins');
      assert.equal(JSON.stringify(guest.welcome).includes('metered-pass-abc'), false, 'the guest welcome carries no login');
      assert.deepEqual(host.inVoice(), [], 'the guest is not in anyone\'s voice');
    });

    await test('a spectator never joins voice and never gets TURN logins', async () => {
      siteSwitches.setOne('audio_voice', true);
      const host = await mk('SpecHost');
      const code = await openTable(host, 'spectated');
      host.send({ t: 'tableVoice', on: true });
      await until(() => host.room && host.room.voiceTable === true, 'table on');
      const spec = await mk('Watcher');
      spec.send({ t: 'join', code, spectate: true });
      await until(() => spec.room && spec.room.code === code, 'watching');
      spec.send({ t: 'voice', on: true });
      await until(() => spec.errors.length > 0, 'spectator refused');
      assert.match(spec.lastError(), /Take a seat/);
      spec.send({ t: 'ice' });
      await sleep(100);
      assert.equal(hasLogin(spec), false, 'a spectator gets no TURN logins');
    });

    console.log(`\n${passed} voice settings tests passed`);
  } finally {
    clearTimeout(guard);
    for (const c of all) try { c.ws.terminate(); } catch { /* closed */ }
    await srv.close();
    siteSwitches.reset();
  }
})().catch((e) => { console.error(e); process.exit(1); });
