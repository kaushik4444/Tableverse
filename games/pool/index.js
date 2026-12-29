'use strict';
/** Pool: eight-ball for two. The rules live in engine.js, the physics in public/games/pool-physics.js. */
const engine = require('./engine');
const { scrubText, scrubDeep } = require('../scrub');
const { TIME_LIMIT_OPTION } = require('../common');
const pacing = require('../pacing');

module.exports = {
  id: 'pool',
  name: 'Pool',
  icon: '🎱',
  accent: '#0f8a5a',
  tagline: 'Line it up, pull the cue back and clear your seven. Then sink the 8, but not before.',
  seats: { min: 2, max: 2, default: 2 },
  stats: { kind: 'none', bestLabel: null, bestOf: null },
  rules: [
    'Two players, one white ball and fifteen others. The plain balls are 1 to 7, the striped ones are 9 to 15, and the 8 is black. Clear your seven, then sink the 8.',
    'Tap the table to aim there, or slide to turn the line a little at a time. Then pull the cue beside the table back and let go: the further back, the harder the shot. You can also pull straight back from the white ball. The line shows what the white meets first and which way that ball leaves.',
    'Touch the white ball in the corner of the screen to choose where the cue hits it. High makes it run on, low brings it back, and left or right turns it as it leaves a cushion.',
    'After the break the table is open. The first ball you pocket with a fair shot decides your group: plain or striped. Pocket one of yours and you shoot again.',
    'It is a foul if the white falls, meets no ball, meets a ball that is not yours first, or if no ball reaches a cushion or a pocket after that. The other player then sets the white down anywhere.',
    'With your seven down, call a pocket and sink the 8 in it to win the rack. The 8 too early, in another pocket or on a foul loses the rack. If it falls on the break it goes back on its spot. First to the chosen number of racks wins.',
  ],

  options: [
    { key: 'race', label: 'Match', type: 'select', default: '1', choices: [
      { value: '1', label: 'One rack', desc: 'Whoever sinks the 8 wins' },
      { value: '2', label: 'First to 2', desc: 'Two or three racks. The breaks alternate' },
      { value: '3', label: 'First to 3', desc: 'Three to five racks. The breaks alternate' },
    ] },
    { key: 'call', label: 'Call the 8', type: 'select', default: 'on', choices: [
      { value: 'on', label: 'On', desc: 'Name the pocket for the 8 before you shoot' },
      { value: 'off', label: 'Off', desc: 'The 8 may fall in any pocket' },
    ] },
    TIME_LIMIT_OPTION,
  ],
  create(players, options, rng) {
    const g = engine.createGame(players, { race: Number((options && options.race) || 1), call: !options || options.call !== 'off', rng });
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
      awaiting: () => (g.phase === 'playing' ? [g.players[g.turn].id] : []),
      botAction: () => engine.botAction(g, g.turn, rng),
      botDelayMs: () => 1200 + rng() * 600,
      holdMs: () => pacing.remaining(g), // a bot's next shot waits until the last one has been played out
      setPacingScale: (scale) => pacing.setScale(g, scale),
      autoAction: () => null,
      isOver: () => g.phase === 'gameOver',
      results: () => engine.results(g),
    };
  },
};
