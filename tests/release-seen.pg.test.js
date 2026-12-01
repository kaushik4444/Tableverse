'use strict';
require('./helpers/env');
// The release popup's "seen" marker on a REAL PostgreSQL (throw-away database from tests/helpers/testdb.js) through the
// running server. Runs only with TEST_DATABASE_URL.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Browser, registerAndVerify } = require('./helpers/auth');
const testdb = require('./helpers/testdb');

let passed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n' + e.stack); process.exitCode = 1; }
}
const quiet = () => ({ log() {}, warn() {}, error() {} });
const PW = 'TestPass123!';

(async () => {
  const t = await testdb.create(); // exits (SKIPPED) when PostgreSQL tests are not configured
  const spool = fs.mkdtempSync(path.join(os.tmpdir(), 'tv-relspool-'));
  process.env.MATCH_SPOOL_DIR = spool;
  try {
    process.env.DATABASE_URL = t.url;
    const dbPool = require('../db/pool');
    const { start } = require('../server');
    const fast = { port: 0, idleKickTurns: 1e9, trustProxy: false, botDelay: [0, 3], autoAdvanceMs: 20, trickPauseMs: 0, forcedMs: 0, timeScale: 0.01, absentMs: 60000, maxMsgsPerSec: Infinity, matchRetryDelays: [20, 40, 80], matchLog: quiet(), logger: quiet() };
    const srv = await start(fast);
    assert.equal(srv.database.mode, 'postgres');
    let seq = 1;
    const newUser = async (tag) => {
      const email = `${tag.toLowerCase()}.${seq++}@test.local`;
      const username = `${tag.toLowerCase()}${seq}`.slice(0, 24);
      const u = await registerAndVerify(srv.port, { email, username, displayName: tag, password: PW });
      return u;
    };

    console.log('release popup');
    await test('a new account has not seen a release; saving one stores it and the session shows it', async () => {
      const u = await newUser('Rel');
      const before = (await u.browser.get('/api/auth/session')).json;
      assert.equal(before.releaseSeen, null, 'a new account has seen no release');
      const saved = await u.browser.post('/api/me/release-seen', { version: '2026-12-01' });
      assert.equal(saved.status, 200);
      const after = (await u.browser.get('/api/auth/session')).json;
      assert.equal(after.releaseSeen, '2026-12-01');
    });

    await test('a bad version is refused and nothing is stored', async () => {
      const u = await newUser('Bad');
      for (const version of ['', 'today', '2026-12-1', '2026-12-01; drop table players', 12, null]) {
        const res = await u.browser.post('/api/me/release-seen', { version });
        assert.equal(res.status, 400, 'refused: ' + JSON.stringify(version));
      }
      assert.equal((await u.browser.get('/api/auth/session')).json.releaseSeen, null);
    });

    await test('the release date is per account, and the endpoint needs a login', async () => {
      const a = await newUser('Pa');
      const b = await newUser('Pb');
      assert.equal((await a.browser.post('/api/me/release-seen', { version: '2026-11-20' })).status, 200);
      assert.equal((await b.browser.get('/api/auth/session')).json.releaseSeen, null, 'another account is not affected');
      const anon = new Browser(srv.port); await anon.csrf();
      assert.equal((await anon.post('/api/me/release-seen', { version: '2026-12-01' })).status, 401);
    });

    await test('a guest session carries no release field', async () => {
      const g = new Browser(srv.port); await g.csrf();
      const res = await g.post('/api/auth/guest', {});
      if (res.status !== 200) return; // guest play may be switched off in this configuration
      const session = (await g.get('/api/auth/session')).json;
      assert.equal('releaseSeen' in session, false);
    });

    await srv.close();
    await dbPool.close();
    console.log(`\n${passed} release popup server tests passed`);
  } finally {
    fs.rmSync(spool, { recursive: true, force: true });
    await t.drop();
  }
})().catch((e) => { console.error(e); process.exit(1); });
