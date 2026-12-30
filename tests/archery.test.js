'use strict';
// Archery: the rings, wind and distance, a bow that is not full, ends and turns, places when level, last archer standing, checking of
// actions, and the bots.
require('./helpers/env');
const assert = require('node:assert/strict');
const E = require('../games/archery/engine');
const games = require('../games');
const { withSkill } = require('../games/botSkill');

let passed = 0;
function test(name, fn) { try { fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n' + e.stack); process.exitCode = 1; } }
const seeded = (seed) => () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const make = (n = 2, o = {}) => { const g = E.createGame(Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: `P${i}` })), { rng: () => 0.5, wind: 'off', ...o }); g.turn = g.first = 0; return g; };
const shoot = (g, x = 0, y = 0, draw = 1) => { const r = E.applyAction(g, g.players[g.turn].id, { type: 'shoot', x, y, draw, seq: g.seq }); assert.ok(r.ok, r.error); return g.shot; };
const ring = (points) => (points ? (10.5 - points) / 10 : 1.2); // a place inside that ring
const end = (g, ...points) => points.forEach((p) => shoot(g, ring(p)));

test('ten rings from the middle out, and nothing outside them', () => {
  for (let p = 1; p <= 10; p++) assert.equal(E.ringOf(ring(p)), p); assert.equal(E.ringOf(0), 10); assert.equal(E.ringOf(1.01), 0);
});

test('the wind pushes the arrow its way, and further when the target is far', () => {
  const near = make(2, { distance: 'near' }), far = make(2, { distance: 'far' }); near.wind = { x: 4, y: 0 }; far.wind = { x: 4, y: 0 }; const a = shoot(near).x, b = shoot(far).x; assert.ok(a > 0.1 && b > a * 2, `${a} ${b}`);
  const g = make(); g.wind = { x: -5, y: 0 }; assert.ok(shoot(g).x < 0); assert.equal(shoot(g, 5 * E.PUSH * E.reachOf(g)).points, 10, 'aimed against it, it is a ten');
});

test('an arrow from a bow that is not full falls short', () => { const g = make(); assert.ok(shoot(g, 0, 0, 0.5).y > 0.3); assert.equal(shoot(g, 0, 0, 1).points, 10); });

test('three arrows each, then the target moves back and another archer begins', () => {
  const g = make(); assert.equal(E.metres(g), 30); end(g, 9, 9, 9); assert.deepEqual([g.turn, g.round, g.players[0].total], [1, 1, 27]); end(g, 8, 8, 8); assert.deepEqual([g.round, g.turn, E.metres(g)], [2, 1, 40]);
  assert.deepEqual(E.viewFor(g, 'p0').players.map((p) => p.card), [[27], [24]]); assert.equal(E.viewFor(g, 'p0').old, true);
});

test('level points go to more tens, then to the very middle, and otherwise are shared', () => {
  const g = make(2, { ends: 1 }); end(g, 10, 8, 9); end(g, 9, 9, 9); assert.deepEqual(g.winners, [0], 'a ten decides');
  const h = make(2, { ends: 1 }); end(h, 9, 9, 9); end(h, 9, 9, 9); assert.deepEqual(h.winners, [0, 1]); assert.equal(E.viewFor(h, 'p0').draw, true); assert.deepEqual(E.results(h).map((r) => r.score), [1, 1]);
});

test('last archer standing: the lowest goes after each end, and the furthest arrow decides when level', () => {
  const g = make(3, { mode: 'last' }); end(g, 9, 9, 9); end(g, 10, 7, 8); end(g, 9, 8, 8); assert.equal(g.players[1].out, true, '25 each, but one arrow was further out'); assert.equal(g.shot.outs, 1);
  while (g.phase === 'playing') end(g, ...(g.turn === 2 ? [10, 10, 10] : [5, 5, 5])); assert.deepEqual(g.winners, [2]); assert.deepEqual(E.results(g).map((r) => r.score), [1, 0, 2]);
  assert.equal(make(2, { mode: 'last' }).mode, 'points', 'two archers play for points');
});

test('resigning passes the turn on, and the last one left wins', () => {
  const g = make(3); shoot(g); assert.ok(E.applyAction(g, 'p0', { type: 'resign' }).ok); assert.equal(g.turn, 1); assert.ok(E.applyAction(g, 'p1', { type: 'resign' }).ok); assert.deepEqual([g.phase, g.winners], ['gameOver', [2]]);
});

test('what is not a shot is refused, and a second copy of a shot does not count', () => {
  const g = make(), ok = { type: 'shoot', x: 0, y: 0, draw: 1, seq: 0 };
  for (const bad of [null, 5, {}, { ...ok, x: NaN }, { ...ok, x: 3 }, { ...ok, draw: 0.1 }, { ...ok, draw: 2 }, { ...ok, seq: 3 }, { ...ok, type: 'x' }]) assert.equal(E.applyAction(g, 'p0', bad).ok, false, JSON.stringify(bad));
  assert.equal(E.applyAction(g, 'p1', ok).error, 'Not your turn'); assert.ok(E.applyAction(g, 'p0', ok).ok); assert.match(E.applyAction(g, 'p0', ok).error, /try again/);
});

test('a view holds no private state, and a spectator is nobody', () => {
  const t = games.get('archery').create([{ id: 'p0', name: 'Ann' }, { id: 'p1', name: 'Bo' }], {}, seeded(4)); assert.equal(JSON.stringify(t.view('p0')).includes('rng'), false); assert.equal(t.view('x').me, -1);
  t.scrub(['Ann'], 'Player'); assert.equal(t.view('p1').players[0].name, 'Player');
});

test('Sharp beats Easy, and bots finish every kind of match', () => {
  const rng = seeded(8); let won = 0;
  for (let i = 0; i < 30; i++) { const g = E.createGame([{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }], { rng }), sharp = i % 2; while (g.phase === 'playing') { g.rng = withSkill(rng, g.turn === sharp ? 'sharp' : 'easy'); assert.ok(E.applyAction(g, g.players[g.turn].id, E.botAction(g)).ok); } if (g.winners[0] === sharp) won++; }
  assert.ok(won >= 22, `Sharp won ${won} of 30`);
  for (const mode of ['points', 'last']) for (const distance of ['grow', 'near', 'far']) for (const wind of ['off', 'strong']) { const g = E.createGame(Array.from({ length: 6 }, (_, i) => ({ id: `p${i}`, name: `P${i}` })), { rng, mode, distance, wind, ends: 8 }); let n = 0; while (g.phase === 'playing') { assert.ok(E.applyAction(g, g.players[g.turn].id, E.botAction(g)).ok); assert.ok(++n < 200); } assert.ok(g.winners.length); }
});

console.log(`\n${passed} archery tests passed`);
