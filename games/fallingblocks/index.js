'use strict';
/** Falling Blocks: adapts the pure versus rules to the server's game interface. Everybody builds at once; bots are timed by Bot speed. One player alone is a solo game. */
const engine = require('./engine');
const { scrubDeep } = require('../scrub');

const COLOURS = ['Blue', 'Red', 'Green', 'Gold'];

module.exports = {
  id: 'fallingblocks',
  name: 'Falling Blocks',
  icon: '🧱',
  accent: '#e17055',
  tagline: 'Drop the same blocks into your own well. Clear rows, send them to rivals, and be the last one still building.',
  seats: { min: 1, max: 4, default: 1 },
  seatLabel: (i) => COLOURS[i],
  // rows cleared is shown as the score; the stat is the most rows cleared in a game you won
  // the most rows cleared alone (a solo game, seats === 1); a versus game is not a comparable number,
  // and neither is a run at the steady speed, which never gets harder
  stats: { kind: 'none', bestLabel: 'Most rows cleared alone', bestOf: (row) => (row.seats === 1 && Number.isFinite(row.score) && (row.options || {}).speed !== 'steady' ? row.score : null) },
  options: [
    // no TIME_LIMIT_OPTION: everybody builds at once, so nobody waits for a turn. Bots are timed by Bot speed.
    { key: 'goal', type: 'select', label: 'Goal', default: 'last', choices: [
      { value: 'last', label: 'Last one building', desc: 'The last player still building wins. Alone, play on for as long as you can.' },
      { value: 'rows20', label: 'First to 20 rows', desc: 'A short race. Alone, clear 20 rows as fast as you can.' },
      { value: 'rows40', label: 'First to 40 rows', desc: 'A longer race. Alone, clear 40 rows as fast as you can.' },
    ] },
    { key: 'speed', type: 'select', label: 'Falling speed', default: 'rows', choices: [
      { value: 'rows', label: 'Faster with your rows', desc: 'Your blocks fall faster at 30, 60, 100 and 150 rows.' },
      { value: 'clock', label: 'Faster with time', desc: 'Everybody\'s blocks fall a little faster every half minute.' },
      { value: 'steady', label: 'Steady', desc: 'One row a second, all game.' },
    ] },
    { key: 'incoming', type: 'select', label: 'Rows sent to you', default: 'warn', choices: [
      { value: 'warn', label: 'Wait beside your well', desc: 'They come up when a block of yours locks without clearing a row. Each row you clear takes one away.' },
      { value: 'now', label: 'Arrive at once', desc: 'They come up the moment they are sent.' },
    ] },
    { key: 'combos', type: 'boolean', label: 'Combos send rows', desc: 'Clearing with three blocks in a row or more sends one to three extra rows.', default: false },
    { key: 'pace', type: 'select', label: 'Bot speed', default: 'slow', choices: [
      { value: 'slow', label: 'Slow', desc: 'Bots take a step about every 0.6 seconds.' },
      { value: 'normal', label: 'Normal', desc: 'Bots take a step about every 0.35 seconds.' },
      { value: 'quick', label: 'Quick', desc: 'Bots take a step about every 0.18 seconds.' },
    ] },
  ],
  rules: [
    'Two to four players, each with a 10 × 20 well. Everybody gets the same sequence of blocks, so it is down to play. Nobody waits for a turn, and everybody sees the other wells fall too.',
    'Playing alone, there is no one to send rows to. Your well is the whole game: it ends when a block cannot appear at the top, and your score is the rows you cleared. Choose a goal of 20 or 40 rows to play against the clock instead.',
    'Move a block left and right, turn it either way, lower it a row at a time, or drop it. On a phone, slide a finger on your well to move, tap to turn, drag down to lower, flick down to drop and swipe up to hold. On a keyboard use the arrows, Z and X to turn, Space to drop and C to hold.',
    'Hold sets a block aside for later, and brings it back when you need it. The first time you get the next block instead. You can do this once for each block that falls.',
    'A drop lands the block at once, and then it has 1.5 seconds to be moved or turned before it locks in place. Moving it off a ledge starts a fresh 1.5 seconds when it lands again. Drop again on a landed block to lock it straight away. When it locks, the next block starts falling.',
    'Blocks fall one row each second to start with, and faster as you clear rows: every 0.75 seconds from 30 rows cleared, 0.55 from 60, 0.4 from 100 and 0.25 from 150. With Faster with time they speed up every half minute for everybody, and with Steady they never do.',
    'A full row clears. Clearing two, three or four rows at once sends one, two or four grey rows to each of the others. Sent rows wait beside a well first, with their number. They come up when a block locks without clearing a row, and each row cleared takes one of them away. The table can also be set so they arrive at once.',
    'Points reward style: more for several rows at once, for a drop, and for a combo, which is clearing with one block after another. With Combos send rows, the third clear in a row sends one extra row, the fifth two and the seventh three.',
    'A block that cannot appear at the top of your well tops you out, and you are out. The last player still building wins. With a goal of 20 or 40 rows, the first to reach it wins at once.',
    'Bots play by the same rules: their blocks fall at the same speeds as everybody\'s, and lock the same way. Bot speed sets how quickly they move a block across.',
  ],

  create(players, options, rng) {
    const g = engine.createGame(players, options, rng);
    return {
      view: (playerId) => ({ ...engine.viewFor(g, playerId), endedEarly: g.endedEarly === true }),
      // an account was deleted: its name is rewritten everywhere in the state. Phase is kept, so a name cannot change it.
      // only the names are rewritten: piece letters and board cells are game data, and a name like "I" must not change them
      scrub: (names, to) => scrubDeep([g.players, players], names, to),
      act: (playerId, action) => {
        try { return engine.applyAction(g, playerId, action); } catch (e) { return { ok: false, error: 'Invalid action' }; }
      },
      awaiting: () => engine.awaiting(g),
      botAction: (playerId) => engine.botAction(g, playerId),
      botDelayMs: (playerId) => engine.botDelayMs(g, playerId),
      // the table's clock: blocks fall at the speed set by each player's rows, and bots drop when their time comes (see engine tick)
      autoAction: () => engine.autoAction(g),
      autoDelayMs: () => engine.autoDelayMs(g),
      syncBots: (ids) => engine.syncBots(g, ids),
      pauseClock: (now) => engine.pauseClock(g, now),
      resumeClock: (now) => engine.resumeClock(g, now),
      isDone: (id) => Boolean(g.out[g.players.findIndex((p) => p.id === id)]), // their blocks reached the top
      isOver: () => g.phase === 'gameOver',
      endEarly: () => { g.endedEarly = true; g.phase = 'gameOver'; }, // a solo player ended the game: it is over, like a finished one
      results: () => engine.results(g),
    };
  },
};
