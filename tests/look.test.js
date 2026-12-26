'use strict';
// The character look: the server accepts only a known base character with parts in range, and the drawing code (public/avatars.js)
// uses the same ranges. A look is stored in the avatar column (16 characters), so the length is checked too.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { PARTS, baseOf, isAllowedAvatar, partsOf, encodeLook } = require('../lib/look');

const BASES = ['🧙', '🧝', '👑'];
assert.ok(isAllowedAvatar('🧙', BASES), 'a plain character is allowed');
assert.ok(isAllowedAvatar('🧙:2345101', BASES), 'a character with parts in range is allowed');
assert.ok(!isAllowedAvatar('🦄', BASES), 'a character that is not offered is refused');
assert.ok(!isAllowedAvatar('🦄:2345101', BASES), 'the base must be one the server offers');
assert.ok(!isAllowedAvatar('🧙:6345101', BASES), 'skin 6 is out of range (0 to 5)');
assert.ok(!isAllowedAvatar('🧙:2345108', BASES), 'shirt 8 is out of range (0 to 7)');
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
console.log('look: ok');
