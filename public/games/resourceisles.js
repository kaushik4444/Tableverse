/* Resource Isles (3 to 6 players; five and six play the larger archipelago). The island is one SVG drawn here (tiles, number tokens, harbours, roads, houses); the seats, dice,
 * cards in hand and moves are HTML around it. Every picture is drawn in code: nothing is loaded. The engine says what is legal
 * (view.legal), so the table only asks it. Styles are in resourceisles.css. */
(() => {
  'use strict';
  const gi = (name, cls) => (window.TvIcons && window.TvIcons.g ? window.TvIcons.g(name, cls) : ''); // a small piece or shape (public/icons.js), decoration only
  const { esc } = window.CardTable;
  const ui = { root: null, ctx: null, v: null, mode: null, tray: null, cards: null, owedKey: null, trade: { give: 'clay', get: 'timber' }, seq: null, glowSeq: null, rollSeq: null, resultSeen: null, offer: null, counter: null, pick: null, logOpen: false };
  const blankSide = () => Object.fromEntries(RES.map((r) => [r, 0]));
  const RES = ['timber', 'clay', 'wool', 'grain', 'stone'];
  const RES_NAME = { timber: 'Wood', clay: 'Brick', wool: 'Sheep', grain: 'Wheat', stone: 'Stone', desert: 'Desert' };
  // light and dark end of each tile, and the same pair used for the cards in hand
  const TONE = { timber: ['#4fae52', '#2a7a35'], clay: ['#ec8445', '#c45a29'], wool: ['#bde35f', '#92c23f'], grain: ['#f8cf55', '#e1a722'], stone: ['#b5bdc4', '#8a929a'], desert: ['#f2e5b6', '#decb8c'] };
  const SEAT = ['Blue', 'Red', 'Orange', 'Black', 'Purple', 'Green'];
  const SEAT_FILL = ['#2f6fe4', '#e0382f', '#f08224', '#2b3445', '#8e44ad', '#17a589'];
  const SEAT_DARK = ['#1d4ea8', '#9e1f19', '#b35a12', '#161b26', '#6c3483', '#117a65'];
  const PIPS = { 2: 1, 3: 2, 4: 3, 5: 4, 6: 5, 8: 5, 9: 4, 10: 3, 11: 2, 12: 1 };
  const COSTS = { road: { timber: 1, clay: 1 }, settlement: { timber: 1, clay: 1, wool: 1, grain: 1 }, city: { grain: 2, stone: 3 }, dev: { wool: 1, grain: 1, stone: 1 } };
  const DEV_NAME = { knight: 'Knight', road: 'Road building', plenty: 'Year of plenty', monopoly: 'Monopoly', victory: 'Victory point' };
  const DEV_HINT = { knight: 'Move the robber and take a card', road: 'Place two roads for free', plenty: 'Take any two cards from the bank', monopoly: 'Take every card of one kind from the others', victory: 'Counts toward the win, hidden until the end' };
  const TRADE_MAX = 5;
  const PHASE_LABEL = { setup: 'Placing', roll: 'Rolling', discard: 'Waiting', robber: 'Robber', steal: 'Robber', free: 'Roads', main: 'Building' };
  const nameOf = window.CardTable.playerName;

  /* ---------- little pictures, all in a 1-unit box centred on 0,0. Soft shapes, a light and a shadow, no hard outlines ---------- */
  // buildings: cream plaster walls and a coloured tile roof in the seat's colour, with windows, a door and a chimney
  const WALL = '#f3e8d2', WALL_EDGE = '#8b7a60', WALL_SHADE = '#d8c8a8', GLASS = '#8fc6dd', DOOR = '#6b4a2e';
  const houseArt = (c, dark) => '<ellipse cx="0" cy=".21" rx=".27" ry=".045" fill="#04182e" opacity=".3"/>'
    + `<rect x="-.19" y="-.02" width=".38" height=".22" rx=".02" fill="${WALL}" stroke="${WALL_EDGE}" stroke-width=".018"/>`
    + `<rect x=".09" y="-.02" width=".1" height=".22" fill="${WALL_SHADE}" opacity=".75"/>`
    + '<rect x=".07" y="-.27" width=".07" height=".14" fill="#9a6548"/>'
    + `<path d="M-.27 .0 L0 -.27 L.27 .0 Z" fill="${c}"/>`
    + `<path d="M0 -.27 L.27 0 L0 0 Z" fill="${dark}" opacity=".35"/>`
    + `<rect x="-.29" y="-.03" width=".58" height=".05" rx=".02" fill="${dark}"/>`
    + `<rect x="-.15" y=".03" width=".07" height=".07" rx=".01" fill="${GLASS}" stroke="#fffaf0" stroke-width=".016"/>`
    + `<rect x=".1" y=".03" width=".07" height=".07" rx=".01" fill="${GLASS}" stroke="#fffaf0" stroke-width=".016"/>`
    + `<rect x="-.045" y=".07" width=".09" height=".13" rx=".035" fill="${DOOR}"/>`;
  const cityArt = (c, dark) => '<ellipse cx="0" cy=".22" rx=".37" ry=".05" fill="#04182e" opacity=".3"/>'
    + `<rect x="-.32" y="-.04" width=".64" height=".26" rx=".02" fill="${WALL}" stroke="${WALL_EDGE}" stroke-width=".018"/>`
    + `<rect x=".14" y="-.04" width=".18" height=".26" fill="${WALL_SHADE}" opacity=".7"/>`
    + `<rect x="-.19" y="-.3" width=".38" height=".27" rx=".02" fill="${WALL}" stroke="${WALL_EDGE}" stroke-width=".018"/>`
    + `<rect x=".07" y="-.3" width=".12" height=".27" fill="${WALL_SHADE}" opacity=".7"/>`
    + `<rect x="-.35" y="-.08" width=".7" height=".05" rx=".02" fill="${dark}"/>`
    + `<path d="M-.23 -.3 L0 -.46 L.23 -.3 Z" fill="${c}"/>`
    + `<path d="M0 -.46 L.23 -.3 L0 -.3 Z" fill="${dark}" opacity=".35"/>`
    + '<line x1="0" y1="-.46" x2="0" y2="-.66" stroke="#4b5563" stroke-width=".02" stroke-linecap="round"/>'
    + `<path d="M0 -.66 L.13 -.61 L0 -.56 Z" fill="${c}"/>`
    + [-.14, .02].map((x) => `<rect x="${x}" y="-.22" width=".08" height=".09" rx=".01" fill="${GLASS}" stroke="#fffaf0" stroke-width=".016"/>`).join('')
    + [-.26, -.13, .1].map((x) => `<rect x="${x}" y=".02" width=".08" height=".07" rx=".01" fill="${GLASS}" stroke="#fffaf0" stroke-width=".016"/>`).join('')
    + `<rect x="-.04" y=".09" width=".08" height=".13" rx=".03" fill="${DOOR}"/>`;
  const shadowUnder = (w, y) => `<ellipse cx="0" cy="${y}" rx="${w}" ry=".035" fill="#0b2a14" opacity=".16"/>`;
  const treeAt = (x, y, s) => `<g transform="translate(${x} ${y}) scale(${s})">${shadowUnder(0.2, 0.44)}<rect x="-.045" y=".2" width=".09" height=".24" rx=".045" fill="#8a5d36"/><circle cx="0" cy="-.08" r=".25" fill="#2f8a3f"/><circle cx="-.14" cy=".06" r=".19" fill="#2f8a3f"/><circle cx=".14" cy=".06" r=".19" fill="#2c7f3b"/><circle cx="-.07" cy="-.17" r=".13" fill="#63b96a" opacity=".85"/></g>`;
  const brickAt = (x, y, w) => `<rect x="${x}" y="${y}" width="${w}" height=".16" rx=".05" fill="#dd7448"/><rect x="${(x + .025).toFixed(3)}" y="${(y + .018).toFixed(3)}" width="${(w - .05).toFixed(3)}" height=".035" rx=".02" fill="#f5a77f" opacity=".75"/>`;
  const cloudPuff = (x, y, r, c = '#fbfbf6') => `<circle cx="${x}" cy="${y}" r="${r}" fill="${c}"/>`;
  const ICON = {
    timber: () => treeAt(-0.19, 0.05, 0.8) + treeAt(0.21, 0.12, 0.62),
    clay: () => `<rect x="-.5" y="-.36" width="1" height=".7" rx=".08" fill="#f1e2d6" opacity=".35"/>` + [-0.28, -0.08, 0.12].map((y, r) => (r % 2 === 0
      ? brickAt(-0.44, y, 0.29) + brickAt(-0.12, y, 0.29) + brickAt(0.2, y, 0.25)
      : brickAt(-0.44, y, 0.13) + brickAt(-0.27, y, 0.29) + brickAt(0.06, y, 0.29) + brickAt(0.38, y, 0.07))).join(''),
    wool: () => shadowUnder(0.3, 0.36) + cloudPuff(-0.17, 0.02, 0.15, '#e6e8df') + cloudPuff(0, -0.05, 0.2, '#e6e8df') + cloudPuff(0.16, 0.02, 0.15, '#e6e8df') + cloudPuff(-0.16, 0, 0.15) + cloudPuff(0, -0.08, 0.2) + cloudPuff(0.15, 0, 0.15) + cloudPuff(-0.02, 0.08, 0.16) + '<ellipse cx=".31" cy="-.02" rx=".1" ry=".12" fill="#4b5563"/><circle cx=".29" cy="-.06" r=".025" fill="#fff" opacity=".8"/><rect x="-.12" y=".2" width=".05" height=".14" rx=".025" fill="#4b5563"/><rect x=".08" y=".2" width=".05" height=".14" rx=".025" fill="#4b5563"/>',
    grain: () => `<path d="M0 .46 V-.34" stroke="#b58528" stroke-width=".04" stroke-linecap="round"/>` + [-0.22, -0.1, 0.02, 0.14].map((y) => `<ellipse cx="-.11" cy="${y}" rx=".075" ry=".13" transform="rotate(-35 -.11 ${y})" fill="#f0c15a"/><ellipse cx=".11" cy="${y}" rx=".075" ry=".13" transform="rotate(35 .11 ${y})" fill="#f0c15a"/><ellipse cx="-.1" cy="${(y - .03).toFixed(3)}" rx=".025" ry=".07" transform="rotate(-35 -.1 ${y})" fill="#fbe39a" opacity=".8"/>`).join('') + '<ellipse cx="0" cy="-.38" rx=".068" ry=".135" fill="#f6cd6a"/><ellipse cx="-.02" cy="-.41" rx=".022" ry=".06" fill="#fdeaa8" opacity=".85"/>',
    stone: () => shadowUnder(0.42, 0.33) + '<path d="M-.44 .3 C-.47 .08 -.3 -.07 -.12 -.04 C.02 -.1 .18 -.04 .2 .12 C.26 .24 .2 .3 .1 .3 Z" fill="#c4ccd3"/><path d="M-.3 .28 C-.3 .12 -.2 .02 -.08 .02 C.02 .02 .1 .1 .1 .28 Z" fill="#aab4bd" opacity=".55"/><ellipse cx="-.24" cy="-.0" rx=".1" ry=".045" fill="#eef2f5" opacity=".8"/><path d="M.02 .3 C.06 .12 .18 .02 .34 .04 C.46 .08 .5 .2 .48 .3 Z" fill="#a4aeb7"/><ellipse cx=".26" cy=".1" rx=".07" ry=".03" fill="#dbe2e7" opacity=".8"/>',
    desert: () => `<ellipse cx="0" cy=".36" rx=".28" ry=".05" fill="#c9ae6a" opacity=".5"/><rect x="-.075" y="-.36" width=".15" height=".72" rx=".075" fill="#6fae6a"/><rect x="-.3" y="-.12" width=".24" height=".1" rx=".05" fill="#6fae6a"/><rect x="-.3" y="-.28" width=".1" height=".26" rx=".05" fill="#6fae6a"/><rect x=".06" y="-.02" width=".24" height=".1" rx=".05" fill="#6fae6a"/><rect x=".2" y="-.2" width=".1" height=".23" rx=".05" fill="#6fae6a"/><rect x="-.035" y="-.32" width=".05" height=".66" rx=".025" fill="#a7d49b" opacity=".6"/>`,
  };
  const iconAt = (res, x, y, s) => `<g transform="translate(${x.toFixed(3)} ${y.toFixed(3)}) scale(${s})" class="ri-icon">${ICON[res]()}</g>`;
  const miniIcon = (res, cls = '') => `<svg class="${cls}" viewBox="-.62 -.56 1.24 1.12" aria-hidden="true" focusable="false">${ICON[res]()}</svg>`;

  const GLYPH = {
    dice: '<rect x="4" y="4" width="16" height="16" rx="3.5" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="9" cy="9" r="1.5" fill="currentColor"/><circle cx="15" cy="15" r="1.5" fill="currentColor"/><circle cx="15" cy="9" r="1.5" fill="currentColor"/><circle cx="9" cy="15" r="1.5" fill="currentColor"/>',
    build: '<path d="M4 20 V11 L12 4 L20 11 V20 Z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M10 20 V14 H14 V20" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>',
    trade: '<path d="M5 8 H17 M13 4 L17 8 L13 12 M19 16 H7 M11 12 L7 16 L11 20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
    end: '<path d="M7 3 H17 M7 21 H17 M8 3 C8 9 16 9 16 12 C16 15 8 15 8 21 M16 3 C16 9 8 9 8 12 C8 15 16 15 16 21" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
    road: '<path d="M4 19 L20 5" stroke="currentColor" stroke-width="4" stroke-linecap="round"/>',
    cards: '<rect x="5" y="3.5" width="11" height="15" rx="2" fill="currentColor" opacity=".55"/><rect x="8" y="6" width="11" height="15" rx="2" fill="currentColor"/>',
    cancel: '<path d="M6 6 L18 18 M18 6 L6 18" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>',
    army: '<path d="M12 3 L19 6 V11 C19 16 16 19.5 12 21 C8 19.5 5 16 5 11 V6 Z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M12 8 V16" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
  };
  const glyph = (name, cls = 'ri-glyph') => `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${GLYPH[name]}</svg>`;

  /** Which spots the table may tap right now, and what a tap sends. */
  function targets(v) {
    const L = v.legal;
    if (!L || !v.myTurn) return { list: [], kind: null };
    if (v.phase === 'setup') return v.setupVertex === null ? { list: L.settle, kind: 'setupSettlement' } : { list: L.road, kind: 'setupRoad' };
    if (v.phase === 'robber') return { list: L.robber.map((r) => r.hex), kind: 'robber' };
    if (v.phase === 'free') return { list: L.road, kind: 'buildRoad' };
    if (v.phase === 'main' && ui.mode === 'settle') return { list: L.settle, kind: 'buildSettlement' };
    if (v.phase === 'main' && ui.mode === 'city') return { list: L.city, kind: 'buildCity' };
    if (v.phase === 'main' && ui.mode === 'road') return { list: L.road, kind: 'buildRoad' };
    return { list: [], kind: null };
  }

  function guidance(v) {
    if (v.phase === 'gameOver') {
      if (v.winner === null) return 'No winner: nobody can build and the points are level';
      return v.me < 0 ? `${esc(v.players[v.winner].name)} wins` : v.winner === v.me ? 'You won!' : `${esc(v.players[v.winner].name)} won`;
    }
    if (v.me < 0) return `Watching: ${esc(v.players[v.turn].name)} is ${v.phase === 'setup' ? 'placing' : 'playing'}`;
    if (!v.myTurn) return v.phase === 'discard' ? 'Waiting for players to discard…' : v.phase === 'steal' ? `${esc(v.players[v.turn].name)} is choosing who to take a card from` : `${esc(v.players[v.turn].name)} is thinking…`;
    if (v.phase === 'setup') return v.setupVertex === null ? 'Place a settlement on a glowing corner' : 'Now place a road from your new settlement';
    if (v.phase === 'roll' && v.mustPlayKnight) return 'Play your knight, then roll the dice';
    if (v.phase === 'roll') return 'Roll the dice to start your turn';
    if (v.phase === 'discard') return `A 7 was rolled: discard ${v.owed} card${v.owed === 1 ? '' : 's'}`;
    if (v.phase === 'robber') return 'Move the robber to a glowing land';
    if (v.phase === 'steal') return 'Choose who to take a card from';
    if (v.phase === 'free') return `Road building: tap a glowing edge (${v.freeRoads} free road${v.freeRoads === 1 ? '' : 's'} left)`;
    if (ui.mode) return `Tap a glowing spot to build ${ui.mode === 'settle' ? 'a settlement' : ui.mode === 'city' ? 'a city' : 'a road'}`;
    return 'Build, trade, or end your turn';
  }

  /* ---------- seats ---------- */
  function seatLabel(v, i) {
    const p = v.players[i];
    if (v.phase === 'gameOver') return v.winner === i ? 'Winner' : '';
    if (v.phase === 'discard') return p.owed > 0 ? `Discard ${p.owed}` : '';
    if (i !== v.turn) return '';
    return i === v.me && v.myTurn ? 'Your turn' : PHASE_LABEL[v.phase] || '';
  }

  function seatsHTML(v) {
    const pt = window.CardTable.pt;
    // the one player strictly ahead on points (three or more) wears the shared crown
    const lead = pt && pt.leaderOf ? pt.leaderOf(v.players.length, (i) => v.players[i].vp, 3) : -1;
    return `<div class="ri-seats">${v.players.map((p, i) => {
      const label = seatLabel(v, i);
      const face = (pt && pt.avatarOf && pt.avatarOf(ui.ctx.room, p.id)) || ([...p.name][0] || '?').toUpperCase();
      // .pseat + a direct .av child: the page marks stand-in bots and speaking voice players on these
      return `<div class="pseat ri-seat s${i} ${i === v.me ? 'me' : ''} ${i === v.turn && v.phase !== 'gameOver' ? 'turn' : ''} ${v.winner === i ? 'won' : ''}" data-pid="${esc(p.id)}" role="group"
        aria-label="${esc(p.name)}, ${SEAT[i]}: ${p.vp} points, ${p.cards} cards, longest road ${p.road}${p.longest ? ' (holds the longest road)' : ''}">
        <span class="ri-vpbadge" aria-hidden="true">${p.vp}</span>
        <span class="av" aria-hidden="true">${window.TvAvatars ? `<span class="face char">${window.TvAvatars.svg(face, p.name, window.TvHatFor && window.TvHatFor(p.id), window.TvOutfitFor && window.TvOutfitFor(p.id))}</span>` : `<span class="face">${esc(face)}</span>`}</span>
        <span class="ri-tab">${lead === i ? `<span class="crown" aria-hidden="true">${gi('crown')}</span>` : ''}<b>${nameOf(v, i)}</b></span>
        <span class="ri-body">
          <span class="ri-stat" title="Cards in hand">${glyph('cards', 'ri-glyph sm')}<b>${p.cards}</b></span>
          <span class="ri-stat ${p.longest ? 'gold' : ''}" title="Longest road">${glyph('road', 'ri-glyph sm')}<b>${p.road}</b></span>
          ${p.knights || p.army ? `<span class="ri-stat ${p.army ? 'gold' : ''}" title="Knights played${p.army ? ' (largest army)' : ''}">${glyph('army', 'ri-glyph sm')}<b>${p.knights}</b></span>` : ''}
        </span>
        ${label ? `<span class="ri-pill ${i === v.me && v.myTurn ? 'mine' : ''}">${label}</span>` : ''}</div>`;
    }).join('')}</div>`;
  }

  /* ---------- the island ---------- */
  function boardHTML(v, glowSum) {
    const B = v.board;
    const tgt = targets(v);
    const P = (vi) => `${B.verts[vi].x.toFixed(3)},${B.verts[vi].y.toFixed(3)}`;
    const grow = (hx, k) => hx.verts.map((vi) => `${(hx.x + (B.verts[vi].x - hx.x) * k).toFixed(3)},${(hx.y + (B.verts[vi].y - hx.y) * k).toFixed(3)}`).join(' ');
    // harbours: a small token out at sea joined to its two corners by wooden piers
    const harbors = B.harbors.map((hb) => {
      const [a, b] = B.edges[hb.edge];
      const va = B.verts[a], vb = B.verts[b];
      const mx = (va.x + vb.x) / 2, my = (va.y + vb.y) / 2;
      // out to sea along the edge's perpendicular bisector: both piers then meet the port at the same length
      let nx = -(vb.y - va.y), ny = vb.x - va.x;
      const nl = Math.hypot(nx, ny) || 1; nx /= nl; ny /= nl;
      if (nx * mx + ny * my < 0) { nx = -nx; ny = -ny; }
      return { hb, a, b, x: mx + nx * 0.74, y: my + ny * 0.74 };
    });
    const pts = [...B.verts.map((p) => [p.x, p.y]), ...harbors.flatMap((h) => [[h.x - 0.42, h.y - 0.42], [h.x + 0.42, h.y + 0.42]])];
    const x0 = Math.min(...pts.map((p) => p[0])) - 0.15, x1 = Math.max(...pts.map((p) => p[0])) + 0.15;
    const y0 = Math.min(...pts.map((p) => p[1])) - 0.15, y1 = Math.max(...pts.map((p) => p[1])) + 0.15;
    const defs = `<defs>${[...RES, 'desert'].map((r) => `<radialGradient id="ri-g-${r}" cx=".5" cy=".38" r=".78"><stop offset="0" stop-color="${TONE[r][0]}"/><stop offset="1" stop-color="${TONE[r][1]}"/></radialGradient>`).join('')}
      </defs>`;
    const water = B.hexes.map((hx) => `<polygon points="${grow(hx, 1.3)}" class="ri-shallow"/>`).join('');
    const sand = B.hexes.map((hx) => `<polygon points="${grow(hx, 1.09)}" class="ri-sand"/>`).join('');
    const lands = B.hexes.map((hx, i) => {
      const pts6 = hx.verts.map(P).join(' ');
      const hot = tgt.kind === 'robber' && tgt.list.includes(i);
      const label = RES_NAME[hx.res];
      const cx = hx.x.toFixed(3);
      const tokenY = hx.y + 0.2;
      const token = hx.num === null ? '' : `<g class="ri-tok ${hx.num === 6 || hx.num === 8 ? 'hot' : ''}"><circle cx="${cx}" cy="${tokenY.toFixed(3)}" r=".33" class="ri-token"/>
        <text x="${cx}" y="${(tokenY + 0.1).toFixed(3)}" class="ri-num">${hx.num}</text>
        ${Array.from({ length: PIPS[hx.num] || 0 }, (_, k, all) => `<circle cx="${(hx.x + (k - (PIPS[hx.num] - 1) / 2) * 0.075).toFixed(3)}" cy="${(tokenY + 0.22).toFixed(3)}" r=".027" class="ri-pip"/>`).join('')}</g>`;
      const glow = glowSum !== null && hx.num === glowSum && i !== v.robber ? `<polygon points="${pts6}" class="ri-glow"/>` : '';
      const robber = i === v.robber ? `<g class="ri-robber" transform="translate(${(hx.x - 0.4).toFixed(3)} ${(hx.y + 0.12).toFixed(3)}) scale(.78)"><ellipse cx="0" cy=".36" rx=".2" ry=".07" fill="#04182e" opacity=".35"/><path d="M-.17 .34 Q-.2 -.06 0 -.24 Q.2 -.06 .17 .34Z" fill="#7b8491" stroke="#3b4350" stroke-width=".04"/><circle cx="0" cy="-.34" r=".14" fill="#8e97a3" stroke="#3b4350" stroke-width=".04"/></g>` : '';
      const hit = hot ? `<polygon points="${pts6}" class="ri-hex-hit" data-h="${i}" role="button" tabindex="0" aria-label="Move the robber to ${label}${hx.num ? ', ' + hx.num : ''}"/>` : '';
      return `<g class="ri-hex" data-res="${hx.res}"><polygon points="${pts6}" fill="url(#ri-g-${hx.res})" class="ri-land"/><title>${label}${hx.num ? ' ' + hx.num : ''}</title>
        ${iconAt(hx.res, hx.x, hx.y - 0.4, 0.62)}${token}${glow}${robber}${hit}</g>`;
    }).join('');
    const harborsHTML = harbors.map(({ hb, a, b, x, y }) => {
      const isAny = hb.type === 'any';
      const ring = isAny ? '#e8f1ff' : TONE[hb.type][0];
      const text = isAny ? '3:1' : '2:1';
      return `<g class="ri-harbor"><line x1="${B.verts[a].x.toFixed(3)}" y1="${B.verts[a].y.toFixed(3)}" x2="${x.toFixed(3)}" y2="${y.toFixed(3)}" class="ri-pier"/><line x1="${B.verts[b].x.toFixed(3)}" y1="${B.verts[b].y.toFixed(3)}" x2="${x.toFixed(3)}" y2="${y.toFixed(3)}" class="ri-pier"/>
        <circle cx="${x.toFixed(3)}" cy="${y.toFixed(3)}" r=".37" class="ri-port" stroke="${ring}"/>
        ${isAny ? `<text x="${x.toFixed(3)}" y="${(y - 0.02).toFixed(3)}" class="ri-port-q">?</text>` : iconAt(hb.type, x, y - 0.1, 0.36)}
        <text x="${x.toFixed(3)}" y="${(y + 0.2).toFixed(3)}" class="ri-port-t">${text}</text><title>${isAny ? 'Any card, 3 for 1' : RES_NAME[hb.type] + ', 2 for 1'}</title></g>`;
    }).join('');
    const roads = B.edges.map(([a, b], e) => {
      const s = v.roads[e];
      if (s === null || s === undefined) return '';
      const [ax, ay, bx, by] = [B.verts[a].x, B.verts[a].y, B.verts[b].x, B.verts[b].y].map((n) => n.toFixed(3));
      return `<g class="ri-roadg"><line x1="${ax}" y1="${ay}" x2="${bx}" y2="${by}" class="ri-road-edge"/><line x1="${ax}" y1="${ay}" x2="${bx}" y2="${by}" class="ri-road" stroke="${SEAT_FILL[s]}"/><title>${SEAT[s]} road</title></g>`;
    }).join('');
    const pieces = v.buildings.map((o, i) => {
      if (!o) return '';
      const c = SEAT_FILL[o.seat], dark = SEAT_DARK[o.seat];
      // small enough to sit on the corner without covering the roads
      const at = `translate(${B.verts[i].x.toFixed(3)} ${B.verts[i].y.toFixed(3)}) scale(.9)`;
      const body = o.city ? cityArt(c, dark) : houseArt(c, dark);
      return `<g transform="${at}" class="ri-piece">${body}<title>${SEAT[o.seat]} ${o.city ? 'city' : 'settlement'}</title></g>`;
    }).join('');
    const isEdge = tgt.kind === 'setupRoad' || tgt.kind === 'buildRoad';
    const hits = tgt.kind && tgt.kind !== 'robber' ? tgt.list.map((i) => {
      if (isEdge) {
        const [a, b] = B.edges[i];
        const g = `x1="${B.verts[a].x.toFixed(3)}" y1="${B.verts[a].y.toFixed(3)}" x2="${B.verts[b].x.toFixed(3)}" y2="${B.verts[b].y.toFixed(3)}"`;
        return `<g class="ri-spotg"><line ${g} class="ri-edge-hit" data-e="${i}" role="button" tabindex="0" aria-label="Build a road here"/><line ${g} class="ri-edge-glow"/></g>`;
      }
      const cx = B.verts[i].x.toFixed(3), cy = B.verts[i].y.toFixed(3);
      return `<g class="ri-spotg"><circle cx="${cx}" cy="${cy}" r=".42" class="ri-spot-hit" data-v="${i}" role="button" tabindex="0" aria-label="Corner ${i + 1}, ${tgt.kind === 'buildCity' ? 'build a city' : 'build a settlement'}"/><circle cx="${cx}" cy="${cy}" r=".2" class="ri-spot-dot"/></g>`;
    }).join('') : '';
    return `<svg class="ri-board" viewBox="${x0.toFixed(2)} ${y0.toFixed(2)} ${(x1 - x0).toFixed(2)} ${(y1 - y0).toFixed(2)}" role="img" aria-label="The island: ${B.hexes.length} lands and ${B.harbors.length} harbours">
      ${defs}${water}${sand}${harborsHTML}${lands}${roads}${pieces}${hits}</svg>`;
  }

  /* ---------- dice, hand, moves ---------- */
  const DOTS = { 1: [[.5, .5]], 2: [[.27, .27], [.73, .73]], 3: [[.27, .27], [.5, .5], [.73, .73]], 4: [[.27, .27], [.73, .27], [.27, .73], [.73, .73]], 5: [[.27, .27], [.73, .27], [.5, .5], [.27, .73], [.73, .73]], 6: [[.27, .22], [.27, .5], [.27, .78], [.73, .22], [.73, .5], [.73, .78]] };
  const die = (n, spin) => `<svg class="ri-die ${spin ? 'spin' : ''}" viewBox="0 0 1 1" aria-hidden="true"><rect x=".03" y=".03" width=".94" height=".94" rx=".2" class="ri-die-face"/>${DOTS[n].map(([x, y]) => `<circle cx="${x}" cy="${y}" r=".085" class="ri-die-dot"/>`).join('')}</svg>`;

  function diceHTML(v, spin) {
    if (!v.dice) return '<div class="ri-dice nodice" aria-label="No roll yet"><span class="ri-die-empty" aria-hidden="true">?</span><span class="ri-die-empty" aria-hidden="true">?</span></div>';
    return `<div class="ri-dice" role="img" aria-label="Dice: ${v.dice[0]} and ${v.dice[1]}, total ${v.dice[0] + v.dice[1]}">${die(v.dice[0], spin)}${die(v.dice[1], spin)}</div>`;
  }

  function handHTML(v) {
    if (v.me < 0 || !v.hand) return '';
    const held = RES.filter((r) => v.hand[r] > 0);
    // development cards: the ones that can be played, then the ones bought this turn (playable from the next turn)
    const devs = v.dev ? DEV_KINDS_UI.filter((k) => v.dev.playable[k] + v.dev.fresh[k] > 0) : [];
    const devChips = devs.map((k) => {
      const n = v.dev.playable[k] + v.dev.fresh[k];
      const label = k === 'victory' ? 'Victory point' : DEV_NAME[k];
      const note = v.dev.fresh[k] ? `${v.dev.playable[k]} ready, ${v.dev.fresh[k]} new` : `${n} ready`;
      return `<span class="ri-hcard ri-devcard k-${k}" aria-label="${label}: ${note}" title="${DEV_HINT[k]}"><span class="ri-cnt">${n}</span><small>${label}</small></span>`;
    }).join('');
    if (!held.length && !devs.length) return '<div class="ri-hand none" aria-label="Your cards">No cards yet</div>';
    return `<div class="ri-hand" aria-label="Your cards">${held.map((r) => `<span class="ri-hcard" aria-label="${RES_NAME[r]}: ${v.hand[r]}" style="--a:${TONE[r][0]};--b:${TONE[r][1]}">
      ${miniIcon(r, 'ri-hart')}<span class="ri-cnt">${v.hand[r]}</span><small>${RES_NAME[r]}</small></span>`).join('')}${devChips}</div>`;
  }
  const DEV_KINDS_UI = ['knight', 'road', 'plenty', 'monopoly', 'victory'];
  // the take/res picks start empty: pickDev above sets ui.pick before a choice is made

  const costChips = (cost) => Object.entries(cost).map(([r, n]) => `<span class="ri-cost" title="${RES_NAME[r]}"><span class="ri-mini" style="--a:${TONE[r][0]};--b:${TONE[r][1]}">${miniIcon(r)}</span>×${n}</span>`).join('');
  const afford = (v, cost) => Object.entries(cost).every(([r, n]) => v.hand[r] >= n);

  function buildTray(v) {
    const L = v.legal;
    const rows = [
      ['road', 'Road', 'road', L.road.length],
      ['settle', 'Settlement', 'settlement', L.settle.length],
      ['city', 'City', 'city', L.city.length],
    ];
    return `<div class="ri-tray" role="group" aria-label="Build">${rows.map(([mode, label, key, spots]) => {
      const ok = afford(v, COSTS[key]) && spots > 0;
      const why = !afford(v, COSTS[key]) ? 'Not enough cards' : spots === 0 ? 'No place to build' : '';
      return `<button class="ri-opt ${ok ? '' : 'off'}" data-mode="${mode}" ${ok ? '' : 'disabled'} aria-label="${label}: ${why || 'ready'}"><span class="ri-opt-name">${label}</span><span class="ri-costs">${costChips(COSTS[key])}</span><small>${why}</small></button>`;
    }).join('')}</div>`;
  }

  function tradeTray(v) {
    const rate = v.rates[ui.trade.give];
    // the engine refuses a trade the bank cannot pay out, so the control must match it
    const can = ui.trade.give !== ui.trade.get && v.hand[ui.trade.give] >= rate && v.bank[ui.trade.get] > 0;
    const chip = (kind, r) => {
      const on = ui.trade[kind] === r;
      return `<button class="ri-chip ${on ? 'on' : ''}" data-tr="${kind}:${r}" aria-pressed="${on}" style="--a:${TONE[r][0]};--b:${TONE[r][1]}" aria-label="${kind === 'give' ? `Give ${RES_NAME[r]}, ${v.rates[r]} for 1` : `Get ${RES_NAME[r]}`}">${miniIcon(r, 'ri-chip-art')}${kind === 'give' ? `<b>${v.rates[r]}:1</b><small>×${v.hand[r]}</small>` : `<small>${RES_NAME[r]}</small>`}</button>`;
    };
    return `<div class="ri-tray trade" role="group" aria-label="Trade with the bank">
      <p class="hint">In the bank: ${RES.map((r) => `${v.bank[r]} ${RES_NAME[r]}`).join(' · ')}</p>
      <p class="ri-tray-h">Give <b>${rate}</b> ${RES_NAME[ui.trade.give]} for 1</p><div class="ri-chips">${RES.map((r) => chip('give', r)).join('')}</div>
      <p class="ri-tray-h">Get</p><div class="ri-chips">${RES.map((r) => chip('get', r)).join('')}</div>
      <button class="btn ri-go" data-ra="trade" ${can ? '' : 'disabled'}>Trade ${rate} ${RES_NAME[ui.trade.give]} for 1 ${RES_NAME[ui.trade.get]}</button>
      ${playerOfferHTML(v)}</div>`;
  }

  const sideSum = (side) => RES.reduce((n, r) => n + side[r], 0);
  const sideText = (side) => RES.filter((r) => side[r] > 0).map((r) => `${side[r]} ${RES_NAME[r]}`).join(' + ') || 'nothing';

  /** Offer cards to the other players. Anyone can accept it during this turn; the offer can be cancelled until it is taken. */
  function playerOfferHTML(v, kind = 'offer') {
    // a counter draft belongs to the offer it was opened for: a replaced offer starts a fresh draft
    if (kind === 'counter') { if (!ui.counter || ui.counter.offer !== (v.offer ? v.offer.id : null)) ui.counter = { give: blankSide(), get: blankSide(), to: null, offer: v.offer ? v.offer.id : null }; }
    else if (!ui.offer) ui.offer = { give: blankSide(), get: blankSide(), to: null };
    const o = kind === 'counter' ? ui.counter : ui.offer;
    // the trade limit is per card: up to TRADE_MAX of each resource on each side (the engine checks the same)
    const rows = RES.map((r) => {
      const canGiveMore = o.give[r] < TRADE_MAX && o.give[r] < v.hand[r] && o.get[r] === 0;
      const canGetMore = o.get[r] < TRADE_MAX && o.give[r] === 0;
      return `<div class="ri-orow"><span class="ri-step-name">${miniIcon(r, 'ri-chip-art')}${RES_NAME[r]}</span>
        <span class="ri-ostep"><small>give</small><button class="btn ghost small" data-of="give:${r}:-1" ${o.give[r] ? '' : 'disabled'} aria-label="Give one fewer ${RES_NAME[r]}">−</button><b>${o.give[r]}</b><button class="btn ghost small" data-of="give:${r}:1" ${canGiveMore ? '' : 'disabled'} aria-label="Give one more ${RES_NAME[r]}">+</button></span>
        <span class="ri-ostep"><small>get</small><button class="btn ghost small" data-of="get:${r}:-1" ${o.get[r] ? '' : 'disabled'} aria-label="Ask for one fewer ${RES_NAME[r]}">−</button><b>${o.get[r]}</b><button class="btn ghost small" data-of="get:${r}:1" ${canGetMore ? '' : 'disabled'} aria-label="Ask for one more ${RES_NAME[r]}">+</button></span></div>`;
    }).join('');
    const ok = sideSum(o.give) > 0 && sideSum(o.get) > 0;
    const others = v.players.map((_, i) => i).filter((i) => i !== v.me);
    const picker = `<label class="ri-victim">Send to <select data-of-to>
      <option value="any" ${o.to === null ? 'selected' : ''}>Anyone</option>
      ${others.map((i) => `<option value="${i}" ${o.to === i ? 'selected' : ''}>${nameOf(v, i)}</option>`).join('')}</select></label>`;
    return `<div data-bk="${kind}"><p class="ri-tray-h" style="margin-top:12px">${kind === 'counter' ? 'Counter-offer: your terms go back to them' : 'Offer cards to the other players'}</p>${kind === 'offer' ? picker : ''}
      <div class="ri-offer">${rows}</div>
      <p class="hint">${ok ? `You give ${sideText(o.give)} for ${sideText(o.get)}` : `Up to ${TRADE_MAX} of each card. A card can be on one side only.`}</p>
      <button class="btn ri-go" data-ra="${kind === 'counter' ? 'counter' : 'propose'}" ${ok ? '' : 'disabled'}>${kind === 'counter' ? 'Send counter-offer' : 'Offer this trade'}</button></div>`;
  }

  /** The open offer: the proposer can cancel it, the others can accept it if they hold the cards asked for. */
  function offerHTML(v) {
    if (!v.offer || v.phase !== 'main' || v.me < 0) return '';
    // an offer to one player is only shown to that player and to the proposer
    if (v.offer.to !== null && v.offer.to !== v.me && v.offer.from !== v.me) return '';
    const target = v.offer.to === null ? '' : ` to ${esc(v.players[v.offer.to].name)}`;
    const who = v.offer.from === v.me ? `Your offer${target}` : `${nameOf(v, v.offer.from)} offers`;
    const text = `${who}: ${sideText(v.offer.give)} for ${sideText(v.offer.get)}`;
    if (v.offer.from === v.me) return `<div class="ri-acts one ri-offerbar"><p class="ri-tray-h">${text}</p><button class="btn ghost" data-ra="cancelOffer">Cancel offer</button></div>`;
    const can = RES.every((r) => v.hand[r] >= v.offer.get[r]);
    // the player it was sent to (or anyone, for an offer to everyone) may counter; the one it was sent to may also decline
    const counterable = v.offer.to === null || v.offer.to === v.me;
    // any player may decline an offer to everyone (only they stop seeing it as open); the one it was sent to declines it for all
    const declinedByMe = (v.offer.declined || []).includes(v.me);
    const decline = `<button class="btn ghost" data-ra="declineOffer" data-offer="${v.offer.id}" ${declinedByMe ? 'disabled' : ''}>${declinedByMe ? 'Declined' : 'Decline'}</button>`;
    const counterBtn = counterable ? `<button class="btn ghost" data-ra="toggleCounter" aria-expanded="${!!ui.counter}">${ui.counter ? 'Close counter' : 'Counter'}</button>` : '';
    return `<div class="ri-acts one ri-offerbar"><p class="ri-tray-h">${text}</p>
      <div class="ri-acts">${counterBtn}${decline}<button class="btn ri-go" data-ra="acceptOffer" ${can && !declinedByMe ? '' : 'disabled'}>${declinedByMe ? 'Declined' : can ? 'Accept' : 'You lack the cards'}</button></div></div>
      ${counterable && ui.counter ? playerOfferHTML(v, 'counter') : ''}`;
  }

  /** Development cards: buy one, or play one that is ready (one per turn). */
  function devTray(v) {
    const canBuy = v.devLeft > 0 && afford(v, COSTS.dev);
    const why = v.devLeft === 0 ? 'None left' : !afford(v, COSTS.dev) ? 'Not enough cards' : `${v.devLeft} left in the deck`;
    const play = v.dev ? DEV_KINDS_UI.filter((k) => k !== 'victory' && v.dev.playable[k] > 0) : [];
    const rows = play.map((k) => `<button class="btn ghost small" data-ra="${k === 'knight' || k === 'road' ? 'playDev' : 'pickDev'}" data-card="${k}" ${v.devPlayed ? 'disabled' : ''} title="${DEV_HINT[k]}">${DEV_NAME[k]} ×${v.dev.playable[k]}</button>`).join('');
    let pick = '';
    if (ui.pick) {
      if (ui.pick.card === 'plenty') {
        const taken = RES.reduce((n, r) => n + ui.pick.take[r], 0);
        pick = `<p class="ri-tray-h">Year of plenty: take two cards (${taken}/2)</p><div class="ri-chips">${RES.map((r) => `<span class="ri-chipset">
          <button class="ri-chip ${ui.pick.take[r] ? 'on' : ''}" data-pk="take:${r}:1" ${taken < 2 ? '' : 'disabled'} style="--a:${TONE[r][0]};--b:${TONE[r][1]}" aria-label="Take one more ${RES_NAME[r]}">${miniIcon(r, 'ri-chip-art')}<b>${ui.pick.take[r]}</b><small>${RES_NAME[r]}</small></button>
          <button class="btn ghost small" data-pk="take:${r}:-1" ${ui.pick.take[r] ? '' : 'disabled'} aria-label="Take one fewer ${RES_NAME[r]}">−</button></span>`).join('')}</div>
          <div class="ri-acts one"><button class="btn ri-go" data-ra="confirmPick" ${taken === 2 ? '' : 'disabled'}>Take two</button><button class="btn ghost" data-ra="cancelPick">Cancel</button></div>`;
      } else {
        pick = `<p class="ri-tray-h">Monopoly: choose a card. Everyone else gives you all of it.</p><div class="ri-chips">${RES.map((r) => `<button class="ri-chip ${ui.pick.res === r ? 'on' : ''}" data-pk="res:${r}" style="--a:${TONE[r][0]};--b:${TONE[r][1]}" aria-label="Take all ${RES_NAME[r]}">${miniIcon(r, 'ri-chip-art')}<small>${RES_NAME[r]}</small></button>`).join('')}</div>
          <div class="ri-acts one"><button class="btn ri-go" data-ra="confirmPick" ${ui.pick.res ? '' : 'disabled'}>Take all</button><button class="btn ghost" data-ra="cancelPick">Cancel</button></div>`;
      }
    }
    return `<div class="ri-tray dev" role="group" aria-label="Development cards">
      <p class="ri-tray-h">Buy a card: <b>${v.devLeft}</b> left</p><div class="ri-costs">${costChips(COSTS.dev)}</div>
      <button class="btn ri-go" data-ra="buyDev" ${canBuy ? '' : 'disabled'}>Buy a card · ${why}</button>
      <p class="ri-tray-h" style="margin-top:12px">Play a card${v.devPlayed ? ' (already played one this turn)' : ' (one per turn; a card bought this turn waits until next turn)'}</p>
      <div class="ri-acts wrap">${rows || '<small class="hint">You have no cards to play yet.</small>'}</div>
      ${pick}</div>`;
  }

  function discardHTML(v) {
    // a new discard (a different owed total or hand) starts with nothing selected; a re-render of the same discard keeps the picks
    const discardKey = `${v.owed}|${RES.map((r) => v.hand[r]).join(',')}`;
    if (ui.owedKey !== discardKey) { ui.cards = Object.fromEntries(RES.map((r) => [r, 0])); ui.owedKey = discardKey; }
    const sum = RES.reduce((n, r) => n + ui.cards[r], 0);
    const rows = RES.filter((r) => v.hand[r] > 0).map((r) => `<span class="ri-step"><span class="ri-step-name">${miniIcon(r, 'ri-chip-art')}${RES_NAME[r]} <b>${ui.cards[r]}</b>/${v.hand[r]}</span>
      <button class="btn ghost small" data-dc="${r}:-1" ${ui.cards[r] ? '' : 'disabled'} aria-label="Put back one ${RES_NAME[r]}">−</button>
      <button class="btn ghost small" data-dc="${r}:1" ${ui.cards[r] < v.hand[r] && sum < v.owed ? '' : 'disabled'} aria-label="Discard one ${RES_NAME[r]}">+</button></span>`).join('');
    return `<div class="ri-tray discard"><p class="ri-tray-h">Choose ${v.owed} to discard: <b>${sum}</b>/${v.owed}</p>${rows}
      <button class="btn ri-go" data-ra="discard" ${sum === v.owed ? '' : 'disabled'}>Discard</button></div>`;
  }

  /** After the robber has moved onto a land with more than one player: pick who to take a card from. Only those players are offered. */
  function stealHTML(v) {
    const victims = v.legal && v.legal.victims ? v.legal.victims : [];
    return `<div class="ri-tray steal" role="group" aria-label="Choose who to take a card from"><p class="ri-tray-h">Take a card from</p>
      <div class="ri-acts wrap">${victims.map((i) => `<button class="btn" data-ra="steal" data-victim="${i}" style="--c:${SEAT_FILL[i]}">${esc(v.players[i].name)}</button>`).join('')}</div></div>`;
  }

  function dockHTML(v) {
    if (v.me < 0 || !v.myTurn || v.phase === 'gameOver') return '';
    if (v.phase === 'roll' && v.mustPlayKnight) {
      // the knight must be played before the roll: the Roll control is not offered
      return `<div class="ri-acts one"><button class="ri-act primary" data-ra="playDev" data-card="knight">${glyph('army')}<span>Play your knight</span></button></div>`;
    }
    if (v.phase === 'roll') {
      // a knight may be played before the roll
      const knight = v.dev && v.dev.playable.knight > 0 && !v.devPlayed;
      return `<div class="ri-acts ${knight ? '' : 'one'}"><button class="ri-act primary" data-ra="roll">${glyph('dice')}<span>Roll the dice</span></button>${knight ? `<button class="ri-act" data-ra="playDev" data-card="knight">${glyph('army')}<span>Play a knight</span></button>` : ''}</div>`;
    }
    if (v.phase === 'discard') return discardHTML(v);
    if (v.phase === 'steal') return stealHTML(v);
    if (v.phase === 'robber') return '';
    if (v.phase === 'free') return `<div class="ri-acts one"><p class="ri-tray-h">Place a free road on a glowing edge</p></div>`;
    if (v.phase !== 'main') return '';
    if (ui.mode) return `<div class="ri-acts one"><button class="ri-act" data-ra="cancel">${glyph('cancel')}<span>Cancel building</span></button></div>`;
    const tray = ui.tray === 'build' ? buildTray(v) : ui.tray === 'trade' ? tradeTray(v) : ui.tray === 'dev' ? devTray(v) : '';
    return `${tray}<div class="ri-acts">
      <button class="ri-act ${ui.tray === 'build' ? 'on' : ''}" data-ra="tray-build" aria-expanded="${ui.tray === 'build'}">${glyph('build')}<span>Build</span></button>
      <button class="ri-act ${ui.tray === 'trade' ? 'on' : ''}" data-ra="tray-trade" aria-expanded="${ui.tray === 'trade'}">${glyph('trade')}<span>Trade</span></button>
      <button class="ri-act ${ui.tray === 'dev' ? 'on' : ''}" data-ra="tray-dev" aria-expanded="${ui.tray === 'dev'}">${glyph('cards')}<span>Cards</span></button>
      <button class="ri-act" data-ra="endTurn">${glyph('end')}<span>End turn</span></button></div>`;
  }

  /** The two newest moves, written by the engine (v.playLog lines up with v.log). The whole log opens from the Log button. */
  function logHTML(v) {
    const lines = v.playLog.map((text, i) => ({ text, seat: v.log[i].seat })).slice(-2);
    return `<div class="ri-logbar" aria-live="polite">${lines.map((l) => `<span class="ri-last"><span class="ri-dot" style="background:${SEAT_FILL[l.seat] || '#888'}"></span>${esc(l.text)}</span>`).join('')}</div>`;
  }

  /** The full game log, oldest first, opened from the Log button in the table's toolbar. */
  function logSheetHTML(v) {
    if (!ui.logOpen) return '';
    const rows = v.playLog.map((text, i) => ({ text, seat: v.log[i].seat }));
    return `<div class="overlay ri-logsheet"><div class="sheet"><h2>Game log</h2>
      <ol class="ri-fulllog">${rows.length ? rows.map((r) => `<li><span class="ri-dot" style="background:${SEAT_FILL[r.seat] || '#888'}"></span>${esc(r.text)}</li>`).join('') : '<li class="hint">Nothing has happened yet</li>'}</ol>
      <div class="row" style="margin-top:12px"><button class="btn" data-ri="closelog">Close</button></div></div></div>`;
  }

  function overlayHTML(v) {
    if (v.phase !== 'gameOver') { ui.resultSeen = null; return ''; }
    const key = v.event ? v.event.seq : null;
    const settled = ui.resultSeen === key;
    if (ui.ctx.resultVisible !== false) ui.resultSeen = key;
    const title = v.winner === null ? 'No winner' : v.me < 0 ? `${esc(v.players[v.winner].name)} wins` : v.winner === v.me ? 'You won!' : `${esc(v.players[v.winner].name)} wins`;
    const score = v.players.map((p, i) => `<li class="${v.winner === i ? 'win' : ''}"><span class="ri-dot" style="background:${SEAT_FILL[i]}"></span><span>${esc(p.name)}</span><b>${p.vp}</b></li>`).join('');
    return `<div class="overlay${settled ? ' settled' : ''}"><div class="sheet"><h2>${title}</h2>
      <ul class="ri-final">${score}</ul>
      <div class="row" style="margin-top:12px">${ui.ctx.isHost ? '<button class="btn" data-ri="again">Play again</button>' : '<span class="hint">Waiting for the host to start another game</span>'}<button class="btn ghost" data-ri="leave">Leave table</button></div></div></div>`;
  }

  /** What is new since the last look: 'roll' for fresh dice, and sounds. The very first look plays nothing. */
  function react(v) {
    const e = v.event, snd = window.CardTable.sound;
    if (ui.seq === null) { ui.seq = e ? e.seq : 0; return null; }
    if (!e || e.seq === ui.seq) return null;
    ui.seq = e.seq;
    if (snd) {
      if (e.type === 'roll') snd.play('place');
      else if (e.type === 'build') snd.play('land');
      else if (e.type === 'robber') snd.play('fall');
      else if (e.type === 'over') setTimeout(() => snd.play(v.winner === null ? 'round' : v.winner === v.me ? 'win' : 'lose'), 200);
    }
    return e;
  }

  const DEV_WORD = { knight: 'a knight', road: 'road building', plenty: 'year of plenty', monopoly: 'monopoly' };
  const PIECE_WORD = { settlement: 'a settlement', road: 'a road', city: 'a city' };
  const feedState = new Map(); // room code -> { seq, epoch }: where the shared feed has got to for each table
  /** Each event joins the shared feed in words ("Bo rolled 8"), and the ones worth stopping for are held in the middle of the screen
   *  (a 7, a theft, a city, the win). The first look at a table only records where it is, so a reconnect replays nothing. */
  function feedSync(v, ctx) {
    const key = ctx && ctx.room ? ctx.room.code : null;
    const e = v.event;
    if (!key || !window.GameFeed || !e) return;
    const st = feedState.get(key);
    const conn = ctx.connection;
    // the first look at a table, or the first look after a reconnect: record where it is and play nothing (the snapshot is not news)
    if (!st || st.conn !== conn) {
      const newGame = Boolean(st && st.seq > e.seq);
      if (newGame && window.GameFeed.clear) window.GameFeed.clear(key);
      feedState.set(key, { seq: e.seq, epoch: st ? st.epoch + (newGame ? 1 : 0) : 0, conn });
      return;
    }
    if (e.seq < st.seq) { st.epoch += 1; st.seq = e.seq; window.GameFeed.clear && window.GameFeed.clear(key); return; } // a new game in the same room: an empty feed
    if (e.seq === st.seq) return;
    st.seq = e.seq;
    const nm = (i) => (i === v.me ? 'You' : v.players[i] ? esc(v.players[i].name) : 'Someone');
    const who = nm(e.seat);
    let text = '', tone = 'play', spot = null;
    if (e.type === 'roll') {
      text = `${who} rolled ${e.sum}`;
      if (e.sum === 7) { tone = 'take'; spot = [gi('robber'), `${text}: the robber moves`]; }
    } else if (e.type === 'build') {
      text = `${who} built ${PIECE_WORD[e.piece] || 'something'}`;
      if (e.piece === 'city') { tone = 'lay'; spot = [gi('house'), text]; }
    } else if (e.type === 'robber') {
      text = e.victim === null || e.victim === undefined ? `${who} moved the robber` : `${who} moved the robber and took a card from ${nm(e.victim)}`;
      tone = 'take';
    } else if (e.type === 'trade') {
      text = e.from !== undefined && e.from !== null ? `${who} traded with ${nm(e.from)}` : `${who} traded with the bank`;
    } else if (e.type === 'steal') {
      text = `${who} took a card from ${nm(e.victim)}`;
      tone = 'take';
    } else if (e.type === 'decline') {
      text = `${who} declined ${nm(e.from)}'s offer`;
    } else if (e.type === 'dev') {
      text = e.card ? `${who} played ${DEV_WORD[e.card] || 'a development card'}` : `${who} bought a development card`;
    } else if (e.type === 'over') {
      const w = v.winner;
      text = w === null || w === undefined ? 'The game ended with no winner' : `${nm(w)} won the island`;
      tone = 'win'; spot = [gi('trophy'), text];
    }
    if (!text) return;
    if (spot) window.GameFeed.spotlight({ card: `<span class="ri-spot">${spot[0]}</span>`, caption: spot[1], tone, ms: 1600 });
  }

  function render(root, v, ctx) {
    const room = ctx && ctx.room && ctx.room.code;
    // another room, or a new game in this one (the event counter starts over): forget picks and notices from the last game
    if ((ui.room && room && ui.room !== room) || (ui.seq !== null && v.event && v.event.seq < ui.seq)) {
      Object.assign(ui, { mode: null, tray: null, cards: null, owedKey: null, seq: null, glowSeq: null, rollSeq: null, resultSeen: null, offer: null, pick: null, logOpen: false });
    }
    ui.room = room || ui.room;
    ui.root = root; ui.ctx = ctx; ui.v = v;
    const fresh = react(v);
    feedSync(v, ctx);
    // the dice tumble, and the lands that paid out glow, once per roll (a re-render for a tap must not replay it)
    const rolled = fresh && fresh.type === 'roll' ? fresh : null;
    if (rolled) ui.rollSeq = rolled.seq;
    const glowSum = rolled && rolled.sum !== 7 ? rolled.sum : null;
    if (!v.myTurn || v.phase !== 'main') { ui.mode = null; ui.tray = null; ui.pick = null; }
    // a new turn starts with an empty offer, and an offer that the server has cleared is forgotten
    if (!v.myTurn) ui.offer = null;
    if (!v.offer) ui.counter = null;
    const active = root.ownerDocument.activeElement;
    // the offer or counter builder the focus is in (the Trade tray and the counter editor share button values)
    const focusBk = active && root.contains(active) && active.closest && active.closest('[data-bk]') ? active.closest('[data-bk]').dataset.bk : null;
    const focusKey = active && root.contains(active) && active.getAttribute ? (active.getAttribute('data-ra') || active.getAttribute('data-mode') || active.getAttribute('data-tr') || active.getAttribute('data-dc') || active.getAttribute('data-of') || active.getAttribute('data-pk') || null) : null;
    root.innerHTML = `<div class="wz ri" data-game="resourceisles">
      <div class="wz-top"><div class="wz-round"><b>Resource Isles</b><span class="label"> · first to ${v.target} · limit ${v.handLimit}</span></div>
        ${CardTable.toolbarSeed('<button class="btn ghost small" data-ri="log">Log</button><button class="btn ghost small" data-ri="rules">Rules</button>', 'ri')}</div>
      ${seatsHTML(v)}
      <div class="wz-status ${v.myTurn ? 'mine' : ''}"><span>${guidance(v)}</span></div>
      <div class="ri-main">${boardHTML(v, glowSum)}</div>
      <div class="ri-dock"><div class="ri-dockrow">${logHTML(v)}${diceHTML(v, !!rolled)}</div>
        ${offerHTML(v)}${dockHTML(v)}${handHTML(v)}</div>
      ${overlayHTML(v)}${logSheetHTML(v)}</div>`;
    root.onclick = onClick;
    root.onchange = onChange;
    root.onkeydown = onKey;
    if (focusKey) {
      const within = (focusBk && root.querySelector(`[data-bk="${focusBk}"]`)) || root;
      const again = within.querySelector(`[data-ra="${focusKey}"],[data-mode="${focusKey}"],[data-tr="${focusKey}"],[data-dc="${focusKey}"],[data-of="${focusKey}"],[data-pk="${focusKey}"]`);
      if (again && !again.disabled) again.focus({ preventScroll: true });
      else {
        // the adjusted button is now disabled (at zero, or a limit reached): keep keyboard focus on an enabled control of the same kind
        const same = ['data-dc', 'data-of', 'data-pk'].find((a) => active.hasAttribute && active.hasAttribute(a));
        const other = same && within.querySelector(`[${same}]:not([disabled])`);
        if (other) other.focus({ preventScroll: true });
      }
    }
  }

  let lastSend = 0;
  let lastKey = '';
  /** A fast double tap must not send the same move twice. A different move is never dropped. Returns whether it was sent. */
  function send(action) {
    const now = Date.now();
    const key = JSON.stringify(action);
    if (now - lastSend < 250 && key === lastKey) return false;
    lastSend = now;
    lastKey = key;
    if (ui.ctx) ui.ctx.act(action);
    return true;
  }

  function onClick(e) {
    const el = e.target.closest('[data-v],[data-e],[data-h],[data-ra],[data-mode],[data-tr],[data-dc],[data-ri],[data-of],[data-pk]'); const v = ui.v;
    if (!el || !v || el.disabled) return;
    if (el.dataset.ri !== undefined) {
      if (el.dataset.ri === 'rules') ui.ctx.showRules();
      else if (el.dataset.ri === 'log') { ui.logOpen = true; rerender(); }
      else if (el.dataset.ri === 'closelog') { ui.logOpen = false; rerender(); }
      else if (el.dataset.ri === 'again') ui.ctx.rematch();
      else if (el.dataset.ri === 'leave') ui.ctx.leave();
      return;
    }
    if (el.dataset.mode !== undefined) { ui.mode = el.dataset.mode; ui.tray = null; rerender(); return; }
    if (el.dataset.tr !== undefined) { const [k, r] = el.dataset.tr.split(':'); ui.trade[k] = r; rerender(); return; }
    if (el.dataset.dc !== undefined) {
      const [r, d] = el.dataset.dc.split(':');
      ui.cards[r] += Number(d); rerender(); return;
    }
    // offer builder: +/- on a card for the side it is on, never past the limit or onto both sides
    if (el.dataset.of !== undefined) {
      const [side, r, d] = el.dataset.of.split(':');
      // the builder the button is in (the offer or the counter-offer) owns the counts
      const o = el.closest('[data-bk]') && el.closest('[data-bk]').dataset.bk === 'counter' ? ui.counter : ui.offer;
      const other = side === 'give' ? 'get' : 'give';
      o[side][r] = Math.max(0, Math.min(TRADE_MAX, o[side][r] + Number(d)));
      if (Number(d) > 0) o[other][r] = 0;
      rerender(); return;
    }
    // year of plenty and monopoly: choose the cards first
    if (el.dataset.pk !== undefined) {
      if (!ui.pick) { rerender(); return; } // the picker was cleared by another action
      const [kind, r, d] = el.dataset.pk.split(':');
      if (kind === 'take') ui.pick.take[r] += Number(d);
      else ui.pick.res = r;
      rerender(); return;
    }
    if (el.dataset.ra !== undefined) {
      switch (el.dataset.ra) {
        case 'roll': send({ type: 'roll' }); break;
        case 'endTurn': ui.mode = null; ui.tray = null; send({ type: 'endTurn' }); break;
        case 'trade': send({ type: 'trade', give: ui.trade.give, get: ui.trade.get }); break;
        case 'discard': send({ type: 'discard', cards: { ...ui.cards } }); break;
        case 'cancel': ui.mode = null; rerender(); break;
        case 'tray-build': ui.tray = ui.tray === 'build' ? null : 'build'; rerender(); break;
        case 'tray-trade': ui.tray = ui.tray === 'trade' ? null : 'trade'; rerender(); break;
        case 'tray-dev': ui.tray = ui.tray === 'dev' ? null : 'dev'; ui.pick = null; rerender(); break;
        case 'buyDev': send({ type: 'buyDev' }); break;
        case 'playDev': send({ type: 'playDev', card: el.dataset.card }); break;
        case 'pickDev': ui.pick = { card: el.dataset.card, take: Object.fromEntries(RES.map((r) => [r, 0])), res: null }; rerender(); break;
        case 'cancelPick': ui.pick = null; rerender(); break;
        case 'confirmPick': {
          const p = ui.pick;
          if (!p) break;
          if (p.card === 'plenty') send({ type: 'playDev', card: 'plenty', take: RES.flatMap((r) => Array(p.take[r]).fill(r)) });
          else send({ type: 'playDev', card: 'monopoly', res: p.res });
          ui.pick = null;
          rerender(); // the picker's controls go now, so no stale control can read the cleared pick
          break;
        }
        case 'propose': {
          const o = ui.offer;
          if (send({ type: 'propose', give: { ...o.give }, get: { ...o.get }, to: o.to })) {
            // clear the draft and replace its controls in the same step, so no stale control can read it
            ui.offer = null;
            rerender();
          }
          break;
        }
        case 'cancelOffer': if (v.offer) send({ type: 'cancelOffer', offer: v.offer.id }); break;
        case 'toggleCounter': ui.counter = ui.counter ? null : { give: blankSide(), get: blankSide(), to: null, offer: v.offer ? v.offer.id : null }; rerender(); break;
        case 'counter': {
          const c = ui.counter;
          ui.counter = null;
          if (c && v.offer && c.offer === v.offer.id) send({ type: 'counter', offer: c.offer, give: { ...c.give }, get: { ...c.get } });
          rerender(); // the counter's step controls go now, so no stale control can read the cleared draft
          break;
        }
        case 'acceptOffer': if (v.offer) send({ type: 'acceptOffer', offer: v.offer.id }); break;
        case 'declineOffer': if (v.offer) send({ type: 'declineOffer', offer: Number(el.dataset.offer) }); break;
        case 'steal': send({ type: 'steal', victim: Number(el.dataset.victim) }); break;
      }
      return;
    }
    const tgt = targets(v);
    if (el.dataset.v !== undefined) {
      const i = Number(el.dataset.v);
      if (tgt.kind === 'setupSettlement') send({ type: 'setupSettlement', vertex: i });
      else if (tgt.kind === 'buildSettlement' || tgt.kind === 'buildCity') { send({ type: tgt.kind, vertex: i }); ui.mode = null; }
    } else if (el.dataset.e !== undefined) {
      const i = Number(el.dataset.e);
      if (tgt.kind === 'setupRoad') send({ type: 'setupRoad', edge: i });
      else if (tgt.kind === 'buildRoad') { send({ type: 'buildRoad', edge: i }); ui.mode = null; }
    } else if (el.dataset.h !== undefined) {
      // moving the robber is the whole move: a steal (if there is one to choose) comes next, from the picker
      send({ type: 'robber', hex: Number(el.dataset.h) });
    }
  }

  function onChange(e) {
    const el = e.target;
    if (el.dataset.ofTo !== undefined && ui.offer) { ui.offer.to = el.value === 'any' ? null : Number(el.value); }
  }

  /** Enter or Space on a focused target acts like a tap. */
  function onKey(e) {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const el = e.target;
    if (el && el.getAttribute && el.getAttribute('role') === 'button' && !el.disabled) { e.preventDefault(); el.dispatchEvent(new MouseEvent('click', { bubbles: true })); }
  }

  function rerender() { if (ui.ctx && ui.ctx.rerender) ui.ctx.rerender(); else if (ui.v && ui.ctx && ui.root) render(ui.root, ui.v, ui.ctx); }

  window.CardTable.register('resourceisles', { render });
})();
