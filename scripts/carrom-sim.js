'use strict';
/**
 * Plays Carrom games between bots and prints how they go, so the physics (public/games/carrom-physics.js) and the bot's hand
 * (games/carrom/engine.js) can be tuned and checked.  node scripts/carrom-sim.js [games per pair]
 */
const E = require('../games/carrom/engine');
const { withSkill } = require('../games/botSkill');

const N = Number(process.argv[2]) || 20;
const random = (a) => () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const pct = (n, d) => `${Math.round((100 * n) / (d || 1))}%`;

for (const [white, black] of [['easy', 'easy'], ['fair', 'fair'], ['sharp', 'sharp'], ['fair', 'easy'], ['sharp', 'fair']]) {
  const total = { wins: 0, draws: 0, shots: 0, scored: 0, coins: 0, fouls: 0, think: 0, slow: 0, run: 0 };
  for (let i = 0; i < N; i++) {
    const rng = random(1000 + i), hands = [withSkill(rng, white), withSkill(rng, black)];
    const g = E.createGame([{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }]);
    g.turn = i % 2; // each side breaks half of the games
    while (g.phase === 'playing') {
      const seat = g.turn, t0 = performance.now(), a = E.botAction(g, seat, hands[seat]), ms = performance.now() - t0;
      total.think += ms; total.slow = Math.max(total.slow, ms);
      E.applyAction(g, g.players[seat].id, a);
      if (!g.shot) break;
      total.shots++; total.run += g.shot.keyframes[g.shot.keyframes.length - 1].t;
      if (g.shot.scored) total.scored++;
      total.coins += g.shot.scored; if (g.shot.foul) total.fouls++;
    }
    if (g.draw) total.draws++; else if (g.winner === 'w') total.wins++;
  }
  console.log(`${white} v ${black}: first wins ${pct(total.wins, N)}, draws ${total.draws}, ${Math.round(total.shots / N)} shots a game, scoring shots ${pct(total.scored, total.shots)}, fouls ${pct(total.fouls, total.shots)}, a shot runs ${(total.run / total.shots).toFixed(1)}s, thinking ${(total.think / total.shots).toFixed(0)}ms (longest ${total.slow.toFixed(0)}ms)`);
}
