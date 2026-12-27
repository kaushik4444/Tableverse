'use strict';
/**
 * Decides a roll: the player's throw, plus the small error of a real hand, through the pin physics in
 * public/games/bowling-physics.js (one file for the server and the client).
 *
 * The player supplies four numbers (x, angle, power, hook). The error, and the hair's breadth by which each pin is off its
 * spot, come from a private stream made from the match seed, seat, frame and ball, so nobody can predict or re-roll a
 * result, and the same roll always ends the same way. The throw as it left the hand (`thrown`) is public once it is
 * rolled: the client plays the physics again from it and shows the same pins falling.
 *
 * Pins are numbered 0..9 for pins 1..10:   6 7 8 9 / 3 4 5 / 1 2 / 0 (the head pin, nearest the player)
 */
const crypto = require('crypto');
const physics = require('../../public/games/bowling-physics');

const PIN_XY = physics.PINS;
const ALL_PINS = Object.freeze([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
const POCKET = 0.25;       // where a ball should meet the head pin, off its middle
const JITTER = 0.03;       // how far a pin may stand off its spot, in all
const ERROR = { x: 0.03, angle: 0.022, power: 0.02, hook: 0.03 }; // a steady hand's error (standard deviations)

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** A seeded random stream for one roll. Same arguments, same stream; nothing else feeds it. */
function rollStream(seed, seat, frame, ball) {
  let a = crypto.createHash('sha256').update(`bowling|${seed}|${seat}|${frame}|${ball}`).digest().readUInt32LE(0);
  return () => { // mulberry32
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
  return clamp(Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rand()), -2.5, 2.5);
}

/** A client's throw, cleaned, or null when a number is missing, not finite or out of range. */
function cleanInput(input) {
  if (!input || typeof input !== 'object') return null;
  const o = {};
  for (const [k, lo] of [['x', -1], ['angle', -1], ['power', 0], ['hook', -1]]) {
    const v = input[k];
    if (typeof v !== 'number' || !Number.isFinite(v) || v < lo || v > 1) return null;
    o[k] = v;
  }
  return o;
}

/** The throw as it leaves the hand. A very hard, very soft or strongly curved ball is harder to control. */
function throwOf(input, rand) {
  const wild = 1 + 5 * Math.max(0, input.power - 0.8) + 2 * Math.max(0, 0.3 - input.power) + 0.6 * Math.abs(input.hook);
  const o = {};
  for (const k of ['x', 'angle', 'power', 'hook']) o[k] = clamp(input[k] + gauss(rand) * ERROR[k] * wild, k === 'power' ? 0 : -1, 1);
  return o;
}

/**
 * Rolls one ball. `standing` lists the pins that are up; `bumpers` puts rails along the gutters.
 * @returns {{ok:true, pinsDown:number[], count:number, gutter:boolean, ms:number, impactMs:number|null, thrown:object} | {ok:false, error:string}}
 */
function roll({ seed, seat, frame, ball, standing, input, bumpers = false }) {
  const inp = cleanInput(input);
  if (!inp) return { ok: false, error: 'input' };
  if (!Array.isArray(standing) || !standing.length || standing.some((p) => !Number.isInteger(p) || p < 0 || p > 9) || new Set(standing).size !== standing.length) {
    return { ok: false, error: 'standing' };
  }
  const rand = rollStream(seed, seat, frame, ball);
  const thrown = { input: throwOf(inp, rand), standing: standing.slice(), jitter: ALL_PINS.map(() => [(rand() - 0.5) * JITTER, (rand() - 0.5) * JITTER]), bumpers };
  const r = physics.run(thrown);
  return { ok: true, pinsDown: r.down, count: r.down.length, gutter: r.gutter, ms: Math.round(r.time * 1000), impactMs: r.impactAt === null ? null : Math.round(r.impactAt * 1000), thrown };
}

/** The throw that brings a ball to `target` (sideways, at the head pin's row) with this power and hook. */
function aimAt(target, { power = 0.7, hook = 0 } = {}) {
  const drift = physics.path({ x: 0, angle: 0, power, hook }).pts.at(-1)[0];
  const x = (target - drift) / physics.START;
  if (Math.abs(x) <= 1) return { x, angle: 0, power, hook };
  // too far to the side for a straight start: begin at the edge and send it across
  const edge = Math.sign(x);
  return { x: edge, angle: clamp((target - drift - edge * physics.START) / (0.115 * physics.LANE), -1, 1), power, hook };
}

/** Where a good player sends the ball: into the pocket on `side` for a full rack, otherwise at the line that takes most pins. */
function aimFor(standing, { side = 1, power = 0.7, hook = 0.45 } = {}) {
  if (standing.length === 10) return aimAt(side * POCKET, { power, hook: -side * hook });
  let best = null;
  for (let t = -1.7; t <= 1.7; t += 0.1) {
    const hits = standing.filter((p) => Math.abs(PIN_XY[p][0] - t) < 0.5), near = standing.reduce((s, p) => s + Math.abs(PIN_XY[p][0] - t), 0);
    const score = hits.length * 10 + (hits.includes([...standing].sort((a, b) => PIN_XY[a][1] - PIN_XY[b][1])[0]) ? 6 : 0) - near;
    if (!best || score > best.score) best = { score, t };
  }
  return aimAt(clamp(best.t, -physics.START, physics.START), { power: 0.72 });
}

/** The ball thrown for a player who runs out of time: straight at the head pin, firm but not hard. */
const SAFE_INPUT = Object.freeze({ x: 0, angle: 0, power: 0.6, hook: 0 });

module.exports = { SAFE_INPUT, PIN_XY, ALL_PINS, POCKET, rollStream, cleanInput, roll, aimAt, aimFor };
