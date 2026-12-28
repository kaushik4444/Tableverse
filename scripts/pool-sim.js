'use strict';
/** Plays Pool between bots and prints who wins and how long it takes:  node scripts/pool-sim.js [racks] [skillA] [skillB] */
const game = require('../games/pool');
const { withSkill } = require('../games/botSkill');
const n = Number(process.argv[2]) || 40, skills = [process.argv[3] || 'sharp', process.argv[4] || 'easy'];
let seed = 5; const rng = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const wins = [0, 0], shots = []; let slow = 0, fouls = 0, total = 0;
for (let i = 0; i < n; i++) {
  const engine = require('../games/pool/engine'), g = engine.createGame([{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }], { rng });
  while (g.phase === 'playing') {
    const t = performance.now(), a = engine.botAction(g, g.turn, withSkill(rng, skills[g.turn])); slow = Math.max(slow, performance.now() - t);
    const r = engine.applyAction(g, g.players[g.turn].id, a);
    if (!r.ok) throw new Error(r.error + JSON.stringify(a));
    total++; if (g.shot.foul) fouls++;
  }
  if (g.winner !== null) wins[g.winner]++;
  shots.push(g.shots);
}
void game;
console.log(`${skills.join(' v ')}: ${wins.join('-')} of ${n}; shots ${(total / n).toFixed(1)} a rack (most ${Math.max(...shots)}); fouls ${(100 * fouls / total).toFixed(0)}%; slowest thought ${slow.toFixed(0)} ms`);
