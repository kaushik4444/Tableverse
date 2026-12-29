'use strict';
/** Plugins for Tic-Tac-Toe and Four in a Row (which has a Five in a Row option): one engine, two games. */
const engine = require('./engine');
const { scrubDeep } = require('../scrub');
const { TIME_LIMIT_OPTION } = require('../common');

const LINE = { key: 'line', type: 'select', label: 'Line length', default: '4', choices: [
  { value: '4', label: 'Four in a row', desc: 'Classic: a 7×6 grid, connect four.' },
  { value: '5', label: 'Five in a row', desc: 'A bigger 9×8 grid, connect five.' },
] };
const POP = { key: 'pop', type: 'boolean', label: 'Pop out', default: false, desc: 'On your turn you may take one of your own discs out of the bottom row instead of dropping one. The discs above it fall one down.' };
const BOARDS = { key: 'boards', type: 'select', label: 'Boards', default: 'one', choices: [
  { value: 'one', label: 'One board', desc: 'Classic: three in a row on a 3×3 grid.' },
  { value: 'nine', label: 'Nine boards', desc: 'Nine small boards in a big grid. The square you choose decides the board your opponent must play in. Win three boards in a line.' },
] };
const MATCH = { key: 'match', type: 'select', label: 'Match', default: '1', choices: [
  { value: '1', label: 'One game', desc: 'A single game decides.' },
  { value: '3', label: 'Best of 3', desc: 'Up to three games. The players take turns to start, and the match ends when nobody can catch up.' },
  { value: '5', label: 'Best of 5', desc: 'Up to five games. The players take turns to start, and the match ends when nobody can catch up.' },
] };
const NEXT_GAME_MS = 3600; // how long the end of a game stays in sight before the next one of the match
const STARTER = { key: 'starter', type: 'select', label: 'Who starts', default: 'random', choices: [
  { value: 'random', label: 'Random', desc: 'The first move is decided by chance.' },
  { value: 'host', label: 'First seat', desc: 'The first seat starts the first game.' },
  { value: 'guest', label: 'Second seat', desc: 'The second seat starts the first game.' },
] };

function make(variantId, meta) {
  const v = engine.VARIANTS[variantId];
  return {
    id: v.id, name: v.name, ...meta, extraOptions: undefined,
    seats: { min: 2, max: 2, default: 2 },
    seatLabel: (i) => (v.gravity ? ['Red', 'Yellow'] : ['X', 'O'])[i],
    stats: { kind: 'none', bestLabel: null, bestOf: null },
    options: [...(meta.extraOptions || []), MATCH, STARTER, TIME_LIMIT_OPTION],
    create(players, options, rng) {
      const g = engine.createGame(variantId, players, options, rng);
      return {
        view: (playerId) => engine.viewFor(g, playerId),
        // only names and log text: the phase and the marks are game content, not names
        scrub: (names, to) => scrubDeep([g.players, g.log, players], names, to),
        act: (playerId, action) => { try { return engine.applyAction(g, playerId, action); } catch (e) { return { ok: false, error: 'Invalid action' }; } },
        awaiting: () => engine.awaiting(g),
        botAction: (playerId) => engine.botAction(g, playerId),
        botDelayMs: () => 1200 + g.rng() * 600,
        autoAction: () => (g.phase === 'between' ? { type: 'next' } : null),
        autoDelayMs: () => NEXT_GAME_MS,
        isOver: () => g.phase === 'gameOver',
        // a win scores 1, a draw 0.5 for both, a loss 0
        results: () => g.players.map((_, i) => ({ score: g.winner === null ? 0.5 : g.winner === i ? 1 : 0, winner: g.winner === i, draw: g.winner === null })),
      };
    },
  };
}

module.exports = [
  make('tictactoe', {
    icon: '❎', accent: '#6c5ce7', extraOptions: [BOARDS],
    tagline: 'Three in a row on a 3×3 grid. Quick, classic, and hard to win against a careful player.',
    rules: [
      'Two players take turns placing their mark on a 3×3 grid.',
      'The first player to get three of their marks in a line, across, down or diagonally, wins.',
      'If the grid fills up with no line, the game is a draw.',
      'Nine boards (an option): the square you choose sends your opponent to the small board in the same place. If that board is already decided, they may play in any open one. A line wins the small board, and three boards in a line win the game. If every board is decided and nobody has a line, it is a draw.',
      'In a match of 3 or 5 games the players take turns to start. Whoever wins more games wins the match.',
    ],
  }),
  make('fourinarow', {
    icon: '🟡', accent: '#e17055', extraOptions: [LINE, POP],
    tagline: 'Drop discs into the grid and connect four before your opponent does. Or go bigger and connect five.',
    rules: [
      'Two players take turns dropping a disc into one of the columns. The disc falls to the lowest free space.',
      'The first player to connect four of their discs in a line, across, down or diagonally, wins. With “Line length” set to five you play on a bigger 9×8 grid and need five in a row.',
      'If the grid fills up with no line, the game is a draw. With Pop out it goes on while the next player can take a disc out.',
      'Pop out (an option): instead of dropping a disc you may take one of your own out of the bottom row, and the discs above it fall one down. If that gives both players a line, the one who took the disc out wins. The same position three times, or 150 turns, is a draw.',
      'In a match of 3 or 5 games the players take turns to start. Whoever wins more games wins the match.',
    ],
  }),
];
