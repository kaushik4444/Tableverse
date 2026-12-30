'use strict';
/**
 * Mindicoat: the traditional Indian game of catching tens. Four, six or eight players in two teams that sit in turn. Pure rules, no sockets or
 * timers. Even seats are team 0, odd seats team 1. Play runs clockwise (seat + 1). Four players use all 52 cards, 13 each; six and eight leave
 * the twos out, so 48 cards make 8 or 6 each.
 *
 * Two ways to find the trump:
 *   cut     nobody names it: the first player who cannot follow suit plays any card, and the suit of that card is trump from then on
 *   hidden  the player on the dealer's right lays one card aside, face down. Its suit is the trump, but it counts only once a player who
 *           cannot follow has asked to see it. The card then goes back to the hand it came from.
 */
const { slips, skillOf } = require('../botSkill');

const SUITS = ['S', 'H', 'D', 'C'];
const RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];
const TARGETS = { 3: 3, 5: 5, 10: 10 };
const MODES = ['cut', 'hidden'];
const COUNTS = [4, 6, 8];
/** Cards dealt to each player, which is also the number of tricks in a hand. */
const handSize = (n) => (n > 4 ? 48 : 52) / n;
// what a won hand is worth, by how it was won
const WORTH = { hand: 1, mindicoat: 2, whitewash: 3 };
const SUIT_NAMES = { S: 'Spades', H: 'Hearts', D: 'Diamonds', C: 'Clubs' };

const team = (seat) => seat % 2;
const ok = () => ({ ok: true });
const fail = (error) => ({ ok: false, error });
const label = (c) => `${c.rank} of ${SUIT_NAMES[c.suit]}`;

function buildDeck(n = 4) {
  return SUITS.flatMap((suit) => RANKS.map((rank, i) => ({ id: suit + rank, suit, rank, ord: i + 2 }))).filter((c) => n === 4 || c.rank !== '2');
}
function shuffle(a, rng) {
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
// black and red suits take turns in the hand, so two suits of one colour never lie side by side
const HAND_ORDER = ['S', 'H', 'C', 'D'];
const sortHand = (h) => h.sort((a, b) => HAND_ORDER.indexOf(a.suit) - HAND_ORDER.indexOf(b.suit) || b.ord - a.ord);

function createGame(players, options, rng = Math.random) {
  if (!COUNTS.includes(players.length)) throw new Error('Mindicoat needs 4, 6 or 8 players');
  const o = options || {};
  const g = {
    game: 'mindicoat',
    n: players.length,
    size: handSize(players.length),
    rng,
    options: { target: Object.hasOwn(TARGETS, o.target) ? String(o.target) : '5', trumpMode: MODES.includes(o.trumpMode) ? o.trumpMode : 'cut' },
    players: players.map((p) => ({ id: p.id, name: p.name, hand: [] })),
    teamScore: [0, 0],
    handNo: 0,
    dealer: Math.floor(rng() * players.length),
    history: [],
    log: [],
    winnerTeam: null,
  };
  deal(g);
  return g;
}

function deal(g) {
  g.handNo++;
  if (g.handNo > 1) g.dealer = (g.dealer + 1) % g.n;
  const deck = shuffle(buildDeck(g.n), g.rng);
  g.players.forEach((p, i) => { p.hand = sortHand(deck.slice(i * g.size, (i + 1) * g.size)); });
  g.trumpSuit = null;
  g.trumpRevealed = false; // the trump counts: it was cut, or the hidden card has been shown
  g.trumpBy = -1; // who made or showed the trump
  g.hidden = null; // { seat, card } while the hidden card lies on the table
  g.setter = g.options.trumpMode === 'hidden' ? (g.dealer + g.n - 1) % g.n : -1;
  g.mustTrump = -1; // the player who asked to see the trump has to play one, if they can
  g.trick = [];
  g.lastTrick = null;
  g.tricksPlayed = 0;
  g.tricks = [0, 0];
  g.tens = [[], []]; // the tens each team has caught
  g.seen = [];
  g.voids = g.players.map(() => []); // suits each player is known to be out of (public: they did not follow)
  g.turn = g.setter >= 0 ? g.setter : (g.dealer + 1) % g.n;
  g.phase = g.setter >= 0 ? 'hideTrump' : 'playing';
  say(g, `Hand ${g.handNo}: ${g.players[g.dealer].name} deals`);
}

function say(g, text) { g.log.push({ by: 'Table', card: text }); if (g.log.length > 80) g.log.shift(); }

/** The winning seat of a trick (also of an unfinished one): the highest trump that counted when it was played, else the highest card of the suit led. */
function trickWinner(trick) {
  const led = trick[0].card.suit;
  // when the trump suit itself was led, its cards simply compare with each other, shown before or after
  const power = (t) => (t.card.suit === led ? 100 : t.trump ? 200 : 0) + t.card.ord;
  let best = trick[0];
  for (const t of trick) if (power(t) > power(best)) best = t;
  return best.player;
}

function legalCards(g, seat) {
  const hand = g.players[seat].hand;
  if (!g.trick.length) return hand.slice();
  const follow = hand.filter((c) => c.suit === g.trick[0].card.suit);
  if (follow.length) return follow;
  if (g.mustTrump === seat) { const t = hand.filter((c) => c.suit === g.trumpSuit); if (t.length) return t; }
  return hand.slice();
}

/** A player who cannot follow may ask to see the hidden trump card before playing. */
function canReveal(g, seat) {
  return g.phase === 'playing' && g.turn === seat && !!g.hidden && g.trick.length > 0 && !g.players[seat].hand.some((c) => c.suit === g.trick[0].card.suit);
}

function reveal(g, seat) {
  const { seat: owner, card } = g.hidden;
  g.players[owner].hand.push(card);
  sortHand(g.players[owner].hand);
  g.hidden = null;
  g.trumpRevealed = true;
  g.trumpBy = seat;
  g.mustTrump = seat;
  say(g, `${g.players[seat].name} asked for the trump: ${label(card)}`);
}

function applyAction(g, playerId, action) {
  if (!action || typeof action !== 'object') return fail('Invalid action');
  if (g.phase === 'handEnd') { if (action.type === 'continue' && playerId === null) { deal(g); return ok(); } return fail('The next hand starts when everybody is ready'); }
  if (g.phase === 'gameOver') return fail('The game is over');
  const seat = g.players.findIndex((p) => p.id === playerId);
  if (seat < 0) return fail('You are not a player in this game');
  if (seat !== g.turn) return fail('Not your turn');
  const p = g.players[seat];
  const card = typeof action.cardId === 'string' ? p.hand.find((c) => c.id === action.cardId) : null;
  if (g.phase === 'hideTrump') {
    if (action.type !== 'hide') return fail('Lay a card aside first');
    if (!card) return fail('You do not have that card');
    p.hand = p.hand.filter((c) => c !== card);
    g.hidden = { seat, card };
    g.trumpSuit = card.suit;
    g.phase = 'playing';
    g.turn = (g.dealer + 1) % g.n;
    say(g, `${p.name} laid the trump card aside`);
    return ok();
  }
  if (action.type === 'reveal') {
    if (!canReveal(g, seat)) return fail('You can ask for the trump only when you cannot follow suit');
    reveal(g, seat);
    return ok();
  }
  if (action.type !== 'play') return fail('Unknown action');
  if (!card) return fail('You do not have that card');
  if (!legalCards(g, seat).includes(card)) return fail(g.mustTrump === seat && !p.hand.some((c) => c.suit === g.trick[0].card.suit) ? 'You must play a trump card' : 'You must follow the lead suit if you can');
  playCard(g, seat, card);
  return ok();
}

function playCard(g, seat, card) {
  const p = g.players[seat];
  const led = g.trick.length ? g.trick[0].card.suit : card.suit;
  let made = false;
  if (card.suit !== led) {
    if (!g.voids[seat].includes(led)) g.voids[seat].push(led);
    if (g.options.trumpMode === 'cut' && !g.trumpSuit) {
      g.trumpSuit = card.suit; g.trumpRevealed = true; g.trumpBy = seat; made = true;
      say(g, `${p.name} could not follow: ${SUIT_NAMES[card.suit]} are trump`);
    }
  }
  p.hand = p.hand.filter((c) => c !== card);
  g.trick.push({ player: seat, card, trump: g.trumpRevealed && card.suit === g.trumpSuit, made });
  g.seen.push(card.id);
  g.mustTrump = -1;
  if (g.trick.length < g.n) { g.turn = (seat + 1) % g.n; showLast(g); return; }
  const winner = trickWinner(g.trick);
  const tens = g.trick.filter((t) => t.card.rank === '10').map((t) => t.card.suit);
  g.tens[team(winner)].push(...tens);
  g.tricks[team(winner)]++;
  g.tricksPlayed++;
  g.lastTrick = { winner, tens, cards: g.trick };
  if (tens.length) say(g, `${g.players[winner].name} caught ${tens.length === 1 ? `the 10 of ${SUIT_NAMES[tens[0]]}` : `${tens.length} tens`}`);
  g.trick = [];
  g.turn = winner;
  if (g.tricksPlayed === g.size) finishHand(g); else showLast(g);
}

/** The setter whose only card left is the hidden one has to show it: there is nothing else to play. */
function showLast(g) {
  if (g.hidden && g.hidden.seat === g.turn && !g.players[g.turn].hand.length) { reveal(g, g.turn); g.mustTrump = -1; }
}

/** Who wins a hand and how: the most tens, and with two each the most tricks. With 8 or 6 tricks those can be level too: then the last trick decides. */
function handResult(tens, tricks, lastTeam = 1) {
  const winner = tens[0] !== tens[1] ? (tens[0] > tens[1] ? 0 : 1) : tricks[0] !== tricks[1] ? (tricks[0] > tricks[1] ? 0 : 1) : lastTeam;
  const how = tricks[1 - winner] === 0 ? 'whitewash' : tens[winner] === 4 ? 'mindicoat' : 'hand';
  return { winner, how, points: WORTH[how] };
}

function finishHand(g) {
  const tens = g.tens.map((t) => t.length);
  const r = handResult(tens, g.tricks, team(g.lastTrick.winner));
  g.teamScore[r.winner] += r.points;
  g.history.push({ hand: g.handNo, winner: r.winner, how: r.how, points: r.points, tens, tricks: g.tricks.slice(), trumpSuit: g.trumpSuit, score: g.teamScore.slice() });
  if (g.teamScore[r.winner] >= TARGETS[g.options.target]) { g.phase = 'gameOver'; g.winnerTeam = r.winner; } else g.phase = 'handEnd';
}

const awaiting = (g) => (g.phase === 'playing' || g.phase === 'hideTrump' ? [g.players[g.turn].id] : []);

/** The last card of a hand plays itself, unless it opens the trick. */
function forcedPlay(g) {
  if (g.phase !== 'playing' || !g.trick.length) return null;
  const p = g.players[g.turn];
  if (p.hand.length !== 1 || canReveal(g, g.turn)) return null;
  return { playerId: p.id, action: { type: 'play', cardId: p.hand[0].id } };
}

function viewFor(g, playerId) {
  const me = g.players.findIndex((p) => p.id === playerId);
  const myTurn = awaiting(g).includes(playerId);
  const done = g.phase === 'handEnd' || g.phase === 'gameOver';
  const knows = g.trumpRevealed || done || (g.hidden && g.hidden.seat === me);
  return {
    game: 'mindicoat',
    phase: g.phase,
    options: g.options,
    target: TARGETS[g.options.target],
    handNo: g.handNo,
    handSize: g.size,
    dealer: g.dealer,
    me,
    turn: done ? null : g.turn,
    myTurn,
    players: g.players.map((p) => ({ id: p.id, name: p.name, cards: p.hand.length })),
    hand: me >= 0 ? g.players[me].hand : [],
    legal: g.phase === 'playing' && me === g.turn ? legalCards(g, me).map((c) => c.id) : [],
    canReveal: me >= 0 && canReveal(g, me),
    mustTrump: me >= 0 && g.mustTrump === me && g.players[me].hand.some((c) => c.suit === g.trumpSuit),
    makesTrump: g.phase === 'playing' && me === g.turn && g.options.trumpMode === 'cut' && !g.trumpSuit && g.trick.length > 0 && !g.players[me].hand.some((c) => c.suit === g.trick[0].card.suit),
    setter: g.setter,
    trumpSet: !!g.trumpSuit,
    trumpSuit: knows ? g.trumpSuit : null,
    trumpRevealed: g.trumpRevealed,
    trumpBy: g.trumpBy,
    hiddenCard: g.hidden && g.hidden.seat === me ? g.hidden.card : null,
    trick: g.trick,
    trickLeader: g.trick.length ? trickWinner(g.trick) : null,
    trickNo: g.tricksPlayed,
    tricksPlayed: g.tricksPlayed,
    lastTrick: g.lastTrick,
    autoPlay: me >= 0 && me === g.turn && forcedPlay(g) !== null,
    tens: g.tens.map((t) => t.slice()),
    tricks: g.tricks.slice(),
    teamScore: g.teamScore.slice(),
    history: g.history,
    log: g.log.slice(-40),
    winnerTeam: g.winnerTeam,
  };
}

// ---------------------------------------------------------------- bot
// A bot knows its own hand, the cards that have been played, who failed to follow, and the trump once it is shown (or if it hid it).

function botAction(g, playerId) {
  const seat = g.players.findIndex((p) => p.id === playerId);
  const me = g.players[seat], hand = me.hand, rng = g.rng;
  if (g.phase === 'hideTrump') {
    const worth = (s) => { const cs = hand.filter((c) => c.suit === s); return cs.length * 3 + cs.filter((c) => c.ord > 10).length * 2 + (cs.some((c) => c.rank === '10') ? 1 : 0); };
    const suits = SUITS.filter((s) => hand.some((c) => c.suit === s)).sort((a, b) => worth(b) - worth(a));
    const suit = suits[slips(rng) ? Math.min(1, suits.length - 1) : 0];
    const cs = hand.filter((c) => c.suit === suit);
    return { type: 'hide', cardId: cs[cs.length - 1].id };
  }
  if (canReveal(g, seat)) {
    const winning = team(trickWinner(g.trick)) === team(seat);
    const ten = g.trick.some((t) => t.card.rank === '10');
    const mine = g.hidden.seat === seat;
    if ((ten && !winning) || (!winning && (mine || g.tricksPlayed >= 2)) || (hand.length <= 1 && mine)) return { type: 'reveal' };
  }
  const legal = legalCards(g, seat);
  if (legal.length === 1) return { type: 'play', cardId: legal[0].id };
  const ctx = botContext(g, seat);
  const scored = legal.map((c) => ({ c, s: cardScore(ctx, c) + rng() * 0.02 })).sort((a, b) => b.s - a.s);
  const at = slips(rng) ? 1 + Math.floor(rng() * Math.min(skillOf(rng).reach, scored.length - 1)) : 0;
  return { type: 'play', cardId: scored[at].c.id };
}

function botContext(g, seat) {
  const rng = g.rng, hand = g.players[seat].hand;
  const gone = new Set(g.seen.filter(() => !slips(rng, 'forget'))); // the cards it remembers
  for (const c of hand) gone.add(c.id);
  if (g.hidden && g.hidden.seat === seat) gone.add(g.hidden.card.id);
  const out = buildDeck(g.n).filter((c) => !gone.has(c.id));
  const trump = g.trumpRevealed ? g.trumpSuit : null;
  const blind = slips(rng, 'blind');
  return { g, seat, hand, out, trump, blind, own: g.hidden && g.hidden.seat === seat ? g.trumpSuit : null, voids: blind ? g.voids.map(() => []) : g.voids };
}

/** How good it is for the bot's team to play this card now, in tens (roughly). */
function cardScore(x, c) {
  const { g, seat, hand, out, trump, voids } = x;
  const n = g.n, others = g.players.map((_, i) => i).filter((i) => i !== seat), partners = others.filter((i) => team(i) === team(seat)), against = others.filter((i) => team(i) !== team(seat));
  const led = g.trick.length ? g.trick[0].card.suit : c.suit;
  const makes = !trump && g.options.trumpMode === 'cut' && g.trick.length > 0 && c.suit !== led;
  const t = makes ? c.suit : trump;
  const trick = g.trick.concat({ player: seat, card: c, trump: !!t && c.suit === t });
  const lead = trickWinner(trick);
  const top = trick.find((y) => y.player === lead);
  const tens = trick.filter((y) => y.card.rank === '10').length;
  // who still plays after me, and how likely one of them takes the trick from its present winner
  const later = [];
  for (let i = 1; i < n - g.trick.length; i++) later.push((seat + i) % n);
  const higher = out.filter((y) => y.suit === top.card.suit && y.ord > top.card.ord).length;
  const ledLeft = out.filter((y) => y.suit === led).length;
  const trumpsLeft = t ? out.filter((y) => y.suit === t).length : 0;
  const beats = (who) => {
    const isVoid = voids[who].includes(led) || !ledLeft;
    if (isVoid) return t && t !== led && !voids[who].includes(t) && trumpsLeft ? (top.trump ? Math.min(0.8, higher * 0.3) : Math.min(0.92, 0.35 + trumpsLeft * 0.09)) : !t ? (g.options.trumpMode === 'cut' ? 0.85 : 0.35) : 0.02;
    const follows = Math.min(1, ledLeft / 4.5); // short suits get cut
    const cut = t && t !== led && trumpsLeft && !voids[who].includes(t) ? (1 - follows) * 0.6 : !t ? (1 - follows) * 0.6 : 0;
    const over = top.trump && led !== t ? 0 : 1 - Math.pow(0.67, higher);
    return Math.min(0.95, cut + (1 - cut) * over);
  };
  const foes = later.filter((w) => !partners.includes(w)), mates = later.filter((w) => partners.includes(w));
  const help = mates.length ? Math.max(...mates.map(beats)) : 0;
  let mine;
  if (team(lead) === team(seat)) { mine = 1; for (const f of foes) mine *= 1 - beats(f); if (mates.length) mine += (1 - mine) * help * 0.45; } else mine = mates.length ? help * (foes.length ? 0.75 : 1) : 0;
  // tens still out: a trick that may yet draw one is worth a little more to win
  const tensOut = out.filter((y) => y.rank === '10').length;
  const draws = Math.min(1, later.length * 0.09 * tensOut);
  const worth = tens + draws * 0.7 + 0.16;
  let s = (2 * mine - 1) * worth;
  // what the card would be good for later
  const left = hand.filter((y) => y.suit === c.suit).length;
  const keep = c.ord >= 11 ? (c.ord - 10) * 0.07 : 0;
  s -= keep + c.ord * 0.004;
  if (t && c.suit === t) s -= makes ? 0 : 0.16 + (c.ord > 11 ? 0.08 : 0);
  if (x.own && c.suit === x.own) s -= 0.1;
  if (makes) s += (left - 3) * 0.09 + hand.filter((y) => y.suit === c.suit && y.ord > 11).length * 0.06; // the suit it will have to live with
  if (c.rank === '10' && lead !== seat && team(lead) !== team(seat)) s -= 0.4;
  if (!g.trick.length) {
    // leading: a short suit makes room to cut later, and it is good to lead what the partner is out of
    if (!(t && c.suit === t)) s += (4 - left) * 0.03;
    if (t && c.suit !== t && partners.some((w) => voids[w].includes(c.suit) && !voids[w].includes(t))) s += 0.25;
    if (t && c.suit !== t && against.some((w) => voids[w].includes(c.suit))) s -= 0.15;
  } else if (c.suit !== led && !(t && c.suit === t) && left === 1) s += 0.06; // throwing away the last card of a suit
  return s;
}

module.exports = { SUITS, RANKS, TARGETS, WORTH, COUNTS, handSize, buildDeck, createGame, applyAction, awaiting, forcedPlay, viewFor, botAction, trickWinner, legalCards, canReveal, handResult, finishHand, playCard, label };
