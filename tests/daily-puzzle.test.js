'use strict';
// The daily puzzle: the same grid for everybody, a clock and lives that leaving does not reset, streaks, and no way in for others.
require('./helpers/env');
const assert = require('node:assert/strict');
const WebSocket = require('ws');
const { Browser, sessionSocket } = require('./helpers/auth');
const daily = require('../lib/dailyPuzzle');
const sudoku = require('../games/sudoku');
const { start } = require('../server');

let failed = 0;
const test = async (name, fn) => { try { await fn(); console.log('  ok  ' + name); } catch (e) { failed++; console.error('FAIL  ' + name + '\n' + e.stack); } };
const guard = setTimeout(() => { console.error('FAIL daily-puzzle test timed out'); process.exit(1); }, 60000);

(async () => {
  await test('a day has one puzzle: the same numbers each time, other numbers on another day', () => {
    const grid = (day, id) => sudoku.create([{ id, name: id }], { difficulty: daily.puzzleOf(day).difficulty }, daily.rngOf(day)).view(id).puzzle;
    assert.deepEqual(grid('2027-01-05', 'a'), grid('2027-01-05', 'b'));
    assert.notDeepEqual(grid('2027-01-05', 'a'), grid('2027-01-06', 'a'));
    assert.deepEqual(daily.puzzleOf('2026-12-28'), { day: '2026-12-28', number: 1, difficulty: 'easy' }, 'Monday is easy');
    assert.deepEqual(daily.puzzleOf('2027-01-03'), { day: '2027-01-03', number: 7, difficulty: 'hard' }, 'Sunday is hard');
  });
  await test('streaks: today may still be open, a missed day ends the run, the best run is kept', () => {
    const s = (...d) => daily.streaksOf(d, '2027-01-10');
    assert.deepEqual(s(), { current: 0, best: 0 });
    assert.deepEqual(s('2027-01-09', '2027-01-08'), { current: 2, best: 2 });
    assert.deepEqual(s('2027-01-10', '2027-01-09'), { current: 2, best: 2 });
    assert.deepEqual(s('2027-01-08', '2027-01-07', '2027-01-06', '2027-01-10'), { current: 1, best: 3 });
  });

  const srv = await start({ port: 0, env: { ...process.env, GUEST_PLAY_ENABLED: 'true' }, log: { log() {}, info() {}, warn() {}, error() {} } });
  const person = async (name) => {
    const b = new Browser(srv.port); await b.csrf(); await b.must('/api/auth/guest', { displayName: name });
    const o = { b, msgs: [], ws: new WebSocket(`ws://127.0.0.1:${srv.port}/ws`, sessionSocket(b.cookies.get('ct_session'))) };
    o.send = (m) => o.ws.send(JSON.stringify(m));
    o.last = (t) => o.msgs.filter((m) => m.t === t).pop();
    o.until = async (fn) => { const end = Date.now() + 5000; while (Date.now() < end) { const v = fn(); if (v) return v; await new Promise((r) => setTimeout(r, 15)); } throw new Error('waited too long; last: ' + JSON.stringify(o.msgs.slice(-2)).slice(0, 400)); };
    o.ws.on('message', (d) => o.msgs.push(JSON.parse(d))); await new Promise((r) => o.ws.on('open', r)); o.send({ t: 'hello' }); await o.until(() => o.last('welcome'));
    return o;
  };
  const playing = (o) => o.until(() => { const s = o.last('state'); return s && s.view && s.view.phase === 'playing' && s; });
  try {
    const ann = await person('Ann'), bob = await person('Bob');
    let first;
    await test('it opens as a running one-seat table with the date’s grid, straight away', async () => {
      ann.send({ t: 'daily' }); bob.send({ t: 'daily' });
      first = await playing(ann); const other = await playing(bob);
      assert.deepEqual(first.room.daily, daily.puzzleOf(first.room.daily.day));
      assert.deepEqual([first.room.seats, first.room.visibility, first.room.status, first.room.gate && first.room.gate.on], [1, 'private', 'playing', other.room.gate && other.room.gate.on]);
      assert.deepEqual(first.view.puzzle, other.view.puzzle);
      assert.deepEqual([first.view.hints, first.view.by, first.view.notes.length], [0, null, 81], 'no hints for anybody, your own grid, and notes');
      assert.equal(ann.msgs.some((m) => m.t === 'state' && m.room && m.room.status === 'lobby'), false, 'no lobby flashes by');
    });
    await test('nobody else can sit down at it or watch it, and it is not in the list of open tables', async () => {
      const cat = await person('Cat');
      cat.send({ t: 'join', code: first.room.code, name: 'Cat', spectate: true });
      await cat.until(() => cat.last('error'));
      assert.equal(cat.last('state'), undefined);
      assert.deepEqual((await (await fetch(`http://127.0.0.1:${srv.port}/api/games`)).json()).tables, []);
      cat.ws.close();
    });
    const answer = sudoku.create([{ id: 'x', name: 'x' }], { difficulty: daily.puzzleOf().difficulty }, daily.rngOf(first.room.daily.day)); answer.endEarly();
    const solution = answer.view('x').solution;
    const empties = first.view.puzzle.map((v, k) => (v ? -1 : k)).filter((k) => k >= 0);
    const place = (o, k, v) => o.send({ t: 'act', action: { type: 'place', r: Math.floor(k / 9), c: k % 9, v } });
    await test('leaving keeps the grid, the lives and the clock', async () => {
      place(ann, empties[0], solution[empties[0]]); place(ann, empties[1], (solution[empties[1]] % 9) + 1);
      await ann.until(() => ann.last('state').view.mistakes === 1);
      ann.msgs.length = 0; ann.send({ t: 'leave', endGame: true }); await ann.until(() => ann.last('left'));
      assert.equal(ann.last('left') && ann.msgs.some((m) => m.t === 'notice'), false);
      ann.send({ t: 'daily' });
      const s = await playing(ann);
      assert.equal(s.view.mistakes, 1); assert.equal(s.view.board[empties[0]], solution[empties[0]]);
    });
    await test('solving it ends the day’s puzzle; the result is told to the player', async () => {
      for (const k of empties.slice(1)) { place(ann, k, solution[k]); await ann.until(() => { const v = ann.last('state').view; return v.phase === 'gameOver' || v.board[k] === solution[k]; }); await new Promise((r) => setTimeout(r, 25)); }
      const d = (await ann.until(() => ann.last('daily'))).daily;
      assert.deepEqual([d.day, d.mine.solved, d.mine.mistakes], [first.room.daily.day, true, 1]);
      assert.ok(d.mine.seconds >= 0);
    });
    await test('another round at that table is an ordinary Sudoku', async () => {
      ann.send({ t: 'rematch' });
      const s = await ann.until(() => { const x = ann.last('state'); return x.room.status === 'lobby' && x; });
      assert.equal(s.room.daily, undefined);
    });
    await test('GET /api/me/daily needs a session; the public list names the puzzle of the day', async () => {
      assert.equal((await fetch(`http://127.0.0.1:${srv.port}/api/me/daily`)).status, 401);
      assert.deepEqual((await (await fetch(`http://127.0.0.1:${srv.port}/api/games`)).json()).daily, daily.puzzleOf());
    });
    ann.ws.close(); bob.ws.close();
  } finally { await srv.close(); clearTimeout(guard); }
  console.log(failed ? `${failed} failed` : 'daily puzzle: all passed');
  process.exit(failed ? 1 : 0);
})();
