/* Cup Pong (games/cuppong): the table on a canvas, throwing by pulling back, and the playing of each throw. Styles in cuppong.css.
 *
 * The server decides every throw. The client sends { x, power, arc, seq }; the server answers with the throw as it left the hand
 * (shot.start) and the cups that stood there, and every phone runs that throw through the same physics (cuppong-physics.js), so the
 * ball drops into the cup that counts. When it is over the table always shows the server's cups. With reduced motion, or another
 * version of the physics, only the result is shown.
 *
 * Everybody looks along the table from the thrower's end, at the cups being thrown at; the racks of all sides are shown in small above.
 * Pull back anywhere and let go: how far back is how far it flies, and it goes the other way, like a catapult. The Arc slider makes it
 * flatter or higher. While a player lines up, the others see it (tell, onAim). */
(() => {
  'use strict';
  const { esc } = window.CardTable;
  const P = window.CupPongPhysics, TAU = 2 * Math.PI;
  const PULL = [14, 0.5, 210], SIDE = 150; // a pull shorter than the first (px) throws nothing; full is this share of the stage, or this many px at most
  const SLOW = 1.12;                       // a throw is shown a touch slower than life
  const SPLASH = 260, LIFT = 520, TAIL = 1100;
  const SIDES = [['#e23a1e', '#a92512'], ['#1d4ed8', '#1437a0'], ['#0f8a5a', '#0a6340'], ['#7a3fd1', '#5628a0']];
  const ui = { ctx: null, v: null, root: null, canvas: null, seq: null, anim: null, arrive: null, drag: null, sentSeq: null, peer: null, call: null, note: '', resignArmed: false, aim: { x: 0, power: 0.7, arc: 0 }, shown: null };

  const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
  const ease = (p) => p * p * (3 - 2 * p);
  const reduced = () => !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  // ---- the picture ----

  /** Behind the thrower, looking along the table, upright things upright. `near` 1 stands closer to the cups; `rise` looks up after a high ball. */
  function camera(w, h, near = 0, rise = 0) {
    const D = 4.2, kf = Math.min(w * 0.98, h * (h < 260 ? 1.15 : 0.92)), f = kf * (D + P.BACK), kn = f / D, z = (h * 0.6) / (kn - kf), base = h * 0.95 - z * kn;
    const zoom = 1 + 0.32 * near, mid = base + z * kf; // the push-in is about the foot of the back row
    return { D, f, z, base, cx: w / 2, w, h, zoom, mid, rise };
  }
  const at = (c, x, y, z) => { const k = c.f / Math.max(0.5, y + c.D); return [c.cx + x * k * c.zoom, c.mid + (c.base + (c.z - z) * k - c.mid) * c.zoom + c.rise, k * c.zoom]; };
  const tiltAt = (c, y, z) => clamp(1.2 * (c.z - z) / (y + c.D), 0.05, 0.9);

  function quad(g, c, colour, pts) { g.fillStyle = colour; g.beginPath(); pts.forEach(([x, y, z], i) => { const [X, Y] = at(c, x, y, z || 0); if (i) g.lineTo(X, Y); else g.moveTo(X, Y); }); g.closePath(); g.fill(); }

  function room(g, c, css) {
    const { w, h } = c, W = P.TABLE.w / 2 + 0.05, L = P.TABLE.l + 0.04, [, floor] = at(c, 0, L + 1.6, -0.75);
    g.fillStyle = '#8fc3ee'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#a9d2f3'; for (let i = -8; i <= 8; i++) if (i % 2 === 0) { const [x1] = at(c, i * 0.42, L + 1.6, 0), [x2] = at(c, (i + 1) * 0.42, L + 1.6, 0); g.fillRect(x1, 0, x2 - x1, floor); } // the striped wall of a lemonade stand
    g.fillStyle = '#3f7fb5'; g.fillRect(0, floor, w, h);
    const n = 7, step = clamp(Math.min(w / 13, h / 9), 20, 64), top = c.rise + 4, line = (q) => top + Math.sin((((q % n) + n) % n) / n * Math.PI) * step * 0.55; // bunting along the top
    g.strokeStyle = '#fff'; g.lineWidth = 2; g.beginPath(); for (let q = 0; q * step <= w + step; q++) { if (q) g.lineTo(q * step, line(q)); else g.moveTo(0, line(0)); } g.stroke();
    for (let q = 0; q * step < w; q++) { g.fillStyle = ['#e23a1e', '#fff', '#f6b100', '#1d4ed8'][q % 4]; g.beginPath(); g.moveTo((q + 0.1) * step, line(q + 0.1)); g.lineTo((q + 0.9) * step, line(q + 0.9)); g.lineTo((q + 0.5) * step, line(q + 0.5) + step * 0.72); g.closePath(); g.fill(); }
    const near = -1.9, wood = css.getPropertyValue('--beech').trim() || '#edc38f', edge = css.getPropertyValue('--beech-edge').trim() || '#9a6a38';
    quad(g, c, edge, [[-W, L, 0], [W, L, 0], [W, near, 0], [-W, near, 0]].map(([x, y]) => [x * 1.0, y, -0.05]));
    for (const s of [-1, 1]) quad(g, c, edge, [[s * W, L, 0], [s * W, near, 0], [s * W, near, -0.05], [s * W, L, -0.05]]);
    quad(g, c, wood, [[-W, L], [W, L], [W, near], [-W, near]]);
    g.globalAlpha = 0.22; for (let i = 1; i < 6; i++) { const x = -W + (2 * W * i) / 6; quad(g, c, edge, [[x - 0.0018, L], [x + 0.0018, L], [x + 0.0018, near], [x - 0.0018, near]]); }
    g.globalAlpha = 0.8; for (const s of [-1, 1]) quad(g, c, '#fff', [[s * (W - 0.03), L - 0.03], [s * (W - 0.045), L - 0.03], [s * (W - 0.045), near], [s * (W - 0.03), near]]);
    quad(g, c, '#fff', [[-W + 0.03, L - 0.03], [W - 0.03, L - 0.03], [W - 0.03, L - 0.045], [-W + 0.03, L - 0.045]]); quad(g, c, '#fff', [[-W + 0.03, 1.245], [W - 0.03, 1.245], [W - 0.03, 1.255], [-W + 0.03, 1.255]]); g.globalAlpha = 1;
  }

  function shade(g, c, x, y, r, a) { const [X, Y, k] = at(c, x, y, 0); g.fillStyle = `rgba(80,44,10,${a})`; g.beginPath(); g.ellipse(X + r * k * 0.25, Y, r * k, r * k * tiltAt(c, y, 0), 0, 0, TAU); g.fill(); }

  /** A paper cup of lemonade. `up` lifts it off the table, `ball` is a ball on its way into it. */
  function cup(g, c, o, colours, { up = 0, alpha = 1, sink = null, slosh = 0 } = {}) {
    const H = P.CUP.h, [X, Yt, k] = at(c, o.x, o.y, H + up), [, Yb] = at(c, o.x, o.y, up), R = P.CUP.r * k, r = P.CUP.foot * k, t = tiltAt(c, o.y, H + up), tb = tiltAt(c, o.y, up);
    g.save(); g.globalAlpha = alpha;
    if (up < 0.02) shade(g, c, o.x + 0.012, o.y - 0.004, P.CUP.foot * 1.35, 0.28);
    const side = (y, inset = 0) => { const q = (y - Yt) / (Yb - Yt); return R + (r - R) * q - inset; };
    const body = () => { g.beginPath(); g.moveTo(X - R, Yt); g.lineTo(X - r, Yb); g.ellipse(X, Yb, r, r * tb, 0, Math.PI, 0, true); g.lineTo(X + R, Yt); g.closePath(); };
    const gr = g.createLinearGradient(X - R, 0, X + R, 0); gr.addColorStop(0, colours[0]); gr.addColorStop(0.62, colours[0]); gr.addColorStop(1, colours[1]);
    g.fillStyle = gr; body(); g.fill();
    g.save(); body(); g.clip(); // a white band round it, with a slice of lemon
    const y1 = Yt + (Yb - Yt) * 0.36, y2 = Yt + (Yb - Yt) * 0.74, band = (y, s) => { g.ellipse(X, y, side(y) + 1, side(y) * (t + tb) / 2, 0, s ? 0 : Math.PI, s ? Math.PI : 0, !s); };
    g.fillStyle = '#fff8e8'; g.beginPath(); band(y1, false); g.lineTo(X + side(y2) + 1, y2); band(y2, true); g.closePath(); g.fill();
    const ly = (y1 + y2) / 2 + R * t * 0.8, lr = R * 0.27; g.fillStyle = '#f6b100'; g.beginPath(); g.arc(X, ly, lr, 0, TAU); g.fill(); g.fillStyle = '#ffe58a'; g.beginPath(); g.arc(X, ly, lr * 0.74, 0, TAU); g.fill();
    if (R > 11) { g.strokeStyle = '#f6b100'; g.lineWidth = Math.max(0.8, R * 0.05); for (let i = 0; i < 3; i++) { const a = (i * Math.PI) / 3 + 0.3; g.beginPath(); g.moveTo(X - Math.cos(a) * lr * 0.74, ly - Math.sin(a) * lr * 0.74); g.lineTo(X + Math.cos(a) * lr * 0.74, ly + Math.sin(a) * lr * 0.74); g.stroke(); } }
    g.fillStyle = 'rgba(255,255,255,.22)'; g.fillRect(X - R * 0.72, Yt, R * 0.2, Yb - Yt + r); g.restore();
    g.fillStyle = '#fffdf6'; g.beginPath(); g.ellipse(X, Yt, R * 1.05, R * 1.05 * t, 0, 0, TAU); g.fill();          // the rolled rim
    g.fillStyle = colours[1]; g.beginPath(); g.ellipse(X, Yt + R * t * 0.02, R * 0.91, R * 0.91 * t, 0, 0, TAU); g.fill();
    g.save(); g.beginPath(); g.ellipse(X, Yt + R * t * 0.02, R * 0.91, R * 0.91 * t, 0, 0, TAU); g.clip();
    const low = R * (0.2 - slosh * 0.12); g.fillStyle = '#ffd94a'; g.beginPath(); g.ellipse(X, Yt + low, R * 0.88, R * 0.88 * t, 0, 0, TAU); g.fill();
    g.fillStyle = '#ffeb9c'; g.beginPath(); g.ellipse(X - R * 0.24, Yt + low - R * t * 0.24, R * 0.4, R * 0.26 * t, 0, 0, TAU); g.fill(); g.restore();
    if (sink) { g.save(); g.beginPath(); g.ellipse(X, Yt, R * 0.95, R * 0.95 * t, 0, 0, Math.PI); g.lineTo(X - R * 2, Yt); g.lineTo(X - R * 2, Yt - R * 9); g.lineTo(X + R * 2, Yt - R * 9); g.lineTo(X + R * 2, Yt); g.closePath(); g.clip(); ball(g, c, sink); g.restore(); }
    g.restore();
  }

  function ball(g, c, b) {
    const [X, Y, k] = at(c, b.x, b.y, b.z), r = Math.max(3, P.BALL * k * 1.12), gr = g.createRadialGradient(X - r * 0.35, Y - r * 0.4, r * 0.1, X, Y, r);
    gr.addColorStop(0, '#fff'); gr.addColorStop(0.55, '#ffb163'); gr.addColorStop(1, '#ee7414'); g.fillStyle = gr; g.beginPath(); g.arc(X, Y, r, 0, TAU); g.fill();
  }

  const canThrow = () => { const v = ui.v; return !!(v && v.phase === 'playing' && v.myTurn && !ui.anim && ui.sentSeq !== v.seq); };
  /** The aim of whoever is to throw, on somebody else's screen: only for the ball they are about to throw. */
  const peerAim = (v) => (ui.peer && !v.myTurn && v.phase === 'playing' && ui.peer.seq === v.seq && v.players[v.turn].id === ui.peer.id ? { x: ui.peer.x, power: ui.peer.power, arc: ui.peer.hook, on: ui.peer.on } : null);

  /** The first part of the arc, as dots: enough to judge it by, not enough to read off where it lands. */
  function arcDots(g, c, aim) {
    const s = P.launch(aim), flight = (P.BACK + 0.05) / s.vy, share = 0.5, n = 11;
    for (let i = 1; i <= n; i++) {
      const t = (i / n) * share * flight, [X, Y, k] = at(c, s.x + s.vx * t, s.y + s.vy * t, s.z + s.vz * t - P.G * t * t / 2);
      g.globalAlpha = 1 - 0.75 * (i / n); g.fillStyle = '#d8351a'; g.beginPath(); g.arc(X, Y, Math.max(2, 0.0085 * k), 0, TAU); g.fill();
    }
    g.globalAlpha = 1;
  }

  function pullBand(g, c, b) {
    const d = ui.drag; if (!d || !d.power) return;
    const [X, Y, k] = at(c, b.x, b.y, b.z), r = P.BALL * k * 1.12, a = clamp(ui.aim.x, -1, 1) * 0.7, len = 24 + 62 * ui.aim.power, ex = X - Math.sin(a) * len, ey = Y + Math.cos(a) * len;
    g.fillStyle = '#f6b100'; g.beginPath(); g.moveTo(X - r, Y); g.lineTo(ex - 5, ey); g.lineTo(ex + 5, ey); g.lineTo(X + r, Y); g.closePath(); g.fill();
    const text = `${Math.round(ui.aim.power * 100)}%`; g.font = `600 20px ${getComputedStyle(ui.canvas).fontFamily}`; g.textAlign = 'center'; g.textBaseline = 'middle';
    const tw = g.measureText(text).width + 22, tx = X + r + 18 + tw / 2; g.fillStyle = '#16182b'; g.beginPath(); g.roundRect(tx - tw / 2, Y - 17, tw, 34, 17); g.fill(); g.fillStyle = '#fff'; g.fillText(text, tx, Y + 1);
  }

  function draw() {
    const cv = ui.canvas, v = ui.v; if (!cv || !v || !cv.isConnected) return;
    const w = cv.clientWidth, h = cv.clientHeight, dpr = Math.min(2.5, window.devicePixelRatio || 1); if (!w || !h) return;
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
    const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const a = ui.anim, c = camera(w, h, a ? a.near : 0, a ? a.rise : 0), side = a ? a.shot.at : v.at, colours = SIDES[side === null || side === undefined ? 0 : side];
    room(g, c, getComputedStyle(cv));
    const cups = a ? a.shot.cups : v.at === null ? [] : v.sides[v.at].cups, things = [], since = ui.arrive && !a ? performance.now() - ui.arrive : 1e6;
    let drops = false;
    cups.forEach((o, i) => {
      let opts = {};
      if (a && a.after >= 0 && a.shot.down.includes(o.id)) {
        const p = clamp((a.after - SPLASH - (o.id === a.shot.cup ? 0 : 90)) / LIFT, 0, 1); if (p >= 1) return;
        opts = { up: ease(p) * 0.34, alpha: 1 - Math.max(0, p - 0.45) / 0.55, slosh: a.after < 500 && o.id === a.shot.cup ? Math.sin(a.after / 40) * (1 - a.after / 500) * 2 : 0 };
        if (o.id === a.shot.cup && a.after < SPLASH) { const q = a.after / SPLASH; opts.sink = { x: a.end.x + (o.x - a.end.x) * q, y: a.end.y + (o.y - a.end.y) * q, z: a.end.z + (P.CUP.h * 0.62 - a.end.z) * Math.min(1, q * 1.3) }; }
      }
      const q = clamp((since - i * 28) / 300, 0, 1); if (q < 1) { drops = true; opts.up = (1 - ease(q)) * 0.22; opts.alpha = q; }
      things.push([o.y, () => cup(g, c, o, colours, opts)]);
    });
    if (a && a.after < 0) { const b = a.sim.ball, over = Math.abs(b.x) < P.TABLE.w / 2 && b.y > -0.4 && b.y < P.TABLE.l; if (over) shade(g, c, b.x, b.y, P.BALL * (1 + b.z), 0.32); things.push([b.y, () => ball(g, c, b)]); }
    else if (a && a.shot.cup === null && a.after < 260) { const b = a.end; g.globalAlpha = 1; things.push([b.y, () => { g.save(); g.globalAlpha = 1 - a.after / 260; ball(g, c, b); g.restore(); }]); }
    things.sort((p, q) => q[0] - p[0]).forEach((t) => t[1]());
    if (a && a.drops) for (const d of a.drops) { const t = a.after / 1000, z = d.z + d.vz * t - 4.9 * t * t; if (z < 0 || t > 0.6) continue; const [X, Y, k] = at(c, d.x + d.vx * t, d.y, z); g.fillStyle = d.c; g.beginPath(); g.arc(X, Y, d.r * k, 0, TAU); g.fill(); }
    if (!a && v.phase === 'playing') {
      const aim = v.myTurn ? (canThrow() ? ui.aim : null) : peerAim(v), b = { x: P.HAND.x, y: P.HAND.y, z: P.HAND.z };
      if (aim && (v.myTurn ? (ui.drag ? ui.drag.power : ui.lining === boardKeyOf(v, ui.ctx)) : aim.on)) arcDots(g, c, aim);
      else if (v.myTurn && canThrow()) { const [X, Y, k] = at(c, b.x, b.y, b.z), q = 0.03 * k; g.strokeStyle = '#d8351a'; g.lineWidth = Math.max(3, 0.008 * k); g.lineCap = g.lineJoin = 'round'; for (const i of [0, 1]) { const y = Y + q * (1.7 + i * 0.8); g.globalAlpha = 1 - i * 0.45; g.beginPath(); g.moveTo(X - q * 0.7, y); g.lineTo(X, y + q * 0.6); g.lineTo(X + q * 0.7, y); g.stroke(); } g.globalAlpha = 1; } // pull this way
      if (v.myTurn) pullBand(g, c, b);
      shade(g, c, b.x, b.y, P.BALL * 1.2, 0.3); ball(g, c, b);
      if (v.ballsLeft === 2) ball(g, c, { x: 0.12, y: b.y, z: P.BALL }); // the second ball waits on the table
    }
    ui.shown = { cups: cups.map((o) => o.id), side, ball: a && a.after < 0 ? { ...a.sim.ball } : null };
    if (drops) { cancelAnimationFrame(ui.arriveRaf); ui.arriveRaf = requestAnimationFrame(draw); }
  }

  // ---- the rows round the table ----

  /** A rack in small: the triangle it began as, with the cups that are left filled in. */
  function rackHTML(v, s) {
    const n = s.cups.length, all = v.extra ? 3 : v.size, rows = all === 10 ? [4, 3, 2, 1] : all === 6 ? [3, 2, 1] : [2, 1]; let i = 0;
    return `<span class="cu-rack" aria-hidden="true">${rows.map((k) => `<span>${Array.from({ length: k }, () => `<i class="${i++ < n ? 'on' : ''}"></i>`).join('')}</span>`).join('')}</span>`;
  }
  function sidesHTML(v) {
    const s = ui.anim && ui.anim.before ? ui.anim.before : v, pick = v.canPick && canThrow();
    return `<div class="cu-sides n${v.sides.length}">${s.sides.map((o, i) => {
      const turn = s.phase === 'playing' && s.side === i, won = s.phase === 'gameOver' && s.winner === i, aimed = s.at === i, may = pick && i !== v.side && !o.out;
      const who = v.players.filter((p) => p.side === i).map((p) => `<b class="${turn && s.turn === p.seat ? 'up' : ''}">${esc(p.name)}${p.seat === v.me ? ' (you)' : ''}</b>`).join('');
      const text = o.out ? 'Out' : `${o.cups.length} ${o.cups.length === 1 ? 'cup' : 'cups'}`, inner = `${rackHTML(v, o)}<span class="cu-who">${who}<small>${text}${aimed && s.phase === 'playing' ? ' · target' : ''}</small></span>`;
      const cls = `cu-side${turn ? ' turn' : ''}${won ? ' won' : ''}${o.out ? ' out' : ''}${aimed ? ' at' : ''}`, style = `style="--c:${SIDES[i][0]}"`;
      return may ? `<button class="${cls}" ${style} data-cu-at="${i}" aria-pressed="${aimed}" aria-label="Throw at the cups of ${esc(o.name)}, ${text}">${inner}</button>` : `<div class="${cls}" ${style}>${inner}</div>`;
    }).join('')}</div>`;
  }

  function endText(v) {
    if (v.draw) return 'A draw: the throw limit was reached';
    const w = v.sides[v.winner], many = v.players.filter((p) => p.side === v.winner).length > 1;
    if (v.reason === 'resignation') return `${w.name} won: the others resigned`;
    return `${w.name} ${many ? 'win' : 'wins'} with ${w.cups.length} ${w.cups.length === 1 ? 'cup' : 'cups'} left`;
  }
  function guidance(v) {
    if (ui.anim) return `${esc(v.players[ui.anim.shot.seat].name)} throws…`;
    if (v.phase === 'gameOver') return esc(endText(v));
    if (v.myTurn && ui.sentSeq === v.seq) return 'Away it goes…';
    const name = esc(v.players[v.turn].name), foe = esc(v.sides[v.at].name);
    const balls = v.last ? 'one last chance, until a miss' : v.ballsLeft === 2 ? 'two balls' : 'one ball';
    if (v.myTurn) return v.last ? 'One last chance! Throw until you miss' : `Your throw, ${balls}: pull back and let go`;
    return v.me < 0 || v.at !== v.mySide ? `${name} throws at ${foe}'s cups, ${balls}` : `${name} throws at your cups, ${balls}`;
  }

  function overlayHTML(v) {
    if (v.phase !== 'gameOver' || ui.anim) return '';
    const title = v.draw ? 'A draw' : v.winner === v.mySide ? 'You won!' : `${esc(v.sides[v.winner].name)} won`;
    return `<div class="overlay"><div class="sheet"><h2>${title}</h2><p class="hint" style="text-align:left">${esc(endText(v))}.</p>
      <div class="row" style="margin-top:12px">${ui.ctx.isHost ? '<button class="btn" data-cu="again">Play again</button>' : '<span class="hint">Waiting for the host to start another game</span>'}<button class="btn ghost" data-cu="leave">Leave table</button></div></div></div>`;
  }

  const textOf = (key) => { const n = ui.aim[key], p = Math.round(Math.abs(n) * 100); return key === 'power' ? `${p}%` : key === 'arc' ? (n < -0.6 ? 'Flat' : n < -0.15 ? 'Low' : n <= 0.15 ? 'Medium' : n <= 0.6 ? 'High' : 'Lob') : p < 2 ? 'Middle' : `${p}% ${n < 0 ? 'left' : 'right'}`; };
  function controlsHTML(v) {
    if (v.me < 0 || v.phase !== 'playing') return '';
    const dis = canThrow() ? '' : ' disabled', row = (key, label, min) => `<label class="cu-line"><span>${label}</span><input type="range" data-cu-in="${key}" min="${min}" max="100" step="1" value="${Math.round(ui.aim[key] * 100)}" aria-valuetext="${textOf(key)}"${dis}><output data-out="${key}">${textOf(key)}</output></label>`;
    return `<div class="cu-controls">${row('arc', 'Arc', -100)}<button class="btn ghost small cu-close" data-cu="rerack"${v.myTurn && v.canClose && canThrow() ? '' : ' disabled'}>Close up cups</button>
      <div class="cu-keys" role="group" aria-label="Throw without dragging">${row('x', 'Aim', -100)}${row('power', 'Power', 0)}<button class="btn" data-cu="throw"${dis}>Throw</button></div></div>`;
  }

  /** What to say over the table when a throw has ended. */
  function callOf(v, s) {
    if (s.extra) return ['Both cleared! Three cups each', true];
    if (s.cleared) return v.phase === 'gameOver' ? ['The last cup!', true] : v.last ? ['Last cup! One last chance', true] : ['Rack cleared!', true];
    if (s.back) return [s.bounced ? 'Two cups, and balls back!' : 'Balls back!', true];
    if (s.bounced) return [s.down.length > 1 ? 'Off the table: two cups!' : 'Off the table!', true];
    if (s.cup !== null) return ['In!', false];
    return [s.last ? 'Missed: out!' : s.rim ? 'Off the rim' : 'Missed', false];
  }

  // ---- playing a throw ----

  const boardKeyOf = (v, ctx) => `${ctx && ctx.room ? ctx.room.code : ''}|${v.phase}|${v.seq}|${v.turn}`;

  function react(v, ctx, before) {
    const tableKey = ctx && ctx.room ? ctx.room.code : '';
    if (ui.animTable !== tableKey) { ui.animTable = tableKey; ui.anim = null; ui.seq = null; ui.sentSeq = null; ui.call = null; ui.peer = null; before = null; }
    const s = v.shot, snd = window.CardTable.sound;
    if (ui.seq === null) { ui.seq = v.seq; return; }
    if (!s || s.seq === ui.seq) { if (v.seq < ui.seq) { ui.anim = null; ui.sentSeq = null; } ui.seq = v.seq; return; }
    ui.seq = v.seq; ui.sentSeq = null; ui.note = '';
    const still = reduced() || document.hidden || s.start.v !== P.VERSION;
    if (v.phase === 'gameOver' && snd) {
      const sound = v.draw || v.me < 0 ? 'round' : v.winner === v.mySide ? 'win' : 'lose';
      setTimeout(() => { if (ui.animTable === tableKey && ui.root && ui.root.isConnected) snd.play(sound); }, still ? 300 : s.ms * SLOW + TAIL);
    }
    if (still) { say(callOf(v, s)); if (snd) snd.play(s.cup !== null ? 'plop' : 'mismatch'); return; }
    ui.anim = { shot: s, sim: P.create(s.start, s.cups), before, t0: null, after: -1, near: 0, rise: 0, heard: 0, end: null, drops: null };
    if (snd) snd.play('toss');
    const mine = ui.anim, step = (now) => { if (ui.anim !== mine) return; if (!ui.canvas || !ui.canvas.isConnected) { ui.anim = null; return; } if (frame(now, mine)) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  }

  function say([text, big]) {
    clearTimeout(ui.callTimer); ui.call = { text, big };
    const el = ui.root && ui.root.querySelector('.cu-call'); if (el) { el.textContent = text; el.classList.toggle('big', big); el.hidden = false; }
    ui.callTimer = setTimeout(() => { ui.call = null; const q = ui.root && ui.root.querySelector('.cu-call'); if (q) q.hidden = true; }, 1500);
  }

  function frame(now, a) {
    if (a.t0 === null) a.t0 = now;
    const sim = a.sim, snd = window.CardTable.sound; let t = (now - a.t0) / 1000 / SLOW, n = 0;
    if (a.after < 0) {
      while (!sim.done && sim.t < t && n++ < 24) sim.step();
      if (n > 24) { t = sim.t; a.t0 = now - t * 1000 * SLOW; } // a slow phone plays the throw slower, not in jumps
      a.near = ease(clamp((sim.ball.y - 0.5) / 1.6, 0, 1));
      const cv = ui.canvas, c = camera(cv.clientWidth, cv.clientHeight, a.near, 0), [, Y] = at(c, sim.ball.x, sim.ball.y, sim.ball.z), want = Math.max(0, 26 - Y); a.rise += (want - a.rise) * (want > a.rise ? 0.5 : 0.25); // looks up after a lob
      for (; a.heard < sim.events.length; a.heard++) { const e = sim.events[a.heard]; if (snd && e.kind !== P.IN) snd.play(e.kind === P.TABLE_HIT ? 'bounce' : 'rim', e.speed * 0.5); }
      if (sim.done) {
        a.after = 0; a.done = now; a.end = { ...sim.ball }; say(callOf(ui.v, a.shot));
        if (a.shot.cup !== null) {
          if (snd) snd.play(a.shot.bounced || a.shot.back || a.shot.cleared ? 'plop2' : 'plop');
          if (navigator.vibrate) { try { navigator.vibrate(a.shot.bounced ? [18, 40, 30] : 18); } catch (e) { /* not allowed */ } }
          const o = a.shot.cups.find((q) => q.id === a.shot.cup); a.drops = Array.from({ length: 11 }, (_, i) => ({ x: o.x, y: o.y - 0.01, z: P.CUP.h, vx: (i - 5) * 0.075, vz: 1 + ((i * 7) % 5) * 0.24, r: 0.006 + (i % 3) * 0.003, c: i % 3 ? '#ffd94a' : '#fff3b8' }));
        }
      }
    } else {
      a.after = now - a.done; a.rise *= 0.8;
      const out = a.shot.cup === null ? 520 : TAIL; a.near = 1 - ease(clamp((a.after - out + 420) / 420, 0, 1));
      if (a.after >= out) { ui.anim = null; if (ui.v.at !== a.shot.at || a.shot.extra) ui.arrive = performance.now(); ui.ctx.rerender(); return false; }
    }
    draw(); return true;
  }

  function render(root, v, ctx) {
    const before = ui.v && ui.v.game === 'cuppong' ? ui.v : null;
    ui.ctx = ctx; ui.root = root; ui.v = v;
    // a drag survives a redraw that leaves its table as it was: the redraw waits for the pointer to let go
    if (ui.drag && ui.drag.key === boardKeyOf(v, ctx)) { ui.deferred = { ctx }; return; }
    ui.drag = null; ui.deferred = null;
    react(v, ctx, before);
    if (before && !ui.anim && before.seq === v.seq && before.at !== v.at && !reduced()) ui.arrive = performance.now();
    if (ui.resignArmed && ui.armKey !== boardKeyOf(v, ctx)) ui.resignArmed = false;
    const seated = v.phase === 'playing' && v.me >= 0 && !v.sides[v.mySide].out;
    root.innerHTML = `<div class="wz cuppong-game" data-game="cuppong" data-anim="${ui.anim ? '1' : '0'}">
      <div class="wz-top"><div class="wz-round"><b>${esc(v.name)}</b><span class="label"> · ${v.extra ? 'extra cups' : `${v.size} cups`}</span></div>
        ${CardTable.toolbarSeed(`<button class="btn ghost small" data-cu="rules">Rules</button>${seated ? `<button class="btn ghost small" data-cu="resign">${ui.resignArmed ? 'Tap again to resign' : 'Resign'}</button>` : ''}`, 'cu')}</div>
      ${sidesHTML(v)}
      <div class="cu-stage"><p class="cu-call${ui.call && ui.call.big ? ' big' : ''}" role="status"${ui.call ? '' : ' hidden'}>${esc(ui.call ? ui.call.text : '')}</p></div>
      <div class="wz-status ${canThrow() ? 'mine' : ''}"><span>${ui.note && canThrow() ? esc(ui.note) : guidance(v)}</span></div>
      ${controlsHTML(v)}
      ${overlayHTML(v)}</div>`;
    if (!ui.canvas) { ui.canvas = document.createElement('canvas'); ui.canvas.className = 'cu-canvas'; ui.canvas.setAttribute('role', 'img'); }
    ui.canvas.setAttribute('aria-label', v.at === null ? 'The table' : `${v.sides[v.at].cups.length} cups at the far end of the table`);
    root.querySelector('.cu-stage').prepend(ui.canvas); draw();
    root.onclick = onClick; root.oninput = onInput; root.onpointerdown = onDown; root.onpointermove = onMove; root.onpointerup = onUp; root.onpointercancel = onCancel; root.onlostpointercapture = onCancel;
  }
  if (window.ResizeObserver) { let last = null; const ro = new ResizeObserver(() => draw()); new MutationObserver(() => { if (ui.canvas && ui.canvas !== last) { last = ui.canvas; ro.observe(last); } }).observe(document.body, { childList: true, subtree: true }); }

  // ---- throwing ----

  function syncAim() {
    const root = ui.root; if (!root) return;
    for (const key of ['x', 'power', 'arc']) { const i = root.querySelector(`[data-cu-in="${key}"]`), o = root.querySelector(`[data-out="${key}"]`); if (i) { if (document.activeElement !== i) i.value = String(Math.round(ui.aim[key] * 100)); i.setAttribute('aria-valuetext', textOf(key)); } if (o) o.textContent = textOf(key); }
    if (!ui.painting) { ui.painting = true; requestAnimationFrame(() => { ui.painting = false; draw(); }); }
  }
  function onInput(e) { const el = e.target.closest && e.target.closest('[data-cu-in]'), n = el ? Number(el.value) / 100 : NaN; if (!canThrow() || !Number.isFinite(n)) return; ui.aim[el.dataset.cuIn] = clamp(n, el.dataset.cuIn === 'power' ? 0 : -1, 1); ui.lining = boardKeyOf(ui.v, ui.ctx); syncAim(); tell(true); }

  function pullOf(d, e) {
    const down = e.clientY - d.from[1], side = e.clientX - d.from[0]; if (down < PULL[0]) return null;
    const full = Math.min(PULL[2], ui.canvas.clientHeight * PULL[1]);
    return { power: clamp((down - PULL[0]) / (full - PULL[0]), 0.01, 1), x: clamp(-side / SIDE, -1, 1) };
  }
  function onDown(e) {
    if (e.target !== ui.canvas || !canThrow() || e.button !== 0 || ui.drag) return;
    ui.drag = { id: e.pointerId, from: [e.clientX, e.clientY], power: 0, was: { ...ui.aim }, key: boardKeyOf(ui.v, ui.ctx) };
    try { ui.canvas.setPointerCapture(e.pointerId); } catch (err) { /* the pointer may already be gone */ }
  }
  function onMove(e) {
    const d = ui.drag; if (!d || e.pointerId !== d.id) return;
    const p = pullOf(d, e); d.power = p ? p.power : 0; Object.assign(ui.aim, p || { x: d.was.x, power: d.was.power }); syncAim(); tell(true);
  }
  function onUp(e) {
    const d = ui.drag; if (!d || e.pointerId !== d.id) return;
    const p = pullOf(d, e); ui.drag = null;
    if (p) { Object.assign(ui.aim, p); fire(); } else { Object.assign(ui.aim, d.was); if (Math.hypot(e.clientX - d.from[0], e.clientY - d.from[1]) > 5 || e.type === 'pointerup') note('Pull back further, then let go'); }
    syncAim(); flush();
  }
  function onCancel(e) { const d = ui.drag; if (!d || (e && e.pointerId !== d.id)) return; ui.drag = null; Object.assign(ui.aim, d.was); syncAim(); tell(true); flush(); }
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && ui.drag) onCancel(null); });
  function flush() { const d = ui.deferred; if (d) { ui.deferred = null; d.ctx.rerender(); } }
  function note(text) { ui.note = text; const el = ui.root && ui.root.querySelector('.wz-status span'); if (el) el.textContent = text; }

  /** Shows the others where this player is aiming, at most ten times a second and always the last place. */
  function tell(on) {
    const send = window.CardTable.sendAim; if (!send || !canThrow()) return;
    clearTimeout(ui.tellTimer);
    const go = () => { if (!canThrow()) return; ui.told = Date.now(); const a = ui.aim; send({ on, seq: ui.v.seq, x: a.x, angle: 0, power: a.power, hook: a.arc }); };
    const wait = 100 - (Date.now() - (ui.told || 0));
    if (wait <= 0) go(); else ui.tellTimer = setTimeout(go, wait);
  }
  /** Another player's aim arrived (app.js). Other games listen for the same message, so whoever listened before still hears it. */
  const heardBefore = window.CardTable.onAim;
  window.CardTable.onAim = (m) => { if (heardBefore) heardBefore(m); if (!ui.v || !ui.root || !ui.root.isConnected) return; ui.peer = m; if (!ui.anim && peerAim(ui.v)) draw(); };

  /** Sends the aim as a throw, once. It names the table it was meant for, so a duplicate is refused by the server. */
  function fire() {
    const v = ui.v, ctx = ui.ctx; if (!canThrow() || !ctx) return;
    clearTimeout(ui.tellTimer); ui.sentSeq = v.seq; ui.note = ''; clearTimeout(ui.sentTimer);
    ui.sentTimer = setTimeout(() => { if (ui.sentSeq === v.seq && ui.v && ui.v.seq === v.seq) { ui.sentSeq = null; if (ui.ctx) ui.ctx.rerender(); } }, 2500); // a refused throw: try again
    const a = ui.aim; ctx.act({ type: 'throw', x: a.x, power: a.power, arc: a.arc, seq: v.seq }); ctx.rerender();
  }

  function onClick(e) {
    const el = e.target.closest('[data-cu], [data-cu-at]'), v = ui.v, ctx = ui.ctx; if (!el || !v || !ctx) return;
    if (el.dataset.cuAt !== undefined) { if (canThrow() && Number(el.dataset.cuAt) !== v.at) ctx.act({ type: 'target', side: Number(el.dataset.cuAt), seq: v.seq }); return; }
    switch (el.dataset.cu) {
      case 'rules': ctx.showRules(); break;
      case 'again': ctx.rematch(); break;
      case 'leave': ui.resignArmed = false; ctx.leave(); break;
      case 'throw': fire(); break;
      case 'rerack': if (canThrow() && v.canClose) { ui.arrive = reduced() ? null : performance.now(); ctx.act({ type: 'rerack', seq: v.seq }); } break;
      case 'resign':
        if (!ui.resignArmed) { ui.resignArmed = true; ui.armKey = boardKeyOf(v, ctx); ctx.rerender(); break; }
        ui.resignArmed = false; ctx.act({ type: 'resign' }); break;
    }
  }

  window.CupPongTable = { shown: () => ui.shown, aim: () => ({ ...ui.aim }), playing: () => !!ui.anim }; // for the browser tests: what the canvas shows now
  window.CardTable.register('cuppong', { render });
})();
