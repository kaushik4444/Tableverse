'use strict';
// A single player's game can be paused on the real server (in-memory mode): no moves while paused, the table's time stops,
// and a resume carries on. A table with two people cannot be paused.
require('./helpers/env');
const { sessionSocket } = require('./helpers/auth');
const assert = require('node:assert/strict');
const WebSocket = require('ws');
const { registerAndVerify } = require('./helpers/auth');
const { start } = require('../server');

const guard = setTimeout(() => { console.error('FAIL pause test timed out'); process.exit(1); }, 90000);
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
  const c = { room: null, errors: [], ws: new WebSocket(`ws://127.0.0.1:${port}/ws`, sessionSocket(token)) };
  c.send = (m) => c.ws.send(JSON.stringify(m));
  c.ws.on('open', () => c.send({ t: 'hello' }));
  c.ws.on('message', (raw) => {
    const m = JSON.parse(raw);
    if (m.t === 'welcome') c.id = m.id;
    if (m.t === 'state') { c.room = m.room; c.view = m.view; }
    if (m.t === 'error') c.errors.push(m.message);
  });
  return c;
}

(async () => {
  const srv = await start({ port: 0, trustProxy: false, botDelay: [200, 300], autoAdvanceMs: 20, trickPauseMs: 0, forcedMs: 0, timeScale: 1, absentMs: 60000, maxMsgsPerSec: Infinity, maxSpectators: 2, matchLog: { log() {} } });
  require('./helpers/openGuestFeatures')();
  const all = [];
  const mk = async (name) => {
    const u = await registerAndVerify(srv.port, { email: `${name.toLowerCase()}@pause.test.local`, displayName: name, password: 'TestPass123!' });
    const c = client(srv.port, u.token); all.push(c);
    await until(() => c.id, name + ' welcome');
    return c;
  };
  try {
    const host = await mk('Solo');
    host.send({ t: 'create', gameId: 'wizard', visibility: 'public' });
    await until(() => host.room && host.room.members.some((m) => m.id === host.id), 'table created');
    const code = host.room.code;
    host.send({ t: 'start' });
    await until(() => host.room && host.room.status === 'playing', 'game started');

    await test('a single player pauses the game: no moves and no clock while paused, and a resume carries on', async () => {
      host.send({ t: 'pauseGame' });
      await until(() => host.room && host.room.paused === true, 'paused');
      assert.equal(host.room.deadline, null, 'no turn clock while paused');
      const frozen = JSON.stringify(host.view);
      await sleep(1200); // the bots move every 200-300 ms when the game runs
      assert.equal(JSON.stringify(host.view), frozen, 'the game did not move while paused');
      host.send({ t: 'act', action: { type: 'noSuchMove' } });
      await until(() => host.errors.some((e) => /paused/i.test(e)), 'paused error on a move');
      host.send({ t: 'resumeGame' });
      await until(() => host.room && host.room.paused === false, 'resumed');
      // moves are accepted again: an invalid move now fails for its own reason, not because of the pause
      const seen = host.errors.length;
      host.send({ t: 'act', action: { type: 'noSuchMove' } });
      await until(() => host.errors.length > seen, 'an answer to the move');
      assert.equal(/paused/i.test(host.errors[host.errors.length - 1]), false, 'the pause no longer blocks moves');
    });

    await test('a pause stops a clock-based game too: the falling block does not make up the pause on resume', async () => {
      const fb = await mk('Blocks');
      fb.send({ t: 'create', gameId: 'fallingblocks', visibility: 'public' });
      await until(() => fb.room && fb.room.members.some((m) => m.id === fb.id), 'blocks table created');
      fb.send({ t: 'start' });
      await until(() => fb.view && fb.view.myTurn && fb.view.players[0].piece, 'a block is waiting', 15000);
      fb.send({ t: 'ready' });
      await until(() => !fb.room.gate || (fb.room.gate.ready || []).includes(fb.id), 'ready');
      fb.send({ t: 'act', action: { type: 'left', piece: fb.view.players[0].pieces } }); // the first block waits for a move before it falls
      await until(() => fb.view.players[0].piece && fb.view.players[0].piece.y >= 1, 'the block is falling', 5000);
      fb.send({ t: 'pauseGame' });
      await until(() => fb.room.paused === true, 'blocks paused');
      await sleep(150);
      const before = fb.view.players[0];
      await sleep(4000); // several fall steps' worth of time
      fb.send({ t: 'resumeGame' });
      await until(() => fb.room.paused === false, 'blocks resumed');
      await sleep(300);
      const after = fb.view.players[0];
      assert.equal(after.pieces, before.pieces, 'the block did not lock on resume');
      assert.ok(after.piece.y - before.piece.y <= 1, `the block fell ${after.piece.y - before.piece.y} rows at once`);
      fb.ws.close();
    });

    await test('a table with two people cannot be paused', async () => {
      const h2 = await mk('Host2'); const g2 = await mk('Guest2');
      h2.send({ t: 'create', gameId: 'wizard', visibility: 'public' });
      await until(() => h2.room && h2.room.members.some((m) => m.id === h2.id), 'second table created');
      g2.send({ t: 'join', code: h2.room.code });
      await until(() => h2.room && h2.room.members.some((m) => m.id === g2.id), 'guest seated');
      h2.send({ t: 'start' });
      await until(() => h2.room && h2.room.status === 'playing', 'second game started');
      h2.send({ t: 'pauseGame' });
      await sleep(200);
      assert.equal(h2.room.paused, false, 'two people at the table: no pause');
    });
  } finally {
    clearTimeout(guard);
    for (const c of all) c.ws.close();
    srv.close ? srv.close() : null;
  }
  console.log(`\n${passed} passed`);
  process.exit(process.exitCode || 0);
})().catch((e) => { console.error(e); process.exit(1); });
