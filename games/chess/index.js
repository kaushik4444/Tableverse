'use strict';
/** Chess: two players, full rules (castling, en passant, promotion, draws). See rules.js and engine.js. */
const engine = require('./engine');
const { scrubText } = require('../scrub');
const { TIME_LIMIT_OPTION } = require('../common');

module.exports = {
  id: 'chess',
  name: 'Chess',
  icon: '♞',
  accent: '#8b5e3c',
  tagline: 'The classic game of two armies. Checkmate the king to win.',
  seats: { min: 2, max: 2, default: 2 },
  stats: { kind: 'none', bestLabel: null, bestOf: null },
  rules: [
    'Two players, White and Black. White moves first. Tap one of your pieces to see where it can go, then tap the square to move it.',
    'Every piece moves as in standard chess. You may castle, take en passant, and promote a pawn that reaches the last rank (you choose the piece).',
    'You may never leave your own king in check. Checkmate wins the game. Stalemate, insufficient material, 50 moves without a capture or pawn move, and threefold repetition are draws.',
    'You can resign at any time, or offer a draw: the other player accepts it, turns it down, or simply moves on. After a refusal you can offer again five moves later.',
    'With a chess clock each side has its own time for the whole game. It runs only on your own move and starts once both sides have moved. If yours runs out you lose, unless the other side has too little left to ever checkmate: then it is a draw.',
  ],
  options: [engine.COLOUR_OPTION, engine.CLOCK_OPTION, TIME_LIMIT_OPTION],
  create(players, options, rng) {
    const g = engine.createGame(players, options, rng);
    let bots = []; // the seats a bot plays now: a bot is asked to answer a draw offer, a person answers when they like
    const offered = () => (g.phase === 'playing' && g.offer !== null && bots.includes(players[1 - g.offer].id) ? players[1 - g.offer].id : null);
    const running = () => g.clock !== null && g.clock.since !== null;
    return {
      view: (playerId) => engine.viewFor(g, playerId),
      // only the name of each player record changes: ids (which seats and turns use), colours and the board keep their values
      scrub: (names, to) => { for (const p of [...g.players, ...players]) if (typeof p.name === 'string') p.name = scrubText(p.name, names, to); },
      act: (playerId, action) => {
        try { return engine.applyAction(g, playerId, action); } catch (e) { return { ok: false, error: 'Invalid action' }; }
      },
      awaiting: () => (g.phase === 'playing' ? [offered() || players[engine.turnSeat(g)].id] : []),
      syncBots: (ids) => { bots = ids; },
      botAction: (playerId) => engine.botAction(g, playerId),
      // short of time, the bot moves faster
      botDelayMs: () => Math.min(1200 + g.rng() * 600, running() ? engine.timeLeft(g, engine.turnSeat(g), Date.now()) / 20 : Infinity),
      // the game's own clock takes the place of the table's turn limit while it runs (server.js, ownClockMs)
      clockMs: () => (running() ? engine.timeLeft(g, engine.turnSeat(g), Date.now()) : null),
      pauseClock: (now) => engine.stopClock(g, now),
      resumeClock: (now) => engine.startClock(g, now),
      timeoutAction: (playerId) => (running() ? { type: 'flag', timeUp: true } : engine.botAction(g, playerId)),
      autoAction: () => null,
      isOver: () => g.phase === 'gameOver',
      results: () => g.players.map((_, i) => ({
        score: g.draw ? 0.5 : g.winner === i ? 1 : 0,
        winner: g.winner === i,
        draw: g.draw,
      })),
    };
  },
};
