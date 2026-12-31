'use strict';
// Notifications in the Android app (lib/appPush.js) and the once-a-day reminders (lib/reminders.js).
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { cleanApp, createAppSender, joinSenders } = require('../lib/appPush');
const { createReminders, releasesIn } = require('../lib/reminders');
const read = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
let failed = 0;
const test = async (name, fn) => { try { await fn(); console.log('  ok  ' + name); } catch (e) { failed++; console.error('FAIL  ' + name + '\n' + e.stack); } };
const quiet = { error() {} };
const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } });
const env = { FIREBASE_SERVICE_ACCOUNT: JSON.stringify({ project_id: 'table-test', client_email: 'x@y.test', private_key: privateKey }) };
const device = cleanApp({ app: 'android', id: 'cXyZ0123456789_-AbCdEf' });
const answer = (status, body) => ({ ok: status < 400, status, json: async () => body });

(async () => {
  await test('only an installation id is accepted, and it never looks like a web address', () => {
    assert.deepEqual(device, { endpoint: 'app:cXyZ0123456789_-AbCdEf', p256dh: '', auth: '' });
    for (const bad of [null, {}, { app: 'ios', id: 'cXyZ0123456789_-AbCdEf' }, { app: 'android', id: 'short' }, { app: 'android', id: '../../v1/projects/other/x' }, { app: 'android', id: 'a'.repeat(65) }, { app: 'android', id: 7 }]) assert.equal(cleanApp(bad), null);
  });
  await test('missing or wrong settings mean the app has no notifications, and the key is never logged', () => {
    const said = [], log = { error: (m) => said.push(m) };
    assert.equal(createAppSender({}, { log }), null); assert.equal(said.length, 0);
    for (const bad of ['nonsense', '{}', JSON.stringify({ project_id: 'table-test', client_email: 'x', private_key: 'SECRET' })]) assert.equal(createAppSender({ FIREBASE_SERVICE_ACCOUNT: bad }, { log }), null);
    assert.equal(said.length, 3); assert.doesNotMatch(said.join(), /SECRET|nonsense/);
  });
  await test('one signed sign-in serves many messages, and the message names the place to open', async () => {
    const calls = []; let at = Date.parse('2027-01-02T12:00:00Z');
    const s = createAppSender(env, { log: quiet, now: () => at, fetchFn: async (url, o) => { calls.push([url, o]); return url.includes('oauth2') ? answer(200, { access_token: 'T' + calls.length, expires_in: 3600 }) : answer(200, {}); } });
    assert.deepEqual(await Promise.all([1, 2, 3].map(() => s.send(device, { title: 'Chess', body: 'It is your turn.', url: '/#ABCDEF', tag: 'turn-ABCDEF' }, { ttl: 120, urgent: true }))), ['sent', 'sent', 'sent']);
    assert.equal(calls.filter((c) => c[0].includes('oauth2')).length, 1);
    const [h, c, sig] = calls[0][1].body.get('assertion').split('.');
    assert.ok(crypto.verify('RSA-SHA256', Buffer.from(`${h}.${c}`), publicKey, Buffer.from(sig, 'base64url')));
    assert.equal(calls[1][0], 'https://fcm.googleapis.com/v1/projects/table-test/messages:send'); assert.equal(calls[1][1].headers.authorization, 'Bearer T1');
    const m = JSON.parse(calls[1][1].body).message;
    assert.deepEqual([m.fid, m.notification, m.data, m.android.priority, m.android.ttl, m.android.notification.channel_id], ['cXyZ0123456789_-AbCdEf', { title: 'Chess', body: 'It is your turn.' }, { url: '/#ABCDEF' }, 'HIGH', '120s', 'play']);
    at += 3600 * 1000; await s.send(device, {}, { quiet: true });
    assert.equal(calls.filter((x) => x[0].includes('oauth2')).length, 2, 'a new sign-in after an hour');
    assert.equal(JSON.parse(calls.at(-1)[1].body).message.android.notification.channel_id, 'reminders');
  });
  await test('only a removed app is forgotten: a wrong project or a fault is not', async () => {
    const sends = (status, body) => createAppSender(env, { log: quiet, fetchFn: async (url) => (url.includes('oauth2') ? answer(200, { access_token: 'T' }) : answer(status, body)) }).send(device, {});
    assert.equal(await sends(404, { error: { details: [{ errorCode: 'UNREGISTERED' }] } }), 'gone');
    assert.equal(await sends(404, { error: { status: 'NOT_FOUND' } }), 'failed'); assert.equal(await sends(503, {}), 'failed');
    assert.equal(await createAppSender(env, { log: quiet, fetchFn: async () => { throw new Error('offline'); } }).send(device, {}), 'failed');
  });
  await test('each device goes to its own sender', async () => {
    const web = { publicKey: 'k', send: async () => 'web' }, app = { send: async () => 'app' };
    assert.equal(joinSenders(null, null), null);
    const both = joinSenders(web, app); assert.deepEqual([both.publicKey, both.app, await both.send(device), await both.send({ endpoint: 'https://fcm.googleapis.com/x' })], ['k', true, 'app', 'web']);
    const one = joinSenders(null, app); assert.deepEqual([one.publicKey, one.app, await one.send({ endpoint: 'https://fcm.googleapis.com/x' })], [null, true, 'failed']);
  });

  const setup = (at, over = {}) => {
    const sent = [], db = { day: '', news: null }, clock = { at: Date.parse(at) };
    const store = { claimDay: async (d) => (db.day < d ? ((db.day = d), true) : false), lastNews: async () => db.news, saveNews: async (release, sentOn) => { db.news = { release, sentOn }; }, wanting: async () => ['ann', 'bob'], dailyAudience: async () => [], challengeAudience: async () => [], ...over };
    const make = () => createReminders({ store, notifier: { enabled: true, tell: async (ids, kind, m, o) => { assert.equal(o.quiet, true); sent.push([kind, ids.join(), m.body, m.url]); } }, releases: () => over.releases || [], dailyOn: over.dailyOn, now: () => clock.at, log: quiet });
    return { r: make(), make, sent, clock, db };
  };
  const player = (id, last, solved = []) => ({ id, last, solved });
  await test('once a day, between 16:00 and 20:00 in Berlin, also after a restart', async () => {
    const s = setup('2027-01-06T14:59:00Z', { dailyAudience: async () => [player('ann', '2027-01-05')] });
    await s.r.tick(); assert.equal(s.sent.length, 0, '15:59');
    s.clock.at += 60000; await s.r.tick(); await s.r.tick(); await s.make().tick(); assert.equal(s.sent.length, 1);
    s.clock.at = Date.parse('2027-01-07T19:00:00Z'); await s.r.tick(); assert.equal(s.sent.length, 1, '20:00 is too late');
    s.clock.at = Date.parse('2027-07-08T14:00:00Z'); await s.r.tick(); assert.equal(s.sent.length, 1, 'regulars only'); // summer time: 16:00
    assert.equal(s.db.day, '2027-07-08');
  });
  await test('the daily puzzle: every day for regulars with their streak, on Saturday for everybody', async () => {
    const dailyAudience = async () => [player('ann', '2027-01-05', ['2027-01-04', '2027-01-05']), player('bob', '2026-11-01'), player('cat', null)];
    const wed = setup('2027-01-06T16:00:00Z', { dailyAudience }); await wed.r.tick();
    assert.deepEqual(wed.sent.map((x) => x[1]), ['ann']); assert.match(wed.sent[0][2], /solved 2 days in a row/);
    const sat = setup('2027-01-09T16:00:00Z', { dailyAudience }); await sat.r.tick(); assert.equal(sat.sent.map((x) => x[1]).join(), 'ann,bob,cat');
    const off = setup('2027-01-09T16:00:00Z', { dailyAudience, dailyOn: () => false }); await off.r.tick(); assert.equal(off.sent.length, 0);
  });
  await test('news at most once a week, never old news, and one reminder a day for each player', async () => {
    const over = { releases: [{ date: '2027-01-08', title: 'Six new games' }], dailyAudience: async () => [player('ann', '2027-01-07'), player('dan', '2027-01-07')], challengeAudience: async () => ['bob'] };
    const s = setup('2027-01-10T16:00:00Z', over); await s.r.tick(); // a Sunday
    assert.deepEqual(s.sent.map((x) => [x[0], x[1]]), [['challenge', 'bob'], ['news', 'ann'], ['daily', 'dan']]);
    over.releases.unshift({ date: '2027-01-11', title: 'More' }); s.sent.length = 0;
    s.clock.at = Date.parse('2027-01-12T16:00:00Z'); await s.r.tick(); assert.ok(!s.sent.some((x) => x[0] === 'news'), 'two days later');
    s.clock.at = Date.parse('2027-01-18T16:00:00Z'); await s.r.tick(); assert.ok(s.sent.some((x) => x[0] === 'news' && x[2] === 'More'));
    const old = setup('2027-03-01T16:00:00Z', { releases: [{ date: '2027-01-08', title: 'Six new games' }] }); await old.r.tick(); assert.equal(old.sent.length, 0);
  });
  await test('the news comes from the file the page shows', () => {
    const list = releasesIn(read('public/whats-new-data.js')); assert.match(list[0].date, /^\d{4}-\d\d-\d\d$/); assert.ok(list[0].title.length > 5);
  });
  await test('the app asks nothing of Firebase before the player says yes, and the page cannot be sent anywhere else', () => {
    const manifest = read('android/app/src/main/AndroidManifest.xml'), java = read('android/app/src/main/java/com/playtableverse/app/AppNotifications.java');
    for (const [k, v] of [['firebase_messaging_auto_init_enabled', 'false'], ['firebase_messaging_installation_id_enabled', 'true'], ['firebase_analytics_collection_enabled', 'false']]) assert.match(manifest, new RegExp(`${k}" android:value="${v}"`));
    assert.doesNotMatch(read('android/app/build.gradle'), /firebase-analytics/);
    const place = new RegExp(/PLACE = Pattern\.compile\("([^"]+)"\)/.exec(java)[1]);
    for (const ok of ['/', '/#ABCDEF', '/#friends', '/#daily', '/#news', '/#challenge', '/#night=0b8f7c1e-1111-4222-8333-444455556666']) assert.match(ok, place);
    for (const bad of ['https://evil.example/', '//evil.example', '/api/auth/logout', "/#');alert(1)//", 'javascript:1']) assert.doesNotMatch(bad, place);
    assert.match(java, /if \(!onSite\(webView, appUrl\)\) return;/);
    assert.match(java, /unregister\(\)[\s\S]{0,120}FirebaseInstallations\.getInstance\(\)\.delete\(\)/, 'off deletes the ID at Google, as the privacy notice says');
    for (const id of ['play', 'reminders']) assert.ok(java.includes(`new NotificationChannel("${id}"`) && read('lib/appPush.js').includes(`'${id}'`));
    assert.ok(read('.gitignore').split('\n').includes('google-services.json'));
  });
  console.log(failed ? `${failed} failed` : 'app push: all passed');
  process.exit(failed ? 1 : 0);
})();
