'use strict';
const assert = require('assert');
const { COLOURS, FELTS, BACKS, KINDS, ITEM_BY_ID, FIRST_WIN_BONUS, coinsForGame, HATS, HAT_BY_ID, COINS_PER_GAME, COINS_PER_WIN, DAILY_CAP } = require('../lib/shop');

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

// colourways, felt and card backs: unique prefixed ids, real prices, and every colour id names a palette the app has
const ids = [...HATS, ...COLOURS, ...FELTS, ...BACKS].map((i) => i.id);
assert.strictEqual(new Set(ids).size, ids.length, 'item ids are unique across every kind');
for (const [kind, list, prefix] of [['colour', COLOURS, 'colour-'], ['felt', FELTS, 'felt-'], ['back', BACKS, 'back-']]) for (const i of list) { assert.ok(i.id.startsWith(prefix) && i.id.length <= 24 && i.name && Number.isInteger(i.price) && i.price > 0, i.id); assert.strictEqual(ITEM_BY_ID.get(i.id).kind, kind); }
assert.ok(ids.every((id) => id.length <= 24), 'ids fit the players columns');
assert.ok(FIRST_WIN_BONUS > 0 && FIRST_WIN_BONUS < DAILY_CAP);
const app = fs.readFileSync(__dirname + '/../public/app.js', 'utf8');
for (const c of COLOURS) assert.ok(app.includes("['" + c.id.slice(7) + "',"), c.id + ' names a palette in public/app.js');
const { DEFS } = require('../lib/achievements');
assert.ok(DEFS.every((d) => Number.isInteger(d.coins) && d.coins > 0 && d.coins <= 100), 'every badge pays a sane number of coins');
console.log('coins: ok');
