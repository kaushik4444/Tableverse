'use strict';
/**
 * Puts a signed app bundle into Google Play as a DRAFT release (Google Play Developer API v3). It never starts a rollout: you review the
 * draft in the Play Console and send it out there. Without extra packages: the service account signs its own token request.
 * Env: PLAY_SERVICE_ACCOUNT_JSON (the key file's content), TRACK (internal | alpha | production).
 */
const crypto = require('node:crypto');
const fs = require('node:fs');
const PACKAGE = 'com.playtableverse.app';
const TRACKS = ['internal', 'alpha', 'production'];
const API = `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${PACKAGE}`;
const UPLOAD = `https://androidpublisher.googleapis.com/upload/androidpublisher/v3/applications/${PACKAGE}`;

const b64 = (x) => Buffer.from(typeof x === 'string' ? x : JSON.stringify(x)).toString('base64url');
function assertion(account, now = Date.now()) {
  const iat = Math.floor(now / 1000);
  const body = `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64({ iss: account.client_email, scope: 'https://www.googleapis.com/auth/androidpublisher', aud: 'https://oauth2.googleapis.com/token', iat, exp: iat + 600 })}`;
  return `${body}.${crypto.sign('RSA-SHA256', Buffer.from(body), account.private_key).toString('base64url')}`;
}

async function upload({ bundle, account, track, version, fetchFn = fetch, log = console.log }) {
  if (!TRACKS.includes(track)) throw new Error('TRACK must be one of ' + TRACKS.join(', '));
  const call = async (what, url, init = {}) => {
    const r = await fetchFn(url, init);
    const out = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`${what} failed (${r.status}): ${(out.error && (out.error.message || out.error_description)) || 'no reason given'}`);
    return out;
  };
  const token = (await call('Signing in to Google Play', 'https://oauth2.googleapis.com/token', { method: 'POST', body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: assertion(account) }) })).access_token;
  const auth = { authorization: `Bearer ${token}` }, json = { ...auth, 'content-type': 'application/json' };
  const edit = await call('Opening an edit', `${API}/edits`, { method: 'POST', headers: json, body: '{}' });
  const sent = await call('Uploading the bundle', `${UPLOAD}/edits/${edit.id}/bundles?uploadType=media`, { method: 'POST', headers: { ...auth, 'content-type': 'application/octet-stream' }, body: bundle });
  const release = { name: `${version} (${sent.versionCode})`, versionCodes: [String(sent.versionCode)], status: 'draft' };
  await call('Making the draft', `${API}/edits/${edit.id}/tracks/${track}`, { method: 'PUT', headers: json, body: JSON.stringify({ track, releases: [release] }) });
  await call('Saving the draft', `${API}/edits/${edit.id}:commit`, { method: 'POST', headers: json });
  log(`Draft ${release.name} is in Google Play, track ${track}. Send it out in the Play Console.`);
  return release;
}
module.exports = { upload, assertion, PACKAGE, TRACKS };

if (require.main === module) {
  const e = process.env;
  Promise.resolve().then(() => {
    if (!e.PLAY_SERVICE_ACCOUNT_JSON) throw new Error('PLAY_SERVICE_ACCOUNT_JSON is not set in the google-play environment.');
    let account; try { account = JSON.parse(e.PLAY_SERVICE_ACCOUNT_JSON); } catch { throw new Error('PLAY_SERVICE_ACCOUNT_JSON is not a valid key file.'); }
    return upload({ bundle: fs.readFileSync(process.argv[2]), account, track: e.TRACK, version: require('../../mobile/version.json').version });
  }).catch((err) => { console.error('::error::' + err.message); process.exitCode = 1; });
}
