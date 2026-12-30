/* Snakes and Ladders table renderer. The rules and the board layout come from games/snakesladders/engine.js (the view carries them). */
(() => {
  'use strict';
  const gi = (name, cls) => (window.TvIcons && window.TvIcons.g ? window.TvIcons.g(name, cls) : ''); // a small piece or shape (public/icons.js), decoration only
  const { esc } = window.CardTable;
  const STEP_MS = 480, JUMP_MS = 1400; // slow enough to count every square; the server waits for the same times (games/snakesladders/engine.js)
  /** shown[i] is where player i's token is drawn right now; it walks square by square towards the real position. */
  const ui = { ctx: null, latest: null, root: null, roomCode: null, seq: null, rollSeq: null, tumble: false, shown: [], timer: null, animating: false, walker: -1, ride: 0, was: [] };
  const shownPos = (v, i) => (ui.shown[i] === undefined ? v.players[i].pos : ui.shown[i]);
  const PIPS = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };

  /** Centre of square n (1..100) in percent of the board; 0 is the start area below the bottom-left corner. Rows alternate direction. */
  function centre(n, slot = 0, count = 1) {
    if (n <= 0) return { x: 20 + slot * 9, y: 106 }; // the waiting tokens sit right of the 'Start' label
    const r = Math.floor((n - 1) / 10);
    const c0 = (n - 1) % 10;
    const c = r % 2 ? 9 - c0 : c0;
    return { x: c * 10 + 5, y: (9 - r) * 10 + 5 };
  }
  /** Tokens sharing a square stand in a small group, each a little smaller, so every one can be seen and told apart. */
  const GROUP = { 1: [[0, 0]], 2: [[-2.3, .5], [2.3, .5]], 3: [[-2.5, 1.6], [2.5, 1.6], [0, -1.8]], 4: [[-2.4, -1.6], [2.4, -1.6], [-2.4, 2], [2.4, 2]], 5: [[-2.9, -1.7], [0, -1.7], [2.9, -1.7], [-1.5, 2.1], [1.5, 2.1]], 6: [[-2.9, -1.7], [0, -1.7], [2.9, -1.7], [-2.9, 2.1], [0, 2.1], [2.9, 2.1]] };
  const SHRINK = { 1: 1, 2: .8, 3: .7, 4: .66, 5: .56, 6: .56 };
  /** Where each token stands now: [{ x, y, k }] in percent of the board and its size. A token on its way over a square does not push the others aside. */
  function spots(v) {
    const at = new Map(), walking = (i) => ui.animating && ui.walker === i;
    v.players.forEach((p, i) => { const n = shownPos(v, i); if (n > 0 && !walking(i)) at.set(n, [...(at.get(n) || []), i]); });
    return v.players.map((p, i) => {
      const n = shownPos(v, i), c = centre(n, i);
      if (n <= 0) return { ...c, k: .8 };
      const group = walking(i) ? [i] : at.get(n), [ox, oy] = GROUP[group.length][group.indexOf(i)];
      return { x: c.x + ox, y: c.y + oy, k: SHRINK[group.length] };
    });
  }
  const POWER = { shield: { icon: 'shield', name: 'Shield', say: 'a shield against your next snake' }, extra: { icon: 'dice', name: 'Roll again', say: 'another roll' }, swap: { icon: 'swap', name: 'Swap', say: 'swap places with the next player ahead' } };
  /** The three signs on power squares, drawn here so they read at any size. */
  const SIGN = {
    shield: '<path d="M12 2.500 20 5.500v6c0 5-3.400 8.400-8 10-4.600-1.600-8-5-8-10v-6z"/>',
    extra: '<path fill-rule="evenodd" d="M6 3.500h12A2.500 2.500 0 0 1 20.500 6v12a2.500 2.500 0 0 1-2.500 2.500H6A2.500 2.500 0 0 1 3.500 18V6A2.500 2.500 0 0 1 6 3.500zM8.200 6.500a1.700 1.700 0 1 0 0 3.400 1.700 1.700 0 0 0 0-3.400zm7.600 0a1.700 1.700 0 1 0 0 3.400 1.700 1.700 0 0 0 0-3.400zM12 10.300a1.700 1.700 0 1 0 0 3.400 1.700 1.700 0 0 0 0-3.400zm-3.800 3.800a1.700 1.700 0 1 0 0 3.400 1.700 1.700 0 0 0 0-3.400zm7.600 0a1.700 1.700 0 1 0 0 3.400 1.700 1.700 0 0 0 0-3.400z"/>',
    swap: '<path d="M15 3.500 21 8l-6 4.500v-3H4v-3h11zM9 11.500v3h11v3H9v3L3 16z"/>',
  };
  const sign = (kind, cls = '') => `<svg class="sl-sign ${kind} ${cls}" viewBox="0 0 24 24" aria-hidden="true"><g>${SIGN[kind]}</g></svg>`;

  function squares(v) {
    let out = '';
    for (let n = 100; n >= 1; n--) {
      const r = Math.floor((n - 1) / 10), c0 = (n - 1) % 10, c = r % 2 ? 9 - c0 : c0;
      const kind = v.power && v.power[n];
      out += `<div class="sl-sq ${(r + c) % 2 ? 'alt' : ''} ${n === 100 ? 'goal' : ''} ${kind ? `power ${kind}` : ''}" style="grid-row:${10 - r};grid-column:${c + 1}"${kind ? ` role="img" aria-label="Square ${n}: ${POWER[kind].say}" title="${POWER[kind].name}: ${POWER[kind].say}"` : ''}>${kind ? sign(kind) : ''}<i>${n === 100 ? gi('flag') : n}</i></div>`;
    }
    return out;
  }

  /** A wooden ladder: two rails with a lit edge, and painted rungs. */
  function ladderSVG(a, b, i) {
    const p = centre(a), q = centre(b);
    const dx = q.x - p.x, dy = q.y - p.y, len = Math.hypot(dx, dy) || 1;
    const ux = dx / len, uy = dy / len, nx = -uy * 1.9, ny = ux * 1.9, over = 1.6; // the rails run a little past the first and last rung
    const n = Math.max(2, Math.round(len / 5)), r = (v) => v.toFixed(2);
    const rail = (s) => `M${r(p.x + nx * s - ux * over)},${r(p.y + ny * s - uy * over)}L${r(q.x + nx * s + ux * over)},${r(q.y + ny * s + uy * over)}`;
    let rungs = '';
    for (let k = 0; k <= n; k++) { const t = k / n, x = p.x + dx * t, y = p.y + dy * t; rungs += `M${r(x + nx)},${r(y + ny)}L${r(x - nx)},${r(y - ny)}`; }
    const rails = rail(1) + rail(-1);
    return `<g class="sl-ladder ${['l1', 'l2', 'l3'][i % 3]}"><path class="rung-dk" d="${rungs}"/><path class="rung" d="${rungs}"/><path class="rail-dk" d="${rails}"/><path class="rail" d="${rails}"/><path class="rail-hi" d="${rails}"/></g>`;
  }
  /* A turned wooden snake, like the one on Home: a round lacquered body with painted rings, thin at the tail, and a round head
     seen from above with two eyes. The head sits on the square where the snake starts (the higher square), the tail on the
     square it slides to. */
  /** The line down the middle of a snake: a function of t, 0 at the tail and 1 at the head. The token rides the same line. */
  function snakeLine(head, tail, i) {
    const p = centre(head), q = centre(tail);
    const dx = p.x - q.x, dy = p.y - q.y, len = Math.hypot(dx, dy) || 1;
    const ux = dx / len, uy = dy / len, nx = -uy, ny = ux; // u: tail to head, n: its normal
    const waves = Math.max(1, Math.round(len / 20)) / 2 + 0.5, amp = Math.min(3.6, 1.4 + len / 18) * (i % 2 ? -1 : 1);
    const at = (t) => { const bend = Math.sin(t * waves * 2 * Math.PI) * amp * Math.min(1, (1 - t) * 4, 0.35 + t * 4); return [q.x + dx * t + nx * bend, q.y + dy * t + ny * bend]; };
    return { at, len };
  }
  function snakeSVG(head, tail, i) {
    const p = centre(head), { at, len } = snakeLine(head, tail, i);
    const N = Math.max(28, Math.round(len * 1.6)), C = Array.from({ length: N + 1 }, (_, k) => at(k / N));
    const w = (k) => 0.35 + 1.45 * Math.min(1, Math.pow(k / N, 0.55) * 1.15); // half the body's width: a thin tail that fills out soon
    const side = (k, s) => { const A = C[Math.max(0, k - 1)], B = C[Math.min(N, k + 1)], tx = B[0] - A[0], ty = B[1] - A[1], l = Math.hypot(tx, ty) || 1; return [C[k][0] - (ty / l) * w(k) * s, C[k][1] + (tx / l) * w(k) * s]; };
    const pt = (a) => `${a[0].toFixed(2)},${a[1].toFixed(2)}`;
    const L = [], R = [];
    for (let k = 0; k <= N; k++) { L.push(pt(side(k, 1))); R.push(pt(side(k, -1))); }
    const body = `M${L.join('L')}L${R.reverse().join('L')}Z`;
    let rings = '';
    const step = Math.max(3, Math.round(N / Math.max(3, len / 5.5)));
    for (let k = step; k < N - 3; k += step) { const a = side(k, 0.93), b = side(k, -0.93); rings += `M${pt(a)}L${pt(b)}`; }
    // the lit side is always the upper left, whichever way the body runs
    let sheen = '';
    for (let k = Math.round(N * 0.1); k <= N - 3; k++) { const a = side(k, 0.5), b = side(k, -0.5), c = a[0] + a[1] < b[0] + b[1] ? a : b; sheen += `${sheen ? 'L' : 'M'}${pt(c)}`; }
    const e = C[N - 2], hx = p.x - e[0], hy = p.y - e[1], ang = (Math.atan2(hy, hx) * 180) / Math.PI;
    const face = `<g transform="translate(${p.x.toFixed(2)} ${p.y.toFixed(2)}) rotate(${ang.toFixed(1)})"><path class="tongue" d="M3 0H5.2M5.1 0L6.2 -.7M5.1 0L6.2 .7"/><ellipse class="head" cx=".6" rx="3.1" ry="2.55"/><ellipse class="shine" cx="-.2" cy="-1.1" rx="1.3" ry=".5"/>`
      + '<circle class="eye" cx="1.5" cy="-1.35" r=".95"/><circle class="eye" cx="1.5" cy="1.35" r=".95"/><circle class="pupil" cx="1.8" cy="-1.35" r=".48"/><circle class="pupil" cx="1.8" cy="1.35" r=".48"/></g>';
    return `<g class="sl-snake ${['sl-s1', 'sl-s2', 'sl-s3', 'sl-s4'][i % 4]}"><path class="body" d="${body}"/><path class="rings" d="${rings}"/><path class="sheen" d="${sheen}"/>${face}</g>`;
  }

  function board(v) {
    const lad = Object.entries(v.ladders).map(([a, b], i) => ladderSVG(+a, +b, i)).join('');
    const snk = Object.entries(v.snakes).map(([a, b], i) => snakeSVG(+a, +b, i)).join('');
    const stand = spots(v);
    const tokens = v.players.map((p, i) => {
      const n = shownPos(v, i), s = stand[i], turn = i === v.turn && v.phase !== 'gameOver';
      return `<span data-i="${i}" class="sl-token ${p.color} ${i === v.me ? 'me' : ''} ${turn ? 'turn' : ''}" style="left:${s.x}%;top:${s.y}%;--k:${s.k}" role="img" aria-label="${esc(p.name)} on ${n ? 'square ' + n : 'the start'}">${p.shield ? sign('shield', 'held') : ''}</span>`;
    }).join('');
    return `<div class="sl-board-wrap"><div class="sl-board ${esc((v.options && v.options.board) || 'classic')}" role="group" aria-label="Board, 100 squares"><div class="sl-grid">${squares(v)}</div>
      <svg class="sl-art" viewBox="0 0 100 100" aria-hidden="true">${lad}${snk}</svg>${tokens}<span class="sl-start-label">Start</span></div></div>`;
  }

  function die(v, tumble) {
    const d = v.lastRoll ? v.lastRoll.dice : 0;
    const pips = d ? PIPS[d].map((k) => `<i style="grid-area:${Math.floor(k / 3) + 1}/${(k % 3) + 1}"></i>`).join('') : '<b>?</b>';
    return `<div class="sl-die ${tumble ? 'tumble' : ''} ${d ? '' : 'blank'}" aria-hidden="true">${pips}</div>`;
  }

  function guidance(v) {
    if (ui.animating && v.lastRoll) return `${esc(v.players[v.lastRoll.by].name)} rolled a ${v.lastRoll.dice}`;
    if (v.phase === 'gameOver') return v.winner >= 0 ? `${esc(v.players[v.winner].name)} reached 100` : 'Game over';
    if (v.me < 0) return `Watching: ${esc(v.players[v.turn].name)} is rolling`;
    return v.myTurn ? 'Your turn: roll the dice' : `${esc(v.players[v.turn].name)} is rolling`;
  }

  /** What just happened, in one line. It stands in the roll panel, which keeps its height, so the words never move the board. */
  function feedback(v) {
    const last = (v.log || []).slice(-1)[0];
    if (ui.animating && v.lastRoll) return `<div class="sl-feedback" role="status"><b>${esc(v.players[v.lastRoll.by].name)} rolled a ${v.lastRoll.dice}…</b></div>`;
    if (!last) return `<div class="sl-feedback start"><b>Roll to start. First to square 100 wins.</b></div>`;
    return `<div class="sl-feedback ${esc(last.kind || '')}" role="status"><b>${esc(last.by)} ${esc(last.card).replace(/^rolled a \d(?: and |, )/, '<span class="sl-rolled">$&</span>')}</b></div>`;
  }

  function players(v) {
    const lead = window.CardTable.pt.leaderOf(v.players.length, (k) => shownPos(v, k)) ;
    return `<ol class="sl-players">${v.players.map((p, i) => `<li data-vid="${esc(p.id)}" data-pid="${esc(p.id)}" class="${i === v.turn && v.phase !== 'gameOver' ? 'on' : ''} ${i === v.me ? 'you' : ''}"><span class="sl-dot ${p.color}" aria-hidden="true"></span><span class="sl-pname">${i === lead && v.phase !== 'gameOver' ? `<span class="crown" title="In the lead">${gi('crown')}</span> ` : ''}${esc(p.name)}${i === v.me ? ' <small>(you)</small>' : ''}</span>${p.shield ? `<span class="sl-held" title="Holds a shield">${sign('shield')}<span class="sr-only">holds a shield</span></span>` : ''}<span class="sl-pos">${shownPos(v, i) ? `<span class="sl-w">Square </span>${shownPos(v, i)}` : 'Start'}</span></li>`).join('')}</ol>`;
  }

  function panel(v, tumble) {
    const roll = v.me >= 0 && v.phase !== 'gameOver'
      ? `<button type="button" class="btn big sl-roll" data-sl="roll" ${v.canRoll && !ui.animating ? '' : 'disabled'}>${v.canRoll ? (ui.animating ? 'Moving…' : 'Roll the dice') : 'Waiting for ' + esc(v.players[v.turn].name)}</button>` : '';
    return `<div class="sl-panel">${die(v, tumble)}<div class="sl-panel-copy">${feedback(v)}<small>${v.options.sixAgain ? 'A six rolls again.' : 'One roll per turn.'}${v.options.exactFinish ? ' Land on 100 exactly.' : ''}</small></div>${roll}</div>`;
  }

  function overlay(v) {
    if (v.phase !== 'gameOver' || ui.animating) return '';
    const rows = (v.placings || []).map((i, k) => `<li class="${i === v.winner ? 'win' : ''}"><span>${k === 0 ? gi('trophy') + ' ' : (1 + v.players.filter((p, j) => j === v.winner || p.pos > v.players[i].pos).length) + '. '}<b>${esc(v.players[i].name)}${i === v.me ? ' (you)' : ''}</b></span><span>${v.players[i].pos === 100 ? 'Finished' : 'Square ' + (v.players[i].pos || 'start')}</span></li>`).join('');
    const title = v.me >= 0 ? (v.winner === v.me ? 'You won!' : 'Game over') : 'Game over';
    return `<div class="overlay"><div class="sheet"><h2>${title}</h2><p class="hint" style="text-align:left">${esc(v.players[v.winner].name)} reached square 100 first.</p>
      <ol class="sl-final">${rows}</ol>
      <div class="row" style="margin-top:12px">${ui.ctx.isHost ? '<button class="btn" data-sl="again">Play again</button>' : '<span class="hint">Waiting for the host to start another game</span>'}<button class="btn ghost" data-sl="leave">Leave table</button></div></div></div>`;
  }

  /** Move the existing token elements (no rebuild) so the CSS transition glides them one square at a time. */
  function placeTokens() {
    const v = ui.latest;
    if (!v || !ui.root) return;
    const stand = spots(v);
    ui.root.querySelectorAll('.sl-token').forEach((el) => {
      const s = stand[Number(el.dataset.i)];
      const moved = el.style.left !== s.x + '%' || el.style.top !== s.y + '%';
      el.style.left = s.x + '%'; el.style.top = s.y + '%'; el.style.setProperty('--k', s.k);
      if (moved && Number(el.dataset.i) === ui.walker && !ui.root.querySelector('.sl-jumping')) { el.classList.remove('sl-step'); void el.offsetWidth; el.classList.add('sl-step'); }
    });
  }
  /**
   * The ride: the token follows the snake's own curve down, or the ladder rung by rung up. Only its left and top are written, frame by
   * frame, and the timer of the walk puts it on its last square whatever happens to the frames, so it can never be lost on the way.
   */
  function ride(i, from, to, ms) {
    const v = ui.latest, snakes = Object.keys(v.snakes).map(Number), k = snakes.indexOf(from);
    const line = k >= 0 && v.snakes[from] === to ? snakeLine(from, to, k).at : null;
    const a = centre(from), b = centre(to), t0 = performance.now(), run = ++ui.ride;
    const frame = () => {
      const el = ui.root && ui.root.querySelector(`.sl-token[data-i="${i}"]`);
      if (run !== ui.ride || !el || !ui.animating) return;
      const t = Math.min(1, (performance.now() - t0) / (ms - 120));
      let x, y;
      if (line) { const e = t * t * (3 - 2 * t); [x, y] = line(1 - e); } // slow off the head, slow at the tail
      else { const n = Math.max(3, Math.round(Math.hypot(b.x - a.x, b.y - a.y) / 5)), s = t * n, f = s - Math.floor(s), e = Math.min(1, (Math.floor(s) + Math.min(1, f * 1.6)) / n); x = a.x + (b.x - a.x) * e; y = a.y + (b.y - a.y) * e; }
      el.classList.add('riding'); // no glide of its own: every frame says where it is
      el.style.left = x + '%'; el.style.top = y + '%';
      if (t < 1) requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }
  function stopAnimation() { clearTimeout(ui.timer); ui.timer = null; ui.animating = false; ui.walker = -1; ui.ride++; ui.shown = []; }
  /** Walk the token from where it was to where the dice sent it, then slide any ladder or snake. */
  function animate(e) {
    const path = [];
    for (let n = e.from + 1; n <= (e.landed || e.from); n++) path.push({ n, ms: STEP_MS });
    if (e.landed !== undefined && e.to !== e.landed) path.push({ n: e.to, ms: JUMP_MS, from: e.landed, swap: e.swap || null });
    stopAnimation();
    const snd = window.CardTable.sound;
    if (snd) snd.play('dice'); // the die is thrown even when the token cannot move (an overshoot at the end)
    if (!path.length) return;
    ui.animating = true; ui.walker = e.by; ui.shown[e.by] = e.from;
    if (e.swap) ui.shown[e.swap.with] = e.swap.at; // the other token waits on its square until the swap
    const next = () => {
      const step = path.shift();
      // finish through the app's rerender, so the app-level chrome (settings chip, toolbar) is rebuilt too
      if (!step) { stopAnimation(); if (ui.ctx && ui.latest) ui.ctx.rerender(); return; }
      // the table can be replaced mid-walk (the player left, or the app redrew the screen): stop instead of throwing,
      // which would leave ui.animating set and the Roll button disabled as "Moving…"
      const board = ui.root && ui.root.querySelector('.sl');
      if (!board) { stopAnimation(); return; }
      board.classList.toggle('sl-jumping', step.ms === JUMP_MS);
      ui.shown[e.by] = step.n;
      if (step.swap) ui.shown[step.swap.with] = step.from;
      if (step.ms === JUMP_MS && !step.swap) ride(e.by, step.from, step.n, JUMP_MS); else placeTokens();
      if (snd && step.ms === STEP_MS) snd.play('card');
      if (snd && step.ms === JUMP_MS) snd.play(step.n > step.from ? 'collect' : 'fall');
      ui.timer = setTimeout(next, step.ms + (path.length ? 0 : 500)); // a beat after the last square before the turn moves on
    };
    ui.timer = setTimeout(next, 450); // let the die tumble first
  }

  /** How long the walk of a roll takes on this screen: the end of the game waits for it. */
  const walkMs = (e) => (!ui.animating || !e || e.landed === undefined ? 0 : 450 + (e.landed - e.from) * STEP_MS + (e.to !== e.landed ? JUMP_MS : 0));
  function react(v) {
    const e = v.event;
    const snd = window.CardTable.sound;
    if (ui.seq === null) { ui.seq = e ? e.seq : 0; ui.rollSeq = v.lastRoll ? v.lastRoll.seq : 0; return; } // first render (page load or reconnect): no replay
    const newRoll = v.lastRoll && v.lastRoll.seq !== ui.rollSeq;
    ui.tumble = Boolean(v.lastRoll && v.lastRoll.seq !== ui.rollSeq);
    ui.rollSeq = v.lastRoll ? v.lastRoll.seq : 0;
    if (newRoll && v.lastRoll.from !== undefined && !(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches)) animate(v.lastRoll);
    if (!e || e.seq === ui.seq) return;
    ui.seq = e.seq;
    if (!snd) return;
    const last = (v.log || []).slice(-1)[0];
    if (v.phase === 'gameOver') setTimeout(() => snd.play(v.winner === v.me ? 'win' : 'lose'), walkMs(v.lastRoll));
    else if (!ui.animating) snd.play(last && last.kind === 'ladder' ? 'collect' : 'card');
  }

  function render(root, v, ctx) {
    ui.ctx = ctx;
    ui.latest = v; ui.root = root;
    const roomCode = ctx.room && ctx.room.code;
    if (ui.roomCode !== roomCode) {
      stopAnimation();
      ui.roomCode = roomCode;
      ui.seq = null; ui.rollSeq = null; ui.tumble = false;
    }
    react(v);
    root.innerHTML = `
    <div class="wz sl">
      <div class="wz-top">
        <div class="wz-round"><b>Snakes and Ladders</b></div>
        ${CardTable.toolbarSeed('<button class="btn ghost small" data-sl="rules">Rules</button>', 'sl')}
      </div>
      <div class="wz-status ${v.myTurn && v.phase !== 'gameOver' ? 'mine' : ''}"><span>${guidance(v)}</span></div>
      <div class="sl-layout"><main class="sl-play">${board(v)}</main><aside class="sl-side">${panel(v, ui.tumble)}${players(v)}</aside></div>
      ${overlay(v)}
    </div>`;
    root.onclick = onClick;
  }

  function onClick(e) {
    const el = e.target.closest('[data-sl]');
    const v = ui.latest, ctx = ui.ctx;
    if (!el || !v || !ctx || el.disabled) return;
    switch (el.dataset.sl) {
      case 'roll': if (v.canRoll && !ui.animating) ctx.act({ type: 'roll' }); break;
      case 'rules': ctx.showRules(); break;
      case 'again': ctx.rematch(); break;
      case 'leave': ctx.leave(); break;
    }
  }

  window.CardTable.register('snakesladders', { render });
})();
