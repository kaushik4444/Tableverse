'use strict';
// Leaving a running game, end to end through the same steps the server takes (lib/leavePolicy.js, the seat change,
// then db/matchRecord.js when the game ends or the table closes). No database, no sockets.
const assert = require('node:assert/strict');
const { leaveRunningGame, leaveStateOf } = require('../lib/leavePolicy');
const { buildMatchRecord, buildForfeitRecord } = require('../db/matchRecord');

let passed = 0; let failed = 0;
function test(name, fn) { try { fn(); passed++; console.log('  ok  ' + name); } catch (e) { failed++; console.error('FAIL  ' + name + '\n' + e.stack); } }

// Human ids and bots as the seat list. The game's results are indexed by seat.
function table(humans, bots) {
  const members = [...humans.map((id) => ({ id, name: id, bot: false })), ...bots.map((id) => ({ id, name: id, bot: true }))];
  return { code: 'T1', gameId: 'wizard', seats: members.length, members, seated: members, matchKey: 'key-1', startedAt: 1, options: {}, status: 'playing', leftEarly: new Set(), forfeits: new Set(), abandoned: false };
}
// What the server does when a player leaves a running game.
function leave(room, id) {
  const outcome = leaveRunningGame(room, id);
  const m = room.members.find((x) => x.id === id);
  m.bot = true; room.leftEarly.add(id);
  return outcome;
}
// What the server does when a player who left takes their seat back.
function rejoin(room, id) {
  const m = room.members.find((x) => x.id === id);
  m.bot = false; room.leftEarly.delete(id); room.forfeits.delete(id);
}
function finish(room) {
  const results = room.seated.map((m, i) => ({ score: 10 - i, winner: i === 0 }));
  return buildMatchRecord(room, { results: () => results });
}
const finishRecord = (room) => finish(room);
const byId = (rec) => Object.fromEntries(rec.participants.map((p) => [p.playerId, p]));

test('one player leaves with others playing; the game finishes: the leaver is a loss', () => {
  const r = table(['A', 'B', 'C'], ['D']);
  leave(r, 'A');
  const rec = finish(r);
  assert.equal(byId(rec).A.forfeit, true);
  assert.equal(byId(rec).A.isWinner, false);
  assert.equal(byId(rec).B.forfeit, false);
  assert.equal(byId(rec).B.leftEarly, false);
});

test('a leaver whose seat was winning still loses', () => {
  const r = table(['A', 'B'], ['C']);
  leave(r, 'A');
  const rec = buildMatchRecord(r, { results: () => [{ score: 50, winner: true }, { score: 0 }, { score: 0 }] });
  assert.equal(byId(rec).A.isWinner, false);
  assert.equal(byId(rec).A.forfeit, true);
});

test('leaving a game played only against bots is not penalised', () => {
  const r = table(['A'], ['B', 'C']);
  const outcome = leave(r, 'A');
  assert.deepEqual(outcome, { penalised: false, abandoned: false });
  const rec = finish(r);
  assert.equal(byId(rec).A.forfeit, false);
  assert.equal(byId(rec).A.leftEarly, true);
});

test('a second person leaves: the game is abandoned, the first leaver is not a loss, the stayers get no result', () => {
  const r = table(['A', 'B', 'C'], ['D']);
  leave(r, 'A');
  const second = leave(r, 'B');
  assert.deepEqual(second, { penalised: false, abandoned: true });
  const rec = finish(r);
  assert.equal(byId(rec).A.forfeit, false, 'the first leaver\'s loss is reverted');
  assert.equal(byId(rec).B.forfeit, false);
  assert.ok(!('C' in byId(rec)), 'the player who stayed has no result');
});

test('two humans: the second leaver (nobody else human) still abandons the game', () => {
  const r = table(['A', 'B'], ['C', 'D']);
  leave(r, 'A');
  const second = leave(r, 'B');
  assert.equal(second.abandoned, true, 'B leaving must not leave A penalised');
  assert.equal(buildForfeitRecord(r), null, 'the table closing writes nothing for an abandoned game');
  const rec = finish(r);
  assert.equal(byId(rec).A.forfeit, false);
});

test('the first leaver rejoins before anyone else leaves: a normal game, no loss', () => {
  const r = table(['A', 'B', 'C'], ['D']);
  leave(r, 'A');
  rejoin(r, 'A');
  assert.equal(r.abandoned, false);
  const rec = finish(r);
  assert.equal(byId(rec).A.forfeit, false);
  assert.equal(byId(rec).A.leftEarly, false);
  assert.equal(byId(rec).A.isBot, false);
});

test('a penalised leaver rejoins, and a later leave is the first leave again (not abandoned)', () => {
  const r = table(['A', 'B', 'C'], ['D']);
  leave(r, 'A');
  rejoin(r, 'A');
  const again = leave(r, 'B');
  assert.deepEqual(again, { penalised: true, abandoned: false });
  const rec = finish(r);
  assert.equal(byId(rec).B.forfeit, true);
});

test('an abandoned game stays abandoned for the rest of it, even after a rejoin', () => {
  const r = table(['A', 'B', 'C'], ['D']);
  leave(r, 'A');
  leave(r, 'B');
  rejoin(r, 'A');
  const third = leave(r, 'C');
  assert.equal(third.penalised, false, 'no penalties in an abandoned game');
  const rec = finish(r);
  assert.equal(rec.participants.some((p) => p.forfeit), false);
});

test('a table closed mid-game writes the losses of the players who left, and only them', () => {
  const r = table(['A', 'B'], ['C']);
  leave(r, 'A');
  const fr = buildForfeitRecord(r);
  assert.deepEqual(fr.participants.map((p) => p.playerId), ['A']);
  assert.equal(fr.participants[0].forfeit, true);
});

test('a table closed mid-game with nobody penalised writes nothing', () => {
  const r = table(['A'], ['B', 'C']);
  leave(r, 'A');
  assert.equal(buildForfeitRecord(r), null);
});

test('a finished game with nobody leaving is recorded normally', () => {
  const r = table(['A', 'B'], ['C']);
  const rec = finish(r);
  assert.ok(rec.participants.every((p) => !p.forfeit && !p.leftEarly));
});

test('the leave prompt state: counts, then abandons after a first leaver, then abandoned', () => {
  const r = table(['A', 'B', 'C'], ['D']);
  assert.equal(leaveStateOf(r), 'counts');
  leave(r, 'A');
  assert.equal(leaveStateOf(r), 'abandons', 'the next leaver abandons the game');
  leave(r, 'B');
  assert.equal(leaveStateOf(r), 'abandoned');
});

test('the record says the game finished and how the table was filled, leavers included', () => {
  const r = table(['A', 'B', 'C'], ['D']);
  leave(r, 'A');
  const rec = finish(r);
  assert.equal(rec.completed, true);
  assert.equal(rec.tableHumans, 3, 'Ann was a person when the game started');
  assert.equal(rec.tableBots, 1);
});

test('an abandoned game keeps the true table shape although the players who stayed are not in it', () => {
  const r = table(['A', 'B', 'C'], ['D']);
  leave(r, 'A'); leave(r, 'B');
  const rec = finish(r);
  assert.equal(rec.tableHumans, 3, 'three people sat down: two left, one stayed');
  assert.equal(rec.tableBots, 1);
  assert.ok(!rec.participants.some((p) => p.playerId === 'C'), 'the player who stayed has no result');
});

test('a table closed mid-game is stored as incomplete, with its table shape', () => {
  const r = table(['A', 'B', 'C'], ['D']);
  leave(r, 'A');
  const rec = buildForfeitRecord(r);
  assert.equal(rec.completed, false);
  assert.equal(rec.tableHumans, 3);
  assert.equal(rec.tableBots, 1);
});

// ---- third leave is final; rejoining inside the window still works
const { voluntaryLeave, reclaimSeat, rejoinDecision, startRejoinWindow, leaveCountOf, FINAL_LEAVE } = require('../lib/leavePolicy');
const WINDOW_MS = 120000;
// Drives the same functions the server uses for a departure and for taking the seat back.
function departure(room, id, now) {
  const m = room.members.find((x) => x.id === id);
  voluntaryLeave(room, m, now, WINDOW_MS);
}
function takeSeatBack(room, id, now) {
  return reclaimSeat(room, room.members.find((x) => x.id === id), now);
}
function playingTable(humans, bots) {
  const r = table(humans, bots);
  return r;
}

test('the first and second leave are penalties a rejoin cancels; the third is final', () => {
  const r = playingTable(['A', 'B', 'C'], ['D']);
  const t0 = 1000;
  departure(r, 'A', t0);
  assert.equal(leaveCountOf(r, 'A'), 1);
  assert.equal(takeSeatBack(r, 'A', t0 + 1000).seat, true, 'first leave: rejoin inside the window');
  assert.equal(r.forfeits.has('A'), false, 'rejoin cancels the first penalty');
  departure(r, 'A', t0 + 2000);
  assert.equal(leaveCountOf(r, 'A'), 2, 'rejoining does not reset the count');
  assert.equal(takeSeatBack(r, 'A', t0 + 3000).seat, true, 'second leave: still rejoinable');
  assert.equal(r.forfeits.has('A'), false, 'rejoin cancels the second penalty');
  departure(r, 'A', t0 + 4000);
  assert.equal(leaveCountOf(r, 'A'), FINAL_LEAVE, 'third leave');
  assert.equal(r.forfeits.has('A'), true, 'third leave penalises directly');
  assert.equal(r.finalForfeits.has('A'), true);
});

test('a rejoin after the third leave keeps the penalty, and the seat is given back inside the window', () => {
  const r = playingTable(['A', 'B', 'C'], ['D']);
  const t0 = 1000;
  for (let i = 0; i < 3; i += 1) { departure(r, 'A', t0 + i * 1000); if (i < 2) takeSeatBack(r, 'A', t0 + i * 1000 + 500); }
  assert.equal(takeSeatBack(r, 'A', t0 + 5000).seat, true, 'the rejoin option is still there after the third leave');
  assert.equal(r.forfeits.has('A'), true, 'the final penalty stays');
  const rec = finishRecord(r);
  assert.equal(byId(rec).A.forfeit, true);
});

test('the 2-minute window is a total of time away: it pauses while the person is back, and a later leave resumes from what is left', () => {
  const r = playingTable(['A', 'B', 'C'], ['D']);
  const t0 = 1000;
  departure(r, 'A', t0); // 120 s to come back
  takeSeatBack(r, 'A', t0 + 10000); // back after 10 s away: 110 s left, paused
  departure(r, 'A', t0 + 100000); // away again 90 s later: still 110 s left
  assert.equal(rejoinDecision(r, 'A', t0 + 100000 + 110000).seat, true, 'open at the deadline: 110 s after this leave');
  assert.equal(rejoinDecision(r, 'A', t0 + 100000 + 110000 + 1).seat, false, 'closed one millisecond later');
});

test('time spent back in the game does not count against the window', () => {
  const r = playingTable(['A', 'B', 'C'], ['D']);
  const t0 = 1000;
  departure(r, 'A', t0);
  takeSeatBack(r, 'A', t0 + 5000); // 115 s left
  departure(r, 'A', t0 + 600000); // ten minutes of play later: still 115 s left
  assert.equal(r.leaveDeadlines.get('A'), t0 + 600000 + 115000);
});

test('after the window closes the person can only watch: no seat, no rejoin', () => {
  const r = playingTable(['A', 'B', 'C'], ['D']);
  departure(r, 'A', 1000);
  assert.equal(rejoinDecision(r, 'A', 1000 + WINDOW_MS + 1).reason, 'expired');
});

test('a fourth leave by the same person is not an abandonment, and the others are not penalised by it', () => {
  const r = playingTable(['A', 'B', 'C'], ['D']);
  for (let i = 0; i < 4; i += 1) { departure(r, 'A', 1000 + i * 1000); if (i < 3) takeSeatBack(r, 'A', 1500 + i * 1000); }
  assert.equal(r.abandoned, false, 'the game is not abandoned by its own leaver');
  assert.equal(r.forfeits.has('B'), false);
});

test('a final penalty still counts when another person later abandons the game', () => {
  const r = playingTable(['A', 'B', 'C'], ['D']);
  for (let i = 0; i < 3; i += 1) { departure(r, 'A', 1000 + i * 1000); if (i < 2) takeSeatBack(r, 'A', 1500 + i * 1000); }
  departure(r, 'B', 9000);
  assert.equal(r.abandoned, true, 'a second person leaving abandons the game');
  const rec = finishRecord(r);
  assert.equal(byId(rec).A.forfeit, true, 'the third leave is final even in an abandoned game');
  assert.equal(byId(rec).B.forfeit, false, 'a non-final leaver is not penalised in an abandoned game');
});

for (const priorLeaves of [FINAL_LEAVE - 1, FINAL_LEAVE]) {
  test(`leave ${priorLeaves + 1} retains its final penalty when it triggers abandonment`, () => {
    const r = playingTable(['A', 'B', 'C'], ['D']);
    // Seed the counter to exercise the threshold and the branch above it independently.
    r.leaveCounts = new Map([['B', priorLeaves]]);
    // A's pending penalty causes B's next departure to abandon the game.
    departure(r, 'A', 10000);
    const outcome = leave(r, 'B');
    assert.deepEqual(outcome, { penalised: false, abandoned: true });
    assert.equal(r.finalForfeits.has('B'), true);
    assert.equal(leaveCountOf(r, 'B'), priorLeaves + 1);
    assert.equal(takeSeatBack(r, 'B', 11000).reason, 'abandoned');
    const rec = finishRecord(r);
    assert.equal(byId(rec).B.forfeit, true);
    assert.equal(byId(rec).A.forfeit, false);
    assert.ok(!('C' in byId(rec)));
    const closed = buildForfeitRecord(r);
    assert.deepEqual(closed.participants.map((p) => p.playerId), ['B']);
    assert.equal(closed.participants[0].forfeit, true);
  });
}

test('the leave prompt state for a player: others pending means abandons; their own final penalty does not', () => {
  const r = playingTable(['A', 'B', 'C'], ['D']);
  for (let i = 0; i < 3; i += 1) { departure(r, 'A', 1000 + i * 1000); if (i < 2) takeSeatBack(r, 'A', 1500 + i * 1000); }
  takeSeatBack(r, 'A', 9000);
  assert.equal(leaveStateOf(r, 'A'), 'counts', 'A does not abandon the game by its own pending penalty');
  assert.equal(leaveStateOf(r, 'B'), 'abandons', 'B would abandon the game');
});


// Repeat real departures/reclaims rather than the legacy rejoin() helper above:
// that helper intentionally clears every penalty and cannot model a final leave.
function leaveThreeTimes(room, id = 'A') {
  for (let i = 0; i < 3; i += 1) {
    departure(room, id, 1000 + i * 2000);
    if (i < 2) assert.equal(takeSeatBack(room, id, 2000 + i * 2000).seat, true);
  }
}

test('reading an unknown leave count neither initialises nor changes the room', () => {
  const r = table(['A', 'B'], []);
  const before = structuredClone(r);
  assert.equal(leaveCountOf(r, 'A'), 0);
  assert.equal(leaveStateOf(r, 'A'), 'counts');
  assert.deepEqual(r, before);
  departure(r, 'A', 1000);
  assert.equal(leaveCountOf(r, 'missing'), 0);
  assert.equal(r.leaveCounts.has('missing'), false);
});

test('leave counts and deadlines belong to each player, not the table', () => {
  const r = table(['A', 'B', 'C'], []);
  departure(r, 'A', 1000);
  takeSeatBack(r, 'A', 2000);
  departure(r, 'A', 3000);
  takeSeatBack(r, 'A', 4000);
  departure(r, 'B', 5000);
  assert.equal(leaveCountOf(r, 'A'), 2);
  assert.equal(leaveCountOf(r, 'B'), 1);
  assert.equal(leaveCountOf(r, 'C'), 0);
  assert.equal(r.leaveDeadlines.has('A'), false, 'A is back in the game: the window is paused');
  assert.equal(r.leaveRemaining.get('A'), WINDOW_MS - 2000, 'A has 2 s of total absence used, so 118 s are left');
  assert.equal(r.leaveDeadlines.get('B'), 5000 + WINDOW_MS);
  assert.deepEqual([...r.forfeits], ['B']);
  assert.equal(r.finalForfeits.size, 0);
  assert.equal(takeSeatBack(r, 'B', 6000).seat, true);
  assert.equal(r.forfeits.size, 0);
});

test('third and later departures against bots never become final penalties', () => {
  const r = table(['A'], ['B', 'C']);
  for (let i = 0; i < 4; i += 1) {
    departure(r, 'A', 1000 + i * 2000);
    assert.equal(r.forfeits.size, 0);
    assert.equal(r.finalForfeits.size, 0);
    assert.equal(takeSeatBack(r, 'A', 2000 + i * 2000).seat, true);
  }
  assert.equal(leaveCountOf(r, 'A'), 4);
  assert.equal(r.abandoned, false);
  assert.equal(buildForfeitRecord(r), null);
  assert.equal(byId(finish(r)).A.forfeit, false);
});

test('a third departure that abandons the game keeps its final penalty; the first leaver is not penalised', () => {
  // The third leave is final and is written even when it is the one that abandons the game (same rule as the tests above).
  const r = table(['A', 'B', 'C'], []);
  for (let i = 0; i < 2; i += 1) {
    departure(r, 'B', 1000 + i * 2000);
    takeSeatBack(r, 'B', 2000 + i * 2000);
  }
  departure(r, 'A', 5000);
  departure(r, 'B', 6000);
  assert.equal(leaveCountOf(r, 'B'), 3);
  assert.equal(r.abandoned, true);
  assert.equal(r.finalForfeits.has('B'), true);
  assert.equal(r.finalForfeits.has('A'), false);
  const rec = finishRecord(r);
  assert.equal(byId(rec).B.forfeit, true);
  assert.equal(byId(rec).A.forfeit, false);
});

test('further departures in an abandoned game cannot promote pending penalties to final', () => {
  const r = table(['A', 'B', 'C'], []);
  departure(r, 'A', 1000);
  departure(r, 'B', 2000);
  const member = r.members.find((m) => m.id === 'C');
  // Exercise bookkeeping directly: the abandoned guard must precede promotion.
  for (let i = 0; i < 3; i += 1) {
    assert.deepEqual(leaveRunningGame(r, member.id), { penalised: false, abandoned: true });
  }
  assert.equal(leaveCountOf(r, 'C'), 3);
  assert.deepEqual([...r.forfeits], ['A']);
  assert.equal(r.finalForfeits.size, 0);
});

// Timeline: away at 1000 (120 s), back at 2000 (119 s left), away at 3000, back at 4000 (118 s left), away for the third and
// final time at 5000: the deadline is 5000 + 118 s = 123000.
for (const [label, at, inTime] of [['at the deadline', 123000, true], ['one millisecond after it', 123001, false]]) {
  test(`a final leaver reclaiming ${label} keeps the penalty; the window decides only whether the seat comes back`, () => {
    const r = table(['A', 'B'], ['C']);
    leaveThreeTimes(r);
    const decision = takeSeatBack(r, 'A', at);
    assert.equal(decision.seat, inTime);
    assert.equal(decision.reason, inTime ? 'in-time' : 'expired');
    assert.equal(r.members[0].bot, !inTime);
    assert.equal(r.leftEarly.has('A'), true);
    assert.deepEqual([...r.forfeits], ['A']);
    assert.deepEqual([...r.finalForfeits], ['A']);
    assert.equal(leaveCountOf(r, 'A'), 3);
    if (!inTime) assert.equal(r.leaveDeadlines.get('A'), 123000);
  });
}

for (const state of ['abandoned', 'finished']) {
  test(`a refused final leaver reclaim in a ${state} game changes no state`, () => {
    const r = table(['A', 'B', 'C'], []);
    leaveThreeTimes(r);
    if (state === 'abandoned') departure(r, 'B', 6000);
    else r.status = 'finished';
    const before = structuredClone(r);
    assert.deepEqual(takeSeatBack(r, 'A', 7000), {
      seat: false, reason: state === 'abandoned' ? 'abandoned' : 'not-playing',
    });
    assert.deepEqual(r, before);
  });
}

test('a returned final leaver cannot win or draw and is recorded as a human forfeit', () => {
  const r = table(['A', 'B'], ['C']);
  leaveThreeTimes(r);
  assert.equal(takeSeatBack(r, 'A', 6000).seat, true);
  const rec = buildMatchRecord(r, { results: () => [
    { score: 99, winner: true, draw: true }, { score: 10 }, { score: 0 },
  ] });
  const a = byId(rec).A;
  assert.equal(a.forfeit, true);
  assert.equal(a.leftEarly, true);
  assert.equal(a.isBot, false);
  assert.equal(a.isWinner, false);
  assert.equal(a.isDraw, false);
  assert.equal(a.score, 99, 'the game score remains available despite the loss');
  assert.equal(rec.tableHumans, 2);
  assert.equal(rec.tableBots, 1);
  assert.equal(byId(rec).B.leftEarly, false);
});

test('a returned final leaver remains in a finished abandoned record while stayers are excluded', () => {
  const r = table(['A', 'B', 'C'], ['D']);
  leaveThreeTimes(r);
  takeSeatBack(r, 'A', 6000);
  departure(r, 'B', 7000);
  const players = byId(finish(r));
  assert.deepEqual(Object.keys(players), ['A', 'B', 'D']);
  assert.equal(players.A.forfeit, true);
  assert.equal(players.A.isBot, false);
  assert.equal(players.A.leftEarly, true);
  assert.equal(players.A.isWinner, false);
  assert.equal(players.B.forfeit, false);
  assert.equal(players.D.isBot, true);
});

for (const abandoned of [false, true]) {
  test(`closing a table after a final leaver returns records only their loss (abandoned=${abandoned})`, () => {
    const r = table(['A', 'B', 'C'], ['D']);
    leaveThreeTimes(r);
    takeSeatBack(r, 'A', 6000);
    if (abandoned) departure(r, 'B', 7000);
    // Use shuffled seat order: records must keep the game seat, not the member index.
    r.seated = [r.members[1], r.members[2], r.members[0], r.members[3]];
    const rec = buildForfeitRecord(r);
    assert.equal(rec.completed, false);
    assert.equal(rec.matchKey, r.matchKey);
    assert.equal(rec.tableHumans, 3);
    assert.equal(rec.tableBots, 1);
    assert.deepEqual(rec.participants.map((p) => p.playerId), ['A']);
    const a = rec.participants[0];
    assert.equal(a.seat, 2);
    assert.equal(a.forfeit, true);
    assert.equal(a.leftEarly, true);
    assert.equal(a.isBot, false);
    assert.equal(a.isWinner, false);
    assert.equal(a.isDraw, false);
    assert.equal(a.score, 0);
    const before = structuredClone(r);
    buildForfeitRecord(r);
    assert.deepEqual(r, before, 'building a record does not consume final penalties');
    r.matchKey = null;
    assert.equal(buildForfeitRecord(r), null, 'a final penalty still requires a match identity');
  });
}

test('somebody whose own game is over leaves without a penalty, keeps the result, and does not abandon the game', () => {
  const r = table(['A', 'B', 'C'], ['D']);
  departure(r, 'B', 1000); // a real leave: B's loss is pending
  voluntaryLeave(r, r.members.find((m) => m.id === 'A'), 2000, 60000, true);
  assert.equal(r.abandoned || false, false, 'the game still counts for C');
  assert.deepEqual([...r.forfeits], ['B']);
  const rec = buildMatchRecord(r, { results: () => [{ score: 4, winner: true }, { score: 1 }, { score: 3 }, { score: 2 }] });
  const a = rec.participants.find((p) => p.playerId === 'A');
  assert.deepEqual([a.isWinner, a.isBot, a.leftEarly, a.forfeit, a.score], [true, false, false, false, 4]);
  assert.equal(rec.tableHumans, 3);
  reclaimSeat(r, r.members.find((m) => m.id === 'A'), 3000);
  assert.equal(r.leftDone.has('A'), false);
});

test('every game that knocks players out or lets them finish early says who is done', () => {
  const games = require('../games');
  for (const id of ['ludo', 'poker', 'propertyrivals', 'fallingblocks', 'cuppong', 'darts', 'archery', 'smashbricks']) {
    const g = games.get(id).create(['a', 'b', 'c', 'd'].map((x) => ({ id: x, name: x })), {}, () => 0.4);
    assert.equal(typeof g.isDone, 'function', id);
    for (const x of ['a', 'd', 'nobody']) assert.equal(g.isDone(x), false, `${id}: ${x} is still playing`);
  }
  const E = require('../games/poker').create(['a', 'b', 'c'].map((x) => ({ id: x, name: x })), {}, () => 0.4);
  assert.equal(E.isDone('b'), false);
});

test('shutdown preserves a final penalty from an abandoned running game', () => {
  const { buildShutdownForfeitRecords } = require('../db/matchRecord');
  const r = table(['A', 'B', 'C'], []);
  leaveThreeTimes(r);
  takeSeatBack(r, 'A', 6000);
  departure(r, 'B', 7000);
  const records = buildShutdownForfeitRecords([r]);
  assert.equal(records.length, 1);
  assert.deepEqual(records[0].participants.map((p) => p.playerId), ['A']);
  assert.equal(records[0].participants[0].forfeit, true);
  assert.equal(records[0].completed, false);
});

test('prompt state checks every pending player and gives abandonment priority without mutation', () => {
  const r = table(['A', 'B', 'C'], []);
  r.forfeits = new Set(['A', 'B']);
  const before = structuredClone(r);
  assert.equal(leaveStateOf(r, 'A'), 'abandons');
  assert.equal(leaveStateOf(r, 'B'), 'abandons');
  assert.equal(leaveStateOf(r, 'C'), 'abandons');
  assert.deepEqual(r, before);
  r.abandoned = true;
  assert.equal(leaveStateOf(r, 'A'), 'abandoned');
});


console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
