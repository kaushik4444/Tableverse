'use strict';
// Bowling outcome model: determinism, validation, bounds, and calibration with seeded Monte Carlo runs.
const assert = require('assert');
const model = require('../games/bowling/model');
const scoring = require('../games/bowling/scoring');
const sim = require('../scripts/bowling-sim');

let n = 0;
function t(name, fn) { fn(); n += 1; }
const FULL = model.ALL_PINS;
const idealIn = (side = -1) => model.aimFor(FULL, { side });
const roll = (o) => model.roll({ seed: 's', seat: 0, frame: 1, ball: 0, standing: FULL, input: idealIn(), ...o });

t('same arguments always give the same result', () => {
  for (let i = 0; i < 200; i += 1) {
    const a = roll({ seed: `d${i}` });
    const b = roll({ seed: `d${i}` });
    assert.deepStrictEqual(a, b);
  }
});

t('seed, seat, frame and ball each change the stream', () => {
  const key = (o) => JSON.stringify(roll(o));
  const base = new Set();
  let differ = { seed: 0, seat: 0, frame: 0, ball: 0 };
  for (let i = 0; i < 100; i += 1) {
    const s = `k${i}`;
    const b = key({ seed: s });
    base.add(b);
    if (key({ seed: s + 'x' }) !== b) differ.seed += 1;
    if (key({ seed: s, seat: 1 }) !== b) differ.seat += 1;
    if (key({ seed: s, frame: 2 }) !== b) differ.frame += 1;
    if (key({ seed: s, ball: 1 }) !== b) differ.ball += 1;
  }
  for (const k of Object.keys(differ)) assert.ok(differ[k] > 60, `${k} barely changes results (${differ[k]})`);
  assert.ok(base.size > 20);
});

t('the result never carries the seed and never changes its inputs', () => {
  const standing = [0, 1, 2, 4];
  const copy = standing.slice();
  const input = { ...idealIn() };
  const frozen = JSON.stringify(input);
  const r = model.roll({ seed: 'SECRET-SEED-123', seat: 2, frame: 4, ball: 1, standing, input });
  assert.deepStrictEqual(standing, copy);
  assert.strictEqual(JSON.stringify(input), frozen);
  assert.ok(!JSON.stringify(r).includes('SECRET-SEED-123'));
});

t('pins down are a sorted subset of the standing pins and the fall list agrees', () => {
  const subsets = [FULL, [0, 4, 7], [6, 9], [3], [1, 2, 4, 5, 8], [0]];
  for (const standing of subsets) {
    for (let i = 0; i < 300; i += 1) {
      const input = { x: (i % 21) / 10 - 1, angle: ((i * 7) % 21) / 10 - 1, power: (i % 11) / 10, hook: ((i * 3) % 21) / 10 - 1 };
      const r = model.roll({ seed: `p${i}`, seat: i % 6, frame: 1 + (i % 10), ball: i % 3, standing, input });
      assert.ok(r.ok);
      assert.strictEqual(r.count, r.pinsDown.length);
      assert.ok(r.pinsDown.every((p) => standing.includes(p)));
      assert.deepStrictEqual(r.pinsDown, [...r.pinsDown].sort((a, b) => a - b));
      assert.strictEqual(new Set(r.pinsDown).size, r.count);
      assert.deepStrictEqual(r.fall.map((f) => f.pin).sort((a, b) => a - b), r.pinsDown);
      for (const f of r.fall) {
        assert.ok(Number.isInteger(f.t) && f.t >= 0);
        if (f.by >= 0) assert.ok(r.fall.find((x) => x.pin === f.by).t <= f.t, 'a pin falls after the one that hit it');
      }
      if (r.gutter) assert.strictEqual(r.count, 0);
    }
  }
});

t('bad input is refused, never rolled', () => {
  const good = idealIn();
  const bad = [
    null, undefined, 5, 'x', [], {},
    { ...good, x: 1.01 }, { ...good, x: -1.01 }, { ...good, angle: 2 }, { ...good, power: -0.01 }, { ...good, power: 1.01 },
    { ...good, hook: 1.5 }, { ...good, x: NaN }, { ...good, power: Infinity }, { ...good, hook: '0.2' }, { ...good, angle: null },
    { x: 0, angle: 0, power: 0.5 },
  ];
  for (const input of bad) assert.deepStrictEqual(roll({ input }), { ok: false, error: 'input' });
  for (const standing of [[], null, 'abc', [10], [-1], [1.5], [1, 1], ['1']]) {
    assert.deepStrictEqual(roll({ standing }), { ok: false, error: 'standing' });
  }
  assert.deepStrictEqual(roll({ lane: 'oily' }), { ok: false, error: 'lane' });
  // the limits themselves are fine
  assert.ok(model.roll({ seed: 's', seat: 0, frame: 1, ball: 0, standing: FULL, input: { x: -1, angle: -1, power: 0, hook: -1 } }).ok);
  assert.ok(model.roll({ seed: 's', seat: 0, frame: 1, ball: 0, standing: FULL, input: { x: 1, angle: 1, power: 1, hook: 1 } }).ok);
});

t('a ball thrown off the lane is a gutter ball with no pins', () => {
  for (let i = 0; i < 100; i += 1) {
    const r = roll({ seed: `g${i}`, input: { x: 1, angle: 1, power: 0.7, hook: 0 } });
    assert.ok(r.gutter && r.count === 0 && r.fall.length === 0);
    const l = roll({ seed: `g${i}`, input: { x: -1, angle: -1, power: 0.7, hook: 0 } });
    assert.ok(l.gutter && l.count === 0);
  }
});

t('the safe (timeout) ball is valid, avoids the gutter and takes pins', () => {
  assert.ok(model.cleanInput(model.SAFE_INPUT));
  let total = 0, gutters = 0;
  for (let i = 0; i < 1000; i += 1) {
    const r = roll({ seed: `safe${i}`, input: model.SAFE_INPUT });
    total += r.count;
    if (r.gutter) gutters += 1;
  }
  assert.strictEqual(gutters, 0);
  assert.ok(total / 1000 > 4 && total / 1000 < 8.5, `safe ball average ${total / 1000}`);
});

t('the model is left/right symmetric', () => {
  const rate = (side) => {
    let s = 0;
    for (let i = 0; i < 4000; i += 1) s += roll({ seed: `m${i}`, input: idealIn(side) }).count === 10 ? 1 : 0;
    return s / 4000;
  };
  const l = rate(-1), r = rate(1);
  assert.ok(Math.abs(l - r) < 0.035, `left ${l} right ${r}`);
});

t('calibration: an ideal full-rack ball strikes about half the time', () => {
  for (const side of [-1, 1]) {
    let strikes = 0;
    const N = 6000;
    for (let i = 0; i < N; i += 1) if (roll({ seed: `c${i}`, input: idealIn(side) }).count === 10) strikes += 1;
    const p = strikes / N;
    assert.ok(p >= 0.42 && p <= 0.55, `ideal strike rate ${p}`);
  }
});

t('calibration: no input can beat a strike rate of about 55 percent', () => {
  let best = 0, bestIn = null;
  for (let x = -0.6; x <= 0.61; x += 0.1) {
    for (let hook = -1; hook <= 1.01; hook += 0.25) {
      for (let power = 0.3; power <= 1.01; power += 0.1) {
        for (const angle of [-0.3, 0, 0.3]) {
          let s = 0;
          for (let i = 0; i < 150; i += 1) {
            if (roll({ seed: `sw${i}`, input: { x, angle, power, hook } }).count === 10) s += 1;
          }
          if (s / 150 > best) { best = s / 150; bestIn = { x, angle, power, hook }; }
        }
      }
    }
  }
  assert.ok(best <= 0.66, `a swept input reaches ${best} (${JSON.stringify(bestIn)})`); // 150 rolls each: allow sampling error
  // confirm the best swept input on fresh seeds, where luck cannot be selected for
  let s = 0;
  for (let i = 0; i < 6000; i += 1) if (roll({ seed: `fresh${i}`, input: bestIn }).count === 10) s += 1;
  assert.ok(s / 6000 <= 0.58, `best swept input strikes ${s / 6000} (${JSON.stringify(bestIn)})`);
});

t('hook, speed and accuracy behave sensibly', () => {
  const rate = (input) => {
    let s = 0;
    for (let i = 0; i < 4000; i += 1) s += roll({ seed: `h${i}`, input }).count === 10 ? 1 : 0;
    return s / 4000;
  };
  const hooked = idealIn(-1);
  const straight = { x: -0.28 / 1.73, angle: 0, power: 0.78, hook: 0 };
  assert.ok(rate(hooked) > rate(straight) + 0.05, 'a curve into the pocket should carry better than a straight ball');
  assert.ok(rate({ ...hooked, power: 0.15 }) < rate(hooked) - 0.1, 'a very soft ball is worse');
  assert.ok(rate({ ...hooked, power: 1 }) <= rate(hooked) + 0.02, 'a full-power ball is no better');
  assert.ok(rate({ ...hooked, x: hooked.x + 0.5 }) < 0.1, 'a ball far from the pocket rarely strikes');
  assert.ok(rate({ x: 0, angle: 0, power: 0.78, hook: 0 }) < rate(hooked), 'a straight head-on ball is worse than the pocket');
});

t('spares: single pins are usually made, a 7-10 split almost never', () => {
  const conv = (standing) => {
    let s = 0;
    for (let i = 0; i < 2000; i += 1) {
      const r = roll({ seed: `sp${i}`, standing, ball: 1, input: model.aimFor(standing, {}) });
      if (r.count === standing.length) s += 1;
    }
    return s / 2000;
  };
  for (const pin of [0, 4, 3, 5, 6, 9]) assert.ok(conv([pin]) > 0.85, `pin ${pin + 1} converts ${conv([pin])}`);
  assert.ok(conv([6, 9]) < 0.05, `7-10 split converts ${conv([6, 9])}`);
  assert.ok(conv([0, 4, 7]) > 0.1 && conv([0, 4, 7]) < 0.9, 'a three-pin spare is a real chance');
});

t('calibration: scores by player type are ordered and in sensible bands', () => {
  const bands = { ideal: [180, 215], expert: [165, 200], good: [140, 175], average: [105, 140], novice: [75, 110], wild: [45, 85] };
  const out = {};
  for (const [name, [lo, hi]] of Object.entries(bands)) {
    out[name] = sim.simulate(name, 600, 3);
    assert.ok(out[name].avg >= lo && out[name].avg <= hi, `${name} averages ${out[name].avg}`);
  }
  const order = ['ideal', 'expert', 'good', 'average', 'novice', 'wild'];
  for (let i = 1; i < order.length; i += 1) assert.ok(out[order[i - 1]].avg > out[order[i]].avg, `${order[i - 1]} should beat ${order[i]}`);
  assert.ok(out.ideal.perfect <= 600 * 0.01, 'perfect games should be very rare');
  assert.ok(out.novice.gutterRate > out.good.gutterRate, 'sloppier input should gutter more');
});

t('calibration: tricks do not beat honest accuracy', () => {
  const good = sim.simulate('good', 600, 4).avg;
  for (const p of ['hookSpam', 'softLob', 'fullPower']) {
    const r = sim.simulate(p, 600, 4);
    assert.ok(r.avg < good + 5, `${p} (${r.avg}) should not beat good play (${good})`);
  }
  assert.ok(sim.simulate('softLob', 600, 4).avg < 100, 'a soft lob should be a poor strategy');
});

t('every simulated game is legal and completes, for every profile', () => {
  const rand = sim.makeRand(99);
  for (const name of Object.keys(sim.PROFILES)) {
    for (let g = 0; g < 120; g += 1) {
      const res = sim.playGame(`done-${name}-${g}`, g % 6, sim.PROFILES[name], rand);
      assert.ok(scoring.isComplete(res.rolls), `${name} game ${g} did not finish`);
      assert.ok(res.rolls.length >= 11 && res.rolls.length <= 21);
      assert.ok(res.score >= 0 && res.score <= 300);
      // replaying the rolls through the scoring engine must accept every ball
      let so = [];
      for (const pins of res.rolls) { assert.ok(scoring.isLegalRoll(so, pins)); so = scoring.addRoll(so, pins); }
    }
  }
});

t('the same seed replays the same game, a different seed does not', () => {
  const a = sim.playGame('replay', 1, sim.PROFILES.good, sim.makeRand(5));
  const b = sim.playGame('replay', 1, sim.PROFILES.good, sim.makeRand(5));
  const c = sim.playGame('other', 1, sim.PROFILES.good, sim.makeRand(5));
  assert.deepStrictEqual(a, b);
  assert.notDeepStrictEqual(a.rolls, c.rolls);
});

t('noise is bounded: the entry point never strays more than 2.5 standard deviations', () => {
  const input = idealIn();
  const tr = model.trajectory(input);
  let worst = 0;
  for (let i = 0; i < 20000; i += 1) worst = Math.max(worst, Math.abs(roll({ seed: `n${i}`, input }).entry - tr.entry));
  assert.ok(worst <= 2.5 * 0.07 * (1 + 0.8 * 0.35) + 1e-9, `entry strayed ${worst}`);
});

t('lanes are data: normal exists and is frozen', () => {
  assert.ok(model.LANES.normal && Object.isFrozen(model.LANES.normal));
  assert.throws(() => { 'use strict'; model.LANES.normal.carry = 9; }, TypeError);
});

console.log(`bowling-model: ${n} tests passed`);
