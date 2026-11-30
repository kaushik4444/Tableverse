'use strict';
// The WhatsApp Community link (lib/communityLinks.js and the admin route): only https links to chat.whatsapp.com or wa.me are
// accepted, the owner and admins may change it, everyone else is refused, and an empty value hides it. The SQL is in
// community-link.pg.test.js; this file runs the real route dispatcher on the in-memory admin store.
const assert = require('node:assert/strict');
const { start } = require('./helpers/adminHarness');
const { createMemoryAdminStore } = require('./helpers/memoryAdminStore');
const communityLinks = require('../lib/communityLinks');

let passed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n' + e.stack); process.exitCode = 1; }
}

const GOOD = ['https://chat.whatsapp.com/AbCdEf1234567890XyZ', 'https://chat.whatsapp.com/AbCdEf12/', 'https://wa.me/14155550123', 'https://wa.me/message/ABCD1234', '  https://wa.me/14155550123  ', ''];
const BAD = [
  'http://chat.whatsapp.com/AbCdEf12', 'https://chat.whatsapp.com.evil.example/AbCdEf12', 'https://evil.example/chat.whatsapp.com/AbCdEf12',
  'https://chat.whatsapp.com/AbCdEf12?x=1', 'https://chat.whatsapp.com/AbCdEf12#x', 'https://user@chat.whatsapp.com/AbCdEf12',
  'https://chat.whatsapp.com:443/AbCdEf12', 'javascript:alert(1)', 'https://chat.whatsapp.com/', 'https://wa.me/', 'https://wa.me/../../x',
  'https://chat.whatsapp.com/AbCd"onmouseover=1', 'https://wa.me/' + 'a'.repeat(300), 42, { url: 'https://wa.me/1' },
];

console.log('WhatsApp Community link');

test('the allowed shapes are accepted, with surrounding spaces removed; empty clears', () => {
  for (const v of GOOD) assert.doesNotThrow(() => communityLinks.validate(v), JSON.stringify(v));
  assert.equal(communityLinks.validate('  https://wa.me/14155550123  '), 'https://wa.me/14155550123');
  assert.equal(communityLinks.validate(''), '');
  assert.equal(communityLinks.validate(null), '');
});

test('anything else is refused with a CommunityLinkError (other hosts, http, queries, credentials, markup, too long)', () => {
  for (const v of BAD) {
    assert.throws(() => communityLinks.validate(v), (e) => e.name === 'CommunityLinkError', JSON.stringify(v));
  }
});

test('a value is shown only after a complete read; a stored value that no longer passes is shown as empty', () => {
  communityLinks.reset();
  assert.equal(communityLinks.get(), '', 'hidden before the first read');
  const t = communityLinks.begin();
  communityLinks.apply('javascript:alert(1)', t);
  assert.equal(communityLinks.get(), '', 'an invalid stored value is treated as empty');
  communityLinks.apply('https://wa.me/14155550123');
  assert.equal(communityLinks.get(), 'https://wa.me/14155550123');
  communityLinks.reset();
  assert.equal(communityLinks.get(), '');
});

test('an older read that finishes late cannot overwrite a newer value', () => {
  communityLinks.reset();
  const older = communityLinks.begin();
  const newer = communityLinks.begin();
  communityLinks.apply('https://wa.me/14155550123', newer);
  communityLinks.apply('', older); // the older read says "empty"; it arrived last but started first
  assert.equal(communityLinks.get(), 'https://wa.me/14155550123');
  communityLinks.reset();
});

(async () => {
  const rows = new Map(); // the stored value, as in site_settings (the key is communityLinks.KEY)
  const base = createMemoryAdminStore({ now: () => new Date(), env: { NODE_ENV: 'test' } });
  base.getCommunityLink = async () => rows.get(communityLinks.KEY) || '';
  base.setCommunityLink = async ({ actorId, url }) => { rows.set(communityLinks.KEY, url); };

  const s = await start({ store: base });
  try {
    const player = await s.login();
    const guest = await s.login({ role: 'guest' });
    const admin = await s.login({ role: 'admin' });
    const owner = await s.login({ role: 'owner' });
    communityLinks.reset();

    console.log('Community link (admin route)');
    await test('a signed-in player and a guest cannot read or change the link, and nothing is stored', async () => {
      assert.equal((await player.b.get('/api/admin/community-link')).status, 403);
      assert.equal((await player.b.post('/api/admin/community-link', { url: 'https://wa.me/14155550123' })).status, 403);
      assert.equal((await guest.b.post('/api/admin/community-link', { url: 'https://wa.me/14155550123' })).status, 403);
      assert.equal(rows.size, 0, 'nothing stored');
      assert.equal(communityLinks.get(), '');
    });
    await test('an admin sees the link as empty by default', async () => {
      const r = await admin.b.get('/api/admin/community-link');
      assert.equal(r.status, 200);
      assert.equal(r.json.url, '');
    });
    await test('an invalid link is refused with 400 and nothing is saved', async () => {
      for (const url of ['http://chat.whatsapp.com/AbCdEf12', 'javascript:alert(1)', 'https://evil.example/x']) {
        const r = await admin.b.post('/api/admin/community-link', { url });
        assert.equal(r.status, 400, url);
      }
      assert.equal(rows.size, 0);
      assert.equal(communityLinks.get(), '');
    });
    await test('an admin saves an allowed link: it is stored, live in this process, and read back', async () => {
      const r = await admin.b.post('/api/admin/community-link', { url: 'https://chat.whatsapp.com/AbCdEf1234567890XyZ' });
      assert.equal(r.status, 200);
      assert.equal(r.json.url, 'https://chat.whatsapp.com/AbCdEf1234567890XyZ');
      assert.equal(communityLinks.get(), 'https://chat.whatsapp.com/AbCdEf1234567890XyZ');
      assert.equal((await admin.b.get('/api/admin/community-link')).json.url, 'https://chat.whatsapp.com/AbCdEf1234567890XyZ');
    });
    await test('the owner may change it too, and an empty value hides it again', async () => {
      assert.equal((await owner.b.post('/api/admin/community-link', { url: 'https://wa.me/14155550123' })).status, 200);
      assert.equal(communityLinks.get(), 'https://wa.me/14155550123');
      const cleared = await owner.b.post('/api/admin/community-link', { url: '' });
      assert.equal(cleared.status, 200);
      assert.equal(cleared.json.url, '');
      assert.equal(communityLinks.get(), '', 'hidden once cleared');
    });
    await test('a player still cannot change it after the owner has', async () => {
      assert.equal((await player.b.post('/api/admin/community-link', { url: 'https://wa.me/14155550123' })).status, 403);
      assert.equal(communityLinks.get(), '');
    });
  } finally {
    communityLinks.reset();
    await s.close();
  }
  console.log(`\n${passed} community link tests passed`);
})().catch((e) => { console.error(e); process.exit(1); });
