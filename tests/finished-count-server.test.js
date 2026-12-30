'use strict';
// The admin console's "Popular games" on the real server (memory mode, a recording counter store): a game that is played to its end is
// counted as started once and finished once, a rematch counts again, and a game everybody leaves is started but never finished.
require('./helpers/env');
const { sessionSocket, registerAndVerify } = require('./helpers/auth');
const assert = require('node:assert/strict');
const WebSocket = require('ws');
const { start } = require('../server');

const guard = setTimeout(() => { console.error('FAIL finished count test timed out'); process.exit(1); }, 90000);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, label, ms = 30000) {
  const t0 = Date.now();
  for (;;) { const v = fn(); if (v) return v; if (Date.now() - t0 > ms) throw new Error('timeout waiting for ' + label); await sleep(10); }
}

(async () => {
  const totals = {};
  const analyticsStore = { addCounters: async (rows) => { for (const r of rows) { const k = `${r.metric} ${r.dim}`; totals[k] = (totals[k] || 0) + r.count; } }, addActive: async () => {}, forgetActor: async () => {} };
  const srv = await start({ port: 0, trustProxy: false, analyticsStore, analyticsFlushMs: 20, botDelay: [0, 2], autoAdvanceMs: 10, trickPauseMs: 0, forcedMs: 0, timeScale: 0.002, maxMsgsPerSec: Infinity, maxMessageBytes: 1 << 20 });
  const count = (metric) => totals[`${metric} penaltyrows`] || 0;
  try {
    const { token } = await registerAndVerify(srv.port, { email: 'ann@count.test.local', displayName: 'Ann', password: 'TestPass123!' });
    const ws = new WebSocket(`ws://127.0.0.1:${srv.port}/ws`, sessionSocket(token));
    const send = (m) => ws.send(JSON.stringify(m));
    let room = null, view = null, id = null, playing = true;
    ws.on('open', () => send({ t: 'hello' }));
    ws.on('message', (raw) => {
      const m = JSON.parse(raw);
      if (m.t === 'welcome') id = m.id;
      if (m.t === 'left') room = null;
      if (m.t !== 'state') return;
      room = m.room; view = m.view;
      if (!playing || !room || room.status !== 'playing' || !view) return;
      if (room.gate && !room.gate.ready.includes(id)) return send({ t: 'ready' });
      if (!view.myTurn) return;
      send({ t: 'act', action: view.phase === 'takeRow' ? { type: 'takeRow', row: 0 } : { type: 'pick', card: view.hand[0].n } });
    });
    await until(() => id, 'welcome');
    send({ t: 'create', gameId: 'penaltyrows' });
    await until(() => room, 'table');
    send({ t: 'setOptions', options: { target: 'short', pace: 'quick', scoring: 'standard' } });
    send({ t: 'addBot' }); send({ t: 'addBot' });
    await until(() => room.members.length === 3, 'bots');
    for (const n of [1, 2]) {
      if (n === 2) { send({ t: 'rematch' }); await sleep(60); }
      if (room.status === 'lobby') send({ t: 'start' });
      await until(() => room.status === 'finished' && count('game_finished') === n, `game ${n} is counted as finished`);
      assert.equal(count('game_started'), n);
      if (n === 1) { await sleep(150); assert.equal(count('game_finished'), 1, 'counted once, however often the end is sent'); }
    }
    console.log('  ok  a game played to its end is counted once, and a rematch again');
    playing = false;
    send({ t: 'rematch' }); await sleep(60); if (room.status === 'lobby') send({ t: 'start' });
    await until(() => count('game_started') === 3, 'the third game started');
    send({ t: 'leave' });
    await until(() => !room, 'left');
    await sleep(200);
    assert.equal(count('game_finished'), 2, 'a game its last person leaves is not a finished game');
    console.log('  ok  a game everybody leaves is started, not finished');
    ws.close();
  } finally { await srv.close(); clearTimeout(guard); }
  console.log('2 passed');
  process.exit(0);
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
