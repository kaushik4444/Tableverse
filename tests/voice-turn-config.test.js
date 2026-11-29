'use strict';
// TURN configuration for table voice (pure): several endpoints, malformed settings, relay-only gating, who may get logins,
// and that a Metered problem never falls back to a long-lived static login. No network, no Metered.
const assert = require('node:assert/strict');
const V = require('../lib/voiceRelay');
const { fromEnv } = require('../lib/meteredTurn');

let passed = 0;
function test(name, fn) { try { fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n' + e.stack); process.exitCode = 1; } }

const URLS = ['turn:relay.example.test:80', 'turn:relay.example.test:80?transport=tcp', 'turn:relay.example.test:443', 'turns:relay.example.test:443?transport=tcp'];
const STATIC = { TURN_USERNAME: 'static-user', TURN_CREDENTIAL: 'static-secret' };
const stub = (c) => ({ snapshot: () => c, status: () => (c ? 'ready' : 'unavailable') });
const turnEntries = (list) => list.filter((s) => JSON.stringify(s.urls).includes('turn'));

test('TURN_URLS is a JSON array, and every endpoint reaches the ICE list with one login', () => {
  const env = { TURN_URLS: JSON.stringify(URLS), METERED_APP_NAME: 'x', METERED_SECRET_KEY: 'k' };
  assert.deepEqual(V.turnUrls(env), { urls: URLS, error: null });
  const list = V.iceServers(env, { playerId: 'p1', metered: stub({ username: 'mu', password: 'mp', expiresAt: 1 }) });
  const t = turnEntries(list);
  assert.equal(t.length, 1);
  assert.deepEqual(t[0], { urls: URLS, username: 'mu', credential: 'mp' });
});

test('the older TURN_URL still works: one URL, or several separated by commas', () => {
  assert.deepEqual(V.turnUrls({ TURN_URL: 'turn:a.example.test:80' }).urls, ['turn:a.example.test:80']);
  assert.deepEqual(V.turnUrls({ TURN_URL: ' turn:a.example.test:80 , turns:a.example.test:443?transport=tcp ' }).urls, ['turn:a.example.test:80', 'turns:a.example.test:443?transport=tcp']);
  const one = turnEntries(V.iceServers({ TURN_URL: 'turn:a.example.test:80', TURN_SHARED_SECRET: 's' }, { playerId: 'p1' }));
  assert.equal(one[0].urls, 'turn:a.example.test:80', 'a single URL stays a plain string');
});

test('duplicates are dropped and unset or blank settings mean no TURN', () => {
  assert.deepEqual(V.turnUrls({ TURN_URLS: '["turn:a.example.test:80","turn:a.example.test:80"]' }).urls, ['turn:a.example.test:80']);
  for (const env of [{}, { TURN_URLS: '', TURN_URL: '' }, { TURN_URL: '   ' }]) assert.deepEqual(V.turnUrls(env), { urls: [], error: null });
});

test('malformed settings are rejected as a whole: no TURN, an error that does not repeat the value, no fall back to TURN_URL', () => {
  const bad = [
    '{}', '[]', '"turn:a.example.test"', '[1]', '[null]', '["http://a.example.test"]', '["turn://a.example.test"]',
    '["turn:"]', '["turn:a b.example.test"]', '["turn:user:pass@a.example.test:80"]', '["turn:a.example.test:99999"]', '["turn:a.example.test:0"]',
    '["turn:a.example.test:80?transport=ws"]', '["turn:a.example.test", "javascript:alert(1)"]', '["turn:ok.example.test","stun:a.example.test"]',
  ];
  for (const v of bad) {
    const r = V.turnUrls({ TURN_URLS: v, TURN_URL: 'turn:fallback.example.test:80' });
    assert.deepEqual(r.urls, [], `rejected: ${v}`);
    assert.ok(r.error && /TURN_URLS/.test(r.error), `error for ${v}`);
    assert.equal(r.error.includes('alert') || r.error.includes('pass@'), false, 'the value is not echoed');
    const list = V.iceServers({ TURN_URLS: v, TURN_URL: 'turn:fallback.example.test:80', ...STATIC }, { playerId: 'p1' });
    assert.equal(turnEntries(list).length, 0, 'no TURN entry at all');
  }
  assert.ok(V.turnUrls({ TURN_URLS: 'not json' }).error);
  assert.ok(V.turnUrls({ TURN_URL: 'turn:a.example.test, ftp://b.example.test' }).error, 'the older setting is checked too');
  const many = JSON.stringify(Array.from({ length: V.MAX_TURN_URLS + 1 }, (_, i) => `turn:h${i}.example.test`));
  assert.match(V.turnUrls({ TURN_URLS: many }).error, /more than/);
});

test('a line break or control character in a URL is rejected without throwing, in either setting', () => {
  assert.doesNotThrow(() => V.turnUrls({ TURN_URLS: JSON.stringify(['turn:relay.\nexample.test']) }));
  assert.deepEqual(V.turnUrls({ TURN_URLS: JSON.stringify(['turn:relay.\nexample.test']) }).urls, []);
  assert.ok(V.turnUrls({ TURN_URLS: JSON.stringify(['turn:relay.\nexample.test']) }).error);
  assert.doesNotThrow(() => V.turnUrls({ TURN_URL: 'turn:relay.\nexample.test' }));
  assert.ok(V.turnUrls({ TURN_URL: 'turn:relay.\nexample.test' }).error);
});

test('IPv6 and ports are accepted, and the URL checker takes only turn: and turns:', () => {
  for (const u of ['turn:[2001:db8::1]:3478', 'turns:relay.example.test:5349?transport=tcp', 'turn:1.2.3.4', 'TURN:Relay.Example.test:80']) assert.ok(V.validTurnUrl(u), u);
  for (const u of ['stun:a.example.test', 'turn:', 'turn:a.example.test:abc', 'turn:a.example.test/path', '', null, 5]) assert.equal(V.validTurnUrl(u), false, String(u));
  // the host itself is checked, not just its characters
  for (const u of ['turn:[:::]:3478', 'turn:[1:2:3]', 'turn:[2001:db8::1', 'turn:[2001:db8::1]x', 'turn:[2001:db8::1]:0', 'turn:a..example.test', 'turn:.example.test', 'turn:example.test.', 'turn:-a.example.test', 'turn:a-.example.test',
    'turn:relay.\nexample.test', 'turn:relay.example.test\n', 'turn:relay.example.test\r:80', 'turn:rel\tay.example.test', 'turn:relay.example.test\u0000', 'turn:1.2.3.999', 'turn:1.2.3', 'turn:1..2.3', 'turn:' + 'a'.repeat(64) + '.example.test', 'turn:a.example.test:65536']) assert.equal(V.validTurnUrl(u), false, u);
  for (const u of ['turn:[::1]:3478', 'turn:a-b.example.test:3478?transport=udp', 'turn:255.255.255.255:80']) assert.ok(V.validTurnUrl(u), u);
});

test('a malformed TURN_URLS leaves Metered with nothing to log in to (it is not started)', () => {
  assert.equal(fromEnv({ METERED_APP_NAME: 'x', METERED_SECRET_KEY: 'k', TURN_URLS: 'nope' }), null);
  assert.ok(fromEnv({ METERED_APP_NAME: 'x', METERED_SECRET_KEY: 'k', TURN_URLS: '["turn:a.example.test:80"]' }, { setTimer: () => ({ unref() {} }) }));
});

test('Metered failing, pending or half set up never falls back to the static login', () => {
  const base = { TURN_URLS: JSON.stringify(URLS), ...STATIC };
  const cases = [
    ['Metered set up but no login ready', { ...base, METERED_APP_NAME: 'x', METERED_SECRET_KEY: 'k' }, stub(null)],
    ['only the app name set', { ...base, METERED_APP_NAME: 'x' }, null],
    ['only the secret key set', { ...base, METERED_SECRET_KEY: 'k' }, null],
  ];
  for (const [label, env, metered] of cases) {
    const list = V.iceServers(env, { playerId: 'p1', metered });
    assert.equal(turnEntries(list).length, 0, label + ': no TURN entry');
    assert.equal(JSON.stringify(list).includes('static'), false, label + ': no static login anywhere');
    assert.ok(list[0].urls, 'STUN stays');
  }
});

test('TURN_USERNAME and TURN_CREDENTIAL are never sent, in any configuration (Metered missing, failing, half set up or working)', () => {
  const urls = { TURN_URLS: JSON.stringify(URLS), ...STATIC };
  const ok = stub({ username: 'mu', password: 'mp', expiresAt: 1 });
  const envs = [
    ['nothing else set', urls, null], ['TURN_URL only', { TURN_URL: 'turn:a.example.test:80', ...STATIC }, null],
    ['Metered failing', { ...urls, METERED_APP_NAME: 'x', METERED_SECRET_KEY: 'k' }, stub(null)], ['half set up', { ...urls, METERED_APP_NAME: 'x' }, null],
    ['Metered working', { ...urls, METERED_APP_NAME: 'x', METERED_SECRET_KEY: 'k' }, ok], ['shared secret', { ...urls, TURN_SHARED_SECRET: 's' }, null],
  ];
  for (const [label, env, metered] of envs) {
    for (const playerId of ['p1', null]) {
      const wire = JSON.stringify(V.iceServers(env, { playerId, metered }));
      assert.equal(wire.includes('static-user') || wire.includes('static-secret'), false, `${label} (${playerId}): no static login`);
    }
  }
  assert.equal(turnEntries(V.iceServers(urls, { playerId: 'p1' })).length, 0, 'Metered completely unconfigured: STUN only, voice has no relay');
  assert.equal(turnEntries(V.iceServers({ TURN_URL: 'turn:a.example.test:80', ...STATIC }, {})).length, 0);
});

test('ICE_SERVERS cannot smuggle a static TURN login in: entries with a username or credential are dropped', () => {
  const mixed = JSON.stringify([{ urls: 'stun:a.example.test:3478' }, { urls: 'turn:a.example.test:80', username: 'static-user', credential: 'static-secret' }]);
  assert.deepEqual(V.iceServers({ ICE_SERVERS: mixed }, { playerId: 'p1' }), [{ urls: 'stun:a.example.test:3478' }]);
  const onlyTurn = JSON.stringify([{ urls: 'turn:a.example.test:80', username: 'static-user', credential: 'static-secret' }]);
  const l = V.iceServers({ ICE_SERVERS: onlyTurn }, { playerId: 'p1' });
  assert.equal(JSON.stringify(l).includes('static'), false);
  assert.ok(l[0].urls, 'falls back to STUN');
  const onlyCred = JSON.stringify([{ urls: 'turn:a.example.test:80', credential: 'static-secret' }]);
  assert.equal(JSON.stringify(V.iceServers({ ICE_SERVERS: onlyCred }, { playerId: 'p1' })).includes('static'), false);
  assert.deepEqual(V.iceServers({ ICE_SERVERS: '[{"urls":"stun:a"}]' }), [{ urls: 'stun:a' }], 'a STUN-only list is still honoured');
});

test('the expiry is reported for a generated login even when ICE_SERVERS is set but every entry carried a login', () => {
  const m = stub({ username: 'mu', password: 'mp', expiresAt: 4242 });
  const env = { TURN_URLS: JSON.stringify(URLS), METERED_APP_NAME: 'x', METERED_SECRET_KEY: 'k', ICE_SERVERS: JSON.stringify([{ urls: 'turn:a.example.test:80', username: 'u', credential: 'c' }]) };
  const list = V.iceServers(env, { playerId: 'p1', metered: m });
  assert.equal(turnEntries(list)[0].username, 'mu', 'the generated login replaces the dropped static entry');
  assert.equal(V.iceExpiresAt(list, env, m), 4242, 'so the browser knows when to ask again');
  const given = { ...env, ICE_SERVERS: '[{"urls":"stun:a.example.test:3478"}]' };
  assert.equal(V.iceExpiresAt(V.iceServers(given, { playerId: 'p1', metered: m }), given, m), null, 'a list used as given never expires');
  const sh = { TURN_URLS: JSON.stringify(URLS), TURN_SHARED_SECRET: 's', ICE_SERVERS: JSON.stringify([{ urls: 'turn:a.example.test:80', credential: 'c' }]) };
  assert.ok(V.iceExpiresAt(V.iceServers(sh, { playerId: 'p1', now: 1000000 }), sh) > 1000000, 'shared-secret logins report their expiry too');
});

test('a per-player login from TURN_SHARED_SECRET carries every endpoint', () => {
  const l = V.iceServers({ TURN_URLS: JSON.stringify(URLS), TURN_SHARED_SECRET: 's3cret' }, { playerId: 'p1', now: 1000000 });
  const t = turnEntries(l)[0];
  assert.deepEqual(t.urls, URLS);
  assert.match(t.username, /^\d+:p1$/);
  assert.equal(JSON.stringify(l).includes('s3cret'), false);
});

test('relay-only is honoured only outside production, or on a deployment that says it is staging', () => {
  const on = (env) => V.relayOnly(env);
  assert.deepEqual(on({}), { on: false, ignored: false }, 'off by default');
  assert.deepEqual(on({ VOICE_RELAY_ONLY: 'false' }), { on: false, ignored: false });
  assert.equal(on({ VOICE_RELAY_ONLY: 'TRUE' }).on, false, 'only the exact value true');
  assert.equal(on({ VOICE_RELAY_ONLY: 'true', NODE_ENV: 'test' }).on, true);
  assert.equal(on({ VOICE_RELAY_ONLY: 'true' }).on, true, 'a local run');
  assert.deepEqual(on({ VOICE_RELAY_ONLY: 'true', NODE_ENV: 'production' }), { on: false, ignored: true }, 'ignored on the live site');
  assert.equal(on({ VOICE_RELAY_ONLY: 'true', NODE_ENV: 'production', APP_ENV: 'staging' }).on, true, 'a staging deployment');
  assert.equal(on({ VOICE_RELAY_ONLY: 'true', NODE_ENV: 'production', APP_ENV: 'production' }).on, false);
  assert.equal(on({ VOICE_RELAY_ONLY: 'true', NODE_ENV: 'test', APP_ENV: 'production' }).on, false, 'APP_ENV=production always wins');
});

test('only a seated human who is in voice may have TURN logins', () => {
  const room = { members: [{ id: 'a' }, { id: 'bot1', bot: true }, { id: 'b' }], spectators: [{ id: 's' }], voice: new Map([['a', {}], ['bot1', {}], ['s', {}], ['gone', {}]]) };
  assert.equal(V.mayHaveTurn(room, 'a'), true);
  assert.equal(V.mayHaveTurn(room, 'b'), false, 'seated but not in voice');
  assert.equal(V.mayHaveTurn(room, 's'), false, 'a spectator');
  assert.equal(V.mayHaveTurn(room, 'bot1'), false, 'a bot');
  assert.equal(V.mayHaveTurn(room, 'gone'), false, 'someone who left the table');
  assert.equal(V.mayHaveTurn(null, 'a'), false);
  assert.equal(V.mayHaveTurn({ members: [{ id: 'a' }] }, 'a'), false, 'nobody in voice at the table');
});

test('voice is off by default', () => {
  for (const env of [{}, { VOICE_ENABLED: '' }, { VOICE_ENABLED: 'TRUE' }, { VOICE_ENABLED: '1' }, { VOICE_ENABLED: 'true ' }]) assert.equal(V.voiceEnabled(env), false);
  assert.equal(V.voiceEnabled({ VOICE_ENABLED: 'true' }), true);
});

test('a TURN URL with an upper-case transport key is refused (browsers only read "transport"); the scheme may be any case', () => {
  assert.equal(V.validTurnUrl('turn:relay.example.test:3478?transport=tcp'), true);
  assert.equal(V.validTurnUrl('TURN:relay.example.test:3478'), true);
  assert.equal(V.validTurnUrl('turn:relay.example.test:3478?TRANSPORT=tcp'), false);
});

console.log(`${passed} voice TURN config tests passed`);
