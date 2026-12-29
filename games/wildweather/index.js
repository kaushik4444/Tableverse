'use strict';
/** Wild Weather plugin: adapts the pure engine to the server's game interface. */
const engine = require('./engine');
const { scrubText } = require('../scrub');
const { TIME_LIMIT_OPTION } = require('../common');

module.exports = {
  id: 'wildweather',
  name: 'Wild Weather',
  icon: '⛈️',
  accent: '#7a4fcf',
  tagline: 'Get rid of your cards before the sky falls in. Nasty tricks for your friends, and weather that hits the whole table.',
  seats: { min: 2, max: 8, default: 4 },
  // the lowest total wins, so scores count downwards and the best one is shown without its sign
  stats: { kind: 'solo', bestLabel: 'Fewest points', bestOf: (row) => row.score, formatBest: (value) => String(Math.abs(value)) },
  options: [
    {
      key: 'limit',
      type: 'select',
      label: 'Game length',
      default: '100',
      choices: [
        { value: 'round', label: 'One round', desc: 'Whoever empties their hand first wins.' },
        { value: '50', label: 'Until 50 points', desc: 'A few rounds. The lowest total wins once somebody has 50.' },
        { value: '100', label: 'Until 100 points', desc: 'The usual match.' },
        { value: '150', label: 'Until 150 points', desc: 'A long, stormy evening.' },
      ],
    },
    TIME_LIMIT_OPTION,
  ],
  rules: [
    'Four colours, Sun, Rain, Breeze and Dusk, with the numbers 1 to 9, some specials in each colour, and black cards. Everybody starts with 7 cards, or with 5 when six or more play. Points are bad: be the first to have no cards left.',
    'On your turn play one card that fits: the same colour, the same number or the same special. Black cards fit on anything. If you cannot or do not want to play, draw a card. If that one fits you may play it at once. When a whole round of the table passes without a card (four turns at least), any card fits.',
    'Detour: a player you choose misses their next turn. Trade Winds: swap your whole hand with a player you choose. Downpour: everybody but you draws a card. Parcel: give one or two of your cards to a player you choose, but keep at least one.',
    'Forecast: call a colour or a number, and the next card has to match it. Cloudburst: a player you choose draws three cards, and you call a colour. Black cards can be your last card too.',
    'Umbrella: when a Detour, Trade Winds, Parcel or Cloudburst is aimed at you, you may open your Umbrella, even though it is not your turn. The card does nothing to you, and whoever played it draws two cards. On your own turn an Umbrella lets you call a colour. The table waits only for a player who holds an Umbrella, so a pause gives it away.',
    `Storm: turn over the top weather card. It hits the whole table at once, and the colour and number in play stay as they were. There are ${engine.WEATHER.length} kinds of weather: ${engine.WEATHER.map((w) => w.name).join(', ')}. Weather never takes your last card.`,
    'The round ends as soon as somebody plays their last card. Everybody else writes down the points in their hand: numbers count their value, specials 10, black cards 20. When somebody reaches the limit, the lowest total wins. Equal totals share the win.',
    'Wild Weather is Tableverse\'s own game, made with our own cards, wording and artwork. It is not affiliated with, endorsed by or licensed by the publisher of any similar game.',
  ],

  create(players, options, rng) {
    const g = engine.createGame(players, options, rng);
    return {
      view: (playerId) => engine.viewFor(g, playerId),
      // an account was deleted: only names and the log's words change, never a card, a weather or an option
      scrub: (names, to) => {
        for (const p of [...g.players, ...players]) if (typeof p.name === 'string') p.name = scrubText(p.name, names, to);
        for (const entry of g.log) { entry.by = scrubText(entry.by, names, to); entry.card = scrubText(entry.card, names, to); }
      },
      act: (playerId, action) => engine.applyAction(g, playerId, action),
      awaiting: () => engine.awaiting(g),
      botAction: (playerId) => engine.botAction(g, playerId),
      // a bot waits until the table has read what just happened: longest after the weather
      botDelayMs: () => (g.event && g.event.weather ? 3900 : g.event && (g.event.target !== undefined || g.event.type === 'umbrella') ? 2500 : 1500) + g.rng() * 800,
      autoAction: () => (g.phase === 'roundEnd' ? { type: 'continue' } : null),
      isOver: () => g.phase === 'gameOver',
      results: () => engine.results(g),
    };
  },
};
