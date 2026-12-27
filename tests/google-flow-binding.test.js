'use strict';
// Google sign-in hardening, no database and no network: the browser-flow routes are driven with fake requests and responses.
// Covers PKCE, single-use validated state, the login-CSRF attack (a ticket obtained in another browser), the App Link return,
// assetlinks.json, and the fail-closed Android gate.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { createAuthRoutes } = require('../lib/authRoutes');

const CLIENT = 'test-client.apps.googleusercontent.com';
const FP = Array.from({ length: 32 }, (_, i) => (i * 7 % 256).toString(16).padStart(2, '0').toUpperCase()).join(':');
const verifiers = [];
const exchanger = {
  exchange: async (code, verifier) => { verifiers.push({ code, verifier }); return 'id-' + code; },
};
const googleVerifier = { verify: async (idToken) => ({ sub: 'g-' + idToken, email: 'x@example.com', emailVerified: true, name: 'X' }) };

function makeHandle(siteUrl, extraEnv = {}) {
  const env = { GOOGLE_CLIENT_ID: CLIENT, GOOGLE_CLIENT_SECRET: 'test-secret-not-real', PUBLIC_APP_URL: siteUrl, ...extraEnv };
  const sendJson = (res, status, body) => { res.statusCode = status; res.body = body; res.end(); };
  return createAuthRoutes({ env, production: false, trustProxy: false, emailSender: null, sendJson, sendText: () => {}, readJsonBody: async () => ({}), googleVerifier, googleExchanger: exchanger, googleAllowed: true }).handle;
}
function fakeRes() {
  return { headers: {}, statusCode: null, location: null, body: null, html: null,
    setHeader(k, v) { this.headers[k.toLowerCase()] = v; },
    getHeader(k) { return this.headers[k.toLowerCase()]; },
    writeHead(status, hdrs = {}) { this.statusCode = status; for (const [k, v] of Object.entries(hdrs)) { if (k.toLowerCase() === 'location') this.location = v; else this.setHeader(k, v); } },
    end(text) { this.ended = true; if (text) this.html = text; } };
}
const cookiesOf = (res) => [].concat(res.getHeader('set-cookie') || []);
const cookieValue = (res, name) => { for (const line of cookiesOf(res)) { const m = new RegExp('^' + name + '=([^;]*)').exec(line); if (m) return m[1]; } return null; };
const reasonOf = (res) => decodeURIComponent(cookieValue(res, 'tv_gerr') || ''); // why it failed: a short-lived cookie, not the address
const ticketIn = (res) => { const m = /\/api\/auth\/google\/ticket\?t=([A-Za-z0-9_-]+)/.exec(res.html || ''); return m ? m[1] : null; };
let passed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n' + e.stack); process.exitCode = 1; }
}
const call = async (handle, method, url, cookie) => {
  const res = fakeRes();
  await handle({ method, url, headers: cookie ? { cookie } : {} }, res, url.split('?')[0]);
  return res;
};

(async () => {
  const web = makeHandle('https://example.test');
  const appOn = makeHandle('https://playtableverse.com', { ANDROID_APP_SHA256: FP });
  const appOff = makeHandle('https://playtableverse.com'); // no fingerprint: Android sign-in stays off

  const start = async (handle, client = 'web') => {
    const res = await call(handle, 'GET', `/api/auth/google/start?mode=login&client=${client}&remember=0`);
    const url = new URL(res.body.url);
    return { res, state: url.searchParams.get('state'), challenge: url.searchParams.get('code_challenge'), bind: cookieValue(res, 'ct_gflow'), url };
  };

  await test('start sets a binding cookie and sends a PKCE S256 challenge, never the verifier', async () => {
    const s = await start(web);
    assert.ok(s.bind && s.bind.length >= 30, 'ct_gflow is set');
    assert.match(cookiesOf(s.res).join(';'), /ct_gflow=[^;]+; Path=\/api\/auth\/google; Max-Age=600; HttpOnly; SameSite=Lax/);
    assert.equal(s.url.searchParams.get('code_challenge_method'), 'S256');
    assert.match(s.challenge, /^[A-Za-z0-9_-]{43}$/);
    assert.equal(s.url.searchParams.has('code_verifier'), false);
  });

  await test('the callback exchanges with the verifier that matches the challenge (PKCE)', async () => {
    const s = await start(web);
    const before = verifiers.length;
    await call(web, 'GET', `/api/auth/google/callback?code=pk1&state=${s.state}`);
    const sent = verifiers[verifiers.length - 1];
    assert.equal(verifiers.length, before + 1);
    assert.equal(sent.code, 'pk1');
    assert.equal(crypto.createHash('sha256').update(sent.verifier).digest('base64url'), s.challenge, 'the verifier hashes to the challenge');
  });

  await test('a web callback needs no cookie and bounces to the ticket from this site, not by a Google redirect', async () => {
    const s = await start(web);
    const res = await call(web, 'GET', `/api/auth/google/callback?code=c-web&state=${s.state}`, null);
    assert.equal(res.statusCode, 200, 'an HTML page, so the next hop starts on this site');
    assert.equal(res.location, null);
    assert.match(res.headers['content-security-policy'], /default-src 'none'/);
    assert.ok(ticketIn(res), 'the page carries the one-time ticket');
  });

  await test('a state is single-use: a replayed or forged state exchanges nothing', async () => {
    const s = await start(web);
    await call(web, 'GET', `/api/auth/google/callback?code=c1&state=${s.state}`);
    const before = verifiers.length;
    const again = await call(web, 'GET', `/api/auth/google/callback?code=c1&state=${s.state}`);
    assert.equal(verifiers.length, before, 'a reused state does not reach the exchange');
    assert.match(reasonOf(again), /expired/);
    const junk = await call(web, 'GET', '/api/auth/google/callback?code=c2&state=../../etc');
    assert.equal(verifiers.length, before, 'a malformed state never reaches the store');
    assert.match(reasonOf(junk), /expired/);
  });

  await test('login CSRF: a ticket won in an attacker browser is refused in the victim browser', async () => {
    const attacker = await start(web);
    const victim = await start(web);
    // the attacker finishes Google with their own account, in their own browser: the callback page carries their ticket
    const atk = await call(web, 'GET', `/api/auth/google/callback?code=atk&state=${attacker.state}`, null);
    const attackerTicket = ticketIn(atk);
    assert.ok(attackerTicket);
    // the victim's browser (holding its own binding cookie) is sent to the attacker's ticket
    const redeemed = await call(web, 'GET', `/api/auth/google/ticket?t=${attackerTicket}`, `ct_gflow=${victim.bind}`);
    assert.doesNotMatch(cookiesOf(redeemed).join(';'), /ct_session=[^;]+/, 'no session is set');
    assert.match(reasonOf(redeemed), /another browser/);
    assert.equal(redeemed.location, '/?google=error', 'the address carries no words (a link made by anyone else cannot set the message)');
  });

  await test('a ticket redeemed with no binding cookie signs nobody in', async () => {
    const s = await start(web);
    const res = await call(web, 'GET', `/api/auth/google/callback?error=access_denied&state=${s.state}`, null);
    const t = ticketIn(res);
    const r = await call(web, 'GET', `/api/auth/google/ticket?t=${t}`, null);
    assert.match(reasonOf(r), /another browser/);
  });

  await test('the same browser that started the flow redeems its ticket (a cancelled sign-in reports that and nothing more)', async () => {
    const s = await start(web);
    const res = await call(web, 'GET', `/api/auth/google/callback?error=access_denied&state=${s.state}`, null);
    const r = await call(web, 'GET', `/api/auth/google/ticket?t=${ticketIn(res)}`, `ct_gflow=${s.bind}`);
    assert.match(reasonOf(r), /cancelled/);
    assert.doesNotMatch(cookiesOf(r).join(';'), /ct_gflow=;/, 'the binding cookie stays for another sign-in in this browser');
  });

  await test('a ticket opened in another browser is not used up: the browser that started it still signs in', async () => {
    const s = await start(web);
    const t = ticketIn(await call(web, 'GET', `/api/auth/google/callback?error=access_denied&state=${s.state}`, null));
    const other = await call(web, 'GET', `/api/auth/google/ticket?t=${t}`, 'ct_gflow=someone-else');
    assert.match(reasonOf(other), /another browser/);
    const mine = await call(web, 'GET', `/api/auth/google/ticket?t=${t}`, `ct_gflow=${s.bind}`);
    assert.match(reasonOf(mine), /cancelled/, 'the real browser still gets its result');
    const again = await call(web, 'GET', `/api/auth/google/ticket?t=${t}`, `ct_gflow=${s.bind}`);
    assert.match(reasonOf(again), /expired/, 'and the ticket works once');
  });

  await test('two sign-ins started in the same browser both finish', async () => {
    const first = await start(web);
    const res2 = await call(web, 'GET', '/api/auth/google/start?mode=login&client=web&remember=0', `ct_gflow=${first.bind}`);
    assert.equal(cookieValue(res2, 'ct_gflow'), first.bind, 'the browser keeps its binding');
    const second = new URL(res2.body.url).searchParams.get('state');
    const t1 = ticketIn(await call(web, 'GET', `/api/auth/google/callback?error=access_denied&state=${first.state}`, null));
    const t2 = ticketIn(await call(web, 'GET', `/api/auth/google/callback?error=access_denied&state=${second}`, null));
    assert.match(reasonOf(await call(web, 'GET', `/api/auth/google/ticket?t=${t2}`, `ct_gflow=${first.bind}`)), /cancelled/);
    assert.match(reasonOf(await call(web, 'GET', `/api/auth/google/ticket?t=${t1}`, `ct_gflow=${first.bind}`)), /cancelled/, 'the first tab is not refused');
  });

  await test('the Android app: its callback returns a verified App Link to the app-return page, never a custom scheme', async () => {
    const s = await start(appOn, 'app');
    assert.equal(s.bind, cookieValue(s.res, 'ct_gflow'), 'the WebView receives its own binding cookie');
    const res = await call(appOn, 'GET', `/api/auth/google/callback?code=app1&state=${s.state}`, null);
    assert.equal(res.statusCode, 302);
    const loc = new URL(res.location);
    assert.equal(loc.origin + loc.pathname, 'https://playtableverse.com/api/auth/google/app-return');
    assert.match(loc.searchParams.get('t'), /^[A-Za-z0-9_-]{43}$/);
    assert.doesNotMatch(res.location, /^tableverse:/);
  });

  await test('the app ticket is redeemed by its WebView, which holds the binding cookie', async () => {
    const s = await start(appOn, 'app');
    const res = await call(appOn, 'GET', `/api/auth/google/callback?error=access_denied&state=${s.state}`, null);
    const t = new URL(res.location).searchParams.get('t');
    const ok = await call(appOn, 'GET', `/api/auth/google/ticket?t=${t}`, `ct_gflow=${s.bind}`);
    assert.match(reasonOf(ok), /cancelled/);
  });

  await test('the app return page is served and the App Link file lists the release fingerprint', async () => {
    const page = await call(appOn, 'GET', '/api/auth/google/app-return?t=x', null);
    assert.equal(page.statusCode, 200);
    assert.match(page.html, /Finish signing in in the Tableverse app/);
    const links = await call(appOn, 'GET', '/.well-known/assetlinks.json', null);
    assert.equal(links.statusCode, 200);
    const body = JSON.parse(links.html || links.body || 'null') || links.body;
    const entry = (body || [])[0];
    assert.equal(entry.target.package_name, 'com.playtableverse.app');
    assert.deepEqual(entry.target.sha256_cert_fingerprints, [FP]);
    assert.deepEqual(entry.relation, ['delegate_permission/common.handle_all_urls']);
  });

  await test('Android sign-in stays off until every setting is present (fail closed)', async () => {
    const r1 = await call(appOff, 'GET', '/api/auth/google/start?mode=login&client=app&remember=0', null);
    assert.equal(r1.statusCode === 200 ? 'on' : 'off', 'off', 'the app cannot start a flow without a fingerprint');
    assert.equal((await call(appOff, 'GET', '/.well-known/assetlinks.json', null)).statusCode, 404);
    assert.equal((await call(appOff, 'GET', '/api/auth/google/app-return', null)).statusCode, 404);
    const bad = makeHandle('https://playtableverse.com', { ANDROID_APP_SHA256: 'NOT-A-FINGERPRINT' });
    assert.equal((await call(bad, 'GET', '/.well-known/assetlinks.json', null)).statusCode, 404, 'a malformed fingerprint is ignored entirely');
    const other = makeHandle('https://staging.example.test', { ANDROID_APP_SHA256: FP });
    assert.equal((await call(other, 'GET', '/.well-known/assetlinks.json', null)).statusCode, 404, 'a site on another host cannot be verified for the app');
    const http = makeHandle('http://playtableverse.com', { ANDROID_APP_SHA256: FP });
    assert.equal((await call(http, 'GET', '/.well-known/assetlinks.json', null)).statusCode, 404, 'plain http is refused');
  });

  console.log(`\nGoogle flow hardening: ${passed} checks passed`);
})().catch((e) => { console.error(e); process.exitCode = 1; });
