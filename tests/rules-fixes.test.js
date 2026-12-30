'use strict';
// What the rules say and what the engines do, for the cases a review of every game found apart: each test plays the exact table.
const test = require('node:test');
const assert = require('node:assert/strict');
const games = require('../games');
const people = (n) => Array.from({ length: n }, (_, i) => ({ id: 'p' + i, name: 'P' + i }));

test('Carrom: once the queen is covered, either side wins by clearing its nine', () => {
  const E = require('../games/carrom/engine');
  const g = E.createGame(people(2));
  // Black's ninth coin sits right in front of a pocket, and White holds the queen
  const P = require('../public/games/carrom-physics');
  g.turn = 1; g.score = { w: 3, b: 8 }; g.queenHeld = 'w';
  let won = false;
  for (let i = 0; i < 80 && !won; i++) { // the same easy shot until it goes in: the bot's hand strays a little
    g.turn = 1; g.coins = [{ id: 'c1', kind: 'coin', colour: 'b', x: 0.93, y: 0.07, r: P.RADIUS.coin }];
    E.applyAction(g, 'p1', { ...E.botAction(g, 1, Math.random), seq: g.seq });
    g.queenHeld = 'w'; g.score = g.phase === 'gameOver' ? g.score : { w: 3, b: 8 };
    won = g.phase === 'gameOver';
  }
  assert.equal(won, true); assert.equal(g.winner, 'b');
});

test('Carrom for three: Black, alone, shoots every second turn', () => {
  const E = require('../games/carrom/engine');
  const g = E.createGame(people(3)), order = [];
  for (let i = 0; i < 40 && g.phase === 'playing' && order.length < 8; i++) {
    const seat = g.turn; if (order[order.length - 1] !== seat) order.push(seat);
    E.applyAction(g, 'p' + seat, { ...E.botAction(g, seat, Math.random), seq: g.seq });
  }
  order.forEach((s, i) => { if (i) assert.equal((s === 1) !== (order[i - 1] === 1), true, `the colours alternate: ${order}`); });
  const whites = order.filter((s) => s !== 1);
  whites.forEach((s, i) => { if (i) assert.notEqual(s, whites[i - 1], `the two Whites take turns: ${order}`); });
});

test('Cup Pong: two sides clearing each other does not cost a third side its last chance', () => {
  const E = require('../games/cuppong/engine');
  const src = E.createGame(people(4), { teams: false, last: true, rng: () => 0.5 });
  src.sides[0].extra = src.sides[1].extra = true;
  const v = E.viewFor(src, 'p2');
  assert.deepEqual(v.sides.map((s) => s.extra), [true, true, false, false]);
});

test('Cup Pong: when the rival of a last chance leaves, that side stands up three cups', () => {
  const E = require('../games/cuppong/engine');
  const g = E.createGame(people(3), { teams: false, last: true, rng: () => 0.5 });
  g.sides[0].cups = []; g.last = { side: 0, against: 1 }; g.turn = 0; g.ball = 0;
  assert.equal(E.applyAction(g, 'p1', { type: 'resign' }).ok, true);
  assert.equal(g.phase, 'playing'); assert.equal(g.last, null);
  assert.equal(g.sides[0].cups.length, 3); assert.equal(g.sides[0].out, false); assert.equal(g.sides[1].out, true);
});

test('Cup Pong: a side still standing at the throw limit is placed above every side that is out', () => {
  const E = require('../games/cuppong/engine');
  const g = E.createGame(people(4), { teams: false, last: true, rng: () => 0.5 });
  for (const s of [0, 3]) { g.sides[s].out = true; g.sides[s].cups = []; g.outs.push(s); }
  g.phase = 'gameOver'; g.winner = 2;
  assert.deepEqual(E.results(g).map((r) => r.score), [0, 2, 3, 1]);
});

test('Ludo: players with as many tokens home share their place', () => {
  const E = require('../games/ludo/engine');
  const g = E.createGame(people(4), { end: 'first' }, () => 0.5);
  g.tokens[1] = g.tokens[1].map(() => g.geo.finished); g.tokens[3][0] = g.geo.finished;
  g.finishedOrder = [1, 3, 0, 2]; g.winner = 1; g.phase = 'gameOver';
  assert.deepEqual(E.placesOf(g), [3, 1, 3, 2]);
});

test('Snakes and Ladders: two players on one square share their place', () => {
  const E = require('../games/snakesladders/engine'), make = E.createGame;
  let g; E.createGame = (...a) => (g = make(...a));
  const s = games.get('snakesladders').create(people(4), {}, () => 0.5);
  E.createGame = make;
  g.pos = [40, 100, 40, 12]; g.winner = 1; g.phase = 'gameOver';
  assert.deepEqual(s.results().map((r) => r.best), [2, 1, 2, 4]);
  assert.deepEqual(s.results().map((r) => r.score), [3, 4, 3, 1]);
});

test('Property Rivals: a net-worth goal is never met by the starting coins, and a debtor cannot spend', () => {
  const E = require('../games/propertyrivals/engine'), A = require('../games/propertyrivals/actions');
  assert.equal(E.createGame(people(2), { startCash: '2000', rounds: 'nw2000' }).options.goal, 3000);
  assert.equal(E.createGame(people(2), { startCash: '1500', rounds: 'nw2000' }).options.goal, 2000);
  const g = E.createGame(people(2), {}); g.phase = 'debt'; g.debt = { from: 0, to: 1, amount: 9000, per: 0 };
  assert.equal(A.applyAction(g, 'p0', { type: 'build', square: 1 }).error, 'Pay what you owe first');
  assert.deepEqual(A.viewFor(g, 'p0').can.build, []);
});

test('Poker: players who go out are placed by how long they lasted', () => {
  const E = require('../games/poker/engine');


  let g; const make = E.createGame; E.createGame = (...a) => (g = make(...a));
  const room = games.get('poker').create(people(5), { limit: 'last' }, (() => { let x = 7; return () => { x = (x * 16807) % 2147483647; return x / 2147483647; }; })()); E.createGame = make;
  for (let i = 0; i < 60000 && !room.isOver(); i++) { const ids = room.awaiting(); if (!ids.length) { if (!room.act('p0', { type: 'continue' }).ok) break; continue; } for (const id of ids) { const a = room.botAction(id); if (a) room.act(id, a); } }
  assert.equal(room.isOver(), true);
  const out = g.standings.filter((o) => o.chips === 0);
  for (let k = 1; k < out.length; k++) { const a = g.players[out[k - 1].player], b = g.players[out[k].player]; assert.ok(a.outHand > b.outHand || (a.outHand === b.outHand && a.outStack >= b.outStack)); }
  assert.ok(new Set(g.standings.map((o) => o.rank)).size > 2, 'not everybody who is out shares second place');
});
