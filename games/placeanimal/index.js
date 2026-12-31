'use strict';
/** Name Place Animal Thing: the paper game Name, Place, Animal, Thing for 2 to 8 players, each on their own screen. */
const engine = require('./engine');
const pacing = require('../pacing');
const { SETS, BOX } = require('./words');
const { scrubDeep } = require('../scrub');
const { TIME_LIMIT_OPTION } = require('../common');

const list = (set) => SETS[set].boxes.map((b) => BOX[b]).join(', ') + '.';
const BOXES = { key: 'boxes', type: 'select', label: 'Boxes to fill', default: 'classic', choices: Object.keys(SETS).map((value) => ({ value, label: SETS[value].label, desc: list(value) })) };
const ROUNDS = { key: 'rounds', type: 'select', label: 'Rounds', default: '5', choices: [
  { value: '3', label: '3 rounds', desc: 'A quick game with three letters.' },
  { value: '5', label: '5 rounds', desc: 'Five letters. The usual game.' },
  { value: '8', label: '8 rounds', desc: 'Eight letters for a long evening.' },
  { value: '10', label: '10 rounds', desc: 'Ten letters. Bring a lot of words.' },
] };
const LETTERS = { key: 'letters', type: 'select', label: 'Letters', default: 'easy', choices: [
  { value: 'easy', label: 'Friendly letters', desc: 'Only letters that many words begin with.' },
  { value: 'all', label: 'Hard letters too', desc: 'Also E, I, J, K, N, O, U, V, W, Y and Z. Q and X never come.' },
] };
const TIME = { ...TIME_LIMIT_OPTION, label: 'Time to write', default: '90', choices: TIME_LIMIT_OPTION.choices.filter((c) => c.value !== '20').map((c) => (c.value === 'off'
  ? { ...c, label: 'No limit', desc: 'The round goes on until somebody calls stop or everybody is done.' }
  : { ...c, desc: 'When the time is up, the words you have written count.' })) };

module.exports = {
  id: 'placeanimal', name: 'Name Place Animal Thing', icon: '✏️', accent: '#0f8a5a',
  tagline: 'One letter, four empty boxes. Write a name, a place, an animal and a thing before somebody calls stop.',
  rules: [
    'Every round brings a new letter. Fill each of the four boxes on your own screen with a word that begins with it: a name, a place, an animal and a thing.',
    'The first player with all four boxes filled may call stop. Everybody else then has 8 seconds to finish. If you run out of ideas, say that is all you have and wait for the others.',
    'Then all answers are turned over. A word from the game\'s list always counts. Any other word counts only when more than half of the other players tap it to approve it. With two players, the other player must approve it. Everybody sees who voted for what, and a vote counts for everybody who wrote the same word.',
    'There is no hurry when you vote: the scores come as soon as everybody has pressed All checked, and at the latest after five minutes.',
    'A word nobody else has in that box scores 10. If two or more players wrote the same word, they score 5 each. An empty box, a wrong letter or a word the table turned down scores 0.',
    'After the last round the highest total wins. Players with the same total share the win.',
    'The host can choose other boxes (food, jobs, clothes, nature and more), the number of rounds, hard letters and the time to write.',
  ],
  seats: { min: 2, max: 8, default: 4 },
  stats: { kind: 'solo', bestLabel: 'Highest score', bestOf: (row) => row.score },
  options: [BOXES, ROUNDS, LETTERS, TIME],
  create(players, options, rng) {
    const g = engine.createGame(players, options, rng);
    const seatOf = (id) => g.seats.findIndex((s) => s.id === id);
    return {
      view: (playerId) => engine.viewFor(g, playerId),
      // answers are free text, so a deleted person's name leaves them too; the set and its boxes are the game's own words
      scrub: (names, to) => { scrubDeep([g.seats, g.answers, g.log, g.learned, players], names, to); },
      act: (playerId, action) => { try { return engine.applyAction(g, playerId, action, rng); } catch (e) { return { ok: false, error: 'Invalid action' }; } },
      awaiting: () => engine.awaitingSeats(g).map((i) => g.seats[i].id),
      botAction: (playerId) => engine.botAction(g, playerId, rng),
      botDelayMs: (playerId) => engine.botDelay(g, playerId, rng),
      // out of time: what the person has written counts as it is, and nobody writes for them
      timeoutAction: (playerId) => ({ type: 'endTurn', timeUp: engine.wroteSomething(g, seatOf(playerId)) }),
      // somebody who lost the connection keeps what they wrote and can come back to it; no bot writes in their boxes
      absentAction: () => ({ type: 'endTurn', timeUp: true }),
      // a paused table (or one nobody is watching) stops the writing time of the bots and the seconds after "stop"
      pauseClock: (now) => { if (!g.frozen) g.frozen = now; },
      resumeClock: (now) => { if (g.frozen) engine.shiftClock(g, now - g.frozen); g.frozen = 0; },
      holdMs: () => pacing.remaining(g),
      setPacingScale: (s) => pacing.setScale(g, s),
      // voting is not writing: the table gets five minutes to look at the answers, also when the time to write is short
      turnTimeFactor: () => { const s = Number((options || {}).timeLimit) || Number(TIME.default); return g.phase === 'check' ? Math.max(1, engine.CHECK_S / s) : 1; },
      /** Words people voted on since the last call (games never talk to the database; the server saves them). */
      takeWords: () => (g.learned || []).splice(0),
      autoAction: () => (g.phase === 'grace' ? { type: 'close' } : g.phase === 'roundEnd' ? { type: 'continue' } : null),
      autoDelayMs: () => (g.phase === 'grace' ? Math.max(60, g.graceEnd - Date.now()) : 0),
      isOver: () => g.phase === 'gameOver',
      results: () => engine.results(g),
    };
  },
};
