/* Carrom (games/carrom): the board as SVG, the discs on a canvas over it, aiming by pulling back, and the playing of each shot.
 * Styles in carrom.css.
 *
 * The server decides every shot. It sends the board before the shot and the striker's start (shot.start), and every phone runs that
 * shot through the same physics (carrom-physics.js), so the coins fall here exactly as they fell there. Your own shot starts as you
 * let go (guess): the server's answer finds it already moving, or puts the striker back. When a shot is over the table always shows
 * the server's board. A shot from a server with other physics is played from its keyframes instead.
 *
 * Aiming: the slider under the board places the striker; a pull anywhere on the board aims it. How far is the speed, and the striker
 * goes the other way. While a player lines up, the others see the striker and its line (tell, onAim).
 *
 * Frames: the server keeps the board in the bottom side's frame. A viewer sees their own side at the bottom, so every point is
 * rotated for the viewer's side on the way to the screen (toSvg). A shot is aimed in the viewer's own frame (display), where
 * forward is up the screen and the striker sits at (u, BASE_Y). The engine rotates that shot into the bottom frame itself. */
(() => {
  'use strict';
  const { esc } = window.CardTable;
  const P = window.CarromPhysics;
  const SHADE_X = 0.004, SHADE_Y = 0.008, SHADE_ALPHA = 0.45;
  // The board is drawn at 1000 units a side, not 1: Safari rounds the areas it repaints to 1/64 of a unit, which on a 1-unit board left
  // lines and dots half painted wherever a disc had passed.
  const U = 1000, u = (n) => Math.round(n * U * 100) / 100;
  const BASE_Y = 0.12;     // a side's baseline in the bottom frame
  const PULL = [0.03, 0.42]; // a pull shorter than the first (in board widths) flicks nothing; one as long as the second is full speed
  const ANGLE_MAX = 75;
  const CORNERS_VIS = [[0, 0], [1, 0], [0, 1], [1, 1]]; // the pockets, where the physics takes a disc (games/carrom/physics.js)
  const TAP_PX = 8;       // a pointer that moves less than this from where it went down is a tap, not a flick
  const ui = { ctx: null, v: null, root: null, seq: null, anim: null, known: new Map(), canvas: null, drawn: [], turns: new Map(), arrive: null, call: null, peer: null, dragging: false, dragMoved: false, resignArmed: false,
    aim: { x: 50, angle: 0, power: 0 } }; // no aim until the player sets one

  /** Rotates a point about the centre by k quarter turns, counter-clockwise (the same rotation the server uses). */
  const rotP = ([x, y], k) => { let p = [x, y]; for (let i = 0; i < ((k % 4) + 4) % 4; i++) p = [1 - p[1], p[0]]; return p; };
  /** The same turn for a direction. */
  const rotV = ([x, y], k) => { let q = [x, y]; for (let i = 0; i < ((k % 4) + 4) % 4; i++) q = [-q[1], q[0]]; return q; };
  const viewSide = (v) => (v.me < 0 ? 0 : v.mySide || 0);
  /** A bottom-frame point to SVG coordinates for this viewer. */
  const toSvg = (v, p) => { const [X, Y] = rotP(p, (4 - viewSide(v)) % 4); return [u(X), u(1 - Y)]; };
  /** The display frame (the viewer's own bottom) to SVG coordinates, and back. */
  const dispToSvg = ([X, Y]) => [u(X), u(1 - Y)];
  const svgToDisp = (X, Y) => [X / U, 1 - Y / U];

  const colourLabel = (c) => (c === 'w' ? 'White' : 'Black');

  function remember(v) {
    for (const d of v.board) ui.known.set(d.id, { kind: d.kind, colour: d.colour, r: d.r });
    if (v.shot) ui.known.set('striker', { kind: 'striker', colour: v.shot.colour, r: 0.026 });
    // discs pocketed in the last shot are no longer on the board: remember them so a late join or reconnect draws them right
    if (v.shot && v.shot.pocketed) for (const p of v.shot.pocketed) if (p.id && !ui.known.has(p.id)) ui.known.set(p.id, { kind: p.kind, colour: p.colour, r: 0.022 });
  }

  function discHTML(v, d, alpha = 1) {
    const [X, Y] = toSvg(v, [d.x, d.y]);
    const cls = d.kind === 'queen' ? 'cb-queen' : d.kind === 'striker' ? `cb-striker ${d.colour === 'w' ? 'w' : 'b'}` : `cb-coin ${d.colour === 'w' ? 'w' : 'b'}`;
    const fade = alpha < 1 ? ` opacity="${Math.max(0, alpha).toFixed(3)}"` : ''; // a disc leaving the board fades out
    // a flat offset shade under the disc: no SVG filter, which Chromium can paint as black blocks over the board
    return `<circle class="cb-shade" data-shade-for="${esc(d.id)}" cx="${u(X / U + SHADE_X)}" cy="${u(Y / U + SHADE_Y)}" r="${u(d.r)}" fill="#2a1608" opacity="${(SHADE_ALPHA * Math.max(0, alpha)).toFixed(3)}"/><circle class="${cls}" data-id="${esc(d.id)}" cx="${X}" cy="${Y}" r="${u(d.r)}"${fade}/>`;
  }

  function discsFor(frame) {
    if (!frame) return null;
    return frame.d.map(([id, x, y]) => {
      const k = ui.known.get(id) || { kind: 'coin', colour: 'w', r: 0.022 };
      return { id, kind: k.kind, colour: k.colour, x, y, r: k.r };
    });
  }

  function teamScore(v, seat) {
    const colour = v.colours[seat];
    return v.score[colour];
  }

  function guidance(v) {
    if (v.phase === 'gameOver') return esc(endText(v));
    if (ui.anim) return 'Shot in play…';
    const turnName = esc(v.players[v.turn].name);
    if (v.me < 0) return `Watching: ${turnName} to play`;
    if (!v.myTurn) return `${turnName} is aiming…`;
    if (ui.sentSeq === v.seq) return 'Shot in play…';
    if (v.queenDue) return `Cover the queen: pocket ${v.points ? 'any coin' : 'one of your coins'} now`;
    if (!v.points && v.queenHeld === null && v.score[colourOfMe(v)] === 8) return 'The queen first: your last coin counts only after that';
    return 'Your turn: set the striker, then pull back on the board and let go';
  }

  /** The end of the table as plain text: callers escape it once when they put it into the page. */
  function endText(v) {
    if (v.draw) return 'A draw: the shot limit was reached';
    if (v.reason === 'resignation') {
      const me = colourOfMe(v);
      if (me === null) return `${colourLabel(v.winner)} won: ${colourLabel(v.winner === 'w' ? 'b' : 'w')} resigned`; // a spectator names the sides
      return v.winner === me ? 'Your team won: the other team resigned' : 'Your team resigned';
    }
    const who = v.winnerNames || 'A team';
    if (v.points) return `${v.winner === colourOfMe(v) ? 'You' : who} reached ${v.score[v.winner]} points, against ${v.score[v.winner === 'w' ? 'b' : 'w']}`;
    return v.winner === colourOfMe(v) ? `You have all nine coins down (${who})` : `${who}: all nine coins are down`;
  }
  const colourOfMe = (v) => (v.me < 0 ? null : v.colours[v.me]);

  function seatsHTML(v) {
    return `<div class="cb-seats">${v.players.map((p, seat) => {
      const turn = v.phase === 'playing' && v.turn === seat;
      const won = v.phase === 'gameOver' && v.winner === p.colour;
      const mine = seat === v.me ? ' (you)' : '';
      return `<div class="cb-seat ${turn ? 'turn' : ''} ${won ? 'won' : ''}">
        <span class="cb-colour ${p.colour}" aria-hidden="true"></span>
        <span class="cb-who"><b>${esc(p.name)}${mine}</b><small>${colourLabel(p.colour)} · ${teamScore(v, seat)} of ${v.goal || 9}${v.queenHeld === p.colour ? ' · queen' : ''}</small></span></div>`;
    }).join('')}</div>`;
  }

  // ---- the line of an aim ----

  /** A striker about to leave this seat's baseline, in the bottom frame, as the engine places it (games/carrom/engine.js, plan). */
  function strikerFrom(side, colour, { x, angle, power }) {
    const [sx, sy] = rotP([x, BASE_Y], side), f = P.flickVelocity(angle, power), [vx, vy] = rotV([f.vx, f.vy], side);
    return { id: 'striker', kind: 'striker', colour, x: sx, y: sy, vx, vy, r: P.RADIUS.striker };
  }
  const myShot = () => ({ x: ui.aim.x / 100, angle: (ui.aim.angle * Math.PI) / 180, power: ui.aim.power / 100 });

  /** The aim of whoever is to play, on somebody else's screen: only for the shot they are about to take. */
  const peerAim = (v) => (ui.peer && v && !v.myTurn && v.phase === 'playing' && ui.peer.seq === v.seq && v.players[v.turn] && v.players[v.turn].id === ui.peer.id ? ui.peer : null);
  const peerShot = (v) => { const a = peerAim(v); return a && { x: 0.5 + a.x * 0.3, angle: a.angle * P.ANGLE_LIMIT, power: a.on ? a.power : 0 }; };

  /**
   * What the aim in `shot` does first, for the picture: the striker's way to where it touches, and which way the coin leaves. It is the
   * physics itself, run up to the first touch, so a thin hit shows the throw it really gives.
   */
  function sightLine(v, side, colour, shot) {
    const me = strikerFrom(side, colour, shot), from = toSvg(v, [me.x, me.y]);
    if (!(shot.power > 0)) return { from, at: from, idle: true };
    const t = P.firstTouch([...v.board, me]), at = toSvg(v, [t.at.x, t.at.y]), coin = t.disc && v.board.find((d) => d.id === t.disc);
    const line = { from, at, idle: false };
    if (coin) {
      const c = [coin.x, coin.y], speed = Math.hypot(t.go.x, t.go.y) || 1, len = 0.05 + 0.1 * Math.min(1, speed / 2);
      line.coin = [toSvg(v, c), toSvg(v, [c[0] + (t.go.x / speed) * len, c[1] + (t.go.y / speed) * len])];
    }
    return line;
  }
  const setAttrs = (el, attrs) => { for (const k in attrs) el.setAttribute(k, attrs[k]); };

  /** A ring round the striker: it pulses until the shot is aimed, then shows how far the striker can be pulled. */
  function ringHTML() {
    const [sx, sy] = dispToSvg([ui.aim.x / 100, BASE_Y]);
    return `<circle class="cb-ring${ui.aim.power > 0 ? ' set' : ''}" cx="${sx}" cy="${sy}" r="70"/>`;
  }

  /** The line to the first touch, the striker's ghost there, and the coin's way on. They lie on the board, under the discs. */
  const aimHTML = () => '<g class="cb-sight"><line class="cb-path idle"/><circle class="cb-touch idle" r="26"/><line class="cb-aim idle" marker-end="url(#cb-arrowhead)"/></g>';

  /** Puts the line of the current aim (mine, or the one another player shows) into the board. */
  function syncSight() {
    const v = ui.v, g = ui.root && ui.root.querySelector('.cb-sight');
    if (!g || !v) return;
    const shot = ui.anim ? null : v.myTurn ? myShot() : peerShot(v), seat = v.players[v.turn];
    const l = shot && seat ? sightLine(v, seat.side, seat.colour, shot) : { idle: true };
    const [path, touch, go] = ['.cb-path', '.cb-touch', '.cb-aim'].map((q) => g.querySelector(q));
    for (const el of [path, touch]) el.classList.toggle('idle', l.idle);
    go.classList.toggle('idle', l.idle || !l.coin);
    if (l.idle) return;
    setAttrs(path, { x1: l.from[0], y1: l.from[1], x2: l.at[0], y2: l.at[1] }); setAttrs(touch, { cx: l.at[0], cy: l.at[1] });
    if (l.coin) setAttrs(go, { x1: l.coin[0][0], y1: l.coin[0][1], x2: l.coin[1][0], y2: l.coin[1][1] });
  }

  // ---- the discs, on the canvas ----

  const TAU = 2 * Math.PI, EDGE = 90, VIEW = 1180; // the board's viewBox: 90 units of frame round 1000 of board
  const FACE = {
    w: { side: '#b9a77d', base: '#f3e9d0', cut: '#c3b48c', mark: '#a8946a', rim: '#8f7f58' },
    b: { side: '#0b0c18', base: '#30334d', cut: '#16182b', mark: '#6b7096', rim: '#05060d' },
    queen: { side: '#7d170e', base: '#dc3c24', cut: '#a4230f', mark: '#ffc3b0', rim: '#5e0f08' },
    striker: { side: '#a88f5e', base: '#fffaf0', cut: '#e23a1e', mark: '#1d4ed8', rim: '#7a5a2a' },
  };
  const faces = new Map(); // ready-made pictures of each disc at the size the board is drawn now
  let faceSize = 0;

  /** The turned face of a disc, carved so that its spin shows: a ring of petals for the coins, a star for the queen and the striker. */
  function faceOf(key, R) {
    if (faceSize !== R) { faces.clear(); faceSize = R; }
    if (faces.has(key)) return faces.get(key);
    const c = document.createElement('canvas'), n = Math.ceil(R * 2 + 4), g = c.getContext('2d'), k = FACE[key];
    c.width = c.height = n; g.translate(n / 2, n / 2);
    const ring = (r, w, colour) => { g.lineWidth = w * R; g.strokeStyle = colour; g.beginPath(); g.arc(0, 0, r * R, 0, TAU); g.stroke(); };
    g.fillStyle = k.base; g.beginPath(); g.arc(0, 0, R, 0, TAU); g.fill();
    if (key === 'striker') {
      ring(0.72, 0.5, k.cut); ring(0.72, 0.05, k.base); // a broad red band, and a star on ivory in the middle
      g.fillStyle = k.mark; g.beginPath(); for (let i = 0; i < 10; i++) { const a = (i * TAU) / 10, q = (i % 2 ? 0.16 : 0.42) * R; g.lineTo(Math.cos(a) * q, Math.sin(a) * q); } g.closePath(); g.fill();
      g.fillStyle = k.base; for (const a of [0, TAU / 3, (2 * TAU) / 3]) { g.beginPath(); g.arc(Math.cos(a) * 0.72 * R, Math.sin(a) * 0.72 * R, 0.13 * R, 0, TAU); g.fill(); } // three dots: a turning striker is seen to turn
    } else {
      // coins carved plainly, to be read at the size of a phone: a ring near the edge and a mark in the middle that is not round
      ring(0.76, 0.09, k.cut); g.fillStyle = k.mark;
      if (key === 'queen') { g.beginPath(); for (let i = 0; i < 10; i++) { const a = (i * TAU) / 10, q = (i % 2 ? 0.22 : 0.56) * R; g.lineTo(Math.cos(a) * q, Math.sin(a) * q); } g.closePath(); g.fill(); }
      else for (let i = 0; i < 3; i++) { g.save(); g.rotate((i * TAU) / 3); g.beginPath(); g.ellipse(0.3 * R, 0, 0.27 * R, 0.13 * R, 0, 0, TAU); g.fill(); g.restore(); }
    }
    ring(0.975, 0.05, k.rim);
    faces.set(key, c); return c;
  }
  /** What does not turn with the disc: the light from the top left. */
  function lightOf(R) {
    if (faceSize === R && faces.has('light')) return faces.get('light');
    const c = document.createElement('canvas'), n = Math.ceil(R * 2 + 4), g = c.getContext('2d');
    c.width = c.height = n; g.translate(n / 2, n / 2); g.beginPath(); g.arc(0, 0, R, 0, TAU); g.clip();
    const l = g.createLinearGradient(-R * 0.75, -R * 0.85, R * 0.75, R * 0.85);
    l.addColorStop(0, 'rgba(255,255,255,.42)'); l.addColorStop(0.42, 'rgba(255,255,255,0)'); l.addColorStop(1, 'rgba(22,10,2,.26)');
    g.fillStyle = l; g.fillRect(-R, -R, 2 * R, 2 * R);
    faces.set('light', c); return c;
  }

  /** One disc: its shadow on the board, its side, its turned face and the light. `sink` 0..1 is how far it has dropped into a pocket. */
  function disc(g, k, d) {
    const full = u(d.r) * k, R = full * (1 - 0.3 * d.sink) * (1 + 0.35 * d.lift), x = (d.x * U + EDGE) * k, y = (d.y * U + EDGE - 60 * d.lift) * k, key = d.kind === 'coin' ? d.colour : d.kind;
    g.save(); g.globalAlpha = d.alpha;
    if (!d.sink) { g.fillStyle = 'rgba(58,28,6,.34)'; g.beginPath(); g.ellipse(x + full * 0.2, y + full * (0.3 + 2 * d.lift), full * 1.04, full * 1.02, 0, 0, TAU); g.fill(); }
    g.fillStyle = FACE[key].side; g.beginPath(); g.arc(x, y + R * 0.17, R, 0, TAU); g.fill();
    const f = faceOf(key + '', full), l = lightOf(full), q = (f.width / 2) * (R / full);
    g.translate(x, y); g.save(); g.rotate(d.turn); g.drawImage(f, -q, -q, 2 * q, 2 * q); g.restore(); g.drawImage(l, -q, -q, 2 * q, 2 * q);
    if (d.sink) { g.fillStyle = `rgba(3,2,2,${(0.75 * d.sink).toFixed(3)})`; g.beginPath(); g.arc(0, R * 0.08, R * 1.1, 0, TAU); g.fill(); }
    g.restore();
  }

  const FALL = 0.26; // seconds a disc takes to drop into a pocket
  const reduced = () => !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  /** Every disc to be drawn now, on the viewer's board (y down, 0..1): the shot that is playing, or the board as it stands. */
  function scene(v) {
    const a = ui.anim, out = [], side = viewSide(v);
    const add = (d, more) => { const [X, Y] = toSvg(v, [d.x, d.y]); out.push({ id: d.id, kind: d.kind, colour: d.colour, r: d.r, x: X / U, y: Y / U, turn: (ui.turns.get(d.id) || 0) - (d.a || 0) + (side * Math.PI) / 2, alpha: 1, sink: 0, lift: 0, ...more }); };
    if (a && a.pose) { for (const [id, x, y, alpha] of a.pose) if (alpha > 0) add({ id, x, y, ...(ui.known.get(id) || { kind: 'coin', colour: 'w', r: 0.022 }) }, { alpha }); return out; }
    if (a) {
      for (const d of a.sim.fallen) {
        const p = (a.t - d.t) / FALL;
        if (p < 1) { const c = P.CORNERS.reduce((m, q) => ((q[0] - d.x) ** 2 + (q[1] - d.y) ** 2 < (m[0] - d.x) ** 2 + (m[1] - d.y) ** 2 ? q : m)), e = 1 - (1 - p) ** 2; add({ ...d, x: d.x + (c[0] - d.x) * e, y: d.y + (c[1] - d.y) * e }, { sink: Math.max(0.01, e), alpha: Math.min(1, (1 - p) * 3) }); }
      }
      for (const d of a.sim.discs) add(d.id === 'striker' && a.hand ? { ...d, x: a.hand[0], y: a.hand[1] } : d);
      return out;
    }
    const since = ui.arrive ? (performance.now() - ui.arrive.at) / 340 : 1;
    for (const d of v.board) { const p = ui.arrive && ui.arrive.ids.has(d.id) ? Math.min(1, since) : 1; add(d, p < 1 ? { lift: (1 - p) ** 2, alpha: Math.min(1, p * 3) } : null); }
    const shot = v.phase !== 'playing' ? null : v.myTurn ? myShot() : peerShot(v), seat = v.players[v.turn];
    if (shot && seat) add(strikerFrom(seat.side, seat.colour, shot));
    return out;
  }

  /** The pull: a band from the striker towards the finger, as long as the pull, and the speed beside it. */
  function pullBand(g, k, me) {
    if (!ui.dragging || ui.mode !== 'aim' || !(ui.aim.power > 0)) return;
    const a = (ui.aim.angle * Math.PI) / 180, R = 26 * k, len = (40 + ui.aim.power * 1.1) * k, x = (me.x * U + EDGE) * k, y = (me.y * U + EDGE) * k;
    const bx = -Math.sin(a), by = Math.cos(a), ex = x + bx * len, ey = y + by * len;
    g.fillStyle = '#f6b100'; g.beginPath(); g.moveTo(x - by * R, y + bx * R); g.lineTo(ex - by * R * 0.3, ey + bx * R * 0.3); g.lineTo(ex + by * R * 0.3, ey - bx * R * 0.3); g.lineTo(x + by * R, y - bx * R); g.closePath(); g.fill();
    const size = Math.max(18, 42 * k), text = `${ui.aim.power}%`, left = me.x > 0.5;
    g.font = `600 ${size}px ${getComputedStyle(ui.canvas).fontFamily}`; g.textBaseline = 'middle'; g.textAlign = 'center';
    const w = g.measureText(text).width + size, tx = x + (left ? -1 : 1) * (R + size * 0.6 + w / 2);
    g.fillStyle = '#16182b'; g.beginPath(); g.roundRect(tx - w / 2, y - size * 0.8, w, size * 1.6, size * 0.8); g.fill();
    g.fillStyle = '#fff'; g.fillText(text, tx, y + size * 0.06);
  }

  function draw() {
    const cv = ui.canvas, v = ui.v;
    if (!cv || !v || !cv.isConnected) return;
    const size = Math.min(cv.clientWidth, cv.clientHeight), px = Math.round(size * Math.min(3, window.devicePixelRatio || 1));
    const list = ui.drawn = scene(v);
    if (!px) return;
    if (cv.width !== px) cv.width = cv.height = px;
    const g = cv.getContext('2d'), k = px / VIEW;
    g.clearRect(0, 0, px, px);
    const me = list.find((d) => d.kind === 'striker');
    if (me && v.myTurn && !ui.anim) pullBand(g, k, me);
    for (const d of list) if (d.sink) { g.save(); g.beginPath(); for (const [x, y] of CORNERS_VIS) { g.moveTo((x * U + EDGE + 62) * k, (y * U + EDGE) * k); g.arc((x * U + EDGE) * k, (y * U + EDGE) * k, 62 * k, 0, TAU); } g.clip(); disc(g, k, d); g.restore(); }
    for (const d of list) if (!d.sink && !d.lift) disc(g, k, d);
    for (const d of list) if (d.lift) disc(g, k, d);
    if (ui.arrive && !ui.anim) { if (list.some((d) => d.lift)) { cancelAnimationFrame(ui.arrive.raf); ui.arrive.raf = requestAnimationFrame(draw); } else ui.arrive = null; }
  }

  const fx = (n) => Math.round(n * U); // the fixed artwork needs no finer steps

  /** Fine wood grain across the playing surface: fixed wavy lines, so the board looks the same on every client. */
  const GRAIN = (() => {
    let seed = 7;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const out = [];
    for (let i = 0; i < 26; i++) {
      const y = 0.02 + (i / 26) * 0.96 + rnd() * 0.02, w = 0.004 + rnd() * 0.012, o = 0.04 + rnd() * 0.07;
      const a = rnd() * 0.02 - 0.01, b = rnd() * 0.02 - 0.01;
      out.push(`<path d="M0 ${fx(y)} C 300 ${fx(y + a)}, 650 ${fx(y + b)}, 1000 ${fx(y + a / 2)}" stroke-width="${fx(w)}" opacity="${o.toFixed(3)}"/>`);
    }
    return `<g class="cb-grain" fill="none" stroke="#8a5a2b" stroke-linecap="round">${out.join('')}</g>`;
  })();

  /** The compass in the middle of the board: eight points, the four main ones longer and red, inside two rings. It reaches past the opening coins, so it still shows around them. */
  const COMPASS = (() => {
    const pts = [];
    for (let i = 0; i < 16; i++) {
      const a = (i * Math.PI) / 8 - Math.PI / 2, r = i % 4 === 0 ? 0.175 : i % 2 === 0 ? 0.125 : 0.05;
      pts.push(`${fx(0.5 + r * Math.cos(a))},${fx(0.5 + r * Math.sin(a))}`);
    }
    return `<circle class="cb-centre" cx="500" cy="500" r="135"/><circle class="cb-centre-inner" cx="500" cy="500" r="98"/>`
      + `<polygon class="cb-star" points="${pts.join(' ')}"/><circle class="cb-hub" cx="500" cy="500" r="30"/>`;
  })();

  /** One corner's markings (drawn for the top-left corner, turned for the others): the diagonal from the pocket with its arrow, and,
   * further in towards the middle of the table, the curved arrow that circles its end. */
  const CORNER_ART = (() => {
    const c = 0.3, r = 0.05;                       // centre and radius of the curved arrow, on the diagonal
    const pt = (deg) => [c + r * Math.cos((deg * Math.PI) / 180), c + r * Math.sin((deg * Math.PI) / 180)];
    const [x0, y0] = pt(80), [x1, y1] = pt(10);    // clockwise round the far side, leaving the gap that faces the centre
    const tx = -Math.sin((10 * Math.PI) / 180), ty = Math.cos((10 * Math.PI) / 180); // direction of travel at the end
    const nx = Math.cos((10 * Math.PI) / 180), ny = Math.sin((10 * Math.PI) / 180);
    const head = [[x1 + tx * 0.018, y1 + ty * 0.018], [x1 + nx * 0.012, y1 + ny * 0.012], [x1 - nx * 0.012, y1 - ny * 0.012]].map((p) => `${fx(p[0])},${fx(p[1])}`).join(' ');
    return `<line class="cb-diag" x1="90" y1="90" x2="${fx(c)}" y2="${fx(c)}"/>`
      + `<polygon class="cb-diag-head" points="75,75 115,90 90,115"/>`
      + `<circle class="cb-diag-ring" cx="190" cy="190" r="13"/>`
      + `<path class="cb-diag" fill="none" d="M${fx(x0)} ${fx(y0)} A ${fx(r)} ${fx(r)} 0 1 1 ${fx(x1)} ${fx(y1)}"/>`
      + `<polygon class="cb-diag-head" points="${head}"/>`;
  })();

  /** The cap that wraps each corner of the frame, with the pocket under it. Drawn for the top-left and turned for the others. */
  const CAP = `<path class="cb-cap" d="M-75 160 L-75 -30 Q-75 -75 -30 -75 L160 -75 L160 -12 Q160 0 148 0 L12 0 Q0 0 0 12 L0 148 Q0 160 -12 160 Z"/>`;

  /** A side's baseline: two lines with a red circle at each end, where the striker may be placed. */
  function baselineHTML(v, j) {
    const P2 = (p) => toSvg(v, rotP(p, j)).map(Math.round).join(' ');
    const dot = (x) => { const [X, Y] = toSvg(v, rotP([x, BASE_Y], j)); return `<circle class="cb-base-ring" cx="${Math.round(X)}" cy="${Math.round(Y)}" r="40"/><circle class="cb-base-dot" cx="${Math.round(X)}" cy="${Math.round(Y)}" r="30"/>`; };
    const line = (y) => `<path class="cb-bar-outer" d="M${P2([0.2, y])} L${P2([0.8, y])}"/>`;
    return line(BASE_Y - 0.03) + line(BASE_Y + 0.03) + dot(0.2) + dot(0.8);
  }

  /** The board under the discs, with the line of an aim and, on your turn, the striker's place as a control for the keyboard. */
  function boardHTML(v) {
    const aiming = v.myTurn && !ui.anim;
    // an aim belongs to the turn it was set on: once it is not your turn to aim, the arrow and power are cleared, so Enter cannot fire an old shot
    if (!aiming) { ui.aim.power = 0; ui.aim.angle = 0; }
    const [sx, sy] = dispToSvg([ui.aim.x / 100, BASE_Y]);
    const striker = aiming ? `<circle class="cb-striker" data-id="striker" cx="${sx}" cy="${sy}" r="26" tabindex="0" role="slider" aria-label="Striker position along your baseline" aria-valuemin="20" aria-valuemax="80" aria-valuenow="${Math.round(ui.aim.x)}"/>` : '';
    return boardSVG(v, [], striker, (aiming ? ringHTML() : '') + aimHTML());
  }

  /** The board drawn from a viewpoint `v` (only its side matters), the discs, and any extras (striker, aim, markings) on top. Used for play and for the how-to-play cards. */
  function boardSVG(v, discs, striker, over, cls = '') {
    const bars = [0, 1, 2, 3].map((j) => baselineHTML(v, j)).join('');
    const turns = [0, 90, 180, 270];
    const corners = turns.map((a) => `<g transform="rotate(${a} 500 500)">${CORNER_ART}</g>`).join('');
    const caps = turns.map((a) => `<g transform="rotate(${a} 500 500)">${CAP}</g>`).join('');
    const pockets = CORNERS_VIS.map(([x, y]) => `<circle class="cb-pocket-rim" cx="${x * U}" cy="${y * U}" r="57"/><circle class="cb-pocket" cx="${x * U}" cy="${y * U}" r="50"/><circle class="cb-pocket-mesh" cx="${x * U}" cy="${y * U}" r="50"/>`).join('');
    const bands = (stops) => stops.map(([o, c]) => `<stop offset="${o}" stop-color="${c}"/>`).join('');
    return `<svg class="cb-svg ${cls}" viewBox="-90 -90 1180 1180" role="img" aria-label="Carrom board">
      <defs>
        <marker id="cb-arrowhead" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="4.5" markerHeight="4.5" orient="auto"><path d="M0 0L10 5L0 10z" fill="#fff"/></marker>
        <linearGradient id="cb-wood" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#dba465"/><stop offset="0.5" stop-color="#c98f50"/><stop offset="1" stop-color="#b87f42"/></linearGradient>
        <linearGradient id="cb-surface" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f8e6c8"/><stop offset="1" stop-color="#f0d3a2"/></linearGradient>
        <linearGradient id="cb-copper" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#a4672c"/><stop offset="0.55" stop-color="#8a5428"/><stop offset="1" stop-color="#6e3f1a"/></linearGradient>
        <radialGradient id="cb-pocket-g" cx="0.4" cy="0.4" r="0.7"><stop offset="0" stop-color="#241d19"/><stop offset="1" stop-color="#030202"/></radialGradient>
        <pattern id="cb-mesh" width="14" height="14" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><path d="M0 0 H14 M0 0 V14" stroke="#6b5a4a" stroke-width="1.6" opacity="0.55"/></pattern>
        <radialGradient id="cb-coin-w" cx="0.5" cy="0.5" r="0.5" fx="0.42" fy="0.38">${bands([[0, '#fffdf6'], [0.28, '#f1e8d2'], [0.31, '#c9bb98'], [0.36, '#f6efdc'], [0.56, '#ebe0c6'], [0.6, '#c2b38f'], [0.66, '#f1e9d4'], [0.88, '#dcd0b3'], [1, '#a99870']])}</radialGradient>
        <radialGradient id="cb-coin-b" cx="0.5" cy="0.5" r="0.5" fx="0.42" fy="0.38">${bands([[0, '#565a78'], [0.3, '#2c2f47'], [0.34, '#16182b'], [0.4, '#353955'], [0.6, '#23253a'], [0.66, '#16182b'], [0.72, '#2c2f47'], [1, '#0e0f1c']])}</radialGradient>
        <radialGradient id="cb-queen-g" cx="0.5" cy="0.5" r="0.5" fx="0.42" fy="0.38">${bands([[0, '#ff8a6a'], [0.28, '#e0442f'], [0.31, '#8f1d12'], [0.36, '#e65a43'], [0.56, '#cc3a26'], [0.6, '#7d170e'], [0.66, '#d9482f'], [0.88, '#b52d1b'], [1, '#5e0f08']])}</radialGradient>
        <radialGradient id="cb-striker-g" cx="0.5" cy="0.5" r="0.5" fx="0.42" fy="0.38">${bands([[0, '#fff'], [0.18, '#fff'], [0.2, '#d8351a'], [0.62, '#e23a1e'], [0.64, '#fff'], [0.72, '#fff'], [0.74, '#d8351a'], [1, '#97230f']])}</radialGradient>
      </defs>
      <rect class="cb-frame" x="-75" y="-75" width="1150" height="1150" rx="45"/>
      <rect class="cb-cushion" x="-6" y="-6" width="1012" height="1012"/>
      <rect class="cb-board" x="0" y="0" width="1000" height="1000"/>
      ${GRAIN}
      ${bars}
      ${corners}
      ${COMPASS}
      ${caps}
      ${pockets}
      <g data-shadow="1">${discs.map((d) => discHTML(v, d)).join('')}${striker}</g>
      ${over || ''}
    </svg>`;
  }

  /** Coins each team has pocketed, as two racks of nine that fill up, with a place for the queen. */
  function scoreHTML(v) {
    if (v.points) {
      const bar = (c) => `<div class="cb-pill cb-pts${v.queenHeld === c ? ' queen' : ''}"><i class="cb-side ${c}" aria-hidden="true"></i><b>${v.score[c]}</b><span class="cb-meter" aria-hidden="true"><i style="width:${Math.min(100, (v.score[c] / v.goal) * 100)}%"></i></span><small class="sr-only">of ${v.goal} points, ${colourLabel(c)}${v.queenHeld === c ? ', with the queen' : ''}</small></div>`;
      return `<div class="cb-score" aria-label="Points, first to ${v.goal}">${bar('w')}${bar('b')}</div>`;
    }
    const pill = (c) => `<div class="cb-pill ${c}${v.queenHeld === c ? ' queen' : ''}"><b>${v.score[c]}</b><span class="cb-rack" aria-hidden="true">${Array.from({ length: 9 }, (_, i) => `<i class="${i < v.score[c] ? c : ''}"></i>`).join('')}<i class="q${v.queenHeld === c ? ' on' : v.queenDue === c ? ' due' : ''}"></i></span><small class="sr-only">of 9 ${colourLabel(c)}${v.queenHeld === c ? ', and the queen' : v.queenDue === c ? ', the queen is not covered yet' : ''}</small></div>`;
    return `<div class="cb-score" aria-label="Coins pocketed">${pill('w')}${pill('b')}</div>`;
  }

  /** The striker's track under the board: drag the striker along it (or press the arrow keys) to place it on the baseline. */
  function sliderHTML(v) {
    const on = v.myTurn && !ui.anim;
    const pct = ((ui.aim.x - 20) / 60) * 100;
    return `<div class="cb-slider${on ? '' : ' off'}" data-slider role="slider" aria-label="Striker position along your baseline" aria-valuemin="20" aria-valuemax="80" aria-valuenow="${Math.round(ui.aim.x)}" aria-disabled="${on ? 'false' : 'true'}" tabindex="${on ? '0' : '-1'}">`
      + `<span class="cb-track"><i class="cb-end"></i><i class="cb-end r"></i></span><span class="cb-thumb ${colourOfMe(v) === 'w' ? 'w' : 'b'}" style="left:${pct}%"></span></div>`;
  }

  /** The controls under the board. They keep the same height on every turn, so the page does not jump when your turn starts. */
  function controlsHTML(v) {
    const on = v.myTurn && !ui.anim;
    const tip = on ? tipText() : 'Wait for your turn. Aim and flick when the striker is yours.';
    return `<div class="cb-controls">`
      + `<p class="hint cb-tip" aria-live="polite">${tip}</p>`
      + `</div>`;
  }

  /** What the player can do now, with the live aim and power. Short on purpose: the full keys are on the Rules sheet. */
  function tipText() {
    const { angle, power } = ui.aim;
    if (power <= 0) return 'Drag your striker along the baseline, then pull back on the board to aim. The further you pull, the faster. Let go to flick.';
    return `Aim ${Math.round(angle)}° · power ${power}%. Let go to flick, or press Enter on the striker.`;
  }

  function overlayHTML(v) {
    // shown once the last shot has finished playing (playback redraws the board when it ends)
    if (v.phase !== 'gameOver' || ui.anim) return '';
    const title = v.draw ? 'A draw' : v.winner === colourOfMe(v) ? 'You won!' : `${v.winnerNames ? esc(v.winnerNames) : 'A team'} won`;
    return `<div class="overlay"><div class="sheet"><h2>${title}</h2>
      <p class="hint" style="text-align:left">${esc(endText(v))}.</p>
      <div class="row" style="margin-top:12px">${ui.ctx.isHost ? '<button class="btn" data-cb="again">Play again</button>' : '<span class="hint">Waiting for the host to start another game</span>'}<button class="btn ghost" data-cb="leave">Leave table</button></div>
    </div></div>`;
  }

  /** What to say over the board when a shot has ended. A plain miss says nothing. */
  function callOf(e) {
    if (e.foul) return 'Foul: the striker went in';
    if (e.early) return 'Too soon: the queen first';
    if (e.queen === 'cover') return 'The queen! Now cover it';
    if (e.queen === 'covered') return e.gained ? `The queen! ${e.gained} points` : 'Queen covered!';
    if (e.queen === 'back') return 'The queen goes back: not covered';
    if (e.gained) return `${e.gained} points! Another shot`;
    if (e.others && !e.scored) return `${e.others > 1 ? `${e.others} coins` : 'That one is'} for ${e.colour === 'w' ? 'Black' : 'White'}`;
    return e.scored > 1 ? `${e.scored} in one shot!` : e.scored ? 'In! Another shot' : '';
  }
  function say(text) {
    if (!text) return;
    clearTimeout(ui.callTimer);
    ui.call = text;
    ui.callTimer = setTimeout(() => { ui.call = null; const el = ui.root && ui.root.querySelector('.cb-call'); if (el) el.hidden = true; }, 1700);
  }

  /** A shot through the physics this browser shares with the server. `discs` are the board and the striker as the shot begins. */
  const simOf = (e) => P.create([...e.start.board, { id: 'striker', kind: 'striker', colour: e.colour, r: P.RADIUS.striker, x: e.start.striker[0], y: e.start.striker[1], vx: e.start.striker[2], vy: e.start.striker[3] }]);
  const sameStart = (a, b) => a.start.striker.every((n, i) => n === b.start.striker[i]);

  function react(v, ctx) {
    // playback belongs to one table: another table (or a fresh join) starts from its own state, never from this table's frames
    const tableKey = ctx && ctx.room ? ctx.room.code : '';
    if (ui.animTable !== tableKey) { ui.animTable = tableKey; ui.anim = null; ui.seq = null; ui.sentSeq = null; ui.call = null; ui.arrive = null; ui.peer = null; ui.turns.clear(); }
    const e = v.shot, snd = window.CardTable.sound;
    if (ui.seq === null) { ui.seq = e ? e.seq : 0; return; }
    if (!e) { ui.anim = ui.anim && ui.anim.guess && v.seq === 0 && v.myTurn ? ui.anim : null; ui.seq = 0; return; } // a fresh match (Play again) has no shot yet: drop the old playback
    if (e.seq === ui.seq) return;
    ui.seq = e.seq; ui.sentSeq = null;
    if (v.phase === 'gameOver' && snd) {
      const mine = colourOfMe(v);
      const sound = v.draw ? 'round' : v.winner === mine ? 'win' : mine === null ? 'round' : 'lose';
      // the result sound belongs to this table: it is not played once the player has left it
      setTimeout(() => { if (ui.animTable === tableKey && ui.root && ui.root.isConnected) snd.play(sound); }, 900);
    }
    const shared = !!(e.start && e.start.v === P.VERSION);
    // my own shot is already moving: the server's answer is the same shot, so it just goes on
    if (ui.anim && ui.anim.guess && shared && e.seat === v.me && sameStart(e, ui.anim.shot)) { ui.anim.guess = false; ui.anim.seq = e.seq; ui.anim.shot = e; return; }
    if (snd) snd.play('place');
    ui.anim = { seq: e.seq, shot: e, guess: false, sim: shared ? simOf(e) : null, t: 0, hand: null, pose: null, t0: null, heard: 0, frames: e.keyframes, events: Array.isArray(e.events) ? e.events : [],
      end: e.keyframes.length ? e.keyframes[e.keyframes.length - 1].t : 0, setup: setupFor(e, v) };
    drawFrame(null, ui.anim);
    play(ui.anim);
  }

  /**
   * Another seat's striker is shown first on its own bar, slid along the bar to the spot it was set on, and held there for a
   * moment, so it never appears from off the board. A player whose aim was seen (onAim) already stands there. A seat's own shot needs no setup.
   * Bottom-frame coordinates; `move` and `ms` are in milliseconds.
   */
  function setupFor(e, v) {
    if (v.me >= 0 && e.seat === v.me) return null;
    const first = e.start ? ['striker', ...e.start.striker] : e.keyframes[0] && e.keyframes[0].d.find(([id]) => id === 'striker');
    if (!first) return null;
    if (ui.peer && ui.peer.id === v.players[e.seat].id && ui.peer.seq === e.seq - 1) return { from: rotP([0.5 + ui.peer.x * 0.3, BASE_Y], v.players[e.seat].side), to: [first[1], first[2]], move: 120, ms: 200 };
    return { from: rotP([0.5, BASE_Y], v.players[e.seat].side), to: [first[1], first[2]], move: 900, ms: 1250 };
  }

  /** Plays one shot on the board, then redraws from the final view. Stops if a newer state has replaced it. */
  function play(a) {
    const step = (now) => {
      if (ui.anim !== a) return; // superseded by a newer shot or a fresh match, which has already redrawn
      if (!ui.root || !ui.v || !ui.root.isConnected) { ui.anim = null; return; } // the table left the page: nothing to draw into
      if (!a.guess && ui.v.shot?.seq !== a.seq) { ui.anim = null; ui.ctx.rerender(); return; }
      if (drawFrame(now, a)) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  /**
   * Where each disc is at time t of a shot. Keyframes come about 30 times a second, so the discs move between the two
   * keyframes either side of t (a straight line), not in steps. A disc that is gone by the next keyframe (pocketed) fades
   * out over the interval. Returns [[id, x, y, alpha]]: alpha is 0..1 and only falls for a disc that is leaving.
   */
  function poseAt(frames, t) {
    if (!frames.length) return [];
    let i = 0;
    while (i + 1 < frames.length && frames[i + 1].t <= t) i += 1;
    const f0 = frames[i]; const f1 = frames[i + 1];
    if (!f1) return f0.d.map(([id, x, y]) => [id, x, y, 1]);
    const span = f1.t - f0.t;
    const k = span > 0 ? Math.min(1, Math.max(0, (t - f0.t) / span)) : 1;
    const next = new Map(f1.d.map(([id, x, y]) => [id, [x, y]]));
    const pose = f0.d.map(([id, x, y]) => {
      const n = next.get(id);
      return n ? [id, x + (n[0] - x) * k, y + (n[1] - y) * k, 1] : [id, x, y, 1 - k];
    });
    for (const [id, x, y] of f1.d) if (!f0.d.some(([other]) => other === id)) pose.push([id, x, y, k]); // a disc that comes into view
    return pose;
  }
  if (typeof window !== 'undefined') window.CarromPlayback = { poseAt, discs: () => ui.drawn }; // for the browser tests: what the canvas shows now

  /** One picture of a shot. Returns false when the shot is over and the table has been redrawn. */
  function drawFrame(now, a) {
    if (a.t0 === null && now !== null) a.t0 = now;
    const lead = a.setup ? a.setup.ms : 0; // the set-up slide and pause come before the shot
    const elapsed = now === null ? 0 : now - a.t0, inSetup = elapsed < lead;
    let t = inSetup ? 0 : (elapsed - lead) / 1000;
    a.hand = null;
    if (inSetup) {
      const k = Math.min(1, elapsed / a.setup.move);
      const e2 = k < 0.5 ? 2 * k * k : 1 - ((-2 * k + 2) ** 2) / 2; // ease in and out along the bar
      a.hand = [a.setup.from[0] + (a.setup.to[0] - a.setup.from[0]) * e2, a.setup.from[1] + (a.setup.to[1] - a.setup.from[1]) * e2];
    }
    let over;
    if (a.sim) {
      let steps = 0;
      while (!inSetup && !a.sim.done && a.sim.t < t && steps++ < 30) a.sim.step();
      if (steps > 30) { t = a.sim.t; a.t0 = now - lead - t * 1000; } // a slow phone plays the shot slower, not in jumps
      a.t = t; a.events = a.sim.events;
      over = a.sim.done && t >= a.sim.t + 0.25;
    } else {
      a.pose = a.hand ? a.frames[0].d.map(([id, x, y]) => (id === 'striker' ? [id, a.hand[0], a.hand[1], 1] : [id, x, y, 1])) : poseAt(a.frames, t);
      over = t >= a.end + 0.25 || t > 25;
    }
    // a sound for each knock, when the shot reaches it; knocks of one kind close together are one
    const snd = window.CardTable.sound;
    while (!inSetup && snd && a.heard < a.events.length && a.events[a.heard][0] <= t) {
      const [at, kind, speed] = a.events[a.heard++], last = (a.last = a.last || [-1, -1, -1]);
      // a late picture (background tab, slow device) skips knocks it is well past instead of bursting them out at once
      if (t - at > 0.2 || at - last[kind] < 0.025) continue;
      last[kind] = at;
      snd.play(kind === 2 ? 'pocket' : kind === 1 ? 'rail' : 'clack', speed);
      if (kind === 2 && navigator.vibrate) { try { navigator.vibrate(18); } catch (err) { /* not allowed */ } }
    }
    draw();
    if (inSetup || !over) return true;
    if (a.guess) { // the shot has run its course and the server has not answered yet: wait for it, but not for ever
      if (elapsed < 3000) return true;
      ui.anim = null; ui.sentSeq = null; ui.ctx.rerender(); return false;
    }
    if (a.sim) { for (const d of a.sim.discs) ui.turns.set(d.id, ((ui.turns.get(d.id) || 0) - d.a) % TAU); ui.turns.delete('striker'); }
    // discs that go back on the board are set down, not just there
    const were = new Set((a.sim ? a.sim.discs : []).map((d) => d.id)), back = a.sim && !reduced() ? ui.v.board.filter((d) => !were.has(d.id)).map((d) => d.id) : [];
    if (back.length) ui.arrive = { ids: new Set(back), at: performance.now(), raf: 0 };
    say(callOf(a.shot));
    ui.anim = null; ui.ctx.rerender(); // the app redraws the table (with its turn timer and toolbar) from the current state
    return false;
  }

  /** Identifies the board a drag was started on: the table, the phase, the shot count and whose turn it is. */
  const boardKeyOf = (v, ctx) => `${ctx && ctx.room ? ctx.room.code : ''}|${v.phase}|${v.shots}|${v.turn}`;

  function render(root, v, ctx) {
    ui.ctx = ctx; ui.root = root; ui.v = v;
    // a drag survives a redraw that leaves its board as it was: the redraw waits for the pointer to let go. Any other change cancels it.
    if (ui.dragging && ui.dragKey === boardKeyOf(v, ctx)) { ui.deferred = { root, v, ctx }; return; }
    ui.dragging = false; ui.dragMoved = false; ui.dragKey = null; ui.deferred = null;
    remember(v);
    react(v, ctx);
    const playing = v.phase === 'playing' && v.me >= 0;
    // a resignation confirmation belongs to one match at one table: a new shot, a finished game or another table clears it
    if (ui.resignArmed && ui.armKey !== armKeyOf(v, ctx)) ui.resignArmed = false;
    root.innerHTML = `<div class="wz carrom-game" data-game="carrom">
      <div class="wz-top"><div class="wz-round"><b>${esc(v.name)}</b><span class="label"> · ${v.shots} shots</span></div>
        ${CardTable.toolbarSeed(`<button class="btn ghost small" data-cb="rules">Rules</button>${playing ? `<button class="btn ghost small" data-cb="resign">${ui.resignArmed ? 'Tap again to resign' : 'Resign'}</button>` : ''}`, 'cb')}</div>
      ${seatsHTML(v)}
      ${scoreHTML(v)}
      <div class="cb-board-wrap">${boardHTML(v)}<p class="cb-call" role="status"${ui.call ? '' : ' hidden'}>${esc(ui.call || '')}</p></div>
      ${sliderHTML(v)}
      ${controlsHTML(v)}
      <div class="wz-status ${v.myTurn && !ui.anim ? 'mine' : ''}"><span>${guidance(v)}</span></div>
      ${overlayHTML(v)}</div>`;
    if (!ui.canvas) { ui.canvas = document.createElement('canvas'); ui.canvas.className = 'cb-discs'; ui.canvas.setAttribute('aria-hidden', 'true'); }
    root.querySelector('.cb-svg').after(ui.canvas);
    fitSlider(); syncSight(); draw();
    // the page may still move its bars (Ready, toolbar) after this, which changes the board's size: measure again just before it is painted
    requestAnimationFrame(() => { if (ui.root === root && root.isConnected && root.querySelector('.cb-svg')) { fitSlider(); draw(); } });
    root.onclick = onClick;
    root.onkeydown = onKey;
    root.onpointerdown = onPointerDown;
    root.onpointermove = onPointerMove;
    root.onpointerup = onPointerUp;
    root.onpointercancel = onPointerCancel;
    root.onlostpointercapture = onPointerCancel;
  }

  function armKeyOf(v, ctx) { return `${ctx.room ? ctx.room.code : ''}|${v.phase}|${v.shots}`; }

  // ---- aiming ----

  /** The pointer, in display coordinates (the viewer's own bottom), from a pointer event on the board. */
  function pointerDisplay(e) {
    const svg = e.target.closest('.cb-svg');
    if (!svg) return null;
    const pt = svg.createSVGPoint();
    pt.x = e.clientX; pt.y = e.clientY;
    const q = pt.matrixTransform(svg.getScreenCTM().inverse());
    return svgToDisp(q.x, q.y);
  }

  /**
   * Sets the aim from a pull: from where the finger went down to where it is now, wherever on the board that is, so the hand never has to
   * cover the striker. The flick goes the other way. Tenths of a degree: a whole one is half a coin at the far end of the board.
   */
  function aimFrom([X, Y]) {
    const dx = ui.pullFrom[0] - X, dy = ui.pullFrom[1] - Y, len = Math.hypot(dx, dy);
    ui.aim.power = dy <= 0.01 || len < PULL[0] ? 0 : Math.max(1, Math.round(Math.min(1, (len - PULL[0]) / (PULL[1] - PULL[0])) * 100));
    ui.aim.angle = ui.aim.power ? Math.round(Math.max(-ANGLE_MAX, Math.min(ANGLE_MAX, (Math.atan2(dx, dy) * 180) / Math.PI)) * 10) / 10 : 0;
    syncAim(); tell(ui.aim.power > 0);
  }

  /** Updates the arrow and tip text without rebuilding the board. */

  /**
   * The slider is the board's own baseline: its track runs from the viewer's baseline end dot (0.2) to the other (0.8), so a
   * striker value and the striker on the board are the same spot. Called after each draw and when the page changes size.
   */
  function fitSlider() {
    const root = ui.root;
    if (!root) return;
    const slider = root.querySelector('.cb-slider'), track = root.querySelector('.cb-track'), svg = root.querySelector('.cb-svg');
    if (!slider || !track || !svg) return;
    const dots = [...svg.querySelectorAll('.cb-base-dot')].map((d) => d.getBoundingClientRect());
    if (dots.length < 2) return;
    const lowest = Math.max(...dots.map((r) => r.top)); // the viewer's own baseline is always the bottom one
    const own = dots.filter((r) => Math.abs(r.top - lowest) < 2).map((r) => r.left + r.width / 2);
    if (own.length < 2) return;
    const s = slider.getBoundingClientRect();
    track.style.left = `${Math.min(...own) - s.left}px`;
    track.style.right = `${s.right - Math.max(...own)}px`;
    positionThumb();
  }

  /** The thumb sits on the track at the striker's value (20 to 80). */
  function positionThumb() {
    const root = ui.root;
    if (!root) return;
    const slider = root.querySelector('.cb-slider'), track = root.querySelector('.cb-track'), thumb = root.querySelector('.cb-thumb');
    if (!slider || !track || !thumb) return;
    const s = slider.getBoundingClientRect(), t = track.getBoundingClientRect();
    thumb.style.left = `${t.left - s.left + ((ui.aim.x - 20) / 60) * t.width}px`;
  }
  window.addEventListener('resize', () => { if (ui.root && ui.root.isConnected) { fitSlider(); draw(); } });
  if (window.ResizeObserver) { let last = null; const ro = new ResizeObserver(() => { fitSlider(); draw(); }); new MutationObserver(() => { if (ui.canvas && ui.canvas !== last) { last = ui.canvas; ro.observe(last); } }).observe(document.body, { childList: true, subtree: true }); }

  function syncAim() {
    const root = ui.root;
    if (!root) return;
    const svg = root.querySelector('.cb-svg');
    const striker = svg && svg.querySelector('[data-id="striker"]');
    if (striker) { const [sx, sy] = dispToSvg([ui.aim.x / 100, BASE_Y]); striker.setAttribute('cx', sx); striker.setAttribute('cy', sy); striker.setAttribute('aria-valuenow', String(Math.round(ui.aim.x))); }
    const ring = svg && svg.querySelector('.cb-ring');
    if (ring) { const [rx, ry] = dispToSvg([ui.aim.x / 100, BASE_Y]); ring.setAttribute('cx', rx); ring.setAttribute('cy', ry); ring.classList.toggle('set', ui.aim.power > 0); }
    const slider = root.querySelector('[data-slider]');
    positionThumb();
    if (slider) slider.setAttribute('aria-valuenow', String(Math.round(ui.aim.x)));
    const tip = root.querySelector('.cb-tip');
    if (tip) tip.textContent = tipText();
    if (!ui.painting) { ui.painting = true; requestAnimationFrame(() => { ui.painting = false; syncSight(); draw(); }); } // once a picture, however fast the finger is
  }

  function onPointerDown(e) {
    const v = ui.v;
    const slider = e.target.closest && e.target.closest('[data-slider]');
    if (!v || !v.myTurn || ui.anim || !(slider || e.target.closest('.cb-svg'))) return;
    if (e.button !== 0) return; // a middle or right button does not flick
    if (ui.dragging) return; // a second finger does not take over the drag
    ui.dragging = true;
    ui.pointerId = e.pointerId;
    ui.dragMoved = false;
    ui.dragKey = boardKeyOf(v, ui.ctx);
    ui.downAt = [e.clientX, e.clientY];
    if (slider) {
      ui.mode = 'slide';
      if (slider.setPointerCapture) slider.setPointerCapture(e.pointerId);
      placeAt(sliderX(e));
      return;
    }
    const svg = e.target.closest('.cb-svg');
    if (svg.setPointerCapture) svg.setPointerCapture(e.pointerId);
    // the striker is set only from the slider under the board; a drag on the board pulls the aim back, never moves the striker
    ui.mode = 'aim';
    ui.pullFrom = pointerDisplay(e);
    if (ui.pullFrom) aimFrom(ui.pullFrom); else ui.dragging = false;
  }

  /** The striker's spot along the baseline (0.2 to 0.8) for a pointer on the slider track under the board. */
  function sliderX(e) {
    const track = ui.root && ui.root.querySelector('.cb-track');
    if (!track) return ui.aim.x / 100;
    const r = track.getBoundingClientRect();
    return 0.2 + 0.6 * Math.max(0, Math.min(1, (e.clientX - r.left) / (r.width || 1)));
  }

  /** Moves the striker along the baseline. A new spot needs a new aim, so the aim is cleared when it moves. */
  function placeAt(x) {
    const next = Math.round(Math.max(20, Math.min(80, x * 100)) * 5) / 5; // steps of a fifth: a tenth of a coin
    if (next === ui.aim.x) return;
    ui.aim.x = next; ui.aim.angle = 0; ui.aim.power = 0;
    syncAim(); tell(true);
  }

  function onPointerMove(e) {
    if (!ui.dragging || e.pointerId !== ui.pointerId) return;
    // a drag counts once the pointer is TAP_PX away from where it went down: a tap, or a pixel of jitter, only aims
    if (!ui.dragMoved && Math.hypot(e.clientX - ui.downAt[0], e.clientY - ui.downAt[1]) > TAP_PX) ui.dragMoved = true;
    if (ui.mode === 'slide') { placeAt(sliderX(e)); return; }
    const p = pointerDisplay(e);
    if (!p) return;
    aimFrom(p);
  }

  /** Releasing a pull flicks with the aim it ends on. Placing the striker never flicks, nor does a tap or a cancelled pointer. */
  function onPointerUp(e) {
    if (!ui.dragging || e.pointerId !== ui.pointerId) return;
    const moved = ui.dragMoved;
    ui.dragging = false;
    if (!moved && ui.mode === 'aim') clearAim();
    if (moved && ui.mode === 'aim') {
      const p = pointerDisplay(e);
      if (p) aimFrom(p);
      fire();
    }
    flushDeferred();
  }

  /** Applies the redraw that waited for a drag. */
  function flushDeferred() {
    const d = ui.deferred;
    // the host renderer sets up the toolbar, voice, settings and timer after every redraw
    if (d) { ui.deferred = null; d.ctx.rerender(); }
  }

  /** A cancelled pointer, or one that lost its capture, ends its drag without a flick. Other pointers are ignored. */
  function onPointerCancel(e) {
    if (!ui.dragging || (e && e.pointerId !== ui.pointerId)) return;
    ui.dragging = false; ui.dragMoved = false;
    if (ui.mode === 'aim' && !ui.anim) clearAim();
    flushDeferred();
  }

  const clearAim = () => { ui.aim.angle = 0; ui.aim.power = 0; syncAim(); tell(false); };

  /**
   * Sends the current aim as a flick, if it is my turn, nothing is playing and the power is set, and plays it at once: the physics here is
   * the server's, so there is nothing to wait for. With no answer (a refused shot) the striker goes back to its place.
   */
  function fire() {
    const v = ui.v, ctx = ui.ctx;
    if (!v || !ctx || !v.myTurn || ui.anim || ui.aim.power <= 0 || ui.sentSeq === v.seq) return;
    clearTimeout(ui.tellTimer);
    const shot = myShot(), me = strikerFrom(v.mySide || 0, colourOfMe(v), shot);
    // the flick names the board it was aimed at, so a duplicate sent after a shot is rejected by the server
    ctx.act({ type: 'flick', x: shot.x, angle: shot.angle, power: shot.power, seq: v.seq });
    if (v.board.some((c) => Math.hypot(c.x - me.x, c.y - me.y) < c.r + me.r)) return; // the server will say no: the striker lies on a piece
    ui.sentSeq = v.seq;
    const guess = { seat: v.me, colour: me.colour, start: { v: P.VERSION, striker: [me.x, me.y, me.vx, me.vy], board: v.board } }, snd = window.CardTable.sound;
    if (snd) snd.play('clack', shot.power * 0.7);
    ui.anim = { seq: null, shot: guess, guess: true, sim: simOf(guess), t: 0, hand: null, pose: null, t0: null, heard: 0, events: [], setup: null };
    ui.dragging = false;
    ctx.rerender();
    play(ui.anim);
  }

  /** Shows the others where this player is aiming, at most ten times a second and always the last place. */
  function tell(on) {
    const send = window.CardTable.sendAim, can = () => ui.v && ui.v.myTurn && !ui.anim;
    if (!send || !can()) return;
    clearTimeout(ui.tellTimer);
    const go = () => { if (!can()) return; ui.told = Date.now(); const a = ui.aim; send({ on, seq: ui.v.seq, x: (a.x - 50) / 30, angle: a.angle / ANGLE_MAX, power: a.power / 100, hook: 0 }); };
    const wait = 100 - (Date.now() - (ui.told || 0));
    if (wait <= 0) go(); else ui.tellTimer = setTimeout(go, wait);
  }
  /** Another player's aim arrived (app.js). Bowling listens for the same message, so whoever listened before still hears it. */
  const heardBefore = window.CardTable.onAim;
  window.CardTable.onAim = (m) => {
    if (heardBefore) heardBefore(m);
    if (!ui.v || !ui.root || !ui.root.isConnected) return;
    ui.peer = m;
    if (!ui.anim && peerAim(ui.v)) { syncSight(); draw(); }
  };

  /** The striker from the keyboard: Left/Right place it, Shift+Left/Right turn it, Up/Down set the power. */
  function onKey(e) {
    const v = ui.v;
    if (!v || !v.myTurn || ui.anim || !e.target.closest) return;
    if (e.target.closest('[data-slider]') && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) { e.preventDefault(); placeAt((Math.round(ui.aim.x) + (e.key === 'ArrowLeft' ? -1 : 1)) / 100); return; }
    if (!e.target.closest('[data-id="striker"]')) return;
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fire(); return; }
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: 1, ArrowDown: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') ui.aim.power = Math.max(0, Math.min(100, ui.aim.power + 5 * step));
    else if (e.shiftKey) ui.aim.angle = Math.max(-ANGLE_MAX, Math.min(ANGLE_MAX, ui.aim.angle + 2 * step));
    else placeAt((Math.round(ui.aim.x) + step) / 100);
    syncAim(); tell(ui.aim.power > 0);
  }

  function onClick(e) {
    const el = e.target.closest('[data-cb]');
    const v = ui.v, ctx = ui.ctx;
    if (!el || !v || !ctx) return;
    switch (el.dataset.cb) {
      case 'rules': ctx.showRules(); break;
      case 'again': ctx.rematch(); break;
      case 'leave': ui.resignArmed = false; ctx.leave(); break;
      case 'resign':
        if (!ui.resignArmed) { ui.resignArmed = true; ui.armKey = armKeyOf(v, ctx); ctx.rerender(); break; }
        ui.resignArmed = false; ctx.act({ type: 'resign' }); break;
    }
  }


  // ---- how-to-play pictures: the real board, drawn with the same code as the table ----

  /** The opening layout, the same rings as games/carrom/engine.js: the queen, then six and twelve coins alternating in colour. */
  function openingCoins() {
    const sp = 2 * 0.022, cells = [];
    for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) {
      if (Math.abs(a + b) > 2) continue;
      const x = 0.5 + sp * (a + b / 2), y = 0.5 + sp * (b * Math.sqrt(3) / 2);
      cells.push({ x, y, ring: Math.max(Math.abs(a), Math.abs(b), Math.abs(a + b)), angle: Math.atan2(y - 0.5, x - 0.5) });
    }
    const colour = new Map();
    for (const ring of [1, 2]) cells.filter((c) => c.ring === ring).sort((p, q) => p.angle - q.angle).forEach((c, i) => colour.set(c, i % 2 === 0 ? 'w' : 'b'));
    return cells.map((c, i) => c.ring === 0 ? { id: 'q', kind: 'queen', colour: null, x: c.x, y: c.y, r: 0.022 } : { id: 'c' + i, kind: 'coin', colour: colour.get(c), x: c.x, y: c.y, r: 0.022 });
  }

  const arrowTo = (a, b, dashed) => { const [x1, y1] = dispToSvg(a), [x2, y2] = dispToSvg(b); return `<line class="cb-aim${dashed ? ' dashed' : ''}" marker-end="url(#cb-arrowhead)" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`; };
  const strikerAt = (x, y) => ({ id: 'striker', kind: 'striker', colour: 'w', x, y, r: 0.026 });
  const coinAt = (id, colour, x, y) => ({ id, kind: 'coin', colour, x, y, r: 0.022 });
  const queenAt = (x, y) => ({ id: 'q', kind: 'queen', colour: null, x, y, r: 0.022 });

  /** The picture for each rule card, in the order of the rules in games/carrom/index.js. */
  const SCENES = [
    () => ({ discs: openingCoins() }),                                           // the board
    () => ({ discs: openingCoins().concat(strikerAt(0.5, BASE_Y)), over: arrowTo([0.5, BASE_Y], [0.5, 0.36]) + `<circle class="cb-ring set" cx="500" cy="${u(1 - BASE_Y)}" r="70"/>` }), // take the shot
    () => ({ discs: [coinAt('c1', 'w', 0.3, 0.3), strikerAt(0.45, 0.18), coinAt('c2', 'b', 0.62, 0.6)], over: arrowTo([0.3, 0.3], [0.05, 0.05], true) + arrowTo([0.45, 0.18], [0.33, 0.28]) }), // pocketing
    () => ({ discs: [queenAt(0.7, 0.7), coinAt('c1', 'w', 0.62, 0.62), strikerAt(0.5, 0.35)], over: arrowTo([0.7, 0.7], [0.95, 0.95], true) + arrowTo([0.62, 0.62], [0.9, 0.98], true) }), // the queen
    () => ({ discs: [strikerAt(0.06, 0.06), coinAt('c1', 'w', 0.4, 0.4)], over: `<g class="cb-cross"><line x1="120" y1="900" x2="200" y2="980"/><line x1="200" y1="900" x2="120" y2="980"/></g>` }), // the striker
    () => ({ discs: [coinAt('c1', 'w', 0.8, 0.8), coinAt('c2', 'w', 0.3, 0.7), coinAt('c3', 'b', 0.55, 0.45)], over: arrowTo([0.8, 0.8], [0.97, 0.97], true) }), // winning
    () => ({ discs: [coinAt('c1', 'b', 0.25, 0.55), coinAt('c2', 'w', 0.5, 0.55), queenAt(0.75, 0.55)], over: [['10', 0.25], ['20', 0.5], ['50', 0.75]].map(([t, x]) => { const [sx, sy] = dispToSvg([x, 0.4]); return `<text x="${sx}" y="${sy}" text-anchor="middle" font-size="72" font-weight="600" fill="#16182b">${t}</text>`; }).join('') }), // points
  ];
  window.CardTable.howtoArt = window.CardTable.howtoArt || {};
  window.CardTable.howtoArt.carrom = (i) => {
    const scene = SCENES[i];
    if (!scene) return '';
    const { discs, over } = scene();
    const strikerDisc = discs.find((d) => d.kind === 'striker');
    const rest = discs.filter((d) => d.kind !== 'striker');
    const sHTML = strikerDisc ? discHTML({ me: -1 }, strikerDisc).replace('data-id="striker"', '') : '';
    return boardSVG({ me: -1 }, rest, sHTML, over || '', 'cb-art-board');
  };

  window.CardTable.register('carrom', { render });
})();
