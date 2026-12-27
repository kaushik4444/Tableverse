/* Bowling (games/bowling): the lane as SVG, rolling by swiping up the lane, the scorecard and the replay of each roll.
 * Styles in bowling.css.
 *
 * The server decides every roll. The client sends { x, angle, power, hook, seq } and plays back what the server returns
 * (the shot in the view): it never works out which pins fall. The lane geometry and timing come from the view (v.lane,
 * v.timing), so the preview line and the replay use the server's numbers.
 *
 * A swipe: press on the lane, drag forward, let go. The direction is the angle, the length the power, and a curve in the
 * swipe the hook. Letting go close to where you pressed cancels. The position slider, the sliders in "Sliders and Roll
 * button" and the Roll button do the same without a pointer. */
(() => {
  'use strict';
  const { esc } = window.CardTable;
  const W = 60, H = 165, CX = 30, SP = 12; // the lane in SVG units (about one unit per inch): centre, and one pin spacing
  const HEAD_Y = 62, BALL_Y = 146, FOUL_Y = 156;
  const CANCEL_PX = 24;          // a swipe shorter than this is a cancel
  const MIN_POWER = 0.1;
  const FULL_SWIPE = 0.5;        // a swipe this fraction of the lane's height is full power
  const FULL_ANGLE = 20;         // degrees of swipe that mean a full angle
  const FULL_CURVE = 0.2;        // the sideways bend, as a fraction of the swipe length, that means full hook
  const ui = { ctx: null, v: null, root: null, seq: null, anim: null, animTable: null, drag: null, sentSeq: null, sentTimer: null, note: '',
    aim: { x: 0, angle: 0, power: 0.75, hook: 0 } };

  const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
  const reduced = () => !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const px = (sp) => CX + sp * SP;
  const pinXY = (v, i) => [px(v.lane.pins[i][0]), HEAD_Y - v.lane.pins[i][1] * SP];
  const f = (n) => Math.round(n * 100) / 100;

  // ---- the path of a ball (the same formula as games/bowling/model.js trajectory, with the numbers from the view) ----

  function hookShiftOf(v, a) { return a.hook * v.lane.hookMax * (1 - 0.5 * a.power); }
  /** The lateral position (in pin spacings) of a ball at progress p (0 at the foul line, 1 at the head pin). */
  function lateral(v, a, p, entry) {
    const start = a.x * v.lane.half, slope = a.angle * v.lane.maxSlope * v.lane.dist, hs = hookShiftOf(v, a);
    const end = entry === undefined ? start + slope + hs : entry;
    return start + (end - start - hs) * p + hs * p ** 3;
  }
  const gutterAt = (v, sp) => Math.abs(sp) > v.lane.half;

  function previewHTML(v) {
    const pts = [];
    let bad = false;
    for (let i = 0; i <= 12; i++) {
      const p = i / 12, sp = lateral(v, ui.aim, p);
      if (gutterAt(v, sp)) bad = true;
      pts.push(`${f(px(sp))},${f(BALL_Y + (HEAD_Y - BALL_Y) * p)}`);
    }
    return `<polyline class="bw-preview${bad ? ' bad' : ''}" points="${pts.join(' ')}"/>`;
  }

  // ---- drawing ----

  function laneHTML(v, standing, downs) {
    const boards = [];
    for (let i = 1; i < 10; i++) { const x = 9.25 + (41.5 * i) / 10; boards.push(`<line x1="${f(x)}" y1="0" x2="${f(x)}" y2="${FOUL_Y}"/>`); }
    const arrows = [];
    for (let i = 0; i < 7; i++) { const x = 9.25 + (41.5 * (i + 1.5)) / 10 + (i - 3) * 0.0; const y = 116 - (3 - Math.abs(i - 3)) * 7; arrows.push(`<path d="M${f(x)} ${y - 6} l2.2 6 h-4.4 z"/>`); }
    const pins = v.lane.pins.map((_, i) => {
      const [x, y] = pinXY(v, i);
      const up = standing.includes(i) && !downs.has(i);
      return `<g class="bw-pin${up ? '' : ' down'}" data-pin="${i}" transform="translate(${f(x)} ${f(y)})"><ellipse class="bw-pin-shade" cx="1.2" cy="0.6" rx="3.4" ry="1.5"/><image href="/pieces/pin.webp" x="-3.1" y="-16" width="6.2" height="17.5"/></g>`;
    }).reverse().join(''); // the back row first, so the head pin stands in front
    const ballX = px(ui.aim.x * v.lane.half);
    const live = !ui.anim && v.phase === 'playing' && v.myTurn;
    return `<svg class="bw-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="The bowling lane, pins at the far end" preserveAspectRatio="xMidYMid meet">
      <defs><pattern id="bw-ball-art" width="1" height="1" patternContentUnits="objectBoundingBox"><image href="/pieces/kit/ball.webp" width="1" height="1"/></pattern></defs>
      <rect class="bw-gutter" x="4.75" y="0" width="50.5" height="${FOUL_Y}"/>
      <rect class="bw-lane" x="9.25" y="0" width="41.5" height="${FOUL_Y}"/>
      <g class="bw-boards">${boards.join('')}</g>
      <g class="bw-arrows">${arrows.join('')}</g>
      <rect class="bw-deck" x="9.25" y="14" width="41.5" height="40"/>
      <line class="bw-foul" x1="9.25" y1="${FOUL_Y}" x2="50.75" y2="${FOUL_Y}"/>
      <g class="bw-pins">${pins}</g>
      ${live ? previewHTML(v) : ''}
      <circle class="bw-ball${live ? ' mine' : ''}" data-bw-ball cx="${f(ballX)}" cy="${BALL_Y}" r="4.25"/>
    </svg>`;
  }

  const cellHTML = (fr, i) => {
    const marks = (fr.marks || []).map((m) => `<i>${esc(m)}</i>`).join('');
    return `<td class="bw-fr${fr.done ? ' done' : ''}"><span class="bw-marks">${marks}</span><b>${fr.score === null || fr.score === undefined ? '' : fr.score}</b></td>`;
  };

  function scorecardHTML(v) {
    const head = Array.from({ length: 10 }, (_, i) => `<th scope="col">${i + 1}</th>`).join('');
    const rows = v.players.map((p, seat) => {
      const card = v.cards[seat];
      const turn = v.phase === 'playing' && v.turn === seat;
      const won = v.phase === 'gameOver' && v.winners && v.winners.includes(seat);
      return `<tr class="${turn ? 'turn' : ''}${won ? ' won' : ''}"><th scope="row" class="bw-name">${esc(p.name)}${seat === v.me ? ' <small>(you)</small>' : ''}</th>${card.frames.map(cellHTML).join('')}<td class="bw-total"><b>${card.total}</b></td></tr>`;
    }).join('');
    return `<div class="bw-card" role="region" aria-label="Scorecard" tabindex="0"><table class="bw-table"><thead><tr><th scope="col"><span class="sr-only">Player</span></th>${head}<th scope="col">Total</th></tr></thead><tbody>${rows}</tbody></table></div>`;
  }

  const shotNote = (v) => {
    const s = v.shot;
    if (!s) return '';
    const who = v.players[s.seat] ? v.players[s.seat].name : '';
    const what = s.strike ? 'Strike!' : s.spare ? 'Spare!' : s.gutter ? 'Gutter ball' : s.count === 0 ? 'No pins' : `${s.count} ${s.count === 1 ? 'pin' : 'pins'}`;
    return `${who}: ${what}`;
  };

  function canAim() {
    const v = ui.v;
    return !!(v && v.phase === 'playing' && v.myTurn && !ui.anim && ui.sentSeq !== v.seq);
  }

  function guidance(v) {
    if (v.phase === 'gameOver') return esc(endText(v));
    if (ui.anim) return 'Rolling…';
    const turnName = esc(v.players[v.turn].name);
    if (v.me < 0) return `Watching: ${turnName} to roll`;
    if (!v.myTurn) return `${turnName} is rolling (frame ${v.frame}, ball ${v.ball})`;
    if (ui.sentSeq === v.seq) return 'Rolling…';
    return `Your turn, frame ${v.frame}, ball ${v.ball}: swipe up the lane to roll`;
  }

  function endText(v) {
    const names = (v.winners || []).map((i) => v.players[i].name);
    if (v.draw) return 'A draw: everyone finished level';
    if (names.length > 1) return `${names.join(' and ')} share the win`;
    return `${names[0] || 'Someone'} won with ${v.cards[v.winners[0]].total}`;
  }

  function controlsHTML(v) {
    const on = canAim();
    const dis = on ? '' : ' disabled';
    const a = ui.aim;
    const row = (key, label, min, max, step, val, fmt) => `<label class="bw-row"><span>${label}</span><input type="range" data-bw="${key}" min="${min}" max="${max}" step="${step}" value="${val}"${dis} aria-valuetext="${esc(fmt)}"><output data-out="${key}">${esc(fmt)}</output></label>`;
    return `<div class="bw-controls">
      <label class="bw-row bw-pos"><span>Position</span><input type="range" data-bw="x" min="-100" max="100" step="1" value="${Math.round(a.x * 100)}"${dis} aria-label="Starting position on the lane"><output data-out="x">${fmtOf('x')}</output></label>
      <p class="hint bw-note" aria-live="polite">${esc(ui.note || (v.shot && !ui.anim ? shotNote(v) : ''))}</p>
      <details class="bw-more"><summary>Sliders and Roll button</summary>
        ${row('angle', 'Angle', -100, 100, 1, Math.round(a.angle * 100), fmtOf('angle'))}
        ${row('power', 'Power', 0, 100, 1, Math.round(a.power * 100), fmtOf('power'))}
        ${row('hook', 'Hook', -100, 100, 1, Math.round(a.hook * 100), fmtOf('hook'))}
      </details>
      <button class="btn bw-roll" data-bw-roll${dis}>Roll</button>
    </div>`;
  }

  function fmtOf(key) {
    const a = ui.aim;
    if (key === 'x') return a.x < -0.02 ? `${Math.round(-a.x * 100)}% left` : a.x > 0.02 ? `${Math.round(a.x * 100)}% right` : 'centre';
    if (key === 'angle') return a.angle < -0.02 ? `${Math.round(-a.angle * 100)}% left` : a.angle > 0.02 ? `${Math.round(a.angle * 100)}% right` : 'straight';
    if (key === 'power') return `${Math.round(a.power * 100)}%`;
    return a.hook < -0.02 ? `${Math.round(-a.hook * 100)}% curve left` : a.hook > 0.02 ? `${Math.round(a.hook * 100)}% curve right` : 'no hook';
  }

  function overlayHTML(v) {
    if (v.phase !== 'gameOver' || ui.anim) return '';
    const mine = v.me >= 0 && v.winners && v.winners.includes(v.me);
    const title = v.draw ? 'A draw' : mine ? (v.winners.length > 1 ? 'You share the win!' : 'You won!') : `${esc(v.winners.map((i) => v.players[i].name).join(' and '))} won`;
    return `<div class="overlay"><div class="sheet"><h2>${title}</h2>
      <p class="hint" style="text-align:left">${esc(endText(v))}.</p>
      <div class="row" style="margin-top:12px">${ui.ctx.isHost ? '<button class="btn" data-bw-act="again">Play again</button>' : '<span class="hint">Waiting for the host to start another game</span>'}<button class="btn ghost" data-bw-act="leave">Leave table</button></div>
    </div></div>`;
  }

  // ---- state changes and the replay ----

  const boardKeyOf = (v, ctx) => `${ctx && ctx.room ? ctx.room.code : ''}|${v.phase}|${v.seq}|${v.turn}`;

  function react(v, ctx) {
    const tableKey = ctx && ctx.room ? ctx.room.code : '';
    if (ui.animTable !== tableKey) { ui.animTable = tableKey; ui.anim = null; ui.seq = null; ui.note = ''; ui.sentSeq = null; }
    const s = v.shot, snd = window.CardTable.sound;
    // the first state seen (a join or a reconnect) shows the table as it is: an old roll is never replayed
    if (ui.seq === null) { ui.seq = s ? s.seq : 0; return; }
    if (!s) { ui.anim = null; ui.seq = 0; ui.note = ''; return; } // a fresh match has no roll yet
    if (s.seq === ui.seq) return;
    ui.seq = s.seq;
    ui.sentSeq = null;
    ui.note = '';
    if (snd) snd.play('rumble');
    if (v.phase === 'gameOver' && snd) {
      const mine = v.me < 0 ? null : !!(v.winners && v.winners.includes(v.me));
      const sound = v.draw || mine === null ? 'round' : mine ? 'win' : 'lose';
      setTimeout(() => { if (ui.animTable === tableKey && ui.root && ui.root.isConnected) snd.play(sound); }, 900);
    }
    if (reduced() || document.hidden) return; // no motion: the table shows the result at once
    const total = v.timing.rollMs + 450;
    ui.anim = { seq: s.seq, t0: null, shot: s, total, nextFall: 0, falls: s.fall.slice().sort((a, b) => a.t - b.t), downs: new Set(), end: total + Math.max(0, ...s.fall.map((x) => x.t)) + 300 };
    requestAnimationFrame((now) => step(now, ui.anim));
  }

  function step(now, a) {
    if (ui.anim !== a) return;
    if (a.t0 === null) a.t0 = now;
    const t = now - a.t0, v = ui.v, s = a.shot, roll = v.timing.rollMs;
    const svg = ui.root && ui.root.querySelector('.bw-svg');
    if (svg) {
      const ball = svg.querySelector('.bw-ball');
      let x, y;
      if (t <= roll) {
        const p = t / roll;
        let sp = lateral(v, s.input, p, s.entry);
        if (s.gutter && gutterAt(v, sp)) sp = Math.sign(sp) * (v.lane.half + 0.4);
        x = px(sp); y = BALL_Y + (HEAD_Y - BALL_Y) * p;
      } else {
        const d = clamp((t - roll) / 450, 0, 1) * 3; // through the pins, in spacings
        const slope = s.input.angle * v.lane.maxSlope + s.input.hook * v.lane.hookSlope * (1 - 0.3 * s.input.power);
        let sp = s.entry + slope * d;
        if (s.gutter) sp = Math.sign(s.entry) * (v.lane.half + 0.4);
        x = px(sp); y = HEAD_Y - d * SP;
      }
      ball.setAttribute('cx', f(x)); ball.setAttribute('cy', f(y));
      const snd = window.CardTable.sound;
      while (a.nextFall < a.falls.length && roll + a.falls[a.nextFall].t <= t) {
        const pin = a.falls[a.nextFall++].pin;
        a.downs.add(pin);
        const el = svg.querySelector(`[data-pin="${pin}"]`);
        if (el) el.classList.add('down');
        if (snd && a.nextFall === 1) snd.play(s.strike ? 'strike' : 'crash');
        else if (snd && a.nextFall <= 5) snd.play('clack', 0.5);
      }
    }
    if (t >= a.end) { ui.anim = null; ui.ctx.rerender(); return; }
    requestAnimationFrame((next) => step(next, a));
  }

  function render(root, v, ctx) {
    ui.ctx = ctx; ui.root = root; ui.v = v;
    // a drag survives a redraw that leaves its lane as it was: the redraw waits for the pointer to let go
    if (ui.drag && ui.drag.key === boardKeyOf(v, ctx)) { ui.deferred = { root, v, ctx }; return; }
    ui.drag = null; ui.deferred = null;
    react(v, ctx);
    const playing = v.phase === 'playing' && v.me >= 0;
    const standing = ui.anim ? ui.anim.shot.standing : v.standing;
    root.innerHTML = `<div class="wz bowling-game" data-game="bowling" data-anim="${ui.anim ? '1' : '0'}">
      <div class="wz-top"><div class="wz-round"><b>${esc(v.name)}</b><span class="label"> · ${v.frame ? `frame ${v.frame}` : 'finished'}</span></div>
        ${CardTable.toolbarSeed('<button class="btn ghost small" data-bw-act="rules">Rules</button>', 'bw')}</div>
      ${scorecardHTML(v)}
      <div class="bw-lane-wrap">${laneHTML(v, standing, ui.anim ? ui.anim.downs : new Set())}</div>
      ${controlsHTML(v)}
      <div class="wz-status ${canAim() ? 'mine' : ''}"><span>${guidance(v)}</span></div>
      ${overlayHTML(v)}</div>`;
    const card = root.querySelector('.bw-card'), cur = card && card.querySelector('tr.turn');
    if (cur && card.scrollHeight > card.clientHeight) card.scrollTop = Math.max(0, cur.offsetTop - (card.clientHeight - cur.offsetHeight) / 2); // when the card scrolls, centre the player to roll
    root.onclick = onClick;
    root.oninput = onInput;
    root.onpointerdown = onPointerDown;
    root.onpointermove = onPointerMove;
    root.onpointerup = onPointerUp;
    root.onpointercancel = onPointerCancel;
    root.onlostpointercapture = onPointerCancel;
  }

  // ---- aiming ----

  /** Updates the preview, the ball and the readouts without rebuilding the lane. */
  function syncAim() {
    const root = ui.root, v = ui.v;
    if (!root || !v) return;
    const svg = root.querySelector('.bw-svg');
    if (svg) {
      const ball = svg.querySelector('.bw-ball');
      if (ball && !ui.anim) ball.setAttribute('cx', f(px(ui.aim.x * v.lane.half)));
      const old = svg.querySelector('.bw-preview');
      if (old && canAim()) old.outerHTML = previewHTML(v);
    }
    for (const [key, val] of [['x', ui.aim.x * 100], ['angle', ui.aim.angle * 100], ['power', ui.aim.power * 100], ['hook', ui.aim.hook * 100]]) {
      const input = root.querySelector(`[data-bw="${key}"]`);
      if (input && document.activeElement !== input) input.value = String(Math.round(val));
      const out = root.querySelector(`[data-out="${key}"]`);
      if (out) out.textContent = fmtOf(key);
    }
  }

  function onInput(e) {
    const el = e.target.closest && e.target.closest('[data-bw]');
    if (!el || !canAim()) return;
    const n = Number(el.value) / 100;
    if (!Number.isFinite(n)) return;
    const key = el.dataset.bw;
    ui.aim[key] = key === 'power' ? clamp(n, 0, 1) : clamp(n, -1, 1);
    syncAim();
  }

  /** The swipe's angle, power and hook from the pointer's path (screen pixels). Null while it is too short to count. */
  function swipeOf(pts, rect) {
    const a = pts[0], b = pts[pts.length - 1];
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const len = Math.hypot(dx, dy);
    if (len < CANCEL_PX || dy >= 0) return null; // it has to go forward (up the screen)
    const deg = (Math.atan2(dx, -dy) * 180) / Math.PI;
    // the bend: how far the middle of the path is from the straight line, as a fraction of its length
    const mid = pts[Math.floor(pts.length / 2)];
    const cross = dx * (mid[1] - a[1]) - dy * (mid[0] - a[0]);
    const bend = -cross / (len * len); // a path that bulges to the left of its chord ends curving right: hook > 0
    const hook = Math.abs(bend / FULL_CURVE) < 0.12 ? 0 : clamp(bend / FULL_CURVE, -1, 1);
    return { angle: clamp(deg / FULL_ANGLE, -1, 1), power: clamp(len / (rect.height * FULL_SWIPE), 0, 1), hook };
  }

  const svgX = (e, svg) => { const pt = svg.createSVGPoint(); pt.x = e.clientX; pt.y = e.clientY; return pt.matrixTransform(svg.getScreenCTM().inverse()).x; };

  function onPointerDown(e) {
    const v = ui.v;
    const svg = e.target.closest && e.target.closest('.bw-svg');
    if (!svg || !canAim() || e.button !== 0 || ui.drag) return;
    const onBall = !!e.target.closest('[data-bw-ball]');
    ui.drag = { id: e.pointerId, mode: onBall ? 'place' : 'swipe', pts: [[e.clientX, e.clientY]], prev: { ...ui.aim }, key: boardKeyOf(v, ui.ctx) };
    if (svg.setPointerCapture) { try { svg.setPointerCapture(e.pointerId); } catch (err) { /* the pointer may already be gone */ } }
    if (onBall) placeFrom(e, svg);
  }

  function placeFrom(e, svg) {
    const v = ui.v;
    ui.aim.x = clamp((svgX(e, svg) - CX) / SP / v.lane.half, -1, 1);
    syncAim();
  }

  function onPointerMove(e) {
    const d = ui.drag;
    if (!d || e.pointerId !== d.id) return;
    const svg = ui.root.querySelector('.bw-svg');
    if (!svg) return;
    if (d.mode === 'place') { placeFrom(e, svg); return; }
    d.pts.push([e.clientX, e.clientY]);
    const sw = swipeOf(d.pts, svg.getBoundingClientRect());
    if (sw) { Object.assign(ui.aim, sw); }
    else Object.assign(ui.aim, d.prev); // back near the start: the swipe would cancel
    ui.root.classList.toggle('bw-cancelling', !sw);
    syncAim();
  }

  function onPointerUp(e) {
    const d = ui.drag;
    if (!d || e.pointerId !== d.id) return;
    ui.drag = null;
    ui.root.classList.remove('bw-cancelling');
    if (d.mode === 'swipe') {
      const svg = ui.root.querySelector('.bw-svg');
      d.pts.push([e.clientX, e.clientY]);
      const sw = svg ? swipeOf(d.pts, svg.getBoundingClientRect()) : null;
      if (sw && sw.power >= MIN_POWER) { Object.assign(ui.aim, sw); syncAim(); fire(); }
      else { Object.assign(ui.aim, d.prev); ui.note = 'Swipe cancelled: swipe further up the lane to roll'; syncAim(); const n = ui.root.querySelector('.bw-note'); if (n) n.textContent = ui.note; }
    }
    flushDeferred();
  }

  /** A cancelled pointer, or one that lost its capture, ends its drag without a roll. */
  function onPointerCancel(e) {
    const d = ui.drag;
    if (!d || (e && e.pointerId !== d.id)) return;
    ui.drag = null;
    Object.assign(ui.aim, d.prev);
    if (ui.root) ui.root.classList.remove('bw-cancelling');
    syncAim();
    flushDeferred();
  }

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && ui.drag) onPointerCancel(null);
  });

  function flushDeferred() {
    const d = ui.deferred;
    if (d) { ui.deferred = null; d.ctx.rerender(); }
  }

  /** Sends the current aim as a roll, once. It names the shot it follows, so a duplicate is refused by the server. */
  function fire() {
    const v = ui.v, ctx = ui.ctx;
    if (!canAim() || !ctx) return;
    ui.sentSeq = v.seq;
    clearTimeout(ui.sentTimer);
    // if nothing came back (a refused roll), the player may try again
    ui.sentTimer = setTimeout(() => { if (ui.sentSeq === v.seq && ui.v && ui.v.seq === v.seq) { ui.sentSeq = null; if (ui.ctx) ui.ctx.rerender(); } }, 2500);
    const a = ui.aim;
    ctx.act({ type: 'roll', x: clamp(a.x, -1, 1), angle: clamp(a.angle, -1, 1), power: clamp(a.power, 0, 1), hook: clamp(a.hook, -1, 1), seq: v.seq });
    ctx.rerender();
  }

  function onClick(e) {
    const roll = e.target.closest && e.target.closest('[data-bw-roll]');
    if (roll) { fire(); return; }
    const el = e.target.closest && e.target.closest('[data-bw-act]');
    const ctx = ui.ctx;
    if (!el || !ctx) return;
    if (el.dataset.bwAct === 'rules') ctx.showRules();
    else if (el.dataset.bwAct === 'again') ctx.rematch();
    else if (el.dataset.bwAct === 'leave') ctx.leave();
  }

  window.CardTable.register('bowling', { render });
})();
