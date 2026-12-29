'use strict';
/** Snakes and Ladders plugin: adapts the pure engine to the server's game interface. */
const engine = require('./engine');
const { scrubDeep } = require('../scrub');
const pacing = require('../pacing');
const { TIME_LIMIT_OPTION } = require('../common');

module.exports = {
  id: 'snakesladders',
  name: 'Snakes and Ladders',
  icon: '🐍',
  accent: '#2f9e6b',
  tagline: 'Roll, climb the ladders and dodge the snakes. First to square 100 wins.',
  seats: { min: 2, max: 6, default: 4 },
  seatLabel: (i) => ['Red', 'Blue', 'Green', 'Yellow', 'Orange', 'Purple'][i],
  stats: { kind: 'none', bestLabel: 'Best finish', bestOf: (row) => row.score - row.seats - 1, formatBest: (value) => String(-value) },
  options: [
    { key: 'exactFinish', type: 'boolean', label: 'Exact roll to finish', desc: 'You need the exact number to land on 100. Turn it off and any roll that reaches 100 wins.', default: true },
    { key: 'sixAgain', type: 'boolean', label: 'Roll again on a six', desc: 'A six that moves you gives another roll. A six that does not fit ends your turn. Three sixes in a row end your turn.', default: true },
    { key: 'board', type: 'select', label: 'Board', default: 'classic', choices: [
      { value: 'classic', label: 'Classic', desc: 'Eight ladders and nine snakes, the same every time.' },
      { value: 'garden', label: 'Garden', desc: 'Many short ladders and snakes: the lead keeps changing.' },
      { value: 'temple', label: 'Temple', desc: 'Few of them, and all long. One snake near the top goes a very long way down.' },
      { value: 'random', label: 'Random', desc: 'A new board every game, checked so it is neither too long nor too quick.' },
    ] },
    { key: 'power', type: 'boolean', label: 'Power squares', desc: 'Eight marked squares give a shield against your next snake, another roll, or a swap with the next player ahead.', default: false },
    TIME_LIMIT_OPTION,
  ],
  rules: [
    'Two to six players start off the board. Take turns to roll one die and move that many squares along the numbered path, which winds up the board from 1 to 100.',
    'If you land on the foot of a ladder, climb to its top. If you land on a snake’s head, slide down to its tail. Ladders and snakes only work when you land exactly on their start.',
    'With “Roll again on a six” on, a six that moves you gives you another roll, and a third six in a row ends your turn without a move. With “Exact roll to finish” on, a six that would overshoot 100 ends your turn.',
    'With “Exact roll to finish” on, you must land on 100 exactly. If your roll is too big you stay where you are. With it off, any roll that reaches 100 wins.',
    'There are four boards. Classic, Garden (many short ladders and snakes) and Temple (a few long ones) are always the same. Random is a new board every game, the same for everyone at the table.',
    'With “Power squares” on, landing exactly on a marked square does something. Shield: your next snake is turned away. Dice: roll again. Arrows: you swap places with the next player ahead of you; if nobody is ahead, nothing happens.',
    'The first player to reach square 100 wins. The others are placed by how far they got.',
  ],

  create(players, options, rng) {
    const g = engine.createGame(players, options, rng);
    return {
      view: (playerId) => engine.viewFor(g, playerId),
      // an account was deleted: its name is rewritten everywhere in the state, including the log
      scrub: (names, to) => scrubDeep([g, players], names, to),
      act: (playerId, action) => {
        try { return engine.applyAction(g, playerId, action); } catch (e) { return { ok: false, error: 'Invalid action' }; }
      },
      awaiting: () => engine.awaiting(g),
      botAction: (playerId) => engine.botAction(g, playerId),
      botDelayMs: () => 1200 + g.rng() * 600, // a bot's thinking time; holdMs adds the walk, the slide and a reading pause
      holdMs: () => pacing.remaining(g),
      setPacingScale: (scale) => pacing.setScale(g, scale),
      autoAction: () => null,
      isOver: () => g.phase === 'gameOver',
      // score is the placing (first = n, ... last = 1)
      results: () => {
        // two players on the same square share their place
        const place = (i) => (i === g.winner ? 1 : 1 + g.players.filter((_, k) => k === g.winner || g.pos[k] > g.pos[i]).length);
        return g.players.map((_, i) => ({ score: g.n + 1 - place(i), winner: g.winner === i, best: place(i) }));
      },
    };
  },
};
