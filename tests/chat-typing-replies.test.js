'use strict';
// Table chat: "is typing" signals and replies, on the real server (in-memory mode). Typing is relayed to the table only,
// is rate-limited and is never stored; a reply quote is built by the server from this table's own chat.
require('./helpers/env');
const { sessionSocket, registerAndVerify } = require('./helpers/auth');
const assert = require('node:assert/strict');
const WebSocket = require('ws');
const { start } = require('../server');
const moderation = require('../lib/moderation');

const guard = setTimeout(() => { console.error('FAIL chat typing/replies test timed out'); process.exit(1); }, 60000);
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
  const c = { room: null, chat: [], typing: [], errors: [], ws: new WebSocket(`ws://127.0.0.1:${port}/ws`, sessionSocket(token)) };
  c.send = (m) => c.ws.send(JSON.stringify(m));
  c.ws.on('open', () => c.send({ t: 'hello' }));
  c.ws.on('message', (raw) => {
    const m = JSON.parse(raw);
    if (m.t === 'welcome') c.id = m.id;
    if (m.t === 'state') c.room = m.room;
    if (m.t === 'chat' && !m.m.sys) c.chat.push(m.m); // joins and other system lines are not part of what is tested
    if (m.t === 'typing') c.typing.push(m);
    if (m.t === 'error') c.errors.push(m.message);
  });
  return c;
}

// forViewer is pure, so the block rules for quotes are checked without a database
test('a quote of a blocked author is reduced to a placeholder; other messages are untouched', async () => {
  const m = { mid: 'm2', id: 'b', text: 'hi', reply: { mid: 'm1', id: 'a', name: 'Ann', text: 'secret words' } };
  const hidden = moderation.forViewer(m, new Set(['a']));
  assert.deepEqual(hidden.reply, { mid: 'm1', hidden: true });
  assert.equal(JSON.stringify(hidden).includes('secret'), false);
  assert.equal(moderation.forViewer(m, new Set(['z'])), m);
  assert.equal(moderation.forViewer({ mid: 'x', id: 'b', text: 'plain' }, new Set(['a'])).text, 'plain');
  const log = moderation.visibleChat([m], new Set(['a']));
  assert.equal(log[0].reply.hidden, true);
});

(async () => {
  const srv = await start({ port: 0, trustProxy: false, env: { ...process.env }, botDelay: [0, 3], autoAdvanceMs: 20, trickPauseMs: 0, forcedMs: 0, timeScale: 0.01, absentMs: 60000, maxMsgsPerSec: Infinity, matchLog: { log() {}, warn() {}, error() {} } });
  try {
    const mk = async (name) => {
      const u = await registerAndVerify(srv.port, { email: `${name.toLowerCase()}@test.local`, displayName: name, password: 'TestPass123!' });
      const c = client(srv.port, u.token);
      await until(() => c.id, name + ' welcome');
      return c;
    };
    const host = await mk('Hosty'); const ann = await mk('Ann'); const out = await mk('Outsider'); const other = await mk('Other');
    host.send({ t: 'create', gameId: 'wizard', visibility: 'public' });
    await until(() => host.room && host.room.members.some((m) => m.id === host.id), 'table');
    const code = host.room.code;
    ann.send({ t: 'join', code }); await until(() => ann.room && ann.room.code === code, 'ann joined');
    other.send({ t: 'create', gameId: 'wizard', visibility: 'public' });
    await until(() => other.room && other.room.code !== code, 'other table');

    await test('typing reaches the others at the table, with the name filled in by the server, and not the typist or another table', async () => {
      host.send({ t: 'typing', name: 'Forged' });
      await until(() => ann.typing.length === 1, 'ann saw typing');
      assert.deepEqual(ann.typing[0], { t: 'typing', id: host.id, name: 'Hosty' });
      await sleep(100);
      assert.equal(host.typing.length, 0, 'not echoed to the typist');
      assert.equal(other.typing.length, 0, 'another table sees nothing');
      assert.equal(out.typing.length, 0, 'someone at no table sees nothing');
    });

    await test('typing signals are rate-limited and nothing is added to the chat history', async () => {
      const before = ann.typing.length;
      for (let i = 0; i < 5; i++) host.send({ t: 'typing' });
      await sleep(200);
      assert.equal(ann.typing.length, before, 'repeats inside the window are dropped');
      assert.equal(ann.chat.length, 0);
    });

    await test('sending a chat message does not reset the typing limit: typing straight after chatting is still dropped', async () => {
      await sleep(1600); // clear the window left by the tests above
      const before = ann.typing.length;
      host.send({ t: 'typing' });
      await until(() => ann.typing.length === before + 1, 'typing seen');
      await sleep(600);
      host.send({ t: 'chat', text: 'hello' });
      await sleep(50);
      host.send({ t: 'typing' });
      await sleep(100);
      assert.equal(ann.typing.length, before + 1, 'the second typing notice is inside the 1,500 ms limit');
    });

    await test('typing from someone not at a table is ignored', async () => {
      out.send({ t: 'typing' });
      await sleep(120);
      assert.equal(host.typing.length + ann.typing.length, 1);
    });

    await test('a reply carries a quote built by the server from the table chat', async () => {
      host.send({ t: 'chat', text: 'Anyone for another round?' });
      await until(() => ann.chat.length === 1, 'first message');
      const orig = ann.chat[0];
      await sleep(550);
      ann.send({ t: 'chat', text: 'Yes please', replyTo: orig.mid });
      await until(() => host.chat.length === 2, 'reply arrives');
      const r = host.chat[1];
      assert.equal(r.text, 'Yes please');
      assert.deepEqual(r.reply, { mid: orig.mid, id: host.id, name: 'Hosty', text: 'Anyone for another round?' });
    });

    await test('a reply quote is cut to 80 characters (the chat text itself is 200 at most)', async () => {
      await sleep(550);
      host.send({ t: 'chat', text: 'x'.repeat(150) });
      await until(() => ann.chat.length === 3, 'long message');
      await sleep(550);
      ann.send({ t: 'chat', text: 'long one', replyTo: ann.chat[2].mid });
      await until(() => host.chat.length === 4, 'reply to long');
      assert.equal(host.chat[3].reply.text.length, 80);
    });

    await test('an unknown id, an id from another table, and a non-string id give a plain message with no quote', async () => {
      await sleep(550);
      other.send({ t: 'chat', text: 'elsewhere' });
      await until(() => other.chat.length === 1, 'other table message');
      const foreign = other.chat[0].mid;
      for (const bad of ['no-such-id', foreign, 42, { mid: 'x' }, 'y'.repeat(100)]) {
        const n = host.chat.length;
        await sleep(550);
        ann.send({ t: 'chat', text: 'plain ' + n, replyTo: bad });
        await until(() => host.chat.length === n + 1, 'message arrives');
        assert.equal(host.chat[n].reply, undefined, 'no quote for ' + JSON.stringify(bad));
      }
      assert.equal(JSON.stringify(host.chat).includes('elsewhere'), false, 'the other table\'s text never appears');
    });

    console.log(`\n${passed} passed`);
  } finally {
    clearTimeout(guard);
    await srv.close();
    process.exit(process.exitCode || 0);
  }
})().catch((e) => { console.error(e); process.exit(1); });
