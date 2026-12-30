/* Smash Bricks (games/smashbricks). Your board runs here, sixty ticks a second, from the same rules as the server (smashbricks-rules.js). Four
 * times a second the page sends where your bar went on each tick; the server makes the same steps and answers with your board as it stands
 * there, and the page goes on from that with the ticks the server has not seen yet. So the ball never waits for the line, and the server
 * still decides. The other boards are drawn from what the server sends and run on by themselves in between. Styles in smashbricks.css. */
(() => {
  'use strict';
  const { esc } = window.CardTable, R = window.SmashRules;
  const SEAT = ['#1d4ed8', '#e23a1e', '#0f8a5a', '#7a3fd1'];
  const BRICK = [null, ['#e23a1e', '#a92512'], ['#f6b100', '#b67f00'], ['#0f8a5a', '#0a6340'], ['#2f62ea', '#1437a0'], ['#8f55e0', '#5628a0'], ['#17a3b3', '#0b6d7d'], ['#a4afc8', '#6f7993']];
  const SEND_MS = 250, MOST = 60;
  const ui = { root: null, ctx: null, v: null, key: '', table: '', L: null, pend: [], base: 0, want: 500, go: false, keys: new Set(), raf: 0, sentAt: 0, bits: [], shake: 0, riv: [], rivAt: 0, seq: null, wasOver: false };
  const $ = (q) => (ui.root ? ui.root.querySelector(q) : null);
  const still = () => !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const heard = {}; const play = (n, p, gap = 45) => { const t = performance.now(), s = window.CardTable.sound; if (!s || t - (heard[n] || 0) < gap) return; heard[n] = t; s.play(n, p); };
  const mine = () => (ui.v && ui.v.me >= 0 ? ui.v.boards[ui.v.me] : null);
  const live = () => !!(ui.L && ui.v.phase === 'playing' && ui.v.running && !ui.L.out && !ui.ctx.gate && !(ui.ctx.room && ui.ctx.room.paused));

  // ---- the board ----
  function box(g, x, y, w, h, r, fill) { g.fillStyle = fill; g.beginPath(); g.roundRect(x, y, w, h, r); g.fill(); }
  function board(g, S, k, small) {
    const W = R.W * k, H = R.H * k; g.fillStyle = '#23253a'; g.fillRect(0, 0, W, H);
    if (!small) { g.fillStyle = '#292c44'; for (let c = 0; c < R.COLS; c += 2) g.fillRect(c * R.BW * k, 0, R.BW * k, H); }
    const gap = small ? 0.35 : 0.45;
    S.bricks.forEach((b, i) => {
      if (!b) return; const [face, edge] = BRICK[b % 10] || BRICK[7], x = (i % R.COLS) * R.BW * k + gap * k, y = (R.TOP + Math.floor(i / R.COLS) * R.BH) * k + gap * k, w = (R.BW - 2 * gap) * k, h = (R.BH - 2 * gap) * k;
      if (small) { g.fillStyle = face; g.fillRect(x, y, w, h); return; }
      box(g, x, y, w, h, 0.9 * k, edge); box(g, x, y, w, h - 0.8 * k, 0.9 * k, face); g.fillStyle = 'rgba(255,255,255,.28)'; g.fillRect(x + 1 * k, y + 0.55 * k, w - 2 * k, 0.5 * k);
      if (b > 10) { g.strokeStyle = '#fff'; g.lineWidth = (b > 20 ? 0.75 : 0.45) * k; g.strokeRect(x + 0.7 * k, y + 0.7 * k, w - 1.4 * k, h - 2.1 * k); }
    });
    for (const o of S.gifts) gift(g, o, k, small);
    const bw = R.barOf(S), bx = (S.x - bw / 2) * k, by = R.BAR_Y * k, bh = R.BAR_H * k;
    if (small) { g.fillStyle = '#edc38f'; g.fillRect(bx, by, bw * k, bh); } else { box(g, bx, by, bw * k, bh, bh / 2, '#9a6a38'); box(g, bx, by, bw * k, bh * 0.76, bh * 0.38, '#edc38f'); box(g, (S.x - 4) * k, by, 8 * k, bh * 0.76, 0, SEAT[ui.v.me < 0 ? 0 : ui.v.me]); }
    for (const b of S.wait > 0 && !S.out ? [{ x: S.x, y: R.BAR_Y - R.BALL }] : S.balls) { const r = R.BALL * k * (small ? 1.5 : 1); g.fillStyle = S.smash > 0 ? '#f9c846' : '#fff'; g.beginPath(); g.arc(b.x * k, b.y * k, r, 0, 7); g.fill(); if (!small) { g.fillStyle = S.smash > 0 ? '#d8351a' : '#c9cbd8'; g.beginPath(); g.arc(b.x * k + r * 0.25, b.y * k + r * 0.3, r * 0.55, 0, 7); g.fill(); } }
  }
  /** A gift that falls: a yellow token with a drawing of what it does. */
  function gift(g, o, k, small) {
    const x = o.x * k, y = o.y * k, r = 3.4 * k; g.fillStyle = '#b67f00'; g.beginPath(); g.arc(x, y + r * 0.14, r, 0, 7); g.fill(); g.fillStyle = '#f9c846'; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); if (small) return;
    g.strokeStyle = g.fillStyle = '#16182b'; g.lineWidth = r * 0.2; g.lineCap = g.lineJoin = 'round'; const L = (...p) => { g.beginPath(); p.forEach(([a, b], i) => (i ? g.lineTo(x + a * r, y + b * r) : g.moveTo(x + a * r, y + b * r))); g.stroke(); }, dot = (a, b, q) => { g.beginPath(); g.arc(x + a * r, y + b * r, q * r, 0, 7); g.fill(); };
    if (o.k === 'wide') { L([-0.6, 0], [0.6, 0]); L([-0.35, -0.26], [-0.62, 0], [-0.35, 0.26]); L([0.35, -0.26], [0.62, 0], [0.35, 0.26]); }
    else if (o.k === 'three') { dot(0, -0.36, 0.22); dot(-0.38, 0.26, 0.22); dot(0.38, 0.26, 0.22); }
    else if (o.k === 'slow') { g.beginPath(); g.arc(x, y, r * 0.58, 0, 7); g.stroke(); L([0, -0.34], [0, 0], [0.24, 0.16]); }
    else if (o.k === 'smash') { L([0, 0.6], [0, -0.55]); L([-0.4, -0.12], [0, -0.58], [0.4, -0.12]); }
    else { L([0, -0.45], [0, 0.45]); L([-0.45, 0], [0.45, 0]); }
  }
  function size(cv) { const w = cv.clientWidth, h = cv.clientHeight, d = Math.min(2.5, window.devicePixelRatio || 1); if (!w) return 0; if (cv.width !== Math.round(w * d) || cv.height !== Math.round(h * d)) { cv.width = Math.round(w * d); cv.height = Math.round(h * d); } return cv.width / R.W; }

  function draw(dt) {
    const v = ui.v, cv = $('.sb-canvas'), main = v.me >= 0 ? ui.L : ui.riv[0]; if (!cv || !main) return;
    const k = size(cv); if (!k) return; const g = cv.getContext('2d'); g.setTransform(1, 0, 0, 1, 0, 0); board(g, main, k, false);
    ui.bits = ui.bits.filter((b) => (b.t += dt) < 0.55); for (const b of ui.bits) { b.vy += 160 * dt; b.x += b.vx * dt; b.y += b.vy * dt; g.globalAlpha = 1 - b.t / 0.55; g.fillStyle = b.c; g.fillRect((b.x - 0.8) * k, (b.y - 0.8) * k, 1.6 * k, 1.6 * k); } g.globalAlpha = 1;
    for (const el of ui.root.querySelectorAll('[data-sb-board]')) { const S = ui.riv[Number(el.dataset.sbBoard)], q = S && size(el); if (q) { const c = el.getContext('2d'); c.setTransform(1, 0, 0, 1, 0, 0); board(c, S, q, true); } }
  }
  function figures() {
    const S = ui.v.me >= 0 ? ui.L : ui.riv[0]; if (!S) return; const set = (q, t) => { const el = $(q); if (el && el.textContent !== t) el.textContent = t; };
    set('.sb-points', String(S.points)); set('.sb-wall', ui.v.goal ? `${Math.min(ui.v.goal, S.wall + 1)} of ${ui.v.goal}` : String(S.wall + 1));
    const el = $('.sb-lives'); if (el && el.dataset.n !== String(S.lives)) { el.dataset.n = S.lives; el.innerHTML = Array.from({ length: Math.max(3, S.lives) }, (_, i) => `<i class="${i < S.lives ? '' : 'gone'}"></i>`).join(''); el.setAttribute('aria-label', `${S.lives} ${S.lives === 1 ? 'life' : 'lives'} left`); }
  }

  // ---- your board, ahead of the server ----
  function happen(e) {
    if (e.k === 'brick' || e.k === 'crack') {
      play(e.k === 'crack' ? 'rail' : 'clack', 0.35 + Math.min(0.8, (e.combo || 0) * 0.06));
      if (e.k === 'brick' && !still() && ui.bits.length < 90) { const x = (e.i % R.COLS + 0.5) * R.BW, y = R.TOP + (Math.floor(e.i / R.COLS) + 0.5) * R.BH, c = (BRICK[e.b] || BRICK[7])[0]; for (let i = 0; i < 5; i++) ui.bits.push({ x: x + (i - 2) * 1.7, y, vx: (i - 2) * 9, vy: -12 - (i * 7) % 20, t: 0, c }); }
      if (e.combo && e.combo % 12 === 0) call(`${e.combo} bricks with one return!`);
    } else if (e.k === 'bar') play('bounce', 0.5); else if (e.k === 'side') play('rim', 0.2, 90);
    else if (e.k === 'gift') { play('coin'); call({ wide: 'A wider bar', three: 'More balls', slow: 'Slower ball', smash: 'Straight through!', life: 'Another life' }[e.gift]); }
    else if (e.k === 'wall') { play('clear'); call('Wall down!'); } else if (e.k === 'lost') { play('splash'); buzz(); call(ui.L.lives === null ? 'Ball lost' : ui.L.lives === 1 ? 'Last life' : `${ui.L.lives} lives left`); } else if (e.k === 'out') { play('sink'); buzz(); }
  }
  const buzz = () => { if (navigator.vibrate) { try { navigator.vibrate(25); } catch (e) { /* not allowed */ } } };
  function call(text) { const el = $('.sb-call'); if (!el || !text) return; el.textContent = text; el.hidden = false; clearTimeout(ui.callTimer); ui.callTimer = setTimeout(() => { el.hidden = true; }, 1100); }

  function inputNow(dt) {
    if (ui.keys.size) { const dir = (ui.keys.has('ArrowRight') ? 1 : 0) - (ui.keys.has('ArrowLeft') ? 1 : 0); if (dir) ui.want = Math.max(0, Math.min(1000, ui.L.x * 10 + dir * 42)); }
    const x = Math.round(ui.want) + (ui.go ? R.LAUNCH : 0); ui.go = false; return x;
  }
  function frame(now) {
    ui.raf = 0; if (!ui.root || !ui.root.isConnected || !ui.root.querySelector('.sb-game') || ui.v.phase !== 'playing') return;
    const dt = Math.min(0.05, (now - (ui.last || now)) / 1000); ui.last = now;
    if (live()) {
      let n = Math.floor((now - ui.base) / R.TICK_MS) - ui.L.t;
      if (n > 12) { ui.base += (n - 1) * R.TICK_MS; n = 1; } // the page was asleep: it goes on from here, it does not rush
      for (; n > 0 && !ui.L.out; n--) { const x = inputNow(dt), ev = []; ui.pend.push(x); R.step(ui.L, x, ev); ev.forEach(happen); }
      if (now - ui.sentAt >= SEND_MS || ui.L.out) send(now);
    } else if (ui.L) ui.base = now - ui.L.t * R.TICK_MS;
    if (ui.v.running && !ui.ctx.gate) for (let i = 0; i < ui.riv.length; i++) if (i !== ui.v.me && ui.riv[i] && !ui.riv[i].out && ui.riv[i].ahead < 45) { const m = Math.max(0, Math.min(4, Math.floor((now - ui.rivAt) / R.TICK_MS) - ui.riv[i].ahead)); for (let q = 0; q < m; q++) { const S = ui.riv[i]; R.step(S, Math.round(S.x * 10), []); S.ahead += 1; } }
    draw(dt); figures(); run();
  }
  const run = () => { if (!ui.raf) ui.raf = requestAnimationFrame(frame); };
  /** Everything the server has not made yet, from its last tick on: a lost or trimmed message heals by itself. */
  function send(now) { if (!ui.pend.length) return; ui.sentAt = now; ui.ctx.act({ type: 'moves', t: ui.from, xs: ui.pend.slice(0, MOST) }); }

  /** A state from the server: your board starts again from it, with the ticks it has not seen. */
  function take(v) {
    const now = performance.now(); ui.riv = v.boards.map((b) => ({ ...R.copy(b), ahead: 0 })); ui.rivAt = now;
    const S = mine(); if (!S) return;
    const seen = ui.L ? S.t - ui.from : -1, was = seen > 0 && ui.pend[seen - 1] !== undefined ? (ui.pend[seen - 1] % R.LAUNCH) / 10 : null, half = R.barOf(S) / 2;
    const other = was !== null && Math.abs(Math.max(half, Math.min(R.W - half, was)) - S.x) > 4; // the table moved our bar, not we
    if (other) ui.want = S.x * 10;
    if (!ui.L || other || seen < 0 || seen > ui.pend.length) { ui.L = R.copy(S); ui.pend = []; ui.from = S.t; ui.base = now - S.t * R.TICK_MS; return; } // a new game, or the table played on without us
    ui.pend.splice(0, seen); ui.from = S.t; const L = R.copy(S); for (const x of ui.pend) R.step(L, x, []); ui.L = L;
  }

  // ---- the words round it ----
  function guidance(v) {
    if (v.phase === 'gameOver') return v.winner === null ? 'Game over' : v.winner === v.me ? 'You won!' : `${esc(v.players[v.winner].name)} won`;
    if (v.me < 0) return 'Watching: everybody plays at once';
    if (v.players[v.me].out) return 'You are out. The others play on';
    if (ui.said && performance.now() < ui.said.until) return ui.said.text;
    return ui.L && ui.L.wait > 0 ? 'Slide to move the bar, tap to let the ball go' : v.goal ? `Be the first to clear ${v.goal} walls` : v.players.length > 1 ? 'Keep the ball up longer than the others' : 'Keep the ball up and clear the wall';
  }
  function overlayHTML(v) {
    const solo = v.players.length === 1, me = v.players[v.me], title = v.endedEarly ? 'Game ended' : solo ? (v.winner === 0 ? 'All walls down!' : 'Game over') : v.winner === v.me ? 'You won!' : v.winner === null ? 'Game over' : `${esc(v.players[v.winner].name)} won`;
    const order = v.players.map((p, i) => ({ p, i })).sort((a, b) => (b.i === v.winner) - (a.i === v.winner) || a.p.out - b.p.out || b.p.wall - a.p.wall || b.p.points - a.p.points), secs = Math.round((v.goalMs || 0) / 1000);
    return `<div class="overlay"><div class="sheet"><h2>${title}</h2><p class="hint" style="text-align:left">${solo && me ? `${me.points} points, ${me.smashed} bricks` : v.reason === 'walls' ? `First through ${v.goal || 'all the'} walls, in ${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}` : 'The last one still playing wins'}.</p>
      <table class="sb-final"><thead><tr><th scope="col">Player</th><th scope="col">Walls</th><th scope="col">Points</th><th scope="col">Best run</th></tr></thead><tbody>${order.map(({ p, i }) => `<tr class="${i === v.winner ? 'win' : ''}"><th scope="row">${esc(p.name)}</th><td>${p.wall}</td><td>${p.points}</td><td>${p.best}</td></tr>`).join('')}</tbody></table>
      <div class="row" style="margin-top:12px">${ui.ctx.isHost ? '<button class="btn" data-sb="again">Play again</button>' : '<span class="hint">Waiting for the host to start another game</span>'}<button class="btn ghost" data-sb="leave">Leave table</button></div></div></div>`;
  }
  function rivalText(v, p, i) { return v.phase === 'gameOver' && v.winner === i ? 'Won' : p.out ? 'Out' : v.goal ? `Wall ${Math.min(v.goal, p.wall + 1)} of ${v.goal}` : `${p.lives} ${p.lives === 1 ? 'life' : 'lives'}\n${p.points} points`; }
  function shellHTML(v) {
    const others = v.players.map((p, i) => ({ p, i })).filter(({ i }) => i !== (v.me >= 0 ? v.me : 0));
    return `<div class="wz sb-game" data-game="smashbricks"><div class="wz-top"></div>
      <div class="sb-side">${v.me < 0 ? `<b>${esc(v.players[0].name)}</b>` : ''}<span class="sb-fig"><b class="sb-points">0</b> points</span><span class="sb-fig">Wall <b class="sb-wall">1</b></span>${v.goal ? '' : '<span class="sb-lives" role="img"></span>'}${others.length ? `<div class="sb-others">${others.map(({ p, i }) => `<div class="sb-rival" data-sb-rival="${i}" style="--c:${SEAT[i]}"><canvas data-sb-board="${i}" aria-hidden="true"></canvas><span><b>${esc(p.name)}</b><small></small></span></div>`).join('')}</div>` : ''}</div>
      <div class="sb-stage" tabindex="0" role="application" aria-label="Your board. Left and right arrow keys move the bar, the space bar lets the ball go."><div class="sb-frame"><canvas class="sb-canvas" aria-hidden="true"></canvas><p class="sb-call" role="status" hidden></p></div></div>
      <div class="wz-status"><span></span></div></div>`;
  }
  function toolbar(v) {
    const top = $('.wz-top'); if (!top) return; const bar = top.querySelector(':scope > .row');
    const seed = `<div class="wz-round"><b>Smash Bricks</b><span class="label"> · ${v.goal ? `first to ${v.goal} walls` : 'three lives'}</span></div>${CardTable.toolbarSeed('<button class="btn ghost small" data-sb="rules">Rules</button>', 'sb')}`;
    if (bar && ui.seed === seed && bar.querySelector('.tb-more-wrap') && (bar.matches(':hover') || bar.contains(document.activeElement) || bar.querySelector('.tb-pop:not([hidden])') || performance.now() - ui.seedAt < 3000)) { bar.dataset.kept = '1'; return; }
    ui.seed = seed; ui.seedAt = performance.now(); top.innerHTML = seed; // the page fills the bar in; a bar that is in use is left alone
  }

  function render(root, v, ctx) {
    const table = `${ctx.room ? ctx.room.code : ''} ${ctx.connection || ''}`; if (ui.table !== table) { ui.table = table; ui.L = null; ui.seq = null; ui.wasOver = false; }
    ui.root = root; ui.ctx = ctx; ui.v = v; take(v);
    const over = v.phase === 'gameOver', key = JSON.stringify([table, v.me, over, v.players.map((p) => [p.id, p.name])]);
    if (ui.key !== key || !root.querySelector('.sb-game')) {
      const had = root.contains(document.activeElement) && document.activeElement.matches('.sb-stage'); ui.key = key; ui.seed = ''; ui.bits = []; root.innerHTML = shellHTML(v);
      if (over) root.querySelector('.sb-game').insertAdjacentHTML('beforeend', overlayHTML(v)); else if (had) $('.sb-stage').focus({ preventScroll: true });
      root.onclick = onClick; root.onpointerdown = onDown; root.onpointermove = onMove; root.onpointerup = onUp; root.onpointercancel = () => { ui.press = null; };
    }
    toolbar(v);
    v.players.forEach((p, i) => { const el = root.querySelector(`[data-sb-rival="${i}"]`); if (!el) return; el.className = `sb-rival${p.out ? ' out' : ''}${v.winner === i ? ' won' : ''}`; const t = el.querySelector('small'), text = rivalText(v, p, i); if (t.textContent !== text) t.textContent = text; });
    const e = v.event; if (ui.seq === null) ui.seq = e ? e.seq : 0;
    if (e && e.seq !== ui.seq) { ui.seq = e.seq; const who = e.by !== null && e.by !== undefined && v.players[e.by] ? esc(v.players[e.by].name) : ''; const text = e.by === v.me ? '' : e.type === 'stones' ? `${who} sends stones: they come in at the top` : e.type === 'out' ? `${who} is out` : e.type === 'wall' ? `${who} cleared wall ${e.n}` : ''; if (text) { ui.said = { text, until: performance.now() + 2500 }; if (e.type === 'stones' && v.me >= 0 && !v.players[v.me].out) play('garbage'); } }
    const st = root.querySelector('.wz-status'); st.className = `wz-status${v.myTurn && live() ? ' mine' : ''}`; const text = guidance(v), span = st.firstElementChild; if (span._t !== text) { span._t = text; span.innerHTML = text; }
    draw(0); figures();
    if (over) { if (!ui.wasOver) { ui.wasOver = true; play(v.players.length === 1 || v.me < 0 ? 'round' : v.winner === v.me ? 'win' : 'lose'); } } else { ui.wasOver = false; run(); }
  }

  // ---- hands ----
  function follow(e) { const r = $('.sb-canvas').getBoundingClientRect(); ui.want = Math.max(0, Math.min(1000, (e.clientX - r.left) / r.width * 1000)); }
  function onDown(e) { if (!e.target.closest('.sb-stage') || !ui.L) return; follow(e); ui.press = { id: e.pointerId, x: e.clientX, y: e.clientY }; try { e.target.closest('.sb-stage').setPointerCapture(e.pointerId); } catch (err) { /* the pointer may already be gone */ } }
  function onMove(e) { if (!ui.L || !(ui.press ? ui.press.id === e.pointerId : e.pointerType === 'mouse' && e.target.closest('.sb-stage'))) return; follow(e); }
  function onUp(e) { if (!ui.press || ui.press.id !== e.pointerId) return; ui.press = null; if (ui.L && ui.L.wait > 0) ui.go = true; }
  const typing = (e) => e.target.closest && e.target.closest('input, textarea, select, [contenteditable], .overlay, .modal');
  document.addEventListener('keydown', (e) => {
    if (!ui.root || !ui.root.isConnected || !$('.sb-game') || !ui.L || ui.v.phase !== 'playing' || typing(e)) return;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { ui.keys.add(e.key); e.preventDefault(); } else if (e.key === ' ' && (e.target === document.body || e.target.closest('.sb-stage'))) { ui.go = ui.L.wait > 0; e.preventDefault(); }
  });
  document.addEventListener('keyup', (e) => { if (ui.keys.delete(e.key) && ui.L) ui.want = ui.L.x * 10; }); window.addEventListener('blur', () => ui.keys.clear());
  function onClick(e) { const el = e.target.closest('[data-sb]'), ctx = ui.ctx; if (!el || !ctx) return; if (el.dataset.sb === 'rules') ctx.showRules(); else if (el.dataset.sb === 'again') ctx.rematch(); else if (el.dataset.sb === 'leave') ctx.leave(); }

  window.SmashTable = { board: () => ui.L, waiting: () => ui.pend.length }; // for the browser tests
  window.CardTable.register('smashbricks', { render });
})();
