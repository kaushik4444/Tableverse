'use strict';
// Tic-Tac-Toe and Four in a Row (with the Five in a Row option): placement, gravity, win lines in every direction, draws, turn order, bots, plugins.
require('./helpers/env');
const assert = require('node:assert/strict');
const E = require('../games/linegames/engine');
const plugins = require('../games/linegames');
const games = require('../games');
const { buildMatchRecord } = require('../db/matchRecord');

let passed = 0;
function test(name, fn) { try { fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n' + e.stack); process.exitCode = 1; } }
function mulberry32(a) { return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const two = [{ id: 'a', name: 'Ann' }, { id: 'b', name: 'Bo' }];
const mk = (id, o = { starter: 'host' }, seed = 1) => E.createGame(id, two, o, mulberry32(seed));
const place = (g, who, cell) => E.applyAction(g, who === 0 ? 'a' : 'b', { type: 'place', cell });
const drop = (g, who, col) => E.applyAction(g, who === 0 ? 'a' : 'b', { type: 'drop', col });
const okPlace = (g, who, cell) => { const r = place(g, who, cell); assert.ok(r.ok, r.error); };
const okDrop = (g, who, col) => { const r = drop(g, who, col); assert.ok(r.ok, r.error); };

test('two games share the engine, and are registered with 2 seats', () => {
  for (const [id, rows, cols, win, gravity] of [['tictactoe', 3, 3, 3, false], ['fourinarow', 6, 7, 4, true]]) {
    const g = mk(id);
    assert.equal(g.board.length, rows * cols); assert.equal(g.v.win, win); assert.equal(g.v.gravity, gravity);
    const def = games.get(id); assert.ok(def, id); assert.deepEqual([def.seats.min, def.seats.max], [2, 2]);
  }
  assert.equal(plugins.length, 2);
  assert.deepEqual(games.get('fourinarow').options.map((o) => o.key), ['line', 'pop', 'match', 'starter', 'timeLimit', 'bots']);
  assert.throws(() => E.createGame('tictactoe', [two[0]], {}), /exactly 2/);
  assert.throws(() => E.createGame('chess', two, {}), /Unknown/);
});

test('the starter option decides who moves first; random is repeatable from the seed', () => {
  assert.equal(mk('tictactoe', { starter: 'host' }).turn, 0);
  assert.equal(mk('tictactoe', { starter: 'guest' }).turn, 1);
  assert.equal(mk('tictactoe', { starter: 'nonsense' }, 5).turn, mk('tictactoe', {}, 5).turn);
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 8].map((s) => mk('tictactoe', {}, s).turn).filter((t) => t === 0).length > 0, true);
});

test('placing: only on your turn, only on a free square, only inside the board', () => {
  const g = mk('tictactoe');
  assert.equal(place(g, 1, 0).ok, false, 'not your turn');
  okPlace(g, 0, 4);
  assert.equal(place(g, 1, 4).ok, false, 'taken');
  assert.equal(place(g, 1, 9).ok, false); assert.equal(place(g, 1, -1).ok, false); assert.equal(place(g, 1, 1.5).ok, false); assert.equal(place(g, 1, '2').ok, false);
  assert.equal(E.applyAction(g, 'b', { type: 'drop', col: 1 }).ok, false, 'wrong action type');
  assert.equal(E.applyAction(g, 'b', null).ok, false); assert.equal(E.applyAction(g, 'ghost', { type: 'place', cell: 1 }).ok, false);
  okPlace(g, 1, 0); assert.equal(g.turn, 0);
});

test('tic-tac-toe: every row, column and diagonal wins; a full grid with no line is a draw', () => {
  const lines = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]];
  for (const line of lines) {
    const g = mk('tictactoe'); const others = [0, 1, 2, 3, 4, 5, 6, 7, 8].filter((k) => !line.includes(k));
    okPlace(g, 0, line[0]); okPlace(g, 1, others[0]); okPlace(g, 0, line[1]); okPlace(g, 1, others[1]);
    assert.equal(g.phase, 'playing'); okPlace(g, 0, line[2]);
    assert.equal(g.phase, 'gameOver'); assert.equal(g.winner, 0); assert.deepEqual(g.line, line.slice().sort((a, b) => a - b));
    assert.equal(place(g, 1, others[2]).ok, false, 'the game is over'); assert.deepEqual(E.awaiting(g), []);
  }
  const d = mk('tictactoe'); // X O X / X O O / O X X
  [0, 1, 2, 4, 3, 5, 7, 6, 8].forEach((c, i) => okPlace(d, i % 2, c));
  assert.equal(d.phase, 'gameOver'); assert.equal(d.winner, null); assert.equal(E.viewFor(d, 'a').draw, true); assert.deepEqual(d.line, []);
});

test('four in a row: discs fall to the lowest free space, a full column is refused, and a column outside the grid is refused', () => {
  const g = mk('fourinarow');
  okDrop(g, 0, 3); okDrop(g, 1, 3); okDrop(g, 0, 3);
  assert.deepEqual([g.board[5 * 7 + 3], g.board[4 * 7 + 3], g.board[3 * 7 + 3]], [0, 1, 0]);
  okDrop(g, 1, 3); okDrop(g, 0, 3); okDrop(g, 1, 3);
  assert.equal(g.board[3], 1, 'the column is full to the top');
  assert.equal(drop(g, 0, 3).ok, false); assert.equal(drop(g, 0, 7).ok, false); assert.equal(drop(g, 0, -1).ok, false); assert.equal(drop(g, 0, 1.2).ok, false);
  assert.equal(place(g, 0, 0).ok, false, 'place is not an action here');
});

test('four in a row: wins across, down, and on both diagonals; a drop that stays unconnected carries on', () => {
  const across = mk('fourinarow'); [0, 0, 1, 1, 2, 2, 3].forEach((c, i) => okDrop(across, i % 2, c));
  assert.equal(across.winner, 0); assert.deepEqual(across.line, [35, 36, 37, 38]);
  const down = mk('fourinarow'); [0, 1, 0, 1, 0, 1, 0].forEach((c, i) => okDrop(down, i % 2, c));
  assert.equal(down.winner, 0); assert.deepEqual(down.line, [0 + 7 * 2, 7 * 3, 7 * 4, 7 * 5]);
  const up = mk('fourinarow'); // rising diagonal for seat 0: columns 0..3 with heights 1,2,3,4
  [0, 1, 1, 2, 2, 3, 2, 3, 3, 6, 3].forEach((c, i) => okDrop(up, i % 2, c));
  assert.equal(up.winner, 0, 'rising diagonal');
  const fall = mk('fourinarow'); // the mirror image of the rising diagonal
  [3, 2, 2, 1, 1, 0, 1, 0, 0, 6, 0].forEach((c, i) => okDrop(fall, i % 2, c));
  assert.equal(fall.winner, 0, 'falling diagonal'); assert.equal(fall.line.length, 4);
});

test('four in a row: a full grid with no four is a draw', () => {
  // colour of (row from the bottom r, column c) = (floor(c/2) + r) % 2: no four in any direction, 21 discs each
  const g = mk('fourinarow');
  for (let c = 0; c < 7; c++) for (let r = 0; r < 6; r++) g.board[(5 - r) * 7 + c] = (Math.floor(c / 2) + r) % 2;
  assert.equal(g.board.filter((x) => x === 0).length, 21);
  for (let k = 0; k < 42; k++) assert.equal(E.lineThrough(g.board, g.v, k).length, 0, `no four through ${k}`);
  g.board[0] = null; g.moves = 41; g.turn = 1; // the top of column 0 is the last free space and belongs to seat 1's colour
  okDrop(g, 1, 0);
  assert.equal(g.phase, 'gameOver'); assert.equal(g.winner, null); assert.equal(E.viewFor(g, 'a').draw, true);
});

test('line length option: five in a row is a bigger 9x8 grid and needs five; four is not enough', () => {
  const g = mk('fourinarow', { starter: 'host', line: '5' });
  assert.equal(g.v.name, 'Five in a Row'); assert.equal(g.v.win, 5); assert.equal(g.v.cols, 9); assert.equal(g.v.rows, 8); assert.equal(g.board.length, 72);
  assert.equal(E.viewFor(g, 'a').name, 'Five in a Row'); assert.equal(E.viewFor(g, 'a').cols, 9); assert.equal(E.viewFor(g, 'a').win, 5);
  assert.equal(drop(g, 0, 9).ok, false, 'column 9 does not exist, 0-8 do'); okDrop(g, 0, 8);
  const across = mk('fourinarow', { starter: 'host', line: '5' }); // seat 0 builds the bottom row, seat 1 stacks on column 8
  [0, 8, 1, 8, 2, 8, 3, 7].forEach((c, i) => okDrop(across, i % 2, c));
  assert.equal(across.phase, 'playing', 'four is not enough'); okDrop(across, 0, 4);
  assert.equal(across.winner, 0, 'five across wins'); assert.equal(across.line.length, 5);
  const down = mk('fourinarow', { starter: 'host', line: '5' }); [0, 1, 0, 1, 0, 1, 0, 1].forEach((c, i) => okDrop(down, i % 2, c));
  assert.equal(down.phase, 'playing'); okDrop(down, 0, 0); assert.equal(down.winner, 0, 'five down wins');
  assert.equal(mk('fourinarow', { starter: 'host', line: '7' }).v.win, 4, 'an unknown length falls back to four');
  assert.equal(mk('fourinarow', { starter: 'host' }).v.win, 4); assert.equal(mk('tictactoe', { starter: 'host', line: '5' }).v.win, 3, 'tic-tac-toe ignores it');
});

test('the view: spectators have no moves, legal cells match the game, nothing hidden', () => {
  const g = mk('fourinarow'); okDrop(g, 0, 2);
  const mine = E.viewFor(g, 'b'); const other = E.viewFor(g, 'a'); const spec = E.viewFor(g, 'zz');
  assert.equal(mine.myTurn, true); assert.equal(mine.legal.length, 7); assert.ok(mine.legal.includes(4 * 7 + 2), 'the column with a disc offers the next cell up');
  assert.equal(other.myTurn, false); assert.deepEqual(other.legal, []);
  assert.equal(spec.me, -1); assert.equal(spec.myTurn, false); assert.deepEqual(spec.legal, []);
  const t = mk('tictactoe'); okPlace(t, 0, 4); assert.equal(E.viewFor(t, 'b').legal.length, 8);
});

test('bots win in one, block in one, and never make an illegal move', () => {
  const g = mk('tictactoe'); [0, 3, 1].forEach((c, i) => okPlace(g, i % 2 === 0 ? 0 : 1, c));
  assert.equal(E.botAction(g, 'b').cell, 2, 'blocks the line 0-1-2');
  const w = mk('tictactoe'); [0, 3, 1, 4].forEach((c, i) => okPlace(w, i % 2, c));
  assert.equal(E.botAction(w, 'a').cell, 2, 'takes the win at 2 (or blocks 5): winning comes first');
  assert.equal(E.botAction(w, 'b'), null, 'not its turn');
  const f = mk('fourinarow'); [0, 6, 1, 6, 2].forEach((c, i) => okDrop(f, i % 2, c));
  assert.deepEqual(E.botAction(f, 'b'), { type: 'drop', col: 3 }, 'blocks the horizontal three in the bottom row');
  assert.equal(E.botAction(E.createGame('tictactoe', two, { starter: 'host' }, mulberry32(1)), 'a').type, 'place');
});

test('bot against bot: every game and line length finishes with consistent results (bots slip now, so tic-tac-toe is not always a draw)', () => {
  for (const [id, opts] of [['tictactoe', {}], ['fourinarow', {}], ['fourinarow', { line: '5' }]]) for (let seed = 1; seed <= 6; seed++) {
    const g = E.createGame(id, two, opts, mulberry32(seed * 7)); let steps = 0;
    while (g.phase !== 'gameOver') {
      assert.ok(++steps <= g.board.length, `${id}/${seed} too long`);
      const who = g.players[g.turn].id; const a = E.botAction(g, who); const r = E.applyAction(g, who, a);
      assert.ok(r.ok, `${id}/${seed}: ${JSON.stringify(a)} ${r.error}`);
    }
    const filled = g.board.filter((x) => x !== null).length; assert.equal(filled, g.moves);
    if (g.winner !== null) assert.ok(g.line.length >= g.v.win && g.line.every((k) => g.board[k] === g.winner));
  }
});

test('plugins: wiring, results (win 1, draw 0.5 each, loss 0), match record, name scrub, bad input', () => {
  for (const p of plugins) {
    const game = p.create(two, { starter: 'host', line: '5' }, mulberry32(3));
    assert.deepEqual(game.awaiting(), ['a']); assert.equal(game.isOver(), false);
    assert.equal(game.act('a', 'garbage').ok, false); assert.equal(game.act('a', { type: 'place', cell: 'x' }).ok, false);
    assert.ok(p.options.some((o) => o.key === 'starter')); assert.ok(p.rules.length >= 3);
    let guard = 0; while (!game.isOver() && guard++ < 300) { const id = game.awaiting()[0]; assert.ok(game.act(id, game.botAction(id)).ok); }
    const res = game.results(); assert.equal(res.length, 2);
    if (res[0].winner || res[1].winner) assert.deepEqual(res.map((r) => r.score).sort(), [0, 1]); else assert.deepEqual(res.map((r) => r.score), [0.5, 0.5]);
    const room = { code: 'ABCDEF', gameId: p.id, seats: 2, options: {}, matchKey: '11111111-1111-4111-8111-111111111111', startedAt: Date.now() - 60000, members: two.map((x) => ({ id: x.id, name: x.name, bot: false })), leftEarly: new Set() };
    assert.equal(buildMatchRecord(room, game).participants.length, 2);
    game.scrub(['Ann'], 'Deleted player'); assert.equal(JSON.stringify(game.view('b')).includes('Ann'), false);
  }
});

// ---- a match of several games
const { withSkill } = require('../games/botSkill');
const T = (o) => mk('tictactoe', { starter: 'host', ...o });
/** Seat `who` wins the running tic-tac-toe game (the other side plays along). */
const winGame = (g, who) => { const top = [0, 1, 2], rest = [3, 4, 6]; while (g.phase === 'playing') { const s = g.turn; okPlace(g, s, s === who ? top.shift() : rest.shift()); } };
const next = (g) => assert.deepEqual(E.applyAction(g, null, { type: 'next' }), { ok: true });

test('match: the start alternates, the score is kept, and it ends as soon as nobody can catch up', () => {
  const g = T({ match: '3' }); assert.deepEqual(E.viewFor(g, 'a').match, { games: 3, no: 1, wins: [0, 0], draws: 0 });
  assert.equal(E.viewFor(T(), 'a').match, null, 'one game by default');
  winGame(g, 0);
  assert.equal(g.phase, 'between'); assert.equal(g.gameWinner, 0); assert.equal(g.winner, null); assert.deepEqual(g.line, [0, 1, 2]); assert.deepEqual(E.awaiting(g), []);
  assert.equal(place(g, 1, 8).ok, false, 'the next game has not begun'); assert.equal(E.applyAction(g, 'a', { type: 'next' }).ok, false, 'a player cannot start it');
  next(g); assert.equal(g.turn, 1, 'the other seat starts'); assert.ok(g.board.every((x) => x === null)); assert.equal(E.applyAction(g, null, { type: 'next' }).ok, false);
  winGame(g, 0); assert.equal(g.phase, 'gameOver', 'two of three decide'); assert.equal(g.winner, 0); assert.deepEqual(g.match.wins, [2, 0]);
});

test('match: a draw counts for nobody, and level at the end is a draw', () => {
  const g = T({ match: '3' }); [0, 1, 2, 4, 3, 5, 7, 6, 8].forEach((c, i) => okPlace(g, i % 2, c));
  assert.equal(g.phase, 'between'); assert.equal(g.match.draws, 1); next(g); winGame(g, 1); next(g); winGame(g, 0);
  assert.equal(g.phase, 'gameOver'); assert.equal(g.winner, null); assert.equal(E.viewFor(g, 'a').draw, true);
  const p = games.get('tictactoe').create(two, { match: '5', starter: 'host' }, mulberry32(4)); let nexts = 0, guard = 0;
  while (!p.isOver() && guard++ < 200) { const who = p.awaiting()[0]; if (who) assert.ok(p.act(who, p.botAction(who)).ok); else { nexts++; assert.deepEqual(p.autoAction(), { type: 'next' }); assert.ok(p.autoDelayMs() > 1000); assert.ok(p.act(null, p.autoAction()).ok); } }
  assert.ok(p.isOver() && nexts >= 2); assert.equal(p.results().reduce((a, r) => a + r.score, 0), 1);
});

// ---- nine boards
const N = () => T({ boards: 'nine' });
test('nine boards: the square chooses the next board, a decided board frees the choice, and a line of boards wins', () => {
  const g = N(); assert.equal(g.board.length, 81); assert.equal(E.viewFor(g, 'a').legal.length, 81); assert.equal(E.viewFor(g, 'a').name, 'Nine Boards');
  const { cellAt } = require('../games/linegames/bot'), at = (box, spot) => cellAt(box, spot);
  okPlace(g, 0, at(0, 4)); assert.equal(g.active, 4); assert.equal(place(g, 1, at(0, 0)).ok, false, 'not the marked board');
  assert.deepEqual(E.viewFor(g, 'b').legal, [0, 1, 2, 3, 4, 5, 6, 7, 8].map((s) => at(4, s)).sort((a, b) => a - b));
  okPlace(g, 1, at(4, 0)); okPlace(g, 0, at(0, 0)); okPlace(g, 1, at(0, 1)); okPlace(g, 0, at(1, 0)); okPlace(g, 1, at(0, 2)); okPlace(g, 0, at(2, 0));
  okPlace(g, 1, at(0, 3)); okPlace(g, 0, at(3, 0)); okPlace(g, 1, at(0, 6)); okPlace(g, 0, at(6, 0)); okPlace(g, 1, at(0, 5)); okPlace(g, 0, at(5, 0));
  okPlace(g, 1, at(0, 7)); okPlace(g, 0, at(7, 0)); okPlace(g, 1, at(0, 8)); // box 0 is full: 0 on 0,4; 1 on 1,2,3,5,6,7,8 (6-7-8 is a line)
  assert.equal(g.boxes[0], 1); assert.equal(g.active, 8);
  okPlace(g, 0, at(8, 0)); assert.equal(g.active, null, 'sent to a decided board: any open one'); assert.ok(E.viewFor(g, 'b').legal.every((k) => k !== at(0, 0)) && E.viewFor(g, 'b').legal.length > 50);
  const w = N(); w.boxes = [0, 0, null, 1, 1, null, null, null, null]; w.active = 2; w.board[at(2, 0)] = 0; w.board[at(2, 1)] = 0;
  okPlace(w, 0, at(2, 2)); assert.equal(w.winner, 0); assert.deepEqual(w.boxLine, [0, 1, 2]);
  const d = N(); d.boxes = [0, 1, 0, 0, 1, 1, 1, 0, null]; d.active = 8; [1, 0, 1, 1, 0, 0, 0, 1].forEach((x, i) => { d.board[at(8, i)] = x; });
  okPlace(d, 0, at(8, 8)); assert.equal(d.boxes[8], 2, 'full, and nobody has it'); assert.equal(d.phase, 'gameOver'); assert.equal(d.winner, null, 'every board decided and no line');
});

// ---- pop out
test('pop out: only your own bottom disc, the column falls down, and it is off unless chosen', () => {
  assert.equal(E.applyAction(mk('fourinarow'), 'a', { type: 'pop', col: 0 }).ok, false);
  const g = mk('fourinarow', { starter: 'host', pop: true }), pop = (who, col) => E.applyAction(g, who ? 'b' : 'a', { type: 'pop', col });
  okDrop(g, 0, 2); okDrop(g, 1, 2); assert.deepEqual(E.viewFor(g, 'a').pops, [2]); assert.deepEqual(E.viewFor(g, 'b').pops, []); assert.equal(pop(0, 3).ok, false); assert.equal(pop(0, 'x').ok, false);
  assert.equal(pop(0, 2).ok, true); assert.equal(g.board[37], 1, 'the disc above fell'); assert.equal(g.board[30], null); assert.equal(g.moves, 1); assert.equal(g.turn, 1); assert.equal(g.event.type, 'pop');
});

test('pop out: a line for both goes to the one who popped; the same position three times is a draw; a full board without a disc to pop is one too', () => {
  const g = mk('fourinarow', { starter: 'host', pop: true });
  [35, 36, 37].forEach((k) => { g.board[k] = 1; }); [28, 29, 30].forEach((k) => { g.board[k] = 0; }); g.board[38] = 0; g.board[31] = 1; g.board[24] = 0; g.moves = 9; // after the pop: 1111 at the bottom and 0 on the row above
  assert.ok(E.applyAction(g, 'a', { type: 'pop', col: 3 }).ok); assert.equal(g.winner, 0, 'both have four, the popper wins');
  const r = mk('fourinarow', { starter: 'host', pop: true });
  for (let k = 0; k < 2; k++) { okDrop(r, 0, 0); okDrop(r, 1, 6); assert.ok(E.applyAction(r, 'a', { type: 'pop', col: 0 }).ok); assert.ok(E.applyAction(r, 'b', { type: 'pop', col: 6 }).ok); }
  okDrop(r, 0, 0); assert.equal(r.phase, 'gameOver', 'a third time'); assert.equal(r.winner, null);
});

test('the bots play every mode at every skill to an end, with legal moves and quickly', () => {
  for (const [id, o] of [['tictactoe', { boards: 'nine' }], ['fourinarow', { pop: true }], ['fourinarow', { pop: true, line: '5' }], ['fourinarow', { match: '3' }]]) for (const skill of ['easy', 'fair', 'sharp']) {
    const g = E.createGame(id, two, o, mulberry32(5)); g.rng = withSkill(g.rng, skill); let n = 0, slowest = 0;
    while (g.phase !== 'gameOver') { assert.ok(++n < 700); if (g.phase === 'between') { next(g); continue; } const who = g.players[g.turn].id, t = Date.now(), a = E.botAction(g, who); slowest = Math.max(slowest, Date.now() - t); const r = E.applyAction(g, who, a); assert.ok(r.ok, `${id} ${JSON.stringify(a)} ${r.error}`); }
    assert.ok(slowest < 400, `${slowest} ms`);
  }
});

test('Sharp is hard to beat: it never loses tic-tac-toe to a random player, finds a win three moves ahead, and beats Fair', () => {
  const never = () => 0.99; // an rng without slips
  for (let s = 1; s <= 25; s++) { const r = mulberry32(s), g = E.createGame('tictactoe', two, { starter: s % 2 ? 'host' : 'guest' }, never); g.rng = withSkill(never, 'sharp'); while (g.phase !== 'gameOver') { const free = E.legalCells(g); okPlace(g, g.turn, g.turn ? free[Math.floor(r() * free.length)] : E.botAction(g, 'a').cell); } assert.notEqual(g.winner, 1); }
  const f = mk('fourinarow'); f.rng = withSkill(never, 'sharp'); [2, 2, 3, 3].forEach((c, i) => okDrop(f, i % 2, c)); // two open in the bottom row: 1 or 4 makes three with both ends free
  assert.ok([1, 4].includes(E.botAction(f, 'a').col));
  for (const [id, o] of [['fourinarow', {}], ['fourinarow', { pop: true }], ['tictactoe', { boards: 'nine' }]]) {
    let score = 0;
    for (let k = 0; k < 6; k++) { const rng = mulberry32(k + 40), g = E.createGame(id, two, { ...o, starter: k % 2 ? 'host' : 'guest' }, rng); while (g.phase !== 'gameOver') { g.rng = withSkill(rng, g.turn ? 'fair' : 'sharp'); E.applyAction(g, 'ab'[g.turn], E.botAction(g, 'ab'[g.turn])); } score += g.winner === null ? 0.5 : g.winner ? 0 : 1; }
    assert.ok(score >= 4, `${id} ${JSON.stringify(o)}: ${score} of 6`);
  }
});

console.log(`\n${passed} line game tests passed`);
