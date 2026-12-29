'use strict';
const engine = require('./engine');
const { scrubDeep } = require('../scrub');
const pacing = require('../pacing');

module.exports = {
  id: 'ludo',
  name: 'Ludo',
  icon: '🎲',
  ownReadyUp: true, // the game has its own "I'm ready" step beside the dice, so the server does not add a second Ready
  accent: '#f59e0b',
  tagline: 'Race your four tokens home. Roll a six to get out, send opponents back to start, and finish by exact count.',
  seats: { min: 2, max: 6, default: 4 },
  stats: { kind: 'none', bestLabel: 'Best finish', bestOf: (row) => row.score - row.seats - 1, formatBest: (value) => String(-value) },
  seatLabel: (i, seats) => (seats === 2 ? ['Red', 'Yellow'] : seats === 3 ? ['Red', 'Green', 'Yellow'] : ['Red', 'Green', 'Yellow', 'Blue', 'Orange', 'Purple'])[i],
  options: [
    {
      key: 'bonusRolls',
      type: 'select',
      label: 'Bonus rolls',
      default: 'generous',
      choices: [
        { value: 'classic', label: 'Sixes only', desc: 'A six earns another roll. Three sixes in a row end your turn.' },
        { value: 'generous', label: 'Sixes, captures and home', desc: 'Capturing a token or getting one home also earns another roll.' },
      ],
    },
    {
      key: 'start',
      type: 'select',
      label: 'Tokens',
      default: 'full',
      choices: [
        { value: 'full', label: 'Four each', desc: 'The full game: every token starts in the yard.' },
        { value: 'out', label: 'Four each, one already out', desc: 'One token starts on the board, so nobody waits for the first six.' },
        { value: 'two', label: 'Two tokens each', desc: 'A quick game: less than half the usual length.' },
      ],
    },
    { key: 'teams', type: 'boolean', label: 'Partners', desc: 'Four players only: Red plays with Yellow, Green with Blue. With any other number everybody plays alone.', default: false },
    { key: 'killToHome', type: 'boolean', label: 'Capture first', desc: 'A token can turn into its home column only after its player has sent back at least one opponent’s token. Off: any token can go home.', default: false },
    {
      key: 'end',
      type: 'select',
      label: 'Game ends',
      default: 'all',
      choices: [
        { value: 'all', label: 'When every place is decided', desc: 'Play on for second and third place, until only one player is left. Bots stop once every person is home. With Partners on, a game always ends when a pair is home.' },
        { value: 'first', label: 'When the first player is home', desc: 'The game ends as soon as one player has all tokens home. The others are placed by how many tokens they have home. Not used with Partners.' },
      ],
    },
    {
      key: 'timeLimit',
      type: 'select',
      label: 'Turn time limit',
      default: '60',
      noRules: true,
      choices: [
        { value: 'off', label: 'No limit', desc: 'Players can take as long as they like.' },
        { value: '20', label: '20 seconds', desc: 'Fast game. A bot plays for you when time runs out.' },
        { value: '30', label: '30 seconds', desc: 'A bot plays for you when time runs out.' },
        { value: '60', label: '60 seconds', desc: 'A bot plays for you when time runs out.' },
        { value: '120', label: '2 minutes', desc: 'Relaxed. A bot plays for you when time runs out.' },
      ],
    },
  ],
  rules: [
    '2-6 players, four tokens each. Everyone starts with all tokens in their yard. Two to four players use a cross-shaped board; five or six use a six-arm board, with a colour on each arm.',
    'Roll a six to bring a token out onto your starting square. A six also earns another roll.',
    'Move your tokens clockwise around the board by the number rolled. After nearly a full lap your token turns off just before its own start into its own coloured home column and must reach the centre by exact count.',
    'Land on an opponent\'s token on a non-safe square and send it back to its yard. Safe squares protect from capture: the starts, plus the marked spots (on the cross, eight steps after each start; on the six-arm board, each start and the star on every arm).',
    'Three sixes in a row end your turn. First player to get all four tokens home wins.',
    'With “Capture first” on, a token can turn into its home column only after its player has sent back an opponent’s token. If that is the only move left, it is allowed.',
    'With “Game ends” on “When every place is decided”, the others play on for second and third place until only one player is left, and bots stop once every person is home. With “When the first player is home”, the game ends as soon as one player is home.',
    'The “Tokens” option changes the start. Four each, one already out: one of your tokens begins on your starting square. Two each: a quick game with two tokens, won when both are home.',
    'With “Partners” on and four players at the table, the players opposite each other are a team: Red with Yellow, Green with Blue. Partners never send each other back. When all your tokens are home, your rolls move your partner’s tokens. The first team with every token home wins together.',
  ],

  create(players, options, rng) {
    const g = engine.createGame(players, options, rng);
    return {
      view: (playerId) => engine.viewFor(g, playerId),
      // an account was deleted: its name is rewritten everywhere in the state, including the log
      scrub: (names, to) => scrubDeep([g, players], names, to),
      act: (playerId, action) => engine.applyAction(g, playerId, action),
      awaiting: () => engine.awaitingList(g),
      botDelayMs: () => 1800,
      holdMs: () => pacing.remaining(g),
      stamp: () => g.event ? g.event.seq : null,
      botAction: (playerId) => engine.botAction(g, playerId),
      forcedPlay: () => engine.forcedPlay(g),
      autoAction: () => null,
      setPacingScale: (scale) => pacing.setScale(g, scale),
      isDone: (id) => engine.isDone(g, id),
      // a seat went to a bot, or its person came back: the game ends when every person is home
      setSeatBot: (id, bot) => engine.setSeatBot(g, id, bot),
      isOver: () => g.phase === 'gameOver',
      // first to finish all four tokens wins; score is placement (first = n, ... last = 1)
      results: () => {
        // partners share their place: both of a pair won, both of the other pair came second
        if (g.teams) return g.players.map((_, i) => { const won = engine.winnersOf(g).includes(i); return { score: g.phase !== 'gameOver' || !won ? g.n - 1 : g.n, winner: won, best: won ? 1 : 2 }; });
        const places = engine.placesOf(g);
        return places.map((place, i) => ({ score: g.n + 1 - place, winner: g.winner === i, best: place }));
      },
    };
  },
};
