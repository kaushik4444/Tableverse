'use strict';
/**
 * Mystic Tricks (id wizard) plugin: adapts the pure engine to the server's game interface.
 * See games/README.md for the interface every game implements.
 */
const engine = require('./engine');
const { scrubDeep } = require('../scrub');
const { TIME_LIMIT_OPTION } = require('../common');

module.exports = {
  id: 'wizard',
  name: 'Mystic Tricks',
  icon: '🧙',
  accent: '#7b4bd0',
  tagline: 'Predict exactly how many tricks you will win. Trump, mystics and fools make it wild.',
  seats: { min: 3, max: 6, default: 4 },
  // how this game appears in a player's stats. 'solo': every player wins or loses on their own (ties share the win)
  stats: { kind: 'solo', bestLabel: 'Highest score', bestOf: (row) => row.score },
  options: [
    {
      key: 'variant',
      type: 'select',
      label: 'Variant',
      default: 'plusminus',
      choices: [
        { value: 'none', label: 'None', desc: 'Standard bidding, one player after another.' },
        { value: 'plusminus', label: 'Plus / Minus 1', desc: 'The total of all bids may not equal the number of tricks, so somebody always has to miss. The dealer bids last and may not make the total match.' },
        { value: 'hidden', label: 'Hidden prediction', desc: 'Everyone bids at the same time. Bids are revealed together just before the round starts.' },
        { value: 'secret', label: 'Secret prediction', desc: 'Everyone bids at the same time. Bids stay hidden until the end of the round.' },
      ],
    },
    {
      key: 'shuffleSeats',
      type: 'boolean',
      label: 'Shuffle seats',
      desc: 'Shuffle the seating when the game starts. Off: players sit in the order they joined.',
      default: true,
    },
    {
      key: 'foresight',
      type: 'boolean',
      label: 'Foresight',
      desc: 'In round 1, when each player has only one card, you cannot see your own card. You see everyone else’s instead, and bid from that.',
      default: true,
    },
    {
      key: 'length',
      type: 'select',
      label: 'Game length',
      default: 'full',
      choices: [
        { value: 'full', label: 'Full game', desc: 'The whole deck is dealt out by the last round: 20 rounds with 3 players, 15 with 4, 12 with 5, 10 with 6.' },
        { value: 'short', label: 'Short (5 rounds)', desc: 'Only the first 5 rounds. Good for a quick game.' },
      ],
    },
    TIME_LIMIT_OPTION,
  ],
  rules: [
    'The deck has 60 cards: four suits (1–13), four Mystics and four Fools. Round 1 deals one card each, round 2 two cards, and so on.',
    'The next card in the deck sets the trump suit. If it is a Mystic the dealer picks the trump suit; if it is a Fool (or no card is left) there is no trump.',
    'Each player predicts how many tricks they will win. Then you play tricks: follow the lead suit if you can. Mystics and Fools can always be played.',
    'A trick is won by the first Mystic, otherwise the highest trump, otherwise the highest card of the lead suit. Fools lose to everything (a trick of only Fools goes to the first one); a Mystic led means there is no suit to follow, and a Fool led lets the next number card set the suit.',
    'Score: predict exactly right and you get 20 points plus 10 per trick. Miss, and you lose 10 points for each trick you are off.',
  ],

  create(players, options, rng) {
    const g = engine.createGame(players, options, rng);
    return {
      view: (playerId) => engine.viewFor(g, playerId),
      // an account was deleted: its name is rewritten everywhere in the state, including the log
      scrub: (names, to) => scrubDeep([g, players], names, to),
      act: (playerId, action) => engine.applyAction(g, playerId, action),
      awaiting: () => engine.awaitingList(g),
      botAction: (playerId) => engine.botAction(g, playerId),
      // Action the server applies on its own after a pause when nobody has to act (between rounds).
      forcedPlay: () => engine.forcedPlay(g),
      stamp: () => g.lastTrick, // changes whenever a trick is completed
      autoAction: () => (g.phase === 'roundEnd' ? { type: 'continue' } : null),
      isOver: () => g.phase === 'gameOver',
      // final result per seat, in seat order: used for match history and stats
      results: () => {
        const best = Math.max(...g.players.map((p) => p.score));
        return g.players.map((p) => ({ score: p.score, winner: p.score === best }));
      },
    };
  },
};
