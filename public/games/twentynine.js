/* 29 table renderer. Shares table.css with Wizard. */
(() => {
  'use strict';
  const gi = (name, cls) => (window.TvIcons && window.TvIcons.g ? window.TvIcons.g(name, cls) : ''); // a small piece or shape (public/icons.js), decoration only
  const { esc, toast, pt } = window.CardTable;

  // 4-colour suits: the CSS classes suit-R/Y/G/B are shared with Wizard.
  // Shows the points the bidding team needs when a marriage has changed the bid (marriageBid option).
  const bidNote = (v) => (v.bidTarget != null && v.bidTarget !== v.highBid ? ` <small>(needs ${v.bidTarget})</small>` : '');

  const SUITS = {
    S: { sym: '♠', name: 'Spades', cls: 'suit-K' },
    H: { sym: '♥', name: 'Hearts', cls: 'suit-R' },
    D: { sym: '♦', name: 'Diamonds', cls: 'suit-R' },
    C: { sym: '♣', name: 'Clubs', cls: 'suit-K' },
  };
  const ui = { selected: null, queuedCard: null, bid: null, scores: false, shownKey: null, timer: null, prevTrick: new Set(), ctx: null, latest: null, hand: 0, prevPhase: null };

  const courtPip = (c, s) => { const art = window.CardTable.pt.courtHTML(c.rank, c.suit); return art || `<span class="pip">${s.sym}</span>`; };
  function cardHTML(c, { tag = 'div', cls = '', attrs = '' } = {}) {
    const s = SUITS[c.suit];
    const pts = c.pts ? `<span class="cpts" title="${c.pts} point${c.pts > 1 ? 's' : ''}">${c.pts}</span>` : '';
    return `<${tag} class="card ${s.cls} ${cls}" aria-label="${esc(c.rank + ' of ' + s.name)}${c.pts ? ', ' + c.pts + ' points' : ''}" ${attrs}><span class="rk">${esc(c.rank)}<i>${s.sym}</i></span>${courtPip(c, s)}${pts}<span class="rk br">${esc(c.rank)}<i>${s.sym}</i></span></${tag}>`;
  }
  const suitPill = (s) => `<span class="pill ${SUITS[s].cls}"><b>${SUITS[s].sym}</b> ${SUITS[s].name}</span>`;
  const teamOf = (i) => i % 2;
  // Spectators have no seat (me = -1): treat Team A as "us".
  const myTeam = (v) => (v.me >= 0 ? teamOf(v.me) : 0);
  const usName = (v) => (v.me >= 0 ? 'Your team' : 'Team A');
  const themName = (v) => (v.me >= 0 ? 'Opponents' : 'Team B');

  function sizes(v) {
    const w = window.innerWidth;
    const h = window.innerHeight;
    let cw = w < 480 ? 62 : w < 900 ? 78 : 90;
    if (h <= 700) cw = Math.min(cw, 54); // short phones: smaller cards so the table, bid panel and hand fit one screen
    const tcw = w < 480 ? 50 : w < 900 ? 62 : 76;
    const n = v.hand.length;
    const wide = Math.min(w, 980) - 20;
    // the page's edges and the hand's own; a phone on its side has the hand in the right-hand column
    const avail = (h <= 500 && w > h ? Math.max(320, (wide - 24) * 0.9 / 1.9) : wide) - 8;
    return { cw, tcw, ...pt.fan(n, cw, avail) };
  }

  function relation(v, i) {
    if (v.me < 0) return teamOf(i) === 0 ? 'Team A' : 'Team B';
    if (i === v.me) return 'You';
    return teamOf(i) === teamOf(v.me) ? 'Partner' : 'Opponent';
  }

  function statusText(v) {
    const name = (i) => esc(v.players[i].name);
    if (v._hold && v.lastTrick) return `${name(v.lastTrick.winner)} wins the trick${v.lastTrick.points ? ' (' + v.lastTrick.points + ' pt' + (v.lastTrick.points > 1 ? 's' : '') + ')' : ''}!`;
    if (v.phase === 'playing' && v.autoPlay) return 'Last cards: yours is played automatically…';
    if (ui.queuedCard && v.phase === 'playing' && !v.myTurn) {
      const queued = v.hand.find((c) => c.id === ui.queuedCard);
      if (queued) return `${name(v.turn)} is playing… ${queued.rank} of ${SUITS[queued.suit].name} queued for your turn.`;
    }
    switch (v.phase) {
      case 'bidding':
        return v.myTurn ? `Your bid: ${v.minBid} to ${v.maxBid}, or pass` : `${name(v.turn)} is bidding…`;
      case 'chooseTrump':
        return v.myTurn ? 'You won the bid. Choose your trump suit (kept secret).' : `${name(v.highBidder)} is choosing trump…`;
      case 'challenge':
        return v.myTurn ? (v.multiplier === 1 ? 'Challenge the bid to double its stakes, or skip.' : 'Re-challenge to redouble the stakes, or skip.') : `${name(v.turn)} is deciding on the challenge…`;
      case 'playing':
        if (v.myTurn) {
          if (v.canReveal) return 'You can’t follow suit. Show the trump, or discard.';
          if (v.mustTrump) return 'Trump is shown. Play a trump card.';
          if (!v.trick.length && v.lastTrick && v.lastTrick.winner === v.me) return 'You won the trick! Your turn to lead.';
          return wonPrefix(v) + (ui.selected ? 'Tap the card again, or press Play' : 'Your turn. Pick a card.');
        }
        return wonPrefix(v) + `${name(v.turn)} is playing…`;
      case 'handEnd':
        return 'Hand complete';
      default:
        return 'Game over';
    }
  }

  function trumpHTML(v) {
    if (v.trumpSuit) return `<div><span class="label">Trump${v.trumpRevealed ? '' : ' · secret'}</span><div>${suitPill(v.trumpSuit)}</div></div>`;
    if (v.trumpSet) return '<div><span class="label">Trump</span><div><b>Hidden</b></div></div>';
    return '<div><span class="label">Trump</span><div><b>Not chosen</b></div></div>';
  }

  // The trump as a compact strip item, shown on phones only (CSS). The header copy is hidden there so the hand keeps its place.
  function miniTrumpHTML(v) {
    // The symbols are hidden from assistive tech; the sr-only text says the suit and state, which the header and corner copies (hidden on phones) would otherwise say.
    const visible = (inner) => `<span aria-hidden="true">${inner}</span>`;
    const sr = (text) => `<span class="sr-only">${text}</span>`;
    if (v.trumpSuit) {
      const s = SUITS[v.trumpSuit];
      return `<span class="label">Trump</span>${visible(`<span class="pill ${s.cls}"><b>${s.sym}</b></span>${v.trumpRevealed ? '' : `<small>${gi('lock')}</small>`}`)}${sr(`: ${s.name}${v.trumpRevealed ? '' : ', secret'}`)}`;
    }
    if (v.trumpSet) return `<span class="label">Trump</span>${visible(`<b>${gi('lock')}</b>`)}${sr(': chosen, hidden')}`;
    return `<span class="label">Trump</span>${visible('<b>–</b>')}${sr(': not chosen yet')}`;
  }

  function scoreStrip(v) {
    const mine = myTeam(v);
    const us = mine, them = 1 - mine;
    const bid = v.highBidder >= 0 && v.phase !== 'bidding' ? `<span class="bidinfo">Bid ${v.highBid}${bidNote(v)} by ${esc(v.players[v.highBidder].name)}</span>` : '';
    return `<div class="t29-strip">
      <div class="tbox us"><span class="label">${v.teamScore[us] > v.teamScore[them] ? `<span class="crown">${gi('crown')}</span> ` : ''}${usName(v)}</span><b>${v.teamScore[us]}</b><small>this hand ${v.handPoints[us]}</small></div>
      ${bid}
      <div class="tbox them"><span class="label">${v.teamScore[them] > v.teamScore[us] ? `<span class="crown">${gi('crown')}</span> ` : ''}${themName(v)}</span><b>${v.teamScore[them]}</b><small>this hand ${v.handPoints[them]}</small></div>
    </div>`;
  }

  function seatHTML(v, ctx, i) {
    const p = v.players[i];
    const turn = v.turn === i;
    const b = v.bids[i];
    const sub = v.phase === 'bidding' ? (v.passed?.[i] || b === 'pass' ? 'passed' : b === null ? (turn ? 'bidding…' : 'waiting') : `bid ${b}`) : v.highBidder === i ? `bidder · ${v.highBid}` : relation(v, i);
    return pt.seatHTML({ pid: p.id, name: p.name, avatar: pt.avatarOf(ctx.room, p.id), sub, turn, dealer: i === v.dealer, first: i === (v.dealer + 1) % 4, me: i === v.me, team: teamOf(i) === myTeam(v) ? 0 : 1 });
  }

  function cornerHTML(v) {
    let h;
    // The trump part is its own span: on phones the strip or bid box shows the trump, so the corner keeps only the bid (table.css).
    if (v.trumpSuit) h = `<span class="t29-corner-trump">Trump${v.trumpRevealed ? '' : ' (secret)'}<br>${suitPill(v.trumpSuit)}</span>`;
    else if (v.trumpSet) h = '<span class="t29-corner-trump">Trump<br><b>hidden</b></span>';
    else h = v.phase === 'bidding' ? 'Bidding…' : 'Choosing trump…';
    if (v.highBidder >= 0 && v.phase !== 'bidding') h += `<br>Bid <b>${v.highBid}</b>${bidNote(v)} · ${esc(v.players[v.highBidder].name)}`;
    return `<div class="cap">${h}</div>`;
  }

  const wonPrefix = (v) =>
    v.phase === 'playing' && !v.trick.length && v.lastTrick
      ? `${esc(v.players[v.lastTrick.winner].name)} won${v.lastTrick.points ? ' ' + v.lastTrick.points + ' pt' + (v.lastTrick.points > 1 ? 's' : '') : ' the trick'}. `
      : '';

  function tableHTML(v, ctx) {
    const live = v.trick.length > 0;
    const shown = live ? v.trick : (v._hold && v.lastTrick) ? v.lastTrick.cards : [];
    const winner = !live && v.lastTrick ? v.lastTrick.winner : -1;
    const ids = new Set(shown.map((t) => t.card.id));
    const html = pt.tableHTML({
      n: 4,
      me: v.me,
      seat: (i) => seatHTML(v, ctx, i),
      collect: v._hold === 'sweep' ? v.lastTrick.winner : undefined,
      card: (i) => {
        const t = shown.find((x) => x.player === i);
        return t ? { html: cardHTML(t.card, { cls: !ui.prevTrick.has(t.card.id) ? 'pop' : '' }), win: i === winner, lead: live && i === v.trickLeader } : null;
      },
      corner: cornerHTML(v),
    });
    ui.prevTrick = ids;
    return html;
  }

  function controlsHTML(v) {
    if (v.phase === 'challenge' && v.myTurn) {
      const doubling = v.multiplier === 1;
      return `<div class="bidbox"><div class="label"><span class="t29-mini-trump">${miniTrumpHTML(v)}</span> ${doubling ? 'Challenge: double the stakes? A doubled hand counts twice.' : 'Re-challenge: redouble the stakes? A redoubled hand counts four times.'}</div>
        <div class="row" style="gap:6px"><button class="btn ghost small" data-t9="accept">Skip (play at current stakes)</button>
        <button class="btn small" data-t9="${doubling ? 'double' : 'redouble'}">${doubling ? 'Challenge: double (×2)' : 'Re-challenge: redouble (×4)'}</button></div></div>`;
    }
    if (v.phase === 'chooseTrump' && v.myTurn) {
      const mine = [...new Set(v.hand.map((c) => c.suit))];
      // The status line is hidden while this box follows it (game-ux.css), so the phone copy of the trump indicator goes here.
      return `<div class="bidbox"><div class="label"><span class="t29-mini-trump">${miniTrumpHTML(v)}</span> Choose trump<span class="t29-hint"> (only suits you hold)</span></div><div class="bidgrid">${mine
        .map((s) => `<button class="suitbtn ${SUITS[s].cls}" data-t9="trump" data-s="${s}"><b>${SUITS[s].sym}</b> ${SUITS[s].name}</button>`)
        .join('')}</div></div>`;
    }
    if (v.phase === 'bidding' && v.myTurn) {
      const btns = [];
      for (let i = v.minBid; i <= v.maxBid; i++) btns.push(`<button class="bidbtn ${ui.bid === i ? 'on' : ''}" aria-pressed="${ui.bid === i}" data-t9="pick" data-n="${i}">${i}</button>`);
      return `<div class="bidbox"><div class="row" style="justify-content:space-between"><span class="label">${v.highBidder >= 0 ? `Current bid: ${v.highBid}` : 'No bid yet'}</span>
        <span class="row" style="gap:6px"><button class="btn ghost small" data-t9="pass" ${v.canPass ? '' : 'disabled'}>Pass</button>
        <button class="btn small" data-t9="bid" ${ui.bid === null ? 'disabled' : ''}>${ui.bid === null ? 'Pick a bid' : `Bid ${ui.bid}`}</button></span></div>
        <div class="bidgrid">${btns.join('')}</div>${v.canPass ? '' : '<div class="hint">Everyone passed, so as dealer you must bid.</div>'}</div>`;
    }
    return '';
  }

  function handHTML(v, z) {
    const can = v.phase === 'playing' && v.myTurn;
    const legal = new Set(v.legal);
    return v.hand
      .map((c, i) => {
        const cls = [can && legal.has(c.id) ? 'playable' : '', can && !legal.has(c.id) ? 'dim' : '', ui.selected === c.id || ui.queuedCard === c.id ? 'sel' : ''].join(' ');
        return pt.fanBreak(z, i) + cardHTML(c, { tag: 'button', cls: 'hc ' + cls, attrs: `data-t9="card" data-id="${c.id}" aria-pressed="${ui.selected === c.id}" style="${pt.fanStyle(z, i)}"` });
      })
      .join('');
  }

  // The bid as played: the points needed (a marriage can change it), and the multiplier when the hand was doubled.
  const bidText = (h) => (h.target !== undefined && h.target !== h.bid ? `${h.target} <small>(bid ${h.bid})</small>` : `${h.bid}`);
  const signed = (n) => `${n > 0 ? '+' : '−'}${Math.abs(n)}`;
  // Game points this hand gave the bidding team. h.game is already signed from the bidding team's side and includes any multiplier,
  // so the label always names the bidding team, whatever the sign.
  const gameText = (h, mine, v) => {
    const who = teamOf(h.bidder) === mine ? (v.me >= 0 ? 'us' : 'A') : (v.me >= 0 ? 'them' : 'B');
    return `${signed(h.game)} ${who}${h.multiplier > 1 ? ` <small>(×${h.multiplier})</small>` : ''}`;
  };

  function historyTable(v) {
    const mine = myTeam(v);
    const rows = v.history
      .map((h) => {
        const t = teamOf(h.bidder);
        return `<tr><td>#${h.hand}</td><td>${esc(v.players[h.bidder].name)}</td><td>${bidText(h)}</td><td>${SUITS[h.trumpSuit].sym}</td><td>${h.points[mine]}–${h.points[1 - mine]}</td><td class="${h.made ? 'pos' : 'neg'}">${gameText(h, mine, v)}</td></tr>`;
      })
      .join('');
    return `<div class="score-wrap"><table class="score"><thead><tr><th>Hand</th><th>Bidder</th><th>Bid</th><th>Trump</th><th>Points (us–them)</th><th>Result</th></tr></thead><tbody>${rows || '<tr><td colspan="6" class="hint">No hands finished yet</td></tr>'}</tbody></table></div>`;
  }

  function overlayHTML(v) {
    if (ui.scores) {
      return `<div class="overlay" data-t9="closeScores"><div class="sheet" data-stop="1"><h2>Scoreboard</h2>${scoreStrip(v)}${historyTable(v)}<div class="row" style="margin-top:12px"><button class="btn" data-t9="closeScores">Close</button><button class="btn ghost" data-t9="rules">How to play</button></div></div></div>`;
    }
    const key = v.phase + ':' + v.handNo;
    if ((v.phase !== 'handEnd' && v.phase !== 'gameOver') || ui.shownKey !== key) return '';
    const h = v.history[v.history.length - 1];
    const mine = myTeam(v);
    const bidderMine = teamOf(h.bidder) === mine;
    const result = `<p><b>${esc(v.players[h.bidder].name)}</b> (${bidderMine ? usName(v).toLowerCase() : themName(v).toLowerCase()}) bid <b>${bidText(h)}</b> with trump ${SUITS[h.trumpSuit].sym} and took <b>${h.points[teamOf(h.bidder)]}</b> points: <b class="${h.made ? 'pos' : 'neg'}">${h.made ? 'bid made' : 'bid failed'}</b>. Hand result: ${gameText(h, mine, v)}.</p>
      <p>Hand points: ${usName(v).toLowerCase()} ${h.points[mine]}, ${themName(v).toLowerCase()} ${h.points[1 - mine]}.<br>Game points: ${usName(v).toLowerCase()} <b>${h.score[mine]}</b>, ${themName(v).toLowerCase()} <b>${h.score[1 - mine]}</b>.</p>`;
    if (v.phase === 'handEnd') {
      return `<div class="overlay"><div class="sheet"><h2>Hand ${v.handNo} complete</h2>
        ${window.CardTable.readyBox(ui.ctx, { title: 'Ready for the next hand?', cls: 'in-sheet' })}${result}</div></div>`;
    }
    const won = v.winnerTeam === mine;
    const title = v.me < 0 ? `${v.winnerTeam === 0 ? 'Team A' : 'Team B'} won!` : won ? 'Your team won!' : 'Your team lost';
    return `<div class="overlay"><div class="sheet"><h2>${title}</h2>${result}
      <div class="row">${ui.ctx.isHost ? '<button class="btn" data-t9="again">Play again</button>' : '<span class="hint">Waiting for the host to start another game</span>'}
      <button class="btn ghost" data-t9="scores">Full scoreboard</button></div></div></div>`;
  }

  function render(root, view, ctx) {
    const hold = pt.trickHold(view, ctx.rerender, ctx.room && ctx.room.code);
    const v = Object.assign({}, view, { myTurn: view.myTurn && !hold.active, _hold: hold.active ? hold.phase : null });
    ui.ctx = ctx;
    ui.latest = v;
    const tableNow = (ctx.room && ctx.room.code) || '';
    if (ui.shownTable !== tableNow) { ui.shownTable = tableNow; ui.shownKey = null; }
    // The table's own final result, in place of app.js's generic always-fanfare fallback: a losing team hears it too.
    if (ui.prevPhase && ui.prevPhase !== 'gameOver' && v.phase === 'gameOver' && window.CardTable.sound) {
      window.CardTable.sound.play(v.winnerTeam === myTeam(v) ? 'fanfare' : 'lose');
    }
    ui.prevPhase = v.phase;
    if (v.handNo !== ui.hand) {
      ui.hand = v.handNo;
      ui.bid = null;
      ui.selected = null;
      ui.queuedCard = null;
      ui.prevTrick = new Set();
    }
    if (!v.myTurn || v.phase !== 'playing' || !v.hand.some((c) => c.id === ui.selected)) ui.selected = null;
    if (ui.queuedCard && (v.phase !== 'playing' || !v.hand.some((c) => c.id === ui.queuedCard))) ui.queuedCard = null;
    if (!v.myTurn || v.phase !== 'bidding' || (ui.bid !== null && ui.bid < v.minBid)) ui.bid = null;

    const key = v.phase + ':' + v.handNo;
    // the pending result belongs to one table and hand: a timer from another table is cancelled, so it cannot hide this table's result
    const tableCode = (ctx.room && ctx.room.code) || '';
    const want = tableCode + '|' + key;
    if (ui.timer && ui.timerWant !== want) { clearTimeout(ui.timer); ui.timer = null; }
    if ((v.phase === 'handEnd' || v.phase === 'gameOver') && ui.shownKey !== key && !ui.timer) {
      ui.timerWant = want;
      ui.timer = setTimeout(() => {
        ui.timer = null;
        const cur = ui.latest;
        const here = ui.ctx && ui.ctx.room && ui.ctx.room.code;
        if (cur && cur.phase + ':' + cur.handNo === key && (here || '') === tableCode && document.querySelector('.t29')) {
          ui.shownKey = key;
          ui.ctx.rerender();
        }
      }, pt.END_HOLD_MS);
    }

    const sideKey = ctx.room && ctx.room.code;
    const sameSideTable = ui.sideKey === sideKey; ui.sideKey = sideKey;
    const sideEl = root.querySelector('.wz-side');
    const sideTop = sameSideTable && sideEl ? sideEl.scrollTop : null;
    const handEl = root.querySelector('.hand');
    const scroll = handEl ? handEl.scrollLeft : 0;
    const z = sizes(v);
    const canPlay = v.phase === 'playing' && v.myTurn && ui.selected && !v.autoPlay;
    root.innerHTML = `
    <div class="wz t29" style="--cw:${z.cw}px;--tcw:${z.tcw}px;--cw0:${z.cw}px">
      <div class="wz-top">
        <div class="wz-round"><b>Hand ${v.handNo}</b>${v.multiplier > 1 ? ` <b class="t29-stakes" title="Stakes: this hand is worth ×${v.multiplier}">×${v.multiplier}</b>` : ''}<span class="label"> · to ${v.options.target}</span></div>
        <div class="wz-trump">${trumpHTML(v)}</div>
        ${CardTable.toolbarSeed('<button class="btn ghost small" data-t9="scores">Scores</button>', 't9')}
      </div>
      ${scoreStrip(v)}
      ${tableHTML(v, ctx)}
      <div class="wz-side">
        <div class="wz-status ${v.myTurn ? 'mine' : ''}"><div class="t29-mini-trump">${miniTrumpHTML(v)}</div><span>${statusText(v)}</span>
          ${v.canReveal ? '<button class="btn small" data-t9="reveal">Show trump</button>' : ''}
          ${v.canDeclareMarriage ? `<button class="btn small" data-t9="marriage">${v.options.marriageBid ? 'Declare K–Q (changes bid)' : 'Declare K–Q (+4)'}</button>` : ''}
          ${canPlay ? '<button class="btn small" data-t9="play">Play</button>' : ''}</div>
        ${controlsHTML(v)}
        <div class="hand"><div class="hand-in">${handHTML(v, z)}</div></div>
      </div>
      ${overlayHTML(v)}
    </div>`;
    // the same table keeps the side panel's scroll (a bid or a card chosen mid-scroll must not move the panel back to the top)
    const sideNow = root.querySelector('.wz-side'); if (sideNow && sideTop != null) sideNow.scrollTop = sideTop;
    const h2 = root.querySelector('.hand');
    if (h2) h2.scrollLeft = scroll;
    root.onclick = onClick;
    if (ui.queuedCard && v.phase === 'playing' && v.myTurn && !v._hold && !v.autoPlay) {
      const id = ui.queuedCard;
      ui.queuedCard = null;
      if (v.legal.includes(id)) {
        ui.selected = id;
        ctx.act({ type: 'play', cardId: id });
      } else {
        toast('Your queued card is no longer legal. Choose another card.');
        ui.selected = null;
        ctx.rerender();
      }
    }
  }

  function onClick(e) {
    if (e.target.closest('[data-stop]') && !e.target.closest('button')) return;
    const el = e.target.closest('[data-t9]');
    if (!el) return;
    const v = ui.latest;
    const ctx = ui.ctx;
    if (!v || !ctx) return;
    if (el.classList.contains('overlay') && e.target !== el) return;
    switch (el.dataset.t9) {
      case 'card': {
        const card = v.hand.find((c) => c.id === el.dataset.id);
        if (!card) return;
        if (v.phase !== 'playing') return toast(v.phase === 'bidding' ? 'Bidding comes first' : v.phase === 'chooseTrump' ? 'Trump is being chosen' : 'Wait for the next hand');
        if (v._hold) return toast('The trick is being collected…');
        if (v.autoPlay) return toast('Your last card is played automatically');
        if (v.myTurn) {
          if (!v.legal.includes(card.id)) return toast(v.mustTrump ? 'You must play a trump card' : 'You must follow the lead suit if you can');
          ui.selected = card.id;
          ui.queuedCard = null;
          ctx.act({ type: 'play', cardId: card.id });
          break;
        }
        if (ui.queuedCard === card.id) {
          ui.queuedCard = null;
          toast('Queued card cleared');
        } else {
          ui.queuedCard = card.id;
          toast('Card queued. It will play automatically on your turn if still legal.');
        }
        ctx.rerender();
        break;
      }
      case 'play':
        if (ui.selected) {
          const id = ui.selected;
          ui.selected = null;
          ctx.act({ type: 'play', cardId: id });
        }
        break;
      case 'reveal':
        ctx.act({ type: 'reveal' });
        break;
      case 'marriage':
        ctx.act({ type: 'marriage' });
        break;
      case 'double':
      case 'redouble':
      case 'accept':
        ctx.act({ type: el.dataset.t9 });
        break;
      case 'pick':
        ui.bid = Number(el.dataset.n);
        ctx.rerender();
        break;
      case 'bid':
        if (ui.bid !== null) {
          const amount = ui.bid;
          ui.bid = null;
          ctx.act({ type: 'bid', amount });
        }
        break;
      case 'pass':
        ctx.act({ type: 'bid', pass: true });
        break;
      case 'trump':
        ctx.act({ type: 'chooseTrump', suit: el.dataset.s });
        break;
      case 'scores':
        ui.scores = true;
        ctx.rerender();
        break;
      case 'closeScores':
        ui.scores = false;
        ctx.rerender();
        break;
      case 'rules':
        ctx.showRules();
        break;
      case 'next':
        ctx.ready();
        break;
      case 'again':
        ctx.rematch();
        break;
      case 'leave':
        ctx.leave();
        break;
    }
  }

  // a resize fires many times a second while a phone rotates or its address bar slides: redraw once it settles
  let resizeTimer = null;
  window.addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(() => { if (ui.ctx && ui.latest && ui.latest.game === 'twentynine' && document.querySelector('.t29')) ui.ctx.rerender(); }, 120); });

  window.CardTable.register('twentynine', { render });
})();
