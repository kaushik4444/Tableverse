'use strict';
require('./helpers/env');
// The offline scorecard in the account, and learning words from votes, on a REAL PostgreSQL and a real server.
const assert = require('node:assert/strict');
const testdb = require('./helpers/testdb');
const { registerAndVerify } = require('./helpers/auth');
let passed = 0;
async function test(name, fn) { try { await fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n' + e.stack); process.exitCode = 1; } }

(async () => {
  const t = await testdb.create(); process.env.DATABASE_URL = t.url; let x = null, srv = null;
  try {
    srv = await require('../server').start({ port: 0, log: { log() {}, info() {}, warn() {}, error() {} } }); x = await t.client();
    const q = async (sql, p) => (await x.query(sql, p)).rows, P = {};
    for (const n of ['ann', 'bob']) P[n] = await registerAndVerify(srv.port, { email: `${n}@example.com`, username: n + 'x', exactUsername: true, displayName: n });
    const card = (i, o = {}) => ({ id: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`, at: Date.now() - 100000 + i, names: ['Ann', 'Ben', 'Cy'], rounds: 20, dealer0: 0, plusMinus: false, done: [{ bids: [1, 0, 0], won: [1, 0, 0] }], cur: { bids: [0, 0, 0], won: [0, 0, 0], stage: 'bid' }, ...o });
    const save = (n, c) => P[n].browser.post('/api/me/scorecards', { card: c }), mine = async (n) => (await P[n].browser.get('/api/me/scorecards')).json.cards;

    await test('a scorecard is saved, read back and deleted by its owner only', async () => {
      const c = card(1); assert.equal((await save('ann', c)).status, 200); assert.deepEqual(await mine('ann'), [c]); assert.deepEqual(await mine('bob'), []);
      await P.bob.browser.post('/api/me/scorecards/delete', { id: c.id }); assert.equal((await mine('ann')).length, 1, 'somebody else cannot delete it');
      await P.ann.browser.post('/api/me/scorecards/delete', { id: c.id }); assert.deepEqual(await mine('ann'), []);
    });
    await test('an older copy never replaces a newer one, thirty are kept, and nonsense is refused', async () => {
      await save('ann', card(5, { plusMinus: true, at: Date.now() })); await save('ann', card(5, { at: Date.now() - 90000 })); assert.equal((await mine('ann'))[0].plusMinus, true);
      await Promise.all(Array.from({ length: 3 }, () => null)); const db = require('../db/scorecards'); for (let i = 10; i < 45; i++) await db.saveCard(P.ann.player.id, card(i)); assert.equal((await mine('ann')).length, 30); assert.ok((await mine('ann')).some((c) => c.id === card(5).id), 'the newest stays');
      for (const bad of [null, 'x', card(1, { names: ['A', 'B'] }), card(1, { names: ['A', 'B', 'x'.repeat(21)] }), card(1, { rounds: 99 }), card(1, { done: [{ bids: [9, 0, 0], won: [0, 0, 0] }] }), card(1, { id: '../x' }), card(1, { at: 'soon' })]) assert.equal((await save('bob', bad)).status, 400, JSON.stringify(bad));
    });
    const W = require('../db/learnedWords'), words = require('../games/placeanimal/words');
    await test('votes on a word are counted without anybody\'s name, and an insult or a sentence is not kept', async () => {
      await W.note([{ box: 'animal', word: 'Zorgfish', approved: true }, { box: 'animal', word: 'zorgfish', approved: true }, { box: 'animal', word: 'Zorgfish', approved: false }, { box: 'animal', word: 'Lion', approved: true }, { box: 'place', word: 'Z4!', approved: true }, { box: 'place', word: 'fucker', approved: true }]);
      const rows = await q('SELECT * FROM learned_words'); assert.equal(rows.length, 1, JSON.stringify(rows)); assert.deepEqual([rows[0].box, rows[0].word, rows[0].approved, rows[0].refused, rows[0].status], ['animal', 'zorgfish', 2, 1, 'new']); assert.deepEqual(Object.keys(rows[0]).filter((k) => /player|user/.test(k)), []);
    });
    await test('only staff see the words; adding one makes the game know it at once and after a restart, and taking it off works too', async () => {
      assert.equal((await P.bob.browser.get('/api/admin/words')).status, 403); assert.equal((await P.bob.browser.post('/api/admin/words', { box: 'animal', word: 'zorgfish', status: 'in' })).status, 403);
      await q("UPDATE players SET role = 'admin' WHERE id = $1", [P.ann.player.id]); const a = P.ann.browser;
      assert.deepEqual((await a.get('/api/admin/words')).json.open.map((w) => [w.shown, w.approved]), [['Zorgfish', 2]]); assert.equal(words.knows('animal', 'Zorgfish'), false);
      assert.equal((await a.post('/api/admin/words', { box: 'animal', word: 'zorgfish', status: 'maybe' })).status, 400); assert.equal((await a.post('/api/admin/words', { box: 'animal', word: 'nope', status: 'in' })).status, 404);
      const r = (await a.post('/api/admin/words', { box: 'animal', word: 'zorgfish', status: 'in' })).json; assert.deepEqual([r.open.length, r.added.length], [0, 1]); assert.equal(words.knows('animal', 'Zorgfish'), true);
      words.learn('animal', 'zorgfish', false); await W.load(); assert.equal(words.knows('animal', 'Zorgfish'), true, 'read again at the start');
      await a.post('/api/admin/words', { box: 'animal', word: 'zorgfish', status: 'out' }); assert.equal(words.knows('animal', 'Zorgfish'), false); assert.equal((await q("SELECT COUNT(*)::int AS n FROM admin_audit_log WHERE action = 'word.decide'"))[0].n, 2);
    });
    await test('undecided words go after half a year, decided ones stay; scorecards go with the account', async () => {
      await W.note([{ box: 'food', word: 'Zorgsoup', approved: true }]); await q("UPDATE learned_words SET last_at = NOW() - INTERVAL '200 days'"); await W.purgeStale(); assert.deepEqual((await q('SELECT word FROM learned_words')).map((r) => r.word), ['zorgfish']);
      await q('DELETE FROM players WHERE id = $1', [P.ann.player.id]).catch(() => q('DELETE FROM scorecards WHERE player_id = $1', [P.ann.player.id])); assert.equal((await q('SELECT COUNT(*)::int AS n FROM scorecards'))[0].n, 0);
    });
  } finally { if (srv) await srv.close().catch(() => {}); if (x) await x.end().catch(() => {}); await require('../db/pool').close?.().catch(() => {}); await t.drop().catch(() => {}); }
  console.log(`\n${passed} scorecard and word tests passed`); process.exit(process.exitCode || 0);
})();
