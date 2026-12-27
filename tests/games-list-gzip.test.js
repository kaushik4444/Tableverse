'use strict';
// The public game list travels compressed when the browser can read it and says the same without; other answers are never compressed.
const assert = require('node:assert/strict');
const http = require('node:http');
const zlib = require('node:zlib');
const { start } = require('../server');

const get = (port, path, headers = {}) => new Promise((resolve, reject) => {
  http.get({ port, host: '127.0.0.1', path, headers }, (res) => { const b = []; res.on('data', (c) => b.push(c)); res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(b) })); }).on('error', reject);
});

(async () => {
  const srv = await start({ port: 0, log: { log() {}, info() {}, warn() {}, error() {} } });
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
  } finally { await srv.close(); }
})().catch((e) => { console.error(e); process.exit(1); });
