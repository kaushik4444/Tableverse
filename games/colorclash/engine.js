'use strict';
const { choose } = require('../botSkill');
/**
 * Flup: the rules only (no sockets, no timers). An original shedding game for 2-8 players.
 *
 * Deck (104 cards): four colours (Ruby, Sun, Leaf, Sea), each with the numbers 1 to 9 twice, and two each of Stop, Flip and
 * Take 2. Plus four Wild and four Wild Take 4 cards. Everyone gets 7 cards. On your turn play a card that matches the top
 * card by colour, by number or by action, or draw one. A drawn card may be played at once if it fits. Stop skips the next
 * player, Flip reverses the direction (with two players it skips), Take 2 and Wild Take 4 make the next player draw and
 * miss their turn, and a Wild picks the colour. The first player to empty their hand ends the round and scores the points
 * left in the other hands (numbers count their value, Stop, Flip and Take 2 are 20, Wilds 50). First to the target wins.
 *
 * Options, all off by default:
 *  - pile: a Take card may be answered with a Take card as big or bigger. The amounts add up, and whoever does not answer draws them all.
 *  - keep: when nothing fits you draw until something does.
 *  - strict: a Wild that makes somebody draw only when you hold no card of the colour in play; whoever comes down to one card says so
 *    before the next move (action `call`, or call: true with the card) or draws FORGOT; and a last Take card is still drawn before the points.
 *  - mode 'overload': both of these, 20 more cards (Freeze, Clear Out, Swap, Wild Take 6, Wild Take 10, Wild Hunt), and a player
 *    who holds LIMIT cards is out of the round. The last player left wins it, and each player who is out is worth OUT_POINTS.
 *  - mode 'twosided': 112 cards with a day side and a night side. A Turn Over card turns every card over, in the hands, in the stock and
 *    on the pile. The night has its own four colours and is harder: Take Five for Take 2, Freeze for Stop, Wild Hunt for Wild Take 4.
 */
const COLOURS = ['R', 'Y', 'G', 'B'];
const NIGHT = ['P', 'O', 'T', 'K'];
const COLOUR_NAMES = { R: 'Ruby', Y: 'Sun', G: 'Leaf', B: 'Sea', P: 'Plum', O: 'Amber', T: 'Lagoon', K: 'Rose' };
const ACTIONS = ['stop', 'flip', 'take2'];
const OVERLOAD_ACTIONS = ['freeze', 'clear', 'swap'];
const ACTION_NAMES = { stop: 'Stop', flip: 'Flip', take2: 'Take 2', wild: 'Wild', take4: 'Wild Take 4', freeze: 'Freeze', clear: 'Clear Out', swap: 'Swap', take6: 'Wild Take 6', take10: 'Wild Take 10', hunt: 'Wild Hunt', turn: 'Turn Over', take5: 'Take Five' };
const TAKES = { take2: 2, take4: 4, take5: 5, take6: 6, take10: 10 };
const LIMIT = 25; // Overload: this many cards in hand and you are out of the round
const OUT_POINTS = 50; // Overload: what every player who is out adds to the winner's score
const HAND = 7;
const FORGOT = 2; // strict: the cards for not calling the last one
const MIN_PLAYERS = 2;
const MAX_PLAYERS = 8;
const TARGETS = { round: 0, '100': 100, '200': 200, '300': 300 };

const indexOf = (g, id) => g.players.findIndex((p) => p.id === id);
const emit = (g, e) => { g.event = { seq: ++g.seq, ...e }; };
const say = (g, by, text, kind) => { g.log.push({ by: by === null ? 'Table' : g.players[by].name, card: text, kind }); if (g.log.length > 60) g.log.shift(); };
const points = (c) => (c.k === 'n' ? c.v : c.c === 'W' ? 50 : 20);
const WILD_DRAWS = new Set(['take4', 'take6', 'take10', 'hunt']);
const label = (c) => (c.k === 'n' ? `${COLOUR_NAMES[c.c]} ${c.v}` : c.c === 'W' ? ACTION_NAMES[c.k] : `${COLOUR_NAMES[c.c]} ${ACTION_NAMES[c.k]}`);
const pub = (c) => ({ id: c.id, c: c.c, k: c.k, v: c.v });
const coloursOf = (g) => (g.night ? NIGHT : COLOURS);

function buildDeck(overload = false) {
  const d = [];
  for (const c of COLOURS) {
    for (let v = 1; v <= 9; v++) for (const copy of ['a', 'b']) d.push({ id: `${c}${v}${copy}`, c, k: 'n', v });
    for (const k of ACTIONS) for (const copy of ['a', 'b']) d.push({ id: `${c}${k}${copy}`, c, k, v: null });
  }
  for (let i = 1; i <= 4; i++) { d.push({ id: `W${i}`, c: 'W', k: 'wild', v: null }); d.push({ id: `T${i}`, c: 'W', k: 'take4', v: null }); }
  if (overload) {
    for (const c of COLOURS) for (const k of OVERLOAD_ACTIONS) d.push({ id: `${c}${k}`, c, k, v: null });
    for (let i = 1; i <= 3; i++) { d.push({ id: `S${i}`, c: 'W', k: 'take6', v: null }); d.push({ id: `H${i}`, c: 'W', k: 'hunt', v: null }); }
    for (let i = 1; i <= 2; i++) d.push({ id: `X${i}`, c: 'W', k: 'take10', v: null });
  }
  return d;
}

/** The two-sided deck. Each card carries its other face in `back`; which day face shares a card with which night face changes with every
 *  round. The other side of a Turn Over is always a number, so there is never a question what lies on the pile after the turn. */
function buildTwoSided(rng) {
  const faces = (colours, actions, wilds) => {
    const f = [];
    for (const c of colours) for (const copy of [0, 1]) { for (let v = 1; v <= 9; v++) f.push({ c, k: 'n', v }); for (const k of actions) f.push({ c, k, v: null }); }
    for (let i = 0; i < 4; i++) for (const k of wilds) f.push({ c: 'W', k, v: null });
    return shuffle(f, rng);
  };
  const isTurn = (f) => f.k === 'turn', day = faces(COLOURS, ['stop', 'flip', 'take2', 'turn'], ['wild', 'take4']), night = faces(NIGHT, ['freeze', 'flip', 'take5', 'turn'], ['wild', 'hunt']);
  const pull = (list, test) => list.splice(list.findIndex(test), 1)[0], number = (f) => f.k === 'n';
  const pairs = [];
  for (let i = 0; i < 8; i++) { pairs.push([pull(day, isTurn), pull(night, number)]); pairs.push([pull(day, number), pull(night, isTurn)]); }
  day.forEach((d, i) => pairs.push([d, night[i]]));
  return pairs.map(([d, b], i) => ({ id: `D${i + 1}`, ...d, back: b }));
}

/** Every card shows its other face, and the pile lies the other way round with the Turn Over still on top. */
function turnOver(g) {
  for (const x of [...g.stock, ...g.discard, ...g.hands.flat()]) { const { c, k, v } = x; Object.assign(x, x.back); x.back = { c, k, v }; }
  g.night = !g.night;
  g.hands.forEach(sortHand);
  g.colour = top(g).c;
}

function shuffle(a, rng) {
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

const colourOrder = (c) => (c.c === 'W' ? COLOURS.length : Math.max(COLOURS.indexOf(c.c), NIGHT.indexOf(c.c)));
const sortHand = (h) => h.sort((a, b) => colourOrder(a) - colourOrder(b) || (a.k === 'n' ? a.v : 20) - (b.k === 'n' ? b.v : 20) || a.k.localeCompare(b.k) || a.id.localeCompare(b.id));

function createGame(players, options, rng = Math.random) {
  const n = players.length;
  if (n < MIN_PLAYERS || n > MAX_PLAYERS) throw new Error('Flup is for 2 to 8 players');
  const target = options && Object.hasOwn(TARGETS, options.target) ? options.target : '200';
  const overload = !!options && options.mode === 'overload';
  const g = {
    game: 'colorclash',
    n,
    players: players.map((p) => ({ id: p.id, name: p.name })),
    rng,
    options: { target, mode: overload ? 'overload' : options && options.mode === 'twosided' ? 'twosided' : 'classic', pile: overload || !!(options && options.pile === true), keep: overload || !!(options && options.keep === true), strict: !!(options && options.strict === true) },
    scores: players.map(() => 0),
    round: 0,
    stock: [],
    discard: [],
    hands: [],
    colour: 'R',
    night: false, // Two sides: which side of the cards is up
    dir: 1,
    turn: 0,
    out: players.map(() => false), // Overload: out of this round
    pile: null, // { count, min, by }: Take cards waiting for an answer from the player whose turn it is
    idle: 0, // turns in a row in which nobody could draw or played: two rounds of that end the round
    uncalled: null, // strict: the seat that is down to one card and has not said so
    drawn: null, // the id of the card this player has just drawn and may still play (or keep by passing)
    phase: 'playing', // playing | gameOver
    event: null,
    lastDraw: null, // { seq, by, card }: only the player who drew sees the card
    roundResult: null, // { round, winner, gains: [points per player], hands: [[cards] per player], total }
    winners: [],
    log: [],
    seq: 0,
    version: 0,
  };
  startRound(g);
  return g;
}

function startRound(g) {
  g.round++;
  g.night = false;
  g.stock = shuffle(g.options.mode === 'twosided' ? buildTwoSided(g.rng) : buildDeck(g.options.mode === 'overload'), g.rng);
  g.out = g.players.map(() => false); g.pile = null; g.idle = 0; g.uncalled = null;
  g.discard = [];
  g.hands = g.players.map(() => []);
  for (let k = 0; k < HAND; k++) for (let i = 0; i < g.n; i++) g.hands[i].push(g.stock.pop());
  g.hands.forEach(sortHand);
  // the first card is a number card: anything else goes back under the stock
  let first = g.stock.pop();
  const under = [];
  while (first.k !== 'n') { under.push(first); first = g.stock.pop(); }
  g.stock.unshift(...under);
  g.discard.push(first);
  g.colour = first.c;
  g.dir = 1;
  g.turn = (g.round - 1) % g.n; // the first turn moves round the table with each round
  g.drawn = null;
  say(g, null, `Round ${g.round} begins with ${label(first)}`, 'round');
}

/** The player `by` places on in the direction of play. Players who are out of the round are passed over. */
function step(g, from, by = 1) {
  let at = from;
  for (let k = 0; k < by; k++) do at = (((at + g.dir) % g.n) + g.n) % g.n; while (g.out[at]);
  return at;
}
const inPlay = (g) => g.out.filter((x) => !x).length;
const top = (g) => g.discard[g.discard.length - 1];

/** A card may be played when it is a Wild, or matches the colour in play, the number, or the action on top. */
function playable(g, c) {
  if (g.pile) return (TAKES[c.k] || 0) >= g.pile.min; // only a Take card as big as the last one answers a pile
  if (c.c === 'W') return true;
  const t = top(g);
  if (c.c === g.colour) return true;
  if (c.k === 'n') return t.k === 'n' && t.v === c.v;
  return t.k === c.k;
}

/** Strict: a Wild that makes somebody draw is held back while its owner has a card of the colour in play. An answer to a pile is always free. */
const heldBack = (g, who, c) => g.options.strict && !g.pile && WILD_DRAWS.has(c.k) && g.hands[who].some((x) => x.c === g.colour);
const may = (g, who, c) => playable(g, c) && !heldBack(g, who, c);

/** Strict: a move is made while somebody has not said that they are down to one card. They draw, and the event of the move tells it. */
function forgot(g) {
  const who = g.uncalled;
  g.uncalled = null;
  if (who === null || g.hands[who].length !== 1) return null;
  const got = drawCards(g, who, FORGOT);
  say(g, who, `forgot to call one card and drew ${got.length}`, 'penalty');
  return { target: who, count: got.length };
}

/** Draws up to `count` cards for a player, turning the discards (all but the top card) into a new stock when it runs out. */
function drawCards(g, who, count) {
  const got = [];
  for (let k = 0; k < count; k++) {
    if (!g.stock.length && g.discard.length > 1) {
      const keep = g.discard.pop();
      g.stock = shuffle(g.discard.splice(0), g.rng);
      g.discard.push(keep);
      say(g, null, 'The discards were shuffled into a new stock', 'shuffle');
    }
    if (!g.stock.length) break;
    got.push(g.stock.pop());
  }
  g.hands[who].push(...got);
  sortHand(g.hands[who]);
  return got;
}

/** Overload: whoever holds LIMIT cards is out of the round, and those cards go under the stock. True when the round is over. */
function knockOut(g) {
  if (g.options.mode !== 'overload') return false;
  g.hands.forEach((h, i) => {
    if (g.out[i] || h.length < LIMIT || inPlay(g) === 1) return;
    g.out[i] = true;
    g.stock.unshift(...shuffle(h.splice(0), g.rng));
    (g.event.out = g.event.out || []).push(i);
    say(g, i, `reached ${LIMIT} cards and is out of this round`, 'out');
  });
  if (inPlay(g) > 1) return false;
  endRound(g, g.out.indexOf(false));
  return true;
}

function endRound(g, who) {
  const gains = g.players.map(() => 0);
  const hands = g.hands.map((h) => h.map(pub));
  let total = 0;
  g.hands.forEach((h, i) => { if (i !== who) total += h.reduce((s, c) => s + points(c), 0); });
  total += OUT_POINTS * g.out.filter(Boolean).length;
  gains[who] = total;
  g.scores[who] += total;
  const last = g.hands[who].length > 0; // still holding cards: the last player left, or nobody could move any more
  g.roundResult = { round: g.round, winner: who, gains, hands, total, last, out: g.out.map((x, i) => (x ? i : -1)).filter((i) => i >= 0) };
  g.pile = null; g.drawn = null; g.uncalled = null;
  say(g, who, last ? `won the round and scored ${total}` : `went out and scored ${total}`, 'out');
  const limit = TARGETS[g.options.target];
  const best = Math.max(...g.scores);
  if (limit === 0 || best >= limit) {
    g.phase = 'gameOver';
    g.winners = g.scores.map((s, i) => (s === best ? i : -1)).filter((i) => i >= 0);
    emit(g, { type: 'over', by: who, winners: g.winners.slice(), round: g.round, last });
    return;
  }
  emit(g, { type: 'roundEnd', by: who, round: g.round, total, last });
  g.phase = 'roundEnd'; // the next round starts once everybody has pressed Ready (the continue action)
}

/** Moves the turn on after a play or a pass, applying the effect of the card that was played. */
function advance(g, who, card) {
  g.drawn = null;
  let next = step(g, who);
  if (card) {
    if (card.k === 'flip') {
      g.dir = -g.dir;
      next = inPlay(g) === 2 ? who : step(g, who);
    } else if (card.k === 'stop') {
      next = step(g, who, 2);
      g.event.skipped = step(g, who);
    } else if (card.k === 'turn') {
      turnOver(g);
      g.event.night = g.night;
      say(g, null, g.night ? 'The cards turned over: it is night' : 'The cards turned over: it is day', 'turn');
    } else if (card.k === 'freeze') {
      next = who; // everybody else misses a turn
    } else if (card.k === 'hunt') {
      const victim = step(g, who);
      let count = 0, got;
      do { got = drawCards(g, victim, 1); count += got.length; } while (got.length && got[0].c !== g.colour && g.hands[victim].length < (g.options.mode === 'overload' ? LIMIT : Infinity));
      g.event.penalised = { target: victim, count };
      say(g, who, `made ${g.players[victim].name} draw ${count} looking for ${COLOUR_NAMES[g.colour]}`, 'penalty');
      next = step(g, who, 2);
    } else if (TAKES[card.k] && g.options.pile) {
      g.pile = { count: (g.pile ? g.pile.count : 0) + TAKES[card.k], min: TAKES[card.k], by: who };
      g.event.pile = g.pile.count;
    } else if (TAKES[card.k]) {
      const victim = step(g, who);
      const got = drawCards(g, victim, TAKES[card.k]);
      g.event.penalised = { target: victim, count: got.length };
      say(g, who, `made ${g.players[victim].name} draw ${got.length}`, 'penalty');
      next = step(g, who, 2);
    }
  }
  // the turn goes to the player after anybody who has just gone out
  if (knockOut(g)) return;
  if (g.out[next]) next = step(g, next);
  g.turn = next;
}

/** action: { type: 'play', card: id, colour?: 'R'|'Y'|'G'|'B' (Wilds), target?: seat (Swap) } | { type: 'draw' } | { type: 'pass' } (keep the card you drew) */
function applyAction(g, playerId, action) {
  if (g.phase === 'roundEnd') { // between rounds: nothing is played until everybody is ready, then the next round starts
    if (action && action.type === 'continue') { startRound(g); g.phase = 'playing'; return { ok: true }; }
    return { ok: false, error: 'The next round starts when everybody is ready' };
  }
  if (g.phase === 'gameOver') return { ok: false, error: 'The game is over' };
  const who = indexOf(g, playerId);
  if (who < 0) return { ok: false, error: 'You are not a player in this game' };
  if (!action || typeof action !== 'object') return { ok: false, error: 'Invalid action' };
  if (action.type === 'call') { // strict: said out of turn, right after the card
    if (g.uncalled !== who) return { ok: false, error: 'There is nothing to call' };
    g.uncalled = null; g.version++;
    emit(g, { type: 'call', by: who });
    say(g, who, 'called one card', 'last');
    return { ok: true };
  }
  if (who !== g.turn) return { ok: false, error: 'Not your turn' };
  g.version++;
  if (action.type === 'draw') return draw(g, who);
  if (action.type === 'pass') return pass(g, who);
  if (action.type === 'play') return play(g, who, action);
  return { ok: false, error: 'Unknown action' };
}

function play(g, who, action) {
  const card = typeof action.card === 'string' ? g.hands[who].find((c) => c.id === action.card) : null;
  if (!card) return { ok: false, error: 'You do not have that card' };
  if (g.drawn && card.id !== g.drawn) return { ok: false, error: 'You drew a card: play that one or keep it' };
  if (!playable(g, card)) return { ok: false, error: 'That card does not match' };
  if (heldBack(g, who, card)) return { ok: false, error: `Strict rules: you still hold a ${COLOUR_NAMES[g.colour]} card` };
  const wild = card.c === 'W';
  if (wild && !coloursOf(g).includes(action.colour)) return { ok: false, error: 'Pick a colour' };
  // the last card in the hand ends the round, so there is nothing to swap; with one other player there is nobody to choose
  const others = g.players.map((_, i) => i).filter((i) => i !== who && !g.out[i]);
  const swapWith = card.k !== 'swap' || g.hands[who].length === 1 ? null : others.length === 1 ? others[0] : action.target;
  if (swapWith !== null && !others.includes(swapWith)) return { ok: false, error: 'Choose who you swap hands with' };
  g.idle = 0;
  const late = forgot(g);
  g.hands[who] = g.hands[who].filter((c) => c.id !== card.id);
  // Clear Out takes every other card of its colour along
  const along = card.k === 'clear' ? g.hands[who].filter((c) => c.c === card.c) : [];
  if (along.length) { g.hands[who] = g.hands[who].filter((c) => c.c !== card.c); g.discard.push(...along); }
  g.discard.push(card);
  g.colour = wild ? action.colour : card.c;
  emit(g, { type: 'play', by: who, card: pub(card), colour: g.colour, left: g.hands[who].length });
  if (late) g.event.forgot = late;
  if (along.length) g.event.along = along.length;
  if (swapWith !== null) { [g.hands[who], g.hands[swapWith]] = [g.hands[swapWith], g.hands[who]]; g.event.swap = swapWith; g.event.left = g.hands[who].length; }
  say(g, who, `played ${label(card)}${wild ? ` and chose ${COLOUR_NAMES[g.colour]}` : ''}${along.length ? ` and put down ${along.length} more` : ''}${swapWith !== null ? ` and swapped hands with ${g.players[swapWith].name}` : ''}`, 'play');
  if (g.hands[who].length === 0) {
    g.drawn = null;
    let drew = null;
    if (g.options.strict && (TAKES[card.k] || card.k === 'hunt')) { // strict: the last Take card is still drawn, and counts
      const victim = step(g, who), got = [];
      if (card.k === 'hunt') { let one; do { one = drawCards(g, victim, 1); got.push(...one); } while (one.length && one[0].c !== g.colour && !(g.options.mode === 'overload' && g.hands[victim].length >= LIMIT)); }
      else got.push(...drawCards(g, victim, TAKES[card.k] + (g.pile ? g.pile.count : 0)));
      drew = { target: victim, count: got.length };
      say(g, who, `made ${g.players[victim].name} draw ${got.length}`, 'penalty');
    }
    endRound(g, who);
    if (drew) g.event.penalised = drew;
    if (late) g.event.forgot = late;
    return { ok: true };
  }
  if (g.hands[who].length === 1) {
    g.event.last = true;
    if (!g.options.strict || swapWith !== null) say(g, who, 'has one card left', 'last');
    else if (action.call === true) { g.event.called = true; say(g, who, 'called one card', 'last'); }
    else g.uncalled = who;
  }
  advance(g, who, card);
  return { ok: true };
}

function draw(g, who) {
  if (g.drawn) return { ok: false, error: 'You have already drawn' };
  const late = forgot(g), told = () => { if (late) g.event.forgot = late; };
  if (g.pile) { // no answer: this player takes the whole pile and misses the turn
    const { count } = g.pile;
    g.pile = null;
    const took = drawCards(g, who, count);
    emit(g, { type: 'took', by: who, count: took.length }); told();
    say(g, who, `took the pile and drew ${took.length}`, 'penalty');
    advance(g, who, null);
    return { ok: true };
  }
  const got = drawCards(g, who, 1);
  if (got.length && g.options.keep) while (!may(g, who, got[got.length - 1]) && !(g.options.mode === 'overload' && g.hands[who].length >= LIMIT)) { const more = drawCards(g, who, 1); if (!more.length) break; got.push(more[0]); }
  if (!got.length) {
    if (++g.idle >= inPlay(g) * 2) { // the stock is empty and nobody plays: the round goes to the hand with the fewest points
      const worth = g.hands.map((h, i) => (g.out[i] ? Infinity : h.reduce((s, c) => s + points(c), 0)));
      say(g, null, 'No cards are left and nobody can move', 'round');
      endRound(g, worth.indexOf(Math.min(...worth)));
      return { ok: true };
    } emit(g, { type: 'draw', by: who, count: 0 }); told(); say(g, who, 'could not draw (no cards left)', 'draw'); advance(g, who, null); return { ok: true }; }
  const card = got[got.length - 1];
  g.idle = 0;
  g.lastDraw = { seq: g.seq + 1, by: who, card: pub(card) };
  emit(g, { type: 'draw', by: who, count: got.length }); told();
  say(g, who, got.length === 1 ? 'drew a card' : `drew ${got.length} cards`, 'draw');
  if (g.options.mode === 'overload' && g.hands[who].length >= LIMIT) advance(g, who, null);
  else if (may(g, who, card)) g.drawn = card.id; // may be played now, or kept
  else advance(g, who, null);
  return { ok: true };
}

function pass(g, who) {
  if (!g.drawn) return { ok: false, error: 'Draw a card first' };
  const late = forgot(g);
  emit(g, { type: 'pass', by: who });
  if (late) g.event.forgot = late;
  say(g, who, 'kept the card and passed', 'pass');
  advance(g, who, null);
  return { ok: true };
}

const awaiting = (g) => (g.phase === 'gameOver' || g.phase === 'roundEnd' ? [] : [g.players[g.turn].id]);

/** Bots see only their hand and the table. They play the highest-scoring card that fits, saving Wilds, and pick the colour they hold most of. */
function botAction(g, playerId) {
  const who = indexOf(g, playerId);
  if (g.phase !== 'playing' || who !== g.turn) return null;
  const hand = g.hands[who];
  const fits = hand.filter((c) => may(g, who, c) && (!g.drawn || c.id === g.drawn));
  if (!fits.length) return g.drawn ? { type: 'pass' } : { type: 'draw' };
  const next = step(g, who);
  const threat = g.hands[next].length <= 2;
  const fewest = g.hands.reduce((b, h, i) => (i === who || g.out[i] || (b >= 0 && g.hands[b].length <= h.length) ? b : i), -1); // the hand a Swap would take
  const extra = (c) => (c.k === 'swap' ? (hand.length === 1 ? 60 : (hand.length - 1 - g.hands[fewest].length) * 8 - 6) : c.k === 'clear' ? 12 + hand.filter((x) => x.c === c.c).length * 9 : 28);
  const score = (c) => (c.k === 'swap' || c.k === 'clear' || c.k === 'freeze' ? extra(c) : g.pile ? 30 - TAKES[c.k] : c.c === 'W' ? (threat ? 25 : -5) : c.k === 'n' ? c.v : threat && c.k !== 'flip' ? 40 : 18) + (c.c ? hand.filter((x) => x.c === c.c).length * 1.5 : 0) + g.rng(); // a colour it holds plenty of keeps its next turn open
  const card = choose(g.rng, fits, score);
  const action = { type: 'play', card: card.id };
  if (g.options.strict) action.call = true; // a bot, or a bot playing for somebody, does not forget
  if (card.k === 'swap') action.target = fewest;
  if (card.c === 'W') {
    const count = (col) => hand.filter((c) => c.c === col).length;
    action.colour = coloursOf(g).slice().sort((a, b) => count(b) - count(a) || g.rng() - 0.5)[0];
  }
  return action;
}

function viewFor(g, playerId) {
  const me = indexOf(g, playerId);
  const over = g.phase === 'gameOver';
  const myTurn = !over && me >= 0 && me === g.turn;
  const mine = me >= 0 ? g.hands[me] : [];
  const draw = g.lastDraw && g.lastDraw.by === me ? g.lastDraw : null;
  return {
    game: 'colorclash',
    me,
    n: g.n,
    options: { ...g.options },
    phase: g.phase,
    round: g.round,
    target: TARGETS[g.options.target],
    turn: g.turn,
    myTurn,
    dir: g.dir,
    colour: g.colour,
    night: g.night,
    colours: coloursOf(g),
    top: pub(top(g)),
    stock: g.stock.length,
    discards: g.discard.length,
    hand: mine.map((c) => ({ ...pub(c), ...(c.back ? { back: { ...c.back } } : {}), ok: myTurn && may(g, me, c) && (!g.drawn || c.id === g.drawn) })),
    pile: g.pile ? { ...g.pile } : null,
    limit: g.options.mode === 'overload' ? LIMIT : null,
    mustCall: me >= 0 && g.uncalled === me && g.phase === 'playing',
    drawn: myTurn ? g.drawn : null,
    canDraw: myTurn && !g.drawn,
    players: g.players.map((p, i) => ({ id: p.id, name: p.name, cards: g.hands[i].length, score: g.scores[i], out: g.out[i] })),
    event: g.event ? { ...g.event } : null,
    myDraw: draw ? { seq: draw.seq, card: pub(draw.card) } : null,
    roundResult: g.roundResult ? { ...g.roundResult } : null,
    log: g.log.slice(-40),
    winners: over ? g.winners.slice() : [],
  };
}

/** Higher total wins. `score` is the running total; everyone at the top shares the win. */
function results(g) {
  return g.players.map((_, i) => ({ score: g.scores[i], winner: g.phase === 'gameOver' && g.winners.includes(i) }));
}

module.exports = { COLOURS, NIGHT, COLOUR_NAMES, ACTION_NAMES, HAND, MIN_PLAYERS, MAX_PLAYERS, TARGETS, TAKES, LIMIT, OUT_POINTS, FORGOT, points, label, buildDeck, buildTwoSided, playable, createGame, applyAction, awaiting, botAction, viewFor, results };
