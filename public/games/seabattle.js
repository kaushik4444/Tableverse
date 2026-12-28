/* Sea Battle. Placing: the fleet starts placed at random. Drag a ship (marks show whether it fits), or tap it and then a square;
 * Rotate, the R key or a double tap turns it. In play the other sea and your own are side by side on a wide screen, and your own is
 * the smaller one under theirs on a phone, with the list of enemy ships beside it. Every shot flies over from the shooter's sea and
 * lands with a splash or a burst; a sunk ship goes down and is left as a wreck. In a salvo game the squares are chosen first and fired
 * together; the scout plane is one 3 x 3 look a game. Watchers see both seas' shots. Styles in seabattle.css. */
(() => {
  'use strict';
  const { esc } = window.CardTable;
  const ui = { root: null, ctx: null, v: null, seq: null, table: null, pick: null, vert: false, drag: null, fx: undefined, flight: null, aim: [], aimKey: '', scouting: false, tap: null, landing: null };
  const FLY_MS = 620, EACH_MS = 260; // the flight of a shell, and the gap between the shells of a salvo (the server waits for a salvo: games/seabattle/engine.js)
  const still = () => Boolean(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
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
      if (ui.pick !== null) return `${NAMES[ui.pick]} selected: drag it or tap a square to move it, Rotate to turn it`;
      return 'Drag a ship to move it. Tap it twice to turn it. Ships may not touch';
    }
    if (inFlight()) { const n = ui.flight.shots.length; return `${ui.flight.by === v.me ? 'You' : esc(v.players[ui.flight.by].name)} fired${n > 1 ? ` ${n} shots` : ''}…`; }
    if (v.me < 0) return `Watching: ${esc(v.players[v.turn].name)} is aiming`;
    if (!v.myTurn) return `${esc(v.players[1 - v.me].name)} is aiming…`;
    if (ui.scouting) return 'Tap the middle of the 3 × 3 area the plane should look at';
    if (salvoGame(v)) {
      const left = v.shotsNow - ui.aim.length;
      return left ? `Your salvo: choose ${left}${ui.aim.length ? ' more' : ''} ${left === 1 ? 'square' : 'squares'} on their sea` : 'All chosen: press Fire, or tap a square to take it back';
    }
    return 'Your shot: tap a square on their sea to fire';
  }

  function seatsHTML(v) {
    return `<div class="sb-seats">${v.players.map((p, i) => `<div class="sb-seat s${i} ${v.me >= 0 && i !== v.me ? 'theirs' : ''} ${i === v.turn && v.phase === 'playing' ? 'turn' : ''} ${v.phase === 'gameOver' && v.winner === i ? 'won' : ''}">
      <span class="sb-swatch" aria-hidden="true"></span><span class="sb-who"><b>${esc(p.name)}${i === v.me ? '<span class="sb-you"> (you)</span>' : ''}</b>
      <small><span class="sb-col">${SEAT_NAMES[i]} · </span>${v.phase === 'placing' ? (p.ready ? 'ready' : 'placing') : `sunk <span class="sb-sunk">${p.sunk}</span> · ${p.left} left`}</small></span></div>`).join('')}</div>`;
  }

  const salvoGame = (v) => Boolean(v.options && v.options.fire === 'salvo');
  /** The shots of an event as [{ k, result }]: one for a single shot, all of them for a salvo. */
  const shotsOf = (e) => (!e ? [] : e.shots ? e.shots : ['hit', 'miss', 'sunk'].includes(e.type) ? [{ k: e.k, result: e.type }] : e.type === 'over' && e.k !== undefined ? [{ k: e.k, result: 'sunk' }] : []);
  const flown = () => (ui.flight ? performance.now() - ui.flight.at : Infinity);
  /** A shell is still in the air: the words wait for it. */
  const inFlight = () => Boolean(ui.flight) && flown() < FLY_MS + (ui.flight.shots.length - 1) * EACH_MS;
  /** The class and delay that make a new shot land: once, when it first arrives. A redraw on the way carries on where it was. */
  function freshCls(v, target, k) {
    const f = ui.flight;
    if (!f || f.by !== 1 - target) return '';
    const i = f.shots.findIndex((s) => s.k === k);
    return i < 0 ? '' : ` fresh ${f.shots[i].result}`;
  }
  /** When shot k lands, in ms from now (it may be in the past). */
  const landsIn = (k) => Math.round(FLY_MS + ui.flight.shots.findIndex((s) => s.k === k) * EACH_MS - flown());
  const delayOf = (cls, k) => (cls ? `;--d:${landsIn(k)}ms` : '');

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
      const fresh = freshCls(v, target, k);
      const at = `style="grid-row:${Math.floor(k / v.N) + 1};grid-column:${(k % v.N) + 1}${delayOf(fresh, k)}"`;
      if (st || !interactive) {
        cells.push(`<span class="sb-cell ${st || 'open'}${wrecked.has(k) ? ' wrecked' : ''}${fresh}" ${at} role="img" aria-label="${label}"></span>`);
      } else {
        const picked = ui.aim.indexOf(k);
        cells.push(`<button type="button" class="sb-cell open${picked >= 0 ? ' sel' : ''}" ${at} data-sb="sq" data-k="${k}" aria-label="${label}${picked >= 0 ? ', chosen' : ''}"${salvoGame(v) ? ` aria-pressed="${picked >= 0}"` : ''} ${v.myTurn && !gated() ? '' : 'disabled'}></button>`);
      }
    }
    // a sunk ship is shown whole, wrecked: its hull under the burst marks. One that goes down now is first seen whole, then breaks
    const hulls = wrecks.map((s) => {
      const first = s.cells[0], len = v.lengths[s.slot], wide = v.widths[s.slot];
      const pos = placementPos(Math.floor(first / v.N) + 1, (first % v.N) + 1, len, wide, !!s.vertical);
      const hit = ui.flight && ui.flight.by === 1 - target && !still() ? ui.flight.shots.find((x) => x.result === 'sunk' && s.cells.includes(x.k)) : null;
      const ship = { name: NAMES[s.slot], len, wide, vertical: !!s.vertical };
      return hullHTML({ ...ship, pos: hit ? `${pos};--d:${landsIn(hit.k)}ms` : pos, cls: ` sunk wreck${hit ? ' fresh' : ''}` })
        + (hit ? hullHTML({ ...ship, pos: `${pos};--d:${landsIn(hit.k)}ms`, cls: ' going' }).replace(' data-ship=', ' data-going=') : '');
    }).join('');
    // the game is over: the ships that got away
    const got = v.survivors ? v.survivors[target].map((s) => hullHTML({ name: NAMES[s.slot], len: v.lengths[s.slot], wide: v.widths[s.slot], vertical: s.vertical, pos: placementPos(Math.floor(s.cells[0] / v.N) + 1, (s.cells[0] % v.N) + 1, v.lengths[s.slot], v.widths[s.slot], s.vertical), cls: ' away' })).join('') : '';
    const cap = interactive ? `<b>Their sea</b> · you have sunk ${v.players[v.me].sunk}` : `<b>${esc(v.players[target].name)}’s sea</b>`;
    return `<div class="sb-board attack" role="group" aria-label="${title}"><div class="sb-grid" style="--n:${v.N}">${cells.join('')}${hulls}${got}${scoutHTML(v, 1 - target)}</div>
      <span class="sb-cap">${cap}</span></div>`;
  }
  /** Where the plane of player `by` flew, on the other sea: the area, and the number of ship squares for the one who flew it. */
  function scoutHTML(v, by) {
    const s = v.scouted && v.scouted[by];
    if (!s) return '';
    const rows = s.cells.map((k) => Math.floor(k / v.N)), cols = s.cells.map((k) => k % v.N);
    const r = Math.min(...rows), c = Math.min(...cols), h = Math.max(...rows) - r + 1, w = Math.max(...cols) - c + 1;
    const say = s.count === null ? `${v.players[by].name}’s plane flew over here` : `The plane counted ${s.count} ship ${s.count === 1 ? 'square' : 'squares'} here`;
    return `<div class="sb-scout" style="grid-row:${r + 1} / span ${h};grid-column:${c + 1} / span ${w}" role="img" aria-label="${esc(say)}">${s.count === null ? '' : `<b>${s.count}</b>`}</div>`;
  }
  /** The ships of player i, sunk ones struck through: which are still out there is public. */
  function rosterHTML(v, i) {
    const down = new Set(((v.wrecks && v.wrecks[i]) || []).map((s) => s.slot));
    const title = i === v.me ? 'Your fleet' : v.me >= 0 ? 'Their fleet' : `${esc(v.players[i].name)}’s fleet`;
    return `<div class="sb-roster"><h3>${title}</h3><ul>${v.lengths.map((len, k) => `<li class="${down.has(k) ? 'down' : ''}" aria-label="${NAMES[k]}, ${v.widths[k] > 1 ? `${v.widths[k]} by ${len}` : `${len} squares`}, ${down.has(k) ? 'sunk' : 'afloat'}"><i style="--l:${len};--w:${v.widths[k]}"><svg viewBox="0 0 ${len} ${v.widths[k]}" preserveAspectRatio="none" aria-hidden="true"><g transform="scale(1 ${v.widths[k]})">${SHIP_ART[NAMES[k]](len)}</g></svg></i><span>${NAMES[k]}</span><small>${down.has(k) ? 'Sunk' : v.widths[k] > 1 ? `${v.widths[k]} × ${len}` : len}</small></li>`).join('')}</ul></div>`;
  }
  /** Salvo and scout buttons. They keep their place while the other player aims, so nothing moves. */
  function battleControlsHTML(v) {
    if (v.me < 0 || v.phase !== 'playing') return '';
    const out = [], mine = v.myTurn && !gated();
    if (salvoGame(v)) out.push(`<button type="button" class="btn sb-fire" data-sb="volley" ${mine && ui.aim.length === v.shotsNow ? '' : 'disabled'}>${mine ? (ui.aim.length === v.shotsNow ? `Fire ${v.shotsNow}` : `${ui.aim.length} of ${v.shotsNow}`) : 'Fire'}</button>`);
    if (v.options.scout) out.push(`<button type="button" class="btn ghost sb-plane" data-sb="scout" aria-label="${!v.players[v.me].scout ? 'The scout plane has flown' : ui.scouting ? 'Keep the scout plane for later' : 'Send the scout plane'}" aria-pressed="${ui.scouting}" ${mine && v.players[v.me].scout ? '' : 'disabled'}>${!v.players[v.me].scout ? 'Flown' : ui.scouting ? 'Keep it' : 'Scout'}</button>`);
    return out.length ? `<div class="sb-acts">${out.join('')}</div>` : '';
  }

  /**
   * Each ship is a turned toy boat seen from above (/pieces/kit/ship-*.webp), bow to the right, in units of one square.
   * A vertical ship reuses the same picture, turned by a reflection matrix, so there is one picture a ship.
   */
  const shipArt = (name) => (L) => `<image href="/pieces/kit/ship-${name}.webp" x="0.06" y="0.14" width="${L - 0.12}" height="0.72" preserveAspectRatio="none"/>`;
  const SHIP_ART = Object.fromEntries(NAMES.map((n) => [n, shipArt(n)]));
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
    const cells = v.fleet.map((st, k) => `<span class="sb-cell ${st || 'water'}${freshCls(v, v.me, k)}" style="grid-row:${Math.floor(k / N) + 1};grid-column:${(k % N) + 1}${delayOf(freshCls(v, v.me, k), k)}" role="img" aria-label="${square(k, N)}, ${st || 'water'}"></span>`).join('');
    const hulls = v.ships ? hullsHTML(v, v.ships) : '';
    const left = v.players[v.me].left;
    return `<div class="sb-board mine" role="group" aria-label="Your fleet"><div class="sb-grid" style="--n:${N}">${cells}${hulls}${scoutHTML(v, 1 - v.me)}</div>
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
        <button type="button" class="btn ghost sb-turn" data-sb="rotate" ${locked ? 'disabled' : ''}><span>Rotate</span><small>${ui.vert ? 'Down' : 'Across'}</small></button>
        <button type="button" class="btn ghost" data-sb="random" ${locked ? 'disabled' : ''}>Random</button>
        <button type="button" class="btn" data-sb="ready" ${!myReady(v) && allPlaced && !gated() ? '' : 'disabled'}>Ready</button></div>`;
  }

  function boardsHTML(v) {
    if (v.phase === 'placing') {
      if (v.me < 0) return seaHTML(v, 0, { interactive: false, title: 'Blue’s sea' }) + seaHTML(v, 1, { interactive: false, title: 'Red’s sea' });
      return placingHTML(v) + `<div class="sb-side">${rosterHTML(v, v.me)}${placeControlsHTML(v)}</div>`;
    }
    if (v.me < 0) {
      // a watcher sees both seas' shots, and no fleet
      return `${seaHTML(v, 0, { interactive: false, title: 'Blue’s sea' })}<div class="sb-side">${rosterHTML(v, 0)}${rosterHTML(v, 1)}</div>${seaHTML(v, 1, { interactive: false, title: 'Red’s sea' })}`;
    }
    return `${seaHTML(v, 1 - v.me, { interactive: true, title: 'Their sea: your shots' })}<div class="sb-side">${rosterHTML(v, 1 - v.me)}${battleControlsHTML(v)}</div>${fleetHTML(v)}`;
  }

  function overlayHTML(v) {
    if (v.phase !== 'gameOver') return '';
    const title = v.me < 0 ? `${esc(v.players[v.winner].name)} wins` : v.winner === v.me ? 'You won!' : `${esc(v.players[v.winner].name)} wins`;
    // each player's shots, from the public marks on the other sea
    const rows = v.players.map((p, i) => {
      const at = v.shots[1 - i], hits = at.filter((s) => s === 'hit' || s === 'sunk').length, all = at.filter(Boolean).length;
      return `<li class="${v.winner === i ? 'win' : ''}"><b>${esc(p.name)}${i === v.me ? ' (you)' : ''}</b><span>sank ${p.sunk} · ${all ? Math.round((hits / all) * 100) : 0}% of ${all} ${all === 1 ? 'shot' : 'shots'} hit</span></li>`;
    }).join('');
    return `<div class="overlay"><div class="sheet"><h2>${title}</h2>
      <ul class="sb-final">${rows}</ul>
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
    if (e.type === 'scout') { snd.play('tick'); return; }
    // every shell is heard when it lands
    const shots = shotsOf(e), fly = still() ? 0 : FLY_MS;
    shots.forEach((s, i) => setTimeout(() => snd.play(s.result === 'miss' ? 'splash' : s.result === 'sunk' ? 'sink' : 'boom'), fly + i * EACH_MS));
    const end = fly + Math.max(0, shots.length - 1) * EACH_MS;
    if (e.type === 'over') setTimeout(() => snd.play(v.winner === v.me ? 'win' : v.me < 0 ? 'round' : 'lose'), end + 420);
    else if (shots.some((s) => s.result === 'sunk')) setTimeout(() => snd.play('round'), end + 420);
  }

  function render(root, v, ctx) {
    // a new server view replaces the working copy of the setup; local redraws keep it
    if (ui.setupFrom !== v) { ui.setupFrom = v; ui.setup = null; }
    // a selection belongs to one table, one turn, and a square that is still open
    // the selection and the placement belong to one table: a new table starts clean
    const tableKey = ctx && ctx.room ? ctx.room.code : '';
    if (ui.table !== tableKey) { ui.pick = null; ui.vert = false; ui.drag = null; ui.flight = null; ui.aim = []; ui.scouting = false; ui.table = tableKey; }
    // a shot animates once: the first render that sees its event; the first render of a table does not replay the last shot
    const ev = v.event && v.event.seq !== undefined ? v.event : null;
    if (ui.fx === undefined) ui.fx = ev ? ev.seq : -1;
    if (ev && ev.seq !== ui.fx) {
      const shots = shotsOf(ev);
      ui.flight = shots.length ? { by: ev.by, shots, at: performance.now() - (still() ? 1e4 : 0) } : null;
      clearTimeout(ui.landing);
      // the words follow the last shell; only they are changed, so the splash goes on
      if (ui.flight && !still()) ui.landing = setTimeout(() => { const el = ui.root && ui.root.querySelector('.sb .wz-status > span'); if (el && ui.v) el.innerHTML = guidance(ui.v); }, FLY_MS + (shots.length - 1) * EACH_MS + 30);
      ui.fx = ev.seq;
    }
    if (ui.flight && flown() > 4200) ui.flight = null; // long landed: a redraw shows the sea as it is
    // chosen squares belong to one turn, and to squares that are still open
    const aimKey = `${tableKey}:${v.phase}:${v.turn}`;
    if (ui.aimKey !== aimKey) { ui.aimKey = aimKey; ui.aim = []; ui.scouting = false; }
    if (v.me >= 0 && v.shots) ui.aim = ui.aim.filter((k) => !v.shots[1 - v.me][k]).slice(0, v.shotsNow || 0);
    // a picked ship that is no longer in the setup (after a redraw) is put down
    if (ui.pick !== null && v.phase !== 'placing') ui.pick = null;
    ui.root = root; ui.ctx = ctx; ui.v = v; react(v);
    const active = root.ownerDocument.activeElement;
    const focus = root.contains(active) && active.dataset.sb ? { sb: active.dataset.sb, k: active.dataset.k, slot: active.dataset.slot } : null;
    const placing = v.phase === 'placing';
    root.innerHTML = `<div class="wz sb" data-game="seabattle" data-placing="${placing ? 1 : 0}"${v.me < 0 ? ' data-watch="1"' : ''}${ui.scouting ? ' data-scouting="1"' : ''}>
      <div class="wz-top"><div class="wz-round"><b>Sea Battle</b><span class="label"> · 10 × 10 seas</span></div>
        ${CardTable.toolbarSeed('<button class="btn ghost small" data-sb-act="rules">Rules</button>', 'sb')}</div>
      ${seatsHTML(v)}
      <div class="sb-boards">${boardsHTML(v)}</div>
      <div class="wz-status ${v.myTurn || (placing && v.me >= 0 && !v.players[v.me].ready) ? 'mine' : ''}"><span>${guidance(v)}</span></div>
      ${overlayHTML(v)}</div>`;
    if (focus) {
      const sel = `[data-sb="${focus.sb}"]${focus.k !== undefined ? `[data-k="${focus.k}"]` : ''}${focus.slot !== undefined ? `[data-slot="${focus.slot}"]` : ''}`;
      const el = root.querySelector(sel);
      (el && !el.disabled ? el : root.querySelector('[data-sb]:enabled'))?.focus({ preventScroll: true });
    }
    root.onclick = onClick;
    root.onpointerdown = onDown;
    root.onpointerover = onHover;
    if (ui.drag && ui.drag.p) preview(ui.drag.slot, ui.drag.p);
    launch(v);
  }

  /** The shells in the air: each flies from the middle of the shooter's sea to its square, and is gone when it lands. */
  function launch(v) {
    const f = ui.flight, area = ui.root.querySelector('.sb-boards');
    if (!f || !area || still() || !inFlight()) return;
    const boards = [...area.querySelectorAll('.sb-board')];
    const target = v.me < 0 ? boards[1 - f.by] : area.querySelector(f.by === v.me ? '.sb-board.attack' : '.sb-board.mine');
    const from = boards.find((b) => b !== target);
    if (!target || !from) return;
    const base = area.getBoundingClientRect(), a = from.querySelector('.sb-grid').getBoundingClientRect(), gone = flown();
    f.shots.forEach((s, i) => {
      const cell = target.querySelectorAll('.sb-cell')[s.k];
      if (!cell || !cell.animate) return;
      const b = cell.getBoundingClientRect(), size = Math.max(10, b.width * 0.62);
      const x0 = a.left + a.width / 2 - base.left, y0 = a.top + a.height / 2 - base.top, x1 = b.left + b.width / 2 - base.left, y1 = b.top + b.height / 2 - base.top;
      const el = document.createElement('span');
      el.className = 'sb-shell'; el.setAttribute('aria-hidden', 'true'); el.style.width = `${size}px`;
      const at = (t) => { const up = 4 * t * (1 - t); return { offset: t, transform: `translate(${x0 + (x1 - x0) * t - size / 2}px, ${y0 + (y1 - y0) * t - size / 2 - up * 70}px) scale(${1 + up * 0.9})`, opacity: 1 }; };
      area.appendChild(el);
      const anim = el.animate([0, 0.15, 0.3, 0.5, 0.7, 0.85, 1].map(at), { duration: FLY_MS, delay: i * EACH_MS - gone, fill: 'forwards', easing: 'linear' });
      el.style.opacity = 0;
      anim.onfinish = () => el.remove();
    });
  }

  /** The 3 x 3 area under the pointer (or the focus) while the plane is being sent. */
  function onHover(e) {
    if (!ui.scouting || !ui.root) return;
    const el = e.target.closest && e.target.closest('.sb-board.attack [data-sb="sq"], .sb-board.attack .sb-cell');
    ui.root.querySelectorAll('.sb-cell.look').forEach((x) => x.classList.remove('look'));
    if (!el) return;
    const cells = [...ui.root.querySelectorAll('.sb-board.attack .sb-cell')], k = cells.indexOf(el), N = ui.v.N;
    cells.forEach((x, i) => { if (Math.abs((i % N) - (k % N)) <= 1 && Math.abs(Math.floor(i / N) - Math.floor(k / N)) <= 1) x.classList.add('look'); });
  }

  /** Arrow keys walk over the squares of a sea; R turns the selected (or dragged) ship. */
  function onKey(e) {
    const v = ui.v;
    if (!ui.root || !ui.root.isConnected || !ui.root.querySelector('.sb') || (e.target.closest && e.target.closest('input, textarea, select, [contenteditable]'))) return;
    if (!v || e.ctrlKey || e.metaKey || e.altKey) return;
    if ((e.key === 'r' || e.key === 'R') && v.phase === 'placing' && ui.pick !== null && !myReady(v) && !gated()) { e.preventDefault(); turnPicked(); return; }
    const step = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] }[e.key];
    const cell = step && e.target.closest && e.target.closest('button.sb-cell[data-k]');
    if (!cell) return;
    e.preventDefault();
    const grid = cell.closest('.sb-grid'), N = v.N;
    let r = Math.floor(cell.dataset.k / N), c = cell.dataset.k % N;
    for (let i = 0; i < N; i++) { // squares already fired at are passed over
      r += step[0]; c += step[1];
      if (r < 0 || c < 0 || r >= N || c >= N) return;
      const next = grid.querySelector(`button.sb-cell[data-k="${r * N + c}"]:enabled`);
      if (next) { next.focus({ preventScroll: true }); if (ui.scouting) onHover({ target: next }); return; }
    }
  }

  /** Shows the dragged ship where it would go, on whole squares, with every square marked as fitting or not. */
  function preview(slot, p) {
    const v = ui.v, grid = ui.root && ui.root.querySelector('.sb-grid.placing');
    const hull = grid && grid.querySelector(`.sb-hull[data-slot="${slot}"]`);
    if (!hull) return;
    const N = v.N, len = v.lengths[slot], wide = v.widths[slot], ok = canPlace({ ...v, setup: ui.setup || v.setup }, slot, p);
    grid.querySelectorAll('.sb-cell.fits, .sb-cell.clash').forEach((x) => x.classList.remove('fits', 'clash'));
    const cells = new Set(cellsOf(len, p, N, wide));
    grid.querySelectorAll('.sb-cell').forEach((x, k) => { if (cells.has(k)) x.classList.add(ok ? 'fits' : 'clash'); });
    if (hull.classList.contains('v') !== p.vertical) hull.outerHTML = hullHTML({ name: NAMES[slot], len, wide, vertical: p.vertical, pos: '', cls: ' picked', slot });
    const now = grid.querySelector(`.sb-hull[data-slot="${slot}"]`);
    now.style.cssText = placementPos(p.r + 1, p.c + 1, len, wide, p.vertical);
    now.classList.toggle('clash', !ok); now.classList.add('held');
    const words = ui.root.querySelector('.wz-status span');
    if (words) words.textContent = ok ? `${NAMES[slot]}: it fits here. Let go to place it` : `${NAMES[slot]}: it cannot go here, it would touch another ship`;
  }
  /** The top-left square of the dragged ship for a pointer on square k, kept on the sea. */
  function dragPlace(d, k) {
    const v = ui.v, N = v.N, len = v.lengths[d.slot], wide = v.widths[d.slot], o = centreOffset(len, wide, d.vertical);
    const clamp = (x, max) => Math.min(Math.max(0, x), max);
    return { r: clamp(Math.floor(k / N) - o.r, N - (d.vertical ? len : wide)), c: clamp((k % N) - o.c, N - (d.vertical ? wide : len)), vertical: d.vertical };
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
    const slot = Number(hull.dataset.slot);
    const p = (ui.setup || v.setup || [])[slot];
    if (!p) return;
    // the ship is held by its centre: its middle square goes where the release happens, wherever on the ship it was pressed
    const pointerId = e.pointerId, now = performance.now();
    // two quick taps on the same spot turn the ship; the second tap must not also move it
    const twice = Boolean(ui.tap && ui.tap.slot === slot && now - ui.tap.at < 380 && Math.abs(e.clientX - ui.tap.x) + Math.abs(e.clientY - ui.tap.y) <= 12);
    // a press on a ship that is already picked up is the tap that says where it goes (see onUp)
    ui.drag = { slot, vertical: p.vertical, x: e.clientX, y: e.clientY, wasPicked: ui.pick === slot, twice, pointerId, p: null };
    ui.pick = slot;
    ui.vert = p.vertical;
    render(ui.root, v, ui.ctx);
    // the release is listened for on the window: the re-render above replaces the pressed hull, so it cannot hold the pointer
    // only the pointer that pressed the ship can release or cancel it: another finger never places or cancels this drag
    const off = () => { window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', cancel); window.removeEventListener('pointermove', move); };
    const move = (ev) => {
      const d = ui.drag;
      if (ev.pointerId !== pointerId || !d || (!d.p && Math.abs(ev.clientX - d.x) + Math.abs(ev.clientY - d.y) <= 6)) return;
      const grid = ui.root.querySelector('.sb-grid.placing'), k = grid ? gridK(grid, ev, ui.v.N) : -1;
      if (k < 0) return; // off the sea it stays where it last was
      d.k = k;
      const at = dragPlace(d, k);
      if (!d.p || at.r !== d.p.r || at.c !== d.p.c) { d.p = at; preview(d.slot, at); }
    };
    const up = (ev) => { if (ev.pointerId !== pointerId) return; off(); onUp(ev); };
    const cancel = (ev) => { if (ev.pointerId !== pointerId) return; off(); ui.drag = null; render(ui.root, ui.v, ui.ctx); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
  }

  /** Turns the selected ship where it is (or the one being dragged, in the hand). */
  function turnPicked() {
    const v = ui.v, d = ui.drag;
    if (d && d.p) { d.vertical = !d.vertical; ui.vert = d.vertical; d.p = dragPlace(d, d.k); preview(d.slot, d.p); return; }
    // the working setup, so a second Rotate before the next server view turns the ship back
    const base = ui.setup || (v && v.setup);
    const placed = ui.pick !== null && base && base[ui.pick];
    if (!placed) { ui.root.querySelector('.wz-status span').textContent = 'Tap a ship to select it, then Rotate it'; return; }
    // it turns about its middle square, so that square stays where it is; near an edge that turn may not fit, so it then turns
    // about its top-left square, and if that is taken too it goes to the nearest place (up to three squares off) with room
    const L = v.lengths[ui.pick], W = v.widths[ui.pick], N = v.N, vertical = !placed.vertical;
    const here = centreOffset(L, W, placed.vertical), there = centreOffset(L, W, vertical);
    const mid = { r: placed.r + here.r - there.r, c: placed.c + here.c - there.c, vertical };
    const tries = [mid, { r: placed.r, c: placed.c, vertical }];
    for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) if (Math.abs(r - mid.r) + Math.abs(c - mid.c) <= 3) tries.push({ r, c, vertical, far: Math.abs(r - mid.r) + Math.abs(c - mid.c) });
    const near = [...tries.slice(0, 2), ...tries.slice(2).sort((a, b) => a.far - b.far)].find((p) => canPlace({ ...v, setup: base }, ui.pick, p));
    if (!near) { ui.root.querySelector('.wz-status span').textContent = 'No room to turn it here. Move it to a square with space, then Rotate.'; return; }
    const turned = { r: near.r, c: near.c, vertical };
    ui.vert = vertical;
    ui.setup = base.map((q, i) => (i === ui.pick ? turned : q));
    render(ui.root, ui.v, ui.ctx); // show the turn now, before the server's view arrives
    ui.ctx.act({ type: 'place', ships: ui.setup });
  }

  /** Releasing a dragged ship puts it where the marks were; a tap leaves it picked up for the next square. */
  function onUp(e) {
    const d = ui.drag;
    ui.drag = null;
    const v = ui.v, ctx = ui.ctx;
    if (!d || !v || !ctx) return;
    if (Math.abs(e.clientX - d.x) + Math.abs(e.clientY - d.y) <= 6) {
      if (d.twice) { ui.tap = null; turnPicked(); return; }
      ui.tap = { slot: d.slot, at: performance.now(), x: e.clientX, y: e.clientY };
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
    if (k < 0) { render(ui.root, v, ctx); return; } // dropped off the sea: it stays picked up, where it was
    const base = ui.setup || v.setup || Array(v.lengths.length).fill(null);
    const p = dragPlace(d, k);
    if (!canPlace({ ...v, setup: base }, d.slot, p)) {
      render(ui.root, v, ctx);
      ui.root.querySelector('.wz-status span').textContent = 'That ship would touch another ship, so it went back. Try another square, or Rotate.';
      return;
    }
    ui.setup = base.map((q, i) => (i === d.slot ? p : q));
    ui.pick = null;
    render(ui.root, v, ctx); // the marks go, and the ship lies where it was put, before the server answers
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
        if (!v || !v.myTurn || v.shots[1 - v.me][k]) return;
        if (ui.scouting) { ui.scouting = false; ctx.act({ type: 'scout', r: Math.floor(k / v.N), c: k % v.N }); return; }
        if (!salvoGame(v)) { ctx.act({ type: 'fire', r: Math.floor(k / v.N), c: k % v.N }); return; }
        if (ui.aim.includes(k)) ui.aim = ui.aim.filter((x) => x !== k);
        else if (ui.aim.length < v.shotsNow) ui.aim = [...ui.aim, k];
        else { ui.root.querySelector('.wz-status span').textContent = `You have ${v.shotsNow} ${v.shotsNow === 1 ? 'shot' : 'shots'}: tap a chosen square to take it back first`; return; }
        render(ui.root, v, ctx);
        return;
      }
      case 'volley': {
        if (!v || !v.myTurn || ui.aim.length !== v.shotsNow) return;
        const cells = ui.aim;
        ui.aim = [];
        ctx.act({ type: 'salvo', cells });
        return;
      }
      case 'scout': {
        if (!v || !v.myTurn || !v.players[v.me].scout) return;
        ui.scouting = !ui.scouting;
        break;
      }
      case 'rotate': turnPicked(); return;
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

  window.addEventListener('keydown', onKey); // on the window: a ship held in the hand has no focus
  window.CardTable.register('seabattle', { render });
})();
