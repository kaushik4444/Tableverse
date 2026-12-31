'use strict';
// Name Place Animal Thing: writing, stop, the last seconds, approvals, points, what is secret, free text, bots, and the clock on the real server.
require('./helpers/env');
const { sessionSocket, registerAndVerify } = require('./helpers/auth');
const assert = require('node:assert/strict');
const WebSocket = require('ws');
const games = require('../games');
const e = require('../games/placeanimal/engine');
const w = require('../games/placeanimal/words');
const { SKILLS, withSkill } = require('../games/botSkill');

let passed = 0;
async function test(name, fn) { try { await fn(); passed++; console.log('  ok  ' + name); } catch (err) { console.error('FAIL  ' + name + '\n' + (err && err.stack || err)); process.exitCode = 1; } }
const seeded = (s) => () => (s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x80000000;
const make = (n = 3, opts = {}, seed = 5) => { const rng = seeded(seed), g = e.createGame(Array.from({ length: n }, (_, i) => ({ id: 'p' + i, name: 'P' + i })), opts, rng); g.letter = 'B'; return { g, rng, act: (i, a) => e.applyAction(g, 'p' + i, a, rng) }; };
const draft = (g, answers) => ({ type: 'draft', round: g.round, answers }), finish = (g, answers) => ({ type: 'finish', round: g.round, answers });
const FULL = ['Bella', 'Berlin', 'Bear', 'Bucket'];

(async () => {
  await test('every letter of the game has words for every box, and Q and X never come', () => {
    for (const box of Object.keys(w.BY_LETTER)) for (const l of w.ALL_LETTERS) assert.ok((w.BY_LETTER[box][l] || []).length, `${box} ${l}`);
    assert.ok(!w.ALL_LETTERS.includes('Q') && !w.ALL_LETTERS.includes('X'));
    const { g, rng } = make(2, { rounds: '10' }); g.letters[0] = g.letter;
    for (let k = 1; k < 10; k++) { g.phase = 'roundEnd'; e.applyAction(g, null, { type: 'continue' }, rng); assert.ok(w.EASY_LETTERS.includes(g.letter)); }
    assert.equal(new Set(g.letters).size, 10, 'no letter twice');
    for (const set of Object.keys(w.SETS)) assert.equal(w.SETS[set].boxes.length, 4);
  });

  await test('while people write, nobody sees more of the others than how many boxes are filled', () => {
    const { g, act } = make(3);
    act(1, draft(g, ['Barnaby', '', '', '']));
    for (const id of ['p0', 'p2', null]) { const v = e.viewFor(g, id); assert.ok(!JSON.stringify(v).includes('Barnaby')); assert.equal(v.sheet, null); assert.equal(v.players[1].filled, 1); }
    assert.equal(e.viewFor(g, 'p1').mine[0], 'Barnaby', 'the writer gets the draft back after a reconnect');
    act(0, finish(g, FULL)); assert.equal(g.phase, 'grace');
    assert.ok(!JSON.stringify(e.viewFor(g, 'p2')).includes('Barnaby'), 'also in the last seconds');
  });

  await test('stop needs four words with the letter; the others get their seconds; a late draft counts until the round closes', () => {
    const { g, act, rng } = make(3);
    assert.ok(act(1, finish(g, ['Bella', 'Rome', 'Bear', 'Bag'])).ok); assert.equal(g.phase, 'write', 'a wrong letter is no stop, only "that is all I have"');
    assert.deepEqual(e.awaitingSeats(g), [0, 2]);
    act(1, draft(g, ['Bella', 'Bern', 'Bear', 'Bag'])); assert.equal(g.answers[1][1], 'Bern', 'and can still be corrected');
    act(0, finish(g, FULL)); assert.equal(g.phase, 'grace'); assert.equal(g.stopper, 0);
    assert.ok(e.viewFor(g, 'p2').graceMs > 5000); assert.deepEqual(e.awaitingSeats(g), []);
    act(0, draft(g, ['Bruno', '', '', ''])); assert.equal(g.answers[0][0], 'Bella', 'who called stop has stopped');
    act(2, draft(g, ['Ben', 'Bonn', '', ''])); assert.equal(g.answers[2][1], 'Bonn');
    assert.equal(e.applyAction(g, 'p1', { type: 'close' }, rng).ok, false, 'no player closes the round');
    assert.ok(e.applyAction(g, null, { type: 'close' }, rng).ok); assert.equal(g.phase, 'check');
    assert.ok(act(2, draft(g, ['Late', '', '', ''])).ok); assert.equal(g.answers[2][0], 'Ben', 'too late changes nothing and is no error');
  });

  const toCheck = (rows, n = rows.length) => { const t = make(n); rows.forEach((r, i) => t.act(i, draft(t.g, r))); rows.forEach((_, i) => t.act(i, { type: 'endTurn' })); assert.equal(t.g.phase, 'check'); return t; };
  await test('points: 10 alone, 5 shared (whatever the case, accent, article or plural), 0 for empty or a wrong letter', () => {
    const { g, act } = toCheck([['Bella', 'Berlin', 'the Bears', 'Bag'], ['béllA', 'Bern', 'bear', ''], ['Ben', 'Rome', 'Bat', 'B']]);
    [0, 1, 2].forEach((i) => act(i, { type: 'done' }));
    assert.deepEqual(g.points, [[5, 10, 5, 10], [5, 10, 5, 0], [10, 0, 10, 0]]);
    assert.deepEqual(g.seats.map((s) => s.total), [30, 20, 20]);
  });

  await test('an unknown answer stands only when more than half of the others approve it, and an approval can be taken back', () => {
    const { g, act } = toCheck([['Bzorg', '', '', ''], ['Bzorg', '', '', ''], ['Ben', '', '', ''], ['Bob', '', '', '']]);
    assert.equal(act(0, { type: 'approve', seat: 0, box: 0 }).ok, false, 'not your own');
    assert.equal(act(1, { type: 'approve', seat: 0, box: 1 }).ok, false, 'an empty box is nothing already');
    for (const bad of [{ seat: 9, box: 0 }, { seat: 0, box: 9 }, { seat: 'x', box: 0 }]) assert.equal(act(1, { type: 'approve', ...bad }).ok, false);
    assert.equal(e.viewFor(g, null).sheet[0][0].fault, 'out', 'nobody has approved it yet');
    act(2, { type: 'approve', seat: 0, box: 0 }); assert.equal(e.viewFor(g, null).sheet[0][0].fault, 'out', 'one of three is not enough');
    act(3, { type: 'approve', seat: 0, box: 0 }); assert.equal(e.viewFor(g, null).sheet[0][0].fault, null, 'two of three approve it');
    act(3, { type: 'approve', seat: 0, box: 0 }); assert.equal(e.viewFor(g, null).sheet[0][0].fault, 'out', 'an approval can be taken back');
    act(3, { type: 'approve', seat: 0, box: 0 });
    [0, 1, 2, 3].forEach((i) => act(i, { type: 'done' }));
    // A vote is about the word: seat 1 wrote the same "Bzorg", so the two approvals count for it as well and they share the points.
    // "Bob" is on the list. Nobody can approve their own word that way.
    assert.deepEqual(g.points.map((r) => r[0]), [5, 5, 10, 10]);
    assert.deepEqual(e.viewFor(g, null).sheet[1][0].by, [2, 3], 'and the table can see who voted');
  });

  await test('at a table of two, a word the game knows stands and an unknown one needs the other player to approve it', () => {
    const { g, act } = toCheck([['Bella', 'Bzorgland', '', ''], ['', '', '', '']]);
    const before = e.viewFor(g, null).sheet[0];
    assert.equal(before[0].fault, null); assert.equal(before[0].known, true); assert.equal(before[1].fault, 'out', 'nobody approved it');
    assert.equal(act(1, { type: 'approve', seat: 0, box: 0 }).ok, false, 'a word the game knows needs no approval');
    assert.equal(act(1, { type: 'approve', seat: 0, box: 1 }).ok, true);
    assert.equal(e.viewFor(g, null).sheet[0][1].fault, null, 'the one other player approved it');
  });

  await test('one vote counts for everybody who wrote the word, never for the voter, and is taken back for all of them', () => {
    const { g, act } = toCheck([['Bzorg', '', '', ''], ['bzorg', '', '', ''], ['', '', '', '']]), by = () => e.viewFor(g, 'p2').sheet.map((r) => r[0].by);
    act(0, { type: 'approve', seat: 1, box: 0 }); assert.deepEqual(by(), [[], [0], []], 'seat 0 wrote it too: no vote for the own copy');
    act(2, { type: 'approve', seat: 0, box: 0 }); assert.deepEqual(by(), [[2], [0, 2], []]);
    act(2, { type: 'approve', seat: 1, box: 0 }); assert.deepEqual(by(), [[], [0], []]);
  });

  await test('voting has five minutes whatever the time to write is, and a rematch is another game', () => {
    for (const [timeLimit, s] of [['30', 30], ['90', 90], ['120', 120]]) {
      const def = games.get('placeanimal').create([{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }], { timeLimit }, seeded(3));
      assert.equal(def.turnTimeFactor(), 1); def.act('a', { type: 'endTurn' }); def.act('b', { type: 'endTurn' });
      assert.equal(def.view('a').phase, 'check'); assert.equal(Math.round(def.turnTimeFactor() * s), 300);
    }
    const key = () => games.get('placeanimal').create([{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }], {}, seeded(3)).view('a').key;
    assert.match(key(), /^[0-9a-f]{8}$/); assert.notEqual(key(), key());
  });

  await test('words people voted on are handed over once, without who wrote or approved them; bots, known words and full names are not', () => {
    const def = games.get('placeanimal').create([{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }, { id: 'c', name: 'C', bot: true }], {}, seeded(3)), L = def.view('a').letter, low = L.toLowerCase();
    def.act('a', { type: 'draft', round: 1, answers: [`${L}zorg Smith`, `${L}zorgia`, `${L}zorgfish`, `${L}4!`] }); def.act('c', { type: 'draft', round: 1, answers: ['', `${L}qqbot`, '', ''] });
    for (const id of ['a', 'b', 'c']) def.act(id, { type: 'endTurn' });
    def.act('b', { type: 'approve', seat: 0, box: 0 }); def.act('b', { type: 'approve', seat: 0, box: 1 }); def.act('c', { type: 'approve', seat: 0, box: 1 });
    assert.deepEqual(def.takeWords(), []); for (const id of ['a', 'b', 'c']) def.act(id, { type: 'done' });
    assert.deepEqual(def.takeWords(), [{ box: 'place', word: `${L}zorgia`, approved: true }, { box: 'animal', word: `${L}zorgfish`, approved: false }]); assert.deepEqual(def.takeWords(), []);
    assert.equal(w.knows('place', `${low}zorgia`), false); w.learn('place', `${L}zorgia`); assert.equal(w.knows('place', `${low}zorgia`), true); w.learn('place', `${L}zorgia`, false); assert.equal(w.knows('place', `${L}zorgia`), false);
  });

  await test('the longer list knows everyday answers, every one of them starts with a letter, and no box has almost nothing for a letter', () => {
    for (const [box, list] of Object.entries({ name: 'Kaushik Priyanka Charlotte Mohammed Zoya', place: 'Hyderabad Bengaluru London Kerala Zurich', animal: 'Hummingbird Pigeon Tortoise Mosquito Zebra', thing: 'Toothbrush Bicycle Umbrella Scooter Television', food: 'Biryani Paneer Spaghetti Dosa', job: 'Policeman Cook' })) for (const x of list.split(' ')) assert.ok(w.knows(box, x), `${box}: ${x}`);
    for (const [box, list] of Object.entries(require('../games/placeanimal/more-words'))) for (const x of list.trim().split(/\s+/)) assert.match(x, /^\p{Lu}[\p{L}\d_-]+$/u, `${box}: ${x}`);
  });

  await test('free text is one short, visible line; anything that is not text is refused or empty', () => {
    assert.equal(e.clean('  a\u0000b\n\tc\u202Ed\u200b  e'), 'a b c d e');
    assert.equal([...e.clean('🐻'.repeat(99))].length, e.MAX); assert.equal(e.clean({}), ''); assert.equal(e.clean(null), '');
    assert.ok(e.clean('b' + '\u0301'.repeat(500)).length < 6, 'no towers of accents');
    const { g, act } = make(2);
    for (const answers of [null, 'x', [], ['a'], Array(9).fill('b')]) assert.equal(act(0, draft(g, answers)).ok, false);
    assert.ok(act(0, draft(g, [1, {}, null, 'Bag'])).ok); assert.deepEqual(g.answers[0], ['', '', '', 'Bag']);
    assert.ok(act(0, { ...draft(g, FULL), round: 9 }).ok); assert.equal(g.answers[0][0], '', 'a draft of another round is not used');
  });

  await test('a deleted person\'s name leaves the answers and the seats', () => {
    const def = games.get('placeanimal').create([{ id: 'a', name: 'Bertram' }, { id: 'b', name: 'Bo' }], {}, seeded(3));
    def.act('b', { type: 'draft', round: 1, answers: ['Bertram', '', '', ''] });
    def.scrub(['Bertram'], 'Deleted player');
    assert.ok(!JSON.stringify([def.view('b'), def.view('a')]).includes('Bertram'));
  });

  await test('bots: gaps by skill, only words with the letter, and they approve only plausible words, never ones from another box', () => {
    const gaps = {};
    for (const skill of Object.keys(SKILLS)) {
      let empty = 0, all = 0;
      for (let s = 1; s < 40; s++) {
        const rng = withSkill(seeded(s), skill), g = e.createGame([{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }], { letters: 'all', boxes: Object.keys(w.SETS)[s % 4] }, rng);
        for (let k = 0; g.phase === 'write' && k < 40; k++) { const i = e.awaitingSeats(g)[0], id = g.seats[i].id, r = e.applyAction(g, id, e.botAction(g, id, rng), rng); assert.ok(r.ok, r.error); if (g.phase !== 'write') break; }
        for (const a of g.answers[0]) { all++; if (!a) empty++; else assert.equal(w.plain(a)[0].toUpperCase(), g.letter, a); }
      }
      gaps[skill] = empty / all;
    }
    assert.ok(gaps.easy > gaps.fair && gaps.fair > gaps.sharp, JSON.stringify(gaps));
    assert.ok(e.looksWrong('animal', 'Berlin')); assert.ok(e.looksWrong('place', 'bbbbb')); assert.ok(e.looksWrong('name', 'Bcdfgh'));
    assert.ok(!e.looksWrong('animal', 'Bears')); assert.ok(!e.looksWrong('place', 'Bielefeld'), 'a word it does not know gets the benefit of the doubt');
    const t = toCheck([['', '', 'Berlin', ''], ['', '', '', ''], ['', '', '', '']]), sharp = withSkill(seeded(1), 'sharp');
    for (let k = 0; k < 9 && t.g.phase === 'check'; k++) { const i = e.awaitingSeats(t.g).find((x) => x) ?? 0; e.applyAction(t.g, 'p' + i, i ? e.botAction(t.g, 'p' + i, sharp) : { type: 'done' }, sharp); }
    assert.equal(t.g.points[0][2], 0);
  });

  await test('a pause moves the bots\' plans and the last seconds on', () => {
    const def = games.get('placeanimal').create([{ id: 'a', name: 'A' }, { id: 'b', name: 'B', bot: true }], {}, seeded(3));
    const before = def.botDelayMs('b'), now = Date.now();
    def.pauseClock(now - 60000); def.resumeClock(now);
    assert.ok(def.botDelayMs('b') > before + 50000);
  });

  await test('the highest total wins, and equal totals share it', () => {
    const { g, act, rng } = make(3, { rounds: '3' });
    for (let r = 0; r < 3; r++) { g.letter = 'B'; act(0, draft(g, ['Bella', '', '', ''])); act(1, draft(g, ['Ben', '', '', ''])); [0, 1, 2].forEach((i) => act(i, { type: 'endTurn' })); [0, 1, 2].forEach((i) => act(i, { type: 'done' })); if (r < 2) e.applyAction(g, null, { type: 'continue' }, rng); }
    assert.equal(g.phase, 'gameOver'); assert.deepEqual(e.results(g), [{ score: 30, winner: true }, { score: 30, winner: true }, { score: 0, winner: false }]);
  });

  // ------------------------------------------------------------------ the real server
  const { start } = require('../server');
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (fn, label, ms = 20000) => { const t0 = Date.now(); for (;;) { const v = fn(); if (v) return v; if (Date.now() - t0 > ms) throw new Error('timeout: ' + label); await sleep(15); } };
  const connect = (port, token) => { const c = { chats: [], notices: [], errors: [], ws: new WebSocket(`ws://127.0.0.1:${port}/ws`, sessionSocket(token)) }; c.send = (m) => c.ws.send(JSON.stringify(m)); c.act = (action) => c.send({ t: 'act', action }); c.ws.on('open', () => c.send({ t: 'hello' })); c.ws.on('message', (raw) => { const m = JSON.parse(raw); if (m.t === 'welcome') c.id = m.id; if (m.t === 'state') { c.room = m.room; c.view = m.view; } if (m.t === 'chat') c.chats.push(m.m.text); if (m.t === 'notice') c.notices.push(m.text); if (m.t === 'error') c.errors.push(m.message); }); return c; };
  const srv = await start({ port: 0, trustProxy: false, botDelay: [0, 3], autoAdvanceMs: 20, trickPauseMs: 0, forcedMs: 0, timeScale: 0.12, absentMs: 150, dropGraceMs: 60000, maxMessageBytes: 1 << 20 });
  require('./helpers/openGuestFeatures')();
  try {
    await test('on the server: a dropped person finds the draft again, nobody writes for them, and time up keeps what is written without a warning', async () => {
      const token = async (n) => (await registerAndVerify(srv.port, { email: `${n}@pa.test.local`, displayName: n, password: 'TestPass123!' })).token;
      const ta = await token('Ann'), tb = await token('Ben');
      const a = connect(srv.port, ta); let b = connect(srv.port, tb);
      await until(() => a.id && b.id, 'welcome');
      a.send({ t: 'create', gameId: 'placeanimal', visibility: 'public' }); await until(() => a.room, 'table'); a.send({ t: 'setSeats', seats: 2 }); await until(() => a.room.seats === 2, 'two seats');
      b.send({ t: 'join', code: a.room.code }); await until(() => b.room, 'joined');
      a.send({ t: 'start' }); await until(() => a.view && b.view && a.room.gate, 'started'); a.send({ t: 'ready' }); b.send({ t: 'ready' }); await until(() => a.room.gate === null, 'open');
      b.act({ type: 'draft', round: 1, answers: ['Halfway', '', '', ''] }); await until(() => a.view.players[1].filled === 1, 'progress is seen');
      b.ws.close(); await until(() => a.view.players[1].done, 'the absent seat is waited for no longer');
      assert.equal(a.view.players[1].filled, 1, 'no bot words in the boxes of a person');
      b = connect(srv.port, tb); await until(() => b.view && b.view.mine, 'back at the table');
      assert.equal(b.view.mine[0], 'Halfway');
      a.act({ type: 'draft', round: 1, answers: ['Something', '', '', ''] });
      const said = a.chats.length;
      await until(() => a.view.phase === 'check', 'the time runs out');
      assert.equal(a.view.sheet[0][0].text, 'Something');
      assert.ok(!a.chats.slice(said).some((t) => /Ann ran out of time/.test(t)), 'no warning for somebody who took part');
      assert.deepEqual(a.errors, []);
      a.ws.close(); b.ws.close();
    });
  } finally { await srv.close(); }
  console.log(`\n${passed} Name Place Animal Thing tests passed`);
  process.exit(process.exitCode || 0);
})();
