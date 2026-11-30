'use strict';
require('./helpers/env');
// Public chat persistence on a REAL PostgreSQL (throw-away database from tests/helpers/testdb.js). Runs only with TEST_DATABASE_URL.
const assert = require('node:assert/strict');
const testdb = require('./helpers/testdb');

const KEEP = 5;

(async () => {
  const t = await testdb.create();
  if (!t) return;
  let failed = 0;
  try {
    process.env.DATABASE_URL = t.url;
    await require('../db/migrate').migrate();
    const store = require('../db/publicChat');
    const db = require('../db/pool');
    const msg = (i, id = 'p1') => ({ mid: 'm' + i, id, name: 'Ann', avatar: '🙂', text: 'hello ' + i, ts: i });
    const run = async (name, fn) => {
      try { await fn(); console.log('  ok  ' + name); } catch (e) { failed++; console.log('  FAIL ' + name + '\n       ' + e.message); }
    };

    await run('saved messages come back oldest first, and a repeated id is stored once', async () => {
      for (let i = 1; i <= 3; i++) await store.saveMessage(msg(i), KEEP);
      await store.saveMessage(msg(3), KEEP); // duplicate
      const list = await store.loadRecent(KEEP);
      assert.deepEqual(list.map((m) => m.mid), ['m1', 'm2', 'm3']);
    });

    await run('trim keeps only the newest KEEP messages', async () => {
      for (let i = 4; i <= 12; i++) await store.saveMessage(msg(i), 1000); // a large window: nothing is trimmed on the way
      await store.trim(KEEP);
      const n = (await db.query('SELECT COUNT(*)::int AS n FROM public_chat_messages')).rows[0].n;
      assert.equal(n, KEEP);
      const list = await store.loadRecent(KEEP);
      assert.deepEqual(list.map((m) => m.mid), ['m8', 'm9', 'm10', 'm11', 'm12']);
    });

    await run('scrubStored anonymises remaining rows and drops rows outside the window', async () => {
      const before = await store.loadRecent(KEEP);
      const scrubbed = before.map((m) => ({ ...m, name: '[deleted]', text: 'hello' }));
      await store.scrubStored('p1', scrubbed, KEEP);
      const rows = (await db.query('SELECT mid, player_id, data FROM public_chat_messages ORDER BY seq')).rows;
      assert.equal(rows.length, KEEP);
      for (const r of rows) {
        assert.equal(r.player_id, null);
        assert.equal(r.data.name, '[deleted]');
        assert.ok(!JSON.stringify(r.data).includes('Ann'));
      }
    });

    await run('a guest message stored with no account id is kept', async () => {
      await store.saveMessage({ mid: 'guest1', text: 'hi from a guest' }, KEEP);
      const list = await store.loadRecent(KEEP);
      assert.equal(list[list.length - 1].mid, 'guest1');
    });

  } finally {
    await t.drop();
  }
  console.log(failed ? `${failed} public chat persistence checks failed` : 'public chat persistence (pg) passed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
