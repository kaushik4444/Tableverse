'use strict';
require('./helpers/env');
// The Instagram link on a REAL PostgreSQL (throw-away database from tests/helpers/testdb.js): the value persists in
// site_settings under its own key, a real change is audited once as site.instagram_link, and the same value writes nothing.
// Runs only with TEST_DATABASE_URL (the CI job passes --require). Same shape as community-link.pg.test.js.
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
    const instagramLinks = require('../lib/instagramLink');
    const x = await t.client();
    const q = async (sql, params) => (await x.query(sql, params)).rows;
    await migrate();

    await test('with no row the Instagram link is empty (hidden)', async () => {
      assert.equal(await dbAdmin.getInstagramLink(), '');
    });

    const admin = (await q("INSERT INTO players (display_name, username, role) VALUES ('Admin', 'pgig', 'admin') RETURNING id"))[0].id;

    await test('a saved Instagram link persists under its own key and reads back', async () => {
      await dbAdmin.setInstagramLink({ actorId: admin, url: 'https://www.instagram.com/tableverse/' });
      assert.equal(await dbAdmin.getInstagramLink(), 'https://www.instagram.com/tableverse/');
      const row = (await q('SELECT value, updated_by FROM site_settings WHERE key = $1', [instagramLinks.KEY]))[0];
      assert.equal(row.value, 'https://www.instagram.com/tableverse/');
      assert.equal(row.updated_by, admin);
    });

    await test('the WhatsApp row is not touched by saving the Instagram link', async () => {
      const rows = await q('SELECT key FROM site_settings ORDER BY key');
      assert.ok(!rows.some((r) => r.key === 'whatsapp_community_url'), 'no WhatsApp row was created');
    });

    await test('a real change is audited once as site.instagram_link; the same value writes no audit row', async () => {
      const auditCount = async () => Number((await q("SELECT COUNT(*) AS n FROM admin_audit_log WHERE action = 'site.instagram_link'"))[0].n);
      const before = await auditCount();
      await dbAdmin.setInstagramLink({ actorId: admin, url: 'https://www.instagram.com/tableverse/' });
      assert.equal(await auditCount(), before, 'same value: no new audit row');
      await dbAdmin.setInstagramLink({ actorId: admin, url: 'https://instagram.com/other' });
      assert.equal(await auditCount(), before + 1, 'a change is audited');
      assert.equal(await dbAdmin.getInstagramLink(), 'https://instagram.com/other');
    });

    await test('clearing the link stores an empty value, which hides it', async () => {
      await dbAdmin.setInstagramLink({ actorId: admin, url: '' });
      assert.equal(await dbAdmin.getInstagramLink(), '');
    });
  } finally {
    await t.drop();
  }
  console.log(`\n${passed} Instagram link database tests passed`);
})().catch((e) => { console.error(e); process.exit(1); });
