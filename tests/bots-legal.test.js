'use strict';
// Bots in every game: each game the bots play finishes, every bot move is accepted, and the shared slip helper behaves.
// Each game is played with its default options and its default seat count, from one fixed seed. Property Rivals with
// "Until one player is left" is skipped: that classic mode is allowed to run very long (its option text says so).
const assert = require('node:assert/strict');
const registry = require('../games');
const { SKILLS, BOT_OPTION, withSkill, slips, pickOne, choose } = require('../games/botSkill');

let passed = 0;
function test(name, fn) { fn(); passed++; console.log('  ok  ' + name); }

const seeded = (seed) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

test('the slip helper: each skill slips at its own rate, and an unknown skill plays as Fair', () => {
  for (const name of [...Object.keys(SKILLS), 'nonsense', undefined]) {
    const rng = withSkill(seeded(9), name), want = (SKILLS[name] || SKILLS.fair).slip;
    let hits = 0;
    for (let i = 0; i < 20000; i++) if (slips(rng)) hits++;
    assert.ok(Math.abs(hits / 20000 - want) < 0.02, `${name}: slip rate ${hits / 20000} is near ${want}`);
  }
  assert.deepEqual(BOT_OPTION.choices.map((c) => c.value), Object.keys(SKILLS));
  const list = ['a', 'b', 'c'], rng = seeded(4);
  for (let i = 0; i < 50; i++) assert.ok(list.includes(pickOne(rng, list)));
});

test('choose takes the best, and a slip takes one of the next best, never the bottom of a long list', () => {
  const list = [3, 9, 1, 7, 5, 8, 2, 6, 4, 0];
  for (const [name, s] of Object.entries(SKILLS)) {
    const rng = withSkill(seeded(21), name), seen = {};
    for (let i = 0; i < 6000; i++) { const x = choose(rng, list, (v) => v); seen[x] = (seen[x] || 0) + 1; }
    assert.ok(Math.abs(seen[9] / 6000 - (1 - s.slip)) < 0.03, `${name}: takes the best ${seen[9]} times of 6000`);
    assert.ok(Object.keys(seen).every((x) => Number(x) >= 9 - s.reach), `${name}: took ${Object.keys(seen)}`);
  }
  assert.equal(choose(() => 0, ['only'], () => 1), 'only');
});

test('at every bot skill each game finishes when only bots play its default options, and every bot move is accepted', () => {
  const seed0 = 41;
  for (const skill of Object.keys(SKILLS))
  for (const mod of registry.list()) {
    const id = mod.id;
    if (id === 'propertyrivals') continue; // "Until one player is left" can run very long by design
    const reg = registry.get(id);
    const n = reg.seats.default;
    const players = Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: `Bot ${i + 1}`, bot: true }));
    const defaults = {};
    for (const o of reg.options || []) defaults[o.key] = o.default;
    if ('bots' in defaults) defaults.bots = skill;
    let seed = seed0 + id.length;
    const rng = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x80000000;
    const g = reg.create(players, defaults, rng);
    if (id === 'fallingblocks') g.syncBots(players.map((p) => p.id)); // every seat is a bot: its blocks are dropped on the table clock
    let steps = 0;
    while (!g.isOver() && steps < 20000) {
      steps++;
      const aw = g.awaiting();
      if (!aw.length) {
        const auto = g.autoAction && g.autoAction();
        if (!auto) break;
        const r = g.act(null, auto);
        assert.ok(r && r.ok, `${id}: an automatic play was refused: ${r && r.error}`);
        continue;
      }
      for (const pid of aw) {
        if (g.isOver()) break;
        if (!g.awaiting().includes(pid)) continue;
        const action = g.botAction(pid);
        const r = g.act(pid, action);
        assert.ok(r && r.ok, `${id}: bot move ${JSON.stringify(action)} was refused: ${r && r.error}`);
      }
    }
    assert.ok(g.isOver(), `${id}: the bots did not finish a game in ${steps} steps`);
  }
});

test('a sharper bot wins more: Sharp against Easy, with the seats swapped every game', () => {
  const lines = require('../games/linegames');
  const plugins = { dotsboxes: require('../games/dotsboxes'), seabattle: require('../games/seabattle'), fourinarow: lines.find((g) => g.id === 'fourinarow') };
  for (const [id, least] of [['dotsboxes', 0.75], ['seabattle', 0.6], ['fourinarow', 0.75]]) {
    const def = plugins[id], opts = Object.fromEntries(def.options.map((o) => [o.key, o.default]));
    const rng = seeded(77), games = 100; // the plugin itself, so the skill can be switched to that of the bot whose turn it is
    let won = 0;
    for (let k = 0; k < games; k++) {
      const ids = ['a', 'b'], sharp = k % 2;
      const g = def.create(ids.map((x) => ({ id: x, name: x, bot: true })), opts, rng);
      while (!g.isOver()) {
        const who = g.awaiting()[0];
        rng.skill = SKILLS[ids.indexOf(who) === sharp ? 'sharp' : 'easy'];
        assert.ok(g.act(who, g.botAction(who)).ok, `${id}: a bot move was refused`);
      }
      const res = g.results();
      won += res[sharp].winner ? 1 : res[1 - sharp].winner ? 0 : 0.5;
    }
    assert.ok(won / games >= least, `${id}: Sharp won ${won / games} of its games against Easy`);
  }
});

console.log(`\n${passed} bot tests passed`);
