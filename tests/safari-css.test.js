'use strict';
// Two things Safari (so every iPhone browser) does differently, which Chromium tests cannot see:
//  - it only knows -webkit-user-select, so without the prefix a drag on a board selects the board and paints the selection over it;
//  - it rounds the areas it repaints to 1/64 of an SVG unit, so a board drawn 1 unit wide loses lines wherever a piece moves.
const { test } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const PUBLIC = path.join(__dirname, '../public');
const files = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(path.join(dir, e.name)) : /\.(css|js|html)$/.test(e.name) ? [path.join(dir, e.name)] : []));

test('every user-select has its -webkit- twin in the same rule', () => {
  const missing = [];
  for (const f of files(PUBLIC)) for (const [rule] of fs.readFileSync(f, 'utf8').matchAll(/\{[^{}]*\}/g)) {
    const plain = (rule.match(/(?<![-\w])user-select:/g) || []).length, prefixed = (rule.match(/-webkit-user-select:/g) || []).length;
    if (plain > prefixed) missing.push(path.relative(PUBLIC, f));
  }
  assert.deepEqual([...new Set(missing)], []);
});

test('the Carrom board, whose pieces move inside its drawing, is drawn at a scale where that rounding cannot be seen', () => {
  const box = fs.readFileSync(path.join(PUBLIC, 'games/carrom.js'), 'utf8').match(/class="cb-svg[^>]*viewBox="([^"]+)"/)[1].split(' ').map(Number);
  assert.ok(box[2] >= 500, `the board is ${box[2]} units wide`);
});
