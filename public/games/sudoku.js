/* Sudoku table renderer. Everybody has the same puzzle on their own 9x9 grid, or fills one grid together. Tap a square and then a number (or
 * type it). The chosen square lights up its row, column and box and every square with the same number; the pad says how many of each number
 * are still to go in. Notes are small numbers only you see; a hint shows a square, its number and why.
 * A wrong number shows red at once and costs a life (three hearts); the third takes you out of the race. Undo takes back your
 * last move, three times in a game. Above the grid, one line per player with a bar, a count of right squares and their hearts,
 * so everyone can follow the race without seeing any numbers but their own. Shares the Go Fish frame (top bar, status line,
 * panel, feed, sounds, results overlay); styles in sudoku.css. */
(() => {
  'use strict';
  const gi = (name, cls) => (window.TvIcons && window.TvIcons.g ? window.TvIcons.g(name, cls) : ''); // a small piece or shape (public/icons.js), decoration only
  const { esc, pt } = window.CardTable;
  const ui = { ctx: null, latest: null, root: null, sel: -1, refocus: false, notesOn: false, pend: new Map(), clock: { s: 0, at: 0 }, tick: 0, feeds: new Map(), prev: null, solo: null, soloState: 'idle' };
  const DIFFICULTY = { easy: 'Easy', medium: 'Medium', hard: 'Hard' };

  const nameOf = window.CardTable.playerName;
  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
  const hearts = (left, max) => '♥'.repeat(left) + '♡'.repeat(Math.max(0, max - left));

  const feedKey = () => (ui.ctx && ui.ctx.room ? ui.ctx.room.code : null);
  /** The first grid filled in joins the shared feed and is held in the middle of the screen. The first look at a table only records where it is. */
  function feedSync(v) {
    const key = feedKey();
    if (!key || !window.GameFeed) return;
    const e = v.event;
    const st = ui.feeds.get(key);
    const seq = e ? e.seq : 0;
    if (!st) { ui.feeds.set(key, { seq, epoch: 0 }); return; }
    if (!e || e.seq <= st.seq) { if (seq < st.seq) { st.epoch += 1; st.seq = seq; } return; }
    st.seq = e.seq;
    if (e.lost) return; // nobody filled the grid: the result sheet says so, and nothing is announced
    const text = `${v.by ? 'The grid is full' : `${nameOf(v, e.winner)} filled the grid`} in ${plural(e.seconds, 'second')}!`;
    window.GameFeed.add(key, [{ id: `su-${key}-${st.epoch}-${e.seq}`, tone: 'win', html: text }]);
    window.GameFeed.spotlight({ card: `<span class="su-spot-ico">${gi('sudoku')}</span>`, caption: text, tone: 'win', ms: 1800 });
  }

  const canPlay = (v) => v.phase === 'playing' && v.me >= 0 && !v.out;
  const locked = () => Boolean(ui.ctx && ui.ctx.gate);
  /** What a hint says: the number, and why it goes there. */
  function hintText(h) {
    if (h.why === 'only-number') return `Only ${h.v} fits in the marked square. Its row, column and box have all the others`;
    if (h.why === 'only-place') return `${h.v} goes in the marked square. It fits nowhere else in this ${h.unit}`;
    const l = h.left;
    return `Of ${l.slice(0, -1).join(', ')} and ${l[l.length - 1]}, only ${h.v} works out in the marked square`;
  }
  const clockText = (n) => `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`;
  const secondsNow = () => ui.clock.s + Math.floor((performance.now() - ui.clock.at) / 1000);

  // Your own taps are shown before the server answers: a number as waiting, notes as written. Any answer about the square replaces them.
  const PEND_MS = 4000;
  function pend(k, what) { ui.pend.set(k, { ...what, was: ui.latest.board[k], at: performance.now() }); setTimeout(() => { if (ui.pend.size) draw(); }, PEND_MS + 50); draw(); }
  function settlePend(v) {
    for (const [k, p] of ui.pend) {
      const old = performance.now() - p.at > PEND_MS;
      if (old || v.phase !== 'playing' || !v.board || (p.v ? v.board[k] !== p.was : v.board[k] || v.notes[k] === p.notes)) ui.pend.delete(k);
    }
  }
  const notesAt = (v, k) => { const p = ui.pend.get(k); return p && p.notes !== undefined ? p.notes : v.notes ? v.notes[k] : 0; };
  const inUnit = (a, b) => Math.floor(a / 9) === Math.floor(b / 9) || a % 9 === b % 9 || (Math.floor(a / 27) === Math.floor(b / 27) && Math.floor((a % 9) / 3) === Math.floor((b % 9) / 3));
  /** How many of each number are still to go in, from what is right in the grid. */
  function remaining(v) {
    const left = new Array(10).fill(9), wrong = new Set(v.wrong);
    for (let k = 0; k < 81; k++) { const n = v.puzzle[k] || (v.board && !wrong.has(k) ? v.board[k] : 0); if (n) left[n]--; }
    return left;
  }

  function guidance(v) {
    if (v.phase === 'gameOver') {
      if (v.winner < 0) return 'Game over: nobody filled the grid';
      if (v.by) return 'You filled the grid together!';
      return v.winner === v.me ? 'You filled the grid first!' : `${nameOf(v, v.winner)} filled the grid first`;
    }
    if (v.me < 0) return 'Watching the game';
    if (v.out) return 'You are out of lives. Watch the others finish.';
    if (v.hint) return hintText(v.hint);
    if (v.wrong.length) return `Fix the ${plural(v.wrong.length, 'red number')}`;
    if (ui.notesOn) return 'Notes are on: numbers are written small';
    return 'Tap an empty square, then a number';
  }

  /** One line per player: how far through their grid they are, and their lives. Counts, bars and hearts only, never their numbers. */
  function progressHTML(v) {
    const lead = v.phase === 'playing' && !v.by ? pt.leaderOf(v.players.length, (k) => (v.players[k].out ? -1 : v.players[k].right), 1) : -1;
    const team = v.by ? `<div class="su-team"><span class="su-bar" role="img" aria-label="${v.filled} of ${v.empties} filled"><i style="width:${Math.round((v.filled / Math.max(1, v.empties)) * 100)}%"></i></span><b>${v.filled} of ${v.empties} filled</b></div>` : '';
    return `<div class="su-side">${team}<ul class="su-prog" aria-label="${v.by ? 'Squares each player has filled, and lives' : 'Right squares and lives in each grid'}">${v.players.map((p, i) => {
      const pct = p.total ? Math.round((p.right / p.total) * 100) : 0;
      const tag = p.done ? '<span class="su-tag" title="Filled the grid" aria-label="Filled the grid">' + gi('trophy') + '</span>'
        : i === lead ? '<span class="su-tag" title="Furthest ahead" aria-label="Furthest ahead">' + gi('crown') + '</span>' : '';
      const life = `<span class="su-lives" aria-label="${p.lives} of ${v.maxLives} lives left">${hearts(p.lives, v.maxLives)}</span>`;
      return `<li class="${i === v.me ? 'me' : ''}${p.done ? ' done' : ''}${p.out ? ' out' : ''}"><span class="su-who">${tag}<b>${esc(p.name)}${i === v.me ? ' (you)' : ''}</b>${p.bot ? '<small> · bot</small>' : ''} ${life}</span>`
        + `<span class="su-bar" role="img" aria-label="${p.right} of ${p.total} right"><i style="width:${pct}%"></i></span><span class="su-count">${p.out ? 'out' : v.by ? p.right : `${p.right}/${p.total}`}</span></li>`;
    }).join('')}</ul></div>`;
  }

  /** Your grid, or the shared one. Empty and wrong squares are buttons while you are in; the others can be tapped to light up their number.
   *  The answer appears once the game is over. */
  function boardHTML(v) {
    const live = canPlay(v);
    const wrong = new Set(v.wrong);
    const cells = [];
    const sel = v.phase === 'playing' ? ui.sel : -1;
    const shownAt = (k) => v.puzzle[k] || (ui.pend.get(k) || {}).v || (v.board ? v.board[k] : 0);
    const lit = sel >= 0 ? shownAt(sel) : 0;
    const open = (k) => live && !v.puzzle[k] && !(v.board[k] && !wrong.has(k));
    // one square can be reached with Tab: the chosen one, or the first open one. The arrow keys go on from there
    const stop = sel >= 0 ? sel : v.puzzle.findIndex((_, k) => open(k));
    for (let k = 0; k < 81; k++) {
      const r = Math.floor(k / 9);
      const c = k % 9;
      const clue = !!v.puzzle[k];
      const waiting = !clue && ui.pend.get(k) && ui.pend.get(k).v;
      const mine = waiting || (v.board ? v.board[k] : 0);
      const isWrong = !waiting && wrong.has(k);
      const right = !clue && mine && !isWrong && !waiting;
      // the answer is only there once the game is over, and only where the square is not right (empty, or a wrong number)
      const answer = v.solution && !clue && !right ? v.solution[k] : 0;
      const value = clue ? v.puzzle[k] : answer || mine;
      const notes = !value && v.me >= 0 ? notesAt(v, k) : 0;
      const by = v.by && !clue && mine && v.by[k] >= 0 ? v.by[k] : -1;
      const cls = ['su-c', clue ? 'su-clue' : '', right ? 'su-ok' : '', isWrong ? 'su-bad' : '', waiting ? 'su-wait' : '', answer ? 'su-answer' : '', k === sel ? 'su-sel' : '',
        k !== sel && lit && value === lit ? 'su-same' : k !== sel && sel >= 0 && inUnit(k, sel) ? 'su-peer' : '', v.hint && v.hint.k === k ? 'su-hinted' : '',
        ui.fresh && ui.fresh.has(k) ? 'su-fresh' : '', r === 2 || r === 5 ? 'su-rb' : '', c === 2 || c === 5 ? 'su-cb' : ''].filter(Boolean).join(' ');
      const written = notes ? [1, 2, 3, 4, 5, 6, 7, 8, 9].filter((n) => notes & (1 << n)) : [];
      const label = `Row ${r + 1}, column ${c + 1}${clue ? `, given ${value}` : value ? `, ${value}${isWrong ? ', wrong' : ''}` : `, empty${written.length ? `, notes ${written.join(' ')}` : ''}`}${by >= 0 ? `, by ${esc(v.players[by].name)}` : ''}${v.hint && v.hint.k === k ? ', hint' : ''}`;
      const inside = value || (written.length ? `<span class="su-notes" aria-hidden="true">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `<i${n === lit ? ' class="on"' : ''}>${notes & (1 << n) ? n : ''}</i>`).join('')}</span>` : '');
      if (open(k)) cells.push(`<button type="button" class="${cls}" data-su="cell" data-k="${k}" tabindex="${k === stop ? 0 : -1}" aria-label="${label}">${inside}</button>`);
      else cells.push(`<span class="${cls}" data-su="look" data-k="${k}" ${live ? `tabindex="${k === stop ? 0 : -1}"` : ''} aria-label="${label}">${inside}</span>`);
    }
    return `<div class="su-board" role="group" aria-label="${v.by ? 'The shared grid' : 'Your grid'}">${cells.join('')}</div>`;
  }

  /** Lives and undo, above the number pad. */
  /** Your own solo rating for this table's difficulty, from the server. Loaded when a solo game is shown and again when it ends. */
  let soloLoad = 0; // each load has a number; only the latest one may write the rating, so an older answer cannot win
  function loadSolo() {
    const mine = ++soloLoad;
    ui.soloState = 'loading';
    fetch('/api/ratings/solo', { credentials: 'same-origin' })
      .then((r) => (r.ok ? r.json() : { ok: false, signedOut: r.status === 401 }))
      .then((j) => {
        if (mine !== soloLoad) return;
        ui.solo = j;
        // signed out: check again after 10 seconds, even if nothing redraws the table, so signing in shows the rating
        if (j && j.signedOut) setTimeout(() => { if (showing() && ui.solo && ui.solo.signedOut) loadSolo(); }, 10000);
      })
      .catch(() => { if (mine === soloLoad) ui.solo = { enabled: false }; })
      .finally(() => { if (mine === soloLoad) { ui.soloState = 'done'; draw(); } });
  }
  function soloText(v) {
    if (!ui.solo) return '';
    if (ui.solo.signedOut) return 'Sign in to keep a solo rating';
    if (!ui.solo.enabled) return '';
    const r = ui.solo.ratings && ui.solo.ratings[v.options.difficulty];
    return r ? `Solo rating ${Math.round(r.rating)}` : 'Solo rating: set after your first solved game';
  }

  function toolsHTML(v) {
    if (v.me < 0 || v.phase !== 'playing') return '';
    const on = canPlay(v);
    const undo = `<button type="button" class="btn ghost small su-undo" data-su="undo" ${v.canUndo ? '' : 'disabled'} aria-label="Undo your last move, ${plural(v.undos, 'undo')} left">Undo (${v.undos})</button>`;
    const notes = `<button type="button" class="btn ghost small su-notes-btn" data-su="notes" aria-pressed="${ui.notesOn}" ${on ? '' : 'disabled'}>Notes ${ui.notesOn ? 'on' : 'off'}</button>`;
    const hint = v.options.hints ? `<button type="button" class="btn ghost small su-hint" data-su="hint" ${on && v.hints > 0 && !v.hint ? '' : 'disabled'} aria-label="Hint, ${v.hints} left. Each adds ${v.hintSeconds} seconds to the time">Hint (${v.hints})</button>` : '';
    return `<div class="su-tools"><div class="su-own"><span class="su-hearts" role="img" aria-label="${v.lives} of ${v.maxLives} lives left">${hearts(v.lives, v.maxLives)}</span><span class="su-clock" role="timer" aria-label="Time">${locked() ? '0:00' : clockText(secondsNow())}</span></div>${undo}${notes}${hint}</div>`;
  }

  /** Whether the chosen square can take a number: you are still in, it is empty or holds a wrong number, and it is not a given one. */
  function editable(v) {
    const k = ui.sel;
    return canPlay(v) && k >= 0 && !v.puzzle[k] && !(v.board && v.board[k] && !v.wrong.includes(k));
  }

  function padHTML(v) {
    if (v.me < 0 || v.phase !== 'playing') return '';
    const on = editable(v);
    const left = remaining(v);
    const wrongHere = on && v.board[ui.sel];
    const has = on ? notesAt(v, ui.sel) : 0;
    const nums = [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => {
      const off = !on || !left[n] || (ui.notesOn && wrongHere);
      const written = ui.notesOn && has & (1 << n);
      return `<button type="button" class="btn su-n ${left[n] ? '' : 'su-full'} ${ui.notesOn ? 'su-small' : ''}" data-su="num" data-v="${n}" ${off ? 'disabled' : ''} ${ui.notesOn ? `aria-pressed="${!!written}"` : ''} aria-label="${ui.notesOn ? 'Note' : 'Number'} ${n}, ${left[n] ? `${left[n]} to go` : 'all in'}"><b>${n}</b><small>${left[n] ? `${left[n]} left` : 'all in'}</small></button>`;
    }).join('');
    return `<div class="su-pad" role="group" aria-label="Numbers">${nums}<button type="button" class="btn ghost su-n su-erase" data-su="erase" ${on ? '' : 'disabled'} aria-label="Erase the square">Erase</button></div>`;
  }

  function overlayHTML(v) {
    if (v.phase !== 'gameOver') return '';
    const e = v.event || {};
    let title;
    let hint;
    if (v.endedEarly) {
      title = 'Game ended';
      hint = 'You ended this game before the grid was filled.';
    } else if (v.winner < 0) {
      title = v.solo ? 'Out of lives: game over' : 'Everybody is out of lives';
      hint = `You made ${v.maxLives} mistakes. ${ui.ctx.room && ui.ctx.room.daily ? 'That was today’s try' : v.solo ? 'Try again' : 'Nobody filled the grid'}, and the answer is filled in gold on your grid.`;
    } else if (v.solo) {
      // alone there is no opponent: the end is Game over, and the time is the result
      title = 'Game over';
      const extra = v.options.hints ? v.hintSeconds * (3 - v.hints) : 0;
      hint = `Grid filled in ${plural(e.seconds || 0, 'second')}.${extra ? ` That includes ${extra} seconds for hints.` : ''}`;
    } else if (v.by) {
      title = 'You filled the grid together!';
      hint = `It took ${plural(e.seconds || 0, 'second')}.`;
    } else {
      title = v.winner === v.me ? 'You filled the grid first!' : `${nameOf(v, v.winner)} filled the grid first`;
      hint = `The first grid with every number right wins. It took ${plural(e.seconds || 0, 'second')}.`;
    }
    const order = v.players.map((p, i) => ({ p, i })).sort((a, b) => (v.by ? 0 : (b.i === v.winner) - (a.i === v.winner)) || b.p.right - a.p.right);
    const rows = order.map(({ p, i }) => `<li class="${!v.by && i === v.winner ? 'win' : ''}"><span>${!v.by && i === v.winner ? gi('trophy') + ' ' : ''}<b>${esc(p.name)}${i === v.me ? ' (you)' : ''}</b></span><span>${v.by ? `${p.right} filled` : `${p.right}/${p.total} right`}</span></li>`).join('');
    const again = ui.ctx.isHost ? '<button class="btn" data-su="again">Play again</button>' : '<span class="hint">Waiting for the host to start another game</span>';
    return `<div class="overlay"><div class="sheet"><h2>${title}</h2>
      <p class="hint" style="text-align:left">${hint}</p>
      ${v.solo && soloText(v) ? `<p class="su-solo-result">${esc(soloText(v))}</p>` : ''}
      <ul class="su-final">${rows}</ul>
      <div class="row" style="margin-top:12px">${again}<button class="btn ghost" data-su="peek">View the board</button><button class="btn ghost" data-su="leave">Leave table</button></div></div></div>`;
  }

  /** A chime for each right number, a low note for each mistake, and win, lose or out when something happens to you. The first render plays nothing. */
  function react(v) {
    const snd = window.CardTable.sound;
    const me = v.players[v.me];
    // numbers the others have just put in a shared grid are marked for a moment
    const board = v.by && v.board ? v.board.slice() : null, old = ui.prev && ui.prev.board;
    ui.fresh = new Set(board && old ? board.map((n, k) => (n && n !== old[k] && v.by[k] !== v.me ? k : -1)).filter((k) => k >= 0) : []);
    const now = { board, right: me ? me.right : 0, wrong: v.mistakes, out: !!v.out, over: v.phase === 'gameOver' };
    if (!ui.prev) { ui.prev = now; return; }
    if (snd) {
      if (now.right > ui.prev.right) snd.play('place');
      if (now.wrong > ui.prev.wrong) snd.play('fall');
      if (now.out && !ui.prev.out) snd.play('lose');
      if (now.over && !ui.prev.over) snd.play(v.winner === v.me || (v.by && v.winner >= 0) ? 'win' : 'lose');
    }
    ui.prev = now;
  }

  // the table is on screen only while its own screen is in the page; after the player leaves, nothing may draw it again
  const showing = () => Boolean(ui.root && ui.root.querySelector('.wz.su'));
  function draw() {
    if (!showing() || !ui.latest || !ui.ctx) return;
    render(ui.root, ui.latest, ui.ctx);
    // this redraw replaces the table, and with it the app's Ready bar; put it back and re-apply the board lock
    if (ui.ctx.refreshReady) ui.ctx.refreshReady();
  }

  function render(root, v, ctx) {
    ui.ctx = ctx;
    ui.latest = v;
    ui.root = root;
    const table = `${ctx.room ? ctx.room.code : ''} ${v.puzzle.join('')}`;
    if (ui.table !== table) { ui.table = table; ui.sel = -1; ui.notesOn = false; ui.pend.clear(); ui.prev = null; } // another puzzle: nothing is carried over
    if (ui.view !== v) { // a new state, not a redraw of the same one
      ui.view = v;
      if (typeof v.seconds === 'number') ui.clock = { s: v.seconds, at: performance.now() };
      settlePend(v);
    }
    feedSync(v);
    react(v);
    // a solo game loads its rating when it is first shown, and again when the phase changes (the game ends)
    if (ui.soloPhase !== v.phase) { ui.soloPhase = v.phase; ui.soloState = 'idle'; }
    if (v.solo && v.me >= 0 && ui.soloState === 'idle') loadSolo();
    // the redraw replaces the grid, so note whether a grid square had the keyboard before it goes (another control keeps its own)
    const active = document.activeElement;
    const gridFocus = !!active && root.contains(active) && active.matches('.su-c');
    // another control (Undo, Rules, Leave...) keeps its place by its action, if the redraw still has one
    const ctlAction = !!active && root.contains(active) && !gridFocus && active.dataset && active.dataset.su ? active.dataset.su : '';
    const ctlValue = ctlAction && active.dataset.v ? active.dataset.v : '';
    // a new finished table (or a new phase) shows its own result sheet; the same table keeps the person's choice
    const peekKey = [ctx.room && ctx.room.code, v.phase, v.event && v.event.seq].join('|');
    if (ui.peekKey !== peekKey) { ui.peekKey = peekKey; ui.peek = false; }
    const finished = v.phase === 'gameOver';
    const status = v.phase === 'playing' && v.me >= 0 && !v.out && (!v.wrong.length || v.hint) ? 'mine' : '';
    root.innerHTML = `
    <div class="wz su${v.solo ? ' solo' : ''}${v.by ? ' shared' : ''}${v.players.length > 4 ? ' many' : ''}${v.phase === 'playing' && v.me >= 0 ? ' playing' : ''}">
      <div class="wz-top">
        <div class="wz-round"><b>${ctx.room && ctx.room.daily ? `Daily puzzle ${ctx.room.daily.number}` : 'Sudoku'}</b><span class="label"> · ${DIFFICULTY[v.options.difficulty] || ''}${v.by ? ' · together' : ''}</span></div>
        ${CardTable.toolbarSeed('<button class="btn ghost small" data-su="rules">Rules</button>', 'su')}
      </div>
      ${progressHTML(v)}
      <div class="wz-status ${status}"><span>${guidance(v)}</span></div>
      ${boardHTML(v)}
      ${toolsHTML(v)}
      ${padHTML(v)}
      ${v.solo && v.phase === 'playing' && soloText(v) ? `<p class="su-solo">${esc(soloText(v))}</p>` : ''}
      ${finished && ui.peek ? '<div class="su-peek row"><button class="btn small" type="button" data-su="result">Show result</button></div>' : ''}
      ${finished && !ui.peek ? overlayHTML(v) : ''}
    </div>`;
    root.onclick = onClick;
    root.onkeydown = onKey;
    if (!ui.tick) ui.tick = setInterval(() => { const el = showing() && !locked() && ui.root.querySelector('.su-clock'); if (el) el.textContent = clockText(secondsNow()); else if (!showing()) { clearInterval(ui.tick); ui.tick = 0; } }, 1000);
    // a redraw replaces the grid, so keep keyboard focus on the square the player picked (after a tap, or while typing)
    if (ui.refocus || gridFocus) {
      ui.refocus = false;
      const cell = root.querySelector('.su-c.su-sel');
      if (cell && typeof cell.focus === 'function') cell.focus({ preventScroll: true });
    } else if (ctlAction) {
      // the same control if it is still there and enabled; a number pad that is now disabled (the square is filled) hands focus to Rules, so it stays in the controls
      const again = [...root.querySelectorAll('[data-su]')].find((b) => b.dataset.su === ctlAction && (!ctlValue || b.dataset.v === ctlValue) && !b.disabled) || [...root.querySelectorAll('[data-su]')].find((b) => b.dataset.su === ctlAction && !b.disabled) || root.querySelector('[data-su="rules"]');
      if (again) again.focus({ preventScroll: true });
    }
  }

  function focusOn(sel) {
    const b = ui.root && ui.root.querySelector(sel);
    if (b) b.focus({ preventScroll: true });
  }

  function onClick(e) {
    const el = e.target.closest('[data-su]');
    const v = ui.latest;
    const ctx = ui.ctx;
    if (!el || !v || !ctx) return;
    switch (el.dataset.su) {
      case 'cell': ui.sel = Number(el.dataset.k); ui.refocus = true; draw(); break;
      case 'look': if (canPlay(v)) { ui.sel = ui.sel === Number(el.dataset.k) ? -1 : Number(el.dataset.k); ui.refocus = true; draw(); } break;
      case 'num': enter(v, Number(el.dataset.v)); break;
      case 'erase': erase(v); break;
      case 'notes': ui.notesOn = !ui.notesOn; draw(); break;
      case 'hint': if (canPlay(v) && v.hints > 0 && !v.hint) ctx.act({ type: 'hint', ...(editable(v) ? { r: Math.floor(ui.sel / 9), c: ui.sel % 9 } : {}) }); break;
      case 'undo': if (v.canUndo) ctx.act({ type: 'undo' }); break;
      case 'rules': ctx.showRules(); break;
      case 'again': ctx.rematch(); break;
      case 'peek': ui.peek = true; draw(); focusOn('[data-su="result"]'); break; // the sheet steps aside so the grid can be read
      case 'result': ui.peek = false; draw(); focusOn('[data-su="peek"]'); break;
      case 'leave': ctx.leave(); break;
    }
  }

  /** A number for the chosen square: put in, or with Notes on written small (and taken out again the second time). */
  function enter(v, n) {
    if (!editable(v) || locked()) return;
    const k = ui.sel, r = Math.floor(k / 9), c = k % 9;
    if (!ui.notesOn) { ui.ctx.act({ type: 'place', r, c, v: n }); if (v.board[k] !== n) pend(k, { v: n }); return; }
    if (v.board[k] || !remaining(v)[n]) return;
    const notes = notesAt(v, k) ^ (1 << n);
    ui.ctx.act({ type: 'notes', r, c, vs: [1, 2, 3, 4, 5, 6, 7, 8, 9].filter((x) => notes & (1 << x)) });
    pend(k, { notes });
  }
  function erase(v) {
    if (!editable(v) || locked()) return;
    ui.pend.delete(ui.sel);
    ui.ctx.act({ type: 'erase', r: Math.floor(ui.sel / 9), c: ui.sel % 9 });
  }

  /** Typing works too: the arrows walk over the grid, 1 to 9 for a number, N for notes, H for a hint, Backspace or Delete to erase, Ctrl or
   *  Cmd with Z to undo. */
  const ARROWS = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] };
  function onKey(e) {
    const v = ui.latest;
    if (!v || !canPlay(v) || e.target.closest('input, textarea, .tb-pop')) return;
    if ((e.ctrlKey || e.metaKey) && (e.key === 'z' || e.key === 'Z')) { if (v.canUndo) { e.preventDefault(); ui.ctx.act({ type: 'undo' }); } return; }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const step = ARROWS[e.key];
    if (step && e.target.closest('.su-board')) {
      e.preventDefault();
      const from = e.target.closest('[data-k]') ? Number(e.target.closest('[data-k]').dataset.k) : Math.max(0, ui.sel);
      ui.sel = ((Math.floor(from / 9) + step[0] + 9) % 9) * 9 + ((from % 9) + step[1] + 9) % 9;
      ui.refocus = true; draw();
      return;
    }
    if (e.key === 'n' || e.key === 'N') { e.preventDefault(); ui.notesOn = !ui.notesOn; draw(); return; }
    if ((e.key === 'h' || e.key === 'H') && v.hints > 0 && !v.hint) { e.preventDefault(); ui.ctx.act({ type: 'hint', ...(editable(v) ? { r: Math.floor(ui.sel / 9), c: ui.sel % 9 } : {}) }); return; }
    if (/^[1-9]$/.test(e.key)) { if (editable(v)) { e.preventDefault(); enter(v, Number(e.key)); } }
    else if (e.key === 'Backspace' || e.key === 'Delete') { if (editable(v)) { e.preventDefault(); erase(v); } }
  }

  window.CardTable.register('sudoku', { render });
})();
