'use strict';
// Smash Bricks: rules that give the same board in every browser, the moves of a page made again by the server, resent and rushed moves, a
// page that goes silent, stones, lives, races, pauses, places, and the bots.
require('./helpers/env');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const R = require('../public/games/smashbricks-rules');
const E = require('../games/smashbricks/engine');
const games = require('../games');

let passed = 0;
function test(name, fn) { try { fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n' + e.stack); process.exitCode = 1; } }
const seeded = (seed) => () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const make = (n = 2, o = {}) => { const clock = { now: 1000 }, g = E.createGame(Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: `P${i}` })), o, seeded(11), () => clock.now); return { g, clock }; };
const follow = (S) => { const t = R.comingTo(S); return Math.round((t === null ? S.x : Math.max(0, Math.min(R.W, t + 3))) * 10) + (S.wait > 0 ? R.LAUNCH : 0); };
/** Plays `n` ticks of seat 0 as its page does: its own copy of the board, fifteen ticks a message. */
function play({ g, clock }, L, n) { for (let done = 0; done < n;) { const t = L.t, xs = []; for (let k = 0; k < 15 && done < n && !L.out; k++, done++) { const x = follow(L); xs.push(x); R.step(L, x, []); } if (!xs.length) return; clock.now += xs.length * R.TICK_MS; assert.ok(E.applyAction(g, 'p0', { type: 'moves', t, xs }).ok); } }

test('the rules use nothing that differs between browsers', () => {
  const code = fs.readFileSync(require.resolve('../public/games/smashbricks-rules.js'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  for (const m of code.matchAll(/Math\.(\w+)/g)) assert.ok(['sqrt', 'min', 'max', 'abs', 'floor', 'round', 'imul', 'sign', 'ceil'].includes(m[1]), `Math.${m[1]}`);
});

test('the server makes the same board from the same moves, step for step', () => {
  const t = make(1), L = R.copy(t.g.boards[0]); play(t, L, 1500); assert.ok(L.points > 0 && L.smashed > 3); assert.deepEqual(t.g.boards[0], L);
});

test('moves that were sent already are skipped, moves from the future are not made', () => {
  const t = make(1), xs = [500, 500, 500]; E.applyAction(t.g, 'p0', { type: 'moves', t: 0, xs }); E.applyAction(t.g, 'p0', { type: 'moves', t: 0, xs: [...xs, 480] }); assert.equal(t.g.boards[0].t, 4);
  assert.equal(E.applyAction(t.g, 'p0', { type: 'moves', t: 50, xs }).late, true); assert.equal(t.g.boards[0].t, 4);
});

test('nobody can play faster than the clock', () => {
  const t = make(1); for (let i = 0; i < 20; i++) E.applyAction(t.g, 'p0', { type: 'moves', t: t.g.boards[0].t, xs: Array(60).fill(500) }); assert.ok(t.g.boards[0].t <= E.BURST, `${t.g.boards[0].t}`);
  t.clock.now += 1000; E.applyAction(t.g, 'p0', { type: 'moves', t: t.g.boards[0].t, xs: Array(60).fill(500) }); assert.ok(t.g.boards[0].t > E.BURST - 1);
});

test('what is not a list of moves is refused', () => {
  const { g } = make(1); for (const bad of [null, {}, { type: 'moves' }, { type: 'moves', t: 0, xs: [] }, { type: 'moves', t: 0, xs: ['1'] }, { type: 'moves', t: 0, xs: [1.5] }, { type: 'moves', t: 0, xs: [-1] }, { type: 'moves', t: 0, xs: [99999] }, { type: 'moves', t: 0.5, xs: [1] }, { type: 'moves', t: 0, xs: Array(500).fill(1) }, { type: 'tick' }]) assert.equal(E.applyAction(g, 'p0', bad).ok, false, JSON.stringify(bad));
  assert.equal(E.applyAction(g, 'x', { type: 'moves', t: 0, xs: [1] }).ok, false);
});

test('the board of a silent page goes on by itself, so nobody can hide with the last ball', () => {
  const { g, clock } = make(2); E.applyAction(g, null, { type: 'tick', at: clock.now }); clock.now += 1000; E.applyAction(g, null, { type: 'tick', at: clock.now }); assert.equal(g.boards[0].t, 0);
  for (let i = 0; i < 600 && g.phase === 'playing'; i++) { clock.now += 150; E.applyAction(g, null, { type: 'tick', at: clock.now }); } assert.equal(g.phase, 'gameOver');
});

test('everybody gets the same first wall; a long run sends stones to the others', () => {
  const { g } = make(3); assert.deepEqual(g.boards[0].bricks, g.boards[2].bricks); const S = g.boards[1], n = R.left(S); R.stones(S, 1); assert.ok(R.left(S) > n && R.left(S) < n + R.COLS, 'with a gap in it');
  const t = make(2), g2 = t.g, B = g2.boards[0], one = () => { t.clock.now += R.TICK_MS; E.applyAction(g2, 'p0', { type: 'moves', t: B.t, xs: [follow(B)] }); };
  while (B.wait > 0 || !B.balls.length) one(); B.combo = 11; for (let i = 0; i < 400 && !B.sent; i++) one(); // the ball flies up to the wall: the next brick is the twelfth
  assert.equal(B.sent, 1); assert.equal(g2.event.type, 'stones'); const was = R.left(g2.boards[1]); for (let i = 0; i < 20; i++) E.applyAction(g2, null, { type: 'tick', at: (t.clock.now += 150) }); assert.ok(R.left(g2.boards[1]) > was, 'the row came in');
});

test('three lives, then out: the last one playing wins, whatever the points', () => {
  const { g } = make(3); g.boards[1].points = 900; E.resign(g, 1); assert.equal(g.phase, 'playing'); E.resign(g, 0); assert.deepEqual([g.phase, g.winner], ['gameOver', 2]); assert.deepEqual(E.results(g).map((r) => r.place), [2, 3, 1]);
});

test('a race: no lives, and the first through the walls wins', () => {
  const { g } = make(2, { goal: 'walls3' }); assert.equal(g.boards[0].lives, null); g.bots = new Set(['p0', 'p1']); let at = 1000; while (g.phase === 'playing' && at < 3e6) E.applyAction(g, null, { type: 'tick', at: (at += 150) }); assert.equal(g.reason, 'walls'); assert.equal(g.boards[g.winner].wall, 3);
});

test('a pause stops the clock', () => {
  const { g, clock } = make(2); g.bots = new Set(['p1']); E.applyAction(g, null, { type: 'tick', at: clock.now }); E.pauseClock(g, clock.now); clock.now += 60000; E.resumeClock(g, clock.now); E.applyAction(g, null, { type: 'tick', at: clock.now }); assert.ok(g.boards[1].t < 20, `${g.boards[1].t}`);
});

test('one alone wins nothing and loses nothing, and the views and names are clean', () => {
  const t = games.get('smashbricks').create([{ id: 'a', name: 'Ann' }], {}, seeded(3)); assert.equal(JSON.stringify(t.view('a')).includes('credit'), false); t.scrub(['Ann'], 'Player'); assert.equal(t.view('a').players[0].name, 'Player'); t.endEarly(); assert.equal(t.isOver(), true); assert.equal(t.results()[0].winner, false); assert.equal(t.view('a').endedEarly, true);
});

console.log(`\n${passed} smash bricks tests passed`);
