'use strict';
// Everything that changes by date must go on by itself: no list may run out, nothing may repeat too soon, and every picture must exist.
// This walks through five years, day by day, the way the server would see them.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const shop = require('../lib/shop');
const { seasonOf, badgeOf } = require('../lib/seasons');
const { gameOfDay, dayFor, LIST, GAME_DAY_COINS } = require('../lib/gameOfDay');
const { goalOf, weekOf, weekEnds, GOALS } = require('../lib/tableChallenge');
const { puzzleOf, rngOf, shiftDay } = require('../lib/dailyPuzzle');
const { DEFS } = require('../lib/achievements');
const DAY = 864e5, START = Date.UTC(2026, 11, 28), DAYS = 5 * 365;
const has = (f) => assert.ok(fs.existsSync(path.join(__dirname, '../public', f)), `${f} is missing`);
const open = () => true;

const weeks = new Map(), months = new Map(), games = [], goals = new Map();
for (let d = 0; d < DAYS; d++) {
  const now = START + d * DAY + 9 * 36e5, day = new Date(now).toISOString().slice(0, 10);
  // the daily puzzle: numbered one after the other, with its own numbers every day
  assert.equal(puzzleOf(day).number, d + 1); assert.ok(['easy', 'medium', 'hard'].includes(puzzleOf(day).difficulty));
  // the game of the day: always one, and it ends at midnight
  const g = gameOfDay(now, open); assert.equal(g.day, day); assert.equal(g.endsAt, `${shiftDay(day, 1)}T00:00:00.000Z`); games.push(g.id);
  // the month: a theme with its picture and badge, two things sold only in it
  const s = seasonOf(now); months.set(s.key, s.id); assert.equal(badgeOf(s.key).art, `season-${s.id}`);
  assert.equal([...shop.ITEM_BY_ID.values()].filter((i) => i.month && shop.onSale(i, now)).length, 2, day);
  // the item of the week: on sale, cheaper, the same from Monday to Sunday
  const w = shop.weekly(now), week = weekOf(now); assert.ok(w.price < w.was && Date.parse(w.until) > now);
  assert.ok(shop.onSale(shop.ITEM_BY_ID.get(w.id), now), `${w.id} is on sale on ${day}`);
  assert.equal(weeks.get(week) || w.id, w.id); weeks.set(week, w.id);
  goals.set(week, goalOf(week).id); assert.ok(Date.parse(weekEnds(week)) > now);
}
assert.equal(new Set(Array.from({ length: 400 }, (_, i) => rngOf(shiftDay('2026-12-28', i))())).size, 400, 'every day has its own puzzle');
assert.equal(months.size, 61); assert.equal(new Set([...months.values()]).size, 12);
const apart = (list, n) => { const seen = new Map(); list.forEach((x, i) => { if (seen.has(x)) assert.ok(i - seen.get(x) >= n, `${x} comes back after ${i - seen.get(x)}`); seen.set(x, i); }); return seen; };
assert.equal(apart(games, LIST.length).size, LIST.length, 'every game has its day before one comes back');
assert.ok(apart([...weeks.values()], 10).size >= 50, 'the offer of the week walks through the catalogue');
apart([...goals.values()], GOALS.length);

// switched-off games are skipped, and a missing list never stops the server
const off = new Set(LIST.slice(0, 15));
for (let d = 0; d < 400; d++) { const now = START + d * DAY, a = gameOfDay(now, (id) => !off.has(id)), b = gameOfDay(now + DAY, (id) => !off.has(id)); assert.ok(!off.has(a.id)); assert.notEqual(a.id, b.id, 'never the same game twice running'); }
assert.equal(gameOfDay(START, () => false), null);
// a game counts for the day it was started in, up to three hours past midnight, and only then
const g = gameOfDay(START + DAY - 1, open);
assert.equal(dayFor(g.id, START + DAY - 1, open), '2026-12-28'); assert.equal(dayFor(g.id, START + DAY + 2 * 36e5, open), '2026-12-28'); assert.equal(dayFor(g.id, START + DAY + 4 * 36e5, open), null);
assert.ok(GAME_DAY_COINS > 0 && GAME_DAY_COINS <= shop.COINS_PER_GAME + shop.COINS_PER_WIN);

// things that arrive later: hidden before their day, new for a month, announced in order, at full price while new
const later = [...shop.ITEM_BY_ID.values()].filter((i) => i.from).sort((a, b) => (a.from < b.from ? -1 : 1));
for (const i of later) {
  const at = Date.parse(i.from); assert.ok(at && new Date(at).toISOString().slice(0, 10) === i.from, i.id);
  assert.ok(!shop.onSale(i, at - 1) && shop.onSale(i, at) && shop.isNew(i, at) && !shop.isNew(i, at + 31 * DAY), i.id);
  assert.equal(shop.priceOf(i, at), i.price);
}
for (let m = 0; m < 12; m++) assert.ok(later.some((i) => i.from.startsWith(`2027-${String(m + 1).padStart(2, '0')}`)) || m === 0, `something new arrives in month ${m + 1} of 2027`);
assert.equal(shop.nextArrival(START).on, '2026-12-30'); assert.equal(shop.nextArrival(Date.UTC(2027, 0, 16)).on, '2027-02-01'); assert.equal(shop.nextArrival(Date.UTC(2030, 0, 1)), null);
for (const s of shop.SETS) assert.ok(shop.setOnSale(s, Date.UTC(2028, 0, 1)), `${s.id} goes on sale`);
assert.ok(shop.SETS.filter((s) => shop.setOnSale(s, START)).length >= 7);

// Settings shows a colour from the day the Shop sells it
const arrives = /const ARRIVES = (\{[^}]*\})/.exec(fs.readFileSync(path.join(__dirname, '../public/app.js'), 'utf8'))[1];
for (const c of shop.COLOURS.filter((x) => x.from && Date.parse(x.from) > START)) assert.ok(arrives.includes(`${c.id.slice(7)}: '${c.from}'`), `${c.id} has its day in Settings`);

for (const b of DEFS) has(`badges/${b.id}.webp`);
console.log('runs by itself: all passed');
