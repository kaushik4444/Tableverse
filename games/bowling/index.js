'use strict';
/**
 * Bowling: two to six players, ten frames each (or a shorter game). Scoring is in scoring.js, a roll in model.js, turn flow in
 * engine.js. Access is controlled from the admin console (Games tab), like every game.
 */
const engine = require('./engine');
const { scrubText, scrubDeep } = require('../scrub');
const { TIME_LIMIT_OPTION } = require('../common');
const pacing = require('../pacing');

module.exports = {
  id: 'bowling',
  name: 'Bowling',
  icon: '🎳',
  accent: '#0e7490',
  tagline: 'Flick the ball, curve it into the pocket and watch the pins fly.',
  seats: { min: 2, max: 6, default: 2 },
  stats: { kind: 'none', bestLabel: null, bestOf: null },
  rules: [
    'Two to six players. A game is ten frames, or five or three if the host picks a shorter one. In each frame you get two balls to knock down all ten pins; in the last frame a strike or a spare earns extra balls.',
    'Slide the ball sideways to choose where it starts, then flick it up the lane. The direction of the flick is your aim, a faster flick is a faster ball, and a curved flick makes the ball curve. If you would rather take your time, drag to aim, let go, and press Roll.',
    'A strike (all ten pins with the first ball) scores 10 plus your next two balls. A spare (all ten with two balls) scores 10 plus your next ball. Otherwise you score the pins you knock down.',
    'Aim beside the head pin, not straight at it: a ball that curves into the gap behind the head pin takes the most pins. A very hard or very soft ball is harder to control. A ball that leaves the lane is a gutter ball, unless the host puts the bumpers up.',
    'The highest total after the last frame wins. If players tie for the top score they share the win; a tie between everyone is a draw.',
  ],

  options: [
    { key: 'frames', label: 'Length', type: 'select', default: '10', choices: [
      { value: '10', label: '10 frames', desc: 'The full game' },
      { value: '5', label: '5 frames', desc: 'About half as long. The fifth frame has the extra balls' },
      { value: '3', label: '3 frames', desc: 'A quick one' },
    ] },
    { key: 'bumpers', label: 'Bumpers', type: 'select', default: 'off', choices: [
      { value: 'off', label: 'Off', desc: 'A ball off the lane is a gutter ball' },
      { value: 'on', label: 'On', desc: 'Rails keep every ball on the lane. Good for children and first games' },
    ] },
    TIME_LIMIT_OPTION,
  ],
  create(players, options, rng) {
    const g = engine.createGame(players, {
      seed: `${Math.floor(rng() * 4294967296)}-${Math.floor(rng() * 4294967296)}`,
      frames: Number((options && options.frames) || 10),
      bumpers: !!options && options.bumpers === 'on',
    });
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
      botDelayMs: () => 1400 + rng() * 500,
      // a bot's next ball waits until the last roll has been played out
      holdMs: () => pacing.remaining(g),
      setPacingScale: (scale) => pacing.setScale(g, scale),
      autoAction: () => null,
      isOver: () => g.phase === 'gameOver',
      results: () => engine.results(g),
    };
  },
};
