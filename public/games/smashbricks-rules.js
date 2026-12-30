/* Smash Bricks: how a board moves, one tick at a time. The server and the browser run the same steps (games/smashbricks/engine.js requires this
 * file, public/game-loader.js loads it first): the page plays your board at once from your own hand, sends where your bar went on every
 * tick, and the server makes the same steps from the same list, so both come to the same ball on the same brick.
 *
 * Pure and deterministic: no clock, and only + - * / and Math.sqrt on simulated values, which are exact in every JavaScript engine. Do not
 * add Math.sin, Math.pow or Math.random; chance comes from the board's own `seed`. Raise VERSION whenever a board could go differently.
 *
 * The board is 100 wide and 130 high. A brick is a number: 0 none, else its colour (1 to 6) plus 10 for each hit it can still take before
 * the last one. Colour 7 is the grey stone other players send you. */
(function (root, make) { const api = make(); if (typeof module === 'object' && module.exports) module.exports = api; else root.SmashRules = api; }(typeof self !== 'undefined' ? self : this, () => {
  'use strict';
  const VERSION = 1, TICK_MS = 1000 / 60;
  const W = 100, H = 130, COLS = 10, ROWS = 14, TOP = 10, BW = W / COLS, BH = 5;
  const BALL = 1.7, BAR_Y = 121, BAR_H = 3.2, BAR = 21, WIDE = 32, BAR_SPEED = 5;
  const SPEED = 0.92, FASTER = 0.012, WALL_FASTER = 0.09, TOP_SPEED = 2.1; // units a tick: at the start, for each return, for each wall, and at most
  const WAIT = 80;                      // ticks a ball lies on the bar before it goes by itself
  const LASTS = 600, DROP_SPEED = 0.42; // ticks a wide bar, a slow or a smashing ball lasts; how fast a gift falls
  const MAX_BALLS = 5;
  const GIFTS = ['wide', 'three', 'slow', 'smash', 'life'];
  const LAUNCH = 2000;                  // added to a bar place: let the ball go

  // The walls, in order, then again from the start with harder bricks. A letter is a colour (a to f), a capital takes two hits.
  const WALLS = [
    ['aaaaaaaaaa', 'bbbbbbbbbb', 'cccccccccc', 'dddddddddd'],
    ['a.a.a.a.a.', '.b.b.b.b.b', 'c.c.c.c.c.', '.d.d.d.d.d', 'e.e.e.e.e.', '.f.f.f.f.f'],
    ['....aa....', '...bbbb...', '..cccccc..', '.dddddddd.', 'EEEEEEEEEE'],
    ['..aa..aa..', '.aaaaaaaa.', '.aaAAAAaa.', '.aaAAAAaa.', '..aaaaaa..', '...aaaa...', '....aa....'],
    ['bb.bb.bb.b', 'BB.BB.BB.B', 'bb.bb.bb.b', '..........', 'cccccccccc', 'c.cc..cc.c', 'cccccccccc'],
    ['.dddddddd.', 'dd.dddd.dd', 'dddddddddd', 'd.dddddd.d', 'dd......dd', '.dddddddd.'],
    ['a.........', 'ab........', 'abc.......', 'abcd......', 'abcde.....', 'abcdef....', 'abcdefa...', 'ABCDEFAB..'],
    ['FFFFFFFFFF', 'f........f', 'f.eeeeee.f', 'f.e.DD.e.f', 'f.eeeeee.f', 'f........f', 'ffff..ffff'],
  ];
  function wall(n) {
    const rows = WALLS[n % WALLS.length], harder = Math.min(2, Math.floor(n / WALLS.length)) * 10, out = Array(COLS * ROWS).fill(0);
    rows.forEach((row, r) => { for (let c = 0; c < COLS; c++) { const ch = row[c]; if (ch !== '.') out[r * COLS + c] = 'abcdef'.indexOf(ch.toLowerCase()) + 1 + (ch < 'a' ? 10 : 0) + harder; } });
    return out;
  }

  const rand = (S) => { S.seed = (Math.imul(S.seed, 1103515245) + 12345) & 0x7fffffff; return S.seed / 0x80000000; };
  const speedOf = (S) => Math.min(TOP_SPEED, SPEED + WALL_FASTER * S.wall + FASTER * S.returns) * (S.slow > 0 ? 0.68 : 1);
  const barOf = (S) => (S.wide > 0 ? WIDE : BAR);

  /** A new board. `lives` null: a lost ball costs time only. */
  function create(seed, lives) {
    return { t: 0, bricks: wall(0), x: W / 2, balls: [], wait: WAIT, gifts: [], lives, wall: 0, returns: 0, combo: 0, best: 0, smashed: 0, points: 0, wide: 0, slow: 0, smash: 0, seed: seed & 0x7fffffff, sent: 0, stones: 0, out: false };
  }
  const left = (S) => { let n = 0; for (const b of S.bricks) if (b) n++; return n; };

  /** A row of stones comes in at the top; what is there moves down. Bricks pushed below the last row are gone. */
  function stones(S, n = 1) {
    for (let k = 0; k < n; k++) { const gap = Math.floor(rand(S) * COLS), row = Array.from({ length: COLS }, (_, c) => (c === gap ? 0 : 7)); S.bricks = [...row, ...S.bricks.slice(0, COLS * (ROWS - 1))]; S.stones += 1; }
  }

  function smashAt(S, i, events) {
    const b = S.bricks[i], hard = b > 10 && !(S.smash > 0);
    S.bricks[i] = hard ? b - 10 : 0;
    if (hard) { events.push({ k: 'crack', i }); return; }
    S.combo += 1; S.best = Math.max(S.best, S.combo); S.smashed += 1; S.points += 10 + Math.min(20, S.combo - 1) * 2;
    events.push({ k: 'brick', i, b: b % 10, combo: S.combo });
    if (S.combo % 12 === 0) S.sent += 1; // twelve with one return sends a row of stones to the others
    if (b % 10 !== 7 && S.gifts.length < 3) {
      const r = rand(S);
      if (r < 0.13) { const q = rand(S), kind = q < 0.32 ? 'wide' : q < 0.62 ? 'three' : q < 0.8 ? 'slow' : q < 0.95 || S.lives === null ? 'smash' : 'life'; S.gifts.push({ x: (i % COLS + 0.5) * BW, y: TOP + (Math.floor(i / COLS) + 0.5) * BH, k: kind }); }
    }
  }

  /** The bricks a ball touches at (x, y): the first one, or -1. */
  function touched(S, x, y) {
    const r0 = Math.max(0, Math.floor((y - BALL - TOP) / BH)), r1 = Math.min(ROWS - 1, Math.floor((y + BALL - TOP) / BH)), c0 = Math.max(0, Math.floor((x - BALL) / BW)), c1 = Math.min(COLS - 1, Math.floor((x + BALL) / BW));
    let best = -1, near = 1e9;
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) if (S.bricks[r * COLS + c]) {
      const dx = x - Math.max(c * BW, Math.min(x, (c + 1) * BW)), dy = y - Math.max(TOP + r * BH, Math.min(y, TOP + (r + 1) * BH)), d = dx * dx + dy * dy;
      if (d < BALL * BALL && d < near) { near = d; best = r * COLS + c; }
    }
    return best;
  }

  function release(S) { const v = speedOf(S), side = rand(S) < 0.5 ? -0.42 : 0.42; S.balls = [{ x: S.x, y: BAR_Y - BALL, vx: side * v, vy: -Math.sqrt(1 - side * side) * v }]; S.wait = 0; }
  function catchGift(S, k, events) {
    events.push({ k: 'gift', gift: k }); S.points += 25;
    if (k === 'wide') S.wide = LASTS; else if (k === 'slow') S.slow = LASTS; else if (k === 'smash') S.smash = LASTS / 2; else if (k === 'life') { if (S.lives !== null) S.lives = Math.min(5, S.lives + 1); }
    else for (const b of S.balls.slice()) for (const turn of [-1, 1]) if (S.balls.length < MAX_BALLS) { // two more, a little to either side
      const v = Math.sqrt(b.vx * b.vx + b.vy * b.vy), nx = b.vx * 0.9 + turn * 0.4 * v, s = nx / v > 0.9 ? 0.9 * v : nx / v < -0.9 ? -0.9 * v : nx;
      S.balls.push({ x: b.x, y: b.y, vx: s, vy: (b.vy < 0 ? -1 : 1) * Math.sqrt(v * v - s * s) });
    }
  }

  /** One tick: the bar goes towards `input` (a place 0 to 1000 across the board, plus LAUNCH to let the ball go). What happened is added to `events`. */
  function step(S, input, events) {
    if (S.out) { S.t += 1; return; }
    S.t += 1;
    const half = barOf(S) / 2, go = input >= LAUNCH, want = Math.max(half, Math.min(W - half, (go ? input - LAUNCH : input) / 1000 * W)), far = want - S.x;
    S.x += far > BAR_SPEED ? BAR_SPEED : far < -BAR_SPEED ? -BAR_SPEED : far;
    for (const k of ['wide', 'slow', 'smash']) if (S[k] > 0) S[k] -= 1;
    if (S.wait > 0) { S.wait -= 1; if (go || S.wait === 0) { release(S); events.push({ k: 'go' }); } return; }

    const speed = speedOf(S);
    for (const b of S.balls) {
      const now = Math.sqrt(b.vx * b.vx + b.vy * b.vy), f = speed / now; b.vx *= f; b.vy *= f;
      const n = Math.ceil(speed / 0.8);
      for (let k = 0; k < n; k++) {
        b.x += b.vx / n;
        if (b.x < BALL) { b.x = BALL; b.vx = Math.abs(b.vx); events.push({ k: 'side' }); } else if (b.x > W - BALL) { b.x = W - BALL; b.vx = -Math.abs(b.vx); events.push({ k: 'side' }); }
        let i = touched(S, b.x, b.y);
        if (i >= 0) { const through = S.smash > 0; smashAt(S, i, events); if (!through) { b.x -= b.vx / n; b.vx = -b.vx; } }
        b.y += b.vy / n;
        if (b.y < BALL) { b.y = BALL; b.vy = Math.abs(b.vy); events.push({ k: 'side' }); }
        i = touched(S, b.x, b.y);
        if (i >= 0) { const through = S.smash > 0; smashAt(S, i, events); if (!through) { b.y -= b.vy / n; b.vy = -b.vy; } }
        if (b.vy > 0 && b.y + BALL >= BAR_Y && b.y < BAR_Y + BAR_H && Math.abs(b.x - S.x) <= barOf(S) / 2 + BALL * 0.8) { // off the bar: where it lands decides where it goes
          const at = Math.max(-1, Math.min(1, (b.x - S.x) / (barOf(S) / 2))), v = Math.sqrt(b.vx * b.vx + b.vy * b.vy);
          b.vx = at * 0.86 * v; b.vy = -Math.sqrt(v * v - b.vx * b.vx); b.y = BAR_Y - BALL; S.combo = 0; S.returns += 1; events.push({ k: 'bar', at });
        }
      }
      if (b.vy < 0.2 * speed && b.vy > -0.2 * speed) { b.vy = b.vy < 0 ? -0.2 * speed : 0.2 * speed; } // never flat between the sides for ever
    }
    if (S.balls.some((b) => b.y > H + BALL)) S.balls = S.balls.filter((b) => b.y <= H + BALL);
    for (const o of S.gifts) o.y += DROP_SPEED;
    const taken = S.gifts.filter((o) => o.y >= BAR_Y - 2 && o.y <= BAR_Y + BAR_H + 2 && Math.abs(o.x - S.x) <= barOf(S) / 2 + 3);
    if (taken.length || S.gifts.some((o) => o.y > H + 4)) S.gifts = S.gifts.filter((o) => !taken.includes(o) && o.y <= H + 4);
    for (const o of taken) catchGift(S, o.k, events);

    if (!left(S)) { // the wall is down
      S.wall += 1; S.points += 100; S.sent += 1; S.returns = 0; S.combo = 0; S.gifts = []; S.balls = []; S.bricks = wall(S.wall); S.wait = WAIT; S.wide = S.slow = S.smash = 0;
      events.push({ k: 'wall', n: S.wall });
    } else if (!S.balls.length) {
      S.combo = 0; S.returns = Math.max(0, S.returns - 10); S.gifts = []; S.wide = S.slow = S.smash = 0;
      if (S.lives !== null) S.lives -= 1;
      if (S.lives === 0) { S.out = true; events.push({ k: 'out' }); } else { S.wait = WAIT + (S.lives === null ? 60 : 0); events.push({ k: 'lost' }); }
    }
  }

  /** Where the lowest ball that is coming down will reach the bar, going straight and off the sides: for the bots. */
  function comingTo(S) {
    let best = null;
    for (const b of S.balls) if (b.vy > 0 && (!best || (BAR_Y - b.y) / b.vy < (BAR_Y - best.y) / best.vy)) best = b;
    if (!best) return null;
    let x = best.x + best.vx * (BAR_Y - best.y) / best.vy; const a = W - 2 * BALL;
    x = (((x - BALL) % (2 * a)) + 2 * a) % (2 * a); return BALL + (x > a ? 2 * a - x : x);
  }
  const copy = (S) => ({ ...S, bricks: S.bricks.slice(), balls: S.balls.map((b) => ({ ...b })), gifts: S.gifts.map((o) => ({ ...o })) });

  return { VERSION, TICK_MS, W, H, COLS, ROWS, TOP, BW, BH, BALL, BAR_Y, BAR_H, BAR, WIDE, LASTS, GIFTS, LAUNCH, WALLS, WAIT, wall, create, step, stones, left, barOf, comingTo, copy };
}));
