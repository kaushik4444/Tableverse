'use strict';
/** Sea Battle: adapts the two-player rules to the server's game interface. Turns are timed by the table's time limit. */
const engine = require('./engine');
const { scrubText, scrubDeep } = require('../scrub');
const pacing = require('../pacing');
const { TIME_LIMIT_OPTION } = require('../common');

module.exports = {
  id: 'seabattle',
  name: 'Sea Battle',
  icon: '🚢',
  accent: '#0284c7',
  tagline: 'Hide five ships in your sea and fire at the other player’s. The first to sink the whole fleet wins.',
  seats: { min: 2, max: 2, default: 2 },
  seatLabel: (i) => (i === 0 ? 'Blue' : 'Red'),
  stats: { kind: 'none', bestLabel: null, bestOf: null },
  options: [
    { key: 'fire', type: 'select', label: 'Shots', default: 'classic', choices: [
      { value: 'classic', label: 'One at a time', desc: 'One shot a turn. A hit fires again, a miss passes the turn.' },
      { value: 'salvo', label: 'Salvo', desc: 'One shot for each ship you still have, all fired at once. Then the turn passes.' },
    ] },
    { key: 'scout', type: 'boolean', label: 'Scout plane', desc: 'Once a game, before one of your shots, a plane tells you how many squares of a 3 × 3 area hold a ship.', default: false },
    TIME_LIMIT_OPTION,
    { key: 'pace', type: 'select', label: 'Bot speed', default: 'slow', choices: [
      { value: 'slow', label: 'Slow', desc: 'Bots fire about every four seconds.' },
      { value: 'normal', label: 'Normal', desc: 'Bots fire about every three seconds.' },
      { value: 'quick', label: 'Quick', desc: 'Bots fire about every two seconds.' },
    ] },
  ],
  rules: [
    'Two players. Each has a 10 × 10 sea with five ships: a carrier 6 long and 2 deep (a 2 × 6 block), and a battleship 4, a cruiser 3, a submarine 3 and a destroyer 2, each one row deep. The fleet starts placed at random: drag a ship to move it, or tap it and then a square. Rotate (or a double tap) turns the selected ship, Random places them again. Marks show whether it fits where you hold it. Ships never touch. Press Ready when you are set.',
    'Take turns firing at one square of the other sea. A hit or a miss is shown to both players.',
    'A ship is sunk when every one of its squares is hit. It is then shown whole but wrecked, broken in two and burning, on the other sea. Your own fleet stays in view beside or under the attack sea, so there is nothing to switch.',
    'A hit keeps your turn: fire again until a shot misses. A miss passes the turn.',
    'With Salvo on, a turn is one shot for each ship you still have afloat. Choose all the squares, then fire them together. The turn then passes, hit or miss, so every ship you lose costs you a shot.',
    'With Scout plane on, each player may fly it once, on their own turn, before any of their shots. Choose the middle of a 3 × 3 area and you learn how many of its squares hold a ship, hit or not. The other player sees where you flew, but not the number.',
    'The first player to sink the whole enemy fleet wins. Apart from sunk ships, nobody sees the other fleet.',
  ],

  create(players, options, rng) {
    const g = engine.createGame(players, options, rng);
    return {
      view: (playerId) => engine.viewFor(g, playerId),
      // an account was deleted: its name is rewritten everywhere in the state. Phase is kept, so a name cannot change it.
      // an account was deleted: only the name fields and log text change. Shot states are game content, not names.
      scrub: (names, to) => {
        for (const p of [...g.players, ...players]) if (typeof p.name === 'string') p.name = scrubText(p.name, names, to);
        scrubDeep([g.log], names, to);
      },
      act: (playerId, action) => {
        try { return engine.applyAction(g, playerId, action); } catch (e) { return { ok: false, error: 'Invalid action' }; }
      },
      awaiting: () => engine.awaiting(g),
      botAction: (playerId) => engine.botAction(g, playerId),
      botDelayMs: (playerId) => engine.botDelayMs(g, playerId),
      holdMs: () => pacing.remaining(g),
      setPacingScale: (scale) => pacing.setScale(g, scale),
      autoAction: () => null,
      isOver: () => g.phase === 'gameOver',
      results: () => engine.results(g),
    };
  },
};
