'use strict';
/**
 * A cup: a small knockout for four to eight friends, two at a table, in a game that two people finish quickly. Pure rules: the draw, who
 * plays whom next, and who has won. With five, six or seven players the first round leaves some of them out: they go straight to round two.
 */
const GAMES = ['chess', 'carrom', 'pool', 'fourinarow', 'bowling'];
const MIN_PLAYERS = 4, MAX_PLAYERS = 8;
const ORDER = { 4: [0, 3, 1, 2], 8: [0, 7, 3, 4, 1, 6, 2, 5] }; // the first two places can only meet in the final; empty places never meet

/** Every match of the cup, in order: [{ round, slot, a, b, winner }]. `ids` are the players, already in a random order. */
function draw(ids) {
  if (ids.length < MIN_PLAYERS || ids.length > MAX_PLAYERS || new Set(ids).size !== ids.length) throw new Error('A cup has 4 to 8 different players');
  const size = ids.length === 4 ? 4 : 8, places = ORDER[size].map((i) => ids[i] || null);
  const matches = [];
  for (let n = size / 2, round = 1; n >= 1; n /= 2, round += 1) for (let slot = 0; slot < n; slot++) matches.push({ round, slot, a: round === 1 ? places[slot * 2] : null, b: round === 1 ? places[slot * 2 + 1] : null, winner: null });
  for (const m of matches.filter((x) => x.round === 1 && (!x.a || !x.b))) settle(matches, m, m.a || m.b); // nobody to play: through to round two
  return matches;
}

/** Records the winner of a match and puts them in the next one. Returns the changed matches. */
function settle(matches, m, winner) {
  if (m.winner || !winner || (winner !== m.a && winner !== m.b)) return [];
  m.winner = winner;
  const next = matches.find((x) => x.round === m.round + 1 && x.slot === Math.floor(m.slot / 2));
  if (!next) return [m];
  next[m.slot % 2 ? 'b' : 'a'] = winner;
  return [m, next];
}

const isBye = (m) => m.round === 1 && (!m.a || !m.b);
const finalOf = (matches) => matches.reduce((x, m) => (m.round > x.round ? m : x));
const champion = (matches) => finalOf(matches).winner;
/** The match this player should play now, or null (waiting for others, or out). */
const matchOf = (matches, id) => matches.find((m) => !m.winner && m.a && m.b && (m.a === id || m.b === id)) || null;
/** Whether the host may send this player through in this match: the other side is there, or can no longer come (an account that was deleted). */
function canSend(matches, m, id) {
  if (!m || m.decided || m.winner || (m.a !== id && m.b !== id)) return false;
  const slot = m.slot * 2 + (m.a === id ? 1 : 0), before = matches.find((x) => x.round === m.round - 1 && x.slot === slot);
  return Boolean((m.a && m.b) || m.round === 1 || (before && before.decided));
}
/** What to call a round, counted from the end. */
function roundName(round, rounds) { return round === rounds ? 'Final' : round === rounds - 1 ? 'Semi-final' : 'First round'; }

module.exports = { GAMES, MIN_PLAYERS, MAX_PLAYERS, draw, settle, isBye, champion, matchOf, canSend, roundName };
