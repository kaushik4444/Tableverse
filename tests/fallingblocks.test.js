'use strict';
// Falling Blocks: piece shapes, drops, clearing rows, garbage, topping out, bots, and what a seat can see. Pure, no sockets.
const assert = require('node:assert/strict');
const E = require('../games/fallingblocks/engine');
const game = require('../games/fallingblocks');

let passed = 0;
function test(name, fn) { fn(); passed++; console.log('  ok  ' + name); }
// A drop lands the block and starts its lock delay; a second drop on the same spot locks it at once. Most tests want the locked well.
function dropLock(g, who, action) {
  const first = E.applyAction(g, who, action);
  return first.ok ? E.applyAction(g, who, action) : first;
}
const P = (n) => Array.from({ length: n }, (_, i) => ({ id: 'p' + i, name: 'P' + i }));
const rng = (seed = 3) => () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
const cellsOf = (g, who, r, c) => g.boards[who][r * E.W + c];
/** A fixed first sequence, so a test knows which piece each player holds. */
const withPieces = (g, kinds) => { g.pieces = kinds.slice(); return g; };
/** Fills the bottom rows of a well, leaving the given columns empty in each row. */
const fillRows = (board, rows, emptyCols) => {
  for (const r of rows) for (let c = 0; c < E.W; c++) if (!emptyCols.includes(c)) board[r * E.W + c] = 'X';
};

test('1 to 4 players: one player alone is a solo game, and zero or five are refused', () => {
  assert.throws(() => E.createGame(P(0), {}));
  assert.throws(() => E.createGame(P(5), {}));
  assert.equal(E.createGame(P(2), {}).boards.length, 2);
  assert.equal(E.createGame(P(4), {}).boards.length, 4);
});

test('every piece has four cells, and four rotations that keep four cells', () => {
  for (const kind of E.KINDS) {
    const turns = E.ROTATIONS[kind];
    assert.equal(turns.length, 4);
    for (const cells of turns) {
      assert.equal(cells.length, 4, kind);
      assert.equal(Math.min(...cells.map(([r]) => r)), 0, 'normalised to the top');
      assert.equal(Math.min(...cells.map(([, c]) => c)), 0, 'normalised to the left');
    }
  }
  // the I piece is four in a row at rotation 0 and four in a column at rotation 1
  assert.deepEqual(E.ROTATIONS.I[0], [[0, 0], [0, 1], [0, 2], [0, 3]]);
  assert.deepEqual(E.ROTATIONS.I[1], [[0, 0], [1, 0], [2, 0], [3, 0]]);
});

test('the lock event names the kind of block and the row it landed on, before any row cleared (pages animate the fall from it)', () => {
  const g = E.createGame([{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }], { pace: 'slow' }, () => 0.5, () => 0);
  g.pieces = ['T', 'O', 'L', 'S'];
  assert.equal(dropLock(g, 'a', { type: 'drop', piece: 0, x: 3, rot: 0 }).ok, true);
  const e = E.viewFor(g, 'b').event;
  assert.deepEqual([e.type, e.by, e.kind, e.x, e.rot, e.y], ['lock', 0, 'T', 3, 0, E.H - 2]);
});

test('a drop falls as far as it can and locks in the well', () => {
  const g = withPieces(E.createGame(P(2), {}, rng()), ['O', 'O']);
  assert.equal(dropLock(g, 'p0', { type: 'drop', piece: 0, x: 0, rot: 0 }).ok, true);
  assert.equal(cellsOf(g, 0, 19, 0), 'O');
  assert.equal(cellsOf(g, 0, 19, 1), 'O');
  assert.equal(cellsOf(g, 0, 18, 0), 'O');
  assert.equal(cellsOf(g, 0, 18, 1), 'O');
  assert.equal(g.count[0], 1);
});

test('invalid drops are refused: a bad column, a bad rotation, a piece that does not fit, an unknown action', () => {
  const g = withPieces(E.createGame(P(2), {}, rng()), ['I', 'I']);
  assert.equal(dropLock(g, 'p0', { type: 'drop', piece: 0, x: 9, rot: 0 }).ok, false, 'an I piece flat at column 9 runs off the well');
  assert.equal(dropLock(g, 'p0', { type: 'drop', piece: 0, x: 0, rot: 4 }).ok, false);
  assert.equal(dropLock(g, 'p0', { type: 'drop', piece: 0, x: 0.5, rot: 0 }).ok, false);
  assert.equal(E.applyAction(g, 'p0', { type: 'spin' }).ok, false);
  assert.equal(dropLock(g, 'nobody', { type: 'drop', piece: 0, x: 0, rot: 0 }).ok, false);
  assert.equal(g.count[0], 0, 'refused moves place nothing');
});

test('there is no turn: both players can drop at once, in any order, and nobody is awaited', () => {
  const g = withPieces(E.createGame(P(3), {}, rng(), () => 0), ['T', 'T', 'T']);
  assert.deepEqual(E.awaiting(g), []);
  assert.equal(dropLock(g, 'p2', { type: 'drop', piece: 0, x: 3, rot: 0 }).ok, true);
  assert.equal(dropLock(g, 'p0', { type: 'drop', piece: 0, x: 3, rot: 0 }).ok, true);
});

test('a full row clears and counts for its player', () => {
  const g = withPieces(E.createGame(P(2), {}, rng()), ['O', 'I']);
  fillRows(g.boards[0], [19], [0, 1]);
  dropLock(g, 'p0', { type: 'drop', piece: 0, x: 0, rot: 0 });
  assert.equal(g.lines[0], 1);
  assert.equal(g.lines[1], 0);
  assert.equal(cellsOf(g, 0, 19, 0), 'O', 'the O piece that sat one row up has fallen into the cleared row');
  assert.equal(cellsOf(g, 0, 19, 2), null, 'the cleared row is gone');
});

test('clearing two rows sends one garbage row to each other player, with one gap', () => {
  const g = withPieces(E.createGame(P(2), {}, rng()), ['O', 'T']);
  fillRows(g.boards[0], [18, 19], [0, 1]);
  dropLock(g, 'p0', { type: 'drop', piece: 0, x: 0, rot: 0 });
  assert.equal(g.lines[0], 2);
  const bottom = g.boards[1].slice(19 * E.W);
  assert.equal(bottom.filter((v) => v === 'G').length, E.W - 1, 'one gap in the garbage row');
  assert.equal(bottom.filter((v) => v === null).length, 1);
});

test('clearing four rows at once sends four garbage rows', () => {
  const g = withPieces(E.createGame(P(2), {}, rng()), ['I', 'T']);
  fillRows(g.boards[0], [16, 17, 18, 19], [0]);
  dropLock(g, 'p0', { type: 'drop', piece: 0, x: 0, rot: 1 });
  assert.equal(g.lines[0], 4);
  const garbageRows = [...Array(E.H).keys()].filter((r) => g.boards[1].slice(r * E.W, r * E.W + E.W).filter((v) => v === 'G').length === E.W - 1);
  assert.equal(garbageRows.length, 4);
});

test('a block pushed past the top by garbage tops that player out, and the game ends with the other as winner', () => {
  const g = withPieces(E.createGame(P(2), {}, rng()), ['O', 'T']);
  fillRows(g.boards[0], [18, 19], [0, 1]);
  g.boards[1][0] = 'X'; // a block at the very top of player 1's well
  dropLock(g, 'p0', { type: 'drop', piece: 0, x: 0, rot: 0 });
  assert.equal(g.out[1], true);
  assert.equal(g.phase, 'gameOver');
  assert.equal(g.winner, 0);
  assert.deepEqual(E.results(g).map((r) => r.winner), [true, false]);
});

test('garbage that leaves the piece in hand with no room to appear tops the player out (it used to stall the game)', () => {
  // the top row is clear, so the garbage does not top out directly; but the row under it is full, and after the rows
  // move up the spawn area is blocked, so the player could never drop the piece in hand
  const g = E.createGame(P(2), {}, rng());
  for (let c = 0; c < E.W; c++) g.boards[1][E.W + c] = 'X';
  E.addGarbage(g, 1, 1);
  assert.equal(g.out[1], true, 'the player with no room is out');
  assert.equal(g.phase, 'gameOver', 'the last player still building wins');
  assert.equal(g.winner, 0);
});

test('garbage on an empty well does not top anyone out', () => {
  const g = E.createGame(P(2), {}, rng());
  E.addGarbage(g, 1, 2);
  assert.equal(g.out[1], false);
  assert.equal(g.phase, 'playing');
});

test('a piece that cannot appear at the top tops the player out; with three players the game goes on', () => {
  const g = withPieces(E.createGame(P(3), {}, rng()), ['O', 'T', 'O']);
  // the spawn area of player 0's well is blocked (not full rows, which would clear)
  for (const r of [0, 1]) for (let c = 3; c <= 6; c++) g.boards[0][r * E.W + c] = 'X';
  assert.equal(dropLock(g, 'p0', { type: 'drop', piece: 0, x: 0, rot: 0 }).ok, true);
  // the next piece cannot fit at the spawn point, so player 0 is out
  assert.equal(g.out[0], true);
  assert.equal(g.phase, 'playing', 'two players are still building');
  assert.equal(dropLock(g, 'p0', { type: 'drop', piece: 0, x: 0, rot: 0 }).ok, false, 'an out player cannot play');
});

test('the last player still building wins; once the game is over nothing else can be played', () => {
  const g = withPieces(E.createGame(P(2), {}, rng()), ['O', 'O']);
  for (const r of [0, 1]) for (let c = 3; c <= 6; c++) g.boards[0][r * E.W + c] = 'X';
  dropLock(g, 'p0', { type: 'drop', piece: 0, x: 0, rot: 0 });
  assert.equal(g.phase, 'gameOver');
  assert.equal(g.winner, 1);
  assert.equal(dropLock(g, 'p1', { type: 'drop', piece: 0, x: 0, rot: 0 }).ok, false);
});

test('the pieces are the same sequence for everybody (a shared seven-bag)', () => {
  const g = E.createGame(P(3), {}, rng(11));
  const first = [0, 1, 2].map((i) => E.viewFor(g, 'p' + i).current);
  assert.equal(new Set(first).size, 1, 'the first piece is the same for each seat');
  E.ensurePieces(g, 13);
  const sequence = g.pieces.slice(0, 14);
  for (let b = 0; b < 2; b++) assert.equal(new Set(sequence.slice(b * 7, b * 7 + 7)).size, 7, 'each bag holds all seven kinds once');
});

test('bots play every game to a winner on the table clock, and the engine accepts each of their moves', () => {
  for (const n of [2, 3, 4]) {
    let t = 0;
    const g = E.createGame(P(n), { pace: 'quick' }, rng(n * 17), () => t);
    E.syncBots(g, g.players.map((p) => p.id)); // every seat is a bot
    let steps = 0;
    while (g.phase !== 'gameOver' && steps < 100000) {
      t += 100;
      assert.equal(E.applyAction(g, null, E.autoAction(g)).ok, true, 'the table clock is accepted');
      steps++;
    }
    assert.equal(g.phase, 'gameOver', `${n} bots finish`);
    assert.equal(E.results(g).filter((r) => r.winner).length, 1, 'one winner');
  }
});

test('bot pace is set by the option, and a bot waits for its own next move', () => {
  const g = E.createGame(P(2), { pace: 'slow' }, rng(5), () => 0);
  E.syncBots(g, ['p0', 'p1']);
  E.applyAction(g, null, { type: 'tick' });
  assert.ok(E.botDelayMs(g, 'p0') > 0);
  assert.ok(E.botDelayMs(g, 'p0') <= E.PACE_MS.slow * 1.15 * 1.25 + 1, 'at most a little over the slow pace');
  assert.equal(E.botDelayMs(g, 'nobody'), 0);
});

test('a seat sees every well, its own piece and the next two; a watcher sees no piece in hand', () => {
  const g = withPieces(E.createGame(P(2), {}, rng()), ['L', 'J', 'S', 'Z']);
  g.boards[0][E.W * 19] = 'X';
  const mine = E.viewFor(g, 'p0');
  assert.equal(mine.current, 'L');
  assert.deepEqual(mine.next, ['J', 'S']);
  assert.equal(mine.boards[1].length, E.W * E.H, 'the other well is shown');
  assert.equal(mine.boards[0][E.W * 19], 'X');
  const watching = E.viewFor(g, 'watcher');
  assert.equal(watching.current, null);
  assert.equal(watching.myTurn, false);
  assert.equal(watching.me, -1);
});

test('the scrub keeps the phase, so a name cannot change the state of the game', () => {
  const players = [{ id: 'p0', name: 'playing' }, { id: 'p1', name: 'Bo' }];
  const instance = game.create(players, {}, rng());
  instance.scrub(['playing'], 'Former player');
  assert.equal(instance.view('p1').phase, 'playing');
  assert.equal(instance.view('p1').players[0].name, 'Former player');
});

test('a name that is also a piece letter changes only the name, not the shared pieces or the boards', () => {
  const players = [{ id: 'p0', name: 'I' }, { id: 'p1', name: 'Bo' }];
  const instance = game.create(players, {}, rng());
  for (let i = 0; i < 6; i++) instance.act('p0', { type: 'drop', piece: instance.view('p0').players[0].pieces, x: 3, rot: 0 });
  const before = JSON.stringify(instance.view('p1'));
  instance.scrub(['I'], 'Former player');
  const after = JSON.stringify(instance.view('p1'));
  assert.equal(after, before.replace('"name":"I"', '"name":"Former player"'));
});

test('looking at the table does not change what happens: views never draw from the shared random source', () => {
  const quiet = E.createGame(P(2), {}, rng(21), () => 0);
  const looked = E.createGame(P(2), {}, rng(21), () => 0);
  for (let k = 0; k < 8; k++) { E.viewFor(looked, 'p0'); E.viewFor(looked, 'p1'); }
  for (let k = 0; k < 6; k++) {
    for (const g of [quiet, looked]) {
      dropLock(g, 'p0', { type: 'drop', piece: g.count[0], x: k % 2 === 0 ? 0 : 5, rot: 0 });
      dropLock(g, 'p1', { type: 'drop', piece: g.count[1], x: 3, rot: 0 });
    }
  }
  assert.deepEqual(looked.boards, quiet.boards, 'the same drops give the same wells, however often the table was viewed');
  assert.deepEqual(looked.pieces, quiet.pieces);
});

test('a drop that names an earlier piece is refused and places nothing', () => {
  const g = withPieces(E.createGame(P(2), {}, rng(22)), ['O', 'T', 'L']);
  assert.equal(dropLock(g, 'p0', { type: 'drop', piece: 0, x: 0, rot: 0 }).ok, true);
  const before = g.boards[0].slice();
  assert.equal(dropLock(g, 'p0', { type: 'drop', piece: 0, x: 0, rot: 0 }).ok, false, 'the same block cannot be placed twice');
  assert.deepEqual(g.boards[0], before, 'nothing is placed');
  assert.equal(dropLock(g, 'p0', { type: 'drop', x: 0, rot: 0 }).ok, false, 'a drop without a piece is refused');
  assert.equal(dropLock(g, 'p0', { type: 'drop', piece: 1, x: 0, rot: 0 }).ok, true, 'the block in hand can be dropped');
});


test('the profile best is the most rows cleared alone; a versus game does not count', () => {
  const { bestOf, bestLabel } = game.stats;
  assert.equal(bestLabel, 'Most rows cleared alone');
  assert.equal(bestOf({ seats: 1, isWinner: false, score: 7 }), 7);
  assert.equal(bestOf({ seats: 2, isWinner: true, score: 9 }), null);
  assert.equal(bestOf({ seats: 1, isWinner: false, score: undefined }), null);
});

test('alone, the well ends when it tops out: no winner, and the rows cleared are the score', () => {
  const g = E.createGame(P(1), {}, rng(5));
  let guard = 0;
  while (g.phase !== 'gameOver' && guard++ < 500) {
    const pid = g.players[0].id;
    // every piece in the middle column: the well fills up until the next piece cannot spawn
    dropLock(g, pid, { type: 'drop', piece: g.count[0], x: 3, rot: 0 });
  }
  assert.equal(g.phase, 'gameOver');
  assert.equal(g.winner, null, 'nobody is left to win a solo game');
  assert.deepEqual(E.results(g), [{ score: g.lines[0], winner: false, draw: false }]);
});

// Gravity: a block in hand falls a row each second on the table's clock, and can be moved, turned and dropped as it falls.
// Once it touches the stack it has LOCK_MS to be moved or turned before it locks; then the next block starts at the top.
function clocked(kinds) {
  let t = 0;
  const g = withPieces(E.createGame(P(2), {}, rng(31), () => t), kinds);
  const tick = (ms) => { t += ms; E.applyAction(g, null, { type: 'tick' }); };
  E.applyAction(g, null, { type: 'tick' }); // the clock starts at 0: the first block falls a second later
  return { g, tick, at: () => t };
}

test('a block in hand falls one row each second, and nothing moves between seconds', () => {
  const { g, tick } = clocked(['O', 'O']);
  assert.equal(E.viewFor(g, 'p0').players[0].piece.y, 0);
  tick(999);
  assert.equal(E.viewFor(g, 'p0').players[0].piece.y, 0, 'not yet a second');
  tick(1);
  assert.equal(E.viewFor(g, 'p0').players[0].piece.y, 1, 'one row after a second');
  tick(1000);
  assert.equal(E.viewFor(g, 'p0').players[0].piece.y, 2, 'and one more row each second');
});

test('a move left or right is one column, and a turn changes the rotation while the block keeps falling', () => {
  const { g, tick } = clocked(['T', 'T']);
  assert.equal(E.applyAction(g, 'p0', { type: 'left', piece: 0 }).ok, true);
  assert.equal(E.viewFor(g, 'p0').players[0].piece.x, E.SPAWN_X - 1);
  assert.equal(E.applyAction(g, 'p0', { type: 'rotate', piece: 0 }).ok, true);
  assert.equal(E.viewFor(g, 'p0').players[0].piece.rot, 1);
  tick(1000);
  assert.equal(E.viewFor(g, 'p0').players[0].piece.y, 1, 'it keeps falling after the move and the turn');
  assert.equal(E.applyAction(g, 'p0', { type: 'right', piece: 0 }).ok, true);
  assert.equal(E.viewFor(g, 'p0').players[0].piece.x, E.SPAWN_X);
});

test('a block that touches the stack locks LOCK_MS later; a move in that time keeps it in play, and then it locks where it is', () => {
  const { g, tick, at } = clocked(['O', 'O']);
  // the well is empty: the O reaches the bottom row after 18 falls (from 1 s), and rests there from t = 18 s
  for (let k = 0; k < E.H - 2; k++) tick(E.FALL_MS);
  assert.equal(at(), 18000);
  assert.equal(E.viewFor(g, 'p0').players[0].piece.y, E.H - 2, 'the O is on the bottom');
  assert.equal(g.count[0], 0, 'it has not locked yet');
  tick(1200); // 19.2 s: still inside the 1.5 s lock delay
  assert.equal(g.count[0], 0, 'still inside the lock delay');
  assert.equal(E.applyAction(g, 'p0', { type: 'left', piece: 0 }).ok, true, 'it can still be moved while it rests on the stack');
  tick(299); // one millisecond before the original deadline
  assert.equal(g.count[0], 0, 'still inside the lock delay');
  tick(1); // 19.5 s: the move did not restart the delay
  assert.equal(g.count[0], 1, 'it locks once the delay is over');
  assert.equal(cellsOf(g, 0, E.H - 1, 2), 'O', 'where it rested, one column left');
  assert.equal(E.viewFor(g, 'p0').players[0].piece.y, 0, 'the next block is at the top and falling');
});

test('a late tick locks from the scheduled touchdown time after catching up multiple rows', () => {
  const { g, tick } = clocked(['O', 'O']);
  const touchdown = (E.H - 2) * E.FALL_MS;
  tick(touchdown + 1499);
  assert.equal(g.cur[0].y, E.H - 2, 'the block caught up to the bottom');
  assert.equal(g.count[0], 0, 'still in hand one millisecond before the deadline');
  tick(1);
  assert.equal(g.count[0], 1, 'locked 1.5 seconds after the scheduled touchdown');
});

test('moving onto the stack starts the lock delay at the time of the move', () => {
  const { g, tick } = clocked(['O', 'O']);
  g.boards[0][3 * E.W + E.SPAWN_X + 2] = 'X';
  tick(E.FALL_MS + 250);
  assert.equal(E.applyAction(g, 'p0', { type: 'right', piece: 0 }).ok, true);
  tick(E.LOCK_MS - 1);
  assert.equal(g.count[0], 0, 'still in hand one millisecond before the deadline');
  tick(1);
  assert.equal(g.count[0], 1, 'locked one delay after the move');
});

for (const bot of [false, true]) {
  test(`a ${bot ? 'bot' : 'player'} moving off a ledge gets a full lock delay on the lower step`, () => {
    const { g, tick, at } = clocked(['O', 'O']);
    const x = E.SPAWN_X;
    g.boards[0][17 * E.W + x] = 'X';
    g.boards[0][18 * E.W + x + 2] = 'X';
    tick(15 * E.FALL_MS);
    assert.equal(g.cur[0].y, 15, 'resting on the ledge');

    if (bot) {
      E.syncBots(g, ['p0']);
      g.target[0] = { piece: 0, x: x + 1, rot: 0 };
      g.due[0] = at() + E.FALL_MS + 250;
    }
    tick(E.FALL_MS + 250);
    if (!bot) assert.equal(E.applyAction(g, 'p0', { type: 'right', piece: 0 }).ok, true);
    assert.equal(g.cur[0].y, 16, 'the move let the block descend onto the lower step');
    tick(E.LOCK_MS - 1);
    assert.equal(g.count[0], 0, 'still in hand one millisecond before the new deadline');
    tick(1);
    assert.equal(g.count[0], 1, 'locked one delay after moving off the ledge');
  });
}

test('a block dropped during the fall lands at once, on the row it reaches', () => {
  const { g, tick } = clocked(['I', 'O']);
  tick(3000); // three rows down
  assert.equal(dropLock(g, 'p0', { type: 'drop', piece: 0, x: 3, rot: 0 }).ok, true);
  assert.equal(cellsOf(g, 0, E.H - 1, 3), 'I');
  assert.equal(g.count[0], 1);
});

test('a drop lands the block but does not lock it: it can still move sideways in the lock delay, then locks where it is', () => {
  const { g, tick } = clocked(['O', 'O']);
  assert.equal(E.applyAction(g, 'p0', { type: 'drop', piece: 0, x: 0, rot: 0 }).ok, true);
  assert.equal(g.count[0], 0, 'landed, not locked yet');
  assert.notEqual(cellsOf(g, 0, 19, 0), 'O', 'not yet placed in the well');
  tick(E.LOCK_MS - 1);
  assert.equal(E.applyAction(g, 'p0', { type: 'right', piece: 0 }).ok, true, 'still in hand: it can be moved sideways');
  assert.equal(E.viewFor(g, 'p0').players[0].piece.x, 1);
  tick(1);
  assert.equal(g.count[0], 1, 'locks LOCK_MS after the drop');
  assert.equal(cellsOf(g, 0, 19, 1), 'O', 'locked where it was moved to');
});

test('a second drop on a landed block locks it at once', () => {
  const { g } = clocked(['O', 'O']);
  assert.equal(E.applyAction(g, 'p0', { type: 'drop', piece: 0, x: 0, rot: 0 }).ok, true);
  assert.equal(g.count[0], 0);
  assert.equal(E.applyAction(g, 'p0', { type: 'drop', piece: 0, x: 0, rot: 0 }).ok, true);
  assert.equal(g.count[0], 1, 'locked by the second drop');
});

test('a block spawned on the stack locks one delay after it appears', () => {
  const { g, tick } = clocked(['I', 'O', 'I']);
  g.boards[0][2 * E.W + E.SPAWN_X] = 'X';
  assert.equal(dropLock(g, 'p0', { type: 'drop', piece: 0, x: 6, rot: 0 }).ok, true);
  tick(E.LOCK_MS - 1);
  assert.equal(g.count[0], 1, 'still in hand');
  tick(1);
  assert.equal(g.count[0], 2, 'locked at the spawn deadline');
  assert.equal(cellsOf(g, 0, 0, E.SPAWN_X), 'O');
});

test('a grounded starting block waits for the first server tick before its lock delay starts', () => {
  let t = 0;
  const g = withPieces(E.createGame(P(2), {}, rng(41), () => t), ['O', 'I']);
  g.boards[0][2 * E.W + E.SPAWN_X] = 'X';
  t = 9000;
  assert.equal(g.cur[0].lockAt, null);
  assert.equal(E.applyAction(g, 'p0', { type: 'tick' }).ok, false);
  assert.equal(g.cur[0].lockAt, null, 'the clock is still waiting for the server');
  E.applyAction(g, null, { type: 'tick' });
  t += E.LOCK_MS - 1;
  E.applyAction(g, null, { type: 'tick' });
  assert.equal(g.count[0], 0);
  t++;
  E.applyAction(g, null, { type: 'tick' });
  assert.equal(g.count[0], 1, 'locked one delay after the server started the clock');
});

test('a bot locks an expired block before stepping and waits before moving its replacement', () => {
  const { g, tick, at } = clocked(['O', 'I']);
  tick((E.H - 2) * E.FALL_MS);
  E.syncBots(g, ['p0']);
  g.target[0] = { piece: 0, x: E.SPAWN_X - 1, rot: 0 };
  g.due[0] = at() + E.LOCK_MS;
  tick(E.LOCK_MS);
  assert.equal(g.count[0], 1);
  assert.equal(cellsOf(g, 0, E.H - 1, E.SPAWN_X + 1), 'O', 'the bot did not move left after the deadline');
  assert.equal(g.cur[0].x, E.SPAWN_X);
  assert.equal(g.cur[0].rot, 0);
  assert.ok(E.botDelayMs(g, 'p0') > 0);
  assert.equal(E.applyAction(g, 'p0', { type: 'drop-current', piece: 0 }).ok, false, 'a stale drop cannot place the replacement');
  assert.equal(g.count[0], 1);
});

test('nothing falls before the clock starts (the Ready gate): the block waits at the top until the first tick', () => {
  let t = 0;
  const g = withPieces(E.createGame(P(2), {}, rng(41), () => t), ['O', 'O']);
  t = 9000; // a long Ready wait
  assert.equal(E.viewFor(g, 'p0').players[0].piece.y, 0, 'still at the top');
  E.applyAction(g, null, { type: 'tick' });
  assert.equal(E.viewFor(g, 'p0').players[0].piece.y, 0, 'the first fall is a second after the clock starts');
  t = 10000;
  E.applyAction(g, null, { type: 'tick' });
  assert.equal(E.viewFor(g, 'p0').players[0].piece.y, 1);
});

test('bots play by the same rules: their blocks are shown, move step by step toward their drop, fall, and lock', () => {
  let t = 0;
  const g = withPieces(E.createGame(P(2), { pace: 'quick' }, rng(42), () => t), ['T', 'O', 'T', 'O']);
  E.syncBots(g, ['p0', 'p1']);
  E.applyAction(g, null, { type: 'tick' });
  const shown = E.viewFor(g, 'p0').players[0].piece;
  assert.ok(shown, 'a bot block is shown');
  const start = { x: shown.x, rot: shown.rot };
  let moved = false;
  for (let k = 0; k < 60 && g.count[0] === 0; k++) {
    t += 100;
    E.applyAction(g, null, { type: 'tick' });
    const p = E.viewFor(g, 'p0').players[0].piece;
    if (p && (p.x !== start.x || p.rot !== start.rot)) moved = true;
  }
  assert.equal(moved, true, 'the bot moved its block step by step');
  assert.ok(g.count[0] >= 1 || g.cur[0].y > 0, 'and it fell or locked');
  // the bot is never told to drop: it locks by the same rule as a person, after the lock delay
  let guard = 0;
  while (g.count[0] === 0 && guard++ < 1000) { t += 100; E.applyAction(g, null, { type: 'tick' }); }
  assert.ok(g.count[0] >= 1, 'it locks after the lock delay');
});

test('a late drop after the clock locked its block: the lock stands (reported as a success), and the late drop is refused', () => {
  let t = 1000;
  const g = withPieces(E.createGame(P(2), {}, rng(), () => t), ['O', 'O']);
  for (let k = 0; k < 40 && g.cur[0].lockAt == null; k++) { t += E.FALL_MS; E.applyAction(g, null, { type: 'tick', at: t }); }
  assert.notEqual(g.cur[0].lockAt, null, 'the block is resting');
  assert.equal(g.count[0], 0);
  t = g.cur[0].lockAt + 1; // past the lock delay, and no tick has run since
  const r = E.applyAction(g, 'p0', { type: 'drop', piece: 0, x: 0, rot: 0 });
  assert.equal(g.count[0], 1, 'the clock locked the block');
  assert.deepEqual([r.ok, r.late], [true, true], 'the change is reported so the server publishes it');
});

test('a pause with nobody connected does not count: blocks neither fall nor lock during the gap', () => {
  let t = 1000;
  const g = withPieces(E.createGame(P(2), {}, rng(), () => t), ['T', 'O']);
  E.pauseClock(g, t);
  t += 60000; // a long gap with nobody connected
  E.resumeClock(g, t);
  assert.equal(g.cur[0].y, 0, 'the block did not fall during the gap');
  E.applyAction(g, null, { type: 'tick', at: t });
  assert.equal(g.cur[0].y, 0, 'the first tick after the gap does not fall the block through the elapsed time');
  assert.equal(g.count[0], 0, 'nothing locked');
  t += E.FALL_MS;
  E.applyAction(g, null, { type: 'tick', at: t });
  assert.equal(g.cur[0].y, 1, 'it falls one row a second again');
});


// Speed levels: the block falls faster as its player clears rows. Each test reads the clock the way the server does (tick).
test('speed levels: the fall interval just below and at each threshold', () => {
  const g = E.createGame(P(2), {}, rng());
  E.tick(g, 0); // every seat has a block in hand and its clock running
  const cases = [[0, 1000], [29, 1000], [30, 750], [59, 750], [60, 550], [99, 550], [100, 400], [149, 400], [150, 250]];
  for (const [lines, ms] of cases) {
    assert.equal(E.fallMs({ lines: [lines, 0] }, 0), ms, `${lines} rows cleared`);
    g.lines[0] = lines;
    const t = 10000 + lines * 10;
    g.cur[0].fallAt = t; // the next fall is due now: one row, then the next fall is scheduled at this seat's interval
    const y = g.cur[0].y;
    E.tick(g, t);
    assert.equal(g.cur[0].y, y + 1, `the block falls a row at ${lines} rows`);
    assert.equal(g.cur[0].fallAt - t, ms, `the next fall after ${lines} rows is ${ms} ms away`);
  }
});

test('speed levels: a clear that reaches 30 rows makes the next block fall at the new level', () => {
  let clock = 0;
  const g = withPieces(E.createGame(P(2), {}, rng(), () => clock), ['O', 'I']);
  g.lines[0] = 29;
  fillRows(g.boards[0], [19], [0, 1]); // the O piece completes this row
  clock = 1000;
  dropLock(g, 'p0', { type: 'drop', piece: 0, x: 0, rot: 0 });
  assert.equal(g.lines[0], 30, 'the clear brought the player to 30 rows');
  assert.ok(g.cur[0], 'the next block is in hand');
  E.tick(g, clock); // the new block starts its clock at the spawn: its first fall is due at the 30-row interval
  assert.equal(g.cur[0].fallAt - clock, 750, 'the replacement block uses the 30-row interval, not the first level');
  const y = g.cur[0].y;
  clock = g.cur[0].fallAt;
  E.tick(g, clock);
  assert.equal(g.cur[0].y, y + 1, 'and it falls a row when due');
  assert.equal(g.cur[0].fallAt - clock, 750, 'subsequent falls keep the 30-row interval');
});

test('speed levels: two seats fall at their own levels in the same tick', () => {
  const g = E.createGame(P(2), {}, rng());
  E.tick(g, 0);
  g.lines[0] = 150;
  g.lines[1] = 0;
  const t = 20000;
  g.cur[0].fallAt = t;
  g.cur[1].fallAt = t;
  E.tick(g, t);
  assert.equal(g.cur[0].fallAt - t, 250, 'the 150-row player falls every 250 ms');
  assert.equal(g.cur[1].fallAt - t, 1000, 'the player with no rows still falls every second');
});

console.log(`\n${passed} Falling Blocks tests passed`);
