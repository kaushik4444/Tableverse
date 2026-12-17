'use strict';
/**
 * The hat shop catalogue and the coin rules. Cosmetic only: nothing here changes how a game is played or rated.
 * Prices are in coins. The art for each id lives in public/avatars.js (a test keeps the two lists identical).
 */
const HATS = [
  { id: 'beanie', name: 'Red beanie', price: 60 },
  { id: 'cap', name: 'Blue cap', price: 60 },
  { id: 'headband', name: 'Pink headband', price: 80 },
  { id: 'chef', name: 'Chef hat', price: 100 },
  { id: 'beret', name: 'Painter beret', price: 100 },
  { id: 'hardhat', name: 'Yellow hard hat', price: 120 },
  { id: 'leaf', name: 'Leaf cap', price: 120 },
  { id: 'top', name: 'Top hat', price: 180 },
  { id: 'wizard', name: 'Wizard hat', price: 220 },
  { id: 'horns', name: 'Little horns', price: 240 },
  { id: 'star', name: 'Star topper', price: 300 },
  { id: 'crown', name: 'Gold crown', price: 400 },
];
const HAT_BY_ID = new Map(HATS.map((h) => [h.id, h]));

const COINS_PER_GAME = 10; // for finishing a game with at least one other person
const COINS_PER_WIN = 10; // on top, for winning it
const DAILY_CAP = 100; // most coins a player can earn from games per UTC day, so farming with friends or extra accounts is bounded

/**
 * The coins a finished game is worth to one participant, before the daily cap. Only a completed game with at least two people at
 * the table counts (a game against bots alone earns nothing), and the player must have stayed to the end and not be a bot or a guest.
 * Draws earn the game amount only.
 */
function coinsForGame({ completed, tableHumans, participant }) {
  const p = participant || {};
  if (completed !== true) return 0;
  if (!Number.isInteger(tableHumans) || tableHumans < 2) return 0;
  if (p.isBot || p.isGuest || p.leftEarly || p.forfeit) return 0;
  return COINS_PER_GAME + (p.isWinner && !p.isDraw ? COINS_PER_WIN : 0);
}

module.exports = { HATS, HAT_BY_ID, COINS_PER_GAME, COINS_PER_WIN, DAILY_CAP, coinsForGame };
