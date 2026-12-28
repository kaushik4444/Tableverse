'use strict';
/** Plays Cup Pong between bots and prints who wins and how long it takes:  node scripts/cuppong-sim.js [games] [cups] [skill of each seat ...] */
const E = require('../games/cuppong/engine');
const { withSkill } = require('../games/botSkill');
const [n = '200', cups = '6', ...given] = process.argv.slice(2), skills = given.length ? given : ['fair', 'fair'];
let seed = 11; const rng = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const wins = skills.map(() => 0); let throws = 0, inn = 0, off = 0, extra = 0, slow = 0;
for (let i = 0; i < Number(n); i++) {
  const g = E.createGame(skills.map((s, k) => ({ id: `p${k}`, name: `P${k}` })), { cups: Number(cups), rng });
  while (g.phase === 'playing') {
    const s = E.thrower(g), t = performance.now(), a = E.botAction(g, withSkill(rng, skills[s])); slow = Math.max(slow, performance.now() - t);
    const r = E.applyAction(g, `p${s}`, a); if (!r.ok) throw new Error(r.error + JSON.stringify(a));
    if (a.type === 'throw') { throws++; if (g.shot.cup !== null) { inn++; if (g.shot.bounced) off++; } }
  }
  if (g.extra) extra++;
  E.results(g).forEach((r, k) => { if (r.winner) wins[k]++; });
}
console.log(`${skills.join(' v ')}, ${cups} cups: ${wins.join('-')} of ${n}; ${(throws / n).toFixed(1)} throws, ${(100 * inn / throws).toFixed(0)}% in, ${(100 * off / Math.max(1, inn)).toFixed(0)}% of those off the table; extra cups ${extra}; slowest thought ${slow.toFixed(0)} ms`);
