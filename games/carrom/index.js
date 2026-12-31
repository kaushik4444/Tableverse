'use strict';
/** Carrom: two players, one colour each. The rules live in engine.js, the physics in public/games/carrom-physics.js. */
const engine = require('./engine');
const { scrubText, scrubDeep } = require('../scrub');
const { TIME_LIMIT_OPTION } = require('../common');
const pacing = require('../pacing');

module.exports = {
  id: 'carrom',
  name: 'Carrom',
  icon: '◎',
  accent: '#a16207',
  tagline: 'Flick the striker, pocket your coins and the queen. One against one, or in teams of two.',
  seats: { min: 2, max: 4, default: 2 },
  stats: { kind: 'none', bestLabel: null, bestOf: null },
  rules: [
    'Two to four players. With four, partners sit opposite each other and play the same colour: White for the first and third seats, Black for the second and fourth. With three, the first and third seats play White together against Black, and Black shoots every second turn.',
    'On your turn, set the striker along your baseline with the Striker slider. Then pull back anywhere on the board and let go to flick: the striker goes the other way. The further you pull, the harder the flick. The line shows what the striker meets first, and the arrow which way that coin leaves.',
    'Pocket your team\u2019s coins in the corners. Pocketing one of your own coins gives you another shot. A coin of the other colour stays down as well, but it counts for the other team and your turn is over.',
    'You may go for the queen once your team has pocketed a coin. The queen must be covered: pocket one of your own coins in the same shot, or in the shot you get right after. If you do not, the queen goes back to the centre and your turn is over.',
    'Pocketing the striker is a foul: your coins of that shot go back, one coin your team holds goes back too, and so does a queen that is not covered yet. Coins of the other colour stay down.',
    'The first team with all nine of its coins down wins, even if the other team pocketed the last one. But the queen comes first: until a team has covered the queen, nobody\u2019s last coin counts, and it goes back to the centre. After 300 shots with no winner it is a draw. You can resign at any time.',
    'Points (an option): every coin counts for whoever pockets it, a black 10 and a white 20, and any coin gives you another shot. The queen is worth 50 and any coin covers it, in the same shot or the next. When it is the last disc on the board it needs no cover. A foul also puts one of your team\u2019s coins back, a black one if it has any. The first team to 160 points wins.',
  ],

  options: [
    {
      key: 'mode',
      type: 'select',
      label: 'How to win',
      default: 'classic',
      choices: [
        { value: 'classic', label: 'Your colour', desc: 'The classic game: the first team with its nine coins down wins, and the queen has to be covered before the last one.' },
        { value: 'points', label: 'Points', desc: 'Every coin counts for whoever pockets it: black 10, white 20, the queen 50. The first to 160 points wins.' },
      ],
    },
    TIME_LIMIT_OPTION,
  ],
  create(players, options, rng) {
    const g = engine.createGame(players, options);
    return {
      view: (playerId) => engine.viewFor(g, playerId),
      // only the name fields and the log text hold player names: colours, ids, phase and rules must keep their values
      scrub: (names, to) => {
        for (const p of [...g.players, ...players]) if (typeof p.name === 'string') p.name = scrubText(p.name, names, to);
        scrubDeep([g.log], names, to);
      },
      act: (playerId, action) => {
        try { return engine.applyAction(g, playerId, action); } catch (e) { return { ok: false, error: 'Invalid action' }; }
      },
      awaiting: () => (g.phase === 'playing' ? [players[g.turn].id] : []),
      botAction: () => engine.botAction(g, g.turn, rng),
      botDelayMs: () => 1400 + rng() * 500,
      // a bot's next shot waits until the last shot has been played out (see the engine)
      holdMs: () => pacing.remaining(g),
      setPacingScale: (scale) => pacing.setScale(g, scale),
      autoAction: () => null,
      isOver: () => g.phase === 'gameOver',
      // the engine's winner is a colour ('w' or 'b'), so each seat compares its own colour
      results: () => g.players.map((p) => ({
        score: g.draw ? 0.5 : g.winner === p.colour ? 1 : 0,
        winner: !g.draw && g.winner === p.colour,
        draw: g.draw,
      })),
    };
  },
};
