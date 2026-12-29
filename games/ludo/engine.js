'use strict';
const { choose } = require('../botSkill');
// Ludo — pure rules engine (no I/O, no timers).
// 2-6 players, 4 tokens each. Roll a 6 to bring a token out; move clockwise around the board,
// send opponents back to their yard by landing on them (not on safe squares), then climb your home column
// by exact count. First to get all 4 tokens home wins.
//
// Geometry depends on the number of players (see GEOMETRY below). A token enters on its colour's start square,
// walks all the ring squares except the one just before its start (the last of them is the one before its home
// column), then climbs five home-column squares and reaches home.
//
// Options: `start` 'two' plays with two tokens each, 'out' begins with one token already on its start square. `teams` (four players)
// makes partners of the players who sit opposite each other: they never send each other back, a player whose own tokens are all home
// moves the partner's tokens with their rolls, and the pair wins when all its tokens are home.

const pacing = require('../pacing');
const BOARD = require('./board');
// Milliseconds the clients take to walk a token one square, to send a captured token home, and the pause after (public/games/ludo.js)
// roll: the die is on show before a bot moves; noMove: a roll that passes the turn stays readable before the next player rolls
const WALK = { step: 400, capture: 800, settle: 1300, roll: 1000, noMove: 2600 };
const TOKENS = 4;
const HOME_COL = 5; // squares in each home column
// Board shapes. 'square' is the classic cross board for 2-4 players: a ring of 52 squares, the seats at 13-square
// spacing. 'hex' is the six-arm board for 5-6 players: a ring of 60 squares around six arms.
// Star (safe) squares are the seat starts plus the square eight steps after a start on the cross, or on the six-arm
// board the start and the notch between two arms. Ring positions are counted from the seat's own start square.
const GEOMETRY = {
  square: { track: 52, lap: 51, starts: [0, 13, 26, 39], safe: [0, 8, 13, 21, 26, 34, 39, 47] },
  // Six arms, as on the reference board: each arm is a block of 10 ring squares (its left side outwards, the tip,
  // its right side inwards, then the notch to the next arm). A seat starts on the middle of its own arm's tip.
  hex: { track: BOARD.TRACK, lap: BOARD.TRACK - 1, starts: BOARD.STARTS, safe: [...BOARD.SAFE] }, // the six-arm board, see board.js
};
// Lookup with the safe squares as a Set. Built once per shape; never sent to clients.
const GEO_CACHE = {};
function geometryFor(n) {
  const key = n >= 5 ? 'hex' : 'square';
  if (!GEO_CACHE[key]) { const d = GEOMETRY[key]; GEO_CACHE[key] = Object.assign({}, d, { finished: d.lap + HOME_COL, safe: new Set(d.safe) }); }
  return GEO_CACHE[key];
}
// The 4-player board, kept under the old names for the tests and any code that imports them.
const TRACK = GEOMETRY.square.track; // squares on the shared ring
const LAP = GEOMETRY.square.lap; // squares a token walks on the ring (internal positions 0..lap-1)
const FINISHED = LAP + HOME_COL; // 56: token is home
const STARTS = GEOMETRY.square.starts; // ring square where each board seat enters
const SAFE = new Set(GEOMETRY.square.safe);
const SEAT_COLORS = ['🔴', '🟢', '🟡', '🔵', '🟠', '🟣']; // seats clockwise from the top-left; the 5th and 6th seats are the last two arms of the six-arm board
const COLORS = SEAT_COLORS;
// Which board seats are used for n players. Two players sit opposite each other, as on a real board.
const SEATS_FOR = { 2: [0, 2], 3: [0, 1, 2], 4: [0, 1, 2, 3], 5: [0, 1, 2, 3, 4], 6: [0, 1, 2, 3, 4, 5] };

function indexOf(g, id) { return g.players.findIndex((p) => p.id === id); }
function bump(g) { g.version++; }
function emit(g, ev) { g.seq++; g.event = Object.assign({ seq: g.seq }, ev); }

const teamOf = (g, i) => (g.teams ? i % 2 : i);
const partnerOf = (g, i) => (g.teams ? (i + 2) % 4 : -1);
const allHome = (g, i) => g.tokens[i].every((x) => x === g.geo.finished);
/** Whose tokens this player moves: their own, or in a team, once those are all home, the partner's. */
const moverFor = (g, i) => (g.teams && allHome(g, i) ? partnerOf(g, i) : i);

function absPos(g, playerIdx, p) {
  // absolute ring square for a token at internal track position p (0..lap-1)
  return (g.geo.starts[g.players[playerIdx].seat] + p) % g.geo.track;
}

function newPosFor(g, playerIdx, p, dice) {
  // internal position after moving a token at `p` by `dice`, or null if illegal
  const { lap, finished } = g.geo;
  if (p === -1) {
    // in home: only a 6 brings a token out to the start square
    return dice === 6 ? 0 : null;
  }
  if (p >= 0 && p <= lap - 1) {
    const np = p + dice;
    if (np <= lap - 1) return np;
    const excess = np - lap; // squares past the last ring square: into the home column
    if (excess < HOME_COL) return lap + excess;
    if (excess === HOME_COL) return finished; // exactly home
    return null; // overshot the finish: exact count needed
  }
  if (p >= lap && p < finished) {
    const np = p + dice;
    if (np <= finished) return np; // further up the home column, or exactly home
    return null; // overshot: exact count needed
  }
  return null; // already finished
}

function legalMoves(g, playerIdx) {
  const dice = g.dice;
  if (dice === null) return [];
  const out = [], owner = moverFor(g, playerIdx), { lap } = g.geo, intoHome = new Set();
  for (let t = 0; t < g.count; t++) {
    const from = g.tokens[owner][t];
    const np = newPosFor(g, owner, from, dice);
    if (np === null) continue;
    out.push({ token: t, to: np });
    if (from >= 0 && from < lap && np >= lap) intoHome.add(t);
  }
  // Capture first: no token turns into its home column until its player has captured. If that leaves no other move, the rule is waived, so nobody is stuck.
  if (g.killToHome && !g.kills[owner] && out.some((m) => !intoHome.has(m.token))) return out.filter((m) => !intoHome.has(m.token));
  return out;
}

/**
 * When the roll leaves exactly one possible move (tokens that stand on the same square and would land on the same
 * square count as one), the server plays it. Returns { playerId, action } or null.
 */
function forcedPlay(g) {
  if (g.phase !== 'moving') return null;
  const who = g.turn;
  const moves = legalMoves(g, who);
  if (!moves.length) return null;
  const distinct = new Set(moves.map((m) => g.tokens[moverFor(g, who)][m.token] + '>' + m.to));
  if (distinct.size !== 1) return null;
  return { playerId: g.players[who].id, action: { type: 'move', token: moves[0].token } };
}

function applyMove(g, by, playerIdx, tokenIdx, np) { // `by` rolled, `playerIdx` owns the token: the same player unless a partner helps
  const { lap, finished, safe } = g.geo;
  const old = g.tokens[playerIdx][tokenIdx];
  g.tokens[playerIdx][tokenIdx] = np;
  const captured = [];

  // Capture: landing on a non-safe ring square occupied by opponent(s) sends them back to their yard.
  if (np >= 0 && np <= lap - 1 && !safe.has(absPos(g, playerIdx, np))) {
    const at = absPos(g, playerIdx, np);
    for (let i = 0; i < g.n; i++) {
      if (teamOf(g, i) === teamOf(g, playerIdx)) continue;
      for (let t = 0; t < g.count; t++) {
        const tp = g.tokens[i][t];
        if (tp >= 0 && tp <= lap - 1 && absPos(g, i, tp) === at) {
          g.tokens[i][t] = -1;
          captured.push({ player: i, token: t });
          g.log.push({ by: g.players[by].name, card: `sent ${g.players[i].name} home`, kind: 'capture' });
        }
      }
    }
  }

  if (captured.length) g.kills[playerIdx] += captured.length;
  if (np === finished) {
    g.log.push({ by: g.players[by].name, card: by === playerIdx ? 'got a token home' : `got a token home for ${g.players[playerIdx].name}`, kind: 'home' });
  }
  pacing.hold(g, (old < 0 ? 1 : Math.abs(np - old)) * WALK.step + (captured.length ? WALK.capture : 0) + WALK.settle);
  g.lastMove = { player: playerIdx, by, token: tokenIdx, from: old, to: np, dice: g.dice, captured };
  g.log.push({ by: g.players[by].name, card: by === playerIdx ? `moved token ${tokenIdx + 1} by ${g.dice}` : `moved ${g.players[playerIdx].name}’s token ${tokenIdx + 1} by ${g.dice}`, kind: 'move' });
  emit(g, { type: 'moved', by, player: playerIdx, token: tokenIdx, from: old, to: np, dice: g.dice, captured });
  if (allHome(g, playerIdx)) { if (g.teams) finishTeam(g, playerIdx); else finishPlayer(g, playerIdx); }
  return { captured: captured.length > 0, home: np === finished };
}

/** A player of a pair has every token home: the pair wins if the partner has too, or else goes on with the partner's tokens. */
function finishTeam(g, playerIdx) {
  const mate = partnerOf(g, playerIdx);
  if (!allHome(g, mate)) {
    g.log.push({ by: g.players[playerIdx].name, card: `has every token home and now moves for ${g.players[mate].name}`, kind: 'home' });
    return;
  }
  const others = g.players.map((_, i) => i).filter((i) => teamOf(g, i) !== teamOf(g, playerIdx));
  g.finishedOrder = [mate, playerIdx, ...others]; // the partner was home first
  g.winner = mate;
  g.phase = 'gameOver';
  emit(g, { type: 'won', by: playerIdx });
}

const homeCount = (g, i) => g.tokens[i].filter((x) => x === g.geo.finished).length;

/** Does the game end now? Partners finish as a pair (finishTeam). Otherwise: when the first player is home ('first'), when only one player is still on the board, or when every person is home, so the bots stop. */
function endsNow(g) {
  if (g.teams) return false;
  if (g.endRule === 'first') return true;
  if (g.finishedOrder.length >= g.n - 1) return true; // one player left: the last place is decided, so nobody rolls on alone
  const people = g.players.map((_, i) => i).filter((i) => g.humans[i]);
  const pool = people.length ? people : g.players.map((_, i) => i);
  return pool.every((i) => g.finishedOrder.includes(i));
}

/** The place of each player, 1 for the first. Players who never got home and have as many tokens home as each other share a place. */
function placesOf(g) {
  const place = g.players.map(() => 0);
  g.finishedOrder.forEach((i, k) => {
    const before = g.finishedOrder[k - 1], n = homeCount(g, i);
    place[i] = k && n < g.tokens[i].length && homeCount(g, before) === n ? place[before] : k + 1;
  });
  return place;
}

/** Places everyone still playing by how many tokens they have home, so the table has a full order (see placesOf for level players). */
function settle(g) {
  const rest = g.players.map((_, i) => i).filter((i) => !g.finishedOrder.includes(i))
    .sort((a, b) => homeCount(g, b) - homeCount(g, a) || a - b);
  g.finishedOrder.push(...rest);
  g.winner = g.finishedOrder[0];
  g.phase = 'gameOver';
}

function finishPlayer(g, playerIdx) {
  if (g.finishedOrder.includes(playerIdx)) return;
  g.finishedOrder.push(playerIdx);
  if (endsNow(g)) {
    settle(g);
    emit(g, { type: 'won', by: playerIdx });
  } else {
    emit(g, { type: 'finished', by: playerIdx, place: g.finishedOrder.length });
  }
}

/** All of this player's own tokens are home, and nothing they do changes the game any more (a partner still rolls for the pair). */
const isDone = (g, id) => { const i = indexOf(g, id); return i >= 0 && !g.teams && g.finishedOrder.includes(i); };

/** The seat was taken by a bot, or its person is back. When everybody who is left is home already, the bots do not play the rest. */
function setSeatBot(g, id, bot) {
  const i = indexOf(g, id);
  if (i < 0) return;
  g.humans[i] = !bot;
  if (!['rolling', 'moving'].includes(g.phase) || !g.finishedOrder.length || !g.humans.includes(true) || !endsNow(g)) return;
  settle(g);
  emit(g, { type: 'won', by: g.winner });
  bump(g);
}

function endTurn(g) {
  // Players who have finished all four tokens are removed from the turn rotation.
  for (let step = 0; step < g.n; step++) {
    g.turn = (g.turn + 1) % g.n;
    if (!g.finishedOrder.includes(g.turn)) break;
  }
  g.phase = 'rolling';
  g.dice = null;
  g.sixes = 0;
  emit(g, { type: 'turn', by: g.turn });
}

function createGame(playerList, options = {}, rng = Math.random) {
  const n = playerList.length;
  if (n < 2 || n > 6) throw new Error('Ludo needs 2-6 players');
  const g = {
    game: 'ludo',
    n,
    geo: geometryFor(n),
    players: playerList.map((p, i) => ({ id: p.id, name: p.name, seat: SEATS_FOR[n][i], color: SEAT_COLORS[SEATS_FOR[n][i]] })),
    // Default: a six, a capture or a token reaching home each earn another roll. 'classic' keeps only the six.
    bonus: options.bonusRolls === 'classic' ? 'classic' : 'generous',
    start: ['two', 'out'].includes(options.start) ? options.start : 'full',
    count: options.start === 'two' ? 2 : TOKENS, // tokens each
    teams: options.teams === true && n === 4,
    // "Capture first": a token may turn into its home column only after its player has captured (off by default)
    killToHome: options.killToHome === true,
    kills: playerList.map(() => 0), // captures made by each player
    // "Game ends": 'all' (default) plays on for every place, until one player is left or every person is home; 'first' ends as soon as one player is home
    endRule: options.end === 'first' ? 'first' : 'all',
    humans: playerList.map((p) => !p.bot), // bots take seats for people who left; the game ends when every person is home
    lastMove: null,
    rng,
    tokens: playerList.map(() => Array.from({ length: options.start === 'two' ? 2 : TOKENS }, (_, t) => (options.start === 'out' && t === 0 ? 0 : -1))),
    ready: new Set(),
    turn: 0,
    dice: null,
    sixes: 0,
    phase: 'ready', // ready | rolling | moving | gameOver
    finishedOrder: [],
    winner: null,
    log: [],
    seq: 0,
    version: 0,
  };
  return g;
}

function applyAction(g, playerId, action) {
  const who = indexOf(g, playerId);
  if (who < 0) return { ok: false, error: 'You are not a player in this game' };
  if (g.phase === 'gameOver') return { ok: false, error: 'The game is over' };
  if (!action || typeof action !== 'object') return { ok: false, error: 'Bad action' };

  switch (action.type) {
    case 'ready': {
      if (g.phase !== 'ready') return { ok: false, error: 'The game has already started' };
      g.ready.add(who);
      if (g.ready.size >= g.n) {
        g.phase = 'rolling';
        g.turn = 0;
        emit(g, { type: 'start' });
      }
      bump(g);
      return { ok: true };
    }
    case 'roll': {
      if (g.phase !== 'rolling' || g.turn !== who) return { ok: false, error: 'Not your turn to roll' };
      const d = Math.floor(g.rng() * 6) + 1;
      g.rollNo = (g.rollNo || 0) + 1;
      // A third consecutive six forfeits that roll and ends the turn immediately.
      // Do not let the player move on the third six.
      if (d === 6 && g.sixes === 2) {
        g.log.push({ by: g.players[who].name, card: 'rolled three sixes — turn forfeited', kind: 'miss' });
        g.lastRoll = { by: who, dice: d, no: g.rollNo, outcome: 'forfeit' };
        pacing.hold(g, WALK.noMove);
        g.dice = null;
        g.sixes = 0;
        endTurn(g);
        bump(g);
        return { ok: true };
      }
      g.dice = d;
      g.sixes = d === 6 ? g.sixes + 1 : 0;
      const moves = legalMoves(g, who);
      g.lastRoll = { by: who, dice: d, no: g.rollNo, outcome: moves.length ? 'moves' : 'none' };
      pacing.hold(g, moves.length ? WALK.roll : WALK.noMove);
      if (moves.length === 0) {
        g.log.push({ by: g.players[who].name, card: `rolled a ${d} — no legal moves, turn passed`, kind: 'miss' });
        g.dice = null;
        endTurn(g);
      } else {
        g.phase = 'moving';
        g.log.push({ by: g.players[who].name, card: `rolled a ${d}`, kind: 'roll' });
        emit(g, { type: 'rolled', by: who, dice: d });
      }
      bump(g);
      return { ok: true };
    }
    case 'move': {
      if (g.phase !== 'moving' || g.turn !== who) return { ok: false, error: 'Not your turn to move' };
      const token = action.token;
      if (!Number.isInteger(token) || token < 0 || token >= g.count) return { ok: false, error: 'Bad token' };
      const owner = moverFor(g, who);
      const legal = legalMoves(g, who).find((m) => m.token === token);
      if (!legal) {
        const blocked = newPosFor(g, owner, g.tokens[owner][token], g.dice) !== null;
        return { ok: false, error: blocked ? 'That token needs a capture before it can turn into its home column' : 'Cannot move that token' };
      }
      const np = legal.to;
      const justSix = g.dice === 6;
      const result = applyMove(g, who, owner, token, np);
      g.dice = null;
      if (g.phase === 'gameOver') { bump(g); return { ok: true }; }
      if (g.finishedOrder.includes(who)) {
        // A player who has brought all four tokens home cannot use a bonus six.
        endTurn(g);
      } else if ((justSix && g.sixes > 0 && g.sixes < 3) || (g.bonus === 'generous' && (result.captured || result.home))) {
        // a 6 earns another roll for the same player (and, in the generous variant, so does a capture or getting home)
        g.phase = 'rolling';
      } else {
        endTurn(g);
      }
      bump(g);
      return { ok: true };
    }
    default:
      return { ok: false, error: 'Unknown action' };
  }
}

function awaitingList(g) {
  if (g.phase === 'ready') return g.players.filter((_, i) => !g.ready.has(i)).map((p) => p.id);
  if (g.phase === 'rolling' || g.phase === 'moving') return [g.players[g.turn].id];
  return [];
}

/**
 * Bot strategy: finish a token, then capture, then bring a token out, then move to safety, otherwise advance the token
 * that is furthest along. Squares an opponent could hit next turn count against a move. Deterministic for a given state.
 */
function scoreMove(g, player, move) {
  const who = moverFor(g, player); // the owner of the token
  const { lap, finished, track, safe } = g.geo;
  const from = g.tokens[who][move.token];
  const to = move.to;
  let score = 0;
  if (to === finished) score += 100;
  if (to >= lap && to < finished) score += 25; // into the safe home column
  if (from === -1) score += 40; // bring a token out
  if (to >= 0 && to <= lap - 1) {
    const at = absPos(g, who, to);
    if (!safe.has(at)) {
      let hits = 0;
      for (let i = 0; i < g.n; i++) {
        if (teamOf(g, i) === teamOf(g, who)) continue;
        for (let t = 0; t < g.count; t++) {
          const tp = g.tokens[i][t];
          if (tp >= 0 && tp <= lap - 1 && absPos(g, i, tp) === at) hits++;
        }
      }
      score += hits * 80; // capture
      // danger: an opponent token 1-6 squares behind could land on us
      let danger = 0;
      for (let i = 0; i < g.n; i++) {
        if (teamOf(g, i) === teamOf(g, who)) continue;
        for (let t = 0; t < g.count; t++) {
          const tp = g.tokens[i][t];
          if (tp < 0 || tp > lap - 1) continue;
          const gap = (at - absPos(g, i, tp) + track) % track;
          if (gap >= 1 && gap <= 6) danger++;
        }
      }
      score -= danger * 12;
    } else score += 15; // safe square
    if (from >= 0 && from <= lap - 1 && !safe.has(absPos(g, who, from))) {
      // leaving a square that was under threat is good
      for (let i = 0; i < g.n; i++) {
        if (teamOf(g, i) === teamOf(g, who)) continue;
        for (let t = 0; t < g.count; t++) {
          const tp = g.tokens[i][t];
          if (tp < 0 || tp > lap - 1) continue;
          const gap = (absPos(g, who, from) - absPos(g, i, tp) + track) % track;
          if (gap >= 1 && gap <= 6) score += 10;
        }
      }
    }
  }
  return score + to / 10; // prefer the token that is furthest along
}

function botAction(g, playerId) {
  const who = indexOf(g, playerId);
  if (g.phase === 'ready') return { type: 'ready' };
  if (g.phase === 'rolling') return { type: 'roll' };
  if (g.phase === 'moving') {
    const moves = legalMoves(g, who);
    if (moves.length) {
      return { type: 'move', token: choose(g.rng, moves, (m) => scoreMove(g, who, m)).token };
    }
  }
  return null;
}

/** The tokens that could move with this roll if their player had captured already. */
function heldTokens(g, i) {
  const owner = moverFor(g, i), legal = new Set(legalMoves(g, i).map((m) => m.token));
  return g.tokens[owner].map((p, t) => t).filter((t) => !legal.has(t) && newPosFor(g, owner, g.tokens[owner][t], g.dice) !== null);
}

/** Everybody who won: one player, or both partners. */
const winnersOf = (g) => (g.phase !== 'gameOver' ? [] : g.teams ? g.finishedOrder.slice(0, 2) : [g.winner]);

function viewFor(g, playerId) {
  const me = indexOf(g, playerId);
  const over = g.phase === 'gameOver';
  const myTokens = me >= 0 ? g.tokens[me].slice() : [];
  return {
    game: 'ludo',
    me,
    n: g.n,
    players: g.players.map((p, i) => ({
      id: p.id,
      name: p.name,
      color: p.color,
      seat: p.seat,
      ready: g.ready.has(i),
      tokens: g.tokens[i].slice(),
      finished: g.tokens[i].every((x) => x === g.geo.finished),
    })),
    count: g.count,
    // "Capture first": who still needs a capture, and whether it holds back one of your tokens right now
    captureFirst: g.killToHome,
    needsCapture: g.killToHome ? g.kills.map((k) => k === 0) : null,
    held: g.killToHome && !over && me >= 0 && g.phase === 'moving' && g.turn === me ? heldTokens(g, me) : [],
    start: g.start,
    teams: g.teams,
    mover: me >= 0 ? moverFor(g, me) : -1, // whose tokens the legal token numbers refer to
    winners: over ? winnersOf(g) : [],
    turn: g.turn,
    phase: g.phase,
    board: g.n >= 5 ? BOARD.boardView() : null, // the six-arm board for 5-6 players, drawn from this
    dice: g.dice,
    sixes: g.sixes,
    hand: myTokens, // for the shared card/hand UI conventions
    myTurn: !over && me >= 0 && g.turn === me,
    canRoll: !over && me >= 0 && g.phase === 'rolling' && g.turn === me,
    canMove: !over && me >= 0 && g.phase === 'moving' && g.turn === me,
    autoPlay: !over && me >= 0 && g.turn === me && forcedPlay(g) !== null, // the only possible move is played for you
    legalTokens: !over && me >= 0 && g.phase === 'moving' && g.turn === me
      ? legalMoves(g, me).map((move) => move.token)
      : [],
    winner: g.winner,
    finishedOrder: g.finishedOrder.slice(),
    places: over ? placesOf(g) : null,
    event: g.event,
    lastMove: g.lastMove,
    bonus: g.bonus,
    // each entry carries its running number, so the client can tell new lines from old ones after a reconnect
    log: g.log ? g.log.slice(-30).map((x, k, a) => Object.assign({ id: g.log.length - a.length + k }, x)) : [],
    logTotal: g.log ? g.log.length : 0,
    lastRoll: g.lastRoll || null, // the latest roll stays on show, even when it passed the turn
  };
}

module.exports = {
  TOKENS, TRACK, LAP, HOME_COL, FINISHED, STARTS, SAFE, COLORS, SEAT_COLORS, SEATS_FOR, GEOMETRY, geometryFor, absPos,
  createGame, applyAction, setSeatBot, isDone, awaitingList, botAction, viewFor, newPosFor, legalMoves, forcedPlay, moverFor, winnersOf, placesOf,
};
