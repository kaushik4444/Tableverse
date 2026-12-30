'use strict';
/** Mindicoat plugin: adapts the pure engine to the server's game interface. */
const engine = require('./engine');
const { scrubDeep } = require('../scrub');
const { TIME_LIMIT_OPTION } = require('../common');

module.exports = {
  id: 'mindicoat',
  name: 'Mindicoat',
  icon: '🔟',
  accent: '#0f8a5a',
  tagline: 'The Indian classic of catching tens. Two teams, four tens, and every trick decides who gets them. For 4, 6 or 8 players.',
  seats: { min: 4, max: 8, step: 2, default: 4 }, // two equal teams, so only even tables
  stats: { kind: 'team', bestLabel: null, bestOf: null }, // a win means your team won, as in 29
  seatLabel: (i) => (i % 2 === 0 ? 'Team A' : 'Team B'),
  options: [
    {
      key: 'shuffleSeats',
      type: 'boolean',
      label: 'Shuffle seats',
      desc: 'Shuffle the seating when the game starts, which also changes the teams. Off: players sit in the order they joined, and the two teams sit in turn.',
      default: true,
    },
    {
      key: 'trumpMode',
      type: 'select',
      label: 'Finding the trump',
      default: 'cut',
      choices: [
        { value: 'cut', label: 'First cut makes trump', desc: 'The first player who cannot follow suit plays any card, and its suit is trump for the rest of the hand.' },
        { value: 'hidden', label: 'Hidden trump card', desc: 'The player on the dealer’s right lays a card aside, face down. Its suit is trump once somebody who cannot follow asks to see it.' },
      ],
    },
    {
      key: 'target',
      type: 'select',
      label: 'Play until',
      default: '5',
      choices: [
        { value: '3', label: '3 points', desc: 'A short match.' },
        { value: '5', label: '5 points', desc: 'The usual match.' },
        { value: '10', label: '10 points', desc: 'A long evening.' },
      ],
    },
    TIME_LIMIT_OPTION,
  ],
  rules: [
    'Four, six or eight players in two teams, seated in turn: the players on both sides of you are opponents, and with four players your partner sits opposite. With four players all 52 cards are dealt, 13 each. With six or eight players the twos are left out: 8 cards each with six players, 6 each with eight. The ace is high, then king, queen, jack, 10 and so on down.',
    'The four tens are what you are after. A team catches a ten by winning the trick it was played in, whoever played it.',
    'The player after the dealer leads any card. Going round the table, everybody follows the suit that was led if they can. The highest card of that suit wins the trick, unless a trump was played: then the highest trump wins. The winner leads the next trick.',
    'A hand starts without a trump. With First cut makes trump, the first player who cannot follow plays any card, and the suit of that card is trump from then on. With Hidden trump card, the player on the dealer’s right first lays one card aside, face down. When you cannot follow, you may ask to see it: its suit becomes trump, the card goes back to its owner, and you must play a trump if you hold one. Cards of that suit played before it was shown do not count as trump.',
    'When all the cards are played, the team with more tens wins the hand. If each team has two tens, the team with more tricks wins it. With six or eight players the tricks can be level too: then the team that won the last trick wins the hand.',
    'A won hand is worth 1 point. Catching all four tens is a mindicoat, worth 2 points. Winning every trick is a whitewash, worth 3 points. The first team to reach the target wins the match.',
  ],

  create(players, options, rng) {
    const g = engine.createGame(players, options, rng);
    return {
      view: (playerId) => engine.viewFor(g, playerId),
      scrub: (names, to) => scrubDeep([g.players, g.log, players], names, to),
      act: (playerId, action) => engine.applyAction(g, playerId, action),
      awaiting: () => engine.awaiting(g),
      botAction: (playerId) => engine.botAction(g, playerId),
      forcedPlay: () => engine.forcedPlay(g),
      stamp: () => g.lastTrick,
      autoAction: () => (g.phase === 'handEnd' ? { type: 'continue' } : null),
      isOver: () => g.phase === 'gameOver',
      results: () => players.map((_, i) => ({ score: g.teamScore[i % 2], winner: g.winnerTeam === i % 2 })),
    };
  },
};
