'use strict';
// Bowling rolls: the pin physics (public/games/bowling-physics.js) and the hand's error (games/bowling/model.js). Determinism,
// validation, legality, symmetry, and calibration with seeded runs. A roll takes a few milliseconds, so samples are kept small and
// the bands leave room for sampling error; `node scripts/bowling-sim.js 1000` gives sharper numbers.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const model = require('../games/bowling/model');
const physics = require('../public/games/bowling-physics');
const scoring = require('../games/bowling/scoring');
const sim = require('../scripts/bowling-sim');

let n = 0;
function t(name, fn) { fn(); n += 1; console.log(`  ok  ${name}`); }
const FULL = model.ALL_PINS;
const pocket = (side = 1) => model.aimFor(FULL, { side });
const roll = (o) => model.roll({ seed: 's', seat: 0, frame: 1, ball: 0, standing: FULL, input: pocket(), ...o });
const rate = (count, make, hit) => { let s = 0; for (let i = 0; i < count; i += 1) if (hit(roll(make(i)))) s += 1; return s / count; };
const strike = (r) => r.count === 10;

t('same arguments always give the same result, and the client gets the same pins from the public throw', () => {
  for (let i = 0; i < 40; i += 1) {
    const a = roll({ seed: `d${i}` });
    assert.deepStrictEqual(a, roll({ seed: `d${i}` }));
    // what travels to the client is JSON: played again from that, the same pins fall and the roll takes as long
    const again = physics.run(JSON.parse(JSON.stringify(a.thrown)));
    assert.deepStrictEqual(again.down, a.pinsDown);
    assert.strictEqual(Math.round(again.time * 1000), a.ms);
  }
});

t('the physics uses only arithmetic that is exact in every browser', () => {
  const code = fs.readFileSync(path.join(__dirname, '../public/games/bowling-physics.js'), 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
  const used = [...new Set(code.match(/Math\.\w+/g))].sort();
  assert.deepStrictEqual(used, ['Math.abs', 'Math.max', 'Math.min', 'Math.sqrt']);
  assert.ok(!/\*\*|Date|performance|random/.test(code));
});

t('seed, seat, frame and ball each change the hand\'s error', () => {
  const key = (o) => JSON.stringify(roll(o).thrown);
  const b = key({});
  for (const o of [{ seed: 'other' }, { seat: 1 }, { frame: 2 }, { ball: 1 }]) assert.notStrictEqual(key(o), b, JSON.stringify(o));
});

t('the result never carries the seed and never changes its inputs', () => {
  const standing = [0, 1, 2, 4], input = { ...pocket() }, frozen = JSON.stringify(input);
  const r = model.roll({ seed: 'SECRET-SEED-123', seat: 2, frame: 4, ball: 1, standing, input });
  assert.deepStrictEqual(standing, [0, 1, 2, 4]);
  assert.strictEqual(JSON.stringify(input), frozen);
  assert.ok(!JSON.stringify(r).includes('SECRET-SEED-123'));
});

t('any throw at any rack ends: pins down are a sorted subset of the standing pins, in a few seconds', () => {
  for (const standing of [FULL, [0, 4, 7], [6, 9], [3], [1, 2, 4, 5, 8], [0]]) {
    for (let i = 0; i < 60; i += 1) {
      const input = { x: (i % 21) / 10 - 1, angle: ((i * 7) % 21) / 10 - 1, power: (i % 11) / 10, hook: ((i * 3) % 21) / 10 - 1 };
      const r = model.roll({ seed: `p${i}`, seat: i % 6, frame: 1 + (i % 10), ball: i % 3, standing, input, bumpers: i % 4 === 0 });
      assert.ok(r.ok);
      assert.strictEqual(r.count, r.pinsDown.length);
      assert.ok(r.pinsDown.every((p) => standing.includes(p)));
      assert.deepStrictEqual(r.pinsDown, [...new Set(r.pinsDown)].sort((a, b) => a - b));
      assert.ok(r.ms > 500 && r.ms < 5500, `took ${r.ms} ms`);
      if (r.gutter) assert.strictEqual(r.count, 0);
    }
  }
});

t('pins that nothing touches stay up', () => {
  const s = physics.create({ input: { x: 1, angle: 1, power: 0.5, hook: 0 }, standing: FULL });
  while (!s.done) s.step();
  assert.ok(s.pins.every((p) => !physics.isDown(p) && p.uz === 1));
});

t('bad input is refused, never rolled', () => {
  const good = pocket();
  const bad = [
    null, undefined, 5, 'x', [], {},
    { ...good, x: 1.01 }, { ...good, x: -1.01 }, { ...good, angle: 2 }, { ...good, power: -0.01 }, { ...good, power: 1.01 },
    { ...good, hook: 1.5 }, { ...good, x: NaN }, { ...good, power: Infinity }, { ...good, hook: '0.2' }, { ...good, angle: null },
    { x: 0, angle: 0, power: 0.5 },
  ];
  for (const input of bad) assert.deepStrictEqual(roll({ input }), { ok: false, error: 'input' });
  for (const standing of [[], null, 'abc', [10], [-1], [1.5], [1, 1], ['1']]) assert.deepStrictEqual(roll({ standing }), { ok: false, error: 'standing' });
  for (const v of [-1, 1]) assert.ok(roll({ input: { x: v, angle: v, power: (v + 1) / 2, hook: v } }).ok, 'the limits themselves are fine');
});

t('a ball thrown off the lane is a gutter ball with no pins; with bumpers it comes back and takes some', () => {
  let taken = 0;
  for (let i = 0; i < 30; i += 1) for (const s of [-1, 1]) {
    const input = { x: s * 0.8, angle: s * 0.8, power: 0.7, hook: 0 };
    const r = roll({ seed: `g${i}`, input });
    assert.ok(r.gutter && r.count === 0);
    const b = roll({ seed: `g${i}`, input, bumpers: true });
    assert.ok(!b.gutter);
    taken += b.count;
  }
  assert.ok(taken / 60 > 2, `with bumpers ${taken / 60} pins`);
});

t('the safe (timeout) ball is valid, avoids the gutter and takes pins', () => {
  assert.ok(model.cleanInput(model.SAFE_INPUT));
  let total = 0;
  for (let i = 0; i < 150; i += 1) { const r = roll({ seed: `safe${i}`, input: model.SAFE_INPUT }); total += r.count; assert.ok(!r.gutter); }
  assert.ok(total / 150 > 4 && total / 150 < 9, `safe ball average ${total / 150}`);
});

t('left and right are alike, and a good curve into the pocket strikes about half the time', () => {
  const l = rate(250, (i) => ({ seed: `m${i}`, input: pocket(-1) }), strike), r = rate(250, (i) => ({ seed: `m${i}`, input: pocket(1) }), strike);
  assert.ok(Math.abs(l - r) < 0.14, `left ${l} right ${r}`);
  for (const p of [l, r]) assert.ok(p > 0.4 && p < 0.72, `strike rate ${p}`);
});

t('aim matters: the pocket beats a straight ball at the head pin, and a ball far from it hardly ever strikes', () => {
  const good = rate(150, (i) => ({ seed: `h${i}`, input: pocket() }), strike);
  const head = rate(150, (i) => ({ seed: `h${i}`, input: { x: 0, angle: 0, power: 0.7, hook: 0 } }), strike);
  const wide = rate(150, (i) => ({ seed: `h${i}`, input: model.aimAt(0.8, { power: 0.7 }) }), strike);
  assert.ok(good > head + 0.2, `pocket ${good}, head pin ${head}`);
  assert.ok(wide < 0.06, `wide ${wide}`);
});

t('no throw is a sure strike', () => {
  let best = 0, bestIn = null;
  for (let target = 0.1; target <= 0.41; target += 0.05) for (const hook of [-0.9, -0.6, -0.3, 0]) for (const power of [0.5, 0.7, 0.9]) {
    const input = model.aimAt(target, { power, hook });
    const s = rate(16, (i) => ({ seed: `sw${i}`, input }), strike);
    if (s > best) { best = s; bestIn = input; }
  }
  const fresh = rate(250, (i) => ({ seed: `fresh${i}`, input: bestIn }), strike); // on new seeds, where luck cannot be selected for
  assert.ok(fresh <= 0.78, `the best swept throw strikes ${fresh} (${JSON.stringify(bestIn)})`);
});

t('spares: a lone pin is usually made, a 7-10 split hardly ever', () => {
  const conv = (standing) => rate(80, (i) => ({ seed: `sp${i}`, standing, ball: 1, input: model.aimFor(standing) }), (r) => r.count === standing.length);
  for (const pin of [0, 3, 4, 6, 9]) assert.ok(conv([pin]) > 0.8, `pin ${pin + 1} converts ${conv([pin])}`);
  assert.ok(conv([6, 9]) < 0.05, 'the 7-10 split');
});

t('calibration: better hands score more, in sensible bands, and tricks do not pay', () => {
  const bands = { ideal: [185, 232], good: [150, 195], average: [122, 170], novice: [90, 135], wild: [55, 105] };
  const avg = {};
  for (const [name, [lo, hi]] of Object.entries(bands)) {
    const r = sim.simulate(name, 24, 3);
    avg[name] = r.avg;
    assert.ok(r.avg >= lo && r.avg <= hi, `${name} averages ${r.avg}`);
  }
  const order = Object.keys(bands);
  for (let i = 1; i < order.length; i += 1) assert.ok(avg[order[i - 1]] > avg[order[i]], `${order[i - 1]} should beat ${order[i]}`);
  for (const p of ['hookSpam', 'softLob', 'fullPower']) { const a = sim.simulate(p, 24, 4).avg; assert.ok(a < avg.good + 12, `${p} (${a}) should not beat good play (${avg.good})`); }
});

t('every simulated game is legal and completes, and the same seed replays the same game', () => {
  const rand = sim.makeRand(99);
  for (const name of Object.keys(sim.PROFILES)) for (let g = 0; g < 3; g += 1) {
    const res = sim.playGame(`done-${name}-${g}`, g, sim.PROFILES[name], rand);
    assert.ok(scoring.isComplete(res.rolls) && res.rolls.length >= 11 && res.rolls.length <= 21);
    assert.ok(res.score >= 0 && res.score <= 300);
  }
  const play = (seed) => sim.playGame(seed, 1, sim.PROFILES.good, sim.makeRand(5));
  assert.deepStrictEqual(play('replay'), play('replay'));
  assert.notDeepStrictEqual(play('replay').rolls, play('other').rolls);
});

console.log(`bowling-model: ${n} tests passed`);
