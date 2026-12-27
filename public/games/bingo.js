/* Bingo table renderer. Players sit in a grid like Stage 10's seats; each seat shows that player's progress as a small matrix
 * (blank until a square is marked, then filled) so everyone can follow the race without seeing the numbers. Above the seats the
 * number just called; below them your card with the Bingo button and the board of called numbers. Shares the seat helpers and
 * the Go Fish frame (top bar, status line, panel, feed, sounds, results overlay); styles in bingo.css. */
(() => {
  'use strict';
  const gi = (name, cls) => (window.TvIcons && window.TvIcons.g ? window.TvIcons.g(name, cls) : ''); // a small piece or shape (public/icons.js), decoration only
  const { esc, pt } = window.CardTable;
  const LETTERS = ['B', 'I', 'N', 'G', 'O'];
  const PATTERN = { line: 'a full line across, down or diagonal', full: 'every square of the card' };
  /** How many numbers have been called. The view sends only the last few calls, with the count beside them (an older server sent the whole list). */
  const callCount = (v) => Math.max(Number.isInteger(v.calledCount) ? v.calledCount : 0, v.called.length);
  const ui = { ctx: null, latest: null, seq: null, feeds: new Map(), called: null, over: false, prevSq: new Map(), roll: null };

  const letterOf = (n) => LETTERS[Math.floor((n - 1) / 15)];
  const nameOf = window.CardTable.playerName;

  /** What just happened, in words. Only the closing event carries text: each call is shown on the number itself. */
  function eventText(v) {
    const e = v.event;
    if (!e || e.type !== 'over') return '';
    if (!e.winners.length) return 'Every number was called and nobody called Bingo.';
    const who = e.winners.map((i) => nameOf(v, i)).join(' and ');
    return `${who} called Bingo after ${e.calls} numbers!`;
  }

  const feedKey = () => (ui.ctx && ui.ctx.room ? ui.ctx.room.code : null);
  /** The closing Bingo joins the shared feed and is held in the middle of the screen. The first look at a table only records where it is. */
  function feedSync(v) {
    const key = feedKey();
    if (!key || !window.GameFeed) return;
    const e = v.event;
    const st = ui.feeds.get(key);
    const seq = e ? e.seq : 0;
    if (!st) { ui.feeds.set(key, { seq, epoch: 0 }); return; }
    if (!e || e.type !== 'over' || e.seq <= st.seq) { if (seq < st.seq) { st.epoch += 1; st.seq = seq; } return; }
    st.seq = e.seq;
    const text = eventText(v);
    const won = e.winners.length > 0;
    window.GameFeed.add(key, [{ id: `bg-${key}-${st.epoch}-${e.seq}`, tone: won ? 'win' : 'round', html: text }]);
    if (won) window.GameFeed.spotlight({ card: `<span class="bg-spot-ico">${gi('bingo')}</span>`, caption: text, tone: 'win', ms: 1800 });
  }

  function guidance(v) {
    if (v.phase === 'gameOver') return v.winners.includes(v.me) ? 'You called Bingo!' : (v.winners.length ? 'Game over' : 'Game over: nobody called Bingo');
    if (v.me < 0) return 'Watching the game';
    if (v.canClaim) return 'You have a Bingo: shout it now!';
    return 'Mark each called number on your card';
  }

  function seatHTML(v, ctx, i) {
    const p = v.players[i];
    const won = v.phase === 'gameOver' && v.winners.includes(i);
    // the player with the most squares marked leads, as the leader does in Wizard, Snakes and Ladders and Poker (at least 3 marks)
    const lead = v.phase === 'playing' && pt.leaderOf(v.players.length, (k) => v.players[k].marked, 3) === i;
    const badge = won ? '<span class="bdg l" title="Called Bingo">Bingo</span>' : lead ? '<span class="bdg l" title="Most squares marked">Lead</span>' : '';
    return pt.seatHTML({
      pid: p.id, name: p.name + (i === v.me ? ' (you)' : ''), avatar: pt.avatarOf(ctx.room, p.id), sub: `${p.marked} marked${p.bot ? ' · bot' : ''}`, turn: false, me: i === v.me,
      badges: badge, under: miniHTML(p),
    });
  }

  const reduced = () => !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  /** How long one ball takes to roll in, rest in the middle and roll out: just under the gap between calls (at most 4.2 s). */
  const rollMs = (v) => Math.max(1400, Math.min(10000, ((v.options && v.options.speed && SPEED_MS[v.options.speed]) || 7000) - 150));
  const SPEED_MS = { slow: 9000, normal: 7000, quick: 5000 };

  /** Two dotted places on top: the previous call (left) and the call now (right). Each new call rolls in from the right, into the
   *  call-now place, and at the same time the call that was there rolls one place left, and the one that was on the left fades
   *  out. The call now then holds in its place until the next call. A re-render during the roll
   *  carries on from where it is (a negative delay), instead of starting again. With reduced motion the balls simply sit in place.
   *  Only a call this view has seen is shown: a player who joins mid-game sees no ball until the next call. */
  function callHTML(v) {
    const r = ui.roll;
    const ms = rollMs(v);
    const age = r ? Date.now() - r.start : Infinity;
    const seen = Boolean(r && v.lastCall === r.n);
    const rolling = seen && !reduced() && age < ms;
    const n = v.called.length;
    const before = seen && n >= 2 ? v.called[n - 2] : null; // the call before this one
    const earlier = seen && n >= 3 ? v.called[n - 3] : null; // the call before that, fading out during the roll
    // the fading-out duplicate is hidden from screen readers; the previous call itself stays readable
    const ball = (k, cls, label, style = '') => `<span class="bg-ball ${cls}"${style}${cls === 'out' ? ' aria-hidden="true"' : ''} role="img" aria-label="${label}: ${letterOf(k)} ${k}"><small>${letterOf(k)}</small>${k}</span>`;
    const timing = (delay) => ` style="animation-duration:${ms}ms;animation-delay:-${Math.round(Math.min(delay, ms))}ms"`;
    let left = '';
    let mid = '';
    if (seen) mid = ball(r.n, 'roll', 'Last number called', reduced() ? '' : timing(age));
    if (rolling) {
      if (earlier !== null) left += ball(earlier, 'out', 'Previous number', timing(age));
      if (before !== null) left += ball(before, 'shift', 'Previous number', timing(age));
    } else if (seen && before !== null) {
      left = ball(before, 'prev', 'Previous number');
    }
    return `<section class="bg-call" aria-label="Number caller"><div class="bg-track">`
      + `<span class="bg-slot bg-prev">${left}</span>`
      + `<span class="bg-slot bg-cur">${mid}</span></div></section>`;
  }

  /** Each player's matrix: 25 squares, blank until marked, then filled. Positions only: no numbers are shown to anyone but the card's owner. */
  function miniHTML(p) {
    // squares marked since the last render flash once; the first render is silent
    const prev = ui.prevSq.get(p.id);
    const fresh = (k) => !!prev && !prev[k] && !!p.squares[k];
    ui.prevSq.set(p.id, p.squares.slice());
    // positions only: marked squares go black, the free centre gets a gold dot, squares of a finished line glow gold,
    // and the open square of a line with four marks is outlined dashed (so others feel the tension without any number)
    const full = new Set(p.full || []);
    const near = new Set(p.near || []);
    const cells = p.squares.map((on, k) => {
      const cls = [on ? 'on' : '', k === 12 ? 'free' : '', full.has(k) ? 'full' : '', near.has(k) ? 'near' : '', fresh(k) ? 'fresh' : ''].filter(Boolean).join(' ');
      return `<i class="${cls}"></i>`;
    }).join('');
    const label = full.size ? `${p.marked} squares marked, a line is complete` : `${p.marked} squares marked`;
    return `<div class="bg-mini${full.size ? ' has-line' : ''}" aria-label="${label}">${cells}</div>`;
  }

  function seatsHTML(v, ctx) {
    const order = v.players.map((_, i) => i).sort((a, b) => (a === v.me ? -1 : b === v.me ? 1 : a - b));
    return `<div class="bg-seats ${v.players.length > 4 ? 'many' : ''}" role="region" aria-label="Every player's card progress">${order.map((i) => seatHTML(v, ctx, i)).join('')}</div>`;
  }


  /** While the table waits for everybody to press Ready, nothing on the card or the Bingo button is active. */
  const gated = () => Boolean(ui.ctx && ui.ctx.gate);

  /** Your card: the header letters, then the squares. Tap a number to mark it once it has been called (unless Mark for me is on); the card does not show which are called. */
  function cardHTML(v) {
    const manual = !v.options.autoMark;
    const head = LETTERS.map((l) => `<span class="bg-h" aria-hidden="true">${l}</span>`).join('');
    // your own card knows its numbers, so it can show a line that is complete or one square away (positions only)
    const me = v.players && v.players[v.me];
    const full = new Set(me ? me.full || [] : []);
    const near = new Set(me ? me.near || [] : []);
    const squares = v.card.map((c, k) => {
      if (c.free) return `<span class="bg-sq free on${full.has(k) ? ' line' : ''}" aria-label="Free square">★</span>`;
      // the card never shows which numbers have been called: keeping track and marking them is the player's job
      // the same button while Ready is open, only disabled, so the card keeps its boxes when the gate opens
      const tappable = manual && !c.marked && v.phase === 'playing';
      const cls = `bg-sq${c.marked ? ' on' : ''}${full.has(k) ? ' line' : ''}${near.has(k) && !c.marked ? ' near' : ''}`;
      if (tappable) return `<button type="button" class="${cls}" data-bg="mark" data-n="${c.n}" aria-label="${c.n}, tap to mark it"${gated() ? ' disabled' : ''}>${c.n}</button>`;
      return `<span class="${cls}" aria-label="${c.n}${c.marked ? ', marked' : ''}">${c.n}</span>`;
    }).join('');
    return `<div class="bg-head">${head}</div><div class="bg-card">${squares}</div>`;
  }

  /** The card and the Bingo button, in the same panel style as the Go Fish controls. */
  function controlsHTML(v) {
    if (v.me < 0 || v.phase !== 'playing') return '';
    const hint = `A Bingo is ${PATTERN[v.options.pattern] || PATTERN.line}.`;
    // the button comes straight after the header so it is in view on a phone, above the card
    return `<div class="bg-ask panel">
      <div class="bg-row"><span class="label">Your card</span><span class="hint">${hint}</span></div>
      <button class="btn big" data-bg="claim" ${v.canClaim && !gated() ? '' : 'disabled'}>Bingo!</button>
      ${cardHTML(v)}
    </div>`;
  }

  function overlayHTML(v) {
    if (v.phase !== 'gameOver') return '';
    const won = v.winners.includes(v.me);
    const title = v.me >= 0 && won ? 'You called Bingo!' : 'Game over';
    const hint = !v.winners.length ? 'Every number was called and nobody called Bingo.'
      : v.winners.length > 1 ? `${v.winners.length} players called Bingo on the same number.`
      : `${esc(v.players[v.winners[0]].name)} called Bingo first.`;
    const order = v.players.map((p, i) => i).sort((a, b) => (v.winners.includes(b) ? 1 : 0) - (v.winners.includes(a) ? 1 : 0));
    const rows = order.map((i) => {
      const p = v.players[i];
      const win = v.winners.includes(i);
      return `<li class="${win ? 'win' : ''}"><span>${win ? gi('trophy') + ' ' : ''}<b>${esc(p.name)}${i === v.me ? ' (you)' : ''}</b></span><span>${win ? `after ${callCount(v)} numbers` : 'no Bingo'}</span></li>`;
    }).join('');
    const again = ui.ctx.isHost ? '<button class="btn" data-bg="again">Play again</button>' : '<span class="hint">Waiting for the host to start another game</span>';
    return `<div class="overlay"><div class="sheet"><h2>${title}</h2>
      <p class="hint" style="text-align:left">${hint}</p>
      <ul class="bg-final">${rows}</ul>
      <div class="row" style="margin-top:12px">${again}<button class="btn ghost" data-bg="leave">Leave table</button></div></div></div>`;
  }

  /** A chime for each new number, and win or lose when the game ends. The first render plays nothing (no replay on reconnect). */
  function react(v, ctx) {
    // playback belongs to one table: another table (or a fresh join) starts from its own state, not this one's events
    const tableKey = ui.ctx && ui.ctx.room ? ui.ctx.room.code : '';
    if (ui.table !== tableKey) { ui.table = tableKey; ui.called = null; }
    const snd = window.CardTable.sound;
    const over = v.phase === 'gameOver';
    if (ui.called === null) { ui.called = callCount(v); ui.over = over; return; }
    if (snd) {
      if (callCount(v) > ui.called) snd.play('card');
      if (over && !ui.over) snd.play(v.winners.includes(v.me) ? 'win' : 'lose');
    }
    // screen-reader players hear each new number once (the ball is only read on navigation)
    // deferred: the app writes its own status right after this render returns, and this call must be the last word
    if (callCount(v) > ui.called && v.lastCall && window.CardTable.announceStatus) {
      // a claim or the end of the game is said too, so the prompt is not overwritten; ordinary calls stay number-only
      const urgent = Boolean(v.canClaim && !over) || over;
      const said = `${letterOf(v.lastCall)} ${v.lastCall} called${urgent ? `. ${guidance(v)}` : ''}`;
      setTimeout(() => window.CardTable.announceStatus(said), 0);
    }
    if (callCount(v) > ui.called && v.lastCall) ui.roll = { n: v.lastCall, start: rollStart(v, ctx) };
    ui.called = callCount(v);
    ui.over = over;
  }

  /** When the latest call was made, on this device's clock. The server sends its own clock with each update and the time of the
   *  call, so the age of the call is measured on the server: every player's ball rolls from the same moment, whatever their ping.
   *  Without those times it starts now. */
  function rollStart(v, ctx) {
    const serverNow = ctx && ctx.room && typeof ctx.room.now === 'number' ? ctx.room.now : null;
    const age = serverNow !== null && typeof v.lastCallAt === 'number' ? Math.max(0, serverNow - v.lastCallAt) : 0;
    return Date.now() - age;
  }

  function render(root, v, ctx) {
    ui.ctx = ctx;
    ui.latest = v;
    feedSync(v);
    react(v, ctx);
    const pattern = v.options.pattern === 'full' ? 'Full card' : 'Any line';
    // the page is rebuilt on every update: keep the control the person was using, so keyboard focus is not lost
    const had = root.contains(document.activeElement) ? document.activeElement : null;
    const focusKey = had ? (had.getAttribute('data-n') ? `n:${had.getAttribute('data-n')}` : had.getAttribute('data-bg') ? `bg:${had.getAttribute('data-bg')}` : null) : null;
    root.innerHTML = `
    <div class="wz bg">
      <div class="wz-top">
        <div class="wz-round"><b>Bingo</b><span class="label"> · ${callCount(v)} called · ${pattern}</span></div>
        ${CardTable.toolbarSeed('<button class="btn ghost small" data-bg="rules">Rules</button>', 'bg')}
      </div>
      ${callHTML(v)}
      ${seatsHTML(v, ctx)}
      ${eventText(v) ? `<p class="bg-event" role="status">${eventText(v)}</p>` : ''}
      <div class="wz-status ${v.canClaim && v.phase === 'playing' ? 'mine' : ''}"><span>${guidance(v)}</span></div>
      ${controlsHTML(v)}
      ${overlayHTML(v)}
    </div>`;
    if (focusKey) { // the same control again, if it is still there and can take focus
      const again = root.querySelector(focusKey.startsWith('n:') ? `[data-n="${focusKey.slice(2)}"]` : `[data-bg="${focusKey.slice(3)}"]`);
      if (again && !again.disabled) again.focus({ preventScroll: true });
      else { // the control is gone or disabled: move focus to the enabled Bingo button, or to a remaining mark
        const next = root.querySelector('[data-bg="claim"]:not([disabled])') || root.querySelector('[data-bg="mark"]');
        if (next) next.focus({ preventScroll: true });
      }
    }
    root.onclick = onClick;
  }

  function onClick(e) {
    const el = e.target.closest('[data-bg]');
    const v = ui.latest;
    const ctx = ui.ctx;
    if (!el || !v || !ctx) return;
    switch (el.dataset.bg) {
      case 'mark': if (!ctx.gate) ctx.act({ type: 'mark', n: Number(el.dataset.n) }); break;
      case 'claim': if (v.canClaim && v.phase === 'playing' && !ctx.gate) ctx.act({ type: 'claim' }); break;
      case 'rules': ctx.showRules(); break;
      case 'again': ctx.rematch(); break;
      case 'leave': ctx.leave(); break;
    }
  }

  window.CardTable.register('bingo', { render });
})();
