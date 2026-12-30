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
  secretclues: require('./secretclues'),
  placeanimal: require('./placeanimal'),
  chess: require('./chess'),
  carrom: require('./carrom'),
  pool: require('./pool'),
  colorclash: require('./colorclash'),
  mindicoat: require('./mindicoat'),
  wildweather: require('./wildweather'),
  bingo: require('./bingo'),
  sudoku: require('./sudoku'),
  dotsboxes: require('./dotsboxes'),
  seabattle: require('./seabattle'),
  fallingblocks: require('./fallingblocks'),
  memorymatch: require('./memorymatch'),
  resourceisles: require('./resourceisles'),
  bowling: require('./bowling'),
  cuppong: require('./cuppong'),
  darts: require('./darts'),
  archery: require('./archery'),
  smashbricks: require('./smashbricks'),
  // Tic-Tac-Toe and Four in a Row (four or five) share one engine
  ...Object.fromEntries(require('./linegames').map((game) => [game.id, game])),
};

const ruleTitles = require('./ruleTitles');
const { BOT_OPTION, withSkill } = require('./botSkill');

// Every game whose bots decide something offers the bot skill, and its random source carries the host's choice.
const NO_CHOICES = new Set(['bingo', 'snakesladders']);
for (const [id, game] of Object.entries(registry)) {
  if (NO_CHOICES.has(id)) continue;
  registry[id] = { ...game, options: [...game.options, BOT_OPTION], create: (players, options, rng) => game.create(players, options, withSkill(rng, options && options.bots)) };
}

/** Whether a table of this game can have `n` seats. A game with a step (two equal teams) takes only every step-th number from its smallest table. */
const seatsOk = (def, n) => Number.isInteger(n) && n >= def.seats.min && n <= def.seats.max && (n - def.seats.min) % (def.seats.step || 1) === 0;
/** The table size for `n` people: the smallest one that seats them all, inside the game's limits (bots take the seats left over). */
function fitSeats(def, n) {
  const { min, max, step = 1 } = def.seats;
  return Math.min(max, min + Math.ceil(Math.max(0, n - min) / step) * step);
}

module.exports = {
  seatsOk,
  fitSeats,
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
