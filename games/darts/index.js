'use strict';
/** Darts: 301, 501, round the clock and high score. The rules live in engine.js, the board in public/games/darts-board.js. */
const engine = require('./engine');
const { scrubText, scrubDeep } = require('../scrub');
const { TIME_LIMIT_OPTION } = require('../common');
const pacing = require('../pacing');

module.exports = {
  id: 'darts',
  name: 'Darts',
  icon: '🎯',
  accent: '#d8351a',
  tagline: 'Three darts a turn. Steady your hand, flick, and count down to nothing.',
  seats: { min: 2, max: 6, default: 2 },
  stats: { kind: 'none', bestLabel: null, bestOf: null },
  rules: [
    'Two to six players take turns with three darts each. Everybody throws at the same board.',
    'The dart is in your hand. Hold it and slide to move the ring, which shows where the dart will go: it sways, settles, and begins to shake if you wait too long. Then flick up and let go to throw. You can also start on the board itself, and the ring comes to your finger. If you let go without a flick, the dart stays in your hand. With a keyboard, move the ring with the arrow keys, hold the space bar and let go.',
    'A field counts its number. The narrow outer ring doubles it, the ring half way in trebles it. The middle is worth 25, and the bull inside it 50.',
    '301 and 501 count down: what you hit comes off your score, and the first at exactly 0 wins. If you go below 0 the turn is a bust and none of it counts. The table shows a way to finish when there is one.',
    'With Double to finish, the last dart must be a double or the bull. Being left with 1 is a bust as well.',
    'Round the clock: hit 1, then 2, and so on to 20, then the middle. A double takes you two numbers on and a treble three.',
    'High score: eight turns each, and the most points win. If the best are level, they throw one more turn each.',
    'With more than one leg, the first to win that many wins the match, and another player begins each leg. A leg nobody has finished after forty turns each goes to the player who is closest.',
  ],
  options: [
    { key: 'game', label: 'Game', type: 'select', default: '301', choices: [
      { value: '301', label: '301', desc: 'Count down from 301 to exactly 0' },
      { value: '501', label: '501', desc: 'The long one, as on television' },
      { value: 'clock', label: 'Round the clock', desc: 'Hit 1 to 20 in order, then the middle' },
      { value: 'high', label: 'High score', desc: 'Eight turns each, the most points win' },
    ] },
    { key: 'out', label: 'Finish in 301 and 501', type: 'select', default: 'any', choices: [
      { value: 'any', label: 'Any field', desc: 'The last dart may be anything that brings you to 0' },
      { value: 'double', label: 'Double to finish', desc: 'The last dart must be a double or the bull' },
    ] },
    { key: 'legs', label: 'First to', type: 'select', default: '1', choices: [
      { value: '1', label: '1 leg', desc: 'One game decides it' }, { value: '2', label: '2 legs', desc: 'Best of three between two' }, { value: '3', label: '3 legs', desc: 'Best of five between two' },
    ] },
    TIME_LIMIT_OPTION,
  ],
  create(players, options, rng) {
    const o = options || {}, g = engine.createGame(players, { game: o.game, out: o.out, legs: o.legs, rng });
    return {
      view: (playerId) => engine.viewFor(g, playerId),
      scrub: (names, to) => { for (const p of [...g.players, ...players]) if (typeof p.name === 'string') p.name = scrubText(p.name, names, to); scrubDeep([g.log], names, to); },
      act: (playerId, action) => { try { return engine.applyAction(g, playerId, action); } catch (e) { return { ok: false, error: 'Invalid action' }; } },
      awaiting: () => (g.phase === 'playing' ? [g.players[g.turn].id] : []),
      botAction: () => engine.botAction(g),
      botDelayMs: () => 700 + rng() * 500,
      holdMs: () => pacing.remaining(g), // the next dart waits until the last one has been seen
      setPacingScale: (scale) => pacing.setScale(g, scale),
      autoAction: () => null,
      isDone: (id) => { const p = g.players.find((x) => x.id === id); return Boolean(p && p.out); },
      isOver: () => g.phase === 'gameOver',
      results: () => engine.results(g),
    };
  },
};
