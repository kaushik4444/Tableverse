'use strict';
// Who may turn voice on, on the real server (in-memory, no database): the site switch is OFF by default, only the table
// owner opens voice at a table, and switching the site off takes everybody out of voice at once.
require('./helpers/env');
const { sessionSocket, registerAndVerify } = require('./helpers/auth');
const assert = require('node:assert/strict');
const WebSocket = require('ws');
const { start } = require('../server');
const siteSwitches = require('../lib/siteSwitches');

const guard = setTimeout(() => { console.error('FAIL voice gates test timed out'); process.exit(1); }, 60000);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, label, ms = 6000) {
  const t0 = Date.now();
  for (;;) { const v = fn(); if (v) return v; if (Date.now() - t0 > ms) throw new Error('timeout waiting for ' + label); await sleep(15); }
}
let passed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n' + e.stack); process.exitCode = 1; }
}
function client(port, token) {
  const c = { room: null, errors: [], voice: [], welcome: null, ws: new WebSocket(`ws://127.0.0.1:${port}/ws`, sessionSocket(token)) };
  c.send = (m) => c.ws.send(JSON.stringify(m));
  c.ws.on('open', () => c.send({ t: 'hello' }));
  c.ws.on('message', (raw) => {
    const m = JSON.parse(raw);
    if (m.t === 'welcome') { c.id = m.id; c.welcome = m; }
    if (m.t === 'state') c.room = m.room;
    if (m.t === 'error') c.errors.push(m.message);
    if (m.t === 'voice') c.voice = m.ids;
    if (m.t === 'left') c.room = null;
  });
  c.inVoice = () => c.voice.map((v) => v.id);
  return c;
}

(async () => {
  siteSwitches.reset(); // OFF: nothing has switched audio on
  const srv = await start({ port: 0, trustProxy: false, env: { ...process.env, VOICE_ENABLED: 'true' }, botDelay: [0, 3], autoAdvanceMs: 20, trickPauseMs: 0, forcedMs: 0, timeScale: 0.01, absentMs: 60000, maxMsgsPerSec: Infinity, matchLog: { log() {}, warn() {}, error() {} } });
  const all = [];
  const mk = async (name) => {
    const u = await registerAndVerify(srv.port, { memoryAccount: true, email: `gates-${name.toLowerCase()}@test.local`, displayName: name, password: 'TestPass123!' });
    const c = client(srv.port, u.token); all.push(c);
    await until(() => c.id, name + ' welcome');
    return c;
  };
  try {
    const host = await mk('Hosty'); const ann = await mk('Ann');
    host.send({ t: 'create', gameId: 'wizard', visibility: 'public' });
    await until(() => host.room && host.room.members.some((m) => m.id === host.id), 'table created');
    const code = host.room.code;
    ann.send({ t: 'join', code, spectate: false });
    await until(() => ann.room && ann.room.code === code, 'ann joined');

    await test('audio / voice is OFF by default: the welcome says so and no voice can be joined', async () => {
      assert.equal(host.welcome.voiceEnabled, false);
      host.send({ t: 'voice', on: true });
      await until(() => host.errors.length > 0, 'refusal');
      assert.match(host.errors[host.errors.length - 1], /not available on this site/);
      assert.deepEqual(host.inVoice(), []);
    });

    await test('the owner cannot open voice at a table while the site is OFF', async () => {
      const before = host.errors.length; // wait for THIS refusal, not the one from the test above
      host.send({ t: 'tableVoice', on: true });
      await until(() => host.errors.length > before && /not available on this site/.test(host.errors[host.errors.length - 1]), 'refused tableVoice');
      assert.equal(host.room.voiceTable, false);
    });

    siteSwitches.setOne('audio_voice', true);

    await test('with the site ON, a player cannot join voice until the table owner opens it', async () => {
      ann.send({ t: 'voice', on: true });
      await until(() => ann.errors.some((e) => /table owner has not turned voice on/.test(e)), 'refused until table on');
      assert.deepEqual(ann.inVoice(), []);
    });

    await test('only the table owner can open voice at the table', async () => {
      ann.send({ t: 'tableVoice', on: true });
      await until(() => ann.errors.some((e) => /Only the table owner/.test(e)), 'refused for a non-owner');
      assert.equal(host.room.voiceTable, false);
    });

    await test('the owner opens voice at the table; a player who joins gets in', async () => {
      host.send({ t: 'tableVoice', on: true });
      await until(() => host.room && host.room.voiceTable === true, 'table voice on');
      ann.send({ t: 'voice', on: true });
      await until(() => ann.inVoice().includes(ann.id), 'ann in voice');
    });

    await test('switching the site OFF takes everybody out of voice at once', async () => {
      siteSwitches.setOne('audio_voice', false);
      await until(() => ann.inVoice().length === 0 && host.inVoice().length === 0, 'voice cleared');
    });

    console.log(`\n${passed} voice gate tests passed`);
  } finally {
    clearTimeout(guard);
    for (const c of all) try { c.ws.terminate(); } catch { /* closed */ }
    await srv.close();
    siteSwitches.reset();
  }
})().catch((e) => { console.error(e); process.exit(1); });
