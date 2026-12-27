'use strict';
// Resource Isles engine (draft): board geometry, the setup order, rejected moves, and bot-only games that finish.
const assert = require('node:assert/strict');
const E = require('../games/resourceisles/engine');

let passed = 0; let failed = 0;
function test(name, fn) { try { fn(); passed++; console.log('  ok  ' + name); } catch (e) { failed++; console.error('FAIL  ' + name + '\n' + e.stack); } }
const rng = (seed) => { let s = seed * 7919; return () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; };
const newGame = (seed = 1, length = 'classic') => E.createGame([0, 1, 2, 3].map((i) => ({ id: 'p' + i, name: 'P' + i })), { length }, rng(seed));

test('the island has 19 hexes, 54 corners, 72 edges and 9 harbours', () => {
  const g = newGame();
  assert.equal(g.board.hexes.length, 19);
  assert.equal(g.board.verts.length, 54);
  assert.equal(g.board.edges.length, 72);
  assert.equal(g.board.harbors.length, 9);
});

test('tiles: 18 land tiles with numbers and one desert that starts with the robber', () => {
  const g = newGame(3);
  assert.equal(g.board.hexes.filter((h) => h.res === E.DESERT).length, 1);
  assert.equal(g.board.hexes.filter((h) => h.num !== null).length, 18);
  assert.equal(g.board.hexes[g.robber].res, E.DESERT);
});

test('a 6 and an 8 never sit on touching hexes (for a typical seed)', () => {
  const g = newGame(5);
  const hot = (h) => h.num === 6 || h.num === 8;
  const nbrs = E.buildTopology().hexNbrs;
  g.board.hexes.forEach((h, i) => { if (hot(h)) assert.ok(!nbrs[i].some((j) => hot(g.board.hexes[j])), 'touching 6/8 on hex ' + i); });
});

test('setup: a settlement too close to another is refused, and the road must touch the new settlement', () => {
  const g = newGame();
  const v = 0;
  assert.equal(E.applyAction(g, 'p0', { type: 'setupSettlement', vertex: v }, rng(1)).ok, true);
  const away = g.board.edges.findIndex((e) => e.a !== v && e.b !== v);
  assert.equal(E.applyAction(g, 'p0', { type: 'setupRoad', edge: away }, rng(1)).ok, false, 'a road must touch the settlement');
  const e = g.board.verts[v].edges[0];
  assert.equal(E.applyAction(g, 'p0', { type: 'setupRoad', edge: e }, rng(1)).ok, true);
  assert.equal(g.turn, 1, 'the next seat places in snake order');
  // now P1 holds the setup turn, so the distance rule is what refuses a corner next to P0's settlement
  assert.equal(E.applyAction(g, 'p1', { type: 'setupSettlement', vertex: g.board.verts[v].nbrs[0] }, rng(1)).ok, false, 'too close to another settlement');
  const far = g.board.verts.findIndex((_, i) => E.canSettle(g, i));
  assert.equal(E.applyAction(g, 'p1', { type: 'setupSettlement', vertex: far }, rng(1)).ok, true, 'a legal corner is accepted');
});

test('a roll moves to the main phase and a second settlement gives starting cards', () => {
  const g = newGame(2);
  const order = [0, 1, 2, 3, 3, 2, 1, 0];
  let vtx = 0;
  for (const seat of order) {
    const id = 'p' + seat;
    while (g.vertOwner[vtx] || !E.canSettle(g, vtx)) vtx++;
    assert.equal(E.applyAction(g, id, { type: 'setupSettlement', vertex: vtx }, rng(9)).ok, true, 'settle for seat ' + seat);
    const e = g.board.verts[vtx].edges.find((x) => g.edgeOwner[x] === null);
    assert.equal(E.applyAction(g, id, { type: 'setupRoad', edge: e }, rng(9)).ok, true, 'road for seat ' + seat);
    vtx++;
  }
  assert.equal(g.phase, 'roll');
  assert.equal(g.turn, 0);
  assert.ok(E.RESOURCES.some((r) => g.hand[3][r] > 0), 'the last seat got starting cards from its second settlement');
  // a constant rng gives dice of 4 and 4: a normal roll that must enter the main phase
  assert.equal(E.applyAction(g, 'p0', { type: 'roll' }, () => 0.5).ok, true);
  assert.deepEqual(g.dice, [4, 4]);
  assert.equal(g.phase, 'main');
});

test('a bot-only game finishes with no rejected moves (short and classic)', () => {
  for (let seed = 1; seed <= 20; seed++) {
    const g = newGame(seed, seed % 2 ? 'short' : 'classic');
    let guard = 0;
    while (g.phase !== 'gameOver' && guard++ < 8000) {
      for (const id of E.awaiting(g)) {
        const r = E.applyAction(g, id, E.botAction(g, id, rng(seed + guard)), rng(seed + guard));
        assert.equal(r.ok, true, `seed ${seed}: ${r.error}`);
      }
    }
    assert.equal(g.phase, 'gameOver', `seed ${seed} did not finish within the iteration limit`);
    {
      const res = E.results(g);
      assert.equal(res.length, 4);
      if (g.winner !== null) {
        assert.equal(res[g.winner].place, 1, 'the declared winner is place 1');
        // a win is either the target, or a unique points lead when the game ends with no move left
        const vp = g.players.map((_, i) => E.vpOf(g, i));
        if (vp[g.winner] >= g.target) assert.ok(vp[g.winner] >= g.target);
        else assert.ok(vp.every((n, i) => i === g.winner || n < vp[g.winner]), 'a points leader wins when no move is left');
      }
      assert.ok(res.every((r) => Number.isInteger(r.place) && r.place >= 1 && r.place <= 4), 'every seat has a place');
    }
  }
});

// plays the eight setup placements and returns the game in the roll phase
function setupDone(seed) {
  const g = newGame(seed);
  let vtx = 0;
  for (const seat of [0, 1, 2, 3, 3, 2, 1, 0]) {
    while (g.vertOwner[vtx] || !E.canSettle(g, vtx)) vtx++;
    E.applyAction(g, 'p' + seat, { type: 'setupSettlement', vertex: vtx }, rng(9));
    E.applyAction(g, 'p' + seat, { type: 'setupRoad', edge: g.board.verts[vtx].edges.find((x) => g.edgeOwner[x] === null) }, rng(9));
    vtx++;
  }
  return g;
}

test('the view\'s batch changes with every turn and setup step (the server restarts the time limit on it)', () => {
  const g = newGame(4);
  const seen = new Set([E.viewFor(g, 'p0').batch]);
  let vtx = 0;
  for (const seat of [0, 1, 2, 3, 3, 2, 1, 0]) {
    while (g.vertOwner[vtx] || !E.canSettle(g, vtx)) vtx++;
    E.applyAction(g, 'p' + seat, { type: 'setupSettlement', vertex: vtx }, rng(9));
    E.applyAction(g, 'p' + seat, { type: 'setupRoad', edge: g.board.verts[vtx].edges.find((x) => g.edgeOwner[x] === null) }, rng(9));
    seen.add(E.viewFor(g, 'p0').batch);
    vtx++;
  }
  assert.equal(seen.size, 9, 'a new value after each of the eight placements');
  g.phase = 'main';
  const before = E.viewFor(g, 'p0').batch;
  E.applyAction(g, 'p0', { type: 'endTurn' }, rng(1));
  assert.notEqual(E.viewFor(g, 'p0').batch, before);
});

test('the Log sheet gets readable lines with player names', () => {
  const E = require('../games/resourceisles/engine');
  const g = E.createGame([{ id: 'a', name: 'Aarav' }, { id: 'b', name: 'Bo' }, { id: 'c', name: 'Cy' }, { id: 'd', name: 'Di' }], {}, Math.random);
  // a setup settlement writes a log entry, so the lines are checked against a real one
  const vtx = g.board.verts.map((_, x) => x).find((x) => E.canSettle(g, x));
  assert.equal(E.applyAction(g, 'a', { type: 'setupSettlement', vertex: vtx }, rng(1)).ok, true);
  const v = E.viewFor(g, 'a');
  assert.ok(Array.isArray(v.playLog), 'view has playLog');
  assert.ok(v.log.length >= 1, 'the settlement is logged');
  assert.equal(v.playLog.length, v.log.length, 'one line per log entry');
  for (const line of v.playLog) assert.match(line, /^(Aarav|Bo|Cy|Di|A player) \S/, 'line starts with a name: ' + line);
  assert.equal(v.playLog[v.playLog.length - 1], 'Aarav built a settlement');
});

test('a player who reaches the target on someone else\'s turn wins when their own turn comes round', () => {
  const g = setupDone(6);
  g.phase = 'main';
  g.turn = 0;
  g.target = E.vpOf(g, 1); // seat 1 is already there, as if a rival's build had handed it the longest road
  assert.equal(E.applyAction(g, 'p0', { type: 'endTurn' }, rng(1)).ok, true);
  assert.equal(g.phase, 'gameOver');
  assert.equal(E.viewFor(g, 'p0').winner, 1);
});

// ---- options, development cards, largest army, player trades ----

const withOpts = (opts, seed = 2) => E.createGame([0, 1, 2, 3].map((i) => ({ id: 'p' + i, name: 'P' + i })), opts, rng(seed));
const zero = () => ({ timber: 0, clay: 0, wool: 0, grain: 0, stone: 0 });

test('the default target is set by the board: 10 on the island, 12 on the archipelago for five or six; a chosen number wins', () => {
  const def = require('../games/resourceisles').options.find((o) => o.key === 'points');
  assert.equal(def.default, 'board');
  const seats = (n) => Array.from({ length: n }, (_, i) => ({ id: 'p' + i, name: 'P' + i }));
  assert.equal(E.createGame(seats(4), { points: def.default }, rng(1)).target, 10);
  assert.equal(E.createGame(seats(6), { points: def.default }, rng(1)).target, 12);
  assert.equal(E.createGame(seats(6), { points: '10' }, rng(1)).target, 10);
  assert.equal(E.createGame(seats(3), { points: def.default, length: 'short' }, rng(1)).target, 8);
});
const cards = (over) => ({ ...zero(), ...over });
const devs = (over) => ({ knight: 0, victory: 0, road: 0, plenty: 0, monopoly: 0, ...over });
/** A finished setup, in the main phase, seat 0 to move, with empty hands and no development cards. */
function mainGame(seed = 4) {
  const g = setupDone(seed);
  g.phase = 'main';
  g.turn = 0;
  g.hand = [zero(), zero(), zero(), zero()];
  g.bank = Object.fromEntries(E.RESOURCES.map((r) => [r, E.BANK_START]));
  return g;
}
/** A rng that returns the values given, then 0.5 (dice and steals use it). */
const seqRng = (...vals) => () => (vals.length ? vals.shift() : 0.5);

test('win target and card limit come from the options, with the standard values as defaults', () => {
  assert.equal(withOpts({ points: '14', handLimit: '9' }).target, 14);
  assert.equal(withOpts({ points: '12', handLimit: '5' }).handLimit, 5);
  assert.equal(withOpts({}).target, 10);
  assert.equal(withOpts({}).handLimit, 7);
  assert.equal(withOpts({ length: 'short' }).target, 8); // rooms made before the Points option still work
  assert.equal(withOpts({ points: '13', handLimit: '3' }).target, 10);
  assert.equal(withOpts({ points: '13', handLimit: '3' }).handLimit, 7);
});

test('the card limit decides who discards on a 7: holding more than the limit discards half', () => {
  const g = mainGame();
  g.phase = 'roll';
  g.handLimit = 5;
  g.hand[0] = cards({ wool: 3, grain: 3 }); // six cards, over a limit of five
  g.hand[1] = cards({ wool: 2, grain: 2, stone: 1 }); // five cards, not over the limit
  assert.equal(E.applyAction(g, 'p0', { type: 'roll' }, seqRng(0.4, 0.5)).ok, true); // 3 + 4 = 7
  assert.deepEqual(g.owed, [3, 0, 0, 0]);
  assert.equal(g.phase, 'discard');
});

test('the deck has 25 development cards in the standard mix', () => {
  const count = (k) => E.DEV_DECK.filter((x) => x === k).length;
  assert.equal(E.DEV_DECK.length, 25);
  assert.equal(count('knight'), 14);
  assert.equal(count('victory'), 5);
  assert.equal(count('road'), 2);
  assert.equal(count('plenty'), 2);
  assert.equal(count('monopoly'), 2);
});

test('a development card costs sheep, wheat and stone; a card bought this turn cannot be played until the next', () => {
  const g = mainGame();
  g.hand[0] = cards({ wool: 1, grain: 1, stone: 1 });
  g.deck = ['road', 'knight']; // cards are drawn from the end
  assert.equal(E.applyAction(g, 'p0', { type: 'buyDev' }, rng(1)).ok, true);
  assert.deepEqual(g.hand[0], zero());
  assert.equal(g.devNew[0].knight, 1);
  assert.equal(E.applyAction(g, 'p0', { type: 'playDev', card: 'knight' }, rng(1)).ok, false);
  assert.equal(E.applyAction(g, 'p0', { type: 'endTurn' }, rng(1)).ok, true);
  assert.equal(g.devHand[0].knight, 1);
  assert.equal(g.devNew[0].knight, 0);
});

test('only one development card (not a victory card) can be played per turn', () => {
  const g = mainGame();
  g.devHand[0] = devs({ plenty: 2 });
  assert.equal(E.applyAction(g, 'p0', { type: 'playDev', card: 'plenty', take: ['wool', 'wool'] }, rng(1)).ok, true);
  assert.equal(E.applyAction(g, 'p0', { type: 'playDev', card: 'plenty', take: ['wool', 'wool'] }, rng(1)).ok, false);
});

test('a knight moves the robber, and three knights hold the largest army (two points); a tie keeps the holder', () => {
  const g = mainGame();
  g.devHand[0] = devs({ knight: 1 });
  g.knights = [2, 0, 0, 0];
  const before = E.vpOf(g, 0);
  assert.equal(E.applyAction(g, 'p0', { type: 'playDev', card: 'knight' }, rng(1)).ok, true);
  assert.equal(g.phase, 'robber');
  assert.equal(g.army, 0);
  assert.equal(E.vpOf(g, 0), before + 2);
  const legal = E.viewFor(g, 'p0').legal.robber;
  const move = legal[0];
  assert.equal(E.applyAction(g, 'p0', { type: 'robber', hex: move.hex, victim: move.victims[0] }, rng(1)).ok, true);
  assert.equal(g.phase, 'main');
  // a tie at three knights keeps the army with its holder
  const h = mainGame();
  h.knights = [2, 3, 0, 0];
  h.army = 1;
  h.devHand[0] = devs({ knight: 1 });
  E.applyAction(h, 'p0', { type: 'playDev', card: 'knight' }, rng(1));
  assert.equal(h.knights[0], 3);
  assert.equal(h.army, 1);
});

test('road building places two free roads, with no cards paid', () => {
  const g = mainGame();
  g.devHand[0] = devs({ road: 1 });
  const hand = JSON.stringify(g.hand[0]);
  assert.equal(E.applyAction(g, 'p0', { type: 'playDev', card: 'road' }, rng(1)).ok, true);
  assert.equal(g.phase, 'free');
  assert.equal(g.freeRoads, 2);
  const [first] = E.viewFor(g, 'p0').legal.road;
  assert.equal(E.applyAction(g, 'p0', { type: 'buildRoad', edge: first }, rng(1)).ok, true);
  assert.equal(g.phase, 'free');
  const [second] = E.viewFor(g, 'p0').legal.road;
  assert.equal(E.applyAction(g, 'p0', { type: 'buildRoad', edge: second }, rng(1)).ok, true);
  assert.equal(g.phase, 'main');
  assert.equal(JSON.stringify(g.hand[0]), hand);
});

test('year of plenty takes two cards from the bank; monopoly takes every card of one kind from the others', () => {
  const g = mainGame();
  g.devHand[0] = devs({ plenty: 1, monopoly: 1 });
  g.hand[1] = cards({ wool: 2 });
  g.hand[2] = cards({ wool: 3 });
  g.hand[3] = cards({ wool: 1, stone: 4 });
  assert.equal(E.applyAction(g, 'p0', { type: 'playDev', card: 'plenty', take: ['clay', 'stone'] }, rng(1)).ok, true);
  assert.equal(g.hand[0].clay, 1);
  assert.equal(g.hand[0].stone, 1);
  const g2 = mainGame();
  g2.devHand[0] = devs({ monopoly: 1 });
  g2.hand[1] = cards({ wool: 2 });
  g2.hand[2] = cards({ wool: 3 });
  g2.hand[3] = cards({ wool: 1, stone: 4 });
  assert.equal(E.applyAction(g2, 'p0', { type: 'playDev', card: 'monopoly', res: 'wool' }, rng(1)).ok, true);
  assert.equal(g2.hand[0].wool, 6);
  assert.equal(g2.hand[1].wool + g2.hand[2].wool + g2.hand[3].wool, 0);
  assert.equal(g2.hand[3].stone, 4); // other kinds are left alone
});

test('the terms of a one-to-one offer stay with the two players, in the offer box and in the log', () => {
  const g = mainGame();
  g.hand[0] = cards({ wool: 1 });
  g.hand[1] = cards({ stone: 2 });
  assert.equal(E.applyAction(g, 'p0', { type: 'propose', give: { wool: 1 }, get: { stone: 1 }, to: 1 }, rng(1)).ok, true);
  const third = E.viewFor(g, 'p2');
  assert.deepEqual(third.offer.give, {});
  assert.match(third.playLog[third.playLog.length - 1], /made an offer to P1$/);
  assert.ok(!JSON.stringify(third.log).includes('"give"'), 'no terms in the raw log either');
  assert.match(E.viewFor(g, 'p1').playLog.slice(-1)[0], /offered 1 sheep for 1 stone to P1/);
});

test('a player declines an offer once; a repeat or a later accept of it is refused', () => {
  const g = mainGame();
  g.hand[0] = cards({ wool: 1 });
  g.hand[1] = cards({ stone: 2 });
  assert.equal(E.applyAction(g, 'p0', { type: 'propose', give: { wool: 1 }, get: { stone: 1 } }, rng(1)).ok, true);
  const id = g.offer.id;
  assert.equal(E.applyAction(g, 'p1', { type: 'declineOffer', offer: id }, rng(1)).ok, true);
  const logged = g.log.length;
  assert.match(E.applyAction(g, 'p1', { type: 'declineOffer', offer: id }, rng(1)).error, /already declined/);
  assert.equal(g.log.length, logged, 'no extra log line');
  assert.match(E.applyAction(g, 'p1', { type: 'acceptOffer', offer: id }, rng(1)).error, /already declined/);
});

test('a bot whose turn it is answers a counter-offer made to it', () => {
  const g = mainGame();
  g.hand[0] = cards({ wool: 2 });
  g.hand[1] = cards({ stone: 2 });
  assert.equal(E.applyAction(g, 'p0', { type: 'propose', give: { wool: 1 }, get: { stone: 1 }, to: 1 }, rng(1)).ok, true);
  assert.equal(E.applyAction(g, 'p1', { type: 'counter', offer: g.offer.id, give: { stone: 1 }, get: { wool: 1 } }, rng(1)).ok, true);
  assert.equal(g.offer.to, 0);
  const move = E.botAction(g, 'p0', rng(1));
  assert.ok(['acceptOffer', 'declineOffer'].includes(move.type), `the turn bot answers (got ${move.type})`);
});

test('a player-to-player offer is accepted by another player, cancelled by the proposer, and cleared at the end of the turn', () => {
  const g = mainGame();
  g.hand[0] = cards({ wool: 1 });
  g.hand[1] = cards({ stone: 2 });
  assert.equal(E.applyAction(g, 'p0', { type: 'propose', give: { wool: 1 }, get: { stone: 1 } }, rng(1)).ok, true);
  assert.equal(E.viewFor(g, 'p1').offer.from, 0);
  // the proposer cannot take their own offer, and a card cannot be on both sides
  assert.equal(E.applyAction(g, 'p0', { type: 'acceptOffer', offer: g.offer.id }, rng(1)).ok, false);
  assert.equal(E.applyAction(g, 'p0', { type: 'propose', give: { wool: 1 }, get: { wool: 1 } }, rng(1)).ok, false);
  // another player accepts: the cards swap
  assert.equal(E.applyAction(g, 'p1', { type: 'acceptOffer', offer: g.offer.id }, rng(1)).ok, true);
  assert.equal(g.hand[0].stone, 1);
  assert.equal(g.hand[0].wool, 0);
  assert.equal(g.hand[1].wool, 1);
  assert.equal(g.hand[1].stone, 1);
  assert.equal(g.offer, null);
  // cancel: only the proposer can
  g.hand[0] = cards({ wool: 1 });
  E.applyAction(g, 'p0', { type: 'propose', give: { wool: 1 }, get: { stone: 1 } }, rng(1));
  assert.equal(E.applyAction(g, 'p1', { type: 'cancelOffer', offer: g.offer.id }, rng(1)).ok, false);
  assert.equal(E.applyAction(g, 'p0', { type: 'cancelOffer', offer: g.offer.id }, rng(1)).ok, true);
  assert.equal(g.offer, null);
  // a cancel that names an earlier offer cannot clear the newer one
  E.applyAction(g, 'p0', { type: 'propose', give: { wool: 1 }, get: { stone: 1 } }, rng(1));
  const oldId = g.offer.id;
  assert.equal(E.applyAction(g, 'p0', { type: 'cancelOffer', offer: oldId }, rng(1)).ok, true);
  E.applyAction(g, 'p0', { type: 'propose', give: { wool: 1 }, get: { stone: 1 } }, rng(1));
  assert.notEqual(g.offer.id, oldId);
  assert.equal(E.applyAction(g, 'p0', { type: 'cancelOffer', offer: oldId }, rng(1)).ok, false, 'a stale id is refused');
  assert.ok(g.offer, 'the newer offer stays open');
  assert.equal(E.applyAction(g, 'p0', { type: 'cancelOffer', offer: g.offer.id }, rng(1)).ok, true);
  assert.equal(g.offer, null);
  // an open offer ends with the turn
  E.applyAction(g, 'p0', { type: 'propose', give: { wool: 1 }, get: { stone: 1 } }, rng(1));
  assert.equal(E.applyAction(g, 'p0', { type: 'endTurn' }, rng(1)).ok, true);
  assert.equal(g.offer, null);
});

test('a player cannot offer cards they do not hold, and an offer cannot be accepted when the proposer no longer has them', () => {
  const g = mainGame();
  assert.equal(E.applyAction(g, 'p0', { type: 'propose', give: { wool: 1 }, get: { stone: 1 } }, rng(1)).ok, false);
  g.hand[0] = cards({ wool: 1 });
  E.applyAction(g, 'p0', { type: 'propose', give: { wool: 1 }, get: { stone: 1 } }, rng(1));
  g.hand[0].wool = 0;
  g.hand[1] = cards({ stone: 1 });
  assert.equal(E.applyAction(g, 'p1', { type: 'acceptOffer', offer: g.offer.id }, rng(1)).ok, false);
  assert.equal(g.offer, null);
});

test('victory cards count toward the win but stay hidden from the other players until the game ends', () => {
  const g = mainGame();
  g.devHand[0] = devs({ victory: 2 });
  const publicPoints = E.viewFor(g, 'p1').players[0].vp;
  assert.equal(E.vpOf(g, 0), publicPoints + 2);
  assert.equal(E.viewFor(g, 'p0').players[0].vp, publicPoints);
  g.phase = 'gameOver';
  g.winner = 0;
  assert.equal(E.viewFor(g, 'p1').players[0].vp, publicPoints + 2);
  assert.equal(E.results(g)[0].score, publicPoints + 2);
});

test('bot-only games with every option and development cards finish with no rejected moves', () => {
  let games = 0;
  for (let seed = 1; seed <= 40; seed++) {
    const g = withOpts({ points: ['8', '10', '12', '14'][seed % 4], handLimit: String(5 + (seed % 5)) }, seed);
    const r = rng(seed * 31);
    let steps = 0;
    while (g.phase !== 'gameOver' && steps++ < 6000) {
      for (const id of E.awaiting(g)) {
        const a = E.botAction(g, id, r);
        assert.equal(E.applyAction(g, id, a, r).ok, true, `seed ${seed} phase ${g.phase} ${JSON.stringify(a)}`);
      }
    }
    assert.equal(g.phase, 'gameOver', `seed ${seed} did not finish`);
    games++;
  }
  assert.equal(games, 40);
});

test('the bank: when it cannot cover everyone owed a kind, nobody gets it; a lone player gets what is left', () => {
  const g = mainGame();
  const hex = g.board.hexes.findIndex((h) => h.res === 'wool' && h.num !== null);
  const h = g.board.hexes[hex];
  g.robber = g.board.hexes.findIndex((x) => x.res === E.DESERT);
  g.vertOwner = g.board.verts.map(() => null);
  g.vertOwner[h.verts[0]] = { seat: 1, city: false };
  g.vertOwner[h.verts[1]] = { seat: 2, city: false };
  g.bank.wool = 1;
  E.produce(g, h.num);
  assert.deepEqual([g.hand[1].wool, g.hand[2].wool, g.bank.wool], [0, 0, 1]);
  g.bank.wool = 2;
  E.produce(g, h.num);
  assert.deepEqual([g.hand[1].wool, g.hand[2].wool, g.bank.wool], [1, 1, 0]);
  // a lone city owed two wool when the bank holds one: the player gets what is left
  g.vertOwner[h.verts[0]] = { seat: 1, city: true };
  g.vertOwner[h.verts[1]] = null;
  g.bank.wool = 1;
  g.hand[1].wool = 0;
  E.produce(g, h.num);
  assert.deepEqual([g.hand[1].wool, g.bank.wool], [1, 0]);
});

test('the bank: a trade needs a card in the bank; paying and discarding put cards back into it', () => {
  const g = mainGame();
  // seat 0 holds four wool (taken from the bank), and seat 1 holds all the grain the bank does not have
  g.hand[0] = cards({ wool: 4 });
  g.bank.wool -= 4;
  g.hand[1] = cards({ grain: E.BANK_START });
  g.bank.grain = 0;
  assert.equal(E.applyAction(g, 'p0', { type: 'trade', give: 'wool', get: 'grain' }, rng(1)).ok, false);
  g.hand[1].grain = 17;
  g.bank.grain = 2;
  assert.equal(E.applyAction(g, 'p0', { type: 'trade', give: 'wool', get: 'grain' }, rng(1)).ok, true);
  assert.equal(g.bank.wool, E.BANK_START); // the four wool went back to the bank
  assert.equal(g.bank.grain, 1);
  const total = (k) => g.hand.reduce((n, h) => n + h[k], 0) + g.bank[k];
  for (const k of E.RESOURCES) assert.equal(total(k), E.BANK_START);
});

test('a knight may be played before the roll; the turn then goes on to the roll', () => {
  const g = setupDone(4);
  g.phase = 'roll';
  g.turn = 0;
  g.hand = [zero(), zero(), zero(), zero()];
  g.devHand[0] = devs({ knight: 1 });
  assert.equal(E.applyAction(g, 'p0', { type: 'playDev', card: 'plenty', take: ['wool', 'wool'] }, rng(1)).ok, false);
  assert.equal(E.applyAction(g, 'p0', { type: 'playDev', card: 'knight' }, rng(1)).ok, true);
  assert.equal(g.phase, 'robber');
  const move = E.viewFor(g, 'p0').legal.robber[0];
  assert.equal(E.applyAction(g, 'p0', { type: 'robber', hex: move.hex, victim: move.victims[0] }, rng(1)).ok, true);
  assert.equal(g.phase, 'roll');
  assert.equal(E.applyAction(g, 'p0', { type: 'roll' }, rng(3)).ok, true);
});

test('bot-only games keep every resource accounted for (hands plus bank)', () => {
  for (let seed = 1; seed <= 20; seed++) {
    const g = withOpts({ points: '10', handLimit: '6' }, seed);
    const r = rng(seed * 13);
    let steps = 0;
    while (g.phase !== 'gameOver' && steps++ < 6000) {
      for (const id of E.awaiting(g)) assert.equal(E.applyAction(g, id, E.botAction(g, id, r), r).ok, true);
      for (const k of E.RESOURCES) assert.equal(g.hand.reduce((n, h) => n + h[k], 0) + g.bank[k], E.BANK_START);
    }
    assert.equal(g.phase, 'gameOver', `seed ${seed}`);
  }
});

test('an offer sent to one player can only be accepted by that player; you cannot send one to yourself', () => {
  const g = mainGame();
  g.hand[0] = cards({ wool: 1 });
  g.hand[1] = cards({ stone: 1 });
  g.hand[2] = cards({ stone: 1 });
  assert.equal(E.applyAction(g, 'p0', { type: 'propose', give: { wool: 1 }, get: { stone: 1 }, to: 0 }, rng(1)).ok, false);
  assert.equal(E.applyAction(g, 'p0', { type: 'propose', give: { wool: 1 }, get: { stone: 1 }, to: 2 }, rng(1)).ok, true);
  assert.equal(E.viewFor(g, 'p2').offer.to, 2);
  assert.equal(E.applyAction(g, 'p1', { type: 'acceptOffer', offer: g.offer.id }, rng(1)).ok, false);
  assert.equal(E.applyAction(g, 'p2', { type: 'acceptOffer', offer: g.offer.id + 1 }, rng(1)).ok, false, 'a stale offer id is refused');
  assert.equal(E.applyAction(g, 'p2', { type: 'acceptOffer', offer: g.offer.id }, rng(1)).ok, true);
  assert.equal(g.hand[2].wool, 1);
  assert.equal(g.hand[0].stone, 1);
});

test('the player an offer was sent to can counter it; the proposer then accepts the counter or cancels it', () => {
  const g = mainGame();
  g.hand[0] = cards({ wool: 1 });
  g.hand[1] = cards({ stone: 2 });
  g.hand[2] = cards({ stone: 2 });
  E.applyAction(g, 'p0', { type: 'propose', give: { wool: 1 }, get: { stone: 1 }, to: 1 }, rng(1));
  // only the player it was sent to may counter, and the proposer cannot counter their own offer
  assert.equal(E.applyAction(g, 'p2', { type: 'counter', offer: g.offer.id, give: { stone: 1 }, get: { wool: 1 } }, rng(1)).ok, false);
  assert.equal(E.applyAction(g, 'p0', { type: 'counter', offer: g.offer.id, give: { wool: 1 }, get: { stone: 1 } }, rng(1)).ok, false);
  assert.equal(E.applyAction(g, 'p1', { type: 'counter', offer: g.offer.id, give: { stone: 2 }, get: { wool: 1 } }, rng(1)).ok, true);
  assert.equal(g.offer.seat, 1);
  assert.equal(g.offer.to, 0);
  // the counter goes back to the proposer, who accepts: the cards swap
  assert.equal(E.applyAction(g, 'p0', { type: 'acceptOffer', offer: g.offer.id }, rng(1)).ok, true);
  assert.equal(g.hand[0].stone, 2);
  assert.equal(g.hand[0].wool, 0);
  assert.equal(g.hand[1].wool, 1);
  assert.equal(g.hand[1].stone, 0);
  // a counter can be declined by the proposer
  g.hand[0] = cards({ wool: 1 });
  E.applyAction(g, 'p0', { type: 'propose', give: { wool: 1 }, get: { stone: 1 } }, rng(1));
  E.applyAction(g, 'p1', { type: 'counter', offer: g.offer.id, give: { stone: 1 }, get: { wool: 1 } }, rng(1));
  assert.equal(E.applyAction(g, 'p0', { type: 'cancelOffer', offer: g.offer.id }, rng(1)).ok, true);
  assert.equal(g.offer, null);
});

test('an offer sent to a bot: the table waits for it, and the bot accepts a fair offer or declines an unfair one', () => {
  const g = mainGame();
  g.hand[0] = cards({ wool: 2 });
  g.hand[1] = cards({ stone: 2 });
  E.applyAction(g, 'p0', { type: 'propose', give: { wool: 1 }, get: { stone: 1 }, to: 1 }, rng(1));
  assert.ok(E.awaiting(g).includes('p1'));
  // fair: it gets one card and gives one
  const fair = E.botAction(g, 'p1', rng(1));
  assert.deepEqual(fair, { type: 'acceptOffer', offer: g.offer.id });
  assert.equal(E.applyAction(g, 'p1', fair, rng(1)).ok, true);
  assert.equal(g.hand[1].wool, 1);
  assert.equal(E.awaiting(g).includes('p1'), false);
  // unfair: it would give two cards for one
  g.hand[1] = cards({ stone: 2 });
  E.applyAction(g, 'p0', { type: 'propose', give: { wool: 1 }, get: { stone: 2 }, to: 1 }, rng(1));
  const unfair = E.botAction(g, 'p1', rng(1));
  assert.deepEqual(unfair, { type: 'declineOffer', offer: g.offer.id });
  assert.equal(E.applyAction(g, 'p1', unfair, rng(1)).ok, true);
  assert.equal(g.offer, null);
});

test('a private offer shows its terms only to the proposer and the player it is for; a public offer shows them to everyone', () => {
  const g = mainGame();
  g.hand[0] = cards({ wool: 1 });
  assert.equal(E.applyAction(g, 'p0', { type: 'propose', give: { wool: 1 }, get: { stone: 1 }, to: 1 }, rng(1)).ok, true);
  const seen = (who) => E.viewFor(g, who).offer;
  assert.deepEqual(seen('p0').give, { ...zero(), wool: 1 }, 'the proposer sees its terms');
  assert.deepEqual(seen('p1').give, { ...zero(), wool: 1 }, 'the player it is for sees its terms');
  for (const who of ['p2', 'p3', 'nobody']) {
    assert.equal(seen(who).from, 0, 'others still see that an offer is open');
    assert.deepEqual(seen(who).give, {}, `${who} does not see the cards offered`);
    assert.deepEqual(seen(who).get, {}, `${who} does not see the cards asked for`);
  }
});

// nothing left to build: every corner is taken and every edge is owned, so only a held knight keeps the game going
function noBuildState(seed) {
  const g = setupDone(seed);
  g.phase = 'roll'; g.turn = 0; g.deck = [];
  g.vertOwner = g.vertOwner.map(() => ({ seat: 0, city: true }));
  g.edgeOwner = g.edgeOwner.map(() => 0);
  g.target = 999; // the fixture gives seat 0 every corner, so keep the points from ending the game by themselves
  return g;
}

test('once nothing is left to build, the turn player must play a knight they hold before the roll', () => {
  const g = noBuildState(1);
  assert.equal(E.forcedPlay(g), null, 'no knight in the hand: nothing forced');
  g.devHand[0] = devs({ knight: 1 });
  assert.deepEqual(E.forcedPlay(g), { playerId: 'p0', action: { type: 'playDev', card: 'knight' } });
  g.devPlayed = true;
  assert.equal(E.forcedPlay(g), null, 'one development card per turn: nothing forced after a card is played');
  g.devPlayed = false; g.phase = 'main';
  assert.equal(E.forcedPlay(g), null, 'only before the roll');
  g.phase = 'roll'; g.turn = 1;
  assert.equal(E.forcedPlay(g), null, 'only the turn player\'s knight is forced');
});

test('the roll is refused while the turn player holds a knight that must be played first', () => {
  const g = noBuildState(1);
  g.devHand[0] = devs({ knight: 1 });
  const refused = E.applyAction(g, 'p0', { type: 'roll' }, rng(3));
  assert.equal(refused.ok, false, 'a roll is refused while the knight is forced');
  assert.equal(g.phase, 'roll', 'the refused roll changes nothing');
  const knight = E.applyAction(g, 'p0', { type: 'playDev', card: 'knight' }, rng(3));
  assert.equal(knight.ok, true, 'the knight can be played instead');
});

test('a knight is not forced while a settlement, city or road can still be built', () => {
  const g = setupDone(2);
  g.phase = 'roll'; g.turn = 0; g.deck = [];
  g.devHand[0] = devs({ knight: 1 });
  assert.equal(E.forcedPlay(g), null);
});

test('the forced knight is played through the robber, and then the game can end without another knight', () => {
  const g = noBuildState(3);
  g.devHand[0] = devs({ knight: 1 });
  const forced = E.forcedPlay(g);
  assert.equal(E.applyAction(g, forced.playerId, forced.action, rng(1)).ok, true);
  assert.equal(g.phase, 'robber');
  assert.equal(g.knights[0], 1);
  E.applyAction(g, 'p0', { type: 'robber', hex: g.robber === 0 ? 1 : 0 }, rng(1));
  assert.equal(g.phase, 'roll', 'the turn goes back to the roll');
  assert.equal(E.forcedPlay(g), null, 'no card left to force');
});

// three players: the same archipelago, the setup goes round once and back, and the seats are three
const threeGame = (seed = 1, length = 'classic') => E.createGame([0, 1, 2].map((i) => ({ id: 'p' + i, name: 'P' + i })), { length }, rng(seed));

test('three players: the setup order is 0 1 2 2 1 0, and there are three seats', () => {
  const g = threeGame();
  assert.deepEqual(E.setupOrder(3), [0, 1, 2, 2, 1, 0]);
  assert.deepEqual(E.setupOrder(4), [0, 1, 2, 3, 3, 2, 1, 0]);
  assert.equal(g.players.length, 3);
  assert.equal(g.hand.length, 3);
  assert.equal(g.turn, 0);
});

test('three players: the setup plays out, and the first roll is seat 0', () => {
  const g = threeGame(4);
  let vtx = 0;
  for (const seat of [0, 1, 2, 2, 1, 0]) {
    while (g.vertOwner[vtx] || !E.canSettle(g, vtx)) vtx++;
    const s1 = E.applyAction(g, 'p' + seat, { type: 'setupSettlement', vertex: vtx }, rng(9));
    assert.equal(s1.ok, true, s1.error);
    const edge = g.board.verts[vtx].edges.find((x) => g.edgeOwner[x] === null);
    const r1 = E.applyAction(g, 'p' + seat, { type: 'setupRoad', edge }, rng(9));
    assert.equal(r1.ok, true, r1.error);
    vtx++;
  }
  assert.equal(g.phase, 'roll');
  assert.equal(g.turn, 0);
});

test('three players: bot-only games finish with no rejected moves, and three places', () => {
  for (let seed = 1; seed <= 12; seed++) {
    const g = threeGame(seed, seed % 2 ? 'short' : 'classic');
    let guard = 0;
    while (g.phase !== 'gameOver' && guard++ < 8000) {
      for (const id of E.awaiting(g)) {
        const r = E.applyAction(g, id, E.botAction(g, id, rng(seed + guard)), rng(seed + guard));
        assert.equal(r.ok, true, `seed ${seed}: ${r.error}`);
      }
    }
    assert.equal(g.phase, 'gameOver', `seed ${seed} did not finish within the iteration limit`);
    const res = E.results(g);
    assert.equal(res.length, 3, 'three seats have three results');
    assert.ok(res.every((r) => Number.isInteger(r.place) && r.place >= 1 && r.place <= 3), 'every seat has a place from 1 to 3');
  }
});

// five and six players: the larger archipelago (37 hexes), more pieces, a bigger bank and a 12-point target
const bigGame = (seats, seed = 1, length = 'classic') => E.createGame(Array.from({ length: seats }, (_, i) => ({ id: 'p' + i, name: 'P' + i })), { length }, rng(seed));

test('five and six players play the 37-hex archipelago with 36 lands, 12 harbours and the larger supply', () => {
  for (const seats of [5, 6]) {
    const g = bigGame(seats, 3);
    assert.equal(g.players.length, seats);
    assert.equal(g.layout, 'archipelago');
    assert.equal(g.board.hexes.length, 37);
    assert.equal(g.board.hexes.filter((h) => h.res === E.DESERT).length, 1);
    assert.equal(g.board.hexes.filter((h) => h.num !== null).length, 36);
    assert.equal(g.board.harbors.length, 12);
    assert.deepEqual(g.pieces, { settlement: 7, city: 5, road: 20 });
    assert.equal(g.bank.wool, 30);
    assert.equal(g.target, 12, 'the default win target is 12 on the archipelago');
  }
});

test('three and four players keep the island: 19 hexes, the old supply, the 10-point default', () => {
  const g = bigGame(4, 3);
  assert.equal(g.layout, 'island');
  assert.equal(g.board.hexes.length, 19);
  assert.deepEqual(g.pieces, { settlement: 5, city: 4, road: 15 });
  assert.equal(g.bank.wool, E.BANK_START);
  assert.equal(g.target, 10);
});

test('setup goes round six seats and back: 0 1 2 3 4 5 5 4 3 2 1 0', () => {
  assert.deepEqual(E.setupOrder(6), [0, 1, 2, 3, 4, 5, 5, 4, 3, 2, 1, 0]);
  assert.equal(bigGame(6, 2).order.length, 12);
});

test('five and six player bot-only games finish with no rejected moves', () => {
  for (const seats of [5, 6]) {
    for (let seed = 1; seed <= 4; seed++) {
      const g = bigGame(seats, seed, seed % 2 ? 'short' : 'classic');
      let guard = 0;
      while (g.phase !== 'gameOver' && guard++ < 20000) {
        for (const id of E.awaiting(g)) {
          const r = E.applyAction(g, id, E.botAction(g, id, rng(seed + guard)), rng(seed + guard));
          assert.equal(r.ok, true, `${seats} players, seed ${seed}: ${r.error}`);
        }
      }
      assert.equal(g.phase, 'gameOver', `${seats} players, seed ${seed} did not finish`);
      const res = E.results(g);
      assert.equal(res.length, seats);
      assert.ok(res.every((r) => Number.isInteger(r.place) && r.place >= 1 && r.place <= seats), 'every seat has a place');
    }
  }
});

// ---- robber steal step, trade replies, timeouts, and the log ----

test('the robber moves first; with two players on that land the turn player then picks who to steal from', () => {
  const g = mainGame(9);
  g.phase = 'robber';
  g.afterRobber = 'main';
  const hex = g.board.hexes.findIndex((_, i) => i !== g.robber && E.victimsOf(g, 0, i).length === 0);
  const [a, b] = g.board.hexes[hex].verts;
  // two other players each hold a building on that land
  g.vertOwner[a] = { seat: 1, city: false };
  g.vertOwner[b] = { seat: 2, city: false };
  g.hand[1] = cards({ wool: 2 });
  g.hand[2] = cards({ grain: 2 });
  assert.equal(E.applyAction(g, 'p0', { type: 'robber', hex }, rng(1)).ok, true);
  assert.equal(g.robber, hex, 'the robber has moved');
  assert.equal(g.phase, 'steal', 'the card is not taken until a player is chosen');
  assert.deepEqual(E.viewFor(g, 'p0').legal.victims, [1, 2]);
  assert.equal(E.applyAction(g, 'p0', { type: 'steal', victim: 3 }, rng(1)).ok, false, 'a player with no building there cannot be chosen');
  assert.equal(E.applyAction(g, 'p0', { type: 'steal', victim: 2 }, rng(1)).ok, true);
  assert.equal(g.phase, 'main');
  assert.equal(totalOf(g.hand[0]), 1, 'one card taken');
  assert.equal(g.hand[2].grain, 1, 'from the chosen player');
  assert.ok(E.viewFor(g, 'p0').playLog.at(-1).startsWith('P0 took a card from P2'), 'the theft is in the log');
});

test('a robber on a land with one player takes the card at once, and the Log says who', () => {
  const g = mainGame(10);
  g.phase = 'robber';
  g.afterRobber = 'main';
  const hex = g.board.hexes.findIndex((_, i) => i !== g.robber && E.victimsOf(g, 0, i).length === 0);
  g.vertOwner[g.board.hexes[hex].verts[0]] = { seat: 3, city: false };
  g.hand[3] = cards({ stone: 1 });
  assert.equal(E.applyAction(g, 'p0', { type: 'robber', hex }, rng(1)).ok, true);
  assert.equal(g.phase, 'main');
  assert.equal(g.hand[0].stone, 1);
  assert.match(E.viewFor(g, 'p0').playLog.at(-1), /^P0 took a card from P3$/);
});

function totalOf(h) { return Object.values(h).reduce((n, x) => n + x, 0); }

test('an offer to one player can be declined: it closes and the Log says who declined', () => {
  const g = mainGame(11);
  g.hand[0] = cards({ wool: 1 });
  g.hand[1] = cards({ stone: 1 });
  E.applyAction(g, 'p0', { type: 'propose', give: { wool: 1 }, get: { stone: 1 }, to: 1 }, rng(1));
  assert.equal(E.applyAction(g, 'p2', { type: 'declineOffer', offer: g.offer.id }, rng(1)).ok, false, 'only the one it was sent to can decline');
  assert.equal(E.applyAction(g, 'p1', { type: 'declineOffer', offer: g.offer.id }, rng(1)).ok, true);
  assert.equal(g.offer, null, 'a declined offer closes');
  assert.equal(g.hand[0].wool, 1, 'no cards moved');
  assert.match(E.viewFor(g, 'p0').playLog.at(-1), /^P1 declined P0's offer$/);
});

test('an offer to everyone stays open when one player declines; the others can still accept', () => {
  const g = mainGame(12);
  g.hand[0] = cards({ wool: 1 });
  g.hand[1] = cards({ stone: 1 });
  g.hand[2] = cards({ stone: 1 });
  E.applyAction(g, 'p0', { type: 'propose', give: { wool: 1 }, get: { stone: 1 } }, rng(1));
  assert.equal(E.applyAction(g, 'p1', { type: 'declineOffer', offer: g.offer.id }, rng(1)).ok, true);
  assert.ok(g.offer, 'the offer is still open');
  assert.deepEqual(E.viewFor(g, 'p1').offer.declined, [1]);
  assert.equal(E.applyAction(g, 'p2', { type: 'acceptOffer', offer: g.offer.id }, rng(1)).ok, true);
  assert.equal(g.hand[2].wool, 1, 'the one who accepted gets the cards');
});

test('an accepted trade and a counter-offer are both written in the log with their cards', () => {
  const g = mainGame(13);
  g.hand[0] = cards({ wool: 1 });
  g.hand[1] = cards({ stone: 2 });
  E.applyAction(g, 'p0', { type: 'propose', give: { wool: 1 }, get: { stone: 1 }, to: 1 }, rng(1));
  assert.match(E.viewFor(g, 'p0').playLog.at(-1), /^P0 offered 1 sheep for 1 stone to P1$/);
  E.applyAction(g, 'p1', { type: 'counter', offer: g.offer.id, give: { stone: 1 }, get: { wool: 1 } }, rng(1));
  assert.match(E.viewFor(g, 'p0').playLog.at(-1), /^P1 offered 1 stone for 1 sheep as a counter-offer to P0$/);
  E.applyAction(g, 'p0', { type: 'acceptOffer', offer: g.offer.id }, rng(1));
  assert.match(E.viewFor(g, 'p0').playLog.at(-1), /^P0 traded with P1: P1 gave 1 stone for 1 sheep$/);
});

test('a bank trade is logged with what was given and taken', () => {
  const g = mainGame(14);
  g.hand[0] = cards({ timber: 4 });
  assert.equal(E.applyAction(g, 'p0', { type: 'trade', give: 'timber', get: 'clay' }, rng(1)).ok, true);
  assert.equal(E.viewFor(g, 'p0').playLog.at(-1), 'P0 traded 4 wood for 1 brick with the bank');
});

test('a player whose time runs out on their own turn skips it: no building, the turn passes, and the Log says so', () => {
  const g = mainGame(15);
  g.hand[0] = cards({ timber: 3, clay: 3, wool: 3, grain: 3, stone: 3 });
  const before = JSON.stringify(g.hand[0]);
  const move = E.timeoutAction(g, 'p0', rng(1));
  assert.deepEqual(move, { type: 'endTurn', timedOut: true });
  assert.equal(E.applyAction(g, 'p0', move, rng(1)).ok, true);
  assert.equal(g.turn, 1, 'the turn passed');
  assert.equal(JSON.stringify(g.hand[0]), before, 'nothing was built or traded for them');
  assert.equal(E.viewFor(g, 'p0').playLog.at(-1), 'P0 ran out of time, so the turn was skipped');
});

test('a timed-out player with an offer waiting for them declines it', () => {
  const g = mainGame(16);
  g.hand[0] = cards({ wool: 1 });
  g.hand[1] = cards({ stone: 1 });
  E.applyAction(g, 'p0', { type: 'propose', give: { wool: 1 }, get: { stone: 1 }, to: 1 }, rng(1));
  const move = E.timeoutAction(g, 'p1', rng(1));
  assert.deepEqual(move, { type: 'declineOffer', offer: g.offer.id });
});

test('the module gives trade moves 20 more seconds and nothing else, and a timeout has its own move', () => {
  const mod = require('../games/resourceisles');
  const game = mod.create([0, 1, 2, 3].map((i) => ({ id: 'p' + i, name: 'P' + i })), { length: 'classic' }, rng(3));
  for (const type of ['propose', 'counter', 'acceptOffer', 'declineOffer', 'cancelOffer', 'trade']) assert.equal(game.extendMs({ type }), 20000, type);
  for (const type of ['roll', 'buildRoad', 'endTurn', 'robber', 'steal']) assert.equal(game.extendMs({ type }), 0, type);
  assert.equal(typeof game.timeoutAction, 'function');
});

console.log(`${passed} Resource Isles engine tests passed${failed ? `, ${failed} FAILED` : ''}`);
if (failed) process.exit(1);
