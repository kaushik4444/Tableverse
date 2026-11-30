'use strict';
require('./helpers/env');
// A failed read of a community link (WhatsApp or Instagram) must not stop the game switches from loading: the link stays
// hidden (fail closed) and every game still loads. Runs in memory mode with the admin reads stubbed to fail.
const assert = require('node:assert/strict');
const db = require('../db/pool');
const adminStore = require('../db/admin');
const { start } = require('../server');
const games = require('../games');
const WebSocket = require('ws');
const { registerAndVerify, sessionSocket } = require('./helpers/auth');

const quiet = () => ({ log() {}, warn() {}, error() {} });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const stubs = [
    [adminStore, 'listGameFlags', async () => []],
    [adminStore, 'listGuestFeatures', async () => []],
    [adminStore, 'listSiteSwitches', async () => []],
    [adminStore, 'getCommunityLink', async () => { throw new Error('link table down'); }],
    [adminStore, 'getInstagramLink', async () => { throw new Error('link table down'); }],
    [adminStore, 'bootstrapOwner', async () => ({ claimed: false })],
    [adminStore, 'purge', async () => {}],
  ];
  const restore = stubs.map(([store, key, fake]) => { const original = store[key]; store[key] = fake; return () => { store[key] = original; }; });
  const hasDatabase = db.hasDatabase;
  let server = null;
  let failed = 0;
  const logged = [];
  const capture = { log: (m) => logged.push(String(m)), warn: (m) => logged.push(String(m)), error: (m) => logged.push(String(m)) };
  try {
    db.hasDatabase = () => true;
    server = await start({
      port: 0, trustProxy: false, botDelay: [0, 3], autoAdvanceMs: 20, trickPauseMs: 0, forcedMs: 0, timeScale: 0.01,
      absentMs: 60000, maxMsgsPerSec: Infinity, matchLog: quiet(), log: capture, database: { prepare: async () => ({ mode: 'postgres' }) },
      matchSpoolDir: null, env: { ...process.env, ANALYTICS_ENABLED: '0' }, backgroundReadMs: 40, backgroundStaleMs: 80,
      backgroundActiveMs: 1000, idleSessionCheckMs: 600000, emailSender: { enabled: true },
    });
    db.hasDatabase = hasDatabase;
    await sleep(50);
    const res = await fetch(`http://127.0.0.1:${server.port}/api/games`);
    const body = await res.json();
    const run = async (name, fn) => {
      try { await fn(); console.log('  ok  ' + name); } catch (e) { failed++; console.error('FAIL  ' + name + '\n' + e.message); }
    };
    await run('a failed link read does not mark the game switches as not loaded (no retry storm)', async () => {
      assert.equal(logged.filter((m) => m.includes('switches not loaded')).length, 0, logged.filter((m) => m.includes('switches not loaded')).join(' | '));
    });
    await run('the games list still loads while both link reads fail', async () => {
      assert.equal(res.status, 200);
      assert.equal(body.games.length, games.list().length, 'every game is listed');
    });
    await run('a signed-in player still gets a welcome while both link reads fail', async () => {
      const u = await registerAndVerify(server.port, { email: 'linkread@test.local', displayName: 'Linky', password: 'TestPass123!', memoryAccount: true });
      const welcome = await new Promise((resolve, reject) => {
        const ws = new WebSocket(`ws://127.0.0.1:${server.port}/ws`, sessionSocket(u.token));
        const timer = setTimeout(() => { ws.close(); reject(new Error('no welcome within 4s: the connection is waiting on the switch read')); }, 4000);
        ws.on('open', () => ws.send(JSON.stringify({ t: 'hello' })));
        ws.on('message', (raw) => { const m = JSON.parse(raw); if (m.t === 'welcome') { clearTimeout(timer); ws.close(); resolve(m); } });
        ws.on('error', () => {});
      });
      assert.equal(welcome.t, 'welcome');
      assert.equal(welcome.communityLink, null);
    });
    await run('a failed link read leaves both links hidden', async () => {
      assert.equal(body.communityLink, null);
      assert.equal(body.instagramLink, null);
    });
  } finally {
    db.hasDatabase = hasDatabase;
    restore.forEach((r) => r());
    if (server && server.close) await server.close();
  }
  console.log(failed ? `${failed} link read checks failed` : 'link read isolation: 4 checks passed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
