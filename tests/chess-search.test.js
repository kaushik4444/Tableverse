'use strict';
// The chess bot's own fast search (games/chess/search.js): it finds the same moves as the rules, sees simple tactics, stays within its time, and each skill beats the one below.
const assert = require('node:assert/strict');
const S = require('../games/chess/search');
const R = require('../games/chess/rules');
const E = require('../games/chess/engine');
const { withSkill } = require('../games/botSkill');

let passed = 0;
function test(name, fn) { try { fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n' + e.stack); process.exitCode = 1; } }
function seeded(a) { return () => { a = (a * 1103515245 + 12345) & 0x7fffffff; return a / 0x7fffffff; }; }
const uci = (m) => R.sqName(m.from) + R.sqName(m.to) + (m.promo || '');

test('the number of positions two and three moves ahead is the known one (castling, en passant, promotion, pins)', () => {
  for (const [fen, two, three] of [
    ['rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', 400, 8902],
    ['r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1', 2039, 97862],
    ['8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1', 191, 2812],
    ['r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1', 264, 9467],
    ['rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8', 1486, 62379],
  ]) { assert.equal(S.perft(R.fromFEN(fen), 2), two, fen); assert.equal(S.perft(R.fromFEN(fen), 3), three, fen); }
});

test('the ranked moves are exactly the legal moves of the rules, in positions from real games', () => {
  const rng = seeded(7); let pos = R.fromFEN(R.START_FEN);
  for (let k = 0; k < 120; k++) {
    const legal = R.legalMoves(pos);
    if (!legal.length) { pos = R.fromFEN(R.START_FEN); continue; }
    // the search lists under-promotions too, so both lists name the piece
    assert.deepEqual(S.rank(pos, { depth: 1, nodes: 1e6, ms: 1e4 }).moves.map(uci).sort(), legal.map(uci).sort());
    pos = R.apply(pos, legal[Math.floor(rng() * legal.length)]);
  }
});

test('it sees a mate in two, wins a hanging piece and goes back to a position only when it stands worse', () => {
  const free = { depth: 6, nodes: 1e6, ms: 1e4 };
  const mate = S.rank(R.fromFEN('6k1/5ppp/8/8/8/8/1R6/R3K3 w - - 0 1'), free).moves[0];
  assert.ok(mate.score > S.MATE - 100, 'a forced mate');
  assert.equal(uci(S.rank(R.fromFEN('4k3/8/8/3q4/8/2N5/8/4K3 w - - 0 1'), free).moves[0]), 'c3d5');
  const lost = S.rank(R.fromFEN('4k3/8/8/8/8/8/qr6/7K w - - 0 1'), free, { seen: () => 1 }).moves[0];
  assert.equal(lost.score, 0, 'a repeated position counts as a draw');
});

test('no thinking takes long: every move at the best level is far below a tenth of a second on average', () => {
  const g = E.createGame([{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }], { colour: 'host' }, seeded(3));
  g.rng = withSkill(seeded(3), 'sharp');
  let n = 0; const t0 = Date.now();
  while (g.phase === 'playing' && n < 40) { const id = g.players[E.turnSeat(g)].id; assert.ok(E.applyAction(g, id, E.botAction(g, id)).ok); n++; }
  assert.ok((Date.now() - t0) / n < 100, `${(Date.now() - t0) / n} ms`);
});

test('a better skill wins: Fair against Easy, and Sharp against Fair, with the colours swapped', () => {
  for (const [strong, weak, games] of [['fair', 'easy', 6], ['sharp', 'fair', 4]]) {
    let score = 0;
    for (let k = 0; k < games; k++) {
      const rng = seeded(k * 77 + 5), g = E.createGame([{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }], { colour: k % 2 ? 'host' : 'guest' }, rng);
      while (g.phase === 'playing') { const s = E.turnSeat(g); g.rng = withSkill(rng, s ? weak : strong); assert.ok(E.applyAction(g, 'ab'[s], E.botAction(g, 'ab'[s])).ok); }
      score += g.draw ? 0.5 : g.winner === 0 ? 1 : 0;
    }
    assert.ok(score >= games * 0.7, `${strong} scored ${score} of ${games} against ${weak}`);
  }
});

console.log(`\n${passed} chess search tests passed`);
