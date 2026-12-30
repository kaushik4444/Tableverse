'use strict';
// Darts: the fields of the board, counting down with busts and doubles, the way to finish, round the clock, high score, legs, checking of
// actions, places, and the bots.
require('./helpers/env');
const assert = require('node:assert/strict');
const B = require('../public/games/darts-board');
const E = require('../games/darts/engine');
const games = require('../games');
const { withSkill } = require('../games/botSkill');

let passed = 0;
function test(name, fn) { try { fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n' + e.stack); process.exitCode = 1; } }
const seeded = (seed) => () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const steady = () => 0.5; // a hand that never strays
const make = (n = 2, o = {}) => { const g = E.createGame(Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: `P${i}` })), { rng: steady, ...o }); g.turn = 0; g.first = 0; return g; };
const to = (g, n, m = 1) => { const c = n ? B.centre(n, m) : { x: 1.2, y: 0 }, r = E.applyAction(g, g.players[g.turn].id, { type: 'throw', x: c.x, y: c.y, seq: g.seq }); assert.ok(r.ok, r.error); return g.shot; };

test('every field of the board counts what it says, and off the board counts nothing', () => {
  for (const f of B.FIELDS) { const c = B.centre(f.n, f.m), h = B.hit(c.x, c.y); assert.deepEqual([h.n, h.m, h.points], [f.n, f.m, f.points], `${f.n} x ${f.m}`); }
  assert.deepEqual([...B.ORDER].sort((a, b) => a - b), Array.from({ length: 20 }, (_, i) => i + 1));
  assert.equal(B.hit(0, 0).points, 50); assert.equal(B.hit(0, -0.95).points, 40, '20 is at the top'); assert.equal(B.hit(1.05, 0).points, 0);
});

test('301 counts down over three darts and passes the turn', () => {
  const g = make(); to(g, 20, 3); to(g, 20, 3); assert.equal(g.turn, 0); const s = to(g, 20, 3);
  assert.deepEqual([s.sum, s.end, g.players[0].left, g.turn], [180, true, 121, 1]); assert.equal(E.viewFor(g, 'p1').board.darts.length, 3, 'the darts stay to be looked at'); assert.equal(E.viewFor(g, 'p1').thrown, 0);
});

test('below 0 is a bust: the turn ends and none of it counts', () => {
  const g = make(); g.players[0].left = g.turnFrom = 30; to(g, 20); assert.equal(g.players[0].left, 10); const s = to(g, 11);
  assert.deepEqual([s.bust, s.sum, g.players[0].left, g.turn], [true, 0, 30, 1]);
});

test('exactly 0 wins; with Double to finish only a double or the bull does, and 1 is a bust', () => {
  const g = make(); g.players[0].left = g.turnFrom = 20; to(g, 20); assert.deepEqual([g.phase, g.winner], ['gameOver', 0]);
  const d = make(2, { out: 'double' }); d.players[0].left = d.turnFrom = 20; assert.equal(to(d, 20).bust, true); d.turn = 0; d.players[0].left = d.turnFrom = 20; assert.equal(to(d, 19).bust, true, '1 is left');
  d.turn = 0; d.fresh = true; d.players[0].left = d.turnFrom = 50; to(d, 25, 2); assert.equal(d.phase, 'gameOver');
});

test('the way to finish adds up, ends on a double when it must, and is not offered when there is none', () => {
  for (const double of [false, true]) for (let left = 1; left <= 180; left++) for (const darts of [1, 2, 3]) {
    const c = E.checkout(left, darts, double); if (!c) continue;
    assert.ok(c.list.length <= darts); assert.equal(c.list.reduce((n, f) => n + f.points, 0), left); if (double) assert.equal(c.list[c.list.length - 1].m, 2);
  }
  assert.ok(E.checkout(170, 3, true)); assert.equal(E.checkout(169, 3, true), null); assert.ok(E.checkout(180, 3, false)); assert.equal(E.checkout(1, 3, true), null);
});

test('round the clock: only the next number counts, doubles and trebles skip, and the middle ends it', () => {
  const g = make(2, { game: 'clock' }); to(g, 5); assert.equal(g.players[0].left, 1); to(g, 1); assert.equal(g.players[0].left, 2); to(g, 2, 3); assert.equal(g.players[0].left, 5);
  g.turn = 0; g.fresh = true; g.players[0].left = 20; to(g, 20, 3); assert.equal(g.players[0].left, 21, 'the middle cannot be skipped'); to(g, 25); assert.equal(g.phase, 'gameOver');
});

test('high score: eight turns each, and a draw is thrown off', () => {
  const g = make(2, { game: 'high' }); for (let i = 0; i < 16; i++) for (let k = 0; k < 3; k++) to(g, 20);
  assert.equal(g.phase, 'playing', 'level after eight turns'); for (let k = 0; k < 3; k++) to(g, 20, 3); for (let k = 0; k < 3; k++) to(g, 20); assert.deepEqual([g.phase, g.winner], ['gameOver', 0]);
});

test('legs: the next leg begins with the other player, and the match ends at the goal', () => {
  const g = make(2, { legs: 2 }); g.players[0].left = g.turnFrom = 20; to(g, 20); assert.deepEqual([g.phase, g.leg, g.turn, g.players[0].legs, g.players[1].left], ['playing', 2, 1, 1, 301]);
  g.turn = 0; g.players[0].left = g.turnFrom = 20; to(g, 20); assert.deepEqual([g.phase, g.winner], ['gameOver', 0]);
});

test('resigning passes the turn on, and the last one left wins', () => {
  const g = make(3); assert.ok(E.applyAction(g, 'p0', { type: 'resign' }).ok); assert.equal(g.turn, 1); assert.equal(E.applyAction(g, 'p0', { type: 'resign' }).ok, false); assert.ok(E.applyAction(g, 'p2', { type: 'resign' }).ok);
  assert.deepEqual([g.phase, g.winner], ['gameOver', 1]); assert.deepEqual(E.results(g).map((r) => r.winner), [false, true, false]);
});

test('what is not a throw is refused, and a second copy of a throw does not count', () => {
  const g = make(), ok = { type: 'throw', x: 0, y: 0, seq: 0 };
  for (const bad of [null, 5, {}, { ...ok, x: NaN }, { ...ok, x: 2 }, { ...ok, y: '0' }, { ...ok, seq: 3 }, { ...ok, type: 'x' }]) assert.equal(E.applyAction(g, 'p0', bad).ok, false, JSON.stringify(bad));
  assert.equal(E.applyAction(g, 'p1', ok).error, 'Not your turn'); assert.ok(E.applyAction(g, 'p0', ok).ok); assert.match(E.applyAction(g, 'p0', ok).error, /try again/); assert.equal(g.players[0].darts, 1);
});

test('a view holds no private state, and a spectator is nobody', () => {
  const t = games.get('darts').create([{ id: 'p0', name: 'Ann' }, { id: 'p1', name: 'Bo' }], {}, seeded(4)); assert.equal(JSON.stringify(t.view('p0')).includes('rng'), false); assert.equal(t.view('x').me, -1);
  t.scrub(['Ann'], 'Player'); assert.equal(t.view('p1').players[0].name, 'Player');
});

test('Sharp beats Easy, and bots finish every kind of game without a refused throw', () => {
  const rng = seeded(8); let won = 0;
  const run = (g, skill) => { let n = 0; while (g.phase === 'playing') { const r = E.applyAction(g, g.players[g.turn].id, E.botAction(g, withSkill(rng, skill))); assert.ok(r.ok, r.error); assert.ok(++n < 3000); } };
  for (let i = 0; i < 20; i++) { const g = E.createGame([{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }], { rng }), sharp = i % 2; while (g.phase === 'playing') { g.rng = withSkill(rng, g.turn === sharp ? 'sharp' : 'easy'); assert.ok(E.applyAction(g, g.players[g.turn].id, E.botAction(g)).ok); } if (g.winner === sharp) won++; }
  assert.ok(won >= 15, `Sharp won ${won} of 20`);
  for (const game of E.GAMES) for (const out of ['any', 'double']) for (const n of [2, 6]) run(E.createGame(Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: `P${i}` })), { rng, game, out, legs: 2 }), 'fair');
});

console.log(`\n${passed} darts tests passed`);
