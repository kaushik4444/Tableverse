/* Falling Blocks: everybody builds at once. Your well is large, with the piece in hand, a landing preview and buttons to move,
 * turn and drop it. The other wells are small and read-only. Styles in fallingblocks.css. */
(() => {
  'use strict';
  const { esc } = window.CardTable;
  const ui = { root: null, ctx: null, v: null, seq: null, piece: -1, x: 3, rot: 0, dropFor: null, overShown: false, falls: {}, prev: null }; // falls: the block falling in each well (one per well, so wells never cancel each other)
  const reduced = () => !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const COLOURS = ['Blue', 'Red', 'Green', 'Gold'];

  /** Whether the piece fits with its top-left at (x, y) in a board (same rules as the server). */
  function fits(board, cells, x, y, v) {
    return cells.every(([r, c]) => {
      const rr = y + r, cc = x + c;
      return cc >= 0 && cc < v.W && rr >= 0 && rr < v.H && !board[rr * v.W + cc];
    });
  }

  /** The row the piece lands on in column x, or -1 when it does not fit at the top. */
  function landingY(board, cells, x, v) {
    if (!fits(board, cells, x, 0, v)) return -1;
    let y = 0;
    while (fits(board, cells, x, y + 1, v)) y++;
    return y;
  }

  /** The cells of the piece in hand at its landing place (empty when it cannot be dropped there). */
  function ghostOf(v) {
    if (!v.current || ui.rot == null || falling(v.me)) return new Set();
    const cells = v.shapes[v.current][ui.rot];
    const y = landingY(v.boards[v.me], cells, ui.x, v);
    if (y < 0) return new Set();
    return new Set(cells.map(([r, c]) => (y + r) * v.W + ui.x + c));
  }

  function guidance(v) {
    if (v.phase === 'gameOver') {
      if (v.draw) return 'A draw';
      if (v.winner === null) return 'The game is over';
      return v.me < 0 ? `${esc(v.players[v.winner].name)} wins` : v.winner === v.me ? 'You won!' : `${esc(v.players[v.winner].name)} won`;
    }
    if (v.me < 0) return 'Watching the game';
    if (v.players[v.me].out) return 'You are out. Watch the others finish';
    if (ui.v === v && landingY(v.boards[v.me], v.shapes[v.current][ui.rot], ui.x, v) < 0) return 'That turn does not fit here: move or turn it';
    return 'Move, turn and drop: nobody waits for anybody';
  }

  function nameOf(v, i) { return i === v.me ? 'You' : esc(v.players[i].name); }

  function seatsHTML(v) {
    return `<div class="fb-seats">${v.players.map((p, i) => `<div class="fb-seat s${i} ${v.phase === 'gameOver' && v.winner === i ? 'won' : ''} ${p.out ? 'out' : ''}">
      <span class="fb-swatch" aria-hidden="true"></span><span class="fb-who"><b>${esc(p.name)}${i === v.me ? ' (you)' : ''}</b>
      <small>${COLOURS[i]} · <span class="fb-lines">${p.lines}</span> ${p.lines === 1 ? 'row' : 'rows'}${p.out ? ' · out' : ''}</small></span></div>`).join('')}</div>`;
  }

  /** One well. Filled cells take their piece's colour, garbage is grey, and the landing preview is outlined. */
  /** The board to draw: while a block is falling in a well, that well shows how it was before the block landed. */
  const boardOf = (v, i) => (ui.falls[i] ? ui.falls[i].hold : v.boards[i]);
  /** True while the block in well i is still moving (a landed block of yours waits on screen for the server, and does not block the controls). */
  const falling = (i) => !!(ui.falls[i] && !ui.falls[i].done);
  /** Whether the server's board is the one a drop was computed on. A rejected drop leaves it as it was; garbage or an accepted drop changes it. */
  const sameBoard = (a, b) => JSON.stringify(a) === JSON.stringify(b);

  /** The cells of the block moving in well i: the one falling there, or (for you) the one in hand at the top, as {cell: kind}. */
  function liveOf(v, i) {
    const f = ui.falls[i];
    if (f) return new Map(v.shapes[f.kind][f.rot].map(([r, c]) => [(f.y + r) * v.W + f.x + c, f.kind]));
    if (i === v.me && v.current && v.phase === 'playing' && ui.rot != null) return new Map(v.shapes[v.current][ui.rot].map(([r, c]) => [r * v.W + ui.x + c, v.current]));
    return new Map();
  }

  function wellHTML(v, i, { mine = false, ghost = new Set() } = {}) {
    const cells = [];
    const board = boardOf(v, i);
    const live = liveOf(v, i);
    for (let k = 0; k < board.length; k++) {
      const val = live.get(k) || board[k];
      const cls = val === 'G' ? 'g' : val ? `k-${val}` : '';
      const preview = ghost.has(k) && !live.has(k) ? ' ghost' : '';
      cells.push(`<span class="fb-cell ${cls}${preview}${live.has(k) ? ' live' : ''}"></span>`);
    }
    const top = board.findIndex(Boolean);
    const stack = top < 0 ? 0 : v.H - Math.floor(top / v.W); // rows the stack reaches from the bottom
    const label = mine ? 'Your well' : `${esc(v.players[i].name)}'s well`;
    return `<div class="fb-well ${mine ? 'mine' : 'mini'} s${i}" style="--w:${v.W};--h:${v.H}" role="img" aria-label="${label}, stack ${stack} of ${v.H} rows high, ${v.players[i].lines} rows cleared${v.players[i].out ? ', out' : ''}">${cells.join('')}</div>`;
  }

  function controlsHTML(v) {
    const busy = falling(v.me); // only your own well waits for your block to land
    const can = v.myTurn && !busy && v.phase === 'playing' && landingY(v.boards[v.me], v.shapes[v.current][ui.rot], ui.x, v) >= 0;
    const dis = (ok) => (ok ? '' : 'disabled');
    const free = v.myTurn && !busy; // the buttons wait while your block falls (about half a second)
    return `<div class="fb-controls" role="group" aria-label="Move the block">
      <button type="button" class="btn ghost" data-fb="left" aria-label="Move left" ${dis(free)}>◀</button>
      <button type="button" class="btn ghost" data-fb="rotate" aria-label="Turn" ${dis(free)}>⟳ Turn</button>
      <button type="button" class="btn ghost" data-fb="right" aria-label="Move right" ${dis(free)}>▶</button>
      <button type="button" class="btn" data-fb="drop" aria-label="Drop the block" ${dis(can)}>Drop</button></div>`;
  }

  function nextHTML(v) {
    if (!v.current) return '';
    // a 2 x 4 window: every piece's first rotation fits in it
    const preview = (kind) => {
      const set = new Set(v.shapes[kind][0].map(([r, c]) => r * 4 + c));
      let html = '';
      for (let k = 0; k < 8; k++) html += `<span class="fb-cell ${set.has(k) ? `k-${kind}` : ''}"></span>`;
      return `<span class="fb-pv" role="img" aria-label="${kind} block">${html}</span>`;
    };
    return `<div class="fb-next"><span class="label">Now</span> ${preview(v.current)}<span class="label">Next</span> ${v.next.map(preview).join('')}</div>`;
  }

  function overlayHTML(v) {
    if (v.phase !== 'gameOver') return '';
    const title = v.draw ? 'A draw' : v.winner === null || v.players.length === 1 ? 'Game over' : v.me < 0 ? `${esc(v.players[v.winner].name)} wins` : v.winner === v.me ? 'You won! 🎉' : `${esc(v.players[v.winner].name)} wins`;
    const score = v.players.map((p) => `${esc(p.name)} ${p.lines} ${p.lines === 1 ? 'row' : 'rows'}`).join(' · ');
    return `<div class="overlay" role="dialog" aria-labelledby="fb-over-title"><div class="sheet"><h2 id="fb-over-title" tabindex="-1">${title}</h2>
      <p class="hint" style="text-align:left">${score}</p>
      <div class="row" style="margin-top:12px">${ui.ctx.isHost ? '<button class="btn" data-fb-act="again">Play again</button>' : '<span class="hint">Waiting for the host to start another game</span>'}<button class="btn ghost" data-fb-act="leave">Leave table</button></div></div></div>`;
  }

  /** A click for a locked piece, a chime for rows you cleared, a rumble for garbage sent to you, and the result when the game ends. */
  function react(v) {
    const e = v.event, snd = window.CardTable.sound;
    if (ui.seq === null) { ui.seq = e ? e.seq : 0; return; }
    if (!e || e.seq === ui.seq) return;
    ui.seq = e.seq;
    // somebody's block locked: show it falling from the top (your own drop already started its fall when you tapped Drop)
    const ownAck = e.type === 'lock' && e.by === v.me && (ui.ownDrops || 0) > 0;
    if (ownAck) ui.ownDrops -= 1;
    if (e.type === 'lock' && e.kind && Number.isInteger(e.y) && !ownAck && !(e.by === v.me && ui.falls[v.me] && ui.falls[v.me].mine) && ui.prev && ui.prev[e.by]) {
      startFall({ i: e.by, kind: e.kind, rot: e.rot, x: e.x, yEnd: e.y, hold: ui.prev[e.by] });
    }
    if (!snd) return;
    if (e.type === 'over') { snd.play('place'); setTimeout(() => snd.play(v.winner === v.me ? 'win' : v.me < 0 || v.winner === null ? 'round' : 'lose'), 260); return; }
    if (e.type === 'out') { snd.play(e.by === v.me ? 'lose' : 'land'); return; }
    if (e.by === v.me && e.cleared) { snd.play('clear'); return; }
    if (e.sent && e.by !== v.me) { snd.play('garbage'); return; }
    snd.play('lock');
  }

  function render(root, v, ctx) {
    const active = root.ownerDocument.activeElement;
    const focused = root.contains(active) ? (active.dataset.fb ? `[data-fb="${active.dataset.fb}"]` : active.dataset.fbAct ? `[data-fb-act="${active.dataset.fbAct}"]` : null) : null;
    // a new piece for me: reset the column and turn
    const count = v.me >= 0 ? v.players[v.me].pieces : -1;
    // the server's board differs from the one my drop was computed on: garbage arrived. If my piece count did not move, the drop was
    // rejected, so the falling or kept block gives way now. An accepted drop (count moved) keeps its fall and the normal removal path.
    const kept = v.me >= 0 && ui.falls[v.me];
    if (kept && kept.mine && !sameBoard(v.boards[v.me], kept.hold)) {
      if (count === kept.piecesAt) { if (kept.timer) clearInterval(kept.timer); delete ui.falls[v.me]; }
      else if (kept.done) delete ui.falls[v.me];
    }
    if (count !== ui.piece) {
      ui.piece = count; ui.x = v.spawnX; ui.rot = 0;
      // a new piece for me means the server has taken the drop: the landed block we kept on screen gives way to the real board
      if (ui.falls[v.me] && ui.falls[v.me].done) delete ui.falls[v.me];
    }
    // a kept landed block is only for a player still in the game: once they are out or the game is over, the real board shows
    if (ui.falls[v.me] && ui.falls[v.me].done && (v.phase === 'gameOver' || (v.me >= 0 && v.players[v.me].out))) delete ui.falls[v.me];
    ui.root = root; ui.ctx = ctx; ui.v = v; react(v);
    ui.prev = v.boards; // how every well looked in this view: the starting point of the next fall
    const ghost = v.me >= 0 && v.current ? ghostOf(v) : new Set();
    const others = v.players.map((_, i) => i).filter((i) => i !== v.me);
    root.innerHTML = `<div class="wz fb" data-game="fallingblocks">
      <div class="wz-top"><div class="wz-round"><b>Falling Blocks</b><span class="label"> · ${v.players.length} players · ${v.W}×${v.H} wells</span></div>
        ${CardTable.toolbarSeed('<button class="btn ghost small" data-fb-act="rules">Rules</button>', 'fb')}</div>
      ${seatsHTML(v)}
      <div class="fb-stage">
        ${v.me >= 0 ? `<div class="fb-mine">${wellHTML(v, v.me, { mine: true, ghost })}</div>` : ''}
        <div class="fb-others">${others.map((i) => wellHTML(v, i)).join('')}</div>
      </div>
      ${v.me >= 0 && v.current ? nextHTML(v) : ''}
      ${v.me >= 0 && v.current ? controlsHTML(v) : ''}
      <div class="wz-status ${v.myTurn ? 'mine' : ''}"><span>${guidance(v)}</span></div>
      ${overlayHTML(v)}</div>`;
    if (focused) root.querySelector(`${focused}:enabled`)?.focus({ preventScroll: true });
    // when play ends, focus moves to the result so a keyboard player is not left on a removed control
    if (v.phase === 'gameOver' && !ui.overShown) { ui.overShown = true; root.querySelector('#fb-over-title')?.focus({ preventScroll: true }); }
    if (v.phase !== 'gameOver') ui.overShown = false;
    root.onclick = onClick;
  }

  /** Redraws one well (not the page) at each step of a fall. */
  function refreshWell(i) {
    const v = ui.v, root = ui.root;
    const el = root && v && root.querySelector(`.fb-well.s${i}`);
    if (!el) return;
    el.outerHTML = wellHTML(v, i, { mine: i === v.me, ghost: new Set() });
  }

  /** A block falling from the top of well f.i to row f.yEnd, one row at a time (about half a second at most). Skipped with reduced motion. */
  function startFall(f) {
    stopFall(f.i, false);
    if (reduced() || !(f.yEnd > 0)) return;
    const fall = { ...f, y: 0, timer: null, piecesAt: ui.piece }; // piecesAt: your piece count when the drop was sent
    ui.falls[f.i] = fall;
    const step = Math.max(16, Math.min(40, Math.round(480 / (f.yEnd + 1))));
    fall.timer = setInterval(() => {
      if (ui.falls[f.i] !== fall) return clearInterval(fall.timer);
      if (fall.y >= fall.yEnd) return stopFall(f.i, true);
      fall.y++;
      refreshWell(f.i);
    }, step);
  }

  /** Ends the fall in well i; with redraw the page shows the real boards, the next block and the buttons again. */
  function stopFall(i, redraw) {
    const had = ui.falls[i];
    if (had && had.timer) clearInterval(had.timer);
    // your own landed block stays where it landed until the server's view (a new piece for you) arrives, so it cannot jump back to the top
    // (only while the server has not answered yet: if its view already arrived during the fall, there is nothing to keep)
    const stillIn = ui.v && ui.v.phase === 'playing' && ui.v.me >= 0 && !ui.v.players[ui.v.me].out;
    // only while the server's board is still the one the drop was computed on: garbage that arrived meanwhile would not show otherwise
    const boardSame = had && ui.v && ui.v.me >= 0 && sameBoard(ui.v.boards[ui.v.me], had.hold);
    if (had && had.mine && stillIn && boardSame && ui.piece === had.piecesAt) {
      had.done = true;
      // the kept block gives way after a while even with no answer (a rejected drop does not advance the count): the real board shows then
      setTimeout(() => {
        if (ui.falls[i] !== had) return;
        delete ui.falls[i];
        // the same check as the immediate redraw: only while this game is still on the page
        if (ui.root && ui.root.isConnected && ui.root.querySelector('[data-game="fallingblocks"]') && ui.v) render(ui.root, ui.v, ui.ctx);
      }, 2500);
    } else delete ui.falls[i];
    // a player who left during the fall may be on another screen now: only redraw while this game is still on the page
    const still = ui.root && ui.root.isConnected && ui.root.querySelector('[data-game="fallingblocks"]');
    if (redraw && had && still && ui.v) {
      render(ui.root, ui.v, ui.ctx);
      // the Drop button was disabled during the fall (and lost focus): give keyboard focus back to the controls,
      // unless the player has moved it somewhere else meanwhile
      const doc = ui.root.ownerDocument, act = doc.activeElement;
      if (had.mine && (!act || act === doc.body)) {
        const b = ui.root.querySelector('[data-fb]:not([disabled])');
        if (b) b.focus({ preventScroll: true });
      }
    }
  }

  /** Moves the piece to column x and turn r if it fits there. */
  function place(x, rot) {
    const v = ui.v;
    if (!v || !v.current) return false;
    if (landingY(v.boards[v.me], v.shapes[v.current][rot], x, v) < 0) return false;
    ui.x = x; ui.rot = rot;
    return true;
  }

  function onClick(e) {
    const el = e.target.closest('[data-fb], [data-fb-act]');
    const ctx = ui.ctx, v = ui.v;
    if (!el || !ctx || el.disabled) return;
    if (el.dataset.fbAct) {
      if (el.dataset.fbAct === 'again') ctx.rematch();
      else if (el.dataset.fbAct === 'leave') ctx.leave();
      else if (el.dataset.fbAct === 'rules') ctx.showRules();
      return;
    }
    if (!v || !v.myTurn || falling(v.me)) return;
    switch (el.dataset.fb) {
      // step to the nearest column the piece fits in that direction, so no valid column is skipped
      case 'left': for (let d = 1; d <= 10; d++) if (place(ui.x - d, ui.rot)) break; break;
      case 'right': for (let d = 1; d <= 10; d++) if (place(ui.x + d, ui.rot)) break; break;
      case 'rotate': {
        const next = (ui.rot + 1) % 4;
        // turning next to a wall or a stack shifts the piece back into the well
        for (const dx of [0, -1, 1, -2, 2]) if (place(ui.x + dx, next)) break;
        break;
      }
      case 'drop':
        // one drop per view: a second activation before the next view is ignored, and the drop names the piece shown
        if (v && ui.dropFor !== v && landingY(v.boards[v.me], v.shapes[v.current][ui.rot], ui.x, v) >= 0) {
          ui.dropFor = v;
          // this drop's lock acknowledgment is owed: it must not replay the fall, even if the local fall has already finished
          ui.ownDrops = (ui.ownDrops || 0) + 1;
          // the fall starts at once, so a slow connection does not make the drop feel stuck; the server's answer then redraws
          startFall({ i: v.me, kind: v.current, rot: ui.rot, x: ui.x, yEnd: landingY(v.boards[v.me], v.shapes[v.current][ui.rot], ui.x, v), hold: v.boards[v.me], mine: true });
          ctx.act({ type: 'drop', piece: v.players[v.me].pieces, x: ui.x, rot: ui.rot });
        }
        break;
    }
    // redraw so the landing preview and the disabled states match the new position
    if (ui.root) render(ui.root, v, ctx);
  }

  window.CardTable.register('fallingblocks', { render });
})();
