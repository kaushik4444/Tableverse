'use strict';
/**
 * Notifications for the Android app, through Firebase Cloud Messaging (HTTP v1), without a dependency. A web view has no web push, so the
 * app registers with Firebase itself (android/.../AppNotifications.java) and the page hands its Firebase installation ID to this server.
 * Unlike web push, the text is not encrypted for the device: Google can read it. The privacy notice says so.
 *
 * Off unless FIREBASE_SERVICE_ACCOUNT holds the key file of the owner's Firebase project (docs/NOTIFICATIONS.md).
 */
const crypto = require('crypto');
const PREFIX = 'app:'; // push_subscriptions.endpoint of an app is app:<installation id>; it has no keys
const ID = /^[A-Za-z0-9_-]{16,64}$/;
const SCOPE = 'https://www.googleapis.com/auth/firebase.messaging', TOKEN_URL = 'https://oauth2.googleapis.com/token';
const b64 = (x) => Buffer.from(typeof x === 'string' ? x : JSON.stringify(x)).toString('base64url');

/** What the app's page sent, { app: 'android', id }, as a device for db/notify.js, or null. */
function cleanApp(s) {
  return s && typeof s === 'object' && s.app === 'android' && typeof s.id === 'string' && ID.test(s.id) ? { endpoint: PREFIX + s.id, p256dh: '', auth: '' } : null;
}

/** The sender for this server's settings, or null when they are missing or wrong (the app then offers no notifications). */
function createAppSender(env, { fetchFn = fetch, now = Date.now, log = console } = {}) {
  if (!env.FIREBASE_SERVICE_ACCOUNT) return null;
  let account, key;
  try {
    account = JSON.parse(env.FIREBASE_SERVICE_ACCOUNT);
    if (!/^[a-z0-9-]{4,40}$/.test(account.project_id || '') || !account.client_email) throw new Error('project_id or client_email is missing');
    key = crypto.createPrivateKey(account.private_key);
  } catch { log.error('[push] app notifications are off: FIREBASE_SERVICE_ACCOUNT is not a usable key file'); return null; } // never log its content
  const url = `https://fcm.googleapis.com/v1/projects/${account.project_id}/messages:send`;
  let pass = null; // { token, until } or the request that is fetching it: one token serves many messages
  async function fetchToken() {
    const iat = Math.floor(now() / 1000), body = `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64({ iss: account.client_email, scope: SCOPE, aud: TOKEN_URL, iat, exp: iat + 3600 })}`;
    const assertion = `${body}.${crypto.sign('RSA-SHA256', Buffer.from(body), key).toString('base64url')}`;
    const r = await fetchFn(TOKEN_URL, { method: 'POST', body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }), signal: AbortSignal.timeout(8000) });
    const out = await r.json();
    if (!r.ok || !out.access_token) throw new Error(`no access (${r.status})`);
    return { token: out.access_token, until: now() + Math.max(60, (out.expires_in || 3600) - 300) * 1000 };
  }
  async function token() {
    const have = pass && await pass;
    if (have && have.until > now()) return have.token;
    const mine = fetchToken();
    pass = mine;
    try { return (await mine).token; } catch (e) { if (pass === mine) pass = null; log.error('[push] Firebase: ' + e.message); throw e; }
  }
  /** Sends one message. Answers 'sent', 'gone' (the app was removed: forget it) or 'failed'. Never rejects. */
  async function send(device, message, { ttl = 3600, urgent = false, quiet = false } = {}) {
    try {
      const authorization = `Bearer ${await token()}`;
      const body = JSON.stringify({ message: {
        fid: device.endpoint.slice(PREFIX.length),
        notification: { title: String(message.title || 'Tableverse'), body: String(message.body || '') },
        data: { url: String(message.url || '/') },
        android: { priority: urgent ? 'HIGH' : 'NORMAL', ttl: `${ttl}s`, notification: { tag: String(message.tag || 'tableverse'), channel_id: quiet ? 'reminders' : 'play', icon: 'ic_notify', color: '#2D5A47' } },
      } });
      const r = await fetchFn(url, { method: 'POST', headers: { authorization, 'content-type': 'application/json' }, body, signal: AbortSignal.timeout(8000) });
      if (r.ok) return 'sent';
      if (r.status === 401) pass = null;
      // a wrong project also answers 404, so only Firebase's own word for a removed app forgets the device
      const why = await r.json().catch(() => ({})), codes = ((why.error || {}).details || []).map((d) => d && d.errorCode);
      if (codes.includes('UNREGISTERED')) return 'gone';
      log.error(`[push] Firebase refused a message (${r.status})`);
      return 'failed';
    } catch { return 'failed'; }
  }
  return { send };
}

/** One sender for browsers and the app; null when neither is set up. */
function joinSenders(web, app) {
  if (!web && !app) return null;
  return {
    publicKey: web ? web.publicKey : null, app: Boolean(app),
    send: async (device, message, opts) => { const s = device.endpoint.startsWith(PREFIX) ? app : web; return s ? s.send(device, message, opts) : 'failed'; },
  };
}

module.exports = { cleanApp, createAppSender, joinSenders };
