'use strict';
/**
 * Wild Weather: Tableverse's own shedding game. Get rid of your cards while the weather turns the table upside down. Pure rules, no sockets
 * or timers. The names, cards, weather and wording are our own; it is not affiliated with the publisher of any similar game.
 *
 * Deck (112): four colours with 1-9 twice (72); in every colour one Detour, Trade Winds, Downpour and Parcel, twice for the first (20);
 * black cards that fit on anything: 4 Forecast, 4 Cloudburst, 4 Umbrella, 8 Storm.
 * What the next card has to match is kept in g.need: a colour, a number or a kind of special. A Storm leaves it as it was.
 */
const { choose, slips } = require('../botSkill');

const COLOURS = ['S', 'R', 'B', 'D'];
const COLOUR_NAMES = { S: 'Sun', R: 'Rain', B: 'Breeze', D: 'Dusk' };
const SPECIALS = ['detour', 'trade', 'pour', 'parcel'];
const BLACK = ['forecast', 'burst', 'umbrella', 'storm'];
const NAMES = { detour: 'Detour', trade: 'Trade Winds', pour: 'Downpour', parcel: 'Parcel', forecast: 'Forecast', burst: 'Cloudburst', umbrella: 'Umbrella', storm: 'Storm' };
const COUNT_BLACK = { forecast: 4, burst: 4, umbrella: 4, storm: 8 };
const AIMED = new Set(['detour', 'trade', 'parcel', 'burst']); // cards played at one player: an Umbrella stops them
const HAND = 7;
const SMALL_HAND = 5; // with six players or more, so a round does not drag on
const handSize = (n) => (n >= 6 ? SMALL_HAND : HAND);
const MIN_PLAYERS = 2;
const MAX_PLAYERS = 8;
const LIMITS = { round: 0, 50: 50, 100: 100, 150: 150 };
const BURST = 3; // cards drawn by the player under a Cloudburst
const REBOUND = 2; // cards drawn by whoever played a card into an Umbrella
const STILL = 4; // turns without a card before any card fits: one round of the table, and never fewer than this
const LOG_MAX = 80;

/** The weather deck: one card is turned over by every Storm, and all sixteen come before any of them comes back. `lasts`: for one round of the table. */
const WEATHER = [
  { id: 'heatwave', name: 'Heatwave', text: 'Everybody throws away their highest number card.' },
  { id: 'drizzle', name: 'Drizzle', text: 'Everybody draws a card.' },
  { id: 'flood', name: 'Flood', text: 'Whoever has the fewest cards draws three.' },
  { id: 'gale', name: 'Gale', text: 'Every hand blows on to the next player.' },
  { id: 'tornado', name: 'Tornado', text: 'All hands are thrown together and dealt out again. Everybody gets as many cards as they had.' },
  { id: 'lightning', name: 'Lightning', text: 'It strikes one player, who draws three cards.' },
  { id: 'rainbow', name: 'Rainbow', text: 'Whoever holds all four colours throws away one card of each.' },
  { id: 'fog', name: 'Fog', text: 'For one round of the table, nobody can see how many cards the others hold.', lasts: true },
  { id: 'crosswind', name: 'Crosswind', text: 'The direction of play turns round.' },
  { id: 'drought', name: 'Drought', text: 'For one round of the table, nobody can draw on their turn. If nothing fits, you pass. Cards that make you draw still do.', lasts: true },
  { id: 'clearsky', name: 'Clear Sky', text: 'Whoever has the most cards throws away three.' },
  { id: 'frost', name: 'Frost', text: 'Everybody freezes, except whoever played the Storm: they go again.' },
  { id: 'hail', name: 'Hail', text: 'Everybody with four cards or fewer draws two.' },
  { id: 'mirage', name: 'Mirage', text: 'For one round of the table, any card fits on any card.', lasts: true },
  { id: 'snowdrift', name: 'Snowdrift', text: 'Everybody pushes their highest number card on to the next player.' },
  { id: 'sunshower', name: 'Sun Shower', text: 'The biggest hand and the smallest hand change places.' },
];
const weatherOf = (id) => WEATHER.find((w) => w.id === id);

const points = (c) => (c.k === 'n' ? c.v : c.c === 'K' ? 20 : 10);
const label = (c) => (c.k === 'n' ? `${COLOUR_NAMES[c.c]} ${c.v}` : c.c === 'K' ? NAMES[c.k] : `${COLOUR_NAMES[c.c]} ${NAMES[c.k]}`);
const pub = (c) => ({ id: c.id, c: c.c, k: c.k, v: c.v });
const indexOf = (g, id) => g.players.findIndex((p) => p.id === id);
const sumOf = (h) => h.reduce((s, c) => s + points(c), 0);

function buildDeck() {
  const d = [];
  for (const c of COLOURS) {
    for (let v = 1; v <= 9; v++) for (const copy of ['a', 'b']) d.push({ id: `${c}${v}${copy}`, c, k: 'n', v });
    for (const k of SPECIALS) for (const copy of k === 'detour' ? ['a', 'b'] : ['a']) d.push({ id: `${c}${k}${copy}`, c, k, v: null });
  }
  for (const k of BLACK) for (let i = 1; i <= COUNT_BLACK[k]; i++) d.push({ id: `K${k}${i}`, c: 'K', k, v: null });
  return d;
}

function shuffle(a, rng) {
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
const colourOrder = (c) => (c.c === 'K' ? COLOURS.length : COLOURS.indexOf(c.c));
const kindOrder = (c) => (c.k === 'n' ? c.v : 20 + [...SPECIALS, ...BLACK].indexOf(c.k));
const sortHand = (h) => h.sort((a, b) => colourOrder(a) - colourOrder(b) || kindOrder(a) - kindOrder(b) || a.id.localeCompare(b.id));

function createGame(players, options, rng = Math.random) {
  const n = players.length;
  if (n < MIN_PLAYERS || n > MAX_PLAYERS) throw new Error('Wild Weather is for 2 to 8 players');
  const limit = options && Object.hasOwn(LIMITS, options.limit) ? String(options.limit) : '100';
  const g = {
    game: 'wildweather',
    n,
    rng,
    players: players.map((p) => ({ id: p.id, name: p.name })),
    options: { limit },
    scores: players.map(() => 0),
    round: 0,
    stock: [],
    discard: [],
    hands: [],
    fresh: [], // per player: ids of the cards that came to them since they last acted
    need: { c: 'S', v: null, k: null },
    sky: [], // the weather cards still to come
    lasting: null, // { id, left }: weather that stays for `left` more turns
    skips: [],
    idle: 0, // turns in a row without a card played
    dir: 1,
    turn: 0,
    drawn: null,
    aim: null, // { by, target, card, colour, give }: a card played at somebody who holds an Umbrella and may use it
    phase: 'playing', // playing | react | roundEnd | gameOver
    event: null,
    lastDraw: null,
    roundResult: null,
    winners: [],
    log: [],
    seq: 0,
  };
  startRound(g);
  return g;
}

function startRound(g) {
  g.round++;
  g.phase = 'playing';
  g.stock = shuffle(buildDeck(), g.rng);
  g.discard = [];
  g.hands = g.players.map(() => []);
  for (let k = 0; k < handSize(g.n); k++) for (let i = 0; i < g.n; i++) g.hands[i].push(g.stock.pop());
  g.hands.forEach(sortHand);
  g.fresh = g.players.map(() => []);
  const under = [];
  let first = g.stock.pop();
  while (first.k !== 'n') { under.push(first); first = g.stock.pop(); } // the first card is a number
  g.stock.unshift(...under);
  g.discard.push(first);
  g.need = { c: first.c, v: first.v, k: null };
  g.sky = shuffle(WEATHER.map((w) => w.id), g.rng);
  g.lasting = null;
  g.skips = g.players.map(() => 0);
  g.idle = 0;
  g.dir = 1;
  g.turn = (g.round - 1) % g.n;
  g.drawn = null;
  g.aim = null;
  g.lastDraw = null;
  say(g, null, `Round ${g.round} begins with ${label(first)}`);
}

function emit(g, e) { g.event = { seq: ++g.seq, ...e }; }
function say(g, who, text) {
  g.log.push({ seq: g.seq, by: who === null ? 'Table' : g.players[who].name, card: text });
  if (g.log.length > LOG_MAX) g.log.splice(0, g.log.length - LOG_MAX);
}

const step = (g, from, by = 1) => (((from + g.dir * by) % g.n) + g.n) % g.n;
const lasts = (g, id) => !!g.lasting && g.lasting.id === id;
/** Any card fits: a Mirage, or a whole round of the table went by without a card. */
const free = (g) => lasts(g, 'mirage') || g.idle >= Math.max(g.n, STILL);

function playable(g, c) {
  if (c.c === 'K' || free(g)) return true;
  return c.c === g.need.c || (c.k === 'n' ? c.v === g.need.v : c.k === g.need.k);
}

/** Draws up to `count` cards for a player. The discards, all but the top one, become a new stock when it runs out. */
function drawCards(g, who, count) {
  const got = [];
  for (let k = 0; k < count; k++) {
    if (!g.stock.length && g.discard.length > 1) {
      const keep = g.discard.pop();
      g.stock = shuffle(g.discard.splice(0), g.rng);
      g.discard.push(keep);
      say(g, null, 'The discards were shuffled into a new stock');
    }
    if (!g.stock.length) break;
    got.push(g.stock.pop());
  }
  give(g, who, got);
  return got.length;
}
function give(g, who, cards) {
  g.hands[who].push(...cards);
  g.fresh[who].push(...cards.map((c) => c.id));
  sortHand(g.hands[who]);
}
/** Takes a card out of a hand and slips it under the top of the discards. */
function toss(g, who, card) {
  g.hands[who] = g.hands[who].filter((c) => c !== card);
  g.discard.unshift(card);
}
const highest = (h) => h.filter((c) => c.k === 'n').sort((a, b) => b.v - a.v)[0] || null;

// ---------------------------------------------------------------- weather

/**
 * Turns over the next weather card and lets it happen. Weather never takes anybody's last card, so it cannot end a round.
 * Returns what the table is told: { id, who: [players it touched], counts: { player: number of cards } }.
 */
function turnWeather(g, by) {
  if (!g.sky.length) g.sky = shuffle(WEATHER.map((w) => w.id), g.rng);
  const id = g.sky.pop();
  const out = { id, who: [], counts: {} };
  const all = g.players.map((_, i) => i);
  const round = all.map((_, k) => step(g, by, k)); // from whoever played the Storm, round the table
  const size = (i) => g.hands[i].length;
  const hit = (i, count) => { if (count) { out.who.push(i); out.counts[i] = count; } };
  const least = Math.min(...all.map(size)), most = Math.max(...all.map(size));
  if (weatherOf(id).lasts) g.lasting = { id, left: g.n };
  switch (id) {
    case 'heatwave': for (const i of round) { const c = highest(g.hands[i]); if (c && size(i) > 1) { toss(g, i, c); hit(i, 1); } } break;
    case 'drizzle': for (const i of round) hit(i, drawCards(g, i, 1)); break;
    case 'flood': for (const i of round.filter((k) => size(k) === least)) hit(i, drawCards(g, i, 3)); break;
    case 'gale': { const old = g.hands.slice(); all.forEach((i) => { g.hands[step(g, i)] = old[i]; }); g.fresh = g.hands.map((h) => h.map((c) => c.id)); out.who = all; break; }
    case 'tornado': {
      const sizes = all.map(size), pool = shuffle(g.hands.flat(), g.rng);
      g.hands = sizes.map((k) => sortHand(pool.splice(0, k)));
      g.fresh = g.hands.map((h) => h.map((c) => c.id));
      out.who = all;
      break;
    }
    case 'lightning': { const i = Math.floor(g.rng() * g.n); hit(i, drawCards(g, i, 3)); break; }
    case 'rainbow':
      for (const i of round) {
        const picks = COLOURS.map((c) => g.hands[i].filter((x) => x.c === c).sort((a, b) => points(b) - points(a))[0]);
        if (picks.every(Boolean) && size(i) > 4) { picks.forEach((c) => toss(g, i, c)); hit(i, 4); }
      }
      break;
    case 'crosswind': g.dir = -g.dir; break;
    case 'clearsky':
      for (const i of round.filter((k) => size(k) === most)) {
        const cards = g.hands[i].slice().sort((a, b) => points(b) - points(a)).slice(0, Math.min(3, size(i) - 1));
        cards.forEach((c) => toss(g, i, c));
        hit(i, cards.length);
      }
      break;
    case 'frost': all.forEach((i) => { if (i !== by) g.skips[i]++; }); out.who = all.filter((i) => i !== by); break;
    case 'hail': for (const i of round.filter((k) => size(k) <= 4)) hit(i, drawCards(g, i, 2)); break;
    case 'snowdrift': {
      const moves = round.map((i) => ({ i, c: highest(g.hands[i]) })).filter((m) => m.c);
      for (const m of moves) g.hands[m.i] = g.hands[m.i].filter((c) => c !== m.c);
      for (const m of moves) give(g, step(g, m.i), [m.c]);
      // somebody without a number card gave nothing: if that left a neighbour empty-handed, they draw one
      all.forEach((i) => { if (!g.hands[i].length) drawCards(g, i, 1); });
      out.who = moves.map((m) => m.i);
      break;
    }
    case 'sunshower': {
      const a = round.find((i) => size(i) === most), b = round.find((i) => size(i) === least);
      if (most !== least) { swapHands(g, a, b); out.who = [a, b]; }
      break;
    }
    default: break; // fog, drought and mirage only last
  }
  say(g, null, `${weatherOf(id).name}: ${weatherOf(id).text}`);
  return out;
}

function swapHands(g, a, b) {
  [g.hands[a], g.hands[b]] = [g.hands[b], g.hands[a]];
  g.fresh[a] = g.hands[a].map((c) => c.id);
  g.fresh[b] = g.hands[b].map((c) => c.id);
}

// ---------------------------------------------------------------- turns

/** Passes the turn on. Whoever has to miss a turn is stepped over, and lasting weather gets a turn older. */
function advance(g) {
  g.drawn = null;
  g.phase = 'playing';
  const missed = [];
  let next = step(g, g.turn);
  while (g.skips[next]) { g.skips[next]--; missed.push(next); next = step(g, next); }
  if (missed.length) g.event.missed = [...new Set(missed)];
  g.turn = next;
  if (g.lasting && g.event.weather === undefined) {
    g.lasting.left--;
    if (g.lasting.left <= 0) { g.event.cleared = g.lasting.id; say(g, null, `The ${weatherOf(g.lasting.id).name} is over`); g.lasting = null; }
  }
}

function endRound(g, who) {
  const gains = g.hands.map(sumOf);
  g.scores = g.scores.map((s, i) => s + gains[i]);
  g.roundResult = { round: g.round, winner: who, gains, hands: g.hands.map((h) => h.map(pub)) };
  g.drawn = null;
  g.aim = null;
  g.lasting = null;
  say(g, who, 'has no cards left. The round is over');
  const limit = LIMITS[g.options.limit];
  const over = limit === 0 || Math.max(...g.scores) >= limit;
  if (over) { const best = Math.min(...g.scores); g.winners = g.scores.flatMap((s, i) => (s === best ? [i] : [])); }
  g.phase = over ? 'gameOver' : 'roundEnd';
  emit(g, { type: over ? 'over' : 'roundEnd', by: who, round: g.round, last: g.event && g.event.card ? g.event.card : null });
}

/**
 * action:
 *   { type: 'play', card, target?, colour?, number?, give?: [ids] } - which of them depends on the card, see `check`
 *   { type: 'draw' } | { type: 'pass' } (after drawing, or in a Drought)
 *   { type: 'umbrella' } | { type: 'accept' } (the player a card was aimed at)
 *   { type: 'continue' } (the table, between rounds)
 */
function applyAction(g, playerId, action) {
  if (!action || typeof action !== 'object') return { ok: false, error: 'Invalid action' };
  if (g.phase === 'roundEnd') {
    if (action.type === 'continue' && playerId === null) { startRound(g); return { ok: true }; }
    return { ok: false, error: 'The next round starts when everybody is ready' };
  }
  if (g.phase === 'gameOver') return { ok: false, error: 'The game is over' };
  const who = indexOf(g, playerId);
  if (who < 0) return { ok: false, error: 'You are not a player in this game' };
  if (g.phase === 'react') {
    if (who !== g.aim.target) return { ok: false, error: 'Wait: somebody is deciding whether to open an Umbrella' };
    if (action.type !== 'umbrella' && action.type !== 'accept') return { ok: false, error: 'Open the Umbrella, or let it happen' };
    return react(g, who, action.type === 'umbrella');
  }
  if (who !== g.turn) return { ok: false, error: 'Not your turn' };
  if (action.type === 'draw') return draw(g, who);
  if (action.type === 'pass') return pass(g, who);
  if (action.type === 'play') return play(g, who, action);
  return { ok: false, error: 'Unknown action' };
}

/** What is missing from a play, or null. Nothing is asked of the last card of a hand: the round is over with it. */
function check(g, who, card, a) {
  if (g.hands[who].length === 1) return null;
  if (AIMED.has(card.k) && !(Number.isInteger(a.target) && a.target >= 0 && a.target < g.n && a.target !== who)) return 'Choose a player';
  if ((card.k === 'burst' || card.k === 'umbrella') && !COLOURS.includes(a.colour)) return 'Choose a colour';
  if (card.k === 'forecast' && !(COLOURS.includes(a.colour) ? a.number === undefined || a.number === null : Number.isInteger(a.number) && a.number >= 1 && a.number <= 9)) return 'Call a colour or a number';
  if (card.k === 'parcel') {
    const most = Math.min(2, g.hands[who].length - 2); // the Parcel itself is still in the hand, and one card has to stay
    const ids = Array.isArray(a.give) ? a.give : [];
    if (new Set(ids).size !== ids.length || ids.some((id) => id === card.id || !g.hands[who].some((c) => c.id === id))) return 'You do not have those cards';
    if (ids.length > Math.max(0, most)) return most > 0 ? 'You must keep a card' : 'You have no card to give away';
    if (most > 0 && !ids.length) return 'Choose the cards to give away';
  }
  return null;
}

function play(g, who, a) {
  const card = typeof a.card === 'string' ? g.hands[who].find((c) => c.id === a.card) : null;
  if (!card) return { ok: false, error: 'You do not have that card' };
  if (g.drawn && card.id !== g.drawn) return { ok: false, error: 'You drew a card: play that one or keep it' };
  if (!playable(g, card)) return { ok: false, error: 'That card does not fit' };
  const missing = check(g, who, card, a);
  if (missing) return { ok: false, error: missing };
  g.hands[who] = g.hands[who].filter((c) => c !== card);
  g.fresh[who] = [];
  g.discard.push(card);
  g.idle = 0;
  const left = g.hands[who].length;
  const e = { type: 'play', by: who, card: pub(card), left };
  if (card.k !== 'storm') g.need = { c: card.c === 'K' ? null : card.c, v: card.v, k: card.k === 'n' ? null : card.c === 'K' ? null : card.k };
  if (left && (card.k === 'burst' || card.k === 'umbrella' || card.k === 'forecast')) {
    if (COLOURS.includes(a.colour)) { g.need = { c: a.colour, v: null, k: null }; e.colour = a.colour; } else { g.need = { c: null, v: a.number, k: null }; e.number = a.number; }
  }
  if (left && AIMED.has(card.k)) e.target = a.target;
  emit(g, e);
  say(g, who, `played ${label(card)}${e.target !== undefined ? ` at ${g.players[e.target].name}` : ''}${e.colour ? ` and called ${COLOUR_NAMES[e.colour]}` : e.number ? ` and called the number ${e.number}` : ''}`);
  if (!left) { endRound(g, who); return { ok: true }; }
  if (AIMED.has(card.k)) {
    g.aim = { by: who, target: a.target, card: pub(card), give: card.k === 'parcel' ? (a.give || []).slice() : [] };
    if (g.hands[a.target].some((c) => c.k === 'umbrella')) { g.phase = 'react'; return { ok: true }; }
    land(g);
    return { ok: true };
  }
  if (card.k === 'pour') {
    e.draws = {};
    for (let k = 1; k < g.n; k++) { const i = step(g, who, k); e.draws[i] = drawCards(g, i, 1); }
    Object.assign(g.event, e, { seq: g.event.seq });
  }
  if (card.k === 'storm') g.event.weather = turnWeather(g, who);
  advance(g);
  return { ok: true };
}

/** The aimed card does what it does. */
function land(g) {
  const { by, target, card, give: ids } = g.aim;
  g.aim = null;
  if (card.k === 'detour') g.skips[target]++;
  if (card.k === 'burst') g.event.count = drawCards(g, target, BURST);
  if (card.k === 'trade') swapHands(g, by, target);
  if (card.k === 'parcel') {
    const cards = g.hands[by].filter((c) => ids.includes(c.id));
    g.hands[by] = g.hands[by].filter((c) => !ids.includes(c.id));
    give(g, target, cards);
    g.event.count = cards.length;
  }
  const n = g.players[target].name;
  say(g, by, card.k === 'detour' ? `sent ${n} the long way round: they miss a turn` : card.k === 'burst' ? `made ${n} draw ${g.event.count}` : card.k === 'trade' ? `traded hands with ${n}` : `gave ${n} ${g.event.count} card${g.event.count === 1 ? '' : 's'}`);
  advance(g);
}

function react(g, who, open) {
  const { by, card } = g.aim;
  if (!open) {
    emit(g, { type: 'land', by, target: who, card });
    land(g);
    return { ok: true };
  }
  const u = g.hands[who].find((c) => c.k === 'umbrella');
  g.hands[who] = g.hands[who].filter((c) => c !== u);
  g.fresh[who] = [];
  g.discard.push(u);
  g.aim = null;
  emit(g, { type: 'umbrella', by: who, target: by, card: pub(u), against: card, left: g.hands[who].length });
  say(g, who, `opened an Umbrella against ${label(card)}`);
  if (!g.hands[who].length) { endRound(g, who); return { ok: true }; }
  g.event.count = drawCards(g, by, REBOUND);
  say(g, by, `got wet and drew ${g.event.count}`);
  advance(g);
  return { ok: true };
}

function draw(g, who) {
  if (g.drawn) return { ok: false, error: 'You have already drawn' };
  if (lasts(g, 'drought')) return { ok: false, error: 'There is a Drought: nobody can draw' };
  g.fresh[who] = [];
  const count = drawCards(g, who, 1);
  if (!count) { g.idle++; emit(g, { type: 'draw', by: who, count: 0 }); say(g, who, 'could not draw: no cards left'); advance(g); return { ok: true }; }
  const card = g.hands[who].find((c) => c.id === g.fresh[who][0]);
  emit(g, { type: 'draw', by: who, count: 1 });
  g.lastDraw = { seq: g.seq, by: who, card };
  say(g, who, 'drew a card');
  if (playable(g, card)) g.drawn = card.id; else { g.idle++; advance(g); }
  return { ok: true };
}

const canPass = (g) => !!g.drawn || lasts(g, 'drought');
function pass(g, who) {
  if (!canPass(g)) return { ok: false, error: 'Draw a card first' };
  const kept = !!g.drawn;
  g.idle++;
  emit(g, { type: 'pass', by: who, kept });
  say(g, who, kept ? 'kept the card' : 'passed');
  advance(g);
  return { ok: true };
}

const awaiting = (g) => (g.phase === 'playing' ? [g.players[g.turn].id] : g.phase === 'react' ? [g.players[g.aim.target].id] : []);

// ---------------------------------------------------------------- bot
// Bots see their own hand, what is on the table and, except in Fog, how many cards the others hold.

function botAction(g, playerId) {
  const who = indexOf(g, playerId), rng = g.rng, hand = g.hands[who];
  const size = (i) => (lasts(g, 'fog') && i !== who ? 5 : g.hands[i].length);
  if (g.phase === 'react') {
    const a = g.aim;
    const good = a.card.k === 'trade' && size(a.by) + 1 < hand.length; // a smaller hand is a present
    return { type: good || slips(rng) ? 'accept' : 'umbrella' };
  }
  if (g.phase !== 'playing' || who !== g.turn) return null;
  const fits = hand.filter((c) => playable(g, c) && (!g.drawn || c.id === g.drawn));
  if (!fits.length) return canPass(g) ? { type: 'pass' } : { type: 'draw' };
  const foes = g.players.map((_, i) => i).filter((i) => i !== who);
  const blind = slips(rng, 'blind');
  const threat = blind ? 9 : Math.min(...foes.map(size));
  const left = hand.length - 1;
  const after = (c, col) => hand.filter((x) => x !== c && (x.c === col || x.c === 'K')).length;
  const bestColour = (c) => COLOURS.slice().sort((a, b) => after(c, b) - after(c, a))[0];
  // whoever is closest to going out; between equals the one who plays next, then the one with the best score
  const low = foes.slice().sort((a, b) => size(a) - size(b) || (step(g, who) === b) - (step(g, who) === a) || g.scores[a] - g.scores[b])[0];
  const score = (c) => {
    if (!left) return 1000;
    const danger = threat <= 2 ? 1 : 0;
    let s = points(c) * (danger ? 1.4 : 0.8) + (c.c === 'K' ? 0 : after(c, c.c) * 2);
    if (c.k === 'trade') s = (left - size(low)) * 7 - (left <= 3 ? 25 : 0);
    if (c.k === 'parcel') s += 12;
    if (c.k === 'detour') s += danger ? 14 : 2;
    if (c.k === 'pour') s += 6 + foes.length;
    if (c.k === 'burst') s += danger ? 22 : -4;
    if (c.k === 'forecast') s += left <= 3 ? 6 : -8;
    if (c.k === 'umbrella') s += danger ? 2 : -16;
    if (c.k === 'storm') s += left > threat ? 4 : -8;
    return s;
  };
  const card = choose(rng, fits, score);
  if (g.drawn && card.k === 'trade' && score(card) < 0) return { type: 'pass' };
  const act = { type: 'play', card: card.id };
  if (!left) return act;
  if (AIMED.has(card.k)) act.target = card.k !== 'trade' && blind ? foes[Math.floor(rng() * foes.length)] : low;
  if (card.k === 'burst' || card.k === 'umbrella' || card.k === 'forecast') act.colour = bestColour(card);
  if (card.k === 'parcel') act.give = hand.filter((c) => c !== card).sort((a, b) => points(b) - points(a) || after(card, a.c) - after(card, b.c)).slice(0, Math.max(0, Math.min(2, left - 1))).map((c) => c.id);
  return act;
}

// ---------------------------------------------------------------- views

function viewFor(g, playerId) {
  const me = indexOf(g, playerId);
  const over = g.phase === 'gameOver', live = g.phase === 'playing' || g.phase === 'react';
  const myTurn = live && me >= 0 && awaiting(g).includes(playerId);
  const act = myTurn && g.phase === 'playing';
  const fog = lasts(g, 'fog');
  const mine = me >= 0 ? g.hands[me] : [];
  const drew = g.lastDraw && g.lastDraw.by === me ? g.lastDraw : null;
  const e = g.event ? { ...g.event } : null;
  if (e && fog && e.by !== me) delete e.left; // what the Fog hides is not in the messages either
  return {
    game: 'wildweather',
    me,
    n: g.n,
    options: { ...g.options },
    limit: LIMITS[g.options.limit],
    phase: g.phase,
    round: g.round,
    turn: g.phase === 'react' ? g.aim.target : g.turn,
    myTurn,
    dir: g.dir,
    need: { ...g.need },
    free: free(g),
    top: pub(g.discard[g.discard.length - 1]),
    stock: g.stock.length,
    sky: g.sky.length,
    lasting: g.lasting ? { ...g.lasting } : null,
    hand: mine.map((c) => ({ ...pub(c), ok: act && playable(g, c) && (!g.drawn || c.id === g.drawn) })),
    fresh: me >= 0 ? g.fresh[me].slice() : [],
    drawn: act ? g.drawn : null,
    canDraw: act && !g.drawn && !lasts(g, 'drought'),
    canPass: act && canPass(g),
    aim: g.phase === 'react' ? { by: g.aim.by, target: g.aim.target, card: g.aim.card } : null,
    players: g.players.map((p, i) => ({ id: p.id, name: p.name, cards: fog && i !== me ? null : g.hands[i].length, score: g.scores[i], frozen: g.skips[i] > 0 })),
    event: e,
    myDraw: drew ? { seq: drew.seq, card: pub(drew.card) } : null,
    roundResult: g.roundResult,
    log: g.log.slice(-40),
    winners: over ? g.winners.slice() : [],
  };
}

/** The lowest total wins, so the score is counted downwards. */
function results(g) {
  return g.players.map((_, i) => ({ score: -g.scores[i], winner: g.phase === 'gameOver' && g.winners.includes(i) }));
}

module.exports = { COLOURS, COLOUR_NAMES, SPECIALS, BLACK, NAMES, WEATHER, handSize, MIN_PLAYERS, MAX_PLAYERS, LIMITS, points, label, buildDeck, playable, turnWeather, createGame, applyAction, awaiting, botAction, viewFor, results };
