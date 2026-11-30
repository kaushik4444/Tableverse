'use strict';
// Game registry. To add a game: create games/<id>/index.js (see games/README.md) and list it here.
const registry = {
  wizard: require('./wizard'),
  twentynine: require('./twentynine'),
  poker: require('./poker'),
  themind: require('./themind'),
  ludo: require('./ludo'),
  gofish: require('./gofish'),
  snakesladders: require('./snakesladders'),
  propertyrivals: require('./propertyrivals'),
  penaltyrows: require('./penaltyrows'),
  stagerummy: require('./stagerummy'),
  hiddenminers: require('./hiddenminers'),
  chess: require('./chess'),
  carrom: require('./carrom'),
  colorclash: require('./colorclash'),
  bingo: require('./bingo'),
  sudoku: require('./sudoku'),
  dotsboxes: require('./dotsboxes'),
  seabattle: require('./seabattle'),
  fallingblocks: require('./fallingblocks'),
  memorymatch: require('./memorymatch'),
  resourceisles: require('./resourceisles'),
  bowling: require('./bowling'),
  // Tic-Tac-Toe and Four in a Row (four or five) share one engine
  ...Object.fromEntries(require('./linegames').map((game) => [game.id, game])),
};

const ruleTitles = require('./ruleTitles');

module.exports = {
  get: (id) => (typeof id === 'string' && Object.hasOwn(registry, id) ? registry[id] : null),
  list: () =>
    Object.values(registry).map(({ id, name, tagline, icon, accent, seats, options, rules }) => ({
      id,
      name,
      tagline,
      icon,
      accent,
      seats,
      options,
      rules,
      ruleTitles: ruleTitles[id] || [],
    })),
};
