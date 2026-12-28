/* Carrom physics: one file for the server and the browser (games/carrom/engine.js requires it, public/game-loader.js loads it first).
 * The server runs a shot to decide it; every phone runs the same shot to draw it, so the coins you see fall are the coins that count.
 *
 * Pure and deterministic: no clock, no I/O, and only + - * / and Math.sqrt on simulated values, which are exact in every JavaScript
 * engine. Do not add Math.sin, Math.hypot, Math.pow or Math.random: a last digit that differs between two phones grows into a
 * different break. Raise VERSION whenever a shot could come out differently; a browser with another version plays the keyframes.
 *
 * The board is a unit square (0..1 on both axes) and its four corners are pockets. A disc is { id, kind: 'coin' | 'queen' | 'striker',
 * x, y, vx, vy, w, a, r, colour }: w is its spin (radians per second, counter-clockwise) and a the angle it has turned.
 *  - Two discs that meet bounce along the line of centres, and rub: a thin hit turns both and throws the coin a little off that line.
 *    The striker is about 2.6 times as heavy as a coin, so it carries on after it hits one.
 *  - A soft touch is deader than a hard one (RESTITUTION, CUSHION), so coins come to rest against each other instead of buzzing.
 *  - The powdered board slows sliding and spinning together, as it does a real disc: one that spins slides a little further.
 *  - A disc whose centre comes within POCKET_R of a corner drops into the pocket. */
(function (root, make) { const api = make(); if (typeof module === 'object' && module.exports) module.exports = api; else root.CarromPhysics = api; }(typeof self !== 'undefined' ? self : this, () => {
  'use strict';

  const VERSION = 2;
  const RADIUS = { coin: 0.022, queen: 0.022, striker: 0.026 };
  const MASS = { coin: 1, queen: 1.1, striker: 2.6 }; // relative: a real striker weighs about 15 g and a coin about 5.5 g
  const POCKET_R = 0.045;
  const CORNERS = [[0, 0], [1, 0], [0, 1], [1, 1]];
  const DECEL = 1.5;                 // friction, units per second squared (the same for every disc: a real board's friction is by weight)
  const RESTITUTION = [0.74, 0.92];  // disc against disc, a soft touch and a hard one: wood on wood, lively
  const CUSHION = [0.6, 0.8];        // disc against the wooden edge of the board, the same way
  const HARD = 0.6;                  // an impact this fast or faster is a hard one
  const RUB = 0.12;                  // friction between two discs, and against the edge
  const RUB_EDGE = 0.16;
  const MAX_SPEED = 2.8;      // a full-power flick, units per second: it slides about 2.7 board lengths, so it crosses the board, bounces off the far end and comes back to the near end, then bounces again
  const DT = 1 / 240;         // fixed time step
  const MAX_TIME = 20;        // seconds of simulated play before the shot is stopped
  const SETTLE_SPEED = 0.01;  // every disc slower than this has stopped
  const SAMPLE_EVERY = 8;     // keyframe every 8 steps (30 per second)
  const ANGLE_LIMIT = 75 * 3.141592653589793 / 180;
  const PASSES = 4;           // overlap-resolution passes per step: a packed cluster settles in one step instead of drifting
  const MIN_HIT = 0.05;       // an impact slower than this makes no sound
  const HIT_MERGE = 0.025;    // impacts of one kind within this many seconds are one sound (the loudest)
  const MAX_EVENTS = 60;

  /** Event kinds in a shot's `events`: [time, kind, speed]. */
  const HIT = 0;      // disc against disc
  const CUSHION_HIT = 1;
  const POCKET_FALL = 2;

  /** Sine and cosine of an aim (within about 90 degrees), summed term by term so that every engine gets the same last digit. */
  function turn(angle) {
    let s = 0, c = 0, term = 1;
    for (let n = 0; n < 26; n += 2) { c += term; term = term * angle / (n + 1); s += term; term = -term * angle / (n + 2); }
    return [s, c];
  }

  /**
   * The velocity of a flick: angle from straight ahead (positive to the player's right), power 0..1. `forward` is +1 for the
   * player at the bottom of the board and -1 for the player at the top, whose right is the board's left.
   * Speed grows with the square root of power, so the distance a disc slides (speed squared over friction) grows in a straight
   * line with power: a drag twice as long slides the striker twice as far.
   */
  function flickVelocity(angle, power, forward = 1) {
    const speed = Math.sqrt(Math.max(0, Math.min(1, power))) * MAX_SPEED, [s, c] = turn(angle);
    return { vx: forward * speed * s, vy: forward * speed * c };
  }

  const round = (n) => Math.round(n * 1000) / 1000;
  const round2 = (n) => Math.round(n * 100) / 100;
  const speedOf = (d) => Math.sqrt(d.vx * d.vx + d.vy * d.vy);
  const massOf = (d) => MASS[d.kind] || 1;
  const bounce = ([soft, hard], v) => soft + (hard - soft) * Math.min(1, v / HARD);
  const moving = (d) => d.vx !== 0 || d.vy !== 0 || d.w !== 0;

  /** One disc against one edge whose inward normal is (nx, ny): it bounces, and rubbing along the edge turns it. Returns the speed of the hit. */
  function edge(d, nx, ny) {
    const vn = d.vx * nx + d.vy * ny;
    if (vn >= 0) return 0;
    const j = -(1 + bounce(CUSHION, -vn)) * vn; // per unit of mass
    const slip = -d.vx * ny + d.vy * nx - d.w * d.r; // along the edge (tx, ty) = (-ny, nx), where the disc touches it
    const rub = Math.max(-RUB_EDGE * j, Math.min(RUB_EDGE * j, -slip / 3)); // a disc's turning adds two more shares of its mass
    d.vx += j * nx - rub * ny; d.vy += j * ny + rub * nx;
    d.w -= 2 * rub / d.r;
    return -vn;
  }

  /** The cushions: a disc past an edge is put back on the board and sent back from it. */
  function cushions(discs, ev) {
    for (const d of discs) {
      let hit = 0;
      if (d.x < d.r) { d.x = d.r; hit = Math.max(hit, edge(d, 1, 0)); }
      if (d.x > 1 - d.r) { d.x = 1 - d.r; hit = Math.max(hit, edge(d, -1, 0)); }
      if (d.y < d.r) { d.y = d.r; hit = Math.max(hit, edge(d, 0, 1)); }
      if (d.y > 1 - d.r) { d.y = 1 - d.r; hit = Math.max(hit, edge(d, 0, -1)); }
      if (ev && hit >= MIN_HIT) ev.push([CUSHION_HIT, hit]);
    }
  }

  /**
   * Two discs that overlap are pushed apart in proportion to how light each is. If they are closing on each other they bounce along
   * the line of centres and rub across it, which turns them. Returns true when they overlapped.
   */
  function collide(a, b, ev) {
    const dx = b.x - a.x, dy = b.y - a.y;
    const min = a.r + b.r;
    if (dx >= min || dx <= -min || dy >= min || dy <= -min) return false;
    const d2 = dx * dx + dy * dy;
    if (d2 >= min * min || d2 === 0) return false;
    const dist = Math.sqrt(d2);
    const nx = dx / dist, ny = dy / dist;
    const ma = massOf(a), mb = massOf(b);
    const inv = 1 / ma + 1 / mb;
    const push = min - dist;
    a.x -= nx * push * (1 / ma) / inv; a.y -= ny * push * (1 / ma) / inv;
    b.x += nx * push * (1 / mb) / inv; b.y += ny * push * (1 / mb) / inv;
    const rx = b.vx - a.vx, ry = b.vy - a.vy;
    const vn = rx * nx + ry * ny;
    if (vn >= 0) return true; // already separating
    const j = -(1 + bounce(RESTITUTION, -vn)) * vn / inv;
    const slip = -rx * ny + ry * nx - a.w * a.r - b.w * b.r; // across the line of centres, where the two rims touch
    const rub = Math.max(-RUB * j, Math.min(RUB * j, -slip / (3 * inv)));
    const ix = j * nx - rub * ny, iy = j * ny + rub * nx;
    a.vx -= ix / ma; a.vy -= iy / ma; a.w -= 2 * rub / (ma * a.r);
    b.vx += ix / mb; b.vy += iy / mb; b.w -= 2 * rub / (mb * b.r);
    if (ev && -vn >= MIN_HIT) ev.push([HIT, -vn]);
    return true;
  }

  /** Advances the discs by one fixed step in place. Returns the discs pocketed in this step, in order. `ev` collects [kind, speed]. */
  function step(discs, ev) {
    const pocketed = [];
    for (const d of discs) {
      if (d.w === undefined) { d.w = 0; d.a = 0; }
      if (!moving(d)) continue;
      d.x += d.vx * DT;
      d.y += d.vy * DT;
      d.a += d.w * DT;
      // the rim's own speed shares the friction with the slide, so a disc stops sliding and stops turning at about the same moment
      const v = speedOf(d), rim = d.w * d.r, all = Math.sqrt(v * v + rim * rim);
      if (v > 0) { const k = Math.max(0, v - DECEL * DT * (v / all)) / v; d.vx *= k; d.vy *= k; }
      if (rim !== 0) { const size = Math.abs(rim), left = size - (4 / 3) * DECEL * DT * (size / all); d.w = left > SETTLE_SPEED ? d.w * (left / size) : 0; }
    }
    // Pockets are checked before the cushions: a disc that has reached a pocket is taken, not clamped and bounced back out.
    for (let i = discs.length - 1; i >= 0; i--) {
      const d = discs[i];
      if (CORNERS.some(([cx, cy]) => (d.x - cx) * (d.x - cx) + (d.y - cy) * (d.y - cy) < POCKET_R * POCKET_R)) {
        pocketed.unshift(d);
        if (ev) ev.push([POCKET_FALL, speedOf(d)]);
        discs.splice(i, 1);
      }
    }
    cushions(discs, ev);
    for (let pass = 0; pass < PASSES; pass++) {
      let any = false;
      for (let i = 0; i < discs.length; i++) {
        const still = !moving(discs[i]);
        for (let j = i + 1; j < discs.length; j++) {
          if (still && !moving(discs[j]) && pass === 0) continue; // two discs at rest have nothing to settle
          if (collide(discs[i], discs[j], pass === 0 ? ev : null)) any = true;
        }
      }
      if (!any) break;
      cushions(discs, ev); // a push from a neighbour never puts a disc through the edge (and the bounce it causes is heard)
    }
    return pocketed;
  }

  const snapshot = (discs) => discs.map((d) => [d.id, round(d.x), round(d.y)]);

  /** Impacts of one kind that fall within HIT_MERGE of each other become one (the loudest); capped so a shot stays small. */
  function mergeEvents(raw) {
    const out = [];
    const last = [-1, -1, -1];
    for (const [t, kind, speed] of raw) {
      const i = last[kind];
      if (i >= 0 && t - out[i][0] < HIT_MERGE) { if (speed > out[i][2]) out[i][2] = speed; continue; }
      last[kind] = out.length;
      out.push([t, kind, speed]);
    }
    return out.slice(0, MAX_EVENTS).map(([t, kind, speed]) => [round(t), kind, round2(speed)]);
  }

  /**
   * A shot that is stepped along: the server runs it to its end (simulate), a browser a few steps for every picture it draws.
   * `discs` are copied, not changed. `fallen` holds the discs that dropped into a pocket, each with the time `t` it did.
   */
  function create(input) {
    const sim = {
      t: 0, k: 0, done: false, settled: false, events: [], fallen: [],
      discs: input.map((d) => ({ ...d, vx: d.vx || 0, vy: d.vy || 0, w: d.w || 0, a: d.a || 0 })),
      step() {
        if (sim.done) return;
        const ev = [];
        sim.k++; sim.t = sim.k * DT;
        for (const p of step(sim.discs, ev)) sim.fallen.push({ ...p, t: sim.t });
        for (const [kind, speed] of ev) sim.events.push([sim.t, kind, speed]);
        if (sim.discs.every((d) => speedOf(d) < SETTLE_SPEED)) sim.done = sim.settled = true;
        else if (sim.t >= MAX_TIME) sim.done = true; // discs that did not stop before the time limit are left where they are
      },
    };
    return sim;
  }

  /**
   * Runs a shot until every disc stops (or MAX_TIME passes).
   * Returns { discs (those still on the board), pocketed: [{ id, kind, colour }], keyframes: [{ t, d: [[id, x, y]] }],
   * events: [[t, kind, speed]] (HIT, CUSHION_HIT, POCKET_FALL: what the clients make a sound for), settled }.
   * `quick` leaves the keyframes and events out, for a bot that only wants to know how a shot ends.
   */
  function simulate(input, { quick = false } = {}) {
    const sim = create(input);
    const keyframes = quick ? [] : [{ t: 0, d: snapshot(sim.discs) }];
    while (!sim.done) {
      sim.step();
      if (!quick && (sim.done || sim.k % SAMPLE_EVERY === 0)) keyframes.push({ t: round(sim.t), d: snapshot(sim.discs) });
    }
    const discs = sim.discs.map(({ w, a, ...d }) => d); // spin is gone once a shot is over
    return { discs, pocketed: sim.fallen.map((p) => ({ id: p.id, kind: p.kind, colour: p.colour })), keyframes, events: quick ? [] : mergeEvents(sim.events), settled: sim.settled };
  }

  /** Where a disc going from `p` along `v` is when it just touches a resting disc at `c` (`reach` between the centres). A step ends a little past that. */
  function touchAt(p, v, c, reach) {
    const vv = v.x * v.x + v.y * v.y, dx = c.x - p.x, dy = c.y - p.y, along = dx * v.x + dy * v.y;
    const root = along * along - vv * (dx * dx + dy * dy - reach * reach);
    const t = vv > 0 && root >= 0 ? Math.max(0, (along - Math.sqrt(root)) / vv) : 0;
    return { x: p.x + v.x * t, y: p.y + v.y * t };
  }

  /**
   * What an aim would do first: { at: where the striker is when it first touches a disc or the edge, disc: the disc it touches (or null),
   * go: how that disc then moves, on: how the striker moves on }. The two are directions with the speed as their length.
   */
  function firstTouch(input) {
    const sim = create(input);
    const me = sim.discs.find((d) => d.kind === 'striker');
    while (!sim.done) {
      const was = { x: me.x, y: me.y }, v = { x: me.vx, y: me.vy };
      sim.step();
      if (sim.fallen.length) return { at: was, disc: null, go: null, on: null, pocket: true };
      const near = (d) => (d.x - me.x) * (d.x - me.x) + (d.y - me.y) * (d.y - me.y);
      const hit = sim.discs.reduce((best, d) => (d !== me && moving(d) && (!best || near(d) < near(best)) ? d : best), null); // in a packed board several start at once: the one it touched is the nearest
      if (sim.events.length || hit) return { at: hit ? touchAt(was, v, input.find((d) => d.id === hit.id), me.r + hit.r) : { x: me.x, y: me.y }, disc: hit ? hit.id : null, go: hit ? { x: hit.vx, y: hit.vy } : null, on: { x: me.vx, y: me.vy }, pocket: false };
    }
    return { at: { x: me.x, y: me.y }, disc: null, go: null, on: null, pocket: false }; // it stops before it reaches anything
  }

  return { VERSION, RADIUS, MASS, POCKET_R, CORNERS, MAX_SPEED, DECEL, DT, MAX_TIME, ANGLE_LIMIT, HIT, CUSHION_HIT, POCKET_FALL, flickVelocity, simulate, step, create, firstTouch };
}));
