/* Memory Match: a grid of face-down cards. Turn over two a turn; a match stays on the table in the colour of the seat that
 * found it. A missed pair is shown face up for a moment, then turned back at once. Styles in memorymatch.css. */
(() => {
  'use strict';
  const { esc } = window.CardTable;
  const ui = { ctx: null, v: null, root: null, seq: null, resultSeen: null, hold: null, holdTimer: null, faces: [], swap: null, wide: false };
  const HOLD_MS = 1200; // how long a missed pair stays face up before it is turned back
  const SWAP_MS = 1100; // how long two cards take to change places
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)');
  const COLOURS = ['Blue', 'Red', 'Green', 'Gold'];

  /* A symbol is '<picture>|<name>' (games/memorymatch/sets.js): the picture is one of the solid pieces in public/pieces. */
  const picture = (s) => { const [file, name] = String(s).split('|'); return name && /^[\w/-]+$/.test(file) ? { file, name } : { file: null, name: String(s) }; };
  const toyName = (s) => picture(s).name;
  const toy = (s) => {
    const { file, name } = picture(s);
    // the look-alike pawns come in six colours: a letter says which, so colour is never the only difference
    return file ? `<img class="mm-toy" src="/pieces/${file}.webp" alt="" width="150" height="150" decoding="async" draggable="false">${/^pawn-/.test(file) ? `<i class="mm-tag" aria-hidden="true">${esc(name[0])}</i>` : ''}` : esc(s);
  };
  const setWord = (v, n) => (v.alike === 3 ? (n === 1 ? 'set' : 'sets') : n === 1 ? 'pair' : 'pairs');
  function guidance(v) {
    if (v.phase === 'gameOver') {
      if (v.endedEarly) return 'Game ended';
      if (v.draw) return 'A draw';
      return v.me < 0 ? `${esc(v.players[v.winner].name)} wins` : v.winner === v.me ? 'You won!' : `${esc(v.players[v.winner].name)} won`;
    }
    if (ui.swap) return 'Watch: two cards change places';
    if (v.me < 0) return `Watching: ${esc(v.players[v.turn].name)} to move`;
    if (!v.myTurn) return `${esc(v.players[v.turn].name)} is thinking…`;
    if (v.pending !== null) {
      const name = esc(toyName(v.board[v.pending].symbol).toLowerCase());
      return v.open && v.open.length === 2 ? `Two alike: ${name}. Find the third card` : `You have ${name}: turn over a second card`;
    }
    if (v.event && v.event.type === 'match' && v.event.by === v.me) return `${v.alike === 3 ? 'Three of a kind' : 'A pair'}: ${esc(toyName(v.event.symbol).toLowerCase())}. Play again`;
    // in the swapping game everybody can count the misses to the next swap
    return `Your move: turn over a card${v.swapIn ? ` · swap ${v.swapIn === 1 ? 'after the next miss' : `in ${v.swapIn} misses`}` : v.solo ? ` · ${v.turns} ${v.turns === 1 ? 'turn' : 'turns'} so far` : ''}`;
  }

  function seatsHTML(v) {
    return `<div class="mm-seats" data-n="${v.players.length}">${v.players.map((p, i) => `<div class="mm-seat s${i} ${i === v.turn && v.phase === 'playing' ? 'turn' : ''} ${v.phase === 'gameOver' && v.winner === i ? 'won' : ''}" data-pid="${esc(p.id)}">
      <span class="mm-swatch" aria-hidden="true"></span><span class="mm-who"><b>${esc(p.name)}${i === v.me ? ' (you)' : ''}</b><small>${v.solo ? `${v.turns} ${v.turns === 1 ? 'turn' : 'turns'}` : COLOURS[i]}</small></span><span class="mm-score"><b class="mm-count">${p.pairs}</b> <small>${setWord(v, p.pairs)}</small></span></div>`).join('')}</div>`;
  }

  /** How many cards lie side by side: the longer side of the board goes along the longer side of the screen. */
  const across = (v) => (ui.wide ? Math.max(v.rows, v.cols) : Math.min(v.rows, v.cols));

  function boardHTML(v) {
    const cols = across(v), rows = v.board.length / cols, was = ui.faces, faces = [];
    const cards = v.board.map((c, k) => {
      const at = `Row ${Math.floor(k / cols) + 1}, column ${(k % cols) + 1}`;
      const held = ui.hold ? ui.hold.cards.indexOf(k) : -1;
      const symbol = c.symbol !== null ? c.symbol : held >= 0 ? ui.hold.symbols[held] : null;
      const face = c.owner !== null ? 'matched' : symbol !== null ? 'up' : 'down';
      faces.push(face);
      // only what has changed since the last picture moves: a card turning over, a card turning back, a set being won
      const move = !was.length || was[k] === face ? '' : face === 'down' ? 'back' : face === 'matched' ? (was[k] === 'down' ? 'turn paired' : 'paired') : 'turn';
      if (face === 'matched') return `<span class="mm-card matched s${c.owner} ${move}" aria-label="${at}, ${esc(toyName(symbol))}, ${v.alike === 3 ? 'set' : 'pair'} of ${esc(v.players[c.owner].name)}">${toy(symbol)}</span>`;
      if (face === 'up') return `<span class="mm-card up ${v.last === k ? 'last' : ''} ${move}" aria-label="${at}, ${esc(toyName(symbol))}, face up${c.symbol === null ? ' for a moment' : ''}">${toy(symbol)}</span>`;
      const swapping = ui.swap && (ui.swap.a === k || ui.swap.b === k);
      return `<button type="button" class="mm-card down ${move} ${swapping ? 'swapping' : ''}" data-card="${k}" aria-label="${at}, face down" ${v.myTurn ? '' : 'disabled'}><span class="mm-back" aria-hidden="true"></span></button>`;
    }).join('');
    ui.faces = faces;
    return `<div class="mm-board" style="--cols:${cols};--rows:${rows}" role="group" aria-label="Memory Match cards">${cards}</div>`;
  }

  function overlayHTML(v) {
    if (v.phase !== 'gameOver') { ui.resultSeen = null; return ''; }
    const key = v.event ? v.event.seq : null;
    const settled = ui.resultSeen === key;
    if (ui.ctx.resultVisible !== false) ui.resultSeen = key;
    // alone there is no opponent to beat: the end is just Game over, and the turns say how it went
    const title = v.endedEarly ? 'Game ended' : v.solo ? 'Game over' : v.draw ? 'A draw' : v.me < 0 ? `${esc(v.players[v.winner].name)} wins` : v.winner === v.me ? 'You won!' : `${esc(v.players[v.winner].name)} wins`;
    const pairsTotal = (v.rows * v.cols) / (v.alike || 2);
    // an early end reports the pairs actually found: a board that is not cleared never says every pair was found
    const score = v.solo && v.endedEarly ? `Found ${v.players[0].pairs} of ${pairsTotal} ${setWord(v, pairsTotal)} in ${v.turns} ${v.turns === 1 ? 'turn' : 'turns'}` : v.solo ? `Every ${v.alike === 3 ? 'set' : 'pair'} found in ${v.turns} ${v.turns === 1 ? 'turn' : 'turns'}` : v.players.map((p) => `${esc(p.name)} ${p.pairs} ${setWord(v, p.pairs)}`).join(' · ');
    return `<div class="overlay${settled ? ' settled' : ''}"><div class="sheet"><h2>${title}</h2>
      <p class="hint" style="text-align:left">${score}</p>
      <div class="row" style="margin-top:12px">${ui.ctx.isHost ? '<button class="btn" data-mm="again">Play again</button>' : '<span class="hint">Waiting for the host to start another game</span>'}<button class="btn ghost" data-mm="leave">Leave table</button></div></div></div>`;
  }

  /** A turn over for each card, a chime for a pair, a low note for a miss. The first look plays nothing. */
  function react(v) {
    const code = ui.ctx && ui.ctx.room ? ui.ctx.room.code : '', e = v.event, snd = window.CardTable.sound;
    if (ui.table !== code) { ui.table = code; ui.seq = null; ui.faces = []; ui.hold = ui.swap = null; } // another table starts from its own state
    if (ui.seq === null) { ui.seq = e ? e.seq : 0; return; }
    if ((e ? e.seq : 0) === ui.seq) return;
    if (!e || e.seq < ui.seq) { ui.seq = e ? e.seq : 0; ui.faces = []; ui.hold = ui.swap = null; return; } // a new game
    ui.seq = e.seq;
    if (e.type === 'miss') {
      // the cards show face up for a moment, then close, whoever's turn it is; taps wait for them to close
      ui.hold = { cards: e.cards || [e.a, e.b], symbols: e.symbols || [e.sa, e.sb] }; ui.swap = null;
      clearTimeout(ui.holdTimer);
      ui.holdTimer = setTimeout(() => { ui.hold = null; ui.swap = e.swap || null; again(); if (ui.swap) playSwap(ui.swap); }, HOLD_MS);
    }
    if (!snd) return;
    if (e.type === 'flip') snd.play('place');
    if (e.type === 'match') snd.play('match');
    if (e.type === 'miss') snd.play('mismatch');
    if (e.type === 'over') setTimeout(() => snd.play(v.draw ? 'round' : v.winner === v.me ? 'win' : 'lose'), 200);
  }
  /** Draws the table again, only while this board is still on screen: after a leave the lobby or another game owns the page. */
  function again() { if (ui.root && ui.root.querySelector('.wz.mm') && ui.v) render(ui.root, ui.v, ui.ctx); }

  /** Two cards change places in front of everybody: each starts where the other lay and travels in a bow to its new place. */
  function playSwap({ a, b }) {
    const [x, y] = [a, b].map((k) => ui.root.querySelector(`.mm-card.down[data-card="${k}"]`));
    if (x && y && !calm.matches) {
      const p = x.getBoundingClientRect(), q = y.getBoundingClientRect(), dx = q.left - p.left, dy = q.top - p.top, far = Math.hypot(dx, dy) || 1, bow = Math.min(60, far / 3);
      const go = (el, sx, sy, side) => el.animate([
        { transform: `translate(${sx}px, ${sy}px)` }, { transform: `translate(${sx}px, ${sy}px) scale(1.12)`, offset: 0.2 },
        { transform: `translate(${sx / 2 + (side * -dy * bow) / far}px, ${sy / 2 + (side * dx * bow) / far}px) scale(1.16)`, offset: 0.55 },
        { transform: 'translate(0, 0) scale(1.12)', offset: 0.88 }, { transform: 'none' }], { duration: SWAP_MS, easing: 'ease-in-out' });
      go(x, dx, dy, 1); go(y, -dx, -dy, -1);
      if (window.CardTable.sound) window.CardTable.sound.play('place');
    }
    const mine = ui.swap;
    ui.holdTimer = setTimeout(() => { if (ui.swap === mine) { ui.swap = null; again(); } }, SWAP_MS + (calm.matches ? 900 : 250));
  }

  function render(root, v, ctx) {
    ui.ctx = ctx; ui.v = v; ui.root = root; react(v);
    ui.wide = window.innerWidth > window.innerHeight * 1.1; // the same line as in memorymatch.css
    // a card turned over replaces the board: keep the keyboard place on the card the person used
    const active = root.ownerDocument.activeElement;
    const cardKey = active && root.contains(active) && active.dataset && active.dataset.card !== undefined ? active.dataset.card : null;
    root.innerHTML = `<div class="wz mm" data-game="memorymatch" data-seats="${v.players.length}" style="--cols:${across(v)};--rows:${v.board.length / across(v)}">
      <div class="wz-top"><div class="wz-round"><b>Memory Match</b><span class="label"><span class="dot-sep"> · </span>${v.left} cards left</span></div>
        ${CardTable.toolbarSeed('<button class="btn ghost small" data-mm="rules">Rules</button>', 'mm')}</div>
      ${seatsHTML(v)}
      ${boardHTML(v)}
      <div class="wz-status ${v.myTurn ? 'mine' : ''}"><span>${guidance(v)}</span></div>
      ${overlayHTML(v)}</div>`;
    root.onclick = onClick;
    if (cardKey !== null) {
      const again = root.querySelector(`[data-card="${cardKey}"]:not([disabled])`) || root.querySelector('[data-mm="rules"]');
      if (again) again.focus({ preventScroll: true });
    }
  }

  function onClick(e) {
    const el = e.target.closest('[data-card],[data-mm]'); const v = ui.v, ctx = ui.ctx;
    if (!el || !v || !ctx || el.disabled) return;
    if (el.dataset.card !== undefined) { if (v.myTurn && !ui.hold && !ui.swap) ctx.act({ type: 'flip', index: Number(el.dataset.card) }); return; }
    switch (el.dataset.mm) {
      case 'rules': ctx.showRules(); break;
      case 'again': ctx.rematch(); break;
      case 'leave': ctx.leave(); break;
    }
  }

  window.addEventListener('resize', () => { if (ui.v && ui.wide !== window.innerWidth > window.innerHeight * 1.1) again(); });
  window.CardTable.register('memorymatch', { render });
})();
