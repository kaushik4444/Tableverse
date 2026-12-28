'use strict';
// The chess clock on the real server (memory mode): it takes the place of the table's turn limit once both have moved, a draw offer does not
// restart it, it stops while nobody is connected, and the server ends the game when it runs out.
require('./helpers/env');
const assert = require('node:assert/strict');
const WebSocket = require('ws');
const { registerAndVerify, sessionSocket } = require('./helpers/auth');
const engine = require('../games/chess/engine');
const create = engine.createGame;
engine.createGame = (...a) => { const g = create(...a); if (g.clock) g.clock.left = [2500, 2500]; return g; }; // minutes are too long for a test
const { start } = require('../server');

const guard = setTimeout(() => { console.error('FAIL chess clock server test timed out'); process.exit(1); }, 60000);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, label, ms = 8000) { const t0 = Date.now(); for (;;) { const v = fn(); if (v) return v; if (Date.now() - t0 > ms) throw new Error('timeout waiting for ' + label); await sleep(15); } }
function connect(port, token) {
  const c = { ws: new WebSocket(`ws://127.0.0.1:${port}/ws`, sessionSocket(token)) };
  c.send = (m) => c.ws.send(JSON.stringify(m)); c.act = (action) => c.send({ t: 'act', action });
  c.ws.on('open', () => c.send({ t: 'hello' }));
  c.ws.on('message', (raw) => {
    const m = JSON.parse(raw);
    if (m.t === 'welcome') c.id = m.id;
    if (m.t === 'state') { c.room = m.room; c.view = m.view; if (m.room.gate && !(m.room.gate.ready || []).includes(c.id)) c.send({ t: 'ready' }); }
  });
  return c;
}
const left = (c) => c.room.deadline - c.room.now;

(async () => {
  const srv = await start({ port: 0, trustProxy: false, maxMsgsPerSec: Infinity });
  require('./helpers/openGuestFeatures')();
  try {
    const mk = async (name) => (await registerAndVerify(srv.port, { email: `${name.toLowerCase()}@clock.test.local`, displayName: name, password: 'TestPass123!' })).token;
    const tokens = [await mk('Ann'), await mk('Ben')];
    const a = connect(srv.port, tokens[0]); let b = connect(srv.port, tokens[1]);
    await until(() => a.id && b.id, 'welcome');
    a.send({ t: 'create', gameId: 'chess', visibility: 'public' }); await until(() => a.room, 'table');
    a.send({ t: 'setOptions', options: { colour: 'host', clock: '5+0', timeLimit: '60' } }); await until(() => a.room.options.clock === '5+0', 'options');
    b.send({ t: 'join', code: a.room.code }); await until(() => b.room, 'joined'); a.send({ t: 'start' });
    await until(() => a.view && a.view.myTurn && !a.room.gate, 'started');
    assert.ok(a.view.clock, 'the table has a clock'); assert.ok(left(a) > 20000, 'the first move is under the table’s limit');
    a.act({ type: 'move', from: 12, to: 28 }); await until(() => b.view.myTurn, 'black to move');
    assert.equal(b.view.clock.running, false); b.act({ type: 'move', from: 52, to: 36 });
    await until(() => a.view.myTurn && a.view.log.length === 2, 'white to move');
    assert.equal(a.view.clock.running, true); assert.ok(left(a) <= 2500 && left(a) > 1500, `the clock is the limit now: ${left(a)}`);
    await sleep(700); b.act({ type: 'offerDraw' }); await until(() => a.view.offer === 1, 'the offer');
    assert.ok(left(a) < 1900, `the offer gave no time: ${left(a)}`);
    a.act({ type: 'move', from: 6, to: 21 }); await until(() => b.view.myTurn, 'black again');
    const kept = b.view.clock.left[0]; assert.ok(kept < 1900 && kept > 500);
    await until(() => a.view.phase === 'gameOver', 'the flag', 6000);
    assert.equal(a.view.reason, 'time'); assert.equal(a.view.winner, 0); assert.equal(a.view.clock.left[1], 0); assert.equal(a.view.log.length, 3, 'nobody moved for the player');

    // both leave: the clock stands still until somebody is back
    a.send({ t: 'rematch' }); await sleep(300); a.send({ t: 'start' });
    await until(() => a.view && b.view && a.view.phase === 'playing' && a.view.log.length === 0 && !a.room.gate, 'a second game');
    const seats = () => (a.view.myTurn ? a : b);
    seats().act({ type: 'move', from: 12, to: 28 }); await until(() => a.view.log.length === 1 && b.view.log.length === 1, 'one move');
    seats().act({ type: 'move', from: 52, to: 36 }); await until(() => a.view.log.length === 2, 'two moves');
    const mover = a.view.turn; a.ws.close(); b.ws.close(); await sleep(3500);
    const c = connect(srv.port, tokens[1]); await until(() => c.view, 'back');
    assert.equal(c.view.phase, 'playing', 'nobody lost on time while nobody was there'); await until(() => c.view.clock.running, 'running again');
    assert.ok(c.view.clock.left[mover] > 1000, `time kept: ${c.view.clock.left[mover]}`); c.ws.close();
    console.log('chess clock server: all tests passed');
  } finally { clearTimeout(guard); await srv.close(); }
})().then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });
