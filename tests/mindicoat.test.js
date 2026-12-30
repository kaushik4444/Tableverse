'use strict';
// Mindicoat: the deal, following suit, both ways to find the trump, catching tens, how a hand is won, what stays secret, and bot matches.
const assert = require('node:assert/strict');
const E = require('../games/mindicoat/engine');
const plugin = require('../games/mindicoat');
const { SKILLS } = require('../games/botSkill');

let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log('  ok  ' + name); };
const seeded = (a) => () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const people = (n = 4) => Array.from({ length: n }, (_, i) => i).map((i) => ({ id: 'p' + i, name: 'P' + i }));
const DECK = E.buildDeck();
const c = (id) => ({ ...DECK.find((x) => x.id === id) });
const entry = (player, id, trump = false) => ({ player, card: c(id), trump });

/** A table with chosen hands ("SA H10 C2") and seat 0 to lead. */
function table(mode, hands) {
  const g = E.createGame(people(), { trumpMode: mode }, seeded(3));
  g.phase = 'playing'; g.turn = 0; g.dealer = 3; g.setter = mode === 'hidden' ? 2 : -1;
  g.players.forEach((p, i) => { p.hand = hands[i].split(' ').map(c); });
  return g;
}
const play = (g, seat, id) => { const r = E.applyAction(g, 'p' + seat, { type: 'play', cardId: id }); assert.equal(r.ok, true, r.error); };
const refused = (g, seat, action, re) => { const r = E.applyAction(g, 'p' + seat, action); assert.equal(r.ok, false); assert.match(r.error, re); };

test('52 cards, 13 each; the player after the dealer leads, and only even tables can play', () => {
  const g = E.createGame(people(), {}, seeded(1));
  assert.equal(new Set(g.players.flatMap((p) => p.hand.map((x) => x.id))).size, 52);
  assert.ok(g.players.every((p) => p.hand.length === 13));
  assert.equal(g.turn, (g.dealer + 1) % 4);
  for (const n of [2, 3, 5, 7, 9]) assert.throws(() => E.createGame(people(n), {}), /4, 6 or 8 players/);
});

test('the highest card of the suit led wins, a trump beats it, and a trump card played before the trump was shown does not', () => {
  assert.equal(E.trickWinner([entry(0, 'H10'), entry(1, 'HK'), entry(2, 'SA'), entry(3, 'HQ')]), 1);
  assert.equal(E.trickWinner([entry(0, 'HA'), entry(1, 'S2', true), entry(2, 'S9', true), entry(3, 'H3')]), 2);
  assert.equal(E.trickWinner([entry(0, 'H4'), entry(1, 'SA', false), entry(2, 'S2', true), entry(3, 'H9')]), 2);
  assert.equal(E.trickWinner([entry(0, 'SA', false), entry(1, 'H3'), entry(2, 'S2', true), entry(3, 'S9', true)]), 0, 'the trump suit was led: its highest card wins, shown or not');
});

test('you have to follow suit; the first player who cannot makes the trump, and that card cuts', () => {
  const g = table('cut', ['HA H2', 'S3 D4', 'H5 C9', 'H6 C3']);
  play(g, 0, 'HA');
  assert.equal(E.viewFor(g, 'p1').makesTrump, true);
  play(g, 1, 'S3');
  assert.equal(g.trumpSuit, 'S');
  assert.equal(E.viewFor(g, 'p3').trumpSuit, 'S', 'everybody sees it');
  refused(g, 2, { type: 'play', cardId: 'C9' }, /follow/);
  play(g, 2, 'H5'); play(g, 3, 'H6');
  assert.equal(g.lastTrick.winner, 1);
  assert.equal(g.turn, 1, 'the winner leads');
});

test('hidden trump: the card is secret, cards of its suit do not cut yet, and whoever asks has to play one', () => {
  const g = E.createGame(people(), { trumpMode: 'hidden' }, seeded(3));
  assert.equal(g.phase, 'hideTrump');
  assert.equal(g.turn, (g.dealer + 3) % 4, 'the player on the dealer\'s right');
  refused(g, g.turn, { type: 'play', cardId: g.players[g.turn].hand[0].id }, /aside/);
  const t = table('hidden', ['HA H2 C5', 'S3 D4 S9', 'H5 C9', 'H6 C3 C4']);
  t.hidden = { seat: 2, card: c('S7') }; t.trumpSuit = 'S';
  assert.equal(E.viewFor(t, 'p2').hiddenCard.id, 'S7');
  for (const id of ['p0', 'p1', 'p3', 'watcher']) { const v = JSON.stringify(E.viewFor(t, id)); assert.ok(!v.includes('"S7"')); assert.equal(E.viewFor(t, id).trumpSuit, null); }
  play(t, 0, 'HA');
  refused(t, 1, { type: 'play', cardId: 'H9' }, /do not have/);
  assert.equal(E.applyAction(t, 'p1', { type: 'reveal' }).ok, true);
  assert.ok(t.players[2].hand.some((x) => x.id === 'S7'), 'the card is back with its owner');
  refused(t, 1, { type: 'play', cardId: 'D4' }, /trump/);
  play(t, 1, 'S3');
  refused(t, 2, { type: 'reveal' }, /cannot follow/);
  play(t, 2, 'H5'); play(t, 3, 'H6');
  assert.equal(t.lastTrick.winner, 1);
  const u = table('hidden', ['HA H2', 'S3 D4', 'H5 C9', 'H6 C3']);
  u.hidden = { seat: 2, card: c('S7') }; u.trumpSuit = 'S';
  play(u, 0, 'HA'); play(u, 1, 'S3'); play(u, 2, 'H5'); play(u, 3, 'H6');
  assert.equal(u.lastTrick.winner, 0, 'without asking, the spade was only thrown away');
});

test('the owner of the hidden card shows it when it is the only card left', () => {
  const g = table('hidden', ['HA H2', 'H3 D4', 'H5', 'H6 C3']);
  g.hidden = { seat: 2, card: c('S7') }; g.trumpSuit = 'S';
  play(g, 0, 'HA'); play(g, 1, 'H3'); play(g, 2, 'H5'); play(g, 3, 'H6');
  play(g, 0, 'H2'); play(g, 1, 'D4');
  assert.equal(g.hidden, null);
  assert.deepEqual(g.players[2].hand.map((x) => x.id), ['S7']);
  play(g, 2, 'S7'); play(g, 3, 'C3');
  assert.equal(g.lastTrick.winner, 2);
});

test('a ten belongs to the team that wins its trick', () => {
  const g = table('cut', ['H4 S2', 'H10 S3', 'HQ S4', 'H5 S5']);
  play(g, 0, 'H4'); play(g, 1, 'H10'); play(g, 2, 'HQ'); play(g, 3, 'H5');
  assert.deepEqual(g.tens, [['H'], []]);
  assert.deepEqual(g.lastTrick.tens, ['H']);
});

test('most tens win; two each go to seven tricks; four tens and thirteen tricks are worth more', () => {
  assert.deepEqual(E.handResult([3, 1], [4, 9]), { winner: 0, how: 'hand', points: 1 });
  assert.deepEqual(E.handResult([2, 2], [6, 7]), { winner: 1, how: 'hand', points: 1 });
  assert.deepEqual(E.handResult([0, 4], [5, 8]), { winner: 1, how: 'mindicoat', points: 2 });
  assert.deepEqual(E.handResult([4, 0], [13, 0]), { winner: 0, how: 'whitewash', points: 3 });
});

test('whole matches in both modes: every hand has four tens and thirteen tricks, and the view never shows another hand', () => {
  for (const trumpMode of ['cut', 'hidden']) for (let seed = 1; seed <= 12; seed++) {
    const rng = seeded(seed); rng.skill = SKILLS.fair;
    const p = plugin.create(people(), { trumpMode, target: '3' }, rng);
    let steps = 0;
    while (!p.isOver()) {
      assert.ok(++steps < 3000);
      const id = p.awaiting()[0];
      if (!id) { assert.equal(p.act(null, p.autoAction()).ok, true); continue; }
      const v = p.view('p0');
      assert.ok(v.players.every((x) => !('hand' in x)));
      const forced = p.forcedPlay();
      const r = p.act(id, forced ? forced.action : p.botAction(id));
      assert.equal(r.ok, true, r.error);
    }
    const v = p.view('p0');
    for (const h of v.history) { assert.equal(h.tens[0] + h.tens[1], 4); assert.equal(h.tricks[0] + h.tricks[1], 13); }
    const res = p.results();
    assert.equal(res.filter((x) => x.winner).length, 2);
    assert.equal(res[0].winner, res[2].winner, 'partners win together');
    assert.ok(Math.max(...res.map((x) => x.score)) >= 3);
  }
});

test('Sharp bots beat Easy bots, with the seats swapped every match', () => {
  const rng = seeded(11);
  let won = 0;
  for (let k = 0; k < 120; k++) {
    const g = E.createGame(people(), { trumpMode: k % 4 < 2 ? 'cut' : 'hidden' }, rng), sharp = k % 2;
    while (g.phase !== 'gameOver') {
      if (g.phase === 'handEnd') { E.applyAction(g, null, { type: 'continue' }); continue; }
      rng.skill = SKILLS[g.turn % 2 === sharp ? 'sharp' : 'easy'];
      assert.equal(E.applyAction(g, 'p' + g.turn, E.botAction(g, 'p' + g.turn)).ok, true);
    }
    if (g.winnerTeam === sharp) won++;
  }
  assert.ok(won / 120 >= 0.72, `Sharp won ${won} of 120`);
});

test('six and eight players: no twos, 8 or 6 cards each, two equal teams, and whole matches in both modes', () => {
  for (const n of [6, 8]) for (const trumpMode of ['cut', 'hidden']) for (let seed = 1; seed <= 8; seed++) {
    const rng = seeded(seed); rng.skill = SKILLS.fair;
    const g = E.createGame(people(n), { trumpMode, target: '3' }, rng);
    const dealt = g.players.flatMap((p) => p.hand.map((x) => x.id));
    assert.equal(new Set(dealt).size, 48);
    assert.ok(!dealt.some((id) => id.slice(1) === '2'));
    assert.ok(g.players.every((p) => p.hand.length === 48 / n));
    let steps = 0;
    while (g.phase !== 'gameOver') {
      assert.ok(++steps < 3000);
      if (g.phase === 'handEnd') { E.applyAction(g, null, { type: 'continue' }); continue; }
      const seat = g.turn, r = E.applyAction(g, 'p' + seat, E.botAction(g, 'p' + seat));
      assert.equal(r.ok, true, r.error);
    }
    for (const h of g.history) { assert.equal(h.tens[0] + h.tens[1], 4); assert.equal(h.tricks[0] + h.tricks[1], 48 / n); }
  }
  const p = plugin.create(people(8), { target: '3' }, seeded(2));
  while (!p.isOver()) { const id = p.awaiting()[0]; p.act(id || null, id ? p.botAction(id) : p.autoAction()); }
  assert.deepEqual(p.results().map((x) => x.winner), people(8).map((_, i) => p.results()[i % 2].winner));
  assert.equal(p.results().filter((x) => x.winner).length, 4);
});

test('two tens and as many tricks each: the team that won the last trick wins the hand', () => {
  assert.deepEqual(E.handResult([2, 2], [4, 4], 0), { winner: 0, how: 'hand', points: 1 });
  assert.deepEqual(E.handResult([2, 2], [3, 3], 1), { winner: 1, how: 'hand', points: 1 });
  assert.deepEqual(E.handResult([4, 0], [8, 0], 0), { winner: 0, how: 'whitewash', points: 3 });
});

test('only 4, 6 and 8 seats fit a Mindicoat table; other games are unchanged', () => {
  const games = require('../games'), def = games.get('mindicoat'), wizard = games.get('wizard');
  assert.deepEqual([3, 4, 5, 6, 7, 8, 9, 10].filter((n) => games.seatsOk(def, n)), [4, 6, 8]);
  assert.deepEqual([1, 4, 5, 6, 7, 8, 12].map((n) => games.fitSeats(def, n)), [4, 4, 6, 6, 8, 8, 8]);
  assert.deepEqual([1, 3, 5, 6, 9].map((n) => games.fitSeats(wizard, n)), [3, 3, 5, 6, 6]);
  assert.equal(games.seatsOk(wizard, 5), true); assert.equal(games.seatsOk(wizard, 5.5), false);
});

test('nonsense from the network is refused', () => {
  const p = plugin.create(people(), {}, seeded(5)), id = p.awaiting()[0];
  for (const a of [null, 1, {}, { type: 'play' }, { type: 'play', cardId: 7 }, { type: 'play', cardId: 'ZZ' }, { type: 'hide', cardId: 'S2' }, { type: 'continue' }]) assert.equal(p.act(id, a).ok, false);
  assert.equal(p.act('stranger', { type: 'play', cardId: 'S2' }).ok, false);
});

console.log(`\n${passed} Mindicoat tests passed`);
