'use strict';
/** Penalty Rows plugin: adapts the pure engine to the server's game interface. */
const engine = require('./engine');
const { scrubDeep } = require('../scrub');
const { TIME_LIMIT_OPTION } = require('../common');
const pacing = require('../pacing');

module.exports = {
  id: 'penaltyrows',
  name: 'Penalty Rows',
  icon: '🔢',
  accent: '#c2652a',
  tagline: 'Everyone plays a card at once. Squeeze it into a row, and avoid being the one who has to take it.',
  seats: { min: 2, max: engine.MAX_PLAYERS, default: 4 },
  // lowest total wins; the stored score is the negative total, so the profile shows the fewest penalty points as a positive number
  stats: { kind: 'solo', bestLabel: 'Fewest penalty points', bestOf: (row) => row.score, formatBest: (value) => String(-value) },
  options: [
    {
      key: 'target',
      type: 'select',
      label: 'Game length',
      default: 'standard',
      choices: [
        { value: 'short', label: 'Short', desc: 'The game ends when someone reaches 35 penalty points (20 with simple scoring).' },
        { value: 'standard', label: 'Standard', desc: 'The game ends when someone reaches 66 penalty points (35 with simple scoring).' },
        { value: 'long', label: 'Long', desc: 'The game ends when someone reaches 100 penalty points (50 with simple scoring).' },
        { value: 'countdown', label: 'Starting score 66', desc: 'Everyone starts with 66 points and penalty points are taken away. When someone reaches 0 the round is played out, then the game ends: every player who reached 0 loses, and the player with the most points left wins. If everyone reaches 0 in the same round, all of them lose and nobody wins.' },
      ],
    },
    {
      key: 'scoring',
      type: 'select',
      label: 'Scoring',
      default: 'standard',
      choices: [
        { value: 'standard', label: 'Standard', desc: 'Each card is worth 1 to 6 penalty points, as in the rules.' },
        { value: 'simple', label: 'Simple', desc: 'Every card is worth 1 penalty point. The totals grow more slowly, so the game is shorter.' },
      ],
    },
    {
      key: 'rowSize',
      type: 'select',
      label: 'Cards per row',
      default: '5',
      choices: [
        { value: '4', label: 'Four', desc: 'A row is full at four cards. The fifth card to a full row takes the row.' },
        { value: '5', label: 'Five', desc: 'The classic game: a row is full at five cards, and the sixth takes it.' },
        { value: '6', label: 'Six', desc: 'A row is full at six cards. The seventh card to a full row takes it.' },
      ],
    },
    {
      key: 'rows',
      type: 'select',
      label: 'Rows on the table',
      default: '4',
      choices: [
        { value: '3', label: 'Three', desc: 'A tighter table: fewer places for your cards, so rows fill up fast.' },
        { value: '4', label: 'Four', desc: 'The classic game.' },
      ],
    },
    {
      key: 'deck',
      type: 'select',
      label: 'The deck',
      default: 'full',
      choices: [
        { value: 'full', label: '1 to 104', desc: 'The classic game: many numbers are left out of the round, so you never know what is coming.' },
        { value: 'tight', label: 'Only what is dealt', desc: 'Just the numbers from 1 up to the number of cards dealt. Every one of them is in play, so you can work out who holds what.' },
      ],
    },
    {
      key: 'golden',
      type: 'boolean',
      label: 'Golden cards',
      default: false,
      desc: '13, 26, 39 and so on up to 104 are golden: each takes 3 penalty points away from whoever takes its row.',
    },
    {
      key: 'hand',
      type: 'select',
      label: 'Cards in hand',
      default: '10',
      choices: [
        { value: '6', label: '6 cards', desc: 'Short rounds: six turns each.' },
        { value: '8', label: '8 cards', desc: 'Eight turns each.' },
        { value: '10', label: '10 cards', desc: 'The classic game: ten turns each.' },
      ],
    },
    {
      key: 'lowCard',
      type: 'select',
      label: 'Card below every row',
      default: 'choose',
      choices: [
        { value: 'choose', label: 'You choose', desc: 'The player whose card fits no row takes the row they pick.' },
        { value: 'cheapest', label: 'Cheapest row', desc: 'The row with the fewest penalty points is taken automatically.' },
      ],
    },
    {
      key: 'pace',
      type: 'select',
      label: 'Pace',
      default: 'slow',
      choices: [
        { value: 'slow', label: 'Slow', desc: 'Each card and each row taken stays on the table long enough to follow who played what.' },
        { value: 'relaxed', label: 'Relaxed', desc: 'Each card stays on the table long enough to read it.' },
        { value: 'normal', label: 'Normal', desc: 'A quicker table: cards stay on the table for less time.' },
        { value: 'quick', label: 'Quick', desc: 'The shortest pauses between the cards.' },
      ],
    },
    {
      key: 'special',
      type: 'select',
      label: 'Special bomb',
      default: 'none',
      choices: [
        { value: 'none', label: 'None', desc: 'The classic game: no special card.' },
        { value: 'parity', label: 'Parity bomb', desc: 'A marker sits next to one row and shows even or odd. Only cards of that side may go into its row. When anyone takes a row, the marker moves next to the row whose last card is lowest.' },
        { value: 'hopping', label: 'Hopping bomb', desc: 'A marker sits on one row. Each card played onto that row makes the marker jump to the other row whose last card is lowest. If the marker lands on a row that is already full, that row is taken too.' },
      ],
    },
    TIME_LIMIT_OPTION,
  ],
  rules: [
    'Goal: finish with the fewest penalty points. Every card has penalty points: 1, plus 1 for a multiple of 5, plus 1 more for a multiple of 10, and 4 more for a multiple of 11 (so 55 is worth 6 and 11 is worth 5). Penalty points are paid out when you take a row.',
    'Setup: four cards are turned face up to start four rows. Each player is dealt a hand (10 cards by default). Every turn, all players secretly pick one card from their hand. When everyone has picked, the cards are shown and played one at a time from the lowest number to the highest.',
    'Placing a card: a card goes onto the row whose last card is the highest number still lower than it. A row is full at five cards by default (four or six under Cards per row). If a full row is the one your card would go onto, you take that whole row as penalty points, and your card starts a new row.',
    'Below every row: if your card is lower than the last card of every row, it fits nowhere. You then take one row of your choice (with the Cheapest row option the game chooses the row with the fewest penalty points for you). Your card starts that row.',
    'Scoring a round: when everyone has played their hand, the penalty points each player took are added to their total. A new round is dealt until someone reaches the game-length target: 66 by default (35 with simple scoring), or as set under Game length.',
    'Winning: the lowest total wins, and equal totals share the win. With Starting score 66 everyone starts with 66 points instead, and penalty points are taken away. When someone reaches 0 the round is played out, then the game ends: every player who reached 0 loses, and the player with the most points left wins. If two or more reach 0 together, they all lose; if everyone reaches 0, nobody wins.',
    'The table options change these numbers: how many rows there are (three or four), the deck (1 to 104, or only as many numbers as are dealt), cards in hand, cards per row, scoring (simple scoring gives every card 1 point), game length, what happens to a card below every row, and pace (how long each card stays on the table).',
    'Special bomb (table option): with Parity bomb, a marker next to one row shows odd or even (whatever its last card was when the marker came to it), and only cards of that side may go into it (a card that may go nowhere else but that row on the wrong side fits no row); when anyone takes a row, the marker moves next to the row whose last card is lowest. With Hopping bomb, a marker sits on a row and jumps to the other row with the lowest last card whenever a card is played onto it or its row is taken; a row the marker lands on with too many cards is taken too, and that can chain. The marker takes one card slot in its row, so with five cards per row, four numbered cards plus the marker make a full row. In a chain, the last card stays on the row, and the player whose card caused the chain takes the other cards.',
    'Golden cards (table option): 13, 26, 39, 52, 65, 78, 91 and 104 are golden. A golden card takes 3 penalty points away from the player who takes its row, so some rows are worth having.',
    'Penalty Rows is Tableverse\'s own game, made with our own cards, wording and artwork. It is not affiliated with, endorsed by or licensed by the publisher of any similar game.',
  ],

  create(players, options, rng) {
    const g = engine.createGame(players, options, rng);
    return {
      view: (playerId) => engine.viewFor(g, playerId),
      scrub: (names, to) => {
        // phase and the bomb setting are internal enums, never names: a player called 'parity' or 'hopping' must not overwrite them
        // event and log kinds ('take', 'place', ...) are internal too: a player called 'chain' must not rename them
        const keep = { phase: g.phase, special: g.special, optionSpecial: g.options && g.options.special,
          kinds: g.lastTurn.map((e) => e.kind), logKinds: g.log.map((l) => l.kind) };
        scrubDeep([g, players], names, to);
        g.phase = keep.phase; g.special = keep.special;
        if (g.options) g.options.special = keep.optionSpecial;
        g.lastTurn.forEach((e, i) => { e.kind = keep.kinds[i]; });
        g.log.forEach((l, i) => { l.kind = keep.logKinds[i]; });
      },
      act: (playerId, action) => {
        try { return engine.applyAction(g, playerId, action); } catch (e) { return { ok: false, error: 'Invalid action' }; }
      },
      awaiting: () => engine.awaiting(g),
      botAction: (playerId) => engine.botAction(g, playerId),
      forcedPlay: () => engine.forcedPlay(g),
      // lets the table show the played cards before the next turn is asked for
      stamp: () => g.seq, // a number that changes once per finished turn (the server compares stamps with !==)
      botDelayMs: () => 1500 + g.rng() * 900,
      holdMs: () => pacing.remaining(g), // the time the table needs to show the cards played (games/pacing.js)
      setPacingScale: (scale) => pacing.setScale(g, scale),
      autoAction: () => (g.phase === 'roundEnd' ? { type: 'continue' } : null),
      isOver: () => g.phase === 'gameOver',
      results: () => engine.results(g),
    };
  },
};
