/* Snakes and Ladders table renderer. The rules and the board layout come from games/snakesladders/engine.js (the view carries them). */
(() => {
  'use strict';
  const gi = (name, cls) => (window.TvIcons && window.TvIcons.g ? window.TvIcons.g(name, cls) : ''); // a small piece or shape (public/icons.js), decoration only
  const { esc } = window.CardTable;
  const STEP_MS = 480, JUMP_MS = 1400; // slow enough to count every square; the server waits for the same times (games/snakesladders/engine.js)
  /** shown[i] is where player i's token is drawn right now; it walks square by square towards the real position. */
  const ui = { ctx: null, latest: null, root: null, roomCode: null, seq: null, rollSeq: null, tumble: false, shown: [], timer: null, animating: false };
  const shownPos = (v, i) => (ui.shown[i] === undefined ? v.players[i].pos : ui.shown[i]);
  const HEX = { red: '#e5484d', blue: '#3b82f6', green: '#22a35a', yellow: '#e8b923', orange: '#f97316', purple: '#a855f7' };
  const PIPS = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };

  /** Centre of square n (1..100) in percent of the board; 0 is the start area below the bottom-left corner. Rows alternate direction. */
  function centre(n, slot = 0, count = 1) {
    if (n <= 0) return { x: 20 + slot * 9, y: 106 }; // the waiting tokens sit right of the 'Start' label
    const r = Math.floor((n - 1) / 10);
    const c0 = (n - 1) % 10;
    const c = r % 2 ? 9 - c0 : c0;
    return { x: c * 10 + 5, y: (9 - r) * 10 + 5 };
  }
  /** Tokens sharing a square are spread in a small ring so none is hidden. */
  function offset(slot, count) {
    if (count <= 1) return [0, 0];
    const a = (slot / count) * Math.PI * 2 - Math.PI / 2;
    const r = count > 4 ? 3.2 : 2.6; // six tokens need a wider ring so none sits on another
    return [Math.cos(a) * r, Math.sin(a) * r];
  }

  function squares() {
    let out = '';
    for (let n = 100; n >= 1; n--) {
      const r = Math.floor((n - 1) / 10), c0 = (n - 1) % 10, c = r % 2 ? 9 - c0 : c0;
      out += `<div class="sl-sq ${(r + c) % 2 ? 'alt' : ''} ${n === 100 ? 'goal' : ''}" style="grid-row:${10 - r};grid-column:${c + 1}"><i>${n === 100 ? gi('flag') : n}</i></div>`;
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
  function snakeSVG(head, tail, i) {
    const p = centre(head), q = centre(tail);
    const dx = p.x - q.x, dy = p.y - q.y, len = Math.hypot(dx, dy) || 1;
    const ux = dx / len, uy = dy / len, nx = -uy, ny = ux; // u: tail to head, n: its normal
    const waves = Math.max(1, Math.round(len / 20)) / 2 + 0.5, amp = Math.min(3.6, 1.4 + len / 18) * (i % 2 ? -1 : 1);
    const at = (t) => { const bend = Math.sin(t * waves * 2 * Math.PI) * amp * Math.min(1, (1 - t) * 4, 0.35 + t * 4); return [q.x + dx * t + nx * bend, q.y + dy * t + ny * bend]; };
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
    const pos = (i) => shownPos(v, i);
    const at = new Map();
    v.players.forEach((p, i) => at.set(pos(i), [...(at.get(pos(i)) || []), i]));
    const tokens = v.players.map((p, i) => {
      const group = at.get(pos(i));
      const slot = group.indexOf(i);
      const c = centre(pos(i), i);
      const [ox, oy] = pos(i) > 0 ? offset(slot, group.length) : [0, 0];
      const turn = i === v.turn && v.phase !== 'gameOver';
      return `<span data-i="${i}" class="sl-token ${p.color} ${i === v.me ? 'me' : ''} ${turn ? 'turn' : ''}" style="left:${c.x + ox}%;top:${c.y + oy}%" role="img" aria-label="${esc(p.name)} on ${pos(i) ? 'square ' + pos(i) : 'the start'}"></span>`;
    }).join('');
    return `<div class="sl-board-wrap"><div class="sl-board" role="group" aria-label="Board, 100 squares"><div class="sl-grid">${squares()}</div>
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

  function feedback(v) {
    const last = (v.log || []).slice(-1)[0];
    if (ui.animating && v.lastRoll) return `<div class="sl-feedback" role="status"><span>${gi('die')}</span><b>${esc(v.players[v.lastRoll.by].name)} rolled a ${v.lastRoll.dice}…</b></div>`;
    if (!last) return `<div class="sl-feedback start"><span>${gi('die')}</span><b>Roll to start. First to square 100 wins.</b></div>`;
    const icon = gi({ ladder: 'ladder', snake: 'snake', miss: 'skip', win: 'trophy' }[last.kind] || 'die');
    return `<div class="sl-feedback ${esc(last.kind || '')}" role="status"><span>${icon}</span><b>${esc(last.by)} ${esc(last.card)}</b></div>`;
  }

  function players(v) {
    const lead = window.CardTable.pt.leaderOf(v.players.length, (k) => shownPos(v, k)) ;
    return `<ol class="sl-players">${v.players.map((p, i) => `<li data-vid="${esc(p.id)}" data-pid="${esc(p.id)}" class="${i === v.turn && v.phase !== 'gameOver' ? 'on' : ''} ${i === v.me ? 'you' : ''}"><span class="sl-dot ${p.color}" aria-hidden="true"></span><span class="sl-pname">${i === lead && v.phase !== 'gameOver' ? `<span class="crown" title="In the lead">${gi('crown')}</span> ` : ''}${esc(p.name)}${i === v.me ? ' <small>(you)</small>' : ''}</span><span class="sl-pos">${p.pos ? 'Square ' + p.pos : 'Start'}</span></li>`).join('')}</ol>`;
  }

  function panel(v, tumble) {
    const roll = v.me >= 0 && v.phase !== 'gameOver'
      ? `<button type="button" class="btn big sl-roll" data-sl="roll" ${v.canRoll && !ui.animating ? '' : 'disabled'}>${v.canRoll ? (ui.animating ? 'Moving…' : 'Roll the dice') : 'Waiting for ' + esc(v.players[v.turn].name)}</button>` : '';
    return `<div class="sl-panel">${die(v, tumble)}<div class="sl-panel-copy">${v.lastRoll ? `<b>${esc(v.players[v.lastRoll.by].name)} rolled a ${v.lastRoll.dice}</b>` : '<b>No rolls yet</b>'}<small>${v.options.sixAgain ? 'A six rolls again.' : 'One roll per turn.'}${v.options.exactFinish ? ' Land on 100 exactly.' : ''}</small></div>${roll}</div>`;
  }

  function overlay(v) {
    if (v.phase !== 'gameOver' || ui.animating) return '';
    const rows = (v.placings || []).map((i, k) => `<li class="${i === v.winner ? 'win' : ''}"><span>${k === 0 ? gi('trophy') + ' ' : (k + 1) + '. '}<b>${esc(v.players[i].name)}${i === v.me ? ' (you)' : ''}</b></span><span>${v.players[i].pos === 100 ? 'Finished' : 'Square ' + (v.players[i].pos || 'start')}</span></li>`).join('');
    const title = v.me >= 0 ? (v.winner === v.me ? 'You won!' : 'Game over') : 'Game over';
    return `<div class="overlay"><div class="sheet"><h2>${title}</h2><p class="hint" style="text-align:left">${esc(v.players[v.winner].name)} reached square 100 first.</p>
      <ol class="sl-final">${rows}</ol>
      <div class="row" style="margin-top:12px">${ui.ctx.isHost ? '<button class="btn" data-sl="again">Play again</button>' : '<span class="hint">Waiting for the host to start another game</span>'}<button class="btn ghost" data-sl="leave">Leave table</button></div></div></div>`;
  }

  /** Move the existing token elements (no rebuild) so the CSS transition glides them one square at a time. */
  function placeTokens() {
    const v = ui.latest;
    if (!v || !ui.root) return;
    const at = new Map();
    v.players.forEach((p, i) => at.set(shownPos(v, i), [...(at.get(shownPos(v, i)) || []), i]));
    ui.root.querySelectorAll('.sl-token').forEach((el) => {
      const i = Number(el.dataset.i), n = shownPos(v, i), group = at.get(n);
      const c = centre(n, i);
      const [ox, oy] = n > 0 ? offset(group.indexOf(i), group.length) : [0, 0];
      const moved = el.style.left !== (c.x + ox) + '%' || el.style.top !== (c.y + oy) + '%';
      el.style.left = (c.x + ox) + '%'; el.style.top = (c.y + oy) + '%';
      if (moved && !ui.root.querySelector('.sl-jumping')) { el.classList.remove('hop'); void el.offsetWidth; el.classList.add('hop'); }
    });
  }
  function stopAnimation() { clearTimeout(ui.timer); ui.timer = null; ui.animating = false; ui.shown = []; }
  /** Walk the token from where it was to where the dice sent it, then slide any ladder or snake. */
  function animate(e) {
    const path = [];
    for (let n = e.from + 1; n <= (e.landed || e.from); n++) path.push({ n, ms: STEP_MS });
    if (e.landed !== undefined && e.to !== e.landed) path.push({ n: e.to, ms: JUMP_MS });
    stopAnimation();
    const snd = window.CardTable.sound;
    if (snd) snd.play('dice'); // the die is thrown even when the token cannot move (an overshoot at the end)
    if (!path.length) return;
    ui.animating = true; ui.shown[e.by] = e.from;
    const next = () => {
      const step = path.shift();
      // finish through the app's rerender, so the app-level chrome (settings chip, toolbar) is rebuilt too
      if (!step) { stopAnimation(); if (ui.ctx && ui.latest) ui.ctx.rerender(); return; }
      // the table can be replaced mid-walk (the player left, or the app redrew the screen): stop instead of throwing,
      // which would leave ui.animating set and the Roll button disabled as "Moving…"
      const board = ui.root && ui.root.querySelector('.sl');
      if (!board) { stopAnimation(); return; }
      board.classList.toggle('sl-jumping', step.ms === JUMP_MS);
      ui.shown[e.by] = step.n; placeTokens();
      if (snd && step.ms === STEP_MS) snd.play('card');
      ui.timer = setTimeout(next, step.ms + (path.length ? 0 : 500)); // a beat after the last square before the turn moves on
    };
    ui.timer = setTimeout(next, 450); // let the die tumble first
  }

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
    if (v.phase === 'gameOver') snd.play(v.winner === v.me ? 'win' : 'lose');
    else if (last && last.kind === 'ladder') snd.play('collect');
    else snd.play('card');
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
      ${feedback(v)}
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
