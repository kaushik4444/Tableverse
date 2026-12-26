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
  { id: 'horns', name: 'Flower crown', price: 240 },
  { id: 'star', name: 'Star topper', price: 300 },
  { id: 'crown', name: 'Gold crown', price: 400 },
  { id: 'ears', name: 'Bunny ears', price: 140 },
  { id: 'antenna', name: 'Robot antenna', price: 140 },
  { id: 'feather', name: 'Feather', price: 160 },
  { id: 'visor', name: 'Pilot visor', price: 160 },
  { id: 'horseshoe', name: 'Lucky horseshoe', price: 200 },
  { id: 'bolt', name: 'Lightning bolt', price: 200 },
];
const HAT_BY_ID = new Map(HATS.map((h) => [h.id, h]));

// Table themes (the free ones, Cream box and Green baize, are not sold) and card backs. Cosmetic and seen only on the owner's own screen.
// Item ids are prefixed by kind so every purchase ref in the ledger is unique across kinds ('walnut' the colour is 'colour-walnut').
const COLOURS = [
  { id: 'colour-walnut', name: 'Walnut wood', price: 150 },
  { id: 'colour-gabardine', name: 'Navy gabardine', price: 180 },
  { id: 'colour-oxblood', name: 'Oxblood red', price: 180 },
  { id: 'colour-slate', name: 'Slate grey', price: 200 },
  { id: 'colour-sage', name: 'Sage mist', price: 220 },
];
const BACKS = [
  { id: 'back-stripes', name: 'Red stripes', price: 100 },
  { id: 'back-diamonds', name: 'Diamonds', price: 120 },
  { id: 'back-sunburst', name: 'Sunburst', price: 160 },
  { id: 'back-night', name: 'Night sky', price: 200 },
];
/** What each kind of item is worn as, and the players column that holds it. */
const KINDS = { hat: { list: HATS, column: 'hat' }, colour: { list: COLOURS, column: 'colour' }, back: { list: BACKS, column: 'card_back' } };
const ITEM_BY_ID = new Map();
for (const [kind, k] of Object.entries(KINDS)) for (const it of k.list) ITEM_BY_ID.set(it.id, { ...it, kind });

const COINS_PER_GAME = 10; // for finishing a game with at least one other person
const COINS_PER_WIN = 10; // on top, for winning it
const FIRST_WIN_BONUS = 10; // extra for the first win of each UTC day; it counts toward the daily cap, so it never raises it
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

module.exports = { HATS, HAT_BY_ID, COLOURS, BACKS, KINDS, ITEM_BY_ID, COINS_PER_GAME, COINS_PER_WIN, FIRST_WIN_BONUS, DAILY_CAP, coinsForGame };
