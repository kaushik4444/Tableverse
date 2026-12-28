/* Pool physics: one file for the server and the browser (games/pool/engine.js requires it, public/game-loader.js loads it first).
 * The server runs a shot to decide it; every phone runs the same shot to draw it, so the balls you see fall are the balls that count.
 *
 * Pure and deterministic: no clock, no I/O, and only + - * / and Math.sqrt on simulated values, which are exact in every JavaScript
 * engine. Do not add Math.sin, Math.hypot, Math.pow or Math.random. Raise VERSION whenever a shot could come out differently; a browser
 * with another version shows the result without playing the shot.
 *
 * The cloth is 1 wide and 2 long (x 0..1, y 0..2), measured to the noses of the cushions. A ball is { id, x, y, vx, vy, sx, sy, q }:
 * id 0 is the white; (sx, sy) is its roll, as the speed at which that roll would carry it along without slipping, so a ball that rolls
 * truly has s = v; q is its side spin, as the speed of its rim.
 *  - A struck ball slides first and the cloth turns the slide into roll. After it meets a ball it keeps its roll, so top spin runs it on
 *    and back spin brings it back, as on a real table.
 *  - Side spin does nothing on the way; it turns the ball where it leaves a cushion.
 *  - Two balls that meet are taken back to the moment they touched, so a thin cut goes where the line showed.
 *  - The cushions stop short of each pocket and turn outwards there (the jaws). A ball can rattle in them and stay out. */
(function (root, make) { const api = make(); if (typeof module === 'object' && module.exports) module.exports = api; else root.PoolPhysics = api; }(typeof self !== 'undefined' ? self : this, () => {
  'use strict';

  const VERSION = 1;
  const R = 0.028;            // a ball. A little larger for the table than a real one, to be seen on a phone
  const LONG = 2;
  const MAX_SPEED = 7.4;      // the hardest shot, table widths per second
  const SLIDE = 1.7;          // what the cloth takes from a sliding ball, per second
  const ROLL = 0.21;          // and from a rolling one
  const SIDE_LOSS = 0.5;      // side spin wears off
  const HIT_BACK = 0.98;       // ball against ball
  const CUSHION = [0.86, 0.74]; // ball against cushion, a soft touch and a hard one
  const HARD = 4;
  const RUB = 0.2;            // friction along a cushion
  const SPIN = { top: 1.15, back: 1.35, side: 0.62 }; // the roll or side of a full spin, as a share of the speed
  const DT = 1 / 240;
  const MAX_STEP = 0.012;     // no ball moves further than this at a time: a fast shot takes smaller steps
  const MAX_TIME = 20;
  const PASSES = 4;

  // ---- the table ----
  const C = 0.082;            // from a corner to where the cushions stop
  const M = 0.068;            // half the opening of a middle pocket
  const POCKETS = [[-0.021, -0.021, 0.061], [1.021, -0.021, 0.061], [-0.04, 1, 0.054], [1.04, 1, 0.054], [-0.021, 2.021, 0.061], [1.021, 2.021, 0.061]]; // x, y, how near a centre may come
  /** Every piece of cushion as [x1, y1, x2, y2]: the six noses and their twelve jaws. */
  const RAILS = (() => {
    const out = [];
    for (const y of [0, LONG]) { const o = y ? 1 : -1; out.push([C, y, 1 - C, y], [C, y, C - 0.042, y + o * 0.05], [1 - C, y, 1 - C + 0.042, y + o * 0.05]); }
    for (const x of [0, 1]) {
      const o = x ? 1 : -1;
      out.push([x, C, x, 1 - M], [x, 1 + M, x, LONG - C], [x, C, x + o * 0.05, C - 0.042], [x, LONG - C, x + o * 0.05, LONG - C + 0.042]);
      out.push([x, 1 - M, x + o * 0.05, 1 - M + 0.012], [x, 1 + M, x + o * 0.05, 1 + M - 0.012]);
    }
    return out;
  })();

  /** Event kinds in a shot's `events`: { t, kind, speed, a, b }. */
  const HIT = 0, RAIL = 1, FALL = 2;

  /** Sine and cosine of a direction (-pi to pi), summed term by term so that every engine gets the same last digit. */
  function turn(angle) {
    let s = 0, c = 0, term = 1;
    for (let n = 0; n < 34; n += 2) { c += term; term = term * angle / (n + 1); s += term; term = -term * angle / (n + 2); }
    return [s, c];
  }

  /** How fast a power (0 to 1) sends the white: gentle at first, so that a soft shot can be judged. */
  const speedOf = (power) => { const p = Math.max(0, Math.min(1, power)); return MAX_SPEED * p * (0.3 + 0.7 * p); };

  /** The white as it leaves the cue. `angle` 0 points up the table (y grows), positive to the right; side and top are -1 to 1. */
  function strike(x, y, { angle, power, side = 0, top = 0 }) {
    const v = speedOf(power), [s, c] = turn(angle), vx = v * s, vy = v * c, roll = top > 0 ? top * SPIN.top : top * SPIN.back;
    return { id: 0, x, y, vx, vy, sx: vx * roll, sy: vy * roll, q: side * v * SPIN.side };
  }

  const len = (x, y) => Math.sqrt(x * x + y * y);
  const moving = (b) => b.vx !== 0 || b.vy !== 0 || b.sx !== 0 || b.sy !== 0;

  /** The cloth: slide turns into roll, roll dies away. */
  function drag(b, dt) {
    const ux = b.vx - b.sx, uy = b.vy - b.sy, u = len(ux, uy);
    if (u > 3.5 * SLIDE * dt) {
      const k = SLIDE * dt / u;
      b.vx -= k * ux; b.vy -= k * uy; b.sx += 2.5 * k * ux; b.sy += 2.5 * k * uy;
    } else {
      const vx = (5 * b.vx + 2 * b.sx) / 7, vy = (5 * b.vy + 2 * b.sy) / 7, v = len(vx, vy), k = v > ROLL * dt ? (v - ROLL * dt) / v : 0;
      b.vx = b.sx = vx * k; b.vy = b.sy = vy * k;
      if (k === 0) b.q = 0;
    }
    const w = SIDE_LOSS * dt;
    b.q = b.q > w ? b.q - w : b.q < -w ? b.q + w : 0;
  }

  /** One ball against the cushions near it. */
  function cushions(b, ev) {
    if (b.x >= R && b.x <= 1 - R && b.y >= R && b.y <= LONG - R) return;
    for (const [x1, y1, x2, y2] of RAILS) {
      const ex = x2 - x1, ey = y2 - y1, along = Math.max(0, Math.min(1, ((b.x - x1) * ex + (b.y - y1) * ey) / (ex * ex + ey * ey)));
      const dx = b.x - x1 - ex * along, dy = b.y - y1 - ey * along, d2 = dx * dx + dy * dy;
      if (d2 >= R * R || d2 === 0) continue;
      const d = Math.sqrt(d2), nx = dx / d, ny = dy / d, vn = b.vx * nx + b.vy * ny;
      b.x += nx * (R - d); b.y += ny * (R - d);
      if (vn >= 0) continue;
      const back = CUSHION[0] + (CUSHION[1] - CUSHION[0]) * Math.min(1, -vn / HARD), j = -(1 + back) * vn;
      // along the cushion, (tx, ty) = (-ny, nx): the rim rubs, which turns side spin into a new direction
      const vt = -b.vx * ny + b.vy * nx, rub = Math.max(-RUB * j, Math.min(RUB * j, -(vt - b.q) / 3.5));
      const st = -b.sx * ny + b.sy * nx, out = -back * vn;
      b.vx = out * nx - (vt + rub) * ny; b.vy = out * ny + (vt + rub) * nx;
      b.q -= 2.5 * rub;
      b.sx = 0.45 * out * nx - st * ny; b.sy = 0.45 * out * ny + st * nx; // the cushion takes most of the roll that ran into it
      if (ev) ev.push([RAIL, -vn, b.id, -1]);
    }
  }

  /** Two balls that overlap: back to where they touched, the knock along the line of centres, and on again. */
  function collide(a, b, dt, ev) {
    let dx = b.x - a.x, dy = b.y - a.y;
    const min = 2 * R;
    if (dx >= min || dx <= -min || dy >= min || dy <= -min) return false;
    let d2 = dx * dx + dy * dy;
    if (d2 >= min * min || d2 === 0) return false;
    const rx = b.vx - a.vx, ry = b.vy - a.vy, along = dx * rx + dy * ry, rr = rx * rx + ry * ry;
    let t = 0;
    if (along < 0 && rr > 0) {
      t = Math.min(dt, (along + Math.sqrt(Math.max(0, along * along - rr * (d2 - min * min)))) / rr);
      if (!(t > 0)) t = 0;
      a.x -= a.vx * t; a.y -= a.vy * t; b.x -= b.vx * t; b.y -= b.vy * t;
      dx = b.x - a.x; dy = b.y - a.y; d2 = dx * dx + dy * dy;
    }
    const d = Math.sqrt(d2) || min, nx = dx / d, ny = dy / d, vn = rx * nx + ry * ny;
    if (vn < 0) {
      const j = -(1 + HIT_BACK) * vn / 2;
      a.vx -= j * nx; a.vy -= j * ny; b.vx += j * nx; b.vy += j * ny;
      if (ev) ev.push([HIT, -vn, a.id, b.id]);
    }
    if (d < min) { const p = (min - d) / 2; a.x -= nx * p; a.y -= ny * p; b.x += nx * p; b.y += ny * p; }
    if (t > 0) { a.x += a.vx * t; a.y += a.vy * t; b.x += b.vx * t; b.y += b.vy * t; }
    return true;
  }

  function substep(balls, dt, ev, fallen) {
    for (const b of balls) if (moving(b)) { drag(b, dt); b.x += b.vx * dt; b.y += b.vy * dt; }
    for (let pass = 0; pass < PASSES; pass++) {
      let any = false;
      for (let i = 0; i < balls.length; i++) {
        const still = !moving(balls[i]);
        for (let j = i + 1; j < balls.length; j++) {
          if (still && !moving(balls[j])) continue;
          if (collide(balls[i], balls[j], pass === 0 ? dt : 0, ev)) any = true;
        }
      }
      if (!any) break;
    }
    for (let i = 0; i < balls.length; i++) {
      const b = balls[i];
      if (b.x >= R && b.x <= 1 - R && b.y >= R && b.y <= LONG - R) continue;
      let hole = POCKETS.findIndex(([x, y, r]) => (b.x - x) * (b.x - x) + (b.y - y) * (b.y - y) < r * r);
      if (hole < 0 && (b.x < -0.045 || b.x > 1.045 || b.y < -0.045 || b.y > LONG + 0.045)) { // past the jaws: the nearest pocket has it
        let best = 9; POCKETS.forEach(([x, y], k) => { const d = (b.x - x) * (b.x - x) + (b.y - y) * (b.y - y); if (d < best) { best = d; hole = k; } });
      }
      if (hole >= 0) { ev.push([FALL, len(b.vx, b.vy), b.id, hole]); fallen.push({ ...b, pocket: hole }); balls.splice(i--, 1); } else cushions(b, ev);
    }
  }

  /**
   * A shot that is stepped along: the server runs it to its end (simulate), a browser a few steps for every picture it draws.
   * `input` is copied, not changed. `fallen` holds the balls that dropped, each with its pocket and the time `t` it did.
   */
  function create(input) {
    const sim = {
      t: 0, k: 0, done: false, events: [], fallen: [],
      balls: input.map((b) => ({ id: b.id, x: b.x, y: b.y, vx: b.vx || 0, vy: b.vy || 0, sx: b.sx || 0, sy: b.sy || 0, q: b.q || 0 })),
      step() {
        if (sim.done) return;
        let top = 0;
        for (const b of sim.balls) { const v = b.vx * b.vx + b.vy * b.vy; if (v > top) top = v; }
        const n = Math.max(1, Math.ceil(Math.sqrt(top) * DT / MAX_STEP)), ev = [], down = [];
        for (let i = 0; i < n; i++) substep(sim.balls, DT / n, ev, down);
        sim.k++; sim.t = sim.k * DT;
        for (const [kind, speed, a, b] of ev) sim.events.push({ t: sim.t, kind, speed, a, b });
        for (const b of down) sim.fallen.push({ ...b, t: sim.t });
        if (!sim.balls.some(moving) || sim.t >= MAX_TIME) sim.done = true;
      },
    };
    return sim;
  }

  /** Runs a shot until every ball stops. Returns { balls: [{ id, x, y }], fallen: [{ id, pocket }], first: the ball the white met first (or null), rail: did any ball reach a cushion after that, t }. */
  function simulate(input) {
    const sim = create(input);
    while (!sim.done) sim.step();
    const met = sim.events.findIndex((e) => e.kind === HIT && (e.a === 0 || e.b === 0)), hit = sim.events[met];
    return {
      balls: sim.balls.map(({ id, x, y }) => ({ id, x, y })), fallen: sim.fallen.map(({ id, pocket }) => ({ id, pocket })),
      first: hit ? (hit.a === 0 ? hit.b : hit.a) : null, rail: !!hit && sim.events.some((e, i) => i > met && e.kind === RAIL), t: sim.t,
    };
  }

  /**
   * What an aim would do first, for the line on the table: { path: the way of the white to where it touches a ball (or two cushions on),
   * ball: the ball it meets or null, from: where that ball lies, go: how it leaves, on: how the white goes on, pocket: the white falls }.
   */
  function sight(input) {
    const sim = create(input), me = sim.balls.find((b) => b.id === 0), path = [[me.x, me.y]];
    let rails = 0;
    while (!sim.done) {
      const n = sim.events.length;
      sim.step();
      if (sim.fallen.length) return { path: [...path, [me.x, me.y]], ball: null, pocket: true };
      for (const e of sim.events.slice(n)) {
        if (e.kind === HIT) {
          const other = sim.balls.find((b) => b.id === (e.a === 0 ? e.b : e.a)), rest = input.find((b) => b.id === other.id);
          // the white where it touches: a ball's width behind the other, on the line that one leaves along
          const v = len(other.vx, other.vy) || 1, at = [rest.x - (other.vx / v) * 2 * R, rest.y - (other.vy / v) * 2 * R];
          return { path: [...path, at], ball: other.id, from: [rest.x, rest.y], go: [other.vx, other.vy], on: [me.vx, me.vy], pocket: false };
        }
        if (e.kind === RAIL) { path.push([me.x, me.y]); if (++rails > 1) return { path, ball: null, pocket: false }; }
      }
    }
    return { path: [...path, [me.x, me.y]], ball: null, pocket: false };
  }

  return { VERSION, R, LONG, MAX_SPEED, DT, MAX_TIME, POCKETS, RAILS, C, M, HIT, RAIL, FALL, turn, speedOf, strike, create, simulate, sight };
}));
