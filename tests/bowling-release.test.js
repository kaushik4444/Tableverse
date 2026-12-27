'use strict';
// Bowling's release wiring: registered and documented. Its access is set in the admin console, not by a migration.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const games = require('../games');
const ruleTitles = require('../games/ruleTitles');

let n = 0;
function t(name, fn) { fn(); n += 1; }
const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

t('bowling is registered with two to six seats, no stats and one title per rule', () => {
  const g = games.get('bowling');
  assert.ok(g);
  assert.deepStrictEqual([g.seats.min, g.seats.max], [2, 6]);
  assert.strictEqual(g.stats.kind, 'none');
  assert.strictEqual(ruleTitles.bowling.length, g.rules.length);
  const listed = games.list().find((x) => x.id === 'bowling');
  assert.ok(listed && listed.ruleTitles.length === g.rules.length);
});

t('artwork, share image, mark and sounds exist', () => {
  const jpg = fs.readFileSync(path.join(root, 'public/share/bowling.jpg'));
  assert.strictEqual(jpg[0], 0xff); assert.strictEqual(jpg[1], 0xd8);
  let i = 2, size = null; // find the start-of-frame marker for the size
  while (i < jpg.length) {
    if (jpg[i] !== 0xff) { i += 1; continue; }
    const m = jpg[i + 1];
    if (m >= 0xc0 && m <= 0xc3) { size = [jpg.readUInt16BE(i + 7), jpg.readUInt16BE(i + 5)]; break; }
    i += 2 + jpg.readUInt16BE(i + 2);
  }
  assert.deepStrictEqual(size, [1200, 630]);
  assert.match(read('public/game-marks.js'), /bowling: \['#[0-9a-f]{6}'/); // Bowling has its own emblem
  assert.match(read('public/howto-art.js'), /A\.bowling = pick/);
  for (const s of ['rumble', 'crash', 'strike']) assert.match(read('public/sound.js'), new RegExp(`\\b${s}: \\(\\)`));
});

t('the how-to art has one scene per rule card', () => {
  const art = read('public/howto-art.js');
  const block = art.slice(art.indexOf('A.bowling = pick(['), art.indexOf('// Resource Isles'));
  assert.strictEqual((block.match(/^\s+\(\) => /gm) || []).length, games.get('bowling').rules.length);
});

console.log(`bowling-release: ${n} tests passed`);
