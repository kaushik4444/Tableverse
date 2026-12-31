'use strict';
/** Flup plugin: adapts the pure engine to the server's game interface. */
const engine = require('./engine');
const { scrubText } = require('../scrub');
const { TIME_LIMIT_OPTION } = require('../common');

module.exports = {
  id: 'colorclash',
  name: 'Flup',
  icon: '🎨',
  accent: '#e0533f',
  tagline: 'Match colours and numbers, play action cards wisely and be first to empty your hand.',
  seats: { min: 2, max: 8, default: 4 },
  stats: { kind: 'solo', bestLabel: 'Highest score', bestOf: (row) => row.score },
  options: [
    {
      key: 'mode',
      type: 'select',
      label: 'Cards',
      default: 'classic',
      choices: [
        { value: 'classic', label: 'Classic', desc: 'The usual 104 cards.' },
        { value: 'overload', label: 'Overload', desc: 'No mercy: 20 more cards (Freeze, Clear Out, Swap, Wild Take 6, Wild Take 10 and Wild Hunt), Take cards pile up, you draw until something fits, and whoever holds 25 cards is out of the round.' },
        { value: 'twosided', label: 'Two sides', desc: 'Every card has a day side and a night side. A Turn Over card turns them all over, and the night is harder.' },
      ],
    },
    { key: 'pile', type: 'boolean', label: 'Take cards pile up', default: false, desc: 'Answer a Take card with one as big or bigger. The amounts add up until somebody has no answer and draws them all. Always on in Overload.' },
    { key: 'keep', type: 'boolean', label: 'Keep drawing', default: false, desc: 'When you draw, you draw until a card fits instead of just one. Always on in Overload.' },
    { key: 'strict', type: 'boolean', label: 'Strict rules', default: false, desc: 'Wild Take 4 only when you hold no card of the colour in play. Call your last card or draw two. A last Take card is still drawn.' },
    {
      key: 'target',
      type: 'select',
      label: 'Game length',
      default: '200',
      choices: [
        { value: 'round', label: 'One round', desc: 'The first player to empty their hand wins.' },
        { value: '100', label: 'First to 100', desc: 'A short match over a few rounds.' },
        { value: '200', label: 'First to 200', desc: 'The usual match.' },
        { value: '300', label: 'First to 300', desc: 'A long match.' },
      ],
    },
    TIME_LIMIT_OPTION,
  ],
  rules: [
    'The deck has four colours (Ruby, Sun, Leaf and Sea) with the numbers 1 to 9, plus action cards and Wilds. Everyone starts with 7 cards. The top card of the discard pile starts the round.',
    'On your turn play one card that matches the top card by colour, by number or by action. Wild cards can always be played. If you cannot or do not want to play, draw one card: if it fits you may play it straight away, otherwise you keep it and the turn passes.',
    'Stop skips the next player. Flip turns the direction of play round (with two players it works like Stop). Take 2 makes the next player draw two cards and miss their turn. A Wild lets you choose the colour, and Wild Take 4 also makes the next player draw four and miss their turn.',
    'When you are down to one card, everyone at the table sees it.',
    'The first player to play their last card ends the round at once (a last Take 2 or Wild Take 4 makes nobody draw) and scores the points left in the other hands: a number counts its value, Stop, Flip and Take 2 count 20, and Wilds count 50. A new round starts with a new deal.',
    'Take cards pile up (an option, always on in Overload): instead of drawing you may play a Take card as big as the last one or bigger, in any colour. The amounts add up, and the first player who does not answer draws them all and misses the turn. A last Take card ends the round and nobody draws.',
    'Keep drawing (an option, always on in Overload): when you draw, you go on until a card fits. You may play that card or keep it.',
    'Overload adds 20 cards. Freeze: everybody else misses a turn and you go again. Clear Out: every other card of its colour leaves your hand with it. Swap: you change hands with a player you choose. Wild Take 6 and Wild Take 10 work like Wild Take 4. Wild Hunt: you choose a colour, and the next player draws until it turns up and misses the turn. Whoever holds 25 cards is out until the next round. The last player left wins the round, and each player who is out is worth 50 more points. Freeze, Clear Out and Swap count 20, the Wilds 50.',
    'Two sides uses 112 cards, each with a day side and a night side. You see the other side of your own cards in their corner. Turn Over turns every card over: the hands, the stock and the pile, and the number on its other side is the one to match. By day it plays like Classic. The night has its own colours (Plum, Amber, Lagoon and Rose): Take Five makes the next player draw five and miss their turn, Freeze makes everybody else miss a turn, and Wild Hunt makes the next player draw until your colour turns up. Turn Over again brings the day back. Only the side that is up counts for points; Turn Over, Take Five and Freeze count 20.',
    'Strict rules (an option): you may play Wild Take 4, or any other Wild that makes somebody draw, only when you hold no card of the colour in play. When you are about to have one card left, press One card, just before or right after you play. If the next move is made before you call it, you draw two cards. A last Take card is still drawn by the next player before the points are counted.',
    'If the stock is empty and nobody has played for two turns each, the round goes to the hand with the fewest points.',
    'The match ends when a player reaches the target score you chose (or after one round). The highest score wins; equal scores share the win.',
    'Flup is Tableverse\'s own game, made with our own cards, wording and artwork. It is not affiliated with, endorsed by or licensed by the publisher of any similar game.',
  ],

  create(players, options, rng) {
    const g = engine.createGame(players, options, rng);
    return {
      view: (playerId) => engine.viewFor(g, playerId),
      // an account was deleted: only the name fields and the log's text change. Cards, colours, ids, the options and the phase
      // keep their values, so a player called 'wild' or 'round' cannot rewrite a card kind or a rule
      scrub: (names, to) => {
        for (const p of [...g.players, ...players]) if (typeof p.name === 'string') p.name = scrubText(p.name, names, to);
        for (const entry of g.log) {
          entry.by = scrubText(entry.by, names, to);
          if (typeof entry.card === 'string') entry.card = scrubText(entry.card, names, to);
        }
      },
      act: (playerId, action) => {
        try { return engine.applyAction(g, playerId, action); } catch (e) { return { ok: false, error: 'Invalid action' }; }
      },
      awaiting: () => engine.awaiting(g),
      botAction: (playerId) => engine.botAction(g, playerId),
      botDelayMs: () => 1600 + g.rng() * 900,
      autoAction: () => (g.phase === 'roundEnd' ? { type: 'continue' } : null),
      isOver: () => g.phase === 'gameOver',
      results: () => engine.results(g),
    };
  },
};
