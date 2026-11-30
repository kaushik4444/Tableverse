'use strict';
// Bowling's release wiring: registered, documented, and OFF for everybody but the owner until the owner switches it on.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const games = require('../games');
const gameFlags = require('../lib/gameFlags');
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

t('the migration seeds an owner-only Beta row and never overwrites a choice', () => {
  const sql = read('db/migrations/045_bowling_owner_only.sql').replace(/--.*$/gm, '');
  assert.match(sql, /INSERT INTO game_flags \(game_id, enabled, access, beta\)\s+VALUES \('bowling', FALSE, 'owner', TRUE\)/);
  assert.match(sql, /ON CONFLICT \(game_id\) DO NOTHING/);
  assert.ok(!/\b(UPDATE|DELETE|DROP|TRUNCATE|ALTER)\b/i.test(sql), 'additive only');
  const files = fs.readdirSync(path.join(root, 'db/migrations')).filter((f) => f.startsWith('045_'));
  assert.deepStrictEqual(files, ['045_bowling_owner_only.sql'], 'migration number 045 is used once');
});

t('with that row in place only the owner may play; before the first read nobody may', () => {
  gameFlags.reset();
  assert.strictEqual(gameFlags.isEnabled('bowling', 'owner'), false, 'nothing is enabled before the first read');
  const token = gameFlags.begin();
  gameFlags.apply([{ game_id: 'bowling', enabled: false, access: 'owner', beta: true }], token);
  for (const role of ['guest', 'user', 'admin']) assert.strictEqual(gameFlags.isEnabled('bowling', role), false, role);
  assert.strictEqual(gameFlags.isEnabled('bowling', 'owner'), true);
  assert.strictEqual(gameFlags.isEnabled('bowling'), false, 'not open to everybody');
  // the owner can still open it up from the Games tab
  gameFlags.setOne('bowling', 'on');
  assert.strictEqual(gameFlags.isEnabled('bowling', 'guest'), true);
  gameFlags.reset();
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
  assert.match(read('public/game-marks.js'), /bowling: \['#0e7490'/);
  assert.match(read('public/howto-art.js'), /A\.bowling = pick/);
  for (const s of ['rumble', 'crash', 'strike']) assert.match(read('public/sound.js'), new RegExp(`\\b${s}: \\(\\)`));
});

t('the how-to art has one scene per rule card', () => {
  const art = read('public/howto-art.js');
  const block = art.slice(art.indexOf('A.bowling = pick(['), art.indexOf('// Resource Isles'));
  assert.strictEqual((block.match(/^\s+\(\) => /gm) || []).length, games.get('bowling').rules.length);
});

console.log(`bowling-release: ${n} tests passed`);
