'use strict';
// Wild Weather: the deck, what fits, every special, the Umbrella, all sixteen kinds of weather, scoring, what stays secret, and bot matches
// with 2 to 8 players that always end.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const E = require('../games/wildweather/engine');
const plugin = require('../games/wildweather');
const { SKILLS } = require('../games/botSkill');

let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log('  ok  ' + name); };
const seeded = (a) => () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const people = (n) => Array.from({ length: n }, (_, i) => ({ id: 'p' + i, name: 'P' + i }));
const DECK = E.buildDeck();
const c = (id) => { const x = DECK.find((d) => d.id === id); assert.ok(x, id); return x; };

/** Hands as "S7a Kstorm1"; Rain 7 lies on top and seat 0 is on turn. */
function table(hands, sky) {
  const g = E.createGame(people(hands.length), {}, seeded(4));
  g.hands = hands.map((h) => h.split(' ').map(c));
  const used = new Set([...g.hands.flat().map((x) => x.id), 'R7b']);
  g.stock = DECK.filter((x) => !used.has(x.id));
  g.discard = [c('R7b')]; g.need = { c: 'R', v: 7, k: null }; g.fresh = hands.map(() => []);
  if (sky) g.sky = [].concat(sky);
  return g;
}
const act = (g, i, action) => { const r = E.applyAction(g, 'p' + i, action); assert.equal(r.ok, true, r.error); return g.event; };
const refused = (g, i, action, re) => { const r = E.applyAction(g, 'p' + i, action); assert.equal(r.ok, false); assert.match(r.error, re); };
const sizes = (g) => g.hands.map((h) => h.length);
const storm = (hands, id) => { const g = table(hands, id); const e = act(g, 0, { type: 'play', card: 'Kstorm1' }); assert.equal(e.weather.id, id); return g; };
const all = (g) => g.hands.flat().length + g.stock.length + g.discard.length;

test('112 different cards; seven each (five with six players or more) and a number card on top, for 2 to 8 players', () => {
  assert.equal(DECK.length, 112);
  assert.equal(new Set(DECK.map((x) => x.id)).size, 112);
  for (const n of [2, 5, 8]) { const g = E.createGame(people(n), {}, seeded(n)); assert.ok(g.hands.every((h) => h.length === (n < 6 ? 7 : 5))); assert.equal(g.discard[0].k, 'n'); assert.equal(all(g), 112); }
  assert.throws(() => E.createGame(people(1), {}), /2 to 8/); assert.throws(() => E.createGame(people(9), {}), /2 to 8/);
});

test('a card fits by colour, number or special; black cards always do', () => {
  const g = table(['S1a S2a', 'S3a']);
  assert.equal(E.playable(g, c('R2a')), true); assert.equal(E.playable(g, c('S7a')), true); assert.equal(E.playable(g, c('S6a')), false);
  assert.equal(E.playable(g, c('Rparcela')), true); assert.equal(E.playable(g, c('Sparcela')), false); assert.equal(E.playable(g, c('Kstorm2')), true);
  g.need = { c: 'R', v: null, k: 'parcel' };
  assert.equal(E.playable(g, c('Sparcela')), true); assert.equal(E.playable(g, c('S7a')), false);
});

test('Detour: the chosen player misses the next turn, not another one', () => {
  const g = table(['Rdetoura S1a S2a', 'R1a R2a', 'R3a R4a', 'R5a R6a']);
  refused(g, 0, { type: 'play', card: 'Rdetoura' }, /player/); refused(g, 0, { type: 'play', card: 'Rdetoura', target: 0 }, /player/);
  act(g, 0, { type: 'play', card: 'Rdetoura', target: 2 });
  assert.equal(g.turn, 1);
  assert.deepEqual(act(g, 1, { type: 'play', card: 'R1a' }).missed, [2]);
  assert.equal(g.turn, 3);
  assert.deepEqual(g.skips, [0, 0, 0, 0]);
});

test('Trade Winds swaps whole hands, Downpour rains on everybody else, Parcel gives cards away but not the last one', () => {
  const g = table(['Rtradea S1a S2a S3a', 'R1a', 'R3a R4a']);
  act(g, 0, { type: 'play', card: 'Rtradea', target: 1 });
  assert.deepEqual(sizes(g), [1, 3, 2]);
  const d = table(['Rpoura S1a', 'R1a', 'R3a R4a']);
  act(d, 0, { type: 'play', card: 'Rpoura' });
  assert.deepEqual(sizes(d), [1, 2, 3]);
  const p = table(['Rparcela S1a S2a S3a', 'R1a', 'R3a R4a']);
  refused(p, 0, { type: 'play', card: 'Rparcela', target: 1 }, /give away/); refused(p, 0, { type: 'play', card: 'Rparcela', target: 1, give: ['S1a', 'S2a', 'S3a'] }, /keep/);
  refused(p, 0, { type: 'play', card: 'Rparcela', target: 1, give: ['R1a'] }, /do not have/); refused(p, 0, { type: 'play', card: 'Rparcela', target: 1, give: ['S1a', 'S1a'] }, /do not have/);
  act(p, 0, { type: 'play', card: 'Rparcela', target: 1, give: ['S1a', 'S2a'] });
  assert.deepEqual(sizes(p), [1, 3, 2]);
  assert.deepEqual(E.viewFor(p, 'p1').fresh.sort(), ['S1a', 'S2a'], 'the new cards are marked for their owner');
  const two = table(['Rparcela S1a', 'R1a']);
  act(two, 0, { type: 'play', card: 'Rparcela', target: 1 });
  assert.deepEqual(sizes(two), [1, 1], 'one card left: nothing is given');
});

test('Forecast calls a colour or a number, Cloudburst makes somebody draw three and calls a colour', () => {
  const g = table(['Kforecast1 S1a S2a', 'R1a B4a', 'R3a R4a']);
  refused(g, 0, { type: 'play', card: 'Kforecast1' }, /Call/); refused(g, 0, { type: 'play', card: 'Kforecast1', number: 12 }, /Call/);
  act(g, 0, { type: 'play', card: 'Kforecast1', number: 4 });
  assert.equal(E.playable(g, c('B4a')), true); assert.equal(E.playable(g, c('R1a')), false);
  const b = table(['Kburst1 S1a S2a', 'R1a B4a', 'R3a R4a']);
  refused(b, 0, { type: 'play', card: 'Kburst1', target: 2 }, /colour/);
  act(b, 0, { type: 'play', card: 'Kburst1', target: 2, colour: 'D' });
  assert.deepEqual(sizes(b), [2, 2, 5]); assert.equal(b.need.c, 'D'); assert.equal(b.turn, 1);
});

test('an Umbrella stops the card out of turn and its player draws two; accepting lets it happen', () => {
  const g = table(['Kburst1 S1a S2a', 'R1a B4a', 'Kumbrella1 R4a']);
  act(g, 0, { type: 'play', card: 'Kburst1', target: 2, colour: 'D' });
  assert.equal(g.phase, 'react'); assert.deepEqual(E.awaiting(g), ['p2']);
  assert.ok(!JSON.stringify(E.viewFor(g, 'p1')).includes('Kumbrella1'));
  refused(g, 0, { type: 'draw' }, /Wait/); refused(g, 2, { type: 'draw' }, /Umbrella/);
  act(g, 2, { type: 'umbrella' });
  assert.deepEqual(sizes(g), [4, 2, 1]); assert.equal(g.turn, 1); assert.equal(g.need.c, 'D', 'the colour was called all the same');
  const a = table(['Rtradea S1a S2a', 'R1a B4a', 'Kumbrella1 R4a R5a R6a']);
  act(a, 0, { type: 'play', card: 'Rtradea', target: 2 });
  act(a, 2, { type: 'accept' });
  assert.deepEqual(sizes(a), [4, 2, 2]); assert.equal(a.turn, 1);
  const last = table(['Rdetoura S1a S2a', 'Kumbrella1']);
  act(last, 0, { type: 'play', card: 'Rdetoura', target: 1 }); act(last, 1, { type: 'umbrella' });
  assert.equal(last.phase, 'roundEnd'); assert.equal(last.roundResult.winner, 1, 'an Umbrella can be the last card');
});

test('every kind of weather does what its card says, and leaves the colour and the number as they were', () => {
  let g = storm(['Kstorm1 S1a S9a', 'R1a', 'R3a R4a'], 'heatwave');
  assert.deepEqual(sizes(g), [1, 1, 1]); assert.ok(g.hands[0][0].id === 'S1a'); assert.deepEqual(g.need, { c: 'R', v: 7, k: null });
  assert.deepEqual(sizes(storm(['Kstorm1 S1a', 'R1a', 'R3a R4a'], 'drizzle')), [2, 2, 3]);
  assert.deepEqual(sizes(storm(['Kstorm1 S1a S2a', 'R1a', 'R3a'], 'flood')), [2, 4, 4]);
  g = storm(['Kstorm1 S1a S2a S3a', 'R1a', 'R3a R4a'], 'gale'); assert.deepEqual(sizes(g), [2, 3, 1]);
  g = storm(['Kstorm1 S1a S2a S3a', 'R1a', 'R3a R4a'], 'tornado'); assert.deepEqual(sizes(g), [3, 1, 2]); assert.equal(all(g), 112);
  g = storm(['Kstorm1 S1a', 'R1a', 'R3a'], 'lightning'); assert.deepEqual(sizes(g).sort(), [1, 1, 4]);
  g = storm(['Kstorm1 S1a R2a B3a D4a S5a', 'S2a R1a B1a D1a', 'R3a'], 'rainbow'); assert.deepEqual(sizes(g), [1, 4, 1], 'nobody loses their last card');
  g = storm(['Kstorm1 S1a', 'R1a', 'R3a'], 'crosswind'); assert.equal(g.dir, -1); assert.equal(g.turn, 2);
  assert.deepEqual(sizes(storm(['Kstorm1 S1a', 'R1a R2a', 'R3a R4a R5a R6a R8a'], 'clearsky')), [1, 2, 2]);
  g = storm(['Kstorm1 S1a', 'R1a', 'R3a'], 'frost'); assert.equal(g.turn, 0, 'whoever played the Storm goes again'); assert.deepEqual(g.skips, [0, 0, 0]);
  assert.deepEqual(sizes(storm(['Kstorm1 S1a', 'R1a R2a R3a R4a R5a', 'R6a'], 'hail')), [3, 5, 3]);
  g = storm(['Kstorm1 S1a S9a', 'R1a', 'R3a Rtradea'], 'snowdrift'); assert.deepEqual(sizes(g), [2, 1, 2]); assert.equal(g.hands[1][0].id, 'S9a');
  g = storm(['Kstorm1 S1a', 'Rtradea', 'R3a R4a'], 'snowdrift'); assert.ok(g.hands.every((h) => h.length), 'nobody is left with nothing');
  assert.deepEqual(sizes(storm(['Kstorm1 S1a S2a', 'R1a', 'R3a R4a R5a R6a'], 'sunshower')), [2, 4, 1]);
});

test('weather that lasts stays for one round of the table: Fog hides the counts, a Drought stops drawing, in a Mirage anything fits', () => {
  let g = storm(['Kstorm1 S1a S2a', 'R1a R2a', 'R3a R4a'], 'fog');
  const v = E.viewFor(g, 'p1');
  assert.deepEqual(v.players.map((p) => p.cards), [null, 2, null]); assert.ok(!('left' in v.event));
  assert.deepEqual(E.viewFor(g, 'watcher').players.map((p) => p.cards), [null, null, null]);
  act(g, 1, { type: 'play', card: 'R1a' }); act(g, 2, { type: 'play', card: 'R3a' });
  assert.equal(g.lasting.left, 1);
  assert.equal(act(g, 0, { type: 'draw' }).cleared === 'fog' || g.drawn !== null, true);
  if (g.drawn) act(g, 0, { type: 'pass' });
  assert.equal(g.lasting, null); assert.deepEqual(E.viewFor(g, 'p1').players.map((p) => p.cards), [3, 1, 1]);
  g = storm(['Kstorm1 S1a S2a', 'S3a R2a', 'R3a R4a'], 'drought');
  refused(g, 1, { type: 'draw' }, /Drought/); act(g, 1, { type: 'pass' }); assert.equal(g.turn, 2);
  g = storm(['Kstorm1 S1a S2a', 'S3a R2a', 'R3a R4a'], 'mirage');
  assert.equal(E.viewFor(g, 'p1').free, true); act(g, 1, { type: 'play', card: 'S3a' }); assert.equal(g.need.c, 'S');
});

test('after a round of the table without a card, any card fits', () => {
  const g = table(['S1a', 'S2a', 'S3a', 'S4a']);
  g.stock = ['D1a', 'D2a', 'D3a', 'D4a', 'D5a'].map(c);
  for (let i = 0; i < 4; i++) act(g, i, { type: 'draw' });
  assert.equal(E.viewFor(g, 'p0').free, true); act(g, 0, { type: 'play', card: 'S1a' });
  assert.equal(E.viewFor(g, 'p1').free, false);
});

test('the round ends with the last card, whatever it is; points are counted and the lowest total wins', () => {
  const g = table(['Kstorm1', 'R1a Rtradea', 'Kburst1 S9a']);
  act(g, 0, { type: 'play', card: 'Kstorm1' });
  assert.deepEqual(g.roundResult.gains, [0, 11, 29]); assert.equal(g.phase, 'roundEnd');
  assert.equal(E.applyAction(g, 'p0', { type: 'continue' }).ok, false, 'a player cannot start the next round alone');
  g.scores = [30, 80, 95];
  E.applyAction(g, null, { type: 'continue' }); assert.equal(g.round, 2); assert.equal(g.turn, 1);
  g.hands = [['S1a'], ['R7a'], ['D9a']].map((h) => h.map(c)); g.need = { c: 'R', v: 7, k: null }; g.discard = [c('R7b')];
  act(g, 1, { type: 'play', card: 'R7a' });
  assert.equal(g.phase, 'gameOver'); assert.deepEqual(g.winners, [0]);
  assert.deepEqual(E.results(g).map((r) => [r.score, r.winner]), [[-31, true], [-80, false], [-104, false]]);
});

test('nobody sees another hand, a drawn card or the next weather', () => {
  const g = table(['S1a S2a', 'R1a R2a', 'R3a R4a'], ['fog', 'hail']);
  act(g, 0, { type: 'draw' });
  const drew = g.lastDraw.card.id;
  for (const id of ['p1', 'p2', 'watcher']) { const v = E.viewFor(g, id); assert.equal(v.myDraw, null); assert.ok(!JSON.stringify(v).includes(`"${drew}"`)); assert.equal(v.sky, 2); }
  assert.equal(E.viewFor(g, 'p0').myDraw.card.id, drew);
});

test('bot matches with 2 to 8 players: no card is lost, no hand is empty in play, and rounds end in good time', () => {
  for (const n of [2, 3, 5, 8]) {
    const lengths = [], seen = new Set();
    for (let seed = 1; seed <= 14; seed++) {
      const rng = seeded(seed * 31 + n); rng.skill = SKILLS.fair;
      const g = E.createGame(people(n), {}, rng);
      let turns = 0;
      while (g.phase !== 'gameOver') {
        if (g.phase === 'roundEnd') { lengths.push(turns); turns = 0; E.applyAction(g, null, { type: 'continue' }); continue; }
        const id = E.awaiting(g)[0], r = E.applyAction(g, id, E.botAction(g, id));
        assert.equal(r.ok, true, r.error); assert.equal(all(g), 112);
        if (g.event.weather) seen.add(g.event.weather.id);
        if (g.phase === 'playing') assert.ok(g.hands.every((h) => h.length));
        assert.ok(++turns < 1200, `${n} players: a round of ${turns} turns`);
      }
      lengths.push(turns);
      assert.equal(Math.min(...g.scores), g.scores[g.winners[0]]);
    }
    lengths.sort((a, b) => a - b);
    assert.ok(lengths[lengths.length >> 1] <= n * 18, `${n} players: half the rounds last ${lengths[lengths.length >> 1]} turns or more`);
    assert.ok(seen.size >= 14, `${n} players saw ${seen.size} kinds of weather`);
  }
});

test('one Sharp bot at a table of Easy ones wins more than its share', () => {
  const rng = seeded(8); let won = 0;
  for (let k = 0; k < 400; k++) {
    const g = E.createGame(people(2), {}, rng), sharp = k % 2;
    while (g.phase !== 'gameOver') {
      if (g.phase === 'roundEnd') { E.applyAction(g, null, { type: 'continue' }); continue; }
      const id = E.awaiting(g)[0]; rng.skill = SKILLS[id === 'p' + sharp ? 'sharp' : 'easy']; E.applyAction(g, id, E.botAction(g, id));
    }
    if (g.winners.includes(sharp)) won += 1 / g.winners.length;
  }
  assert.ok(won / 400 >= 0.57, `Sharp won ${won} of 400`);
});

test('nonsense from the network is refused, and a player\'s name never rewrites a card or the weather', () => {
  const p = plugin.create([{ id: 'p0', name: 'fog' }, { id: 'p1', name: 'storm' }], {}, seeded(5));
  for (const a of [null, 3, {}, { type: 'play' }, { type: 'play', card: 4 }, { type: 'play', card: '__proto__' }, { type: 'umbrella' }, { type: 'continue' }]) assert.equal(p.act('p0', a).ok, false);
  assert.equal(p.act('stranger', { type: 'draw' }).ok, false);
  p.scrub(['fog', 'storm'], 'Deleted player');
  assert.equal(p.view('p0').players[0].name, 'Deleted player');
  assert.ok(E.WEATHER.some((w) => w.id === 'fog'));
});

test('every special and every kind of weather has its picture, and the page knows the same weather as the engine', () => {
  const dir = path.join(__dirname, '..', 'public'), js = fs.readFileSync(path.join(dir, 'games', 'wildweather.js'), 'utf8');
  for (const k of [...E.SPECIALS, ...E.BLACK, ...E.WEATHER.map((w) => w.id)]) assert.ok(fs.existsSync(path.join(dir, 'pieces', 'weather', `${k}.webp`)), k);
  for (const w of E.WEATHER) assert.ok(js.includes(`${w.id}: ['${w.name}'`), w.id);
  for (const k of [...E.SPECIALS, ...E.BLACK]) assert.ok(js.includes(`${k}: '${E.NAMES[k]}'`), k);
});

console.log(`\n${passed} Wild Weather tests passed`);
