'use strict';
/**
 * Bot skill, shared by the games. The host picks how well the bots at a table play (the `bots` option, added to every game that has
 * decisions by games/index.js). The skill travels on the table's random source: a game hands its rng to the helpers below and never
 * looks at the option itself.
 *
 * A weaker bot plays believable mistakes: now and then it takes its second or third choice, forgets a card or misses a threat. It never
 * throws a turn away with a move picked blindly, and it never plays an illegal move.
 */

const SKILLS = {
  //       slip: a lesser choice  reach: how far down its list  blind: misses a threat  forget: a seen card
  //       sudoku: a wrong digit  star: a wasted star (Silent Count)    hand: how unsteady an aim or a guess is (1 = usual)   look: shots it tries out
  easy:  { slip: 0.38, reach: 4, blind: 0.3, forget: 0.42, sudoku: 0.03, star: 0.04, hand: 1.6, look: 10 },
  fair:  { slip: 0.15, reach: 2, blind: 0.07, forget: 0.22, sudoku: 0.015, star: 0.02, hand: 1, look: 22 },
  sharp: { slip: 0.02, reach: 1, blind: 0, forget: 0.04, sudoku: 0.004, star: 0.005, hand: 0.45, look: 36 },
};
const DEFAULT_SKILL = 'fair';

const BOT_OPTION = {
  key: 'bots',
  type: 'select',
  label: 'Bot skill',
  default: DEFAULT_SKILL,
  noRules: true,
  choices: [
    { value: 'easy', label: 'Easy', desc: 'Bots miss things and make mistakes. Good for learning a game.' },
    { value: 'fair', label: 'Fair', desc: 'Bots play a decent game with the odd mistake.' },
    { value: 'sharp', label: 'Sharp', desc: 'Bots play as well as they can.' },
  ],
};

/** The same random source, carrying a skill for the bots that use it. */
function withSkill(rng, name) {
  const out = () => rng();
  out.skill = Object.hasOwn(SKILLS, name) ? SKILLS[name] : SKILLS[DEFAULT_SKILL];
  return out;
}
const skillOf = (rng) => (rng && rng.skill) || SKILLS[DEFAULT_SKILL];

/** True when the bot slips on this turn. `what` names the kind of slip in the table above. */
const slips = (rng, what = 'slip') => rng() < skillOf(rng)[what];
/** A random element of a non-empty list. */
const pickOne = (rng, list) => list[Math.floor(rng() * list.length)];

/** The best of `list` by `score` (ties at random), or, on a slip, one of the next best. */
function choose(rng, list, score) {
  const ranked = list.map((x) => ({ x, s: score(x) + rng() * 1e-6 })).sort((a, b) => b.s - a.s);
  if (ranked.length < 2 || !slips(rng)) return ranked[0].x;
  return ranked[1 + Math.floor(rng() * Math.min(skillOf(rng).reach, ranked.length - 1))].x;
}

module.exports = { SKILLS, DEFAULT_SKILL, BOT_OPTION, withSkill, skillOf, slips, pickOne, choose };
