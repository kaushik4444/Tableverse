'use strict';
// Reactions are never written to the database, and a stored reaction value from an older row is dropped on read.
// The database is replaced by a stub, so no PostgreSQL is needed.
const assert = require('node:assert/strict');
const db = require('../db/pool');
const pc = require('../db/publicChat');

const calls = [];
const realQuery = db.query;
const realHas = db.hasDatabase;
db.query = async (sql, params) => { calls.push({ sql, params }); return { rows: [] }; };
db.hasDatabase = () => true;

(async () => {
  try {
    const message = { mid: 'm1', id: 'p1', name: 'Ann', text: 'hi', reactions: new Map([['👍', new Set(['p2'])]]) };
    await pc.saveMessage(message, 100);
    const insert = calls.find((c) => /INSERT INTO public_chat_messages/.test(c.sql));
    assert.ok(insert, 'the message is written');
    const stored = JSON.parse(insert.params[2]);
    assert.equal(stored.text, 'hi');
    assert.equal('reactions' in stored, false, 'reactions are not written');

    // an older row whose reactions were written as {} (a Set after JSON) is read back without them
    db.query = async () => ({ rows: [{ data: { mid: 'm0', id: 'p1', name: 'Ann', text: 'old', reactions: {} } }] });
    const recent = await pc.loadRecent(100);
    assert.equal(recent.length, 1);
    assert.equal(recent[0].text, 'old');
    assert.equal('reactions' in recent[0], false, 'a stored reaction value is dropped on read');

    console.log('public chat reactions storage: all tests passed');
  } finally {
    db.query = realQuery;
    db.hasDatabase = realHas;
  }
})().catch((e) => { console.error(e); process.exit(1); });
