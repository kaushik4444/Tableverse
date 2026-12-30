'use strict';
// The files that let invite links open in the phone apps: right content, and off unless every value is right.
const assert = require('node:assert/strict');
const links = require('../lib/appLinks');
const FP = Array(32).fill('AB').join(':');
const on = { PUBLIC_APP_URL: 'https://playtableverse.com', ANDROID_APP_SHA256: `${FP}, ${FP.toLowerCase()}`, APPLE_TEAM_ID: 'A1B2C3D4E5' };

const a = JSON.parse(links.file('/.well-known/assetlinks.json', on));
assert.equal(a[0].target.package_name, 'com.playtableverse.app');
assert.deepEqual(a[0].target.sha256_cert_fingerprints, [FP, FP], 'the upload key and the Play key can both be listed');
const i = JSON.parse(links.file('/.well-known/apple-app-site-association', on));
assert.deepEqual(i.applinks.details[0].appIDs, ['A1B2C3D4E5.com.playtableverse.app']);
assert.deepEqual(i.applinks.details[0].components.map((c) => c['/']), ['/play/*'], 'only invites and game pages open in the app');
assert.deepEqual(i.webcredentials.apps, ['A1B2C3D4E5.com.playtableverse.app']);

for (const [why, env] of [['nothing set', {}], ['another host', { ...on, PUBLIC_APP_URL: 'https://staging.example.test' }], ['plain http', { ...on, PUBLIC_APP_URL: 'http://playtableverse.com' }], ['malformed', { ...on, ANDROID_APP_SHA256: `${FP},nope`, APPLE_TEAM_ID: 'short' }]]) {
  assert.equal(links.file('/.well-known/assetlinks.json', env), null, 'Android: ' + why);
  assert.equal(links.file('/.well-known/apple-app-site-association', env), null, 'Apple: ' + why);
}
assert.equal(links.file('/.well-known/security.txt', on), null);
console.log('app links: ok');
