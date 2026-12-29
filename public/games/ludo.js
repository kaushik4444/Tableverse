/* Ludo table renderer: a cross board for 2-4 players, or a six-arm board for 5-6, drawn as one SVG, glossy tokens on top,
 * and a single compact turn bar.
 * Rules and server state live in games/ludo/engine.js; this file only draws a view and sends { roll | ready | move }.
 *
 * Two boards share one interface (see geometry below): where(seat, pos, t) gives the centre of the square a token
 * stands on, and ringKey tells tokens that share a square apart. Board coordinates: the cross is 15 x 15 cells, the
 * six-arm board is 100 x 100 units. The square board is unchanged from before 5-6 player support. */
(() => {
  'use strict';
  const gi = (name, cls) => (window.TvIcons && window.TvIcons.g ? window.TvIcons.g(name, cls) : ''); // a small piece or shape (public/icons.js), decoration only
  const { esc } = window.CardTable;

  const SEAT = [
    { name: 'red', hex: '#e23a1e', dark: '#97230f', light: '#fbd0c8' },
    { name: 'green', hex: '#0f8a5a', dark: '#09593a', light: '#c3e6d6' },
    { name: 'yellow', hex: '#f6b100', dark: '#8a5a00', light: '#fde9ae' },
    { name: 'blue', hex: '#1d4ed8', dark: '#123494', light: '#c6d4f8' },
    { name: 'orange', hex: '#f08030', dark: '#9c4408', light: '#fcdcc2' },
    { name: 'purple', hex: '#7a4fcf', dark: '#4c2b90', light: '#dccff5' },
  ];
  // Seats used for n players. Two players sit opposite each other on the cross, as on a real board.
  const seatsFor = (n) => (n === 2 ? [0, 2] : Array.from({ length: n }, (_, i) => i));

  // rotate a point (cell units) a quarter turn clockwise, k times
  const rot = ([x, y], k) => { for (let i = 0; i < k; i++) [x, y] = [15 - y, x]; return [x, y]; };
  const center = ([c, r]) => [c + 0.5, r + 0.5];

  // ---- Cross board (2-4 players), cell units on 15 x 15 ----
  // Ring: 13 squares for seat 0 (start square first), rotated for the next three seats.
  const RING0 = [[1, 6], [2, 6], [3, 6], [4, 6], [5, 6], [6, 5], [6, 4], [6, 3], [6, 2], [6, 1], [6, 0], [7, 0], [8, 0]];
  const CROSS_RING = [];
  for (let k = 0; k < 4; k++) for (const cell of RING0) CROSS_RING.push(rot(center(cell), k).map((v) => v - 0.5));
  // Home column for seat 0: five squares leading to the centre; the finished position sits in the centre triangle.
  const LANE0 = [[1, 7], [2, 7], [3, 7], [4, 7], [5, 7]];
  const crossLane = (seat) => LANE0.map((cell) => rot(center(cell), seat).map((v) => v - 0.5));
  const YARD0 = [[1.9, 1.9], [4.1, 1.9], [1.9, 4.1], [4.1, 4.1]]; // token slots in the top-left yard
  const HOME0 = [[6.45, 7.05], [6.45, 7.5], [6.45, 7.95], [6.85, 7.5]]; // finished tokens in the seat's centre triangle
  const CROSS = {
    S: 15, fan: 1, track: 52, lap: 51, finished: 56, starts: [0, 13, 26, 39],
    safe: new Set([0, 8, 13, 21, 26, 34, 39, 47]), // ring squares that protect from capture
    where(seat, pos, t) {
      if (pos === -1) return rot(YARD0[t], seat);
      if (pos === this.finished) return rot(HOME0[t % 4], seat);
      if (pos >= this.lap) return center(crossLane(seat)[pos - this.lap]);
      return center(CROSS_RING[(this.starts[seat] + pos) % this.track]);
    },
  };

  // ---- Six-arm board (5-6 players). The server sends the board (games/ludo/board.js): the track squares in order,
  // each seat's start, its five home-lane squares, the hexagon, the home triangles and the yards, all in 100 x 100
  // units. Here it is only drawn; the same data drives the rules, so the two cannot disagree.
  const hexGeo = (b) => ({
    S: 100, fan: 100 / 15, track: b.track.length, lap: b.track.length - 1, finished: b.track.length + 4,
    starts: b.starts, safe: new Set(b.safe),
    where(seat, pos, t) {
      if (pos === -1) return b.yards[seat].slots[t];
      if (pos === this.finished) return b.finished[seat];
      if (pos >= this.lap) return b.lanes[seat][pos - this.lap].p;
      return b.track[(this.starts[seat] + pos) % this.track].p;
    },
  });
  const CROSS_GEO = CROSS;
  const ringKey = (geo, seat, pos) => (pos >= 0 && pos < geo.lap ? 'r' + ((geo.starts[seat] + pos) % geo.track) : null);

  const ui = { puffs: [], ctx: null, latest: null, root: null, rollSeq: null, positions: new Map(), seq: null, isHex: false,
    key: null, feeds: new Map(), disp: new Map(), plans: new Map(), snaps: new Map(), timer: null, holdUntil: 0, geo: CROSS };
  const STEP_MS = 400; // one square per step, so every square of the walk can be followed (the server waits for this too)
  const SNAP_MS = 800; // a captured token stays visible a moment before it goes back to its yard
  const busy = () => ui.plans.size > 0 || ui.snaps.size > 0 || Date.now() < ui.holdUntil;
  const shownPos = (id, pos) => (ui.disp.has(id) ? ui.disp.get(id) : pos);

  /** Two tokens each stand in opposite corners of the yard, not side by side. */
  const slotOf = (v, t) => (v.count === 2 ? [0, 3][t] : t);
  /** The square a token stands on, by its id, in board units. */
  function spotOf(v, id, pos) {
    const [i, t] = id.split('-').map(Number), p = v.players[i];
    return ui.geo.where(Number.isInteger(p.seat) ? p.seat : seatsFor(v.n)[i], pos, slotOf(v, t));
  }
  const PUFF_MS = 900;
  /** A small burst on the board: where a token was sent back, or in the middle when one gets home. */
  function puff(v, id, pos, kind) {
    const [x, y] = spotOf(v, id, pos), p = v.players[Number(id.split('-')[0])], seat = Number.isInteger(p.seat) ? p.seat : 0;
    ui.puffs.push({ x, y, kind, seat, at: Date.now() });
  }
  function puffsHTML() {
    const now = Date.now();
    ui.puffs = ui.puffs.filter((q) => now - q.at < PUFF_MS);
    return ui.puffs.map((q) => `<span class="ludo-puff ${q.kind}" aria-hidden="true" style="left:${(q.x / ui.geo.S) * 100}%;top:${(q.y / ui.geo.S) * 100}%;--c:${SEAT[q.seat].hex};--t:${q.at - now}ms">${'<i></i>'.repeat(q.kind === 'home' ? 10 : 7)}</span>`).join('');
  }

  /** Decide, per token, whether it walks forward square by square (a move), waits and then drops home (a capture) or just appears. */
  function planMoves(v) {
    const key = (ui.ctx && ui.ctx.room && ui.ctx.room.code) + ':' + v.players.map((p) => p.id).join();
    const fresh = ui.key !== key || v.phase === 'ready';
    ui.key = key;
    if (fresh) {
      if (ui.timer) clearInterval(ui.timer);
      ui.timer = null;
      ui.disp.clear(); ui.plans.clear(); ui.snaps.clear(); ui.puffs = [];
      ui.holdUntil = 0;
    }
    v.players.forEach((p, i) => p.tokens.forEach((pos, t) => {
      const id = `${i}-${t}`;
      if (fresh || !ui.disp.has(id)) { ui.disp.set(id, pos); ui.plans.delete(id); ui.snaps.delete(id); return; }
      const cur = ui.disp.get(id);
      if (cur === pos) { ui.plans.delete(id); ui.snaps.delete(id); return; }
      if (pos > cur && pos - cur <= 12 && !(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches)) { ui.plans.set(id, pos); ui.snaps.delete(id); }
      else if (pos === -1) { ui.plans.delete(id); ui.snaps.set(id, pos); } // captured: its walk is dropped, it returns once the capturing token has arrived
      else { ui.disp.set(id, pos); ui.plans.delete(id); } // anything else (a rewind after a reconnect): no walking
    }));
    if (busy() && !ui.timer) ui.timer = setInterval(tick, STEP_MS);
  }
  function tick() {
    if (!ui.root || !ui.root.isConnected || !ui.latest) { clearInterval(ui.timer); ui.timer = null; ui.plans.clear(); ui.snaps.clear(); return; }
    if (ui.plans.size) {
      for (const [id, to] of [...ui.plans]) {
        ui.disp.set(id, ui.disp.get(id) + 1);
        if (ui.disp.get(id) >= to) { ui.disp.set(id, to); ui.plans.delete(id); if (to === ui.geo.finished) puff(ui.latest, id, to, 'home'); }
      }
      if (!ui.plans.size) ui.holdUntil = Date.now() + (ui.snaps.size ? SNAP_MS : STEP_MS); // keep controls gated through the final landing transition
    } else if (ui.snaps.size && Date.now() >= ui.holdUntil) {
      for (const [id, to] of ui.snaps) { puff(ui.latest, id, ui.disp.get(id), 'sent'); ui.disp.set(id, to); }
      ui.flying = new Set(ui.snaps.keys());
      ui.snaps.clear(); ui.holdUntil = Date.now() + SNAP_MS;
    } else if (Date.now() >= ui.holdUntil) { ui.flying = null; clearInterval(ui.timer); ui.timer = null; }
    // The app's renderer draws whatever screen is current (this table, or the lobby / home after leaving it). Drawing the board
    // directly would paint it over the home screen, because the root element stays in the page.
    if (ui.ctx && ui.ctx.rerender) ui.ctx.rerender();
    else render(ui.root, ui.latest, ui.ctx);
  }

  const feedKey = () => (ui.ctx && ui.ctx.room ? ui.ctx.room.code : null);
  /** Every new log line goes into the shared feed (the last few float over the board), and the moments worth a look are held in the
   * middle of the screen for a moment: a six, a token sent home, a token reaching the centre. The first look at a table only records
   * where it is (no replay after a reload), and a game that starts over (the numbering going back) begins a new epoch. */
  function feedSync(v) {
    const key = feedKey();
    if (!key || !window.GameFeed || !v.log) return;
    const total = v.logTotal || 0;
    const roll = v.lastRoll ? v.lastRoll.no : 0;
    const st = ui.feeds.get(key);
    if (!st) { ui.feeds.set(key, { total, roll, epoch: 0 }); return; }
    if (total < st.total) { st.epoch += 1; st.total = 0; st.roll = 0; }
    const fresh = v.log.filter((x) => x.id >= st.total);
    st.total = total;
    const sixNew = v.lastRoll && v.lastRoll.dice === 6 && v.lastRoll.no > st.roll;
    st.roll = roll;
    if (!fresh.length) return;
    const ICON = { capture: gi('blast'), home: gi('flag'), miss: gi('skip'), roll: gi('die'), move: '•' };
    window.GameFeed.add(key, fresh.map((x) => ({ id: `lt-${key}-${st.epoch}-${x.id}`, tone: x.kind === 'capture' ? 'take' : x.kind === 'home' ? 'win' : x.kind === 'miss' ? 'skip' : 'play', html: `${ICON[x.kind] || '•'} <b>${esc(x.by)}</b> ${esc(x.card)}` })));
    if (v.phase === 'gameOver') return;
    const cap = fresh.find((x) => x.kind === 'capture');
    const home = fresh.find((x) => x.kind === 'home');
    // the words wait until the token has walked there, so they do not cover what they tell about
    const m = v.lastMove, still = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
    const walk = m && !still ? (m.from < 0 ? 1 : m.to - m.from) * STEP_MS : 0;
    const spot = (o, ms) => { if (ms) setTimeout(() => { if (ui.ctx && feedKey() === key) window.GameFeed.spotlight(o); }, ms); else window.GameFeed.spotlight(o); };
    if (cap) spot({ card: `<span class="ludo-spot">${gi('blast')}</span>`, caption: `${esc(cap.by)} ${esc(cap.card)}`, tone: 'take', ms: 1600 }, walk && walk + SNAP_MS);
    else if (home) spot({ card: `<span class="ludo-spot">${gi('flag')}</span>`, caption: `${esc(home.by)} ${esc(home.card)}`, tone: 'win', ms: 1500 }, walk && walk + 500);
    else if (sixNew) {
      const by = v.players[v.lastRoll.by] ? esc(v.players[v.lastRoll.by].name) : 'A player';
      window.GameFeed.spotlight({ card: dieHTML(6, false), caption: v.lastRoll.outcome === 'forfeit' ? `${by} rolled a third six and lost the turn` : `${by} rolled a six!`, tone: v.lastRoll.outcome === 'forfeit' ? 'skip' : 'lay', ms: 1400 });
    }
  }

  const won = (v) => v.me >= 0 && (v.winners && v.winners.length ? v.winners.includes(v.me) : v.me === v.winner);
  /** Sounds for dice, moves, captures and the finish, from the shared soft palette other games already use. */
  function react(v) {
    const snd = window.CardTable.sound;
    if (!snd) return;
    const e = v.event;
    if (ui.seq === null) { ui.seq = e ? e.seq : 0; return; } // first render (page load or reconnect): no replay
    if (e && e.seq !== ui.seq) {
      ui.seq = e.seq;
      if (v.phase === 'gameOver') snd.play(won(v) ? 'fanfare' : 'lose');
      else {
        const last = (v.log || []).slice(-1)[0];
        if (last && last.kind === 'capture') snd.play('fold'); // a sharp swish: someone is sent home
        else if (last && last.kind === 'home') snd.play('collect'); // a token reaches the centre
        else if (last && last.kind === 'roll') snd.play('dice');
        else snd.play('card');
      }
    }
  }

  // The board keeps its colours whoever is playing: every seat's squares, yard and home are drawn. Only the tokens depend on the players.
  function crossSVG(seats, turnK = -1) {
    const G = CROSS;
    const ALL = [0, 1, 2, 3];
    const cells = [];
    const rect = (c, r, fill) => `<rect x="${c + 0.04}" y="${r + 0.04}" width="0.92" height="0.92" rx="0.3" fill="${fill}" stroke="#94a3b8" stroke-width="0.05"/>`;
    CROSS_RING.forEach(([c, r], i) => {
      const startSeat = G.starts.indexOf(i);
      const used = startSeat >= 0 && ALL.includes(startSeat);
      cells.push(rect(c, r, startSeat >= 0 ? (used ? SEAT[startSeat].hex : SEAT[startSeat].light) : '#f1f5f9'));
      if (G.safe.has(i) && startSeat < 0) cells.push(`<text x="${c + 0.5}" y="${r + 0.72}" text-anchor="middle" font-size="0.62" fill="#8d93a8">★</text>`);
      if (startSeat >= 0) cells.push(`<text x="${c + 0.5}" y="${r + 0.72}" text-anchor="middle" font-size="0.62" fill="#fff">★</text>`);
    });
    for (let k = 0; k < 4; k++) crossLane(k).forEach(([c, r]) => cells.push(rect(c, r, ALL.includes(k) ? SEAT[k].hex : '#e2e8f0')));
    const yards = [0, 1, 2, 3].map((k) => {
      const active = ALL.includes(k);
      const [x, y] = rot([3, 3], k);
      const slots = YARD0.map((p) => rot(p, k)).map(([cx, cy]) => `<circle cx="${cx}" cy="${cy}" r="0.78" fill="${active ? SEAT[k].dark : '#cbd5e1'}" opacity="${active ? 0.22 : 0.5}"/>`).join('');
      return `<g><rect class="${k === turnK ? 'ludo-turn-home' : ''}" x="${x - 3}" y="${y - 3}" width="6" height="6" rx="0.5" fill="${active ? SEAT[k].hex : '#cbd5e1'}"/><circle cx="${x}" cy="${y}" r="2.45" fill="#fff" opacity="${active ? 0.92 : 0.6}"/>${k === turnK ? `<circle class="ludo-turn-ring" cx="${x}" cy="${y}" r="2.45" stroke-width=".24"/>` : ''}${slots}</g>`;
    }).join('');
    const tri = (pts, k) => `<path d="${softTriPath(pts.split(' '), 0.45)}" fill="${ALL.includes(k) ? SEAT[k].hex : '#cbd5e1'}"/>`;
    const centre = `${tri('6,6 6,9 7.5,7.5', 0)}${tri('6,6 9,6 7.5,7.5', 1)}${tri('9,6 9,9 7.5,7.5', 2)}${tri('6,9 9,9 7.5,7.5', 3)}`;
    return `<svg class="ludo-svg" viewBox="0 0 15 15" aria-hidden="true" focusable="false"><rect width="15" height="15" rx="1.2" fill="#fff"/>${yards}${cells.join('')}${centre}<circle cx="7.5" cy="7.5" r="0.28" fill="#fff" opacity=".9"/></svg>`;
  }

  // a triangle with its three corners softly rounded (quadratic curves), the same softness as the squares
  function softTriPath(pts, r) {
    const P = pts.map((q) => (Array.isArray(q) ? q : q.split(',').map(Number)));
    const pull = (a, b) => { const L = Math.hypot(b[0] - a[0], b[1] - a[1]); const t = Math.min(r / L, 0.5); return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]; };
    return P.map((cur, i) => {
      const a = pull(cur, P[(i + P.length - 1) % P.length]); const b = pull(cur, P[(i + 1) % P.length]);
      return `${i ? 'L' : 'M'}${a[0]},${a[1]} Q${cur[0]},${cur[1]} ${b[0]},${b[1]}`;
    }).join(' ') + 'Z';
  }

  function hexSVG(b, seats, turnK = -1) {
    // the board keeps its colours whoever is playing: every seat's yard, lane and home is drawn
    const used = () => true;
    const f = (n) => n.toFixed(2);
    const h = b.size * 0.47; // half a square, leaving a thin gap
    // a square lined up with its arm: `ang` is the arm's direction, so the corners turn with it
    const sq = ({ p, ang }, fill, stroke = '#94a3b8') => {
      const a = (ang * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
      const pts = [[-h, -h], [h, -h], [h, h], [-h, h]].map(([x, y]) => `${f(p[0] + x * c - y * s)},${f(p[1] + x * s + y * c)}`).join(' ');
      return `<polygon points="${pts}" fill="${fill}" stroke="${stroke}" stroke-width="0.3" stroke-linejoin="round"/>`;
    };
    const mark = (p, ch, fill, size, rot = 0) => `<text x="${f(p[0])}" y="${f(p[1] + size * 0.36)}" text-anchor="middle" font-size="${size}" fill="${fill}" transform="rotate(${rot} ${f(p[0])} ${f(p[1])})">${ch}</text>`;
    const startSeat = (i) => b.starts.indexOf(i);
    const yards = b.yards.map((y, k) => {
      const on = used(k);
      const holes = y.slots.map((q) => `<circle cx="${f(q[0])}" cy="${f(q[1])}" r="${f(b.size * 0.4)}" fill="${on ? SEAT[k].dark : '#94a3b8'}" opacity="${on ? 0.3 : 0.4}"/>`).join('');
      // the outer yard of the seat whose turn it is has a dark ring that stands still, like the square yard on the four-player board
      const yardFill = on ? SEAT[k].hex : '#cbd5e1';
      return `<g><path class="${k === turnK ? 'ludo-turn-home' : ''}" d="${softTriPath(y.tri, 3)}" fill="${yardFill}" stroke="${yardFill}" stroke-width="3" stroke-linejoin="round"/><circle cx="${f(y.c[0])}" cy="${f(y.c[1])}" r="${f(y.r)}" fill="#fff" opacity="${on ? 0.92 : 0.6}"/>${k === turnK ? `<circle class="ludo-turn-ring" cx="${f(y.c[0])}" cy="${f(y.c[1])}" r="${f(y.r)}" stroke-width="1.3"/>` : ''}${holes}</g>`;
    }).join('');
    const track = b.track.map((t, i) => {
      const k = startSeat(i);
      const exit = b.starts.indexOf((i + 2) % b.track.length); // the arm's tip is two squares before its start
      let out = sq(t, k >= 0 ? (used(k) ? SEAT[k].hex : '#cbd5e1') : '#ffffff');
      // the arrow at the tip of each arm points in along the home lane, towards the centre of the hexagon
      if (exit >= 0) out += mark(t.p, '▲', used(exit) ? SEAT[exit].hex : '#8d93a8', b.size * 0.8, t.ang + 180 + 90);
      else if (b.safe.includes(i)) out += mark(t.p, '★', k >= 0 ? '#fff' : '#8d93a8', b.size * 0.7);
      return out;
    }).join('');
    const lanes = b.lanes.map((lane, k) => lane.map((t) => sq(t, used(k) ? SEAT[k].hex : '#e2e8f0', '#fff')).join('')).join('');
    const homes = b.homes.map((tri, k) => {
      const fill = used(k) ? SEAT[k].hex : '#cbd5e1';
      return `<path d="${softTriPath(tri, 3)}" fill="${fill}" stroke="${fill}" stroke-width="0.6" stroke-linejoin="round"/>`;
    }).join('');
    const hex = `<polygon points="${b.hexagon.map((q) => f(q[0]) + ',' + f(q[1])).join(' ')}" fill="#fff"/>`;
    return `<svg class="ludo-svg" viewBox="0 0 100 100" aria-hidden="true" focusable="false"><rect width="100" height="100" rx="6" fill="#fff"/>${yards}${track}${lanes}${hex}${homes}<circle cx="50" cy="50" r="${f(b.size * 0.35)}" fill="#fff" opacity=".9"/></svg>`;
  }

  function boardSVG(v) {
    const seats = seatsFor(v.n);
    // whose turn it is: that seat's home is marked (no blinking, no flicker), so the board shows the turn without glowing tokens
    const p = v.players && v.players[v.turn];
    const turnK = v.phase === 'gameOver' || !p ? -1 : (Number.isInteger(p.seat) ? p.seat : seats[v.turn]);
    return v.board ? hexSVG(v.board, seats, turnK) : crossSVG(seats, turnK);
  }

  function tokensHTML(v) {
    const G = ui.geo;
    const seats = v.players.map((p, i) => (Number.isInteger(p.seat) ? p.seat : seatsFor(v.n)[i]));
    // tokens that share a ring square are fanned out so each stays visible and tappable
    const groups = new Map();
    const shownTokens = v.players.map((p, i) => p.tokens.map((pos, t) => shownPos(`${i}-${t}`, pos)));
    v.players.forEach((p, i) => p.tokens.forEach((realPos, t) => {
      const pos = shownTokens[i][t];
      const key = ringKey(G, seats[i], pos);
      if (key) groups.set(key, (groups.get(key) || 0) + 1);
    }));
    const seen = new Map();
    const FAN = { 2: [[-0.2, 0], [0.2, 0]], 3: [[-0.2, -0.16], [0.2, -0.16], [0, 0.2]], 4: [[-0.2, -0.2], [0.2, -0.2], [-0.2, 0.2], [0.2, 0.2]] };
    const out = [];
    v.players.forEach((p, i) => p.tokens.forEach((realPos, t) => {
      const pos = shownTokens[i][t];
      const seat = seats[i];
      let [x, y] = G.where(seat, pos, slotOf(v, t));
      const key = ringKey(G, seat, pos);
      let stack = 1;
      if (key && groups.get(key) > 1) {
        stack = Math.min(groups.get(key), 4);
        const idx = seen.get(key) || 0; seen.set(key, idx + 1);
        const off = (FAN[stack] || FAN[4])[idx % stack];
        x += off[0] * G.fan; y += off[1] * G.fan;
      }
      const home = pos === G.finished;
      // on the six-arm board finished tokens are counted in a badge in the centre, not stacked on top of each other
      if (home && ui.isHex) return;
      const legal = !busy() && i === (v.mover === undefined ? v.me : v.mover) && v.canMove && (v.legalTokens || []).includes(t);
      const what = pos === -1 ? `Bring token ${t + 1} out` : pos >= G.lap && !home ? `Move home-column token ${t + 1}` : `Move token ${t + 1}`;
      // the label also says where the token stands, the text the removed move list used to give
      const at = pos === -1 ? 'in the yard' : pos >= G.lap ? `${G.finished - pos} steps from home` : `${pos + 1} squares along the track`;
      const label = `${esc(p.name)}: ${what}, ${at}`;
      const moved = ui.plans.has(`${i}-${t}`);
      const pid = `${i}-${t}`;
      out.push(`<button type="button" data-no-tap class="ludo-token ${SEAT[seat].name} ${legal ? 'legal' : ''} ${stack > 1 ? 'stacked' : ''} ${home ? 'done' : ''} ${moved ? 'moved' : ''} ${ui.flying && ui.flying.has(`${i}-${t}`) ? 'flying' : ''}" data-pid="${pid}" ${legal ? `data-lt="tok:${t}" aria-label="${label}"` : `disabled tabindex="-1" aria-label="${esc(p.name)} token ${t + 1}"`} style="left:${(x / G.S) * 100}%;top:${(y / G.S) * 100}%"><i></i></button>`);
    }));
    if (ui.isHex) {
      v.players.forEach((p, i) => {
        const done = shownTokens[i].filter((x) => x === G.finished).length; // counted when the walk ends, not before
        if (!done) return;
        const c = G.where(seats[i], G.finished, 0);
        out.push(`<span class="ludo-home-count" style="left:${c[0]}%;top:${c[1]}%;--c:${SEAT[seats[i]].hex};--d:${SEAT[seats[i]].dark}" aria-label="${esc(p.name)}: ${done} of ${p.tokens.length} home">${done}/${p.tokens.length}</span>`);
      });
    }
    return out.join('') + puffsHTML();
  }

  /* On the hexagon the squares are close together, so the tokens cannot each have a large touch target on the board.
   * These buttons list the legal moves with full-size targets. */
  function dieHTML(d, rolling) {
    const PIPS = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };
    const on = new Set(PIPS[d] || []);
    return `<div class="ludo-die ${rolling ? 'rolling' : ''} ${d ? `d${d}` : 'blank'}" role="img" aria-label="${d ? 'Dice shows ' + d : 'Dice not rolled yet'}">${d ? Array.from({ length: 9 }, (_, k) => `<span class="${on.has(k) ? 'on' : ''}"></span>`).join('') : '<b>?</b>'}</div>`;
  }

  function statusLine(v) {
    const nm = (i) => (v.players[i] ? esc(v.players[i].name) : 'A player');
    if (v.phase === 'gameOver') return v.winners && v.winners.length > 1 ? `${v.winners.map(nm).join(' and ')} win!` : v.winner >= 0 ? `${nm(v.winner)} wins!` : 'Game over';
    if (v.phase === 'ready') return v.me >= 0 && !v.players[v.me].ready ? 'Ready to start?' : 'Waiting for the others…';
    if (busy() && v.phase !== 'gameOver') return `${nm(v.lastMove ? (v.lastMove.by === undefined ? v.lastMove.player : v.lastMove.by) : v.turn)} is moving…`;
    if (v.phase === 'rolling') return v.canRoll ? 'Your turn: roll the dice' : `${nm(v.turn)} is rolling…`;
    if (v.phase === 'moving') return v.canMove ? (v.autoPlay ? 'Only one move: playing it' : (v.mover !== undefined && v.mover !== v.me ? `Pick one of ${nm(v.mover)}’s tokens` : 'Pick a token')) : `${nm(v.turn)} is moving…`;
    return 'Ludo';
  }
  /** What this player should know for the rest of the game: they are home already, or their tokens still need a capture. */
  function noteOf(v) {
    if (v.me < 0 || !['rolling', 'moving'].includes(v.phase)) return '';
    const place = v.teams ? -1 : (v.finishedOrder || []).indexOf(v.me);
    if (place >= 0) return `You are home, number ${place + 1}. You can leave and keep your place`;
    if ((v.held || []).length) return 'A token has to wait: capture one first, then your tokens can go home';
    if (v.needsCapture && v.needsCapture[v.mover === undefined ? v.me : v.mover]) return 'Capture a token before yours can go home';
    return '';
  }
  function lastEvent(v) {
    const e = (v.log || []).slice(-1)[0];
    if (!e || v.phase === 'ready') return '';
    const icon = e.kind === 'capture' ? gi('blast') : e.kind === 'home' ? gi('flag') : e.kind === 'miss' ? gi('skip') : e.kind === 'roll' ? gi('die') : '•';
    return `${icon} ${esc(e.by)} ${esc(e.card)}`;
  }

  function barHTML(v) {
    const turnSeat = v.players[v.turn] ? SEAT[Number.isInteger(v.players[v.turn].seat) ? v.players[v.turn].seat : seatsFor(v.n)[v.turn]] : SEAT[0];
    const rolling = v.dice !== null && v.dice !== undefined && ui.rollSeq !== null && v.event && v.event.seq !== ui.rollSeq;
    // the latest roll stays on the die, so a roll that passed the turn can still be read (the log line says who rolled it)
    const shownDie = v.dice || (v.lastRoll && v.phase !== 'ready' ? v.lastRoll.dice : null);
    let action = '';
    if (v.me >= 0) {
      if (v.phase === 'ready') action = `<button class="btn big ludo-roll" data-lt="ready" ${v.players[v.me].ready ? 'disabled' : ''}>${v.players[v.me].ready ? 'Waiting…' : 'I’m ready'}</button>`;
      else if (v.phase === 'rolling') action = `<button class="btn big ludo-roll" data-lt="roll" ${v.canRoll && !busy() ? '' : 'disabled'}>${v.canRoll ? (busy() ? 'Moving…' : 'Roll dice') : 'Waiting…'}</button>`;
    }
    const sixes = v.sixes ? `<small>${v.sixes === 1 ? 'A six: you roll again' : 'Two sixes in a row. A third ends your turn'}</small>` : '';
    return `<div class="ludo-dice-panel ludo-status ${v.myTurn ? 'mine' : ''}" style="--turn:${turnSeat.hex}">
      ${dieHTML(shownDie, rolling)}
      <div class="ludo-dice-copy"><b>${statusLine(v)}</b>${sixes}${noteOf(v) ? `<small class="ludo-note">${noteOf(v)}</small>` : ''}${lastEvent(v) ? `<small class="ludo-last">${lastEvent(v)}</small>` : ''}</div>
      ${action}
    </div>`;
  }

  function playersHTML(v) {
    const lead = (window.CardTable.pt ? window.CardTable.pt.leaderOf : () => -1)(v.players.length, (k) => v.players[k].tokens.reduce((s, x) => s + (x === ui.geo.finished ? 100 : Math.max(x, 0)), 0), 1);
    return `<ul class="ludo-players ${v.teams ? 'teams' : ''}" aria-label="Players">${v.players.map((p, i) => {
      const seat = SEAT[Number.isInteger(p.seat) ? p.seat : seatsFor(v.n)[i]];
      const home = p.tokens.filter((x) => x === ui.geo.finished).length;
      const active = i === v.turn && v.phase !== 'gameOver' && v.phase !== 'ready';
      const pips = p.tokens.map((_, k) => k).map((k) => `<i class="${k < home ? 'on' : ''}"></i>`).join('');
      return `<li data-vid="${esc(p.id)}" data-pid="${esc(p.id)}" class="ludo-player ${active ? 'active' : ''} ${i === v.me ? 'you' : ''}" style="--c:${seat.hex}"><span class="player-dot"></span><b>${i === lead && (v.phase === 'rolling' || v.phase === 'moving') ? `<span class="crown" title="In the lead">${gi('crown')}</span> ` : ''}${esc(p.name)}${i === v.me ? ' <small>you</small>' : ''}</b><span class="pips" role="img" aria-label="${home} of ${p.tokens.length} home" title="${home} of ${p.tokens.length} home">${pips}</span>${v.teams ? `<span class="ludo-team">Team ${i % 2 + 1}</span>` : ''}</li>`;
    }).join('')}</ul>`;
  }

  function endHTML(v, ctx) {
    if (v.phase !== 'gameOver') return '';
    const w = v.winner >= 0 ? esc(v.players[v.winner].name) : 'Nobody';
    const order = (v.finishedOrder || []).map((i, k) => `<li>${k ? `<span class="ludo-place">${v.teams ? (k < 2 ? 1 : 2) : v.places ? v.places[i] : k + 1}.</span>` : gi('trophy')} ${esc(v.players[i].name)}${i === v.me ? ' (you)' : ''}</li>`).join('');
    return `<div class="ludo-end"><b>${v.winners && v.winners.length > 1 ? (won(v) ? `You and ${esc(v.players[v.winners.find((i) => i !== v.me)].name)} won!` : `${v.winners.map((i) => esc(v.players[i].name)).join(' and ')} won`) : won(v) ? 'You won!' : `${w} won`}</b><ol class="podium">${order}</ol><div class="row">${ctx && ctx.isHost ? '<button class="btn" data-lt="again">Play again</button>' : '<small>The host can start a rematch.</small>'}<button class="btn ghost" data-lt="leave">Leave table</button></div></div>`;
  }

  function render(root, v, ctx) {
    ui.latest = v; ui.ctx = ctx; ui.root = root;
    ui.isHex = !!v.board;
    ui.geo = v.board ? hexGeo(v.board) : CROSS_GEO;
    feedSync(v); react(v); planMoves(v);
    // remember where tokens were so moves glide instead of jumping
    const before = new Map();
    root.querySelectorAll('.ludo-token[data-pid]').forEach((el) => before.set(el.dataset.pid, [el.style.left, el.style.top]));
    root.innerHTML = `<section class="ludo n${v.players.length} ${v.phase === 'gameOver' ? 'over' : ''}">
      <div class="wz-top"><div class="wz-round"><b>Ludo</b><span class="label"> · ${v.players.length} player${v.players.length === 1 ? '' : 's'}</span></div>${CardTable.toolbarSeed('<button class="btn ghost small" data-act="activityLog" aria-label="Open game log">Log</button>', 'lt', 'ludo-tools')}</div>
      <div class="ludo-layout">
        <div class="ludo-main">${barHTML(v)}<div class="ludo-boardwrap"><div class="ludo-board ${ui.isHex ? 'hex' : ''}" style="--n:${v.n}">${boardSVG(v)}<div class="ludo-tokens">${tokensHTML(v)}</div></div></div></div>
        <aside class="ludo-side">${playersHTML(v)}${endHTML(v, ctx)}</aside>
      </div>
    </section>`;
    ui.rollSeq = v.event ? v.event.seq : null;
    if (before.size) {
      const moving = [];
      root.querySelectorAll('.ludo-token[data-pid]').forEach((el) => {
        const old = before.get(el.dataset.pid);
        if (old && (old[0] !== el.style.left || old[1] !== el.style.top)) moving.push([el, el.style.left, el.style.top, old]);
      });
      moving.forEach(([el, , , old]) => { el.style.transition = 'none'; el.style.left = old[0]; el.style.top = old[1]; });
      if (moving.length) {
        void root.offsetWidth; // commit the old positions, then animate to the new ones
        moving.forEach(([el, l, t]) => { el.style.transition = ''; el.style.left = l; el.style.top = t; });
      }
    }
    root.onclick = onClick;
  }

  // Legal tokens have a larger invisible tap area, and near tokens overlap it, so a tap goes to the legal token whose centre is nearest the pointer.
  function nearestLegal(el, e) {
    if (!el.classList.contains('legal') || !(e.clientX || e.clientY)) return el;
    let best = el; let bestD = Infinity;
    e.currentTarget.querySelectorAll('.ludo-token.legal').forEach((c) => {
      const r = c.getBoundingClientRect();
      const d = Math.hypot(e.clientX - (r.left + r.width / 2), e.clientY - (r.top + r.height / 2));
      if (d < bestD) { bestD = d; best = c; }
    });
    return bestD <= 30 ? best : el;
  }

  function onClick(e) {
    let el = e.target.closest('[data-lt]');
    if (el && el.classList.contains('ludo-token')) el = nearestLegal(el, e);
    if (!el || el.disabled) return;
    const v = ui.latest; const ctx = ui.ctx;
    if (!v || !ctx) return;
    const a = el.dataset.lt;
    if (a === 'roll') { if (!busy()) ctx.act({ type: 'roll' }); }
    else if (a === 'ready') ctx.act({ type: 'ready' });
    else if (a === 'rules') ctx.showRules();
    else if (a === 'again') ctx.rematch();
    else if (a === 'leave') ctx.leave();
    else if (a.startsWith('tok:')) {
      const token = Number(a.slice(4));
      if (!busy() && Number.isInteger(token) && v.canMove && (v.legalTokens || []).includes(token)) ctx.act({ type: 'move', token });
    }
  }

  window.CardTable.register('ludo', { render });
})();
