'use strict';
// Pool: the shared physics (repeatable, balls stay on the table, spin), the rules of eight-ball, checking of actions, the match and the bots.
require('./helpers/env');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const P = require('../public/games/pool-physics');
const E = require('../games/pool/engine');
const games = require('../games');
const { withSkill } = require('../games/botSkill');

let passed = 0;
function test(name, fn) { try { fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n' + e.stack); process.exitCode = 1; } }
const seeded = (seed) => () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const two = (o = {}) => E.createGame([{ id: 'a', name: 'Ann' }, { id: 'b', name: 'Bo' }], { rng: seeded(9), ...o });
/** A table set by hand, past the break, with Ann (seat 0) to play. */
function set(balls, more = {}) {
  const g = two(more.o);
  g.balls = balls.map(([id, x, y]) => ({ id, x, y })); g.broken = true; g.hand = null; g.turn = 0; g.groups = ['plain', 'striped'];
  return Object.assign(g, more.g);
}
const at = (g, id) => g.balls.find((b) => b.id === id);
/** The shot that sends the white full at a ball. */
const hit = (g, id, power = 0.4, more = {}) => { const w = at(g, 0), b = at(g, id); return { type: 'shoot', angle: Math.atan2(b.x - w.x, b.y - w.y), power, seq: g.seq, ...more }; };
const act = (g, who, a) => E.applyAction(g, who, a);

test('the physics uses nothing that differs between browsers', () => {
  const code = fs.readFileSync(require.resolve('../public/games/pool-physics.js'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  for (const m of code.matchAll(/Math\.(\w+)/g)) assert.ok(['sqrt', 'min', 'max', 'ceil', 'abs'].includes(m[1]), `Math.${m[1]}`);
});

test('the same shot always ends the same, and stepping it along gives the server\u2019s result', () => {
  const g = two(), start = [P.strike(0.5, 0.44, { angle: 0.01, power: 1, side: 0.3, top: -0.2 }), ...g.balls.filter((b) => b.id)];
  const a = P.simulate(start), b = P.simulate(JSON.parse(JSON.stringify(start))), s = P.create(start);
  assert.deepEqual(a, b);
  while (!s.done) s.step();
  assert.deepEqual(s.balls.map(({ id, x, y }) => ({ id, x, y })), a.balls);
  assert.ok(a.t < P.MAX_TIME, 'the balls come to rest by themselves');
});

test('after any shot every ball lies on the cloth, none on another, and none is lost', () => {
  const rng = seeded(3);
  for (let i = 0; i < 60; i++) {
    const g = two({ rng }), r = P.simulate([P.strike(0.5, 0.44, { angle: (rng() * 2 - 1) * 3.1, power: rng(), side: rng() * 2 - 1, top: rng() * 2 - 1 }), ...g.balls.filter((b) => b.id)]);
    assert.equal(r.balls.length + r.fallen.length, 16);
    for (const b of r.balls) assert.ok(b.x > -0.02 && b.x < 1.02 && b.y > -0.02 && b.y < 2.02, `ball ${b.id} at ${b.x}, ${b.y}`);
    for (const p of r.balls) for (const q of r.balls) if (p.id < q.id) assert.ok(Math.hypot(p.x - q.x, p.y - q.y) > 2 * P.R - 0.002, `${p.id} and ${q.id} overlap`);
  }
});

test('a knock gives no energy: top spin runs on, back spin comes back, side turns the ball at the cushion', () => {
  const run = (top) => { const s = P.create([P.strike(0.5, 0.4, { angle: 0, power: 0.55, top }), { id: 1, x: 0.5, y: 0.9 }]); while (s.t < 0.7) s.step(); return s.balls[0].y; };
  assert.ok(run(1) > run(0) && run(0) > run(-1), 'follow, stun, draw');
  assert.ok(run(-1) < 0.8, 'back spin brings the white back');
  const rail = (side) => { const s = P.create([P.strike(0.5, 1.5, { angle: 0, power: 0.4, side })]); while (!s.done && s.t < 1.4) s.step(); return s.balls[0].x; };
  assert.ok(rail(1) > 0.55 && rail(-1) < 0.45 && Math.abs(rail(0) - 0.5) < 1e-9);
});

test('the line on the table tells the truth: the ball it meets and the way that ball leaves', () => {
  const me = P.strike(0.3, 0.4, { angle: 0.3, power: 0.5 }), ball = { id: 5, x: 0.3 + 0.9 * Math.sin(0.33), y: 0.4 + 0.9 * Math.cos(0.33) }, s = P.sight([me, ball]);
  assert.equal(s.ball, 5);
  const e = P.create([me, ball]); while (!e.events.length) e.step();
  const b = e.balls.find((q) => q.id === 5); assert.ok(Math.abs(Math.atan2(b.vx, b.vy) - Math.atan2(...s.go)) < 1e-9);
  assert.ok(Math.abs(Math.hypot(s.path.at(-1)[0] - ball.x, s.path.at(-1)[1] - ball.y) - 2 * P.R) < 1e-9, 'the ghost touches it');
});

test('the rack: fifteen balls that touch no other, the 8 in the middle, one of each group in the back corners', () => {
  for (let i = 1; i < 30; i++) {
    const r = E.rack(seeded(i * 31)); assert.deepEqual(r.map((b) => b.id), Array.from({ length: 15 }, (_, k) => k + 1));
    for (const p of r) for (const q of r) if (p.id < q.id) assert.ok(Math.hypot(p.x - q.x, p.y - q.y) >= 2 * P.R);
    const back = r.filter((b) => b.y > Math.max(...r.map((q) => q.y)) - 0.01).sort((a, b) => a.x - b.x);
    assert.notEqual(E.kindOf(back[0].id), E.kindOf(back[4].id)); assert.ok(Math.abs(r[7].x - 0.5) < 0.001);
  }
});

test('a fair pot after the break decides the groups and shoots again; a miss passes the turn', () => {
  const g = set([[0, 0.5, 0.6], [3, 0.5, 1.2], [9, 0.2, 0.3], [8, 0.8, 1.7]], { g: { groups: [null, null] } });
  at(g, 3).x = 0.1; at(g, 3).y = 1.9; at(g, 0).x = 0.4; at(g, 0).y = 1.6; // straight into the top left pocket
  assert.ok(act(g, 'a', hit(g, 3, 0.4, { top: -0.7 })).ok); // straight behind it, so without back spin the white would follow it in
  assert.deepEqual(g.groups, ['plain', 'striped']); assert.equal(g.turn, 0); assert.equal(g.shot.set, 'plain'); assert.equal(g.shot.again, true);
  const m = set([[0, 0.5, 0.5], [3, 0.5, 1.2], [9, 0.2, 0.3], [8, 0.8, 1.7]]);
  assert.ok(act(m, 'a', hit(m, 3, 0.45)).ok); assert.equal(m.shot.foul, null); assert.equal(m.turn, 1); assert.equal(m.hand, null);
});

test('fouls: the wrong ball first, nothing met, nothing reaches a cushion, the white falls; each gives the white in hand', () => {
  const lay = () => set([[0, 0.5, 0.5], [3, 0.5, 1.2], [9, 0.2, 0.9], [8, 0.8, 1.7]]);
  let g = lay(); act(g, 'a', hit(g, 9)); assert.equal(g.shot.foul, 'wrong');
  g = lay(); act(g, 'a', { type: 'shoot', angle: 1.5, power: 0.1, seq: 0 }); assert.equal(g.shot.foul, 'nothing');
  g = lay(); at(g, 0).y = 1.1; act(g, 'a', hit(g, 3, 0.09)); assert.equal(g.shot.foul, 'soft');
  g = lay(); act(g, 'a', { type: 'shoot', angle: Math.atan2(-0.5, -0.5), power: 0.5, seq: 0 }); assert.equal(g.shot.foul, 'scratch');
  assert.equal(g.turn, 1); assert.equal(g.hand, 'table'); assert.ok(at(g, 0), 'the white is back on the table');
  assert.equal(act(g, 'b', { ...hit(g, 9), cue: { x: 0.8, y: 1.71 } }).error, 'The white lies on another ball');
  assert.equal(act(g, 'b', { ...hit(g, 9), cue: { x: 1.2, y: 1 } }).error, 'Set the white on the table');
  assert.ok(act(g, 'b', { ...hit(g, 9), cue: { x: 0.6, y: 1 } }).ok); assert.deepEqual(g.shot.start.cue.slice(0, 2), [0.6, 1]);
});

test('without a foul the white may not be moved, and for the break it stays behind the line', () => {
  const g = set([[0, 0.5, 0.5], [3, 0.5, 1.2], [8, 0.8, 1.7]]);
  assert.ok(act(g, 'a', { ...hit(g, 3), cue: { x: 0.2, y: 1.5 } }).ok); assert.deepEqual(g.shot.start.cue.slice(0, 2), [0.5, 0.5]);
  const b = two(), id = b.players[b.turn].id;
  assert.match(act(b, id, { type: 'shoot', angle: 0, power: 1, seq: 0, cue: { x: 0.5, y: 0.9 } }).error, /behind the line/);
});

test('the 8: in the called pocket it wins; elsewhere, early or with a foul it loses; uncalled it is refused', () => {
  const last = (o) => set([[0, 0.4, 1.6], [8, 0.1, 1.9], [9, 0.8, 0.3]], { o });
  let g = last(); assert.equal(act(g, 'a', hit(g, 8)).error, 'Call a pocket for the 8 first');
  assert.ok(act(g, 'a', hit(g, 8, 0.35, { call: 4, top: -0.7 })).ok); assert.equal(g.winner, 0); assert.equal(g.reason, 'the 8 is down'); assert.equal(g.phase, 'gameOver');
  g = last(); act(g, 'a', hit(g, 8, 0.35, { call: 5, top: -0.7 })); assert.equal(g.winner, 1); assert.match(g.reason, /another pocket/);
  g = last({ call: false }); act(g, 'a', hit(g, 8, 0.35, { top: -0.7 })); assert.equal(g.winner, 0, 'calling can be switched off');
  g = last(); g.balls.push({ id: 3, x: 0.8, y: 1.2 }); act(g, 'a', hit(g, 8, 0.35, { call: 4, top: -0.7 })); assert.equal(g.winner, 1); assert.match(g.reason, /too early/);
});

test('the 8 on the break goes back on its spot and the breaker shoots again', () => {
  const g = two(); g.balls = [[0, 0.4, 0.4], [8, 0.1, 0.1], [3, 0.5, 1.2]].map(([id, x, y]) => ({ id, x, y }));
  const who = g.turn; act(g, g.players[who].id, hit(g, 8, 0.35, { top: -0.7 }));
  assert.equal(g.shot.spotted, true); assert.deepEqual([at(g, 8).x, at(g, 8).y], [0.5, 1.5]); assert.equal(g.turn, who); assert.equal(g.phase, 'playing');
});

test('a match goes to the chosen number of racks, and the breaks alternate', () => {
  const g = two({ race: 2 }), first = g.breaker;
  Object.assign(g, { balls: [{ id: 0, x: 0.4, y: 1.6 }, { id: 8, x: 0.1, y: 1.9 }, { id: 9, x: 0.8, y: 0.3 }], broken: true, hand: null, turn: 0, groups: ['plain', 'striped'] });
  act(g, 'a', hit(g, 8, 0.35, { call: 4, top: -0.7 }));
  assert.deepEqual(g.racks, [1, 0]); assert.equal(g.phase, 'playing'); assert.equal(g.breaker, 1 - first); assert.equal(g.turn, g.breaker); assert.equal(g.balls.length, 16); assert.equal(g.hand, 'line'); assert.deepEqual(g.groups, [null, null]);
});

test('what is not a shot is refused, and a second copy of a shot does not play', () => {
  const g = set([[0, 0.5, 0.5], [3, 0.5, 1.2], [8, 0.8, 1.7]]), ok = hit(g, 3);
  for (const bad of [null, 5, {}, { type: 'x' }, { ...ok, angle: NaN }, { ...ok, angle: 9 }, { ...ok, power: 0 }, { ...ok, power: 2 }, { ...ok, side: 3 }, { ...ok, top: '1' }, { ...ok, seq: 7 }]) assert.equal(act(g, 'a', bad).ok, false, JSON.stringify(bad));
  assert.equal(act(g, 'b', ok).error, 'Not your turn'); assert.equal(act(g, 'z', ok).ok, false);
  assert.ok(act(g, 'a', ok).ok); assert.match(act(g, 'b', ok).error, /aim again/);
  assert.ok(act(g, 'a', { type: 'resign' }).ok); assert.equal(g.winner, 1); assert.deepEqual(E.results(g).map((r) => r.winner), [false, true]);
});

test('a view is the same table for both players and a spectator, and holds no private state', () => {
  const t = games.get('pool').create([{ id: 'a', name: 'Ann' }, { id: 'b', name: 'Bo' }], {}, seeded(4)), [a, b, s] = ['a', 'b', 'x'].map((id) => t.view(id));
  assert.deepEqual(a.balls, b.balls); assert.equal(s.me, -1); assert.equal(s.myTurn, false); assert.notEqual(a.myTurn, b.myTurn); assert.equal('rng' in a, false);
  t.scrub(['Ann'], 'Player'); assert.equal(t.view('b').players[0].name, 'Player');
});

test('Sharp beats Easy, and bots finish a rack without a refused shot', () => {
  const rng = seeded(21); let won = 0;
  for (let i = 0; i < 16; i++) {
    const g = two({ rng }), sharp = i % 2;
    while (g.phase === 'playing') { const r = act(g, g.players[g.turn].id, E.botAction(g, g.turn, withSkill(rng, g.turn === sharp ? 'sharp' : 'easy'))); assert.ok(r.ok, r.error); }
    assert.ok(g.shots < 120, `${g.shots} shots`); if (g.winner === sharp) won++;
  }
  assert.ok(won >= 12, `Sharp won ${won} of 16`);
});

console.log(`\n${passed} pool tests passed`);
