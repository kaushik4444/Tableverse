'use strict';
// App releases: started by hand, from main, with approval, never with a key in the open, and only ever a draft in Google Play.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { check } = require('../scripts/release/app-preflight');
const { tagName, VERSION } = require('../scripts/release/app-tag');
const { upload } = require('../scripts/release/play-upload');
const read = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');

(async () => {
  const env = (status, body) => async () => ({ status, ok: status < 400, json: async () => body });
  const at = { environment: 'google-play', ref: 'refs/heads/main', repo: 'o/r', token: 't' };
  assert.match(await check({ ...at, ref: 'refs/heads/feature' }), /from main/);
  assert.match(await check({ ...at, fetchFn: env(404, {}) }), /does not exist yet/);
  assert.match(await check({ ...at, fetchFn: env(200, { protection_rules: [] }) }), /no required reviewer/, 'an unprotected environment stops the release');
  assert.match(await check({ ...at, fetchFn: env(200, { protection_rules: [{ type: 'required_reviewers', reviewers: [] }] }) }), /no required reviewer/);
  assert.equal(await check({ ...at, fetchFn: env(200, { protection_rules: [{ type: 'required_reviewers', reviewers: [{ type: 'User' }] }] }) }), null);

  assert.match(JSON.parse(read('mobile/version.json')).version, VERSION);
  assert.equal(tagName('android', '1.0.0', new Date('2026-12-31T12:30:00Z')), 'app-android-v1.0.0-263651230');
  assert.equal(tagName('android', '1.0.0', new Date(), '263651914'), 'app-android-v1.0.0-263651914', 'the tag carries the number of the build');
  assert.throws(() => tagName('ios', '1.0'), /version/);

  // Google Play: every upload needs a higher version code than the last (263651913, run 3), at most 2,100,000,000, and a local build takes none
  const release = read('.github/workflows/android-release.yml'), start = Number((release.match(/code=\$\(\((\d+) \+ GITHUB_RUN_NUMBER\)\)/) || [])[1]);
  assert.ok(start + 4 > 263651913 && start + 1e6 < 2100000000, 'run 4 is above everything uploaded before');
  assert.ok(release.indexOf('TV_BUILD_NUMBER=$code') < release.indexOf('bundleRelease'), 'set before the build');
  assert.match(read('android/app/build.gradle'), /System\.getenv\('TV_BUILD_NUMBER'\) \?: '1'\)\.toInteger\(\)/);
  assert.match(read('android/app/src/main/AndroidManifest.xml'), /android\.hardware\.microphone" android:required="false"/, 'devices without a microphone can install it');

  const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } });
  const calls = [];
  const google = async (url, init) => {
    calls.push([init.method, url.replace(/^https:\/\/[^/]+/, ''), init.body]);
    const body = url.includes('/token') ? { access_token: 'T' } : url.endsWith('/edits') ? { id: 'E1' } : url.includes('/bundles') ? { versionCode: 263651230 } : {};
    return { ok: true, status: 200, json: async () => body };
  };
  const account = { client_email: 'x@y.test', private_key: privateKey };
  const out = await upload({ bundle: Buffer.from('aab'), account, track: 'internal', version: '1.0.0', fetchFn: google, log: () => {} });
  assert.deepEqual(out, { name: '1.0.0 (263651230)', versionCodes: ['263651230'], status: 'draft' }, 'a draft, never a rollout');
  assert.match(calls.at(-1)[1], /edits\/E1:commit$/);
  await assert.rejects(upload({ bundle: Buffer.from(''), account, track: 'beta!', version: '1.0.0', fetchFn: google }), /TRACK/);
  await assert.rejects(upload({ bundle: Buffer.from(''), account, track: 'internal', version: '1.0.0', fetchFn: async () => ({ ok: false, status: 403, json: async () => ({ error: { message: 'no access' } }) }) }), /403.*no access/);

  for (const [file, environment] of [['android-release', 'google-play'], ['ios-release', 'app-store']]) {
    const y = read(`.github/workflows/${file}.yml`);
    assert.match(y, /on:\n  workflow_dispatch:/); assert.doesNotMatch(y, /schedule:|push:|pull_request:/, file + ' is started by hand only');
    assert.match(y, new RegExp(`environment: ${environment}\\n`)); assert.match(y, new RegExp(`app-preflight\\.js ${environment}`)); assert.match(y, /needs: preflight/);
  }
  assert.doesNotMatch(read('.github/workflows/mobile-ci.yml'), /secrets\./, 'the pull request build needs no secret');
  const nightly = read('.github/workflows/daily-release.yml');
  assert.match(nightly, /STOP_BEFORE_MERGE: 'true'/); assert.match(nightly, /if: needs\.check\.outputs\.outcome == 'ready'[\s\S]*environment: production\n/);
  for (const p of ['*.jks', '*.keystore', 'keystore.properties', '*.p8', '*.mobileprovision']) assert.ok(read('.gitignore').split('\n').includes(p), p + ' can never be committed');
  console.log('app releases: ok');
})().catch((e) => { console.error(e); process.exitCode = 1; });
