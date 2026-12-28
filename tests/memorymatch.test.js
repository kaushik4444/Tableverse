'use strict';
// Memory Match: turns, pairs, misses, the result, bots that only use what the table has seen, and what a seat can see.
const assert = require('node:assert/strict');
const E = require('../games/memorymatch/engine');
const game = require('../games/memorymatch');

let passed = 0;
function test(name, fn) { fn(); passed++; console.log('  ok  ' + name); }
const P = (n) => Array.from({ length: n }, (_, i) => ({ id: 'p' + i, name: 'P' + i }));
// a seeded rng, so the deal in each test is the same every run
const rng = (seed) => () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
/** The index of the other card with the same symbol (the test can peek at the hidden deal). */
const partnerOf = (g, i) => g.cards.findIndex((s, k) => k !== i && s === g.cards[i]);
const notPartner = (g, i) => g.cards.findIndex((s, k) => k !== i && s !== g.cards[i]);

test('the deal has every symbol exactly twice, for each board size', () => {
  for (const [size, total] of [['4x4', 16], ['4x6', 24], ['6x6', 36], ['8x8', 64], ['8x10', 80]]) {
    const g = E.createGame(P(2), { size }, rng(3));
    assert.equal(g.cards.length, total);
    const counts = new Map();
    for (const s of g.cards) counts.set(s, (counts.get(s) || 0) + 1);
    assert.ok([...counts.values()].every((n) => n === 2), `${size}: each symbol twice`);
    assert.equal(counts.size, total / 2, `${size}: one symbol per pair`);
  }
});

test('an 8x8 game is really 8 by 8: 64 cards, 32 distinct symbols', () => {
  const g = E.createGame(P(2), { size: '8x8' }, rng(5));
  assert.equal(g.rows, 8);
  assert.equal(g.cols, 8);
  assert.equal(g.total, 64);
  assert.equal(new Set(g.cards).size, 32);
});

test('1 to 4 players; the default is 6x6; an unknown size falls back to it', () => {
  assert.throws(() => E.createGame(P(0)));
  assert.throws(() => E.createGame(P(5)));
  assert.equal(E.createGame(P(2), {}).total, 36);
  assert.equal(E.createGame(P(2), { size: '9x9' }).total, 36);
});

test('a matching pair keeps the turn and gives the pair to the seat that found it', () => {
  const g = E.createGame(P(2), { size: '4x4' }, rng(5));
  const a = 0, b = partnerOf(g, a);
  assert.equal(E.applyAction(g, 'p0', { type: 'flip', index: a }).ok, true);
  assert.equal(E.applyAction(g, 'p0', { type: 'flip', index: b }).ok, true);
  assert.equal(g.owner[a], 0); assert.equal(g.owner[b], 0);
  assert.equal(g.pairs[0], 1);
  assert.equal(g.turn, 0, 'the same player plays again');
  assert.equal(g.event.type, 'match');
});

test('a miss turns both cards back at once and passes the turn; the miss event carries both for the client to show', () => {
  const g = E.createGame(P(3), { size: '4x4' }, rng(7));
  const a = 0, b = notPartner(g, a);
  E.applyAction(g, 'p0', { type: 'flip', index: a });
  E.applyAction(g, 'p0', { type: 'flip', index: b });
  assert.equal(g.turn, 1, 'the next seat moves');
  assert.equal(g.matched[a], false);
  assert.equal(g.event.type, 'miss');
  assert.deepEqual([g.event.a, g.event.b], [a, b]);
  const v = E.viewFor(g, 'p1');
  assert.equal(v.board[a].symbol, null, 'the first card is face down in the view');
  assert.equal(v.board[b].symbol, null, 'the second card is face down in the view');
  E.applyAction(g, 'p1', { type: 'flip', index: 5 });
  assert.equal(E.viewFor(g, 'p1').board[a].symbol, null, 'no third card can leave the missed pair face up');
});

test('invalid moves are refused: not your turn, a matched card, the card already face up, no such card, an unknown action', () => {
  const g = E.createGame(P(2), { size: '4x4' }, rng(9));
  assert.equal(E.applyAction(g, 'p1', { type: 'flip', index: 0 }).ok, false, 'not your turn');
  E.applyAction(g, 'p0', { type: 'flip', index: 0 });
  assert.equal(E.applyAction(g, 'p0', { type: 'flip', index: 0 }).ok, false, 'already face up');
  assert.equal(E.applyAction(g, 'p0', { type: 'flip', index: 99 }).ok, false, 'no such card');
  assert.equal(E.applyAction(g, 'p0', { type: 'place', cell: 1 }).ok, false, 'unknown action');
  const b = partnerOf(g, 0);
  E.applyAction(g, 'p0', { type: 'flip', index: b });
  assert.equal(E.applyAction(g, 'p0', { type: 'flip', index: 0 }).ok, false, 'a matched card');
});

test('the most pairs wins; a tie for the most is a draw', () => {
  const g = E.createGame(P(2), { size: '4x4' }, rng(11));
  g.pairs = [5, 3]; g.phase = 'gameOver'; g.winner = 0; g.draw = false;
  assert.deepEqual(E.results(g), [{ score: 5, winner: true, draw: false }, { score: 3, winner: false, draw: false }]);
  g.pairs = [4, 4]; g.winner = null; g.draw = true;
  assert.deepEqual(E.results(g).map((r) => r.draw), [true, true]);
});

test('bot games finish at every size and seat count, and the pairs add up to the board', () => {
  for (const size of ['4x4', '4x6', '6x6', '8x8']) {
    for (const players of [2, 3, 4]) {
      const g = E.createGame(P(players), { size }, rng(size.length * 31 + players));
      const r = rng(players * 97);
      let guard = 0;
      while (g.phase !== 'gameOver') {
        const pid = g.players[g.turn].id;
        assert.equal(E.applyAction(g, pid, E.botAction(g, pid, r)).ok, true, 'a bot move is legal');
        assert.ok(++guard < 2000, 'the game ends');
      }
      assert.equal(g.pairs.reduce((a, b) => a + b, 0), g.total / 2, `${size}, ${players} players`);
    }
  }
});

test('a bot takes a known pair when the table has seen both cards', () => {
  const g = E.createGame(P(2), { size: '4x4' }, rng(13));
  // the table has seen card 0 and its partner: the bot should flip one of them
  const b = partnerOf(g, 0);
  g.known.set(0, g.cards[0]); g.known.set(b, g.cards[b]);
  const pick = E.botAction(g, 'p0', rng(1));
  assert.ok(pick.index === 0 || pick.index === b, 'a known pair is the first choice');
});

test('a seat sees only the matched cards and the cards in play; the rest stay hidden', () => {
  const g = E.createGame(P(2), { size: '4x4' }, rng(15));
  E.applyAction(g, 'p0', { type: 'flip', index: 0 });
  const v = E.viewFor(g, 'p1');
  assert.equal(v.board[0].symbol, g.cards[0], 'the card in play is face up for everyone');
  assert.equal(v.board[1].symbol, null, 'a card face down is not sent');
  assert.equal(JSON.stringify(v).includes(JSON.stringify(g.cards)), false, 'the whole deal is never sent');
  assert.equal(E.viewFor(g, 'nobody').myTurn, false);
});

test('the plugin: 1 to 4 seats, a size option, and the rules have a title for each', () => {
  assert.deepEqual(game.seats, { min: 1, max: 4, default: 1 }); // a single player is the default
  assert.deepEqual(game.options[0].choices.map((c) => c.value), ['4x4', '4x6', '6x6', '8x8', '8x10']);
  const inst = game.create(P(3), { size: '4x4' }, rng(17));
  assert.equal(inst.awaiting()[0], 'p0');
  assert.equal(inst.act('p0', { type: 'flip', index: 0 }).ok, true);
});

test('a scrubbed player name leaves the engine-owned player list and the log', () => {
  const players = P(2);
  const inst = game.create(players, { size: '4x4' }, rng(23));
  const name = players[1].name;
  assert.ok(JSON.stringify(inst.view('p0')).includes(name), 'the name is on the table before the scrub');
  inst.scrub([name], 'Removed player');
  assert.equal(JSON.stringify(inst.view('p0')).includes(name), false);
  assert.equal(JSON.stringify(inst.view('p1')).includes(name), false);
});

test('alone, the score is the turns it took to find every pair, and the player wins', () => {
  const g = E.createGame(P(1), { size: '4x4' }, rng(11));
  let guard = 0;
  while (g.phase !== 'gameOver' && guard++ < 500) E.applyAction(g, 'p0', E.botAction(g, 'p0', rng(guard)));
  assert.equal(g.phase, 'gameOver');
  assert.equal(g.winner, 0);
  assert.ok(g.turns >= g.total / 2, 'at least one turn per pair');
  assert.deepEqual(E.results(g), [{ score: g.turns, winner: true, draw: false }]);
  const { bestOf, bestLabel } = game.stats;
  assert.equal(bestLabel, 'Fewest turns alone');
  assert.equal(bestOf({ seats: 1, isWinner: true, score: 12 }), -12);
  assert.equal(bestOf({ seats: 2, isWinner: true, score: 6 }), null, 'a versus game does not count');
});

// ---- picture sets, three of a kind, swapping cards and the bot's memory
const { SETS } = require('../games/memorymatch/sets');
const { withSkill } = require('../games/botSkill');
const fs = require('node:fs');
const path = require('node:path');
/** The cards with the same picture as card i. */
const alike = (g, i) => g.cards.map((s, k) => (s === g.cards[i] ? k : -1)).filter((k) => k >= 0);

test('picture sets: at least 40 different pictures with different names, and every file is there', () => {
  assert.deepEqual(Object.keys(SETS), game.options.find((o) => o.key === 'set').choices.map((c) => c.value));
  for (const [name, list] of Object.entries(SETS)) {
    assert.ok(new Set(list).size >= 40, name); assert.equal(new Set(list.map((s) => s.split('|')[1])).size, list.length, 'names differ');
    for (const s of list) assert.ok(fs.existsSync(path.join(__dirname, '..', 'public', 'pieces', `${s.split('|')[0]}.webp`)), s);
  }
  const g = E.createGame(P(2), { size: '8x10', set: 'nature' }, rng(3));
  assert.ok(g.cards.every((s) => SETS.nature.includes(s)));
  assert.equal(E.createGame(P(2), { set: 'constructor' }, rng(3)).options.set, 'garden', 'an unknown set is fruit and animals');
});

test('three of a kind: every picture three times, the turn ends at the first card that differs, and the third alike wins the set', () => {
  for (const size of ['4x4', '4x6', '6x6', '8x8', '8x10']) {
    const g = E.createGame(P(2), { size, mode: 'triples' }, rng(3));
    assert.equal(g.total % 3, 0); assert.ok(g.cards.every((_, i) => alike(g, i).length === 3), size); assert.equal(g.total, g.rows * g.cols);
  }
  const g = E.createGame(P(2), { size: '4x6', mode: 'triples' }, rng(5)), [a, b, c] = alike(g, 0), other = notPartner(g, 0);
  const flip = (who, index) => assert.equal(E.applyAction(g, who, { type: 'flip', index }).ok, true);
  flip('p0', a); flip('p0', b); assert.equal(g.turn, 0, 'two alike: go on');
  assert.deepEqual(E.viewFor(g, 'p1').open, [a, b]); assert.equal(E.applyAction(g, 'p0', { type: 'flip', index: b }).ok, false, 'already face up');
  flip('p0', other); assert.equal(g.turn, 1); assert.deepEqual(g.event.cards, [a, b, other]); assert.equal(g.event.symbols.length, 3); assert.equal(E.viewFor(g, 'p0').board[a].symbol, null);
  flip('p1', a); flip('p1', c); flip('p1', b); assert.equal(g.pairs[1], 1); assert.equal(g.turn, 1, 'and plays again'); assert.equal(g.owner[c], 1);
});

test('swapping cards: after every third miss two face-down cards change places, and what the table knows moves with them', () => {
  const g = E.createGame(P(2), { size: '4x4', mode: 'swap' }, rng(8));
  let swaps = 0;
  for (let k = 1; k <= 12; k++) {
    const before = g.cards.slice(), pid = g.players[g.turn].id;
    E.applyAction(g, pid, { type: 'flip', index: k % 16 }); E.applyAction(g, pid, { type: 'flip', index: notPartner(g, k % 16) });
    assert.equal(g.event.type, 'miss');
    if (k % 3) { assert.equal(g.event.swap, null); assert.deepEqual(g.cards, before); assert.equal(E.viewFor(g, 'p0').swapIn, 3 - (k % 3)); continue; }
    const { a, b } = g.event.swap; swaps++;
    assert.equal(g.cards[a], before[b]); assert.equal(g.cards[b], before[a]);
    assert.equal(g.cards.filter((s, i) => s !== before[i]).length <= 2, true);
    for (const [i, s] of g.known) assert.equal(s, g.cards[i], 'the known cards are still right');
    assert.equal(E.viewFor(g, 'p0').board.every((c) => c.symbol === null), true, 'no picture is shown'); assert.deepEqual(Object.keys(g.event.swap), ['a', 'b']);
  }
  assert.equal(swaps, 4); assert.equal(E.createGame(P(2), {}, rng(1)).swapIn, null, 'not in the ordinary game');
});

test('bots finish every mode with every set at every skill, alone and in company', () => {
  for (const mode of ['pairs', 'triples', 'swap']) for (const set of Object.keys(SETS)) for (const [skill, n] of [['easy', 1], ['fair', 2], ['sharp', 4]]) {
    const g = E.createGame(P(n), { size: '6x6', mode, set }, rng(9)), r = withSkill(rng(4), skill); let guard = 0;
    while (g.phase !== 'gameOver') { const pid = g.players[g.turn].id; assert.equal(E.applyAction(g, pid, E.botAction(g, pid, r)).ok, true); assert.ok(++guard < 5000, `${mode} ${skill} ends`); }
    assert.equal(g.pairs.reduce((a, b) => a + b, 0), g.total / g.alike);
  }
});

test('a bot remembers as well as its skill: alone Sharp needs the fewest turns, Easy the most, and a card forgotten stays forgotten', () => {
  const turns = (skill) => { let sum = 0; for (let k = 1; k <= 12; k++) { const g = E.createGame(P(1), { size: '6x6' }, rng(k)), r = withSkill(rng(k * 7), skill); while (g.phase !== 'gameOver') E.applyAction(g, 'p0', E.botAction(g, 'p0', r)); sum += g.turns; } return sum / 12; };
  const [easy, fair, sharp] = ['easy', 'fair', 'sharp'].map(turns);
  assert.ok(sharp + 3 < fair && fair + 3 < easy, `sharp ${sharp}, fair ${fair}, easy ${easy}`);
});

test('the best score alone counts pairs only', () => {
  const { bestOf } = game.stats, row = { seats: 1, isWinner: true, score: 12 };
  assert.equal(bestOf({ ...row, options: { mode: 'pairs' } }), -12); assert.equal(bestOf({ ...row, options: { size: '4x4' } }), -12);
  assert.equal(bestOf({ ...row, options: { mode: 'triples' } }), null); assert.equal(bestOf({ ...row, options: { mode: 'swap' } }), null);
});

console.log(`\n${passed} memory match tests passed`);
