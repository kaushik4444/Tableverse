'use strict';
// Ludo engine tests: ready/roll/move flow, captures, home column, three sixes,
// and full-game play-outs with bots for every player count.
require('./helpers/env'); // first: NODE_ENV=test, no .env loading, no DATABASE_URL (memory-mode test)
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const E = require('../games/ludo/engine');
const plugin = require('../games/ludo');
const { buildMatchRecord } = require('../db/matchRecord');
const { computeProfile } = require('../db/stats');

let passed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\\n' + e.stack); process.exitCode = 1; }
}
function mulberry32(a) {
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const people = (n) => Array.from({ length: n }, (_, i) => ({ id: 'p' + i, name: 'P' + i }));
const must = (g, id, a) => { const r = E.applyAction(g, id, a); assert.ok(r.ok, JSON.stringify(a) + ': ' + r.error); };
const readyAll = (g) => g.players.forEach((p) => must(g, p.id, { type: 'ready' }));
const rollOne = () => 0;      // forces dice = 1
const alwaysSix = () => 0.999999; // forces dice = 6

console.log('engine');

test('Ludo has its own ready step, so the server adds no second Ready; the last roll stays visible even when it passes the turn', async () => {
  assert.equal(plugin.ownReadyUp, true);
  const g = E.createGame(people(2), {}, rollOne);
  readyAll(g);
  must(g, 'p0', { type: 'roll' }); // a one with every token in the yard: no legal move, the turn passes
  const v = E.viewFor(g, 'p1');
  assert.equal(v.dice, null);
  assert.deepEqual({ by: v.lastRoll.by, dice: v.lastRoll.dice, outcome: v.lastRoll.outcome }, { by: 0, dice: 1, outcome: 'none' });
  assert.equal(v.turn, 1);
  assert.ok(v.log.every((x, k) => Number.isInteger(x.id) && (k === 0 || x.id === v.log[k - 1].id + 1)), 'log lines are numbered');
  assert.equal(v.logTotal, g.log.length);
  const g6 = E.createGame(people(2), {}, alwaysSix);
  readyAll(g6);
  must(g6, 'p0', { type: 'roll' });
  assert.equal(E.viewFor(g6, 'p0').lastRoll.outcome, 'moves');
  assert.equal(E.viewFor(g6, 'p0').lastRoll.no, 1);
});

test('createGame: 2-6 players, 4 tokens each in the yard, phase ready', async () => {
  for (const n of [2, 3, 4, 5, 6]) {
    const g = E.createGame(people(n), {}, mulberry32(1));
    assert.equal(g.n, n);
    assert.equal(g.phase, 'ready');
    assert.equal(g.dice, null);
    assert.equal(g.tokens.length, n);
    assert.ok(g.tokens.every((ts) => ts.length === 4 && ts.every((p) => p === -1)));
    assert.equal(g.players.length, n);
    assert.equal(g.finishedOrder.length, 0);
    assert.equal(g.winner, null);
  }
  assert.throws(() => E.createGame(people(1), {}, mulberry32(1)));
  assert.throws(() => E.createGame(people(7), {}, mulberry32(1)));
});

test('roll gives 1-6, six earns another roll, non-six passes the turn', async () => {
  const g = E.createGame(people(2), {}, mulberry32(1));
  readyAll(g);
  g.rng = rollOne; // dice 1: no token can come out
  must(g, 'p0', { type: 'roll' });
  // no legal move with a 1 and nothing out -> turn passes, dice cleared inside roll
  assert.equal(g.turn, 1);
  assert.equal(g.dice, null);
  assert.equal(g.sixes, 0);
  assert.equal(g.phase, 'rolling');
  assert.deepEqual(g.log.at(-1), { by: 'P0', card: 'rolled a 1 — no legal moves, turn passed', kind: 'miss' });

  // a six keeps the same player rolling
  g.rng = alwaysSix;
  must(g, 'p1', { type: 'roll' });
  assert.equal(g.dice, 6);
  assert.equal(g.sixes, 1);
  assert.equal(g.phase, 'moving', 'a roll with legal moves enters the moving phase');
  assert.equal(g.turn, 1, 'same player keeps the turn after a six');
});

test('roll requires your turn in the rolling phase', async () => {
  const g = E.createGame(people(2), {}, mulberry32(1));
  readyAll(g);
  assert.ok(!E.applyAction(g, 'p1', { type: 'roll' }).ok, 'p1 cannot roll on p0 turn');
  g.rng = rollOne;
  must(g, 'p0', { type: 'roll' });
  assert.ok(!E.applyAction(g, 'p0', { type: 'roll' }).ok, 'cannot roll twice without moving');
});

test('move: a 6 brings a token out; other dice need a token already out', async () => {
  const g = E.createGame(people(2), {}, mulberry32(1));
  readyAll(g);
  g.rng = alwaysSix;
  must(g, 'p0', { type: 'roll' });
  assert.deepEqual(E.legalMoves(g, 0), [{ token: 0, to: 0 }, { token: 1, to: 0 }, { token: 2, to: 0 }, { token: 3, to: 0 }]);
  must(g, 'p0', { type: 'move', token: 0 });
  assert.equal(g.tokens[0][0], 0);
  assert.equal(g.phase, 'rolling', 'six -> roll again');

  g.rng = rollOne; // dice 1
  must(g, 'p0', { type: 'roll' });
  assert.equal(g.dice, 1);
  must(g, 'p0', { type: 'move', token: 0 });
  assert.equal(g.tokens[0][0], 1);
  assert.equal(g.turn, 1, 'non-six ends the turn');
});

test('capture: landing on an opponent on a non-safe square sends them home', async () => {
  const g = E.createGame(people(2), {}, mulberry32(1));
  readyAll(g);
  // p0 token at abs 6, p1 token at abs 7. abs 7 is not safe. (Two players sit opposite: p1 enters at abs 26.)
  g.tokens[0] = [6, -1, -1, -1];
  g.tokens[1] = [33, -1, -1, -1]; // abs (26+33)%52 = 7
  g.phase = 'rolling';
  g.turn = 0;
  g.dice = null;
  g.sixes = 0;
  g.rng = rollOne;
  must(g, 'p0', { type: 'roll' });
  assert.equal(g.dice, 1);
  must(g, 'p0', { type: 'move', token: 0 });
  assert.equal(g.tokens[0][0], 7);
  assert.equal((0 + g.tokens[0][0]) % 52, 7, 'p0 lands on abs 7');
  assert.equal(g.tokens[1][0], -1, 'p1 token sent home');
  assert.ok(g.log.some((e) => e.kind === 'capture'), 'capture logged');
});

test('safe squares protect from capture', async () => {
  const g = E.createGame(people(2), {}, mulberry32(1));
  readyAll(g);
  // abs 13 is a start square (safe). p1 waits there; p0 rolls onto it.
  g.tokens[0] = [12, -1, -1, -1]; // abs 12
  g.tokens[1] = [39, -1, -1, -1]; // p1 at abs (26+39)%52 = 13 (safe)
  g.phase = 'rolling';
  g.turn = 0;
  g.dice = null;
  g.sixes = 0;
  g.rng = rollOne;
  must(g, 'p0', { type: 'roll' });
  assert.equal(g.dice, 1);
  must(g, 'p0', { type: 'move', token: 0 });
  assert.equal(g.tokens[0][0], 13);
  assert.equal(g.tokens[1][0], 39, 'p1 token stays on a safe square');
});

test('home column: exact count needed to finish; overshoot is illegal', async () => {
  const g = E.createGame(people(2), {}, mulberry32(1));
  readyAll(g);
  // three tokens already home, the last one is on its final ring square (position 50)
  g.tokens[0] = [56, 56, 56, 50];
  g.phase = 'rolling';
  g.turn = 0;
  g.dice = null;
  g.sixes = 0;
  g.rng = rollOne; // dice 1 -> into the home column at 51
  must(g, 'p0', { type: 'roll' });
  assert.equal(g.dice, 1);
  must(g, 'p0', { type: 'move', token: 3 });
  assert.equal(g.tokens[0][3], 51, 'into the home column');

  // end the turn so p0 rolls again
  g.turn = 0;
  g.phase = 'rolling';
  g.dice = null;
  g.sixes = 0;
  // a 6 would overshoot (51 + 6 = 57): exact count needed, so the roll passes the turn
  g.rng = alwaysSix;
  must(g, 'p0', { type: 'roll' });
  assert.equal(g.turn, 1, 'overshoot: no legal move, turn passes');
  assert.equal(g.tokens[0][3], 51);
  g.turn = 0; g.phase = 'rolling'; g.dice = null; g.sixes = 0;
  g.rng = () => 0.7; // dice 5: exactly home
  must(g, 'p0', { type: 'roll' });
  assert.equal(g.dice, 5);
  must(g, 'p0', { type: 'move', token: 3 });
  assert.equal(g.tokens[0][3], 56, 'finished by exact count');
  assert.ok(g.finishedOrder.includes(0));
  assert.equal(g.winner, 0);
  assert.equal(g.phase, 'gameOver');
});

test('third consecutive six forfeits the roll and ends the turn immediately', async () => {
  const g = E.createGame(people(2), {}, mulberry32(1));
  readyAll(g);
  g.tokens[0] = [0, -1, -1, -1];
  g.phase = 'rolling';
  g.turn = 0;
  g.dice = null;
  g.sixes = 0;
  g.rng = alwaysSix;
  for (let seq = 1; seq <= 2; seq++) {
    must(g, 'p0', { type: 'roll' });
    assert.equal(g.dice, 6);
    must(g, 'p0', { type: 'move', token: 0 });
    assert.equal(g.tokens[0][0], 6 * seq);
    assert.equal(g.phase, 'rolling');
    assert.equal(g.turn, 0);
  }
  const beforeThird = g.tokens[0][0];
  must(g, 'p0', { type: 'roll' });
  assert.equal(g.turn, 1, 'third six forfeits the roll and passes the turn');
  assert.equal(g.phase, 'rolling');
  assert.equal(g.dice, null);
  assert.equal(g.tokens[0][0], beforeThird, 'no token moves on the third six');
  assert.equal(g.sixes, 0);
  assert.equal(g.log.at(-1).kind, 'miss');
  assert.match(g.log.at(-1).card, /three sixes/);
});


test('finished players are skipped, including when finishing on a six', async () => {
  const g = E.createGame(people(3), {}, mulberry32(1));
  readyAll(g);
  // p0 has finished; p2 completes a non-six move. Turn rotation must skip p0.
  g.tokens[0] = [56, 56, 56, 56];
  g.tokens[2] = [0, -1, -1, -1];
  g.finishedOrder = [0];
  g.phase = 'moving';
  g.turn = 2;
  g.dice = 1;
  g.sixes = 0;
  must(g, 'p2', { type: 'move', token: 0 });
  assert.equal(g.turn, 1, 'next turn skips the finished p0');
  assert.deepEqual(g.awaiting ? g.awaiting() : E.awaitingList(g), ['p1']);

  // A player who finishes all four tokens on a six must not receive the bonus roll.
  const h = E.createGame(people(3), {}, mulberry32(2));
  readyAll(h);
  h.tokens[0] = [56, 56, 56, 50];
  h.phase = 'moving';
  h.turn = 0;
  h.dice = 6;
  h.sixes = 1;
  must(h, 'p0', { type: 'move', token: 3 });
  assert.deepEqual(h.finishedOrder, [0]);
  assert.equal(h.turn, 1);
  assert.equal(h.phase, 'rolling');
});

test('game over: no more actions allowed', async () => {
  const g = E.createGame(people(2), {}, mulberry32(1));
  readyAll(g);
  g.tokens[0] = [56, 56, 56, 56];
  g.tokens[1] = [50, -1, -1, -1];
  g.phase = 'gameOver';
  g.winner = 0;
  assert.ok(!E.applyAction(g, 'p0', { type: 'roll' }).ok);
  assert.ok(!E.applyAction(g, 'p0', { type: 'move', token: 0 }).ok);
});

test('viewFor: hand mirrors own tokens, myTurn/canRoll/canMove flags correct', async () => {
  const g = E.createGame(people(2), {}, mulberry32(1));
  readyAll(g);
  const v0 = E.viewFor(g, 'p0');
  assert.equal(v0.me, 0);
  assert.equal(v0.n, 2);
  assert.deepEqual(v0.hand, g.tokens[0]);
  assert.deepEqual(v0.players.map((p) => p.tokens), g.tokens, 'all public token positions are available under each player');
  // with 2 players, turn is 0 after readying, so p0's turn
  assert.equal(v0.myTurn, true);
  assert.equal(v0.canRoll, true);
  g.rng = rollOne;
  must(g, 'p0', { type: 'roll' });
  // a non-six with nothing able to move passes the turn to p1, dice cleared
  assert.equal(E.viewFor(g, 'p0').myTurn, false);
  assert.equal(E.viewFor(g, 'p0').canRoll, false);
  assert.equal(E.viewFor(g, 'p1').myTurn, true);
  assert.equal(E.viewFor(g, 'p1').canRoll, true);
  assert.equal(E.viewFor(g, 'p1').dice, null);
});


test('viewFor exposes only the current player legal token indexes', async () => {
  const g = E.createGame(people(2), {}, mulberry32(1));
  readyAll(g);
  g.tokens[0] = [-1, 0, 51, 56];
  g.phase = 'moving';
  g.turn = 0;
  g.dice = 6;
  const own = E.viewFor(g, 'p0');
  assert.deepEqual(own.legalTokens, [0, 1], 'a six brings a token out or moves one on; the home-column token would overshoot');
  assert.deepEqual(E.viewFor(g, 'p1').legalTokens, [], 'opponents never receive selectable tokens');
  g.dice = 5;
  assert.deepEqual(E.viewFor(g, 'p0').legalTokens, [1, 2], 'home-column token is selectable when it can finish by exact count');
});

test('viewFor exposes each player ready status', async () => {
  const g = E.createGame(people(3), {}, mulberry32(1));
  const v0 = E.viewFor(g, 'p0');
  assert.ok(v0.players.every((pl) => pl.ready === false), 'nobody ready at start');
  must(g, 'p0', { type: 'ready' });
  const v1 = E.viewFor(g, 'p0');
  assert.equal(v1.players[0].ready, true);
  assert.equal(v1.players[1].ready, false);
  assert.equal(v1.players[2].ready, false);
});


test('renderer exposes clickable own yard, track and home tokens only when legal', async () => {
  let registered;
  const cardTable = {
    esc: (s) => String(s),
    toast: () => {},
    sound: { button: () => '' },
    chat: { button: () => '' },
    toolbarSeed: (midHTML, leaveKey, cls) => `<div class="${cls || 'row'}"${cls ? '' : ' style="gap:6px"'}>${cardTable.sound.button()}${cardTable.chat.button()}<button class="btn ghost small" data-act="emotes" aria-label="Send a reaction">😀</button>${midHTML}<button class="btn ghost small" data-${leaveKey}="leave" aria-label="Leave table">✕</button></div>`,
    register: (id, renderer) => { if (id === 'ludo') registered = renderer; },
  };
  const window = { CardTable: cardTable, innerWidth: 900 };
  vm.runInNewContext(fs.readFileSync(require.resolve('../public/games/ludo.js'), 'utf8'), {
    window, CardTable: cardTable,
  });
  assert.ok(registered, 'Ludo renderer registered');
  const root = { style: { setProperty() {} }, innerHTML: '', onclick: null, querySelectorAll: () => [], offsetWidth: 0 };
  const view = {
    n: 2, me: 0, phase: 'moving', turn: 0, canMove: true, canRoll: false,
    myTurn: true, dice: 6, sixes: 1, winner: null, finishedOrder: [],
    legalTokens: [0, 1, 2],
    players: [
      { id: 'p0', name: 'Me', color: '🔴', seat: 0, ready: true, tokens: [-1, 0, 51, 56] },
      { id: 'p1', name: 'Opponent', color: '🟡', seat: 2, ready: true, tokens: [39, -1, -1, -1] },
    ],
  };
  registered.render(root, view, { isHost: true, act() {}, showRules() {}, rematch() {}, leave() {} });
  for (const token of [0, 1, 2]) assert.ok(root.innerHTML.includes(`data-lt="tok:${token}"`), `token ${token} is selectable`);
  assert.ok(root.innerHTML.includes('Bring token 1 out'));
  assert.ok(root.innerHTML.includes('Move home-column token 3'));
  assert.ok(!root.innerHTML.includes('tok:3'), 'finished tokens cannot be selected');
  assert.ok(!root.innerHTML.includes('tok:4'), 'opponent tokens cannot be selected');
});

test('renderer: 5-6 players get the hexagon board, every token lands inside it', async () => {
  const reg = {};
  const cardTable = { esc: (x) => String(x), toast() {}, sound: { button: () => '' }, chat: { button: () => '' },
    toolbarSeed: (mid) => mid, register: (id, r) => { reg[id] = r; } };
  vm.runInNewContext(fs.readFileSync(require.resolve('../public/games/ludo.js'), 'utf8'), { window: { CardTable: cardTable, innerWidth: 900 }, CardTable: cardTable });
  const registered = reg.ludo;
  for (const n of [4, 5, 6]) {
    const g = E.createGame(people(n), {}, mulberry32(9));
    const v = E.viewFor(g, 'p0');
    v.players.forEach((p) => { p.tokens = [-1, 0, g.geo.lap - 1, g.geo.finished]; });
    const html = { innerHTML: '', querySelectorAll: () => [], onclick: null, offsetWidth: 0 };
    registered.render(html, v, { isHost: false, act() {}, showRules() {}, rematch() {}, leave() {} });
    assert.equal(html.innerHTML.includes('ludo-board hex'), n >= 5, `${n} players: hexagon only for 5-6`);
    const left = [...html.innerHTML.matchAll(/class="ludo-token [^"]*"[^>]*style="left:([-\d.]+)%;top:([-\d.]+)%"/g)].map((m) => [Number(m[1]), Number(m[2])]);
    const hex = n >= 5;
    assert.equal(left.length, hex ? n * 3 : n * 4, 'the six-arm board counts a finished token in a badge; the cross keeps every token');
    assert.equal((html.innerHTML.match(/ludo-home-count/g) || []).length, hex ? n : 0, 'one home badge per player on the six-arm board');
    assert.ok(left.every(([x, y]) => x >= 0 && x <= 100 && y >= 0 && y <= 100), 'tokens sit on the board');
  }
});

test('hexagon: no move buttons under the board; a legal token is marked on the board and the active home has a ring', async () => {
  const reg = {};
  const cardTable = { esc: (x) => String(x), toast() {}, sound: { button: () => '' }, chat: { button: () => '' },
    toolbarSeed: (mid) => mid, register: (id, r) => { reg[id] = r; } };
  vm.runInNewContext(fs.readFileSync(require.resolve('../public/games/ludo.js'), 'utf8'), { window: { CardTable: cardTable, innerWidth: 900 }, CardTable: cardTable });
  const g = E.createGame(people(6), {}, mulberry32(4));
  g.phase = 'moving'; g.turn = 0; g.dice = 6;
  g.tokens[0] = [0, 2, -1, -1];
  const v = E.viewFor(g, 'p0');
  const html = { innerHTML: '', querySelectorAll: () => [], onclick: null, offsetWidth: 0 };
  reg.ludo.render(html, v, { isHost: false, act() {}, showRules() {}, rematch() {}, leave() {} });
  assert.ok(!html.innerHTML.includes('ludo-pick'), 'no yellow move buttons under the board');
  for (const t of v.legalTokens) assert.ok(html.innerHTML.includes(`class="ludo-token`) && html.innerHTML.includes(`data-lt="tok:${t}"`), `token ${t} is tappable on the board`);
  assert.equal(html.innerHTML.split('class="ludo-turn-ring"').length, 2, 'one ring marks the active player\'s home');
  // six players: only the active yard's triangle carries the turn class (its outline is the seat colour)
  const marked = [...html.innerHTML.matchAll(/<path class="ludo-turn-home" d="[^"]*" fill="[^"]*" stroke="[^"]*" stroke-width="([\d.]+)"/g)];
  assert.equal(marked.length, 1, 'exactly one triangle is marked on the six-player board');
  assert.equal(marked[0][1], '3', 'the marked triangle is the yard outline, not an inner piece');
  const five = E.createGame(people(4), {}, mulberry32(4));
  five.phase = 'moving'; five.turn = 0; five.dice = 6;
  const sq = { innerHTML: '', querySelectorAll: () => [], onclick: null, offsetWidth: 0 };
  reg.ludo.render(sq, E.viewFor(five, 'p0'), { isHost: false, act() {}, showRules() {}, rematch() {}, leave() {} });
  assert.ok(!sq.innerHTML.includes('ludo-pick'), 'the cross board has no move buttons either');
  assert.equal(sq.innerHTML.split('class="ludo-turn-ring"').length, 2, 'the cross board marks the active home too');
  assert.ok(!/ludo-turn[^}]*animation/.test(fs.readFileSync(require.resolve('../public/games/ludo.css'), 'utf8').replace(/animation: none/g, '')), 'and the mark does not blink');
});

test('geometry: a lap is 51 ring squares, then a 5-square home column, then home (56)', async () => {
  assert.equal(E.LAP, 51); assert.equal(E.HOME_COL, 5); assert.equal(E.FINISHED, 56);
  const g = E.createGame(people(2), {}, mulberry32(1));
  assert.equal(E.newPosFor(g, 0, 50, 1), 51, 'the ring square before the turn leads into the home column');
  assert.equal(E.newPosFor(g, 0, 50, 6), 56, 'exactly home from the last ring square');
  assert.equal(E.newPosFor(g, 0, 50, 7), null, 'overshoot');
  assert.equal(E.newPosFor(g, 0, 55, 1), 56);
  assert.equal(E.newPosFor(g, 0, 55, 2), null);
  assert.equal(E.newPosFor(g, 0, 56, 1), null, 'a finished token never moves');
});

test('seats: two players sit opposite each other, colours follow the board clockwise', async () => {
  const two = E.createGame(people(2), {}, mulberry32(1));
  assert.deepEqual(two.players.map((p) => p.seat), [0, 2]);
  assert.deepEqual(two.players.map((p) => p.color), ['🔴', '🟡']);
  const four = E.createGame(people(4), {}, mulberry32(1));
  assert.deepEqual(four.players.map((p) => p.color), ['🔴', '🟢', '🟡', '🔵']);
  assert.deepEqual(E.viewFor(four, 'p1').players.map((p) => p.seat), [0, 1, 2, 3]);
  assert.equal(E.absPos(two, 1, 0), 26, 'the second player of a two-player game enters at the opposite corner');
});

test('bonus rolls: a capture or getting home earns another roll by default; only "Sixes only" turns that off', async () => {
  for (const [mode, expectRoll] of [['classic', false], ['generous', true], [undefined, true]]) {
    const g = E.createGame(people(2), { bonusRolls: mode }, mulberry32(1));
    readyAll(g);
    g.tokens[0] = [6, -1, -1, -1]; g.tokens[1] = [33, -1, -1, -1]; // p0 captures on abs 7
    g.phase = 'moving'; g.turn = 0; g.dice = 1; g.sixes = 0;
    must(g, 'p0', { type: 'move', token: 0 });
    assert.equal(g.tokens[1][0], -1, 'captured');
    assert.deepEqual(g.lastMove.captured, [{ player: 1, token: 0 }], 'the last move records what was captured');
    assert.equal(g.turn === 0 && g.phase === 'rolling', expectRoll, `${mode}: bonus roll after a capture`);
    const h = E.createGame(people(2), { bonusRolls: mode }, mulberry32(1));
    readyAll(h);
    h.tokens[0] = [51, -1, -1, -1];
    h.phase = 'moving'; h.turn = 0; h.dice = 5; h.sixes = 0;
    must(h, 'p0', { type: 'move', token: 0 });
    assert.equal(h.turn === 0 && h.phase === 'rolling', expectRoll, `${mode}: bonus roll after getting home`);
  }
});

test('a single possible move is played for you; a real choice is not', async () => {
  const g = E.createGame(people(2), {}, mulberry32(1));
  readyAll(g);
  g.tokens[1] = [-1, -1, -1, -1];
  g.phase = 'moving'; g.turn = 0; g.sixes = 0;
  g.tokens[0] = [10, -1, -1, -1]; g.dice = 3; // only token 0 can move (the others need a six)
  assert.deepEqual(E.forcedPlay(g), { playerId: 'p0', action: { type: 'move', token: 0 } });
  assert.equal(E.viewFor(g, 'p0').autoPlay, true, 'the player is told the move is automatic');
  g.tokens[0] = [-1, -1, -1, -1]; g.dice = 6; // every token would leave the yard to the same square
  assert.equal(E.forcedPlay(g).action.type, 'move', 'four identical yard moves are one move');
  g.tokens[0] = [10, -1, -1, -1]; g.dice = 6; // a token on the board or a new one: a real choice
  assert.equal(E.forcedPlay(g), null);
  g.tokens[0] = [10, 20, -1, -1]; g.dice = 3; // two tokens can move
  assert.equal(E.forcedPlay(g), null);
  assert.equal(E.viewFor(g, 'p0').autoPlay, false);
  g.tokens[0] = [-1, -1, -1, -1]; g.dice = 3; g.phase = 'rolling';
  assert.equal(E.forcedPlay(g), null, 'nothing to play while rolling');
});

test('bot: finishes a token first, then captures, then brings a token out, and never makes an illegal move', async () => {
  const g = E.createGame(people(2), {}, mulberry32(1));
  readyAll(g);
  g.tokens[0] = [51, 6, -1, -1]; g.tokens[1] = [-1, -1, -1, -1];
  g.phase = 'moving'; g.turn = 0; g.dice = 5;
  assert.deepEqual(E.botAction(g, 'p0'), { type: 'move', token: 0 }, 'getting home beats everything');
  g.tokens[0] = [6, -1, -1, -1]; g.tokens[1] = [33, -1, -1, -1]; g.dice = 1;
  assert.deepEqual(E.botAction(g, 'p0'), { type: 'move', token: 0 }, 'captures when it can');
  g.tokens[0] = [10, -1, -1, -1]; g.tokens[1] = [-1, -1, -1, -1]; g.dice = 6;
  assert.ok(E.botAction(g, 'p0').token > 0, 'a six brings a new token out (any of the three waiting)');
});

test('plugin: create/view/act/awaiting/botAction/results wiring', async () => {
  const players = people(3);
  const g = plugin.create(players, {}, mulberry32(5));
  assert.equal(g.view('p0').me, 0);
  assert.equal(g.view('p1').me, 1);
  assert.equal(g.awaiting().length, 3, 'everyone must ready up first');
  assert.ok(g.act(players[0].id, { type: 'ready' }).ok);
  assert.equal(g.awaiting().length, 2);
  assert.ok(g.act(players[1].id, { type: 'ready' }).ok);
  assert.ok(g.act(players[2].id, { type: 'ready' }).ok);
  assert.equal(g.awaiting().length, 1, 'only the first roller waits');
  const roll = g.botAction(players[0].id);
  assert.equal(roll.type, 'roll');
  assert.ok(g.act(players[0].id, roll).ok);
  const move = g.botAction(players[0].id);
  assert.ok(move, 'there is always a bot move when rolling gave dice');
  if (move.type === 'move') assert.ok(g.act(players[0].id, move).ok);
  const res = g.results();
  assert.equal(res.length, 3);
  assert.ok(res.every((r) => Number.isFinite(r.score) && typeof r.winner === 'boolean'));
});

test('six-arm board data: the track is one closed loop of neighbouring squares, and each home lane starts beside the square before its start', () => {
  const B = require('../games/ludo/board');
  const d = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const ring = B.rawTrack;
  assert.equal(ring.length, B.TRACK);
  ring.forEach((c, i) => assert.ok(d(c, ring[(i + 1) % ring.length]) < 1.5, `square ${i} is next to the following one`));
  assert.equal(new Set(ring.map((c) => c[0].toFixed(3) + ',' + c[1].toFixed(3))).size, ring.length, 'no square is used twice');
  B.STARTS.forEach((s, k) => {
    assert.ok(d(ring[(s - 1 + B.TRACK) % B.TRACK], B.rawLanes[k][0]) < 1.5, `seat ${k}: the square before its start sits beside its home lane`);
    assert.equal(B.rawLanes[k].length, 5, 'five home-lane squares');
  });
  const v = B.boardView();
  assert.equal(v.track.length, 78); assert.equal(v.yards.length, 6); assert.equal(v.homes.length, 6);
  assert.ok(JSON.stringify(v).length < 8000, 'the view stays small');
});

test('six-arm board: 5-6 players share a 78-square track with a start on each arm tip', async () => {
  for (const n of [5, 6]) {
    const g = E.createGame(people(n), {}, mulberry32(7));
    assert.equal(g.geo.track, 78); assert.equal(g.geo.lap, 77); assert.equal(g.geo.finished, 82);
    assert.deepEqual(g.players.map((p) => p.seat), [0, 1, 2, 3, 4, 5].slice(0, n));
    assert.equal(g.players[n - 1].color, E.SEAT_COLORS[n - 1]);
    assert.equal(E.absPos(g, 1, 0), 21, 'the second seat enters on the second arm tip');
    assert.equal(E.absPos(g, 0, 76), 6, 'the seat walks 77 squares, ending just before its own start');
    assert.ok(g.geo.safe.has(8) && g.geo.safe.has(3) && !g.geo.safe.has(9) && !g.geo.safe.has(6) && g.geo.safe.size === 12, 'safe squares: each start and the star on the other column');
  }
  const six = E.createGame(people(6), {}, mulberry32(3));
  six.phase = 'moving'; six.turn = 0; six.dice = 6;
  six.tokens[0][0] = 0; six.tokens[0][1] = 2;
  // seat 0 lands on absolute square 14; seat 1 starts at 21, so its token at relative position 71 sits on absolute square 12
  six.tokens[1][0] = 71;
  const r = E.applyAction(six, six.players[0].id, { type: 'move', token: 0 });
  assert.ok(r.ok, 'move ok');
  assert.equal(six.tokens[0][0], 6, 'seat 0 moves six squares');
  assert.equal(six.tokens[1][0], -1, 'the opponent on that hexagon square is sent back to its yard');
  assert.ok(six.log.some((e) => e.kind === 'capture'), 'the capture is logged');
  assert.equal(E.newPosFor(six, 0, 76, 1), 77, 'the last ring square before home');
  assert.equal(E.newPosFor(six, 0, 77, 5), 82, 'exactly home from the last ring square');
  assert.equal(E.newPosFor(six, 0, 77, 6), null, 'overshoot is illegal');
});

test('playOut: full bot-only game finishes for 2 to 6 players', async () => {
  for (const n of [2, 3, 4, 5, 6]) {
    const players = people(n);
    const g = plugin.create(players, {}, mulberry32(100 + n));
    let steps = 0;
    while (!g.isOver() && steps++ < 200000) {
      const waiting = g.awaiting();
      if (waiting.length) {
        const who = waiting[0];
        assert.ok(g.act(who, g.botAction(who)).ok, `${n}p: ${who} stuck`);
      } else {
        const auto = g.autoAction();
        assert.ok(auto, `${n}p: stuck with nobody to act`);
        assert.ok(g.act(null, auto).ok);
      }
    }
    assert.ok(g.isOver(), `${n} players: game should finish`);
    const res = g.results();
    assert.equal(res.length, n);
    const winners = res.filter((r) => r.winner);
    assert.equal(winners.length, 1, 'exactly one winner');
    assert.equal(winners[0].score, n, 'winner scores n (first place)');
    const scores = res.map((r) => r.score).sort((a, b) => a - b);
    assert.deepEqual(scores, Array.from({ length: n }, (_, i) => i + 1), 'scores are 1..n by placement');
    assert.ok(res.some((r) => r.score === 1), 'last place scores 1');
  }
});

console.log('match record');
(async () => {
  await 
test('quick starts: two tokens each, or one already out; the full game is the default', async () => {
  const four = ['a', 'b', 'c', 'd'].map((id) => ({ id, name: id }));
  assert.deepEqual(E.createGame(four).tokens[0], [-1, -1, -1, -1]);
  assert.deepEqual(E.createGame(four, { start: 'out' }).tokens, four.map(() => [0, -1, -1, -1]));
  const g = E.createGame(four, { start: 'two' });
  assert.deepEqual(g.tokens[3], [-1, -1]);
  assert.equal(E.viewFor(g, 'a').count, 2);
  g.phase = 'moving'; g.turn = 0; g.dice = 3; g.tokens[0] = [E.FINISHED, E.FINISHED - 3];
  assert.equal(E.applyAction(g, 'a', { type: 'move', token: 2 }).ok, false, 'there is no third token');
  assert.equal(E.applyAction(g, 'a', { type: 'move', token: 1 }).ok, true);
  assert.deepEqual(g.finishedOrder, [0], 'two tokens home is all of them');
});
test('partners: they never capture each other, one helps the other when done, and they win together', async () => {
  const four = ['a', 'b', 'c', 'd'].map((id) => ({ id, name: id }));
  assert.equal(E.createGame(four.slice(0, 3), { teams: true }).teams, false, 'only with four players');
  const g = E.createGame(four, { teams: true });
  const move = (who, dice, token) => { g.phase = 'moving'; g.turn = who; g.dice = dice; g.sixes = 0; return E.applyAction(g, four[who].id, { type: 'move', token }); };
  // seat c starts 26 squares on: c on its square 1 stands where a comes with 27
  g.tokens[0][0] = 25; g.tokens[2][0] = 1;
  assert.ok(move(0, 2, 0).ok); assert.equal(g.tokens[2][0], 1, 'the partner stays');
  g.tokens[1][0] = 13; // b on the same square comes from another team: 13 + 13 = 26, one before
  assert.ok(move(1, 1, 0).ok); assert.equal(g.tokens[0][0], -1, 'an opponent sends a back'); assert.equal(g.tokens[2][0], -1, 'and c with it');
  g.tokens[0] = [56, 56, 56, 56]; g.tokens[2] = [56, 56, 56, 50];
  assert.equal(E.moverFor(g, 0), 2);
  g.phase = 'moving'; g.turn = 0; g.dice = 2;
  const v = E.viewFor(g, 'a'); assert.equal(v.mover, 2); assert.deepEqual(v.legalTokens, [3]);
  assert.ok(move(0, 2, 3).ok); assert.equal(g.tokens[2][3], 52); assert.equal(g.phase === 'gameOver', false);
  assert.ok(move(2, 4, 3).ok);
  assert.equal(g.phase, 'gameOver'); assert.deepEqual(E.viewFor(g, 'b').winners.sort(), [0, 2]);
});
test('partners and quick games: bots finish them legally, both partners win and share their place', async () => {
  const def = require('../games').get('ludo');
  for (const options of [{ teams: true }, { teams: true, start: 'two' }, { start: 'out' }, { start: 'two' }]) {
    let s = 5; const rng = () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };
    const g = def.create(['a', 'b', 'c', 'd'].map((id) => ({ id, name: id })), options, rng);
    for (let i = 0; i < 20000 && !g.isOver(); i++) { const id = g.awaiting()[0]; const r = g.act(id, g.botAction(id)); assert.ok(r.ok, r.error); }
    assert.ok(g.isOver());
    const r = g.results(), won = r.map((x, i) => (x.winner ? i : -1)).filter((i) => i >= 0);
    if (options.teams) { assert.equal(won.length, 2); assert.equal(won[1] - won[0], 2, 'opposite seats'); assert.deepEqual(r.map((x) => x.score).sort(), [3, 3, 4, 4]); } else assert.equal(won.length, 1);
  }
});

test('profile stats rank first place as the best Ludo finish', async () => {
  const rows = [
    { gameId: 'ludo', isWinner: false, score: 1, seats: 4, finishedAt: new Date() },
    { gameId: 'ludo', isWinner: true, score: 4, seats: 4, finishedAt: new Date() },
    { gameId: 'ludo', isWinner: false, score: 2, seats: 4, finishedAt: new Date() },
  ];
  const stats = computeProfile(rows, { metrics: (id) => id === 'ludo' ? plugin.stats : null });
  assert.equal(stats.perGame[0].best, -1, 'first place is the highest (least negative) rank');
  assert.equal(stats.perGame[0].bestText, '1', 'first place is shown as best finish');
});

test('roll and token move events identify the player, die result and token', async () => {
  const g = E.createGame(people(2), {}, alwaysSix);
  readyAll(g);
  must(g, 'p0', { type: 'roll' });
  assert.equal(g.event.type, 'rolled');
  assert.equal(g.event.by, 0);
  assert.equal(g.event.dice, 6);
  assert.equal(g.log.at(-1).kind, 'roll');
  assert.match(g.log.at(-1).card, /rolled a 6/);
  must(g, 'p0', { type: 'move', token: 0 });
  assert.equal(g.event.type, 'moved');
  assert.equal(g.event.by, 0);
  assert.equal(g.event.token, 0);
  assert.equal(g.event.dice, 6);
});

test('buildMatchRecord: ludo produces one record with all seats and scores', async () => {
    const players = people(4);
    const g = plugin.create(players, {}, mulberry32(21));
    while (!g.isOver()) {
      const waiting = g.awaiting();
      if (waiting.length) assert.ok(g.act(waiting[0], g.botAction(waiting[0])).ok);
      else { const auto = g.autoAction(); assert.ok(g.act(null, auto).ok); }
    }
    const members = players.map((p) => ({ id: p.id, name: p.name, bot: false }));
    const room = { code: 'ABC123', gameId: 'ludo', seats: 4, options: {}, matchKey: '11111111-1111-4111-8111-111111111111', startedAt: Date.now() - 60000, members, leftEarly: new Set() };
    const rec = buildMatchRecord(room, g);
    assert.equal(rec.participants.length, 4);
    assert.equal(rec.participants.filter((p) => p.isWinner).length, 1);
    const scores = rec.participants.map((p) => p.score);
    assert.ok(scores.every((s) => Number.isFinite(s)));
  });

test('capture first: a token cannot turn into its home column until its player has captured, unless no other move is left', async () => {
  const g = E.createGame(people(2), { killToHome: true }, mulberry32(1));
  readyAll(g);
  const lap = g.geo.lap, finished = g.geo.finished;
  g.tokens[0] = [lap - 2, 10, -1, -1]; g.tokens[1] = [30, -1, -1, -1];
  g.phase = 'moving'; g.turn = 0; g.dice = 4; g.sixes = 0;
  assert.deepEqual(E.legalMoves(g, 0).map((m) => m.token), [1], 'token 0 would enter the home column: blocked');
  assert.equal(E.applyAction(g, 'p0', { type: 'move', token: 0 }).ok, false, 'the move itself is refused');
  assert.equal(g.tokens[0][0], lap - 2, 'nothing moved');
  g.kills[0] = 1;
  assert.deepEqual(E.legalMoves(g, 0).map((m) => m.token), [0, 1], 'after a capture both are allowed');
  // the only move is into the home column: the rule waives itself, so the player is never stuck
  const h = E.createGame(people(2), { killToHome: true }, mulberry32(1));
  readyAll(h);
  h.tokens[0] = [lap - 2, -1, -1, -1]; h.tokens[1] = [30, -1, -1, -1];
  h.phase = 'moving'; h.turn = 0; h.dice = 4; h.sixes = 0;
  must(h, 'p0', { type: 'move', token: 0 });
  assert.equal(h.tokens[0][0], lap + 2, 'the only move is allowed');
});

test('capture first is off by default: any token can go home without a capture', async () => {
  const g = E.createGame(people(2), {}, mulberry32(1));
  readyAll(g);
  g.tokens[0] = [50, 10, -1, -1];
  g.phase = 'moving'; g.turn = 0; g.dice = 2; g.sixes = 0;
  assert.deepEqual(E.legalMoves(g, 0).map((m) => m.token), [0, 1]);
});

test('game ends: "first" ends the game when one player is home, and the others are placed by tokens home', async () => {
  const g = E.createGame(people(3), { end: 'first' }, mulberry32(1));
  readyAll(g);
  const f = g.geo.finished;
  g.tokens[0] = [f, f, f, f - 1]; g.tokens[1] = [f, 10, -1, -1]; g.tokens[2] = [20, -1, -1, -1];
  g.phase = 'moving'; g.turn = 0; g.dice = 1; g.sixes = 0;
  must(g, 'p0', { type: 'move', token: 3 });
  assert.equal(g.phase, 'gameOver');
  assert.equal(g.winner, 0);
  assert.deepEqual(g.finishedOrder, [0, 1, 2], 'second is the one with more tokens home');
});

test('game ends: "all" plays on for the others, but a single person still playing stops the bots once they are home', async () => {
  const people1 = [{ id: 'me', name: 'Me' }, { id: 'bot', name: 'Bot', bot: true }];
  const g = E.createGame(people1, {}, mulberry32(1));
  readyAll(g);
  const f = g.geo.finished;
  g.tokens[0] = [f, f, f, f - 1]; g.tokens[1] = [40, -1, -1, -1];
  g.phase = 'moving'; g.turn = 0; g.dice = 1; g.sixes = 0;
  must(g, 'me', { type: 'move', token: 3 });
  assert.equal(g.phase, 'gameOver', 'the only person is home: the bot does not play the rest');
  assert.equal(g.winner, 0);
  assert.deepEqual(g.finishedOrder, [0, 1]);
});

test('game ends: "all" plays on for second place, and ends when one player is left: nobody rolls on alone', async () => {
  const g = E.createGame(people(3), {}, mulberry32(1));
  readyAll(g);
  const f = g.geo.finished;
  g.tokens[0] = [f, f, f, f - 1]; g.tokens[1] = [f, f, f, f - 1]; g.tokens[2] = [40, -1, -1, -1];
  g.phase = 'moving'; g.turn = 0; g.dice = 1; g.sixes = 0;
  must(g, 'p0', { type: 'move', token: 3 });
  assert.notEqual(g.phase, 'gameOver', 'p1 and p2 play for second place');
  g.phase = 'moving'; g.turn = 1; g.dice = 1; g.sixes = 0;
  must(g, 'p1', { type: 'move', token: 3 });
  assert.equal(g.phase, 'gameOver', 'p2 is the only one left');
  assert.deepEqual(g.finishedOrder, [0, 1, 2]);
});

test('a person who leaves is no longer waited for: with everybody else home, the game ends; who came back is waited for again', async () => {
  const at = (bots) => {
    const g = E.createGame(people(3).map((p, i) => ({ ...p, bot: bots.includes(i) })), {}, mulberry32(1)), f = g.geo.finished;
    readyAll(g);
    g.tokens[0] = [f, f, f, f - 1]; g.tokens[1] = [40, -1, -1, -1]; g.tokens[2] = [f, 3, -1, -1];
    g.phase = 'moving'; g.turn = 0; g.dice = 1; g.sixes = 0;
    must(g, 'p0', { type: 'move', token: 3 });
    return g;
  };
  const g = at([2]);
  assert.notEqual(g.phase, 'gameOver');
  assert.equal(E.isDone(g, 'p0'), true); assert.equal(E.isDone(g, 'p1'), false);
  E.setSeatBot(g, 'p1', true);
  assert.equal(g.phase, 'gameOver', 'only bots were still playing');
  assert.deepEqual(g.finishedOrder, [0, 2, 1]);
  const h = at([1, 2].slice(0, 0));
  E.setSeatBot(h, 'p1', true); assert.notEqual(h.phase, 'gameOver', 'p2 is a person and still playing');
  E.setSeatBot(h, 'p1', false); E.setSeatBot(h, 'p2', true);
  assert.notEqual(h.phase, 'gameOver', 'p1 came back');
  const k = at([2]);
  E.setSeatBot(k, 'p0', true);
  assert.notEqual(k.phase, 'gameOver', 'the winner went home; p1 plays on');
});

test('capture first: the page is told which tokens wait and who still needs a capture', async () => {
  const g = E.createGame(people(2), { killToHome: true }, mulberry32(1));
  readyAll(g);
  g.tokens[0] = [g.geo.lap - 2, 10, -1, -1];
  g.phase = 'moving'; g.turn = 0; g.dice = 4; g.sixes = 0;
  const v = E.viewFor(g, 'p0');
  assert.deepEqual(v.held, [0]); assert.deepEqual(v.needsCapture, [true, true]);
  assert.deepEqual(E.viewFor(g, 'p1').held, [], 'only on your own move');
  g.kills[0] = 1;
  assert.deepEqual(E.viewFor(g, 'p0').held, []);
});
})().then(() => {
  console.log(`\n${passed} ludo tests passed`);
}, (e) => { console.error(e); process.exitCode = 1; });
