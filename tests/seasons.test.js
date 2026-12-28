'use strict';
// Seasons: twelve themes, a badge that belongs to one month of one year, and Shop items that are only sold in their month.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { THEMES, NEED, seasonOf, badgeOf } = require('../lib/seasons');
const { achievementsFor, defOf } = require('../lib/achievements');
const shop = require('../lib/shop');
const at = (y, m, d) => Date.UTC(y, m - 1, d);
assert.equal(THEMES.length, 12); assert.equal(new Set(THEMES.map((t) => t.id)).size, 12);
for (const t of THEMES) for (const f of [`seasons/${t.id}.webp`, `badges/season-${t.id}.webp`]) assert.ok(fs.existsSync(path.join(__dirname, '../public', f)), f);
assert.deepEqual([seasonOf(at(2026, 12, 31) + 86399999).key, seasonOf(at(2027, 1, 1)).key, seasonOf(at(2026, 12, 5)).endsAt], ['2026-12', '2027-01', '2027-01-01T00:00:00.000Z']);
assert.deepEqual([badgeOf('season-2027-02').name, badgeOf('season-2027-02').art, badgeOf('season-2027-13'), badgeOf('x')], ['Paper hearts 2027', 'season-hearts', null, null]);
assert.equal(defOf('season-2027-02').coins, badgeOf('2027-02').coins); assert.equal(defOf('nope'), undefined);
// earned in its month, for good; a past month that was not reached is not shown; this month shows how far it is
const list = achievementsFor({ tallies: { season: '2027-03', seasons: [{ season: '2027-01', games: NEED + 9 }, { season: '2027-02', games: NEED - 1 }, { season: '2027-03', games: 4 }] } }).filter((a) => /^season-/.test(a.id));
assert.deepEqual(list.map((a) => [a.id, a.earned, a.have]), [['season-2027-01', true, NEED], ['season-2027-03', false, 4]]);
// each month sells its own card back and celebration, at full price, and nothing seasonal is ever the item of the week or in a set
const monthly = [...shop.ITEM_BY_ID.values()].filter((i) => i.month);
assert.equal(monthly.length, 24);
for (let m = 1; m <= 12; m++) assert.deepEqual(monthly.filter((i) => shop.onSale(i, at(2027, m, 15))).map((i) => [i.kind, i.month]), [['back', m], ['cheer', m]]);
for (let w = 0; w < 120; w++) assert.ok(!shop.ITEM_BY_ID.get(shop.weekly(at(2026, 1, 6) + w * 7 * 864e5).id).month);
assert.ok(shop.SETS.every((s) => s.items.every((i) => !shop.ITEM_BY_ID.get(i).month)));
console.log('seasons: all passed');
