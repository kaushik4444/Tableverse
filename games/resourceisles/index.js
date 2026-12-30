'use strict';
const engine = require('./engine');
const { scrubDeep } = require('../scrub');
const { TIME_LIMIT_OPTION } = require('../common');

const POINTS = { key: 'points', type: 'select', label: 'Points to win', default: 'board', choices: [
  { value: 'board', label: 'Set by the board', desc: '10 points on the island for up to four players, 12 on the bigger archipelago for five or six.' },
  { value: '8', label: '8 points', desc: 'A short island: eight points win.' },
  { value: '10', label: '10 points', desc: 'The standard game.' },
  { value: '12', label: '12 points', desc: 'A longer game.' },
  { value: '14', label: '14 points', desc: 'The longest game: fourteen points win.' },
] };
const HAND_LIMIT = { key: 'handLimit', type: 'select', label: 'Card limit', default: '7', choices: [5, 6, 7, 8, 9].map((n) => ({
  value: String(n), label: `${n} cards`, desc: n === 7 ? 'The standard limit: holding more than seven cards means discarding half on a 7.' : `Holding more than ${n} cards means discarding half on a 7.`,
})) };

const TRADE_ACTIONS = new Set(['propose', 'counter', 'acceptOffer', 'declineOffer', 'cancelOffer', 'trade']);

module.exports = {
  id: 'resourceisles',
  name: 'Resource Isles',
  icon: '🌾',
  accent: '#e9b949',
  tagline: 'Settle an archipelago, gather what the dice bring, build roads and cities, and be first to the points.',
  rules: [
    'Three to six players, each with a colour. Three or four play the island; five or six play the larger archipelago. Settle in turn: two settlements and two roads each. The second settlement brings a card from each land it touches.',
    'On your turn roll two dice. Every land showing the number gives a card to each settlement and city on it (a city gives two), except a land the robber sits on. A roll of 7 moves the robber.',
    'A 7: anyone holding more than the card limit (seven by default) discards half, rounded down. Then move the robber to another land. If more than one player has a building there, pick the one to take a card from.',
    'You have 5 settlements, 4 cities and 15 roads to place (7, 5 and 20 on the archipelago). Build with cards: a road costs wood and brick, a settlement wood, brick, sheep and wheat, a city two wheat and three stone. A road must join your own roads or settlements. After setup, a settlement must touch one of your roads, and no settlement may sit on a corner next to another.',
    'Development cards cost sheep, wheat and stone. The 25 cards: 14 knights (move the robber and take a card), 2 road building (place two roads free), 2 year of plenty (take any two cards from the bank), 2 monopoly (take every card of one kind from the others), and 5 victory points (hidden until the game ends). Play one per turn, and not a card bought that turn. A knight can be played before you roll; the other cards are played after the roll.',
    'Three knights played give the largest army: two points, held until someone else plays more.',
    'Trade with the bank: four cards for one, or three for one (or two for one of a kind) with a harbour your settlement touches. On your turn you can offer cards to all the players or to one player. Each player can accept, decline, or counter with their own terms, and the proposer then accepts or withdraws. Every offer, answer and trade is written in the log.',
    'The bank holds 19 cards of each kind (30 of each on the archipelago, for five or six players). When it cannot cover everyone owed a kind on a roll, nobody gets that kind, unless only one player is owed it: then they get what is left.',
    'Points: each settlement is one, each city two, the longest road of five or more is two, the largest army is two, and each victory card is one. Be first to the points target on your turn. If nobody can place another piece or buy a card, the most points wins.',
  ],
  seats: { min: 3, max: 6, default: 4 },
  seatLabel: (i) => ['Blue', 'Red', 'Orange', 'Black', 'Purple', 'Green'][i], // six seats, matching the six piece colours
  stats: { kind: 'none', bestLabel: null, bestOf: null },
  options: [POINTS, HAND_LIMIT, TIME_LIMIT_OPTION],
  create(players, options, rng) {
    const g = engine.createGame(players, options, rng);
    return {
      view: (playerId) => engine.viewFor(g, playerId),
      // only the seat names are text the scrub may rewrite: the board, phase and log hold numbers and fixed words
      scrub: (names, to) => scrubDeep([g.players], names, to),
      act: (playerId, action) => {
        try { return engine.applyAction(g, playerId, action, rng); } catch (e) { return { ok: false, error: 'Invalid action' }; }
      },
      awaiting: () => engine.awaiting(g),
      botAction: (playerId) => engine.botAction(g, playerId, rng),
      // a person whose time ran out is not played for in full (only the forced moves are made; see engine.timeoutAction)
      timeoutAction: (playerId) => engine.timeoutAction(g, playerId, rng),
      // trading keeps the table moving, so each trade move gives the turn 20 more seconds (the server caps the total)
      turnTimeFactor: () => (g.phase === 'main' || g.phase === 'discard' ? 1.5 : 1), // trading and building take longer than a roll
      extendMs: (action) => (TRADE_ACTIONS.has(action.type) ? 20000 : 0),
      forcedPlay: () => engine.forcedPlay(g),
      // paced like a person at the table: a moment of thought for each step, longer for the dice and the robber so they can be followed
      botDelayMs: () => ({ setup: 1300, roll: 1600, discard: 1100, robber: 1700 }[g.phase] || 1300) + rng() * 700,
      autoAction: () => null,
      isOver: () => g.phase === 'gameOver',
      results: () => engine.results(g),
    };
  },
};
