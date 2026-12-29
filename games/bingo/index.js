'use strict';
/** Bingo plugin: adapts the pure engine to the server's game interface. */
const engine = require('./engine');
const { scrubDeep } = require('../scrub');

module.exports = {
  id: 'bingo',
  name: 'Bingo',
  icon: '🎱',
  accent: '#be185d',
  tagline: 'Numbers are called one at a time. Mark your card and shout Bingo first.',
  seats: { min: 2, max: 8, default: 4 },
  // fewest numbers called before a Bingo, among the games this player won (lower is better);
  // the shorter patterns and two cards each need fewer numbers, so they are not compared with it
  stats: { kind: 'solo', bestLabel: 'Fewest numbers to Bingo', bestOf: (row) => (row.isWinner && ['line', 'full'].includes((row.options || {}).pattern || 'line') && String((row.options || {}).cards || '1') === '1' ? -row.score : null), formatBest: (v) => String(-v) },
  options: [
    // no TIME_LIMIT_OPTION: Bingo has no turns. Pace sets how often the next number is called.
    { key: 'pattern', type: 'select', label: 'Winning pattern', default: 'line', choices: [
      { value: 'line', label: 'Any line', desc: 'A full row, column or diagonal.' },
      { value: 'corners', label: 'Four corners', desc: 'The four corner squares. A quick game.' },
      { value: 'two', label: 'Two lines', desc: 'Any two lines on one card. They may cross.' },
      { value: 'cross', label: 'Big X', desc: 'Both diagonals.' },
      { value: 'frame', label: 'Frame', desc: 'All sixteen squares around the edge.' },
      { value: 'full', label: 'Full card', desc: 'Every square on your card.' },
    ] },
    { key: 'cards', type: 'select', label: 'Cards each', default: '1', choices: [
      { value: '1', label: 'One card', desc: 'Everybody plays one card.' },
      { value: '2', label: 'Two cards', desc: 'A number is marked on both. A Bingo on either one wins.' },
    ] },
    { key: 'speed', type: 'select', label: 'Pace', default: 'normal', choices: [
      { value: 'slow', label: 'Slow', desc: 'About nine seconds between numbers.' },
      { value: 'normal', label: 'Normal', desc: 'About seven seconds between numbers.' },
      { value: 'quick', label: 'Quick', desc: 'About five seconds between numbers.' },
    ] },
    { key: 'autoMark', type: 'boolean', label: 'Mark for me', desc: 'Called numbers on your card are marked for you. You still shout Bingo.', default: false },
    { key: 'board', type: 'boolean', label: 'List the called numbers', desc: 'A board shows every number called so far. Without it, you have to keep up.', default: false },
  ],
  rules: [
    'Two to eight players. Each card has 25 squares in five columns: B 1–15, I 16–30, N 31–45, G 46–60 and O 61–75. The middle square is free.',
    'Numbers are called one at a time in a random order: a ball rolls across the table for each one. Keep track yourself and tap a number on your card to mark it once it has been called. A number that has not been called is refused.',
    'The numbers called so far are not listed, so keep up. With List the called numbers on, a board shows all of them.',
    'Shout Bingo with the button as soon as your card has a full line across, down or diagonally. The table can choose another pattern: four corners, two lines, a big X, the frame around the edge, or the full card.',
    'With Two cards, everybody plays two at once. A number you mark is marked on both, and a Bingo on either card wins.',
    'The first valid Bingo wins and ends the game. A Bingo that is not complete is refused, so check your card first. Beside each name you can see how many squares that player still needs.',
    'Bots mark their cards and call Bingo as soon as they can. With Mark for me on, your called numbers are marked for you, but you still have to call Bingo yourself. If all 75 numbers are out, a card that is complete wins without a shout.',
  ],

  create(players, options, rng) {
    const g = engine.createGame(players, options, rng);
    return {
      view: (playerId) => engine.viewFor(g, playerId),
      // an account was deleted: its name is rewritten everywhere in the state
      scrub: (names, to) => scrubDeep([g, players], names, to),
      act: (playerId, action) => {
        try { return engine.applyAction(g, playerId, action); } catch (e) { return { ok: false, error: 'Invalid action' }; }
      },
      // the room's seat changed hands (a person left, or took the seat back): the engine follows the room's bot flag
      setSeatBot: (playerId, bot) => engine.setSeatBot(g, playerId, bot),
      awaiting: () => engine.awaiting(g),
      botAction: () => null, // bots act through the timer call below
      autoAction: () => engine.autoAction(g),
      autoDelayMs: () => engine.autoDelayMs(g),
      keepsAutoClock: () => engine.keepsAutoClock(g),
      isOver: () => g.phase === 'gameOver',
      results: () => engine.results(g),
    };
  },
};
