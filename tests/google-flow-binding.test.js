'use strict';
// The website's Google sign-in flow is bound to the browser that started it (login CSRF). No database and no
// network: the start and callback routes are driven directly with a fake response, and Google's exchange is a stub.
const assert = require('node:assert/strict');
const { createAuthRoutes } = require('../lib/authRoutes');

const CLIENT = 'test-client.apps.googleusercontent.com';
const exchanged = [];
const env = { GOOGLE_CLIENT_ID: CLIENT, GOOGLE_CLIENT_SECRET: 'test-secret-not-real', PUBLIC_APP_URL: 'https://example.test' };

function makeRoutes() {
  const exchanger = { exchange: async (code) => { exchanged.push(code); return 'id-token-for-' + code; } };
  // google.verify: returns the claims for the token; the nonce check is not what this test is about
  const googleVerifier = { verify: async (idToken) => ({ sub: 'g-' + idToken, email: 'x@example.com', emailVerified: true, name: 'X' }) };
  const sendJson = (res, status, body) => { res.statusCode = status; res.body = body; res.end(); };
  return createAuthRoutes({ env, production: false, trustProxy: false, emailSender: null, sendJson, sendText: () => {}, readJsonBody: async () => ({}), googleVerifier, googleExchanger: exchanger, googleAllowed: true });
}

function fakeRes() {
  return { headers: {}, statusCode: null, location: null, body: null,
    setHeader(k, v) { this.headers[k.toLowerCase()] = v; },
    getHeader(k) { return this.headers[k.toLowerCase()]; },
    writeHead(status, hdrs = {}) { this.statusCode = status; for (const [k, v] of Object.entries(hdrs)) { if (k.toLowerCase() === 'location') this.location = v; else this.setHeader(k, v); } },
    end() { this.ended = true; } };
}
const cookiesOf = (res) => [].concat(res.getHeader('set-cookie') || []);
const cookieValue = (res, name) => {
  for (const line of cookiesOf(res)) { const m = new RegExp('^' + name + '=([^;]*)').exec(line); if (m) return m[1]; }
  return null;
};
const req = (url, cookie) => ({ method: 'GET', url, headers: cookie ? { cookie } : {} });
let passed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n' + e.stack); process.exitCode = 1; }
}

(async () => {
  const { handle } = makeRoutes();
  const run = async (method, url, cookie) => {
    const res = fakeRes();
    await handle(req(url, cookie), res, url.split('?')[0]);
    return res;
  };
  const start = async (cookie) => {
    const res = await run('GET', '/api/auth/google/start?mode=login&client=web&remember=0', cookie);
    const url = new URL(res.body.url);
    return { res, state: url.searchParams.get('state'), bind: cookieValue(res, 'ct_gflow') };
  };

  await test('a website sign-in gets a browser-binding cookie with the authorization URL', async () => {
    const s = await start();
    assert.ok(s.bind && s.bind.length >= 30, 'ct_gflow is set');
    assert.match(cookiesOf(s.res).join(';'), /ct_gflow=[^;]+; Path=\/api\/auth\/google; Max-Age=600; HttpOnly; SameSite=Lax/);
    assert.ok(s.state, 'the URL carries the state');
  });

  await test('the callback with the cookie from the same browser settles the sign-in', async () => {
    const s = await start();
    const before = exchanged.length;
    const res = await run('GET', `/api/auth/google/callback?code=c1&state=${s.state}`, `ct_gflow=${s.bind}`);
    assert.equal(exchanged.length, before + 1, 'the code was exchanged');
    assert.doesNotMatch(res.location || '', /google=error&m=.*another%20browser|another\+browser/, 'not refused as a cross-browser sign-in');
  });

  await test('a callback from a different browser is refused and does not exchange the code', async () => {
    const s = await start();
    const before = exchanged.length;
    const res = await run('GET', `/api/auth/google/callback?code=c2&state=${s.state}`, 'ct_gflow=' + 'a'.repeat(32));
    assert.equal(exchanged.length, before, 'no code exchange for a state from another browser');
    assert.match(decodeURIComponent(res.location || ''), /started in another browser/);
  });

  await test('a callback with no binding cookie at all is refused', async () => {
    const s = await start();
    const before = exchanged.length;
    const res = await run('GET', `/api/auth/google/callback?code=c3&state=${s.state}`, null);
    assert.equal(exchanged.length, before);
    assert.match(decodeURIComponent(res.location || ''), /started in another browser/);
  });

  await test('the binding cookie is cleared on the callback and a state is single-use', async () => {
    const s = await start();
    const res = await run('GET', `/api/auth/google/callback?code=c4&state=${s.state}`, `ct_gflow=${s.bind}`);
    assert.match(cookiesOf(res).join(';'), /ct_gflow=; Path=\/api\/auth\/google; Max-Age=0/);
    const again = await run('GET', `/api/auth/google/callback?code=c4&state=${s.state}`, `ct_gflow=${s.bind}`);
    assert.match(decodeURIComponent(again.location || ''), /expired/, 'a reused state is refused');
  });

  await test('the app flow is not cookie-bound (its WebView cookies are not the system browser cookies)', async () => {
    const res = await run('GET', '/api/auth/google/start?mode=login&client=app&remember=0', null);
    assert.equal(cookieValue(res, 'ct_gflow'), null, 'no binding cookie for the app');
    assert.ok(new URL(res.body.url).searchParams.get('state'));
  });

  console.log(`\nGoogle flow binding: ${passed} checks passed`);
})().catch((e) => { console.error(e); process.exitCode = 1; });
