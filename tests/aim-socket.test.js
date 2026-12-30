'use strict';
// Bowling's live aim on the real server (memory mode): the others at the table see where the player at the line is aiming,
// with every number checked; somebody whose turn it is not cannot send one, and it never moves the game.
require('./helpers/env');
const assert = require('node:assert/strict');
const WebSocket = require('ws');
const { registerAndVerify, sessionSocket } = require('./helpers/auth');
const { start } = require('../server');

const guard = setTimeout(() => { console.error('FAIL aim socket test timed out'); process.exit(1); }, 60000);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, label, ms = 8000) {
  const t0 = Date.now();
  for (;;) { const v = fn(); if (v) return v; if (Date.now() - t0 > ms) throw new Error('timeout waiting for ' + label); await sleep(15); }
}
function connect(port, token) {
  const c = { aims: [], ws: new WebSocket(`ws://127.0.0.1:${port}/ws`, sessionSocket(token)) };
  c.send = (m) => c.ws.send(JSON.stringify(m));
  c.ws.on('open', () => c.send({ t: 'hello' }));
  c.ws.on('message', (raw) => {
    const m = JSON.parse(raw);
    if (m.t === 'welcome') c.id = m.id;
    if (m.t === 'state') { c.room = m.room; c.view = m.view; if (m.room.gate && !(m.room.gate.ready || []).includes(c.id)) c.send({ t: 'ready' }); }
    if (m.t === 'aim') c.aims.push(m);
  });
  return c;
}

(async () => {
  const srv = await start({ port: 0, trustProxy: false, maxMsgsPerSec: Infinity });
  require('./helpers/openGuestFeatures')();
  try {
    const mk = async (name) => (await registerAndVerify(srv.port, { email: `${name.toLowerCase()}@aim.test.local`, displayName: name, password: 'TestPass123!' })).token;
    const a = connect(srv.port, await mk('Ann')); const b = connect(srv.port, await mk('Ben'));
    await until(() => a.id && b.id, 'welcome');
    a.send({ t: 'create', gameId: 'bowling', visibility: 'public' });
    await until(() => a.room, 'table');
    b.send({ t: 'join', code: a.room.code });
    await until(() => b.room, 'ben joined');
    a.send({ t: 'start' });
    await until(() => a.view && b.view && a.view.phase === 'playing', 'game started');
    const [up, other] = a.view.myTurn ? [a, b] : [b, a];

    up.send({ t: 'aim', on: true, seq: 0, x: 0.4, angle: -9, power: 7, hook: 0.2, name: 'extra' });
    const m = await until(() => other.aims[0], 'the aim');
    assert.deepEqual(m, { t: 'aim', id: up.id, seq: 0, on: true, x: 0.4, angle: -1, power: 1, hook: 0.2 }, 'kept inside its limits, and nothing extra is passed on');
    await sleep(100);
    up.send({ t: 'aim', on: true, seq: 0, x: 'no', angle: 0, power: 0.5, hook: 0 }); // not a number
    other.send({ t: 'aim', on: true, seq: 0, x: 0, angle: 0, power: 0.5, hook: 0 });  // not their turn
    await sleep(100);
    for (let i = 0; i < 5; i++) up.send({ t: 'aim', on: true, seq: 0, x: 0, angle: 0, power: 0.5, hook: 0 }); // a burst: only the first is passed on
    await sleep(250);
    assert.equal(other.aims.length, 2, 'one valid aim and one of the burst');
    assert.equal(up.aims.length, 0, 'nobody else can aim, and nobody hears their own');
    assert.equal(up.view.seq, 0, 'aiming never rolls');
    a.ws.close(); b.ws.close();

    // Carrom sends the same message; a game that has no aim to show passes nothing on
    for (const [gameId, heard] of [['carrom', 1], ['pool', 1], ['cuppong', 1], ['darts', 1], ['archery', 1], ['chess', 0]]) {
      const c = connect(srv.port, await mk(`Cat${gameId}`)); const d = connect(srv.port, await mk(`Dan${gameId}`));
      await until(() => c.id && d.id, 'welcome'); c.send({ t: 'create', gameId, visibility: 'public' });
      await until(() => c.room, 'table'); d.send({ t: 'join', code: c.room.code }); await until(() => d.room, 'joined'); c.send({ t: 'start' });
      await until(() => c.view && d.view && c.view.phase === 'playing', 'started');
      const [mover, watcher] = c.view.myTurn ? [c, d] : [d, c];
      mover.send({ t: 'aim', on: true, seq: 0, x: 0.5, angle: 0.1, power: 0.6, hook: 0 }); await sleep(200);
      assert.equal(watcher.aims.length, heard, gameId); c.ws.close(); d.ws.close();
    }
    console.log('aim socket: all tests passed');
  } finally { clearTimeout(guard); await srv.close(); }
})().then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });
