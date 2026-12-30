'use strict';
/** The three shelves of the home page (public/app.js BANDS; tests/achievements.test.js keeps them identical). The mastery badges count wins per shelf. */
const GAME_GROUPS = {
  cards: ['poker', 'colorclash', 'wildweather', 'wizard', 'twentynine', 'mindicoat', 'themind', 'gofish', 'penaltyrows', 'stagerummy', 'hiddenminers'],
  boards: ['ludo', 'chess', 'snakesladders', 'propertyrivals', 'carrom', 'pool', 'seabattle', 'resourceisles', 'dotsboxes'],
  quick: ['bowling', 'cuppong', 'darts', 'archery', 'smashbricks', 'fourinarow', 'bingo', 'sudoku', 'fallingblocks', 'memorymatch', 'tictactoe', 'placeanimal', 'secretclues'],
};
module.exports = { GAME_GROUPS };
