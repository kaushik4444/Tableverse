'use strict';
const assert = require('assert');
const { coinsForGame, HATS, HAT_BY_ID, COINS_PER_GAME, COINS_PER_WIN, DAILY_CAP } = require('../lib/shop');

const me = { isBot: false, isGuest: false, leftEarly: false, forfeit: false, isWinner: false, isDraw: false };
const g = (over = {}, extra = {}) => coinsForGame({ completed: true, tableHumans: 2, participant: { ...me, ...over }, ...extra });

assert.strictEqual(g(), COINS_PER_GAME, 'finishing pays');
assert.strictEqual(g({ isWinner: true }), COINS_PER_GAME + COINS_PER_WIN, 'winning pays on top');
assert.strictEqual(g({ isWinner: true, isDraw: true }), COINS_PER_GAME, 'a draw is not a win');
assert.strictEqual(g({}, { tableHumans: 1 }), 0, 'a game against bots alone pays nothing');
assert.strictEqual(g({}, { tableHumans: null }), 0, 'an unknown table size pays nothing');
assert.strictEqual(g({}, { completed: false }), 0, 'a table closed mid-game pays nothing');
for (const k of ['isBot', 'isGuest', 'leftEarly', 'forfeit']) assert.strictEqual(g({ [k]: true, isWinner: true }), 0, k + ' earns nothing');
assert.ok(DAILY_CAP >= COINS_PER_GAME + COINS_PER_WIN && DAILY_CAP <= 200, 'the daily cap is a sane number of games');

assert.strictEqual(new Set(HATS.map((h) => h.id)).size, HATS.length, 'ids are unique');
for (const h of HATS) { assert.ok(/^[a-z]{3,16}$/.test(h.id) && h.name && Number.isInteger(h.price) && h.price > 0, h.id); assert.strictEqual(HAT_BY_ID.get(h.id), h); }
assert.ok(Math.min(...HATS.map((h) => h.price)) <= DAILY_CAP, 'the cheapest hat is within one day of play');

// the shop and the drawing code must list the same hats
const fs = require('fs');
const win = {}; new Function('window', fs.readFileSync(__dirname + '/../public/avatars.js', 'utf8'))(win);
assert.deepStrictEqual(win.TvAvatars.shopHats.slice().sort(), HATS.map((h) => h.id).sort(), 'public/avatars.js draws exactly the catalogue');
for (const h of HATS) assert.ok(/<svg/.test(win.TvAvatars.svg('🧙', 'x', h.id)), h.id + ' renders');
assert.ok(!/NaN|undefined/.test(win.TvAvatars.svg('🧙', 'x', 'crown')));
assert.strictEqual(win.TvAvatars.svg('🧙', 'x', 'nope'), win.TvAvatars.svg('🧙', 'x'), 'an unknown hat id draws the plain character');
console.log('coins: ok');
