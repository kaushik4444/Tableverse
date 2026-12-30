/* Property Rivals table renderer: an 11x11 board ring, tokens, dice, and phase-specific panels (buy, auction, debt, trade,
 * property manager). The server view carries the static board (v.squares / v.groups). Styles in propertyrivals.css. */
(() => {
  'use strict';
  const gi = (name, cls) => (window.TvIcons && window.TvIcons.g ? window.TvIcons.g(name, cls) : ''); // a small piece or shape (public/icons.js), decoration only
  const { esc } = window.CardTable;
  const ui = { ctx: null, v: null, root: null, seq: null, mgr: false, trade: null, bid: 0, scores: false,
    disp: {}, plans: {}, stepTimer: null, card: null, returnSq: null, bankruptArmed: null };
  // the event a bankruptcy first tap was made on: a later event (a payment, a new debt) makes the first tap count again
  const armKey = (v) => (v.event ? v.event.seq : 0);
  const STEP_MS = 620; // one square per step, the same on every walk of up to 20 squares: slow enough to follow every tile (the server waits for the same time: games/propertyrivals/board.js)
  const LONG = 20, stepMs = (n) => (n > LONG ? Math.round((LONG * STEP_MS) / n) : STEP_MS); // a card can send a token right round the board: never longer than 20 steps
  const DWELL_MS = 800; // the token rests on the square it lands on before the text and buttons follow
  const DIE = [1, 2, 3, 4, 5, 6].reduce((all, n) => { all[n] = `<i class="pr-die" style="background-image:var(--die${n})"></i>`; return all; }, ['']);
  const ICON = { start: gi('arrow'), fund: gi('fund'), surprise: gi('ask'), tax: gi('tax'), lockup: gi('lock'), rest: gi('cup'), golockup: gi('guard'), port: gi('anchor'), utility: gi('bulb') };

  /** Grid cell (1-based row, col) of square i on the 11x11 ring: 0 bottom-right, then clockwise. */
  function cell(i) {
    if (i <= 10) return [11, 11 - i];
    if (i <= 20) return [11 - (i - 10), 1];
    if (i <= 30) return [1, 1 + (i - 20)];
    return [1 + (i - 30), 11];
  }
  const colour = (v, i) => ['p-a', 'p-b', 'p-c', 'p-d', 'p-e', 'p-f'][i % 6];
  const name = (v, i) => (i === v.me ? 'You' : esc(v.players[i].name));
  const coins = (n) => `${gi('coin', 'coin')}${n}`;

  const shown = (p) => (ui.disp[p.id] === undefined ? p.pos : ui.disp[p.id]);

  /** Decide how a token gets from where it is shown to where the server says it is: walk square by square, or jump. */
  function planMoves(v) {
    const fresh = v.round === 1 && v.dice && v.dice[0] === 0; // a new game: nobody has rolled yet
    v.players.forEach((p, i) => {
      if (ui.disp[p.id] === undefined || fresh) { ui.disp[p.id] = p.pos; delete ui.plans[p.id]; return; }
      const from = ui.disp[p.id], to = p.pos;
      const current = ui.plans[p.id];
      if (current && current.to === to) return;
      if (from === to) { delete ui.plans[p.id]; return; }
      const fwd = (to - from + 40) % 40, bwd = 40 - fwd;
      const card = v.lastCard && v.lastCard.by === i ? v.lastCard.text : '';
      if (p.inLockup && to === 10) { ui.disp[p.id] = to; delete ui.plans[p.id]; return; } // sent to the lockup: no walking there
      const back = /back/i.test(card) && bwd <= 4;
      ui.plans[p.id] = { to, dir: back ? -1 : 1, ms: stepMs(back ? bwd : fwd), last: Date.now() };
    });
    if (Object.keys(ui.plans).length && !ui.stepTimer) ui.stepTimer = setInterval(stepTokens, 60);
  }
  function stepTokens() {
    if (!ui.root || !ui.root.isConnected) { clearInterval(ui.stepTimer); ui.stepTimer = null; ui.plans = {}; return; }
    const now = Date.now(); let changed = false;
    for (const id of Object.keys(ui.plans)) {
      const pl = ui.plans[id];
      if (ui.disp[id] === pl.to) { if (now >= pl.hold) { delete ui.plans[id]; changed = true; } continue; } // resting on the landing square
      if (now - (pl.last || 0) < pl.ms - 10) continue;
      pl.last = now; ui.disp[id] = (ui.disp[id] + pl.dir + 40) % 40; changed = true;
      if (ui.disp[id] === pl.to) pl.hold = now + DWELL_MS;
    }
    if (!Object.keys(ui.plans).length) { clearInterval(ui.stepTimer); ui.stepTimer = null; }
    if (changed) ui.ctx.rerender();
  }

  function squareHTML(v, i) {
    const s = v.squares[i], l = v.land[i], [r, c] = cell(i);
    const band = s.group ? `<i class="pr-band" style="background:${v.groups[s.group].color}"></i>` : `<i class="pr-ico">${ICON[s.type] || ''}</i>`;
    const price = s.price ? `<small>${s.price}</small>` : s.amount ? `<small>-${s.amount}</small>` : '';
    const own = l && l.owner >= 0 ? ` owned ${colour(v, l.owner)}${l.mortgaged ? ' mort' : ''}` : '';
    const badge = l && l.owner >= 0 && v.players[l.owner] ? `<span class="pr-owner" aria-hidden="true"></span>` : '';
    const houses = l && l.houses ? `<span class="pr-houses">${l.houses === 5 ? gi('hotel') : gi('house').repeat(l.houses)}</span>` : '';
    const here = v.players.map((p, k) => (!p.bankrupt && shown(p) === i ? `<span class="pr-tok ${colour(v, k)} ${k === v.turn ? 'now' : ''} ${ui.plans[p.id] && ui.disp[p.id] !== ui.plans[p.id].to ? 'walk' : ''}" title="${esc(p.name)}"></span>` : '')).join('');
    const corner = [0, 10, 20, 30].includes(i) ? ' corner' : '';
    const side = !corner && (c === 1 || c === 11) ? ' side' : ''; // low and wide: on a phone its letters and price share a line
    const word = Math.max(...s.name.split(/\s+/).map((w) => w.length)); // a long word gets a smaller font, so it fits whole
    const long = word >= 9 ? ' long longer' : word >= 8 ? ' long' : '';
    // on a phone a square is too small for its name: it shows the first letters, and the name is in its card (and for a screen reader)
    const code = s.price ? `<i class="pr-code" aria-hidden="true">${esc(/^Los /.test(s.name) ? 'LA' : s.group || s.type === 'port' || /port$/i.test(s.name) ? s.name.replace(/\s.*/, '').slice(0, 3) : '')}</i>` : '';
    // a city, port or utility opens its card when tapped (owner, rents, costs), not only from its owner's list
    const card = s.price ? ' data-pr="sqcard" data-tap="1"' : ''; // the pointer way in; the rivals list keeps the keyboard buttons
    return `<div class="pr-sq${own}${corner}${side}${long}" style="grid-row:${r};grid-column:${c}" data-sq="${i}"${card} title="${esc(s.name)}">${band}${badge}${code}<b>${esc(s.name).replace('Community', 'Commu\u00ADnity').replace('Rotterdam', 'Rotter\u00ADdam')}</b>${price}${houses}<div class="pr-here">${here}</div></div>`;
  }

  /** One line says what just happened. It replaces itself (nothing stacks or floats): the roll while the token walks, the outcome once it arrives. */
  function newsHTML(v, walking, cardShown) {
    const log = v.log || [];
    const skip = (e) => e.kind === 'info' || (e.kind === 'auction' && /^(bid|passed)/.test(e.card)) || (cardShown && e.kind === 'card');
    const e = walking ? [...log].reverse().find((x) => x.kind === 'roll' || x.kind === 'lockup') : [...log].reverse().find((x) => !skip(x));
    if (!e) return '';
    const text = e.by === 'System' || e.by === 'Table' ? e.card : `${e.by} ${e.card}`;
    return `<p class="pr-news k-${esc(e.kind)}" role="status">${esc(text)}</p>`;
  }

  function centerHTML(v) {
    const d = v.dice;
    const dice = d && d[0] ? `<div class="pr-dice" aria-label="Dice ${d[0]} and ${d[1]}"><span>${DIE[d[0]]}</span><span>${DIE[d[1]]}</span></div>` : '<div class="pr-dice"><span><i class="pr-die" style="background-image:var(--die5)"></i></span></div>';
    const walking = Object.keys(ui.plans).length > 0;
    const cardFresh = !walking && v.lastCard && v.event && v.event.seq - v.lastCard.seq <= 4;
    const card = cardFresh ? `<p class="pr-card ${v.lastCard.deck}"><b>${v.lastCard.deck === 'fund' ? 'Community Fund' : 'Surprise'}</b> ${esc(v.lastCard.text)}</p>` : '';
    const jack = v.options.jackpot ? `<small>Rest Stop jackpot ${coins(v.jackpot)}</small>` : '';
    const cur = v.players[v.turn];
    const turn = v.phase !== 'gameOver' && cur ? `<div class="pr-turn ${colour(v, v.turn)}"><span class="pr-turntok ${colour(v, v.turn)}"></span><b>${v.turn === v.me ? 'Your turn' : esc(cur.name) + '’s turn'}</b></div>` : '';
    return `<div class="pr-mid">${turn}${dice}${newsHTML(v, walking, cardFresh)}<small>Round ${v.round}${v.options.rounds !== 'off' ? (v.options.goal ? ' · first to ' + Number(v.options.goal).toLocaleString('en-GB') + ' net worth' : ' / ' + v.options.rounds) : ''}</small>${jack}${card}</div>`;
  }

  function guidance(v) {
    if (v.phase === 'gameOver') return v.winner === v.me ? 'You won!' : 'Game over';
    const who = esc(v.players[v.turn].name);
    if (v.me < 0) return `Watching: ${who}`;
    switch (v.phase) {
      case 'roll': return v.myTurn ? (v.players[v.me].inLockup ? 'You are in the lockup: roll doubles, pay, or use a card' : 'Your turn: roll the dice') : `${who} is rolling…`;
      case 'buy': return v.myTurn ? `Buy ${esc(v.squares[v.players[v.me].pos].name)}?` : `${who} is deciding whether to buy…`;
      case 'manage': return v.myTurn ? 'Build, trade, or end your turn' : `${who} is finishing the turn…`;
      case 'debt': return v.myTurn ? `You owe ${coins(v.debt.amount)}: raise cash or go bankrupt` : `${who} must raise ${coins(v.debt.amount)}`;
      case 'auction': return v.myTurn ? `Auction: bid on ${esc(v.squares[v.auction.sq].name)} or pass` : `Auction for ${esc(v.squares[v.auction.sq].name)}`;
      case 'trade': return v.myTurn ? 'Answer the trade offer' : 'A trade is on the table';
      default: return '';
    }
  }

  /** The card for one square: owner, buildings, rents and costs. Opened by tapping it on the board or in the rivals list. */
  function cardHTML(v) {
    const k = ui.card; const s = k == null ? null : v.squares[k];
    if (!s) return '';
    const l = v.land[k]; const info = v.info[k] || {};
    const owner = !l || l.owner < 0 ? 'Unowned (the bank)' : `${esc(v.players[l.owner].name)}${l.owner === v.me ? ' (you)' : ''}`;
    const swatch = s.group ? `<span class="pr-swatch" style="background:${v.groups[s.group].color}"></span>` : '';
    const kind = s.type === 'city' ? `${esc(v.groups[s.group].name)} colour group` : s.type === 'port' ? 'Port' : s.type === 'utility' ? 'Utility' : 'Square';
    const rows = [
      ['Owner', owner],
      ['Price to buy', coins(s.price)],
      ['Mortgage value (received when mortgaged)', coins(info.mortgage)],
      ['Unmortgage cost (mortgage plus 10%)', coins(info.unmortgage)],
    ];
    if (s.type === 'city') {
      const built = !l ? 'none' : l.houses === 0 ? 'none' : l.houses >= 5 ? 'hotel' : `${l.houses} house${l.houses === 1 ? '' : 's'}`;
      rows.splice(1, 0, ['Buildings', built], ['Mortgaged', l && l.mortgaged ? 'yes (no rent)' : 'no']);
      rows.push(['Rent right now', coins(info.rentNow)], ['Each house or hotel costs', coins(info.house)]);
    }
    const table = s.type === 'city' ? `<h3>Rent</h3><table class="pr-rent"><tbody>
        ${[['No buildings', s.rents[0]], ['1 house', s.rents[1]], ['2 houses', s.rents[2]], ['3 houses', s.rents[3]], ['4 houses', s.rents[4]], ['Hotel', s.rents[5]]]
          .map(([a, b]) => `<tr><th scope="row">${a}</th><td>${coins(b)}</td></tr>`).join('')}
      </tbody></table>
      <p class="hint">With no buildings the rent doubles when the owner holds the whole colour group. Building needs the whole group, an even spread of houses, and no mortgages in the group.</p>` : '';
    return `<div class="overlay pr-card-ov"><div class="sheet pr-cardsheet" role="dialog" aria-modal="true" aria-labelledby="pr-card-title">
      <div class="row" style="justify-content:space-between;align-items:flex-start;gap:10px"><h2 id="pr-card-title">${swatch}${esc(s.name)}</h2>
      <button type="button" class="btn small" data-pr="closeCard" aria-label="Close card">✕</button></div>
      <p class="hint" style="text-align:left;margin-top:0">${kind}</p>
      <dl class="pr-kv">${rows.map(([a, b]) => `<dt>${a}</dt><dd>${b}</dd>`).join('')}</dl>
      ${table}
    </div></div>`;
  }

  function playersHTML(v, ctx) {
    const lead = v.phase !== 'gameOver' ? window.CardTable.pt.leaderOf(v.players.length, (k) => (v.players[k].bankrupt ? -Infinity : v.players[k].netWorth), 1) : -1; // most net worth
    return `<ul class="pr-players">${v.players.map((p, i) => {
      const owned = v.land.reduce((n, l) => n + (l && l.owner === i ? 1 : 0), 0);
      const st = p.bankrupt ? 'bankrupt' : p.inLockup ? 'in lockup' : '';
      const mine = v.land.map((l, k) => (l && l.owner === i ? k : -1)).filter((k) => k >= 0);
      const holdings = mine.length ? `<span class="pr-hold">${mine.map((k) => { const s = v.squares[k]; const m = v.land[k].mortgaged ? ' mort' : ''; return `<button type="button" class="pr-hold-b" data-pr="card" data-sq="${k}" aria-label="${esc(s.name)}: open card" title="${esc(s.name)}"><i aria-hidden="true" class="${s.group ? '' : 'plain'}${m}" style="${s.group ? 'background:' + v.groups[s.group].color : ''}"></i></button>`; }).join('')}</span>` : '';
      const keep = p.keeps ? ` ${gi('ticket')}${p.keeps}` : '';
      return `<li data-vid="${esc(p.id)}" data-pid="${esc(p.id)}" class="${i === v.turn && v.phase !== 'gameOver' ? 'turn' : ''} ${p.bankrupt ? 'out' : ''}"><span class="pr-chip ${colour(v, i)}"></span><span class="pr-pn"><b>${i === lead ? `<span class="crown" title="Most net worth">${gi('crown')}</span> ` : ''}${esc(p.name)}${i === v.me ? ' (you)' : ''}</b><small><span class="pr-nw">net worth ${coins(p.netWorth)}</span>, ${owned} propert${owned === 1 ? 'y' : 'ies'}${keep} ${st}</small>${holdings}</span><span class="pr-cash" title="Cash: coins in hand">${coins(p.cash)}</span></li>`;
    }).join('')}</ul>`;
  }

  function mgrRow(v, k) {
    const s = v.squares[k], l = v.land[k], can = v.can;
    const btn = (kind, label, on) => `<button class="btn small ghost" data-pr="${kind}" data-sq="${k}" ${on ? '' : 'disabled'}>${label}</button>`;
    const grp = s.group ? `<i class="pr-band sm" style="background:${v.groups[s.group].color}"></i>` : '<i class="pr-band sm"></i>';
    const h = l.houses ? (l.houses === 5 ? ' hotel' : ` ${gi('house').repeat(l.houses)}`) : '';
    return `<li>${grp}<span class="pr-mn">${esc(s.name)}${h}${l.mortgaged ? ' <em>mortgaged</em>' : ''}</span>
      ${s.type === 'city' ? btn('build', 'Build', can.build.includes(k)) + btn('sell', 'Sell', can.sell.includes(k)) : ''}
      ${l.mortgaged ? btn('unmortgage', 'Redeem', can.unmortgage.includes(k)) : btn('mortgage', 'Mortgage', can.mortgage.includes(k))}</li>`;
  }

  function actionsHTML(v) {
    if (v.me < 0 || v.phase === 'gameOver') return '';
    if (Object.keys(ui.plans).length) return '<div class="pr-actions"><span class="hint">Moving…</span></div>'; // wait for the token to arrive
    const c = v.can, B = [];
    if (c.roll) B.push('<button class="btn big" data-pr="roll">Roll dice</button>');
    if (c.payLockup) B.push('<button class="btn" data-pr="payLockup">Pay 50 to leave</button>');
    if (c.useCard) B.push('<button class="btn" data-pr="useCard">Use free card</button>');
    if (v.phase === 'buy' && v.myTurn) { const s = v.squares[v.players[v.me].pos]; B.push(`<button class="btn big" data-pr="buy" ${c.buy ? '' : 'disabled'}>Buy ${esc(s.name)} ${coins(s.price)}</button><button class="btn ghost" data-pr="decline">${v.options.auction ? 'Auction it' : 'Pass'}</button>`); }
    if (c.endTurn) B.push(`<button class="btn big" data-pr="endTurn">${v.again ? 'Roll again' : 'End turn'}</button>`);
    if (v.phase === 'debt' && v.myTurn) B.push(`<button class="btn big" data-pr="pay" ${c.pay ? '' : 'disabled'}>Pay ${coins(v.debt.amount)}</button><button class="btn danger" data-pr="bankrupt">${ui.bankruptArmed !== null && ui.bankruptArmed === armKey(v) ? 'Tap again to go bankrupt' : 'Go bankrupt'}</button>`);
    if (c.propose) B.push('<button class="btn ghost" data-pr="tradeOpen">Trade</button>');
    const myProps = v.land.map((l, k) => (l && l.owner === v.me ? k : -1)).filter((k) => k >= 0);
    if (myProps.length) B.push(`<button class="btn ghost" data-pr="mgr" aria-expanded="${ui.mgr}">My properties (${myProps.length})</button>`);
    return `<div class="pr-actions">${B.join('')}</div>${ui.mgr ? `<ul class="pr-mgr panel">${myProps.map((k) => mgrRow(v, k)).join('')}</ul>` : ''}`;
  }

  function auctionHTML(v) {
    const a = v.auction; if (!a) return '';
    const s = v.squares[a.sq];
    const mine = v.myTurn && v.phase === 'auction';
    const min = a.high + 1;
    if (ui.bid < min) ui.bid = min;
    const cash = v.me >= 0 ? v.players[v.me].cash : 0;
    return `<div class="pr-panel panel"><h3>Auction · ${esc(s.name)} <small>list ${coins(s.price)}</small></h3>
      <p>${a.highBy >= 0 ? `High bid ${coins(a.high)} by ${name(v, a.highBy)}` : 'No bids yet'}</p>
      ${mine ? `<div class="pr-bid"><button class="btn small ghost" data-pr="bid-" aria-label="Lower bid">−10</button><input type="number" inputmode="numeric" min="${min}" max="${cash}" value="${ui.bid}" data-pr="bidv" aria-label="Your bid"><button class="btn small ghost" data-pr="bid+" aria-label="Raise bid">+10</button>
        <button class="btn" data-pr="bid" ${ui.bid >= min && ui.bid <= cash ? '' : 'disabled'}>Bid ${coins(ui.bid)}</button><button class="btn ghost" data-pr="passBid">Pass</button></div>` : '<p class="hint">Waiting for the next bidder…</p>'}</div>`;
  }

  function tradeOfferHTML(v) {
    const t = v.trade; if (!t) return '';
    const list = (ks) => ks.length ? ks.map((k) => esc(v.squares[k].name)).join(', ') : '—';
    const body = `<p><b>${name(v, t.from)}</b> offers ${list(t.give)}${t.giveCash ? ` + ${coins(t.giveCash)}` : ''}</p><p>for ${list(t.get)}${t.getCash ? ` + ${coins(t.getCash)}` : ''} from <b>${name(v, t.to)}</b></p>`;
    let btns = '';
    if (v.me === t.to) btns = '<button class="btn" data-pr="acceptTrade">Accept</button><button class="btn ghost" data-pr="declineTrade">Decline</button>';
    else if (v.me === t.from) btns = '<button class="btn ghost" data-pr="cancelTrade">Withdraw</button>';
    return `<div class="pr-panel panel"><h3>Trade offer</h3>${body}<div class="pr-actions">${btns}</div></div>`;
  }

  function tradeComposerHTML(v) {
    const t = ui.trade; if (!t || !v.can.propose) return '';
    const others = v.players.map((p, i) => ({ p, i })).filter(({ p, i }) => i !== v.me && !p.bankrupt);
    const pick = (owner, set, kind) => v.land.map((l, k) => (l && l.owner === owner && !l.houses ? k : -1)).filter((k) => k >= 0)
      .map((k) => `<button type="button" class="pr-pick ${set.has(k) ? 'on' : ''}" data-pr="${kind}" data-sq="${k}" aria-pressed="${set.has(k)}">${esc(v.squares[k].name)}</button>`).join('') || '<small>nothing to offer</small>';
    return `<div class="pr-panel panel"><h3>Propose a trade</h3>
      <div class="pr-chips">${others.map(({ p, i }) => `<button type="button" class="pr-pick ${t.target === i ? 'on' : ''}" data-pr="tTarget" data-i="${i}"><span class="pr-chip ${colour(v, i)}"></span>${esc(p.name)}</button>`).join('')}</div>
      ${t.target >= 0 ? `<p class="label">You give</p><div class="pr-chips">${pick(v.me, t.give, 'tGive')}</div><label class="pr-cashin">+ coins <input type="number" min="0" max="${v.players[v.me].cash}" value="${t.giveCash}" data-pr="tGiveCash"></label>
        <p class="label">You get</p><div class="pr-chips">${pick(t.target, t.get, 'tGet')}</div><label class="pr-cashin">+ coins <input type="number" min="0" max="${v.players[t.target].cash}" value="${t.getCash}" data-pr="tGetCash"></label>` : '<p class="hint">Pick a player to trade with</p>'}
      <div class="pr-actions"><button class="btn" data-pr="tSend" ${t.target >= 0 && (t.give.size || t.get.size || t.giveCash || t.getCash) ? '' : 'disabled'}>Send offer</button><button class="btn ghost" data-pr="tClose">Close</button></div></div>`;
  }

  function overlayHTML(v) {
    if (v.phase !== 'gameOver') return '';
    const rows = v.players.map((p, i) => ({ p, i })).sort((a, b) => (b.i === v.winner) - (a.i === v.winner) || b.p.netWorth - a.p.netWorth)
      .map(({ p, i }) => `<li class="${i === v.winner ? 'win' : ''}"><span>${i === v.winner ? gi('trophy') + ' ' : ''}<b>${esc(p.name)}${i === v.me ? ' (you)' : ''}</b></span><span>${p.bankrupt ? 'bankrupt' : coins(p.netWorth)}</span></li>`).join('');
    const title = v.me >= 0 ? (v.winner === v.me ? 'You won!' : 'Game over') : 'Game over';
    return `<div class="overlay"><div class="sheet"><h2>${title}</h2><p class="hint" style="text-align:left">${esc(v.players[v.winner].name)} wins. Net worth counts cash, properties and buildings.</p>
      <ul class="pr-final">${rows}</ul><div class="row" style="margin-top:12px">${ui.ctx.isHost ? '<button class="btn" data-pr="again">Play again</button>' : '<span class="hint">Waiting for the host to start another game</span>'}<button class="btn ghost" data-pr="leave">Leave table</button></div></div></div>`;
  }

  function react(v) {
    const e = v.event, snd = window.CardTable.sound;
    if (ui.seq === null) { ui.seq = e ? e.seq : 0; return; }
    if (!e || e.seq === ui.seq) return;
    ui.seq = e.seq;
    if (!snd) return;
    if (e.type === 'roll') snd.play('dice');
    else if (e.type === 'rent' || e.type === 'debt' || e.type === 'bankrupt') snd.play('lose');
    else if (e.type === 'over') snd.play(v.winner === v.me ? 'win' : 'lose');
    else if (e.type === 'traded' || e.type === 'bought' || e.type === 'sold') snd.play('collect');
  }

  function render(root, v, ctx) {
    const key = (ctx.room && ctx.room.code) + ':' + v.players.map((p) => p.id).join();
    const sameTable = ui.key === key; // a redraw of the same table keeps the side panel's scroll
    const sideEl0 = root.querySelector('.pr-side');
    const sideTop = sameTable && sideEl0 ? sideEl0.scrollTop : null;
    if (ui.key !== key) { ui.key = key; ui.disp = {}; ui.plans = {}; ui.seq = null; ui.card = null; ui.bankruptArmed = null; } // another table: start clean
    ui.ctx = ctx; ui.v = v; ui.root = root; react(v); planMoves(v);
    if (!v.can.propose) ui.trade = null;
    if (v.phase !== 'auction') ui.bid = 0;
    // going bankrupt cannot be undone: the first tap only arms it. Arming is tied to the event it was armed on, so a payment
    // (a new event) or a new debt clears it, and the second tap must follow a fresh first one
    if (v.phase !== 'debt' || !v.myTurn || ui.bankruptArmed !== armKey(v)) ui.bankruptArmed = null;
    const board = `<div class="pr-board" role="group" aria-label="Game board">${v.squares.map((_, i) => squareHTML(v, i)).join('')}<div class="pr-center">${centerHTML(v)}</div></div>`;
    const focus = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.pr : null;
    // a live redraw must not jump a reader back to the top of the city card's rent table
    const scrolled = ['.pr-card-ov', '.pr-cardsheet'].map((sel) => { const el = root.querySelector(sel); return el ? el.scrollTop : null; });
    root.innerHTML =`<div class="wz pr" data-game="propertyrivals">
      <div class="wz-top"><div class="wz-round"><b>Property Rivals</b><span class="label"> · round ${v.round}</span></div>
        ${CardTable.toolbarSeed('<button class="btn ghost small" data-pr="rules">Rules</button>', 'pr')}</div>
      ${board}
      <div class="pr-side">
        <div class="wz-status ${v.myTurn ? 'mine' : ''}"><span>${guidance(v)}</span></div>
        ${actionsHTML(v)}${auctionHTML(v)}${tradeOfferHTML(v)}${tradeComposerHTML(v)}${playersHTML(v, ctx)}
      </div>${overlayHTML(v)}${cardHTML(v)}</div>`;
    // keep keyboard focus on the control the player is using: the bid box, or the bankruptcy button after its first tap
    if (focus === 'bidv' || focus === 'bankrupt') { const el = root.querySelector(`[data-pr="${focus}"]`); if (el) el.focus(); }
    root.onclick = onClick; root.onchange = onChange;
    // the card takes focus when it opens and keeps it through live redraws; when it closes, focus returns to its holding
    ['.pr-card-ov', '.pr-cardsheet'].forEach((sel, i) => { const el = root.querySelector(sel); if (el && scrolled[i] != null) el.scrollTop = scrolled[i]; });
    const sideNow = root.querySelector('.pr-side'); if (sideNow && sideTop != null) sideNow.scrollTop = sideTop;
    // focus moves without scrolling, so the restored position is kept
    if (ui.card != null) {
      const sheet = root.querySelector('.pr-cardsheet');
      if (sheet && !sheet.contains(document.activeElement)) { const x = sheet.querySelector('[data-pr="closeCard"]'); if (x) x.focus({ preventScroll: true }); }
    } else if (ui.returnSq != null) {
      const back = root.querySelector(`[data-pr="card"][data-sq="${ui.returnSq}"]`);
      if (back) back.focus({ preventScroll: true });
      ui.returnSq = null;
    }
  }

  function onChange(e) {
    const el = e.target.closest('[data-pr]'); if (!el) return;
    const n = Math.max(0, Math.floor(Number(el.value) || 0));
    const t = ui.trade;
    if (el.dataset.pr === 'bidv') { ui.bid = n; ui.ctx.rerender(); }
    else if (t && el.dataset.pr === 'tGiveCash') { t.giveCash = n; ui.ctx.rerender(); }
    else if (t && el.dataset.pr === 'tGetCash') { t.getCash = n; ui.ctx.rerender(); }
  }

  function closeCard() {
    if (ui.card == null) return;
    ui.returnSq = ui.card; ui.card = null;
    if (ui.ctx) ui.ctx.rerender();
  }

  // Escape closes the card; Tab stays on its close button while it is open
  document.addEventListener('keydown', (e) => {
    if (ui.card == null) return;
    if (e.key === 'Escape') { e.preventDefault(); closeCard(); }
    // only trap Tab while the card is on screen (an end-of-game sequence hides it with display: none)
    else if (e.key === 'Tab') { const x = document.querySelector('.pr-cardsheet [data-pr="closeCard"]'); if (x && x.getClientRects().length) { e.preventDefault(); x.focus(); } }
  });

  function onClick(e) {
    const el = e.target.closest('[data-pr]'); const v = ui.v, ctx = ui.ctx;
    if (!el || !v || el.tagName === 'INPUT') return;
    const sqi = Number(el.dataset.sq); const act = (a) => ctx.act(a);
    const toggle = (set) => { if (set.has(sqi)) set.delete(sqi); else set.add(sqi); ctx.rerender(); };
    switch (el.dataset.pr) {
      case 'bankrupt':
        if (ui.bankruptArmed !== armKey(v)) { ui.bankruptArmed = armKey(v); ctx.rerender(); break; }
        ui.bankruptArmed = null; act({ type: 'bankrupt' }); break;
      case 'roll': case 'payLockup': case 'useCard': case 'buy': case 'decline': case 'endTurn': case 'pay':
      case 'acceptTrade': case 'declineTrade': case 'cancelTrade': case 'passBid': act({ type: el.dataset.pr }); break;
      case 'build': case 'sell': case 'mortgage': case 'unmortgage': act({ type: el.dataset.pr, square: sqi }); break;
      case 'mgr': ui.mgr = !ui.mgr; ctx.rerender(); break;
      case 'bid-': ui.bid = Math.max(v.auction.high + 1, ui.bid - 10); ctx.rerender(); break;
      case 'bid+': ui.bid += 10; ctx.rerender(); break;
      case 'bid': act({ type: 'bid', amount: ui.bid }); break;
      case 'tradeOpen': ui.trade = ui.trade ? null : { target: -1, give: new Set(), get: new Set(), giveCash: 0, getCash: 0 }; ctx.rerender(); break;
      case 'tClose': ui.trade = null; ctx.rerender(); break;
      case 'tTarget': ui.trade.target = Number(el.dataset.i); ui.trade.get = new Set(); ui.trade.getCash = 0; ctx.rerender(); break;
      case 'tGive': toggle(ui.trade.give); break;
      case 'tGet': toggle(ui.trade.get); break;
      case 'tSend': { const t = ui.trade; ui.trade = null; act({ type: 'propose', target: v.players[t.target].id, give: [...t.give], get: [...t.get], giveCash: t.giveCash, getCash: t.getCash }); break; }
      case 'card': case 'sqcard': ui.card = sqi; ui.returnSq = null; ctx.rerender(); break;
      case 'closeCard': closeCard(); break;
      case 'rules': ctx.showRules(); break;
      case 'again': ctx.rematch(); break;
      case 'leave': ctx.leave(); break;
    }
  }

  window.CardTable.register('propertyrivals', { render });
})();
