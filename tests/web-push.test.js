'use strict';
// Notifications: the encryption against the worked example in RFC 8291, the signature, which addresses are ever called, and who is told what.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { EventEmitter } = require('node:events');
const { cleanSubscription, encrypt, makeKeys, createSender } = require('../lib/webPush');
const { createNotifier } = require('../lib/notifier');
let failed = 0;
const test = async (name, fn) => { try { await fn(); console.log('  ok  ' + name); } catch (e) { failed++; console.error('FAIL  ' + name + '\n' + e.stack); } };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
// RFC 8291, appendix A
const RFC = { p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', auth: 'BTBZMqHH6r4Tts7J_aSIgg' };

(async () => {
  await test('the body matches the example in RFC 8291, byte for byte', () => {
    const body = encrypt('When I grow up, I want to be a watermelon', RFC, { privateKey: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw', salt: 'DGv6ra1nlYgDCS1FRnbzlw' });
    assert.equal(body.toString('base64url'), 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN');
  });
  await test('only the known push services are accepted, and only over https', () => {
    const s = (endpoint, keys = RFC) => cleanSubscription({ endpoint, keys });
    for (const ok of ['https://fcm.googleapis.com/fcm/send/abc', 'https://jmt17.google.com/fcm/send/abc', 'https://updates.push.services.mozilla.com/wpush/v2/x', 'https://web.push.apple.com/Q', 'https://db5p.notify.windows.com/w/?token=a']) assert.equal(s(ok).endpoint, ok);
    for (const bad of ['http://fcm.googleapis.com/x', 'https://127.0.0.1/x', 'https://fcm.googleapis.com.evil.example/x', 'https://evilpush.apple.com.example/x', 'https://fcm.googleapis.com:8443/x', 'https://a@fcm.googleapis.com/x', 'nonsense', '']) assert.equal(s(bad), null, bad);
    assert.equal(s('https://fcm.googleapis.com/x', { p256dh: 'abc', auth: RFC.auth }), null);
    assert.equal(cleanSubscription(null), null);
  });
  const keys = makeKeys(), env = { VAPID_PUBLIC_KEY: keys.publicKey, VAPID_PRIVATE_KEY: keys.privateKey, VAPID_SUBJECT: 'https://example.com' };
  const quiet = { error() {} };
  const fake = (status) => { const calls = []; return { calls, request: (u, o, cb) => { const r = new EventEmitter(); r.end = (body) => { calls.push({ url: u.href, ...o, body }); setImmediate(() => cb({ statusCode: status, resume() {} })); }; r.destroy = () => {}; return r; } }; };
  await test('the request carries a signature the push service can check', async () => {
    const f = fake(201), s = createSender(env, { request: f.request });
    assert.equal(await s.send({ endpoint: 'https://fcm.googleapis.com/fcm/send/abc', ...RFC }, { title: 'x' }, { ttl: 60, urgent: true }), 'sent');
    const { headers, method } = f.calls[0], [, jwt, k] = /^vapid t=([^,]+), k=(.+)$/.exec(headers.authorization), [h, c, sig] = jwt.split('.');
    const claims = JSON.parse(Buffer.from(c, 'base64url')), pub = Buffer.from(k, 'base64url');
    const key = crypto.createPublicKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', x: pub.subarray(1, 33).toString('base64url'), y: pub.subarray(33).toString('base64url') } });
    assert.ok(crypto.verify('sha256', Buffer.from(`${h}.${c}`), { key, dsaEncoding: 'ieee-p1363' }, Buffer.from(sig, 'base64url')));
    assert.deepEqual([method, claims.aud, claims.sub, headers.ttl, headers.urgency, k], ['POST', 'https://fcm.googleapis.com', 'https://example.com', '60', 'high', keys.publicKey]);
    assert.ok(claims.exp - Date.now() / 1000 < 24 * 3600, 'a day at most');
  });
  await test('missing or wrong settings mean push is off; a browser that gave up is reported as gone', async () => {
    assert.equal(createSender({}, { log: quiet }), null);
    assert.equal(createSender({ ...env, VAPID_PRIVATE_KEY: makeKeys().privateKey }, { log: quiet }), null, 'not a pair');
    assert.equal(createSender({ ...env, VAPID_SUBJECT: '' }, { log: quiet }), null);
    for (const [status, want] of [[410, 'gone'], [404, 'gone'], [500, 'failed']]) assert.equal(await createSender(env, { request: fake(status).request }).send({ endpoint: 'https://fcm.googleapis.com/x', ...RFC }, {}), want);
  });

  const setup = (over = {}) => {
    const sent = [], forgotten = [], watching = new Set();
    const n = createNotifier({ sender: { publicKey: 'k', send: async (d, m) => { sent.push([d.player_id, m.body]); return d.result || 'sent'; } }, isWatching: (id) => watching.has(id), log: quiet, turnWaitMs: 20, tableWaitMs: 20,
      store: { devicesFor: async (ids) => ids.map((id) => ({ id: 'd-' + id, player_id: id, result: over[id] })), forget: async (ids) => forgotten.push(...ids), friendsToTell: async () => ['bob', 'cat'] } });
    return { n, sent, forgotten, watching };
  };
  await test('somebody looking at the page is not told; a device that is gone is forgotten', async () => {
    const { n, sent, forgotten, watching } = setup({ cat: 'gone' }); watching.add('ann');
    assert.equal(await n.tell(['ann', 'bob', 'cat'], 'invites', { body: 'hi' }), 1);
    assert.deepEqual([sent.map((s) => s[0]), forgotten], [['bob', 'cat'], ['d-cat']]);
  });
  await test('your turn: told once after a moment, not when you came back or the turn has passed', async () => {
    const { n, sent, watching } = setup(), room = { code: 'ABCDEF' }; let turn = true;
    const ask = () => n.turn(room, ['bob'], { title: 'Chess', stillWaiting: () => turn });
    ask(); ask(); await wait(50); assert.equal(sent.length, 1);
    ask(); await wait(50); assert.equal(sent.length, 1, 'not again right away');
    n.forgetRoom('ABCDEF'); ask(); turn = false; await wait(50); assert.equal(sent.length, 1, 'the turn has passed');
    turn = true; n.forgetRoom('ABCDEF'); ask(); watching.add('bob'); await wait(50); assert.equal(sent.length, 1, 'they came back');
  });
  await test('a friend’s table: told once in three hours, and not when the table is gone', async () => {
    const { n, sent } = setup();
    n.tableOpened('ann', () => null); await wait(50); assert.equal(sent.length, 0);
    n.tableOpened('ann', () => ({ title: 'x', body: 'y', url: '/' })); await wait(50); assert.equal(sent.length, 2);
    n.tableOpened('ann', () => ({ title: 'x', body: 'y', url: '/' })); await wait(50); assert.equal(sent.length, 2);
  });
  console.log(failed ? `${failed} failed` : 'web push: all passed');
  process.exit(failed ? 1 : 0);
})();
