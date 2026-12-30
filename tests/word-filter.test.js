'use strict';
// The chat word filter: listed words are masked wherever they stand, and ordinary words are never touched.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { mask, WORDS } = require('../lib/wordFilter');

for (const w of WORDS) assert.equal(mask(`you ${w.toUpperCase()}!`), `you ${w[0].toUpperCase()}${'*'.repeat(w.length - 1)}!`, 'masked: ' + w[0]);
assert.equal(mask('fuuuuck'), 'f******', 'stretched letters');
assert.equal(mask('sh1t happens, f4ggot'), 'sh1t happens, f*****', 'look-alike characters, and mild swearing is left alone');
for (const ok of ['Scunthorpe', 'a classic assassin', 'the cockpit of a peacock', 'grape therapist', 'spicy raccoon', 'Dickens and Hancock', '7 of hearts, 10 points', 'https://playtableverse.com/play/ludo#ABC234', 'नमस्ते दोस्त', 'schön gespielt 🎉', 'cooool']) assert.equal(mask(ok), ok);
assert.equal(mask(null), '');
const server = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
assert.equal((server.match(/const text = wordFilter\.mask\(cleanText\(msg\.text\)\);/g) || []).length, 2, 'table chat and public chat both pass the filter');
console.log('word filter: ok');
