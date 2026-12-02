'use strict';
// Admin console routes for the site switches (Games & Features): Audio / Voice enabled and New tables start with voice on.
// Real route dispatcher on the in-memory store (tests/helpers/adminHarness.js); the SQL is in admin.pg.test.js.
const assert = require('node:assert/strict');
const { start } = require('./helpers/adminHarness');
const { createMemoryAdminStore } = require('./helpers/memoryAdminStore');
const siteSwitches = require('../lib/siteSwitches');

let passed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n' + e.stack); process.exitCode = 1; }
}

(async () => {
  const rows = new Map(); // feature -> { enabled, at, by }, as in site_switches
  const base = createMemoryAdminStore({ now: () => new Date(), env: { NODE_ENV: 'test' } });
  base.listSiteSwitches = async () => [...rows].map(([feature, v]) => ({ feature, enabled: v.enabled, updated_at: v.at, updated_by: v.by }));
  base.setSiteSwitch = async ({ actorId, feature, enabled }) => { rows.set(feature, { enabled, at: new Date().toISOString(), by: actorId }); };

  const s = await start({ store: base });
  try {
    const player = await s.login();
    const guest = await s.login({ role: 'guest' }); // a guest session: the staff check refuses it by role
    const admin = await s.login({ role: 'admin' });
    const owner = await s.login({ role: 'owner' });

    console.log('Site switches (Games & Features)');
    await test('a signed-in player gets 403 on reads and on both writes, and nothing changes', async () => {
      assert.equal((await player.b.get('/api/admin/site-switches')).status, 403);
      assert.equal((await player.b.post('/api/admin/site-switches', { feature: 'audio_voice', enabled: true })).status, 403);
      assert.equal((await player.b.post('/api/admin/site-switches', { feature: 'voice_default', enabled: true })).status, 403);
      assert.equal(rows.size, 0, 'nothing stored');
      assert.equal(siteSwitches.allowed('audio_voice'), false);
      assert.equal(siteSwitches.allowed('voice_default'), false);
    });
    await test('a guest gets 403 on both switches too', async () => {
      assert.equal((await guest.b.post('/api/admin/site-switches', { feature: 'audio_voice', enabled: true })).status, 403);
      assert.equal((await guest.b.post('/api/admin/site-switches', { feature: 'voice_default', enabled: true })).status, 403);
      assert.equal(rows.size, 0);
    });
    await test('the voice switches are listed OFF by default; the kill switches are ON by default; labels are given', async () => {
      const r = await admin.b.get('/api/admin/site-switches');
      assert.equal(r.status, 200);
      const byKey = new Map(r.json.switches.map((f) => [f.key, f]));
      assert.equal(byKey.get('audio_voice').enabled, false);
      assert.equal(byKey.get('voice_default').enabled, false);
      assert.equal(byKey.get('audio_voice').updatedAt, null);
      for (const k of ['friends', 'table_invitations', 'table_chat', 'leaderboards', 'feedback']) assert.equal(byKey.get(k).enabled, true, k);
      assert.equal(byKey.get('audio_voice').label, 'Audio / Voice enabled');
    });
    await test('an admin turns the default for new tables on; it is live and read back, and audio stays off', async () => {
      const r = await admin.b.post('/api/admin/site-switches', { feature: 'voice_default', enabled: true });
      assert.equal(r.status, 200);
      assert.equal(siteSwitches.allowed('voice_default'), true, 'live in this process');
      assert.equal(siteSwitches.allowed('audio_voice'), false, 'the default does not switch audio on');
      const back = await admin.b.get('/api/admin/site-switches');
      assert.equal(back.json.switches.find((f) => f.key === 'voice_default').enabled, true);
      assert.equal(rows.get('voice_default').by, admin.id, 'stored with who changed it');
    });
    await test('the owner can turn Audio / Voice on', async () => {
      const r = await owner.b.post('/api/admin/site-switches', { feature: 'audio_voice', enabled: true });
      assert.equal(r.status, 200);
      assert.equal(siteSwitches.allowed('audio_voice'), true);
    });
    await test('an unknown key and a non-boolean value are refused and change nothing', async () => {
      assert.equal((await admin.b.post('/api/admin/site-switches', { feature: 'audio_voice_bingo', enabled: true })).status, 400, 'no per-game audio switch');
      assert.equal((await admin.b.post('/api/admin/site-switches', { feature: 'voice_default', enabled: 'yes' })).status, 400);
      assert.equal(rows.has('audio_voice_bingo'), false);
      assert.equal(siteSwitches.allowed('voice_default'), true, 'unchanged');
    });
    await test('an admin can turn both back off', async () => {
      assert.equal((await admin.b.post('/api/admin/site-switches', { feature: 'audio_voice', enabled: false })).status, 200);
      assert.equal((await admin.b.post('/api/admin/site-switches', { feature: 'voice_default', enabled: false })).status, 200);
      assert.equal(siteSwitches.allowed('audio_voice'), false);
      assert.equal(siteSwitches.allowed('voice_default'), false);
    });
    console.log(`\n${passed} admin site-switch tests passed`);
  } finally {
    siteSwitches.reset();
    await s.close();
  }
})().catch((e) => { console.error(e); process.exit(1); });
