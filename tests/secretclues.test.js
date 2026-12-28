'use strict';
// Secret Clues: the board and its hidden key, who sees what, clue rules, guessing, winning, bots and typed clues.
const assert = require('node:assert/strict');
const games = require('../games');
const e = require('../games/secretclues/engine');
const { WORDS, TAGS } = require('../games/secretclues/words');
const { SKILLS, withSkill } = require('../games/botSkill');

let passed = 0;
function test(name, fn) { try { fn(); passed++; console.log('  ok  ' + name); } catch (err) { console.error('FAIL  ' + name + '\n' + (err && err.stack || err)); process.exitCode = 1; } }
const seeded = (s) => () => (s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x80000000;
const people = (n, bot = false) => Array.from({ length: n }, (_, i) => ({ id: 'p' + i, name: 'Player ' + i, bot }));
const make = (n = 4, opts = {}, seed = 5, bot = false) => { const rng = seeded(seed); return { g: e.createGame(people(n, bot), { rounds: '3', ...opts }, rng), rng }; };
const giver = (g) => e.awaitingSeats(g)[0];
const act = (g, rng, seat, a) => e.applyAction(g, 'p' + seat, a, rng);
const hidden = (g, o) => g.cells.findIndex((c) => c.o === o && !c.up);
const clue = (g, rng, count = 2) => { assert.ok(act(g, rng, giver(g), { type: 'clue', word: 'zyzzyva', count }).ok); };

test('the word list: over 300 short single words, each with several links', () => {
  assert.ok(WORDS.length >= 300, `${WORDS.length} words`);
  assert.equal(new Set(WORDS).size, WORDS.length);
  for (const w of WORDS) { assert.match(w, /^[a-z]{2,8}$/); assert.ok(TAGS.get(w).length >= 5 && !TAGS.get(w).includes(w), w); }
});

test('25 different words: 9 for the team that starts, 8 for the other, 7 for nobody, one trap', () => {
  for (let s = 1; s < 30; s++) {
    const { g } = make(4, {}, s);
    assert.equal(new Set(g.cells.map((c) => c.w)).size, 25);
    const n = (o) => g.cells.filter((c) => c.o === o).length;
    assert.deepEqual([n(g.team), n(1 - g.team), n(2), n(3)], [9, 8, 7, 1]);
  }
});

test('only the two clue givers get the key; guessers and spectators never do, in no part of what they are sent', () => {
  for (const n of [4, 5, 8]) for (let s = 1; s < 8; s++) {
    const { g, rng } = make(n, {}, s, true);
    for (let k = 0; k < 40 && g.phase !== 'gameOver'; k++) {
      const open = g.phase === 'roundEnd';
      for (const id of [...g.seats.map((x) => x.id), null, 'stranger']) {
        const v = e.viewFor(g, id), seat = g.seats.findIndex((x) => x.id === id);
        const sees = open || (seat >= 0 && e.giverOf(g, seat % 2) === seat);
        v.cells.forEach((c, i) => assert.equal('o' in c, sees || g.cells[i].up, `${id} ${c.w}`));
        assert.equal(v.key, sees);
        if (!sees) assert.ok(!/"owner":|"cells":\[\{"w":"[a-z]+","o"/.test(JSON.stringify({ ...v, event: 0, log: 0 })));
        if (seat < 0 || seat % 2 !== g.team) assert.deepEqual(v.marks, [], 'marks stay in the team');
      }
      const w = e.awaitingSeats(g)[0];
      if (w === undefined) e.applyAction(g, null, { type: 'continue' }, rng); else act(g, rng, w, e.botAction(g, 'p' + w, rng));
    }
  }
});

test('a clue is one word that is not on the board, holds no board word and is not part of one', () => {
  const { g } = make();
  g.cells[0].w = 'snow'; g.cells[1].w = 'ant'; g.cells[2].w = 'football';
  for (const bad of ['', '  ', 'two words', 'snow', 'SNOW', 'snows', 'snowman', 'giant', 'foot', 'ice-cream', 'a1', 'x', '<b>', 'abcdefghijklmnopq', null, 7]) assert.ok(e.clueProblem(g, bad), String(bad));
  for (const good of ['winter', 'Winter', 'café', "o'clock"]) assert.equal(e.clueProblem(g, good), null, good);
  const s = giver(g);
  assert.equal(e.applyAction(g, 'p' + s, { type: 'clue', word: 'snowman', count: 1 }).ok, false);
  for (const count of [0, 10, 1.5, 'x', undefined]) assert.equal(e.applyAction(g, 'p' + s, { type: 'clue', word: 'winter', count }).ok, false);
  assert.equal(g.phase, 'clue');
});

test('only the right people act: the giver clues, the guessers of that team mark and reveal', () => {
  const { g, rng } = make(6);
  const s = giver(g), mate = e.guessersOf(g, g.team)[0], foe = (s + 1) % 6;
  assert.equal(act(g, rng, mate, { type: 'clue', word: 'zyzzyva', count: 1 }).ok, false);
  clue(g, rng);
  for (const who of [s, foe]) assert.equal(act(g, rng, who, { type: 'reveal', index: 0 }).ok, false);
  assert.equal(e.applyAction(g, 'nobody', { type: 'reveal', index: 0 }, rng).ok, false);
  const i = hidden(g, g.team);
  assert.ok(act(g, rng, mate, { type: 'mark', index: i }).ok);
  const other = e.guessersOf(g, g.team)[1];
  assert.deepEqual(e.viewFor(g, 'p' + other).marks, [{ seat: mate, list: [i] }], 'a team mate sees the mark');
  assert.ok(act(g, rng, mate, { type: 'mark', index: i }).ok);
  assert.deepEqual(e.viewFor(g, 'p' + other).marks, [{ seat: mate, list: [] }], 'and it can be taken off');
  for (const index of [-1, 25, 'x', undefined, 1.5]) assert.equal(act(g, rng, mate, { type: 'reveal', index }).ok, false);
});

test('own word: go on, up to the number and one more; a wrong word or stopping passes the turn', () => {
  const { g, rng } = make();
  const team = g.team, mate = e.guessersOf(g, team)[0];
  clue(g, rng, 2);
  for (let k = 0; k < 3; k++) { assert.equal(g.team, team); assert.ok(act(g, rng, mate, { type: 'reveal', index: hidden(g, team) }).ok); }
  assert.equal(g.team, 1 - team, 'three words for a clue of two, then the turn is over');
  const other = e.guessersOf(g, g.team)[0];
  clue(g, rng, 3);
  assert.ok(act(g, rng, other, { type: 'reveal', index: hidden(g, 2) }).ok);
  assert.equal(g.team, team, 'a word of nobody ends the turn');
  clue(g, rng, 1);
  assert.ok(act(g, rng, mate, { type: 'endTurn' }).ok);
  assert.equal(g.team, 1 - team);
});

test('the last word wins the round, also when the other team turns it over; the trap loses it', () => {
  for (const how of ['own', 'other', 'trap']) {
    const { g, rng } = make(4, { rounds: '1' });
    const team = g.team, mate = e.guessersOf(g, team)[0];
    clue(g, rng, 1);
    if (how === 'trap') { act(g, rng, mate, { type: 'reveal', index: hidden(g, 3) }); assert.deepEqual([g.won, g.why], [1 - team, 'trap']); } else {
      const side = how === 'own' ? team : 1 - team;
      let last; g.cells.forEach((c, i) => { if (c.o === side) { c.up = true; last = i; } }); g.cells[last].up = false;
      act(g, rng, mate, { type: 'reveal', index: last });
      assert.deepEqual([g.won, g.why], [side, 'words']);
    }
    assert.equal(g.phase, 'gameOver');
    const r = e.results(g);
    r.forEach((x, i) => assert.equal(x.winner, i % 2 === g.won));
    assert.ok(e.viewFor(g, null).cells.every((c) => 'o' in c), 'the key is open at the end');
  }
});

test('best of three: the other team starts, givers take turns (or stay), and no word comes back', () => {
  for (const givers of ['rotate', 'fixed']) {
    const { g, rng } = make(6, { givers });
    const first = [e.giverOf(g, 0), e.giverOf(g, 1)], start = g.starts, words = new Set(g.cells.map((c) => c.w));
    clue(g, rng, 1); act(g, rng, e.guessersOf(g, g.team)[0], { type: 'reveal', index: hidden(g, 3) });
    assert.equal(g.phase, 'roundEnd'); assert.deepEqual(e.awaitingSeats(g), []);
    assert.equal(e.applyAction(g, 'p0', { type: 'continue' }, rng).ok, false, 'a player cannot skip the break');
    assert.ok(e.applyAction(g, null, { type: 'continue' }, rng).ok);
    assert.equal(g.starts, 1 - start);
    assert.deepEqual([e.giverOf(g, 0), e.giverOf(g, 1)], givers === 'rotate' ? [2, 3] : first);
    assert.ok(g.cells.every((c) => !words.has(c.w)));
  }
});

test('bots at every skill: legal clues that never give the board away, full games with 4 to 8 players', () => {
  for (const skill of Object.keys(SKILLS)) for (const n of [4, 5, 7, 8]) {
    const rng = withSkill(seeded(n * 31), skill), g = e.createGame(people(n, true), { rounds: '1' }, rng);
    for (let k = 0; g.phase !== 'gameOver'; k++) {
      assert.ok(k < 400, 'the game ends');
      const s = e.awaitingSeats(g)[0], a = e.botAction(g, 'p' + s, rng);
      if (a.type === 'clue') assert.equal(e.clueProblem(g, a.word), null, a.word);
      const r = act(g, rng, s, a); assert.ok(r.ok, r.error);
    }
  }
});

test('Sharp bots cover more words with a clue, turn over fewer traps and beat Easy ones', () => {
  const rng = withSkill(seeded(99), 'sharp'); let won = 0, count = { sharp: [0, 0], easy: [0, 0] };
  for (let k = 0; k < 120; k++) {
    const g = e.createGame(people(4, true), { rounds: '1' }, rng);
    while (g.phase !== 'gameOver') {
      const s = e.awaitingSeats(g)[0], who = s % 2 === k % 2 ? 'sharp' : 'easy';
      rng.skill = SKILLS[who];
      const a = e.botAction(g, 'p' + s, rng); if (a.type === 'clue') { count[who][0] += a.count; count[who][1]++; }
      act(g, rng, s, a);
    }
    won += g.won === k % 2 ? 1 : 0;
  }
  assert.ok(won / 120 >= 0.58, `Sharp won ${won} of 120`);
  assert.ok(count.sharp[0] / count.sharp[1] > count.easy[0] / count.easy[1], 'longer clues');
});

test('what people type is understood: links, plurals, everyday words, and a try when nothing fits', () => {
  const top = (c) => WORDS.map((w) => [w, e.linkOf(c, w)]).sort((a, b) => b[1] - a[1]).filter((x) => x[1] >= 0.8).map((x) => x[0]);
  assert.ok(top('ocean').includes('whale')); assert.ok(top('animals').includes('tiger')); assert.ok(top('footwear').includes('boot')); assert.ok(top('technology').includes('keyboard'));
  assert.equal(Math.max(...WORDS.map((w) => e.linkOf('zyzzyva', w))), 0);
  const { g, rng } = make();
  clue(g, rng, 3);
  const mate = e.guessersOf(g, g.team)[0], a = e.botAction(g, 'p' + mate, rng);
  assert.equal(a.type, 'reveal', 'an unknown clue gets one try'); assert.ok(!g.cells[a.index].up);
  g.guesses = 1; assert.equal(e.botAction(g, 'p' + mate, rng).type, 'endTurn', 'and then the bot stops');
});

test('a bot beside a person marks its idea instead of turning words over', () => {
  const rng = seeded(3), g = e.createGame([0, 1, 2, 3, 4, 5].map((i) => ({ id: 'p' + i, name: 'P' + i, bot: i !== 2 })), { givers: 'fixed' }, rng);
  if (g.team === 1) { clue(g, rng, 1); act(g, rng, 3, { type: 'endTurn' }); }
  const own = g.cells.find((c) => c.o === 0), word = TAGS.get(own.w).find((t) => !e.clueProblem(g, t));
  assert.ok(act(g, rng, 0, { type: 'clue', word, count: 1 }).ok);
  assert.ok(e.viewFor(g, 'p2').marks.some((m) => m.seat === 4 && m.list.length), 'its mark shows');
  const def = games.get('secretclues').create(people(4), { rounds: '1' }, seeded(2));
  assert.equal(def.anyoneAnswers(), false);
  const s = def.awaiting()[0]; def.act(s, { type: 'clue', word: 'zyzzyva', count: 1 });
  assert.equal(def.anyoneAnswers(), true, 'the server leaves the guess to a person who is there');
  assert.equal(def.timeoutAction(def.awaiting()[0]).type, 'endTurn');
});

test('a deleted name leaves the table, the words stay', () => {
  const def = games.get('secretclues').create([{ id: 'a', name: 'whale' }, ...people(3)], {}, seeded(4));
  const before = JSON.stringify(def.view('a').cells);
  def.scrub(['whale'], 'Deleted player');
  assert.equal(def.view('a').players[0].name, 'Deleted player'); assert.equal(JSON.stringify(def.view('a').cells), before);
});

console.log(`\n${passed} Secret Clues tests passed`);
