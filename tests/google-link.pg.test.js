'use strict';
require('./helpers/env');
// Linking a Google identity to an EXISTING account (account tab, browser flow) on a real PostgreSQL, against
// the linkGoogle rules in db/authGoogle.js. Runs only with TEST_DATABASE_URL (the same opt-in as the other pg tests).
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { registerAndVerify } = require('./helpers/auth');
const testdb = require('./helpers/testdb');

let passed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n' + e.stack); process.exitCode = 1; }
}
const rnd = () => crypto.randomBytes(4).toString('hex');

(async () => {
  const t = await testdb.create(); // SKIPPED without TEST_DATABASE_URL
  process.env.MATCH_SPOOL_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'tv-googlelink-'));
  try {
    process.env.DATABASE_URL = t.url;
    process.env.GOOGLE_CLIENT_ID = 'test-client.apps.googleusercontent.com';
    const { start } = require('../server');
    const { linkGoogle } = require('../db/authGoogle');
    const x = await t.client();
    const q = async (sql, params) => (await x.query(sql, params)).rows;
    const srv = await start({ port: 0, trustProxy: false, absentMs: 60000, maxMsgsPerSec: Infinity, matchLog: { log() {}, warn() {}, error() {} } });
    assert.equal(srv.database.mode, 'postgres');

    const account = async (label) => {
      const username = ('lk' + label + rnd()).slice(0, 24);
      const b = await registerAndVerify(srv.port, { email: `${username}@example.com`, username, exactUsername: true, displayName: 'Linker' });
      const row = (await q('SELECT id FROM players WHERE username = $1', [username]))[0];
      return { id: row.id, username, browser: b };
    };
    const claims = (over = {}) => ({ sub: 'g-link-' + rnd(), email: 'someone@example.com', emailVerified: true, name: 'Gina', ...over });

    const a = await account('a');
    const b = await account('b');
    const gA = claims();

    await test('linking a Google identity adds it to the account with no email of its own and a verified time', async () => {
      const r = await linkGoogle(a.id, gA);
      assert.equal(r.linked, true);
      const row = (await q("SELECT email, email_verified_at, password_hash FROM auth_identities WHERE player_id = $1 AND provider = 'google'", [a.id]))[0];
      assert.ok(row, 'a google identity row exists');
      assert.equal(row.email, null, 'the Google address is not copied: the account keeps its own email');
      assert.ok(row.email_verified_at);
      const pw = (await q("SELECT COUNT(*)::int AS n FROM auth_identities WHERE player_id = $1 AND provider = 'email'", [a.id]))[0].n;
      assert.equal(pw, 1, 'the existing email login is kept');
    });

    await test('linking the same Google identity again to the same account is a no-op', async () => {
      const r = await linkGoogle(a.id, gA);
      assert.deepEqual(r, { linked: false, already: true });
      assert.equal((await q("SELECT COUNT(*)::int AS n FROM auth_identities WHERE provider = 'google' AND provider_user_id = $1", [gA.sub]))[0].n, 1);
    });

    await test('an account that already has a different Google identity is refused, and nothing changes', async () => {
      await assert.rejects(linkGoogle(a.id, claims()), (e) => e.status === 409 && e.code === 'google_already_linked');
      assert.equal((await q("SELECT COUNT(*)::int AS n FROM auth_identities WHERE player_id = $1 AND provider = 'google'", [a.id]))[0].n, 1);
    });

    await test('a Google identity already linked to another account is refused, never moved', async () => {
      await assert.rejects(linkGoogle(b.id, gA), (e) => e.status === 409 && e.code === 'google_linked_elsewhere');
      assert.equal((await q("SELECT COUNT(*)::int AS n FROM auth_identities WHERE provider = 'google' AND provider_user_id = $1 AND player_id = $2", [gA.sub, a.id]))[0].n, 1);
    });

    await test('a guest account cannot link Google, and the refusal names the guest code', async () => {
      const g = await account('g');
      await x.query('UPDATE players SET is_anonymous = true WHERE id = $1', [g.id]);
      await assert.rejects(linkGoogle(g.id, claims()), (e) => e.status === 403 && e.code === 'guest');
    });

    await test('a suspended account cannot link Google', async () => {
      const s = await account('s');
      await x.query('UPDATE players SET suspended_at = NOW() WHERE id = $1', [s.id]);
      await assert.rejects(linkGoogle(s.id, claims()), (e) => e.status === 403);
      assert.equal((await q("SELECT COUNT(*)::int AS n FROM auth_identities WHERE player_id = $1 AND provider = 'google'", [s.id]))[0].n, 0);
    });

    await test('a missing account is refused with a sign-in prompt', async () => {
      await assert.rejects(linkGoogle(crypto.randomUUID(), claims()), (e) => e.status === 401);
    });

    console.log(`\n${passed} Google link tests passed`);
    await srv.close();
    await require('../db/pool').close();
  } finally {
    await t.drop();
  }
})().catch((e) => { console.error(e); process.exitCode = 1; });
