'use strict';
// The promo videos (scripts/promo): every game is in the big one, every game can be filmed, scenes stay on the beat, and the sound is as long as the picture.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const games = require('../games');
const { overview, oneGame, LINES } = require('../scripts/promo/make');
const { script } = require('../scripts/promo/film');
const { wav, BEAT } = require('../scripts/promo/music');
const ids = games.list().map((g) => g.id), big = overview();

assert.deepEqual([...big.find((s) => s.kind === 'pieces').games].sort(), [...ids].sort(), 'the opening shows every game once');
for (const s of [...big, ...oneGame('chess', 0)]) assert.equal((s.len / BEAT) % 1, 0, `${s.kind} ends on a beat`);
const total = big.reduce((n, s) => n + s.len, 0);
assert.ok(total >= 15 && total <= 60, `${total} seconds`);
for (const id of ids) {
  assert.ok(LINES[id] && LINES[id].length <= 22, `${id} has a short line`);
  assert.ok(fs.existsSync(path.join(__dirname, '../public/pieces', `${id}.webp`)), `${id} has a piece`);
  const s = script(id, 2); assert.ok(s.views.length > 1 && s.views[0].phase, `${id} has something to film`);
}
for (const s of big) for (const [pic] of s.rows || []) assert.ok(fs.existsSync(path.join(__dirname, '../public', pic)), pic);
const sound = wav(4, [{ at: 0.5, kind: 'knock' }, { at: 1, kind: 'swish' }, { at: 2, kind: 'chime' }]);
assert.equal(sound.readUInt32LE(40) / (44100 * 4) >= 4, true); assert.ok(sound.subarray(44).some((b) => b !== 0));
console.log('promo: ok');
