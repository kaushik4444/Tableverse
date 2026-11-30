'use strict';
require('./helpers/env');
// The shared table card and blocks on a REAL PostgreSQL (throw-away database from tests/helpers/testdb.js): someone who has
// blocked the host never receives the host's card, and a member who has not blocked the host does. Runs only with
// TEST_DATABASE_URL (the CI job passes --require).
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const WebSocket = require('ws');
const { registerAndVerify } = require('./helpers/auth');
const testdb = require('./helpers/testdb');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, label, ms = 8000) {
  const t0 = Date.now();
  for (;;) { const v = fn(); if (v) return v; if (Date.now() - t0 > ms) throw new Error('timeout waiting for ' + label); await sleep(25); }
}
const quiet = () => ({ log() {}, warn() {}, error() {} });
const PW = 'TestPass123!';

/** A signed-in socket, as a browser has it (session cookie). */
function socket(port, cookie) {
  const c = { id: null, room: null, pchat: [], plog: null, errors: [], ws: new WebSocket(`ws://127.0.0.1:${port}/ws`, { headers: { cookie } }) };
  c.ws.on('open', () => c.ws.send(JSON.stringify({ t: 'hello' })));
  c.ws.on('message', (raw) => {
    const m = JSON.parse(raw);
    if (m.t === 'welcome') c.id = m.id;
    if (m.t === 'state') c.room = m.room;
    if (m.t === 'pchat') c.pchat.push(m.m);
    if (m.t === 'pchatlog') c.plog = m.messages;
    if (m.t === 'error') c.errors.push(m.message);
  });
  c.ws.on('error', () => {});
  c.send = (m) => c.ws.send(JSON.stringify(m));
  return c;
}

(async () => {
  const t = await testdb.create(); // exits (SKIPPED) when PostgreSQL tests are not configured
  let srv = null;
  const sockets = [];
  let failed = 0;
  try {
    process.env.DATABASE_URL = t.url;
    await require('../db/migrate').migrate();
    const { start } = require('../server');
    const x = await t.client();
    const q = async (sql, params) => (await x.query(sql, params)).rows;
    srv = await start({ port: 0, trustProxy: false, botDelay: [0, 3], autoAdvanceMs: 20, trickPauseMs: 0, forcedMs: 0, timeScale: 0.01, absentMs: 60000, maxMsgsPerSec: Infinity, matchLog: quiet() });

    const mk = async (name) => {
      const email = `${name.toLowerCase()}.share.pg@test.local`;
      const u = await registerAndVerify(srv.port, { email, username: `${name.toLowerCase()}share${crypto.randomInt(1e6)}`, displayName: name, password: PW });
      const me = (await u.browser.get('/api/auth/session')).json.player;
      const c = socket(srv.port, u.browser.cookieHeader);
      sockets.push(c);
      await until(() => c.id, name + ' welcome');
      return { c, id: me.id };
    };
    const host = await mk('Hosty');
    const ann = await mk('Annie');
    const bea = await mk('Beatrix');
    const join = async (p) => { p.c.send({ t: 'pjoin' }); await until(() => p.c.plog, 'public log'); };

    const run = async (name, fn) => {
      try { await fn(); console.log('  ok  ' + name); } catch (e) { failed++; console.error('FAIL  ' + name + '\n' + e.stack); }
    };

    await run('a block saved in the database keeps the host\'s card away from the blocker only', async () => {
      bea.c.send({ t: 'block', id: host.id });
      await until(async () => (await q('SELECT 1 FROM player_blocks WHERE blocker_id = $1 AND blocked_id = $2', [bea.id, host.id])).length || bea.c.errors.length, 'block saved');
      assert.deepEqual(bea.c.errors, [], 'the block was accepted');
      await join(ann);
      await join(bea);
      await join(host);
      host.c.send({ t: 'create', gameId: 'wizard', visibility: 'public' });
      await until(() => host.c.room, 'host table');
      host.c.send({ t: 'pshareTable' });
      const card = await until(() => ann.c.pchat.find((m) => m.card), 'card reaches Annie');
      assert.equal(card.card.code, host.c.room.code);
      await sleep(300);
      assert.equal(bea.c.pchat.filter((m) => m.card).length, 0, 'Beatrix, who blocked the host, never receives the card');
    });

  } finally {
    for (const s of sockets) { try { s.ws.close(); } catch { /* closing */ } }
    if (srv && srv.close) await srv.close();
    await t.drop();
  }
  console.log(failed ? `${failed} table share database checks failed` : 'table share database tests passed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
