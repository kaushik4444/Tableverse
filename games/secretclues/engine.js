'use strict';
/**
 * Secret Clues: rules, hidden key and bots. Two teams (even and odd seats). One clue giver per team sees who owns each of the 25 words
 * and gives one word and a number; the guessers turn words over. All own words turned: the round is won. The trap word loses it.
 */
const { WORDS, TAGS, OWN_LINKS, ALIASES } = require('./words');
const { skillOf, slips, choose, pickOne } = require('../botSkill');
const pacing = require('../pacing');

const SIZE = 25, FIRST = 9, SECOND = 8;
const NEUTRAL = 2, TRAP = 3; // owners 0 and 1 are the teams
const CLUE_MAX = 16;
const teamOf = (seat) => seat % 2;

// ------------------------------------------------------------------ words
const stem = (w) => (w.length > 4 && w.endsWith('ies') ? w.slice(0, -3) + 'y' : w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w);
/** The forms a typed clue is looked up by: itself, its singular, without -ing or -ed, and the everyday word it stands for. */
function formsOf(clue) {
  const c = clue.toLowerCase();
  const out = new Map([[c, 1], [stem(c), 1]]);
  for (const end of ['ing', 'ed', 'er', 'y']) if (c.length > end.length + 2 && c.endsWith(end)) { const b = c.slice(0, -end.length); for (const f of [b, b + 'e', b.replace(/(.)\1$/, '$1')]) if (!out.has(f)) out.set(f, 0.85); }
  for (const f of [...out.keys()]) if (Object.hasOwn(ALIASES, f) && !out.has(ALIASES[f])) out.set(ALIASES[f], 0.9 * out.get(f));
  return out;
}
const STEP = [1, 0.94, 0.88, 0.8, 0.74, 0.68, 0.64];
const stepOf = (word, tag) => { const i = TAGS.get(word).findIndex((t) => t === tag || stem(t) === tag); return i < 0 ? 0 : i >= OWN_LINKS.get(word) ? 0.62 : STEP[i] || 0.62; };
/** How strongly a clue points at a board word, 0 to 1. */
function linkOf(clue, word, forms = formsOf(clue)) {
  let best = 0;
  for (const [f, w] of forms) {
    best = Math.max(best, w * stepOf(word, f));
    if (TAGS.has(f) && f !== word) { // the clue is itself one of our words: what the two have in common
      const shared = TAGS.get(f).filter((t) => TAGS.get(word).includes(t)).length;
      best = Math.max(best, 0.8 * w * stepOf(f, word), Math.min(0.5, 0.18 * shared) * w);
    }
  }
  if (best < 0.35 && clue.length >= 5) { // same beginning as something we know ("oceanic", "gardener")
    const head = clue.toLowerCase().slice(0, 5);
    if ([word, ...TAGS.get(word)].some((t) => t.startsWith(head))) best = 0.35;
  }
  return best;
}

/** The same between the game's own words and links, remembered: the bots ask for thousands of these. */
const known = new Map();
function link(clue, word) {
  const k = `${clue} ${word}`;
  if (!known.has(k)) known.set(k, linkOf(clue, word));
  return known.get(k);
}

/** What is wrong with a clue, in words, or null. The clue is one word that is not on the board and does not hold (or sit inside) a board word. */
function clueProblem(g, raw) {
  const c = String(raw || '').trim();
  if (!c) return 'Type one word as your clue';
  if (/\s/.test(c)) return 'A clue is one word only';
  if (c.length > CLUE_MAX) return `A clue has at most ${CLUE_MAX} letters`;
  if (!/^\p{L}[\p{L}\p{M}']*$/u.test(c)) return 'Use letters only in your clue';
  if (c.length < 2) return 'A clue needs at least two letters';
  const low = c.toLowerCase();
  for (const { w } of g.cells) {
    if (low === w || stem(low) === stem(w)) return `${w.toUpperCase()} is on the board, so it cannot be the clue`;
    if (low.includes(w)) return `That clue has ${w.toUpperCase()} in it, which is on the board`;
    if (low.length > 2 && w.includes(low)) return `That clue is part of ${w.toUpperCase()}, which is on the board`;
  }
  return null;
}

// ------------------------------------------------------------------ game
function shuffled(list, rng) { const a = [...list]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

function createGame(players, options, rng) {
  const o = options || {};
  const g = {
    seats: players.map((p) => ({ id: p.id, name: p.name, bot: p.bot === true })),
    bestOf: [1, 3, 5].includes(Number(o.rounds)) ? Number(o.rounds) : 3,
    rotate: o.givers !== 'fixed', round: 0, wins: [0, 0], first: Math.floor(rng() * 2), used: [], history: [], event: null, seq: 0, log: [],
  };
  newRound(g, rng);
  return g;
}
const seatsOf = (g, team) => g.seats.map((_, i) => i).filter((i) => teamOf(i) === team);
const giverOf = (g, team) => { const s = seatsOf(g, team); return s[g.rotate ? (g.round - 1) % s.length : 0]; };
const guessersOf = (g, team) => seatsOf(g, team).filter((i) => i !== giverOf(g, team));
const leftOf = (g, team) => g.cells.filter((c) => c.o === team && !c.up).length;
const say = (g, e) => { g.event = { ...e, seq: ++g.seq }; };
const TEAMS = ['Blue', 'Red'];
/** A line for the table's log: who (a seat, or null for the table) and what happened, in words. */
const note = (g, by, card, kind) => { g.log.push({ by: by === null ? 'Table' : g.seats[by].name, card, kind }); if (g.log.length > 80) g.log.shift(); };

function newRound(g, rng) {
  g.round++;
  const fresh = WORDS.filter((w) => !g.used.includes(w)); // no word comes back within one game
  const words = shuffled(fresh, rng).slice(0, SIZE);
  g.used.push(...words);
  const start = (g.first + g.round - 1) % 2;
  const owners = shuffled([...Array(FIRST).fill(start), ...Array(SECOND).fill(1 - start), TRAP, ...Array(SIZE - FIRST - SECOND - 1).fill(NEUTRAL)], rng);
  g.cells = words.map((w, i) => ({ w, o: owners[i], up: false }));
  g.starts = start; g.team = start; g.phase = 'clue'; g.clue = null; g.guesses = 0; g.marks = {}; g.clues = []; g.turnNo = 0; g.won = null; g.why = null;
  note(g, null, `Round ${g.round}: ${TEAMS[start]} starts with ${FIRST} words to find`, 'round');
}

function nextTeam(g) { g.team = 1 - g.team; g.phase = 'clue'; g.clue = null; g.guesses = 0; g.marks = {}; g.turnNo++; }

function endRound(g, team, why) {
  g.wins[team]++; g.won = team; g.why = why; g.marks = {};
  g.history.push({ team, why });
  note(g, null, `${TEAMS[team]} wins round ${g.round}: ${why === 'trap' ? `${TEAMS[1 - team]} turned over the trap` : 'all their words are found'}`, 'end');
  g.phase = g.wins[team] > g.bestOf / 2 ? 'gameOver' : 'roundEnd';
  pacing.hold(g, 1600);
}

function giveClue(g, seat, word, count, rng) {
  const problem = clueProblem(g, word);
  if (problem) return { ok: false, error: problem };
  const n = Number(count);
  if (!Number.isInteger(n) || n < 1 || n > 9) return { ok: false, error: 'Choose a number from 1 to 9' };
  g.clue = { w: String(word).trim().toLowerCase(), n, team: g.team, by: seat, hits: 0, row: [] };
  g.clues.push(g.clue);
  g.phase = 'guess'; g.guesses = 0; g.marks = {};
  // bots on a team with people do not turn words over for them: they mark what they would pick
  const mates = guessersOf(g, g.team);
  if (mates.some((i) => !g.seats[i].bot)) for (const i of mates) if (g.seats[i].bot) g.marks[i] = rankGuesses(g, rng).filter((x) => x.s >= 0.3).slice(0, n).map((x) => x.i);
  say(g, { type: 'clue', by: seat, team: g.team });
  note(g, seat, `gave the clue ${g.clue.w.toUpperCase()} for ${n}`, 'clue');
  pacing.holdLatest(g, 900);
  return { ok: true };
}

function reveal(g, seat, i) {
  const c = g.cells[i];
  if (!c || c.up) return { ok: false, error: 'That word is already turned over' };
  c.up = true; c.by = seat;
  for (const k of Object.keys(g.marks)) g.marks[k] = g.marks[k].filter((x) => x !== i);
  g.guesses++;
  const right = c.o === g.team;
  if (right) g.clue.hits++;
  g.clue.row.push(c.o);
  say(g, { type: 'reveal', by: seat, team: g.team, i, owner: c.o });
  note(g, seat, `turned over ${c.w.toUpperCase()}: ${c.o === TRAP ? 'the trap' : c.o === NEUTRAL ? 'nobody\'s word' : `a ${TEAMS[c.o]} word`}`, 'reveal');
  pacing.holdLatest(g, 1100);
  if (c.o === TRAP) { endRound(g, 1 - g.team, 'trap'); return { ok: true }; }
  for (const t of [g.team, 1 - g.team]) if (!leftOf(g, t)) { endRound(g, t, 'words'); return { ok: true }; }
  if (!right || g.guesses > g.clue.n) nextTeam(g);
  return { ok: true };
}

function applyAction(g, playerId, a, rng) {
  if (!a || typeof a !== 'object') return { ok: false, error: 'Invalid action' };
  if (playerId === null) { // the table itself, between rounds
    if (a.type !== 'continue' || g.phase !== 'roundEnd') return { ok: false, error: 'Nothing to continue' };
    newRound(g, rng);
    return { ok: true };
  }
  const seat = g.seats.findIndex((s) => s.id === playerId);
  if (seat < 0) return { ok: false, error: 'You are not at this table' };
  if (!awaitingSeats(g).includes(seat)) return { ok: false, error: 'It is not your turn' };
  if (g.phase === 'clue') return a.type === 'clue' ? giveClue(g, seat, a.word, a.count, rng) : { ok: false, error: 'Give your team a clue first' };
  if (a.type === 'mark') {
    if (!Number.isInteger(a.index) || !g.cells[a.index] || g.cells[a.index].up) return { ok: false, error: 'That word cannot be marked' };
    const mine = g.marks[seat] || [];
    g.marks[seat] = mine.includes(a.index) ? mine.filter((x) => x !== a.index) : [...mine, a.index].slice(-9);
    return { ok: true };
  }
  if (a.type === 'reveal') return Number.isInteger(a.index) ? reveal(g, seat, a.index) : { ok: false, error: 'Choose a word' };
  if (a.type === 'endTurn') { say(g, { type: 'pass', by: seat, team: g.team }); note(g, seat, 'stopped guessing', 'pass'); nextTeam(g); return { ok: true }; }
  return { ok: false, error: 'Unknown action' };
}

function awaitingSeats(g) {
  if (g.phase === 'clue') return [giverOf(g, g.team)];
  if (g.phase === 'guess') return guessersOf(g, g.team);
  return [];
}

// ------------------------------------------------------------------ bots
/** Every legal clue the links offer for this team, with the words it covers, best first. */
function botClue(g, rng) {
  const team = g.team, sk = skillOf(rng);
  const hidden = g.cells.filter((c) => !c.up);
  const own = hidden.filter((c) => c.o === team), rest = hidden.filter((c) => c.o !== team);
  const said = new Set(g.clues.filter((c) => c.team === team).map((c) => c.w));
  const cap = sk.reach >= 4 ? 2 : sk.reach === 1 ? 4 : 3; // how many words a bot dares to tie together
  const careless = slips(rng, 'blind'); // an easy bot sometimes forgets to look at the trap
  const seen = new Set(), list = [];
  // what our words make people think of, and (for a bot that thinks further) the other words of the game
  const ideas = own.flatMap((c) => TAGS.get(c.w)).concat(sk.reach >= 4 ? [] : WORDS);
  const plain = new Set(own.flatMap((c) => TAGS.get(c.w)));
  for (const t of ideas) {
    if (seen.has(t) || said.has(t)) continue;
    seen.add(t);
    const links = hidden.map((c) => ({ c, s: link(t, c.w) })).filter((x) => x.s >= 0.3);
    const good = links.filter((x) => x.c.o === team).length;
    if (!good || clueProblem(g, t)) continue;
    // think it through: how far would a guesser get before a wrong word, over a few unsteady readings of the clue
    const tries = Math.min(12, Math.max(4, Math.round(sk.look / 3)));
    for (let k = 1, before = 0; k <= Math.min(cap, good); k++) {
      let hits = 0, harm = 0;
      for (let j = 0; j < tries; j++) {
        const order = links.map((x) => ({ o: x.c.o, s: x.s + (rng() - 0.5) * 0.18 })).sort((a, b) => b.s - a.s);
        for (const x of order.slice(0, k)) {
          if (x.o === team) { hits++; continue; }
          harm += x.o === TRAP ? (careless ? 0.4 : 6) : x.o === NEUTRAL ? 0.15 : 0.7;
          break;
        }
      }
      const s = (hits - harm) / tries;
      if (k > 1 && s < before + 0.3) break;
      before = s;
      list.push({ word: t, count: k, s: s + links.filter((x) => x.c.o === team).slice(0, k).reduce((n, x) => n + x.s, 0) * 0.1 - (plain.has(t) ? 0 : 0.3) }); // a far-fetched clue has to be clearly better
    }
  }
  if (list.every((x) => x.s < 0.5)) list.length = 0;
  if (!list.length) { // nothing safe: point at one word as clearly as the board allows
    for (const c of own) for (const t of TAGS.get(c.w)) if (!clueProblem(g, t)) list.push({ word: t, count: 1, s: linkOf(t, c.w) - Math.max(0, ...rest.map((r) => linkOf(t, r.w) * (r.o === TRAP ? 2 : 1))) });
  }
  if (!list.length) list.push({ word: Object.keys(ALIASES).find((w) => !clueProblem(g, w)) || 'something', count: 1, s: 0 });
  const pick = choose(rng, list, (x) => x.s);
  return { type: 'clue', word: pick.word, count: pick.count };
}

/** The face-down words by how well they fit the clue, as this bot sees it: a weaker bot reads the links less steadily. */
function rankGuesses(g, rng, clue = g.clue) {
  const noise = 0.24 * skillOf(rng).hand, forms = formsOf(clue.w);
  return g.cells.map((c, i) => ({ i, c })).filter((x) => !x.c.up).map(({ i, c }) => { const s = linkOf(clue.w, c.w, forms); return { i, s: s ? s + (rng() - 0.5) * noise : 0 }; }).sort((a, b) => b.s - a.s);
}

function botGuess(g, rng) {
  const best = rankGuesses(g, rng)[0];
  if (g.guesses < g.clue.n) {
    if (best.s >= 0.3) return { type: 'reveal', index: best.i };
    // a clue nobody has heard of: one try at anything, then stop
    if (g.guesses === 0) return { type: 'reveal', index: pickOne(rng, g.cells.map((c, i) => i).filter((i) => !g.cells[i].up)) };
    return { type: 'endTurn' };
  }
  // the extra guess goes to an earlier clue that still has words to find, if one stands out
  const owed = g.clues.filter((c) => c.team === g.team && c !== g.clue && c.hits < c.n).pop();
  if (owed && !slips(rng)) { const old = rankGuesses(g, rng, owed)[0]; if (old && old.s >= 0.72) return { type: 'reveal', index: old.i }; }
  return { type: 'endTurn' };
}

function botAction(g, playerId, rng) { return g.phase === 'clue' ? botClue(g, rng) : botGuess(g, rng); }

// ------------------------------------------------------------------ view
function viewFor(g, playerId) {
  const me = g.seats.findIndex((s) => s.id === playerId);
  const done = g.phase === 'roundEnd' || g.phase === 'gameOver';
  const giver = me >= 0 && giverOf(g, teamOf(me)) === me;
  const key = done || giver; // only the two clue givers see who owns a face-down word; everybody does once the round is over
  const wait = awaitingSeats(g);
  return {
    phase: g.phase, round: g.round, rounds: g.bestOf, wins: [...g.wins], me, myTeam: me < 0 ? null : teamOf(me), giver, key,
    myTurn: me >= 0 && wait.includes(me), turn: wait.length ? wait[0] : null, team: g.team, starts: g.starts,
    batch: `${g.round}.${g.turnNo}.${g.guesses}`,
    players: g.seats.map((s, i) => ({ id: s.id, name: s.name, team: teamOf(i), giver: giverOf(g, teamOf(i)) === i })),
    cells: g.cells.map((c) => ({ w: c.w, up: c.up, ...(c.up || key ? { o: c.o } : {}) })),
    left: [leftOf(g, 0), leftOf(g, 1)],
    clue: g.clue && !done ? { w: g.clue.w, n: g.clue.n, team: g.clue.team, by: g.clue.by, guesses: g.guesses } : null,
    clues: g.clues.map((c) => ({ w: c.w, n: c.n, team: c.team, by: c.by, row: [...c.row] })),
    marks: me >= 0 && teamOf(me) === g.team ? Object.entries(g.marks).map(([seat, list]) => ({ seat: Number(seat), list: [...list] })) : [],
    event: g.event, won: g.won, why: g.why, log: g.log.slice(-60),
  };
}

function results(g) {
  if (g.phase !== 'gameOver') return null;
  return g.seats.map((_, i) => ({ score: g.wins[teamOf(i)], winner: teamOf(i) === g.won }));
}

module.exports = { createGame, applyAction, awaitingSeats, botAction, viewFor, results, clueProblem, linkOf, teamOf, giverOf, guessersOf, NEUTRAL, TRAP, CLUE_MAX };
