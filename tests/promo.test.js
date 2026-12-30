'use strict';
// The promo videos (scripts/promo): every game is in the big one, every game can be filmed, scenes stay on the beat, and the sound is as long as the picture.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const games = require('../games');
const { PARTS, overview, oneGame, LINES } = require('../scripts/promo/make');
const { script } = require('../scripts/promo/film');
const { wav, BEAT } = require('../scripts/promo/music');
const { SAY, lines } = require('../scripts/promo/voice');
const ids = games.list().map((g) => g.id), big = overview();

assert.deepEqual([...big.find((s) => s.kind === 'pieces').games].sort(), [...ids].sort(), 'the opening shows every game once');
assert.deepEqual(big.find((s) => s.kind === 'names').games.map((g) => g.id).sort(), [...ids].sort(), 'every game is named once');
for (const s of [...big, ...oneGame('chess', 0)]) assert.equal((s.len / BEAT) % 1, 0, `${s.kind} ends on a beat`);
assert.deepEqual(Object.values(PARTS).flat().map(([id]) => id).sort(), [...ids].sort(), 'the three films together play every game once: add a new game to PARTS');
for (const p of [2, 3]) { const f = overview(p), t = f.reduce((n, s) => n + s.len, 0); assert.ok(t <= 70, `part ${p}: ${t} seconds`); for (const s of f) { assert.equal((s.len / BEAT) % 1, 0); for (const [pic] of s.rows || []) assert.ok(fs.existsSync(path.join(__dirname, '../public', pic)), pic); } assert.equal(lines(f).length, f.length); assert.notEqual(lines(f)[0].say, lines(big)[0].say, 'its own opening'); assert.ok(lines(f)[0].say.includes('Welcome to Tableverse')); }
const total = big.reduce((n, s) => n + s.len, 0);
assert.ok(total >= 15 && total <= 70, `${total} seconds`);
for (const id of ids) {
  assert.ok(LINES[id] && LINES[id].length <= 22, `${id} has a short line`);
  assert.ok(fs.existsSync(path.join(__dirname, '../public/pieces', `${id}.webp`)), `${id} has a piece`);
  const s = script(id, 2); assert.ok(s.views.length > 1 && s.views[0].phase, `${id} has something to film`);
}
for (const s of big) for (const [pic] of s.rows || []) assert.ok(fs.existsSync(path.join(__dirname, '../public', pic)), pic);
const sound = wav(4, [{ at: 0.5, kind: 'knock' }, { at: 1, kind: 'swish' }, { at: 2, kind: 'chime' }]);
assert.equal(sound.readUInt32LE(40) / (44100 * 4) >= 4, true); assert.ok(sound.subarray(44).some((b) => b !== 0));
// the voice-over: a line for every scene and every game, one after the other, each inside its own scene
for (const id of [...ids, 'pieces', 'names', 'dress', 'list', 'end']) assert.ok(SAY[id], `${id} has something to say`);
for (const id of ids) assert.ok(SAY[id].length <= 50, `${id}: a line this long does not fit its scene`);
assert.match(SAY.pieces, ids.length === 33 ? /^Thirty-three games/ : /^(?!Thirty)/, 'the opening says how many games there are');
const said = lines(big); assert.equal(said.length, big.length);
said.forEach((l, i) => { assert.ok(l.end > l.at + 2); if (i) assert.ok(l.at > said[i - 1].end); });
assert.equal(lines(big, { bowling: 'Ten pins!' })[1].say, 'Ten pins!');
// the still pictures: the sizes Google Play and the App Store take, a poster for every game, and nothing that reads as gambling in the store
const { SIZES, STORE, SHOTS, FEATURE } = require('../scripts/promo/pictures');
const { facts, GROUNDS } = require('../scripts/promo/make');
assert.deepEqual(FEATURE, [1024, 500]); assert.deepEqual(STORE['google-play/phone'].size, [1080, 1920]);
for (const [k, s] of Object.entries(STORE)) { const [w, h] = s.size; assert.ok(Math.max(w, h) / Math.min(w, h) <= 2.2 && Math.min(w, h) >= 320 && Math.max(w, h) <= 3840, k); }
for (const [w, h] of Object.values(SIZES)) assert.ok(w === 1080 && h <= 1920);
assert.ok(SHOTS.length >= 4 && SHOTS.length <= 8, 'Google Play takes at most eight');
for (const s of SHOTS) { assert.ok(s.home || ids.includes(s.game)); assert.notEqual(s.game, 'poker'); assert.ok(GROUNDS.includes(s.ground) || s.ground === 'baize'); }
for (const id of ids) assert.match(facts(id), /player/, id);
assert.equal(facts('mindicoat'), '4, 6 or 8 players'); assert.equal(facts('chess'), '2 players');
console.log('promo: ok');
