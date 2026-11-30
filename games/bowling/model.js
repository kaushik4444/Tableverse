'use strict';
/**
 * Bowling outcome model: a deterministic, seeded, parametric model. It is NOT a physics simulation.
 *
 * A roll is decided from (match seed, seat, frame, ball, standing pins, player input). The same arguments always give
 * the same pins. The player only ever supplies four numbers (x, angle, power, hook); everything random comes from a
 * private stream derived from the seed, so a client can neither predict nor re-roll a result.
 *
 * Pins are indexed 0..9 for pins 1..10 of a standard rack:
 *        6 7 8 9        (pins 7 8 9 10)
 *         3 4 5         (pins 4 5 6)
 *          1 2          (pins 2 3)
 *           0           (pin 1, the head pin)
 *
 * Units: distances are in "pin spacings" (12 inches). x is the lateral position, `depth` the distance behind the head pin.
 *
 * Model in short:
 *   1. The input is turned into where the ball reaches the head-pin row (entry) and its slope there, plus bounded
 *      seeded noise that grows with a very fast ball, a very slow ball and a lot of hook.
 *   2. Outside the lane edge the ball is a gutter ball: no pins.
 *   3. Any standing pin the ball path touches is hit; a lighter touch is less likely to topple it.
 *   4. Every pin that falls may knock its neighbours (the pin-action graph), each with a seeded probability. The
 *      probability depends on how well the ball entered the pocket (full rack) and on ball speed.
 * The result lists which pins fell, in order and with times, so a future physics model can replace this one without
 * changing the shape the rest of the game uses.
 */

const crypto = require('crypto');

const LANES = Object.freeze({
  // The only lane in v1. Further conditions (oily, dry...) are further entries with different numbers.
  normal: Object.freeze({
    half: 1.73, // half the lane width, in pin spacings (41.5 inch lane)
    dist: 60, // foul line to head pin, in pin spacings
    maxSlope: 0.05, // sideways slope at angle = +-1
    hookMax: 1.2, // sideways pull at hook = +-1 and no speed
    hookSlope: 0.2, // the extra slope a full hook gives at the pins
    pocket: 0.28, // best entry offset from the head pin
    pocketWidth: 0.32,
    contact: 0.5, // ball radius + pin radius
    carry: 1.3, // base chance a falling pin knocks a neighbour, before weights
    noise: 0.07, // base standard deviation of the entry position
  }),
});

const PIN_XY = Object.freeze([
  [0, 0],
  [-0.5, 0.866],
  [0.5, 0.866],
  [-1, 1.732],
  [0, 1.732],
  [1, 1.732],
  [-1.5, 2.598],
  [-0.5, 2.598],
  [0.5, 2.598],
  [1.5, 2.598],
]);

// pin -> [neighbour, weight]. Mirrored left/right.
const EDGES = Object.freeze([
  [[1, 0.9], [2, 0.9], [4, 0.85]],
  [[3, 0.8], [4, 0.8], [2, 0.35]],
  [[4, 0.8], [5, 0.8], [1, 0.35]],
  [[6, 0.8], [7, 0.8], [4, 0.3]],
  [[7, 0.8], [8, 0.8], [3, 0.3], [5, 0.3]],
  [[8, 0.8], [9, 0.8], [4, 0.3]],
  [[7, 0.35]],
  [[6, 0.3], [8, 0.3]],
  [[7, 0.3], [9, 0.3]],
  [[8, 0.35]],
]);

const ALL_PINS = Object.freeze([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** A seeded random stream for one roll. Same arguments, same stream; nothing else feeds it. */
function rollStream(seed, seat, frame, ball) {
  const h = crypto.createHash('sha256').update(`bowling|${seed}|${seat}|${frame}|${ball}`).digest();
  let a = h.readUInt32LE(0);
  return () => {
    // mulberry32
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A bounded gaussian (within +-2.5 standard deviations) from two uniform draws. */
function gauss(rand) {
  const u = Math.max(rand(), 1e-12);
  const v = rand();
  return clamp(Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v), -2.5, 2.5);
}

/**
 * Checks a client shot. Returns the cleaned input, or null when anything is missing, not a finite number or out of
 * range. (The sequence number belongs to the game engine, not to the model.)
 */
function cleanInput(input) {
  if (!input || typeof input !== 'object') return null;
  const o = {};
  for (const [k, lo, hi] of [['x', -1, 1], ['angle', -1, 1], ['power', 0, 1], ['hook', -1, 1]]) {
    const v = input[k];
    if (typeof v !== 'number' || !Number.isFinite(v) || v < lo || v > hi) return null;
    o[k] = v;
  }
  return o;
}

/** Where the ball is when it reaches the head-pin row, and how it is moving. Noise-free. */
function trajectory(input, lane = LANES.normal) {
  const power = input.power;
  const hookShift = input.hook * lane.hookMax * (1 - 0.5 * power);
  const slope = input.angle * lane.maxSlope;
  const entry = input.x * lane.half + slope * lane.dist + hookShift;
  const endSlope = slope + input.hook * lane.hookSlope * (1 - 0.3 * power);
  return { entry, endSlope, hookShift, startX: input.x * lane.half };
}

function powerFactor(power) {
  return clamp(0.55 + 0.6 * power, 0.55, 1.05);
}

function noiseSd(input, lane) {
  return (
    lane.noise * (1 + 0.8 * Math.abs(input.hook)) +
    0.12 * Math.max(0, input.power - 0.85) +
    0.1 * Math.max(0, 0.35 - input.power)
  );
}

/**
 * Rolls one ball.
 * @param {{seed:string|number, seat:number, frame:number, ball:number, standing:number[], input:object, lane?:string}} a
 * @returns {{ok:true, pinsDown:number[], count:number, gutter:boolean, fall:{pin:number,t:number,by:number}[], entry:number}
 *   | {ok:false, error:string}}
 */
function roll({ seed, seat, frame, ball, standing, input, lane = 'normal' }) {
  const L = LANES[lane];
  if (!L) return { ok: false, error: 'lane' };
  const inp = cleanInput(input);
  if (!inp) return { ok: false, error: 'input' };
  if (!Array.isArray(standing) || !standing.length || standing.some((p) => !Number.isInteger(p) || p < 0 || p > 9) || new Set(standing).size !== standing.length) {
    return { ok: false, error: 'standing' };
  }
  const rand = rollStream(seed, seat, frame, ball);
  const alive = new Set(standing);
  const tr = trajectory(inp, L);
  const sd = noiseSd(inp, L);
  const entry = tr.entry + gauss(rand) * sd;
  const slopeEnd = tr.endSlope + gauss(rand) * 0.01;

  // a ball that leaves the lane at the start, the middle or the end is in the gutter
  const mid = inp.x * L.half + inp.angle * L.maxSlope * L.dist * 0.6 + tr.hookShift * 0.216;
  if (Math.abs(tr.startX) > L.half || Math.abs(mid) > L.half || Math.abs(entry) > L.half) {
    return { ok: true, pinsDown: [], count: 0, gutter: true, fall: [], entry };
  }

  const pf = powerFactor(inp.power);
  // entering the pocket at a moderate inward angle carries best; a very steep entry deflects and carries worse
  const q = clamp((-Math.sign(entry) * slopeEnd) / 0.12, 0, 1.5);
  const inward = Math.max(0, 1 - ((q - 0.5) / 0.7) ** 2);
  let carry = 0.75;
  if (alive.has(0)) {
    const pocket = Math.exp(-(((Math.abs(entry) - L.pocket) / L.pocketWidth) ** 2));
    carry = pocket * (0.7 + 0.3 * inward);
  }
  const edgeScale = L.carry * (0.55 + 0.45 * carry) * pf;

  const down = [];
  const fall = [];
  const queue = [];
  const fell = (pin, t, by, gen) => {
    alive.delete(pin);
    down.push(pin);
    fall.push({ pin, t, by });
    queue.push({ pin, t, gen });
  };

  // direct hits, front of the rack first
  const order = [...alive].sort((a, b) => PIN_XY[a][1] - PIN_XY[b][1] || a - b);
  for (const pin of order) {
    if (!alive.has(pin)) continue; // knocked over by an earlier hit's neighbours
    const [px, depth] = PIN_XY[pin];
    const d = Math.abs(px - (entry + slopeEnd * depth));
    if (d >= L.contact) continue;
    const p = (1 - 0.7 * (d / L.contact) ** 2) * Math.min(1, pf + 0.1);
    if (rand() < p) {
      fell(pin, Math.round(depth * 70 + rand() * 30), -1, 0);
      while (queue.length) {
        const q = queue.shift();
        for (const [n, w] of EDGES[q.pin]) {
          if (!alive.has(n)) continue;
          const chance = clamp(edgeScale * w * 0.88 ** q.gen, 0, 0.98);
          const r = rand();
          if (r < chance) fell(n, q.t + 70 + Math.round(rand() * 60), q.pin, q.gen + 1);
        }
      }
    } else {
      rand(); // keep the stream length independent of the outcome
    }
  }
  down.sort((a, b) => a - b);
  return { ok: true, pinsDown: down, count: down.length, gutter: false, fall, entry };
}

/**
 * The input a skilled player would use. Full rack: aim into the pocket on `side` (-1 left, 1 right) with a curve
 * into it. Otherwise: a straight ball at the front-most standing pin (the left-most of equals, or the right-most
 * when `side` is 1). Used by bots and the calibration tests; `options.power` defaults to a firm roll.
 */
function aimFor(standing, { side = -1, power = 0.78, hook = 0.35 } = {}) {
  const L = LANES.normal;
  if (standing.length === 10) {
    const h = -side * hook; // curve toward the pocket
    const tr = trajectory({ x: 0, angle: 0, power, hook: h }, L);
    const x = clamp((side * L.pocket - tr.hookShift) / L.half, -1, 1);
    return { x, angle: 0, power, hook: h };
  }
  const key = [...standing].sort((a, b) => PIN_XY[a][1] - PIN_XY[b][1] || (PIN_XY[a][0] - PIN_XY[b][0]) * (side < 0 ? 1 : -1))[0];
  return { x: clamp(PIN_XY[key][0] / L.half, -1, 1), angle: 0, power: Math.min(power, 0.7), hook: 0 };
}

/** The ball thrown for a player who runs out of time: straight at the head pin, firm but not hard. */
const SAFE_INPUT = Object.freeze({ x: 0, angle: 0, power: 0.6, hook: 0 });

module.exports = { SAFE_INPUT, LANES, PIN_XY, EDGES, ALL_PINS, rollStream, cleanInput, trajectory, roll, aimFor };
