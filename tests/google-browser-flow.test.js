'use strict';
// Unit tests for the browser sign-in pieces that need no database or network: the Google address, the code exchange (with a fake
// token endpoint) and the single-use state store. The database and route behaviour is in tests/google-signin.pg.test.js.
const assert = require('node:assert/strict');
const { authorizationUrl, createCodeExchanger, GoogleAuthError, pkcePair } = require('../lib/googleAuth');
const PKCE = pkcePair();
const { createFlowStore } = require('../lib/googleFlows');

(async () => {
  // The address Google receives: the client, the callback, the state and the nonce, with the scopes the flow uses and no secret.
  const url = new URL(authorizationUrl({ clientId: 'cid.apps.googleusercontent.com', redirectUri: 'https://playtableverse.com/api/auth/google/callback', state: 'S1', nonce: 'N1', codeChallenge: PKCE.challenge }));
  assert.equal(url.origin + url.pathname, 'https://accounts.google.com/o/oauth2/v2/auth');
  assert.equal(url.searchParams.get('response_type'), 'code');
  assert.equal(url.searchParams.get('scope'), 'openid email profile');
  assert.equal(url.searchParams.get('redirect_uri'), 'https://playtableverse.com/api/auth/google/callback');
  assert.equal(url.searchParams.get('state'), 'S1');
  assert.equal(url.searchParams.get('nonce'), 'N1');
  assert.equal(url.searchParams.has('client_secret'), false, 'the browser address must never carry the secret');
  assert.equal(url.searchParams.get('code_challenge'), PKCE.challenge, 'the PKCE challenge is sent');
  assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(url.searchParams.has('code_verifier'), false, 'the PKCE verifier never leaves the server');
  assert.throws(() => authorizationUrl({ clientId: 'c', redirectUri: 'https://x/cb', state: 'S', nonce: 'N' }), /PKCE/, 'no PKCE challenge, no URL');
  console.log('  ok  the Google address carries the client, callback, state and nonce, and no secret');

  // The exchange sends the secret to Google's token endpoint only, and returns the ID token.
  const sent = [];
  const okExchanger = createCodeExchanger({
    clientId: 'cid', clientSecret: 'shh', redirectUri: 'https://x/cb',
    post: async (u, form) => { sent.push({ u, form }); return { status: 200, body: { id_token: 'a.b.c' } }; },
  });
  assert.equal(await okExchanger.exchange('CODE', PKCE.verifier), 'a.b.c');
  assert.equal(sent[0].u, 'https://oauth2.googleapis.com/token');
  assert.deepEqual(sent[0].form, { code: 'CODE', code_verifier: PKCE.verifier, client_id: 'cid', client_secret: 'shh', redirect_uri: 'https://x/cb', grant_type: 'authorization_code' });
  await assert.rejects(okExchanger.exchange('CODE'), (e) => e instanceof GoogleAuthError, 'an exchange without the PKCE verifier is refused');
  console.log('  ok  the code exchange posts the secret to the token endpoint and returns the ID token');

  // A refused exchange, a network failure, and missing configuration all fail closed with a message that is safe to show.
  const refused = createCodeExchanger({ clientId: 'cid', clientSecret: 'shh', redirectUri: 'https://x/cb', post: async () => ({ status: 400, body: { error: 'invalid_grant' } }) });
  await assert.rejects(refused.exchange('CODE', PKCE.verifier), (e) => e instanceof GoogleAuthError && /failed/.test(e.message) && !/invalid_grant/.test(e.message));
  const down = createCodeExchanger({ clientId: 'cid', clientSecret: 'shh', redirectUri: 'https://x/cb', post: async () => { throw new Error('ECONNRESET'); } });
  await assert.rejects(down.exchange('CODE', PKCE.verifier), (e) => e instanceof GoogleAuthError && /temporarily unavailable/.test(e.message));
  const unconfigured = createCodeExchanger({ clientId: 'cid', clientSecret: '', redirectUri: 'https://x/cb', post: async () => { throw new Error('must not be called'); } });
  await assert.rejects(unconfigured.exchange('CODE', PKCE.verifier), (e) => e instanceof GoogleAuthError);
  await assert.rejects(okExchanger.exchange(''), (e) => e instanceof GoogleAuthError);
  console.log('  ok  a refused, unreachable or unconfigured exchange fails closed');

  // The state store: one use, expiry, and a bounded size.
  let t = 0;
  const store = createFlowStore({ now: () => t, ttlMs: 1000, max: 2 });
  const id = store.put({ mode: 'login' });
  assert.deepEqual(store.take(id), { mode: 'login' });
  assert.equal(store.take(id), null, 'a state works once');
  const old = store.put('old');
  t = 999; assert.equal(store.peek(old), 'old', 'still valid just before expiry');
  t = 1000; assert.equal(store.take(old), null, 'expired after its time');
  const a = store.put('a'); const b = store.put('b'); const c = store.put('c');
  assert.equal(store.take(a), null, 'the oldest entry is dropped when the store is full');
  assert.equal(store.take(b), 'b'); assert.equal(store.take(c), 'c');
  assert.equal(store.take('x'.repeat(200)), null, 'oversized ids are refused');
  console.log('  ok  the state store is single-use, expires and stays bounded');
  console.log('google browser flow: all checks passed');
})().catch((e) => { console.error(e); process.exit(1); });
