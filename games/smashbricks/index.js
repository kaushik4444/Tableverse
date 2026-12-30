'use strict';
/** Smash Bricks: a ball, a bar and a wall, for one alone or up to four at the same time. The table is in engine.js, the board in public/games/smashbricks-rules.js. */
const engine = require('./engine');
const { scrubDeep } = require('../scrub');

module.exports = {
  id: 'smashbricks',
  name: 'Smash Bricks',
  icon: '🧱',
  accent: '#7a3aa8',
  tagline: 'Slide the bar, keep the ball up and knock down the wall before the others do.',
  seats: { min: 1, max: 4, default: 1 },
  // the best run alone; a versus game ends when the others go out, so its points say little
  stats: { kind: 'none', bestLabel: 'Most points alone', bestOf: (row) => (row.seats === 1 && Number.isFinite(row.score) && (row.options || {}).goal !== 'walls3' && (row.options || {}).goal !== 'walls5' ? row.score : null) },
  options: [
    // no TIME_LIMIT_OPTION: everybody plays at once, so nobody waits for a turn
    { key: 'goal', type: 'select', label: 'Goal', default: 'last', choices: [
      { value: 'last', label: 'Three lives', desc: 'The last one still playing wins. Alone, go for as many points as you can.' },
      { value: 'walls3', label: 'First to clear 3 walls', desc: 'A race. A lost ball costs time, not a life.' },
      { value: 'walls5', label: 'First to clear 5 walls', desc: 'A longer race. A lost ball costs time, not a life.' },
    ] },
    { key: 'stones', type: 'boolean', label: 'Send stones', desc: 'Twelve bricks with one return, or a whole wall, send a row of stones to everybody else.', default: true },
  ],
  rules: [
    'One to four players, each with their own wall, ball and bar. Everybody plays at the same time and gets the same walls.',
    'Slide a finger or the mouse anywhere on your board and the bar follows. Tap to let the ball go; if you wait, it goes by itself. With a keyboard, use the left and right arrow keys, and the space bar to let it go.',
    'Where the ball lands on the bar decides where it goes: off the middle it flies straight up, off an end it goes to that side. It gets a little faster with every return and with every wall.',
    'A brick counts 10 points, and more for each brick after it until the ball touches your bar again. A brick with a frame takes two hits. Clearing the wall counts 100, and a new one comes.',
    'Now and then a gift falls out of a brick. Catch it with the bar: a wider bar, two more balls, a slower ball, a ball that smashes straight through, or another life.',
    'Twelve bricks with one return, or a whole wall, send a row of grey stones to everybody else. It comes in at the top of their wall. A stone is smashed like any other brick.',
    'With three lives, a life is gone when your last ball falls past the bar. The last one still playing wins. In a race the first to clear the walls wins, and a lost ball only costs time.',
  ],
  create(players, options, rng) {
    const g = engine.createGame(players, options, rng), seatOf = (id) => g.players.findIndex((p) => p.id === id);
    return {
      view: (playerId) => ({ ...engine.viewFor(g, playerId), endedEarly: g.endedEarly === true }),
      scrub: (names, to) => scrubDeep([g.players, players, g.log], names, to),
      act: (playerId, action) => { try { return engine.applyAction(g, playerId, action); } catch (e) { return { ok: false, error: 'Invalid action' }; } },
      awaiting: () => [], // nobody is waited for: the boards run on the table's clock
      botAction: () => null,
      autoAction: () => engine.autoAction(g),
      autoDelayMs: () => engine.autoDelayMs(g),
      syncBots: (ids) => engine.syncBots(g, ids),
      pauseClock: (now) => engine.pauseClock(g, now),
      resumeClock: (now) => engine.resumeClock(g, now),
      isDone: (id) => { const i = seatOf(id); return i >= 0 && g.boards[i].out; },
      isOver: () => g.phase === 'gameOver',
      endEarly: () => { g.endedEarly = true; g.phase = 'gameOver'; }, // a player alone ended the run
      results: () => engine.results(g),
    };
  },
};
