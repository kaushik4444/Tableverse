'use strict';
// Bowling game engine and plugin: turn flow, validation, stale sequence numbers, reconnects, secrecy, bots, results.
const assert = require('assert');
const bowling = require('../games/bowling');
const engine = require('../games/bowling/engine');
const model = require('../games/bowling/model');
const scoring = require('../games/bowling/scoring');
const sim = require('../scripts/bowling-sim');

let n = 0;
function t(name, fn) { fn(); n += 1; }
const seeded = (seed) => { let s = seed; return () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; };
const people = (k) => Array.from({ length: k }, (_, i) => ({ id: `p${i}`, name: `Player${i}` }));
const roll = (g, id, extra = {}) => g.act(id, { type: 'roll', x: 0.4, angle: 0, power: 0.7, hook: -0.35, seq: g.view(id).seq, ...extra });
const SAFE = { x: 0, angle: 0, power: 0.6, hook: 0 };
/** Plays the table with a given input maker until it is over; returns the number of rolls. */
function playOut(g, inputFor, guard = 400) {
  let k = 0;
  while (!g.isOver() && k < guard) {
    const id = g.awaiting()[0];
    const r = g.act(id, inputFor(id, g));
    assert.ok(r.ok, r.error);
    k += 1;
  }
  assert.ok(g.isOver(), 'the game did not finish');
  return k;
}

t('plugin contract and seat rules', () => {
  assert.strictEqual(bowling.id, 'bowling');
  assert.deepStrictEqual([bowling.seats.min, bowling.seats.max, bowling.seats.default], [2, 6, 2]);
  assert.strictEqual(bowling.stats.kind, 'none');
  assert.ok(bowling.rules.length >= 4 && bowling.options.some((o) => o.key === 'timeLimit'));
  for (const k of [1, 7]) assert.throws(() => bowling.create(people(k), {}, seeded(1)));
  assert.throws(() => engine.createGame(people(2)), /seed/);
  const g = bowling.create(people(2), {}, seeded(1));
  for (const f of ['view', 'scrub', 'act', 'awaiting', 'botAction', 'botDelayMs', 'holdMs', 'setPacingScale', 'autoAction', 'isOver', 'results']) assert.strictEqual(typeof g[f], 'function', f);
  assert.deepStrictEqual(g.awaiting(), ['p0']);
  assert.strictEqual(g.autoAction(), null);
  assert.strictEqual(g.isOver(), false);
});

t('turn order: a frame is finished before the next seat rolls, then the frame advances', () => {
  const eg = engine.createGame(people(3), { seed: 'order' });
  const seatsRolled = [];
  const frames = [];
  for (let i = 0; i < 40 && eg.phase === 'playing'; i += 1) {
    const view = engine.viewFor(eg, 'p0');
    seatsRolled.push(view.turn);
    frames.push(view.frame);
    assert.ok(engine.applyAction(eg, `p${view.turn}`, { type: 'roll', ...SAFE, seq: view.seq }).ok);
  }
  // every seat's frame number never goes backwards, and within a frame seats are visited in order
  const lastFrame = [0, 0, 0];
  for (let i = 0; i < seatsRolled.length; i += 1) {
    assert.ok(frames[i] >= lastFrame[seatsRolled[i]]);
    lastFrame[seatsRolled[i]] = frames[i];
  }
  // frame 1 is shared out in seat order before frame 2 starts for seat 0
  const firstF2 = frames.indexOf(2);
  assert.ok(firstF2 > 0);
  assert.ok(seatsRolled.slice(0, firstF2).every((s, i, a) => i === 0 || s >= a[i - 1]), 'seats go in order within a frame');
  assert.strictEqual(seatsRolled[firstF2], 0);
});

t('a strike ends the frame at once; an open frame takes two balls', () => {
  const eg = engine.createGame(people(2), { seed: 'x' });
  eg.rolls[0] = [];
  // force the result by playing and looking at what happened
  for (let i = 0; i < 60 && eg.phase === 'playing'; i += 1) {
    const v = engine.viewFor(eg, 'p0');
    const who = v.turn;
    const beforeLen = eg.rolls[who].length;
    const beforeFrame = v.frame;
    assert.ok(engine.applyAction(eg, `p${who}`, { type: 'roll', ...SAFE, seq: v.seq }).ok);
    const sh = eg.shot;
    if (beforeFrame < 10) {
      if (sh.strike || sh.ball === 2) assert.notStrictEqual(eg.turn === who && engine.viewFor(eg, 'p0').frame === beforeFrame, true, 'frame should be over');
      else assert.strictEqual(eg.turn, who, 'ball two is the same player');
    }
    assert.strictEqual(eg.rolls[who].length, beforeLen + 1);
  }
});

t('wrong seat, unknown player, bad action and finished game are refused without changing anything', () => {
  const g = bowling.create(people(2), {}, seeded(2));
  const snap = JSON.stringify(g.view('p0'));
  assert.deepStrictEqual(roll(g, 'p1'), { ok: false, error: 'Not your turn' });
  assert.strictEqual(roll(g, 'nobody').ok, false);
  assert.strictEqual(roll(g, null).ok, false);
  for (const a of [null, undefined, 5, 'roll', [], {}, { type: 'resign' }, { type: 'flick' }]) assert.strictEqual(g.act('p0', a).ok, false);
  assert.strictEqual(JSON.stringify(g.view('p0')), snap);
});

t('input is validated: ranges, types and non-finite numbers', () => {
  const g = bowling.create(people(2), {}, seeded(3));
  const snap = JSON.stringify(g.view('p0'));
  const base = { type: 'roll', x: 0, angle: 0, power: 0.5, hook: 0, seq: 0 };
  const bad = [
    { ...base, x: 1.5 }, { ...base, x: -2 }, { ...base, angle: 9 }, { ...base, power: -1 }, { ...base, power: 1.2 }, { ...base, hook: 3 },
    { ...base, x: NaN }, { ...base, power: Infinity }, { ...base, hook: '0' }, { ...base, angle: null }, { ...base, x: undefined },
    { type: 'roll', seq: 0 }, { ...base, seq: '0' }, { ...base, seq: 0.5 }, { ...base, seq: null }, { ...base, seq: undefined }, { ...base, seq: NaN },
  ];
  for (const a of bad) assert.strictEqual(g.act('p0', a).ok, false, JSON.stringify(a));
  assert.strictEqual(JSON.stringify(g.view('p0')), snap, 'a refused roll must not change anything');
  assert.ok(g.act('p0', base).ok);
});

t('stale and duplicate sequence numbers are refused', () => {
  const g = bowling.create(people(2), {}, seeded(4));
  const v0 = g.view('p0');
  assert.ok(g.act('p0', { type: 'roll', ...SAFE, seq: v0.seq }).ok);
  const after = JSON.stringify(g.view('p0'));
  // the same message again (double tap, network retry): refused
  const dup = g.act('p0', { type: 'roll', ...SAFE, seq: v0.seq });
  assert.strictEqual(dup.ok, false);
  assert.strictEqual(JSON.stringify(g.view('p0')), after);
  // a far-future number is refused too
  assert.strictEqual(g.act(g.awaiting()[0], { type: 'roll', ...SAFE, seq: 99 }).ok, false);
  // the current number works
  assert.ok(g.act(g.awaiting()[0], { type: 'roll', ...SAFE, seq: g.view('p0').seq }).ok);
});

t('a reconnect sees the final state and never rolls again', () => {
  const g = bowling.create(people(2), {}, seeded(5));
  roll(g, 'p0');
  const a = g.view('p0');
  const b = g.view('p0'); // a reconnect asks again
  const c = g.view('p1');
  assert.deepStrictEqual(a, b);
  assert.strictEqual(c.seq, a.seq);
  assert.strictEqual(a.seq, 1);
  assert.strictEqual(g.view('spectator').me, -1);
  assert.strictEqual(g.view('spectator').myTurn, false);
  assert.deepStrictEqual(g.view(null).shot, a.shot);
  assert.strictEqual(a.shot.seq, 1);
  // a client still holding the old number cannot replay the old shot
  assert.strictEqual(g.act(g.awaiting()[0], { type: 'roll', ...SAFE, seq: 0 }).ok, false);
});

t('the same seed and the same inputs always give the same game', () => {
  const run = (seed) => {
    const eg = engine.createGame(people(3), { seed });
    const inputs = seeded(9);
    playOut({
      view: (id) => engine.viewFor(eg, id), act: (id, a) => engine.applyAction(eg, id, a), awaiting: () => [`p${eg.turn}`], isOver: () => eg.phase === 'gameOver',
    }, (id, g) => ({ type: 'roll', x: inputs() * 0.6 - 0.3, angle: 0, power: 0.6 + inputs() * 0.3, hook: inputs() * 0.4, seq: g.view(id).seq }));
    return JSON.stringify(eg.rolls);
  };
  assert.strictEqual(run('same'), run('same'));
  assert.notStrictEqual(run('same'), run('other'));
});

t('nothing about the seed or future rolls reaches a client', () => {
  const eg = engine.createGame(people(2), { seed: 'TOP-SECRET-SEED-77' });
  const dump = () => JSON.stringify([engine.viewFor(eg, 'p0'), engine.viewFor(eg, 'p1'), engine.viewFor(eg, 'x'), eg.shot]);
  assert.ok(!dump().includes('TOP-SECRET'));
  for (let i = 0; i < 6; i += 1) engine.applyAction(eg, `p${eg.turn}`, { type: 'roll', ...SAFE, seq: eg.seq });
  assert.ok(!dump().includes('TOP-SECRET'));
  assert.ok(!('seed' in engine.viewFor(eg, 'p0')));
  const v = engine.viewFor(eg, 'p0');
  // the view shows balls already rolled and the rack now, nothing ahead
  assert.strictEqual(v.cards[0].frames.filter((f) => f.rolls.length).length <= 3, true);
  const plug = bowling.create(people(2), {}, seeded(7));
  roll(plug, 'p0');
  assert.ok(!/seed/i.test(JSON.stringify(plug.view('p0'))));
});

t('tenth frame: extra balls after a strike or spare, fresh racks, and the game ends after the last seat', () => {
  const eg = engine.createGame(people(2), { seed: 'tenth' });
  eg.rolls[0] = Array(9).fill(10); // nine strikes
  eg.rolls[1] = Array(9).fill(10);
  eg.standing[0] = model.ALL_PINS.slice();
  eg.standing[1] = model.ALL_PINS.slice();
  // the frame counter follows the rolls: the next ball is frame 10 for both; seat 0 is up
  assert.strictEqual(engine.viewFor(eg, 'p0').frame, 10);
  let guard = 0;
  while (eg.phase === 'playing' && guard++ < 20) {
    const v = engine.viewFor(eg, 'p0');
    const nb = engine.nextFor(eg, v.turn);
    assert.strictEqual(v.standing.length, nb.standing, 'the rack shown matches the rack the scoring expects');
    assert.ok(engine.applyAction(eg, `p${v.turn}`, { type: 'roll', ...SAFE, seq: v.seq }).ok);
  }
  assert.strictEqual(eg.phase, 'gameOver');
  for (const r of eg.rolls) {
    assert.ok(scoring.isComplete(r));
    assert.ok(r.length >= 11 && r.length <= 21);
  }
  assert.strictEqual(roll(bowling.create(people(2), {}, seeded(1)), 'zz').ok, false);
  assert.deepStrictEqual(engine.applyAction(eg, 'p0', { type: 'roll', ...SAFE, seq: eg.seq }), { ok: false, error: 'The game is over' });
});

t('the rack carried between balls is what the first ball left', () => {
  const eg = engine.createGame(people(2), { seed: 'rack' });
  for (let i = 0; i < 40 && eg.phase === 'playing'; i += 1) {
    const before = engine.viewFor(eg, 'p0');
    const who = before.turn;
    engine.applyAction(eg, `p${who}`, { type: 'roll', ...SAFE, seq: before.seq });
    const sh = eg.shot;
    assert.deepStrictEqual(sh.standing, before.standing);
    assert.ok(sh.pinsDown.every((p) => before.standing.includes(p)));
    const after = engine.viewFor(eg, 'p0');
    if (after.turn === who && after.frame === before.frame && sh.count < before.standing.length) { // a cleared rack in the tenth frame is set up again
      assert.deepStrictEqual(after.standing, before.standing.filter((p) => !sh.pinsDown.includes(p)), 'ball two faces what ball one left');
    }
  }
});

t('bots finish every game for two to six players and play only legal rolls', () => {
  for (let k = 2; k <= 6; k += 1) {
    for (let s = 1; s <= 4; s += 1) {
      const rng = seeded(k * 1000 + s);
      const g = bowling.create(people(k), {}, rng);
      const moves = playOut(g, () => g.botAction());
      assert.ok(moves >= k * 11 && moves <= k * 21, `${k} players, ${moves} rolls`);
      const r = g.results();
      assert.strictEqual(r.length, k);
      assert.ok(r.every((x) => x.score >= 0 && x.score <= 300));
      assert.ok(r.some((x) => x.winner) || r.every((x) => x.draw));
    }
  }
});

t('a bot never sends an out-of-range input, whatever rack it faces', () => {
  const rng = seeded(31);
  const eg = engine.createGame(people(2), { seed: 'bots' });
  for (let i = 0; i < 600; i += 1) {
    const racks = [[0], [6, 9], [0, 4, 7], model.ALL_PINS, [1, 2, 3, 5]];
    eg.standing[0] = racks[i % racks.length].slice();
    eg.rolls[0] = [];
    const a = engine.botAction(eg, 0, rng);
    assert.ok(model.cleanInput(a), JSON.stringify(a));
    assert.strictEqual(a.seq, eg.seq);
  }
});

t('human-like input of every kind completes a game', () => {
  const rand = sim.makeRand(5);
  for (const name of Object.keys(sim.PROFILES)) {
    const g = bowling.create(people(4), {}, seeded(77));
    playOut(g, (id, gg) => {
      const e = gg.view(id);
      return { type: 'roll', ...sim.humanInput(e.standing, sim.PROFILES[name], rand, 1), seq: e.seq };
    });
    assert.ok(g.isOver());
  }
});

t('results: single winner, shared win on a tie, a two-player tie and an all-way tie are a draw', () => {
  const finish = (lists) => {
    const eg = engine.createGame(people(lists.length), { seed: 'r' });
    lists.forEach((l, i) => { eg.rolls[i] = l; });
    eg.phase = 'gameOver';
    return engine.results(eg);
  };
  const open = (pins) => [pins, 0, ...Array(18).fill(0)].slice(0, 20); // a legal game scoring `pins` in frame 1
  const a = finish([open(5), open(3), open(2)]);
  assert.deepStrictEqual(a.map((x) => x.winner), [true, false, false]);
  assert.deepStrictEqual(a.map((x) => x.score), [5, 3, 2]);
  const b = finish([open(5), open(5), open(2)]);
  assert.deepStrictEqual(b.map((x) => x.winner), [true, true, false]);
  assert.ok(b.every((x) => !x.draw));
  const c = finish([open(4), open(4)]);
  assert.deepStrictEqual(c.map((x) => [x.winner, x.draw]), [[false, true], [false, true]]);
  const d = finish([open(4), open(4), open(4)]);
  assert.ok(d.every((x) => x.draw && !x.winner));
  const view = (() => { const eg = engine.createGame(people(3), { seed: 'r' }); [open(5), open(5), open(2)].forEach((l, i) => { eg.rolls[i] = l; }); eg.phase = 'gameOver'; return engine.viewFor(eg, 'p0'); })();
  assert.deepStrictEqual(view.winners, [0, 1]);
  assert.strictEqual(view.draw, false);
});

t('pacing: a roll holds the bots until it has played out', () => {
  const g = bowling.create(people(2), {}, seeded(8));
  g.setPacingScale(1);
  assert.strictEqual(g.holdMs(), 0);
  roll(g, 'p0');
  const h = g.holdMs();
  const { ms } = g.view('p0').shot;
  assert.ok(h > ms && h < ms + 2000, `hold ${h} for a roll of ${ms}`);
  g.setPacingScale(0.001);
  roll(g, g.awaiting()[0]);
  assert.ok(g.holdMs() < 20);
  const d = g.botDelayMs();
  assert.ok(d >= 1400 && d < 1900);
});

t('names are scrubbed from the view and the log', () => {
  const g = bowling.create(people(2), {}, seeded(10));
  roll(g, 'p0');
  assert.ok(JSON.stringify(g.view('p1')).includes('Player0'));
  g.scrub(['Player0'], 'Someone');
  const dump = JSON.stringify(g.view('p1'));
  assert.ok(!dump.includes('Player0'));
  assert.ok(dump.includes('Someone'));
});

t('a shorter game: three or five frames, extra balls in the last one, and nothing else is accepted', () => {
  for (const frames of [3, 5]) {
    const g = bowling.create(people(2), { frames: String(frames) }, seeded(20 + frames));
    assert.strictEqual(g.view('p0').frames, frames);
    assert.strictEqual(g.view('p0').cards[0].frames.length, frames);
    const moves = playOut(g, () => g.botAction());
    assert.ok(moves >= 2 * (frames + 1) && moves <= 2 * (2 * frames + 1), `${moves} rolls`);
    assert.ok(g.results().every((x) => x.score >= 0 && x.score <= frames * 30));
  }
  assert.strictEqual(scoring.scorecard([10, 10, 10, 10, 10], 3).final, 90, 'the most a three-frame game can score');
  assert.deepStrictEqual(scoring.nextBall([10, 10, 10], 3), { frame: 3, ball: 2, standing: 10 });
  assert.throws(() => engine.createGame(people(2), { seed: 'x', frames: 4 }), /length/);
});

t('bumpers are off unless the host asks, and keep every ball out of the gutter', () => {
  assert.strictEqual(bowling.create(people(2), {}, seeded(1)).view('p0').bumpers, false);
  const g = bowling.create(people(2), { bumpers: 'on', frames: '3' }, seeded(2));
  assert.strictEqual(g.view('p0').bumpers, true);
  playOut(g, (id, gg) => ({ type: 'roll', x: 0.8, angle: 0.9, power: 0.6, hook: 0, seq: gg.view(id).seq }));
  assert.ok(g.view('p0').log.every((l) => !/gutter/.test(l.card)));
});

t('splits: the head pin is down and the rest stand apart', () => {
  for (const s of [[6, 9], [3, 5], [1, 9], [3, 6, 9]]) assert.ok(engine.isSplit(s), s.join());
  for (const s of [[0, 6, 9], [6], [1, 2], [1, 3, 6], [], [4, 7, 8]]) assert.ok(!engine.isSplit(s), s.join());
});

t('strikes in a row are counted for each player', () => {
  const eg = engine.createGame(people(2), { seed: 'row' });
  const row = [0, 0];
  for (let i = 0; i < 40 && eg.phase === 'playing'; i += 1) {
    const a = engine.botAction(eg, eg.turn, seeded(i + 3));
    assert.ok(engine.applyAction(eg, `p${eg.turn}`, a).ok);
    const s = eg.shot;
    row[s.seat] = s.strike ? row[s.seat] + 1 : s.ball === 1 || !s.spare ? 0 : row[s.seat];
    assert.strictEqual(s.streak, row[s.seat]);
  }
});

t('a roll travels as a few numbers: the throw, not a film of it', () => {
  const g = bowling.create(people(2), {}, seeded(12));
  roll(g, 'p0');
  const v = g.view('p1');
  assert.deepStrictEqual(Object.keys(v.shot.thrown).sort(), ['bumpers', 'input', 'jitter', 'standing']);
  assert.ok(JSON.stringify(v.shot).length < 1400);
  assert.deepStrictEqual(v.timing, { settleMs: engine.SETTLE_MS });
});

console.log(`bowling-engine: ${n} tests passed`);
