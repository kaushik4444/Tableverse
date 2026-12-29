'use strict';
/** Every picture a game asks for by name is in public/, and nothing in the kit is left over. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const pub = path.join(__dirname, '..', 'public');
const has = (p) => fs.existsSync(path.join(pub, p));

const KIT = [
  ...['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'].map((r) => `sea-${r}`), // Go Fish, one a rank
  ...['stop', 'flip', 'take2', 'wild', 'take4', 'freeze', 'clear', 'swap', 'take6', 'take10', 'hunt'].map((k) => `act-${k}`),
  ...['I', 'O', 'T', 'S', 'Z', 'J', 'L', 'G'].map((k) => `cube-${k}`),
  ...['b', 'r', 'o', 'k', 'p', 'g'].flatMap((k) => [`set-${k}`, `city-${k}`]),
  ...['timber', 'clay', 'wool', 'grain', 'stone'].map((k) => `res-${k}`),
  ...['Carrier', 'Battleship', 'Cruiser', 'Submarine', 'Destroyer'].map((k) => `ship-${k}`),
  'lamp', 'pick', 'cart', 'gold', 'heart', 'tstar', 'house', 'hotel', 'robber', 'bomb', 'bowl-pins', 'bowl-balls',
];

test('every piece of the kit is there, and no other', () => {
  assert.deepEqual(fs.readdirSync(path.join(pub, 'pieces/kit')).sort(), KIT.map((k) => k + '.webp').sort());
});

test('the glyphs that are pieces point at pictures that exist', () => {
  const src = fs.readFileSync(path.join(pub, 'icons.js'), 'utf8');
  const map = src.slice(src.indexOf('const PIECE = {'), src.indexOf('};', src.indexOf('const PIECE = {')));
  const names = [...map.matchAll(/: '([^']+)'/g)].map((m) => m[1]);
  assert.ok(names.length > 20);
  for (const n of names) assert.ok(has(`pieces/${n}.webp`), n);
});

test('Mystic Tricks has an emblem for every people and for the two special cards', () => {
  const src = fs.readFileSync(path.join(pub, 'wizard-cards.js'), 'utf8');
  for (const s of ['R', 'Y', 'G', 'B', 'wizard', 'jester']) assert.ok(src.includes(`<symbol id="wz-${s}"`), s);
});
