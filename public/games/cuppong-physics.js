/* Cup Pong physics: one file for the server and the browser (games/cuppong/engine.js requires it, public/game-loader.js loads it first).
 * The server decides a throw with it; every phone runs the same throw to draw it, so the ball drops into the cup that counts.
 *
 * Pure and deterministic: no clock, no I/O, and only + - * / and Math.sqrt on simulated values, which are exact in every JavaScript
 * engine. Do not add Math.sin, Math.hypot, Math.pow or Math.random. Raise VERSION whenever a throw could come out differently.
 *
 * In metres, seen by the thrower: x is to the right, y away along the table, z up from the table top. The thrower stands at y = 0 and
 * the cups stand near the far end. The ball flies, bounces on the table, knocks against the rims and sides of the cups, and is in when
 * its middle sinks below a rim. The second time it lands on the table it is dead. A cup never falls over. */
(function (root, make) { const api = make(); if (typeof module === 'object' && module.exports) module.exports = api; else root.CupPongPhysics = api; }(typeof self !== 'undefined' ? self : this, () => {
  'use strict';

  const VERSION = 1;
  const G = 9.8;
  const TABLE = { w: 0.72, l: 2.5 };     // its width and length
  const BALL = 0.02;                     // the ball's radius
  const CUP = { r: 0.05, foot: 0.035, h: 0.125 };
  const PITCH = 0.104;                   // from one cup to the next
  const BACK = 2.32;                     // the middle of the back row
  const HAND = { x: 0, y: -0.05, z: 0.22 }; // where the ball leaves the hand
  const TABLE_BACK = 0.78, TABLE_GRIP = 0.92, RIM_BACK = 0.42, SIDE_BACK = 0.4;
  const DT = 1 / 240, MAX_TIME = 5;
  const REACH = [0.55, 2.62];            // how far a throw carries (to the height of the rims) at no power and at full
  const LEAN = 0.42;                     // how far to the side a full aim goes, at the cups
  const ARC = [0.35, 1.35];               // how steeply the ball leaves: a flat throw and a lob

  /** Event kinds in a throw's `events`: { t, kind, speed, cup }. */
  const TABLE_HIT = 0, RIM_HIT = 1, SIDE_HIT = 2, IN = 3;

  /** Where each cup of a rack of `rows` rows stands: the back row first, the point of the triangle towards the thrower. */
  function triangle(rows) {
    const out = [];
    for (let r = rows; r > 0; r--) for (let c = 0; c < r; c++) out.push([(c - (r - 1) / 2) * PITCH, BACK - (rows - r) * PITCH * 0.8661]);
    return out;
  }
  /** Rows of cups from the back to the front; a row stands in the gaps of the one behind it, or straight in front of one as long as itself. */
  const mid = (rows) => {
    let y = BACK - 0.05;
    return rows.flatMap((n, i) => { if (i) y -= PITCH * (n === rows[i - 1] ? 1 : 0.8661); return Array.from({ length: n }, (_, c) => [(c - (n - 1) / 2) * PITCH, y]); });
  };
  /** The tight shapes a rack may be closed up into, by how many cups are left. */
  const TIGHT = { 1: () => mid([1]), 2: () => mid([1, 1]), 3: () => triangle(2), 4: () => mid([1, 2, 1]), 5: () => mid([3, 2]), 6: () => triangle(3), 7: () => mid([2, 3, 2]), 8: () => mid([3, 3, 2]), 9: () => mid([4, 3, 2]) };
  const tight = (n) => (TIGHT[n] ? TIGHT[n]() : triangle(4));

  /** The ball as it leaves the hand. `x` -1 to 1 is the aim, `power` 0 to 1 how far, `arc` -1 (flat) to 1 (a lob). */
  function launch({ x, power, arc }) {
    const d = REACH[0] + (REACH[1] - REACH[0]) * power - HAND.y, m = ARC[0] + (ARC[1] - ARC[0]) * (arc + 1) / 2;
    const vy = Math.sqrt(G * d * d / (2 * (m * d - (CUP.h - HAND.z))));
    return { x: HAND.x, y: HAND.y, z: HAND.z, vx: x * LEAN * vy / (BACK - HAND.y), vy, vz: m * vy };
  }
  /** The input that carries the ball straight to the point (x, y) at the height of the rims, for an arc. */
  function aimAt(x, y, arc) {
    return { x: x * (BACK - HAND.y) / (LEAN * (y - HAND.y)), power: (y - REACH[0]) / (REACH[1] - REACH[0]), arc };
  }

  /** A throw that is stepped along. `cups` are { id, x, y }. */
  function create(start, cups) {
    const sim = {
      t: 0, k: 0, done: false, landed: 0, cup: null, bounced: false, events: [], ball: { ...start },
      step() {
        if (sim.done) return;
        const b = sim.ball, was = b.z;
        sim.k++; sim.t = sim.k * DT;
        b.vz -= G * DT; b.x += b.vx * DT; b.y += b.vy * DT; b.z += b.vz * DT;
        const hit = (kind, speed, cup) => sim.events.push({ t: sim.t, kind, speed, cup });
        const over = b.x > -TABLE.w / 2 && b.x < TABLE.w / 2 && b.y > 0 && b.y < TABLE.l;
        if (over && b.z < BALL && was > -BALL && b.vz < 0) {
          hit(TABLE_HIT, -b.vz, null);
          if (++sim.landed > 1) { b.z = BALL; sim.done = true; return; }
          b.z = BALL; b.vz = -b.vz * TABLE_BACK; b.vx *= TABLE_GRIP; b.vy *= TABLE_GRIP;
          if (!sim.touched) sim.bounced = true;
        }
        for (const c of cups) {
          const dx = b.x - c.x, dy = b.y - c.y, d2 = dx * dx + dy * dy, far = CUP.r + BALL;
          if (d2 > far * far || b.z > CUP.h + BALL || b.z < 0) continue;
          const d = Math.sqrt(d2), ux = d > 0 ? dx / d : 0, uy = d > 0 ? dy / d : 1;
          if (d < CUP.r - BALL * 0.35 && b.z < CUP.h - BALL * 0.25) { sim.cup = c.id; hit(IN, -b.vz, c.id); sim.done = true; return; }
          const er = d - CUP.r, ez = b.z - CUP.h, e2 = er * er + ez * ez;
          if (e2 < BALL * BALL && (ez > 0 || er < 0)) { // the rim: a thin ring
            const e = Math.sqrt(e2) || 1, nr = er / e, nz = ez / e, nx = ux * nr, ny = uy * nr, vn = b.vx * nx + b.vy * ny + b.vz * nz;
            b.x += nx * (BALL - e); b.y += ny * (BALL - e); b.z += nz * (BALL - e);
            if (vn < 0) { const j = -(1 + RIM_BACK) * vn; b.vx += j * nx; b.vy += j * ny; b.vz += j * nz; sim.touched = true; hit(RIM_HIT, -vn, c.id); }
          } else if (ez <= 0 && d >= CUP.r - BALL * 0.35) { // the side
            const side = CUP.foot + (CUP.r - CUP.foot) * b.z / CUP.h + BALL, vn = b.vx * ux + b.vy * uy;
            if (d < side) { b.x += ux * (side - d); b.y += uy * (side - d); if (vn < 0) { const j = -(1 + SIDE_BACK) * vn; b.vx += j * ux; b.vy += j * uy; sim.touched = true; hit(SIDE_HIT, -vn, c.id); } }
          }
        }
        if (b.z < -0.7 || sim.t >= MAX_TIME) sim.done = true;
      },
    };
    return sim;
  }

  /** Runs a throw to its end: { cup: the cup it fell in (or null), bounced: did it bounce on the table first, rim, t }. */
  function simulate(start, cups) {
    const sim = create(start, cups);
    while (!sim.done) sim.step();
    return { cup: sim.cup, bounced: sim.cup !== null && sim.bounced, rim: sim.events.some((e) => e.kind === RIM_HIT), t: sim.t };
  }

  return { VERSION, G, TABLE, BALL, CUP, PITCH, BACK, HAND, DT, REACH, LEAN, ARC, TABLE_HIT, RIM_HIT, SIDE_HIT, IN, triangle, tight, launch, aimAt, create, simulate };
}));
