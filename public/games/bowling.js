/* Bowling (games/bowling): the alley on a canvas, rolling by pulling back, the scorecard and the replay of each roll.
 * Styles in bowling.css. The pins and the ball are pictures made for every angle (public/pieces/kit/bowl-*.webp).
 *
 * The server decides every roll. The client sends { x, angle, power, hook, seq }; the server answers with the throw as it left
 * the hand (shot.thrown), and the client plays that throw through the same physics (bowling-physics.js), so the pins fall here
 * exactly as they fell there. When the roll is over the table always shows the server's pins.
 *
 * On the alley: slide sideways to place the ball, then pull back and let go. How far back is the speed, how far to the side is the
 * aim (pull left and the ball goes right, like a catapult), and the Curve slider bends it. Without a pointer, the sliders and the
 * Roll button for keyboards and screen readers appear when they get focus. While a player lines up, the others see it (sendAim). */
(() => {
  'use strict';
  const P = window.BowlingPhysics;
  const { esc } = window.CardTable;
  const MOVE_PX = 8;             // a pointer that moved less than this has not started anything
  const PULL = [18, 0.42, 160];  // a pull shorter than the first (px) rolls nothing; full speed is this share of the stage, or this many px at most
  const SIDE = 110;              // px to the side that mean a full angle
  const BALLS = ['#1d4ed8', '#e23a1e', '#0f8a5a', '#f6b100', '#7a3fd1', '#23253a'];
  const ui = { ctx: null, v: null, root: null, canvas: null, seq: null, anim: null, animTable: null, drag: null, sentSeq: null, sentTimer: null, note: '',
    aim: { x: 0, angle: 0, power: 0.65, hook: 0 }, peer: null, shown: null };

  const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
  const ease = (p) => p * p * (3 - 2 * p);
  const reduced = () => !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  // ---- the alley ----

  const art = {};
  for (const [key, cols, rows] of [['pins', 16, 11], ['balls', 24, 6]]) {
    const img = new Image();
    art[key] = { img, cols, rows, ready: false };
    img.onload = () => { art[key].ready = true; draw(); };
    img.src = `/pieces/kit/bowl-${key}.webp`;
  }

  /** The camera: a point behind the ball, looking along the lane, that keeps upright things upright. `near` 0 shows the whole lane, 1 the pins. */
  function camera(w, h, near) {
    const wide = Math.min(w * 0.93 / 5.1, h * 0.2);
    const far = { dist: 15, z: 0, f: 0, base: 0 }, close = { dist: 9, z: 3.1, f: 0, base: 0 };
    far.f = wide * far.dist;
    const s1 = far.f / (far.dist + P.LANE);
    far.z = (h * 0.9 - h * 0.31) / (wide - s1); far.base = h * 0.9 - far.z * wide;
    const pin = Math.min(w * 0.96 / 4.3, h * 0.29);
    close.f = pin * close.dist; close.base = h * 0.84 - close.z * pin;
    const m = (k) => far[k] + (close[k] - far[k]) * near;
    const y = -far.dist + (P.LANE - close.dist + far.dist) * near;
    return { y, z: m('z'), f: m('f'), base: m('base'), cx: w / 2, w, h };
  }
  const at = (c, x, y, z) => { const k = c.f / Math.max(0.6, y - c.y); return [c.cx + x * k, c.base + (c.z - z) * k, k]; };

  function quad(g, c, colour, pts) {
    g.fillStyle = colour; g.beginPath();
    pts.forEach(([x, y, z], i) => { const [X, Y] = at(c, x, y, z || 0); if (i) g.lineTo(X, Y); else g.moveTo(X, Y); });
    g.closePath(); g.fill();
  }
  const flat = (g, c, colour, x0, x1, y0, y1, z = 0) => quad(g, c, colour, [[x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]]);
  const face = (g, c, colour, x0, x1, y, z0, z1) => quad(g, c, colour, [[x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1]]);

  const PITCH = 6.5; // from the middle of one lane to the next
  const HOOD_Y = P.LANE - 0.9, HOOD = [2.35, 4.4];

  function lane(g, c, cx, mine, bumpers) {
    const near = c.y + 0.8, H = P.HALF, W = P.WALL;
    flat(g, c, '#23253a', cx - W, cx + W, 0, P.PIT_END);                 // the gutters and the pit
    flat(g, c, '#34374f', cx - W + 0.16, cx - H - 0.12, 0, P.LANE + 3);  // the round floor of each gutter
    flat(g, c, '#34374f', cx + H + 0.12, cx + W - 0.16, 0, P.LANE + 3);
    flat(g, c, '#d9a566', cx - W - 0.7, cx + W + 0.7, near, 0);          // where the players stand
    const boards = 10, bw = (2 * H) / boards;
    for (let i = 0; i < boards; i++) flat(g, c, i % 2 ? '#efc894' : '#e9bd84', cx - H + i * bw, cx - H + (i + 1) * bw, 0, P.DECK_END);
    flat(g, c, 'rgba(255,255,255,.16)', cx - 0.5, cx + 0.5, 0, P.DECK_END);
    for (const x of [-1.2, -0.8, -0.4, 0, 0.4, 0.8, 1.2]) { const y = 8.6 - Math.abs(x) * 1.6; quad(g, c, '#a4672c', [[cx + x - 0.1, y], [cx + x + 0.1, y], [cx + x, y + 1.1]]); }
    flat(g, c, '#e23a1e', cx - H, cx + H, -0.12, 0.12);
    if (bumpers) for (const s of [-1, 1]) { quad(g, c, '#1d4ed8', [[cx + s * H, 0.3, 0], [cx + s * H, P.LANE - 1.1, 0], [cx + s * H, P.LANE - 1.1, 0.42], [cx + s * H, 0.3, 0.42]]); flat(g, c, '#5b84f0', cx + s * H, cx + s * (H + 0.22), 0.3, P.LANE - 1.1, 0.42); }
    if (!mine) flat(g, c, 'rgba(22,24,43,.16)', cx - W - 0.7, cx + W + 0.7, near, P.DECK_END);
  }
  function divider(g, c, x) { // the capping between two lanes, with the ball return under it
    flat(g, c, '#8f5a2b', x - 0.72, x + 0.72, c.y + 0.8, P.PIT_END); flat(g, c, '#c98f50', x - 0.6, x + 0.6, c.y + 0.8, P.PIT_END, 0.12);
  }
  function walls(g, c, x) { // the walls beside a pin deck: their sides, then their front edge
    for (const s of [-1, 1]) quad(g, c, '#b9743a', [[x + s * 0.72, HOOD_Y, 0], [x + s * 0.72, P.PIT_END, 0], [x + s * 0.72, P.PIT_END, HOOD[1]], [x + s * 0.72, HOOD_Y, HOOD[1]]]);
    face(g, c, '#d59e61', x - 0.72, x + 0.72, HOOD_Y, 0, HOOD[0]);
  }
  function hood(g, c, half) { // the painted board above the pins, across every lane
    face(g, c, '#b32814', -half, half, HOOD_Y, HOOD[0], HOOD[1]);
    face(g, c, '#e23a1e', -half, half, HOOD_Y, HOOD[0] + 0.14, 14);
    const mid = (HOOD[0] + HOOD[1]) / 2 + 0.05;
    const n = Math.ceil(half / 1.3);
    for (let i = -n; i <= n; i++) {
      const [X, Y, k] = at(c, i * 1.3, HOOD_Y, mid), r = 0.44 * k, kind = ((i % 4) + 4) % 4;
      g.fillStyle = ['#ffffff', '#f6c445', '#1d4ed8', '#f6c445'][kind]; g.beginPath();
      if (kind === 0 || kind === 2) g.arc(X, Y, r, 0, 7); else if (kind === 1) { g.moveTo(X, Y - r); g.lineTo(X + r, Y + r); g.lineTo(X - r, Y + r); } else g.rect(X - r * 0.86, Y - r * 0.86, r * 1.72, r * 1.72);
      g.fill();
    }
  }

  function sprite(g, sheet, col, row, X, Y, size, turn, alpha) {
    if (!sheet.ready) return;
    const cw = sheet.img.naturalWidth / sheet.cols, ch = sheet.img.naturalHeight / sheet.rows;
    g.save(); g.globalAlpha = alpha; g.translate(X, Y); if (turn) g.rotate(turn);
    g.drawImage(sheet.img, col * cw, row * ch, cw, ch, -size / 2, -size / 2, size, size); g.restore();
  }
  /** A pin at its middle, leaning along (ux, uy, uz). The picture nearest to its angle is turned the last few degrees. */
  function pin(g, c, o, mirror) {
    const sgn = mirror ? -1 : 1, x = o.x + o.ux * 0.15, y = o.y + o.uy * 0.15, z = sgn * (o.z + o.uz * 0.15), uz = sgn * o.uz;
    const dx = c.cx * 0 - x * 0.2, dy = c.y - y, dz = c.z - z, l = Math.hypot(dx, dy, dz), vx = dx / l, vy = dy / l, vz = dz / l;
    const toward = clamp(o.ux * vx + o.uy * vy + uz * vz, -1, 1);
    // the axis on the screen: right, and up at right angles to the line of sight
    const rl = Math.hypot(vx, vy), right = (o.ux * -vy + o.uy * vx) / rl, up = (uz - toward * vz) / rl;
    const row = Math.round(Math.acos(toward) / Math.PI * 10), phi = Math.atan2(right, up), step = Math.PI / 8, col = Math.round(phi / step);
    const [X, Y, k] = at(c, x, y, z);
    sprite(g, art.pins, ((col % 16) + 16) % 16, row, X, Y, 1.36 * k, row === 0 || row === 10 ? 0 : phi - col * step, mirror ? 0.2 : 1);
  }
  function shade(g, c, x, y, r, a) {
    const [X, Y, k] = at(c, x + 0.05, y, 0.005), tilt = c.z / Math.max(1, y - c.y);
    g.fillStyle = `rgba(72,38,10,${a})`; g.beginPath(); g.ellipse(X, Y, r * k, r * k * Math.min(0.9, tilt), 0, 0, 7); g.fill();
  }
  function ballAt(g, c, seat, x, y, z, turn, mirror) {
    const [X, Y, k] = at(c, x, y, mirror ? -z : z);
    sprite(g, art.balls, ((Math.round(turn / (2 * Math.PI) * 24) % 24) + 24) % 24, seat % 6, X, Y, 2.16 * P.BALL_R * k, 0, mirror ? 0.2 : 1);
  }
  const upright = (i, dz = 0) => ({ id: i, x: P.PINS[i][0], y: P.LANE + P.PINS[i][1], z: P.COM + dz, ux: 0, uy: 0, uz: 1 });

  /** The aim of whoever is at the line, on somebody else's screen: only for the ball they are about to roll. */
  const peerAim = (v) => (ui.peer && !v.myTurn && v.phase === 'playing' && ui.peer.seq === v.seq && v.players[v.turn] && v.players[v.turn].id === ui.peer.id ? ui.peer : null);

  /** The pull: a band from the ball back towards the finger, as long as the pull, and the speed beside it. */
  function pullBand(g, c) {
    const d = ui.drag;
    if (!d || d.mode !== 'pull' || !d.power) return;
    const [X, Y, k] = at(c, ui.aim.x * P.START, 0.45, P.BALL_R), len = 26 + 44 * ui.aim.power, a = ui.aim.angle * 0.7;
    const ex = X - Math.sin(a) * len, ey = Math.min(c.h - 8, Y + Math.cos(a) * len), r = P.BALL_R * k;
    g.fillStyle = '#f6b100'; g.beginPath(); g.moveTo(X - r, Y); g.lineTo(ex - 5, ey); g.lineTo(ex + 5, ey); g.lineTo(X + r, Y); g.closePath(); g.fill();
    const text = `${Math.round(ui.aim.power * 100)}%`, left = X > c.w / 2;
    g.font = `600 22px ${getComputedStyle(ui.canvas).fontFamily}`; g.textAlign = left ? 'right' : 'left'; g.textBaseline = 'middle';
    const tx = X + (left ? -1 : 1) * (r + 16), tw = g.measureText(text).width;
    g.fillStyle = '#16182b'; g.beginPath(); g.roundRect(left ? tx - tw - 10 : tx - 10, Y - 18, tw + 20, 36, 18); g.fill();
    g.fillStyle = '#fff'; g.fillText(text, tx, Y + 1);
  }

  function aimLine(g, c, v, aim) {
    const { pts, gutter } = P.path(aim, v.bumpers);
    g.fillStyle = gutter ? '#23253a' : '#d8351a';
    const n = Math.round(6 + 12 * aim.power); // the line is longer for a faster ball
    for (let i = 1; i <= n; i++) {
      const q = (i / 18) * (pts.length - 1), a = pts[Math.floor(q)], b = pts[Math.min(pts.length - 1, Math.floor(q) + 1)], m = q % 1;
      const [X, Y, k] = at(c, a[0] + (b[0] - a[0]) * m, a[1] + (b[1] - a[1]) * m, 0.01);
      g.globalAlpha = 1 - 0.5 * (i / 18); g.beginPath(); g.ellipse(X, Y, 0.1 * k, 0.1 * k * 0.6, 0, 0, 7); g.fill();
    }
    g.globalAlpha = 1;
  }

  function draw() {
    const cv = ui.canvas, v = ui.v;
    if (!cv || !v || !cv.isConnected) return;
    const w = cv.clientWidth, h = cv.clientHeight, dpr = Math.min(2, window.devicePixelRatio || 1);
    if (!w || !h) return;
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
    const g = cv.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h);
    const a = ui.anim, c = camera(w, h, a ? a.near : 0);
    const sides = Math.ceil((w / 2 / (c.f / (P.LANE - c.y)) - PITCH / 2) / PITCH), half = (sides + 0.5) * PITCH + 1;
    for (let i = -sides; i <= sides; i++) lane(g, c, i * PITCH, i === 0, v.bumpers && i === 0);
    for (let i = -sides - 1; i <= sides; i++) divider(g, c, (i + 0.5) * PITCH);

    face(g, c, '#1b1d30', -half, half, P.PIT_END, -1, 3); // the dark behind the pins

    // everything that stands or rolls, far things first
    const set = a && a.sim ? a.sim.pins : a ? a.after : v.standing.map((i) => upright(i));
    const seat = a ? a.shot.seat : v.turn;
    const live = !a && v.phase === 'playing', aim = v.myTurn ? ui.aim : peerAim(v);
    const ball = a ? (a.sim && !a.ballGone ? { x: a.sim.ball.x, y: a.sim.ball.y, z: a.sim.ball.z, turn: a.sim.turn } : null) : live ? { x: aim ? aim.x * P.START : 0, y: 0.45, z: P.BALL_R, turn: 5.2 } : null;
    g.save(); g.beginPath(); // reflections only on the polished lane
    [[-P.HALF, 0], [P.HALF, 0], [P.HALF, P.DECK_END], [-P.HALF, P.DECK_END]].forEach(([x, y], i) => { const [X, Y] = at(c, x, y, 0); if (i) g.lineTo(X, Y); else g.moveTo(X, Y); }); g.clip();
    for (const o of set) if (o.z > 0.05 && o.z < 1.2) { shade(g, c, o.x, o.y, 0.2, 0.26); pin(g, c, o, true); }
    if (ball && ball.z > 0.1) { shade(g, c, ball.x, ball.y, P.BALL_R, 0.3); ballAt(g, c, seat, ball.x, ball.y, ball.z, -ball.turn, true); }
    g.restore();
    if (live && (canAim() || (aim && aim.on))) aimLine(g, c, v, aim);
    const things = set.map((o) => [o.y, () => pin(g, c, o)]);
    if (ball) things.push([ball.y, () => ballAt(g, c, seat, ball.x, ball.y, ball.z, ball.turn)]);
    if (a && a.sweep !== null) things.push([a.sweep, () => { face(g, c, '#f7f3ea', -P.HALF - 0.6, P.HALF + 0.6, a.sweep, 0.05, 0.62); face(g, c, '#1d4ed8', -P.HALF - 0.6, P.HALF + 0.6, a.sweep, 0.24, 0.4); }]);
    for (let i = -sides; i <= sides; i++) if (i) for (const p of [9, 8, 7, 6, 5, 4, 3, 2, 1, 0]) { const o = upright(p); o.x += i * PITCH; things.push([o.y, () => pin(g, c, o)]); }
    things.sort((p, q) => q[0] - p[0]);
    let k = 0;
    for (; k < things.length && things[k][0] > HOOD_Y; k++) things[k][1]();
    for (let i = -sides - 1; i <= sides; i++) walls(g, c, (i + 0.5) * PITCH);
    hood(g, c, half);
    if (live) pullBand(g, c);
    for (; k < things.length; k++) things[k][1]();
  }

  // ---- the scorecard and the controls ----

  const cellHTML = (fr, split) => {
    const marks = (fr.marks || []).map((m, i) => `<i${split && i === 0 ? ' class="split"' : ''}>${esc(m)}</i>`).join('');
    return `<td class="bw-fr${fr.done ? ' done' : ''}"><span class="bw-marks">${marks}</span><b>${fr.score === null || fr.score === undefined ? '' : fr.score}</b></td>`;
  };

  function scorecardHTML(v) {
    const now = v.phase === 'playing' ? v.frame : 0;
    const head = Array.from({ length: v.frames }, (_, i) => `<th scope="col"${i + 1 === now ? ' class="now"' : ''}>${i + 1}</th>`).join('');
    // while a roll plays, its result stays off the card
    const cards = ui.anim ? ui.anim.cards : v.cards, turn = ui.anim ? ui.anim.shot.seat : v.turn;
    const rows = v.players.map((p, seat) => {
      const card = cards[seat], won = v.phase === 'gameOver' && !ui.anim && v.winners && v.winners.includes(seat);
      return `<tr class="${v.phase === 'playing' && turn === seat ? 'turn' : ''}${won ? ' won' : ''}"><th scope="row" class="bw-name"><span class="bw-dot" style="background:${BALLS[seat % 6]}"></span>${esc(p.name)}${seat === v.me ? ' <small>(you)</small>' : ''}</th>${card.frames.map((fr, i) => cellHTML(fr, v.splits[seat].includes(i + 1))).join('')}<td class="bw-total"><b>${card.total}</b></td></tr>`;
    }).join('');
    return `<div class="bw-card" role="region" aria-label="Scorecard" tabindex="0"><table class="bw-table bw-f${v.frames}"><thead><tr><th scope="col"><span class="sr-only">Player</span></th>${head}<th scope="col">Total</th></tr></thead><tbody>${rows}</tbody></table></div>`;
  }

  const callOf = (s) => (s.strike ? ['', 'Strike!', 'Double!', 'Turkey!'][s.streak] || `${s.streak} in a row!` : s.spare ? 'Spare!' : s.gutter ? 'Gutter ball' : s.split ? `${s.count}, a split` : s.count === 0 ? 'No pins' : `${s.count} ${s.count === 1 ? 'pin' : 'pins'}`);
  const shotNote = (v) => (v.shot && v.players[v.shot.seat] ? `${v.players[v.shot.seat].name}: ${callOf(v.shot)}` : '');

  function canAim() {
    const v = ui.v;
    return !!(v && v.phase === 'playing' && v.myTurn && !ui.anim && ui.sentSeq !== v.seq);
  }

  function guidance(v) {
    if (ui.anim) return `${esc(v.players[ui.anim.shot.seat].name)} is rolling`;
    if (v.phase === 'gameOver') return esc(endText(v));
    const turnName = esc(v.players[v.turn].name);
    if (v.me < 0) return `Watching: ${turnName} to roll`;
    if (!v.myTurn) return `${turnName} is up (frame ${v.frame}, ball ${v.ball})${peerAim(v) && ui.peer.on ? ': lining it up' : ''}`;
    if (ui.sentSeq === v.seq) return 'Rolling…';
    return `Your turn, frame ${v.frame}, ball ${v.ball}: slide the ball into place, then pull back and let go`;
  }

  function endText(v) {
    const names = (v.winners || []).map((i) => v.players[i].name);
    if (v.draw) return 'A draw: everyone finished level';
    if (names.length > 1) return `${names.join(' and ')} share the win`;
    return `${names[0] || 'Someone'} won with ${v.cards[v.winners[0]].total}`;
  }

  function controlsHTML() {
    const dis = canAim() ? '' : ' disabled', a = ui.aim;
    const row = (key, label, min, val) => `<label class="bw-row"><span>${label}</span><input type="range" data-bw="${key}" min="${min}" max="100" step="1" value="${Math.round(val * 100)}"${dis} aria-valuetext="${esc(fmtOf(key))}"><output data-out="${key}">${esc(fmtOf(key))}</output></label>`;
    return `<div class="bw-controls">${row('hook', 'Curve', -100, a.hook)}
      <div class="bw-keys" role="group" aria-label="Roll without dragging">${row('x', 'Position', -100, a.x)}${row('angle', 'Aim', -100, a.angle)}${row('power', 'Speed', 0, a.power)}<button class="btn bw-roll" data-bw-roll${dis}>Roll</button></div></div>`;
  }

  function fmtOf(key) {
    const n = ui.aim[key], side = (word) => (n < -0.02 ? `${Math.round(-n * 100)}% left` : n > 0.02 ? `${Math.round(n * 100)}% right` : word);
    return key === 'power' ? `${Math.round(n * 100)}%` : side({ x: 'centre', angle: 'straight', hook: 'none' }[key]);
  }

  function overlayHTML(v) {
    if (v.phase !== 'gameOver' || ui.anim) return '';
    const mine = v.me >= 0 && v.winners && v.winners.includes(v.me);
    const title = v.draw ? 'A draw' : mine ? (v.winners.length > 1 ? 'You share the win!' : 'You won!') : `${esc(v.winners.map((i) => v.players[i].name).join(' and '))} won`;
    return `<div class="overlay"><div class="sheet"><h2>${title}</h2>
      <p class="hint" style="text-align:left">${esc(endText(v))}.</p>
      <div class="row" style="margin-top:12px">${ui.ctx.isHost ? '<button class="btn" data-bw-act="again">Play again</button>' : '<span class="hint">Waiting for the host to start another game</span>'}<button class="btn ghost" data-bw-act="leave">Leave table</button></div>
    </div></div>`;
  }

  // ---- the replay of a roll ----

  const boardKeyOf = (v, ctx) => `${ctx && ctx.room ? ctx.room.code : ''}|${v.phase}|${v.seq}|${v.turn}`;

  function react(v, ctx, before) {
    const tableKey = ctx && ctx.room ? ctx.room.code : '';
    if (ui.animTable !== tableKey) { ui.animTable = tableKey; ui.anim = null; ui.seq = null; ui.note = ''; ui.sentSeq = null; before = null; }
    const s = v.shot, snd = window.CardTable.sound;
    // the first state seen (a join or a reconnect) shows the table as it is: an old roll is never replayed
    if (ui.seq === null) { ui.seq = s ? s.seq : 0; return; }
    if (!s) { ui.anim = null; ui.seq = 0; ui.note = ''; return; } // a fresh match has no roll yet
    if (s.seq === ui.seq) return;
    ui.seq = s.seq; ui.sentSeq = null; ui.note = '';
    if (snd) snd.play('rumble');
    if (v.phase === 'gameOver' && snd) {
      const mine = v.me < 0 ? null : !!(v.winners && v.winners.includes(v.me)), sound = v.draw || mine === null ? 'round' : mine ? 'win' : 'lose';
      setTimeout(() => { if (ui.animTable === tableKey && ui.root && ui.root.isConnected) snd.play(sound); }, reduced() ? 300 : s.ms + 1000);
    }
    if (reduced() || document.hidden) return; // no motion: the table shows the result at once
    ui.anim = { shot: s, sim: P.create(s.thrown), cards: before && before.cards.length === v.cards.length ? before.cards : v.cards, t0: null, near: 0, heard: 0, quiet: 0, sweep: null, after: null, ballGone: false, called: false };
    requestAnimationFrame((now) => step(now, ui.anim));
  }

  function hear(a) { // the knocks since the last frame: one crash, then clacks as loud as they were hard
    const snd = window.CardTable.sound, hits = a.sim.hits;
    for (; a.heard < hits.length; a.heard++) {
      const k = hits[a.heard];
      if (!snd || (a.heard && k.t < a.quiet)) continue;
      if (a.heard === 0) snd.play('crash'); else if (k.power > 0.08) snd.play('clack', k.power * 0.8);
      a.quiet = k.t + 0.045;
    }
  }

  function step(now, a) {
    if (ui.anim !== a) return;
    if (!ui.canvas || !ui.canvas.isConnected) { ui.anim = null; return; }
    if (a.t0 === null) a.t0 = now;
    const t = now - a.t0, s = a.shot, end = s.ms, sim = a.sim, after = t - end;
    if (after < 0) {
      let guard = 0;
      while (!sim.done && sim.t * 1000 < t && guard++ < 60) sim.step();
      if (guard >= 60) a.t0 = now - sim.t * 1000; // a slow phone plays the roll slower, not in jumps
      a.near = ease(clamp((sim.ball.y - 1) / (P.LANE - 4), 0, 1));
      a.ballGone = sim.ball.y > P.PIT_END - 0.5;
      hear(a);
    } else {
      while (!sim.done) sim.step();
      if (!a.called) {
        a.called = true; a.rest = sim.pins.map((o) => ({ ...o }));
        const snd = window.CardTable.sound; if (snd && s.strike) snd.play('strike');
        const call = ui.root.querySelector('.bw-call'); if (call) { call.textContent = callOf(s); call.classList.toggle('big', s.strike || s.spare); call.hidden = false; }
        if (s.strike && navigator.vibrate) { try { navigator.vibrate([20, 40, 60]); } catch (e) { /* not allowed */ } }
      }
      // the pins left standing are lifted, the bar sweeps the rest away, and the rack comes down
      a.ballGone = true;
      const p = clamp((after - 250) / 450, 0, 1), down = ease(clamp((after - 700) / 450, 0, 1)), up = ease(p);
      a.sweep = p > 0 && p < 1 ? P.LANE - 0.8 + ease(p) * 5 : null;
      const swept = a.rest.filter((o) => s.pinsDown.includes(o.id)).map((o) => ({ ...o, y: Math.max(o.y, a.sweep || 0) })).filter((o) => p < 1 && o.y < P.PIT_END);
      const next = ui.v.phase === 'gameOver' ? s.standing.filter((i) => !s.pinsDown.includes(i)) : ui.v.standing;
      a.after = p < 1 ? [...swept, ...a.rest.filter((o) => !s.pinsDown.includes(o.id)).map((o) => ({ ...o, z: o.z + up * 2.6 }))] : next.map((i) => upright(i, (1 - down) * 2.6));
      a.near = 1 - ease(clamp((after - 700) / 500, 0, 1));
      if (after >= 1200) { ui.anim = null; ui.ctx.rerender(); return; }
      a.sim = null; draw(); a.sim = sim;
      requestAnimationFrame((next2) => step(next2, a));
      return;
    }
    draw();
    requestAnimationFrame((next) => step(next, a));
  }

  function render(root, v, ctx) {
    const before = ui.v;
    ui.ctx = ctx; ui.root = root; ui.v = v;
    // a drag survives a redraw that leaves its lane as it was: the redraw waits for the pointer to let go
    if (ui.drag && ui.drag.key === boardKeyOf(v, ctx)) { ui.deferred = { ctx }; return; }
    ui.drag = null; ui.deferred = null;
    if (before && v.phase === 'playing' && (before.turn !== v.turn || before.seq !== v.seq)) { ui.aim.angle = 0; ui.aim.hook = 0; } // place and speed stay from ball to ball
    react(v, ctx, before);
    const called = ui.anim && ui.anim.called ? callOf(ui.anim.shot) : '';
    const left = v.standing.map((i) => i + 1).join(', ');
    root.innerHTML = `<div class="wz bowling-game" data-game="bowling" data-anim="${ui.anim ? '1' : '0'}" data-standing="${v.standing.join(',')}">
      <div class="wz-top"><div class="wz-round"><b>${esc(v.name)}</b><span class="label"> · ${v.frame ? `frame ${v.frame} of ${v.frames}` : 'finished'}</span></div>
        ${CardTable.toolbarSeed('<button class="btn ghost small" data-bw-act="rules">Rules</button>', 'bw')}</div>
      ${scorecardHTML(v)}
      <div class="bw-stage"><p class="bw-call${ui.anim && (ui.anim.shot.strike || ui.anim.shot.spare) ? ' big' : ''}"${called ? '' : ' hidden'}>${esc(called)}</p></div>
      <div class="wz-status ${canAim() ? 'mine' : ''}"><span>${guidance(v)}</span></div>
      <p class="hint bw-note" aria-live="polite">${esc(ui.note || (!ui.anim ? shotNote(v) : ''))}</p>
      ${v.me >= 0 && v.phase === 'playing' ? controlsHTML() : ''}
      ${overlayHTML(v)}</div>`;
    if (!ui.canvas) { ui.canvas = document.createElement('canvas'); ui.canvas.className = 'bw-alley'; ui.canvas.setAttribute('role', 'img'); }
    ui.canvas.setAttribute('aria-label', `The bowling lane. Pins standing: ${left || 'none'}`);
    root.querySelector('.bw-stage').prepend(ui.canvas);
    draw();
    const card = root.querySelector('.bw-card'), cur = card && card.querySelector('tr.turn');
    if (cur && card.scrollHeight > card.clientHeight) card.scrollTop = Math.max(0, cur.offsetTop - (card.clientHeight - cur.offsetHeight) / 2); // when the card scrolls, centre the player to roll
    root.onclick = onClick;
    root.oninput = onInput;
    root.onpointerdown = onPointerDown;
    root.onpointermove = onPointerMove;
    root.onpointerup = onPointerUp;
    root.onpointercancel = onPointerCancel;
    root.onlostpointercapture = onPointerCancel;
  }
  if (window.ResizeObserver) { let last = null; const ro = new ResizeObserver(() => draw()); new MutationObserver(() => { if (ui.canvas && ui.canvas !== last) { last = ui.canvas; ro.observe(last); } }).observe(document.body, { childList: true, subtree: true }); }

  // ---- aiming ----

  /** Updates the lane and the readouts without rebuilding the table. */
  function syncAim() {
    const root = ui.root;
    if (!root || !ui.v) return;
    draw();
    for (const key of ['x', 'angle', 'power', 'hook']) {
      const input = root.querySelector(`[data-bw="${key}"]`), out = root.querySelector(`[data-out="${key}"]`);
      if (input && document.activeElement !== input) input.value = String(Math.round(ui.aim[key] * 100));
      if (input) input.setAttribute('aria-valuetext', fmtOf(key));
      if (out) out.textContent = fmtOf(key);
    }
  }

  function onInput(e) {
    const el = e.target.closest && e.target.closest('[data-bw]');
    if (!el || !canAim()) return;
    const n = Number(el.value) / 100, key = el.dataset.bw;
    if (!Number.isFinite(n)) return;
    ui.aim[key] = clamp(n, key === 'power' ? 0 : -1, 1);
    syncAim(); tell(true);
  }

  /** The aim a pull draws: how far down is the speed, how far to the side is the angle, the other way. Null while it is too short to roll. */
  function pullOf(d, e) {
    const down = e.clientY - d.from[1], side = e.clientX - d.from[0];
    if (down < PULL[0]) return null;
    const full = Math.min(PULL[2], ui.canvas.clientHeight * PULL[1]);
    return { power: clamp((down - PULL[0]) / (full - PULL[0]), 0.05, 1), angle: clamp(-side / SIDE, -1, 1) };
  }

  function onPointerDown(e) {
    if (e.target !== ui.canvas || !canAim() || e.button !== 0 || ui.drag) return;
    ui.drag = { id: e.pointerId, mode: null, from: [e.clientX, e.clientY], power: 0, prev: { ...ui.aim }, key: boardKeyOf(ui.v, ui.ctx) };
    try { ui.canvas.setPointerCapture(e.pointerId); } catch (err) { /* the pointer may already be gone */ }
  }

  function onPointerMove(e) {
    const d = ui.drag;
    if (!d || e.pointerId !== d.id) return;
    const dx = e.clientX - d.from[0], dy = e.clientY - d.from[1];
    if (!d.mode) {
      if (Math.hypot(dx, dy) < MOVE_PX) return;
      d.mode = Math.abs(dx) > Math.abs(dy) ? 'place' : 'pull';
      d.x = d.from[0]; d.low = d.from[1];
    }
    if (d.mode === 'place') {
      const c = camera(ui.canvas.clientWidth, ui.canvas.clientHeight, 0), k = c.f / (0.45 - c.y);
      // sideways, then down, in one go: the pull starts where the finger turned
      if (e.clientY - d.low > PULL[0] && e.clientY - d.low > Math.abs(e.clientX - d.x)) { d.mode = 'pull'; d.from = [d.x, d.low]; d.placed = true; } else {
        if (Math.abs(e.clientX - d.x) > MOVE_PX || e.clientY < d.low) { d.x = e.clientX; d.low = e.clientY; }
        ui.aim.x = clamp(d.prev.x + dx / k / P.START, -1, 1);
      }
    }
    if (d.mode === 'pull') {
      const p = pullOf(d, e);
      d.power = p ? p.power : 0;
      if (p) Object.assign(ui.aim, p); else { ui.aim.angle = d.prev.angle; ui.aim.power = d.prev.power; } // back at the start: nothing will roll
    }
    syncAim(); tell(true);
  }

  function onPointerUp(e) {
    const d = ui.drag;
    if (!d || e.pointerId !== d.id) return;
    ui.drag = null;
    if (d.mode === 'pull') {
      const p = pullOf(d, e);
      if (p) { Object.assign(ui.aim, p); syncAim(); fire(); }
      else { const x = ui.aim.x; Object.assign(ui.aim, d.prev, { x }); note('Pull back further, then let go to roll.'); syncAim(); }
    }
    flushDeferred();
  }

  /** Shows the others where this player is aiming, at most ten times a second and always the last place. */
  function tell(on) {
    const v = ui.v, send = window.CardTable.sendAim;
    if (!v || !send || !canAim()) return;
    clearTimeout(ui.tellTimer);
    const go = () => { if (!canAim()) return; ui.told = Date.now(); const a = ui.aim; send({ on, seq: ui.v.seq, x: a.x, angle: a.angle, power: a.power, hook: a.hook }); };
    const wait = 100 - (Date.now() - (ui.told || 0));
    if (wait <= 0) go(); else ui.tellTimer = setTimeout(go, wait);
  }
  /** Another player's aim arrived (app.js). Carrom listens for the same message, so whoever listened before still hears it. */
  const heardBefore = window.CardTable.onAim;
  window.CardTable.onAim = (m) => {
    if (heardBefore) heardBefore(m);
    if (!ui.v || !ui.root || !ui.root.isConnected) return;
    const was = peerAim(ui.v);
    ui.peer = m;
    if (!peerAim(ui.v)) return;
    draw();
    const line = ui.root.querySelector('.wz-status span');
    if (line && !ui.anim && !!(was && was.on) !== m.on) line.innerHTML = guidance(ui.v);
  };
  function note(text) { ui.note = text; const n = ui.root && ui.root.querySelector('.bw-note'); if (n) n.textContent = text; }

  /** A cancelled pointer, or one that lost its capture, ends its drag without a roll. */
  function onPointerCancel(e) {
    const d = ui.drag;
    if (!d || (e && e.pointerId !== d.id)) return;
    ui.drag = null;
    Object.assign(ui.aim, d.prev);
    syncAim(); tell(true);
    flushDeferred();
  }

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && ui.drag) onPointerCancel(null);
  });

  function flushDeferred() {
    const d = ui.deferred;
    if (d) { ui.deferred = null; d.ctx.rerender(); }
  }

  /** Sends the current aim as a roll, once. It names the shot it follows, so a duplicate is refused by the server. */
  function fire() {
    const v = ui.v, ctx = ui.ctx;
    if (!canAim() || !ctx) return;
    clearTimeout(ui.tellTimer);
    ui.sentSeq = v.seq; ui.note = '';
    clearTimeout(ui.sentTimer);
    // if nothing came back (a refused roll), the player may try again
    ui.sentTimer = setTimeout(() => { if (ui.sentSeq === v.seq && ui.v && ui.v.seq === v.seq) { ui.sentSeq = null; if (ui.ctx) ui.ctx.rerender(); } }, 2500);
    const a = ui.aim;
    ctx.act({ type: 'roll', x: clamp(a.x, -1, 1), angle: clamp(a.angle, -1, 1), power: clamp(a.power, 0, 1), hook: clamp(a.hook, -1, 1), seq: v.seq });
    ctx.rerender();
  }

  function onClick(e) {
    if (e.target.closest && e.target.closest('[data-bw-roll]')) { fire(); return; }
    const el = e.target.closest && e.target.closest('[data-bw-act]'), ctx = ui.ctx;
    if (!el || !ctx) return;
    if (el.dataset.bwAct === 'rules') ctx.showRules();
    else if (el.dataset.bwAct === 'again') ctx.rematch();
    else if (el.dataset.bwAct === 'leave') ctx.leave();
  }

  window.CardTable.register('bowling', { render });
})();
