'use strict';
/**
 * Bowling game engine: turn flow, validation, results and bots. Pure state, no server or clock except pacing.
 *
 * Each player bowls a full frame (one or two balls, three in the tenth) before the next seat; after the last seat the
 * frame number advances. Every roll is decided here from the private match seed (never sent to a client) through
 * model.roll; scoring comes from scoring.js.
 */
const model = require('./model');
const scoring = require('./scoring');
const pacing = require('../pacing');
const { slips, pickOne } = require('../botSkill');

const ROLL_MS = 1500; // the ball's travel before it reaches the pins; the client animates the same time
const SETTLE_MS = 700; // the pins settle and the score is read

/** How long a shot takes to play out on the client (ball travel, the last pin falling, a short pause). */
function playbackMs(shot) {
  const last = shot.fall.reduce((m, f) => Math.max(m, f.t), 0);
  return ROLL_MS + (shot.gutter ? 400 : last) + SETTLE_MS;
}

function createGame(players, { seed } = {}) {
  if (!Array.isArray(players) || players.length < 2 || players.length > 6) throw new Error('Bowling is for two to six players');
  if (seed === undefined || seed === null) throw new Error('A match seed is required');
  return {
    seed: String(seed), // private: never in a view
    players: players.map((p, i) => ({ id: p.id, name: p.name, seat: i })),
    rolls: players.map(() => []), // pins knocked down by each ball, per seat
    standing: players.map(() => model.ALL_PINS.slice()), // the rack in front of each seat
    turn: 0,
    seq: 0, // counts rolls; an action must carry the current value
    shot: null, // the last roll, public (what the client replays when seq changes)
    phase: 'playing',
    log: [],
    nextAction: null,
  };
}

const seatOf = (g, id) => g.players.findIndex((p) => p.id === id);

/** What the player to roll faces now: { frame, ball, standing } for the seat, or null when that seat is done. */
function nextFor(g, seat) {
  return scoring.nextBall(g.rolls[seat]);
}

function totals(g) {
  return g.rolls.map((r) => scoring.scorecard(r).total);
}

function applyAction(g, playerId, action) {
  if (!action || typeof action !== 'object' || Array.isArray(action)) return { ok: false, error: 'Invalid action' };
  if (g.phase !== 'playing') return { ok: false, error: 'The game is over' };
  const seat = seatOf(g, playerId);
  if (seat < 0) return { ok: false, error: 'Not a player at this table' };
  if (action.type !== 'roll') return { ok: false, error: 'Invalid action' };
  if (seat !== g.turn) return { ok: false, error: 'Not your turn' };
  // a roll names the shot it follows: a duplicate sent before the new state arrived must not roll again
  if (!Number.isInteger(action.seq) || action.seq !== g.seq) return { ok: false, error: 'The lane changed before your roll: roll again' };
  const input = model.cleanInput(action);
  if (!input) return { ok: false, error: 'Invalid roll' };

  const nb = nextFor(g, seat);
  if (!nb) return { ok: false, error: 'The game is over' };
  if (nb.standing === 10) g.standing[seat] = model.ALL_PINS.slice(); // a fresh rack
  const standing = g.standing[seat];
  if (standing.length !== nb.standing) return { ok: false, error: 'Invalid state' };

  const ballIndex = g.rolls[seat].length;
  const r = model.roll({ seed: g.seed, seat, frame: nb.frame, ball: ballIndex, standing, input });
  if (!r.ok) return { ok: false, error: 'Invalid roll' };

  const before = standing.slice();
  g.standing[seat] = standing.filter((p) => !r.pinsDown.includes(p));
  g.rolls[seat] = scoring.addRoll(g.rolls[seat], r.count);
  g.seq += 1;
  // A fresh rack: the first ball of a frame, or a ball after one that cleared the rack (a strike or spare in the tenth frame).
  // A miss leaves the rack standing, so the scoring walk's "10 standing" after a miss is not a fresh rack.
  const prev = g.shot && g.shot.seat === seat ? g.shot : null;
  const fresh = nb.ball === 1 || Boolean(prev && prev.count === prev.standing.length);
  g.shot = {
    seq: g.seq, seat, frame: nb.frame, ball: nb.ball, input, standing: before,
    pinsDown: r.pinsDown, count: r.count, gutter: r.gutter, fall: r.fall, entry: r.entry,
    strike: fresh && r.count === 10,
    spare: !fresh && r.count === before.length,
  };
  pacing.holdLatest(g, playbackMs(g.shot));

  const name = g.players[seat].name;
  g.log.push(
    g.shot.strike ? `${name}: strike!`
      : g.shot.spare ? `${name}: spare`
        : r.gutter ? `${name}: gutter ball`
          : r.count === 0 ? `${name}: missed all the pins`
            : `${name}: ${r.count} ${r.count === 1 ? 'pin' : 'pins'}`
  );

  // who rolls next: the same seat while its frame goes on, else the next seat; the game ends when the last seat is done
  const after = nextFor(g, seat);
  if (!after) {
    if (seat === g.players.length - 1) { g.phase = 'gameOver'; return { ok: true }; }
    g.turn = seat + 1;
  } else if (after.frame !== nb.frame) {
    g.turn = (seat + 1) % g.players.length;
  }
  return { ok: true };
}

function winnerSeats(g) {
  return scoring.winnersOf(totals(g));
}

/** One entry per seat: the score, whether the seat won (a shared win on a tie) and whether the whole game was a draw. */
function results(g) {
  const t = totals(g);
  const top = scoring.winnersOf(t);
  const draw = top.length === g.players.length; // everybody level (for two players, any tie)
  return g.players.map((p, i) => ({ score: t[i], winner: !draw && top.includes(i), draw }));
}

function viewFor(g, playerId) {
  const me = seatOf(g, playerId);
  const playing = g.phase === 'playing';
  const nb = playing ? nextFor(g, g.turn) : null;
  const rack = playing && nb ? (nb.standing === 10 ? model.ALL_PINS.slice() : g.standing[g.turn].slice()) : [];
  const done = g.phase === 'gameOver';
  const r = done ? results(g) : null;
  return {
    game: 'bowling',
    name: 'Bowling',
    phase: g.phase,
    players: g.players.map((p) => ({ id: p.id, name: p.name, seat: p.seat })),
    me,
    myTurn: playing && me >= 0 && me === g.turn,
    turn: g.turn,
    frame: nb ? nb.frame : null,
    ball: nb ? nb.ball : null,
    standing: rack,
    lane: { ...model.LANES.normal, pins: model.PIN_XY }, // public geometry, so the client draws and previews with the server's numbers
    timing: { rollMs: ROLL_MS, settleMs: SETTLE_MS },
    cards: g.rolls.map((rolls) => scoring.scorecard(rolls)),
    seq: g.seq,
    shot: g.shot,
    log: g.log.slice(-60).map((text) => ({ card: text })),
    winners: done ? r.map((x, i) => (x.winner ? i : -1)).filter((i) => i >= 0) : null,
    draw: done && r[0].draw,
  };
}

/** Random but legal input for a bot that slips. */
function sloppyInput(rng) {
  return {
    x: (rng() * 2 - 1) * 0.8,
    angle: (rng() * 2 - 1) * 0.3,
    power: 0.3 + rng() * 0.7,
    hook: (rng() * 2 - 1) * 0.5,
  };
}

/** A bot roll: aims like a good player, with a little human error, and sometimes slips (see games/botSkill.js). */
function botAction(g, seat, rng) {
  const nb = nextFor(g, seat);
  const standing = nb && nb.standing < 10 ? g.standing[seat] : model.ALL_PINS;
  const side = rng() < 0.5 ? -1 : 1;
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const g2 = () => { // a small gaussian from two draws
    const u = Math.max(rng(), 1e-12);
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rng());
  };
  let input;
  if (slips(rng)) input = sloppyInput(rng);
  else {
    const a = model.aimFor(standing, { side, power: pickOne(rng, [0.7, 0.75, 0.8]), hook: pickOne(rng, [0.2, 0.3, 0.35]) });
    input = {
      x: clamp(a.x + g2() * 0.09, -1, 1),
      angle: clamp(a.angle + g2() * 0.06, -1, 1),
      power: clamp(a.power + g2() * 0.07, 0, 1),
      hook: clamp(a.hook + g2() * 0.07, -1, 1),
    };
  }
  return { type: 'roll', ...input, seq: g.seq };
}

module.exports = { ROLL_MS, SETTLE_MS, playbackMs, createGame, applyAction, viewFor, results, winnerSeats, botAction, seatOf, nextFor, totals };
