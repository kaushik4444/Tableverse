'use strict';
// The shared name helper the card games use for "You", a player's name and an empty seat.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const script = fs.readFileSync(path.join(__dirname, '..', 'public', 'table-ui.js'), 'utf8');
const window = {};
const document = { createElement: () => ({ style: {}, classList: { add() {}, remove() {}, toggle() {} }, appendChild() {}, setAttribute() {}, addEventListener() {} }), addEventListener() {}, body: null, documentElement: { style: {} } };
vm.runInNewContext(script, { window, document, console, setTimeout, clearTimeout, requestAnimationFrame: () => 0, matchMedia: () => ({ matches: false, addEventListener() {} }) }, { filename: 'table-ui.js' });

const { playerName } = window.CardTable;
assert.equal(typeof playerName, 'function', 'playerName is exported on CardTable');

const v = { me: 1, players: [{ name: 'Ava' }, { name: 'Bo' }, { name: 'Ci' }] };
assert.equal(playerName(v, 1), 'You', 'the viewer is "You"');
assert.equal(playerName(v, 0), 'Ava', 'another player is named');
assert.equal(playerName(v, 5), 'Someone', 'a seat with no player is "Someone"');
assert.equal(playerName({ me: -1, players: [{ name: '<b>x</b>' }] }, 0), '&lt;b&gt;x&lt;/b&gt;', 'names are escaped');
console.log('table-ui player name: 4 passed');
