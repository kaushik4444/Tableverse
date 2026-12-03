/* Sea Battle. Placing: the fleet starts placed at random. Tap a ship to select it, then tap a square or drag it to move it;
 * Rotate turns the selected ship, Random places the fleet again, Ready when all five are on the sea. Then two boards: Attack shows the other player's sea and your shots, with every ship you have sunk drawn whole as a wreck;
 * a small My fleet sea (your ships as hulls, and their shots) stays in view below it, or beside it on a wide screen, so nothing is switched. Tap a square to fire: a bomb falls on it,
 * a hit bursts and a miss shows an X. Drag a placed ship to move it. Watchers see both seas' shots. Styles in seabattle.css. */
(() => {
  'use strict';
  const { esc } = window.CardTable;
  const ui = { root: null, ctx: null, v: null, seq: null, table: null, pick: null, vert: false, drag: null, fx: undefined, freshNow: null };
  const SEAT_NAMES = ['Blue', 'Red'];
  const LETTERS = 'ABCDEFGHIJ';
  const square = (k, n) => `${LETTERS[k % n]}${Math.floor(k / n) + 1}`;
  const NAMES = ['Carrier', 'Battleship', 'Cruiser', 'Submarine', 'Destroyer'];

  // ------------------------------------------------------------------------------------------ placement geometry (client copy)
  /** The squares of a ship len long and wide deep at p (its top-left square), row by row. Same rule as the engine. */
  const cellsOf = (len, p, N, wide = 1) => {
    const rows = p.vertical ? len : wide, cols = p.vertical ? wide : len, out = [];
    for (let dr = 0; dr < rows; dr++) for (let dc = 0; dc < cols; dc++) out.push((p.r + dr) * N + p.c + dc);
    return out;
  };
  const fitsOn = (len, p, N, wide = 1) => p.r >= 0 && p.c >= 0 && p.r + (p.vertical ? len : wide) <= N && p.c + (p.vertical ? wide : len) <= N;
  function nearOrOn(k, set, N) {
    const r = Math.floor(k / N), c = k % N;
    for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
      const rr = r + dr, cc = c + dc;
      if (rr >= 0 && cc >= 0 && rr < N && cc < N && set.has(rr * N + cc)) return true;
    }
    return false;
  }
  /** Whether a ship can go at p, given the other placed ships (the server checks the same rule). */
  function canPlace(v, slot, p) {
    const N = v.N, len = v.lengths[slot], wide = v.widths[slot];
    if (!fitsOn(len, p, N, wide)) return false;
    const others = new Set();
    (v.setup || []).forEach((q, i) => { if (i !== slot && q) cellsOf(v.lengths[i], q, N, v.widths[i]).forEach((k) => others.add(k)); });
    return cellsOf(len, p, N, wide).every((k) => !others.has(k) && !nearOrOn(k, others, N));
  }

  function guidance(v) {
    if (v.phase === 'gameOver') {
      if (v.me < 0) return `${esc(v.players[v.winner].name)} sank the last ship`;
      return v.winner === v.me ? 'You sank the whole fleet!' : `${esc(v.players[v.winner].name)} sank your fleet`;
    }
    if (v.phase === 'placing') {
      if (v.me < 0) return `Watching: ${esc(v.players.map((p) => p.name).join(' and '))} are placing their fleets`;
      const me = v.players[v.me];
      if (me.ready) return `Ready. Waiting for ${esc(v.players[1 - v.me].name)} to place their fleet…`;
      if (ui.pick !== null) return `${NAMES[ui.pick]} selected (${v.lengths[ui.pick]} squares, ${ui.vert ? 'down' : 'across'}): tap a square or drag it to move it, or Rotate to turn it`;
      return 'Tap a ship to select it, then tap a square or drag it to move it. Rotate turns it, Random places the fleet again';
    }
    if (v.me < 0) return `Watching: ${esc(v.players[v.turn].name)} is aiming`;
    if (!v.myTurn) return `${esc(v.players[1 - v.me].name)} is aiming…`;
    return 'Your shot: tap a square on their sea to fire';
  }

  function seatsHTML(v) {
    return `<div class="sb-seats">${v.players.map((p, i) => `<div class="sb-seat s${i} ${i === v.turn && v.phase === 'playing' ? 'turn' : ''} ${v.phase === 'gameOver' && v.winner === i ? 'won' : ''}">
      <span class="sb-swatch" aria-hidden="true"></span><span class="sb-who"><b>${esc(p.name)}${i === v.me ? ' (you)' : ''}</b>
      <small>${SEAT_NAMES[i]} · ${v.phase === 'placing' ? (p.ready ? 'ready' : 'placing') : `sunk <span class="sb-sunk">${p.sunk}</span> · ${p.left} left`}</small></span></div>`).join('')}</div>`;
  }

  /** The class that makes a new shot animate: a bomb falls on the square, once, when the shot first arrives. */
  function freshCls(v, target, k) {
    const e = ui.freshNow;
    return e && e.k === k && e.by === 1 - target && ['hit', 'miss', 'sunk'].includes(e.type) ? ' fresh' : '';
  }

  /** A sea with the shots fired at it. For a player's attack board the open squares are buttons on their turn. */
  function seaHTML(v, target, { interactive, title }) {
    const sea = v.shots[target];
    const wrecks = (v.wrecks && v.wrecks[target]) || [];
    const wrecked = new Set();
    wrecks.forEach((s) => s.cells.forEach((k) => wrecked.add(k)));
    const cells = [];
    for (let k = 0; k < v.N * v.N; k++) {
      const st = sea[k];
      const label = `${square(k, v.N)}, ${st || 'not fired at'}${wrecked.has(k) ? `, part of the sunk ${NAMES[wrecks.find((s) => s.cells.includes(k)).slot]}` : ''}`;
      // every square is placed on its own grid track, so a sunk ship's hull can be laid over the squares it covers
      const at = `style="grid-row:${Math.floor(k / v.N) + 1};grid-column:${(k % v.N) + 1}"`;
      if (st || !interactive) {
        cells.push(`<span class="sb-cell ${st || 'open'}${wrecked.has(k) ? ' wrecked' : ''}${freshCls(v, target, k)}" ${at} role="img" aria-label="${label}"></span>`);
      } else {
        cells.push(`<button type="button" class="sb-cell open" ${at} data-sb="sq" data-k="${k}" aria-label="${label}" ${v.myTurn && !gated() ? '' : 'disabled'}></button>`);
      }
    }
    // a sunk ship is shown whole, wrecked: its hull under the burst marks
    const hulls = wrecks.map((s) => {
      const first = s.cells[0], len = v.lengths[s.slot], wide = v.widths[s.slot];
      return hullHTML({ name: NAMES[s.slot], len, wide, vertical: !!s.vertical, pos: placementPos(Math.floor(first / v.N) + 1, (first % v.N) + 1, len, wide, !!s.vertical), cls: ' sunk wreck' });
    }).join('');
    return `<div class="sb-board attack" role="group" aria-label="${title}"><div class="sb-grid" style="--n:${v.N}">${cells.join('')}${hulls}</div>${interactive ? `
      <span class="sb-cap"><b>Their sea</b> · you have sunk ${v.players[v.me].sunk}</span>` : ''}</div>`;
  }

  /**
   * Top-down art for each ship, drawn bow to the right in units of one square (x along the ship, y across it).
   * A vertical ship reuses the same drawing, turned by a reflection matrix, so the art is written once.
   */
  const STEEL = { edge: '#1f2937', gun: '#111827', glass: '#0b1220', rail: 'rgba(255,255,255,.55)' };
  const PAL = {
    Carrier: ['#9aa7b6', '#5f6d7e', '#323b47'], Battleship: ['#a7b2c0', '#6f7d8e', '#b9c3cf'], Cruiser: ['#9fb3c6', '#6a7f94', '#c0cbd8'],
    Submarine: ['#5c7088', '#2f4155', '#4a6079'], Destroyer: ['#b4c0cd', '#7b8a9b', '#d0d8e1'],
  };
  /** Hull outline with a pointed bow at the right, inset from the top and bottom edges by `y0` (the beam is 1 - 2 * y0). */
  const outline = (L, y0, bow) => `M0.1 ${y0} L${L - bow} ${y0 - 0.02} L${L} 0.5 L${L - bow} ${1 - y0 + 0.02} L0.1 ${1 - y0} Q0 0.5 0.1 ${y0} Z`;
  /** The shared body of every ship: shaded steel hull, lit bow, waterline shadow, deck panel, plank seams and a rail. */
  const body = (name, L, y0, bow, deckX0, deckX1, deckY) => {
    const [top, bot, deck] = PAL[name];
    const id = `sbg${name}`;
    const seams = [];
    for (let x = deckX0 + 0.35; x < deckX1 - 0.1; x += 0.35) seams.push(`M${x.toFixed(2)} ${deckY} V${(1 - deckY).toFixed(2)}`);
    return `<defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${top}"/><stop offset=".5" stop-color="${bot}"/><stop offset="1" stop-color="${top}" stop-opacity=".85"/></linearGradient></defs>
      <path d="${outline(L, y0, bow)}" fill="url(#${id})" stroke="${STEEL.edge}" stroke-width="0.045" stroke-linejoin="round"/>
      <path d="M${L - bow - 0.2} ${y0 + 0.04} L${L - 0.08} 0.5 L${L - bow - 0.2} ${1 - y0 - 0.04}" fill="none" stroke="rgba(255,255,255,.35)" stroke-width="0.035" stroke-linecap="round"/>
      <path d="M0.3 ${deckY} L${deckX1} ${deckY} L${deckX1} ${1 - deckY} L0.3 ${1 - deckY} Z" fill="${deck}" stroke="rgba(0,0,0,.35)" stroke-width="0.02"/>
      <path d="${seams.join(' ')}" stroke="rgba(0,0,0,.18)" stroke-width="0.015" fill="none"/>
      <path d="M0.22 ${y0 + 0.05} L${L - bow - 0.1} ${y0 + 0.03} M0.22 ${1 - y0 - 0.05} L${L - bow - 0.1} ${1 - y0 - 0.03}" stroke="${STEEL.rail}" stroke-width="0.02" stroke-dasharray="0.05 0.05"/>`;
  };
  const turret = (x, y, s = 1) => `<g class="gun"><circle cx="${x}" cy="${y}" r="${0.2 * s}" fill="#374151" stroke="${STEEL.gun}" stroke-width="0.03"/><rect x="${x}" y="${y - 0.1 * s}" width="${0.55 * s}" height="0.06" fill="${STEEL.gun}"/><rect x="${x}" y="${y + 0.04 * s}" width="${0.55 * s}" height="0.06" fill="${STEEL.gun}"/><circle cx="${x - 0.04}" cy="${y - 0.05}" r="${0.07 * s}" fill="rgba(255,255,255,.35)"/></g>`;
  const single = (x, y) => `<g class="gun"><circle cx="${x}" cy="${y}" r="0.16" fill="#374151" stroke="${STEEL.gun}" stroke-width="0.03"/><rect x="${x}" y="${y - 0.035}" width="0.42" height="0.07" fill="${STEEL.gun}"/></g>`;
  const jet = (x, y) => `<path class="jet" d="M${x + 0.34} ${y} L${x + 0.05} ${y - 0.05} L${x - 0.22} ${y - 0.34} L${x - 0.12} ${y - 0.34} L${x - 0.03} ${y - 0.08} L${x - 0.32} ${y - 0.08} L${x - 0.32} ${y + 0.08} L${x - 0.03} ${y + 0.08} L${x - 0.12} ${y + 0.34} L${x - 0.22} ${y + 0.34} L${x + 0.05} ${y + 0.05} Z" fill="#e5e7eb" stroke="${STEEL.edge}" stroke-width="0.025" stroke-linejoin="round"/>`;
  const wake = (L) => `<path d="M0.02 0.38 Q-0.2 0.5 0.02 0.62" fill="none" stroke="rgba(255,255,255,.5)" stroke-width="0.05" stroke-linecap="round"/>`;
  const SHIP_ART = {
    Carrier: (L) => `${body('Carrier', L, 0.16, 0.5, 0.3, L - 0.55, 0.24)}
      <path d="M0.45 0.5 H${L - 0.9}" stroke="#fde68a" stroke-width="0.035" stroke-dasharray="0.2 0.14"/>
      <path d="M0.4 0.3 H${L - 0.7} M0.4 0.7 H${L - 0.7}" stroke="rgba(255,255,255,.45)" stroke-width="0.015"/>
      ${jet(1.1, 0.5)}${jet(2.2, 0.5)}${jet(3.3, 0.5)}
      <rect class="island" x="${L - 1.5}" y="0.62" width="0.6" height="0.2" rx="0.04" fill="#475569" stroke="${STEEL.edge}" stroke-width="0.025"/>
      <circle cx="${L - 1.1}" cy="0.72" r="0.06" fill="#fca5a5"/><path d="M${L - 1.3} 0.62 V0.5" stroke="${STEEL.edge}" stroke-width="0.03"/>${wake(L)}`,
    Battleship: (L) => `${body('Battleship', L, 0.17, 0.45, 0.3, L - 0.5, 0.25)}
      <rect x="1.5" y="0.38" width="0.75" height="0.24" rx="0.06" fill="#d1d9e2" stroke="${STEEL.edge}" stroke-width="0.03"/>
      <rect x="1.75" y="0.44" width="0.22" height="0.12" rx="0.03" fill="${STEEL.glass}"/><path d="M1.9 0.38 V0.2" stroke="${STEEL.edge}" stroke-width="0.04"/>
      ${turret(0.55, 0.5)}${turret(1.0, 0.5, .85)}${turret(L - 1.15, 0.5)}${wake(L)}`,
    Cruiser: (L) => `${body('Cruiser', L, 0.2, 0.4, 0.3, L - 0.45, 0.28)}
      <rect x="1.0" y="0.4" width="0.6" height="0.2" rx="0.05" fill="#e2e8f0" stroke="${STEEL.edge}" stroke-width="0.03"/>
      <rect x="1.25" y="0.45" width="0.18" height="0.1" rx="0.02" fill="${STEEL.glass}"/>
      ${single(0.5, 0.5)}${turret(L - 1.0, 0.5, .9)}${wake(L)}`,
    Submarine: (L) => `<defs><linearGradient id="sbgSubmarine" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#6b819a"/><stop offset=".5" stop-color="#2b3b4e"/><stop offset="1" stop-color="#4d6178"/></linearGradient></defs>
      <path d="M0.15 0.32 L${L - 0.35} 0.32 Q${L} 0.5 ${L - 0.35} 0.68 L0.15 0.68 Q-0.02 0.5 0.15 0.32 Z" fill="url(#sbgSubmarine)" stroke="${STEEL.edge}" stroke-width="0.045"/>
      <path d="M0.3 0.5 H${L - 0.4}" stroke="rgba(255,255,255,.22)" stroke-width="0.02"/>
      <rect x="0.95" y="0.4" width="0.6" height="0.2" rx="0.1" fill="#5b7088" stroke="${STEEL.edge}" stroke-width="0.03"/>
      <circle cx="1.1" cy="0.5" r="0.045" fill="${STEEL.glass}"/><path d="M1.42 0.4 V0.16 H1.52" stroke="${STEEL.edge}" stroke-width="0.04" fill="none"/>
      <circle cx="${L - 0.7}" cy="0.5" r="0.07" fill="none" stroke="rgba(255,255,255,.4)" stroke-width="0.02"/>${wake(L)}`,
    Destroyer: (L) => `${body('Destroyer', L, 0.26, 0.35, 0.3, L - 0.4, 0.33)}
      <rect x="0.45" y="0.42" width="0.45" height="0.16" rx="0.04" fill="#f1f5f9" stroke="${STEEL.edge}" stroke-width="0.03"/>
      <circle cx="0.62" cy="0.5" r="0.045" fill="#64748b"/>
      ${single(L - 0.8, 0.5)}${wake(L)}`,
  };
  /**
   * The same ship broken apart: the drawing is cut along a jagged line, the halves drift apart and tilt, and scorch marks,
   * flames and smoke sit on the break. Cut and effects are in the ship's own units, so a vertical ship is turned with it.
   */
  const wreckArt = (name, L) => {
    const bx = (L * 0.56).toFixed(2);
    const cut = (side) => {
      const zig = `L${(+bx + 0.12).toFixed(2)} 0.22 L${(+bx - 0.1).toFixed(2)} 0.45 L${(+bx + 0.12).toFixed(2)} 0.68 L${(+bx - 0.06).toFixed(2)} 1.2`;
      return side === 'a' ? `M-1 -0.3 L${(+bx - 0.04).toFixed(2)} -0.3 ${zig} L-1 1.2 Z` : `M${L + 1} -0.3 L${(+bx - 0.04).toFixed(2)} -0.3 ${zig} L${L + 1} 1.2 Z`;
    };
    const id = `${name}${L}`;
    const art = SHIP_ART[name] || SHIP_ART.Destroyer;
    const flame = (x, y, s) => `<g class="flame" transform="translate(${x} ${y}) scale(${s})"><path d="M0 0.18 Q-0.16 0 -0.04 -0.16 Q0 -0.06 0.05 -0.2 Q0.2 0 0 0.18 Z" fill="#f97316"/><path d="M0 0.14 Q-0.07 0.02 0 -0.07 Q0.08 0.03 0 0.14 Z" fill="#fde047"/></g>`;
    const smoke = (x, y, r) => `<circle class="smoke" cx="${x}" cy="${y}" r="${r}" fill="rgba(30,30,30,.55)"/>`;
    return `<defs><clipPath id="sbwa${id}"><path d="${cut('a')}"/></clipPath><clipPath id="sbwb${id}"><path d="${cut('b')}"/></clipPath></defs>
      <g class="wk-a" clip-path="url(#sbwa${id})" transform="rotate(-5 ${bx} 0.5) translate(-0.1 0.05)">${art(L)}</g>
      <g class="wk-b" clip-path="url(#sbwb${id})" transform="rotate(7 ${bx} 0.5) translate(0.12 -0.06)">${art(L)}</g>
      <ellipse cx="${(+bx - 0.9).toFixed(2)}" cy="0.55" rx="0.3" ry="0.16" fill="rgba(0,0,0,.45)"/><ellipse cx="${(+bx + 0.9).toFixed(2)}" cy="0.42" rx="0.26" ry="0.14" fill="rgba(0,0,0,.4)"/>
      ${smoke(+bx - 0.1, 0.2, 0.14)}${smoke(+bx + 0.15, 0.1, 0.1)}${flame(+bx, 0.5, 1.1)}${flame(+bx - 0.7, 0.42, 0.7)}${flame(+bx + 0.8, 0.6, 0.8)}`;
  };
  /** The hull markup for one ship: positioned on the grid, drawn as its top-down art. */
  function hullHTML({ name, len, wide = 1, vertical, pos, cls = '', slot }) {
    const broken = /\bsunk\b/.test(cls);
    const art = broken ? wreckArt(SHIP_ART[name] ? name : 'Destroyer', len) : (SHIP_ART[name] || SHIP_ART.Destroyer)(len);
    const view = vertical ? `0 0 ${wide} ${len}` : `0 0 ${len} ${wide}`;
    // the art is drawn one row deep; a two-row ship stretches it to two rows
    const body = wide === 1 ? art : `<g transform="scale(1 ${wide})">${art}</g>`;
    const turn = vertical ? ` transform="matrix(0 -1 -1 0 ${wide} ${len})"` : '';
    const slotAttr = slot !== undefined ? ` data-slot="${slot}"` : '';
    return `<div class="sb-hull${cls}${vertical ? ' v' : ''}" style="${pos}" aria-hidden="true" data-ship="${esc(name)}"${slotAttr}><svg viewBox="${view}" preserveAspectRatio="none"><g${turn}>${body}</g></svg></div>`;
  }

  /** A ship drawn as one hull across its squares. Positioned on the grid's own tracks, above the water. */
  function hullsHTML(v, ships) {
    return ships.map((s, i) => {
      const first = s.cells[0], len = v.lengths[i], wide = v.widths[i], vertical = !!s.vertical;
      const r = Math.floor(first / v.N) + 1, c = (first % v.N) + 1;
      const pos = placementPos(r, c, len, wide, vertical);
      return hullHTML({ name: NAMES[i], len, wide, vertical, pos, cls: s.sunk ? ' sunk' : '' });
    }).join('');
  }
  /** Where a ship sits on the grid tracks: its top-left square, then its length and its depth. */
  const placementPos = (r, c, len, wide, vertical) => (vertical
    ? `grid-row:${r} / span ${len};grid-column:${c} / span ${wide}`
    : `grid-row:${r} / span ${wide};grid-column:${c} / span ${len}`);

  /** My fleet: my ships (drawn as hulls, hit or not) and the shots the other player has taken at my sea. */
  function fleetHTML(v) {
    const N = v.N;
    const cells = v.fleet.map((st, k) => `<span class="sb-cell ${st || 'water'}${freshCls(v, v.me, k)}" style="grid-row:${Math.floor(k / N) + 1};grid-column:${(k % N) + 1}" role="img" aria-label="${square(k, N)}, ${st || 'water'}"></span>`).join('');
    const hulls = v.ships ? hullsHTML(v, v.ships) : '';
    const left = v.players[v.me].left;
    return `<div class="sb-board mine" role="group" aria-label="Your fleet"><div class="sb-grid" style="--n:${N}">${cells}${hulls}</div>
      <span class="sb-cap"><b>Your fleet</b> · ${left} ${left === 1 ? 'ship' : 'ships'} afloat</span></div>`;
  }

  /** While placing: my sea, every square a button; the placed ships as hulls; the picked ship is shown dashed. */
  function placingHTML(v) {
    const N = v.N;
    const placed = [];
    // the working setup (a Rotate or a move not yet confirmed by the server) is what the sea shows
    (ui.setup || v.setup || []).forEach((p, i) => { if (p) placed.push({ slot: i, vertical: p.vertical, len: v.lengths[i], wide: v.widths[i], cells: cellsOf(v.lengths[i], p, N, v.widths[i]) }); });
    // a square under a ship is named by the ship and its place, so a screen reader can find the fleet
    const under = new Map();
    placed.forEach((s) => s.cells.forEach((k) => under.set(k, s)));
    const cells = [];
    for (let k = 0; k < N * N; k++) {
      const s = under.get(k);
      const label = s ? `${square(k, N)}, ${NAMES[s.slot]}, ${s.len} squares, ${s.vertical ? 'down' : 'across'}` : square(k, N);
      cells.push(`<button type="button" class="sb-cell water" style="grid-row:${Math.floor(k / N) + 1};grid-column:${(k % N) + 1}" data-sb="cell" data-k="${k}" aria-label="${label}"${myReady(v) || gated() ? ' disabled' : ''}></button>`);
    }
    const hulls = placed.map((s) => {
      const first = s.cells[0], r = Math.floor(first / N) + 1, c = (first % N) + 1;
      const pos = placementPos(r, c, s.len, s.wide, s.vertical);
      return hullHTML({ name: NAMES[s.slot], len: s.len, wide: s.wide, vertical: s.vertical, pos, cls: ui.pick === s.slot ? ' picked' : '', slot: s.slot });
    }).join('');
    return `<div class="sb-board mine" role="group" aria-label="Your sea: place your ships"><div class="sb-grid placing" style="--n:${N}">${cells.join('')}${hulls}</div></div>`;
  }
  /** Whether I have pressed Ready (watchers never have). */
  const myReady = (v) => v.me >= 0 && !!v.players[v.me].ready;
  /** While the table's start gate is up (not everybody is ready yet), nothing on the board can be clicked. */
  const gated = () => Boolean(ui.ctx && ui.ctx.gate);

  /** The placement buttons: Rotate turns the selected ship, Random places the fleet again, Ready starts the battle. */
  function placeControlsHTML(v) {
    const allPlaced = v.placed && v.placed.every(Boolean);
    const locked = myReady(v) || gated();
    return `<div class="sb-controls">
        <button type="button" class="btn ghost" data-sb="rotate" ${locked ? 'disabled' : ''}>${ui.vert ? 'Down' : 'Across'} · Rotate</button>
        <button type="button" class="btn ghost" data-sb="random" ${locked ? 'disabled' : ''}>Random</button>
        <button type="button" class="btn" data-sb="ready" ${!myReady(v) && allPlaced && !gated() ? '' : 'disabled'}>Ready</button></div>`;
  }

  function boardsHTML(v) {
    if (v.phase === 'placing') {
      if (v.me < 0) return seaHTML(v, 0, { interactive: false, title: 'Blue’s sea' }) + seaHTML(v, 1, { interactive: false, title: 'Red’s sea' });
      return placingHTML(v);
    }
    if (v.me < 0) {
      // a watcher sees both seas' shots, and no fleet
      return seaHTML(v, 0, { interactive: false, title: 'Blue’s sea' }) + seaHTML(v, 1, { interactive: false, title: 'Red’s sea' });
    }
    return seaHTML(v, 1 - v.me, { interactive: true, title: 'Their sea: your shots' }) + fleetHTML(v);
  }

  function overlayHTML(v) {
    if (v.phase !== 'gameOver') return '';
    const title = v.me < 0 ? `${esc(v.players[v.winner].name)} wins` : v.winner === v.me ? 'You won! 🎉' : `${esc(v.players[v.winner].name)} wins`;
    const score = v.players.map((p) => `${esc(p.name)} sank ${p.sunk}`).join(' · ');
    return `<div class="overlay"><div class="sheet"><h2>${title}</h2>
      <p class="hint" style="text-align:left">${score}</p>
      <div class="row" style="margin-top:12px">${ui.ctx.isHost ? '<button class="btn" data-sb-act="again">Play again</button>' : '<span class="hint">Waiting for the host to start another game</span>'}<button class="btn ghost" data-sb-act="leave">Leave table</button></div></div></div>`;
  }

  /** A splash for a miss, a boom for a hit, a sinking sound and a chime for a sunk ship. The first look plays nothing. */
  function react(v) {
    // playback belongs to one table: another table (or a fresh join) starts from its own state, not this one's events
    const tableKey = ui.ctx && ui.ctx.room ? ui.ctx.room.code : '';
    // render() already moves ui.table on a table change, so playback keeps its own key
    if (ui.soundTable !== tableKey) { ui.soundTable = tableKey; ui.seq = null; }
    const e = v.event, snd = window.CardTable.sound;
    if (ui.seq === null) { ui.seq = e ? e.seq : 0; return; }
    if (!e || e.seq === ui.seq) return;
    ui.seq = e.seq;
    if (!snd) return;
    if (e.type === 'start') { snd.play('place'); return; }
    if (e.type === 'over') { snd.play('place'); setTimeout(() => snd.play(v.winner === v.me ? 'win' : v.me < 0 ? 'round' : 'lose'), 260); return; }
    if (e.type === 'sunk') { snd.play('sink'); setTimeout(() => snd.play('round'), 420); return; }
    snd.play(e.type === 'hit' ? 'boom' : 'splash');
  }

  function render(root, v, ctx) {
    // a new server view replaces the working copy of the setup; local redraws keep it
    if (ui.setupFrom !== v) { ui.setupFrom = v; ui.setup = null; }
    // a selection belongs to one table, one turn, and a square that is still open
    // the selection and the placement belong to one table: a new table starts clean
    const tableKey = ctx && ctx.room ? ctx.room.code : '';
    if (ui.table !== tableKey) { ui.pick = null; ui.vert = false; ui.drag = null; ui.table = tableKey; }
    // a shot animates once: the first render that sees its event; the first render of a table does not replay the last shot
    const ev = v.event && v.event.seq !== undefined ? v.event : null;
    if (ui.fx === undefined) ui.fx = ev ? ev.seq : -1;
    ui.freshNow = ev && ev.seq !== ui.fx ? ev : null;
    if (ev) ui.fx = ev.seq;
    // a picked ship that is no longer in the setup (after a redraw) is put down
    if (ui.pick !== null && v.phase !== 'placing') ui.pick = null;
    ui.root = root; ui.ctx = ctx; ui.v = v; react(v);
    const active = root.ownerDocument.activeElement;
    const focus = root.contains(active) && active.dataset.sb ? { sb: active.dataset.sb, k: active.dataset.k, slot: active.dataset.slot } : null;
    const placing = v.phase === 'placing';
    root.innerHTML = `<div class="wz sb" data-game="seabattle" data-placing="${placing ? 1 : 0}">
      <div class="wz-top"><div class="wz-round"><b>Sea Battle</b><span class="label"> · 10 × 10 seas</span></div>
        ${CardTable.toolbarSeed('<button class="btn ghost small" data-sb-act="rules">Rules</button>', 'sb')}</div>
      ${seatsHTML(v)}
      <div class="sb-boards">${boardsHTML(v)}</div>
      ${v.me >= 0 && placing ? placeControlsHTML(v) : ''}
      <div class="wz-status ${v.myTurn || (placing && v.me >= 0 && !v.players[v.me].ready) ? 'mine' : ''}"><span>${guidance(v)}</span></div>
      ${overlayHTML(v)}</div>`;
    if (focus) {
      const sel = `[data-sb="${focus.sb}"]${focus.k !== undefined ? `[data-k="${focus.k}"]` : ''}${focus.slot !== undefined ? `[data-slot="${focus.slot}"]` : ''}`;
      const el = root.querySelector(sel);
      (el && !el.disabled ? el : root.querySelector('[data-sb]:enabled'))?.focus({ preventScroll: true });
    }
    root.onclick = onClick;
    root.onpointerdown = onDown;
  }

  /** Places (or moves) the picked ship with its first square on k. The whole setup is sent, so the server checks it all. */
  function placeAt(k) {
    const v = ui.v, ctx = ui.ctx;
    if (!v || !ctx || ui.pick === null) return;
    const N = v.N, r = Math.floor(k / N), c = k % N;
    const p = { r, c, vertical: ui.vert };
    // the working copy includes ships sent since the last server view, so two quick placements both stay
    const base = ui.setup || v.setup || Array(v.lengths.length).fill(null);
    if (!canPlace({ ...v, setup: base }, ui.pick, p)) {
      ui.root.querySelector('.wz-status span').textContent = 'That ship would run off the sea or touch another ship. Try another square, or Rotate.';
      return;
    }
    const setup = base.map((q, i) => (i === ui.pick ? { r, c, vertical: ui.vert } : q));
    ui.setup = setup;
    ui.pick = null;
    ctx.act({ type: 'place', ships: setup });
  }

  /** The square under a pointer on the placing sea, or -1 when it is off the sea. */
  function gridK(grid, e, N) {
    const rect = grid.getBoundingClientRect();
    const x = e.clientX - rect.left, y = e.clientY - rect.top;
    if (x < 0 || y < 0 || x > rect.width || y > rect.height) return -1;
    const c = Math.min(N - 1, Math.floor(x / (rect.width / N)));
    const r = Math.min(N - 1, Math.floor(y / (rect.height / N)));
    return r * N + c;
  }

  /** The square at the middle of a ship, as an offset from its top-left, for a ship of length L and width W in one direction. */
  function centreOffset(L, W, vertical) {
    const a = Math.floor((L - 1) / 2), b = Math.floor((W - 1) / 2);
    return vertical ? { r: a, c: b } : { r: b, c: a };
  }

  /** Pressing a placed ship picks it up: it is then dragged, or tapped and the next square is where it goes. */
  function onDown(e) {
    const v = ui.v;
    const hull = e.target.closest && e.target.closest('.sb-grid.placing .sb-hull[data-slot]');
    if (!hull || !v || v.phase !== 'placing' || myReady(v) || gated() || e.button > 0 || ui.drag) return; // one drag at a time
    const N = v.N, slot = Number(hull.dataset.slot);
    const p = (ui.setup || v.setup || [])[slot];
    if (!p) return;
    const k = gridK(hull.closest('.sb-grid'), e, N);
    // the ship is held by its centre: its middle square goes where the release happens, wherever on the ship it was pressed
    const anchor = centreOffset(v.lengths[slot], v.widths[slot], p.vertical);
    // a press on a ship that is already picked up is the tap that says where it goes (see onUp)
    const pointerId = e.pointerId;
    ui.drag = { slot, grabR: anchor.r, grabC: anchor.c, vertical: p.vertical, x: e.clientX, y: e.clientY, wasPicked: ui.pick === slot, pointerId };
    ui.pick = slot;
    ui.vert = p.vertical;
    render(ui.root, v, ui.ctx);
    // the release is listened for on the window: the re-render above replaces the pressed hull, so it cannot hold the pointer
    // only the pointer that pressed the ship can release or cancel it: another finger never places or cancels this drag
    const up = (ev) => { if (ev.pointerId !== pointerId) return; window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', cancel); onUp(ev); };
    const cancel = (ev) => { if (ev.pointerId !== pointerId) return; window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', cancel); ui.drag = null; };
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
  }

  /** Releasing a dragged ship puts it where the grabbed square is; a tap leaves it picked up for the next square. */
  function onUp(e) {
    const d = ui.drag;
    ui.drag = null;
    const v = ui.v, ctx = ui.ctx;
    if (!d || !v || !ctx) return;
    if (Math.abs(e.clientX - d.x) + Math.abs(e.clientY - d.y) <= 6) {
      // a tap on a square covered by the picked ship: the ship goes there, as a tap on any other square would
      if (d.wasPicked) {
        const grid = ui.root.querySelector('.sb-grid.placing');
        const k = grid ? gridK(grid, e, v.N) : -1;
        if (k >= 0) placeAt(k);
      }
      return;
    }
    const grid = ui.root.querySelector('.sb-grid.placing');
    const k = grid ? gridK(grid, e, v.N) : -1;
    if (k < 0) return; // dropped off the sea: it stays picked up
    const N = v.N, vertical = d.vertical;
    const r = Math.floor(k / N) - d.grabR, c = (k % N) - d.grabC;
    const base = ui.setup || v.setup || Array(v.lengths.length).fill(null);
    const p = { r, c, vertical };
    if (!canPlace({ ...v, setup: base }, d.slot, p)) {
      ui.root.querySelector('.wz-status span').textContent = 'That ship would run off the sea or touch another ship. Try another square, or Rotate.';
      return;
    }
    ui.setup = base.map((q, i) => (i === d.slot ? p : q));
    ui.pick = null;
    ctx.act({ type: 'place', ships: ui.setup });
  }

  function onClick(e) {
    const el = e.target.closest('[data-sb], [data-sb-act]');
    const ctx = ui.ctx, v = ui.v;
    if (!el || !ctx || el.disabled) return;
    if (ui.drag) return; // a ship is being dragged by another pointer: its clicks do not place anything
    if (el.dataset.sb && gated()) return; // the start gate is up: no board or fleet control acts yet
    if (el.dataset.sbAct) {
      if (el.dataset.sbAct === 'again') ctx.rematch();
      else if (el.dataset.sbAct === 'leave') ctx.leave();
      else if (el.dataset.sbAct === 'rules') ctx.showRules();
      return;
    }
    switch (el.dataset.sb) {
      case 'sq': {
        const k = Number(el.dataset.k);
        if (v && v.myTurn && !v.shots[1 - v.me][k]) ctx.act({ type: 'fire', r: Math.floor(k / v.N), c: k % v.N });
        return;
      }
      case 'rotate': {
        // the working setup, so a second Rotate before the next server view turns the ship back
        const base = ui.setup || (v && v.setup);
        const placed = ui.pick !== null && base && base[ui.pick];
        if (!placed) {
          ui.root.querySelector('.wz-status span').textContent = 'Tap a ship to select it, then Rotate it';
          return;
        }
        // a placed ship turns where it is: the new direction is sent if it fits, and the ship stays picked up to move
        // it turns about its middle square, so that square stays where it is; near an edge that turn may not fit,
        // so it then turns about its top-left square as before
        const L = v.lengths[ui.pick], W = v.widths[ui.pick];
        const here = centreOffset(L, W, placed.vertical), there = centreOffset(L, W, !placed.vertical);
        const aboutCentre = { r: placed.r + here.r - there.r, c: placed.c + here.c - there.c, vertical: !placed.vertical };
        const aboutCorner = { r: placed.r, c: placed.c, vertical: !placed.vertical };
        const turned = canPlace({ ...v, setup: base }, ui.pick, aboutCentre) ? aboutCentre : aboutCorner;
        if (!canPlace({ ...v, setup: base }, ui.pick, turned)) {
          ui.root.querySelector('.wz-status span').textContent = 'No room to turn it here. Move it to a square with space, then Rotate.';
          return;
        }
        ui.vert = turned.vertical;
        ui.setup = base.map((q, i) => (i === ui.pick ? turned : q));
        render(ui.root, ui.v, ui.ctx); // show the turn now, before the server's view arrives
        ctx.act({ type: 'place', ships: ui.setup });
        return;
      }
      case 'cell': {
        const k = Number(el.dataset.k);
        const N = v.N;
        if (ui.pick === null) {
          // tap a placed ship to pick it up
          const working = ui.setup || v.setup || [];
          const slot = working.findIndex((q, i) => q && cellsOf(v.lengths[i], q, N, v.widths[i]).includes(k));
          if (slot >= 0) { ui.pick = slot; ui.vert = working[slot].vertical; }
          else { ui.root.querySelector('.wz-status span').textContent = 'Tap a ship to select it first, then tap a square'; return; }
          break;
        }
        placeAt(k);
        return;
      }
      case 'random': ctx.act({ type: 'random' }); ui.pick = null; return;
      case 'ready': ctx.act({ type: 'ready' }); return;
      default: return;
    }
    if (ui.root && ui.v) render(ui.root, ui.v, ctx);
  }

  window.CardTable.register('seabattle', { render });
})();
