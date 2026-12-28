'use strict';
// Falling Blocks, the newer rules: turning both ways, lowering, holding, lists of moves, rows that wait, combos, speeds and goals.
// The rules file is the one the page runs too, so what is checked here is also what a player sees before the server answers.
const assert = require('node:assert/strict');
const E = require('../games/fallingblocks/engine');
const game = require('../games/fallingblocks');
const R = require('../public/games/fallingblocks-rules');

let passed = 0;
function test(name, fn) { fn(); passed++; console.log('  ok  ' + name); }
const P = (n) => Array.from({ length: n }, (_, i) => ({ id: 'p' + i, name: 'P' + i }));
const rng = (seed = 3) => () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
const fillRows = (board, rows, emptyCols) => { for (const r of rows) for (let c = 0; c < E.W; c++) if (!emptyCols.includes(c)) board[r * E.W + c] = 'X'; };
/** A game on a clock the test sets: t.now. */
function make(n, options = {}, kinds = ['T', 'O', 'I', 'S', 'L', 'J', 'Z', 'T', 'O', 'I', 'S', 'L']) {
  const t = { now: 0 };
  const g = E.createGame(P(n), options, rng(), () => t.now);
  g.pieces = kinds.slice();
  E.tick(g, 0);
  return { g, t };
}
const act = (g, who, type, more = {}) => E.applyAction(g, 'p' + who, { type, piece: g.count[who], ...more });
const cells = (c, kind) => R.ROTATIONS[kind][c.rot].map(([r, k]) => `${c.y + r},${c.x + k}`).sort();

test('a turn and a turn back bring every block to where it was, both ways round', () => {
  for (const kind of R.KINDS) for (const dir of [1, -1]) {
    const board = R.emptyBoard(), c = { x: 4, y: 8, rot: 0 };
    const start = cells(c, kind);
    assert.equal(R.turn(board, kind, c, dir), true);
    assert.equal(R.turn(board, kind, c, -dir), true);
    assert.deepEqual(cells(c, kind), start, `${kind} turned and turned back`);
    for (let k = 0; k < 4; k++) R.turn(board, kind, c, dir);
    assert.deepEqual(cells(c, kind), start, `${kind} turned all the way round`);
  }
});

test('beside a wall or the floor a turn shifts the block back into the well, and is refused where there is no room', () => {
  for (const x of [0, 9]) {
    const { g } = make(1, {}, ['I', 'O', 'T', 'S', 'L', 'J', 'Z']);
    act(g, 0, 'turn');
    for (let k = 0; k < 9; k++) act(g, 0, x ? 'right' : 'left');
    assert.equal(act(g, 0, 'turn').ok, true, 'an upright bar against the wall can lie down');
    for (const [, c] of R.ROTATIONS.I[g.cur[0].rot]) assert.ok(g.cur[0].x + c >= 0 && g.cur[0].x + c < 10);
  }
  const board = R.emptyBoard();
  for (let r = 0; r < R.H; r++) for (let c = 0; c < R.W; c++) if (c !== 4) board[r * R.W + c] = 'X';
  const c = { x: 4, y: 10, rot: 1 };
  assert.equal(R.fits(board, R.ROTATIONS.I[1], c.x, c.y), true, 'the bar stands in a shaft one column wide');
  assert.equal(R.turn(board, 'I', c, 1), false);
  assert.deepEqual([c.x, c.y, c.rot], [4, 10, 1], 'a refused turn changes nothing');
});

test('a block resting on the stack cannot be turned for ever: it locks', () => {
  const { g, t } = make(1);
  act(g, 0, 'drop-current');
  for (let k = 0; k < 200 && g.count[0] === 0; k++) { t.now += 200; act(g, 0, k % 2 ? 'turn' : 'turn-back'); }
  assert.ok(g.count[0] >= 1, 'the block locked although it was turned five times a second');
  assert.ok(t.now < 20000);
});

test('soft drop lowers the block one row for a point, and does not go through the stack', () => {
  const { g } = make(1);
  assert.equal(act(g, 0, 'soft').ok, true);
  assert.equal(g.cur[0].y, 1);
  assert.equal(g.points[0], 1);
  for (let k = 0; k < 30; k++) act(g, 0, 'soft');
  assert.equal(g.count[0], 0, 'lowering lands a block but never locks it at once');
  assert.equal(act(g, 0, 'soft').ok, false);
});

test('hold sets a block aside, brings the next, gives it back later, and works once for each block', () => {
  const { g, t } = make(1);
  assert.equal(act(g, 0, 'hold').ok, true);
  let v = E.viewFor(g, 'p0');
  assert.equal(v.players[0].hold, 'T');
  assert.equal(v.players[0].piece.kind, 'O', 'the next block is in hand');
  assert.equal(g.count[0], 0, 'nothing has been placed');
  assert.equal(act(g, 0, 'hold').ok, false, 'not twice for one block');
  act(g, 0, 'drop-current'); act(g, 0, 'drop-current');
  assert.equal(E.viewFor(g, 'p0').players[0].piece.kind, 'I');
  t.now += 10;
  assert.equal(act(g, 0, 'hold').ok, true);
  v = E.viewFor(g, 'p0');
  assert.equal(v.players[0].piece.kind, 'T', 'the held block comes back');
  assert.equal(v.players[0].hold, 'I');
  assert.equal(v.players[0].piece.y, 0, 'at the top');
  assert.deepEqual(v.queue.slice(0, 2), ['S', 'L'], 'and the sequence goes on');
});

test('a list of moves is made in order; blocked steps are passed over and it stops when the block locks', () => {
  const { g } = make(1);
  const x = g.cur[0].x;
  assert.equal(act(g, 0, 'moves', { ops: ['right', 'right', 'left', 'soft'] }).ok, true);
  assert.equal(g.cur[0].x, x + 1);
  assert.equal(g.cur[0].y, 1);
  assert.equal(act(g, 0, 'moves', { ops: Array(20).fill('left') }).ok, true);
  assert.equal(g.cur[0].x, 0, 'at the wall the rest are passed over');
  assert.equal(act(g, 0, 'moves', { ops: ['drop-current', 'drop-current', 'right', 'right'] }).ok, true);
  assert.equal(g.count[0], 1);
  assert.equal(g.cur[0].x, R.SPAWN_X, 'the steps after the lock are not made with the next block');
  const before = JSON.stringify(g.cur[0]);
  assert.equal(E.applyAction(g, 'p0', { type: 'moves', piece: 0, ops: ['left'] }).ok, true, 'a late list is passed over quietly');
  assert.equal(JSON.stringify(g.cur[0]), before);
});

test('bad lists of moves are refused', () => {
  const { g } = make(2);
  for (const ops of [undefined, [], 'left', ['drop'], ['moves'], [null], Array(25).fill('left')]) assert.equal(act(g, 0, 'moves', { ops }).ok, false);
  assert.equal(E.applyAction(g, 'nobody', { type: 'moves', piece: 0, ops: ['left'] }).ok, false);
});

test('the server counts the moves it has received, so a page knows which of its own it is already shown', () => {
  const { g } = make(2);
  assert.equal(E.viewFor(g, 'p0').mine.acks, 0);
  act(g, 0, 'left'); act(g, 0, 'moves', { ops: ['left', 'left'] });
  for (let k = 0; k < 9; k++) act(g, 0, 'left'); // some of these are blocked by the wall
  assert.equal(E.viewFor(g, 'p0').mine.acks, 11, 'refused moves count too');
  assert.equal(E.viewFor(g, 'p1').mine.acks, 0);
  assert.ok(!E.viewFor(g, 'watcher').mine, 'a watcher is told nothing of this');
});

test('rows sent wait beside the well, come up when a block locks without clearing, and are taken away by clearing', () => {
  const { g, t } = make(2, { incoming: 'warn' }, ['I', 'O', 'O', 'O', 'O', 'O', 'O']);
  fillRows(g.boards[0], [18, 19], [4, 5]);
  g.cur[0].kind = 'O';
  act(g, 0, 'drop', { x: 4, rot: 0 }); act(g, 0, 'drop-current');
  assert.equal(g.event.sent, 1);
  assert.equal(E.viewFor(g, 'p1').players[1].incoming, 1);
  assert.equal(E.viewFor(g, 'watcher').players[1].incoming, 1, 'everybody sees it, like the wells');
  assert.equal(g.risen[1], 0);
  act(g, 1, 'drop-current'); act(g, 1, 'drop-current');
  assert.equal(g.risen[1], 0, 'not before the warning has been up for a moment');
  t.now += 2000;
  act(g, 1, 'drop-current'); act(g, 1, 'drop-current');
  assert.equal(g.risen[1], 1);
  assert.equal(E.viewFor(g, 'p1').players[1].incoming, 0);

  const b = make(2, { incoming: 'warn' }, ['O', 'O', 'O', 'O', 'O']);
  b.g.incoming[1].push({ rows: 3, due: 0 });
  fillRows(b.g.boards[1], [18, 19], [4, 5]);
  b.t.now = 100;
  act(b.g, 1, 'drop', { x: 4, rot: 0 }); act(b.g, 1, 'drop-current');
  assert.equal(b.g.lines[1], 2);
  assert.equal(E.viewFor(b.g, 'p1').players[1].incoming, 1, 'two rows cleared, two of the three gone');
  assert.equal(b.g.risen[1], 0);
});

test('combos count blocks in a row that clear, pay points, and send extra rows only when the table says so', () => {
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 12].map(R.comboRows), [0, 0, 1, 1, 2, 2, 3, 3]);
  for (const combos of [false, true]) {
    const { g } = make(2, { combos, incoming: 'warn' }, Array(12).fill('O'));
    const sent = [];
    for (let k = 0; k < 4; k++) {
      g.boards[0].fill(null);
      fillRows(g.boards[0], [19], [4, 5]);
      act(g, 0, 'drop', { x: 4, rot: 0 }); act(g, 0, 'drop-current');
      sent.push(g.event.sent);
    }
    assert.deepEqual(sent, combos ? [0, 0, 1, 1] : [0, 0, 0, 0]);
    assert.equal(g.combo[0], 4);
    act(g, 0, 'drop-current'); act(g, 0, 'drop-current');
    assert.equal(g.combo[0], 0, 'a block that clears nothing ends it');
    assert.equal(g.bestCombo[0], 4);
  }
  assert.ok(R.clearPoints(4, 1) > 4 * R.clearPoints(1, 1), 'four at once are worth more than four singles');
  assert.ok(R.clearPoints(1, 3) > R.clearPoints(1, 1));
});

test('falling speed: with time it rises for everybody, steady never changes', () => {
  const a = make(1, { speed: 'clock' });
  const first = E.viewFor(a.g, 'p0').mine.fallMs;
  a.t.now = 61000;
  const later = E.viewFor(a.g, 'p0').mine.fallMs;
  assert.equal(first, 1000);
  assert.ok(later < 800 && later > 700);
  a.t.now = 3600000;
  assert.ok(E.viewFor(a.g, 'p0').mine.fallMs >= 200, 'there is a fastest speed');
  const b = make(1, { speed: 'steady' });
  b.g.lines[0] = 200; b.t.now = 3600000;
  assert.equal(E.viewFor(b.g, 'p0').mine.fallMs, 1000);
});

test('a goal: the first to it wins at once; alone the time is the result and there is no winner', () => {
  for (const n of [1, 3]) {
    const { g, t } = make(n, { goal: 'rows20' }, Array(12).fill('O'));
    g.lines[0] = 19;
    fillRows(g.boards[0], [19], [4, 5]);
    t.now = 65432;
    g.cur[0].fallAt = t.now + 500;
    act(g, 0, 'drop', { x: 4, rot: 0 }); act(g, 0, 'drop-current');
    assert.equal(g.phase, 'gameOver');
    assert.equal(g.goalMs, 65432);
    assert.equal(g.winner, n === 1 ? null : 0);
    assert.equal(E.viewFor(g, 'p0').goalMs, 65432);
  }
});

test('a pause stops the goal clock and the rows that wait', () => {
  const { g, t } = make(2, { goal: 'rows20', incoming: 'warn' });
  g.incoming[0].push({ rows: 2, due: 1200 });
  t.now = 1000; E.pauseClock(g, 1000);
  t.now = 61000; E.resumeClock(g, 61000);
  assert.equal(g.incoming[0][0].due, 61200);
  assert.equal(g.runAt, 60000, 'one second has been played');
});

test('bots finish every kind of game, and every option the table offers is known to the rules', () => {
  const pick = (key) => game.options.find((o) => o.key === key).choices.map((c) => c.value);
  for (const goal of pick('goal')) for (const speed of pick('speed')) for (const incoming of pick('incoming')) {
    const t = { now: 0 };
    const g = E.createGame(P(3), { goal, speed, incoming, combos: true, pace: 'quick' }, rng(7), () => t.now);
    assert.deepEqual([g.options.goal, g.options.speed, g.options.incoming, g.options.combos], [goal, speed, incoming, true]);
    E.syncBots(g, ['p0', 'p1', 'p2']);
    let steps = 0;
    while (g.phase === 'playing' && steps++ < 200000) { t.now += E.autoDelayMs(g); E.tick(g, t.now); }
    assert.equal(g.phase, 'gameOver', `${goal}, ${speed}, ${incoming} ends`);
    assert.ok(g.winner !== null);
    if (g.goalMs !== null) assert.ok(g.lines[g.winner] >= Number(goal.slice(4)));
  }
});

test('a table made without the new options plays by the first rules', () => {
  const g = E.createGame(P(2), {}, rng());
  assert.deepEqual(g.options, { pace: 'slow', goal: 'last', speed: 'rows', incoming: 'now', combos: false });
});

console.log(`\n${passed} Falling Blocks move tests passed`);
