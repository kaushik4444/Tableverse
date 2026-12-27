/* Memory Match: a grid of face-down cards. Turn over two a turn; a match stays on the table in the colour of the seat that
 * found it. A missed pair is shown face up for a moment, then turned back at once. Styles in memorymatch.css. */
(() => {
  'use strict';
  const { esc } = window.CardTable;
  const ui = { ctx: null, v: null, root: null, seq: null, resultSeen: null, hold: null, holdTimer: null };
  const HOLD_MS = 1200; // how long a missed pair stays face up before it is turned back
  const COLOURS = ['Blue', 'Red', 'Green', 'Gold'];
  const nameOf = window.CardTable.playerName;

  /* The server deals 32 plain symbols; each is shown as a toy from the box (public/pieces/toys/). An unknown symbol is shown as it is. */
  const TOYS = { '🍎': ['chef', 'Chef hat'], '🍐': ['top', 'Top hat'], '🍊': ['wizard', 'Wizard hat'], '🍋': ['crown', 'Crown'], '🍉': ['mushroom', 'Mushroom cap'], '🍇': ['propeller', 'Propeller cap'], '🍓': ['pirate', 'Pirate hat'], '🍒': ['viking', 'Viking helmet'], '🍑': ['party', 'Party hat'], '🥝': ['headphones', 'Headphones'], '🌽': ['house', 'House'], '🥕': ['knight', 'Chess knight'], '🍄': ['ship', 'Ship'], '🌵': ['snake', 'Snake and ladder'], '🌻': ['chips', 'Poker chips'], '🍀': ['pins', 'Bowling pins'], '🌙': ['bingo', 'Bingo balls'], '⭐': ['trophy', 'Trophy'], '🐸': ['coin', 'Coin'], '🦋': ['cat', 'Cat'], '🐢': ['rocket', 'Rocket'], '🐙': ['die', 'Red die'], '🦊': ['ears', 'Bunny ears'], '🐝': ['leaf', 'Leaf cap'], '🌸': ['star', 'Star'], '🍍': ['royal', 'Royal pawn'], '🥥': ['nightdie', 'Black die'], '🍆': ['pawn', 'Green pawn'], '🥦': ['cap', 'Blue cap'], '🍅': ['antenna', 'Robot antenna'], '🐞': ['hardhat', 'Hard hat'], '🐠': ['token', 'Turn token'] };
  const toyName = (s) => (TOYS[s] ? TOYS[s][1] : s);
  const toy = (s) => (TOYS[s] ? `<img class="mm-toy" src="/pieces/toys/${TOYS[s][0]}.webp" alt="" width="150" height="150" decoding="async">` : esc(s));
  function guidance(v) {
    if (v.phase === 'gameOver') {
      if (v.endedEarly) return 'Game ended';
      if (v.draw) return 'A draw';
      return v.me < 0 ? `${esc(v.players[v.winner].name)} wins` : v.winner === v.me ? 'You won!' : `${esc(v.players[v.winner].name)} won`;
    }
    if (v.me < 0) return `Watching: ${esc(v.players[v.turn].name)} to move`;
    if (!v.myTurn) return `${esc(v.players[v.turn].name)} is thinking…`;
    if (v.pending !== null) return `You turned over: ${esc(toyName(v.board[v.pending].symbol).toLowerCase())}. Now turn over a second card`;
    if (v.event && v.event.type === 'match' && v.event.by === v.me) return `A pair: ${esc(toyName(v.event.symbol).toLowerCase())}. Play again`;
    if (v.solo) return `Your move: turn over a card · ${v.turns} ${v.turns === 1 ? 'turn' : 'turns'} so far`;
    return 'Your move: turn over a card';
  }

  function seatsHTML(v) {
    return `<div class="mm-seats">${v.players.map((p, i) => `<div class="mm-seat s${i} ${i === v.turn && v.phase === 'playing' ? 'turn' : ''} ${v.phase === 'gameOver' && v.winner === i ? 'won' : ''}" data-pid="${esc(p.id)}">
      <span class="mm-swatch" aria-hidden="true"></span><span class="mm-who"><b>${esc(p.name)}${i === v.me ? ' (you)' : ''}</b><small>${COLOURS[i]} · <span class="mm-count">${p.pairs}</span> ${p.pairs === 1 ? 'pair' : 'pairs'}</small></span></div>`).join('')}</div>`;
  }

  function boardHTML(v) {
    const cards = v.board.map((c, k) => {
      const r = Math.floor(k / v.cols) + 1, col = (k % v.cols) + 1;
      if (c.owner !== null) return `<span class="mm-card matched s${c.owner}" aria-label="Row ${r}, column ${col}, ${esc(toyName(c.symbol))}, pair of ${esc(v.players[c.owner].name)}">${toy(c.symbol)}</span>`;
      if (c.symbol !== null) {
        const cls = ['mm-card', 'up', v.last === k ? 'last' : ''].filter(Boolean).join(' ');
        const label = `Row ${r}, column ${col}, ${esc(toyName(c.symbol))}, face up`;
        if (v.myTurn && v.pending !== k) return `<button type="button" class="${cls}" data-card="${k}" aria-label="${label}">${toy(c.symbol)}</button>`;
        return `<span class="${cls}" aria-label="${label}">${toy(c.symbol)}</span>`;
      }
      if (ui.hold && (k === ui.hold.a || k === ui.hold.b)) {
        const sym = k === ui.hold.a ? ui.hold.sa : ui.hold.sb;
        return `<span class="mm-card up" aria-label="Row ${r}, column ${col}, ${esc(toyName(sym))}, face up for a moment">${toy(sym)}</span>`;
      }
      const can = v.myTurn && v.pending !== k;
      return `<button type="button" class="mm-card down" data-card="${k}" aria-label="Row ${r}, column ${col}, face down" ${can ? '' : 'disabled'}><span class="mm-back" aria-hidden="true"></span></button>`;
    }).join('');
    return `<div class="mm-board" style="--cols:${v.cols}" role="group" aria-label="Memory Match cards">${cards}</div>`;
  }

  function overlayHTML(v) {
    if (v.phase !== 'gameOver') { ui.resultSeen = null; return ''; }
    const key = v.event ? v.event.seq : null;
    const settled = ui.resultSeen === key;
    if (ui.ctx.resultVisible !== false) ui.resultSeen = key;
    // alone there is no opponent to beat: the end is just Game over, and the turns say how it went
    const title = v.endedEarly ? 'Game ended' : v.solo ? 'Game over' : v.draw ? 'A draw' : v.me < 0 ? `${esc(v.players[v.winner].name)} wins` : v.winner === v.me ? 'You won!' : `${esc(v.players[v.winner].name)} wins`;
    const pairsTotal = (v.rows * v.cols) / 2;
    // an early end reports the pairs actually found: a board that is not cleared never says every pair was found
    const score = v.solo && v.endedEarly ? `Found ${v.players[0].pairs} of ${pairsTotal} ${pairsTotal === 1 ? 'pair' : 'pairs'} in ${v.turns} ${v.turns === 1 ? 'turn' : 'turns'}` : v.solo ? `Every pair found in ${v.turns} ${v.turns === 1 ? 'turn' : 'turns'}` : v.players.map((p) => `${esc(p.name)} ${p.pairs} ${p.pairs === 1 ? 'pair' : 'pairs'}`).join(' · ');
    return `<div class="overlay${settled ? ' settled' : ''}"><div class="sheet"><h2>${title}</h2>
      <p class="hint" style="text-align:left">${score}</p>
      <div class="row" style="margin-top:12px">${ui.ctx.isHost ? '<button class="btn" data-mm="again">Play again</button>' : '<span class="hint">Waiting for the host to start another game</span>'}<button class="btn ghost" data-mm="leave">Leave table</button></div></div></div>`;
  }

  /** A turn over for each card, a chime for a pair, a low note for a miss. The first look plays nothing. */
  function react(v) {
    const e = v.event, snd = window.CardTable.sound;
    if (ui.seq === null) { ui.seq = e ? e.seq : 0; return; }
    if (!e || e.seq === ui.seq) return;
    ui.seq = e.seq;
    if (!snd) return;
    if (e.type === 'flip') { snd.play('place'); return; }
    if (e.type === 'match') { snd.play('match'); return; }
    if (e.type === 'miss') {
      snd.play('mismatch');
      // the two cards show face up for a moment, then close, whoever's turn it is; taps wait for them to close
      ui.hold = { a: e.a, b: e.b, sa: e.sa, sb: e.sb };
      clearTimeout(ui.holdTimer);
      ui.holdTimer = setTimeout(() => {
        ui.hold = null;
        // only while this board is still on screen: after a leave the lobby or another game owns the page
        if (ui.root && ui.root.querySelector('.wz.mm') && ui.v) render(ui.root, ui.v, ui.ctx);
      }, HOLD_MS);
      return;
    }
    if (e.type === 'over') setTimeout(() => snd.play(v.draw ? 'round' : v.winner === v.me ? 'win' : 'lose'), 200);
  }

  function render(root, v, ctx) {
    ui.ctx = ctx; ui.v = v; ui.root = root; react(v);
    // a card turned over replaces the board: keep the keyboard place on the card the person used
    const active = root.ownerDocument.activeElement;
    const cardKey = active && root.contains(active) && active.dataset && active.dataset.card !== undefined ? active.dataset.card : null;
    root.innerHTML = `<div class="wz mm" data-game="memorymatch">
      <div class="wz-top"><div class="wz-round"><b>Memory Match</b><span class="label"> · ${v.rows} × ${v.cols} · ${v.left} cards left</span></div>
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
    if (el.dataset.card !== undefined) { if (v.myTurn && !ui.hold) ctx.act({ type: 'flip', index: Number(el.dataset.card) }); return; }
    switch (el.dataset.mm) {
      case 'rules': ctx.showRules(); break;
      case 'again': ctx.rematch(); break;
      case 'leave': ctx.leave(); break;
    }
  }

  window.CardTable.register('memorymatch', { render });
})();
