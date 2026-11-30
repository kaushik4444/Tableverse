'use strict';
// Table looks: which looks a level has reached, and which one is used (a saved look that is not unlocked falls back to classic).
const assert = require('node:assert/strict');
const skins = require('../public/table-skins.js');

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n' + e.stack); process.exitCode = 1; }
}

console.log('table looks');
test('the first look is open at level 1; the others open at their level', () => {
  assert.equal(skins.unlocked(skins.skinById('classic'), 1), true);
  assert.equal(skins.unlocked(skins.skinById('midnight'), 2), false);
  assert.equal(skins.unlocked(skins.skinById('midnight'), 3), true);
  assert.equal(skins.unlocked(skins.skinById('gold'), 7), false);
  assert.equal(skins.unlocked(skins.skinById('gold'), 8), true);
});
test('a missing or bad level counts as level 1', () => {
  assert.equal(skins.unlocked(skins.skinById('midnight'), undefined), false);
  assert.equal(skins.unlocked(skins.skinById('classic'), NaN), true);
  assert.equal(skins.unlocked(skins.skinById('classic'), null), true);
});
test('the saved look is used when it is unlocked, otherwise classic', () => {
  assert.equal(skins.effective('gold', 8).id, 'gold');
  assert.equal(skins.effective('gold', 7).id, 'classic', 'locked: classic');
  assert.equal(skins.effective('nope', 9).id, 'classic', 'unknown: classic');
  assert.equal(skins.effective(null, 9).id, 'classic', 'nothing saved: classic');
});
test('every look has two colours and a unique id', () => {
  const ids = skins.SKINS.map((k) => k.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const k of skins.SKINS) {
    assert.match(k.felt1, /^#[0-9a-f]{6}$/i);
    assert.match(k.felt2, /^#[0-9a-f]{6}$/i);
  }
});
console.log(`\n${passed} table-look tests passed`);
