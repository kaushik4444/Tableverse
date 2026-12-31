'use strict';
/** Archery: three arrows an end, a target that moves back, and the wind. The rules live in engine.js. */
const engine = require('./engine');
const { scrubText, scrubDeep } = require('../scrub');
const { TIME_LIMIT_OPTION } = require('../common');
const pacing = require('../pacing');

module.exports = {
  id: 'archery',
  name: 'Archery',
  icon: '🏹',
  accent: '#0f7a50',
  tagline: 'Draw the bow, read the wind and find the gold.',
  seats: { min: 2, max: 6, default: 2 },
  stats: { kind: 'none', bestLabel: null, bestOf: null },
  rules: [
    'Two to six archers shoot at the same target. An end is three arrows each. Then the target moves back, from 30 metres to 70, and the wind turns.',
    'Pull back anywhere on the field to draw the bow. Once the ring is full the bow stays drawn: slide to move the sight, then let go. If you let go before that, the arrow stays on the string. Hold too long and your arms begin to shake. With a keyboard, move the sight with the arrow keys, hold the space bar until the bow is full and let go. Let go early and the arrow falls short.',
    'The flag shows which way the wind blows and how strongly. It pushes your arrow that way, and further when the target is far. Aim against it. Everybody has the same wind in an end.',
    'The middle of the gold counts 10, and each ring outside it one less, down to 1 in the outer white. An arrow outside the rings counts nothing.',
    'After the last end the most points win. If two are level, the one with more tens wins, then the one with more arrows in the very middle. Still level, they share it.',
    'Last archer standing, for three or more: after each end the lowest score is out. If two are level, the one with the arrow furthest from the middle goes. The last one shooting wins.',
  ],
  options: [
    { key: 'mode', label: 'Match', type: 'select', default: 'points', choices: [
      { value: 'points', label: 'Most points', desc: 'Everybody shoots every end' },
      { value: 'last', label: 'Last archer standing', desc: 'The lowest score of each end is out. For three or more' },
    ] },
    { key: 'ends', label: 'Ends', type: 'select', default: '5', choices: [
      { value: '3', label: '3 ends', desc: 'Nine arrows each' }, { value: '5', label: '5 ends', desc: 'Fifteen arrows each' }, { value: '8', label: '8 ends', desc: 'Twenty-four arrows each' },
    ] },
    { key: 'distance', label: 'Distance', type: 'select', default: 'grow', choices: [
      { value: 'grow', label: 'Moves back', desc: '30 metres at first, 10 more after each end, up to 70' }, { value: 'near', label: '30 metres', desc: 'A big target, all match' }, { value: 'far', label: '70 metres', desc: 'The long shot, all match' },
    ] },
    { key: 'wind', label: 'Wind', type: 'select', default: 'light', choices: [
      { value: 'off', label: 'No wind', desc: 'As in a hall' }, { value: 'light', label: 'A breeze', desc: 'Up to 5' }, { value: 'strong', label: 'Strong', desc: 'Up to 9' },
    ] },
    TIME_LIMIT_OPTION,
  ],
  create(players, options, rng) {
    const o = options || {}, g = engine.createGame(players, { ends: o.ends, mode: o.mode, distance: o.distance, wind: o.wind, rng });
    return {
      view: (playerId) => engine.viewFor(g, playerId),
      scrub: (names, to) => { for (const p of [...g.players, ...players]) if (typeof p.name === 'string') p.name = scrubText(p.name, names, to); scrubDeep([g.log], names, to); },
      act: (playerId, action) => { try { return engine.applyAction(g, playerId, action); } catch (e) { return { ok: false, error: 'Invalid action' }; } },
      awaiting: () => (g.phase === 'playing' ? [g.players[g.turn].id] : []),
      botAction: () => engine.botAction(g),
      botDelayMs: () => 900 + rng() * 600,
      holdMs: () => pacing.remaining(g),
      setPacingScale: (scale) => pacing.setScale(g, scale),
      autoAction: () => null,
      isDone: (id) => { const p = g.players.find((x) => x.id === id); return Boolean(p && p.out); }, // out of a Last archer standing match
      isOver: () => g.phase === 'gameOver',
      results: () => engine.results(g),
    };
  },
};
