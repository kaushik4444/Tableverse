'use strict';
// Leaving after your own game is over, on the real server (in-memory mode, no database): the first person home in Ludo leaves without a
// loss and keeps the win, the others play on, and a game that only waited for somebody who left ends at once.
require('./helpers/env');
const { sessionSocket, registerAndVerify } = require('./helpers/auth');
const assert = require('node:assert/strict');
const WebSocket = require('ws');
const { start } = require('../server');
const engine = require('../games/ludo/engine');

const guard = setTimeout(() => { console.error('FAIL leave when done test timed out'); process.exit(1); }, 90000);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, label, ms = 8000) {
  const t0 = Date.now();
  for (;;) { const v = fn(); if (v) return v; if (Date.now() - t0 > ms) throw new Error('timeout waiting for ' + label); await sleep(15); }
}
let passed = 0;
async function test(name, fn) { try { await fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n' + e.stack); process.exitCode = 1; } }
function client(port, token) {
  const c = { room: null, view: null, errors: [], ws: new WebSocket(`ws://127.0.0.1:${port}/ws`, sessionSocket(token)) };
  c.send = (m) => c.ws.send(JSON.stringify(m));
  c.ws.on('open', () => c.send({ t: 'hello' }));
  c.ws.on('message', (raw) => {
    const m = JSON.parse(raw);
    if (m.t === 'welcome') c.id = m.id;
    if (m.t === 'state') { c.room = m.room; c.view = m.view; if (m.room.gate && !(m.room.gate.ready || []).includes(c.id)) c.send({ t: 'ready' }); }
    if (m.t === 'error') c.errors.push(m.message || m.text || '');
  });
  return c;
}

(async () => {
  // every token stands just before home and the die always shows a one, so a short game reaches the case
  const make = engine.createGame;
  engine.createGame = (...a) => { const g = make(...a), f = g.geo.finished; g.rng = () => 0; g.tokens = [[f, f, f, f - 1], [f, f, f, f - 9], [f, f, f, f - 40], [f, f, f, 0]]; return g; };
  const srv = await start({ port: 0, trustProxy: false, botDelay: [0, 3], autoAdvanceMs: 20, trickPauseMs: 0, forcedMs: 0, timeScale: 0.01, absentMs: 60000, maxMsgsPerSec: Infinity, matchLog: { log() {}, warn() {}, error() {} } });
  require('./helpers/openGuestFeatures')();
  const all = [];
  try {
    const user = async (n) => { const u = await registerAndVerify(srv.port, { email: `${n}@done.test.local`, displayName: n, password: 'TestPass123!' }); const c = client(srv.port, u.token); all.push(c); await until(() => c.id, 'welcome'); return c; };
    const ann = await user('Ann'), bob = await user('Bob'), cat = await user('Cat');
    // the moves are made for each person as soon as they are asked for
    const mover = setInterval(() => all.forEach((c) => { const v = c.view; if (!c.play || !v || v.game !== 'ludo') return; if (v.phase === 'ready' && !v.players[v.me].ready) c.send({ t: 'act', action: { type: 'ready' } }); else if (v.canRoll) c.send({ t: 'act', action: { type: 'roll' } }); else if (v.canMove && v.legalTokens.length) c.send({ t: 'act', action: { type: 'move', token: v.legalTokens[0] } }); }), 25);
    mover.unref();
    ann.send({ t: 'create', gameId: 'ludo', visibility: 'public' });
    await until(() => ann.room, 'table');
    ann.send({ t: 'setSeats', seats: 4 });
    for (const c of [bob, cat]) { c.send({ t: 'join', code: ann.room.code }); await until(() => c.room, 'joined'); }
    await until(() => ann.room.seats === 4 && ann.room.members.length === 3, 'four seats, the last one for a bot');

    await test('home first: the table knows Ann is done, and her leaving is no loss and no abandoned game', async () => {
      for (const c of all) c.play = true;
      ann.send({ t: 'start' });
      await until(() => bob.room.leaveInfo && bob.room.leaveInfo.done.includes(ann.id), 'Ann is home', 9000);
      bob.play = false;
      ann.play = false; ann.send({ t: 'leave' });
      await until(() => bob.room.members.find((m) => m.id === ann.id).bot, 'a bot has her seat');
      assert.deepEqual([bob.room.leaveInfo.pending, bob.room.leaveInfo.abandoned, bob.room.leaveInfo.counts], [[], false, {}]);
      assert.equal(bob.room.status, 'playing', 'the others play on');
    });
    await test('Bob gets home; then Cat, the only person still playing, leaves: the game ends at once and Ann has won', async () => {
      bob.play = true;
      await until(() => bob.room.leaveInfo.done.includes(bob.id) || bob.room.status === 'finished', 'Bob is home', 9000);
      assert.equal(bob.room.status, 'playing', 'Cat is still playing');
      cat.play = false; cat.send({ t: 'leave' });
      await until(() => bob.room.status === 'finished', 'the game is over');
      assert.equal(bob.view.phase, 'gameOver');
      assert.equal(bob.view.players[bob.view.winner].id, ann.id);
    });
  } catch (e) { console.error('FAIL  ' + e.stack); process.exitCode = 1; }
  finally { engine.createGame = make; for (const c of all) c.ws.close(); await srv.close(); clearTimeout(guard); }
  console.log(`\n${passed} passed`);
  process.exit(process.exitCode || 0);
})();
