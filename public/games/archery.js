/* Archery (games/archery): the field on a canvas, and shooting by pulling back, aiming and letting go (steady-aim.js). Styles in archery.css and
 * steady-aim.css. The bow is drawn as far as the hand pulls (or, with a key, while it is held); the sight says where the arrow would go without any wind. The server says where
 * the arrow struck, and the page flies it there. */
(() => {
  'use strict';
  const { esc } = window.CardTable, TAU = 2 * Math.PI;
  const COLOURS = ['#1d4ed8', '#e23a1e', '#0f8a5a', '#7a3fd1', '#e07a12', '#0b8a9a'], RINGS = ['#fff', '#fff', '#23253a', '#23253a', '#1d4ed8', '#1d4ed8', '#d8351a', '#d8351a', '#f9c846', '#f9c846'];
  const FLIGHT = 700, DRAW_MS = 900, LIMIT = 2.2, PUSH = 0.085;
  const ui = { ctx: null, v: null, root: null, canvas: null, seq: null, anim: null, sentSeq: null, peer: null, call: null, note: '', resignArmed: false, table: '' };
  const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
  const reduced = () => !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const play = (n, p) => { const s = window.CardTable.sound; if (s) s.play(n, p); };
  const canShoot = () => { const v = ui.v; return !!(v && v.phase === 'playing' && v.myTurn && !ui.anim && ui.sentSeq !== v.seq && !(ui.ctx.room && ui.ctx.room.paused) && !ui.ctx.gate); };
  const keyOf = (v, ctx) => `${ctx && ctx.room ? ctx.room.code : ''}|${v.phase}|${v.seq}`;
  const drawOf = (a) => { if (a.pull !== null && a.pull !== undefined) return a.pull; const p = clamp(a.held / DRAW_MS, 0, 1); return p * (2 - p); };
  const tell = window.SteadyAim.teller(LIMIT, () => ui.v.seq, () => ui.v && ui.v.myTurn);
  const aim = window.SteadyAim({
    style: 'pull', can: canShoot, key: () => (ui.v ? keyOf(ui.v, ui.ctx) : ''), limit: LIMIT, sway: 0.045, tire: 4, min: 260, short: 'Pull further back until the ring is full, then let go', full: () => { if (navigator.vibrate) { try { navigator.vibrate(10); } catch (e) { /* not allowed */ } } play('tick'); status(); },
    at(px, py) { const r = ui.canvas.getBoundingClientRect(), c = scene(r.width, r.height); return { x: (px - r.left - c.x) / c.R, y: (py - r.top - c.y) / c.R }; },
    paint: () => paint(), note: (t) => note(t), tell: (on) => tell(on, aim.now(), drawOf(aim.now())), start: () => play('string'), done: () => flush(),
    fire(s) { const v = ui.v; ui.sentSeq = v.seq; ui.note = ''; clearTimeout(ui.sentTimer); ui.sentTimer = setTimeout(() => { if (ui.sentSeq === v.seq && ui.v.seq === v.seq) { ui.sentSeq = null; ui.ctx.rerender(); } }, 2500); ui.ctx.act({ type: 'shoot', x: s.x, y: s.y, draw: Math.max(0.3, drawOf(s)), seq: v.seq }); play('loose'); paint(); status(); },
  });

  // ---- the field ----
  /** Where the target stands and how large its face looks, `R` pixels from the middle to the edge. */
  function scene(w, h, metres = shownMetres()) { const big = Math.min(w * 0.37, h * 0.3, 210), R = big * (30 + 16) / (metres + 16); return { w, h, x: w / 2, y: Math.max(h * 0.4, R + 58), R, ground: Math.max(h * 0.4, R + 58) + R * 1.75, k: R / big }; }
  const shownMetres = () => (ui.anim && ui.v.shot && ui.v.shot.metres) || (ui.v ? (ui.v.old && ui.v.shot && ui.hold ? ui.v.shot.metres : ui.v.metres) : 30);
  const shownWind = () => (ui.anim && ui.v.shot && ui.v.shot.wind) || ui.v.wind;
  function circle(g, x, y, r, fill) { g.fillStyle = fill; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill(); }
  function tree(g, x, y, s, kind) { g.fillStyle = '#9a6a38'; g.fillRect(x - s * 0.06, y - s * 0.3, s * 0.12, s * 0.3); if (kind) circle(g, x, y - s * 0.62, s * 0.4, '#2d5a47'); else { g.fillStyle = '#37705a'; g.beginPath(); g.moveTo(x, y - s * 1.15); g.lineTo(x + s * 0.36, y - s * 0.22); g.lineTo(x - s * 0.36, y - s * 0.22); g.closePath(); g.fill(); } }
  function field(g, c, t) {
    const { w, h } = c, hor = c.ground - c.R * 0.75 - 18;
    g.fillStyle = '#a9d2f3'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#fff'; for (const [x, y, s] of [[0.16, 0.3, 26], [0.8, 0.22, 34], [0.62, 0.42, 20]]) for (const [dx, r] of [[-0.8, 0.5], [0, 0.75], [0.8, 0.5]]) { g.beginPath(); g.arc(x * w + dx * s, y * hor, r * s, 0, TAU); g.fill(); }
    g.fillStyle = '#6fae86'; g.beginPath(); g.moveTo(0, hor); g.quadraticCurveTo(w * 0.25, hor - 46, w * 0.55, hor - 8); g.quadraticCurveTo(w * 0.8, hor - 40, w, hor - 14); g.lineTo(w, hor + 4); g.lineTo(0, hor + 4); g.closePath(); g.fill();
    for (const [x, s, q] of [[0.05, 58, 1], [0.16, 74, 0], [0.86, 80, 0], [0.96, 60, 1], [0.27, 44, 1], [0.76, 46, 1]]) tree(g, x * w, hor + 4, s, q);
    g.fillStyle = '#4b8f6d'; g.fillRect(0, hor, w, h - hor);
    g.fillStyle = '#5a9f7b'; for (let i = -5; i < 6; i += 2) { g.beginPath(); g.moveTo(c.x + i * 26, hor); g.lineTo(c.x + (i + 1) * 26, hor); g.lineTo(c.x + (i + 1) * w * 0.3, h); g.lineTo(c.x + i * w * 0.3, h); g.closePath(); g.fill(); } // mown stripes that run to the target
    // the flag, beside the target
    const wind = shownWind(), fx = c.x + Math.min(w * 0.42, c.R * 1.2 + 44), fy = c.ground, top = Math.max(64, c.y - c.R * 0.9), n = Math.abs(wind.x), dir = Math.sign(wind.x) || 1, len = 12 + n * 5.5, flap = reduced() ? 0 : Math.sin(t / 190) * 3, sag = Math.max(0, 15 - n * 2.4);
    g.strokeStyle = '#edc38f'; g.lineWidth = 5; g.lineCap = 'round'; g.beginPath(); g.moveTo(fx, fy); g.lineTo(fx, top); g.stroke();
    if (ui.v.windy) { const fl = fx + dir * len > w - 4 || fx + dir * len < 4 ? Math.max(12, w - 6 - fx) : len; g.fillStyle = '#d8351a'; g.beginPath(); g.moveTo(fx, top + 2); g.quadraticCurveTo(fx + dir * fl * 0.5, top + 2 + flap + sag * 0.4, fx + dir * fl, top + 12 + sag - wind.y * -1.5); g.quadraticCurveTo(fx + dir * fl * 0.5, top + 18 - flap + sag * 0.6, fx, top + 22); g.closePath(); g.fill(); }
  }
  function target(g, c) {
    const { x, y, R } = c; g.lineCap = 'round';
    g.fillStyle = 'rgba(22,24,43,.22)'; g.beginPath(); g.ellipse(x + R * 0.12, c.ground, R * 1.15, R * 0.13, 0, 0, TAU); g.fill();
    g.strokeStyle = '#9a6a38'; g.lineWidth = Math.max(4, R * 0.11); for (const s of [-1, 1]) { g.beginPath(); g.moveTo(x + s * R * 0.35, y); g.lineTo(x + s * R * 0.85, c.ground); g.stroke(); }
    circle(g, x + R * 0.03, y + R * 0.06, R * 1.17, '#9a6a38'); circle(g, x, y, R * 1.17, '#edc38f');
    RINGS.forEach((col, i) => circle(g, x, y, R * (1 - i / 10), col));
    g.lineWidth = Math.max(0.6, R * 0.006); for (let i = 0; i < 10; i++) { g.strokeStyle = i === 2 || i === 3 ? '#8a8fa8' : 'rgba(22,24,43,.55)'; g.beginPath(); g.arc(x, y, R * (1 - i / 10), 0, TAU); g.stroke(); }
    g.beginPath(); g.arc(x, y, R * 0.05, 0, TAU); g.stroke();
  }
  /** An arrow: from its point (x, y) back along (dx, dy), `len` long. */
  function arrow(g, x, y, dx, dy, len, thick, colour) {
    const d = Math.hypot(dx, dy) || 1, ux = dx / d, uy = dy / d, ex = x + ux * len, ey = y + uy * len; g.lineCap = 'round';
    g.strokeStyle = '#16182b'; g.lineWidth = thick * 1.9; g.beginPath(); g.moveTo(x, y); g.lineTo(ex, ey); g.stroke(); g.strokeStyle = '#edc38f'; g.lineWidth = thick; g.beginPath(); g.moveTo(x, y); g.lineTo(ex, ey); g.stroke();
    g.strokeStyle = colour; g.lineWidth = thick * 3; g.lineCap = 'butt'; g.beginPath(); g.moveTo(x + ux * len * 0.72, y + uy * len * 0.72); g.lineTo(ex, ey); g.stroke(); g.strokeStyle = '#fff'; g.lineWidth = thick; g.beginPath(); g.moveTo(x + ux * len * 0.72, y + uy * len * 0.72); g.lineTo(ex, ey); g.stroke();
  }
  function stuck(g, c, a, colour) { const X = c.x + a.x * c.R, Y = Math.min(c.y + a.y * c.R, c.h - 70), s = 0.55 + c.k * 0.45; g.fillStyle = 'rgba(22,24,43,.35)'; g.beginPath(); g.ellipse(X + 3, Y + 3, 4, 2.5, 0.6, 0, TAU); g.fill(); arrow(g, X, Y, 0.35, 1, 30 * s, 2.4 * s, colour); }
  /** The bow from above, at the front of the stage, turned towards the sight and drawn by `d`. */
  function bow(g, c, at, d, colour, loaded) {
    const bx = c.w / 2, by = c.h - Math.min(94, c.h * 0.24), span = Math.min(c.w * 0.34, 150), a = Math.atan2(at.x - bx, by - at.y), pull = d * 46, curve = 26 + d * 14;
    g.save(); g.translate(bx, by); g.rotate(clamp(a, -0.7, 0.7)); g.lineCap = 'round'; g.lineJoin = 'round';
    g.strokeStyle = 'rgba(22,24,43,.25)'; g.lineWidth = 11; g.beginPath(); g.moveTo(-span + d * 12, curve + 6); g.quadraticCurveTo(0, -curve + 10, span - d * 12, curve + 6); g.stroke();
    g.strokeStyle = '#fff'; g.lineWidth = 2.2; g.beginPath(); g.moveTo(-span + d * 12, curve); g.lineTo(0, curve + pull); g.lineTo(span - d * 12, curve); g.stroke();
    g.strokeStyle = '#9a6a38'; g.lineWidth = 11; g.beginPath(); g.moveTo(-span + d * 12, curve); g.quadraticCurveTo(0, -curve - 4, span - d * 12, curve); g.stroke(); g.strokeStyle = '#edc38f'; g.lineWidth = 6; g.stroke();
    if (loaded) arrow(g, 0, -46 + pull, 0, 1, 72 + curve - 26, 3.6, colour);
    g.strokeStyle = colour; g.lineWidth = 14; g.beginPath(); g.moveTo(-13, 1); g.lineTo(13, 1); g.stroke(); g.restore();
  }
  /** The arrows still to shoot after the one on the string, standing beside the archer. */
  function quiver(g, c, n, colour) { const x = c.w - 26, y = c.h - 14; if (!n) return; g.fillStyle = 'rgba(22,24,43,.25)'; g.beginPath(); g.ellipse(x - (n - 1) * 9, y, 10 + n * 9, 5, 0, 0, TAU); g.fill(); for (let i = 0; i < n; i++) arrow(g, x - i * 18, y, 0.06 - i * 0.05, -1, 70, 3.4, colour); }
  /** Before the bow is touched: which way to pull. */
  function pullHint(g, c, t) { const x = c.w / 2 + 34, y = c.h - 52 + (reduced() ? 0 : Math.sin(t / 260) * 4); g.lineCap = g.lineJoin = 'round'; for (const [col, wd] of [['#16182b', 8], ['#f9c846', 4]]) { g.strokeStyle = col; g.lineWidth = wd; g.beginPath(); g.moveTo(x, y - 14); g.lineTo(x, y + 14); g.moveTo(x - 9, y + 5); g.lineTo(x, y + 14); g.lineTo(x + 9, y + 5); g.stroke(); } }
  function sight(g, x, y, d, ready, colour) {
    g.lineWidth = 7; g.strokeStyle = 'rgba(22,24,43,.55)'; g.beginPath(); g.arc(x, y, 19, 0, TAU); g.stroke(); g.lineWidth = 4; g.strokeStyle = 'rgba(255,255,255,.65)'; g.stroke();
    g.strokeStyle = ready ? '#f9c846' : '#fff'; g.beginPath(); g.arc(x, y, 19, -Math.PI / 2, -Math.PI / 2 + TAU * d); g.stroke();
    circle(g, x, y, 4.4, '#fff'); circle(g, x, y, 3, colour);
  }
  const peerAim = (v) => (ui.peer && ui.peer.on && !v.myTurn && v.phase === 'playing' && ui.peer.seq === v.seq && v.players[v.turn].id === ui.peer.id ? { x: ui.peer.x * LIMIT, y: (ui.peer.y || 0) * LIMIT, d: ui.peer.power } : null);

  function paint(now = performance.now()) {
    const cv = ui.canvas, v = ui.v; if (!cv || !v || !cv.isConnected) return;
    const w = cv.clientWidth, h = cv.clientHeight, dpr = Math.min(2.5, window.devicePixelRatio || 1); if (!w || !h) return;
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
    const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const c = scene(w, h), fly = ui.anim, s = v.shot; field(g, c, now); target(g, c);
    const list = fly ? v.stuck.slice(0, -1) : v.old && !ui.hold ? [] : v.stuck; for (const a of list) stuck(g, c, a, COLOURS[s ? s.seat : 0]);
    const seat = fly ? s.seat : v.turn, colour = COLOURS[seat === null ? 0 : seat], a = aim.now(), mine = canShoot() && (a.on || a.lined), p = mine ? { x: a.x, y: a.y, d: a.on ? drawOf(a) : 0 } : fly ? null : peerAim(v), at = p ? { x: c.x + p.x * c.R, y: c.y + p.y * c.R } : { x: c.x, y: c.y };
    if (v.phase === 'playing' || fly) quiver(g, c, fly ? v.arrowsEach - v.stuck.length : v.arrowsEach - v.arrows - 1, colour);
    if (canShoot() && !a.on) pullHint(g, c, now);
    if (fly) {
      const q = clamp((now - fly.t0) / FLIGHT, 0, 1), k = c.R * s.metres / 50 * PUSH, X = c.x + s.x * c.R, Y = Math.min(c.y + s.y * c.R, h - 70), px = s.wind.x * k, sx = w / 2, sy = h - Math.min(130, h * 0.32);
      const pos = (u) => { const e = 1 - (1 - u) * (1 - u); return [sx + (X - px - sx) * e + px * u * u, sy + (Y - sy) * e - Math.sin(Math.PI * u) * h * 0.1]; }, [x0, y0] = pos(q), [x1, y1] = pos(Math.max(0, q - 0.03)), z = 1 - q * 0.62 * (0.7 + 0.3 * c.k);
      bow(g, c, { x: X, y: Y }, 0, colour, false); arrow(g, x0, y0, q < 0.02 ? 0 : x1 - x0, q < 0.02 ? 1 : y1 - y0 + 0.01, 86 * z, 4 * z, colour);
    } else if (v.phase === 'playing') { bow(g, c, at, p ? p.d : 0, colour, ui.sentSeq !== v.seq || !v.myTurn); if (p) sight(g, at.x, at.y, p.d, p.d >= 0.999, colour); }
  }
  /** The flag moves in the wind and arrows fly: one loop while the field is on the screen. */
  function run() { if (ui.raf || reduced()) return; const step = (now) => { if (!ui.canvas || !ui.canvas.isConnected || ui.v.phase === 'gameOver' && !ui.anim) { ui.raf = 0; return; } if (!aim.now().on && (ui.anim || now - (ui.last || 0) > 48)) { ui.last = now; paint(now); } ui.raf = requestAnimationFrame(step); }; ui.raf = requestAnimationFrame(step); }

  // ---- the words round it ----
  function platesHTML(v) {
    const s = ui.anim && ui.anim.before ? ui.anim.before : v;
    return `<div class="sa-plates n${v.players.length}" style="--n:${v.players.length}">${s.players.map((p, i) => {
      const won = s.phase === 'gameOver' && s.winners.includes(i), last = v.mode === 'last', sub = p.out ? 'Out' : last ? 'this end' : !p.card.length ? 'no end yet' : v.players.length > 2 ? `last end ${p.card[p.card.length - 1]}` : `ends ${p.card.slice(-3).join(', ')}`;
      return `<div class="sa-plate${s.phase === 'playing' && s.turn === i ? ' turn' : ''}${won ? ' won' : ''}${p.out ? ' out' : ''}" style="--c:${COLOURS[i]}"><b>${esc(p.name)}${i === v.me ? ' (you)' : ''}</b><small>${sub}</small><strong>${last ? p.end : p.total}</strong></div>`;
    }).join('')}</div>`;
  }
  const ringCls = (n) => (n >= 9 ? 'r9' : n >= 7 ? 'r7' : n >= 5 ? 'r5' : n >= 3 ? 'r3' : '');
  function rowHTML(v) {
    const list = ui.anim ? v.stuck.slice(0, -1) : v.old && !ui.hold ? [] : v.stuck, who = v.old && ui.hold && v.shot ? v.players[v.shot.seat].name : '';
    return `<div class="sa-row">${Array.from({ length: v.arrowsEach }, (_, i) => (list[i] ? `<span class="sa-slot ${ringCls(list[i].points)}">${list[i].points || 'M'}</span>` : '<span class="sa-slot empty"></span>')).join('')}<span class="sa-sum">${list.length ? list.reduce((n, a) => n + a.points, 0) : ''}</span><span class="sa-tip">${who ? esc(who) : v.ends ? `End ${v.round} of ${v.ends}` : `End ${v.round}`}</span></div>`;
  }
  function windHTML(v) {
    if (!v.windy) return ''; const w = shownWind(), n = Math.abs(w.x), deg = Math.atan2(w.y, w.x) * 180 / Math.PI;
    return `<p class="ar-wind"><svg viewBox="0 0 26 26" aria-hidden="true"><g transform="rotate(${deg.toFixed(0)} 13 13)"><path d="M3 13h17M14 6l7 7-7 7" fill="none" stroke="#d8351a" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/></g></svg>Wind ${n} to the ${w.x < 0 ? 'left' : 'right'}</p>`;
  }
  function guidance(v) {
    if (ui.anim) return `${esc(v.players[v.shot.seat].name)} shoots…`;
    if (v.phase === 'gameOver') return esc(endText(v));
    if (v.myTurn && ui.sentSeq === v.seq) return 'Away it goes…';
    const nth = ['first', 'second', 'last'][v.arrows];
    if (v.myTurn && aim.now().pull === 1) return 'Aim, then let go';
    if (v.myTurn) return ui.note ? esc(ui.note) : v.arrows === 0 ? 'Your turn: pull back to draw the bow, aim, let go' : `Your ${nth} arrow${v.windy ? ', mind the wind' : ''}`;
    return `${esc(v.players[v.turn].name)} shoots the ${nth} arrow`;
  }
  const names = (v) => v.winners.map((i) => v.players[i].name).join(' and ');
  function endText(v) {
    if (v.reason === 'resignation') return `${names(v)} won: the others resigned`;
    if (v.mode === 'last') return `${names(v)} is the last archer standing`;
    return `${names(v)} ${v.winners.length > 1 ? 'share the win' : 'won'} with ${v.players[v.winners[0]].total} points`;
  }
  function overlayHTML(v) {
    if (v.phase !== 'gameOver' || ui.anim || ui.hold) return '';
    const mine = v.winners.includes(v.me), title = mine ? (v.winners.length > 1 ? 'You share the win!' : 'You won!') : `${esc(names(v))} won`;
    return `<div class="overlay"><div class="sheet"><h2>${title}</h2><p class="hint" style="text-align:left">${esc(endText(v))}.</p>
      <div class="row" style="margin-top:12px">${ui.ctx.isHost ? '<button class="btn" data-ar="again">Play again</button>' : '<span class="hint">Waiting for the host to start another game</span>'}<button class="btn ghost" data-ar="leave">Leave table</button></div></div></div>`;
  }
  function callOf(v, s) {
    if (s.outs !== null && s.outs !== undefined) return [`${v.players[s.outs].name} is out`, true];
    if (s.end && s.sum === 30) return ['Thirty! A perfect end', true];
    return s.points === 0 ? ['Missed', false] : s.inner ? ['Dead centre!', true] : s.points === 10 ? ['Ten!', true] : [String(s.points), false];
  }
  function say([text, big]) {
    clearTimeout(ui.callTimer); ui.call = { text, big };
    const el = ui.root && ui.root.querySelector('.sa-call'); if (el) { el.textContent = text; el.classList.toggle('big', big); el.hidden = false; }
    ui.callTimer = setTimeout(() => { ui.call = null; const q = ui.root && ui.root.querySelector('.sa-call'); if (q) q.hidden = true; }, 1300);
  }
  function status() { const el = ui.root && ui.root.querySelector('.wz-status span'); if (el) el.innerHTML = guidance(ui.v); }
  function note(t) { ui.note = t; status(); }

  function react(v, ctx, before) {
    const table = ctx && ctx.room ? ctx.room.code : '';
    if (ui.table !== table) { ui.table = table; ui.anim = null; ui.seq = null; ui.sentSeq = null; ui.call = null; ui.peer = null; ui.hold = false; before = null; }
    const s = v.shot;
    if (ui.seq === null || v.seq < ui.seq) { ui.seq = v.seq; ui.anim = null; ui.sentSeq = null; ui.hold = false; return; }
    if (!s || s.seq === ui.seq || s.resigned) { ui.seq = v.seq; return; }
    ui.seq = v.seq; ui.sentSeq = null; ui.note = ''; ui.hold = false; clearTimeout(ui.holdTimer); clearTimeout(ui.flight);
    const land = () => {
      ui.anim = null; if (!ui.root || !ui.root.isConnected || ui.table !== table) return;
      play(s.points ? (s.points >= 9 ? 'thud2' : 'thud') : 'mismatch'); if (navigator.vibrate) { try { navigator.vibrate(12); } catch (e) { /* not allowed */ } }
      if (ui.v.old || ui.v.phase === 'gameOver') { ui.hold = true; ui.holdTimer = setTimeout(() => { ui.hold = false; if (ui.v.phase === 'gameOver') play(ui.v.me < 0 ? 'round' : ui.v.winners.includes(ui.v.me) ? 'win' : 'lose'); if (ui.root.isConnected) ui.ctx.rerender(); }, 1000); } // the three arrows of an end can be looked at
      say(callOf(ui.v, s)); ui.ctx.rerender();
    };
    ui.anim = { before, t0: performance.now() };
    if (reduced() || document.hidden) { ui.anim.t0 -= FLIGHT; ui.flight = setTimeout(land, 0); return; }
    if (s.seat !== v.me) play('loose'); ui.flight = setTimeout(land, FLIGHT);
  }

  function render(root, v, ctx) {
    const before = ui.v && ui.v.game === 'archery' ? ui.v : null;
    ui.ctx = ctx; ui.root = root; ui.v = v;
    if (aim.holds() && canShoot()) { ui.deferred = true; return; }
    ui.deferred = false; react(v, ctx, before);
    if (ui.resignArmed && ui.armKey !== keyOf(v, ctx)) ui.resignArmed = false;
    const seated = v.phase === 'playing' && v.me >= 0 && !v.players[v.me].out, had = document.activeElement && document.activeElement.matches && document.activeElement.matches('[data-aim-key]');
    root.innerHTML = `<div class="wz sa-game ar-game" data-game="archery">
      <div class="wz-top"><div class="wz-round"><b>Archery</b><span class="label"> · ${v.mode === 'last' ? 'last archer standing' : `${v.ends} ends`}</span></div>
        ${CardTable.toolbarSeed(`<button class="btn ghost small" data-ar="rules">Rules</button>${seated ? `<button class="btn ghost small" data-ar="resign">${ui.resignArmed ? 'Tap again to resign' : 'Resign'}</button>` : ''}`, 'ar')}</div>
      ${platesHTML(v)}
      <div class="sa-stage" data-aim>${windHTML(v)}<p class="ar-far">${shownMetres()} metres</p><p class="sa-call${ui.call && ui.call.big ? ' big' : ''}" role="status"${ui.call ? '' : ' hidden'}>${esc(ui.call ? ui.call.text : '')}</p>${v.me >= 0 && v.phase === 'playing' ? `<button class="btn sa-key" data-aim-key aria-label="Shoot: move the sight with the arrow keys, hold the space bar to draw the bow, let go to shoot">Hold to shoot</button>` : ''}</div>
      ${rowHTML(v)}
      <div class="wz-status ${canShoot() ? 'mine' : ''}"><span>${guidance(v)}</span></div>
      ${overlayHTML(v)}</div>`;
    if (!ui.canvas) { ui.canvas = document.createElement('canvas'); ui.canvas.className = 'ar-canvas'; ui.canvas.setAttribute('role', 'img'); }
    ui.canvas.setAttribute('aria-label', `A target ${shownMetres()} metres away`);
    root.querySelector('.sa-stage').prepend(ui.canvas); paint(); run();
    aim.bind(root); root.onclick = onClick;
    if (had) { const k = root.querySelector('[data-aim-key]'); if (k) k.focus({ preventScroll: true }); }
  }
  function flush() { if (ui.deferred) { ui.deferred = false; ui.ctx.rerender(); } }
  if (window.ResizeObserver) { let last = null; const ro = new ResizeObserver(() => paint()); new MutationObserver(() => { if (ui.canvas && ui.canvas !== last) { last = ui.canvas; ro.observe(last); } }).observe(document.body, { childList: true, subtree: true }); }
  const heardBefore = window.CardTable.onAim;
  window.CardTable.onAim = (m) => { if (heardBefore) heardBefore(m); if (!ui.v || !ui.canvas || !ui.canvas.isConnected) return; ui.peer = m; if (!ui.anim) paint(); };

  function onClick(e) {
    if (e.target.closest('[data-aim-key]')) { aim.click(e); return; }
    const el = e.target.closest('[data-ar]'), v = ui.v, ctx = ui.ctx; if (!el || !v || !ctx) return;
    switch (el.dataset.ar) {
      case 'rules': ctx.showRules(); break;
      case 'again': ctx.rematch(); break;
      case 'leave': ui.resignArmed = false; ctx.leave(); break;
      case 'resign': if (!ui.resignArmed) { ui.resignArmed = true; ui.armKey = keyOf(v, ctx); ctx.rerender(); break; } ui.resignArmed = false; ctx.act({ type: 'resign' }); break;
    }
  }
  window.ArcheryTable = { playing: () => !!ui.anim, aim: () => aim.now() }; // for the browser tests
  window.CardTable.register('archery', { render });
})();
