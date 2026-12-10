'use strict';
// Penalty Rows special bombs (table option): the parity bomb (cards of one side only) and the hopping bomb (it jumps, and
// a row it lands on with too many cards is taken as a chain). Hand-built positions, pure, no sockets.
const assert = require('node:assert/strict');
const e = require('../games/penaltyrows/engine');

let passed = 0; let failed = 0;
function test(name, fn) { try { fn(); passed++; console.log('  ok  ' + name); } catch (err) { failed++; console.error('FAIL  ' + name + '\n' + err.stack); } }

const rngFor = (seed) => { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
const people = (n) => Array.from({ length: n }, (_, i) => ({ id: 'p' + i, name: 'P' + i }));
const c = (n) => ({ n, p: e.penaltyOf(n) });
const cards = (...ns) => ns.map(c);
const pen = (...ns) => ns.reduce((s, n) => s + e.penaltyOf(n), 0);

/** A two-player position by hand: rows, hands (one card each), and the bombs as given. */
function setup(rows, hands, options, bombs = {}) {
  const g = e.createGame(people(2), options, rngFor(5));
  g.rows = rows.map((r) => cards(...r));
  g.hands = hands.map((h) => cards(...h));
  g.picks = [null, null];
  g.action = bombs.action || null;
  g.cow = bombs.cow || null;
  return g;
}
const pick = (g, i, n) => e.applyAction(g, 'p' + i, { type: 'pick', card: n });

test('options: the bomb is a table option, default none, unknown values fall back to none', () => {
  assert.equal(e.createGame(people(2), {}, rngFor(1)).options.special, 'none');
  assert.equal(e.createGame(people(2), { special: 'nope' }, rngFor(1)).options.special, 'none');
  assert.equal(e.createGame(people(2), { special: 'parity' }, rngFor(1)).options.special, 'parity');
  assert.deepEqual(e.SPECIALS, ['parity', 'hopping']);
});

test('setup: the parity bomb starts next to the lowest starting row, showing that card\'s side', () => {
  for (let seed = 1; seed <= 20; seed++) {
    const g = e.createGame(people(3), { special: 'parity' }, rngFor(seed));
    const low = g.rows.reduce((best, r, k) => (r[r.length - 1].n < g.rows[best][g.rows[best].length - 1].n ? k : best), 0);
    assert.equal(g.action.row, low, 'next to the lowest starting row');
    assert.equal(g.action.even, g.rows[low][0].n % 2 === 0, 'the side shows that card\'s parity');
    assert.equal(g.cow, null);
  }
});

test('setup: the hopping bomb starts on the lowest starting row', () => {
  const g = e.createGame(people(2), { special: 'hopping' }, rngFor(3));
  const low = g.rows.reduce((best, r, k) => (r[0].n < g.rows[best][0].n ? k : best), 0);
  assert.deepEqual(g.cow, { row: low });
  assert.equal(g.action, null);
});

test('parity: a card of the wrong side cannot enter the marked row; it goes to another row that fits', () => {
  // row 0 (last 10) is marked "even": the odd 25 cannot enter it, and it fits row 1 (last 20)
  const g = setup([[10], [20], [30], [40]], [[25, 60], [61, 62]], { special: 'parity' }, { action: { row: 0, even: true } });
  pick(g, 0, 25); pick(g, 1, 61);
  assert.equal(g.phase, 'choose', 'no decision needed: the card fits row 1');
  assert.deepEqual(g.rows[1].map((x) => x.n), [20, 25], 'the odd card went to the unmarked row');
  assert.deepEqual(g.rows[0].map((x) => x.n), [10], 'the marked row was not touched');
});

test('parity: a card of the matching side enters the marked row', () => {
  const g = setup([[10], [20], [30], [40]], [[12, 60], [61, 62]], { special: 'parity' }, { action: { row: 0, even: true } });
  pick(g, 0, 12); pick(g, 1, 61);
  assert.deepEqual(g.rows[0].map((x) => x.n), [10, 12]);
});

test('parity: a card that only the marked row would take, of the wrong side, fits no row and its player takes one', () => {
  const g = setup([[10], [20], [30], [40]], [[11, 60], [61, 62]], { special: 'parity' }, { action: { row: 0, even: true } });
  pick(g, 0, 11); pick(g, 1, 61);
  assert.equal(g.phase, 'takeRow', 'the odd 11 fits nowhere: 10 is marked even');
  assert.equal(g.pending.by, 0);
  assert.equal(e.applyAction(g, 'p0', { type: 'takeRow', row: 2 }).ok, true);
  assert.deepEqual(g.piles[0].map((x) => x.n), [30], 'the chosen row is taken');
  assert.deepEqual(g.rows[2].map((x) => x.n), [11], 'and the card starts it again');
});

test('parity: when a row is taken the marker moves next to the row whose last card is lowest', () => {
  const g = setup([[10], [20], [30], [40]], [[11, 60], [61, 62]], { special: 'parity' }, { action: { row: 0, even: true } });
  pick(g, 0, 11); pick(g, 1, 61);
  e.applyAction(g, 'p0', { type: 'takeRow', row: 2 });
  // rows now end 10, 20, 11, 40: the lowest last card is 10, so the marker is next to row 0 again, showing even
  assert.deepEqual(g.action, { row: 0, even: true });
  assert.equal(g.lastTurn[g.lastTurn.length - 1].marks.action.row, 0, 'the replay sees the moved marker');
});

test('hopping: a card played onto the marked row makes the marker jump to the lowest other row', () => {
  const g = setup([[10], [20], [30], [40]], [[15, 60], [61, 62]], { special: 'hopping' }, { cow: { row: 0 } });
  pick(g, 0, 15); pick(g, 1, 61);
  assert.deepEqual(g.rows[0].map((x) => x.n), [10, 15]);
  assert.deepEqual(g.cow, { row: 1 }, 'the lowest other row ends at 20');
});

test('hopping: a sweep of the marked row takes it, then the marker jumps, and a row that then holds too many cards is taken too', () => {
  // row 0 holds four cards and the marker (a full row of five slots); row 1 holds five cards and no marker
  const g = setup([[1, 2, 3, 4], [10, 11, 12, 13, 14], [20], [30]], [[5, 60], [99, 61]], { special: 'hopping' }, { cow: { row: 0 } });
  pick(g, 0, 5); pick(g, 1, 99);
  assert.deepEqual(g.piles[0].map((x) => x.n), [1, 2, 3, 4, 10, 11, 12, 13], 'the first row, then the chained row, minus their top cards');
  assert.equal(g.piles[0].reduce((s, x) => s + x.p, 0), pen(1, 2, 3, 4, 10, 11, 12, 13));
  assert.deepEqual(g.rows[1].map((x) => x.n), [14], 'the top card of the chained row starts it again');
  assert.deepEqual(g.rows[0].map((x) => x.n), [5], 'the played card starts the first row');
  assert.deepEqual(g.cow, { row: 0 }, 'the marker ends on the row with the lowest last card of the others, after the chain');
});

test('scrubbing a player named like a bomb keeps the bomb setting for the next round', () => {
  const mod = require('../games/penaltyrows/index');
  const players = [{ id: 'p0', name: 'Ann' }, { id: 'p1', name: 'hopping' }];
  const inst = mod.create(players, { special: 'hopping' }, rngFor(5));
  inst.scrub(['hopping'], 'Deleted player');
  const v = inst.view('p0');
  assert.equal(v.special, 'hopping', 'the option survives the scrub');
  assert.ok(v.cow, 'the hopping marker is still on the table');
});

test('scrubbing a player named like an event kind keeps the logged kinds', () => {
  const mod = require('../games/penaltyrows/index');
  let captured = null;
  const orig = e.createGame;
  e.createGame = (...args) => { captured = orig(...args); return captured; };
  let inst;
  try {
    const players = [{ id: 'p0', name: 'Ann' }, { id: 'p1', name: 'chain' }];
    inst = mod.create(players, { special: 'hopping' }, rngFor(5));
  } finally { e.createGame = orig; }
  const g = captured;
  g.lastTurn = [{ by: 0, n: 5, p: 1, row: 0, kind: 'take', took: 2, marks: null }, { by: 1, n: 9, p: 1, row: 1, kind: 'chain', took: 3, marks: null }];
  g.log = [{ n: 1, by: 1, card: 'chain played', kind: 'take' }];
  inst.scrub(['chain', 'take'], 'Deleted player');
  assert.deepEqual(g.lastTurn.map((x) => x.kind), ['take', 'chain'], 'event kinds are kept');
  assert.deepEqual(g.log.map((x) => x.kind), ['take'], 'log kinds are kept');
});

test('bot cost: a card that forces a hopping chain costs its penalty, so a bot does not prefer it', () => {
  // row 0 holds one card and carries the marker; row 1 is full (five numbers) and is the marker's next row
  const g = setup([[1], [10, 11, 12, 13, 14], [30], [40]], [[2, 60], [99, 61]], { special: 'hopping' }, { cow: { row: 0 } });
  const chainCard = e.costOf(g, 2);
  const quietCard = e.costOf(g, 60);
  assert.ok(chainCard >= pen(10, 11, 12, 13), `card 2 forces row 2 to be taken (cost ${chainCard})`);
  assert.ok(quietCard < chainCard, 'the quiet card is cheaper than the chain-forcing one');
});

test('bot cost: successive hopping jumps are all counted, so a bot does not walk into a second forced take', () => {
  // the marker jumps from row 0 to the full row 1, takes it, then jumps to the full row 2 and takes that too
  const g = setup([[50], [10, 11, 12, 13, 14], [20, 21, 22, 23, 24], [40]], [[51, 15], [99, 61]], { special: 'hopping' }, { cow: { row: 0 } });
  const chainCard = e.costOf(g, 51);
  const quietCard = e.costOf(g, 15);
  assert.ok(chainCard >= pen(10, 11, 12, 13) + pen(20, 21, 22, 23), `both forced takes are counted (cost ${chainCard})`);
  assert.ok(quietCard < chainCard, 'the card that forces two takes costs more than the quiet one');
});

test('hopping: a chained take is logged as kind "chain", so the replay and feed do not treat its retained card as played', () => {
  const g = setup([[1, 2, 3, 4], [10, 11, 12, 13, 14], [20], [30]], [[5, 60], [99, 61]], { special: 'hopping' }, { cow: { row: 0 } });
  pick(g, 0, 5); pick(g, 1, 99);
  const chain = g.lastTurn.filter((x) => x.kind === 'chain');
  assert.equal(chain.length, 1, 'one chained take is logged');
  assert.equal(chain[0].n, 14, 'it names the top card that stays on the row');
  assert.equal(chain[0].row, 1);
  assert.ok(!g.lastTurn.some((x) => x.kind === 'take' && x.n === 14), 'the retained card is not logged as a played take');
});

test('hopping: the replay snapshot marks where the marker is after each event', () => {
  const g = setup([[10], [20], [30], [40]], [[15, 60], [61, 62]], { special: 'hopping' }, { cow: { row: 0 } });
  pick(g, 0, 15); pick(g, 1, 61);
  const last = g.lastTurn[g.lastTurn.length - 1];
  assert.deepEqual(last.marks.cow, { row: 1 });
  assert.deepEqual(g.beforeMarks.cow, { row: 0 }, 'the start of the turn is kept for the replay');
});

test('the bomb does not change a game with no special card', () => {
  const g = setup([[10], [20], [30], [40]], [[15, 60], [61, 62]], {});
  pick(g, 0, 15); pick(g, 1, 61);
  assert.equal(g.action, null);
  assert.equal(g.cow, null);
});

console.log(`\npenalty rows bombs: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
