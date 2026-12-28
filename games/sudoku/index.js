'use strict';
/** Sudoku plugin: adapts the pure race rules to the server's game interface. Bots fill their grids through the timer. */
const engine = require('./engine');
const { scrubDeep } = require('../scrub');

module.exports = {
  id: 'sudoku',
  name: 'Sudoku',
  icon: '🔢',
  accent: '#0284c7',
  tagline: 'Fill your grid so every row, column and box holds 1 to 9. Alone against the clock, racing friends, or together on one grid.',
  // one seat is allowed: Sudoku is the only game you can play alone
  seats: { min: 1, max: 8, default: 1 },
  // fastest complete grid, in seconds, among the games this player won (lower is better);
  // a grid filled together is not one player's time
  stats: { kind: 'solo', bestLabel: 'Fastest grid', bestOf: (row) => (row.isWinner && (row.options || {}).mode !== 'together' ? -row.score : null), formatBest: (v) => `${-v} s` },
  options: [
    // no TIME_LIMIT_OPTION: nobody takes turns, so there is no clock to run out. Bots are timed by Bot speed.
    { key: 'difficulty', type: 'select', label: 'Difficulty', default: 'medium', choices: [
      { value: 'easy', label: 'Easy', desc: 'Forty numbers are given.' },
      { value: 'medium', label: 'Medium', desc: 'Thirty-two numbers are given.' },
      { value: 'hard', label: 'Hard', desc: 'Twenty-six numbers are given.' },
    ] },
    { key: 'mode', type: 'select', label: 'How to play', default: 'race', choices: [
      { value: 'race', label: 'Race', desc: 'Everybody has their own grid. The first to fill it wins.' },
      { value: 'together', label: 'Together', desc: 'Everybody fills one shared grid, and wins or loses with it. It does not change ratings.' },
    ] },
    { key: 'hints', type: 'boolean', label: 'Hints', desc: 'Three each. A hint shows where a number goes and why, and adds 30 seconds to the time.', default: true },
    { key: 'pace', type: 'select', label: 'Bot speed', default: 'normal', choices: [
      { value: 'slow', label: 'Slow', desc: 'Bots fill a square about every four seconds.' },
      { value: 'normal', label: 'Normal', desc: 'Bots fill a square about every two and a half seconds.' },
      { value: 'quick', label: 'Quick', desc: 'Bots fill a square about every one and a half seconds.' },
    ] },
  ],
  rules: [
    'One to eight players, each with a 9×9 grid. Everybody starts with the same puzzle. Some squares are given; tap an empty square and choose a number from 1 to 9.',
    'Every row, every column and every 3×3 box must hold each number from 1 to 9 once. Numbers that are given cannot be changed. The number pad shows how many of each are still to go in.',
    'Turn on Notes to write small numbers in a square while you work it out. Only you can see them. A right number clears itself from the notes in its row, column and box.',
    'A wrong number shows red at once and costs one of your three lives. The third mistake takes you out: in a race you watch the others finish, and playing alone it is game over.',
    'Undo takes back your last move only, and you have three undos in a game. Undo does not give a life back.',
    'A hint points to a square that can be filled now, with its number and the reason. You have three in a game, and each one adds 30 seconds to your time. The table can turn hints off, and the daily puzzle has none.',
    'The first grid completed with every number right wins and ends the game. Playing alone, your time is your score. Nobody has to take turns, so there is no time limit.',
    'Together, everybody fills one shared grid. Each player has their own lives, undos, hints and notes. When the grid is full you all win; when everybody is out of lives you all lose. It does not count for ratings or fastest times.',
    'Bots fill their grids one square at a time, or help with the shared one. Bot speed sets how quick they are. In a race their grids are not shown; only how many squares each has right.',
  ],

  create(players, options, rng) {
    const g = engine.createGame(players, options, rng);
    return {
      view: (playerId) => ({ ...engine.viewFor(g, playerId), endedEarly: g.endedEarly === true }),
      // an account was deleted: its name is rewritten everywhere in the state
      scrub: (names, to) => scrubDeep([g, players], names, to),
      act: (playerId, action) => {
        try { return engine.applyAction(g, playerId, action); } catch (e) { return { ok: false, error: 'Invalid action' }; }
      },
      awaiting: () => engine.awaiting(g),
      botAction: (playerId) => engine.botAction(g, playerId),
      botDelayMs: (playerId) => engine.botDelayMs(g, playerId),
      // the server calls this with the seats that are bots now (a person who left, or a bot that was removed)
      syncBots: (botIds) => engine.syncBots(g, botIds),
      autoAction: () => null,
      autoDelayMs: () => 0,
      isOver: () => g.phase === 'gameOver',
      endEarly: () => { g.endedEarly = true; g.phase = 'gameOver'; }, // a solo player ended the game: it is over, like a finished one
      results: () => engine.results(g),
    };
  },
};
