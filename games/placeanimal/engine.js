'use strict';
/**
 * Name Place Animal Thing: rules and bots. Every round has a letter; everybody fills four boxes with words that begin with it. The first with
 * all four may call stop, the others get a few more seconds, then the table checks the answers. A word from the game's list counts;
 * any other word counts only when more than half of the other players approve it, so random letters do not score.
 */
const { BOX, SETS, KNOWN, knows, suggestable, BY_LETTER, EASY_LETTERS, ALL_LETTERS, plain } = require('./words');
const { skillOf, pickOne } = require('../botSkill');
const pacing = require('../pacing');
const { randomUUID } = require('crypto');

const MAX = 24;          // letters in one answer
const GRACE_MS = 8000;   // after "stop"
const CHECK_S = 300;     // the least time to look at everybody's answers and vote, whatever the time to write is
const ALONE = 10, SHARED = 5;

/** What a person typed, made safe to keep and show: one line, no control or invisible direction signs, not too long. */
function clean(text) {
  if (typeof text !== 'string') return '';
  return [...text.normalize('NFC').replace(/[\p{Cc}\p{Cf}\p{Co}\p{Cn}\p{Cs}]/gu, ' ').replace(/(\p{M})\p{M}{2,}/gu, '$1').replace(/\s+/g, ' ').trimStart()].slice(0, MAX).join('');
}
const startsRight = (text, letter) => { const p = plain(text); return p.length > 1 && p[0].toUpperCase() === letter; };

function createGame(players, options, rng) {
  const o = options || {};
  const set = Object.hasOwn(SETS, o.boxes) ? o.boxes : 'classic';
  const g = {
    key: randomUUID().slice(0, 8), // names this game: a rematch at the same table is another one, so nothing written before comes back
    seats: players.map((p) => ({ id: p.id, name: p.name, bot: Boolean(p.bot), total: 0 })), set, boxes: SETS[set].boxes,
    rounds: [3, 5, 8, 10].includes(Number(o.rounds)) ? Number(o.rounds) : 5, round: 0, letters: [], learned: [], pool: o.letters === 'all' ? ALL_LETTERS : EASY_LETTERS,
    seq: 0, event: null, winners: [], log: [],
  };
  newRound(g, rng);
  return g;
}

const say = (g, e) => { g.event = { ...e, seq: ++g.seq }; };
/** A line for the table's log: who (a seat, or null for the table) and what happened, in words. */
const note = (g, by, card, kind) => { g.log.push({ by: by === null ? 'Table' : g.seats[by].name, card, kind }); if (g.log.length > 80) g.log.shift(); };

function newRound(g, rng) {
  g.round++;
  g.letter = pickOne(rng, g.pool.filter((l) => !g.letters.includes(l)));
  g.letters.push(g.letter);
  g.phase = 'write'; g.stopper = null; g.graceEnd = null;
  g.answers = g.seats.map(() => g.boxes.map(() => ''));
  g.done = g.seats.map(() => false);
  g.approvals = {}; // "seat.box" -> seats that approve it (only words that are not on the list need it)
  g.points = null;
  g.plans = {};  // seat -> what a bot will write and when
  g.judged = {}; // seat -> the answers a bot approves
  say(g, { type: 'letter' });
  note(g, null, `Round ${g.round}: the letter is ${g.letter}`, 'round');
}

const full = (g, seat) => g.answers[seat].every((a) => startsRight(a, g.letter));
const needed = (g) => Math.floor((g.seats.length - 1) / 2) + 1; // more than half of the others
/** Why an answer is worth nothing: 'blank', 'letter' or 'out' (the table turned it down), or null. */
function fault(g, seat, b) {
  const a = g.answers[seat][b];
  if (!plain(a)) return 'blank';
  if (!startsRight(a, g.letter)) return 'letter';
  // a word from the game's own list always counts; any other word needs more than half of the others to approve it
  if (knows(g.boxes[b], a)) return null;
  const yes = (g.approvals[`${seat}.${b}`] || []).length;
  return yes >= needed(g) ? null : 'out';
}

function toCheck(g) {
  g.phase = 'check'; g.graceEnd = null;
  g.done = g.seats.map(() => false);
  g.answers = g.answers.map((row) => row.map((a) => a.trim()));
  say(g, { type: 'check' });
  pacing.holdLatest(g, 1500);
}

function pointsOf(g) {
  return g.seats.map((_, s) => g.boxes.map((_b, b) => {
    if (fault(g, s, b)) return 0;
    const mine = plain(g.answers[s][b]);
    return g.seats.some((_o, t) => t !== s && !fault(g, t, b) && plain(g.answers[t][b]) === mine) ? SHARED : ALONE;
  }));
}

/** Words of this round that are not on the list and that people voted on, for the server's list of suggestions. Never who wrote or approved them. */
function noteWords(g) {
  const seen = new Set();
  g.answers.forEach((row, s) => row.forEach((text, b) => {
    const box = g.boxes[b], p = plain(text), k = `${box}.${p}`;
    if (g.seats[s].bot || seen.has(k) || !p || !startsRight(text, g.letter) || knows(box, text) || !suggestable(box, text)) return;
    seen.add(k);
    const people = (g.approvals[`${s}.${b}`] || []).filter((i) => !g.seats[i].bot).length;
    g.learned.push({ box, word: text.trim(), approved: !fault(g, s, b) && people > 0 });
  }));
}

function toScores(g) {
  g.points = pointsOf(g);
  noteWords(g);
  g.seats.forEach((s, i) => { const gain = g.points[i].reduce((n, x) => n + x, 0); s.total += gain; note(g, i, `scored ${gain} with ${g.letter}, ${s.total} in all`, 'score'); });
  if (g.round >= g.rounds) {
    const top = Math.max(...g.seats.map((s) => s.total));
    g.winners = g.seats.map((_, i) => i).filter((i) => g.seats[i].total === top);
    g.phase = 'gameOver'; say(g, { type: 'over' });
  } else { g.phase = 'roundEnd'; say(g, { type: 'scores' }); }
  pacing.hold(g, 1200);
}

function put(g, seat, list) {
  if (!Array.isArray(list) || list.length !== g.boxes.length) return false;
  g.answers[seat] = list.map(clean);
  return true;
}

function applyAction(g, playerId, a, rng) {
  if (!a || typeof a !== 'object') return { ok: false, error: 'Invalid action' };
  if (playerId === null) { // the table itself
    if (a.type === 'close' && g.phase === 'grace') { toCheck(g); return { ok: true }; }
    if (a.type === 'continue' && g.phase === 'roundEnd') { newRound(g, rng); return { ok: true }; }
    return { ok: false, error: 'Nothing to do' };
  }
  const seat = g.seats.findIndex((s) => s.id === playerId);
  if (seat < 0) return { ok: false, error: 'You are not at this table' };
  const writing = g.phase === 'write' || (g.phase === 'grace' && seat !== g.stopper);
  if (a.type === 'draft') { // sent while people type; one that arrives after the end changes nothing and is no mistake
    if (writing && a.round === g.round && !put(g, seat, a.answers)) return { ok: false, error: 'Invalid answers' };
    return { ok: true };
  }
  if (a.type === 'finish' || (a.type === 'endTurn' && g.phase === 'write')) {
    if (g.phase === 'grace') { if (writing && a.round === g.round) put(g, seat, a.answers); return { ok: true }; }
    if (g.phase !== 'write') return { ok: false, error: 'This round is already closed' };
    if (a.type === 'finish') { if (a.round !== g.round) return { ok: true }; if (!put(g, seat, a.answers)) return { ok: false, error: 'Invalid answers' }; }
    g.done[seat] = true;
    if (a.type === 'finish' && full(g, seat) && !g.done.every(Boolean)) {
      g.phase = 'grace'; g.stopper = seat; g.graceEnd = Date.now() + GRACE_MS;
      say(g, { type: 'stop', by: seat });
      note(g, seat, 'called stop', 'stop');
    } else if (g.done.every(Boolean)) toCheck(g);
    return { ok: true };
  }
  if (g.phase !== 'check') return { ok: false, error: 'There is nothing to check now' };
  if (a.type === 'approve') {
    const { seat: s, box: b } = a;
    if (!Number.isInteger(s) || !Number.isInteger(b) || !g.seats[s] || !g.boxes[b]) return { ok: false, error: 'Choose an answer' };
    if (s === seat) return { ok: false, error: 'You cannot approve your own answer' };
    const text = plain(g.answers[s][b]);
    if (!text || !startsRight(g.answers[s][b], g.letter)) return { ok: false, error: 'That answer scores nothing already' };
    if (knows(g.boxes[b], text)) return { ok: false, error: 'The game knows this word already' };
    // a vote is about the word: everybody who wrote the same word in this box gets it, except the voter
    const take = (g.approvals[`${s}.${b}`] || []).includes(seat);
    g.seats.forEach((_, t) => {
      if (t === seat || plain(g.answers[t][b]) !== text) return;
      const k = `${t}.${b}`, list = (g.approvals[k] || []).filter((x) => x !== seat);
      g.approvals[k] = take ? list : [...list, seat];
    });
    return { ok: true };
  }
  if (a.type === 'done' || a.type === 'endTurn') {
    g.done[seat] = true;
    if (g.done.every(Boolean)) toScores(g);
    return { ok: true };
  }
  return { ok: false, error: 'Unknown action' };
}

const awaitingSeats = (g) => (g.phase === 'write' || g.phase === 'check' ? g.seats.map((_, i) => i).filter((i) => !g.done[i]) : []);

// ------------------------------------------------------------------ bots
/** Words of these boxes are no answer for that box. A bot approves an unknown word only when it looks like a word. */
const CLASH = {
  name: ['animal', 'food', 'home'], place: ['animal', 'food', 'home', 'job', 'wear'], animal: ['place', 'thing', 'job', 'name', 'home'], thing: ['place', 'job', 'name', 'animal'], food: ['place', 'thing', 'job', 'name', 'wear'],
  job: ['place', 'animal', 'food', 'thing', 'home'], wear: ['animal', 'food', 'place', 'job', 'name'], play: ['animal', 'food', 'place', 'name', 'job'], nature: ['job', 'wear', 'name', 'home'], home: ['animal', 'place', 'job', 'name', 'play'],
};
function looksWrong(box, text) {
  const p = plain(text);
  if (knows(box, text)) return false;
  if (/(.)\1\1/u.test(p) || (/^[a-z]+$/.test(p) && (p.length < 2 || !/[aeiouy]/.test(p) || /[bcdfghjklmnpqrstvwxz]{6}/.test(p)))) return true; // keys hit at random
  return CLASH[box].some((other) => KNOWN[other].has(p));
}

/** A bot thinks of its words when the round opens for it, with gaps by skill, and writes them one after the other. */
function planOf(g, seat, rng) {
  if (g.plans[seat]) return g.plans[seat];
  const sk = skillOf(rng), slow = sk.reach >= 4 ? 11000 : sk.reach === 1 ? 6000 : 8000;
  let at = Date.now() + 3000;
  const steps = [];
  for (let b = 0; b < g.boxes.length; b++) {
    const words = BY_LETTER[g.boxes[b]][g.letter] || [];
    at += slow * (0.7 + rng() * 0.7);
    if (words.length && rng() > sk.forget * 0.7) steps.push({ b, at, word: pickOne(rng, words) });
  }
  return (g.plans[seat] = { steps, end: at + 1500 });
}

function botAction(g, playerId, rng) {
  const seat = g.seats.findIndex((s) => s.id === playerId);
  if (g.phase === 'write') {
    const plan = planOf(g, seat, rng), now = [...g.answers[seat]];
    const next = plan.steps.shift();
    if (!next) return { type: 'finish', round: g.round, answers: now };
    if (!plain(now[next.b])) now[next.b] = next.word;
    return { type: 'draft', round: g.round, answers: now };
  }
  if (!g.judged[seat]) {
    const blind = skillOf(rng).blind;
    g.judged[seat] = [];
    // a bot approves a word it does not know only when it looks like a word; it never approves a random string
    g.seats.forEach((_, s) => g.boxes.forEach((box, b) => {
      const text = g.answers[s][b];
      if (s === seat || !plain(text) || !startsRight(text, g.letter) || knows(box, text)) return;
      if (!looksWrong(box, text) && rng() >= blind) g.judged[seat].push({ s, b });
    }));
  }
  const next = g.judged[seat].shift();
  if (next && !(g.approvals[`${next.s}.${next.b}`] || []).includes(seat)) return { type: 'approve', seat: next.s, box: next.b };
  return { type: 'done' };
}
function botDelay(g, playerId, rng) {
  const seat = g.seats.findIndex((s) => s.id === playerId);
  if (g.phase !== 'write') return 1200 + rng() * 1600;
  const plan = planOf(g, seat, rng);
  return Math.max(80, (plan.steps.length ? plan.steps[0].at : plan.end) - Date.now());
}
/** Moves every planned moment by `ms`: the table was paused that long. */
function shiftClock(g, ms) {
  if (g.graceEnd) g.graceEnd += ms;
  for (const p of Object.values(g.plans)) { p.end += ms; for (const s of p.steps) s.at += ms; }
}
const wroteSomething = (g, seat) => g.answers[seat].some((a) => plain(a));

// ------------------------------------------------------------------ view
function viewFor(g, playerId) {
  const me = g.seats.findIndex((s) => s.id === playerId);
  const open = g.phase === 'write' || g.phase === 'grace'; // answers are secret until everybody has stopped writing
  const wait = awaitingSeats(g);
  return {
    phase: g.phase, key: g.key || '', round: g.round, rounds: g.rounds, letter: g.letter, letters: [...g.letters], boxes: g.boxes.map((b) => BOX[b]), max: MAX, me,
    myTurn: me >= 0 && wait.includes(me), batch: `${g.round}`,
    players: g.seats.map((s, i) => ({ id: s.id, name: s.name, total: s.total, done: g.done[i], filled: g.answers[i].filter((a) => plain(a)).length, ...(g.points ? { gain: g.points[i].reduce((n, x) => n + x, 0) } : {}) })),
    mine: me >= 0 && open ? [...g.answers[me]] : null,
    stopper: g.stopper, graceMs: g.phase === 'grace' ? Math.max(0, g.graceEnd - Date.now()) : null,
    needed: needed(g),
    sheet: open ? null : g.answers.map((row, s) => row.map((text, b) => {
      const yes = g.approvals[`${s}.${b}`] || [];
      return { text, fault: fault(g, s, b), known: knows(g.boxes[b], text), votes: yes.length, by: [...yes], mine: me >= 0 && yes.includes(me), ...(g.points ? { points: g.points[s][b] } : {}) };
    })),
    event: g.event, winners: [...g.winners], log: g.log.slice(-60),
  };
}

const results = (g) => (g.phase === 'gameOver' ? g.seats.map((s, i) => ({ score: s.total, winner: g.winners.includes(i) })) : null);

module.exports = { createGame, applyAction, awaitingSeats, botAction, botDelay, viewFor, results, clean, looksWrong, shiftClock, wroteSomething, GRACE_MS, CHECK_S, MAX };
