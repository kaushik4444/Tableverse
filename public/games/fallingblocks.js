/* Falling Blocks: everybody builds at once. Your well is drawn from your own moves the moment you make them: the page runs the same rules as
 * the server (fallingblocks-rules.js) from the last state it was sent, makes the moves the server has not answered yet, and starts again from
 * every new state. The server stays the judge: whatever it says replaces what the page guessed. The other wells are drawn as they are sent.
 * The table is built once and then changed in place, so a held key, a finger on the well and a running animation are never cut off by a
 * redraw. Styles in fallingblocks.css. */
(() => {
  'use strict';
  const { esc } = window.CardTable;
  const R = window.FallingBlocksRules;
  const { W, H } = R;
  const COLOURS = ['Blue', 'Red', 'Green', 'Gold'];
  const SEND_GAP = 70;       // one message in this time on average, a few at once at most (the server closes a line that talks too much)
  const SEND_BURST = 6;
  const LOST_MS = 4000;      // a move nobody has answered for this long never arrived
  const MAX_LEAD = 600;      // the longest delay on the line that is made up for
  const REPEAT_FIRST = 165;  // a held key or button: the wait before it repeats, and between repeats
  const REPEAT_NEXT = 45;
  const HIGH = 14, DANGER = 17; // rows of stack
  const store = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* not kept */ } } };

  const ui = {
    root: null, ctx: null, v: null, key: '', gated: false, frozen: false, table: '', overShown: false,
    L: null,                 // your well as you see it: the server's state with your unanswered moves made on it
    pend: [],                // those moves: { op, at, n } (n: the number of the message that carried it)
    out: [], sent: 0, sentAt: new Map(), room: SEND_BURST, roomAt: 0, sendTimer: null,
    off: null, rtt: null, lead: 0, // the server's clock on this page, and the delay of the line
    fx: 0,                   // how many of your locked blocks have been shown
    seq: null, risen: [], cls: [], vis: null, raf: 0, tickAt: 0,
    held: new Map(),         // keys and buttons that are down: name -> timer
    lockOnDrop: store.get('tv_fb_lockdrop') === '1',
  };
  const still = () => !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  const play = (name) => { const s = window.CardTable.sound; if (s) s.play(name); };
  const $ = (sel) => (ui.root ? ui.root.querySelector(sel) : null);

  // ------------------------------------------------------------------ your well, ahead of the server
  const perf = () => performance.now();
  /** The time on the server when a move made now will reach it. */
  const simNow = () => (ui.off === null ? 0 : ui.off + perf() + ui.lead);

  /** Your well as the server last sent it. */
  function fromServer(v) {
    const p = v.players[v.me], m = v.mine;
    return {
      board: v.boards[v.me].slice(), count: p.pieces, queue: (v.queue || v.next).slice(), hold: p.hold || null, held: !!p.held,
      lines: p.lines, points: p.points || 0, combo: p.combo || 0, fallMs: m ? m.fallMs : 1000, out: p.out,
      cur: p.piece ? { kind: p.piece.kind, x: p.piece.x, y: p.piece.y, rot: p.piece.rot, fallAt: m ? m.fallAt : null, lockAt: m ? m.lockAt : null, lifts: m ? m.lifts : 0 } : null,
    };
  }
  function spawn(L, at, kind) {
    if (!kind || !R.fits(L.board, R.ROTATIONS[kind][0], R.SPAWN_X, 0)) { L.cur = null; return; } // the server says what comes next
    L.cur = { kind, x: R.SPAWN_X, y: 0, rot: 0, lifts: 0, fallAt: at + L.fallMs, lockAt: R.fits(L.board, R.ROTATIONS[kind][0], R.SPAWN_X, 1) ? null : at + R.LOCK_MS };
  }
  /** Your block locks: full rows go and the next block comes. What there is to see is shown once, however often the moves are made again. */
  function lock(L, at) {
    const c = L.cur, cells = R.ROTATIONS[c.kind][c.rot].map(([r, col]) => (c.y + r) * W + c.x + col);
    for (const k of cells) L.board[k] = c.kind;
    const rows = R.fullRows(L.board);
    R.clearRows(L.board);
    L.lines += rows.length;
    L.combo = rows.length ? L.combo + 1 : 0;
    L.points += R.clearPoints(rows.length, L.combo);
    L.count++;
    L.held = false;
    if (L.count > ui.fx) { ui.fx = L.count; showLock({ cells, rows, combo: L.combo }); }
    spawn(L, at, L.queue.shift());
  }
  /** Lets your block fall to the time `t`. */
  function advance(L, t) {
    for (let k = 0; k < 4 && L.cur && L.cur.fallAt !== null; k++) {
      if (!R.fall(L.board, L.cur.kind, L.cur, t, L.fallMs)) return;
      lock(L, Math.min(t, L.cur.lockAt));
    }
  }
  /** One of your moves. False when it is blocked. */
  function make(L, op, t) {
    const c = L.cur;
    if (!c) return false;
    if (op === 'hold') {
      if (L.held) return false;
      const back = L.hold;
      if (!back && !L.queue.length) return false;
      L.hold = c.kind; L.held = true;
      spawn(L, t, back || L.queue.shift());
      return true;
    }
    if (op === 'drop-current') {
      const fell = R.drop(L.board, c.kind, c, t, L.fallMs);
      if (fell === 'lock') lock(L, t); else L.points += 2 * fell;
      return true;
    }
    if (op === 'soft') { if (!R.soft(L.board, c.kind, c, t, L.fallMs)) return false; L.points++; }
    else if (op === 'left' || op === 'right') { if (!R.shift(L.board, c.kind, c, op === 'left' ? -1 : 1)) return false; }
    else if (!R.turn(L.board, c.kind, c, op === 'turn' ? 1 : -1)) return false;
    if (c.fallAt !== null && R.fall(L.board, c.kind, c, t, L.fallMs, true)) lock(L, t);
    return true;
  }
  const live = () => Boolean(ui.L && ui.v && ui.v.phase === 'playing' && !ui.gated && !(ui.ctx.room && ui.ctx.room.paused) && !ui.v.players[ui.v.me].out);

  /** You move: it is shown at once and sent. */
  function move(op) {
    if (!live()) return false;
    const L = ui.L, t = simNow();
    if (!ui.frozen) advance(L, t);
    if (!L.cur) return false;
    const piece = L.count, wasLow = L.cur.y;
    if (!make(L, op, t)) { if (op === 'hold') play('refuse'); return false; }
    const entry = { op, at: t, n: null, made: perf() };
    ui.pend.push(entry);
    const last = ui.out[ui.out.length - 1];
    if (last && last.piece === piece && last.entries.length < 20) last.entries.push(entry); else ui.out.push({ piece, entries: [entry] });
    flush();
    if (op === 'turn' || op === 'turn-back') play('tap');
    else if (op === 'hold') play('toss');
    else if (op === 'drop-current' && L.count === piece && L.cur && L.cur.y > wasLow) play('land');
    draw();
    return true;
  }
  function flush() {
    clearTimeout(ui.sendTimer); ui.sendTimer = null;
    if (!ui.out.length || !ui.ctx) return;
    const t = perf();
    ui.room = Math.min(SEND_BURST, ui.room + (t - ui.roomAt) / SEND_GAP); ui.roomAt = t; // how many messages may go now
    if (ui.room < 1) { ui.sendTimer = setTimeout(flush, Math.ceil((1 - ui.room) * SEND_GAP) + 1); return; }
    ui.room -= 1;
    const { piece, entries } = ui.out.shift();
    const quiet = ui.sentAt.size > 0;
    const n = ++ui.sent;
    for (const e of entries) e.n = n;
    ui.sentAt.set(n, t);
    // a single move while nothing else is on its way goes as itself; the rest as a list, whose blocked steps are passed over
    ui.ctx.act(entries.length === 1 && !quiet ? { type: entries[0].op, piece } : { type: 'moves', piece, ops: entries.map((e) => e.op) });
    if (ui.out.length) flush();
  }
  function resync(acks) {
    ui.pend = []; ui.out = []; ui.sentAt.clear(); ui.sent = acks;
    clearTimeout(ui.sendTimer); ui.sendTimer = null;
  }

  /** A new state from the server: your unanswered moves are made on it again. */
  function take(v, ctx) {
    if (v.me < 0 || v.phase !== 'playing') { ui.L = null; return; }
    const m = v.mine, now = ctx.room && typeof ctx.room.now === 'number' ? ctx.room.now : null;
    if (now !== null) {
      const off = now - perf();
      ui.off = ui.off === null || off > ui.off || ui.off - off > 5000 ? off : ui.off - Math.min(4, ui.off - off); // the quickest message tells the time best
    }
    if (m) {
      const sentAt = ui.sentAt.get(m.acks);
      if (sentAt !== undefined) { const ms = Math.min(2000, perf() - sentAt); ui.rtt = ui.rtt === null ? ms : ui.rtt * 0.8 + ms * 0.2; }
      for (const n of [...ui.sentAt.keys()]) if (n <= m.acks) ui.sentAt.delete(n);
      ui.pend = ui.pend.filter((e) => e.n === null || e.n > m.acks);
      if (m.acks > ui.sent || (ui.pend.length && ui.pend[0].n !== null && perf() - ui.pend[0].made > LOST_MS)) resync(m.acks);
    } else resync(0);
    const L = fromServer(v);
    // a clock that is far behind belongs to a table that stands still (it was paused, or this is a picture of a game)
    ui.frozen = !m || m.fallAt === null || (now !== null && now - m.fallAt > 2500);
    if (L.count > ui.fx) ui.fx = L.count;
    ui.L = L;
    for (const e of ui.pend) { if (!ui.frozen) advance(L, e.at); make(L, e.op, e.at); }
    if (!ui.frozen) advance(L, simNow());
  }

  // ------------------------------------------------------------------ drawing
  const heightOf = (board) => { const top = board.findIndex(Boolean); return top < 0 ? 0 : H - Math.floor(top / W); };
  const pvHTML = (v, kind, name) => {
    const cells = kind ? v.shapes[kind][0] : [];
    const wide = kind ? Math.max(...cells.map(([, c]) => c)) + 1 : 4, high = kind ? Math.max(...cells.map(([r]) => r)) + 1 : 2;
    return `<span class="fb-pv" role="img" aria-label="${name}" style="--pw:${wide};--ph:${high}">${cells.map(([r, c]) => `<span class="fb-cell k-${kind}" style="grid-area:${r + 1}/${c + 1}"></span>`).join('')}</span>`;
  };
  const clockText = (ms, tenths) => { const s = Math.max(0, ms) / 1000; const m = Math.floor(s / 60); return `${m}:${tenths ? (s % 60).toFixed(1).padStart(4, '0') : String(Math.floor(s % 60)).padStart(2, '0')}`; };
  const ico = {
    left: '<path d="M14.5 5.5 8 12l6.5 6.5"/>', right: '<path d="M9.5 5.5 16 12l-6.5 6.5"/>', soft: '<path d="M5.5 9.5 12 16l6.5-6.5"/>',
    drop: '<path d="M12 3.5v11M6.5 9.5 12 15l5.5-5.5M5 20h14"/>', turn: '<path d="M19 12a7 7 0 1 1-2.2-5.1L19 9"/><path d="M19 4v5h-5"/>',
    'turn-back': '<path d="M5 12a7 7 0 1 0 2.2-5.1L5 9"/><path d="M5 4v5h5"/>', hold: '<path d="M4 8h14l-3.5-3.5M20 16H6l3.5 3.5"/>',
  };
  const BUTTONS = [['left', 'Move left', ''], ['right', 'Move right', ''], ['turn-back', 'Turn back', ''], ['rotate', 'Turn', ''], ['soft', 'Lower one row', ''], ['drop', 'Drop the block', 'Drop'], ['hold', 'Hold the block for later', 'Hold']];
  const OP = { rotate: 'turn', drop: 'drop-current' }; // what a button's name means; the others are moves themselves

  const goalText = (v) => (v.goal ? `First to ${v.goal} rows` : v.players.length === 1 ? 'Playing alone' : 'Last one building');

  function shellHTML(v) {
    const mine = v.me >= 0, others = v.players.map((_, i) => i).filter((i) => i !== v.me);
    const cells = '<span class="fb-cell"></span>'.repeat(W * H);
    const well = (i, cls) => `<div class="fb-well ${cls} s${i}" role="img" aria-label="">${cells}<div class="fb-fx" aria-hidden="true"></div></div>`;
    const rival = (i) => `<div class="fb-rival s${i}" data-i="${i}"><div class="fb-tag"><span class="fb-swatch" aria-hidden="true"></span><span class="fb-who" data-pid="${esc(v.players[i].id)}"><b>${esc(v.players[i].name)}</b></span><small class="fb-say"></small></div>${well(i, mine ? 'mini' : 'watch')}</div>`;
    return `<div class="wz fb n${others.length} ${mine ? 'playing' : 'watching'}" data-game="fallingblocks">
      <div class="wz-top"></div>
      ${mine ? `<div class="fb-mine"><div class="fb-frame"><div class="fb-wait" aria-hidden="true"></div>${well(v.me, 'mine')}<p class="fb-call" aria-hidden="true" hidden></p></div></div>
      <button type="button" class="fb-box fb-hold" data-fb="hold" aria-label="Hold the block for later"><span class="label">Hold</span><span class="fb-held"></span></button>
      <div class="fb-box fb-next"><span class="label">Next</span><span class="fb-queue"></span></div>
      <dl class="fb-stats"></dl>` : ''}
      <div class="fb-seats">${mine ? `<div class="fb-seat me s${v.me}"><span class="fb-swatch" aria-hidden="true"></span><span class="fb-who" data-pid="${esc(v.players[v.me].id)}"><b>${esc(v.players[v.me].name)} (you)</b></span><small class="fb-say"></small></div>` : ''}
        ${others.length ? `<div class="fb-others">${others.map(rival).join('')}</div>` : ''}</div>
      <div class="wz-status"></div>
      ${mine ? `<div class="fb-controls" role="group" aria-label="Move the block">${BUTTONS.map(([id, label, word]) => `<button type="button" class="btn ${id === 'drop' ? '' : 'ghost'} fb-b-${id}" data-fb="${id}" aria-label="${label}" title="${label}"><svg viewBox="0 0 24 24" aria-hidden="true">${ico[OP[id] === 'turn' ? 'turn' : id]}</svg>${word ? `<span>${word}</span>` : ''}</button>`).join('')}</div>
      <p class="fb-keys"><span><kbd>←</kbd> <kbd>→</kbd> move</span><span><kbd>↓</kbd> lower</span><span><kbd>Z</kbd> <kbd>X</kbd> turn</span><span><kbd>Space</kbd> drop</span><span><kbd>C</kbd> hold</span></p>` : ''}
    </div>`;
  }

  /** Your best time for a goal, and most rows alone, on this device. */
  const bestKey = (v) => `tv_fb_best_${v.goal}`;
  function resultHTML(v) {
    const me = v.players[v.me], solo = v.players.length === 1;
    const title = v.endedEarly ? 'Game ended' : v.goalMs !== null && v.goalMs !== undefined && solo && me ? `${v.goal} rows in ${clockText(v.goalMs, true)}`
      : v.winner === null || solo ? 'Game over' : v.me < 0 ? `${esc(v.players[v.winner].name)} wins` : v.winner === v.me ? 'You won!' : `${esc(v.players[v.winner].name)} wins`;
    let note = '';
    if (solo && me && v.goal && v.goalMs) {
      const best = Number(store.get(bestKey(v))) || 0;
      if (!best || v.goalMs <= best) { store.set(bestKey(v), String(v.goalMs)); note = best && best !== v.goalMs ? `Your best on this device, ${((best - v.goalMs) / 1000).toFixed(1)} seconds quicker than before.` : 'Your best on this device.'; }
      else note = `Your best on this device is ${clockText(best, true)}.`;
    } else if (solo && me && v.goal && !v.endedEarly) note = `The well was full after ${plural(me.lines, 'row')} of ${v.goal}.`;
    else if (v.goalMs && v.winner !== null) note = `${v.goal} rows in ${clockText(v.goalMs, true)}.`;
    const order = v.players.map((p, i) => ({ p, i })).sort((a, b) => (b.i === v.winner) - (a.i === v.winner) || a.p.out - b.p.out || b.p.lines - a.p.lines);
    return `<div class="overlay" role="dialog" aria-labelledby="fb-over-title"><div class="sheet"><h2 id="fb-over-title" tabindex="-1">${title}</h2>
      ${note ? `<p class="hint" style="text-align:left">${note}</p>` : ''}
      <table class="fb-final"><thead><tr><th scope="col">Player</th><th scope="col">Rows</th><th scope="col">Points</th><th scope="col">Best combo</th></tr></thead><tbody>${order.map(({ p, i }) => `<tr class="${i === v.winner ? 'win' : ''}"><th scope="row">${esc(p.name)}${i === v.me ? ' (you)' : ''}</th><td>${p.lines}</td><td>${p.points || 0}</td><td>${p.bestCombo > 1 ? p.bestCombo : '–'}</td></tr>`).join('')}</tbody></table>
      <div class="row" style="margin-top:12px">${ui.ctx.isHost ? '<button class="btn" data-fb-act="again">Play again</button>' : '<span class="hint">Waiting for the host to start another game</span>'}<button class="btn ghost" data-fb-act="leave">Leave table</button></div></div></div>`;
  }

  /** The cells of a well: only those that changed are touched. */
  function paint(well, name, classOf) {
    const was = ui.cls[name] || (ui.cls[name] = []);
    const cells = well.children;
    for (let k = 0; k < W * H; k++) { const c = classOf(k); if (was[k] !== c) { was[k] = c; cells[k].className = c ? `fb-cell ${c}` : 'fb-cell'; } }
  }
  const colourOf = (val) => (val === 'G' ? 'g' : val ? `k-${val}` : '');
  const set = (el, text) => { if (el && el.textContent !== text) el.textContent = text; };
  const html = (el, text) => { if (el && el._html !== text) { el._html = text; el.innerHTML = text; } };

  /** Your well, the block in hand and everything that follows from your moves. */
  function draw() {
    const v = ui.v, L = ui.L, well = $('.fb-well.mine');
    if (!well || !v) return;
    const board = L ? L.board : v.boards[v.me];
    const c = L && !ui.gated ? L.cur : null; // nothing is shown moving until everybody has pressed Ready
    const lit = new Set(), ghost = new Set();
    if (c) {
      const cells = R.ROTATIONS[c.kind][c.rot], y = R.landing(board, cells, c.x, c.y);
      for (const [r, col] of cells) lit.add((c.y + r) * W + c.x + col);
      for (const [r, col] of cells) ghost.add((y + r) * W + c.x + col);
    }
    paint(well, 'mine', (k) => (lit.has(k) ? `k-${c.kind} live` : ghost.has(k) ? `ghost k-${c.kind}` : colourOf(board[k])));
    const fx = well.lastElementChild;
    let hand = fx.querySelector('.fb-piece');
    if (!c) { if (hand) hand.remove(); ui.vis = null; } else {
      const id = `${c.kind}${c.rot}`;
      if (!hand) { hand = document.createElement('div'); hand.className = 'fb-piece'; fx.append(hand); hand.dataset.id = ''; }
      if (hand.dataset.id !== id) {
        hand.dataset.id = id;
        hand.innerHTML = R.ROTATIONS[c.kind][c.rot].map(([r, col]) => `<i class="fb-blk k-${c.kind}" style="left:${col * 100}%;top:${r * 100}%"></i>`).join('');
      }
      hand.classList.toggle('landed', c.lockAt !== null);
      const n = L.count * 2 + (L.held ? 1 : 0);
      if (!ui.vis || ui.vis.n !== n || still()) ui.vis = { n, x: c.x, y: still() ? c.y : c.y - 0.6 };
      place(hand);
    }
    const p = v.players[v.me], lines = L ? L.lines : p.lines, height = heightOf(board);
    const label = `Your well, stack ${height} of ${H} rows high, cleared ${plural(lines, 'row')}${p.out ? ', out' : ''}`; // motion.js looks for "rows cleared" to shake a well: this one has its own
    if (well.getAttribute('aria-label') !== label) well.setAttribute('aria-label', label);
    well.parentElement.classList.toggle('danger', height >= DANGER && !p.out);
    html($('.fb-held'), pvHTML(v, L ? L.hold : p.hold, L && L.hold ? `${L.hold} block held` : 'No block held'));
    const holdBtn = $('.fb-hold');
    holdBtn.classList.toggle('used', !!(L && L.held));
    const queue = (L ? L.queue : v.queue || v.next).slice(0, 3);
    html($('.fb-queue'), queue.map((k, i) => pvHTML(v, k, `${i ? 'Then' : 'Next'}: ${k} block`)).join(''));
    stats();
  }
  function place(hand) {
    const at = `translate(${(ui.vis.x * 100).toFixed(1)}%, ${(ui.vis.y * 100).toFixed(1)}%)`;
    if (hand._at !== at) { hand._at = at; hand.style.transform = at; }
  }
  const played = (v) => (v.phase === 'gameOver' && !v.goalMs ? ui.ctx.room?.outcome?.playMs || ui.lastTime || 0 : v.goalMs !== null && v.goalMs !== undefined ? v.goalMs : v.runAt === null || v.runAt === undefined || ui.off === null ? 0 : (ui.lastTime = (v.pausedAt || ui.off + perf()) - v.runAt));
  function stats() {
    const v = ui.v, el = $('.fb-stats');
    if (!el || !v) return;
    const p = v.players[v.me], L = ui.L;
    const items = [['Rows', `${L ? L.lines : p.lines}${v.goal ? `<small>/${v.goal}</small>` : ''}`], ['Points', L ? L.points : p.points || 0], ['Speed', p.level || 1], ['Time', clockText(played(v), false)]];
    html(el, items.map(([k, x]) => `<div><dt>${k}</dt><dd>${x}</dd></div>`).join(''));
  }

  /** What a seat has to say for itself: words, so colour is never the only sign. */
  function sayOf(v, i) {
    const p = v.players[i], high = heightOf(v.boards[i]);
    if (v.phase === 'gameOver' && v.winner === i) return ['Won', 'won'];
    if (p.out) return ['Out', 'out'];
    if (high >= DANGER) return ['In danger', 'danger'];
    if (p.incoming) return [`${p.incoming} coming`, 'coming'];
    if (high >= HIGH) return ['High', 'high'];
    return [`${p.lines}${v.goal ? `/${v.goal}` : ''} ${p.lines === 1 && !v.goal ? 'row' : 'rows'}`, ''];
  }

  function drawOthers(v) {
    v.players.forEach((p, i) => {
      const seat = i === v.me ? $('.fb-seat.me') : $(`.fb-rival[data-i="${i}"]`);
      if (!seat) return;
      const [words, cls] = sayOf(v, i);
      set(seat.querySelector('.fb-say'), words);
      for (const c of ['won', 'out', 'danger', 'coming', 'high']) seat.classList.toggle(c, c === cls);
      if (i === v.me) return;
      const well = seat.querySelector('.fb-well'), board = v.boards[i], now = p.piece && !ui.gated ? p.piece : null;
      const lit = new Set(now ? v.shapes[now.kind][now.rot].map(([r, c]) => (now.y + r) * W + now.x + c) : []);
      paint(well, `o${i}`, (k) => (lit.has(k) ? `k-${now.kind} live` : colourOf(board[k])));
      const label = `${p.name}'s well, stack ${heightOf(board)} of ${H} rows high, ${plural(p.lines, 'row')} cleared${p.out ? ', out' : ''}`;
      if (well.getAttribute('aria-label') !== label) well.setAttribute('aria-label', label);
    });
  }

  function guidance(v) {
    if (v.phase === 'gameOver') {
      if (v.winner === null) return 'The game is over';
      return v.me < 0 ? `${esc(v.players[v.winner].name)} wins` : v.winner === v.me ? 'You won!' : `${esc(v.players[v.winner].name)} won`;
    }
    if (v.me < 0) return 'Watching the game';
    const p = v.players[v.me];
    if (p.out) return 'You are out. Watch the others finish';
    if (ui.gated) return 'Press Ready to start. Nothing moves until everybody is ready';
    if (p.incoming) return `${plural(p.incoming, 'row')} waiting. Clear rows to stop ${p.incoming === 1 ? 'it' : 'them'}`;
    if (heightOf(ui.L ? ui.L.board : v.boards[v.me]) >= DANGER) return 'Your stack is nearly at the top';
    if (p.pieces < 4 && window.matchMedia && window.matchMedia('(pointer: coarse)').matches) return 'Slide to move, tap to turn, flick down to drop';
    if (v.goal) return `${plural(Math.max(0, v.goal - (ui.L ? ui.L.lines : p.lines)), 'row')} to go`;
    return 'Fill a whole row to clear it';
  }

  // ------------------------------------------------------------------ what just happened
  /** Rows that were full flash and close up, on any well. */
  function clearFx(well, rows, strong) {
    if (!well || !rows.length || still() || !well.animate) return;
    const fx = well.lastElementChild;
    for (const r of rows) {
      const bar = document.createElement('i');
      bar.className = 'fb-flash'; bar.style.top = `${r * 5}%`;
      fx.append(bar);
      bar.animate([{ transform: 'scaleX(1)', opacity: 1 }, { transform: 'scaleX(1)', opacity: 1, offset: 0.35 }, { transform: 'scaleX(0)', opacity: 1 }], { duration: strong ? 300 : 240, easing: 'ease-in' }).onfinish = () => bar.remove();
    }
    // every row above falls by the number of full rows that were under it, once the bars have gone
    const cells = well.children;
    for (let from = 0; from < H; from++) {
      const by = rows.filter((x) => x > from).length;
      if (!by || rows.includes(from)) continue;
      for (let c = 0; c < W; c++) {
        const el = cells[(from + by) * W + c];
        if (/ghost|live/.test(el.className) || el.className === 'fb-cell') continue;
        el.animate([{ transform: `translateY(${-by * 100}%)` }, { transform: `translateY(${-by * 100}%)`, offset: 0.45 }, { transform: 'none' }], { duration: 330, easing: 'ease-in' });
      }
    }
  }
  /** Grey rows push the whole stack up from below. */
  function riseFx(well, rows) {
    if (!well || still() || !well.animate) return;
    const cells = well.children;
    for (let k = 0; k < W * H; k++) if (cells[k].className !== 'fb-cell' && !/ghost|live/.test(cells[k].className)) cells[k].animate([{ transform: `translateY(${rows * 100}%)` }, { transform: 'none' }], { duration: 220, easing: 'cubic-bezier(.2, .9, .25, 1)' });
  }
  function call(text) {
    const el = $('.fb-call');
    if (!el) return;
    el.textContent = text; el.hidden = false;
    clearTimeout(ui.callTimer);
    ui.callTimer = setTimeout(() => { el.hidden = true; }, 1300);
    if (!still() && el.animate) el.animate([{ transform: 'translate(-50%, 30%) scale(.8)', opacity: 0 }, { transform: 'translate(-50%, 0) scale(1)', opacity: 1, offset: 0.16 }, { transform: 'translate(-50%, 0) scale(1)', opacity: 1, offset: 0.75 }, { transform: 'translate(-50%, -40%) scale(1)', opacity: 0 }], { duration: 1300, easing: 'ease-out' });
  }
  const WORDS = ['', '', 'Two rows', 'Three rows', 'Four rows!'];
  /** Your block has locked: a knock, or the rows going, with a word for several at once and for a combo. */
  function showLock({ cells, rows, combo }) {
    play(rows.length ? 'clear' : 'lock');
    const words = [WORDS[rows.length], combo > 1 ? `Combo ${combo}` : ''].filter(Boolean);
    if (words.length) call(words.join(' · '));
    requestAnimationFrame(() => {
      const well = $('.fb-well.mine');
      if (!well) return;
      draw();
      if (rows.length) clearFx(well, rows, true);
      else if (!still() && well.animate) for (const k of cells) well.children[k].animate([{ filter: 'brightness(1.6)' }, { filter: 'none' }], { duration: 180 });
    });
  }

  /** Sounds and movements for what the server says happened: rows coming up, another well's rows going, somebody out, the end. */
  function react(v) {
    const e = v.event, first = ui.seq === null;
    const risen = v.players.map((p) => p.risen || 0), was = ui.risen;
    ui.risen = risen;
    if (first) { ui.seq = e ? e.seq : 0; return; }
    risen.forEach((n, i) => {
      const more = n - (was[i] || 0);
      if (more <= 0) return;
      riseFx(i === v.me ? $('.fb-well.mine') : $(`.fb-rival[data-i="${i}"] .fb-well`), more);
      if (i === v.me) { play('garbage'); call(more === 1 ? 'A row came up' : `${more} rows came up`); }
    });
    if (!e || e.seq === ui.seq) return;
    ui.seq = e.seq;
    if (e.type === 'over') { play('place'); setTimeout(() => play(v.winner === v.me || (e.goal && v.winner === null) ? 'win' : v.me < 0 || v.winner === null ? 'round' : 'lose'), 260); return; }
    if (e.type === 'out') { play(e.by === v.me ? 'lose' : 'land'); return; }
    if (e.type === 'lock' && e.by !== v.me && e.cleared) clearFx($(`.fb-rival[data-i="${e.by}"] .fb-well`), e.rows || [], false);
    if (e.type === 'lock' && e.by === v.me && e.sent && v.players.length > 1) call([WORDS[e.cleared], e.combo > 1 ? `Combo ${e.combo}` : '', `${plural(e.sent, 'row')} sent`].filter(Boolean).join(' · '));
  }

  // ------------------------------------------------------------------ the running table
  function frame() {
    ui.raf = 0;
    if (!ui.root || !ui.root.isConnected || !$('.wz.fb') || !ui.v || ui.v.phase !== 'playing') { release(); return; }
    const t = perf(), dt = Math.min(100, t - (ui.frameAt || t));
    ui.frameAt = t;
    if (live()) {
      const want = Math.min(MAX_LEAD, ui.rtt || 0);
      ui.lead += Math.max(-0.05 * dt, Math.min(0.12 * dt, want - ui.lead)); // little by little, so the block never jumps
      const L = ui.L, c = L.cur, before = c ? `${L.count} ${c.y} ${c.lockAt === null}` : '';
      if (!ui.frozen) advance(L, simNow());
      const d = L.cur;
      if ((d ? `${L.count} ${d.y} ${d.lockAt === null}` : '') !== before) draw();
      const hand = $('.fb-piece');
      if (d && ui.vis && hand && !still()) {
        const kx = 1 - Math.exp(-dt / 24), ky = 1 - Math.exp(-dt / 38);
        ui.vis.x += (d.x - ui.vis.x) * kx; ui.vis.y += (d.y - ui.vis.y) * ky;
        if (Math.abs(d.x - ui.vis.x) < 0.01) ui.vis.x = d.x;
        if (Math.abs(d.y - ui.vis.y) < 0.01) ui.vis.y = d.y;
        place(hand);
      }
    }
    if (t - ui.tickAt > 250) { ui.tickAt = t; stats(); }
    run();
  }
  function run() { if (!ui.raf) ui.raf = requestAnimationFrame(frame); }

  /** The top bar and its menu. While it is in use it is left alone: this table is sent many times a second. */
  function toolbar(v) {
    const top = $('.wz-top');
    if (!top) return;
    const seed = `<div class="wz-round"><b>Falling Blocks</b><span class="label"> · ${goalText(v)}</span></div>
      ${window.CardTable.toolbarSeed(`<button class="btn ghost small" data-fb-act="rules">Rules</button>${v.me >= 0 ? `<button class="btn ghost small" data-fb-act="lockdrop" aria-pressed="${ui.lockOnDrop}">Drop locks at once: ${ui.lockOnDrop ? 'on' : 'off'}</button>` : ''}`, 'fb')}`;
    const bar = top.querySelector(':scope > .row');
    const busy = bar && (bar.matches(':hover') || bar.contains(document.activeElement) || bar.querySelector('.tb-pop:not([hidden])'));
    if (bar && ui.seed === seed && bar.querySelector('.tb-more-wrap') && (busy || perf() - ui.seedAt < 3000)) { bar.dataset.kept = '1'; return; }
    ui.seed = seed; ui.seedAt = perf();
    top.innerHTML = seed;
  }

  function render(root, v, ctx) {
    const table = `${ctx.room ? ctx.room.code : ''} ${ctx.connection || ''}`;
    if (ui.table !== table) { // another table, or a new line to this one: nothing is carried over
      ui.table = table; ui.seq = null; ui.risen = []; ui.off = null; ui.rtt = null; ui.lead = 0; ui.fx = 0; ui.L = null;
      resync(v.mine ? v.mine.acks : 0);
    }
    if (ui.v && v.me >= 0 && ui.v.players[v.me] && v.players[v.me].pieces < ui.v.players[v.me].pieces) { ui.fx = 0; ui.seq = null; ui.risen = []; resync(v.mine ? v.mine.acks : 0); } // a new game at the same table
    ui.root = root; ui.ctx = ctx; ui.v = v; ui.gated = Boolean(ctx.gate);
    const over = v.phase === 'gameOver';
    take(v, ctx);
    const key = JSON.stringify([table, v.me, over, v.players.map((p) => [p.id, p.name])]);
    if (over || ui.key !== key || !root.querySelector('.wz.fb')) {
      const active = document.activeElement, had = root.contains(active) && active.dataset ? (active.dataset.fb ? `[data-fb="${active.dataset.fb}"]` : active.dataset.fbAct ? `[data-fb-act="${active.dataset.fbAct}"]` : '') : '';
      ui.key = key; ui.cls = {}; ui.vis = null; ui.seed = '';
      root.innerHTML = shellHTML(v);
      root.onclick = onClick;
      root.onpointerdown = onPointerDown;
      if (over) root.querySelector('.wz.fb').insertAdjacentHTML('beforeend', resultHTML(v));
      if (had) root.querySelector(`${had}:enabled`)?.focus({ preventScroll: true });
    }
    toolbar(v);
    if (v.me >= 0) {
      const on = live();
      for (const b of root.querySelectorAll('[data-fb]')) if (b.disabled === on) b.disabled = !on;
      const n = v.players[v.me].incoming || 0;
      html($('.fb-wait'), '<i></i>'.repeat(Math.min(H, n)) + (n ? `<b>${n}</b>` : ''));
      draw();
    }
    drawOthers(v);
    const status = root.querySelector('.wz-status');
    const mineToFix = v.me >= 0 && !over && v.players[v.me].incoming;
    status.className = `wz-status ${v.myTurn && !ui.gated ? 'mine' : ''} ${mineToFix ? 'warn' : ''}`;
    status.innerHTML = `<span>${guidance(v)}</span>`;
    react(v);
    if (over) {
      letGo();
      // when play ends, focus moves to the result so a keyboard player is not left on a removed control
      if (!ui.overShown) { ui.overShown = true; root.querySelector('#fb-over-title')?.focus({ preventScroll: true }); }
    } else { ui.overShown = false; listen(); run(); }
  }

  // ------------------------------------------------------------------ hands: buttons, keys and fingers
  function doMove(name) {
    const op = OP[name] || name;
    if (op === 'drop-current') {
      const n = ui.L ? ui.L.count : -1;
      const ok = move(op);
      if (ok && ui.lockOnDrop && ui.L && ui.L.count === n) move(op); // a second drop locks it
      return ok;
    }
    return move(op);
  }
  /** Starts a move and, for the ones it helps, repeats it while the key or button stays down. */
  function press(id, name) {
    if (ui.held.has(id)) return;
    // the other way takes over while both are down
    if (name === 'left' || name === 'right') for (const h of ui.held.values()) if (h.name !== name && (h.name === 'left' || h.name === 'right')) { clearTimeout(h.timer); }
    const h = { name, timer: null };
    ui.held.set(id, h);
    doMove(name);
    if (!['left', 'right', 'soft'].includes(name)) return;
    const again = () => { doMove(name); h.timer = setTimeout(again, REPEAT_NEXT); };
    h.timer = setTimeout(again, name === 'soft' ? REPEAT_NEXT * 2 : REPEAT_FIRST);
  }
  function up(id) { const h = ui.held.get(id); if (h) { clearTimeout(h.timer); ui.held.delete(id); } }
  function letGo() { for (const id of [...ui.held.keys()]) up(id); ui.touch = null; }

  const KEYS = { ArrowLeft: 'left', ArrowRight: 'right', ArrowDown: 'soft', ArrowUp: 'turn', KeyX: 'turn', KeyZ: 'turn-back', ControlLeft: 'turn-back', ControlRight: 'turn-back', Space: 'drop', KeyC: 'hold', ShiftLeft: 'hold', ShiftRight: 'hold' };
  function onKey(e) {
    const name = KEYS[e.code];
    if (!name || !live() || e.altKey || e.metaKey || (e.ctrlKey && !/^Control/.test(e.code))) return;
    const t = e.target;
    if (t && t.closest && t.closest('input, textarea, select, [contenteditable], .chat, .tb-pop, [role="dialog"]')) return;
    if (document.querySelector('body > .overlay, #modal-overlay, .ht-overlay')) return;
    // Space presses the control the keyboard has walked to; everywhere else it drops the block
    if (e.code === 'Space' && t && t.closest && t.closest('button, a, [role="button"]') && t.matches(':focus-visible')) return;
    if (!/^(Control|Shift)/.test(e.code)) e.preventDefault();
    if (!e.repeat) press(e.code, name);
  }
  const onKeyUp = (e) => up(e.code);

  function onPointerDown(e) {
    const btn = e.target.closest('[data-fb]');
    if (e.button) return;
    if (btn && !btn.disabled) {
      e.preventDefault(); // the block moves on the press, and the button does not take the keyboard with it
      ui.pressed = btn.dataset.fb;
      press(`p${e.pointerId}`, btn.dataset.fb);
      return;
    }
    const well = e.target.closest('.fb-well.mine');
    if (!well || !live() || ui.touch) return;
    e.preventDefault();
    const box = well.getBoundingClientRect();
    ui.touch = { id: e.pointerId, x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, t0: perf(), cell: box.width / W, moved: false, axis: '', piece: ui.L.count, trail: [[perf(), e.clientX, e.clientY]] };
  }
  /** The finger's speed down the screen over the last moments, in pixels a millisecond. */
  function speed(g) {
    const last = g.trail[g.trail.length - 1], from = g.trail.find((p) => last[0] - p[0] < 90) || g.trail[0];
    return (last[2] - from[2]) / Math.max(12, last[0] - from[0]);
  }
  function onPointerMove(e) {
    const g = ui.touch;
    if (!g || e.pointerId !== g.id) return;
    g.trail.push([perf(), e.clientX, e.clientY]);
    if (g.trail.length > 12) g.trail.shift();
    if (!live()) return;
    if (ui.L.count !== g.piece) { // the block has locked under the finger: the next one starts from here
      Object.assign(g, { piece: ui.L.count, x: e.clientX, y: e.clientY, axis: '', moved: true });
      return;
    }
    const dx = e.clientX - g.x, dy = e.clientY - g.y;
    if (!g.axis && Math.hypot(e.clientX - g.x0, e.clientY - g.y0) > 9) { g.moved = true; g.axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y'; }
    const col = Math.max(18, g.cell);
    if (g.axis !== 'y' || Math.abs(dx) > col * 1.3) while (Math.abs(e.clientX - g.x) >= col) { const s = Math.sign(e.clientX - g.x); g.x += s * col; g.axis = 'x'; doMove(s < 0 ? 'left' : 'right'); }
    // a slow drag lowers the block a row at a time; a quick one waits for the finger to lift, and drops it
    if (g.axis === 'y' || dy > col * 1.6) {
      if (speed(g) < 0.75) while (e.clientY - g.y >= col) { g.y += col; g.axis = 'y'; g.slow = true; doMove('soft'); }
    }
  }
  function onPointerUp(e) {
    up(`p${e.pointerId}`);
    const g = ui.touch;
    if (!g || e.pointerId !== g.id) return;
    ui.touch = null;
    if (e.type === 'pointercancel' || !live()) return;
    g.trail.push([perf(), e.clientX, e.clientY]);
    const v = speed(g), dy = e.clientY - g.y0;
    if (!g.moved) { if (perf() - g.t0 < 350) doMove('turn'); return; }
    if (ui.L.count !== g.piece) return;
    if (g.axis === 'y' && v > 0.5 && dy > 24) doMove('drop');
    else if (g.axis === 'y' && v < -0.35 && dy < -28) doMove('hold');
  }

  function listen() {
    if (ui.listening) return;
    ui.listening = true;
    document.addEventListener('keydown', onKey);
    document.addEventListener('keyup', onKeyUp);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
    window.addEventListener('blur', letGo);
  }
  function release() {
    letGo();
    if (!ui.listening) return;
    ui.listening = false;
    document.removeEventListener('keydown', onKey);
    document.removeEventListener('keyup', onKeyUp);
    window.removeEventListener('pointermove', onPointerMove);
    window.removeEventListener('pointerup', onPointerUp);
    window.removeEventListener('pointercancel', onPointerUp);
    window.removeEventListener('blur', letGo);
  }

  function onClick(e) {
    const el = e.target.closest('[data-fb], [data-fb-act]');
    const ctx = ui.ctx;
    if (!el || !ctx || el.disabled) return;
    if (el.dataset.fbAct) {
      if (el.dataset.fbAct === 'again') ctx.rematch();
      else if (el.dataset.fbAct === 'leave') ctx.leave();
      else if (el.dataset.fbAct === 'rules') ctx.showRules();
      else if (el.dataset.fbAct === 'lockdrop') {
        ui.lockOnDrop = !ui.lockOnDrop;
        store.set('tv_fb_lockdrop', ui.lockOnDrop ? '1' : '0');
        el.setAttribute('aria-pressed', String(ui.lockOnDrop)); el.textContent = `Drop locks at once: ${ui.lockOnDrop ? 'on' : 'off'}`;
        ctx.toast(ui.lockOnDrop ? 'A dropped block now locks at once' : 'A dropped block can be moved again before it locks');
      }
      return;
    }
    // a press has already moved the block; a click without one comes from the keyboard or a screen reader
    const pressed = ui.pressed; ui.pressed = null;
    if (pressed === el.dataset.fb && e.detail !== 0) return;
    doMove(el.dataset.fb);
  }

  window.CardTable.register('fallingblocks', { render });
})();
