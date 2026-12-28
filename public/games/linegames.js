/* Tic-Tac-Toe and Four in a Row (Four or Five, by option): one renderer for the line games (see games/linegames).
 * Tic-Tac-Toe taps a square, Four/Five in a Row taps a column. Styles in linegames.css. */
(() => {
  'use strict';
  const { esc, pt } = window.CardTable;
  // One set of timings drives the animation (they reach the CSS as variables on .lg) and the sound schedule.
  const T = { dropBase: 280, dropStep: 70, land: 420, draw: 380, win: 260 };
  const ENTER_MARGIN_MS = 60;
  // enter: the cell that has just been played ({ cell, seq, at }). It animates once; a redraw while it runs continues the
  // animation from where it is (see enterStyle) and a redraw after it has finished shows the mark at rest.
  const ui = { ctx: null, v: null, seq: null, enter: null, aim: null, touch: null, tapped: 0 };
  const dropMs = (v, cell) => T.dropBase + (Math.floor(cell / v.cols) + 1) * T.dropStep;
  const MARKS = {
    tictactoe: [{ cls: 'x', name: 'X' }, { cls: 'o', name: 'O' }],
    fourinarow: [{ cls: 'red', name: 'Red' }, { cls: 'yellow', name: 'Yellow' }],
  };
  // X and O are drawn as strokes that fill their square exactly, so a mark never changes the size of a square.
  const GLYPH = {
    x: '<svg class="lg-glyph" viewBox="0 0 100 100" focusable="false"><path d="M24 24 76 76M76 24 24 76" pathLength="100"/></svg>',
    o: '<svg class="lg-glyph" viewBox="0 0 100 100" focusable="false"><circle cx="50" cy="50" r="28" pathLength="100"/></svg>',
  };
  const marks = (v) => MARKS[v.game];
  const nameOf = window.CardTable.playerName;

  function guidance(v) {
    if (v.phase === 'gameOver') {
      if (v.draw) return 'A draw';
      return v.me < 0 ? `${esc(v.players[v.winner].name)} wins` : v.winner === v.me ? 'You won!' : `${esc(v.players[v.winner].name)} won`;
    }
    if (v.phase === 'between') return `${v.gameWinner === null ? 'A draw' : v.gameWinner === v.me ? 'You won this game' : `${esc(v.players[v.gameWinner].name)} won this game`}. Game ${v.match.no + 1} of ${v.match.games} is next`;
    if (v.me < 0) return `Watching: ${esc(v.players[v.turn].name)} to move`;
    if (!v.myTurn) return `${esc(v.players[v.turn].name)} is thinking…`;
    if (v.nine) return v.active === null ? 'Your move: play in any open board' : 'Your move: play in the yellow board';
    if (v.pop && v.pops.length) return 'Your move: drop a disc, or take one of yours out';
    return v.gravity ? 'Your move: pick a column' : 'Your move';
  }

  function pieceHTML(v, i, style) {
    const m = marks(v)[i];
    return `<span class="lg-piece ${m.cls}"${style ? ` style="${style}"` : ''} aria-hidden="true">${GLYPH[m.cls] || ''}</span>`;
  }
  /** Extra classes for the cell that was just played, and for a winning cell (its position in the line sets the delay). */
  function cellClass(v, k, owner) {
    const lit = v.line.indexOf(k);
    return ['lg-cell', owner === null ? 'free' : 'full', lit >= 0 ? 'win' : '', v.last === k ? 'last' : '', ui.enter && ui.enter.cell === k ? 'enter' : ''].filter(Boolean).join(' ');
  }
  const winStyle = (v, k) => { const i = v.line.indexOf(k); return i >= 0 ? `--i:${i}` : ''; };
  /** Style for the piece of the cell being entered: how far it falls, and how long it has already been running. */
  function enterStyle(v, k) {
    if (!ui.enter || ui.enter.cell !== k) return '';
    return `--drop:${Math.floor(k / v.cols) + 1};--el:${Math.max(0, Date.now() - ui.enter.at)}ms`;
  }

  function seatsHTML(v) {
    const m = v.match;
    return `<div class="lg-seats">${v.players.map((p, i) => `<div class="lg-seat ${i === v.turn && v.phase === 'playing' ? 'turn' : ''} ${v.phase === 'gameOver' && v.winner === i || v.phase === 'between' && v.gameWinner === i ? 'won' : ''}">
      <span class="lg-mark">${pieceHTML(v, i)}</span><span class="lg-who"><b>${esc(p.name)}${i === v.me ? ' (you)' : ''}</b><small>${marks(v)[i].name}</small></span>${m ? `<span class="lg-wins"><b>${m.wins[i]}</b> <small>${m.wins[i] === 1 ? 'win' : 'wins'}</small></span>` : ''}</div>`).join('')}</div>`;
  }

  /** The winning line, drawn over the board from its first cell to its last. The board is measured in cells, so any size fits. */
  function strikeHTML(v, cells, cols, rows) {
    if (!cells || !cells.length) return '';
    const at = (k) => [(k % cols) + 0.5, Math.floor(k / cols) + 0.5], [x1, y1] = at(cells[0]), [x2, y2] = at(cells[cells.length - 1]);
    const d = `M${x1} ${y1}L${x2} ${y2}`;
    // it is drawn once, after the last mark has landed; a later redraw shows it at rest
    const fresh = ui.strike && ui.strike.seq === (v.event && v.event.seq) ? ` style="--wait:${ui.strike.at - Date.now()}ms"` : '';
    return `<svg class="lg-strike${fresh ? ' fresh' : ''}"${fresh} viewBox="0 0 ${cols} ${rows}" preserveAspectRatio="none" aria-hidden="true"><path class="under" d="${d}" pathLength="100"/><path d="${d}" pathLength="100"/></svg>`;
  }

  function cellsHTML(v) {
    const legal = new Set(v.legal);
    const out = [];
    for (let k = 0; k < v.board.length; k++) {
      const r = Math.floor(k / v.cols), c = k % v.cols;
      const owner = v.board[k];
      const piece = owner !== null ? pieceHTML(v, owner, [winStyle(v, k), enterStyle(v, k)].filter(Boolean).join(';')) : '';
      const cls = cellClass(v, k, owner);
      const label = `Row ${r + 1}, column ${c + 1}, ${owner === null ? 'empty' : marks(v)[owner].name}`;
      if (v.gravity) out.push(`<div class="${cls}" data-col="${c}" role="presentation">${piece}</div>`);
      else out.push(`<button type="button" class="${cls}" data-cell="${k}" aria-label="${label}" ${owner === null && legal.has(k) ? '' : 'disabled'}>${piece}</button>`);
    }
    return out.join('');
  }

  function boardHTML(v) {
    const size = `--cols:${v.cols};--rows:${v.rows}`;
    if (v.gravity) {
      const cols = Array.from({ length: v.cols }, (_, c) => {
        const open = v.legal.some((k) => k % v.cols === c);
        const popped = ui.enter && ui.enter.pop === c;
        const cells = Array.from({ length: v.rows }, (_, r) => {
          const k = r * v.cols + c, owner = v.board[k];
          const cls = cellClass(v, k, owner);
          const style = [winStyle(v, k), enterStyle(v, k), popped ? `--el:${Math.max(0, Date.now() - ui.enter.at)}ms` : ''].filter(Boolean).join(';');
          return `<div class="${cls}">${owner !== null ? pieceHTML(v, owner, style) : ''}</div>`;
        }).join('');
        return `<button type="button" class="lg-col${popped ? ' popped' : ''}" data-col="${c}" aria-label="Drop in column ${c + 1}" ${open ? '' : 'disabled'}>${cells}</button>`;
      }).join('');
      const pops = v.pop ? `<div class="lg-pops" role="group" aria-label="Take out one of your discs">${Array.from({ length: v.cols }, (_, c) => `<button type="button" class="lg-pop" data-pop="${c}" aria-label="Take your disc out of column ${c + 1}" title="Take your disc out" ${v.pops.includes(c) ? '' : 'disabled'}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v13M6 11.5l6 6 6-6"/></svg></button>`).join('')}</div>` : '';
      return `<div class="lg-frame${v.pop ? ' pop' : ''}" style="${size}"><div class="lg-ready" aria-hidden="true"></div><div class="lg-board lg-gravity" style="${size}" role="group" aria-label="${esc(v.name)} board">${cols}${strikeHTML(v, v.line, v.cols, v.rows)}</div>${pops}</div>`;
    }
    if (v.nine) {
      const legal = new Set(v.legal), three = [0, 1, 2];
      const boxes = v.boxes.map((won, b) => {
        const r0 = Math.floor(b / 3) * 3, c0 = (b % 3) * 3;
        const cells = three.flatMap((r) => three.map((c) => (r0 + r) * 9 + c0 + c)).map((k) => {
          const owner = v.board[k], piece = owner === null ? '' : pieceHTML(v, owner, enterStyle(v, k));
          return `<button type="button" class="${cellClass(v, k, owner)}" data-cell="${k}" aria-label="Board ${b + 1}, row ${Math.floor(k / 9) - r0 + 1}, column ${(k % 9) - c0 + 1}, ${owner === null ? 'empty' : marks(v)[owner].name}" ${legal.has(k) ? '' : 'disabled'}>${piece}</button>`;
        }).join('');
        const live = v.phase === 'playing' && won === null && (v.active === null || v.active === b);
        const fresh = ui.enter && v.event && v.event.box === b ? ' fresh' : '';
        const over = won === null ? '' : won === 2 ? '<span class="lg-over none">Full</span>' : `<span class="lg-over${fresh}" role="img" aria-label="Board ${b + 1} won by ${marks(v)[won].name}">${pieceHTML(v, won)}</span>`;
        return `<div class="lg-box ${live ? 'live' : ''} ${won === null ? '' : 'done'} ${v.boxLine.includes(b) ? 'win' : ''}">${cells}${over}</div>`;
      }).join('');
      return `<div class="lg-board lg-nine ${v.myTurn ? 'mine' : ''}" style="${size}" role="group" aria-label="${esc(v.name)}">${boxes}${strikeHTML(v, v.boxLine, 3, 3)}</div>`;
    }
    return `<div class="lg-board lg-${v.game}" style="${size}" role="group" aria-label="${esc(v.name)} board">${cellsHTML(v)}${strikeHTML(v, v.line, v.cols, v.rows)}</div>`;
  }

  const matchText = (v) => `The match: ${v.players.map((p, i) => `${esc(p.name)} ${v.match.wins[i]}`).join(' · ')}${v.match.draws ? ` · ${v.match.draws} drawn` : ''}`;

  function overlayHTML(v) {
    if (v.phase !== 'gameOver') { ui.resultSeen = null; return ''; } // a new game shows its own result once
    // the result animates once, when it first appears; a redraw of the same result (a total or a rematch vote) shows it at rest
    const key = v.event ? v.event.seq : null;
    const settled = ui.resultSeen === key;
    // Only a result that is on screen counts as seen: the end stages hide it until it can animate.
    if (ui.ctx.resultVisible !== false) ui.resultSeen = key;
    const title = v.draw ? 'A draw' : v.me < 0 ? `${esc(v.players[v.winner].name)} wins` : v.winner === v.me ? 'You won!' : `${esc(v.players[v.winner].name)} wins`;
    return `<div class="overlay${settled ? ' settled' : ''}"><div class="sheet"><h2>${title}</h2>
      <p class="hint" style="text-align:left">${v.match ? matchText(v) : v.draw ? (v.nine ? 'Every board is decided, and nobody has three in a line.' : v.pop && v.board.includes(null) ? 'Nobody could get ahead.' : 'The board is full with no line.') : v.nine ? `${nameOf(v, v.winner) === 'You' ? 'You' : esc(v.players[v.winner].name)} won three boards in a line.` : `${nameOf(v, v.winner) === 'You' ? 'You' : esc(v.players[v.winner].name)} made ${v.win} in a row.`}</p>
      <div class="row" style="margin-top:12px">${ui.ctx.isHost ? '<button class="btn" data-lg="again">Play again</button>' : '<span class="hint">Waiting for the host to start another game</span>'}<button class="btn ghost" data-lg="leave">Leave table</button></div></div></div>`;
  }

  function react(v) {
    const code = ui.ctx && ui.ctx.room ? ui.ctx.room.code : '', e = v.event, snd = window.CardTable.sound;
    if (ui.code !== code) { ui.code = code; ui.seq = null; ui.enter = ui.strike = null; } // another table starts from its own state
    if (ui.seq === null) { ui.seq = e ? e.seq : 0; return; }
    if (!e || e.seq === ui.seq) return;
    ui.seq = e.seq;
    // the new mark animates once: a redraw of the same position does not start it again (the sound is by seq as well)
    const popped = Number.isInteger(e.col) && (e.type === 'pop' || e.pop);
    const entering = Number.isInteger(e.cell) ? { cell: e.cell, seq: e.seq, at: Date.now() } : popped ? { cell: null, pop: e.col, seq: e.seq, at: Date.now() } : null;
    ui.enter = entering;
    // the entrance lasts as long as this move's animation (a disc: the fall and the landing, so a deep column takes longer)
    const land = entering && v.gravity && !popped ? dropMs(v, e.cell) : T.draw;
    const entranceMs = v.gravity ? land + T.land : T.draw;
    setTimeout(() => { if (ui.enter === entering) ui.enter = null; }, entranceMs + ENTER_MARGIN_MS);
    ui.strike = { seq: e.seq, at: Date.now() + entranceMs };
    if (!snd || e.type === 'next') return;
    // sounds follow the animation: a tap for a square; for a column the fall now and the landing when the disc arrives
    if (v.gravity) { snd.play('fall'); setTimeout(() => snd.play('land'), land); } else snd.play('place');
    if (e.box !== undefined) setTimeout(() => snd.play('match'), land);
    // the result sound comes after the mark has landed
    const over = e.type === 'win' ? (v.winner === v.me ? 'win' : 'lose') : e.type === 'draw' || e.type === 'game' ? 'round' : null;
    if (over) setTimeout(() => snd.play(over), land + (v.gravity ? T.land : T.win));
  }

  function render(root, v, ctx) {
    ui.ctx = ctx; ui.v = v; react(v);
    const active = root.ownerDocument.activeElement, key = active && root.contains(active) ? ['col', 'cell', 'pop'].find((k) => active.dataset[k] !== undefined) : null;
    const focus = key ? `[data-${key}="${active.dataset[key]}"]` : null;
    root.innerHTML = `<div class="wz lg${v.gravity ? ' drops' : ''}" data-game="${esc(v.game)}" style="--cols:${v.cols};--rows:${v.rows};--extra:${v.pop ? 1 : 0};--drop-base:${T.dropBase}ms;--drop-step:${T.dropStep}ms;--land:${T.land}ms;--draw:${T.draw}ms">
      <div class="wz-top"><div class="wz-round"><b>${esc(v.name)}</b><span class="label"><span class="dot-sep"> · </span>${v.match ? `Game ${v.match.no} of ${v.match.games}` : v.nine ? 'Three boards in a line' : `${v.win} in a row${v.pop ? ', with pop out' : ''}`}</span></div>
        ${CardTable.toolbarSeed('<button class="btn ghost small" data-lg="rules">Rules</button>', 'lg')}</div>
      ${seatsHTML(v)}
      ${boardHTML(v)}
      <div class="wz-status ${v.myTurn ? 'mine' : ''}"><span>${guidance(v)}</span></div>
      ${overlayHTML(v)}</div>`;
    root.onclick = onClick; root.onpointerdown = onDown; root.onpointermove = onMove; root.onpointerup = onUp;
    root.onpointercancel = () => { ui.touch = null; aimAt(null); };
    root.onpointerleave = () => { ui.touch = null; aimAt(null); };
    root.onfocusin = (e) => { const c = e.target.closest('.lg-col'); if (c && c.matches(':focus-visible')) aimAt(Number(c.dataset.col)); };
    root.onfocusout = () => { if (!ui.touch) aimAt(null); };
    if (focus) { const again = root.querySelector(`${focus}:not(:disabled)`); if (again) again.focus({ preventScroll: true }); }
    const col = ui.aim; ui.aim = null;
    if (v.gravity && v.myTurn && col !== null) aimAt(col); // the disc stays over the column the player points at
  }

  // ------------------------------------------------------------ choosing a column: my next disc waits above it, and a ring marks where it lands
  function aimAt(col) {
    const v = ui.v, frame = document.querySelector('.lg .lg-frame');
    if (!frame || !v) return;
    const cell = v.myTurn && col !== null ? v.legal.find((k) => k % v.cols === col) : undefined;
    ui.aim = cell === undefined ? null : col;
    const ready = frame.querySelector('.lg-ready');
    for (const el of frame.querySelectorAll('.lg-cell.land')) el.classList.remove('land');
    for (const el of frame.querySelectorAll('.lg-col')) el.classList.toggle('aim', Number(el.dataset.col) === ui.aim);
    if (ui.aim === null) { ready.innerHTML = ''; return; }
    if (!ready.firstChild) ready.innerHTML = pieceHTML(v, v.me);
    ready.style.setProperty('--at', ui.aim);
    frame.querySelectorAll('.lg-col')[ui.aim].children[Math.floor(cell / v.cols)].classList.add('land');
  }
  function columnAt(x) {
    const cols = [...document.querySelectorAll('.lg .lg-col')];
    let best = null, near = Infinity;
    for (const el of cols) { const b = el.getBoundingClientRect(), d = Math.abs(x - (b.left + b.right) / 2); if (d < near) { near = d; best = Number(el.dataset.col); } }
    return best;
  }
  // A finger: the disc shows at once, sliding moves it to another column, and letting go over the board drops it.
  function onDown(e) {
    if (!ui.v || !ui.v.gravity || !ui.v.myTurn || e.pointerType === 'mouse' || !e.isPrimary || !e.target.closest('.lg-board, .lg-ready')) return;
    if (e.target.hasPointerCapture && e.target.hasPointerCapture(e.pointerId)) e.target.releasePointerCapture(e.pointerId);
    ui.touch = { id: e.pointerId };
    aimAt(columnAt(e.clientX));
  }
  function onMove(e) {
    if (!ui.v || !ui.v.gravity || !ui.v.myTurn) return;
    if (e.pointerType === 'mouse') { const over = e.target.closest('.lg-board, .lg-ready'); if (over || ui.aim !== null) aimAt(over ? columnAt(e.clientX) : null); return; }
    if (ui.touch && ui.touch.id === e.pointerId) aimAt(onBoard(e) ? columnAt(e.clientX) : null);
  }
  const onBoard = (e) => { const frame = document.querySelector('.lg .lg-frame'), b = frame && frame.getBoundingClientRect(); return !!b && e.clientX > b.left - 30 && e.clientX < b.right + 30 && e.clientY > b.top - 40 && e.clientY < b.bottom + 30; };
  function onUp(e) {
    if (!ui.touch || ui.touch.id !== e.pointerId) return;
    const col = ui.aim;
    ui.touch = null; ui.tapped = e.timeStamp; // the click that follows is this same tap
    aimAt(null);
    if (col !== null && ui.v.myTurn) ui.ctx.act({ type: 'drop', col });
  }

  function onClick(e) {
    const v = ui.v, ctx = ui.ctx;
    let el = e.target.closest('[data-lg],[data-cell],[data-col],[data-pop]');
    if (!v || !ctx) return;
    if ((!el || el.disabled) && v.nine && v.myTurn) el = nearestCell(e); // the squares are small on a phone: the nearest one that is allowed is meant
    if (!el || el.disabled) return;
    if (el.dataset.pop !== undefined) { if (v.myTurn) ctx.act({ type: 'pop', col: Number(el.dataset.pop) }); return; }
    if (el.dataset.col !== undefined && el.classList.contains('lg-col')) {
      if (v.myTurn && !(e.detail && ui.tapped && e.timeStamp - ui.tapped < 700)) ctx.act({ type: 'drop', col: Number(el.dataset.col) });
      return;
    }
    if (el.dataset.cell !== undefined) {
      if (!v.myTurn) return;
      const k = Number(el.dataset.cell);
      ctx.act({ type: 'place', cell: k });
      return;
    }
    switch (el.dataset.lg) {
      case 'rules': ctx.showRules(); break;
      case 'again': ctx.rematch(); break;
      case 'leave': ctx.leave(); break;
    }
  }

  function nearestCell(e) {
    if (!e.target.closest('.lg-nine')) return null;
    let best = null, near = 26;
    for (const el of document.querySelectorAll('.lg-nine .lg-cell:not(:disabled)')) { const b = el.getBoundingClientRect(), d = Math.hypot(Math.max(b.left - e.clientX, 0, e.clientX - b.right), Math.max(b.top - e.clientY, 0, e.clientY - b.bottom)); if (d < near) { near = d; best = el; } }
    return best;
  }

  for (const id of ['tictactoe', 'fourinarow']) window.CardTable.register(id, { render });
})();
