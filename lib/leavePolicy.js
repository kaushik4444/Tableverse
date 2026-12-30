'use strict';
const { startPlay, stopPlay } = require('./playTime');
/**
 * What leaving a running game means. Pure bookkeeping on the room; the server still does the seat changes.
 *
 *  - Other people still playing: the leaver is marked as penalised (room.forfeits). The loss is written only if the game
 *    finishes (db/matchRecord.js), so a rejoin can still cancel it.
 *  - The third leave of the same person in one game is final (room.finalForfeits): the penalty stays even if that person
 *    rejoins, and it is still written if the game is abandoned later. Rejoining is still allowed inside the window.
 *  - Playing only against bots: nothing is marked.
 *  - A second person leaves while a penalty from someone else is pending, even if nobody else is still human: the game is
 *    abandoned (room.abandoned). Nobody who is not final is penalised, and the people who stayed get no result.
 *    The flag lasts for the game.
 *
 * Returns what happened, for logging and tests: { penalised, abandoned }.
 */
const FINAL_LEAVE = 3; // the third leave of one person in one game

function ensureLeaveState(room) {
  if (!room.forfeits) room.forfeits = new Set();
  if (!room.leaveCounts) room.leaveCounts = new Map();
  if (!room.finalForfeits) room.finalForfeits = new Set();
}

/** A penalty pending for someone other than this player (their own pending penalty is not a reason to abandon). */
function pendingForOthers(room, playerId) {
  return [...room.forfeits].some((id) => id !== playerId);
}

function leaveRunningGame(room, playerId) {
  ensureLeaveState(room);
  room.leaveCounts.set(playerId, (room.leaveCounts.get(playerId) || 0) + 1);
  const count = room.leaveCounts.get(playerId);
  if (room.abandoned) return { penalised: false, abandoned: true }; // sticky for the game: nobody is penalised
  if (pendingForOthers(room, playerId)) {
    room.abandoned = true;
    if (count >= FINAL_LEAVE) room.finalForfeits.add(playerId);
    return { penalised: false, abandoned: true };
  }
  const othersPlaying = room.members.some((m) => !m.bot && m.id !== playerId);
  if (othersPlaying) {
    room.forfeits.add(playerId);
    if (count >= FINAL_LEAVE) room.finalForfeits.add(playerId);
    return { penalised: true, abandoned: false };
  }
  return { penalised: false, abandoned: false };
}

/** How many times this person has left this running game (rejoining does not reset it). */
function leaveCountOf(room, playerId) {
  return room.leaveCounts ? room.leaveCounts.get(playerId) || 0 : 0;
}

/**
 * What leaving the running game now would do for this person, for the leave prompt: 'counts' (a loss for the leaver),
 * 'abandons' (another person's penalty is pending, so leaving abandons the game and nobody is penalised) or 'abandoned'
 * (already abandoned: nothing counts). Mirrors leaveRunningGame, which must stay the single place that changes the state.
 */
function leaveStateOf(room, playerId) {
  if (room.abandoned) return 'abandoned';
  if (room.forfeits && pendingForOthers(room, playerId)) return 'abandons';
  return 'counts';
}

// ------------------------------------------------------------------ rejoin window
// A person who leaves a running game on purpose can take their seat back during a short window (REJOIN_GRACE_SECONDS,
// default 120, allowed 0 to 600). The window is a TOTAL of time away: it starts at the first departure with the full grace
// period, counts down only while the person is away, pauses when they take the seat back (what is left is kept), and
// counts again from that remainder when they leave again. Time spent playing never uses it up. When it runs out the bot
// keeps the seat for the rest of the game and the person may only watch. A network drop is not a departure and does not
// use this window (see server.js detachSocket).
const DEFAULT_REJOIN_SECONDS = 120;
const MAX_REJOIN_SECONDS = 600;

/** The rejoin window in milliseconds from the REJOIN_GRACE_SECONDS setting. Bad or missing values use the default. */
function rejoinGraceMs(raw) {
  const n = Number(raw);
  if (raw === undefined || raw === null || raw === '' || !Number.isFinite(n)) return DEFAULT_REJOIN_SECONDS * 1000;
  return Math.min(MAX_REJOIN_SECONDS, Math.max(0, Math.round(n))) * 1000;
}

/**
 * Starts (or resumes) this person's time away: the deadline is now plus what is left of their window. The first departure
 * gets the full grace period. Returns the deadline.
 */
function startRejoinWindow(room, playerId, now, graceMs) {
  if (!room.leaveRemaining) room.leaveRemaining = new Map();
  if (!room.leaveDeadlines) room.leaveDeadlines = new Map();
  if (!room.leaveRemaining.has(playerId)) room.leaveRemaining.set(playerId, graceMs);
  const deadline = now + room.leaveRemaining.get(playerId);
  room.leaveDeadlines.set(playerId, deadline);
  return deadline;
}

/**
 * Whether this person may take their own seat back now. The one rule the server uses:
 *  - the game must still be running and not abandoned (an abandoned game gives nobody a seat back);
 *  - the person must have left on purpose in this game (fails closed when there is no window);
 *  - the window must not have passed (the deadline itself is still in time).
 * Returns { seat, reason }. A refused person may still watch as a spectator.
 */
function rejoinDecision(room, playerId, now) {
  if (room.status !== 'playing') return { seat: false, reason: 'not-playing' };
  if (room.abandoned) return { seat: false, reason: 'abandoned' };
  const deadline = room.leaveDeadlines ? room.leaveDeadlines.get(playerId) : undefined;
  if (deadline === undefined) return { seat: false, reason: 'not-a-leaver' };
  if (now > deadline) return { seat: false, reason: 'expired' };
  return { seat: true, reason: 'in-time', deadline };
}

/**
 * A voluntary leave of a running game: the penalty bookkeeping, the play time stops, the person's window starts (only at
 * their first departure) and a bot takes the seat. Used by the server; the tests drive this same function.
 * `done`: the game is already over for this person (home in Ludo, out of chips in Poker). They keep their result, nothing is
 * counted against them, and their leaving never abandons the game for the others (room.leftDone, not room.leftEarly).
 */
function voluntaryLeave(room, member, now, graceMs, done = false) {
  if (!done) leaveRunningGame(room, member.id);
  stopPlay(room, member.id, now);
  const deadline = startRejoinWindow(room, member.id, now, graceMs);
  member.bot = true;
  const gone = done ? 'leftDone' : 'leftEarly';
  (room[gone] || (room[gone] = new Set())).add(member.id);
  return deadline;
}

/**
 * Taking the seat back inside the window: the bot gives it up, the pending leave penalty is removed (it was never written:
 * it is only recorded when the game ends), and play resumes. A final (third) leave keeps its penalty. Returns the decision;
 * the seat is untouched when refused.
 */
function reclaimSeat(room, member, now) {
  const decision = rejoinDecision(room, member.id, now);
  if (!decision.seat) return decision;
  // The window pauses now: keep what is left of it; the next departure counts from that remainder.
  if (!room.leaveRemaining) room.leaveRemaining = new Map();
  room.leaveRemaining.set(member.id, Math.max(0, decision.deadline - now));
  room.leaveDeadlines.delete(member.id);
  member.bot = false;
  if (room.leftDone) room.leftDone.delete(member.id);
  const final = Boolean(room.finalForfeits && room.finalForfeits.has(member.id));
  // A final (third) leaver stays in leftEarly and forfeits: the record still shows the leave.
  if (room.leftEarly && !final) room.leftEarly.delete(member.id);
  if (room.forfeits && !final) room.forfeits.delete(member.id);
  startPlay(room, member.id, now);
  return decision;
}

module.exports = { leaveRunningGame, leaveStateOf, leaveCountOf, FINAL_LEAVE, rejoinGraceMs, startRejoinWindow, rejoinDecision, voluntaryLeave, reclaimSeat, DEFAULT_REJOIN_SECONDS, MAX_REJOIN_SECONDS };
