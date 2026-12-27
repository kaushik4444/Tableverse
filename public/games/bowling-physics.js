/* Bowling physics: the ball, the ten pins and the lane as rigid bodies. One file for both sides: the server runs it to decide a
 * roll (games/bowling/model.js) and the client runs it again to draw that roll, so a roll travels as a few numbers.
 *
 * Only + - * / and Math.sqrt are used on simulated values. Those are exact in every JavaScript engine, so the same roll falls the
 * same way on every device. Do not add Math.sin, Math.pow, Math.random or a clock here.
 *
 * Units: 1 = one pin spacing (12 inches). x goes right, y down the lane from the foul line, z up. The head pin stands at (0, LANE).
 * A pin is a chain of spheres on its axis with a flat foot. It is round, so its axis `u` is all the rotation that shows. */
((root, make) => { if (typeof module === 'object' && module.exports) module.exports = make(); else root.BowlingPhysics = make(); })(typeof self !== 'undefined' ? self : this, () => {
  'use strict';
  const LANE = 22;          // foul line to head pin (a toy lane: a real one is 60)
  const HALF = 1.73;        // half the lane's width
  const GUTTER = 0.8;       // a gutter's width
  const BALL_R = 0.354, BALL_M = 4.3, PIN_H = 1.25, COM = 0.475;
  const START = HALF - BALL_R; // the furthest from the middle a ball can start
  const DT = 1 / 240;
  const SETTLE = 2.6;        // seconds after the first hit when the sweep comes down, whatever still rolls
  const G = 32;
  const PINS = [[0, 0], [-0.5, 0.866], [0.5, 0.866], [-1, 1.732], [0, 1.732], [1, 1.732], [-1.5, 2.598], [-0.5, 2.598], [0.5, 2.598], [1.5, 2.598]];
  const SPHERES = [[0.16, 0.145], [0.375, 0.198], [0.56, 0.17], [0.72, 0.11], [0.84, 0.08], [0.98, 0.093], [1.13, 0.108]].map(([h, r]) => [h - COM, r]);
  const FOOT = 0.09, RING = [[1, 0], [0.7071, 0.7071], [0, 1], [-0.7071, 0.7071], [-1, 0], [-0.7071, -0.7071], [0, -1], [0.7071, -0.7071]];
  const I1 = 1 / 0.1, I3 = 1 / 0.014, IB = 1 / (0.4 * BALL_M * BALL_R * BALL_R); // inverse inertias (a pin weighs 1)
  const DECK_END = LANE + 3.35, PIT_END = LANE + 5.4, WALL = HALF + GUTTER;
  const SPEED = [12.5, 11.5]; // the ball's speed at no power, and what full power adds
  const AIM = 0.115;        // sideways per unit forward at a full angle
  const HOOK = 1.9;         // how far a full hook pulls a slow ball sideways by the head pin

  const abs = Math.abs, sqrt = Math.sqrt;

  /** How a throw leaves the hand: { x, angle, power, hook } in -1..1 (power 0..1) to start, sideways speed, hook pull and speed. */
  function launch(a) {
    const v = SPEED[0] + SPEED[1] * a.power, T = LANE / v;
    return { x: a.x * START, vx: a.angle * AIM * v, vy: v, pull: (6 * a.hook * HOOK * (1 - 0.45 * a.power)) / (T * T * T) };
  }
  /** One step of a ball rolling down the lane, before the pins. `b` = { x, y, vx, vy, pull, t, side } */
  function rollStep(b, bumpers) {
    b.vx += b.pull * b.t * DT; b.x += b.vx * DT; b.y += b.vy * DT; b.t += DT;
    if (b.side) { b.x += (b.side * (HALF + GUTTER / 2) - b.x) * 0.12; b.z += (-0.3 - b.z) * 0.15; return; }
    if (bumpers && abs(b.x) > START) { b.x = b.x > 0 ? START : -START; if (b.vx * b.x > 0) { b.vx *= -0.75; b.pull = 0; b.bounced = (b.bounced || 0) + 1; } } else if (abs(b.x) > HALF) { b.side = b.x > 0 ? 1 : -1; b.vx = 0; b.pull = 0; }
  }
  /** The line a throw would take with a perfectly steady hand: [[x, y], ...] and whether it ends in the gutter. */
  function path(input, bumpers) {
    const b = { ...launch(input), y: 0, z: 0, t: 0, side: 0 }, pts = [[b.x, 0]];
    let n = 0;
    while (b.y < LANE - 0.4 && !b.side && n++ < 2000) { rollStep(b, bumpers); if (n % 12 === 0) pts.push([b.x, b.y]); }
    pts.push([b.x, b.y]);
    return { pts, gutter: !!b.side };
  }

  const body = (kind, id, x, y, z, m) => ({ kind, id, m: 1 / m, x, y, z, vx: 0, vy: 0, vz: 0, wx: 0, wy: 0, wz: 0, ux: 0, uy: 0, uz: 1, awake: false, still: 0, floor: false });

  /**
   * A roll. `shot` = { input: the throw after the hand's error, standing: pin numbers, jitter: ten [dx, dy] offsets, bumpers }.
   * Call step() until `done`; `bodies` holds the pins (id 0..9) and `ball`. `hits` lists the knocks as they happen: { t, by, power }.
   */
  function create(shot) {
    const rollBall = { ...launch(shot.input), y: 0, z: 0, t: 0, side: 0 };
    const pins = shot.standing.map((i) => body('pin', i, PINS[i][0] + (shot.jitter ? shot.jitter[i][0] : 0), LANE + PINS[i][1] + (shot.jitter ? shot.jitter[i][1] : 0), COM, 1));
    const ball = body('ball', -1, rollBall.x, 0, BALL_R, BALL_M);
    const all = [ball, ...pins];
    const sim = { t: 0, ball, pins, lane: rollBall, loose: false, impactAt: null, done: false, hits: [], turn: 0 };
    let cs = [];

    // a contact: bodies a and b (b null = the lane), the point as offsets from each centre, the normal pointing at a
    function contact(a, b, px, py, pz, nx, ny, nz, depth, e, mu) {
      const rax = px - a.x, ray = py - a.y, raz = pz - a.z;
      const rbx = b ? px - b.x : 0, rby = b ? py - b.y : 0, rbz = b ? pz - b.z : 0;
      const c = { a, b, rax, ray, raz, rbx, rby, rbz, nx, ny, nz, jn: 0, jt1: 0, jt2: 0, mu };
      // two directions across the normal
      let tx, ty, tz;
      if (abs(nz) < 0.8) { const l = sqrt(nx * nx + ny * ny); tx = -ny / l; ty = nx / l; tz = 0; } else { const l = sqrt(ny * ny + nz * nz); tx = 0; ty = -nz / l; tz = ny / l; }
      c.tx = tx; c.ty = ty; c.tz = tz; c.sx = ny * tz - nz * ty; c.sy = nz * tx - nx * tz; c.sz = nx * ty - ny * tx;
      c.mn = 1 / mass(c, nx, ny, nz); c.m1 = 1 / mass(c, tx, ty, tz); c.m2 = 1 / mass(c, c.sx, c.sy, c.sz);
      const vn = speed(c, nx, ny, nz);
      c.want = (vn < -0.8 ? -e * vn : 0) + Math.min(4, Math.max(0, depth - 0.004) * 0.2 / DT);
      cs.push(c);
      return vn;
    }
    const inv = (o, x, y, z) => { // the angular speed a turning push gives
      if (o.kind === 'ball') return [x * IB, y * IB, z * IB];
      const d = (x * o.ux + y * o.uy + z * o.uz) * (I3 - I1);
      return [x * I1 + o.ux * d, y * I1 + o.uy * d, z * I1 + o.uz * d];
    };
    function part(o, rx, ry, rz, x, y, z) { const cx = ry * z - rz * y, cy = rz * x - rx * z, cz = rx * y - ry * x, w = inv(o, cx, cy, cz); return o.m + cx * w[0] + cy * w[1] + cz * w[2]; }
    const mass = (c, x, y, z) => part(c.a, c.rax, c.ray, c.raz, x, y, z) + (c.b ? part(c.b, c.rbx, c.rby, c.rbz, x, y, z) : 0);
    function speed(c, x, y, z) {
      const a = c.a, b = c.b;
      let sx = a.vx + a.wy * c.raz - a.wz * c.ray, sy = a.vy + a.wz * c.rax - a.wx * c.raz, sz = a.vz + a.wx * c.ray - a.wy * c.rax;
      if (b) { sx -= b.vx + b.wy * c.rbz - b.wz * c.rby; sy -= b.vy + b.wz * c.rbx - b.wx * c.rbz; sz -= b.vz + b.wx * c.rby - b.wy * c.rbx; }
      return sx * x + sy * y + sz * z;
    }
    function push(o, rx, ry, rz, x, y, z) {
      o.vx += x * o.m; o.vy += y * o.m; o.vz += z * o.m;
      const w = inv(o, ry * z - rz * y, rz * x - rx * z, rx * y - ry * x);
      o.wx += w[0]; o.wy += w[1]; o.wz += w[2];
    }
    function apply(c, j, x, y, z) { push(c.a, c.rax, c.ray, c.raz, x * j, y * j, z * j); if (c.b) push(c.b, c.rbx, c.rby, c.rbz, -x * j, -y * j, -z * j); }

    const ground = (x, y) => (y > DECK_END ? -0.95 : abs(x) > HALF && y > -1 ? -0.32 : 0);
    const knock = (by, vn) => { if (vn < -1.2) sim.hits.push({ t: sim.t, by, power: Math.min(1, -vn / 16) }); };

    function world(o, x, y, z, r, foot) { // one sphere (or a point of a pin's foot) against the lane, the side walls and the back
      const g = o.z < -0.12 ? Math.min(-0.32, ground(x, y)) : ground(x, y);
      if (z - r < g) contact(o, null, x, y, z - r, 0, 0, 1, g - (z - r), foot ? 0.1 : o.kind === 'ball' ? 0 : 0.35, o.kind === 'ball' ? 0.06 : 0.32), o.floor = true;
      if (foot) return;
      if (WALL - abs(x) < r) contact(o, null, x + (x > 0 ? r : -r), y, z, x > 0 ? -1 : 1, 0, 0, r - WALL + abs(x), 0.5, 0.2);
      if (y + r > PIT_END) contact(o, null, x, y + r, z, 0, -1, 0, y + r - PIT_END, 0.05, 0.4);
    }
    function pair(a, b) {
      if (a === ball && rollBall.side) return; // a gutter ball passes the pins
      const ball1 = a.kind === 'ball', dx = a.x - b.x, dy = a.y - b.y, dz = a.z - b.z, reach = (ball1 ? BALL_R : 0.8) + 0.8;
      if (dx * dx + dy * dy + dz * dz > reach * reach) return;
      let best = null;
      for (const [ha, ra] of ball1 ? [[0, BALL_R]] : SPHERES) {
        const ax = a.x + a.ux * ha, ay = a.y + a.uy * ha, az = a.z + a.uz * ha;
        for (const [hb, rb] of SPHERES) {
          const x = ax - b.x - b.ux * hb, y = ay - b.y - b.uy * hb, z = az - b.z - b.uz * hb, R = ra + rb, d2 = x * x + y * y + z * z;
          if (d2 >= R * R || d2 < 1e-9) continue;
          const d = sqrt(d2), depth = R - d;
          if (!best || depth > best.depth) best = { depth, nx: x / d, ny: y / d, nz: z / d, px: ax - (x / d) * ra, py: ay - (y / d) * ra, pz: az - (z / d) * ra };
        }
      }
      if (!best) return;
      a.awake = b.awake = true; a.still = b.still = 0;
      knock(ball1 ? 'ball' : 'pin', contact(a, b, best.px, best.py, best.pz, best.nx, best.ny, best.nz, best.depth, ball1 ? 0.55 : 0.62, 0.12));
    }

    sim.step = () => {
      sim.t += DT;
      if (!sim.loose) {
        const b = rollBall;
        rollStep(b, shot.bumpers);
        ball.x = b.x; ball.y = b.y; ball.z = BALL_R + b.z; ball.vx = b.vx; ball.vy = b.vy; sim.turn += b.vy * DT / BALL_R;
        if (b.y > LANE - 0.62) { sim.loose = true; sim.impactAt = sim.t; ball.awake = true; ball.wx = -b.vy / BALL_R; ball.wy = b.vx / BALL_R; }
        return;
      }
      cs = [];
      for (const o of all) { o.floor = false; if (o.awake) o.vz -= G * DT; }
      for (const o of all) {
        if (!o.awake) continue;
        if (o.kind === 'ball') world(o, o.x, o.y, o.z, BALL_R, false);
        else {
          for (const [h, r] of SPHERES) world(o, o.x + o.ux * h, o.y + o.uy * h, o.z + o.uz * h, r, false);
          // the foot: a flat ring, so an upright pin stands and a nudged one rocks
          let px = 1 - o.ux * o.ux, py = -o.ux * o.uy, pz = -o.ux * o.uz; const l = sqrt(px * px + py * py + pz * pz) || 1; px /= l; py /= l; pz /= l;
          const qx = o.uy * pz - o.uz * py, qy = o.uz * px - o.ux * pz, qz = o.ux * py - o.uy * px;
          if (o.uz > 0.2) for (const [c, s] of RING) world(o, o.x - o.ux * COM + (px * c + qx * s) * FOOT, o.y - o.uy * COM + (py * c + qy * s) * FOOT, o.z - o.uz * COM + (pz * c + qz * s) * FOOT, 0, true);
        }
      }
      for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) if (all[i].awake || all[j].awake) pair(all[i], all[j]);
      for (let k = 0; k < 8; k++) {
        for (const c of cs) {
          let j = (c.want - speed(c, c.nx, c.ny, c.nz)) * c.mn; const n0 = c.jn; c.jn = Math.max(0, n0 + j); j = c.jn - n0;
          if (j) apply(c, j, c.nx, c.ny, c.nz);
          const cap = c.mu * c.jn;
          let f = -speed(c, c.tx, c.ty, c.tz) * c.m1; const a0 = c.jt1; c.jt1 = Math.max(-cap, Math.min(cap, a0 + f)); f = c.jt1 - a0; if (f) apply(c, f, c.tx, c.ty, c.tz);
          f = -speed(c, c.sx, c.sy, c.sz) * c.m2; const b0 = c.jt2; c.jt2 = Math.max(-cap, Math.min(cap, b0 + f)); f = c.jt2 - b0; if (f) apply(c, f, c.sx, c.sy, c.sz);
        }
      }
      let busy = false;
      for (const o of all) {
        if (!o.awake) continue;
        const drag = o.floor && o.kind === 'pin' ? 0.988 : 0.9995; // a rolling pin slows on the boards
        o.wx *= drag; o.wy *= drag; o.wz *= drag; if (o.floor && o.kind === 'pin') { o.vx *= 0.994; o.vy *= 0.994; }
        o.x += o.vx * DT; o.y += o.vy * DT; o.z += o.vz * DT;
        const x = o.ux + (o.wy * o.uz - o.wz * o.uy) * DT, y = o.uy + (o.wz * o.ux - o.wx * o.uz) * DT, z = o.uz + (o.wx * o.uy - o.wy * o.ux) * DT, l = sqrt(x * x + y * y + z * z);
        o.ux = x / l; o.uy = y / l; o.uz = z / l;
        if (o.kind === 'ball') { sim.turn += o.vy * DT / BALL_R; if (o.y < DECK_END + 0.4) busy = true; continue; }
        const moving = o.vx * o.vx + o.vy * o.vy + o.vz * o.vz + 0.1 * (o.wx * o.wx + o.wy * o.wy + o.wz * o.wz) > 0.09;
        if (moving) o.still = 0; else o.still++;
        if (o.still > 40) { if (isDown(o) || o.uz > 0.9995) { o.awake = false; o.vx = o.vy = o.vz = o.wx = o.wy = o.wz = 0; } }
        if (o.awake && o.y < DECK_END && o.z > COM - 0.4) busy = true; // what lies in the pit or a gutter no longer matters
      }
      if (sim.t - sim.impactAt > 1.1 && pins.every(isDown)) busy = false; // nothing left to decide
      if (!busy || sim.t - sim.impactAt > SETTLE) sim.done = true;
    };
    return sim;
  }

  /** A pin that has left its feet, or left the deck. */
  const isDown = (o) => o.uz < 0.95 || o.z < COM - 0.12 || abs(o.x) > HALF || o.y > DECK_END;

  /** Plays a roll to its end: { down: pin numbers, time, impactAt, gutter }. */
  function run(shot) {
    const s = create(shot);
    let n = 0;
    while (!s.done && n++ < 4000) s.step();
    return { down: s.pins.filter(isDown).map((p) => p.id).sort((a, b) => a - b), time: s.t, impactAt: s.impactAt, gutter: !!s.lane.side, hits: s.hits };
  }

  return { LANE, HALF, GUTTER, BALL_R, PIN_H, COM, START, DT, PINS, DECK_END, PIT_END, WALL, SPHERES, launch, path, create, run, isDown };
});
