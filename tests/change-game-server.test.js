'use strict';
// Changing the game in the lobby and tonight's score, on the real server (in-memory mode, no database): only the host, only in the
// lobby, everybody stays, seats and options fit the new game, and the score counts every game played at the table.
require('./helpers/env');
const { sessionSocket, registerAndVerify } = require('./helpers/auth');
const assert = require('node:assert/strict');
const WebSocket = require('ws');
const { start } = require('../server');
const games = require('../games');

const guard = setTimeout(() => { console.error('FAIL change game server test timed out'); process.exit(1); }, 90000);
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
  const srv = await start({ port: 0, trustProxy: false, botDelay: [0, 3], autoAdvanceMs: 20, trickPauseMs: 0, forcedMs: 0, timeScale: 0.01, absentMs: 60000, maxMsgsPerSec: Infinity, matchLog: { log() {}, warn() {}, error() {} } });
  require('./helpers/openGuestFeatures')();
  const all = [];
  try {
    const user = async (n) => { const u = await registerAndVerify(srv.port, { email: `${n}@change.test.local`, displayName: n, password: 'TestPass123!' }); const c = client(srv.port, u.token); all.push(c); await until(() => c.id, 'welcome'); return c; };
    const ann = await user('Ann'), bob = await user('Bob'), cat = await user('Cat');
    ann.send({ t: 'create', gameId: 'ludo', visibility: 'public' });
    await until(() => ann.room, 'table');
    const code = ann.room.code;
    for (const c of [bob, cat]) { c.send({ t: 'join', code }); await until(() => c.room, 'joined'); }

    await test('the host changes the game: same code, same people, the new game\'s seats and default options', async () => {
      ann.send({ t: 'addBot' });
      await until(() => ann.room.members.length === 4, 'a bot');
      ann.send({ t: 'changeGame', gameId: 'wizard' });
      await until(() => bob.room.gameId === 'wizard', 'the new game reaches everybody');
      assert.equal(bob.room.code, code);
      for (const c of [ann, bob, cat]) assert.ok(bob.room.members.some((m) => m.id === c.id), 'nobody left');
      assert.equal(bob.room.seats, Math.max(3, games.get('wizard').seats.default));
      assert.deepEqual(Object.keys(bob.room.options).sort(), games.get('wizard').options.map((o) => o.key).sort());
    });
    await test('nobody else can change it, and a game too small for the people here is refused', async () => {
      bob.send({ t: 'changeGame', gameId: 'ludo' });
      await until(() => bob.errors.some((e) => /host/i.test(e)), 'refused');
      ann.send({ t: 'changeGame', gameId: 'chess' });
      await until(() => ann.errors.some((e) => /seats at most 2.*3 of you/.test(e)), 'too small');
      ann.send({ t: 'changeGame', gameId: 'nope' });
      await until(() => ann.errors.some((e) => /unknown game/i.test(e)), 'unknown');
      assert.equal(ann.room.gameId, 'wizard');
    });
    await test('tonight\'s score counts each finished game at the table, over different games, and is not changeable during play', async () => {
      cat.send({ t: 'leave' });
      await until(() => ann.room.members.every((m) => m.id !== cat.id), 'two people');
      assert.equal(ann.room.score, null, 'no score before a game');
      for (const [k, id] of ['tictactoe', 'fourinarow'].entries()) {
        ann.send({ t: 'changeGame', gameId: id });
        await until(() => ann.room.gameId === id && ann.room.members.length === 2, id);
        ann.send({ t: 'start' });
        await until(() => ann.room.status === 'playing', 'started');
        ann.send({ t: 'changeGame', gameId: 'ludo' }); // a running game is never swapped
        await sleep(60);
        assert.equal(ann.room.gameId, id);
        // both play the first free square or column until the game is over
        await until(() => {
          for (const c of [ann, bob]) if (c.view && c.view.myTurn && c.room.status === 'playing') {
            const v = c.view, free = v.board.findIndex((x) => x === null || x === -1); c.view = null;
            c.send({ t: 'act', action: id === 'fourinarow' ? { type: 'drop', col: free % v.cols } : { type: 'place', cell: free } });
          }
          return ann.room.status === 'finished';
        }, 'finished', 30000);
        assert.equal(ann.room.score.games, k + 1);
        const won = Object.values(ann.room.score.wins).reduce((n, x) => n + x, 0);
        assert.ok(won <= k + 1 && won >= ann.room.outcome.winners.length);
        assert.deepEqual(Object.keys(ann.room.score.wins).sort(), ann.room.members.map((m) => m.id).sort());
        ann.send({ t: 'rematch' });
        await until(() => ann.room.status === 'lobby', 'lobby');
        assert.equal(ann.room.score.games, k + 1, 'the score stays for the next game');
      }
    });
  } finally {
    for (const c of all) c.ws.terminate();
    clearTimeout(guard);
    if (srv.close) await srv.close();
  }
  console.log(`change game server: ${passed} passed`);
  process.exit(process.exitCode || 0);
})().catch((e) => { console.error(e); process.exit(1); });
