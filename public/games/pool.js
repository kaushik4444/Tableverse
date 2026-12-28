/* Pool (games/pool): the table on a canvas, aiming, the cue beside the table, the spin and the playing of each shot. Styles in pool.css.
 *
 * The server decides every shot. It sends the table before the shot and the white's start (shot.start), and every phone runs that shot
 * through the same physics (pool-physics.js), so the balls fall here exactly as they fell there. Your own shot starts as you let go
 * (guess): the server's answer finds it already moving. When a shot is over the table always shows the server's balls. With another
 * version of the physics, or with reduced motion, only the result is shown.
 *
 * Aiming: tap the table to aim there, slide to turn the line finely, then pull the cue beside the table and let go. A pull that starts
 * on the white itself does both at once. The ball in the corner sets the spin. While a player lines up, the others see it (tell, onAim).
 *
 * The table is 1 wide and 2 long. On a tall screen it stands up, on a wide one it lies down (place, toScreen, fromScreen). */
(() => {
  'use strict';
  const { esc } = window.CardTable;
  const P = window.PoolPhysics, R = P.R, PI = Math.PI, TAU = 2 * PI;
  const HEAD = 0.5, FRAME = 0.115, TAP_PX = 7;
  const BALLS = ['#fdfaf2', '#f6b100', '#1d4ed8', '#e23a1e', '#6b3fb5', '#f07a1a', '#0f8a5a', '#8c2f39', '#1b1d2e'];
  const POCKET_NAMES = [['bottom left', 'bottom right', 'middle left', 'middle right', 'top left', 'top right'], ['top left', 'bottom left', 'top middle', 'bottom middle', 'top right', 'bottom right']];
  const ui = { ctx: null, v: null, root: null, canvas: null, seq: null, anim: null, table: null, drag: null, sentSeq: null, call: null, peer: null, resignArmed: false, geo: null,
    turnKey: null, aim: { angle: 0, power: 0, side: 0, top: 0, x: 0.5, y: 0.44, pocket: null }, turns: new Map(), pics: new Map(), righting: 0 };

  const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
  const wrap = (a) => (a > PI ? a - TAU : a < -PI ? a + TAU : a);
  const reduced = () => !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const kindOf = (id) => (id === 8 ? 'eight' : id < 8 ? 'plain' : 'striped');
  const KIND = { plain: 'Plain', striped: 'Striped' };
  const colourOf = (id) => BALLS[id > 8 ? id - 8 : id];
  const white = (v) => v.balls.find((b) => b.id === 0);

  // ---- where things are on the screen ----

  function place() {
    const cv = ui.canvas, w = cv.clientWidth, h = cv.clientHeight, flat = w > h, long = P.LONG + 2 * FRAME, wide = 1 + 2 * FRAME;
    const k = flat ? Math.min(w / long, h / wide) : Math.min(w / wide, h / long);
    ui.geo = { w, h, flat, k, ox: (w - (flat ? P.LONG : 1) * k) / 2, oy: (h - (flat ? 1 : P.LONG) * k) / 2 };
    return ui.geo;
  }
  const toScreen = (x, y) => { const g = ui.geo; return g.flat ? [g.ox + y * g.k, g.oy + x * g.k] : [g.ox + x * g.k, g.oy + (P.LONG - y) * g.k]; };
  const fromScreen = (X, Y) => { const g = ui.geo; return g.flat ? [(Y - g.oy) / g.k, (X - g.ox) / g.k] : [(X - g.ox) / g.k, P.LONG - (Y - g.oy) / g.k]; };
  const pocketName = (k) => POCKET_NAMES[ui.geo && ui.geo.flat ? 1 : 0][k];

  // ---- the balls: little spheres, turned as they roll ----

  /** The way a ball lies when its number is up, as rows: right, up and towards the viewer. */
  const upright = () => (ui.geo && ui.geo.flat ? [0, -1, 0, 1, 0, 0, 0, 0, 1] : [1, 0, 0, 0, 1, 0, 0, 0, 1]);
  const mul = (a, b) => { const o = new Array(9); for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) o[i * 3 + j] = a[i * 3] * b[j] + a[i * 3 + 1] * b[3 + j] + a[i * 3 + 2] * b[6 + j]; return o; };
  /** The turn by `a` about the unit axis (x, y, z). */
  function about(x, y, z, a) {
    const c = Math.cos(a), s = Math.sin(a), t = 1 - c;
    return [t * x * x + c, t * x * y - s * z, t * x * z + s * y, t * x * y + s * z, t * y * y + c, t * y * z - s * x, t * x * z - s * y, t * y * z + s * x, t * z * z + c];
  }
  const turnOf = (id) => { if (!ui.turns.has(id)) ui.turns.set(id, upright()); return ui.turns.get(id); };
  function roll(b, dt) {
    const wx = -b.sy / R, wy = b.sx / R, wz = -b.q / R, w = Math.hypot(wx, wy, wz);
    if (w * dt > 1e-4) ui.turns.set(b.id, mul(about(wx / w, wy / w, wz / w, w * dt), turnOf(b.id)));
  }
  /** Turns a ball that has stopped so that its number comes up again: `share` of the way. */
  function righten(id, share) {
    const m = turnOf(id), d = upright();
    const inv = [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]], q = mul(d, inv), a = Math.acos(clamp((q[0] + q[4] + q[8] - 1) / 2, -1, 1));
    if (a < 0.02 || share >= 1 || a > PI - 0.02) { ui.turns.set(id, d); return; }
    const s = 2 * Math.sin(a);
    ui.turns.set(id, mul(about((q[7] - q[5]) / s, (q[2] - q[6]) / s, (q[3] - q[1]) / s, a * share), m));
  }

  const digits = new Map();
  /** The number as a small grid of ink (0 to 1), read by the sphere below. */
  function digit(id) {
    if (digits.has(id)) return digits.get(id);
    const n = 40, c = document.createElement('canvas'); c.width = c.height = n;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.font = `700 ${id > 9 ? 25 : 31}px ${getComputedStyle(document.body).fontFamily}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String(id), n / 2, n / 2 + 2);
    const d = g.getImageData(0, 0, n, n).data, out = new Float32Array(n * n);
    for (let i = 0; i < n * n; i++) out[i] = d[i * 4 + 3] / 255;
    const made = { n, ink: out }; digits.set(id, made); return made;
  }
  const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const CREAM = rgb('#fdf8ec'), INK = rgb('#16182b'), DOT = rgb('#d8351a'), TINT = BALLS.map(rgb);

  /** One ball's picture at `d` device pixels across, as it lies now. Made again only when it has turned. */
  function picture(id, d) {
    const m = turnOf(id), flat = ui.geo.flat, key = `${d}|${flat}|${m.map((n) => n.toFixed(2)).join()}`, was = ui.pics.get(id);
    if (was && was.key === key) return was.c;
    const c = was ? was.c : document.createElement('canvas'), n = d + 2, r = d / 2;
    if (c.width !== n) c.width = c.height = n;
    const g = c.getContext('2d'), img = g.createImageData(n, n), px = img.data, num = id ? digit(id) : null, tint = TINT[id > 8 ? id - 8 : id];
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const X = (i + 0.5 - n / 2) / r, Y = (n / 2 - j - 0.5) / r, q = X * X + Y * Y, rim = Math.sqrt(q);
      const a = clamp((1 - rim) * r + 0.5, 0, 1);
      if (!a) continue;
      const Z = Math.sqrt(Math.max(0, 1 - q)), tx = flat ? -Y : X, ty = flat ? X : Y; // this point of the ball, in the table's own directions
      const bx = m[0] * tx + m[3] * ty + m[6] * Z, by = m[1] * tx + m[4] * ty + m[7] * Z, bz = m[2] * tx + m[5] * ty + m[8] * Z;
      let col;
      if (!id) col = Math.max(Math.abs(bx), Math.abs(by), Math.abs(bz)) > 0.975 ? DOT : CREAM;
      else {
        col = id < 9 || Math.abs(by) < 0.56 ? tint : CREAM;
        const s = Math.hypot(bx, by);
        if (Math.abs(bz) > 0.5 && s < 0.54) {
          const u = Math.floor((bx * Math.sign(bz) / 1.08 + 0.5) * num.n), w = Math.floor((0.5 - by / 1.08) * num.n), ink = num.ink[w * num.n + u] || 0;
          col = [0, 1, 2].map((k) => CREAM[k] + (INK[k] - CREAM[k]) * ink);
        }
      }
      const light = 0.72 + 0.36 * Math.max(0, -0.42 * X + 0.55 * Y + 0.72 * Z), sx = X + 0.36, sy = Y - 0.42, shine = Math.max(0, 1 - (sx * sx + sy * sy) * 16) * 0.85, o = (j * n + i) * 4;
      for (let k = 0; k < 3; k++) { const l = col[k] * light; px[o + k] = l + (255 - l) * shine; }
      px[o + 3] = 255 * a;
    }
    g.putImageData(img, 0, 0);
    ui.pics.set(id, { key, c }); return c;
  }

  // ---- the table ----

  function rounded(g, x, y, w, h, r) { g.beginPath(); g.roundRect(x, y, w, h, r); }

  /** The table without anything on it, drawn once for each size. */
  function tablePicture(dpr) {
    const { w, h, k, flat } = ui.geo, key = `${w}|${h}|${dpr}|${getComputedStyle(ui.canvas).getPropertyValue('--beech')}`;
    if (ui.table && ui.table.key === key) return ui.table.c;
    const c = document.createElement('canvas'), g = c.getContext('2d'), css = getComputedStyle(ui.canvas), wood = css.getPropertyValue('--beech').trim() || '#edc38f', edge = css.getPropertyValue('--beech-edge').trim() || '#9a6a38';
    c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); g.scale(dpr, dpr);
    const box = (m) => { const [a, b] = toScreen(-m, -m), [p, q] = toScreen(1 + m, P.LONG + m); return [Math.min(a, p), Math.min(b, q), Math.abs(p - a), Math.abs(q - b)]; };
    let [x, y, bw, bh] = box(FRAME - 0.004);
    g.fillStyle = edge; rounded(g, x, y + 0.012 * k, bw, bh - 0.006 * k, 0.1 * k); g.fill();
    g.fillStyle = wood; rounded(g, x, y, bw, bh - 0.012 * k, 0.1 * k); g.fill();
    g.save(); g.clip(); g.strokeStyle = edge; g.lineWidth = Math.max(0.6, 0.004 * k); g.globalAlpha = 0.28; // a little grain, along the rails
    for (let i = 0; i < 26; i++) { const t = ((i * 37) % 26) / 26; g.beginPath(); if (flat) { const Y = y + t * bh; g.moveTo(x, Y); g.bezierCurveTo(x + bw * 0.3, Y + 3, x + bw * 0.6, Y - 3, x + bw, Y + 1); } else { const X = x + t * bw; g.moveTo(X, y); g.bezierCurveTo(X + 3, y + bh * 0.3, X - 3, y + bh * 0.6, X + 1, y + bh); } g.stroke(); }
    g.restore();
    [x, y, bw, bh] = box(0.05); g.fillStyle = '#0a5c3c'; rounded(g, x, y, bw, bh, 0.03 * k); g.fill();
    [x, y, bw, bh] = box(0); g.fillStyle = '#128a5c'; g.fillRect(x, y, bw, bh);
    // the cushions, each a piece of cloth that turns away at the pockets
    const poly = (pts) => { g.beginPath(); pts.forEach(([a, b], i) => { const [X, Y] = toScreen(a, b); if (i) g.lineTo(X, Y); else g.moveTo(X, Y); }); g.closePath(); g.fill(); };
    const C = P.C, M = P.M, t = 0.05, j = 0.042, L = P.LONG;
    g.fillStyle = '#0d734c';
    for (const [Y, o] of [[0, -1], [L, 1]]) poly([[C, Y], [1 - C, Y], [1 - C + j, Y + o * t], [C - j, Y + o * t]]);
    for (const [X, o] of [[0, -1], [1, 1]]) { poly([[X, C], [X, 1 - M], [X + o * t, 1 - M + 0.012], [X + o * t, C - j]]); poly([[X, L - C], [X, 1 + M], [X + o * t, 1 + M - 0.012], [X + o * t, L - C + j]]); }
    g.strokeStyle = 'rgba(255,255,255,.2)'; g.lineWidth = Math.max(1, 0.006 * k); g.beginPath(); // the line for the break, and the spot of the 8
    g.moveTo(...toScreen(0, HEAD)); g.lineTo(...toScreen(1, HEAD)); g.stroke();
    g.fillStyle = 'rgba(255,255,255,.3)'; g.beginPath(); g.arc(...toScreen(0.5, 1.5), 0.009 * k, 0, TAU); g.fill();
    for (const [px, py, pr] of P.POCKETS) {
      const [X, Y] = toScreen(px, py), r = (pr + 0.002) * k;
      g.fillStyle = '#6e3f1a'; g.beginPath(); g.arc(X, Y, r + 0.014 * k, 0, TAU); g.fill();
      const gr = g.createRadialGradient(X, Y - r * 0.2, r * 0.1, X, Y, r); gr.addColorStop(0, '#05060d'); gr.addColorStop(1, '#1d1a22');
      g.fillStyle = gr; g.beginPath(); g.arc(X, Y, r, 0, TAU); g.fill();
    }
    g.fillStyle = '#fff6e2'; // the marks on the rails
    const mark = (a, b) => { const [X, Y] = toScreen(a, b), s = 0.012 * k; g.beginPath(); g.moveTo(X, Y - s); g.lineTo(X + s, Y); g.lineTo(X, Y + s); g.lineTo(X - s, Y); g.closePath(); g.fill(); };
    for (const a of [0.25, 0.5, 0.75]) { mark(a, -0.082); mark(a, L + 0.078); for (const s of [0, 1]) { mark(-0.082 + s * 1.164, a); mark(-0.082 + s * 1.164, 1 + a); } }
    ui.table = { key, c }; return c;
  }

  // ---- the aim ----

  const canAim = () => { const v = ui.v; return !!(v && v.phase === 'playing' && v.myTurn && !ui.anim && ui.sentSeq !== v.seq); };
  /** The aim of whoever is to play, on somebody else's screen: only for the shot they are about to take. */
  const peerAim = (v) => (ui.peer && !v.myTurn && v.phase === 'playing' && ui.peer.seq === v.seq && v.players[v.turn].id === ui.peer.id ? ui.peer : null);
  function aimNow(v) {
    if (v.phase !== 'playing' || ui.anim) return null;
    if (v.myTurn) return ui.aim;
    const p = peerAim(v), w = white(v);
    return p && { angle: p.angle * PI, power: p.power, side: p.hook, top: 0, x: v.inHand && Number.isFinite(p.y) ? (p.x + 1) / 2 : w.x, y: v.inHand && Number.isFinite(p.y) ? p.y + 1 : w.y };
  }
  const clash = (v, x, y) => v.balls.some((b) => b.id !== 0 && Math.hypot(b.x - x, b.y - y) < 2 * R + 0.0005);
  const strikeOf = (a, power) => P.strike(a.x, a.y, { angle: a.angle, power, side: a.side, top: a.top });
  const others = (v) => v.balls.filter((b) => b.id !== 0);
  const sightOf = (v, a) => P.sight([strikeOf(a, Math.max(0.35, a.power)), ...others(v)]);

  /** The pocket a line sends a ball towards. */
  function pocketAlong([x, y], [dx, dy]) {
    let best = 0, most = -2; const l = Math.hypot(dx, dy) || 1;
    P.POCKETS.forEach(([px, py], i) => { const d = Math.hypot(px - x, py - y) || 1, c = ((px - x) * dx + (py - y) * dy) / (l * d); if (c > most) { most = c; best = i; } });
    return best;
  }
  /** The pocket named for the 8: the one that was tapped, or the one the line points at. */
  function called(v) {
    if (!v.callEight || !v.myTurn) return null;
    if (ui.aim.pocket !== null) return ui.aim.pocket;
    const s = sightOf(v, ui.aim), eight = v.balls.find((b) => b.id === 8);
    return s.ball === 8 ? pocketAlong(s.from, s.go) : pocketAlong([eight.x, eight.y], [eight.x - ui.aim.x, eight.y - ui.aim.y]);
  }

  function sight(g, v, a) {
    const { k } = ui.geo, s = sightOf(v, a), wrong = s.ball && !v.targets.includes(s.ball) && v.broken;
    g.lineCap = 'round'; g.lineWidth = Math.max(1.5, 0.008 * k); g.strokeStyle = 'rgba(255,255,255,.85)';
    g.setLineDash([0.02 * k, 0.022 * k]); g.beginPath(); s.path.forEach(([x, y], i) => { const p = toScreen(x, y); if (i) g.lineTo(...p); else g.moveTo(...p); }); g.stroke(); g.setLineDash([]);
    const end = s.path[s.path.length - 1], [ex, ey] = toScreen(...end);
    g.fillStyle = wrong ? 'rgba(226,58,30,.55)' : 'rgba(255,255,255,.25)'; g.beginPath(); g.arc(ex, ey, R * k, 0, TAU); g.fill(); g.lineWidth = Math.max(1.2, 0.006 * k); g.stroke();
    if (wrong) { const q = R * k * 0.45; g.strokeStyle = '#fff'; g.beginPath(); g.moveTo(ex - q, ey - q); g.lineTo(ex + q, ey + q); g.moveTo(ex + q, ey - q); g.lineTo(ex - q, ey + q); g.stroke(); return; } // not yours: a cross
    if (!s.ball) return;
    const ray = ([x, y], [dx, dy], len, colour) => {
      const l = Math.hypot(dx, dy); if (l < 0.02) return;
      const [x1, y1] = toScreen(x + (dx / l) * R * 1.3, y + (dy / l) * R * 1.3), [x2, y2] = toScreen(x + (dx / l) * len, y + (dy / l) * len), t = Math.atan2(y2 - y1, x2 - x1), h = 0.026 * k;
      g.strokeStyle = g.fillStyle = colour; g.lineWidth = Math.max(2, 0.011 * k); g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke();
      g.beginPath(); g.moveTo(x2 + Math.cos(t) * h, y2 + Math.sin(t) * h); g.lineTo(x2 + Math.cos(t + 2.4) * h, y2 + Math.sin(t + 2.4) * h); g.lineTo(x2 + Math.cos(t - 2.4) * h, y2 + Math.sin(t - 2.4) * h); g.closePath(); g.fill();
    };
    const full = Math.hypot(...s.go), on = Math.hypot(...s.on), all = full + on || 1;
    ray(s.from, s.go, 0.08 + 0.24 * (full / all), '#fff'); ray(end, s.on, 0.05 + 0.13 * (on / all), 'rgba(255,255,255,.5)');
  }

  /** The cue behind the white at (x, y), drawn back by `pull` (0 to 1). */
  function stick(g, x, y, angle, pull, alpha = 1) {
    const { k } = ui.geo, dx = -Math.sin(angle), dy = -Math.cos(angle), at = (d) => toScreen(x + dx * d, y + dy * d), tip = R + 0.02 + 0.34 * pull;
    const [x1, y1] = at(tip), [x2, y2] = at(tip + 1.25), l = Math.hypot(x2 - x1, y2 - y1), ux = (x2 - x1) / l, uy = (y2 - y1) / l;
    const piece = (a, b, wa, wb, colour) => { const p = (d, s) => [x1 + ux * d * k - uy * s * k, y1 + uy * d * k + ux * s * k]; g.fillStyle = colour; g.beginPath(); g.moveTo(...p(a, wa)); g.lineTo(...p(b, wb)); g.lineTo(...p(b, -wb)); g.lineTo(...p(a, -wa)); g.closePath(); g.fill(); };
    g.save(); g.globalAlpha = 0.28 * alpha; g.translate(0.012 * k, 0.022 * k); piece(0, 1.25, 0.009, 0.019, '#0b1a12'); g.restore();
    g.save(); g.globalAlpha = alpha;
    piece(0, 0.014, 0.009, 0.0092, '#1d4ed8'); piece(0.014, 0.045, 0.0092, 0.0098, '#fff'); piece(0.045, 0.72, 0.0098, 0.0145, '#f0cf98'); piece(0.72, 0.76, 0.0145, 0.0148, '#f6b100'); piece(0.76, 1.25, 0.0148, 0.019, '#c22f17'); piece(0.95, 1.0, 0.0165, 0.017, '#fff');
    g.globalAlpha = 0.35 * alpha; piece(0.045, 1.25, 0.003, 0.006, '#fff'); g.restore();
  }

  function ballAt(g, dpr, id, x, y, scale = 1, alpha = 1, shade = true) {
    const { k } = ui.geo, [X, Y] = toScreen(x, y), d = Math.max(6, Math.round(2 * R * k * dpr)), s = ((d + 2) / dpr) * scale;
    g.save(); g.globalAlpha = alpha;
    if (shade) { g.fillStyle = 'rgba(3,40,24,.42)'; g.beginPath(); g.ellipse(X + R * k * 0.24, Y + R * k * 0.36, R * k * 1.02, R * k * 0.98, 0, 0, TAU); g.fill(); }
    g.drawImage(picture(id, d), X - s / 2, Y - s / 2, s, s); g.restore();
  }

  const FALL = 0.3; // seconds a ball takes to drop
  function draw() {
    const cv = ui.canvas, v = ui.v;
    if (!cv || !v || !cv.isConnected || !cv.clientWidth || !cv.clientHeight) return;
    const dpr = Math.min(3, window.devicePixelRatio || 1), was = ui.geo && ui.geo.flat, { w, h, k, flat } = place();
    if (was !== null && was !== undefined && was !== flat) ui.turns.clear();
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
    const g = cv.getContext('2d'); g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, cv.width, cv.height); g.drawImage(tablePicture(dpr), 0, 0); g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const a = ui.anim, aim = aimNow(v), named = aim && called(v);
    if (named !== null && named !== undefined) { const [px, py, pr] = P.POCKETS[named], [X, Y] = toScreen(px, py); g.strokeStyle = '#f6b100'; g.lineWidth = Math.max(4, 0.022 * k); g.beginPath(); g.arc(X, Y, (pr + 0.02) * k, 0, TAU); g.stroke(); }
    if (a) {
      for (const b of a.sim.fallen) {
        const p = (a.t - b.t) / FALL; if (p >= 1 || p < 0) continue;
        const [px, py] = P.POCKETS[b.pocket], e = 1 - (1 - p) ** 2; ballAt(g, dpr, b.id, b.x + (px - b.x) * e, b.y + (py - b.y) * e, 1 - 0.35 * e, Math.min(1, (1 - p) * 2.2), false);
      }
      for (const b of a.sim.balls) ballAt(g, dpr, b.id, b.x, b.y);
      ui.drawn = a.sim.balls.map(({ id, x, y }) => ({ id, x, y }));
      if (a.cue) { const s = a.shot.start.cue; stick(g, s[0], s[1], a.cue.angle, a.cue.pull, a.cue.alpha); }
      return;
    }
    const mine = v.myTurn && v.phase === 'playing', spot = aim ? [aim.x, aim.y] : [white(v).x, white(v).y];
    if (mine && canAim() && v.broken) for (const b of v.balls) if (v.targets.includes(b.id)) { const [X, Y] = toScreen(b.x, b.y); g.strokeStyle = 'rgba(255,255,255,.55)'; g.lineWidth = Math.max(1.2, 0.007 * k); g.beginPath(); g.arc(X, Y, R * k * 1.32, 0, TAU); g.stroke(); } // the balls to play
    if (aim && v.inHand === 'line') { const [x1, y1] = toScreen(0, 0), [x2, y2] = toScreen(1, HEAD); g.fillStyle = 'rgba(255,255,255,.07)'; g.fillRect(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1)); }
    if (aim && canSee()) sight(g, v, aim);
    for (const b of v.balls) if (b.id) ballAt(g, dpr, b.id, b.x, b.y);
    ballAt(g, dpr, 0, ...spot);
    ui.drawn = v.balls.map(({ id, x, y }) => (id ? { id, x, y } : { id, x: spot[0], y: spot[1] }));
    if (aim && v.inHand && mine) { // the white is in hand: a ring to take it by, red when it lies on another ball
      const [X, Y] = toScreen(...spot), bad = clash(v, ...spot); g.strokeStyle = bad ? '#e23a1e' : '#f6b100'; g.lineWidth = Math.max(2.5, 0.013 * k); g.beginPath(); g.arc(X, Y, Math.max(16, R * k * 2), 0, TAU); g.stroke();
      for (let i = 0; i < 4; i++) { const t = (i * PI) / 2, r1 = Math.max(16, R * k * 2) + 4; g.fillStyle = bad ? '#e23a1e' : '#f6b100'; g.beginPath(); g.moveTo(X + Math.cos(t) * (r1 + 7), Y + Math.sin(t) * (r1 + 7)); g.lineTo(X + Math.cos(t + 0.28) * r1, Y + Math.sin(t + 0.28) * r1); g.lineTo(X + Math.cos(t - 0.28) * r1, Y + Math.sin(t - 0.28) * r1); g.closePath(); g.fill(); }
    }
    if (aim && !(ui.drag && ui.drag.mode === 'place')) stick(g, spot[0], spot[1], aim.angle, aim.power);
  }
  const canSee = () => ui.v.myTurn ? canAim() && !(ui.drag && ui.drag.mode === 'place') : true;

  // ---- the rows round the table ----

  /** A small ball for the racks: plain is full of colour, striped has white caps, and both carry their number. */
  const chip = (id, on) => `<i class="pl-chip${id > 8 ? ' striped' : ''}${on ? '' : ' down'}" style="--c:${colourOf(id)}"><b>${on ? id : ''}</b></i>`;
  function seatsHTML(v) {
    const s = ui.anim && ui.anim.before ? ui.anim.before : v; // while a shot plays, its result stays off the rows
    return `<div class="pl-seats">${v.players.map((p, seat) => {
      const kind = s.groups[seat], turn = s.phase === 'playing' && s.turn === seat, won = s.phase === 'gameOver' && s.winner === seat;
      const ids = kind ? (kind === 'plain' ? [1, 2, 3, 4, 5, 6, 7] : [9, 10, 11, 12, 13, 14, 15]) : [];
      const left = kind ? s.left[seat] : [], label = kind ? (left.length ? `${KIND[kind]}, ${left.length} to go` : 'On the 8') : 'Open table';
      return `<div class="pl-seat${turn ? ' turn' : ''}${won ? ' won' : ''}"><span class="pl-who"><b>${esc(p.name)}${seat === v.me ? ' (you)' : ''}</b>${v.race > 1 ? `<span class="pl-racks" aria-label="${s.racks[seat]} of ${v.race} racks">${Array.from({ length: v.race }, (_, i) => `<i class="${i < s.racks[seat] ? 'on' : ''}"></i>`).join('')}</span>` : ''}</span>
        <span class="pl-row"><span class="pl-chips" aria-hidden="true">${ids.map((id) => chip(id, left.includes(id))).join('')}${kind && !left.length ? chip(8, true) : ''}</span><small>${label}</small></span></div>`;
    }).join('')}</div>`;
  }

  function endText(v) {
    if (v.draw) return 'A draw: the shot limit was reached';
    const w = v.players[v.winner].name, l = v.players[1 - v.winner].name;
    if (v.reason === 'resignation') return `${w} won: ${l} resigned`;
    return `${w} won${v.race > 1 ? ` ${v.racks[v.winner]} to ${v.racks[1 - v.winner]}` : ''}: ${v.reason}`;
  }
  function guidance(v) {
    if (ui.anim || (v.myTurn && ui.sentSeq === v.seq)) return 'Shot in play…';
    if (v.phase === 'gameOver') return esc(endText(v));
    const name = esc(v.players[v.turn].name);
    if (v.me < 0) return `Watching: ${name} to play`;
    if (!v.myTurn) return `${name} is aiming…`;
    if (!v.broken) return 'Your break: aim, then pull the cue back and let go';
    if (v.callEight) return `The 8, ${pocketName(called(v) ?? 0)} pocket. Tap another pocket to change it`;
    if (v.inHand) return 'White in hand: drag it anywhere, aim, then pull the cue back';
    const kind = v.groups[v.me];
    return `Your turn${kind ? `, ${kind} balls` : ': any ball but the 8'}. Aim, then pull the cue back and let go`;
  }

  function overlayHTML(v) {
    if (v.phase !== 'gameOver' || ui.anim) return '';
    const title = v.draw ? 'A draw' : v.winner === v.me ? 'You won!' : `${esc(v.players[v.winner].name)} won`;
    return `<div class="overlay"><div class="sheet"><h2>${title}</h2><p class="hint" style="text-align:left">${esc(endText(v))}.</p>
      <div class="row" style="margin-top:12px">${ui.ctx.isHost ? '<button class="btn" data-pl="again">Play again</button>' : '<span class="hint">Waiting for the host to start another game</span>'}<button class="btn ghost" data-pl="leave">Leave table</button></div></div></div>`;
  }

  const spinText = () => { const { side: s, top: t } = ui.aim, a = Math.abs(t) < 0.05 ? '' : t > 0 ? `${Math.round(t * 100)}% high` : `${Math.round(-t * 100)}% low`, b = Math.abs(s) < 0.05 ? '' : s > 0 ? `${Math.round(s * 100)}% right` : `${Math.round(-s * 100)}% left`; return [a, b].filter(Boolean).join(', ') || 'middle'; };
  /** For keyboards and screen readers: everything a finger can do. Out of sight until something in it has the focus. */
  function keysHTML(v) {
    if (v.me < 0 || v.phase !== 'playing') return '';
    const dis = canAim() ? '' : ' disabled', a = ui.aim, deg = Math.round((a.angle * 180) / PI);
    const row = (key, label, min, max, val, text) => `<label class="pl-line"><span>${label}</span><input type="range" data-pl-in="${key}" min="${min}" max="${max}" step="1" value="${Math.round(val)}" aria-valuetext="${esc(text)}"${dis}></label>`;
    return `<div class="pl-keys" role="group" aria-label="Aim without dragging"><label class="pl-line"><span>Aim at</span><select data-pl-in="ball"${dis}><option value="">Choose a ball</option>${v.balls.filter((b) => v.targets.includes(b.id)).map((b) => `<option value="${b.id}">${b.id}, ${b.id === 8 ? 'black' : kindOf(b.id)}</option>`).join('')}</select></label>
      ${row('angle', 'Direction', -180, 180, deg, `${deg} degrees`)}${row('power', 'Power', 0, 100, a.power * 100, `${Math.round(a.power * 100)}%`)}${row('top', 'High or low', -100, 100, a.top * 100, spinText())}${row('side', 'Side', -100, 100, a.side * 100, spinText())}
      ${v.inHand ? row('x', 'White across', 3, 97, a.x * 100, `${Math.round(a.x * 100)}%`) + row('y', 'White along', 3, v.inHand === 'line' ? 50 : 197, a.y * 100, `${Math.round(a.y * 50)}%`) : ''}
      ${v.callEight ? `<label class="pl-line"><span>Pocket</span><select data-pl-in="pocket"${dis}>${P.POCKETS.map((_, i) => `<option value="${i}"${i === called(v) ? ' selected' : ''}>${pocketName(i)}</option>`).join('')}</select></label>` : ''}
      <button class="btn" data-pl="shoot"${dis}>Shoot</button></div>`;
  }

  /** What to say over the table when a shot has ended. A plain miss says nothing. */
  function callOf(v, s) {
    if (s.won !== null) return `${v.players[s.won].name} wins the rack: ${s.why}`;
    if (s.foul) return `Foul: ${s.foulText}`;
    if (s.set) return `${v.players[s.seat].name} plays the ${s.set} balls`;
    if (s.spotted) return 'The 8 goes back on its spot';
    return s.mine > 1 ? `${s.mine} in one shot!` : s.mine ? 'In! Shoot again' : '';
  }
  function say(text) {
    clearTimeout(ui.callTimer); ui.call = text || null;
    if (text) ui.callTimer = setTimeout(() => { ui.call = null; const el = ui.root && ui.root.querySelector('.pl-call'); if (el) el.hidden = true; }, 2100);
  }

  // ---- playing a shot ----

  const simOf = (start) => { const [x, y, vx, vy, sx, sy, q] = start.cue; return P.create([{ id: 0, x, y, vx, vy, sx, sy, q }, ...start.balls.map(([id, bx, by]) => ({ id, x: bx, y: by }))]); };
  const sameStart = (a, b) => a.cue.every((n, i) => n === b.cue[i]);
  const angleOf = (start) => Math.atan2(start.cue[2], start.cue[3]);

  function react(v, ctx, before) {
    const tableKey = ctx && ctx.room ? ctx.room.code : '';
    if (ui.animTable !== tableKey) { ui.animTable = tableKey; ui.anim = null; ui.seq = null; ui.sentSeq = null; ui.call = null; ui.peer = null; ui.turns.clear(); before = null; }
    const s = v.shot, snd = window.CardTable.sound;
    if (ui.seq === null) { ui.seq = s ? s.seq : 0; return; }
    if (!s) { ui.anim = ui.anim && ui.anim.guess && v.seq === 0 && v.myTurn ? ui.anim : null; if (ui.seq) ui.turns.clear(); ui.seq = 0; return; } // a fresh match has no shot yet
    if (s.seq === ui.seq) return;
    ui.seq = s.seq; ui.sentSeq = null;
    if (v.phase === 'gameOver' && snd) {
      const sound = v.draw || v.me < 0 ? 'round' : v.winner === v.me ? 'win' : 'lose';
      setTimeout(() => { if (ui.animTable === tableKey && ui.root && ui.root.isConnected) snd.play(sound); }, reduced() ? 300 : s.ms + 700);
    }
    const shared = s.start.v === P.VERSION;
    if (ui.anim && ui.anim.guess && shared && s.seat === v.me && sameStart(s.start, ui.anim.shot.start)) { ui.anim.guess = false; ui.anim.shot = s; return; } // my own shot is already moving
    ui.anim = null;
    if (!shared || reduced() || document.hidden) { ui.turns.clear(); say(callOf(v, s)); return; } // only the result
    const peer = ui.peer && ui.peer.id === v.players[s.seat].id && ui.peer.seq === s.seq - 1, own = s.seat === v.me, to = angleOf(s.start);
    startAnim({ shot: s, guess: false, before, lead: own ? 0 : peer ? 450 : 1100, from: peer ? ui.peer.angle * PI : to - 0.5, to, pull: clamp(Math.hypot(s.start.cue[2], s.start.cue[3]) / P.MAX_SPEED, 0.1, 1) });
  }

  function startAnim(a) {
    ui.anim = { ...a, sim: simOf(a.shot.start), t: 0, t0: null, heard: 0, last: [-1, -1, -1], cue: null };
    const mine = ui.anim;
    const step = (now) => {
      if (ui.anim !== mine) return;
      if (!ui.root || !ui.root.isConnected) { ui.anim = null; return; }
      if (frame(now, mine)) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  /** One picture of a shot. Returns false when the shot is over and the table has been drawn again. */
  function frame(now, a) {
    if (a.t0 === null) a.t0 = now;
    const el = now - a.t0, snd = window.CardTable.sound;
    if (el < a.lead) { // the other player's cue turns to its line, draws back and strikes
      const p = el / a.lead, turn = clamp(p / 0.5, 0, 1), e = turn * turn * (3 - 2 * turn), back = p < 0.5 ? 0 : p < 0.88 ? (p - 0.5) / 0.38 : (1 - p) / 0.12;
      a.cue = { angle: a.from + wrap(a.to - a.from) * e, pull: back * a.pull, alpha: 1 }; draw(); return true;
    }
    if (!a.struck) { a.struck = true; if (snd) snd.play('clack', 0.3 + a.pull); }
    let t = (el - a.lead) / 1000, n = 0;
    while (!a.sim.done && a.sim.t < t && n++ < 24) { for (const b of a.sim.balls) roll(b, P.DT); a.sim.step(); }
    if (n > 24) { t = a.sim.t; a.t0 = now - a.lead - t * 1000; } // a slow phone plays the shot slower, not in jumps
    a.t = t; a.cue = t < 0.4 ? { angle: a.to, pull: 0, alpha: 1 - t / 0.4 } : null;
    for (; a.heard < a.sim.events.length; a.heard++) {
      const e = a.sim.events[a.heard];
      if (!snd || t - e.t > 0.2 || e.t - a.last[e.kind] < 0.03 || e.speed < 0.06) continue;
      a.last[e.kind] = e.t; snd.play(e.kind === P.FALL ? 'pocket' : e.kind === P.RAIL ? 'rail' : 'clack', e.speed * 0.45);
      if (e.kind === P.FALL && navigator.vibrate) { try { navigator.vibrate(18); } catch (err) { /* not allowed */ } }
    }
    draw();
    if (!a.sim.done || t < a.sim.t + 0.3) return true;
    if (a.guess) { if (el < a.sim.t * 1000 + 3000) return true; ui.anim = null; ui.sentSeq = null; ui.ctx.rerender(); return false; } // no answer: the table as it was
    say(callOf(ui.v, a.shot)); ui.anim = null;
    if (a.shot.won !== null) ui.turns.clear(); else if (a.shot.foul === 'scratch') ui.turns.delete(0);
    rightAll(); ui.ctx.rerender(); return false;
  }

  /** The numbers come up again when the balls lie still. */
  function rightAll() {
    const mine = ++ui.righting; let t0 = null, done = 0;
    const step = (now) => {
      if (ui.righting !== mine || ui.anim || !ui.canvas || !ui.canvas.isConnected) return;
      if (t0 === null) t0 = now;
      const p = clamp((now - t0) / 380, 0, 1), e = p * p * (3 - 2 * p), share = p >= 1 ? 1 : (e - done) / (1 - done); done = e;
      for (const b of ui.v.balls) righten(b.id, share);
      draw(); if (p < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  // ---- drawing the table into the page ----

  const boardKeyOf = (v, ctx) => `${ctx && ctx.room ? ctx.room.code : ''}|${v.phase}|${v.seq}|${v.turn}`;

  function render(root, v, ctx) {
    const before = ui.v;
    ui.ctx = ctx; ui.root = root; ui.v = v;
    // a drag survives a redraw that leaves its table as it was: the redraw waits for the pointer to let go
    if (ui.drag && ui.drag.key === boardKeyOf(v, ctx)) { ui.deferred = { ctx }; return; }
    ui.drag = null; ui.deferred = null;
    react(v, ctx, before && before.game === 'pool' ? before : null);
    const key = boardKeyOf(v, ctx);
    if (ui.turnKey !== key) { // a new shot to play: the white where it lies, no spin, the line at the nearest ball that may be played
      ui.turnKey = key; const w = white(v), a = ui.aim;
      Object.assign(a, { x: w.x, y: w.y, power: 0, side: 0, top: 0, pocket: null });
      const near = v.balls.filter((b) => v.targets.includes(b.id)).sort((p, q) => Math.hypot(p.x - w.x, p.y - w.y) - Math.hypot(q.x - w.x, q.y - w.y))[0];
      if (near) a.angle = v.broken ? Math.atan2(near.x - w.x, near.y - w.y) : Math.atan2(0.5 - w.x, 1.5 - w.y);
    }
    if (ui.resignArmed && ui.armKey !== key) ui.resignArmed = false;
    const seated = v.phase === 'playing' && v.me >= 0, on = canAim();
    root.innerHTML = `<div class="wz pool-game" data-game="pool" data-anim="${ui.anim ? '1' : '0'}">
      <div class="wz-top"><div class="wz-round"><b>${esc(v.name)}</b><span class="label"> · ${v.race > 1 ? `rack ${v.rackNo}, first to ${v.race}` : `${v.shots} shots`}</span></div>
        ${CardTable.toolbarSeed(`<button class="btn ghost small" data-pl="rules">Rules</button>${seated ? `<button class="btn ghost small" data-pl="resign">${ui.resignArmed ? 'Tap again to resign' : 'Resign'}</button>` : ''}`, 'pl')}</div>
      ${seatsHTML(v)}
      <div class="pl-stage${v.me < 0 ? ' watching' : ''}">
        ${v.me < 0 ? '' : `<div class="pl-pull${on ? '' : ' off'}" data-pl-pull role="slider" tabindex="${on ? 0 : -1}" aria-label="Cue: pull back for power, let go to shoot" aria-orientation="vertical" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0" aria-disabled="${!on}"><span class="pl-fill"></span><span class="pl-cue"><i></i></span><b class="pl-pct" hidden></b></div>`}
        <div class="pl-table"><p class="pl-call" role="status"${ui.call ? '' : ' hidden'}>${esc(ui.call || '')}</p></div>
        ${v.me < 0 ? '' : `<div class="pl-side"><div class="pl-spin${on ? '' : ' off'}" data-pl-spin aria-hidden="true"><i></i></div><small>Spin</small></div>`}
      </div>
      <div class="wz-status ${on ? 'mine' : ''}"><span>${guidance(v)}</span></div>
      ${keysHTML(v)}
      ${overlayHTML(v)}</div>`;
    if (!ui.canvas) { ui.canvas = document.createElement('canvas'); ui.canvas.className = 'pl-canvas'; ui.canvas.setAttribute('role', 'img'); }
    ui.canvas.setAttribute('aria-label', `Pool table, ${v.balls.length - 1} balls besides the white`);
    root.querySelector('.pl-table').prepend(ui.canvas);
    syncAim(false);
    root.onclick = onClick; root.oninput = onInput; root.onchange = onInput; root.onkeydown = onKey;
    root.onpointerdown = onDown; root.onpointermove = onMove; root.onpointerup = onUp; root.onpointercancel = onCancel; root.onlostpointercapture = onCancel;
  }
  if (window.ResizeObserver) { let last = null; const ro = new ResizeObserver(() => draw()); new MutationObserver(() => { if (ui.canvas && ui.canvas !== last) { last = ui.canvas; ro.observe(last); } }).observe(document.body, { childList: true, subtree: true }); }

  /** Updates the table and the readouts without rebuilding the page. */
  function syncAim(show = true) {
    const root = ui.root, v = ui.v; if (!root || !v) return;
    const pull = root.querySelector('.pl-pull'), pct = Math.round(ui.aim.power * 100);
    if (pull) { pull.style.setProperty('--p', ui.aim.power); pull.setAttribute('aria-valuenow', pct); const b = pull.querySelector('.pl-pct'); b.hidden = !pct; b.textContent = `${pct}%`; }
    const dot = root.querySelector('.pl-spin i'); if (dot) dot.style.transform = `translate(${ui.aim.side * 100}%, ${-ui.aim.top * 100}%)`;
    const line = root.querySelector('.wz-status span'); if (show && line && v.callEight && canAim()) line.innerHTML = guidance(v);
    if (!ui.painting) { ui.painting = true; requestAnimationFrame(() => { ui.painting = false; draw(); }); }
    if (!show) draw();
  }

  // ---- fingers ----

  function onDown(e) {
    if (!canAim() || e.button !== 0 || ui.drag || !e.target.closest) return;
    const v = ui.v, d = { id: e.pointerId, from: [e.clientX, e.clientY], moved: false, key: boardKeyOf(v, ui.ctx), was: { ...ui.aim } };
    const pull = e.target.closest('[data-pl-pull]'), spin = e.target.closest('[data-pl-spin]');
    if (pull) { d.mode = 'cue'; d.el = pull; } else if (spin) { d.mode = 'spin'; d.el = spin; } else if (e.target === ui.canvas) {
      const r = ui.canvas.getBoundingClientRect(), p = [e.clientX - r.left, e.clientY - r.top], w = toScreen(ui.aim.x, ui.aim.y), near = Math.hypot(p[0] - w[0], p[1] - w[1]);
      d.el = ui.canvas; d.rect = r;
      if (near < Math.max(24, R * ui.geo.k * 1.8)) { d.mode = v.inHand ? 'place' : 'pull'; d.off = [w[0] - p[0], w[1] - p[1]]; } else { d.mode = 'aim'; d.last = Math.atan2(p[0] - w[0], p[1] - w[1]); }
    } else return;
    ui.drag = d;
    try { d.el.setPointerCapture(e.pointerId); } catch (err) { /* the pointer may already be gone */ }
    if (d.mode === 'spin') moveSpin(e);
  }

  function moveSpin(e) {
    const r = ui.drag.el.getBoundingClientRect(); let x = (e.clientX - r.left - r.width / 2) / (r.width * 0.36), y = -(e.clientY - r.top - r.height / 2) / (r.height * 0.36); const l = Math.hypot(x, y);
    if (l > 1) { x /= l; y /= l; } if (l < 0.16) x = y = 0; // the middle is easy to find again
    ui.aim.side = x; ui.aim.top = y; syncAim(); tell(true);
  }

  function onMove(e) {
    const d = ui.drag; if (!d || e.pointerId !== d.id) return;
    const dx = e.clientX - d.from[0], dy = e.clientY - d.from[1];
    if (!d.moved && Math.hypot(dx, dy) > TAP_PX) d.moved = true;
    if (d.mode === 'spin') return moveSpin(e);
    if (d.mode === 'cue') { const full = Math.min(220, d.el.clientHeight * 0.62); ui.aim.power = clamp((dy - 6) / full, 0, 1); }
    if (!d.moved) return;
    if (d.mode === 'pull') { // a pull from the white: the shot goes the other way, as far back is as hard
      const [ax, ay] = fromScreen(0, 0), [bx, by] = fromScreen(-dx, -dy), l = Math.hypot(dx, dy), full = Math.min(190, 0.9 * ui.geo.k);
      ui.aim.power = clamp((l - 16) / full, 0, 1); if (l > 12) ui.aim.angle = Math.atan2(bx - ax, by - ay);
    }
    if (d.mode === 'place') { const [x, y] = fromScreen(e.clientX - d.rect.left + d.off[0], e.clientY - d.rect.top + d.off[1]); ui.aim.x = clamp(x, R, 1 - R); ui.aim.y = clamp(y, R, ui.v.inHand === 'line' ? HEAD : P.LONG - R); }
    if (d.mode === 'aim') { // turning about the white; close to it a finger turns the line more slowly
      const w = toScreen(ui.aim.x, ui.aim.y), px = e.clientX - d.rect.left - w[0], py = e.clientY - d.rect.top - w[1], a = Math.atan2(px, py), k = Math.min(1, Math.hypot(px, py) / (0.6 * ui.geo.k)) * 0.8;
      ui.aim.angle = wrap(ui.aim.angle + (ui.geo.flat ? 1 : -1) * wrap(a - d.last) * k); d.last = a;
    }
    syncAim(); tell(true);
  }

  function aimAtPoint([x, y]) {
    const v = ui.v, hit = others(v).find((b) => Math.hypot(b.x - x, b.y - y) < Math.max(R * 1.4, 14 / ui.geo.k)), to = hit ? [hit.x, hit.y] : [x, y];
    if (Math.hypot(to[0] - ui.aim.x, to[1] - ui.aim.y) > R) ui.aim.angle = Math.atan2(to[0] - ui.aim.x, to[1] - ui.aim.y);
  }

  function onUp(e) {
    const d = ui.drag; if (!d || e.pointerId !== d.id) return;
    onMove(e); ui.drag = null;
    if (d.mode === 'cue' || d.mode === 'pull') { if (ui.aim.power > 0.025 && d.moved) fire(); else { ui.aim.power = 0; if (d.mode === 'pull') ui.aim.angle = d.was.angle; } }
    if (d.mode === 'aim' && !d.moved) {
      const p = [e.clientX - d.rect.left, e.clientY - d.rect.top], k = P.POCKETS.findIndex(([x, y]) => { const s = toScreen(x, y); return Math.hypot(s[0] - p[0], s[1] - p[1]) < Math.max(26, 0.11 * ui.geo.k); });
      if (ui.v.callEight && k >= 0) ui.aim.pocket = k; else aimAtPoint(fromScreen(...p));
    }
    if (d.mode === 'place') settle(d.was);
    syncAim(); tell(true); flush();
  }
  /** A white let go on another ball goes back to where it was. */
  function settle(was) { if (clash(ui.v, ui.aim.x, ui.aim.y)) { ui.aim.x = was.x; ui.aim.y = was.y; } }
  function onCancel(e) {
    const d = ui.drag; if (!d || (e && e.pointerId !== d.id)) return;
    ui.drag = null; Object.assign(ui.aim, d.mode === 'spin' ? {} : d.was, { power: 0 }); syncAim(); tell(true); flush();
  }
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && ui.drag) onCancel(null); });
  function flush() { const d = ui.deferred; if (d) { ui.deferred = null; d.ctx.rerender(); } }

  function onKey(e) {
    if (!e.target.closest || !e.target.closest('[data-pl-pull]') || !canAim()) return;
    const step = { ArrowDown: 0.05, ArrowUp: -0.05 }[e.key], turn = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (step) ui.aim.power = clamp(Math.round((ui.aim.power + step) * 100) / 100, 0, 1);
    else if (turn) ui.aim.angle = wrap(ui.aim.angle + turn * (e.shiftKey ? 0.05 : 0.005));
    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (ui.aim.power > 0) fire(); return; } else return;
    e.preventDefault(); syncAim(); tell(true);
  }

  function onInput(e) {
    const el = e.target.closest && e.target.closest('[data-pl-in]'); if (!el || !canAim() || el.value === '') return;
    const key = el.dataset.plIn, n = Number(el.value), a = ui.aim; if (!Number.isFinite(n)) return;
    if (key === 'ball') { const b = ui.v.balls.find((q) => q.id === n); if (b) a.angle = Math.atan2(b.x - a.x, b.y - a.y); const dir = ui.root.querySelector('[data-pl-in="angle"]'); if (dir) dir.value = String(Math.round((a.angle * 180) / PI)); }
    else if (key === 'pocket') a.pocket = n;
    else if (key === 'angle') a.angle = (n * PI) / 180;
    else if (key === 'x' || key === 'y') { const was = { x: a.x, y: a.y }; a[key] = clamp(n / 100, R, key === 'x' ? 1 - R : ui.v.inHand === 'line' ? HEAD : P.LONG - R); settle(was); }
    else a[key] = n / 100;
    if (el.type === 'range') el.setAttribute('aria-valuetext', key === 'angle' ? `${n} degrees` : key === 'top' || key === 'side' ? spinText() : `${n}%`);
    syncAim(); tell(true);
  }

  /** Shows the others where this player is aiming, at most ten times a second and always the last place. */
  function tell(on) {
    const send = window.CardTable.sendAim; if (!send || !canAim()) return;
    clearTimeout(ui.tellTimer);
    const go = () => { if (!canAim()) return; ui.told = Date.now(); const a = ui.aim; send({ on, seq: ui.v.seq, x: a.x * 2 - 1, y: a.y - 1, angle: a.angle / PI, power: a.power, hook: a.side }); };
    const wait = 100 - (Date.now() - (ui.told || 0));
    if (wait <= 0) go(); else ui.tellTimer = setTimeout(go, wait);
  }
  /** Another player's aim arrived (app.js). Other games listen for the same message, so whoever listened before still hears it. */
  const heardBefore = window.CardTable.onAim;
  window.CardTable.onAim = (m) => {
    if (heardBefore) heardBefore(m);
    if (!ui.v || !ui.root || !ui.root.isConnected) return;
    ui.peer = m; if (!ui.anim && peerAim(ui.v)) draw();
  };

  /** Sends the aim as a shot, once, and plays it at once: the physics here is the server's, so there is nothing to wait for. */
  function fire() {
    const v = ui.v, ctx = ui.ctx, a = ui.aim;
    if (!canAim() || !ctx || !(a.power > 0)) return;
    if (v.inHand && clash(v, a.x, a.y)) return;
    clearTimeout(ui.tellTimer);
    const shot = { type: 'shoot', angle: a.angle, power: a.power, side: a.side, top: a.top, seq: v.seq }, pocket = called(v);
    if (v.inHand) shot.cue = { x: a.x, y: a.y };
    if (pocket !== null) shot.call = pocket;
    const c = strikeOf(a, a.power), start = { v: P.VERSION, cue: [c.x, c.y, c.vx, c.vy, c.sx, c.sy, c.q], balls: others(v).map((b) => [b.id, b.x, b.y]) }, pull = a.power;
    ctx.act(shot); ui.sentSeq = v.seq; a.power = 0;
    clearTimeout(ui.sentTimer); // if nothing came back (a refused shot), the player may try again
    ui.sentTimer = setTimeout(() => { if (ui.sentSeq === v.seq && !ui.anim && ui.v && ui.v.seq === v.seq) { ui.sentSeq = null; if (ui.ctx) ui.ctx.rerender(); } }, 3000);
    if (!reduced()) startAnim({ shot: { start, seat: v.me }, guess: true, before: v, lead: 0, from: a.angle, to: a.angle, pull });
    ctx.rerender();
  }

  function onClick(e) {
    const el = e.target.closest('[data-pl]'), v = ui.v, ctx = ui.ctx; if (!el || !v || !ctx) return;
    switch (el.dataset.pl) {
      case 'rules': ctx.showRules(); break;
      case 'again': ctx.rematch(); break;
      case 'leave': ui.resignArmed = false; ctx.leave(); break;
      case 'shoot': if (!ui.aim.power) ui.aim.power = 0.4; fire(); break;
      case 'resign':
        if (!ui.resignArmed) { ui.resignArmed = true; ui.armKey = boardKeyOf(v, ctx); ctx.rerender(); break; }
        ui.resignArmed = false; ctx.act({ type: 'resign' }); break;
    }
  }

  window.PoolTable = { balls: () => ui.drawn, aim: () => ({ ...ui.aim }), screen: (x, y) => { const r = ui.canvas.getBoundingClientRect(), p = toScreen(x, y); return [r.left + p[0], r.top + p[1]]; }, playing: () => !!ui.anim }; // for the browser tests: what the canvas shows now
  window.CardTable.register('pool', { render });
})();
