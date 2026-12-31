'use strict';
// The character look: the server accepts only a known base character with parts in range, and the drawing code (public/avatars.js)
// uses the same ranges. A look is stored in the avatar column (16 characters), so the length is checked too.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { PARTS, PETS, SPECIAL, baseOf, isAllowedAvatar, partsOf, encodeLook } = require('../lib/look');

const BASES = ['🧙', '🧝', '👑'];
assert.ok(isAllowedAvatar('🧙', BASES), 'a plain character is allowed');
assert.ok(isAllowedAvatar('🧙:2345101', BASES), 'a character with parts in range is allowed');
assert.ok(!isAllowedAvatar('🦄', BASES), 'a character that is not offered is refused');
assert.ok(!isAllowedAvatar('🦄:2345101', BASES), 'the base must be one the server offers');
assert.ok(!isAllowedAvatar('🧙:6345101', BASES), 'skin 6 is out of range (0 to 5)');
assert.ok(!isAllowedAvatar('🧙:2348101', BASES), 'shirt 8 is out of range (0 to 7)');
assert.ok(!isAllowedAvatar('🧙:2345104', BASES), 'face 4 is out of range (0 to 3)');
assert.ok(isAllowedAvatar('🧙:5555111', BASES), 'every look the first version could save is still allowed');
assert.ok(!isAllowedAvatar('🧙:234510', BASES), 'too few parts');
assert.ok(!isAllowedAvatar('🧙:23451012', BASES), 'too many parts');
assert.ok(!isAllowedAvatar('🧙:23a5101', BASES), 'parts are digits only');
assert.ok(!isAllowedAvatar('🧙:2345101 ', BASES), 'no trailing characters');
assert.ok(!isAllowedAvatar(null, BASES) && !isAllowedAvatar(42, BASES), 'not a string is refused');
assert.ok(!isAllowedAvatar('🧙', null), 'no list means nothing is allowed');
assert.equal(baseOf('🧝:0000001'), '🧝');
assert.equal(baseOf('🧝'), '🧝');
assert.deepEqual(partsOf('🧙:2345101'), [2, 3, 4, 5, 1, 0, 1]);
assert.equal(partsOf('🧙'), null);
assert.equal(encodeLook('🧙', [2, 3, 4, 5, 1, 0, 1]), '🧙:2345101');
assert.equal(encodeLook('🧙', [6, 0, 0, 0, 0, 0, 0]), null, 'out of range is not encoded');
assert.equal(encodeLook('🧙', [0, 0, 0, 0, 0, 0]), null, 'the wrong number of parts is not encoded');
assert.ok([...BASES].every((b) => encodeLook(b, PARTS.map(() => 0)).length <= 16), 'every stored look fits the 16-character avatar column');

// the drawing code keeps the same ranges as the server
const src = fs.readFileSync(path.join(__dirname, '..', 'public', 'avatars.js'), 'utf8');
const m = src.match(/var LOOK_MAX = \[([\d, ]+)\];/);
assert.ok(m, 'public/avatars.js declares LOOK_MAX');
assert.deepEqual(m[1].split(',').map((n) => Number(n.trim())), PARTS.map((p) => p.max), 'the drawing code and the server agree on each part range');

// the hand-picked people: one for each character the server offers, all different, all in range, and every picture they need exists
const win = {}; new Function('window', src)(win);
const { AVATARS } = { AVATARS: fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8').match(/const AVATARS = \[([^\]]+)\]/)[1].match(/'([^']+)'/g).map((s) => s.slice(1, -1)) };
const seen = new Set();
for (const id of AVATARS) { const parts = win.TvAvatars.lookOf(id); assert.ok(encodeLook(id, parts), `${id} has a look in range`); seen.add(parts.join('')); }
assert.equal(seen.size, AVATARS.length, 'no two characters look the same');
const drawn = (html) => [...html.matchAll(/href="(\/pegs\/[^"]+)"/g)].map((x) => x[1]);
const files = new Set();
PARTS.forEach((p, i) => { for (let v = 0; v < p.max; v++) for (let h = 0; h < PARTS[1].max; h++) for (const hat of [undefined, 'crown']) { const parts = [0, h, 0, 0, 0, 0, 0]; parts[i] = v; drawn(win.TvAvatars.svg(encodeLook('🧙', parts), '', hat)).forEach((f) => files.add(f)); } });
for (const f of files) assert.ok(fs.existsSync(path.join(__dirname, '..', 'public', f)), `${f} exists`);
// the little ones: whole characters without parts, the same list on both sides, with their pictures; hats and outfits go on top
assert.deepEqual(win.TvAvatars.special, SPECIAL); assert.deepEqual(require('../lib/shop').CHARS.map((c) => c.id).sort(), SPECIAL.slice().sort(), 'every special character is for sale');
for (const id of SPECIAL) {
  assert.ok(!isAllowedAvatar(id, PETS) && !PETS.includes(id), id + ' is not offered to everybody'); assert.ok(win.TvAvatars.ids.includes(id));
  for (const f of [id, id + '-body']) assert.ok(require('fs').existsSync(__dirname + `/../public/pegs/${f}.webp`), f);
}
assert.deepEqual(win.TvAvatars.pets, PETS); assert.ok(PETS.length >= 14 && PETS.every((p) => p.length <= 16));
for (const id of PETS) {
  assert.ok(isAllowedAvatar(id, PETS)); assert.ok(!isAllowedAvatar(id + ':0000000', PETS), 'no parts'); assert.ok(win.TvAvatars.ids.includes(id)); assert.match(win.TvAvatars.colourOf(id), /^#[0-9A-F]{6}$/); assert.ok(!win.TvAvatars.nameOf(id).includes('pet-'));
  const layers = drawn(win.TvAvatars.svg(id, 'x', 'crown', 'wear-tux')); assert.deepEqual(layers.map((l) => l.slice(6, -5)), ['shadow', id + '-body', 'wear-tux', 'neck', id, 'hat-crown']);
  for (const f of layers) assert.ok(fs.existsSync(path.join(__dirname, '..', 'public', f)), `${f} exists`);
}
console.log('look: ok');
