'use strict';
// A game that animates a walking token tells the server how long the walk takes, so bots wait for it.
const assert = require('node:assert/strict');
const pacing = require('../games/pacing');
const games = require('../games');
const { WALK_STEP_MS: STEP } = require('../games/propertyrivals/board');

let passed = 0;
const test = (name, fn) => { try { fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n' + e.stack); process.exitCode = 1; } };

test('holds queue one after another and only run out with time', () => {
  const g = {};
  assert.equal(pacing.remaining(g), 0);
  pacing.hold(g, 1000); pacing.hold(g, 500);
  const r = pacing.remaining(g);
  assert.ok(r > 1400 && r <= 1500, `remaining ${r}`);
});

const people = (n) => Array.from({ length: n }, (_, i) => ({ id: i ? 'p' + i : 'me', name: 'P' + i }));

test('Property Rivals: a longer walk holds the bots for longer', () => {
  const E = require('../games/propertyrivals/engine'); const A = require('../games/propertyrivals/actions');
  const play = (d1, d2) => {
    const g = E.createGame(people(3), {}, () => 0.5);
    assert.equal(pacing.remaining(g), 0);
    const q = [d1, d2].map((d) => (d - 0.5) / 6); g.rng = () => (q.length ? q.shift() : 0.5);
    assert.ok(A.applyAction(g, 'me', { type: 'roll' }).ok);
    return pacing.remaining(g);
  };
  const short = play(1, 2), long = play(5, 6);
  assert.ok(short >= 3 * STEP, `short walk holds ${short}`);
  assert.ok(long > short + 7 * STEP, `an 11-square walk holds much longer: ${long} vs ${short}`);
});

test('Property Rivals: long card advances reserve the full walk', () => {
  const E = require('../games/propertyrivals/engine');
  const g = E.createGame(people(2), {}, () => 0.5);
  g.players[0].pos = 5;
  E.pass(g, 0, 20);
  const hold = pacing.remaining(g);
  assert.ok(hold > 20 * STEP + 2200 - 50, `20-square walk holds ${hold}`);
});

test('Property Rivals: a card right round the board takes no longer than 20 squares, and the page walks at the same speed', () => {
  const B = require('../games/propertyrivals/board'), E = require('../games/propertyrivals/engine');
  const src = require('node:fs').readFileSync(require.resolve('../public/games/propertyrivals.js'), 'utf8');
  const page = new Function(`${src.match(/const STEP_MS = \d+;/)[0]} ${src.match(/const LONG = [^;]+;/)[0]} return stepMs;`)();
  for (let n = 1; n < 40; n++) { assert.equal(page(n), B.walkStepMs(n), `${n} squares`); assert.ok(n * page(n) <= 20 * STEP + 40); }
  const g = E.createGame(people(2), {}, () => 0.5);
  E.pass(g, 0, 39);
  assert.ok(pacing.remaining(g) <= 20 * STEP + 2200 + 40);
});

test('Snakes and Ladders: the hold covers the walk and a snake or ladder slide', () => {
  const g = games.get('snakesladders').create(people(2), {}, () => 0.5);
  g.act('me', { type: 'roll' }); // a 4
  assert.ok(g.holdMs() >= 4 * 480, `holds ${g.holdMs()}`);
});

test('Ludo: a move holds the bots for the walk', () => {
  const g = games.get('ludo').create(people(2), {}, () => 0.999999);
  g.act('me', { type: 'ready' });
  g.act('p1', { type: 'ready' });
  assert.ok(g.act('me', { type: 'roll' }).ok, 'a six gives a move');
  assert.ok(g.act('me', { type: 'move', token: 0 }).ok, 'apply the move');
  assert.ok(g.holdMs() >= 1650, `one step plus settle holds about 1700 ms, got ${g.holdMs()}`);
});

test('Ludo: the plugin scales the engine reservation for fast bots', () => {
  const g = games.get('ludo').create(people(2), {}, () => 0.999999);
  g.setPacingScale(0.5);
  g.act('me', { type: 'ready' });
  g.act('p1', { type: 'ready' });
  g.act('me', { type: 'roll' });
  g.act('me', { type: 'move', token: 0 });
  // the roll's own 1000 ms hold (so a die can be read) queues in front of the 1700 ms walk, both halved: 1350 ms
  assert.ok(g.holdMs() > 1300 && g.holdMs() <= 1350, `scaled roll + one-step hold is about 1350 ms, got ${g.holdMs()}`);
});

test('a scale shortens the reservation at the time it is made, so the bots wait exactly that long', () => {
  const g = {};
  pacing.setScale(g, 0.25);
  pacing.hold(g, 4000); // 1000 ms reserved
  pacing.hold(g, 4000); // queues another 1000 ms behind it
  const r = pacing.remaining(g);
  assert.ok(r > 1900 && r <= 2000, `two holds of 4000 at scale 0.25 give ~2000 ms: ${r}`);
});

test('holdLatest replaces the earlier reservation instead of queuing behind it', () => {
  const g = {};
  pacing.setScale(g, 1);
  pacing.hold(g, 10000); // an earlier shot reserved 10 s
  pacing.holdLatest(g, 1000); // the latest shot needs only 1 s
  const r = pacing.remaining(g);
  assert.ok(r > 900 && r <= 1000, `the latest hold alone applies, about 1000 ms: ${r}`);
});

console.log(`\n${passed} pacing tests passed`);
