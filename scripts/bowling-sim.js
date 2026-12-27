'use strict';
/**
 * Bowling calibration simulation. Plays seeded games with different kinds of player input and prints strike, spare,
 * gutter and score statistics, so the pin physics (public/games/bowling-physics.js) and the hand's error (games/bowling/model.js) can be tuned and checked.
 *
 *   node scripts/bowling-sim.js            # 2000 games per profile
 *   node scripts/bowling-sim.js 1000       # more games
 *
 * Also exports the helpers the calibration test uses. Nothing here touches the server.
 */
const model = require('../games/bowling/model');
const scoring = require('../games/bowling/scoring');

/** A small seeded generator for the simulation's own choices (human error), separate from the model's streams. */
function makeRand(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function normal(rand) {
  const u = Math.max(rand(), 1e-12);
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rand());
}
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/**
 * Player profiles: how far a player's input strays from the ideal aim. Numbers are standard deviations of the
 * error added to x, angle, power and hook; `power` is the usual roll strength, `hook` how much curve is tried.
 */
const PROFILES = {
  ideal: { x: 0, angle: 0, power: 0, hook: 0, p: 0.68, h: 0.45 },
  expert: { x: 0.03, angle: 0.025, power: 0.03, hook: 0.04, p: 0.68, h: 0.4 },
  good: { x: 0.07, angle: 0.05, power: 0.06, hook: 0.07, p: 0.65, h: 0.3 },
  average: { x: 0.12, angle: 0.1, power: 0.12, hook: 0.1, p: 0.6, h: 0.15 },
  novice: { x: 0.2, angle: 0.2, power: 0.2, hook: 0.2, p: 0.55, h: 0.05 },
  wild: { x: 0.45, angle: 0.45, power: 0.3, hook: 0.5, p: 0.7, h: 0.3 },
  hookSpam: { x: 0.1, angle: 0.08, power: 0.1, hook: 0.1, p: 0.6, h: 0.95 },
  softLob: { x: 0.1, angle: 0.08, power: 0.05, hook: 0.1, p: 0.05, h: 0.3 },
  fullPower: { x: 0.1, angle: 0.08, power: 0.03, hook: 0.1, p: 1, h: 0.2 },
};

function humanInput(standing, prof, rand, side) {
  const a = model.aimFor(standing, { side, power: prof.p, hook: prof.h });
  return {
    x: clamp(a.x + normal(rand) * prof.x, -1, 1),
    angle: clamp(a.angle + normal(rand) * prof.angle, -1, 1),
    power: clamp(a.power + normal(rand) * prof.power, 0, 1),
    hook: clamp(a.hook + normal(rand) * prof.hook, -1, 1),
  };
}

/** Plays one game for one seat with the model and the scoring engine. Returns the rolls, per-ball detail and score. */
function playGame(seed, seat, prof, rand) {
  const rolls = [];
  const detail = [];
  let standing = model.ALL_PINS.slice();
  const side = rand() < 0.5 ? -1 : 1;
  let clearedLast = false; // the previous ball knocked down the whole rack
  for (let guard = 0; guard < 25; guard += 1) {
    const nb = scoring.nextBall(rolls);
    if (!nb) break;
    const fresh = nb.ball === 1 || clearedLast;
    if (fresh) standing = model.ALL_PINS.slice();
    const faced = standing.length;
    const input = humanInput(standing, prof, rand, side);
    const r = model.roll({ seed, seat, frame: nb.frame, ball: rolls.length, standing, input });
    if (!r.ok) throw new Error(`roll failed: ${r.error}`);
    standing = standing.filter((p) => !r.pinsDown.includes(p));
    clearedLast = r.count === faced;
    rolls.push(r.count);
    detail.push({ frame: nb.frame, ball: nb.ball, fresh, count: r.count, gutter: r.gutter });
  }
  return { rolls, detail, score: scoring.scorecard(rolls).total };
}

/** Runs `games` games for a profile and summarises them. */
function simulate(profName, games, baseSeed = 1) {
  const prof = PROFILES[profName];
  const rand = makeRand(baseSeed * 7919 + profName.length);
  let balls = 0, firstBalls = 0, strikes = 0, spares = 0, gutters = 0, sum = 0, perfect = 0, max = 0, min = 301;
  const scores = [];
  for (let g = 0; g < games; g += 1) {
    const res = playGame(`sim-${baseSeed}-${g}`, g % 6, prof, rand);
    sum += res.score;
    scores.push(res.score);
    if (res.score === 300) perfect += 1;
    max = Math.max(max, res.score);
    min = Math.min(min, res.score);
    for (const d of res.detail) {
      balls += 1;
      if (d.gutter) gutters += 1;
      if (d.fresh) {
        firstBalls += 1;
        if (d.count === 10) strikes += 1;
      }
    }
    // spares: frames 1-9 whose two balls total 10 without a strike
    const sc = scoring.scorecard(res.rolls);
    for (const f of sc.frames) if (f.marks && f.marks[1] === '/') spares += 1;
  }
  scores.sort((a, b) => a - b);
  return {
    profile: profName,
    games,
    avg: sum / games,
    median: scores[Math.floor(games / 2)],
    min,
    max,
    perfect,
    strikeRate: strikes / firstBalls,
    gutterRate: gutters / balls,
    spareFrames: spares / (games * 10),
  };
}

module.exports = { PROFILES, makeRand, humanInput, playGame, simulate };

if (require.main === module) {
  const n = Math.max(1, parseInt(process.argv[2], 10) || 100);
  const rows = Object.keys(PROFILES).map((p) => simulate(p, n));
  console.log('profile      games   avg  median  min  max  300s  strike%  gutter%  spares/frame');
  for (const r of rows) {
    console.log(
      `${r.profile.padEnd(11)} ${String(r.games).padStart(6)} ${r.avg.toFixed(1).padStart(5)} ${String(r.median).padStart(6)} ${String(r.min).padStart(4)} ${String(r.max).padStart(4)} ${String(r.perfect).padStart(5)} ${(r.strikeRate * 100).toFixed(1).padStart(8)} ${(r.gutterRate * 100).toFixed(1).padStart(8)} ${r.spareFrames.toFixed(2).padStart(10)}`
    );
  }
}
