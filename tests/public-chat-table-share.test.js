'use strict';
require('./helpers/env');
// (Blocks are not exercised here: they need the database. The block filter is the same one every public message uses.)
// Sharing a public table to the public chat: the host posts a card (built by the server from the room) that carries Join and
// Watch. Only the host of an open PUBLIC table, who is in the public chat, can share; one card per table per window; a
// A private table can never be shared.
const assert = require('node:assert/strict');
const { sessionSocket, registerAndVerify } = require('./helpers/auth');
const WebSocket = require('ws');
const { start } = require('../server');

const guard = setTimeout(() => { console.error('FAIL public table share test timed out'); process.exit(1); }, 90000);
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
  const c = { room: null, pchat: [], plog: null, errors: [], ws: new WebSocket(`ws://127.0.0.1:${port}/ws`, sessionSocket(token)) };
  c.send = (m) => c.ws.send(JSON.stringify(m));
  c.ws.on('open', () => c.send({ t: 'hello' }));
  c.ws.on('message', (raw) => {
    const m = JSON.parse(raw);
    if (m.t === 'welcome') { c.id = m.id; }
    if (m.t === 'state') c.room = m.room;
    if (m.t === 'pchat') c.pchat.push(m.m);
    if (m.t === 'pchatlog') c.plog = m.messages;
    if (m.t === 'error') c.errors.push(m.message);
  });
  return c;
}

(async () => {
  const srv = await start({ port: 0, trustProxy: false, env: { ...process.env }, botDelay: [0, 3], autoAdvanceMs: 20, trickPauseMs: 0, forcedMs: 0, timeScale: 0.01, absentMs: 60000, maxMsgsPerSec: Infinity });
  try {
    const mk = async (name) => {
      const u = await registerAndVerify(srv.port, { email: `${name.toLowerCase()}@share.test.local`, displayName: name, password: 'TestPass123!', memoryAccount: true });
      const c = client(srv.port, u.token);
      await until(() => c.id, name + ' welcome');
      return c;
    };
    const host = await mk('Hosty');
    const ann = await mk('Ann');
    const bea = await mk('Bea');
    const join = async (c) => { c.send({ t: 'pjoin' }); await until(() => c.plog, 'public log for ' + c.id); };

    await test('the host of a public table posts it to the public chat as a card; members see it', async () => {
      await join(ann);
      await join(host);
      host.send({ t: 'create', gameId: 'wizard', visibility: 'public' });
      await until(() => host.room, 'host table');
      host.send({ t: 'pshareTable' });
      const card = await until(() => ann.pchat.find((m) => m.card), 'card reaches ann');
      assert.equal(card.card.kind, 'table');
      assert.equal(card.card.code, host.room.code);
      assert.equal(card.card.gameId, 'wizard');
      assert.equal(card.card.gameName, 'Mystic Tricks');
      assert.equal(card.card.status, 'lobby');
      assert.equal(card.card.players, 1);
      assert.equal(card.name, 'Hosty');
      assert.equal(JSON.stringify(card).includes('token'), false, 'no credential in the card');
    });

    await test('a second share of the same table inside the window is refused, and nothing new is posted', async () => {
      const before = ann.pchat.filter((m) => m.card).length;
      host.send({ t: 'pshareTable' });
      await until(() => host.errors.length, 'refusal');
      assert.match(host.errors[host.errors.length - 1], /moment ago/);
      await sleep(150);
      assert.equal(ann.pchat.filter((m) => m.card).length, before);
    });

    await test('someone who is not the host cannot share the table', async () => {
      await join(bea);
      bea.send({ t: 'pshareTable' });
      await until(() => bea.errors.length, 'refusal for bea');
      assert.match(bea.errors[bea.errors.length - 1], /Only the host/);
    });

    await test('a private table cannot be shared', async () => {
      host.send({ t: 'leave' });
      await sleep(100);
      host.send({ t: 'create', gameId: 'wizard', visibility: 'private' });
      await until(() => host.room && host.room.visibility === 'private', 'private table');
      const errs = host.errors.length;
      host.send({ t: 'pshareTable' });
      await until(() => host.errors.length > errs, 'refusal for private table');
      assert.match(host.errors[host.errors.length - 1], /Only the host/);
    });

    await test('a host who is not in the public chat is told to open it first', async () => {
      const stranger = await mk('Stranger');
      stranger.send({ t: 'create', gameId: 'wizard', visibility: 'public' });
      await until(() => stranger.room, 'stranger table');
      stranger.send({ t: 'pshareTable' });
      await until(() => stranger.errors.length, 'refusal');
      assert.match(stranger.errors[stranger.errors.length - 1], /Open the community chat/);
    });

  } finally {
    clearTimeout(guard);
    await srv.close();
  }
  console.log(`\n${passed} public table share tests passed`);
  process.exit(process.exitCode || 0);
})().catch((e) => { console.error(e); process.exit(1); });
