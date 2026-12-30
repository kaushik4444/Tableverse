'use strict';
/** Secret Clues: two teams, one-word clues, 25 words on the table. 4 to 8 players. Tableverse's own game, words and wording. */
const engine = require('./engine');
const pacing = require('../pacing');
const { scrubDeep, scrubText } = require('../scrub');
const { TIME_LIMIT_OPTION } = require('../common');

const ROUNDS = { key: 'rounds', type: 'select', label: 'Length', default: '3', choices: [
  { value: '1', label: 'One round', desc: 'A quick game: the first round decides it.' },
  { value: '3', label: 'Best of 3', desc: 'The first team to win two rounds wins the game.' },
  { value: '5', label: 'Best of 5', desc: 'The first team to win three rounds wins the game.' },
] };
const GIVERS = { key: 'givers', type: 'select', label: 'Clue giver', default: 'rotate', choices: [
  { value: 'rotate', label: 'Takes turns', desc: 'Every round the next player of each team gives the clues.' },
  { value: 'fixed', label: 'Stays the same', desc: 'The first player of each team gives the clues in every round.' },
] };

module.exports = {
  id: 'secretclues', name: 'Secret Clues', icon: '🕵️', accent: '#1d4ed8',
  tagline: 'Two teams, 25 words and one secret key. Give a one-word clue and hope your team thinks the way you do.',
  rules: [
    'Two teams share a board of 25 words. Players sitting in turn belong to different teams, so every second seat is on your side. With an odd number, one team has a player more. Each team has one clue giver; the others are guessers.',
    'Only the clue givers see the key: which words belong to which team, which belong to nobody, and which one is the trap. The team that starts has 9 words to find, the other team 8.',
    'The clue giver says one word and a number: how many of the team\'s words fit it. The clue may not be a word on the board, hold one, or be part of one.',
    'Guessers tap words to mark them, and everybody on the team sees the marks. Tap a marked word\'s Turn over button to reveal it. You may turn over one more word than the number, or stop earlier.',
    'Your own word: go on guessing. A word of nobody or of the other team ends your turn, and the other team keeps a word that was theirs.',
    'The first team with all its words turned over wins the round. Turn over the trap and the other team wins it at once.',
    'Win most of the rounds to win the game. The host can choose one round, best of 3 or best of 5, and whether clue givers take turns.',
    'Secret Clues is Tableverse\'s own game, made with our own words, wording and artwork. It is not affiliated with, endorsed by or licensed by the publisher of any similar game.',
  ],
  seats: { min: 4, max: 8, default: 4 },
  seatLabel: (i) => (i % 2 ? 'Red team' : 'Blue team'),
  stats: { kind: 'none', bestLabel: null, bestOf: null },
  options: [ROUNDS, GIVERS, TIME_LIMIT_OPTION],
  create(players, options, rng) {
    const g = engine.createGame(players, options, rng);
    return {
      view: (playerId) => engine.viewFor(g, playerId),
      // the words on the board are the game's own; only seat names and typed clues can hold a person's name
      scrub: (names, to) => { scrubDeep([g.seats, g.log, players], names, to); for (const c of g.clues) if (names.some((n) => String(n).toLowerCase() === c.w)) c.w = scrubText(c.w, [c.w], to); },
      act: (playerId, action) => { try { return engine.applyAction(g, playerId, action, rng); } catch (e) { return { ok: false, error: 'Invalid action' }; } },
      awaiting: () => engine.awaitingSeats(g).map((i) => g.seats[i].id),
      anyoneAnswers: () => g.phase === 'guess', // one guesser answers for the team, so a bot leaves it to the people on it
      botAction: (playerId) => engine.botAction(g, playerId, rng),
      timeoutAction: (playerId) => (g.phase === 'guess' ? { type: 'endTurn' } : engine.botAction(g, playerId, rng)),
      setSeatBot: (id, bot) => { const s = g.seats.find((x) => x.id === id); if (s) s.bot = bot === true; },
      turnTimeFactor: () => (g.phase === 'clue' ? 1.5 : 1), // finding one word for several others is the slow part
      botDelayMs: () => (g.phase === 'clue' ? 2600 : 1700) + rng() * 1200,
      holdMs: () => pacing.remaining(g),
      setPacingScale: (s) => pacing.setScale(g, s),
      autoAction: () => (g.phase === 'roundEnd' ? { type: 'continue' } : null),
      isOver: () => g.phase === 'gameOver',
      results: () => engine.results(g),
    };
  },
};
