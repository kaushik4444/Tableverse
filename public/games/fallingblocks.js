/* Falling Blocks: everybody builds at once. Your well is large: the block in hand falls a row at a speed that rises with your cleared rows (the server moves it),
 * you move it, turn it and drop it as it falls, and a landing preview shows where it would land. The other wells are small and
 * read-only. Styles in fallingblocks.css. */
(() => {
  'use strict';
  const { esc } = window.CardTable;
  const ui = { root: null, ctx: null, v: null, seq: null, overShown: false, gated: false }; // gated: the table waits for everybody to press Ready
  const COLOURS = ['Blue', 'Red', 'Green', 'Gold'];

  /** Whether the block fits with its top-left at (x, y) in a board (same rules as the server). */
  function fits(board, cells, x, y, v) {
    return cells.every(([r, c]) => {
      const rr = y + r, cc = x + c;
      return cc >= 0 && cc < v.W && rr >= 0 && rr < v.H && !board[rr * v.W + cc];
    });
  }

  /** The row a block would land on from row y0 in column x (the drop the server makes), or -1 when it does not fit at y0. */
  function landingFrom(board, cells, x, y0, v) {
    if (!fits(board, cells, x, y0, v)) return -1;
    let y = y0;
    while (fits(board, cells, x, y + 1, v)) y++;
    return y;
  }

  /** Your block in hand, as the server has it: { kind, x, rot, y }, or null when you have none (watching, out, or game over). */
  const mine = (v) => (v.me >= 0 ? v.players[v.me].piece : null);

  /** The cells of the landing preview for your block (empty when it cannot be dropped from where it is). */
  function ghostOf(v) {
    const p = mine(v);
    if (!p || ui.gated) return new Set();
    const cells = v.shapes[p.kind][p.rot];
    const y = landingFrom(v.boards[v.me], cells, p.x, p.y, v);
    if (y < 0) return new Set();
    return new Set(cells.map(([r, c]) => (y + r) * v.W + p.x + c));
  }

  function guidance(v) {
    if (v.phase === 'gameOver') {
      if (v.draw) return 'A draw';
      if (v.winner === null) return 'The game is over';
      return v.me < 0 ? `${esc(v.players[v.winner].name)} wins` : v.winner === v.me ? 'You won!' : `${esc(v.players[v.winner].name)} won`;
    }
    if (v.me < 0) return 'Watching the game';
    if (v.players[v.me].out) return 'You are out. Watch the others finish';
    if (ui.gated) return 'Press Ready to start. Nothing moves until everybody is ready';
    return 'Move, turn and drop: nobody waits for anybody';
  }

  function seatsHTML(v) {
    return `<div class="fb-seats">${v.players.map((p, i) => `<div class="fb-seat s${i} ${v.phase === 'gameOver' && v.winner === i ? 'won' : ''} ${p.out ? 'out' : ''}">
      <span class="fb-swatch" aria-hidden="true"></span><span class="fb-who"><b>${esc(p.name)}${i === v.me ? ' (you)' : ''}</b>
      <small>${COLOURS[i]} · <span class="fb-lines">${p.lines}</span> ${p.lines === 1 ? 'row' : 'rows'}${p.out ? ' · out' : ''}</small></span></div>`).join('')}</div>`;
  }

  /** The cells of the block falling in well i, as the server has them: {cell: kind}. */
  function liveOf(v, i) {
    const p = v.players[i].piece;
    if (!p || ui.gated) return new Map(); // nothing is shown moving until everybody has pressed Ready
    return new Map(v.shapes[p.kind][p.rot].map(([r, c]) => [(p.y + r) * v.W + p.x + c, p.kind]));
  }

  /** One well. Filled cells take their block's colour, garbage is grey, a falling block is marked live, and the landing preview is outlined. */
  function wellHTML(v, i, { mine: isMine = false, ghost = new Set(), watch = false } = {}) {
    const cells = [];
    const board = v.boards[i];
    const live = liveOf(v, i);
    for (let k = 0; k < board.length; k++) {
      const val = live.get(k) || board[k];
      const cls = val === 'G' ? 'g' : val ? `k-${val}` : '';
      const preview = ghost.has(k) && !live.has(k) ? ' ghost' : '';
      cells.push(`<span class="fb-cell ${cls}${preview}${live.has(k) ? ' live' : ''}"></span>`);
    }
    const top = board.findIndex(Boolean);
    const stack = top < 0 ? 0 : v.H - Math.floor(top / v.W); // rows the stack reaches from the bottom
    const label = isMine ? 'Your well' : `${esc(v.players[i].name)}'s well`;
    return `<div class="fb-well ${isMine ? 'mine' : watch ? 'watch' : 'mini'} s${i}" style="--w:${v.W};--h:${v.H}" role="img" aria-label="${label}, stack ${stack} of ${v.H} rows high, ${v.players[i].lines} rows cleared${v.players[i].out ? ', out' : ''}">${cells.join('')}</div>`;
  }

  function controlsHTML(v) {
    const playing = Boolean(mine(v)) && v.myTurn && v.phase === 'playing' && !ui.gated;
    const dis = (ok) => (ok ? '' : 'disabled');
    return `<div class="fb-controls" role="group" aria-label="Move the block">
      <button type="button" class="btn ghost" data-fb="left" aria-label="Move left" ${dis(playing)}>◀</button>
      <button type="button" class="btn ghost" data-fb="rotate" aria-label="Turn" ${dis(playing)}>⟳ Turn</button>
      <button type="button" class="btn ghost" data-fb="right" aria-label="Move right" ${dis(playing)}>▶</button>
      <button type="button" class="btn" data-fb="drop" aria-label="Drop the block" ${dis(playing)}>Drop</button></div>`;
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
    const title = v.endedEarly ? 'Game ended' : v.draw ? 'A draw' : v.winner === null || v.players.length === 1 ? 'Game over' : v.me < 0 ? `${esc(v.players[v.winner].name)} wins` : v.winner === v.me ? 'You won! 🎉' : `${esc(v.players[v.winner].name)} wins`;
    const score = v.players.map((p) => `${esc(p.name)} ${p.lines} ${p.lines === 1 ? 'row' : 'rows'}`).join(' · ');
    return `<div class="overlay" role="dialog" aria-labelledby="fb-over-title"><div class="sheet"><h2 id="fb-over-title" tabindex="-1">${title}</h2>
      <p class="hint" style="text-align:left">${score}</p>
      <div class="row" style="margin-top:12px">${ui.ctx.isHost ? '<button class="btn" data-fb-act="again">Play again</button>' : '<span class="hint">Waiting for the host to start another game</span>'}<button class="btn ghost" data-fb-act="leave">Leave table</button></div></div></div>`;
  }

  /** A click for a locked block, a chime for rows you cleared, a rumble for garbage sent to you, and the result when the game ends. */
  function react(v) {
    // playback belongs to one table: another table (or a fresh join) starts from its own state, not this one's events
    const tableKey = ui.ctx && ui.ctx.room ? ui.ctx.room.code : '';
    if (ui.table !== tableKey) { ui.table = tableKey; ui.seq = null; }
    const e = v.event, snd = window.CardTable.sound;
    if (ui.seq === null) { ui.seq = e ? e.seq : 0; return; }
    if (!e || e.seq === ui.seq) return;
    ui.seq = e.seq;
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
    ui.root = root; ui.ctx = ctx; ui.v = v; ui.gated = Boolean(ctx && ctx.gate); react(v);
    const ghost = v.me >= 0 && mine(v) ? ghostOf(v) : new Set();
    const others = v.players.map((_, i) => i).filter((i) => i !== v.me);
    // Watching: every well is drawn at a readable size, and the page marks itself so the shared "You are watching" pill is hidden.
    const watching = v.me < 0;
    root.innerHTML = `<div class="wz fb${watching ? ' watching' : ''}" data-game="fallingblocks">
      <div class="wz-top"><div class="wz-round"><b>Falling Blocks</b><span class="label"> · ${v.players.length} players · ${v.W}×${v.H} wells</span></div>
        ${CardTable.toolbarSeed('<button class="btn ghost small" data-fb-act="rules">Rules</button>', 'fb')}</div>
      ${seatsHTML(v)}
      <div class="fb-stage">
        ${v.me >= 0 ? `<div class="fb-mine">${wellHTML(v, v.me, { mine: true, ghost })}</div>` : ''}
        <div class="fb-others">${others.map((i) => wellHTML(v, i, { watch: watching })).join('')}</div>
      </div>
      ${v.me >= 0 && v.current ? nextHTML(v) : ''}
      ${v.me >= 0 && v.current ? controlsHTML(v) : ''}
      ${watching ? '<p class="fb-watching" role="status">👁 You are watching this table</p>' : ''}
      <div class="wz-status ${v.myTurn ? 'mine' : ''}"><span>${guidance(v)}</span></div>
      ${overlayHTML(v)}</div>`;
    if (focused) root.querySelector(`${focused}:enabled`)?.focus({ preventScroll: true });
    // when play ends, focus moves to the result so a keyboard player is not left on a removed control
    if (v.phase === 'gameOver' && !ui.overShown) { ui.overShown = true; root.querySelector('#fb-over-title')?.focus({ preventScroll: true }); }
    if (v.phase !== 'gameOver') ui.overShown = false;
    root.onclick = onClick;
  }

  /** Each move goes to the server, which decides it: the block's place is the server's, so nothing is drawn ahead of it. */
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
    if (ui.gated) return;
    const p = v && mine(v);
    if (!p || !v.myTurn || v.phase !== 'playing') return;
    // the move names the block on screen, so a move that arrives after the block has locked is refused, never applied to the next one
    const piece = v.players[v.me].pieces;
    switch (el.dataset.fb) {
      case 'left':
      case 'right':
      case 'rotate':
        ctx.act({ type: el.dataset.fb, piece });
        break;
      case 'drop':
        ctx.act({ type: 'drop-current', piece });
        break;
    }
  }

  window.CardTable.register('fallingblocks', { render });
})();
