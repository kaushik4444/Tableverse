'use strict';
require('./helpers/env');
// Google sign-in end to end on a real PostgreSQL and a real HTTP server: the browser flow (website), the Android App Link flow,
// linking, the login-CSRF attack, and trusted-device retirement. Google's token endpoint and key signature are stubbed; everything
// else (cookies, redirects, tickets, sessions, devices) is the production code. Runs only with TEST_DATABASE_URL.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const testdb = require('./helpers/testdb');
const { registerAndVerify } = require('./helpers/auth');

const FP = Array.from({ length: 32 }, (_, i) => (i * 11 % 256).toString(16).padStart(2, '0').toUpperCase()).join(':');
const SITE = 'https://playtableverse.com';
let passed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n' + e.stack); process.exitCode = 1; }
}
const rnd = () => crypto.randomBytes(4).toString('hex');

// A tiny browser: a cookie jar, no redirects followed (the test reads each hop), and the server's HTML hop is followed by hand.
function browser(port) {
  const jar = new Map();
  const cookieHeader = () => [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
  const store = (res) => { for (const line of res.headers.getSetCookie ? res.headers.getSetCookie() : []) { const m = /^([^=]+)=([^;]*)/.exec(line); if (m) { if (/Max-Age=0/.test(line) || m[2] === '') jar.delete(m[1]); else jar.set(m[1], m[2]); } } };
  return {
    jar,
    async get(url, opts = {}) {
      const res = await fetch(`http://127.0.0.1:${port}${url}`, { redirect: 'manual', headers: { cookie: cookieHeader(), ...(opts.headers || {}) } });
      store(res);
      // why a sign-in failed: the server sends it in a short-lived cookie with this response, never in the address
      const gerr = (res.headers.getSetCookie ? res.headers.getSetCookie() : []).map((l) => /^tv_gerr=([^;]*)/.exec(l)).find(Boolean);
      return { status: res.status, location: res.headers.get('location'), reason: gerr ? decodeURIComponent(gerr[1]) : '', text: res.status === 200 ? await res.text() : '' };
    },
    async json(method, url, body, headers = {}) {
      const res = await fetch(`http://127.0.0.1:${port}${url}`, { method, redirect: 'manual', headers: { 'content-type': 'application/json', cookie: cookieHeader(), ...headers }, body: body ? JSON.stringify(body) : undefined });
      store(res);
      return { status: res.status, json: await res.json().catch(() => ({})) };
    },
  };
}
const ticketIn = (html) => { const m = /\/api\/auth\/google\/ticket\?t=([A-Za-z0-9_-]+)/.exec(html || ''); return m ? m[1] : null; };
const appTicketIn = (loc) => new URL(loc).searchParams.get('t');

(async () => {
  const t = await testdb.create();
  process.env.MATCH_SPOOL_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'tv-googleint-'));
  process.env.DATABASE_URL = t.url;
  process.env.GOOGLE_CLIENT_ID = 'test-client.apps.googleusercontent.com';
  process.env.GOOGLE_CLIENT_SECRET = 'test-secret-not-real';
  process.env.PUBLIC_APP_URL = SITE;
  process.env.ANDROID_APP_SHA256 = FP;
  try {
    // The stubs: Google's exchange returns the sub that the code names; the verifier checks nothing but the stubbed claims.
    const sentVerifiers = [];
    const exchanger = { exchange: async (code, verifier) => { sentVerifiers.push(verifier); return 'idt:' + code; } };
    const verifier = { verify: async (idToken) => { const sub = idToken.slice(4); return { sub, email: sub + '@example.com', emailVerified: true, name: 'G ' + sub }; } };
    const { start } = require('../server');
    const dbAuth = require('../db/auth');
    const { linkGoogle } = require('../db/authGoogle');
    const x = await t.client();
    const q = async (sql, params) => (await x.query(sql, params)).rows;
    const srv = await start({ port: 0, trustProxy: false, absentMs: 60000, maxMsgsPerSec: Infinity, matchLog: { log() {}, warn() {}, error() {} }, googleVerifier: verifier, googleExchanger: exchanger });
    assert.equal(srv.database.mode, 'postgres');

    const account = async (label) => {
      const username = ('gi' + label + rnd()).slice(0, 24);
      const r = await registerAndVerify(srv.port, { email: `${username}@example.com`, username, exactUsername: true, displayName: 'Gi' + label });
      const row = (await q('SELECT id FROM players WHERE username = $1', [username]))[0];
      return { id: row.id, username, session: r.browser.cookies.get('ct_session') };
    };

    // Two accounts, each with its Google identity linked (the Google sign-in itself is then the "known identity" path).
    const subA = 'subA-' + rnd();
    const subB = 'subB-' + rnd();
    const A = await account('a');
    const B = await account('b');
    await linkGoogle(A.id, { sub: subA, email: subA + '@example.com', emailVerified: true, name: 'A' });
    await linkGoogle(B.id, { sub: subB, email: subB + '@example.com', emailVerified: true, name: 'B' });

    // Signs a browser in with Google by hand: start, the Google callback (a server page or redirect), then the ticket.
    async function googleSignIn(b, { sub, client = 'web', remember = false }) {
      const s = await b.json('GET', `/api/auth/google/start?mode=login&client=${client}&remember=${remember ? 1 : 0}`);
      assert.equal(s.status, 200, 'start succeeds');
      const state = new URL(s.json.url).searchParams.get('state');
      const cb = await fetch(`http://127.0.0.1:${srv.port}/api/auth/google/callback?code=${sub}&state=${state}`, { redirect: 'manual' });
      if (client === 'app') return { ticket: appTicketIn(cb.headers.get('location')), location: cb.headers.get('location') };
      return { ticket: ticketIn(await cb.text()) };
    }

    await test('website: a Google sign-in on a browser with a remembered device retires the old device and its sessions (A then B)', async () => {
      const web = browser(srv.port);
      // A signs in and asks to be remembered on this browser
      const a = await googleSignIn(web, { sub: subA, remember: true });
      const r1 = await web.get(`/api/auth/google/ticket?t=${a.ticket}`);
      assert.equal(r1.location, '/?google=signedin');
      const deviceA = web.jar.get('ct_device');
      assert.ok(deviceA, 'a trusted device is set for A');
      const hA = dbAuth.hashToken(deviceA);
      assert.equal((await q('SELECT revoked_at FROM auth_devices WHERE token_hash = $1', [hA]))[0].revoked_at, null, 'A device is active');
      // B signs in on the same browser: the device A trusted is retired, along with the session started from it
      const b = await googleSignIn(web, { sub: subB, remember: true });
      const r2 = await web.get(`/api/auth/google/ticket?t=${b.ticket}`);
      assert.equal(r2.location, '/?google=signedin');
      assert.notEqual(web.jar.get('ct_device'), deviceA, 'a new device for B');
      assert.ok((await q('SELECT revoked_at FROM auth_devices WHERE token_hash = $1', [hA]))[0].revoked_at, 'A device is retired');
      const sessA = await q('SELECT COUNT(*)::int AS n FROM auth_sessions WHERE player_id = $1 AND revoked_at IS NULL', [A.id]);
      assert.equal(sessA[0].n, 0, 'the session started from that device is ended');
    });

    await test('website: the sign-in is a same-site page hop (not a Google redirect) so trusted-device cookies travel with it', async () => {
      const web = browser(srv.port);
      const s = await web.json('GET', '/api/auth/google/start?mode=login&client=web&remember=0');
      const state = new URL(s.json.url).searchParams.get('state');
      const cb = await fetch(`http://127.0.0.1:${srv.port}/api/auth/google/callback?code=${subB}&state=${state}`, { redirect: 'manual' });
      assert.equal(cb.status, 200, 'the callback answers with a page on this site');
      assert.equal(cb.headers.get('location'), null);
    });

    await test('login CSRF over HTTP: a ticket won with the attacker account is refused in the victim browser (no session)', async () => {
      const attacker = browser(srv.port);
      const victim = browser(srv.port);
      const atk = await googleSignIn(attacker, { sub: subB });  // the attacker's own Google account
      await victim.json('GET', '/api/auth/google/start?mode=login&client=web&remember=0'); // the victim starts a sign-in of its own
      const r = await victim.get(`/api/auth/google/ticket?t=${atk.ticket}`);
      assert.match(r.reason, /another browser/);
      assert.equal(victim.jar.get('ct_session'), undefined, 'the victim is not signed in as the attacker');
      // a refused try does not use the ticket up (so a leaked address cannot spoil a real sign-in); it still works only once,
      // and only in the browser that started it
      const own = await attacker.get(`/api/auth/google/ticket?t=${atk.ticket}`);
      assert.equal(own.reason, '', 'the browser that started it still redeems it');
      assert.ok(attacker.jar.get('ct_session'), 'the attacker is signed in to their own account, in their own browser');
      const again = await attacker.get(`/api/auth/google/ticket?t=${atk.ticket}`);
      assert.match(again.reason, /expired/, 'the ticket is single-use');
    });

    await test('linking: a signed-in account with no Google identity links one from its browser; a Google account held elsewhere is refused', async () => {
      const C = await account('c'); // no Google identity yet
      const subC = 'subC-' + rnd();
      const web = browser(srv.port);
      web.jar.set('ct_session', C.session); // C's own live session from its registration
      const s = await web.json('GET', '/api/auth/google/start?mode=link&client=web&remember=0');
      assert.equal(s.status, 200, 'linking starts for the signed-in account');
      const cb = await fetch(`http://127.0.0.1:${srv.port}/api/auth/google/callback?code=${subC}&state=${new URL(s.json.url).searchParams.get('state')}`, { redirect: 'manual' });
      const r = await web.get(`/api/auth/google/ticket?t=${ticketIn(await cb.text())}`);
      assert.equal(r.location, '/?google=linked');
      assert.equal((await q("SELECT COUNT(*)::int AS n FROM auth_identities WHERE player_id = $1 AND provider = 'google'", [C.id]))[0].n, 1);
      // B (already linked to subB) cannot take subC, and A cannot take a second identity either
      const bweb = browser(srv.port);
      const bIn = await googleSignIn(bweb, { sub: subB });
      assert.equal((await bweb.get(`/api/auth/google/ticket?t=${bIn.ticket}`)).location, '/?google=signedin');
      const s2 = await bweb.json('GET', '/api/auth/google/start?mode=link&client=web&remember=0');
      const cb2 = await fetch(`http://127.0.0.1:${srv.port}/api/auth/google/callback?code=${subC}&state=${new URL(s2.json.url).searchParams.get('state')}`, { redirect: 'manual' });
      const blocked = await bweb.get(`/api/auth/google/ticket?t=${ticketIn(await cb2.text())}`);
      assert.match(blocked.reason, /already|different|linked/i, 'a Google account held by another account is refused');
      assert.equal((await q("SELECT COUNT(*)::int AS n FROM auth_identities WHERE provider = 'google' AND provider_user_id = $1", [subC]))[0].n, 1, 'still held by C only');
    });

    for (const client of ['web', 'app']) await test(`deleting a Google account on Google's own page (${client}): opening the address deletes nothing, the button does, once, for the right person`, async () => {
      const D = await account('d' + client), sub = 'subD-' + rnd();
      await linkGoogle(D.id, { sub, email: sub + '@example.com', emailVerified: true, name: 'D' });
      const there = async () => (await q('SELECT COUNT(*)::int AS n FROM players WHERE id = $1', [D.id]))[0].n;
      const confirm = async (b, as) => {
        const s = await b.json('GET', `/api/auth/google/start?mode=delete&client=${client}&remember=0`); assert.equal(s.status, 200, JSON.stringify(s.json));
        const cb = await fetch(`http://127.0.0.1:${srv.port}/api/auth/google/callback?code=${as}&state=${new URL(s.json.url).searchParams.get('state')}`, { redirect: 'manual' });
        return b.get(`/api/auth/google/ticket?t=${client === 'app' ? appTicketIn(cb.headers.get('location')) : ticketIn(await cb.text())}`);
      };
      const nobody = browser(srv.port);
      assert.equal((await nobody.json('GET', `/api/auth/google/start?mode=delete&client=${client}`)).status, 401, 'only for somebody who is signed in');
      const b = browser(srv.port); b.jar.set('ct_session', D.session);
      const csrf = (await b.json('GET', '/api/auth/csrf')).json.csrfToken;
      const press = () => b.json('POST', '/api/me/delete-account', { google: true }, { 'x-csrf-token': csrf });
      assert.equal((await press()).status, 401, 'not without Google');
      assert.equal((await confirm(b, 'somebodyElse-' + rnd())).location, '/?google=delete');
      assert.equal((await press()).status, 403, 'another Google account does not count');
      assert.equal((await confirm(b, sub)).location, '/?google=delete');
      assert.equal(await there(), 1, 'coming back from Google deletes nothing');
      const gone = await press(); assert.equal(gone.status, 200, JSON.stringify(gone.json));
      assert.equal(await there(), 0);
    });

    await test('a guest who signs up with Google keeps their player, so their games and coins stay', async () => {
      const b = browser(srv.port), sub = 'subG-' + rnd(), name = 'gg' + rnd().slice(0, 12).toLowerCase().replace(/[^a-z0-9]/g, 'x');
      const g = await require('../db/players').createAnonymousPlayer({ displayName: 'Guest Gil', ttlHours: 24 });
      b.jar.set('ct_session', g.rawToken);
      const { ticket } = await googleSignIn(b, { sub });
      assert.equal((await b.get(`/api/auth/google/ticket?t=${ticket}`)).location, '/?google=signup');
      const csrf = (await b.json('GET', '/api/auth/csrf')).json.csrfToken;
      const done = await b.json('POST', '/api/auth/google/signup', { username: name, displayName: 'Gil', adultConfirmed: true }, { 'x-csrf-token': csrf });
      assert.equal(done.status, 200, JSON.stringify(done.json));
      assert.deepEqual(await q('SELECT username, display_name, is_anonymous FROM players WHERE id = $1', [g.player.id]), [{ username: name, display_name: 'Gil', is_anonymous: false }]);
      assert.equal((await q("SELECT player_id FROM auth_identities WHERE provider_user_id = $1", [sub]))[0].player_id, g.player.id);
      const s = (await b.json('GET', '/api/auth/session')).json; assert.equal(s.player.id, g.player.id); assert.equal(s.isGuest, false);
    });

    await test('Android: the App Link return signs the WebView in, and a ticket that went to another WebView is refused', async () => {
      const appWeb = browser(srv.port); // the app's WebView: it starts the flow and redeems the ticket
      const appAtk = browser(srv.port); // a WebView on another device
      const a = await googleSignIn(appWeb, { sub: subB, client: 'app', remember: false });
      assert.match(a.location, /^https:\/\/playtableverse\.com\/api\/auth\/google\/app-return\?t=/);
      const other = await googleSignIn(appAtk, { sub: subB, client: 'app' });
      const r = await appWeb.get(`/api/auth/google/ticket?t=${other.ticket}`);
      assert.match(r.reason, /another browser/, 'a ticket from another WebView is refused here');
      const ok = await appWeb.get(`/api/auth/google/ticket?t=${a.ticket}`);
      assert.equal(ok.location, '/?google=signedin');
      assert.ok(appWeb.jar.get('ct_session'), 'the app WebView holds the session');
    });

    await test('the PKCE verifier sent to Google hashes to the challenge in the address Google received', async () => {
      const web = browser(srv.port);
      const s = await web.json('GET', '/api/auth/google/start?mode=login&client=web&remember=0');
      const url = new URL(s.json.url);
      const before = sentVerifiers.length;
      await fetch(`http://127.0.0.1:${srv.port}/api/auth/google/callback?code=${subB}&state=${url.searchParams.get('state')}`, { redirect: 'manual' });
      const v = sentVerifiers[sentVerifiers.length - 1];
      assert.equal(sentVerifiers.length, before + 1);
      assert.equal(crypto.createHash('sha256').update(v).digest('base64url'), url.searchParams.get('code_challenge'));
    });

    console.log(`\n${passed} Google integration tests passed`);
    await srv.close();
    await require('../db/pool').close();
  } finally {
    await t.drop();
  }
})().catch((e) => { console.error(e); process.exitCode = 1; });
