/* Mindicoat table renderer: the seats (four, six or eight), the trick, the tens each team has caught, the trump and your hand. It stands on the same table as
 * 29 (table.css, class t29); what is its own is in mindicoat.css. */
(() => {
  'use strict';
  const gi = (name, cls) => (window.TvIcons && window.TvIcons.g ? window.TvIcons.g(name, cls) : '');
  const { esc, toast, pt } = window.CardTable;

  const SUITS = {
    S: { sym: '♠', name: 'Spades', cls: 'suit-K' },
    H: { sym: '♥', name: 'Hearts', cls: 'suit-R' },
    D: { sym: '♦', name: 'Diamonds', cls: 'suit-R' },
    C: { sym: '♣', name: 'Clubs', cls: 'suit-K' },
  };
  const HOW = { hand: 'Hand won', mindicoat: 'Mindicoat!', whitewash: 'Whitewash!' };
  const ui = { selected: null, queued: null, scores: false, shownKey: null, timer: null, prevTrick: new Set(), ctx: null, latest: null, hand: 0, prevPhase: null, trump: null, table: null };

  const label = (c) => `${c.rank} of ${SUITS[c.suit].name}`;
  function cardHTML(c, { tag = 'div', cls = '', attrs = '' } = {}) {
    const s = SUITS[c.suit];
    return `<${tag} class="card ${s.cls} ${c.rank === '10' ? 'mc-ten' : ''} ${cls}" aria-label="${esc(label(c))}" ${attrs}><span class="rk">${esc(c.rank)}<i>${s.sym}</i></span>${pt.courtHTML(c.rank, c.suit) || `<span class="pip">${s.sym}</span>`}<span class="rk br">${esc(c.rank)}<i>${s.sym}</i></span></${tag}>`;
  }
  const suitPill = (s) => `<span class="pill ${SUITS[s].cls}"><b>${SUITS[s].sym}</b> ${SUITS[s].name}</span>`;
  const teamOf = (i) => i % 2;
  const myTeam = (v) => (v.me >= 0 ? teamOf(v.me) : 0); // people who watch see Team A on the left
  const teamName = (v, t) => (v.me < 0 ? (t === 0 ? 'Team A' : 'Team B') : t === teamOf(v.me) ? 'Your team' : 'Opponents');
  const nameOf = (v, i) => (i === v.me ? 'You' : esc(v.players[i].name));

  function sizes(v) {
    const w = window.innerWidth, h = window.innerHeight;
    let cw = w < 480 ? 62 : w < 900 ? 78 : 90;
    if (h <= 700) cw = Math.min(cw, 54);
    const tcw = h <= 600 ? 44 : w < 480 ? 50 : w < 900 ? 62 : 76;
    const wide = Math.min(w, 980) - 20;
    const avail = (h <= 500 && w > h ? Math.max(320, (wide - 24) * 0.9 / 1.9) : wide) - 8; // a phone on its side has the hand in the right-hand column
    const n = v.hand.length;
    // the smallest phones: ten cards or fewer stay in one row, so the whole hand is on the first screen
    // The room of a full hand is kept until the hand is over, so the table and the cards stay where they are when a second row goes.
    const full = pt.fan(v.handSize, cw, avail), rows = Math.ceil(v.handSize / full.per), room = rows > 1 ? Math.ceil(rows * (full.cw * 1.45 + 4) + (rows - 1) * 8) : 0;
    if (h <= 600 && w <= 380 && n > 1 && n <= 10) return { cw: full.cw, tcw, room, overlap: Math.max(-6, Math.ceil(full.cw - (avail - full.cw) / (n - 1))), per: n };
    return { tcw, room, ...pt.fan(n, rows > 1 ? full.cw : cw, avail) };
  }

  const relation = (v, i) => (v.me < 0 ? teamName(v, teamOf(i)) : i === v.me ? 'You' : teamOf(i) === teamOf(v.me) ? 'Partner' : 'Opponent');

  /** The tens a team has caught, as small cards. */
  const tensHTML = (tens) => `<span class="mc-tens" aria-label="${tens.length ? `Tens: ${tens.map((s) => SUITS[s].name).join(', ')}` : 'No tens yet'}">${tens.map((s) => `<i class="${SUITS[s].cls}" aria-hidden="true"><b>10</b>${SUITS[s].sym}</i>`).join('')}${'<i class="gap" aria-hidden="true"></i>'.repeat(tens.length ? 0 : 1)}</span>`;

  function scoreStrip(v) {
    const us = myTeam(v), them = 1 - us;
    const box = (t, cls) => `<div class="tbox ${cls}"><span class="label">${v.teamScore[t] > v.teamScore[1 - t] ? `<span class="crown">${gi('crown')}</span> ` : ''}${teamName(v, t)}</span><b>${v.teamScore[t]}</b><small>${tensHTML(v.tens[t])}<span>${v.tricks[t]} trick${v.tricks[t] === 1 ? '' : 's'}</span></small></div>`;
    return `<div class="t29-strip mc-strip">${box(us, 'us')}${box(them, 'them')}</div>`;
  }

  function wonText(v) {
    const t = v.lastTrick, who = nameOf(v, t.winner), s = t.winner === v.me ? '' : 's';
    if (t.tens.length === 1) return `${who} catch${s ? 'es' : ''} the 10 of ${SUITS[t.tens[0]].name}!`;
    return t.tens.length ? `${who} catch${s ? 'es' : ''} ${t.tens.length} tens!` : `${who} win${s} the trick`;
  }

  function statusText(v) {
    if (v._hold && v.lastTrick) return wonText(v);
    const who = v.turn === null ? '' : esc(v.players[v.turn].name);
    if (v.phase === 'hideTrump') return v.myTurn ? (ui.selected ? 'Its suit will be the trump. Lay it aside?' : 'Pick a card to lay aside, face down. Its suit is the hidden trump.') : `${who} is laying the trump card aside…`;
    if (v.phase !== 'playing') return v.phase === 'handEnd' ? 'Hand complete' : 'Game over';
    if (v.autoPlay) return 'Last cards: yours is played automatically…';
    if (!v.myTurn) {
      const q = ui.queued && v.hand.find((c) => c.id === ui.queued);
      return `${who} is playing…${q ? ` ${label(q)} is next.` : ''}`;
    }
    if (v.mustTrump) return 'The trump is shown. Play a trump card.';
    if (v.canReveal) return 'You cannot follow. See the trump, or play any card.';
    if (v.makesTrump) return 'You cannot follow. The suit you play now is trump.';
    if (!v.trick.length) return v.lastTrick && v.lastTrick.winner === v.me ? 'You won the trick! Lead the next one.' : 'You lead. Play any card.';
    const led = v.trick[0].card.suit;
    return v.hand.some((c) => c.suit === led) ? `Your turn. Follow with ${SUITS[led].name}.` : 'Your turn. You cannot follow, so play any card.';
  }

  const trumpWord = (v) => (v.trumpSuit ? (v.trumpRevealed ? '' : 'secret') : v.trumpSet ? 'face down' : 'not made yet');
  function trumpHTML(v) {
    if (v.trumpSuit) return `<div><span class="label">Trump${v.trumpRevealed ? '' : ' · secret'}</span><div>${suitPill(v.trumpSuit)}</div></div>`;
    return `<div><span class="label">Trump</span><div><b>${v.trumpSet ? 'Face down' : 'Not made yet'}</b></div></div>`;
  }
  function miniTrumpHTML(v) {
    const s = v.trumpSuit && SUITS[v.trumpSuit];
    const seen = s ? `<span class="pill ${s.cls}"><b>${s.sym}</b></span>${v.trumpRevealed ? '' : `<small>${gi('lock')}</small>`}` : v.trumpSet ? `<b>${gi('lock')}</b>` : '<b>–</b>';
    return `<span class="label">Trump</span><span aria-hidden="true">${seen}</span><span class="sr-only">: ${s ? s.name + (v.trumpRevealed ? '' : ', secret') : trumpWord(v)}</span>`;
  }

  function seatHTML(v, ctx, i) {
    const p = v.players[i];
    const card = i === v.setter && v.trumpSet && !v.trumpRevealed ? '<span class="mc-aside" title="The trump card, face down" aria-label="The trump card lies face down"></span>' : '';
    return pt.seatHTML({ pid: p.id, name: p.name, avatar: pt.avatarOf(ctx.room, p.id), sub: relation(v, i), turn: v.turn === i, dealer: i === v.dealer, me: i === v.me, team: teamOf(i) === myTeam(v) ? 0 : 1, extra: card });
  }

  function tableHTML(v, ctx) {
    const live = v.trick.length > 0;
    const shown = live ? v.trick : v._hold && v.lastTrick ? v.lastTrick.cards : [];
    const winner = !live && v.lastTrick ? v.lastTrick.winner : -1;
    const html = pt.tableHTML({
      n: v.players.length,
      rows: v.players.length > 4,
      me: v.me,
      seat: (i) => seatHTML(v, ctx, i),
      collect: v._hold === 'sweep' ? v.lastTrick.winner : undefined,
      card: (i) => {
        const t = shown.find((x) => x.player === i);
        return t ? { html: cardHTML(t.card, { cls: `${ui.prevTrick.has(t.card.id) ? '' : 'pop'} ${t.trump ? 'mc-trump' : ''}` }), win: i === winner, lead: live && i === v.trickLeader } : null;
      },
    });
    ui.prevTrick = new Set(shown.map((t) => t.card.id));
    return html;
  }

  function handHTML(v, z) {
    const can = v.phase === 'playing' && v.myTurn, legal = new Set(v.legal);
    return v.hand.map((c, i) => {
      const on = ui.selected === c.id || ui.queued === c.id;
      const cls = [(can && legal.has(c.id)) || (v.phase === 'hideTrump' && v.myTurn) ? 'playable' : '', can && !legal.has(c.id) ? 'dim' : '', on ? 'sel' : ''].join(' ');
      return pt.fanBreak(z, i) + cardHTML(c, { tag: 'button', cls: 'hc ' + cls, attrs: `data-mc="card" data-id="${c.id}" aria-pressed="${on}" style="${pt.fanStyle(z, i)}"` });
    }).join('');
  }

  const shortTeam = (v, t) => (v.me < 0 ? (t === 0 ? 'A' : 'B') : t === teamOf(v.me) ? 'us' : 'them');
  function historyTable(v) {
    const us = myTeam(v);
    const rows = v.history.map((h) => `<tr><td>#${h.hand}</td><td>${h.trumpSuit ? SUITS[h.trumpSuit].sym : '–'}</td><td>${h.tens[us]}–${h.tens[1 - us]}</td><td>${h.tricks[us]}–${h.tricks[1 - us]}</td><td class="${h.winner === us ? 'pos' : 'neg'}">+${h.points} ${shortTeam(v, h.winner)}${h.how === 'hand' ? '' : ` <small>(${h.how})</small>`}</td></tr>`).join('');
    return `<div class="score-wrap"><table class="score"><thead><tr><th>Hand</th><th>Trump</th><th>Tens</th><th>Tricks</th><th>Points</th></tr></thead><tbody>${rows || '<tr><td colspan="5" class="hint">No hands finished yet</td></tr>'}</tbody></table></div>`;
  }

  function overlayHTML(v) {
    if (ui.scores) return `<div class="overlay" data-mc="closeScores"><div class="sheet" data-stop="1"><h2>Scoreboard</h2>${scoreStrip(v)}${historyTable(v)}<div class="row" style="margin-top:12px"><button class="btn" data-mc="closeScores">Close</button><button class="btn ghost" data-mc="rules">How to play</button></div></div></div>`;
    const done = v.phase === 'handEnd' || v.phase === 'gameOver';
    if (!done || ui.shownKey !== v.phase + ':' + v.handNo) return '';
    const h = v.history[v.history.length - 1], us = myTeam(v);
    const winner = teamName(v, h.winner), many = v.me >= 0 && h.winner !== us; // "Opponents win", "Your team wins"
    const why = h.how === 'whitewash' ? `won all ${h.tricks[h.winner]} tricks` : h.how === 'mindicoat' ? 'caught all four tens' : h.tens[0] === h.tens[1] ? (h.tricks[0] === h.tricks[1] ? 'won the last trick, with two tens and as many tricks each' : `won ${h.tricks[h.winner]} tricks, with two tens each`) : `caught ${h.tens[h.winner]} of the ${h.tens[0] + h.tens[1]} tens`;
    const row = (t) => `<li class="${t === h.winner ? 'win' : ''}"><b>${teamName(v, t)}</b>${tensHTML(v.tens[t])}<span>${h.tricks[t]} tricks</span><strong>${h.score[t]}</strong></li>`;
    const body = `<p><b>${winner}</b> ${many ? 'have' : 'has'} ${why}: <b class="${h.winner === us ? 'pos' : 'neg'}">+${h.points} point${h.points === 1 ? '' : 's'}</b>.</p><ul class="mc-result">${row(us)}${row(1 - us)}</ul>`;
    if (v.phase === 'handEnd') return `<div class="overlay"><div class="sheet"><h2>${h.how === 'hand' ? `Hand ${v.handNo} complete` : HOW[h.how]}</h2>${window.CardTable.readyBox(ui.ctx, { title: 'Ready for the next hand?', cls: 'in-sheet' })}${body}</div></div>`;
    const title = v.me < 0 ? `${teamName(v, v.winnerTeam)} won!` : v.winnerTeam === us ? 'Your team won!' : 'Your team lost';
    return `<div class="overlay"><div class="sheet"><h2>${title}</h2>${body}
      <div class="row">${ui.ctx.isHost ? '<button class="btn" data-mc="again">Play again</button>' : '<span class="hint">Waiting for the host to start another game</span>'}
      <button class="btn ghost" data-mc="scores">Full scoreboard</button></div></div></div>`;
  }

  /** The moment a trump is made or shown: everybody sees the card for a while, with the reason. */
  function announce(v) {
    const key = v.trumpRevealed ? `${v.handNo}:${v.trumpSuit}` : `${v.handNo}:`;
    const was = ui.trump;
    ui.trump = key;
    if (was === null || was === key || !v.trumpRevealed || !was.startsWith(`${v.handNo}:`)) return;
    const s = SUITS[v.trumpSuit], who = nameOf(v, v.trumpBy);
    const text = v.setter >= 0 ? `${who} asked for the trump: <b>${s.name}</b>` : `${who} could not follow: <b>${s.name}</b> are trump now`;
    if (window.CardTable.sound) window.CardTable.sound.play('notify');
    if (window.GameFeed && window.GameFeed.spotlight) window.GameFeed.spotlight({ card: `<span class="card mc-suit ${s.cls}" style="--cw:60px"><span class="pip">${s.sym}</span></span>`, caption: text, tone: 'play', ms: 2300 });
  }

  function render(root, view, ctx) {
    const code = (ctx.room && ctx.room.code) || '';
    if (ui.table !== code) { ui.table = code; ui.shownKey = null; ui.trump = null; ui.prevPhase = null; ui.scores = false; ui.selected = null; ui.queued = null; if (ui.timer) { clearTimeout(ui.timer); ui.timer = null; } }
    const hold = pt.trickHold(view, ctx.rerender, code);
    const v = Object.assign({}, view, { myTurn: view.myTurn && !hold.active, _hold: hold.active ? hold.phase : null });
    ui.ctx = ctx;
    ui.latest = v;
    announce(v);
    if (ui.prevPhase && ui.prevPhase !== 'gameOver' && v.phase === 'gameOver' && window.CardTable.sound) window.CardTable.sound.play(v.winnerTeam === myTeam(v) ? 'fanfare' : 'lose');
    ui.prevPhase = v.phase;
    if (v.handNo !== ui.hand) { ui.hand = v.handNo; ui.selected = null; ui.queued = null; ui.prevTrick = new Set(); }
    if (!v.myTurn || !v.hand.some((c) => c.id === ui.selected)) ui.selected = null;
    if (ui.queued && (v.phase !== 'playing' || !v.hand.some((c) => c.id === ui.queued))) ui.queued = null;

    const key = v.phase + ':' + v.handNo, done = v.phase === 'handEnd' || v.phase === 'gameOver';
    if (!done && ui.timer) { clearTimeout(ui.timer); ui.timer = null; }
    if (done && ui.shownKey !== key && !ui.timer) {
      ui.timer = setTimeout(() => {
        ui.timer = null;
        if (ui.latest && ui.latest.phase + ':' + ui.latest.handNo === key && ui.table === code && document.querySelector('.mc-game')) { ui.shownKey = key; ui.ctx.rerender(); }
      }, pt.END_HOLD_MS);
    }

    const side = root.querySelector('.mc-game .wz-side'), sideTop = side ? side.scrollTop : 0;
    const handEl = root.querySelector('.hand'), scroll = handEl ? handEl.scrollLeft : 0;
    const z = sizes(v);
    root.innerHTML = `
    <div class="wz t29 mc-game" style="--cw:${z.cw}px;--tcw:${z.tcw}px;--cw0:${z.cw}px">
      <div class="wz-top">
        <div class="wz-round"><b>Hand ${v.handNo}</b><span class="label"> · to ${v.target}</span></div>
        <div class="wz-trump">${trumpHTML(v)}</div>
        ${window.CardTable.toolbarSeed('<button class="btn ghost small" data-mc="scores">Scores</button>', 'mc')}
      </div>
      ${scoreStrip(v)}
      ${tableHTML(v, ctx)}
      <div class="wz-side">
        <div class="wz-status ${v.myTurn ? 'mine' : ''}"><div class="t29-mini-trump">${miniTrumpHTML(v)}</div><span role="status">${statusText(v)}</span>
          ${v.canReveal && v.myTurn ? '<button class="btn small" data-mc="reveal">See trump</button>' : ''}
          ${v.phase === 'hideTrump' && v.myTurn && ui.selected ? '<button class="btn small" data-mc="hide">Lay aside</button>' : ''}</div>
        <div class="hand"><div class="hand-in" style="min-height:${z.room}px">${handHTML(v, z)}</div></div>
      </div>
      ${overlayHTML(v)}
    </div>`;
    const now = root.querySelector('.wz-side'); if (now) now.scrollTop = sideTop;
    const h2 = root.querySelector('.hand'); if (h2) h2.scrollLeft = scroll;
    root.onclick = onClick;
    if (ui.queued && v.phase === 'playing' && v.myTurn && !v.autoPlay) {
      const id = ui.queued;
      ui.queued = null;
      if (v.legal.includes(id) && !v.canReveal && !v.makesTrump) ctx.act({ type: 'play', cardId: id });
      else { toast(v.legal.includes(id) ? 'You cannot follow suit. Choose again.' : 'Your next card does not fit any more. Choose another one.'); ctx.rerender(); }
    }
  }

  function onClick(e) {
    if (e.target.closest('[data-stop]') && !e.target.closest('button')) return;
    const el = e.target.closest('[data-mc]');
    const v = ui.latest, ctx = ui.ctx;
    if (!el || !v || !ctx || (el.classList.contains('overlay') && e.target !== el)) return;
    switch (el.dataset.mc) {
      case 'card': {
        const card = v.hand.find((c) => c.id === el.dataset.id);
        if (!card) return;
        if (v.phase === 'hideTrump') {
          if (!v.myTurn) return toast('The trump card is being laid aside');
          ui.selected = ui.selected === card.id ? null : card.id;
          return ctx.rerender();
        }
        if (v.phase !== 'playing') return toast('Wait for the next hand');
        if (v._hold) return toast('The trick is being collected…');
        if (v.autoPlay) return toast('Your last card is played automatically');
        if (v.myTurn) {
          if (!v.legal.includes(card.id)) return toast(v.mustTrump ? 'You must play a trump card' : 'You must follow the suit that was led');
          ui.queued = null;
          ctx.act({ type: 'play', cardId: card.id });
          return;
        }
        ui.queued = ui.queued === card.id ? null : card.id;
        toast(ui.queued ? 'This card is played when it is your turn, if it still fits.' : 'Taken back');
        ctx.rerender();
        break;
      }
      case 'hide': if (ui.selected) { const id = ui.selected; ui.selected = null; ctx.act({ type: 'hide', cardId: id }); } break;
      case 'reveal': ctx.act({ type: 'reveal' }); break;
      case 'scores': ui.scores = true; ctx.rerender(); break;
      case 'closeScores': ui.scores = false; ctx.rerender(); break;
      case 'rules': ctx.showRules(); break;
      case 'again': ctx.rematch(); break;
      case 'leave': ctx.leave(); break;
    }
  }

  let resizeTimer = null; // a phone that turns or whose address bar slides sends many of these: redraw once it is still
  window.addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(() => { if (ui.ctx && document.querySelector('.mc-game')) ui.ctx.rerender(); }, 120); });

  window.CardTable.register('mindicoat', { render });
})();
