'use strict';
require('./helpers/env');
// The public game list travels compressed when the browser can read it and says the same without; other answers are never compressed.
const assert = require('node:assert/strict');
const http = require('node:http');
const zlib = require('node:zlib');
const WebSocket = require('ws');
const { Browser, sessionSocket } = require('./helpers/auth');
const { start } = require('../server');

const get = (port, path, headers = {}) => new Promise((resolve, reject) => {
  http.get({ port, host: '127.0.0.1', path, headers }, (res) => { const b = []; res.on('data', (c) => b.push(c)); res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(b) })); }).on('error', reject);
});

(async () => {
  const srv = await start({ port: 0, env: { ...process.env, GUEST_PLAY_ENABLED: 'true' }, log: { log() {}, info() {}, warn() {}, error() {} } });
  try {
    const plain = await get(srv.port, '/api/games'), small = await get(srv.port, '/api/games', { 'accept-encoding': 'gzip, br' });
    assert.equal(plain.headers['content-encoding'], undefined);
    assert.equal(small.headers['content-encoding'], 'gzip');
    for (const r of [plain, small]) { assert.equal(r.status, 200); assert.equal(r.headers['cache-control'], 'no-store'); assert.equal(r.headers.vary, 'Accept-Encoding'); assert.ok(r.headers['x-content-type-options']); }
    assert.deepEqual(JSON.parse(zlib.gunzipSync(small.body)), JSON.parse(plain.body));
    assert.ok(small.body.length < plain.body.length / 2, `${small.body.length} of ${plain.body.length} bytes`);
    const session = await get(srv.port, '/api/auth/session', { 'accept-encoding': 'gzip' });
    assert.equal(session.headers['content-encoding'], undefined, 'an answer about a person is not compressed');
    console.log('ok  the game list is compressed, and only the game list');

    // a page that names the version it kept gets only the switches; one with an old version, or none, gets the whole list
    const v = JSON.parse(plain.body).gamesV;
    const b = new Browser(srv.port); await b.csrf(); await b.must('/api/auth/guest', { displayName: 'Ann' });
    const hello = (gamesV) => new Promise((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${srv.port}/ws`, sessionSocket(b.cookies.get('ct_session')));
      ws.on('open', () => ws.send(JSON.stringify({ t: 'hello', ...(gamesV ? { gamesV } : {}) }))); ws.on('error', reject);
      ws.on('message', (d) => { const m = JSON.parse(d); if (m.t === 'welcome') { ws.close(); resolve({ m, bytes: d.length }); } });
    });
    const full = await hello(null), old = await hello('nope'), kept = await hello(v);
    assert.equal(full.m.gamesV, v); assert.deepEqual(old.m.games, full.m.games); assert.equal(full.m.gameSwitches, undefined);
    assert.equal(kept.m.games, undefined);
    assert.deepEqual(kept.m.gameSwitches, full.m.games.map((g) => [g.id, g.access, g.enabled, g.beta]));
    assert.ok(kept.bytes < full.bytes / 5, `${kept.bytes} of ${full.bytes} bytes`);
    console.log(`ok  a page that kept the list gets a welcome of ${kept.bytes} bytes instead of ${full.bytes}`);
  } finally { await srv.close(); }
})().catch((e) => { console.error(e); process.exit(1); });
