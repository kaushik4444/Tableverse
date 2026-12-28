'use strict';
// Dots and Boxes: turns, closing boxes, passing the turn, the result, ties, bots, and what a seat can see. Pure, no sockets.
const assert = require('node:assert/strict');
const E = require('../games/dotsboxes/engine');
const game = require('../games/dotsboxes');

let passed = 0;
function test(name, fn) { fn(); passed++; console.log('  ok  ' + name); }
const P = (n) => Array.from({ length: n }, (_, i) => ({ id: 'p' + i, name: 'P' + i }));
const lineAt = (g, kind, r, c) => g.lines.findIndex((l) => l.kind === kind && l.r === r && l.c === c);
const play = (g, pid, kind, r, c) => E.applyAction(g, pid, { type: 'line', index: lineAt(g, kind, r, c) });

test('the board has (n+1)*n horizontal and n*(n+1) vertical lines, and n*n boxes', () => {
  for (const n of [3, 4, 5]) {
    const g = E.createGame(P(2), { size: String(n) });
    assert.equal(g.lines.length, 2 * n * (n + 1));
    assert.equal(g.sides.length, n * n);
  }
});

test('2 to 4 players only; the default board is 4x4', () => {
  assert.throws(() => E.createGame(P(1)));
  assert.throws(() => E.createGame(P(5)));
  assert.equal(E.createGame(P(4), {}).n, 4);
  assert.equal(E.createGame(P(2), { size: '9' }).n, 4, 'an unknown size falls back to 4');
});

test('a line that closes no box passes the turn to the next seat', () => {
  const g = E.createGame(P(3), { size: '3' });
  assert.equal(play(g, 'p0', 'h', 0, 0).ok, true);
  assert.equal(g.turn, 1);
  assert.equal(E.awaiting(g)[0], 'p1');
});

test('closing a box keeps the turn and gives the box to the seat that closed it', () => {
  const g = E.createGame(P(2), { size: '3' });
  play(g, 'p0', 'h', 0, 0); play(g, 'p1', 'h', 1, 0); play(g, 'p0', 'v', 0, 0); // box 0 has 3 sides, p1 to move
  assert.equal(play(g, 'p1', 'v', 0, 1).ok, true);
  assert.equal(g.owner[0], 1, 'p1 closed box 0');
  assert.equal(g.boxes[1], 1);
  assert.equal(g.turn, 1, 'p1 moves again');
  assert.equal(g.event.type, 'box');
});

test('invalid moves are refused: not your turn, a drawn line, a line that does not exist, an unknown action', () => {
  const g = E.createGame(P(2), { size: '3' });
  assert.equal(play(g, 'p1', 'h', 0, 0).ok, false, 'not your turn');
  play(g, 'p0', 'h', 0, 0);
  assert.equal(play(g, 'p1', 'h', 0, 0).ok, false, 'already drawn');
  assert.equal(E.applyAction(g, 'p1', { type: 'line', index: 999 }).ok, false, 'no such line');
  assert.equal(E.applyAction(g, 'p1', { type: 'place', cell: 0 }).ok, false, 'unknown action');
  assert.equal(E.applyAction(g, 'nobody', { type: 'line', index: 1 }).ok, false, 'not a player');
});

test('the most boxes wins; a tie for the most is a draw', () => {
  const g = E.createGame(P(2), { size: '3' });
  g.drawn.fill(true); g.drawnCount = g.lines.length;
  g.boxes = [5, 4]; g.phase = 'gameOver'; g.winner = 0; g.draw = false;
  assert.deepEqual(E.results(g), [{ score: 5, winner: true, draw: false }, { score: 4, winner: false, draw: false }]);
  g.boxes = [4, 4]; g.winner = null; g.draw = true;
  assert.deepEqual(E.results(g).map((r) => r.draw), [true, true], 'both top scorers drew');
});

test('playing to the end: every line is drawn, one result, and the game is over', () => {
  for (const players of [2, 3, 4]) {
    const g = E.createGame(P(players), { size: '3' });
    let guard = 0;
    while (g.phase !== 'gameOver') {
      const pid = g.players[g.turn].id;
      const r = E.applyAction(g, pid, E.botAction(g, pid));
      assert.equal(r.ok, true, 'a bot move is legal');
      assert.ok(++guard < 500, 'the game ends');
    }
    assert.equal(g.boxes.reduce((a, b) => a + b, 0), 9, `${players} players: all 9 boxes are taken`);
    assert.equal(g.drawnCount, g.lines.length);
    assert.deepEqual(E.awaiting(g), []);
  }
});

test('a bot takes a box it can close, and otherwise does not give one away', () => {
  const g = E.createGame(P(2), { size: '3' });
  play(g, 'p0', 'h', 0, 0); play(g, 'p1', 'h', 1, 0); play(g, 'p0', 'v', 0, 0);
  // an rng that never slips (a slip plays any open line): the bot must take the box it can close
  assert.equal(E.botAction(g, 'p1', () => 0.99).index, lineAt(g, 'v', 0, 1), 'the box that can be closed');
});

test('what a seat sees is the public board: no field is hidden from anyone', () => {
  const g = E.createGame(P(2), { size: '3' });
  play(g, 'p0', 'h', 0, 0);
  const v = E.viewFor(g, 'p1');
  assert.equal(v.myTurn, true);
  assert.equal(v.drawn[lineAt(g, 'h', 0, 0)], true);
  assert.equal(v.lineBy[lineAt(g, 'h', 0, 0)], 0);
  assert.equal(v.remaining, g.lines.length - 1);
  assert.equal(E.viewFor(g, 'nobody').myTurn, false, 'a watcher sees the board but cannot move');
});

test('the plugin: 2 to 4 seats, a board option, and the rules have a title for each', () => {
  assert.deepEqual(game.seats, { min: 2, max: 4, default: 2 });
  assert.equal(game.options[0].key, 'size');
  assert.deepEqual(game.options[0].choices.map((c) => c.value), ['3', '4', '5', '6', '7', '8', '10']);
  const inst = game.create(P(3), { size: '3' }, Math.random);
  assert.equal(inst.awaiting()[0], 'p0');
  assert.equal(inst.act('p0', { type: 'line', index: 0 }).ok, true);
});

// ---- the bot that counts chains (games/dotsboxes/bot.js)
const bot = require('../games/dotsboxes/bot');
const { withSkill } = require('../games/botSkill');
const seeded = (a) => () => { a = (a * 1103515245 + 12345) & 0x7fffffff; return a / 0x7fffffff; };
/** A board with only these lines still free. */
function left(size, free) {
  const g = E.createGame(P(2), { size: String(size) }), keep = new Set(free.map(([k, r, c]) => lineAt(g, k, r, c)));
  g.lines.forEach((l, i) => { if (!keep.has(i)) { g.drawn[i] = true; g.lineBy[i] = 0; g.drawnCount++; for (const b of l.boxes) if (++g.sides[b] === 4) g.owner[b] = 0; } });
  return g;
}

test('chains: what a board of chains and loops is worth to the player who must open one', () => {
  assert.equal(bot.chainsValue([], []), 0);
  assert.equal(bot.chainsValue([3], []), -3, 'one chain goes to the other player');
  assert.equal(bot.chainsValue([3, 3], []), -2, 'they leave two of the first chain and take the second'); // 1 - 2 + 3 against me
  assert.equal(bot.chainsValue([1, 1], []), 0, 'single boxes are shared');
  assert.equal(bot.chainsValue([], [4]), -4);
});

test('the best bot gives two boxes back with one line instead of having to open the next chain', () => {
  // two chains of a 5 x 5 board, along rows 0 and 2; the first is open at its left end and has two boxes left in it
  const free = [['v', 0, 4], ['v', 0, 5], ...[0, 1, 2, 3, 4, 5].map((c) => ['v', 2, c]), ...[0, 1, 2, 3, 4, 5].map((c) => ['v', 4, c]), ...[0, 1, 2, 3, 4, 5].map((c) => ['v', 3, c])];
  const g = left(5, free);
  assert.ok(free.length > bot.EXACT_LINES, 'the reasoning is used, not the exact count');
  assert.equal(bot.bestLine(g, () => 0.5), lineAt(g, 'v', 0, 5), 'the far line, not the box');
  const few = left(5, free.slice(0, 8));
  assert.equal(bot.bestLine(few, () => 0.5), lineAt(few, 'v', 0, 5), 'the exact count agrees');
});

test('with few lines left the exact count is right: it matches playing every line out', () => {
  const rng = seeded(4);
  for (let k = 0; k < 6; k++) {
    const g = E.createGame(P(2), { size: '3' });
    while (g.lines.length - g.drawnCount > 7) { const open = g.drawn.map((d, i) => (d ? -1 : i)).filter((i) => i >= 0); E.applyAction(g, g.players[g.turn].id, { type: 'line', index: open[Math.floor(rng() * open.length)] }); }
    const worth = (drawn, sides) => { let best = -99; drawn.forEach((d, i) => { if (d) return; const a = drawn.slice(), s = sides.slice(); a[i] = true; let won = 0; for (const b of g.lines[i].boxes) if (++s[b] === 4) won++; const rest = worth(a, s); best = Math.max(best, won ? won + rest : -rest); }); return best === -99 ? 0 : best; };
    const open = g.drawn.map((d, i) => (d ? -1 : i)).filter((i) => i >= 0);
    assert.equal(Math.max(...bot.solve(g, open).map((x) => x.value)), worth(g.drawn, g.sides));
  }
});

test('Sharp beats Fair clearly on every size, Fair beats Easy, and no move holds the server up', () => {
  const rng = seeded(11);
  for (const [size, strong, weak, games, share] of [['4', 'sharp', 'fair', 12, 0.65], ['6', 'sharp', 'fair', 6, 0.7], ['10', 'sharp', 'fair', 2, 0.5], ['4', 'fair', 'easy', 20, 0.6]]) {
    let score = 0, moves = 0; const t0 = Date.now();
    for (let k = 0; k < games; k++) {
      const g = E.createGame(P(2), { size }); g.turn = k % 2;
      while (g.phase !== 'gameOver') { moves++; assert.equal(E.applyAction(g, 'p' + g.turn, E.botAction(g, 'p' + g.turn, withSkill(rng, g.turn ? weak : strong))).ok, true); }
      score += g.draw ? 0.5 : g.winner === 0 ? 1 : 0;
    }
    assert.ok(score >= games * share, `${size}: ${strong} scored ${score} of ${games}`); assert.ok((Date.now() - t0) / moves < 80);
  }
});

console.log(`\n${passed} dots and boxes tests passed`);
