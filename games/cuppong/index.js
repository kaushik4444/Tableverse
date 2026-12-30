'use strict';
/** Cup Pong: balls and lemonade cups. The rules live in engine.js, the physics in public/games/cuppong-physics.js. */
const engine = require('./engine');
const { scrubText, scrubDeep } = require('../scrub');
const { TIME_LIMIT_OPTION } = require('../common');
const pacing = require('../pacing');

module.exports = {
  id: 'cuppong',
  name: 'Cup Pong',
  icon: '🥤',
  accent: '#f6b100',
  tagline: 'Lob the ball into their lemonade cups before they empty yours.',
  seats: { min: 2, max: 4, default: 2 },
  stats: { kind: 'none', bestLabel: null, bestOf: null },
  rules: [
    'Two to four players, each with a triangle of lemonade cups at the end of the table. Four play two against two, partners taking turns, unless the host picks everyone for themselves.',
    'Pull back anywhere on the table and let go. The further back you pull, the further the ball flies; pull to the left and it goes to the right, like a catapult. The Arc slider throws it flatter or higher. The others can see you line it up.',
    'A turn is two balls; the very first turn is one. A cup that is hit is taken away. If both balls go in, you get them back and throw again.',
    'A ball that bounces on the table before it drops in counts double: the cup next to it goes too.',
    'Once a match, before your first ball, when two to four cups are left (up to six from the full triangle of ten), you may close up the cups you throw at so that they stand together again.',
    'When your last cup goes you get one last chance: throw until you miss. Clear the other rack too and both sides stand up three cups and play on, with no second last chance for those two. The last side with cups wins. After 260 throws, the side with the most cups wins.',
  ],

  options: [
    { key: 'cups', label: 'Cups', type: 'select', default: '6', choices: [
      { value: '6', label: '6 cups', desc: 'A quick game' },
      { value: '10', label: '10 cups', desc: 'The full triangle. About twice as long' },
    ] },
    { key: 'teams', label: 'With four players', type: 'select', default: 'on', choices: [
      { value: 'on', label: 'Two against two', desc: 'Partners share a rack and take turns to throw' },
      { value: 'off', label: 'Everyone for themselves', desc: 'Four racks. Choose whose cups to throw at' },
    ] },
    { key: 'last', label: 'One last chance', type: 'select', default: 'on', choices: [
      { value: 'on', label: 'On', desc: 'A side with no cups left throws until it misses' },
      { value: 'off', label: 'Off', desc: 'No cups left means out' },
    ] },
    TIME_LIMIT_OPTION,
  ],
  create(players, options, rng) {
    const o = options || {}, g = engine.createGame(players, { cups: Number(o.cups) === 10 ? 10 : 6, teams: o.teams !== 'off', last: o.last !== 'off', rng });
    return {
      view: (playerId) => engine.viewFor(g, playerId),
      // only the name fields and the log text hold player names
      scrub: (names, to) => {
        for (const p of [...g.players, ...players]) if (typeof p.name === 'string') p.name = scrubText(p.name, names, to);
        scrubDeep([g.log], names, to);
      },
      act: (playerId, action) => {
        try { return engine.applyAction(g, playerId, action); } catch (e) { return { ok: false, error: 'Invalid action' }; }
      },
      awaiting: () => (g.phase === 'playing' ? [g.players[engine.thrower(g)].id] : []),
      botAction: () => engine.botAction(g, rng),
      botDelayMs: () => 900 + rng() * 500,
      holdMs: () => pacing.remaining(g), // a bot's next throw waits until the last one has been played out
      setPacingScale: (scale) => pacing.setScale(g, scale),
      autoAction: () => null,
      isDone: (id) => { const p = g.players.find((x) => x.id === id); return Boolean(p && g.sides[p.side].out); }, // their side has no cups left
      isOver: () => g.phase === 'gameOver',
      results: () => engine.results(g),
    };
  },
};
