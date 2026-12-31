'use strict';
// Carrom rules for two to four players: sides and teams, rotated shots, turns, validation, pockets, extra shots, fouls, the
// queen, winning, resignation, the bot and piece conservation.
require('./helpers/env');
const assert = require('node:assert/strict');
const E = require('../games/carrom/engine');
const P = require('../public/games/carrom-physics');
const games = require('../games');

let passed = 0;
function test(name, fn) { try { fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n' + e.stack); process.exitCode = 1; } }
function mulberry32(a) { return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ (t + Math.imul(t ^ (t >>> 7), 61 | t)) >>> 14; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const names = (n) => Array.from({ length: n }, (_, i) => ({ id: 'p' + i, name: 'P' + i }));
const four = () => E.createGame(names(4));
const two = () => E.createGame(names(2));
const coin = (id, colour, x, y) => ({ id, kind: 'coin', colour, x, y, r: P.RADIUS.coin });
const queen = (x, y) => ({ id: 'q', kind: 'queen', colour: null, x, y, r: P.RADIUS.queen });
const flick = (x, power = 0.05, angle = 0) => ({ type: 'flick', x, angle, power });
// a flick names the board it was aimed at (the view's seq), as the browser sends it
const act = (g, who, a) => E.applyAction(g, who, a && a.type === 'flick' ? { ...a, seq: g.seq } : a);
const onBoard = (g, colour) => g.coins.filter((c) => c.colour === colour).length;
const pl = (g, seat, a) => E.plan(g, seat, a);

/** The first angle (searched in steps) that pockets something the predicate accepts, found by the engine itself. */
function findShot(g, seat, x, want) {
  for (let deg = -70; deg <= 70; deg += 1) {
    const a = flick(x, 1, (deg * Math.PI) / 180);
    const p = pl(g, seat, a);
    if (!p.error && want(p.shot)) return a;
  }
  throw new Error('no shot found');
}

test('sides and colours: two players sit opposite; three and four take the sides in turn; partners share a colour', () => {
  assert.deepEqual(two().sides, [0, 2]);
  assert.deepEqual(four().sides, [0, 1, 2, 3]);
  assert.deepEqual(four().players.map((p) => p.colour), ['w', 'b', 'w', 'b']);
  assert.deepEqual(E.createGame(names(3)).sides, [0, 1, 2]);
});

test('opening: 19 pieces, nine of each colour, the queen in the centre, no overlaps', () => {
  const g = four();
  assert.equal(g.coins.length, 19);
  assert.equal(onBoard(g, 'w'), 9);
  assert.equal(onBoard(g, 'b'), 9);
  const q = g.coins.find((c) => c.kind === 'queen');
  assert.ok(Math.abs(q.x - 0.5) < 1e-9 && Math.abs(q.y - 0.5) < 1e-9);
  for (let i = 0; i < g.coins.length; i++) for (let j = i + 1; j < g.coins.length; j++) {
    const a = g.coins[i], b = g.coins[j];
    assert.ok(Math.hypot(a.x - b.x, a.y - b.y) >= a.r + b.r - 1e-9);
  }
});

test('turns go round all four seats in order, and a miss passes the turn', () => {
  const g = four();
  const seen = [];
  for (let i = 0; i < 4; i++) {
    seen.push(g.turn);
    assert.deepEqual(act(g, 'p' + g.turn, flick(0.5, 0.05)), { ok: true });
  }
  assert.deepEqual(seen, [0, 1, 2, 3]);
  assert.equal(g.turn, 0);
  assert.deepEqual(act(g, 'p1', flick(0.5)), { ok: false, error: 'Not your turn' });
});

test('a shot from another side is rotated into its frame: the striker travels across the board, not up it', () => {
  const g = four();
  g.turn = 1; // the right-hand side
  act(g, 'p1', flick(0.5, 1, 0));
  const frames = g.shot.keyframes;
  const first = frames[0].d.find((d) => d[0] === 'striker');
  const later = frames[Math.min(frames.length - 1, 12)].d.find((d) => d[0] === 'striker');
  assert.ok(Math.abs(first[1] - 0.88) < 1e-3 && Math.abs(first[2] - 0.5) < 1e-3, 'starts on the right baseline');
  assert.ok(later[1] < first[1] - 0.05, 'moves towards the left, away from its own side');
});

test('a flick aimed at an earlier board is rejected, even when the same player is to shoot again', () => {
  const g = four();
  const stale = { ...flick(0.5), seq: g.seq };
  assert.equal(E.applyAction(g, 'p0', { ...stale }).ok, true);
  g.turn = 0; // as if the same player keeps the turn (their own colour was pocketed)
  const shots = g.shots;
  const r = E.applyAction(g, 'p0', stale);
  assert.equal(r.ok, false);
  assert.match(r.error, /aim again/);
  assert.equal(g.shots, shots, 'the duplicate did not play a second shot');
});

test('a striker placed on a piece is rejected by the overlap check, and nothing changes', () => {
  const g = four();
  const coin = g.coins[0];
  coin.x = 0.5; coin.y = E.BASE_Y;
  const before = JSON.stringify([g.coins, g.turn, g.shots, g.seq]);
  const r = act(g, 'p0', flick(0.5));
  assert.equal(r.ok, false);
  assert.equal(r.error, 'The striker overlaps a piece');
  assert.equal(JSON.stringify([g.coins, g.turn, g.shots, g.seq]), before);
});

test('validation: bad x, angle, power, overlapping striker and invalid action are rejected without change', () => {
  const g = four();
  const before = JSON.stringify(g.coins);
  assert.equal(act(g, 'p0', flick(0.1)).ok, false);
  assert.equal(act(g, 'p0', flick(0.5, 0.5, 1.4)).ok, false);
  assert.equal(act(g, 'p0', flick(0.5, 0)).ok, false);
  assert.equal(act(g, 'p0', flick(0.5, 1.5)).ok, false);
  assert.equal(act(g, 'p0', { type: 'flick', x: NaN, angle: 0, power: 0.5 }).ok, false);
  assert.equal(act(g, 'p0', null).ok, false);
  assert.equal(act(g, 'p0', { type: 'dance' }).ok, false);
  assert.equal(JSON.stringify(g.coins), before);
  assert.equal(g.turn, 0);
});

test('pocketing your own coin gives an extra shot, and the coin counts for your team', () => {
  const g = four();
  g.coins = [coin('w1', 'w', 0.03, 0.03), coin('b1', 'b', 0.6, 0.6), coin('b2', 'b', 0.9, 0.9)];
  assert.equal(act(g, 'p0', flick(0.2, 0.05)).ok, true);
  assert.equal(g.score.w, 1);
  assert.equal(g.turn, 0, 'the same seat shoots again');
  assert.equal(onBoard(g, 'b'), 2);
});

test('a partner (seat 2, White) pockets for the White team, and the turn goes on to the next seat', () => {
  const g = four();
  g.turn = 2;
  g.coins = [coin('w1', 'w', 0.03, 0.03)]; // inside a pocket: pocketed on the first step of any shot
  act(g, 'p2', flick(0.5, 0.05));
  assert.equal(g.score.w, 1, 'the partner scores for White');
  assert.equal(g.score.b, 0);
  assert.equal(g.turn, 2, 'a pocket gives the same seat another shot');
});

test('a coin of the other colour stays down, counts for the other team and passes the turn', () => {
  const g = four();
  g.coins = [coin('b1', 'b', 0.03, 0.03), coin('w1', 'w', 0.6, 0.6)];
  act(g, 'p0', flick(0.2, 0.05));
  assert.deepEqual(g.score, { w: 0, b: 1 });
  assert.equal(g.turn, 1);
  assert.equal(onBoard(g, 'b'), 0, 'it does not go back to the centre');
  assert.equal(g.shot.others, 1); assert.match(g.log.at(-1), /for the other team/);
});

test('one of each colour in a shot: both count for their own team, and the shooter goes on', () => {
  const g = four(); g.coins = [coin('b1', 'b', 0.03, 0.03), coin('w1', 'w', 0.97, 0.03), coin('w2', 'w', 0.6, 0.6)];
  act(g, 'p0', flick(0.5, 0.05)); assert.deepEqual(g.score, { w: 1, b: 1 }); assert.equal(g.turn, 0);
});

test('a foul when the striker is pocketed: the shooter\'s coins of that shot go back, and one held coin goes back too', () => {
  const g = four();
  g.coins = [coin('w1', 'w', 0.6, 0.6)];
  g.score = { w: 2, b: 0 };
  const a = findShot(g, 0, 0.3, (s) => s.foul);
  act(g, 'p0', a);
  assert.equal(g.score.w, 1, 'one held coin went back');
  assert.equal(onBoard(g, 'w'), 2);
  assert.equal(g.turn, 1);
  assert.match(g.log.at(-1), /foul/);
});

test('the queen taken alone gives one shot to cover it: with an own coin it is held, without one it goes back and the turn passes', () => {
  const start = () => { const g = four(); g.score = { w: 2, b: 0 }; g.coins = [queen(0.03, 0.03), coin('w1', 'w', 0.6, 0.6), coin('b1', 'b', 0.7, 0.7)]; act(g, 'p0', flick(0.5, 0.05)); return g; };
  const g = start(); assert.equal(g.queenHeld, null); assert.equal(g.queenDue, 'w'); assert.equal(g.shot.queen, 'cover'); assert.equal(g.turn, 0, 'the same seat shoots again'); assert.equal(E.viewFor(g, 'p1').queenDue, 'w');
  assert.ok(!g.coins.some((c) => c.kind === 'queen'), 'it waits beside the board');
  g.coins[0].x = 0.03; g.coins[0].y = 0.03; act(g, 'p0', flick(0.5, 0.05)); assert.equal(g.queenHeld, 'w'); assert.equal(g.queenDue, null); assert.equal(g.shot.queen, 'covered'); assert.equal(g.turn, 0);
  for (const other of [false, true]) { const m = start(); if (other) { m.coins[1].x = 0.03; m.coins[1].y = 0.03; } act(m, 'p0', flick(0.5, 0.05)); assert.equal(m.shot.queen, 'back'); assert.equal(m.queenDue, null); assert.equal(m.turn, 1); assert.equal(m.coins.filter((c) => c.kind === 'queen').length, 1); assert.equal(m.score.b, other ? 1 : 0, 'a coin of the other colour covers nothing'); }
});

test('before the team has a coin down the queen goes straight back', () => {
  const g = four(); g.coins = [queen(0.03, 0.03), coin('w1', 'w', 0.6, 0.6)]; act(g, 'p0', flick(0.2, 0.05));
  assert.equal(g.queenHeld, null); assert.equal(g.queenDue, null); assert.equal(g.turn, 1); assert.ok(g.coins.some((c) => c.kind === 'queen'));
});

test('the queen is covered by the team pocketing one of its coins in the same shot', () => {
  const g = four();
  // the queen and a white coin each sit inside a different corner pocket, so one shot takes both
  g.coins = [queen(0.03, 0.03), coin('w1', 'w', 0.97, 0.03)];
  act(g, 'p0', flick(0.5, 0.05));
  assert.equal(g.queenHeld, 'w');
});

test('winning: the queen is covered with the last coin, and the team is named', () => {
  const g = four();
  g.coins = [queen(0.03, 0.03), coin('w9', 'w', 0.97, 0.03), coin('b1', 'b', 0.6, 0.6)];
  g.score = { w: 8, b: 0 };
  act(g, 'p0', flick(0.5, 0.05));
  assert.equal(g.phase, 'gameOver');
  assert.equal(g.winner, 'w');
  assert.equal(g.reason, 'all nine coins');
  assert.equal(E.viewFor(g, 'p2').winnerNames, 'P0 & P2');
  assert.equal(E.viewFor(g, 'p2').winner, 'w');
});

test('the queen comes before the last coin: pocketed too soon, anybody\'s last coin goes back', () => {
  const g = four(); g.coins = [queen(0.6, 0.6), coin('w9', 'w', 0.03, 0.03), coin('b1', 'b', 0.7, 0.7)]; g.score = { w: 8, b: 0 };
  act(g, 'p0', flick(0.5, 0.05)); assert.equal(g.phase, 'playing'); assert.equal(g.score.w, 8); assert.equal(onBoard(g, 'w'), 1); assert.equal(g.turn, 1, 'and the turn is over'); assert.equal(g.shot.early, 'w');
  const h = four(); h.coins = [queen(0.6, 0.6), coin('b9', 'b', 0.03, 0.03), coin('w1', 'w', 0.7, 0.7)]; h.score = { w: 0, b: 8 };
  act(h, 'p0', flick(0.5, 0.05)); assert.equal(h.phase, 'playing'); assert.equal(h.score.b, 8); assert.equal(onBoard(h, 'b'), 1);
});

test('once the queen is covered, the other team\'s last coin wins them the game, also in a foul', () => {
  const g = four(); g.coins = [coin('b9', 'b', 0.03, 0.03), coin('w1', 'w', 0.6, 0.6)]; g.score = { w: 3, b: 8 }; g.queenHeld = 'w';
  act(g, 'p0', flick(0.5, 0.05)); assert.equal(g.phase, 'gameOver'); assert.equal(g.winner, 'b');
  const h = four(); h.coins = [coin('b9', 'b', 0.97, 0.97), coin('w1', 'w', 0.5, 0.9)]; h.score = { w: 3, b: 8 }; h.queenHeld = 'w';
  const a = [0.2, 0.35, 0.5, 0.65, 0.8].map((x) => findShot(h, 0, x, (s) => s.foul)).find(Boolean); act(h, 'p0', a); assert.equal(h.winner, 'b'); assert.equal(h.score.w, 2, 'the penalty is still paid');
});

test('a foul while covering puts the queen back', () => {
  const g = four(); g.coins = [coin('w1', 'w', 0.6, 0.6)]; g.score = { w: 2, b: 0 }; g.queenDue = 'w';
  act(g, 'p0', findShot(g, 0, 0.3, (s) => s.foul)); assert.equal(g.queenDue, null); assert.equal(g.score.w, 1); assert.equal(g.coins.filter((c) => c.kind === 'queen').length, 1); assert.equal(g.turn, 1);
});

test('bots finish classic games by the rules: never nine without the queen covered, and hardly ever a draw', () => {
  const { withSkill } = require('../games/botSkill'); let draws = 0;
  for (let i = 0; i < 10; i++) {
    const rng = withSkill(mulberry32(i + 40), i % 2 ? 'fair' : 'sharp'), g = E.createGame(names(2 + (i % 3)));
    while (g.phase === 'playing') { assert.equal(act(g, g.players[g.turn].id, E.botAction(g, g.turn, rng)).ok, true); if (g.queenHeld === null) assert.ok(g.score.w < 9 && g.score.b < 9); assert.equal(g.coins.filter((c) => c.kind === 'queen').length + (g.queenHeld ? 1 : 0) + (g.queenDue ? 1 : 0), 1); }
    if (g.draw) draws++; else { assert.equal(g.score[g.winner], 9); assert.notEqual(g.queenHeld, null); }
  }
  assert.ok(draws <= 1, `${draws} draws`);
});

test('a returned disc never shares an id with a disc already on the board (the opening uses c1 to c18)', () => {
  const g = four();
  g.coins = [...E.opening(), coin('b99', 'b', 0.03, 0.03)]; g.score.b = 8; // the last black coin goes in before the queen: back to the centre
  assert.equal(act(g, 'p0', flick(0.2, 0.05)).ok, true);
  const ids = g.coins.map((c) => c.id);
  assert.equal(new Set(ids).size, ids.length, 'every disc on the board has its own id');
  assert.equal(onBoard(g, 'b'), 10, 'the returned black coin is back on the board');
});

test('resignation: the other team wins', () => {
  const g = four();
  assert.equal(act(g, 'p0', { type: 'resign' }).ok, true);
  assert.equal(g.winner, 'b');
  assert.equal(g.reason, 'resignation');
  assert.equal(act(g, 'p1', flick(0.5)).error, 'The game is over');
});

test('resignation is allowed for any seated player, not only the one to move', () => {
  const g = four();
  assert.equal(g.turn, 0);
  assert.equal(act(g, 'p2', { type: 'resign' }).ok, true, 'seat 2 may resign while seat 0 is to play');
  assert.equal(g.phase, 'gameOver');
  assert.equal(g.winner, 'b', 'seat 2 is White, so Black wins');
});

test('resignation in a three-player game: the winner is the opposite colour, not the next seat (which can share the colour)', () => {
  const g = E.createGame(names(3));
  g.turn = 2;
  assert.equal(act(g, 'p2', { type: 'resign' }).ok, true);
  assert.equal(g.winner, 'b', 'seat 2 (White) resigned: Black wins, even though seat 0 is also White');
});

test('a stranger cannot resign, and an unknown player is rejected before anything else', () => {
  const g = four();
  assert.equal(act(g, 'nobody', { type: 'resign' }).ok, false);
  assert.equal(g.phase, 'playing');
});

test('view: only the seat to move has myTurn; the board, team scores and the last shot are shown', () => {
  const g = four();
  act(g, 'p0', flick(0.5, 0.05));
  const v = E.viewFor(g, 'p1');
  assert.equal(v.myTurn, true);
  assert.equal(E.viewFor(g, 'p0').myTurn, false);
  assert.equal(v.board.length, g.coins.length);
  assert.equal(v.shot.seat, 0);
  assert.ok(v.shot.keyframes.length > 1);
  assert.equal(v.mySide, 1);
  assert.equal(E.viewFor(g, 'nobody').myTurn, false);
});

test('the bot always returns a flick the rules accept, from any seat', () => {
  const rng = mulberry32(5);
  const g = four();
  for (let i = 0; i < 8; i++) {
    const seat = g.turn;
    const a = E.botAction(g, seat, rng);
    assert.equal(a.type, 'flick');
    assert.equal(act(g, 'p' + seat, a).ok, true, JSON.stringify(a));
  }
});

test('a four-player bot game keeps the pieces consistent: each colour has nine between board and team, the queen is never duplicated', () => {
  const rng = mulberry32(11);
  const g = four();
  for (let turn = 0; turn < 60 && g.phase === 'playing'; turn++) {
    const seat = g.turn;
    assert.equal(act(g, 'p' + seat, E.botAction(g, seat, rng)).ok, true);
    assert.equal(onBoard(g, 'w') + g.score.w, 9, 'white coins: board plus held');
    assert.equal(onBoard(g, 'b') + g.score.b, 9, 'black coins: board plus held');
    const queens = g.coins.filter((c) => c.kind === 'queen').length;
    assert.equal(queens + (g.queenHeld === null ? 0 : 1) + (g.queenDue ? 1 : 0), 1, 'the queen is on the board, waiting for its cover or held, never two of them');
  }
});

test('registry: carrom is registered and its plugin never throws on bad input', () => {
  assert.equal(games.get('carrom').id, 'carrom');
  const plugin = require('../games/carrom');
  const inst = plugin.create(names(4), {}, mulberry32(2));
  assert.deepEqual(inst.awaiting(), ['p0']);
  assert.equal(inst.act('p0', { type: 'flick', x: 'nope' }).ok, false);
  assert.equal(inst.act('p0', undefined).ok, false);
});

test('results: each seat is judged by its own colour, and a resignation gives the other colour the win', () => {
  const plugin = require('../games/carrom');
  const players = names(2);
  const first = plugin.create(players, {}, () => 0.5);
  first.act('p0', { type: 'resign' });
  const r = first.results();
  assert.equal(r[1].winner, true); assert.equal(r[1].score, 1);
  assert.equal(r[0].winner, false); assert.equal(r[0].score, 0);
  const second = plugin.create(players, {}, () => 0.5);
  second.act('p1', { type: 'resign' });
  const r2 = second.results();
  assert.equal(r2[0].winner, true); assert.equal(r2[0].score, 1);
  assert.equal(r2[1].winner, false); assert.equal(r2[1].score, 0);
});

test('scrubbing a deleted player keeps the phase (a player named like a field), and only the name changes', () => {
  const plugin = require('../games/carrom');
  const players = [{ id: 'p0', name: 'playing' }, { id: 'p1', name: 'Bo' }];
  const inst = plugin.create(players, {}, () => 0.5);
  inst.scrub(['playing'], 'Deleted player');
  const v = inst.view('p1');
  assert.equal(v.phase, 'playing');
  assert.equal(v.players[0].name, 'Deleted player');
  assert.equal(v.players[1].name, 'Bo');
});

test('account deletion scrubs names only: a player named like a colour keeps the colours', () => {
  const players = [{ id: 'a', name: 'w' }, { id: 'b', name: 'Bo' }];
  const instance = games.get('carrom').create(players, {}, () => 0.5);
  const colours = () => JSON.stringify(instance.view('a')).match(/"colour":"[wb]"/g);
  const before = colours();
  instance.scrub(['w', 'Bo'], 'Someone');
  assert.deepEqual(colours(), before, 'the seat colours are unchanged');
  assert.equal(players[0].name, 'Someone');
});

test('a scoring bot holds its extra shot through the viewer setup, keyframes and playback tail', () => {
  const pacing = require('../games/pacing');
  const g = E.createGame([{ id: 'p0', name: 'Bot', bot: true }, { id: 'p1', name: 'Viewer' }]);
  g.coins = [coin('w1', 'w', 0.03, 0.03)];
  assert.equal(act(g, 'p0', flick(0.5, 0.8)).ok, true);
  assert.equal(g.shot.scored, 1);
  assert.equal(g.turn, 0, 'the scoring bot keeps its turn');
  const playbackMs = 1250 + g.shot.keyframes.at(-1).t * 1000 + 250;
  assert.ok(pacing.remaining(g) >= playbackMs, 'the next shot waits for the previous playback to finish');
});


test('opening: the colours alternate round the inner ring of six and the outer ring of twelve', () => {
  const g = four();
  const centre = g.coins.find((c) => c.kind === 'queen');
  const ring = (lo, hi) => g.coins.filter((c) => c.kind === 'coin' && Math.hypot(c.x - centre.x, c.y - centre.y) > lo && Math.hypot(c.x - centre.x, c.y - centre.y) < hi)
    .sort((a, b) => Math.atan2(a.y - centre.y, a.x - centre.x) - Math.atan2(b.y - centre.y, b.x - centre.x));
  const inner = ring(0, 0.06), outer = ring(0.06, 0.2);
  assert.equal(inner.length, 6);
  assert.equal(outer.length, 12);
  for (const r of [inner, outer]) r.forEach((c, i) => assert.notEqual(c.colour, r[(i + 1) % r.length].colour, 'neighbours in a ring differ'));
});

test('a shot reports its impacts as [time, kind, speed] for the clients to make a sound for', () => {
  const g = four();
  const p = pl(g, 0, flick(0.5, 1, 0));
  assert.ok(Array.isArray(p.shot.events) && p.shot.events.length > 0);
  for (const [t, kind, speed] of p.shot.events) {
    assert.ok(t >= 0 && [0, 1, 2].includes(kind) && speed > 0);
  }
  assert.equal(p.shot.events[0][1], 0, 'the first impact is the striker hitting the opening');
});

test('a shot carries its start, and played again from that (as JSON) it ends on the very same board', () => {
  const g = four();
  assert.equal(act(g, 'p0', flick(0.44, 0.9, 0.08)).ok, true);
  const { start, keyframes } = JSON.parse(JSON.stringify(E.viewFor(g, 'p1').shot));
  assert.equal(start.v, P.VERSION);
  const [x, y, vx, vy] = start.striker;
  const again = P.simulate([...start.board, { id: 'striker', kind: 'striker', x, y, vx, vy, r: P.RADIUS.striker }]);
  assert.deepEqual(again.keyframes, keyframes);
  for (const c of g.coins) { const d = again.discs.find((q) => q.id === c.id); if (d) assert.deepEqual([d.x, d.y], [c.x, c.y]); }
});

test('bots aim: with a coin in front of a pocket a sharp bot nearly always pockets it, and an easy one misses more often', () => {
  const { withSkill } = require('../games/botSkill');
  const rate = (skill) => { let hit = 0; for (let i = 0; i < 60; i++) { const rng = withSkill(mulberry32(i), skill), g = two(); g.coins = [coin('w1', 'w', 0.14, 0.8), coin('w2', 'w', 0.5, 0.5), coin('b1', 'b', 0.8, 0.5), queen(0.6, 0.6)]; if (pl(g, 0, E.botAction(g, 0, rng)).shot.scored) hit++; } return hit / 60; };
  const sharp = rate('sharp'), easy = rate('easy');
  assert.ok(sharp > 0.7, `sharp ${sharp}`); assert.ok(easy < sharp - 0.1, `easy ${easy}, sharp ${sharp}`);
});

const points = (n = 2) => E.createGame(names(n), { mode: 'points' });
test('points: any coin counts for whoever pockets it and earns another shot, black 10 and white 20', () => {
  const g = points(); g.coins = [coin('b1', 'b', 0.14, 0.8), coin('w1', 'w', 0.86, 0.8), coin('w2', 'w', 0.5, 0.5), queen(0.6, 0.6)];
  const a = [0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8].map((x) => findShot(g, 0, x, (s) => !s.foul && s.pocketed.length === 1 && s.pocketed[0].colour === 'b')).find(Boolean);
  assert.ok(a, 'a shot that pockets the black coin'); assert.equal(act(g, 'p0', a).ok, true);
  assert.deepEqual(g.score, { w: 10, b: 0 }); assert.deepEqual(g.held.w, { w: 0, b: 1 }); assert.equal(g.turn, 0, 'White goes again'); assert.equal(onBoard(g, 'b'), 0, 'it does not go back');
  assert.equal(two().points, false, 'the classic game is the default'); assert.equal(E.viewFor(two(), 'p0').goal, 9); assert.equal(E.viewFor(g, 'p0').goal, 160);
});
test('points: the queen taken alone may be covered by any coin in the next shot, for 50 more', () => {
  const g = points(); g.coins = [queen(0.03, 0.03), coin('b1', 'b', 0.6, 0.6), coin('w1', 'w', 0.7, 0.7)]; act(g, 'p0', flick(0.5, 0.05)); assert.equal(g.queenDue, 'w'); assert.equal(g.score.w, 0); assert.equal(g.turn, 0);
  g.coins[0].x = 0.03; g.coins[0].y = 0.03; act(g, 'p0', flick(0.5, 0.05)); assert.equal(g.queenHeld, 'w'); assert.equal(g.score.w, 60);
});
test('points: a foul puts back the coins of the shot and one the team holds, a black one first', () => {
  const g = points(); g.coins = [queen(0.5, 0.9)]; g.held.w = { w: 2, b: 1 }; g.score.w = 50;
  let a = null; for (const x of [0.2, 0.35, 0.5, 0.65, 0.8]) a = a || findShot(g, 0, x, (s) => s.foul);
  assert.ok(a, 'a shot that loses the striker'); act(g, 'p0', a);
  assert.equal(g.score.w, 40); assert.deepEqual(g.held.w, { w: 2, b: 0 }); assert.equal(onBoard(g, 'b'), 1);
});
test('points: bots finish every game, no coin is lost on the way, and the winner has 160 or more', () => {
  const { withSkill } = require('../games/botSkill');
  for (let i = 0; i < 12; i++) {
    const rng = withSkill(mulberry32(i + 5), i % 2 ? 'fair' : 'sharp'), n = 2 + (i % 3), g = points(n);
    while (g.phase === 'playing') {
      act(g, g.players[g.turn].id, E.botAction(g, g.turn, rng));
      const held = g.held.w.w + g.held.w.b + g.held.b.w + g.held.b.b;
      assert.equal(held + g.coins.filter((c) => c.kind === 'coin').length, 18);
      for (const c of ['w', 'b']) assert.equal(g.score[c], g.held[c].w * 20 + g.held[c].b * 10 + (g.queenHeld === c ? 50 : 0));
    }
    assert.equal(g.draw, false, `game ${i} is decided`); assert.ok(g.score[g.winner] >= 160 && g.score[g.winner === 'w' ? 'b' : 'w'] < 160);
  }
});

console.log(`\n${passed} carrom engine tests passed`);
