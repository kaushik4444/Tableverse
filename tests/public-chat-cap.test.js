'use strict';
// The active places of the public chat are full: a passive member (automatic join) still gets the history, the member list
// and new messages, is told the chat is full when it asks to be active, and cannot post. Runs on the real server with a cap of 2.
require('./helpers/env');
const { sessionSocket, registerAndVerify } = require('./helpers/auth');
const assert = require('node:assert/strict');
const WebSocket = require('ws');
const { start } = require('../server');

const guard = setTimeout(() => { console.error('FAIL public chat cap test timed out'); process.exit(1); }, 60000);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, label, ms = 6000) {
  const t0 = Date.now();
  for (;;) { const v = fn(); if (v) return v; if (Date.now() - t0 > ms) throw new Error('timeout waiting for ' + label); await sleep(15); }
}
function client(port, token) {
  const c = { id: null, plog: null, pchat: [], members: null, errors: [], ws: new WebSocket(`ws://127.0.0.1:${port}/ws`, sessionSocket(token)) };
  c.send = (m) => c.ws.send(JSON.stringify(m));
  c.ws.on('open', () => c.send({ t: 'hello' }));
  c.ws.on('message', (raw) => {
    const m = JSON.parse(raw);
    if (m.t === 'welcome') c.id = m.id;
    if (m.t === 'pchatlog') c.plog = m.messages;
    if (m.t === 'pchat') c.pchat.push(m.m);
    if (m.t === 'pmembers') c.members = m;
    if (m.t === 'error') c.errors.push(m.message);
  });
  return c;
}
(async () => {
  const srv = await start({ port: 0, publicChatMax: 2, trustProxy: false, env: { ...process.env, GUEST_PLAY_ENABLED: 'true' }, botDelay: [0, 3], autoAdvanceMs: 20, trickPauseMs: 0, forcedMs: 0, timeScale: 0.01, absentMs: 60000, maxMsgsPerSec: Infinity, matchLog: { log() {}, warn() {}, error() {} } });
  const clients = [];
  try {
    const mk = async (name) => {
      const u = await registerAndVerify(srv.port, { email: `${name.toLowerCase()}@test.local`, displayName: name, password: 'TestPass123!', memoryAccount: true });
      const c = client(srv.port, u.token);
      clients.push(c);
      await until(() => c.id, name + ' welcome');
      return c;
    };
    const ann = await mk('Ann'); const bea = await mk('Bea'); const cy = await mk('Cy');

    // the two active places are taken by Ann and Bea
    ann.send({ t: 'pjoin' }); await until(() => ann.plog, 'Ann history');
    bea.send({ t: 'pjoin' }); await until(() => bea.plog, 'Bea history');

    // Cy's welcome: a passive join, which the cap does not refuse
    cy.send({ t: 'pjoin', passive: true });
    await until(() => cy.plog, 'Cy passive history');
    await until(() => cy.members, 'Cy member list');

    // Cy opens the chat for real: refused, but with the history and member list still sent
    cy.plog = null; cy.members = null;
    cy.send({ t: 'pjoin' });
    await until(() => cy.errors.includes('The community chat is full right now.'), 'full message');
    await until(() => cy.plog, 'history after the full message');
    await until(() => cy.members, 'member list after the full message');

    // Cy is still a passive member: hears new messages, and cannot post
    ann.send({ t: 'pchat', text: 'hello from the full chat' });
    await until(() => cy.pchat.some((m) => m.text === 'hello from the full chat'), 'passive member gets the message');
    cy.send({ t: 'pchat', text: 'can I post' });
    await sleep(300);
    assert.equal(ann.pchat.some((m) => m.text === 'can I post'), false, 'a passive member cannot post');
    console.log('  ok  a full active cap: the passive member gets history, list and messages, and cannot post');
    console.log('\n1 passed');
  } finally {
    clearTimeout(guard);
    for (const c of clients) { try { c.ws.close(); } catch { /* closed already */ } }
    await srv.close();
    process.exit(process.exitCode || 0);
  }
})().catch((e) => { console.error(e); process.exit(1); });
