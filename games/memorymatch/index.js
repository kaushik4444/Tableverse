'use strict';
/** Memory Match: 1 to 4 players turn over two cards a turn to find pairs. The most pairs wins; alone, the fewest turns is best. */
const engine = require('./engine');
const { scrubDeep } = require('../scrub');
const { TIME_LIMIT_OPTION } = require('../common');

const SIZE = { key: 'size', type: 'select', label: 'Cards', default: '4x4', choices: [
  { value: '4x4', label: '4 × 4 (16 cards)', desc: 'A quick game: eight pairs.' },
  { value: '4x6', label: '4 × 6 (24 cards)', desc: 'Twelve pairs to find.' },
  { value: '6x6', label: '6 × 6 (36 cards)', desc: 'Eighteen pairs: a long, careful game.' },
  { value: '8x8', label: '8 × 8 (64 cards)', desc: 'Thirty-two pairs: a marathon.' },
] };
const COLOURS = ['Blue', 'Red', 'Green', 'Gold'];

module.exports = {
  id: 'memorymatch', name: 'Memory Match', icon: '🃏', accent: '#e84393',
  tagline: 'Turn two cards over and find the pairs. Remember where they are, and keep going while you match.',
  rules: [
    'Every card is face down. On your turn, turn over two cards.',
    'Playing alone, there is nobody to beat: find every pair, and your score is the number of turns it took. Fewer turns is better, and there is no clock.',
    'If they match, you keep the pair and play again. If not, they turn back over and the turn passes.',
    'Every card turned over stays known to the table, so remember where the pairs are.',
    'When all pairs are found, the player with the most pairs wins. A tie for the most is a draw.',
  ],
  seats: { min: 1, max: 4, default: 1 },
  seatLabel: (i) => COLOURS[i],
  // alone, the fewest turns to find every pair (a solo game, seats === 1, is the only one that has a turn count)
  stats: { kind: 'none', bestLabel: 'Fewest turns alone', bestOf: (row) => (row.seats === 1 && row.isWinner && Number.isFinite(row.score) ? -row.score : null), formatBest: (v) => `${-v} turns` },
  options: [SIZE, TIME_LIMIT_OPTION],
  create(players, options, rng) {
    const g = engine.createGame(players, options, rng);
    return {
      view: (playerId) => ({ ...engine.viewFor(g, playerId), endedEarly: g.endedEarly === true }),
      // the phase is an internal value, never a name: keep it through the scrub
      // only names and log text: the card symbols (and what the bots have seen) are game content, not names
      scrub: (names, to) => scrubDeep([g.players, g.log], names, to),
      act: (playerId, action) => { try { return engine.applyAction(g, playerId, action); } catch (e) { return { ok: false, error: 'Invalid action' }; } },
      awaiting: () => engine.awaiting(g),
      botAction: (playerId) => engine.botAction(g, playerId, rng),
      botDelayMs: () => 900 + rng() * 500,
      autoAction: () => null,
      isOver: () => g.phase === 'gameOver',
      endEarly: () => { g.endedEarly = true; g.phase = 'gameOver'; }, // a solo player ended the game: it is over, like a finished one
      results: () => engine.results(g),
    };
  },
};
