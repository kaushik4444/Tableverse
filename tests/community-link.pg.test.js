'use strict';
require('./helpers/env');
// The WhatsApp Community link on a REAL PostgreSQL (throw-away database from tests/helpers/testdb.js): migration 043 creates
// site_settings, the value persists, a real change is audited once, and writing the same value again writes nothing.
// Runs only with TEST_DATABASE_URL (the CI job passes --require).
const assert = require('node:assert/strict');
const testdb = require('./helpers/testdb');

let passed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n' + e.stack); process.exitCode = 1; }
}

(async () => {
  const t = await testdb.create(); // exits (SKIPPED) when PostgreSQL tests are not configured
  try {
    process.env.DATABASE_URL = t.url;
    const { migrate } = require('../db/migrate');
    const dbAdmin = require('../db/admin');
    const communityLinks = require('../lib/communityLinks');
    const x = await t.client();
    const q = async (sql, params) => (await x.query(sql, params)).rows;

    await test('migration 043 creates site_settings, and running the migrations again applies nothing', async () => {
      const first = await migrate();
      assert.ok(first.applied.some((f) => f.startsWith('043_')), 'applied 043');
      const cols = (await q("SELECT column_name FROM information_schema.columns WHERE table_name = 'site_settings' ORDER BY column_name")).map((r) => r.column_name);
      assert.deepEqual(cols, ['key', 'updated_at', 'updated_by', 'value']);
      const again = await migrate();
      assert.equal(again.applied.length, 0, 'nothing new the second time');
    });

    await test('with no row the link is empty (hidden)', async () => {
      assert.equal(await dbAdmin.getCommunityLink(), '');
    });

    const admin = (await q("INSERT INTO players (display_name, username, role) VALUES ('Admin', 'pgcomm', 'admin') RETURNING id"))[0].id;

    await test('a saved link persists and reads back', async () => {
      await dbAdmin.setCommunityLink({ actorId: admin, url: 'https://chat.whatsapp.com/AbCdEf1234567890XyZ' });
      assert.equal(await dbAdmin.getCommunityLink(), 'https://chat.whatsapp.com/AbCdEf1234567890XyZ');
      const row = (await q("SELECT value, updated_by FROM site_settings WHERE key = $1", [communityLinks.KEY]))[0];
      assert.equal(row.value, 'https://chat.whatsapp.com/AbCdEf1234567890XyZ');
      assert.equal(row.updated_by, admin);
    });

    await test('a real change is audited once; writing the same value again changes nothing and writes no audit row', async () => {
      const auditCount = async () => Number((await q("SELECT COUNT(*) AS n FROM admin_audit_log WHERE action = 'site.community_link'"))[0].n);
      const before = await auditCount();
      await dbAdmin.setCommunityLink({ actorId: admin, url: 'https://chat.whatsapp.com/AbCdEf1234567890XyZ' });
      assert.equal(await auditCount(), before, 'same value: no new audit row');
      await dbAdmin.setCommunityLink({ actorId: admin, url: 'https://wa.me/14155550123' });
      assert.equal(await auditCount(), before + 1, 'a change is audited');
      assert.equal(await dbAdmin.getCommunityLink(), 'https://wa.me/14155550123');
    });

    await test('clearing the link stores an empty value, which hides it', async () => {
      await dbAdmin.setCommunityLink({ actorId: admin, url: '' });
      assert.equal(await dbAdmin.getCommunityLink(), '');
    });
  } finally {
    await t.drop();
  }
  console.log(`\n${passed} community link database tests passed`);
})().catch((e) => { console.error(e); process.exit(1); });
