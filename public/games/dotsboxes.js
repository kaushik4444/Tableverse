/* Dots and Boxes: a grid of dots; tap a line between two dots. A box takes the colour of the seat that closes it, and a
 * closed box keeps that seat's turn. Lines and boxes are positioned in percentages of the board, so any size fits. Styles
 * in dotsboxes.css. */
(() => {
  'use strict';
  const { esc } = window.CardTable;
  const ui = { ctx: null, v: null, seq: null, resultSeen: null, aim: null, touch: null, tapped: 0 };
  const REACH = 26; // a tap this near a line (in pixels) means that line; on a big board half a box is less, and the nearest line wins
  const COLOURS = ['Blue', 'Red', 'Green', 'Gold'];
  const PAWNS = ['blue', 'red', 'grn', 'yel']; // the owner's pawn stands in a box they closed
  const MARKS = ['B', 'R', 'G', 'Y']; // Green and Gold need different marks, so a box's owner is readable in a four-player game

  function guidance(v) {
    if (v.phase === 'gameOver') {
      if (v.draw) return 'A draw';
      return v.me < 0 ? `${esc(v.players[v.winner].name)} wins` : v.winner === v.me ? 'You won!' : `${esc(v.players[v.winner].name)} won`;
    }
    if (v.me < 0) return `Watching: ${esc(v.players[v.turn].name)} to move`;
    if (!v.myTurn) return `${esc(v.players[v.turn].name)} is thinking…`;
    if (v.event && v.event.type === 'box' && v.event.by === v.me) return 'You closed a box: draw another line';
    return 'Your move: draw a line';
  }

  function seatsHTML(v) {
    return `<div class="db-seats" data-n="${v.players.length}">${v.players.map((p, i) => `<div class="db-seat s${i} ${i === v.turn && v.phase === 'playing' ? 'turn' : ''} ${v.phase === 'gameOver' && v.winner === i ? 'won' : ''}">
      <span class="db-swatch" aria-hidden="true"></span><span class="db-who"><b>${esc(p.name)}${i === v.me ? ' (you)' : ''}</b><small>${COLOURS[i]}</small></span><span class="db-score"><b class="db-count">${p.boxes}</b> <small>${p.boxes === 1 ? 'box' : 'boxes'}</small></span></div>`).join('')}</div>`;
  }

  /** Dots, boxes and lines. An undrawn line is a button with a 44px tap band; a drawn line is a coloured bar. */
  function boardHTML(v) {
    const n = v.n, pct = (x) => `${(x / n) * 100}%`, frac = `${100 / n}%`;
    const dots = [];
    for (let r = 0; r <= n; r++) for (let c = 0; c <= n; c++) dots.push(`<span class="db-dot" style="left:${pct(c)};top:${pct(r)}"></span>`);
    const boxes = [];
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
      const k = r * n + c, owner = v.owner[k];
      if (owner === null) continue;
      boxes.push(`<span class="db-box s${owner}${ui.fresh && v.lastBoxes.includes(k) ? ' new' : ''}" style="left:${pct(c)};top:${pct(r)};width:${frac};height:${frac}" aria-hidden="true"><img src="/pieces/pawn-${PAWNS[owner]}.webp" alt="" draggable="false">${esc(MARKS[owner])}</span>`);
    }
    const lines = v.lines.map((l, i) => {
      const style = l.kind === 'h' ? `left:${pct(l.c)};top:${pct(l.r)};width:${frac}` : `left:${pct(l.c)};top:${pct(l.r)};height:${frac}`;
      const where = `${l.kind === 'h' ? 'Horizontal' : 'Vertical'} line, row ${l.r + 1}, column ${l.c + 1}`;
      if (v.drawn[i]) {
        const cls = ['db-line', `db-${l.kind}`, 'on', `s${v.lineBy[i]}`, v.last === i ? 'last' : ''].filter(Boolean).join(' ');
        return `<span class="${cls}" style="${style}" aria-label="${where}, drawn by ${esc(v.players[v.lineBy[i]].name)}"></span>`;
      }
      const can = v.myTurn;
      return `<button type="button" class="db-line db-${l.kind}" style="${style}" data-line="${i}" aria-label="${where}, not drawn" ${can ? '' : 'disabled'}></button>`;
    }).join('');
    return `<div class="db-board${v.myTurn ? ` live s${v.me}` : ''}" role="group" aria-label="Dots and boxes board">${boxes.join('')}${lines}${dots.join('')}</div>`;
  }

  function overlayHTML(v) {
    if (v.phase !== 'gameOver') { ui.resultSeen = null; return ''; }
    const key = v.event ? v.event.seq : null;
    const settled = ui.resultSeen === key;
    if (ui.ctx.resultVisible !== false) ui.resultSeen = key;
    const title = v.draw ? 'A draw' : v.me < 0 ? `${esc(v.players[v.winner].name)} wins` : v.winner === v.me ? 'You won!' : `${esc(v.players[v.winner].name)} wins`;
    const score = v.players.map((p) => `${esc(p.name)} ${p.boxes}`).join(' · ');
    return `<div class="overlay${settled ? ' settled' : ''}"><div class="sheet"><h2>${title}</h2>
      <p class="hint" style="text-align:left">${score}</p>
      <div class="row" style="margin-top:12px">${ui.ctx.isHost ? '<button class="btn" data-db="again">Play again</button>' : '<span class="hint">Waiting for the host to start another game</span>'}<button class="btn ghost" data-db="leave">Leave table</button></div></div></div>`;
  }

  /** A click for each line, a soft tone for a box, and the result when the last line is drawn. The first look plays nothing. */
  function react(v) {
    // playback belongs to one table: another table (or a fresh join) starts from its own state, not this one's events
    const tableKey = ui.ctx && ui.ctx.room ? ui.ctx.room.code : '';
    if (ui.table !== tableKey) { ui.table = tableKey; ui.seq = null; }
    ui.fresh = false;
    const e = v.event, snd = window.CardTable.sound;
    if (ui.seq === null) { ui.seq = e ? e.seq : 0; return; }
    if (!e || e.seq === ui.seq) return;
    ui.seq = e.seq; ui.fresh = true; // these boxes have just been closed: their pawns drop in (dotsboxes.css)
    if (!snd) return;
    if (e.type === 'over') { snd.play('place'); setTimeout(() => snd.play(v.draw ? 'round' : v.winner === v.me ? 'win' : 'lose'), 260); return; }
    if (e.type === 'box') { snd.play('land'); return; }
    snd.play('place');
  }

  function render(root, v, ctx) {
    const active = root.ownerDocument.activeElement;
    const focusedLine = root.contains(active) && active.matches('.db-line[data-line]') ? active.dataset.line : null;
    // focus on Rules (where it went while every line was waiting) or nowhere: a free line takes it back
    const focusParked = root.contains(active) && active.dataset && active.dataset.db === 'rules' || !active || active === root.ownerDocument.body;
    ui.ctx = ctx; ui.v = v; react(v);
    ui.redrawing = true; // Chromium reports the focus loss of the removed Rules button as a focusout: that is not the person leaving
    root.innerHTML = `<div class="wz db" data-game="dotsboxes" data-seats="${v.players.length}" style="--n:${v.n}">
      <div class="wz-top"><div class="wz-round"><b>Dots and Boxes</b><span class="label"><span class="dot-sep"> · </span>${v.n} × ${v.n} · ${v.remaining} lines left</span></div>
        ${CardTable.toolbarSeed('<button class="btn ghost small" data-db="rules">Rules</button>', 'db')}</div>
      ${seatsHTML(v)}
      ${boardHTML(v)}
      <div class="wz-status ${v.myTurn ? 'mine' : ''}"><span>${guidance(v)}</span></div>
      ${overlayHTML(v)}</div>`;
    ui.redrawing = false;
    if (focusedLine !== null) {
      const next = root.querySelector(`.db-line[data-line="${focusedLine}"]:enabled`)
        || root.querySelector('.db-line:enabled');
      if (next) next.focus({ preventScroll: true });
      else { ui.parkedFocus = true; root.querySelector('[data-db="rules"]')?.focus({ preventScroll: true }); } // every line is waiting: keep focus in the controls
    } else if (ui.parkedFocus && focusParked) {
      // the next player's turn has come back: a playable line takes the focus again (unless the person has moved it elsewhere);
      // until then the focus stays on Rules, so a redraw does not drop it
      const next = root.querySelector('.db-line:enabled');
      if (next) { ui.parkedFocus = false; next.focus({ preventScroll: true }); }
      else root.querySelector('[data-db="rules"]')?.focus({ preventScroll: true });
    }
    ui.aim = null;
    if (ui.touch) { const line = nearestLine(root.querySelector('.db-board'), ui.touch.x, ui.touch.y); if (v.myTurn) aimAt(line); else ui.touch = null; }
    root.onclick = onClick; root.onpointerdown = onDown; root.onpointermove = onMove; root.onpointerup = onUp;
    root.onpointercancel = root.onpointerleave = () => { ui.touch = null; aimAt(null); };
    // focus leaving the table (or the board) gives up the parked place: the next line must not take focus the person has moved
    root.onfocusout = (e) => { if (!ui.redrawing && (!e.relatedTarget || !root.contains(e.relatedTarget))) ui.parkedFocus = false; };
  }

  /** The free line nearest to a point: lines meet at the dots and their tap bands overlap, so the distance decides, not what is painted on top. */
  function nearestLine(board, x, y) {
    const v = ui.v, box = board.getBoundingClientRect(), cell = box.width / v.n;
    let nearest = null, best = Math.max(REACH, cell / 2);
    v.lines.forEach((l, i) => {
      if (v.drawn[i]) return;
      const x1 = box.left + l.c * cell, y1 = box.top + l.r * cell;
      const dx = l.kind === 'h' ? Math.max(x1 - x, 0, x - x1 - cell) : x - x1, dy = l.kind === 'v' ? Math.max(y1 - y, 0, y - y1 - cell) : y - y1;
      const d = Math.hypot(dx, dy);
      if (d < best) { best = d; nearest = i; }
    });
    return nearest === null ? null : board.querySelector(`.db-line[data-line="${nearest}"]:not([disabled])`);
  }
  /** Shows the line that would be drawn, in the player's own colour. */
  function aimAt(line) {
    if (ui.aim === line) return;
    if (ui.aim) ui.aim.classList.remove('aim');
    ui.aim = line;
    if (line) line.classList.add('aim');
  }
  // A finger: the nearest line lights up at once, sliding moves to another, and letting go draws it. Sliding off the board draws nothing.
  function onDown(e) {
    const board = e.target.closest('.db-board');
    if (!board || !ui.v?.myTurn || e.pointerType === 'mouse' || !e.isPrimary) return;
    ui.touch = { id: e.pointerId, x: e.clientX, y: e.clientY };
    if (e.target.hasPointerCapture?.(e.pointerId)) e.target.releasePointerCapture(e.pointerId);
    aimAt(nearestLine(board, e.clientX, e.clientY));
  }
  function onMove(e) {
    const board = e.currentTarget.querySelector('.db-board');
    if (!board || !ui.v?.myTurn || (e.pointerType !== 'mouse' && (!ui.touch || ui.touch.id !== e.pointerId))) return;
    if (ui.touch) Object.assign(ui.touch, { x: e.clientX, y: e.clientY });
    aimAt(nearestLine(board, e.clientX, e.clientY));
  }
  function onUp(e) {
    if (!ui.touch || ui.touch.id !== e.pointerId) return;
    const line = ui.aim;
    ui.touch = null; ui.tapped = e.timeStamp; // the click that follows is this same tap
    aimAt(null);
    if (line) draw(line);
  }
  const draw = (line) => { if (ui.v?.myTurn && !line.disabled) ui.ctx.act({ type: 'line', index: Number(line.dataset.line) }); };

  function onClick(e) {
    const board = e.target.closest('.db-board');
    if (board) {
      if (!ui.v?.myTurn || (e.detail && ui.tapped && e.timeStamp - ui.tapped < 700)) return;
      // Keyboard and assistive technology clicks use the activated button directly.
      const line = e.target.closest('.db-line[data-line]'), pick = e.detail ? nearestLine(board, e.clientX, e.clientY) : line;
      if (!pick) return;
      if (pick !== line && line && line === line.ownerDocument.activeElement) pick.focus({ preventScroll: true });
      draw(pick);
      return;
    }
    const el = e.target.closest('[data-db]'); const ctx = ui.ctx;
    if (!el || !ctx || el.disabled) return;
    switch (el.dataset.db) {
      case 'rules': ctx.showRules(); break;
      case 'again': ctx.rematch(); break;
      case 'leave': ctx.leave(); break;
    }
  }

  window.CardTable.register('dotsboxes', { render });
})();
