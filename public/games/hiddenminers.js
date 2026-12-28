/* Hidden Miners renderer: the mine (9 or 11 x 5), the miners with their tools, your cards and a round summary that shows every
 * role. Pick a card, then pick where it goes (a marked place, miner, tool or chamber), or drag it there; tap a chosen tunnel piece
 * again to turn it. Passages joined to the start are lit. Styles in hiddenminers.css. */
(() => {
  'use strict';
  const gi = (name, cls) => (window.TvIcons && window.TvIcons.g ? window.TvIcons.g(name, cls) : ''); // a small piece or shape (public/icons.js), decoration only
  const { esc } = window.CardTable;
  const TOOLS = { lamp: { name: 'Lamp', icon: gi('lamp') }, pick: { name: 'Pick', icon: gi('pick') }, cart: { name: 'Cart', icon: gi('cart') } };
  const ui = { ctx: null, latest: null, seq: null, seenRound: null, sel: null, flip: false, turnKey: '', feeds: new Map(),
    light: null, // the light running out from the start after a piece is dug: { at, chambers, last }
    known: new Set(), // chambers already open in the last view
    sheetAt: 0, wait: 0, timer: null, drag: null, skipClick: false };
  const TURN = '<svg class="hm-turn" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 10a7.500 7.500 0 0 1 13-2.500M19 14a7.500 7.500 0 0 1-13 2.500"/><path d="M18.500 3v5h-5M5.500 21v-5h5"/></svg>';
  const STEP_LIGHT = 75; // ms the light needs for one place
  const OPEN_MS = 700;   // ms a chamber takes to open once the light is there
  const calm = () => Boolean(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const flipMask = (m) => ((m << 2) | (m >> 2)) & 15;
  const nameOf = window.CardTable.playerName;
  const roleName = (r) => (r === 'saboteur' ? 'Saboteur' : 'Digger');

  /** Which places the light reaches from the start, and in how many steps. Dead ends and chambers are lit but pass no light on. */
  function lightOf(v) {
    const at = new Map(v.board.map((t) => [`${t.x},${t.y}`, t])), goals = new Set(v.goals.map((q) => `${q.x},${q.y}`)), far = new Map();
    const first = v.board.find((t) => t.start);
    if (!first) return far;
    far.set(`${first.x},${first.y}`, 0);
    for (const queue = [first]; queue.length;) {
      const t = queue.shift(), d = far.get(`${t.x},${t.y}`);
      if (t.cut && !t.start) continue;
      for (const [bit, opp, dx, dy] of [[1, 4, 0, -1], [2, 8, 1, 0], [4, 1, 0, 1], [8, 2, -1, 0]]) {
        const k = `${t.x + dx},${t.y + dy}`, nb = at.get(k);
        if (!(t.mask & bit) || far.has(k)) continue;
        if (goals.has(k)) far.set(k, d + 1);
        else if (nb && nb.mask & opp) { far.set(k, d + 1); queue.push(nb); }
      }
    }
    return far;
  }

  /** One tunnel piece, drawn as rock with tunnels cut to the open sides. A dead end has a rock plug in the middle. */
  // A tile: rock with flecks, and each open side a curved passage cut into it that meets the centre. A dead end stops short
  // and is closed off. Some passages have a little fallen rock on the floor; which ones is fixed by the tile itself.
  function tileSVG(mask, cut, cls = '') {
    const C = 50;
    const E = { 1: [50, 0], 2: [100, 50], 4: [50, 100], 8: [0, 50] }; // where each passage meets the tile edge
    const bits = [1, 2, 4, 8].filter((b) => mask & b);
    const frac = cut ? 0.4 : 0; // a dead end stops 40% of the way in from the edge
    const geom = (b) => {
      const [ex, ey] = E[b];
      const tx = C + (ex - C) * frac, ty = C + (ey - C) * frac;
      const len = Math.hypot(tx - ex, ty - ey) || 1;
      return { ex, ey, tx, ty, mx: (ex + tx) / 2, my: (ey + ty) / 2, nx: -(ty - ey) / len, ny: (tx - ex) / len };
    };
    const arms = bits.map((b) => {
      const g = geom(b), bend = (cut ? 6 : 9) * (b === 1 || b === 4 ? 1 : -1); // alternate the curve so passages wind
      return `M${g.ex} ${g.ey}Q${(g.mx + g.nx * bend).toFixed(2)} ${(g.my + g.ny * bend).toFixed(2)} ${g.tx.toFixed(2)} ${g.ty.toFixed(2)}`;
    }).join('');
    const rubble = bits.map((b) => {
      if ((mask * 13 + b * 5 + (cut ? 7 : 0)) % 4 !== 0) return ''; // only some passages have fallen rock
      const g = geom(b), x = g.mx + g.nx * 6, y = g.my + g.ny * 6;
      return `<g class="debris"><ellipse cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" rx="2.6" ry="2"/><ellipse cx="${(x + 3.4).toFixed(1)}" cy="${(y + 1.4).toFixed(1)}" rx="1.5" ry="1.2"/><ellipse cx="${(x - 2.4).toFixed(1)}" cy="${(y + 2).toFixed(1)}" rx="1.2" ry="1"/></g>`;
    }).join('');
    const hub = cut ? '' : '<circle class="hub-rim" cx="50" cy="50" r="13.5"/><circle class="hub-bore" cx="50" cy="50" r="11.5"/>';
    const specks = [[12, 14], [84, 10], [22, 80], [78, 86], [8, 52], [92, 46], [46, 8], [58, 92], [70, 24]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="1.4" class="speck"/>`).join('');
        const plug = cut ? '<path class="plug" d="M30 30 L70 70 M70 30 L30 70"/>' : '';
    return `<svg class="hm-tile ${cls}" viewBox="0 0 100 100" aria-hidden="true"><rect width="100" height="100" class="rock"/>${specks}<g class="way"><path class="rim" d="${arms}"/>${hub}<path class="bore" d="${arms}"/>${rubble}<path class="deep" d="${arms}"/></g>${plug}</svg>`;
  }

  const describeTile = (mask, cut) => {
    const open = [[1, 'north'], [2, 'east'], [4, 'south'], [8, 'west']].filter(([b]) => mask & b).map(([, n]) => n).join(', ');
    return `${cut ? 'Dead-end tunnel' : 'Tunnel'} open ${open}`;
  };

  function cardFace(c) {
    if (c.k === 'tile') return `<span class="hm-face">${tileSVG(ui.sel === c.id && ui.flip ? flipMask(c.mask) : c.mask, c.cut)}</span>`;
    if (c.k === 'break') return `<span class="hm-face hm-bad"><b>${TOOLS[c.tool].icon}</b><i>${gi('cross')}</i></span>`;
    if (c.k === 'repair') return `<span class="hm-face hm-good"><b>${c.tools.map((t) => TOOLS[t].icon).join('')}</b><i>${gi('wrench')}</i></span>`;
    if (c.k === 'scout') return `<span class="hm-face hm-util"><b>${gi('scope')}</b></span>`;
    return `<span class="hm-face hm-bad"><b>${gi('blast')}</b></span>`;
  }
  const cardName = (c) => (c.k === 'tile' ? describeTile(ui.sel === c.id && ui.flip ? flipMask(c.mask) : c.mask, c.cut) : c.k === 'break' ? `Break ${TOOLS[c.tool].name}` : c.k === 'repair' ? `Repair ${c.tools.map((t) => TOOLS[t].name).join(' or ')}` : c.k === 'scout' ? 'Scout a chamber' : 'Collapse a tunnel piece');
  const cardLabel = (c) => (c.k === 'tile' ? (c.cut ? 'Dead end' : 'Tunnel') : c.k === 'break' ? 'Break' : c.k === 'repair' ? 'Repair' : c.k === 'scout' ? 'Scout' : 'Collapse');

  function selected(v) { return ui.sel ? v.hand.find((c) => c.id === ui.sel && c.ok) || null : null; }

  /** One public move, in words with its card: "🔧 Circe repaired your 🔦 Lamp". Used by the floater and the move log alike. */
  function moveLine(v, h) {
    const by = h.by !== undefined ? nameOf(v, h.by) : '';
    const poss = (seat) => (seat === v.me ? 'your' : `${nameOf(v, seat)}’s`);
    switch (h.kind) {
      case 'tile': return `${gi('pick')} ${by} dug ${h.cut ? 'a dead end' : 'a tunnel'}${h.opened && h.opened.length ? `, opening ${h.opened.map((gold) => (gold ? '<b>the gold chamber</b>' : 'a chamber of plain rock')).join(' and ')}` : ''}`;
      case 'break': return `${gi('cross')} ${by} broke ${poss(h.target)} ${TOOLS[h.tool].icon} ${TOOLS[h.tool].name}`;
      case 'repair': return `${gi('wrench')} ${by} repaired ${poss(h.target)} ${TOOLS[h.tool].icon} ${TOOLS[h.tool].name}`;
      case 'scout': return `${gi('scope')} ${by} scouted chamber ${h.goal + 1}`;
      case 'collapse': return `${gi('blast')} ${by} collapsed a tunnel piece`;
      case 'discard': return `${by} threw a card away`;
      default: return '';
    }
  }

  function eventText(v) {
    const e = v.event;
    if (!e) return '';
    switch (e.type) {
      // a live move reads its chambers from this round's view (they are open now); the history keeps their outcomes
      case 'tile': return moveLine(v, { ...e, kind: e.type, opened: (e.revealed || []).map((i) => Boolean(v.goals[i] && v.goals[i].gold)) });
      case 'break': case 'repair': case 'scout': case 'collapse': case 'discard': return moveLine(v, { ...e, kind: e.type });
      case 'roundEnd': return e.side === 'diggers' ? 'The Diggers found the gold. A new round starts.' : 'The deck ran out: the Saboteurs win the round. A new round starts.';
      case 'over': return 'The match is over.';
      default: return '';
    }
  }

  /** The move log: the last few public moves, newest at the bottom, with a fixed height so the board below never jumps. */
  function logHTML(v) {
    const rows = (v.history || []).slice(-4);
    // The text is already escaped HTML, so it is safe as an attribute once its tags are removed. The title shows the whole line
    // where the narrow log clips it (hover, or a long press on touch screens that offer it).
    const items = rows.map((h, i) => `<li class="${i === rows.length - 1 ? 'hm-last' : ''}" title="${moveLine(v, h).replace(/<[^>]+>/g, '')}"><span class="hm-r">R${h.round}</span> ${moveLine(v, h)}</li>`).join('');
    return `<ol class="hm-log" role="log" aria-live="polite" aria-label="Moves this game">${items || '<li class="hm-empty">Moves appear here as the miners dig.</li>'}</ol>`;
  }

  const feedKey = () => (ui.ctx && ui.ctx.room ? ui.ctx.room.code : null);
  /** New events go into the shared feed (the last lines float over the board); a chamber being opened, a collapse and a break
   * or repair aimed at you are also held in the middle of the screen for a moment. The first look at a table only records
   * where it is, and a sequence that goes back (a new match) starts a new epoch so IDs never collide. */
  function feedSync(v) {
    const key = feedKey();
    const e = v.event;
    if (!key || !window.GameFeed) return;
    const st = ui.feeds.get(key);
    if (!st) { ui.feeds.set(key, { seq: e ? e.seq : 0, epoch: 0 }); return; }
    if (e && e.seq < st.seq) { st.epoch += 1; st.seq = 0; }
    if (!e || e.seq <= st.seq) return;
    st.seq = e.seq;
    const text = eventText(v);
    if (!text) return;
    const opened = e.revealed && e.revealed.length ? e.revealed : [];
    const gold = e.goldIndex !== undefined && e.goldIndex >= 0;
    const tone = e.type === 'over' || e.type === 'roundEnd' || gold ? 'win' : e.type === 'break' || e.type === 'collapse' ? 'take' : e.type === 'repair' ? 'lay' : 'play';
    const big = (face) => `<span style="font-size:44px;line-height:1" aria-hidden="true">${face}</span>`;
    const spot = (o) => { const wait = opened.length ? lightWait() + OPEN_MS : 0; if (wait) setTimeout(() => window.GameFeed.spotlight(o), wait); else window.GameFeed.spotlight(o); };
    if (opened.length && v.phase !== 'playing') return; // the round's last chamber opens on the board itself, and the summary follows
    if (opened.length) spot({ card: big(gi(gold ? 'nugget' : 'rock')), caption: gold ? 'The gold chamber is open!' : 'That chamber holds only rock', tone: gold ? 'win' : 'skip', ms: 2300 });
    else if (e.type === 'collapse') window.GameFeed.spotlight({ card: big(gi('blast')), caption: text, tone: 'take', ms: 2200 });
    else if ((e.type === 'break' || e.type === 'repair') && e.target === v.me && e.by !== v.me) window.GameFeed.spotlight({ card: big(TOOLS[e.tool].icon), caption: text, tone: e.type === 'break' ? 'take' : 'lay', ms: 2200 });
  }

  /** How long until the light of the last move has reached its end. */
  const lightWait = () => (ui.light ? Math.max(0, ui.light.at + ui.light.last * STEP_LIGHT - Date.now()) : 0);

  function guidance(v) {
    if (v.phase === 'gameOver') return v.winners.includes(v.me) ? 'You won!' : 'Game over';
    if (v.phase === 'roundEnd') return ui.wait > Date.now() ? 'The gold is found!' : 'The round is over';
    if (v.me < 0) return `Watching: ${esc(v.players[v.turn].name)} is playing`;
    if (!v.myTurn) return `${esc(v.players[v.turn].name)} is playing…`;
    const c = selected(v);
    if (!c) {
      if (ui.sel) return 'That card cannot be played now: throw it away, or pick another';
      if (v.players[v.me].broken.length) return 'A tool of yours is broken: repair it to dig, or play another card';
      return 'Your turn: play a card or throw one away';
    }
    if (c.k === 'tile') return `Tap a marked place${c.mask !== flipMask(c.mask) ? ', or the piece to turn it' : ''}`;
    if (c.k === 'break') return 'Tap the miner whose tool you will break';
    if (c.k === 'repair') return 'Tap the broken tool you will repair';
    if (c.k === 'scout') return 'Tap a chamber to peek at it';
    return 'Tap the tunnel piece to collapse';
  }

  function playersHTML(v) {
    const c = selected(v);
    const hit = c && c.k === 'break' ? new Set((v.targets[c.id] || []).map((s) => s)) : new Set();
    const fix = c && c.k === 'repair' ? v.targets[c.id] || [] : [];
    // the most points leads; no crown while everyone is level (the start) or after the game
    const lead = v.phase !== 'gameOver' ? (window.CardTable && window.CardTable.pt ? window.CardTable.pt.leaderOf : () => -1)(v.players.length, (k) => v.players[k].score, -Infinity) : -1; // the table helpers may be absent (a bare render)
    return `<ul class="hm-players">${v.players.map((p, i) => {
      const mend = fix.filter((f) => f.seat === i);
      const tools = Object.keys(TOOLS).map((t) => {
        const broken = p.broken.includes(t), label = `${TOOLS[t].name}${broken ? ' (broken)' : ''}`;
        return `<span class="hm-tool ${broken ? 'broken' : ''}" title="${label}" role="img" aria-label="${label}">${TOOLS[t].icon}</span>`;
      }).join('');
      // the tools you can mend lie over the whole seat, so they are easy to tap and nothing moves
      const mending = mend.length ? `<span class="hm-mend">${mend.map((f) => `<button type="button" class="hm-tool broken fixable" data-hm="fix" data-seat="${i}" data-tool="${f.tool}" aria-label="Repair ${esc(p.name)}’s ${TOOLS[f.tool].name} (broken)">${TOOLS[f.tool].icon}<span>Repair</span></button>`).join('')}</span>` : '';
      const attack = hit.has(i);
      const tag = attack ? 'button' : 'div';
      const t = (v.tally && v.tally[i]) || { tunnels: 0, deadEnds: 0, breaks: 0, repairs: 0 };
      const tallyTip = `This round: ${t.tunnels} tunnel${t.tunnels === 1 ? '' : 's'} dug, ${t.deadEnds} dead end${t.deadEnds === 1 ? '' : 's'}, ${t.breaks} tool${t.breaks === 1 ? '' : 's'} broken, ${t.repairs} repaired`;
      const tally = `<span class="hm-tally" role="img" title="${tallyTip}" aria-label="${tallyTip}"><i>${gi('pick')}${t.tunnels}</i><i>${gi('hole')}${t.deadEnds}</i><i>${gi('cross')}${t.breaks}</i><i>${gi('wrench')}${t.repairs}</i></span>`;
      return `<li class="${i === v.turn && v.phase === 'playing' ? 'turn' : ''} ${p.broken.length ? 'stuck' : ''}"><${tag} ${attack ? `type="button" data-hm="hit" data-seat="${i}"` : ''} class="hm-p ${i === v.turn && v.phase === 'playing' ? 'turn' : ''} ${i === v.me ? 'me' : ''} ${attack ? 'target' : ''}" ${attack ? `aria-label="Break a tool of ${esc(p.name)}${i === lead ? ' (leading)' : ''}"` : ''}><span class="hm-nm">${i === lead ? '<span class="bdg l" title="Leading: most points">Lead</span> ' : ''}${esc(p.name)}${i === v.me ? '<span class="hm-w"> (you)</span>' : ''}</span><span class="hm-meta"><span class="hm-w">${p.cards} card${p.cards === 1 ? '' : 's'} · </span>${p.score} pts</span>${tally}</${tag}><span class="hm-tools">${tools}</span>${mending}</li>`;
    }).join('')}</ul>`;
  }
  const legendHTML = () => `<p class="hm-legend">This round: ${gi('pick')} tunnels dug, ${gi('hole')} dead ends, ${gi('cross')} tools broken, ${gi('wrench')} tools repaired</p>`;

  function boardHTML(v) {
    const c = selected(v);
    const cells = new Map(v.board.map((t) => [`${t.x},${t.y}`, t]));
    const goals = new Map(v.goals.map((q, i) => [`${q.x},${q.y}`, { ...q, i }]));
    const fits = c && c.k === 'tile' ? v.spots[c.id] || [] : [];
    const spots = new Set(fits.filter((s) => Boolean(s[2]) === ui.flip).map((s) => `${s[0]},${s[1]}`));
    const others = new Set(fits.filter((s) => Boolean(s[2]) !== ui.flip).map((s) => `${s[0]},${s[1]}`)); // it fits there once it is turned
    const far = lightOf(v), run = ui.light, since = run ? Date.now() - run.at : 0;
    // while the light runs, each place lights up when it gets there; a redraw in between picks the run up where it was
    const lit = (k) => (far.has(k) ? `lit ${run ? 'run' : ''}` : 'dark');
    const when = (k) => (run && far.has(k) ? `style="--at:${far.get(k) * STEP_LIGHT - since}ms"` : '');
    const caves = new Set(c && c.k === 'collapse' ? (v.targets[c.id] || []).map((s) => `${s[0]},${s[1]}`) : []);
    const scoutable = c && c.k === 'scout';
    let html = '';
    for (let y = 0; y < v.H; y++) for (let x = 0; x < v.W; x++) {
      const k = `${x},${y}`;
      const t = cells.get(k);
      const q = goals.get(k);
      if (t) {
        const cave = caves.has(k);
        html += `<${cave ? 'button type="button" data-hm="cave" data-x="' + x + '" data-y="' + y + '"' : 'div role="img"'} ${when(k)} class="hm-cell ${lit(k)} ${t.start ? 'start' : ''} ${cave ? 'cave' : ''}" aria-label="Column ${x + 1}, row ${y + 1}: ${t.start ? 'Start of the tunnel' : esc(describeTile(t.mask, t.cut))}${cave ? '. Collapse this piece' : ''}">${tileSVG(t.mask, t.cut)}${t.start ? `<span class="hm-flag">${gi('pick')}</span>` : ''}</${cave ? 'button' : 'div'}>`;
      } else if (q) {
        const seen = v.scouts.find((s) => s.goal === q.i);
        const after = run && run.late.includes(q.i), opening = run && (after || run.chambers.includes(q.i));
        const door = opening ? '<span class="hm-door" aria-hidden="true"><i></i><i></i><b>?</b></span>' : '';
        const burst = opening && q.gold ? `<span class="hm-burst" aria-hidden="true">${'<i></i>'.repeat(8)}</span>` : '';
        const face = q.revealed ? (q.gold ? `<span class="hm-gold">${gi('nugget')}</span>` : `<span class="hm-rock">${gi('rock')}</span>`) : '<span class="hm-q">?</span>';
        const hint = !q.revealed && seen ? `<span class="hm-seen" title="You scouted this chamber">${gi(seen.gold ? 'nugget' : 'rock')}</span>` : '';
        const word = q.revealed ? (q.gold ? 'gold' : 'plain rock') : seen ? `unopened, you scouted ${seen.gold ? 'gold' : 'plain rock'}` : 'unopened';
        html += `<${scoutable ? 'button type="button" data-hm="goal" data-i="' + q.i + '"' : 'div role="img"'} ${opening ? `style="--at:${run.last * STEP_LIGHT + (after ? 1200 : 0) - since}ms"` : ''} class="hm-cell goal ${opening ? 'opening' : ''} ${q.revealed ? (q.gold ? 'is-gold' : 'is-rock') : ''} ${scoutable ? 'cave' : ''}" aria-label="Chamber ${q.i + 1}: ${word}">${face}${hint}${door}${burst}</${scoutable ? 'button' : 'div'}>`;
      } else if (spots.has(k)) {
        const preview = tileSVG(ui.flip ? flipMask(c.mask) : c.mask, c.cut, 'ghost');
        html += `<button type="button" class="hm-cell spot" data-hm="spot" data-x="${x}" data-y="${y}" aria-label="Place the piece in column ${x + 1}, row ${y + 1}">${preview}</button>`;
      } else if (others.has(k)) {
        html += `<button type="button" class="hm-cell other" data-hm="other" data-x="${x}" data-y="${y}" aria-label="It fits in column ${x + 1}, row ${y + 1} if you turn it. Turn the piece">${TURN}</button>`;
      } else html += '<div class="hm-cell empty"></div>';
    }
    return `<div class="hm-board-wrap"><div class="hm-board ${c ? 'choosing' : ''}" style="--cols:${v.W}">${html}</div></div>`;
  }

  function handHTML(v) {
    if (v.me < 0) return '';
    return `<div class="hm-hand" role="group" aria-label="Your cards">${v.hand.map((c) => `<button type="button" class="hm-card ${v.myTurn && c.ok ? 'playable' : ''} ${v.myTurn && !c.ok ? 'dim' : ''} ${ui.sel === c.id ? 'sel' : ''}" data-hm="card" data-id="${esc(c.id)}" aria-label="${esc(cardName(c))}${v.myTurn && !c.ok ? ' (cannot be played now)' : ''}" aria-pressed="${ui.sel === c.id}" ${v.myTurn ? '' : 'aria-disabled="true"'}>${cardFace(c)}<small>${cardLabel(c)}</small></button>`).join('')}</div>`;
  }

  function controlsHTML(v) {
    if (v.phase !== 'playing' || v.me < 0 || !v.myTurn) return '';
    const c = selected(v);
    const buttons = [];
    if (c && c.k === 'tile' && c.mask !== flipMask(c.mask)) buttons.push('<button class="btn" data-hm="turn">Turn it</button>');
    if (ui.sel && v.hand.some((x) => x.id === ui.sel)) buttons.push('<button class="btn ghost" data-hm="discard">Throw away</button>');
    if (c) buttons.push('<button class="btn ghost" data-hm="cancel">Cancel</button>');
    return buttons.length ? `<div class="hm-controls">${buttons.join('')}</div>` : '';
  }

  /** What a miner did in the round, in words: it is what gives a Saboteur away. */
  function deeds(t) {
    if (!t) return '';
    const many = (n, one, more) => `${n} ${n === 1 ? one : more}`;
    const out = [t.tunnels - t.deadEnds ? `dug ${many(t.tunnels - t.deadEnds, 'tunnel', 'tunnels')}` : '', t.deadEnds ? `laid ${many(t.deadEnds, 'dead end', 'dead ends')}` : '', t.breaks ? `broke ${many(t.breaks, 'tool', 'tools')}` : '', t.repairs ? `mended ${t.repairs}` : '', t.collapses ? `collapsed ${t.collapses}` : ''].filter(Boolean);
    return out.length ? out.join(', ') : 'did very little';
  }

  function overlayHTML(v) {
    const r = v.roundResult;
    if (ui.wait > Date.now()) return '<span hidden data-ready-here data-hm-wait></span>'; // the light runs and the chamber opens first; Ready comes with the summary
    const row = ({ p, i }, k) => `<li class="${v.winners.includes(i) ? 'win' : ''} ${r ? r.roles[i] : ''}" style="--k:${k}"><span class="hm-figure" aria-hidden="true">${gi(r && r.roles[i] === 'saboteur' ? 'blast' : 'pick')}</span><span class="hm-who">${v.winners.includes(i) ? gi('trophy') + ' ' : ''}<b>${esc(p.name)}${i === v.me ? ' (you)' : ''}</b> <em class="hm-role ${r ? r.roles[i] : ''}">${r ? roleName(r.roles[i]) : ''}</em><small>${deeds(v.tally && v.tally[i])}${r && r.finder === i ? ', opened the gold' : ''}</small></span><span class="hm-pts">${r && r.gains[i] ? `<b>+${r.gains[i]}</b> ` : ''}${p.score} pts</span></li>`;
    const list = (sorted) => sorted.map(row).join('');
    if (!ui.sheetAt) ui.sheetAt = Date.now();
    const late = `style="--late:${ui.sheetAt - Date.now()}ms"`; // a redraw does not show the roles from the start again
    const sorted = v.players.map((p, i) => ({ p, i })).sort((a, b) => b.p.score - a.p.score);
    if (v.phase === 'gameOver' && r) {
      ui.seenRound = null;
      const title = v.me >= 0 ? (v.winners.includes(v.me) ? (v.winners.length > 1 ? 'You share the win!' : 'You won!') : 'Game over') : 'Game over';
      const who = v.winners.map((i) => esc(v.players[i].name)).join(' and ');
      return `<div class="overlay"><div class="sheet"><h2>${title}</h2>
        <p class="hint" style="text-align:left">${r.side === 'diggers' ? 'The Diggers found the gold in the last round.' : 'The Saboteurs won the last round.'} ${who} ${v.winners.length > 1 ? 'share' : 'has'} the highest score.</p>
        <ul class="hm-final" ${late}>${list(sorted)}</ul>
        <div class="row" style="margin-top:12px">${ui.ctx.isHost ? '<button class="btn" data-hm="again">Play again</button>' : '<span class="hint">Waiting for the host to start another game</span>'}<button class="btn ghost" data-hm="leave">Leave table</button></div></div></div>`;
    }
    if (r && v.phase === 'roundEnd') {
      const bad = sorted.filter(({ i }) => r.roles[i] === 'saboteur'), good = sorted.filter(({ i }) => r.roles[i] !== 'saboteur');
      const title = r.side === 'diggers' ? 'The Diggers found the gold!' : bad.length ? 'The Saboteurs win the round' : 'The gold stayed hidden';
      return `<div class="overlay"><div class="sheet hm-sheet"><h2>${title}</h2>
        ${window.CardTable.readyBox(ui.ctx, { title: 'Ready for the next round?', cls: 'in-sheet' })}
        <div class="hm-final" ${late}><h3>${bad.length ? `Round ${r.round}: the Saboteur${bad.length > 1 ? 's' : ''}` : `Round ${r.round}: there was no Saboteur`}</h3><ul>${list(bad)}</ul><h3>The Diggers</h3><ul>${good.map((x, k) => row(x, k + bad.length)).join('')}</ul></div></div></div>`;
    }
    return '';
  }

  /** A piece was dug (or the round ended by one): the light runs from the start to the end of the tunnel, then any chamber opens. */
  function startLight(v, e) {
    clearTimeout(ui.timer); ui.light = null; ui.wait = 0;
    const opened = e.revealed || [];
    if (calm() || !(e.type === 'tile' || opened.length)) return;
    const far = lightOf(v), here = `${e.x},${e.y}`;
    if (e.type === 'tile' && !far.has(here)) return;
    const last = opened.length ? Math.max(...opened.map((i) => far.get(`${v.goals[i].x},${v.goals[i].y}`) || 0)) : Math.max(...far.values());
    // at the end of a round the chambers nobody had opened are shown too, but only once the gold has been seen
    const late = v.phase === 'playing' ? [] : v.goals.map((_, i) => i).filter((i) => !opened.includes(i) && !ui.known.has(i));
    ui.light = { at: Date.now(), chambers: opened, late, last };
    const run = last * STEP_LIGHT + (opened.length ? OPEN_MS + 1700 : 500);
    if (v.phase !== 'playing') ui.wait = Date.now() + run; // who was who waits until the gold has been seen
    ui.timer = setTimeout(() => { ui.light = null; ui.wait = 0; if (ui.ctx && !ui.drag) ui.ctx.rerender(); }, run + 20);
  }

  function react(v) {
    const e = v.event;
    const snd = window.CardTable.sound;
    if (ui.seq === null) { ui.seq = e ? e.seq : 0; ui.seenRound = v.roundResult ? v.roundResult.round : null; return; }
    if (!e || e.seq === ui.seq) return;
    ui.seq = e.seq;
    startLight(v, e);
    if (!snd) return;
    const opens = lightWait();
    if (e.type === 'over') setTimeout(() => snd.play(v.winners.includes(v.me) ? 'win' : 'lose'), opens);
    else if (e.type === 'roundEnd') setTimeout(() => snd.play(e.goldIndex >= 0 ? 'fanfare' : 'round'), opens);
    else if (e.type === 'tile') { snd.play('place'); if (e.goldIndex >= 0) setTimeout(() => snd.play('fanfare'), opens); }
    else if (e.type === 'break' || e.type === 'collapse') snd.play('fall');
    else if (e.type === 'repair') snd.play('land');
    else if (e.type === 'scout') snd.play('tick');
    else if (e.type === 'discard') snd.play('fold');
  }

  /** The control that has keyboard focus, as a selector, so a redraw does not drop a keyboard player back to the top of the page. */
  function focusKey(root) {
    const a = document.activeElement;
    if (!a || !root.contains(a) || !a.dataset || !a.dataset.hm) return null;
    return ['hm', 'id', 'x', 'y', 'seat', 'tool', 'i'].filter((k) => a.dataset[k] !== undefined).map((k) => `[data-${k}="${CSS.escape(a.dataset[k])}"]`).join('');
  }
  function restoreFocus(root, sel) {
    if (!sel) return;
    const el = root.querySelector(sel) || root.querySelector('.hm-card');
    if (el && el.focus) el.focus({ preventScroll: true });
  }

  /** The fade on the hand's right edge shows only while cards are still off screen to the right; it follows scrolling. */
  function bindHandFade(h) {
    const fade = () => h.classList.toggle('more', h.scrollLeft + h.clientWidth < h.scrollWidth - 2);
    if (!h.dataset.fadeBound) { h.dataset.fadeBound = '1'; h.addEventListener('scroll', fade, { passive: true }); }
    fade();
  }

  const among = (v) => { const m = v.saboteurs; return !m ? '' : ` · ${m.min === m.max ? m.max : `${m.min} or ${m.max}`} Saboteur${m.max > 1 ? 's' : ''}`; };

  // ---- dragging a card: it is lifted once the pointer has moved a little; the places it can go are marked, and dropping it on one plays it
  function onDown(e) {
    const el = e.target.closest('.hm-card'), v = ui.latest;
    if (!el || !v || !v.myTurn || e.button > 0 || ui.drag) return;
    const card = v.hand.find((c) => c.id === el.dataset.id);
    if (!card) return;
    ui.drag = { card, id: e.pointerId, x: e.clientX, y: e.clientY, touch: e.pointerType === 'touch', ghost: null, over: null };
    window.addEventListener('pointermove', onMove); window.addEventListener('pointerup', onUp); window.addEventListener('pointercancel', endDrag);
  }
  /** Redraws the mine and the miners only: the card in the hand stays the same element, so a finger on it keeps its hold. */
  function redrawPlaces(v) {
    const root = document.querySelector('.hm-game');
    if (!root) return;
    root.querySelector('.hm-boardwrap').innerHTML = boardHTML(v);
    root.querySelector('.hm-players').outerHTML = playersHTML(v);
    root.querySelector('.wz-status > span').innerHTML = guidance(v);
  }
  /** Where a pointer would drop the card: { el, act }, or null. A tunnel piece turns itself when it only fits the other way round. */
  function dropAt(v, x, y) {
    const c = ui.drag.card, under = document.elementFromPoint(x, y), el = under && under.closest('.hm-game [data-hm]');
    if (!el) return null;
    const kind = el.dataset.hm;
    if (kind === 'spot' || kind === 'other') {
      if (kind === 'other') { const { x: cx, y: cy } = el.dataset; ui.flip = !ui.flip; redrawPlaces(v); return dropOn(document.querySelector(`.hm-cell.spot[data-x="${cx}"][data-y="${cy}"]`), c); }
      return dropOn(el, c);
    }
    return ['hit', 'fix', 'goal', 'cave'].includes(kind) ? dropOn(el, c) : null;
  }
  const dropOn = (el, c) => (el ? { el, act: actionOf(el, c) } : null);
  function onMove(e) {
    const d = ui.drag, v = ui.latest;
    if (!d || e.pointerId !== d.id) return;
    if (!d.ghost) {
      if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < 9) return;
      if (ui.sel !== d.card.id) { ui.sel = d.card.id; ui.flip = false; firstWay(v, d.card); }
      redrawPlaces(v);
      const from = document.querySelector(`.hm-card[data-id="${CSS.escape(d.card.id)}"]`);
      if (from) from.classList.add('held');
      d.ghost = document.createElement('div'); d.ghost.className = 'hm-ghost'; d.ghost.setAttribute('aria-hidden', 'true');
      document.body.appendChild(d.ghost);
    }
    e.preventDefault();
    const at = dropAt(v, e.clientX, e.clientY);
    if ((at && at.el) !== d.over) { if (d.over) d.over.classList.remove('over'); d.over = at && at.el; if (d.over) d.over.classList.add('over'); }
    d.ghost.innerHTML = cardFace(d.card);
    d.ghost.classList.toggle('on', Boolean(at));
    d.ghost.style.transform = `translate(${e.clientX}px, ${e.clientY - (d.touch ? 46 : 0)}px) translate(-50%, -50%)`;
  }
  function onUp(e) {
    const d = ui.drag, v = ui.latest;
    if (!d || e.pointerId !== d.id) return;
    const at = d.ghost ? dropAt(v, e.clientX, e.clientY) : null, moved = Boolean(d.ghost);
    endDrag();
    if (!moved) return; // a tap: the click does the rest
    ui.skipClick = true; setTimeout(() => { ui.skipClick = false; }, 0);
    if (at && at.act) ui.ctx.act(at.act);
    ui.ctx.rerender();
  }
  function endDrag() {
    const d = ui.drag;
    if (!d) return;
    ui.drag = null;
    if (d.ghost) d.ghost.remove();
    window.removeEventListener('pointermove', onMove); window.removeEventListener('pointerup', onUp); window.removeEventListener('pointercancel', endDrag);
    const from = document.querySelector('.hm-card.held'); if (from) from.classList.remove('held');
  }
  /** A piece that only fits turned round starts turned. */
  function firstWay(v, card) {
    const s = card.k === 'tile' ? v.spots[card.id] || [] : [];
    if (s.length && !s.some((p) => !p[2])) ui.flip = true;
  }
  /** The action for playing card `c` on a marked place, miner, tool or chamber. */
  function actionOf(el, c) {
    const n = (k) => Number(el.dataset[k]);
    switch (el.dataset.hm) {
      case 'spot': return c.k === 'tile' ? { type: 'tile', card: c.id, x: n('x'), y: n('y'), flip: ui.flip } : null;
      case 'hit': return c.k === 'break' ? { type: 'break', card: c.id, target: n('seat') } : null;
      case 'fix': return c.k === 'repair' ? { type: 'repair', card: c.id, target: n('seat'), tool: el.dataset.tool } : null;
      case 'goal': return c.k === 'scout' ? { type: 'scout', card: c.id, goal: n('i') } : null;
      case 'cave': return c.k === 'collapse' ? { type: 'collapse', card: c.id, x: n('x'), y: n('y') } : null;
      default: return null;
    }
  }

  function render(root, v, ctx) {
    ui.ctx = ctx;
    ui.latest = v;
    // table-local state belongs to one table: another table starts from its own first render (no replay, no dismissed round)
    const tableKey = ctx && ctx.room ? ctx.room.code : '';
    if (ui.table !== tableKey) { ui.table = tableKey; ui.seq = null; ui.seenRound = null; ui.sel = null; ui.flip = false; ui.turnKey = ''; ui.summaryKey = null; ui.light = null; ui.wait = 0; if (ui.timer) clearTimeout(ui.timer); endDrag(); }
    if (v.phase === 'playing') ui.sheetAt = 0;
    react(v);
    feedSync(v);
    ui.known = new Set(v.phase === 'playing' ? v.goals.map((q, i) => (q.revealed ? i : -1)) : [0, 1, 2]);
    const key = `${v.round}:${v.turn}:${v.event ? v.event.seq : 0}`;
    if (key !== ui.turnKey) { ui.turnKey = key; ui.sel = null; ui.flip = false; endDrag(); }
    if (!v.myTurn || (ui.sel && !v.hand.some((c) => c.id === ui.sel))) ui.sel = null; // a card that cannot be played stays chosen so it can be thrown away
    const role = v.role ? `<span class="hm-youare ${v.role}" title="Only you can see this">You are a ${roleName(v.role)}</span>` : '';
    const handEl = root.querySelector('.hm-hand');
    const scroll = handEl ? handEl.scrollLeft : 0;
    const focus = focusKey(root);
    root.innerHTML = `
    <div class="wz hm-game">
      <div class="wz-top">
        <div class="wz-round"><b>Hidden Miners</b></div>
        ${CardTable.toolbarSeed('<button class="btn ghost small" data-hm="rules">Rules</button>', 'hm')}
      </div>
      <div class="hm-role-row">${role}<span class="hm-info">Round ${v.round} of ${v.rounds} · <b>${v.deck}</b> in the deck<span class="hm-w">${among(v)}</span></span></div>
      ${playersHTML(v)}
      ${legendHTML()}
      <div class="hm-boardwrap">${boardHTML(v)}</div>
      ${logHTML(v)}
      <div class="wz-status ${v.myTurn && v.phase === 'playing' ? 'mine' : ''}"><span>${guidance(v)}</span></div>
      ${controlsHTML(v)}
      ${handHTML(v)}
      ${overlayHTML(v)}
    </div>`;
    const h2 = root.querySelector('.hm-hand');
    if (h2) { h2.scrollLeft = scroll; bindHandFade(h2); }
    restoreFocus(root, focus);
    // a round or game summary takes the keyboard: its button gets focus, and the game behind it is inert until it is dismissed
    const game = root.querySelector('.hm-game');
    const sheet = game ? game.querySelector(':scope > .overlay') : null;
    if (game) [...game.children].forEach((el) => { if (el !== sheet) el.inert = Boolean(sheet); });
    // focus the sheet whenever its summary changes (a round sheet can be replaced by the game-over sheet)
    const summaryKey = sheet ? (v.phase === 'gameOver' ? 'over' : `round${v.roundResult.round}`) : null;
    if (sheet && summaryKey !== ui.summaryKey) { const first = sheet.querySelector('button'); if (first) first.focus({ preventScroll: true }); }
    ui.summaryKey = summaryKey;
    root.onclick = onClick;
    root.onpointerdown = onDown;
  }

  function onClick(e) {
    const el = e.target.closest('[data-hm]');
    const v = ui.latest;
    const ctx = ui.ctx;
    if (!v || !ctx || !el || ui.skipClick) return;
    const c = selected(v);
    switch (el.dataset.hm) {
      case 'card': {
        const card = v.hand.find((x) => x.id === el.dataset.id);
        if (!v.myTurn || !card) return;
        if (!card.ok) { ui.sel = card.id; ui.flip = false; ctx.rerender(); return; } // lets a card you cannot play be thrown away
        if (ui.sel === card.id && card.k === 'tile' && card.mask !== flipMask(card.mask)) { ui.flip = !ui.flip; ctx.rerender(); break; } // a second tap turns the piece
        ui.sel = ui.sel === card.id ? null : card.id;
        ui.flip = false;
        if (ui.sel) firstWay(v, card);
        ctx.rerender();
        break;
      }
      case 'turn': ui.flip = !ui.flip; ctx.rerender(); break;
      case 'cancel': ui.sel = null; ui.flip = false; ctx.rerender(); break;
      case 'discard': if (v.myTurn && ui.sel) ctx.act({ type: 'discard', card: ui.sel }); break;
      case 'other': ui.flip = !ui.flip; ctx.rerender(); break;
      case 'spot': case 'hit': case 'fix': case 'goal': case 'cave': { const act = c && actionOf(el, c); if (act) ctx.act(act); break; }
      case 'rules': ctx.showRules(); break;
      case 'again': ctx.rematch(); break;
      case 'leave': ctx.leave(); break;
    }
  }

  window.CardTable.register('hiddenminers', { render });
})();
