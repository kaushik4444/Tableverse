/* The dartboard, for the server and the browser (games/darts/engine.js requires it, public/game-loader.js loads it first): the order of the
 * numbers, how wide each ring is, and what a dart at a point is worth. The board's edge (outside the doubles) is 1 from the middle; x goes
 * right and y goes down. The rings are wider than on a tournament board: this one is played with a thumb. */
(function (root, make) { const api = make(); if (typeof module === 'object' && module.exports) module.exports = api; else root.DartBoard = api; }(typeof self !== 'undefined' ? self : this, () => {
  'use strict';
  const ORDER = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5];
  const R = { bull: 0.065, ring: 0.15, t1: 0.55, t2: 0.65, d1: 0.9, d2: 1 };
  const STEP = Math.PI / 10;

  /** What a dart at (x, y) hits: { n, m, points }. n is 0 outside the doubles; m 1, 2 or 3. The bull is 25 with m 2. */
  function hit(x, y) {
    const r = Math.sqrt(x * x + y * y);
    if (r > R.d2) return { n: 0, m: 0, points: 0 };
    if (r <= R.bull) return { n: 25, m: 2, points: 50 };
    if (r <= R.ring) return { n: 25, m: 1, points: 25 };
    const a = Math.atan2(x, -y) + STEP / 2, i = Math.floor((a < 0 ? a + 2 * Math.PI : a) / STEP) % 20;
    const m = r >= R.d1 ? 2 : r >= R.t1 && r <= R.t2 ? 3 : 1;
    return { n: ORDER[i], m, points: ORDER[i] * m };
  }
  /** The middle of a field: where to aim for it. A single is aimed at in its wide outer part. */
  function centre(n, m) {
    if (n === 25) return m === 2 ? { x: 0, y: 0 } : { x: 0, y: (R.bull + R.ring) / 2 };
    const a = ORDER.indexOf(n) * STEP, r = m === 3 ? (R.t1 + R.t2) / 2 : m === 2 ? (R.d1 + R.d2) / 2 : (R.t2 + R.d1) / 2;
    return { x: Math.sin(a) * r, y: -Math.cos(a) * r };
  }
  const label = (h) => (!h.n ? 'Miss' : h.n === 25 ? (h.m === 2 ? 'Bull' : '25') : `${h.m === 3 ? 'Treble ' : h.m === 2 ? 'Double ' : ''}${h.n}`);
  const FIELDS = [...ORDER.flatMap((n) => [1, 2, 3].map((m) => ({ n, m, points: n * m }))), { n: 25, m: 1, points: 25 }, { n: 25, m: 2, points: 50 }];
  return { ORDER, R, STEP, FIELDS, hit, centre, label };
}));
