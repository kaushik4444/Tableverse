'use strict';
// Cup Pong: the shared physics (repeatable, straight in, off the table, off the rim), sides, turns, balls back, closing up, the last
// chance and the extra cups, checking of actions, and the bots.
require('./helpers/env');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const P = require('../public/games/cuppong-physics');
const E = require('../games/cuppong/engine');
const games = require('../games');
const { withSkill } = require('../games/botSkill');

let passed = 0;
function test(name, fn) { try { fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n' + e.stack); process.exitCode = 1; } }
const seeded = (seed) => () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const steady = () => 0.5; // a hand that never strays
const make = (n = 2, o = {}) => { const g = E.createGame(Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: `P${i}` })), { rng: steady, ...o }); g.turn = 0; g.ball = 0; return g; };
const up = (g) => `p${E.thrower(g)}`;
const at = (g, k = 0) => { const c = g.sides[E.targetOf(g)].cups[k]; return { type: 'throw', ...P.aimAt(c.x, c.y, 0), seq: g.seq }; };
const miss = (g) => ({ type: 'throw', x: 0, power: 0.45, arc: 0, seq: g.seq });
const go = (g, a) => { const r = E.applyAction(g, up(g), a); assert.ok(r.ok, r.error); return g.shot; };
/** The throw that bounces once and drops into a cup of the rack in front of the thrower. */
function bounce(g) {
  const cups = g.sides[E.targetOf(g)].cups;
  for (let power = 0; power < 0.6; power += 0.002) { const r = P.simulate(P.launch({ x: 0, power, arc: 0.4 }), cups); if (r.bounced) return { type: 'throw', x: 0, power, arc: 0.4, seq: g.seq }; }
  throw new Error('no bounce shot found');
}

test('the physics uses nothing that differs between browsers', () => {
  const code = fs.readFileSync(require.resolve('../public/games/cuppong-physics.js'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  for (const m of code.matchAll(/Math\.(\w+)/g)) assert.ok(['sqrt', 'min', 'max', 'abs'].includes(m[1]), `Math.${m[1]}`);
});

test('a throw at a cup drops into that cup, at every arc, and the same throw always ends the same', () => {
  for (const rows of [3, 4]) for (const arc of [0, 0.5, 1]) {
    const cups = E.rackOf(rows);
    for (const c of cups) { const s = P.launch(P.aimAt(c.x, c.y, arc)), r = P.simulate(s, cups); assert.equal(r.cup, c.id, `cup ${c.id} at arc ${arc}`); assert.equal(r.bounced, false); assert.deepEqual(P.simulate(s, cups), r); }
  }
});

test('racks stand on the table and no two cups overlap, however few are left', () => {
  const check = (spots) => { for (const [x, y] of spots) assert.ok(Math.abs(x) + P.CUP.r < P.TABLE.w / 2 && y + P.CUP.r < P.TABLE.l); spots.forEach((a, i) => spots.forEach((b, j) => { if (i < j) assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) >= 2 * P.CUP.r, `${spots.length} cups: ${i} and ${j}`); })); };
  check(P.triangle(4)); check(P.triangle(3)); for (let n = 1; n < 10; n++) { assert.equal(P.tight(n).length, n); check(P.tight(n)); }
});

test('a ball that lands twice is dead, and one off the table ends', () => {
  assert.equal(P.simulate(P.launch({ x: 0, power: 0, arc: 0 }), []).cup, null);
  assert.ok(P.simulate(P.launch({ x: 1, power: 1, arc: 1 }), E.rackOf(3)).t < 3);
});

test('two and three players are a side each; four are two against two, or everyone for themselves', () => {
  assert.equal(make(2).sides.length, 2); assert.equal(make(3).sides.length, 3); assert.equal(make(4, { teams: false }).sides.length, 4);
  const g = make(4); assert.deepEqual(g.players.map((p) => p.side), [0, 1, 0, 1]);
  assert.equal(up(g), 'p0'); go(g, miss(g)); assert.equal(up(g), 'p2', 'partners throw one ball each'); go(g, miss(g)); assert.equal(up(g), 'p1');
});

test('the very first turn is one ball; after that a turn is two', () => {
  const g = E.createGame([{ id: 'p0', name: 'A' }, { id: 'p1', name: 'B' }], { rng: steady }), first = g.turn;
  go(g, miss(g)); assert.notEqual(g.turn, first); const second = g.turn; go(g, miss(g)); assert.equal(g.turn, second); go(g, miss(g)); assert.equal(g.turn, first);
});

test('a cup that is hit goes; both balls in and they come back', () => {
  const g = make(); const id = g.sides[1].cups[2].id;
  assert.deepEqual(go(g, at(g, 2)).down, [id]); assert.equal(g.sides[1].cups.length, 5); assert.equal(g.shot.back, false);
  assert.equal(go(g, at(g)).back, true); assert.equal(g.turn, 0); assert.equal(g.ball, 0);
  go(g, at(g)); go(g, miss(g)); assert.equal(g.turn, 1);
});

test('off the table and in takes the nearest cup as well', () => {
  const g = make(), s = go(g, bounce(g));
  assert.equal(s.bounced, true); assert.equal(s.down.length, 2); assert.equal(g.sides[1].cups.length, 4);
  const [a, b] = s.down.map((id) => s.cups.find((c) => c.id === id)); assert.ok(Math.hypot(a.x - b.x, a.y - b.y) < 0.11);
});

test('closing up: once a match, before the first ball, and only when the cups stand apart', () => {
  const g = make(); assert.equal(E.canClose(g), false);
  g.sides[1].cups = g.sides[1].cups.filter((c) => [0, 2, 5].includes(c.id));
  assert.ok(E.canClose(g)); assert.ok(E.applyAction(g, 'p0', { type: 'rerack', seq: 0 }).ok);
  assert.deepEqual(g.sides[1].cups.map((c) => [c.x, c.y]), P.tight(3)); assert.deepEqual(g.sides[1].cups.map((c) => c.id), [0, 2, 5]);
  g.sides[1].cups = E.rackOf(3).slice(0, 3); assert.equal(E.applyAction(g, 'p0', { type: 'rerack', seq: 0 }).ok, false, 'only once');
});

test('the last chance: a miss ends the match; clearing the other rack stands three cups up on both sides, and there is no second one', () => {
  const near = () => { const g = make(); g.sides[1].cups = g.sides[1].cups.slice(0, 1); g.sides[0].cups = g.sides[0].cups.slice(0, 2); return g; };
  let g = near(); assert.equal(go(g, at(g)).cleared, true); assert.deepEqual(g.last, { side: 1, against: 0 }); assert.equal(up(g), 'p1');
  go(g, at(g)); assert.equal(up(g), 'p1', 'it throws until it misses'); go(g, miss(g)); assert.equal(g.phase, 'gameOver'); assert.equal(g.winner, 0);
  g = near(); go(g, at(g)); go(g, at(g)); assert.equal(go(g, at(g)).extra, true); assert.deepEqual(g.sides.map((s) => s.cups.length), [3, 3]); assert.equal(g.turn, 0); assert.equal(g.last, null);
  g.sides[1].cups = g.sides[1].cups.slice(0, 1); go(g, at(g)); assert.equal(g.phase, 'gameOver', 'no more last chances');
  g = make(2, { last: false }); g.sides[1].cups = g.sides[1].cups.slice(0, 1); go(g, at(g)); assert.equal(g.winner, 0, 'or none at all, if the host says so');
});

test('everyone for themselves: choose whose cups, the last side left wins, and places follow the order of going out', () => {
  const g = make(3); assert.equal(E.targetOf(g), 1);
  assert.equal(E.applyAction(g, 'p0', { type: 'target', side: 0, seq: 0 }).ok, false); assert.ok(E.applyAction(g, 'p0', { type: 'target', side: 2, seq: 0 }).ok); assert.equal(E.targetOf(g), 2);
  g.sides[2].cups = g.sides[2].cups.slice(0, 1); go(g, at(g)); go(g, miss(g)); assert.equal(g.sides[2].out, true); assert.equal(g.phase, 'playing'); assert.equal(g.turn, 1); assert.equal(E.targetOf(g), 0);
  assert.equal(E.applyAction(g, 'p1', { type: 'target', side: 2, seq: g.seq }).ok, false, 'not at a side that is out');
  g.sides[0].cups = g.sides[0].cups.slice(0, 1); go(g, at(g)); go(g, miss(g));
  assert.deepEqual(E.results(g).map((r) => r.score), [1, 2, 0]); assert.deepEqual(E.results(g).map((r) => r.winner), [false, true, false]);
});

test('resigning at any moment leaves a table that can go on', () => {
  for (const who of ['p0', 'p1', 'p2']) for (const last of [false, true]) {
    const g = make(3); if (last) { g.sides[1].cups = g.sides[1].cups.slice(0, 1); go(g, at(g)); }
    assert.ok(E.applyAction(g, who, { type: 'resign' }).ok); assert.equal(g.phase, 'playing');
    const side = Number(who[1]); assert.notEqual(g.turn, side); assert.notEqual(E.targetOf(g), side); assert.notEqual(E.targetOf(g), g.turn); go(g, miss(g));
  }
  const g = make(4); E.applyAction(g, 'p3', { type: 'resign' }); assert.deepEqual(E.results(g).map((r) => r.winner), [true, false, true, false], 'partners win and lose together');
});

test('what is not a throw is refused, and a second copy of a throw does not count', () => {
  const g = make(), ok = at(g);
  for (const bad of [null, 5, {}, { type: 'x', seq: 0 }, { ...ok, x: NaN }, { ...ok, x: 2 }, { ...ok, power: -1 }, { ...ok, arc: '0' }, { ...ok, seq: 4 }]) assert.equal(E.applyAction(g, 'p0', bad).ok, false, JSON.stringify(bad));
  assert.equal(E.applyAction(g, 'p1', ok).error, 'Not your turn'); go(g, ok); assert.match(E.applyAction(g, 'p0', ok).error, /try again/);
});

test('a view holds no private state, and a spectator is nobody', () => {
  const t = games.get('cuppong').create([{ id: 'p0', name: 'Ann' }, { id: 'p1', name: 'Bo' }], {}, seeded(4)), v = t.view('p0');
  assert.equal(JSON.stringify(v).includes('rng'), false); assert.equal(t.view('x').me, -1); assert.equal(v.size, 6);
  t.scrub(['Ann'], 'Player'); assert.equal(t.view('p1').sides[0].name, 'Player');
});

test('Sharp beats Easy, and bots finish every kind of match without a refused throw', () => {
  const rng = seeded(8); let won = 0;
  for (let i = 0; i < 30; i++) {
    const g = E.createGame([{ id: 'p0', name: 'A' }, { id: 'p1', name: 'B' }], { rng }), sharp = i % 2;
    while (g.phase === 'playing') { const s = E.thrower(g), r = E.applyAction(g, up(g), E.botAction(g, withSkill(rng, s === sharp ? 'sharp' : 'easy'))); assert.ok(r.ok, r.error); }
    if (g.winner === sharp) won++;
  }
  assert.ok(won >= 24, `Sharp won ${won} of 30`);
  for (const [n, o] of [[3, { cups: 10 }], [4, { cups: 10 }], [4, { teams: false }], [2, { last: false }]]) for (let i = 0; i < 6; i++) {
    const g = E.createGame(Array.from({ length: n }, (_, k) => ({ id: `p${k}`, name: `P${k}` })), { rng, ...o });
    while (g.phase === 'playing') { const r = E.applyAction(g, up(g), E.botAction(g, withSkill(rng, 'fair'))); assert.ok(r.ok, r.error); }
    assert.ok(g.throws < 250);
  }
});

console.log(`\n${passed} cup pong tests passed`);
