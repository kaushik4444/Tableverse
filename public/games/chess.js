/* Chess (games/chess): the board, tap or drag to move, promotion, the clocks, the move list with a look back, draw offers and the end of the
 * game. Styles in chess.css. The board turns to show your side at the bottom. */
(() => {
  'use strict';
  const { esc } = window.CardTable;
  // every man is a render (public/pieces), named by its colour and letter
  const art = (p, cls) => `<img class="${cls} ${isWhite(p) ? 'w' : 'b'}" src="/pieces/chess-${isWhite(p) ? 'w' : 'b'}${p.toLowerCase()}.webp" alt="" draggable="false">`;
  const PROMO_NAMES = { Q: 'Queen', R: 'Rook', B: 'Bishop', N: 'Knight' };
  const PIECE_NAMES = { K: 'King', Q: 'Queen', R: 'Rook', B: 'Bishop', N: 'Knight', P: 'Pawn' };
  const WORTH = { P: 1, N: 3, B: 3, R: 5, Q: 9, K: 0 };
  const START = 'RNBQKBNRPPPPPPPP' + '.'.repeat(32) + 'pppppppprnbqkbnr';
  const DRAG_PX = 6; // a finger that moves less than this is a tap
  const LOW_MS = 20000; // from here on a clock is shown as running out
  // ply: the earlier position on show (null: the game as it stands); sent: my move, shown before the server's answer
  const ui = { ctx: null, v: null, seq: null, sel: null, promo: null, resignArmed: false, lastKey: null, focusAfter: null, ply: null, sent: null, drag: null, shot: null, clockAt: 0 };
  const isWhite = (p) => p === p.toUpperCase();
  const sideOf = (p) => (isWhite(p) ? 'w' : 'b');
  const myColour = (v) => (v.me < 0 ? 'w' : v.colours[v.me]);
  const squareName = (i) => 'abcdefgh'[i % 8] + (Math.floor(i / 8) + 1);
  const canPlay = (v) => v.myTurn && ui.ply === null && !ui.sent;

  /** Plays one move on a copy of the board: a king that goes two files brings its rook, a pawn that goes across to an empty square takes in passing. */
  function played(board, [from, to, promo]) {
    const b = board.slice(), p = b[from], kind = p && p.toUpperCase();
    if (kind === 'P' && from % 8 !== to % 8 && !b[to]) b[from - (from % 8) + (to % 8)] = null;
    if (kind === 'K' && Math.abs(from - to) === 2) { const right = to > from; b[right ? to - 1 : to + 1] = b[right ? to + 1 : to - 2]; b[right ? to + 1 : to - 2] = null; }
    b[to] = promo ? (isWhite(p) ? promo : promo.toLowerCase()) : p; b[from] = null;
    return b;
  }
  /** Every position of the game so far, or null when the moves do not lead to the board on the table. */
  let past = { key: '', boards: null };
  function positions(v) {
    const moves = v.moves || [], key = `${moves.join(';')}|${v.board.join()}`;
    if (past.key === key) return past.boards;
    const boards = [v.start || [...START].map((c) => (c === '.' ? null : c))];
    for (const m of moves) boards.push(played(boards[boards.length - 1], m));
    past = { key, boards: moves.length === v.log.length && boards[boards.length - 1].join() === v.board.join() ? boards : null };
    return past.boards;
  }
  /** What the board shows: the game, my move on its way, or an earlier position. */
  function shown(v) {
    if (ui.ply !== null) {
      const board = positions(v)[ui.ply], m = v.moves[ui.ply - 1], turn = (ui.ply % 2 === 1) === (v.log.length % 2 === 1) ? v.turnColour : v.turnColour === 'w' ? 'b' : 'w';
      return { board, last: m ? { from: m[0], to: m[1] } : null, check: m && /[+#]$/.test(v.log[ui.ply - 1]) ? board.indexOf(turn === 'w' ? 'K' : 'k') : null };
    }
    if (ui.sent) return { board: played(v.board, [ui.sent.from, ui.sent.to, ui.sent.promo]), last: ui.sent, check: null };
    return { board: v.board, last: v.last, check: v.check };
  }

  function guidance(v) {
    if (ui.ply !== null) return ui.ply ? `Looking back: ${Math.ceil(ui.ply / 2)}. ${ui.ply % 2 ? '' : '… '}${esc(v.log[ui.ply - 1])}${v.myTurn ? ' · it is your move' : ''}` : `Looking back: the start${v.myTurn ? ' · it is your move' : ''}`;
    if (v.phase === 'gameOver') return esc(endText(v));
    const who = v.colours[v.turn] === 'w' ? 'White' : 'Black';
    if (v.me >= 0 && v.offer === 1 - v.me) return `${esc(v.players[v.offer].name)} offers a draw`;
    if (v.me < 0) return `Watching: ${esc(v.players[v.turn].name)} (${who}) to move`;
    if (!v.myTurn || ui.sent) return `${esc(v.players[ui.sent ? 1 - v.me : v.turn].name)} (${ui.sent ? (myColour(v) === 'w' ? 'Black' : 'White') : who}) is thinking…`;
    if (v.check !== null) return `Your move: your king is in check`;
    if (v.event && v.event.type === 'decline' && v.event.by !== v.me) return `Your move: your draw offer was turned down`;
    return `Your move (${myColour(v) === 'w' ? 'White' : 'Black'})`;
  }

  /** The end of the game as plain text: callers escape it when they put it into the page. */
  function endText(v) {
    const reason = v.reason;
    if (v.draw) return reason === 'stalemate' ? 'A draw by stalemate' : reason === 'agreement' ? 'A draw by agreement' : /^time/.test(reason) ? 'A draw: time ran out, but the other side cannot checkmate' : `A draw: ${reason}`;
    const winnerName = v.winner === v.me ? 'You' : v.players[v.winner].name;
    if (reason === 'resignation') {
      if (v.winner === v.me) return 'You won: the other player resigned';
      // a spectator is not the one who resigned: name the losing seat
      if (v.me < 0) return `${winnerName} won: ${v.players[1 - v.winner].name} resigned`;
      return `${winnerName} won: you resigned`;
    }
    if (reason === 'time') return v.winner === v.me ? 'You won on time' : v.me < 0 ? `${winnerName} won on time` : `${winnerName} won: your time ran out`;
    return v.winner === v.me ? `You won by checkmate` : `${winnerName} won by checkmate`;
  }

  // ------------------------------------------------------------ the clocks
  /** The time a seat has left now: the server's number, less what has passed here since it came. */
  function leftOf(v, seat) {
    const runs = v.clock.running && v.phase === 'playing' && v.turn === seat;
    return Math.max(0, v.clock.left[seat] - (runs ? performance.now() - ui.clockAt : 0));
  }
  function clockText(ms) {
    if (ms < LOW_MS && ms > 0) return `0:${String(Math.floor(ms / 1000)).padStart(2, '0')}.${Math.floor((ms % 1000) / 100)}`;
    const s = Math.ceil(ms / 1000);
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  }
  const clockHTML = (v, seat) => { const ms = leftOf(v, seat); return `<span class="ch-clock ${ms < LOW_MS ? 'low' : ''} ${v.clock.running && v.turn === seat && v.phase === 'playing' ? 'on' : ''}" role="timer" aria-label="Time left" data-seat="${seat}">${clockText(ms)}</span>`; };
  setInterval(() => {
    const v = ui.v;
    if (!v || !v.clock || !v.clock.running) return;
    for (const el of document.querySelectorAll('.ch .ch-clock.on')) { const ms = leftOf(v, Number(el.dataset.seat)), text = clockText(ms); if (el.textContent !== text) { el.textContent = text; el.classList.toggle('low', ms < LOW_MS); } }
  }, 100);

  /** One player's card: colour, name, the pieces taken and by how much they are ahead, and the clock. */
  function cardHTML(v, seat, board, place) {
    const colour = v.colours[seat], p = v.players[seat];
    const turn = v.phase === 'playing' && v.turn === seat, won = v.phase === 'gameOver' && v.winner === seat;
    const sum = (c) => board.reduce((n, x) => n + (x && sideOf(x) === c ? WORTH[x.toUpperCase()] : 0), 0);
    const ahead = sum(colour) - sum(colour === 'w' ? 'b' : 'w');
    const took = v.taken[colour].slice().sort((a, b) => WORTH[a.toUpperCase()] - WORTH[b.toUpperCase()]);
    const said = took.length ? `Took ${took.length} ${took.length === 1 ? 'piece' : 'pieces'}${ahead > 0 ? `, ${ahead} ahead` : ''}` : '';
    return `<div class="ch-card ${place} ${turn ? 'turn' : ''} ${won ? 'won' : ''}">
      <span class="ch-colour ${colour}" aria-hidden="true"></span>
      <span class="ch-who"><b>${esc(p.name)}${seat === v.me ? ' (you)' : ''}</b><small><span class="ch-side">${colour === 'w' ? 'White' : 'Black'}</span><span class="ch-took" role="img" aria-label="${said}">${took.map((letter, i) => art(letter, `ch-taken${i && took[i - 1] !== letter ? ' gap' : ''}`)).join('')}</span>${ahead > 0 ? `<span class="ch-ahead">+${ahead}</span>` : ''}</small></span>
      ${v.clock ? clockHTML(v, seat) : ''}</div>`;
  }

  /** The 64 squares, from the top of the board down, with the board turned so that the player's side is at the bottom. */
  function boardHTML(v, now) {
    const flip = v.me >= 0 && myColour(v) === 'b', live = canPlay(v);
    const targets = live && ui.sel !== null ? targetsOf(v, ui.sel) : new Set();
    const movable = new Set(live ? v.legal.map(([from]) => from) : []);
    const cells = [];
    for (let t = 0; t < 8; t++) {
      const rank = flip ? t : 7 - t;
      for (let c = 0; c < 8; c++) {
        const file = flip ? 7 - c : c;
        const i = rank * 8 + file;
        const p = now.board[i];
        const dark = (rank + file) % 2 === 0;
        const mine = p && v.me >= 0 && sideOf(p) === myColour(v);
        const cls = ['ch-sq', dark ? 'dark' : 'light'];
        if (now.last && (now.last.from === i || now.last.to === i)) cls.push('last');
        if (now.check === i) cls.push('check');
        if (live && ui.sel === i) cls.push('sel');
        if (movable.has(i)) cls.push('own');
        // while the promotion picker is open every square takes a tap, so a tap elsewhere can cancel it (onSquare checks the move)
        const canTap = live && (mine || targets.has(i) || !!ui.promo);
        if (targets.has(i)) cls.push(p ? 'capture' : 'dot');
        const state = `${targets.has(i) ? (p ? ', can be taken' : ', possible move') : ''}${now.check === i ? ', in check' : ''}`;
        const label = `${squareName(i)}${p ? `, ${PIECE_NAMES[p.toUpperCase()]} (${isWhite(p) ? 'white' : 'black'})` : ''}${state}`;
        const edge = `${c === 0 ? `<i class="ch-co r" aria-hidden="true">${rank + 1}</i>` : ''}${t === 7 ? `<i class="ch-co f" aria-hidden="true">${'abcdefgh'[file]}</i>` : ''}`;
        cells.push(`<button type="button" data-no-tap class="${cls.join(' ')}" data-sq="${i}" aria-label="${esc(label)}" ${canTap ? '' : 'disabled'}>${edge}${p ? art(p, 'ch-piece') : ''}</button>`);
      }
    }
    return `<div class="ch-table"><div class="ch-board ${flip ? 'flip' : ''}" role="group" aria-label="Chess board"${ui.still ? ' data-still="1"' : ''}>${cells.join('')}</div>${promoHTML(v)}</div>`;
  }
  const targetsOf = (v, from) => new Set(v.legal.filter((m) => m[0] === from).map((m) => m[1]));

  function promoHTML(v) {
    if (!ui.promo) return '';
    const mine = (k) => (myColour(v) === 'w' ? k : k.toLowerCase());
    const choices = ['Q', 'R', 'B', 'N'].map((k) => `<button type="button" class="btn ghost ch-promo-btn" data-ch-promo="${k}" aria-label="Promote to ${PROMO_NAMES[k]}">${art(mine(k), 'ch-pimg')}<span>${PROMO_NAMES[k]}</span></button>`).join('');
    return `<div class="ch-promo" role="group" aria-label="Choose a piece for the pawn"><div class="ch-promo-top"><b>Promote to</b><button type="button" class="btn ghost small" data-ch="cancel-promo">Cancel</button></div><div class="ch-promo-row">${choices}</div></div>`;
  }

  /** The move list in pairs: White's move, then Black's, numbered as in standard notation. Every move is a key that shows the board after it. */
  function logHTML(v) {
    if (!v.log.length) return '<p class="ch-log-empty">No moves yet</p>';
    const at = ui.ply === null ? v.log.length : ui.ply, look = !!positions(v), rows = [];
    const move = (k, cls) => (k < v.log.length ? `<button type="button" class="${cls}${k + 1 === at ? ' at' : ''}" data-ply="${k + 1}" ${k + 1 === at ? 'aria-current="true"' : ''} ${look ? '' : 'disabled'}>${esc(v.log[k])}</button>` : `<span class="${cls}"></span>`);
    for (let k = 0; k < v.log.length; k += 2) rows.push(`<li><span class="ch-n">${k / 2 + 1}.</span>${move(k, 'ch-w')}${move(k + 1, 'ch-b')}</li>`);
    return `<ol class="ch-log" aria-label="Moves">${rows.join('')}</ol>`;
  }
  const ARROW = { first: 'M19 5 11 12l8 7M7 5v14', prev: 'M15 5 8 12l7 7', next: 'M9 5l7 7-7 7', last: 'M5 5l8 7-8 7M17 5v14' };
  function navHTML(v) {
    const n = v.log.length, at = ui.ply === null ? n : ui.ply, look = !!positions(v);
    const key = (id, label, on) => `<button type="button" class="btn ghost ch-step ${id}" data-ch="${id}" aria-label="${label}" title="${label}" ${look && on ? '' : 'disabled'}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${ARROW[id]}"/></svg></button>`;
    return `<div class="ch-nav" role="group" aria-label="Look back through the game">${key('first', 'To the start', at > 0)}${key('prev', 'One move back', at > 0)}${key('next', 'One move on', at < n)}${key('last', 'Back to the game', at < n)}</div>`;
  }

  /** Draw and resign, or the answer to an offer: always two keys in the same place. */
  function actsHTML(v) {
    if (v.phase !== 'playing' || v.me < 0) return '';
    if (v.offer === 1 - v.me) return '<div class="ch-acts"><button type="button" class="btn" data-ch="accept">Accept draw</button><button type="button" class="btn ghost" data-ch="decline">Decline</button></div>';
    const open = v.offer === v.me;
    return `<div class="ch-acts"><button type="button" class="btn ghost" data-ch="offer" ${v.canOffer ? '' : 'disabled'}>${open ? 'Draw offered' : 'Offer draw'}</button><button type="button" class="btn ghost" data-ch="resign">${ui.resignArmed ? 'Tap again to resign' : 'Resign'}</button></div>`;
  }

  function overlayHTML(v) {
    if (v.phase !== 'gameOver') return '';
    const title = v.draw ? 'A draw' : v.winner === v.me ? 'You won!' : `${esc(v.players[v.winner].name)} won`;
    return `<div class="overlay"><div class="sheet"><h2>${title}</h2>
      <p class="hint" style="text-align:left">${esc(endText(v))}.</p>
      <div class="row" style="margin-top:12px">${ui.ctx.isHost ? '<button class="btn" data-ch="again">Play again</button>' : '<span class="hint">Waiting for the host to start another game</span>'}<button class="btn ghost" data-ch="leave">Leave table</button></div>
    </div></div>`;
  }

  function react(v) {
    // playback belongs to one table: another table (or a fresh join) starts from its own state, not this one's events
    const tableKey = ui.ctx && ui.ctx.room ? ui.ctx.room.code : '';
    if (ui.table !== tableKey) { ui.table = tableKey; ui.seq = null; }
    const e = v.event, snd = window.CardTable.sound;
    if (ui.seq === null) { ui.seq = e ? e.seq : 0; return; }
    if (!e || e.seq === ui.seq) return;
    ui.seq = e.seq;
    if (!snd) return;
    if (e.type === 'offer' || e.type === 'decline') snd.play('turn');
    if (e.type === 'move') snd.play(e.check ? 'check' : e.capture ? 'pocket' : 'place'); // a capture is a thud, a check a short double tap
    if (v.phase === 'gameOver') {
      const sound = v.draw ? 'round' : v.winner === v.me ? 'win' : v.me < 0 ? 'round' : 'lose';
      setTimeout(() => snd.play(sound), 320);
    }
  }

  function render(root, v, ctx) {
    ui.ctx = ctx;
    const code = ctx.room ? ctx.room.code : '';
    if (ui.v !== v) { ui.clockAt = performance.now(); ui.sent = null; } // a new state from the server
    if (ui.code !== code || v.log.length < (ui.plies || 0)) ui.ply = null; // another table, or a new game at this one
    ui.code = code; ui.plies = v.log.length;
    // a move (or a new position) clears the selection and any open promotion choice
    const key = `${code}|${v.phase}|${v.log.length}|${v.turn}`;
    if (key !== ui.lastKey) { ui.lastKey = key; ui.sel = null; ui.promo = null; ui.resignArmed = false; endDrag(); }
    ui.v = v;
    if (ui.ply !== null && (v.phase === 'gameOver' && ui.over !== key || !positions(v) || ui.ply >= v.log.length)) ui.ply = null; // the end of the game is shown
    if (v.phase === 'gameOver') ui.over = key;
    react(v);
    // keep keyboard focus on the control the player was using: the re-render replaces every button
    const focused = document.activeElement;
    const inRoot = !!focused && root.contains(focused);
    const focusSel = inRoot ? ['sq', 'ch', 'chPromo', 'ply'].filter((k) => focused.dataset[k] !== undefined).map((k) => `[data-${k === 'chPromo' ? 'ch-promo' : k}="${focused.dataset[k]}"]`)[0] || null : null;
    const now = shown(v), me = v.me < 0 ? v.colours.indexOf('w') : v.me;
    root.innerHTML = `<div class="wz ch${v.me < 0 ? ' watching' : ''}" data-game="chess"${v.clock ? ' data-clock="1"' : ''}>
      <div class="wz-top"><div class="wz-round"><b>${esc(v.name)}</b><span class="label"> · move ${Math.floor(v.log.length / 2) + 1}</span></div>
        ${CardTable.toolbarSeed('<button class="btn ghost small" data-ch="rules">Rules</button>', 'ch')}</div>
      ${cardHTML(v, 1 - me, now.board, 'far')}
      ${boardHTML(v, now)}
      ${cardHTML(v, me, now.board, 'near')}
      <div class="wz-status ${v.myTurn && !ui.sent ? 'mine' : ''}"><span>${guidance(v)}</span></div>
      <div class="ch-moves">${logHTML(v)}${navHTML(v)}</div>
      ${actsHTML(v)}
      ${overlayHTML(v)}</div>`;
    ui.still = false;
    root.onclick = onClick; root.onpointerdown = onDown; root.onkeydown = onKey;
    const at = root.querySelector('.ch-log .at');
    if (at) { const list = at.closest('.ch-log'), a = at.getBoundingClientRect(), b = list.getBoundingClientRect(); list.scrollLeft += a.right - b.right + 8; list.scrollTop += a.bottom - b.bottom + 4; if (ui.ply !== null) { if (a.left < b.left) list.scrollLeft += a.left - b.left; } }
    if (ui.drag && ui.drag.on) markDrag();
    // focus goes back to the control the player used (a square or Resign), or to the pawn when the picker closes
    const restore = ui.focusAfter !== null ? `[data-sq="${ui.focusAfter}"]` : focusSel;
    ui.focusAfter = null;
    if (restore) {
      let again = root.querySelector(restore);
      if (again && again.disabled && again.classList.contains('ch-step')) again = root.querySelector('.ch-step:not(:disabled)'); // the end of the list was reached
      if (again && !again.disabled) again.focus({ preventScroll: true });
    }
  }

  function show(ply) {
    const v = ui.v;
    if (!v || !positions(v)) return;
    ui.ply = ply >= v.log.length ? null : Math.max(0, ply);
    ui.sel = null; ui.promo = null;
    ui.ctx.rerender();
  }
  function onKey(e) {
    if (!/^Arrow(Left|Right)$/.test(e.key) || !e.target.closest('.ch-moves')) return;
    e.preventDefault();
    const at = ui.ply === null ? ui.v.log.length : ui.ply;
    show(at + (e.key === 'ArrowLeft' ? -1 : 1));
  }

  function onClick(e) {
    const el = e.target.closest('[data-sq],[data-ch],[data-ch-promo],[data-ply]'); const v = ui.v, ctx = ui.ctx;
    if (!el || !v || !ctx) return;
    if (el.dataset.chPromo) {
      if (ui.promo) { const { from, to } = ui.promo; ui.focusAfter = from; send(from, to, el.dataset.chPromo); }
      return;
    }
    if (el.dataset.ply !== undefined) return show(Number(el.dataset.ply));
    if (el.dataset.sq !== undefined) return onSquare(v, ctx, Number(el.dataset.sq));
    const at = ui.ply === null ? v.log.length : ui.ply;
    switch (el.dataset.ch) {
      case 'rules': ctx.showRules(); break;
      case 'again': ctx.rematch(); break;
      case 'leave': ctx.leave(); break;
      case 'first': show(0); break;
      case 'prev': show(at - 1); break;
      case 'next': show(at + 1); break;
      case 'last': show(v.log.length); break;
      case 'offer': ctx.act({ type: 'offerDraw' }); break;
      case 'accept': ctx.act({ type: 'acceptDraw' }); break;
      case 'decline': ctx.act({ type: 'declineDraw' }); break;
      case 'cancel-promo': ui.focusAfter = ui.promo ? ui.promo.from : null; ui.promo = null; ctx.rerender(); break;
      case 'resign':
        if (!ui.resignArmed) { ui.resignArmed = true; ctx.rerender(); break; }
        ui.resignArmed = false; ctx.act({ type: 'resign' }); break;
    }
  }

  /** Sends a move and shows it at once; the server's next state takes its place (after a refusal that is the old position again). */
  function send(from, to, promo) {
    ui.sel = null; ui.promo = null;
    const sent = { from, to, promo: promo || null };
    ui.sent = sent;
    ui.ctx.act({ type: 'move', ...sent });
    ui.ctx.rerender();
    setTimeout(() => { if (ui.sent === sent) { ui.sent = null; if (document.querySelector('.wz.ch')) ui.ctx.rerender(); } }, 5000);
  }
  /** A legal move is sent, or the picker opens first for a pawn on the last rank. Returns false when the piece cannot go there. */
  function tryMove(v, ctx, from, to) {
    const options = v.legal.filter((m) => m[0] === from && m[1] === to);
    if (!options.length) return false;
    if (options[0][2]) { // a pawn reaching the last rank: the player chooses the piece
      ui.sel = from; ui.promo = { from, to };
      ctx.rerender();
      // move focus into the picker so keyboard players can choose a piece
      const first = document.querySelector('[data-ch-promo]');
      if (first) first.focus({ preventScroll: true });
    } else send(from, to, null);
    return true;
  }

  function onSquare(v, ctx, i) {
    // a tap on the board leaves any open promotion choice (the picker must not submit an older move)
    ui.promo = null;
    if (!canPlay(v)) return;
    const p = v.board[i];
    // a tap on one of your own pieces selects it (or changes the selection)
    if (p && sideOf(p) === myColour(v)) { ui.sel = ui.sel === i ? null : i; ctx.rerender(); return; }
    if (ui.sel === null) return;
    if (!tryMove(v, ctx, ui.sel, i)) { ui.sel = null; ctx.rerender(); }
  }

  // ------------------------------------------------------------ dragging a piece: it follows the finger and is put down on the square under it
  function onDown(e) {
    const sq = e.target.closest('.ch-sq.own'), v = ui.v;
    if (!sq || !v || !canPlay(v) || ui.promo || (e.pointerType === 'mouse' && e.button !== 0) || !e.isPrimary) return;
    ui.drag = { from: Number(sq.dataset.sq), id: e.pointerId, x: e.clientX, y: e.clientY, touch: e.pointerType !== 'mouse', on: false, man: null, over: null };
    window.addEventListener('pointermove', onMove); window.addEventListener('pointerup', onUp); window.addEventListener('pointercancel', endDrag);
  }
  function onMove(e) {
    const d = ui.drag;
    if (!d || e.pointerId !== d.id) return;
    if (!d.on) {
      if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < DRAG_PX) return;
      const img = document.querySelector(`.ch-board [data-sq="${d.from}"] .ch-piece`);
      if (!img) return endDrag();
      const box = img.getBoundingClientRect(), grow = d.touch ? 1.45 : 1.1;
      d.on = true; ui.sel = null;
      d.man = img.cloneNode(); d.man.className = 'ch-held';
      Object.assign(d.man.style, { width: `${box.width * grow}px`, height: `${box.height * grow}px` });
      d.w = box.width * grow; d.h = box.height * grow;
      document.body.append(d.man);
      markDrag();
    }
    d.man.style.transform = `translate(${e.clientX - d.w / 2}px, ${e.clientY - d.h * (d.touch ? 0.95 : 0.6)}px)`; // above a finger, under a mouse
    const over = squareAt(e.clientX, e.clientY);
    if (over !== d.over) { d.over = over; markDrag(); }
  }
  function squareAt(x, y) {
    const board = document.querySelector('.ch-board');
    if (!board) return null;
    const b = board.getBoundingClientRect(), c = Math.floor(((x - b.left) / b.width) * 8), r = Math.floor(((y - b.top) / b.height) * 8);
    return c < 0 || r < 0 || c > 7 || r > 7 ? null : Number(board.children[r * 8 + c].dataset.sq);
  }
  function markDrag() {
    const d = ui.drag, v = ui.v, targets = targetsOf(v, d.from);
    for (const sq of document.querySelectorAll('.ch-board .ch-sq')) {
      const i = Number(sq.dataset.sq), can = targets.has(i);
      sq.classList.toggle('lifted', i === d.from); sq.classList.toggle('sel', i === d.from);
      sq.classList.toggle('capture', can && !!v.board[i]); sq.classList.toggle('dot', can && !v.board[i]);
      sq.classList.toggle('drop', can && i === d.over);
    }
  }
  function onUp(e) {
    const d = ui.drag;
    if (!d || e.pointerId !== d.id) return;
    const to = squareAt(e.clientX, e.clientY);
    endDrag();
    if (!d.on) return; // a tap: the click that follows does the rest
    ui.still = true; // the piece is where it was put down: it must not slide there again (public/motion.js)
    if (!canPlay(ui.v) || to === null || to === d.from || !tryMove(ui.v, ui.ctx, d.from, to)) ui.ctx.rerender();
  }
  function endDrag() {
    if (ui.drag && ui.drag.man) ui.drag.man.remove();
    ui.drag = null;
    window.removeEventListener('pointermove', onMove); window.removeEventListener('pointerup', onUp); window.removeEventListener('pointercancel', endDrag);
  }

  window.CardTable.register('chess', { render });
})();
