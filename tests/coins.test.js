'use strict';
const assert = require('assert');
const { COLOURS, BACKS, KINDS, ITEM_BY_ID, FIRST_WIN_BONUS, coinsForGame, HATS, HAT_BY_ID, COINS_PER_GAME, COINS_PER_WIN, DAILY_CAP } = require('../lib/shop');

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
const ids = [...HATS, ...COLOURS, ...BACKS].map((i) => i.id);
assert.strictEqual(new Set(ids).size, ids.length, 'item ids are unique across every kind');
for (const [kind, list, prefix] of [['colour', COLOURS, 'colour-'], ['back', BACKS, 'back-']]) for (const i of list) { assert.ok(i.id.startsWith(prefix) && i.id.length <= 24 && i.name && Number.isInteger(i.price) && i.price > 0, i.id); assert.strictEqual(ITEM_BY_ID.get(i.id).kind, kind); }
assert.ok(ids.every((id) => id.length <= 24), 'ids fit the players columns');
assert.ok(FIRST_WIN_BONUS > 0 && FIRST_WIN_BONUS < DAILY_CAP);
const app = fs.readFileSync(__dirname + '/../public/app.js', 'utf8');
for (const c of COLOURS) assert.ok(app.includes("['" + c.id.slice(7) + "',"), c.id + ' names a palette in public/app.js');
const { DEFS } = require('../lib/achievements');
assert.ok(DEFS.every((d) => Number.isInteger(d.coins) && d.coins > 0 && d.coins <= 100), 'every badge pays a sane number of coins');

// outfits, dice, pawns and celebrations: drawn from files, so every item for sale must have its art
const { MOVES, TOPS, OUTFITS, DICE, PAWNS, CHEERS, SETS, setPrice, weekly, priceOf } = require('../lib/shop');
const has = (f) => assert.ok(fs.existsSync(__dirname + '/../public/' + f), f + ' is missing');
const css = fs.readFileSync(__dirname + '/../public/onebox.css', 'utf8');
assert.deepStrictEqual(win.TvAvatars.outfits.slice().sort(), OUTFITS.map((o) => o.id).sort(), 'public/avatars.js draws exactly the outfits for sale');
for (const h of HATS) has(`pegs/hat-${h.id}.webp`);
for (const o of OUTFITS) { has(`pegs/${o.id}.webp`); assert.ok(win.TvAvatars.svg('🧙', 'x', null, o.id).includes(`/pegs/${o.id}.webp`)); }
assert.strictEqual(win.TvAvatars.svg('🧙', 'x', null, 'wear-nope"><b>'), win.TvAvatars.svg('🧙', 'x'), 'an unknown outfit draws the plain doll');
for (const d of DICE) { for (let n = 1; n <= 6; n++) has(`pieces/die-${d.id.slice(5)}${n}.webp`); assert.ok(css.includes(`[data-dice="${d.id.slice(5)}"]`), d.id); }
for (const p of PAWNS) { for (const c of ['red', 'blue', 'grn', 'yel', 'org', 'pur']) has(`pieces/pawn-${p.id.slice(5)}-${c}.webp`); assert.ok(css.includes(`[data-pawn="${p.id.slice(5)}"]`), p.id); }
for (const b of BACKS) assert.ok(css.includes(`[data-back="${b.id.slice(5)}"]`), b.id + ' has a pattern');
for (const o of TOPS) { has(`pieces/${o.id}.webp`); assert.ok(css.includes(`[data-top="${o.id.slice(4)}"]`), o.id); }
assert.deepStrictEqual(win.TvAvatars.moves.slice().sort(), MOVES.map((m) => m.id).sort(), 'public/avatars.js knows exactly the moves for sale');
for (const m of MOVES) { assert.ok(css.includes(`@keyframes tv-m-${m.id.slice(5)} `) || css.includes(`@keyframes tv-m-${m.id.slice(5)}{`), m.id + ' is animated'); assert.ok(win.TvAvatars.svg('🧙', 'x', null, null, m.id).includes('data-move=')); }
assert.ok(!win.TvAvatars.svg('🧙', 'x', null, null, 'move-nope"><b>').includes('nope'), 'an unknown move is left out');
for (const c of CHEERS) assert.ok(css.includes(`.${c.id} i`), c.id + ' is drawn');
assert.ok([...ITEM_BY_ID.values()].every((i) => Number.isInteger(i.price) && i.price > 0 && i.id.length <= 24));
assert.strictEqual(ITEM_BY_ID.size, Object.values(KINDS).reduce((n, k) => n + k.list.length, 0), 'no id is used twice');
// sets: real items of different kinds, cheaper than one by one, and only what is missing is paid for
for (const s of SETS) {
  const its = s.items.map((id) => ITEM_BY_ID.get(id));
  assert.ok(its.every(Boolean) && new Set(its.map((i) => i.kind)).size === its.length, s.id);
  const p = setPrice(s); assert.ok(p.price < p.was && p.price >= p.was * 0.75, s.id);
  assert.deepStrictEqual(setPrice(s, s.items), { missing: [], price: 0, was: 0 });
  const one = setPrice(s, s.items.slice(1)); assert.strictEqual(one.price, its[0].price, 'the last thing left is sold at its own price');
}
// the item of the week: the same for a whole week, then another, and only it is cheaper
const mon = Date.UTC(2026, 11, 28);
assert.strictEqual(weekly(mon).id, weekly(mon + 7 * 864e5 - 1).id);
assert.notStrictEqual(weekly(mon).id, weekly(mon + 7 * 864e5).id);
assert.strictEqual(weekly(mon).until, new Date(mon + 7 * 864e5).toISOString());
assert.ok(new Set(Array.from({ length: 40 }, (_, w) => weekly(mon + w * 7 * 864e5).id)).size === 40, 'forty weeks without a repeat');
assert.strictEqual([...ITEM_BY_ID.values()].filter((i) => priceOf(i, mon) < i.price).length, 1);
console.log('coins: ok');

// special characters: far dearer than anything else, and never cheaper for a week
const { CHARS } = require('../lib/shop');
const dearest = Math.max(...[...ITEM_BY_ID.values()].filter((i) => i.kind !== 'char').map((i) => i.price));
assert.ok(CHARS.every((c) => c.price >= 2 * dearest && c.price >= 10 * DAILY_CAP), 'at least ten full days of play each');
for (let w = 0; w < 200; w++) assert.notStrictEqual(weekly(mon + w * 7 * 864e5).kind, 'char');
const inv = require('../lib/invites');
assert.ok(CHARS.some((c) => c.id === inv.GIFT_ITEM) && inv.GIFT_AT <= inv.MAX_PAID_FRIENDS && inv.INVITE_GAMES > 0 && inv.INVITER_COINS <= 100);
console.log('special characters and invite rules: ok');
