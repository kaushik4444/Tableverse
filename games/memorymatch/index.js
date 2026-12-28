'use strict';
/** Memory Match: 1 to 4 players turn over two cards a turn to find pairs. The most pairs wins; alone, the fewest turns is best. */
const engine = require('./engine');
const { scrubDeep } = require('../scrub');
const { TIME_LIMIT_OPTION } = require('../common');

const SIZE = { key: 'size', type: 'select', label: 'Cards', default: '6x6', choices: [
  { value: '4x4', label: '4 × 4 (16 cards)', desc: 'A quick game: eight pairs.' },
  { value: '4x6', label: '4 × 6 (24 cards)', desc: 'Twelve pairs to find.' },
  { value: '6x6', label: '6 × 6 (36 cards)', desc: 'Eighteen pairs: a long, careful game.' },
  { value: '8x8', label: '8 × 8 (64 cards)', desc: 'Thirty-two pairs: a marathon.' },
  { value: '8x10', label: '8 × 10 (80 cards)', desc: 'Forty pairs, the biggest board. Best on a laptop or tablet.' },
] };
const MODE = { key: 'mode', type: 'select', label: 'Game', default: 'pairs', choices: [
  { value: 'pairs', label: 'Pairs', desc: 'Two cards alike make a pair.' },
  { value: 'triples', label: 'Three of a kind', desc: 'Every picture is there three times. Turn over up to three cards; the turn ends at the first one that does not match. Some boards have a few more or fewer cards.' },
  { value: 'swap', label: 'Swapping cards', desc: 'Pairs, but after every third miss two face-down cards change places. Everybody sees which two.' },
] };
const SET = { key: 'set', type: 'select', label: 'Pictures', default: 'garden', choices: [
  { value: 'garden', label: 'Fruit and animals', desc: 'Cherries, frogs, foxes and friends.' },
  { value: 'toys', label: 'Toy box', desc: 'Hats, dice, ships and other toys.' },
  { value: 'nature', label: 'Sea and weather', desc: 'Fish, crabs, clouds and rainbows.' },
  { value: 'pawns', label: 'Look-alikes', desc: 'Pawns that differ only by their colour or their shape. Harder to remember.' },
] };
const COLOURS = ['Blue', 'Red', 'Green', 'Gold'];

// the best score is for pairs only: three of a kind has fewer sets to find, and swapping cards takes longer
const plainPairs = (options) => !options || !options.mode || options.mode === 'pairs';

module.exports = {
  id: 'memorymatch', name: 'Memory Match', icon: '🃏', accent: '#e84393',
  tagline: 'Turn two cards over and find the pairs. Remember where they are, and keep going while you match.',
  rules: [
    'Every card is face down. On your turn, turn over two cards.',
    'Playing alone, there is nobody to beat: find every pair, and your score is the number of turns it took. Fewer turns is better, and there is no clock.',
    'If they match, you keep the pair and play again. If not, they turn back over and the turn passes.',
    'Every card turned over stays known to the table, so remember where the pairs are.',
    'When all pairs are found, the player with the most pairs wins. A tie for the most is a draw.',
    'Three of a kind (an option): every picture is there three times. Keep turning cards over while they match; the third one alike wins you the set.',
    'Swapping cards (an option): after every third miss two face-down cards change places. Watch which two, because everything else stays where it was.',
  ],
  seats: { min: 1, max: 4, default: 1 },
  seatLabel: (i) => COLOURS[i],
  // alone, the fewest turns to find every pair (a solo game, seats === 1, is the only one that has a turn count)
  stats: { kind: 'none', bestLabel: 'Fewest turns alone', bestOf: (row) => (row.seats === 1 && row.isWinner && Number.isFinite(row.score) && plainPairs(row.options) ? -row.score : null), formatBest: (v) => `${-v} turns` },
  options: [SIZE, MODE, SET, TIME_LIMIT_OPTION],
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
      // a missed set stays in sight for a moment, and a swap is played out, before a bot goes on
      botDelayMs: () => 900 + rng() * 500 + (g.event && g.event.type === 'miss' ? (g.event.swap ? 1900 : 700) : 0),
      autoAction: () => null,
      isOver: () => g.phase === 'gameOver',
      endEarly: () => { g.endedEarly = true; g.phase = 'gameOver'; }, // a solo player ended the game: it is over, like a finished one
      results: () => engine.results(g),
    };
  },
};
