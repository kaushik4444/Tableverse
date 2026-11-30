'use strict';
/**
 * Bowling: two to six players, ten frames each. Scoring is in scoring.js, the outcome model in model.js, turn flow in
 * engine.js. NOT registered in games/index.js yet: the client, artwork and the owner-only switch come with later PRs.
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
  tagline: 'Swipe to roll, curve the ball into the pocket and chase the strikes.',
  seats: { min: 2, max: 6, default: 2 },
  stats: { kind: 'none', bestLabel: null, bestOf: null },
  rules: [
    'Two to six players. A game is ten frames. In each frame you get two balls to knock down all ten pins; in the tenth frame a strike or a spare earns extra balls.',
    'Set your position on the lane, then swipe forward to roll. The direction of the swipe is the angle, its length is the power, and a curve in the swipe adds hook. Drag back to cancel. You can also use the sliders and the Roll button.',
    'A strike (all ten pins with the first ball) scores 10 plus your next two balls. A spare (all ten with two balls) scores 10 plus your next ball. Otherwise you score the pins you knock down.',
    'A gutter ball knocks nothing down. A very soft or very hard ball is harder to control, and a curve into the pocket between the head pin and the pin beside it carries best.',
    'The highest total after ten frames wins. If players tie for the top score they share the win; a tie between everyone is a draw.',
  ],

  options: [TIME_LIMIT_OPTION],
  create(players, options, rng) {
    const g = engine.createGame(players, { seed: `${Math.floor(rng() * 4294967296)}-${Math.floor(rng() * 4294967296)}` });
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
