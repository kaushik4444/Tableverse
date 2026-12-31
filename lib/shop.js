'use strict';
/**
 * The shop catalogue (hats, outfits, moves, table themes, tabletops, card backs, dice, pawns, celebrations, sets) and the coin rules. Cosmetic only: nothing here changes how a game is played or rated.
 * Prices are in coins. The art for each id lives in public/avatars.js (a test keeps the two lists identical).
 */
const { THEMES, seasonOf } = require('./seasons');
const { pick } = require('./walk');

// What a month sells (lib/seasons.js): its card back and its celebration, only in that month of the year. `month` marks them.
const seasonal = (kind, name) => THEMES.map((t) => ({ id: `${kind}-${t.id}`, name: `${t.name} ${name}`, price: 120, month: t.month }));
// `from` (YYYY-MM-DD, UTC): the day an item goes on sale. Until then the Shop does not list it; for NEW_DAYS after it, it is marked as new.
// So new things keep arriving with nobody doing anything: the last date below is in December 2027. To plan more, add items with later dates.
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
  { id: 'party', name: 'Party hat', price: 80 },
  { id: 'bowler', name: 'Bowler hat', price: 120 },
  { id: 'headphones', name: 'Headphones', price: 150 },
  { id: 'mushroom', name: 'Mushroom cap', price: 160 },
  { id: 'propeller', name: 'Propeller cap', price: 180 },
  { id: 'pirate', name: 'Pirate hat', price: 220 },
  { id: 'viking', name: 'Viking helmet', price: 240 },
  { id: 'halo', name: 'Halo', price: 300 },
  { id: 'catears', name: 'Cat ears', price: 140, from: '2026-12-28' },
  { id: 'cowboy', name: 'Cowboy hat', price: 200, from: '2026-12-28' },
  { id: 'cake', name: 'Birthday cake', price: 180, from: '2027-02-01' },
  { id: 'sunhat', name: 'Sun hat', price: 180, from: '2027-05-15' },
  { id: 'graduate', name: 'Graduation cap', price: 200, from: '2027-09-01' },
  { id: 'antlers', name: 'Antlers', price: 220, from: '2027-12-01' },
  { id: 'jester', name: 'Jester hat', price: 220, from: '2026-12-30' },
  { id: 'luckydie', name: 'Lucky die', price: 200, from: '2026-12-30' },
  { id: 'unicorn', name: 'Unicorn horn', price: 240, from: '2026-12-30' },
  { id: 'tiara', name: 'Tiara', price: 260, from: '2027-01-15' },
];
const HAT_BY_ID = new Map(HATS.map((h) => [h.id, h]));

// Table themes (the free ones, Baize, Sky and Butter, are not sold) and card backs. Cosmetic and seen only on the owner's own screen.
// Item ids are prefixed by kind so every purchase ref in the ledger is unique across kinds ('walnut' the colour is 'colour-walnut').
const COLOURS = [
  { id: 'colour-walnut', name: 'Walnut wood', price: 150 },
  { id: 'colour-gabardine', name: 'Navy gabardine', price: 180 },
  { id: 'colour-oxblood', name: 'Oxblood red', price: 180 },
  { id: 'colour-slate', name: 'Slate grey', price: 200 },
  { id: 'colour-sage', name: 'Sage mist', price: 220 },
  { id: 'colour-plum', name: 'Plum', price: 200, from: '2026-12-28' },
  { id: 'colour-lagoon', name: 'Lagoon', price: 200, from: '2027-03-15' },
  { id: 'colour-rose', name: 'Rose', price: 220, from: '2027-07-01' },
];
const BACKS = [
  { id: 'back-stripes', name: 'Red stripes', price: 100 },
  { id: 'back-diamonds', name: 'Diamonds', price: 120 },
  { id: 'back-sunburst', name: 'Sunburst', price: 160 },
  { id: 'back-night', name: 'Night sky', price: 200 },
  { id: 'back-checks', name: 'Picnic checks', price: 100 },
  { id: 'back-dots', name: 'Pink dots', price: 100 },
  { id: 'back-target', name: 'Bullseye', price: 120 },
  { id: 'back-bricks', name: 'Bricks', price: 140 },
  { id: 'back-stairs', name: 'Zigzag', price: 160 },
  { id: 'back-beech', name: 'Beech rings', price: 180 },
  { id: 'back-waves', name: 'Waves', price: 120, from: '2026-12-28' },
  { id: 'back-plaid', name: 'Plaid', price: 140, from: '2026-12-28' },
  { id: 'back-ribbons', name: 'Ribbons', price: 120, from: '2027-02-15' },
  { id: 'back-petals', name: 'Petals', price: 140, from: '2027-11-01' },
  { id: 'back-scales', name: 'Mermaid scales', price: 160, from: '2026-12-30' },
  { id: 'back-argyle', name: 'Argyle', price: 140, from: '2026-12-30' },
  { id: 'back-rainbow', name: 'Rainbow', price: 180, from: '2026-12-30' },
  { id: 'back-royal', name: 'Royal blue', price: 200, from: '2027-01-15' },
  ...seasonal('back', 'card back'),
];
// Outfits: worn over the doll's body, seen by everybody like a hat. The art is public/pegs/wear-<name>.webp.
const OUTFITS = [
  { id: 'wear-stripes', name: 'Sailor stripes', price: 60 },
  { id: 'wear-bowtie', name: 'Bow tie', price: 60 },
  { id: 'wear-scarf', name: 'Red scarf', price: 80 },
  { id: 'wear-apron', name: 'Apron', price: 100 },
  { id: 'wear-dungarees', name: 'Dungarees', price: 120 },
  { id: 'wear-medal', name: 'Gold medal', price: 140 },
  { id: 'wear-raincoat', name: 'Raincoat', price: 160 },
  { id: 'wear-cape', name: 'Hero cape', price: 200 },
  { id: 'wear-tux', name: 'Tuxedo', price: 220 },
  { id: 'wear-robe', name: 'Star robe', price: 240 },
  { id: 'wear-sweater', name: 'Wool sweater', price: 140, from: '2026-12-28' },
  { id: 'wear-sash', name: 'Winner’s sash', price: 160, from: '2026-12-28' },
  { id: 'wear-garland', name: 'Flower garland', price: 120, from: '2027-03-01' },
  { id: 'wear-shirt', name: 'Team shirt', price: 120, from: '2027-05-01' },
  { id: 'wear-dealer', name: 'Dealer’s waistcoat', price: 200, from: '2026-12-30' },
  { id: 'wear-space', name: 'Space suit', price: 260, from: '2026-12-30' },
];
// Dice and pawn sets, seen on the owner's own screen. Art: public/pieces/die-<name><1-6>.webp and pawn-<name>-<colour>.webp.
// A pawn set changes the shape only: every seat keeps its own colour, so a board always reads the same.
const DICE = [
  { id: 'dice-red', name: 'Red dice', price: 80 },
  { id: 'dice-blue', name: 'Blue dice', price: 80 },
  { id: 'dice-beech', name: 'Beech dice', price: 120 },
  { id: 'dice-night', name: 'Midnight dice', price: 140 },
  { id: 'dice-gold', name: 'Gold dice', price: 260 },
  { id: 'dice-mint', name: 'Mint dice', price: 120, from: '2026-12-28' },
  { id: 'dice-candy', name: 'Candy dice', price: 120, from: '2027-06-01' },
  { id: 'dice-ember', name: 'Ember dice', price: 120, from: '2026-12-30' },
  { id: 'dice-ivory', name: 'Old ivory dice', price: 160, from: '2026-12-30' },
];
const PAWNS = [
  { id: 'pawn-cat', name: 'Cats', price: 180 },
  { id: 'pawn-rocket', name: 'Rockets', price: 220 },
  { id: 'pawn-crown', name: 'Royals', price: 260 },
  { id: 'pawn-bear', name: 'Bears', price: 200, from: '2026-12-28' },
  { id: 'pawn-robot', name: 'Robots', price: 240, from: '2027-08-01' },
  { id: 'pawn-duck', name: 'Rubber ducks', price: 220, from: '2026-12-30' },
  { id: 'pawn-ghost', name: 'Ghosts', price: 220, from: '2027-01-15' },
];
// What falls when you win, in place of the free confetti (public/app.js draws each one).
const CHEERS = [
  { id: 'cheer-stars', name: 'Falling stars', price: 100 },
  { id: 'cheer-cards', name: 'Card shower', price: 140 },
  { id: 'cheer-pawns', name: 'Pawn parade', price: 160 },
  { id: 'cheer-coins', name: 'Coin rain', price: 200 },
  { id: 'cheer-dice', name: 'Dice storm', price: 160, from: '2026-12-28' },
  { id: 'cheer-marbles', name: 'Marbles', price: 140, from: '2027-04-15' },
  { id: 'cheer-balloons', name: 'Balloons', price: 180, from: '2026-12-30' },
  { id: 'cheer-bubbles', name: 'Soap bubbles', price: 140, from: '2026-12-30' },
  { id: 'cheer-crowns', name: 'Crown shower', price: 220, from: '2027-01-15' },
  ...seasonal('cheer', 'shower'),
];
// Tabletops: what the table and the wooden boards are made of, seen on the owner's own screen. Art: public/pieces/top-<name>.webp.
// Every one is light, because the words printed on a table are dark.
const TOPS = [
  { id: 'top-birch', name: 'Pale birch', price: 100 },
  { id: 'top-cherry', name: 'Cherry wood', price: 140 },
  { id: 'top-lacquer', name: 'Blue lacquer', price: 160 },
  { id: 'top-terrazzo', name: 'Terrazzo', price: 220 },
  { id: 'top-marble', name: 'White marble', price: 260 },
  { id: 'top-cork', name: 'Cork', price: 120, from: '2026-12-28' },
  { id: 'top-gingham', name: 'Picnic cloth', price: 160, from: '2027-04-01' },
  { id: 'top-mint', name: 'Mint tiles', price: 180, from: '2027-10-01' },
  { id: 'top-honey', name: 'Honeycomb', price: 180, from: '2026-12-30' },
  { id: 'top-sky', name: 'Summer sky', price: 200, from: '2027-01-15' },
];
// Moves: what the character does on its turn, on the winners' stand and on the profile, seen by everybody. Drawn in public/onebox.css, by data-move.
const MOVES = [
  { id: 'move-nod', name: 'Nod along', price: 80, from: '2026-12-30' },
  { id: 'move-hop', name: 'Happy hop', price: 120, from: '2026-12-30' },
  { id: 'move-sway', name: 'Slow dance', price: 120, from: '2026-12-30' },
  { id: 'move-jelly', name: 'Jelly wobble', price: 160, from: '2026-12-30' },
  { id: 'move-twirl', name: 'Twirl', price: 200, from: '2026-12-30' },
  { id: 'move-float', name: 'Levitate', price: 240, from: '2026-12-30' },
  { id: 'move-flip', name: 'Somersault', price: 280, from: '2026-12-30' },
  { id: 'move-shuffle', name: 'Side shuffle', price: 160, from: '2027-02-01' },
  { id: 'move-peek', name: 'Peekaboo', price: 160, from: '2027-06-15' },
];
// Special characters: the dearest things in the Shop, there to be saved up for. An id is the avatar itself (lib/look.js SPECIAL), worn in
// players.avatar, so only somebody who owns one can choose it. They are never the item of the week. Maple also comes as the gift for
// inviting friends (lib/invites.js).
const CHARS = [
  { id: 'pet-tinker', name: 'Tinker, the wind-up robot', price: 1000 },
  { id: 'pet-stardust', name: 'Stardust, the night unicorn', price: 1500 },
  { id: 'pet-aurora', name: 'Aurora, the snow fox', price: 2000 },
  { id: 'pet-ember', name: 'Ember, the little dragon', price: 2500 },
  { id: 'pet-maple', name: 'Maple, the red panda', price: 3000 },
  { id: 'pet-goldmane', name: 'Goldmane, the lion king', price: 5000 },
];
/** What each kind of item is worn as, and the players column that holds it. */
const KINDS = { hat: { list: HATS, column: 'hat' }, colour: { list: COLOURS, column: 'colour' }, back: { list: BACKS, column: 'card_back' },
  outfit: { list: OUTFITS, column: 'outfit' }, dice: { list: DICE, column: 'dice' }, pawn: { list: PAWNS, column: 'pawn' }, cheer: { list: CHEERS, column: 'cheer' }, top: { list: TOPS, column: 'table_top' },
  move: { list: MOVES, column: 'doll_move' }, char: { list: CHARS, column: 'avatar' } };
const ITEM_BY_ID = new Map();
for (const [kind, k] of Object.entries(KINDS)) for (const it of k.list) ITEM_BY_ID.set(it.id, { ...it, kind });

// Sets: things that belong together, sold for a fifth less than one by one. What you already own is left out of the price.
const SETS = [
  { id: 'set-chef', name: 'In the kitchen', items: ['chef', 'wear-apron', 'back-checks'] },
  { id: 'set-pirate', name: 'All at sea', items: ['pirate', 'wear-stripes', 'cheer-coins'] },
  { id: 'set-hero', name: 'Save the day', items: ['bolt', 'wear-cape', 'cheer-stars'] },
  { id: 'set-show', name: 'Opening night', items: ['top', 'wear-tux', 'dice-night'] },
  { id: 'set-wizard', name: 'Midnight magic', items: ['wizard', 'wear-robe', 'back-night'] },
  { id: 'set-cafe', name: 'Corner café', items: ['beret', 'wear-bowtie', 'top-marble'] },
  { id: 'set-royal', name: 'By appointment', items: ['crown', 'pawn-crown', 'dice-gold'] },
  // a set goes on sale with the last of its items
  { id: 'set-ranch', name: 'Out on the ranch', items: ['cowboy', 'wear-sash', 'top-cork'] },
  { id: 'set-den', name: 'Winter den', items: ['catears', 'wear-sweater', 'pawn-bear'] },
  { id: 'set-birthday', name: 'Birthday table', items: ['cake', 'wear-garland', 'cheer-marbles'] },
  { id: 'set-picnic', name: 'Picnic', items: ['sunhat', 'top-gingham', 'dice-candy'] },
  { id: 'set-class', name: 'Top of the class', items: ['graduate', 'wear-medal', 'cheer-stars'] },
  { id: 'set-casino', name: 'House dealer', items: ['luckydie', 'wear-dealer', 'dice-ivory'] },
  { id: 'set-space', name: 'Lift off', items: ['wear-space', 'move-float', 'pawn-rocket'] },
  { id: 'set-party', name: 'Life of the party', items: ['jester', 'move-hop', 'cheer-balloons'] },
];
const SET_BY_ID = new Map(SETS.map((s) => [s.id, s]));
const SET_OFF = 0.2;
const WEEK_OFF = 0.25;
const WEEK_MS = 7 * 24 * 3600 * 1000;
const FIRST_MONDAY = Date.UTC(2026, 0, 5);
const round5 = (n) => Math.max(5, Math.round(n / 5) * 5);

/** The set's price for somebody who owns `owned`: a fifth off whatever is still missing (0 when nothing is). */
function setPrice(set, owned = []) {
  const missing = set.items.filter((id) => !owned.includes(id));
  if (!missing.length) return { missing, price: 0, was: 0 };
  const was = missing.reduce((n, id) => n + ITEM_BY_ID.get(id).price, 0);
  return { missing, price: missing.length === 1 ? was : round5(was * (1 - SET_OFF)), was }; // one thing left is not a set any more
}

const NEW_DAYS = 31;
const DAY_MS = 24 * 3600 * 1000;
/** Whether an item can be bought right now: from its first day on, and a month's items only in their month. */
const onSale = (item, now = Date.now()) => (!item.from || now >= Date.parse(item.from)) && (!item.month || item.month === seasonOf(now).month);
const isNew = (item, now = Date.now()) => Boolean(item.from) && onSale(item, now) && now < Date.parse(item.from) + NEW_DAYS * DAY_MS;
const setOnSale = (set, now = Date.now()) => set.items.every((id) => onSale(ITEM_BY_ID.get(id), now));
/** What goes on sale next: { id, name, kind, on } or null when nothing more is planned. */
function nextArrival(now = Date.now()) {
  const next = [...ITEM_BY_ID.values()].filter((i) => i.from && Date.parse(i.from) > now).sort((a, b) => (a.from < b.from ? -1 : 1))[0];
  return next ? { id: next.id, name: next.name, kind: next.kind, on: next.from } : null;
}

/** The item of the week: a quarter off, the same one for everybody, from Monday 00:00 UTC. A fixed walk over the catalogue, so nothing is stored. */
const WEEKLY = [...ITEM_BY_ID.values()].filter((i) => i.price >= 100 && !i.month && i.kind !== 'char');
const MIXED = WEEKLY.map((_, k) => pick(WEEKLY, k)); // the same items, with neighbours in the catalogue far apart
// Each week takes the item that has waited longest, so nothing comes back before everything else that is on sale had its turn.
const weeks = []; // the item of each week since FIRST_MONDAY, worked out once
function weekly(now = Date.now()) {
  const week = Math.max(0, Math.floor((now - FIRST_MONDAY) / WEEK_MS)), mondayOf = (w) => FIRST_MONDAY + w * WEEK_MS;
  while (weeks.length <= week) {
    const w = weeks.length, monday = mondayOf(w), last = (i) => weeks.lastIndexOf(i);
    const ready = MIXED.filter((i) => onSale(i, monday) && !isNew(i, monday)); // something new is not cheaper at once
    weeks.push(ready.reduce((a, i) => (last(i) < last(a) ? i : a)));
  }
  const item = weeks[week];
  return { id: item.id, kind: item.kind, was: item.price, price: round5(item.price * (1 - WEEK_OFF)), until: new Date(mondayOf(week + 1)).toISOString() };
}
/** What an item costs right now. */
function priceOf(item, now = Date.now()) { const w = weekly(now); return w.id === item.id ? w.price : item.price; }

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

module.exports = { CHARS, onSale, isNew, setOnSale, nextArrival, MOVES, TOPS, OUTFITS, DICE, PAWNS, CHEERS, SETS, SET_BY_ID, setPrice, weekly, priceOf, HATS, HAT_BY_ID, COLOURS, BACKS, KINDS, ITEM_BY_ID, COINS_PER_GAME, COINS_PER_WIN, FIRST_WIN_BONUS, DAILY_CAP, coinsForGame };
