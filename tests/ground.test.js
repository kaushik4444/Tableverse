'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const G = require('../public/ground.js');

test('every preset is a valid colour, is used as chosen, and reads with ink at 5:1 or better', () => {
  for (const c of G.PRESETS) {
    assert.ok(G.valid(c.hex), c.name);
    assert.equal(G.fit(c.hex), c.hex.toUpperCase(), c.name);
    assert.ok(G.contrast(c.hex, G.INK) >= 5, `${c.name}: ${G.contrast(c.hex, G.INK).toFixed(2)}`);
  }
});
test('any custom colour is lightened until ink text reads at 5:1 or better', () => {
  for (let r = 0; r < 256; r += 51) for (let g = 0; g < 256; g += 51) for (let b = 0; b < 256; b += 51) {
    const hex = '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('');
    const f = G.fit(hex);
    assert.ok(G.contrast(f, G.INK) >= 5, `${hex} -> ${f}`);
  }
});
test('only #RRGGBB values are accepted', () => {
  for (const v of ['#fff', 'red', 'javascript:1', '#GGGGGG', '#12345', '', null, undefined, 5]) assert.equal(G.valid(v), false, String(v));
  assert.equal(G.valid('#aBc123'), true);
});
test('the default is the cream ground', () => assert.equal(G.DEFAULT, '#F6EFDF'));
