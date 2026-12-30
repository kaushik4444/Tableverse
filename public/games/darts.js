/* Darts (games/darts): the board, and throwing by holding still and letting go (steady-aim.js). Styles in darts.css and steady-aim.css.
 *
 * The page sends the point the ring was on when the finger let go; the server lets the hand stray a little, says where the dart struck and
 * counts it. While a dart flies the plates still show the score from before it. */
(() => {
  'use strict';
  const { esc } = window.CardTable, B = window.DartBoard;
  const COLOURS = ['#1d4ed8', '#e23a1e', '#0f8a5a', '#7a3fd1', '#e07a12', '#0b8a9a'];
  const VIEW = 1.3, FLIGHT = 420, MIN_HOLD = 160;
  const ui = { ctx: null, v: null, root: null, seq: null, anim: null, sentSeq: null, peer: null, call: null, note: '', resignArmed: false, table: '' };
  const reduced = () => !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const play = (n, p) => { const s = window.CardTable.sound; if (s) s.play(n, p); };
  const down = (v) => v.kind === '301' || v.kind === '501';

  const canThrow = () => { const v = ui.v; return !!(v && v.phase === 'playing' && v.myTurn && !ui.anim && ui.sentSeq !== v.seq && !(ui.ctx.room && ui.ctx.room.paused) && !ui.ctx.gate); };
  const keyOf = (v, ctx) => `${ctx && ctx.room ? ctx.room.code : ''}|${v.phase}|${v.seq}`;
  const tell = window.SteadyAim.teller(1.4, () => ui.v.seq, () => ui.v && ui.v.myTurn);
  const aim = window.SteadyAim({
    can: canThrow, key: () => (ui.v ? keyOf(ui.v, ui.ctx) : ''), limit: 1.2, sway: 0.03, tire: 3.5, min: MIN_HOLD, short: 'Hold a moment to steady your hand, then let go',
    at(px, py) { const r = ui.root.querySelector('.dt-board').getBoundingClientRect(), k = Math.min(r.width, r.height) / (2 * VIEW); return { x: (px - r.left - r.width / 2) / k, y: (py - r.top - r.height / 2) / k }; },
    paint: () => ring(), note: (t) => note(t), tell: (on) => tell(on, aim.now()), done: () => flush(),
    fire(shot) { const v = ui.v; ui.sentSeq = v.seq; ui.note = ''; clearTimeout(ui.sentTimer); ui.sentTimer = setTimeout(() => { if (ui.sentSeq === v.seq && ui.v.seq === v.seq) { ui.sentSeq = null; ui.ctx.rerender(); } }, 2500); ui.ctx.act({ type: 'throw', x: shot.x, y: shot.y, seq: v.seq }); play('toss'); ring(); status(); },
  });

  // ---- the board ----
  const pt = (r, a) => `${(Math.sin(a) * r).toFixed(4)} ${(-Math.cos(a) * r).toFixed(4)}`;
  const field = (i, r0, r1) => { const a = (i - 0.5) * B.STEP, b = (i + 0.5) * B.STEP; return `M${pt(r0, a)}L${pt(r1, a)}A${r1} ${r1} 0 0 1 ${pt(r1, b)}L${pt(r0, b)}A${r0} ${r0} 0 0 0 ${pt(r0, a)}Z`; };
  const DARK = '#23253a', LIGHT = '#fbf4e2', RED = '#d8351a', GREEN = '#0f7a50';
  const FACE = (() => {
    let s = `<circle r="1.29" fill="#9a6a38"/><circle r="1.25" fill="#16182b"/>`;
    for (let i = 0; i < 20; i++) { const a = i % 2 === 0, plain = a ? DARK : LIGHT, hot = a ? RED : GREEN; s += `<path d="${field(i, B.R.ring, B.R.t1)}${field(i, B.R.t2, B.R.d1)}" fill="${plain}"/><path d="${field(i, B.R.t1, B.R.t2)}${field(i, B.R.d1, B.R.d2)}" fill="${hot}"/>`; }
    s += `<circle r="${B.R.ring}" fill="${GREEN}"/><circle r="${B.R.bull}" fill="${RED}"/><g fill="none" stroke="#c9cbd8" stroke-width=".007">${[B.R.bull, B.R.ring, B.R.t1, B.R.t2, B.R.d1, B.R.d2].map((r) => `<circle r="${r}"/>`).join('')}${B.ORDER.map((_, i) => `<path d="M${pt(B.R.ring, (i - 0.5) * B.STEP)}L${pt(B.R.d2, (i - 0.5) * B.STEP)}"/>`).join('')}</g>`;
    return s + B.ORDER.map((n, i) => { const [x, y] = pt(1.125, i * B.STEP).split(' '); return `<text x="${x}" y="${y}" font-size=".155" font-weight="600" fill="#fff" text-anchor="middle" dominant-baseline="central">${n}</text>`; }).join('');
  })();
  /** A dart in the board, seen a little from below: the point, a steel barrel and the flight in the player's colour. */
  const dartHTML = (d, colour, cls, fly) => `<g class="dt-dart ${cls}" transform="translate(${d.x.toFixed(4)} ${d.y.toFixed(4)})"><g class="${fly ? 'dt-fly' : ''}"><path d="M.012 .012L.13 .15" stroke="rgba(0,0,0,.35)" stroke-width=".035" stroke-linecap="round"/><path d="M0 0L.035 .055" stroke="#eef0f6" stroke-width=".014"/><path d="M.035 .055L.085 .134" stroke="#aab0c4" stroke-width=".036" stroke-linecap="round"/><path d="M.085 .134L.12 .19" stroke="${colour}" stroke-width=".018"/><path d="M.1 .158L.168 .176L.2 .282L.15 .262L.118 .302L.088 .2Z" fill="${colour}" stroke="#fff" stroke-width=".011" stroke-linejoin="round"/></g></g>`;
  function hitField(h) { if (!h || !h.n) return ''; if (h.n === 25) return `<circle class="dt-hit" r="${h.m === 2 ? B.R.bull : B.R.ring}" fill="#fff"/>`; const i = B.ORDER.indexOf(h.n), [a, b] = h.m === 3 ? [B.R.t1, B.R.t2] : h.m === 2 ? [B.R.d1, B.R.d2] : Math.hypot(h.x, h.y) < B.R.t1 ? [B.R.ring, B.R.t1] : [B.R.t2, B.R.d1]; return `<path class="dt-hit" d="${field(i, a, b)}" fill="#fff"/>`; }
  /** The fields worth aiming at now, with a line round them: the next number of the clock, or the first step of a finish. */
  function wanted(v) {
    if (v.phase !== 'playing' || ui.anim) return '';
    const at = v.players[v.turn].left, list = v.kind === 'clock' ? (at > 20 ? [[25, 1]] : [[at, 0]]) : v.way ? [[v.way[0].n, v.way[0].m]] : [];
    return list.map(([n, m]) => { const i = B.ORDER.indexOf(n), d = n === 25 ? '' : m === 2 ? field(i, B.R.d1, B.R.d2) : m === 3 ? field(i, B.R.t1, B.R.t2) : field(i, B.R.ring, B.R.d2); return n === 25 ? `<circle r="${m === 2 ? B.R.bull : B.R.ring}" fill="none" stroke="#f9c846" stroke-width=".022"/>` : `<path d="${d}" fill="none" stroke="#f9c846" stroke-width=".022" stroke-linejoin="round"/>`; }).join('');
  }
  function boardHTML(v) {
    const fly = ui.anim, c = COLOURS[v.board.seat === null ? 0 : v.board.seat], n = v.board.darts.length;
    return `<svg class="dt-board" viewBox="${-VIEW} ${-VIEW} ${2 * VIEW} ${2 * VIEW}" role="img" aria-label="Dartboard${n ? `, with ${v.board.darts.map((d) => d.label).join(', ')}` : ''}">${FACE}${wanted(v)}${fly ? hitField(v.shot) : ''}${v.board.darts.map((d, i) => dartHTML(d, c, v.board.old && !fly ? 'old' : '', fly && i === n - 1 && !reduced())).join('')}<g class="dt-ring" hidden></g></svg>`;
  }
  const peerAim = (v) => (ui.peer && ui.peer.on && !v.myTurn && v.phase === 'playing' && ui.peer.seq === v.seq && v.players[v.turn].id === ui.peer.id ? { x: ui.peer.x * 1.4, y: (ui.peer.y || 0) * 1.4 } : null);
  function ring() {
    const el = ui.root && ui.root.querySelector('.dt-ring'); if (!el || !ui.v) return;
    const a = aim.now(), mine = canThrow() && (a.on || a.lined), p = mine ? a : ui.anim ? null : peerAim(ui.v);
    if (!p) { el.style.display = 'none'; return; }
    el.style.display = ''; el.setAttribute('transform', `translate(${p.x.toFixed(4)} ${p.y.toFixed(4)})`);
    const c = COLOURS[ui.v.turn], sharp = mine && a.on && a.held > 900 ? 1 : 0; if (el.dataset.k !== `${c}${sharp}`) { el.dataset.k = `${c}${sharp}`; el.innerHTML = `<circle r=".085" fill="none" stroke="#16182b" stroke-width=".04"/><circle r=".085" fill="none" stroke="${sharp ? '#f9c846' : '#fff'}" stroke-width=".022"/><circle r=".017" fill="${c}" stroke="#fff" stroke-width=".008"/>`; }
  }

  // ---- the words round it ----
  function platesHTML(v) {
    const s = ui.anim && ui.anim.before ? ui.anim.before : v;
    return `<div class="sa-plates n${v.players.length}" style="--n:${v.players.length}">${s.players.map((p, i) => {
      const won = s.phase === 'gameOver' && s.winner === i, big = v.kind === 'clock' ? (p.left > 21 ? 'Done' : p.left > 20 ? 'Bull' : p.left) : p.left;
      const sub = p.out ? 'Out' : v.legsTo > 1 ? `${p.legs} of ${v.legsTo} legs` : v.kind === 'clock' ? 'to hit' : v.kind === 'high' ? `turn ${Math.min(v.turns, p.turns + (s.turn === i ? 1 : 0))} of ${v.turns}` : v.players.length > 3 ? `avg ${Math.round(p.average)}` : `average ${p.average}`;
      return `<div class="sa-plate${s.phase === 'playing' && s.turn === i ? ' turn' : ''}${won ? ' won' : ''}${p.out ? ' out' : ''}" style="--c:${COLOURS[i]}"><b>${esc(p.name)}${i === v.me ? ' (you)' : ''}</b><small>${sub}</small><strong>${big}</strong></div>`;
    }).join('')}</div>`;
  }
  const short = (l) => l.replace('Treble ', 'T').replace('Double ', 'D');
  function rowHTML(v) {
    const list = ui.anim ? v.board.darts.slice(0, -1) : v.board.darts, old = v.board.old && !ui.anim, name = v.board.seat === null ? '' : v.players[v.board.seat].name, sum = list.reduce((n, d) => n + d.points, 0);
    const slots = [0, 1, 2].map((i) => (list[i] ? `<span class="sa-slot" title="${list[i].label}">${short(list[i].label)}</span>` : '<span class="sa-slot empty"></span>')).join('');
    const said = old && v.shot && v.shot.bust ? 'Bust' : v.kind === 'clock' ? '' : list.length ? String(sum) : '';
    const tip = v.way && !ui.anim ? `To finish: ${v.way.map((f) => f.label).join(', ')}` : old && name ? esc(name) : '';
    return `<div class="sa-row" aria-live="off">${slots}<span class="sa-sum">${said}</span><span class="sa-tip">${tip}</span></div>`;
  }
  const targetText = (v) => { const n = v.players[v.turn].left; return v.kind === 'clock' ? (n > 20 ? 'the middle' : `the ${n}`) : ''; };
  function guidance(v) {
    if (ui.anim) return `${esc(v.players[v.shot.seat].name)} throws…`;
    if (v.phase === 'gameOver') return esc(endText(v));
    if (v.myTurn && ui.sentSeq === v.seq) return 'Away it goes…';
    const nth = ['first', 'second', 'last'][v.thrown], who = v.players[v.turn].name;
    if (v.myTurn) return ui.note ? esc(ui.note) : v.thrown === 0 ? `Your turn${v.kind === 'clock' ? `, hit ${targetText(v)}` : ''}: hold on the board, let go to throw` : `Your ${nth} dart${v.kind === 'clock' ? `, for ${targetText(v)}` : ''}`;
    return `${esc(who)} throws the ${nth} dart${v.kind === 'clock' ? ` at ${targetText(v)}` : ''}`;
  }
  function endText(v) {
    const w = v.players[v.winner]; if (v.reason === 'resignation') return `${w.name} won: the others resigned`;
    return v.legsTo > 1 ? `${w.name} won the match with ${w.legs} ${w.legs === 1 ? 'leg' : 'legs'}` : `${w.name} ${v.reason}`;
  }
  function overlayHTML(v) {
    if (v.phase !== 'gameOver' || ui.anim) return '';
    const title = v.winner === v.me ? 'You won!' : `${esc(v.players[v.winner].name)} won`;
    return `<div class="overlay"><div class="sheet"><h2>${title}</h2><p class="hint" style="text-align:left">${esc(endText(v))}.</p>
      <div class="row" style="margin-top:12px">${ui.ctx.isHost ? '<button class="btn" data-dt="again">Play again</button>' : '<span class="hint">Waiting for the host to start another game</span>'}<button class="btn ghost" data-dt="leave">Leave table</button></div></div></div>`;
  }
  /** What to call out when a dart has landed. */
  function callOf(v, s) {
    if (s.leg) return [v.phase === 'gameOver' ? 'Game!' : `${v.players[s.seat].name} wins the leg!`, true];
    if (s.bust) return ['Bust!', true];
    if (v.kind === 'clock') return s.on ? [s.m > 1 && s.n !== 25 ? `${s.label}: ${s.m} numbers on` : 'Hit!', s.m > 1] : [s.label, false];
    if (s.end && s.sum === 180) return ['One hundred and eighty!', true];
    if (s.end && s.sum >= 100) return [`${s.sum}!`, true];
    return [s.label, s.points >= 50];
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
    if (ui.table !== table) { ui.table = table; ui.anim = null; ui.seq = null; ui.sentSeq = null; ui.call = null; ui.peer = null; before = null; }
    const s = v.shot;
    if (ui.seq === null || v.seq < ui.seq) { ui.seq = v.seq; ui.anim = null; ui.sentSeq = null; return; }
    if (!s || s.seq === ui.seq) { ui.seq = v.seq; return; }
    ui.seq = v.seq; ui.sentSeq = null; ui.note = '';
    const land = () => {
      ui.anim = null; if (!ui.root || !ui.root.isConnected || ui.table !== table) return;
      play(s.n ? (s.leg || (s.m > 1 && !s.bust) ? 'thud2' : 'thud') : 'mismatch'); if (navigator.vibrate) { try { navigator.vibrate(12); } catch (e) { /* not allowed */ } }
      say(callOf(ui.v, s)); ui.ctx.rerender();
      if (ui.v.phase === 'gameOver') setTimeout(() => play(ui.v.me < 0 ? 'round' : ui.v.winner === ui.v.me ? 'win' : 'lose'), 500);
    };
    clearTimeout(ui.flight);
    if (reduced() || document.hidden) { ui.anim = { before }; setTimeout(land, 0); return; }
    ui.anim = { before }; if (s.seat !== v.me) play('toss'); ui.flight = setTimeout(land, FLIGHT);
  }

  function render(root, v, ctx) {
    const before = ui.v && ui.v.game === 'darts' ? ui.v : null;
    ui.ctx = ctx; ui.root = root; ui.v = v;
    if (aim.holds() && canThrow()) { ui.deferred = true; return; } // a held aim lives through a redraw that leaves the board as it was
    ui.deferred = false; react(v, ctx, before);
    if (ui.resignArmed && ui.armKey !== keyOf(v, ctx)) ui.resignArmed = false;
    const seated = v.phase === 'playing' && v.me >= 0 && !v.players[v.me].out, had = document.activeElement && document.activeElement.matches && document.activeElement.matches('[data-aim-key]');
    const kind = { 301: '301', 501: '501', clock: 'round the clock', high: 'high score' }[v.kind];
    root.innerHTML = `<div class="wz sa-game dt-game" data-game="darts">
      <div class="wz-top"><div class="wz-round"><b>Darts</b><span class="label"> · ${kind}${v.double ? ', double to finish' : ''}${v.legsTo > 1 ? `, leg ${v.leg}` : ''}</span></div>
        ${CardTable.toolbarSeed(`<button class="btn ghost small" data-dt="rules">Rules</button>${seated ? `<button class="btn ghost small" data-dt="resign">${ui.resignArmed ? 'Tap again to resign' : 'Resign'}</button>` : ''}`, 'dt')}</div>
      ${platesHTML(v)}
      <div class="sa-stage" data-aim>${boardHTML(v)}<p class="sa-call${ui.call && ui.call.big ? ' big' : ''}" role="status"${ui.call ? '' : ' hidden'}>${esc(ui.call ? ui.call.text : '')}</p>${v.me >= 0 && v.phase === 'playing' ? `<button class="btn sa-key" data-aim-key aria-label="Throw: move the ring with the arrow keys, hold the space bar to steady it, let go to throw">Hold to throw</button>` : ''}</div>
      ${rowHTML(v)}
      <div class="wz-status ${canThrow() ? 'mine' : ''}"><span>${guidance(v)}</span></div>
      ${overlayHTML(v)}</div>`;
    aim.bind(root); root.onclick = onClick; ring();
    if (had) { const k = root.querySelector('[data-aim-key]'); if (k) k.focus({ preventScroll: true }); }
  }
  function flush() { if (ui.deferred) { ui.deferred = false; ui.ctx.rerender(); } }
  const heardBefore = window.CardTable.onAim;
  window.CardTable.onAim = (m) => { if (heardBefore) heardBefore(m); if (!ui.v || ui.v.game !== 'darts' || !ui.root || !ui.root.isConnected || !ui.root.querySelector('.dt-game')) return; ui.peer = m; ring(); };

  function onClick(e) {
    if (e.target.closest('[data-aim-key]')) { aim.click(e); return; }
    const el = e.target.closest('[data-dt]'), v = ui.v, ctx = ui.ctx; if (!el || !v || !ctx) return;
    switch (el.dataset.dt) {
      case 'rules': ctx.showRules(); break;
      case 'again': ctx.rematch(); break;
      case 'leave': ui.resignArmed = false; ctx.leave(); break;
      case 'resign': if (!ui.resignArmed) { ui.resignArmed = true; ui.armKey = keyOf(v, ctx); ctx.rerender(); break; } ui.resignArmed = false; ctx.act({ type: 'resign' }); break;
    }
  }
  window.DartsTable = { playing: () => !!ui.anim, aim: () => aim.now() }; // for the browser tests
  window.CardTable.register('darts', { render });
})();
