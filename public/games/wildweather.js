/* Wild Weather table renderer: seats round the table, the stock and the discards in the middle with what fits next, the weather that lasts,
 * your hand, and a sheet for the cards that ask something (a player, a colour, a number, cards to give away). Every event is said in words
 * and the weather is held up for everybody to read. Styles and card faces in wildweather.css. */
(() => {
  'use strict';
  const { esc, pt } = window.CardTable;

  // a shape beside every colour, so the cards can be told apart without colour
  const SHAPE = {
    S: '<circle cx="12" cy="12" r="5.2"/><path d="M12 1.5v3.6M12 18.9v3.6M1.5 12h3.6M18.9 12h3.6M4.6 4.6l2.5 2.5M16.9 16.9l2.5 2.5M4.6 19.4l2.5-2.5M16.9 7.1l2.5-2.5" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/>',
    R: '<path d="M12 1.5c4 5.6 7.2 9 7.2 13.2a7.2 7.2 0 0 1-14.4 0C4.8 10.5 8 7.1 12 1.5z"/>',
    B: '<path d="M3 21C2 9.5 9 2.5 21.5 2.5 22 14.5 15.5 21 7.2 18.7L4.8 21.8z"/>',
    D: '<path d="M15.5 1.8a10.3 10.3 0 1 0 6.7 14.6A9 9 0 0 1 15.5 1.8z"/>',
  };
  const COLOURS = { S: 'Sun', R: 'Rain', B: 'Breeze', D: 'Dusk' };
  const ORDER = ['S', 'R', 'B', 'D'];
  const NAMES = { detour: 'Detour', trade: 'Trade Winds', pour: 'Downpour', parcel: 'Parcel', forecast: 'Forecast', burst: 'Cloudburst', umbrella: 'Umbrella', storm: 'Storm' };
  const WEATHER = {
    heatwave: ['Heatwave', 'Everybody throws away their highest number card.'],
    drizzle: ['Drizzle', 'Everybody draws a card.'],
    flood: ['Flood', 'Whoever has the fewest cards draws three.'],
    gale: ['Gale', 'Every hand blows on to the next player.'],
    tornado: ['Tornado', 'All hands are thrown together and dealt out again.'],
    lightning: ['Lightning', 'It strikes one player, who draws three cards.'],
    rainbow: ['Rainbow', 'Whoever holds all four colours throws away one of each.'],
    fog: ['Fog', 'For one round nobody sees how many cards the others hold.'],
    crosswind: ['Crosswind', 'The direction of play turns round.'],
    drought: ['Drought', 'For one round nobody can draw on their turn.'],
    clearsky: ['Clear Sky', 'Whoever has the most cards throws away three.'],
    frost: ['Frost', 'Everybody freezes, except whoever played the Storm.'],
    hail: ['Hail', 'Everybody with four cards or fewer draws two.'],
    mirage: ['Mirage', 'For one round any card fits on any card.'],
    snowdrift: ['Snowdrift', 'Everybody pushes their highest number card to the next player.'],
    sunshower: ['Sun Shower', 'The biggest and the smallest hand change places.'],
  };
  const ASKS = { detour: ['target'], trade: ['target'], parcel: ['target', 'give'], burst: ['target', 'colour'], umbrella: ['colour'], forecast: ['call'] };
  const HOLD_MS = 1100, SKY_MS = 3400, SUMMARY_MS = 2300, LOG_MAX = 14;
  const ui = { ctx: null, latest: null, seq: null, shown: null, ask: null, turnKey: '', table: null, holdUntil: 0, holdTimer: null, log: [], logOpen: false, summaryKey: null, summaryTimer: null };

  const held = () => ui.holdUntil > Date.now();
  const summaryKeyOf = (v) => (v.phase === 'gameOver' ? 'over' : v.phase === 'roundEnd' ? `round${v.round}` : null);
  const shape = (c) => `<svg class="ww-shape" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">${SHAPE[c]}</svg>`;
  const art = (k) => `<img src="/pieces/weather/${k}.webp" alt="" draggable="false" decoding="async">`;
  const label = (c) => (c.k === 'n' ? `${COLOURS[c.c]} ${c.v}` : c.c === 'K' ? NAMES[c.k] : `${COLOURS[c.c]} ${NAMES[c.k]}`);
  const nameOf = window.CardTable.playerName;
  const chip = (c) => `<span class="ww-chip ww-${c}">${shape(c)}${COLOURS[c]}</span>`;
  const cardsWord = (n) => `${n} card${n === 1 ? '' : 's'}`;

  function cardHTML(c, cls = '', attrs = '', tag = 'div') {
    const mark = c.k === 'n' ? c.v : art(c.k);
    const rk = `${mark}${c.c === 'K' ? '' : shape(c.c)}`;
    return `<${tag} class="card ww ww-${c.c} ${c.k === 'n' ? 'ww-n' : 'ww-s'} ${cls}" aria-label="${esc(label(c))}" ${attrs}><span class="rk">${rk}</span><span class="pip">${mark}</span>${c.k === 'n' ? `<span class="rk br">${rk}</span>` : `<span class="ww-name" aria-hidden="true">${NAMES[c.k]}</span>`}</${tag}>`;
  }
  const backHTML = () => '<div class="card back ww-back" aria-hidden="true"></div>';
  const skyHTML = (id) => `<span class="ww-sky ww-sky-${id}">${art(id)}<b>${WEATHER[id][0]}</b></span>`;

  // ---------------------------------------------------------------- what happened, in words

  function people(v, list) {
    if (list.length >= v.n && v.n > 2) return 'everybody';
    const names = list.slice().sort((a, b) => (b === v.me) - (a === v.me)).map((i) => (i === v.me ? 'you' : nameOf(v, i)));
    return names.length < 2 ? names[0] || 'nobody' : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
  }
  const many = (v, list) => list.length > 1 || list[0] === v.me;
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

  function weatherText(v, w, by) {
    const who = people(v, w.who), s = many(v, w.who) && !(w.who.length >= v.n && v.n > 2) ? '' : 's', none = !w.who.length;
    switch (w.id) {
      case 'heatwave': return none ? 'nobody has a number card to spare.' : `${who} throw${s} away the highest number.`;
      case 'drizzle': return `${who} draw${s} a card.`;
      case 'flood': return `${who} had the fewest cards and draw${s} three.`;
      case 'gale': return 'every hand blows on to the next player.';
      case 'tornado': return 'all hands are mixed and dealt out again.';
      case 'lightning': return `it strikes ${who === 'you' ? 'you: you draw' : `${who}, who draws`} three.`;
      case 'rainbow': return none ? 'nobody holds all four colours.' : `${who} throw${s} away one card of each colour.`;
      case 'crosswind': return 'play goes the other way round now.';
      case 'clearsky': return `${who} had the most cards and throw${s} away ${Math.max(...Object.values(w.counts), 0)}.`;
      case 'frost': return `everybody else misses a turn, and ${by === v.me ? 'you go' : `${nameOf(v, by)} goes`} again.`;
      case 'hail': return none ? 'nobody has so few cards. It misses.' : `${who} had four cards or fewer and draw${s} two.`;
      case 'snowdrift': return 'everybody pushes their highest number to the next player.';
      case 'sunshower': return none ? 'all hands are the same size. Nothing moves.' : `${who} change hands.`;
      default: return WEATHER[w.id][1].charAt(0).toLowerCase() + WEATHER[w.id][1].slice(1);
    }
  }

  function aimedText(v, e, k) {
    const who = nameOf(v, e.target), you = e.target === v.me, low = you ? 'you' : who;
    if (k === 'detour') return `${low} miss${you ? '' : 'es'} a turn`;
    if (k === 'burst') return `${low} draw${you ? '' : 's'} ${e.count === undefined ? 'three' : e.count}`;
    if (k === 'trade') return e.by === v.me || you ? `you trade hands with ${you ? nameOf(v, e.by) : who}` : `they trade hands`;
    return e.count === undefined ? `a present for ${low}` : `${low} get${you ? '' : 's'} ${cardsWord(e.count)}`;
  }

  /** What just happened. Only what everybody may know (and, for the player who drew, the card they drew). */
  function eventText(v) {
    const e = v.event;
    if (!e) return '';
    const by = nameOf(v, e.by);
    const tail = `${e.missed && !(e.weather && e.weather.id === 'frost') && !(e.card && e.card.k === 'detour' && e.missed.length === 1) ? ` ${cap(people(v, e.missed))} miss${many(v, e.missed) ? '' : 'es'} a turn.` : ''}${e.cleared ? ` The ${WEATHER[e.cleared][0]} is over.` : ''}`;
    switch (e.type) {
      case 'play': {
        const last = e.left === 1 ? ' <b>One card left!</b>' : '';
        if (e.weather) return `${by} turned over the weather. <b>${WEATHER[e.weather.id][0]}</b>: ${weatherText(v, e.weather, e.by)}${last}${tail}`;
        let t = `${by} played <b>${esc(label(e.card))}</b>`;
        if (e.target !== undefined && v.phase === 'react') return `${t} at ${e.target === v.me ? 'you' : nameOf(v, e.target)}…`;
        if (e.colour) t += ` and called ${chip(e.colour)}`;
        if (e.number) t += ` and called the number <b>${e.number}</b>`;
        if (e.target !== undefined) t += `: ${aimedText(v, e, e.card.k)}`;
        if (e.draws) t += ': everybody else draws a card';
        return `${t}.${last}${tail}`;
      }
      case 'land': return `No Umbrella against ${esc(label(e.card))}: ${aimedText(v, e, e.card.k)}.${tail}`;
      case 'umbrella': return `${by} opened an <b>Umbrella</b>! ${esc(label(e.against))} does nothing${e.count === undefined ? '' : `, and ${e.target === v.me ? 'you draw' : `${nameOf(v, e.target)} draws`} ${e.count}`}.${e.left === 1 ? ' <b>One card left!</b>' : ''}${tail}`;
      case 'draw': return (e.by === v.me && v.myDraw && v.myDraw.seq === e.seq ? `You drew <b>${esc(label(v.myDraw.card))}</b>.` : e.count ? `${by} drew a card.` : `${by} could not draw: no cards left.`) + tail;
      case 'pass': return `${by} ${e.kept ? 'kept the card' : 'passed'}.${tail}`;
      case 'roundEnd': return `${by} ${e.by === v.me ? 'have' : 'has'} no cards left. The round is over.`;
      case 'over': return `${by} ${e.by === v.me ? 'have' : 'has'} no cards left. The match is over.`;
      default: return '';
    }
  }
  const plain = (html) => { const d = document.createElement('div'); d.innerHTML = html; return d.textContent.trim(); };

  // ---------------------------------------------------------------- the table

  function guidance(v) {
    if (v.phase === 'gameOver') return v.winners.includes(v.me) ? 'You won!' : 'Game over';
    if (v.phase === 'roundEnd') return 'The round is over';
    const who = esc(v.players[v.turn].name);
    if (v.phase === 'react') return v.turn === v.me ? 'Open your Umbrella?' : `${who} may open an Umbrella…`;
    if (v.me < 0) return `Watching: ${who} is playing`;
    if (v.held) return v.turn === v.me ? 'Your turn is next…' : `${who} is next…`;
    if (!v.myTurn) return `${who} is playing…`;
    if (v.drawn) return 'The card you drew fits: play it, or keep it';
    if (v.hand.some((c) => c.ok)) return v.canDraw ? 'Your turn: play a card, or draw' : 'Your turn: play a card, or pass. Nobody can draw';
    return v.canDraw ? 'Nothing fits: draw a card' : 'Nothing fits, and nobody can draw: pass';
  }

  function seatHTML(v, ctx, i) {
    const p = v.players[i];
    const badges = [p.cards === 1 ? '<span class="bdg ww-last">1 card</span>' : '', p.frozen ? '<span class="bdg ww-frozen" title="Misses the next turn">Skips</span>' : ''].join('');
    const sub = `${p.cards === null ? '? cards' : cardsWord(p.cards)}${v.limit && p.score ? ` · ${p.score}${window.innerWidth > 520 && window.innerHeight > 500 ? ' pts' : ''}` : ''}`;
    return pt.seatHTML({ pid: p.id, name: p.name, avatar: pt.avatarOf(ctx.room, p.id), sub, turn: i === v.turn && (v.phase === 'playing' || v.phase === 'react'), me: i === v.me, badges });
  }

  function fitsHTML(v) {
    if (v.free) return '<b class="ww-any">Any card fits</b>';
    const n = v.need;
    const parts = [n.c ? chip(n.c) : '', n.v ? `<b class="ww-num">${n.v}</b>` : '', n.k ? `<b class="ww-num ww-kind">${NAMES[n.k]}</b>` : ''].filter(Boolean);
    return `<span class="ww-fits">Fits</span> ${parts.join('<span>or</span>')}`;
  }

  function tableHTML(v, ctx) {
    const e = v.event;
    const fresh = e && (e.type === 'play' || e.type === 'umbrella') && ui.shown !== e.seq;
    const stock = `<button type="button" class="ww-stock ${v.canDraw ? 'ready' : ''}" data-ww="draw" aria-disabled="${v.canDraw ? 'false' : 'true'}" aria-label="Draw a card (${v.stock} left in the stock)">${v.stock ? backHTML() : '<div class="card slot"></div>'}<b>${v.stock}</b></button>`;
    const dir = `<span class="ww-dir" role="img" aria-label="Play goes ${v.dir > 0 ? 'clockwise' : 'the other way round'}">${v.dir > 0 ? '↻' : '↺'}</span>`;
    // weather that lasts hangs under the piles, so nothing moves when it comes or goes
    const sky = v.lasting ? `<div class="ww-lasting" title="${WEATHER[v.lasting.id][1]}">${art(v.lasting.id)}<b>${WEATHER[v.lasting.id][0]}</b><span>${v.lasting.left} turn${v.lasting.left === 1 ? '' : 's'}</span></div>` : '';
    const center = `<div class="ww-mid">${stock}<div class="ww-discard">${cardHTML(v.top, fresh ? 'ww-land' : '')}${dir}</div></div><div class="ww-need">${fitsHTML(v)}${sky}</div>`;
    const html = pt.tableHTML({ n: v.n, me: v.me, seat: (i) => seatHTML(v, ctx, i), center, card: () => null });
    return `<div class="ww-tablewrap">${html}</div>`;
  }

  function sizes(v) {
    const w = window.innerWidth;
    let cw = w < 480 ? 62 : w < 900 ? 72 : 84;
    if (innerHeight <= 620) cw = Math.min(cw, 46); else if (innerHeight <= 700) cw = Math.min(cw, 56);
    const lying = window.innerHeight <= 500 && w > window.innerHeight; // a phone on its side: the hand is in the right-hand column
    return { cw, ...pt.fan(v.hand.length, cw, lying ? (Math.min(w, 980) - 40) / 2 - 14 : Math.min(w, 980) - 28) };
  }

  function handHTML(v, z) {
    if (v.me < 0) return '';
    const fresh = new Set(v.fresh.length < v.hand.length ? v.fresh : []); // a whole new hand is not marked card by card
    return `<div class="hand"><div class="hand-in" style="--cw:${z.cw}px">${v.hand.map((c, i) => {
      const cls = ['hc', v.myTurn && c.ok ? 'playable' : '', v.myTurn && !c.ok ? 'dim' : '', v.drawn === c.id ? 'ww-drawn' : fresh.has(c.id) ? 'ww-new' : ''].join(' ');
      return pt.fanBreak(z, i) + cardHTML(c, cls, `data-ww="play" data-id="${esc(c.id)}" ${v.myTurn && c.ok ? '' : 'aria-disabled="true"'} style="${pt.fanStyle(z, i)}"`, 'button');
    }).join('')}</div></div>`;
  }

  /** Drawing and passing sit in the status bar; the stock on the table is the big target. */
  function buttonsHTML(v) {
    if (v.phase !== 'playing' || !v.myTurn) return '';
    if (v.canPass) return `<button class="btn small" data-ww="pass">${v.drawn ? 'Keep it' : 'Pass'}</button>`;
    return v.canDraw ? '<button class="btn small" data-ww="draw">Draw</button>' : '';
  }

  // ---------------------------------------------------------------- the sheet for a card that asks something

  const maxGive = (v) => Math.max(0, Math.min(2, v.hand.length - 2));
  /** What the chosen card still has to know. Nothing is asked of a last card, and with two players the other one is the target. */
  function startAsk(v, card) {
    if (v.hand.length === 1 || !ASKS[card.k]) return null;
    const a = { card: card.id, k: card.k, target: null, colour: null, number: null, give: [] };
    if (v.n === 2) a.target = 1 - v.me;
    return missing(v, a).length ? a : { ...a, done: true };
  }
  const missing = (v, a) => ASKS[a.k].filter((x) => (x === 'target' ? a.target === null : x === 'colour' ? !a.colour : x === 'call' ? !a.colour && !a.number : maxGive(v) > 0 && !a.give.length));
  function actionOf(a) {
    const out = { type: 'play', card: a.card }, asks = ASKS[a.k];
    if (asks.includes('target')) out.target = a.target;
    if (asks.includes('give')) out.give = a.give;
    if (a.colour) out.colour = a.colour; else if (a.number) out.number = a.number;
    return out;
  }

  const HELP = {
    detour: 'Who misses their next turn?', trade: 'Whose hand do you want?', parcel: 'Who gets a present, and what is in it?',
    burst: 'Who draws three cards, and which colour comes next?', umbrella: 'Which colour comes next?', forecast: 'Call a colour or a number. The next card has to match it.',
  };
  function askHTML(v, ctx) {
    const a = ui.ask, asks = ASKS[a.k], card = v.hand.find((c) => c.id === a.card);
    const player = (p, i) => (i === v.me ? '' : `<button type="button" class="ww-who ${a.target === i ? 'on' : ''}" data-ww="target" data-i="${i}" aria-pressed="${a.target === i}"><b>${esc(p.name)}</b><span>${p.cards === null ? '? cards' : cardsWord(p.cards)}</span></button>`);
    const colours = `<div class="ww-colours">${ORDER.map((c) => `<button type="button" class="ww-pick ww-${c} ${a.colour === c ? 'on' : ''}" data-ww="colour" data-c="${c}" aria-pressed="${a.colour === c}">${shape(c)}${COLOURS[c]}</button>`).join('')}</div>`;
    const numbers = `<div class="ww-numbers">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `<button type="button" class="ww-pick ww-nr" data-ww="number" data-n="${n}">${n}</button>`).join('')}</div>`;
    const most = maxGive(v), others = v.hand.filter((c) => c.id !== a.card);
    const z = pt.fan(others.length, 50, Math.min(window.innerWidth - 72, 460));
    const give = !most ? '<p class="hint">You keep your last card, so the Parcel is empty.</p>' : `<span class="label">Choose ${most === 1 ? 'one card' : 'one or two cards'} (${a.give.length} chosen)</span><div class="ww-give" style="--cw:${z.cw}px">${others.map((c, i) => pt.fanBreak(z, i) + cardHTML(c, `hc ${a.give.includes(c.id) ? 'sel' : ''}`, `type="button" data-ww="give" data-id="${esc(c.id)}" aria-pressed="${a.give.includes(c.id)}" style="${pt.fanStyle(z, i)}"`, 'button')).join('')}</div>`;
    return `<div class="overlay" data-ww="cancel"><div class="sheet ww-ask" data-stop="1" role="dialog" aria-label="${esc(label(card))}">
      <div class="ww-ask-top">${cardHTML(card, 'ww-ask-card')}<div><h2>${esc(NAMES[a.k])}</h2><p>${HELP[a.k]}</p></div></div>
      ${asks.includes('target') && v.n > 2 ? `<div class="ww-people">${v.players.map(player).join('')}</div>` : ''}
      ${asks.includes('give') ? give : ''}
      ${asks.includes('colour') || asks.includes('call') ? colours : ''}
      ${asks.includes('call') ? numbers : ''}
      <div class="row ww-ask-end">${asks.includes('give') ? `<button class="btn" data-ww="go" ${missing(v, a).length ? 'disabled' : ''}>Give away</button>` : ''}<button class="btn ghost" data-ww="cancel">Back</button></div></div></div>`;
  }

  function reactHTML(v) {
    const a = v.aim, by = nameOf(v, a.by);
    const what = { detour: 'You would miss your next turn.', trade: `You would trade hands with ${by}, who holds ${v.players[a.by].cards === null ? 'some cards' : cardsWord(v.players[a.by].cards)}.`, parcel: `You would get cards from ${by}.`, burst: 'You would draw three cards.' }[a.card.k];
    return `<div class="overlay ww-react"><div class="sheet ww-ask"><div class="ww-ask-top">${cardHTML(a.card, 'ww-ask-card')}<div><h2>${by} plays ${NAMES[a.card.k]} at you</h2><p>${what} With your Umbrella nothing happens to you, and ${by} draws two.</p></div></div>
      <div class="row ww-ask-end"><button class="btn" data-ww="umbrella">Open the Umbrella</button><button class="btn ghost" data-ww="accept">Let it happen</button></div></div></div>`;
  }

  function overlayHTML(v, ctx) {
    if (v.phase === 'react' && v.turn === v.me && !v.held) return reactHTML(v);
    if (ui.ask && v.myTurn) return askHTML(v, ctx);
    if (summaryKeyOf(v) === null || summaryKeyOf(v) !== ui.summaryKey) return '';
    const r = v.roundResult, over = v.phase === 'gameOver';
    const rows = v.players.map((p, i) => ({ p, i })).sort((a, b) => a.p.score - b.p.score || r.gains[a.i] - r.gains[b.i]).map(({ p, i }) => `<li class="${(over ? v.winners.includes(i) : i === r.winner) ? 'win' : ''}"><b>${esc(p.name)}${i === v.me ? ' (you)' : ''}</b><span>${r.gains[i] ? `+${r.gains[i]}` : 'out first'}</span><strong>${p.score}</strong></li>`).join('');
    const list = `<ul class="ww-final"><li class="head"><span>Lowest total first</span><span>This round</span><span>Total</span></li>${rows}</ul>`;
    if (over) {
      const won = v.winners.includes(v.me), who = v.winners.map((i) => esc(v.players[i].name)).join(' and ');
      return `<div class="overlay"><div class="sheet"><h2>${won ? (v.winners.length > 1 ? 'You share the win!' : 'You won!') : `${who} won`}</h2><p>${v.winners.length > 1 ? `${who} share the lowest total.` : `${won ? 'You have' : `${who} has`} the lowest total.`}</p>${list}
        <div class="row" style="margin-top:12px">${ui.ctx.isHost ? '<button class="btn" data-ww="again">Play again</button>' : '<span class="hint">Waiting for the host to start another game</span>'}<button class="btn ghost" data-ww="leave">Leave table</button></div></div></div>`;
    }
    return `<div class="overlay"><div class="sheet"><h2>${nameOf(v, r.winner)} got rid of every card!</h2>${window.CardTable.readyBox(ui.ctx, { title: 'Ready for the next round?', cls: 'in-sheet' })}<p class="hint">The match ends when somebody has ${v.limit} points.</p>${list}</div></div>`;
  }

  // ---------------------------------------------------------------- sounds, holding still, the log

  function react(v) {
    const e = v.event;
    if (ui.seq === null) { // a first look at a table: nothing is replayed, and the list starts with what the server remembers
      ui.log = (v.log || []).slice(-LOG_MAX).reverse().map((l) => (l.by === 'Table' ? l.card : `${l.by} ${l.card}`));
      ui.seq = e ? e.seq : 0; ui.shown = ui.seq; ui.summaryKey = summaryKeyOf(v);
      return;
    }
    if (!e || e.seq === ui.seq) return;
    ui.seq = e.seq;
    const ms = e.weather ? SKY_MS : HOLD_MS;
    ui.holdUntil = Date.now() + ms;
    clearTimeout(ui.holdTimer);
    ui.holdTimer = setTimeout(() => { ui.holdTimer = null; if (ui.ctx && document.querySelector('.ww-game')) ui.ctx.rerender(); }, ms + 20);
    const text = eventText(v);
    ui.log.unshift(plain(text));
    if (ui.log.length > LOG_MAX) ui.log.length = LOG_MAX;
    spotlight(v, e, text);
    const snd = window.CardTable.sound;
    if (!snd) return;
    if (e.type === 'over') snd.play(v.winners.includes(v.me) ? 'win' : 'lose');
    else if (e.type === 'roundEnd') snd.play('round');
    else if (e.weather) { snd.play('card'); setTimeout(() => snd.play('notify'), 220); }
    else if (e.type === 'umbrella') snd.play('fanfare');
    else if (e.type === 'draw') snd.play('deal');
    else if (e.type === 'pass') snd.play('fold');
    else snd.play(e.target !== undefined || e.draws ? 'collect' : 'card');
  }

  /** The weather is held up for everybody. So is a card aimed at you, and an Umbrella. */
  function spotlight(v, e, text) {
    if (!window.GameFeed) return;
    if (e.weather) window.GameFeed.spotlight({ card: skyHTML(e.weather.id), caption: `${cap(weatherText(v, e.weather, e.by))}`, tone: 'play', ms: SKY_MS });
    else if (v.phase === 'react') return;
    else if (e.type === 'umbrella' || (e.target === v.me && e.by !== v.me) || (e.draws && e.by !== v.me && v.me >= 0)) window.GameFeed.spotlight({ card: cardHTML(e.card, '', 'style="--cw:62px"', 'span'), caption: text, tone: 'play', ms: 2300 });
  }

  function armSummary(v) {
    const key = summaryKeyOf(v);
    if (!key) { ui.summaryKey = null; clearTimeout(ui.summaryTimer); ui.summaryTimer = null; return; }
    if (key === ui.summaryKey || ui.summaryTimer) return;
    ui.summaryTimer = setTimeout(() => {
      ui.summaryTimer = null;
      if (!ui.latest || !document.querySelector('.ww-game')) return;
      if (summaryKeyOf(ui.latest) === key) { ui.summaryKey = key; ui.ctx.rerender(); } else armSummary(ui.latest);
    }, SUMMARY_MS);
  }

  const logHTML = () => `<div class="ww-log"><button type="button" class="btn ghost small" data-ww="log" aria-expanded="${ui.logOpen}">Recent moves (${ui.log.length})</button>${ui.logOpen ? `<ol>${ui.log.map((t) => `<li>${esc(t)}</li>`).join('')}</ol>` : ''}</div>`;

  function render(root, state, ctx) {
    ui.ctx = ctx;
    const key = ctx && ctx.room ? ctx.room.code + '|' + ctx.connection : '';
    if (ui.table !== key) { // another table, or the same one after a reconnect: start from its first look
      clearTimeout(ui.holdTimer); clearTimeout(ui.summaryTimer);
      Object.assign(ui, { table: key, seq: null, shown: null, ask: null, turnKey: '', holdUntil: 0, holdTimer: null, summaryTimer: null, summaryKey: null, log: [] });
    }
    ui.latest = state;
    react(state);
    const v = held() ? Object.assign({}, state, { myTurn: false, canDraw: false, canPass: false, held: true }) : state;
    armSummary(state);
    const turnKey = `${v.round}:${v.event ? v.event.seq : 0}`;
    if (turnKey !== ui.turnKey || !v.myTurn) { ui.turnKey = turnKey; ui.ask = null; }
    const z = sizes(v);
    const handEl = root.querySelector('.hand'), scroll = handEl ? handEl.scrollLeft : 0;
    const sheet = root.querySelector('.ww-ask'), sheetTop = sheet ? sheet.scrollTop : 0;
    root.innerHTML = `
    <div class="wz ww-game" style="--cw:${z.cw}px;--cw0:${z.cw}px">
      <div class="wz-top">
        <div class="wz-round"><b>Wild Weather</b><span class="label"> · round ${v.round}${v.limit ? ` · to ${v.limit}` : ''}</span></div>
        ${window.CardTable.toolbarSeed('<button class="btn ghost small" data-ww="rules">Rules</button>', 'ww')}
      </div>
      ${tableHTML(v, ctx)}
      <div class="ww-side">
        <p class="ww-event" role="status">${eventText(v) || '&nbsp;'}</p>
        <div class="wz-status ${v.myTurn ? 'mine' : ''}"><span>${guidance(v)}</span>${buttonsHTML(v)}</div>
        ${handHTML(v, z)}
        ${logHTML()}
      </div>
      ${overlayHTML(v, ctx)}
    </div>`;
    if (v.event) ui.shown = v.event.seq;
    const h2 = root.querySelector('.hand'); if (h2) h2.scrollLeft = scroll;
    const s2 = root.querySelector('.ww-ask'); if (s2 && sheetTop) s2.scrollTop = sheetTop;
    root.onclick = onClick;
  }

  function onClick(e) {
    if (e.target.closest('[data-stop]') && !e.target.closest('button')) return;
    const el = e.target.closest('[data-ww]');
    const v = ui.latest, ctx = ui.ctx;
    if (!el || !v || !ctx || (el.classList.contains('overlay') && e.target !== el)) return;
    const what = el.dataset.ww;
    if (['play', 'draw', 'pass'].includes(what) && held()) { window.CardTable.toast('Wait a moment: the last move is still being shown'); return; }
    const a = ui.ask;
    const settle = () => { if (missing(v, a).length || ASKS[a.k].includes('give')) return ctx.rerender(); ui.ask = null; ctx.act(actionOf(a)); ctx.rerender(); };
    switch (what) {
      case 'log': ui.logOpen = !ui.logOpen; ctx.rerender(); break;
      case 'play': {
        const c = v.hand.find((x) => x.id === el.dataset.id);
        if (!v.myTurn || v.phase !== 'playing' || !c || !c.ok) return;
        const ask = startAsk(v, c);
        if (ask && !ask.done) { ui.ask = ask; ctx.rerender(); } else ctx.act(ask ? actionOf(ask) : { type: 'play', card: c.id });
        break;
      }
      case 'target': if (a) { a.target = Number(el.dataset.i); settle(); } break;
      case 'colour': if (a) { a.colour = el.dataset.c; settle(); } break;
      case 'number': if (a) { a.number = Number(el.dataset.n); a.colour = null; settle(); } break;
      case 'give': if (a) { const id = el.dataset.id; a.give = a.give.includes(id) ? a.give.filter((x) => x !== id) : [...a.give, id].slice(-maxGive(v)); ctx.rerender(); } break;
      case 'go': if (a && !missing(v, a).length) { ui.ask = null; ctx.act(actionOf(a)); ctx.rerender(); } break;
      case 'cancel': ui.ask = null; ctx.rerender(); break;
      case 'draw': if (v.canDraw) ctx.act({ type: 'draw' }); break;
      case 'pass': if (v.canPass) ctx.act({ type: 'pass' }); break;
      case 'umbrella': case 'accept': ctx.act({ type: what }); break;
      case 'rules': ctx.showRules(); break;
      case 'again': ctx.rematch(); break;
      case 'leave': ctx.leave(); break;
    }
  }

  let resizeTimer = null;
  window.addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(() => { if (ui.ctx && document.querySelector('.ww-game')) ui.ctx.rerender(); }, 120); });

  window.CardTable.register('wildweather', { render });
})();
