'use strict';
// A solo table's End game on the real server (in-memory mode, no database): the first request ends the game and keeps the
// player at the finished table; repeated requests change nothing; an ordinary leave from the finished table still leaves.
require('./helpers/env');
const { sessionSocket, registerAndVerify } = require('./helpers/auth');
const assert = require('node:assert/strict');
const WebSocket = require('ws');
const { start } = require('../server');

const guard = setTimeout(() => { console.error('FAIL solo end server test timed out'); process.exit(1); }, 90000);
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
  const c = { room: null, left: 0, ws: new WebSocket(`ws://127.0.0.1:${port}/ws`, sessionSocket(token)) };
  c.send = (m) => c.ws.send(JSON.stringify(m));
  c.ws.on('open', () => c.send({ t: 'hello' }));
  c.ws.on('message', (raw) => {
    const m = JSON.parse(raw);
    if (m.t === 'welcome') c.id = m.id;
    if (m.t === 'state') c.room = m.room;
    if (m.t === 'left') { c.room = null; c.left++; }
  });
  return c;
}

(async () => {
  const srv = await start({ port: 0, trustProxy: false, botDelay: [0, 3], autoAdvanceMs: 20, trickPauseMs: 0, forcedMs: 0, timeScale: 0.01, absentMs: 60000, maxMsgsPerSec: Infinity, maxSpectators: 2, matchLog: { log() {}, warn() {}, error() {} } });
  require('./helpers/openGuestFeatures')();
  const all = [];
  try {
    const u = await registerAndVerify(srv.port, { email: 'solo-end@test.local', displayName: 'Solo', password: 'TestPass123!' });
    const ann = client(srv.port, u.token); all.push(ann);
    await until(() => ann.id, 'welcome');

    ann.send({ t: 'create', gameId: 'memorymatch', visibility: 'public' });
    await until(() => ann.room && ann.room.members.some((m) => m.id === ann.id), 'table created');
    ann.send({ t: 'setSeats', seats: 1 });
    await until(() => ann.room && ann.room.seats === 1, 'one seat');
    ann.send({ t: 'start' });
    await until(() => ann.room && ann.room.status === 'playing', 'game started');

    await test('End game ends a solo game but keeps the player at the finished table', async () => {
      ann.send({ t: 'leave', endGame: true });
      await until(() => ann.room && ann.room.status === 'finished', 'finished table');
      assert.equal(ann.left, 0, 'no left message');
      assert.ok(ann.room.members.some((m) => m.id === ann.id), 'still seated');
    });

    await test('a repeated End game changes nothing: still finished, still seated, no left message', async () => {
      const before = ann.room.code;
      ann.send({ t: 'leave', endGame: true });
      ann.send({ t: 'leave', endGame: true });
      await sleep(300);
      assert.equal(ann.left, 0, 'no left message after repeats');
      assert.equal(ann.room && ann.room.code, before, 'still at the same table');
      assert.equal(ann.room.status, 'finished');
      assert.ok(ann.room.members.some((m) => m.id === ann.id), 'still seated');
    });

    await test('an ordinary leave from the finished table still leaves', async () => {
      ann.send({ t: 'leave' });
      await until(() => ann.left === 1, 'left message');
      assert.equal(ann.room, null);
    });
    console.log(`\nsolo end server: ${passed} passed`);
  } finally {
    clearTimeout(guard);
    for (const c of all) try { c.ws.terminate(); } catch { /* closed */ }
    await srv.close();
  }
})().catch((e) => { console.error(e); process.exit(1); });
