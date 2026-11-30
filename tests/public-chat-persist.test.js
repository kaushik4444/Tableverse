'use strict';
// Public chat persistence without a database: the in-memory restore rules, and the SQL that db/publicChat.js sends
// (the pool is replaced with a recorder). The real queries run in the pg suite against PostgreSQL.
const assert = require('node:assert/strict');

const { createPublicChat, KEEP } = require('../lib/publicChat');

const calls = [];
const poolPath = require.resolve('../db/pool');
require.cache[poolPath] = {
  id: poolPath, filename: poolPath, loaded: true,
  exports: {
    query: async (sql, params) => { calls.push({ sql, params }); return { rows: [] }; },
    withTransaction: async (fn) => fn({ query: async (sql, params) => { calls.push({ sql, params }); return { rows: [] }; } }),
  },
};
const store = require('../db/publicChat');

const tests = [];
const test = (name, fn) => tests.push({ name, fn });

test('restore keeps only the newest messages and does not stamp them', () => {
  const chat = createPublicChat({ keep: 3 });
  chat.restore([1, 2, 3, 4, 5].map((i) => ({ mid: 'm' + i, text: 'x' + i, ts: 10 * i })));
  const h = chat.history();
  assert.deepEqual(h.map((m) => m.mid), ['m3', 'm4', 'm5']);
  assert.equal(h[0].ts, 30, 'the stored timestamp is kept');
});

test('restore ignores entries without a message id', () => {
  const chat = createPublicChat();
  chat.restore([null, { text: 'no id' }, { mid: 'ok', text: 'hi' }]);
  assert.deepEqual(chat.history().map((m) => m.mid), ['ok']);
});

test('a new message after restore is appended after the stored ones', () => {
  const chat = createPublicChat();
  chat.restore([{ mid: 'old', text: 'before' }]);
  chat.add({ mid: 'new', text: 'after' }, 99);
  assert.deepEqual(chat.history().map((m) => m.mid), ['old', 'new']);
});

test('saveMessage inserts once per message id and sends the message as JSON', async () => {
  calls.length = 0;
  await store.saveMessage({ mid: 'a', id: 'p1', text: 'hi' }, KEEP);
  assert.equal(calls.length, 1);
  assert.match(calls[0].sql, /INSERT INTO public_chat_messages/);
  assert.match(calls[0].sql, /ON CONFLICT \(mid\) DO NOTHING/);
  assert.deepEqual(calls[0].params.slice(0, 2), ['a', 'p1']);
  assert.equal(JSON.parse(calls[0].params[2]).text, 'hi');
});

test('a guest message with no account id is stored with a null player id', async () => {
  calls.length = 0;
  await store.saveMessage({ mid: 'g', text: 'guest' }, KEEP);
  assert.equal(calls[0].params[1], null);
});

test('the table is trimmed to the window once per PRUNE_EVERY inserts, not on every message', async () => {
  calls.length = 0;
  for (let i = 0; i < store.PRUNE_EVERY; i++) await store.saveMessage({ mid: 'x' + i, text: 't' }, KEEP);
  const trims = calls.filter((c) => /DELETE FROM public_chat_messages/.test(c.sql));
  assert.equal(trims.length, 1);
  assert.deepEqual(trims[0].params, [KEEP]);
});

test('loadRecent asks for the newest messages and returns them oldest first', async () => {
  calls.length = 0;
  const rows = [{ data: { mid: 'new' } }, { data: { mid: 'old' } }];
  const original = require.cache[poolPath].exports.query;
  require.cache[poolPath].exports.query = async (sql, params) => { calls.push({ sql, params }); return { rows }; };
  try {
    const list = await store.loadRecent(KEEP);
    assert.deepEqual(list.map((m) => m.mid), ['old', 'new']);
    assert.match(calls[0].sql, /ORDER BY seq DESC LIMIT \$1/);
    assert.deepEqual(calls[0].params, [KEEP]);
  } finally {
    require.cache[poolPath].exports.query = original;
  }
});

test('scrubStored trims first, then writes each remaining message and clears the deleted player id on it', async () => {
  calls.length = 0;
  await store.scrubStored('gone', [{ mid: 'a', name: '[deleted]' }, { mid: 'b', name: '[deleted]' }], KEEP);
  assert.match(calls[0].sql, /DELETE FROM public_chat_messages/);
  assert.deepEqual(calls[0].params, [KEEP]);
  const updates = calls.slice(1);
  assert.equal(updates.length, 2);
  assert.match(updates[0].sql, /player_id = CASE WHEN player_id = \$3 THEN NULL/);
  assert.deepEqual(updates[0].params.slice(0, 1), ['a']);
  assert.equal(updates[0].params[2], 'gone');
  assert.equal(JSON.parse(updates[0].params[1]).name, '[deleted]');
});

(async () => {
  let failed = 0;
  for (const t of tests) {
    try { await t.fn(); console.log('  ok  ' + t.name); }
    catch (e) { failed++; console.log('  FAIL ' + t.name + '\n       ' + (e && e.message)); }
  }
  console.log(failed ? `${failed} of ${tests.length} failed` : `${tests.length} public chat persistence tests passed`);
  process.exit(failed ? 1 : 0);
})();
