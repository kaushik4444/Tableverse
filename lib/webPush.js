'use strict';
/**
 * Web push without a dependency: the message is encrypted for one browser (RFC 8291, aes128gcm) and the request is signed with this
 * server's own key pair (VAPID, RFC 8292). The push service in between (Google, Mozilla, Apple, Microsoft) cannot read the message.
 *
 * Off unless VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY and VAPID_SUBJECT are set (make a pair with: npm run push:keys).
 */
const crypto = require('crypto');
const https = require('https');

const b64 = (buf) => Buffer.from(buf).toString('base64url');
const raw = (s) => Buffer.from(String(s || ''), 'base64url');
const hkdf = (salt, ikm, info, len) => Buffer.from(crypto.hkdfSync('sha256', ikm, salt, info, len));

// The browser chooses the address, so only the known push services are ever called: a made-up address could point inside our own network.
// (jmt17.google.com is Google's as well: Chromium builds without the Chrome brand, and early Chrome versions, are given addresses there.)
const HOSTS = [/^(fcm\.googleapis|jmt17\.google)\.com$/, /^([a-z0-9-]+\.)*push\.services\.mozilla\.com$/, /^([a-z0-9-]+\.)*push\.apple\.com$/, /^([a-z0-9-]+\.)*notify\.windows\.com$/];

/** A subscription as the browser gave it, checked, or null. */
function cleanSubscription(s) {
  if (!s || typeof s !== 'object' || typeof s.endpoint !== 'string' || s.endpoint.length > 1000 || !s.keys) return null;
  let u; try { u = new URL(s.endpoint); } catch { return null; }
  if (u.protocol !== 'https:' || u.port || u.username || u.password || !HOSTS.some((h) => h.test(u.hostname))) return null;
  const p256dh = raw(s.keys.p256dh), auth = raw(s.keys.auth);
  if (p256dh.length !== 65 || p256dh[0] !== 4 || auth.length !== 16) return null;
  return { endpoint: u.href, p256dh: b64(p256dh), auth: b64(auth) };
}

/** The encrypted body for one browser. `fixed` (the sender's key and the salt) is for the test against the RFC's own example. */
function encrypt(text, { p256dh, auth }, fixed = {}) {
  const ua = raw(p256dh), ecdh = crypto.createECDH('prime256v1');
  if (fixed.privateKey) ecdh.setPrivateKey(raw(fixed.privateKey)); else ecdh.generateKeys();
  const as = ecdh.getPublicKey(), salt = fixed.salt ? raw(fixed.salt) : crypto.randomBytes(16);
  const ikm = hkdf(raw(auth), ecdh.computeSecret(ua), Buffer.concat([Buffer.from('WebPush: info\0'), ua, as]), 32);
  const key = hkdf(salt, ikm, Buffer.from('Content-Encoding: aes128gcm\0'), 16), nonce = hkdf(salt, ikm, Buffer.from('Content-Encoding: nonce\0'), 12);
  const c = crypto.createCipheriv('aes-128-gcm', key, nonce);
  const body = Buffer.concat([c.update(Buffer.concat([Buffer.from(text), Buffer.from([2])])), c.final(), c.getAuthTag()]);
  const size = Buffer.alloc(4); size.writeUInt32BE(4096);
  return Buffer.concat([salt, size, Buffer.from([as.length]), as, body]);
}

/** A new key pair, in the form the settings take. */
function makeKeys() {
  const e = crypto.createECDH('prime256v1'); e.generateKeys();
  const d = e.getPrivateKey(); // a leading zero is left out by Node: put it back
  return { publicKey: b64(e.getPublicKey()), privateKey: b64(Buffer.concat([Buffer.alloc(32 - d.length), d])) };
}

/** The sender for this server's settings, or null when they are missing or wrong (push is then off). */
function createSender(env, { request = https.request, now = Date.now, log = console } = {}) {
  const pub = raw(env.VAPID_PUBLIC_KEY), priv = raw(env.VAPID_PRIVATE_KEY), subject = String(env.VAPID_SUBJECT || '');
  if (!env.VAPID_PUBLIC_KEY && !env.VAPID_PRIVATE_KEY) return null;
  let key = null;
  try {
    if (pub.length !== 65 || priv.length !== 32 || !/^(mailto:.+@.+|https:\/\/.+)$/.test(subject)) throw new Error('a key or the subject has the wrong form');
    const e = crypto.createECDH('prime256v1'); e.setPrivateKey(priv);
    if (!e.getPublicKey().equals(pub)) throw new Error('the two keys are not a pair');
    key = crypto.createPrivateKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', d: b64(priv), x: b64(pub.subarray(1, 33)), y: b64(pub.subarray(33)) } });
  } catch (err) { log.error(`[push] notifications are off: VAPID settings are not usable (${err.message})`); return null; }
  const passes = new Map(); // push service -> { header, until }: one signature serves many messages
  function pass(origin) {
    const have = passes.get(origin);
    if (have && have.until > now()) return have.header;
    const exp = Math.floor(now() / 1000) + 12 * 3600;
    const head = `${b64(JSON.stringify({ typ: 'JWT', alg: 'ES256' }))}.${b64(JSON.stringify({ aud: origin, exp, sub: subject }))}`;
    const header = `vapid t=${head}.${b64(crypto.sign('sha256', Buffer.from(head), { key, dsaEncoding: 'ieee-p1363' }))}, k=${b64(pub)}`;
    passes.set(origin, { header, until: now() + 11 * 3600 * 1000 });
    return header;
  }
  /** Sends one message. Answers 'sent', 'gone' (the browser gave the subscription up: forget it) or 'failed'. Never rejects. */
  function send(sub, message, { ttl = 3600, topic = '', urgent = false } = {}) {
    return new Promise((resolve) => {
      try {
        const u = new URL(sub.endpoint), body = encrypt(JSON.stringify(message), sub);
        const headers = { authorization: pass(u.origin), 'content-encoding': 'aes128gcm', 'content-type': 'application/octet-stream', 'content-length': body.length, ttl: String(ttl), urgency: urgent ? 'high' : 'normal', ...(topic ? { topic } : {}) };
        const req = request(u, { method: 'POST', timeout: 8000, headers }, (res) => { res.resume(); resolve(res.statusCode >= 200 && res.statusCode < 300 ? 'sent' : res.statusCode === 404 || res.statusCode === 410 ? 'gone' : 'failed'); });
        req.on('timeout', () => req.destroy(new Error('timeout'))); req.on('error', () => resolve('failed'));
        req.end(body);
      } catch { resolve('failed'); }
    });
  }
  return { publicKey: b64(pub), send };
}

module.exports = { cleanSubscription, encrypt, makeKeys, createSender };
