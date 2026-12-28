'use strict';
/**
 * The picture sets of Memory Match. A symbol is '<picture>|<name>': the picture is a file under public/pieces (without .webp), the name is what
 * the status line, the log and a screen reader say. Each set has at least 40 pictures, enough for the largest board; small boards use the first ones.
 */
const under = (dir, list) => list.split(', ').map((x) => { const [file, name] = x.split(':'); return `${dir}/${file}|${name}`; });

// the pictures the game began with, now solid pieces; the first 24 are the original ones
const garden = under('memory', 'apple:Apple, pear:Pear, orange:Orange, lemon:Lemon, watermelon:Watermelon, grapes:Grapes, strawberry:Strawberry, cherries:Cherries, peach:Peach, kiwi:Kiwi, corn:Corn, carrot:Carrot, mushroom:Mushroom, cactus:Cactus, sunflower:Sunflower, clover:Clover, moon:Moon, star:Star, frog:Frog, butterfly:Butterfly, turtle:Turtle, octopus:Octopus, fox:Fox, bee:Bee, blossom:Blossom, pineapple:Pineapple, coconut:Coconut, aubergine:Aubergine, broccoli:Broccoli, tomato:Tomato, ladybird:Ladybird, fish:Fish, banana:Banana, pumpkin:Pumpkin, penguin:Penguin, pig:Pig, duck:Duck, snail:Snail, whale:Whale, pepper:Pepper');

const toys = [
  ...under('toys', 'chef:Chef hat, top:Top hat, wizard:Wizard hat, crown:Crown, mushroom:Mushroom cap, propeller:Propeller cap, pirate:Pirate hat, viking:Viking helmet, party:Party hat, headphones:Headphones, house:House, knight:Chess knight, ship:Ship, snake:Snake and ladder, chips:Poker chips, pins:Bowling pins, bingo:Bingo balls, trophy:Trophy, coin:Coin, cat:Cat, rocket:Rocket, die:Red die, ears:Bunny ears, leaf:Leaf cap'),
  ...under('toys', 'star:Star, royal:Royal pawn, nightdie:Black die, pawn:Green pawn, cap:Blue cap, antenna:Robot antenna, hardhat:Hard hat, token:Turn token'),
  ...under('kit', 'cart:Mine cart, hotel:Hotel, lamp:Lamp, pick:Pickaxe, bomb:Bomb, heart:Heart, gold:Gold, robber:Robber'),
];
const nature = [
  ...under('kit', 'sea-2:Crab, sea-3:Starfish, sea-4:Octopus, sea-5:Turtle, sea-6:Jellyfish, sea-7:Pufferfish, sea-8:Squid, sea-9:Seahorse, sea-10:Shell, sea-A:Blue fish, sea-J:Striped fish, sea-Q:Shark'),
  ...under('weather', 'clearsky:Sun and cloud, rainbow:Rainbow, tornado:Tornado, lightning:Lightning, frost:Snowflake, snowdrift:Snowman, umbrella:Umbrella, drought:Cactus, mirage:Palm tree, flood:Flood, forecast:Crystal ball, gale:Wind'),
  ...under('kit', 'sea-K:King whale, res-wool:Sheep, res-timber:Logs, res-grain:Wheat, res-stone:Stones'),
  ...under('weather', 'heatwave:Heatwave, storm:Storm cloud, hail:Hail, fog:Fog, drizzle:Drizzle, sunshower:Sun and rain, parcel:Parcel, detour:Signpost, crosswind:Two arrows, pour:Rain cloud, burst:Cloudburst'),
];
const COLOURS = { blue: 'Blue', grn: 'Green', org: 'Orange', pur: 'Purple', red: 'Red', yel: 'Yellow' };
const HATS = { '': 'pawn', 'bear-': 'bear', 'cat-': 'cat', 'crown-': 'king', 'robot-': 'robot', 'rocket-': 'rocket' };
const pawns = [
  ...Object.entries(COLOURS).flatMap(([c, colour]) => Object.entries(HATS).map(([hat, name]) => `pawn-${hat}${c}|${colour} ${name}`)),
  'chess-wk|White chess king', 'chess-wn|White chess knight', 'chess-bk|Black chess king', 'chess-bn|Black chess knight',
];

const SETS = { garden, toys, nature, pawns };
const nameOf = (symbol) => String(symbol).split('|').pop();
/** The pictures a board of `count` different ones may use: the plain toys come first, so a small board never shows the look-alikes among them. */
const pool = (set, count) => { const all = SETS[set]; return set === 'pawns' ? all : count <= 24 ? all.slice(0, 24) : count <= 32 ? all.slice(0, 32) : all; };

module.exports = { SETS, nameOf, pool };
