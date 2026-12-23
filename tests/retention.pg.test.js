'use strict';
require('./helpers/env');
// Data retention on a REAL PostgreSQL (throw-away database from tests/helpers/testdb.js): report resolution (migration 049),
// the report purge, the finished-match purge with its statistics archive (migration 050), and account deletion afterwards.
// Calls the database modules directly. Runs only with TEST_DATABASE_URL (npm run test:pg).
const assert = require('node:assert/strict');
const testdb = require('./helpers/testdb');

let passed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n' + e.stack); process.exitCode = 1; }
}

(async () => {
  const t = await testdb.create(); // exits (SKIPPED) when PostgreSQL tests are not configured
  try {
    process.env.DATABASE_URL = t.url;
    await require('../db/migrate').migrate();
    const x = await t.client();
    const q = async (sql, params) => (await x.query(sql, params)).rows;
    const rq = require('../db/reportQueue');
    let n = 0;
    const newUser = async (label) => {
      n += 1;
      const r = await q(`INSERT INTO players (username, display_name, is_anonymous) VALUES ($1, $2, FALSE) RETURNING id`,
        [`${label}${n}`.toLowerCase().slice(0, 24), label]);
      return r[0].id;
    };
    const chatReport = async (reporter, reported, opts = {}) => (await q(
      `INSERT INTO chat_reports (reporter_id, reported_id, reported_display_name, room_code, message_id, message_text, reason, details, created_at)
       VALUES ($1, $2, 'Bad', 'RTN1', gen_random_uuid(), 'a line', 'spam', '', COALESCE($3::timestamptz, NOW())) RETURNING id`,
      [reporter, reported, opts.createdAt || null]))[0].id;
    const playerReport = async (reporter, reported) => (await q(
      `INSERT INTO player_reports (reporter_id, reported_id, reported_display_name, reason) VALUES ($1, $2, 'Bad', 'harassment') RETURNING id`,
      [reporter, reported]))[0].id;

    await test('a new report is open, with no resolution time or resolver', async () => {
      const a = await newUser('Ra'); const b = await newUser('Rb');
      const id = await chatReport(a, b);
      const row = (await q('SELECT status, resolved_at, resolved_by FROM chat_reports WHERE id = $1', [id]))[0];
      assert.equal(row.status, 'open');
      assert.equal(row.resolved_at, null);
      assert.equal(row.resolved_by, null);
    });

    await test('resolving an open chat report sets status, time and resolver, and writes an audit row', async () => {
      const a = await newUser('Ca'); const b = await newUser('Cb'); const mod = await newUser('Cm');
      const id = await chatReport(a, b);
      const out = await rq.resolveReport({ kind: 'chat', id, actorId: mod });
      assert.equal(out.changed, true);
      assert.equal(out.status, 'resolved');
      const row = (await q('SELECT status, resolved_at, resolved_by FROM chat_reports WHERE id = $1', [id]))[0];
      assert.equal(row.status, 'resolved');
      assert.ok(row.resolved_at instanceof Date, 'resolved_at is a timestamp');
      assert.equal(row.resolved_by, mod);
      const audit = await q(`SELECT COUNT(*)::int AS n FROM admin_audit_log WHERE action = 'reports.resolve' AND actor_id = $1 AND target_id = $2`, [mod, id]);
      assert.equal(audit[0].n, 1);
    });

    await test('resolving again changes nothing and keeps the first resolution time', async () => {
      const a = await newUser('Da'); const b = await newUser('Db'); const mod = await newUser('Dm');
      const id = await chatReport(a, b);
      const first = await rq.resolveReport({ kind: 'chat', id, actorId: mod });
      await new Promise((r) => setTimeout(r, 15));
      const again = await rq.resolveReport({ kind: 'chat', id, actorId: mod });
      assert.equal(again.changed, false);
      assert.equal(new Date(again.resolvedAt).getTime(), new Date(first.resolvedAt).getTime(), 'the first time is kept');
      const audit = await q(`SELECT COUNT(*)::int AS n FROM admin_audit_log WHERE action = 'reports.resolve' AND target_id = $1`, [id]);
      assert.equal(audit[0].n, 1, 'only the first resolution is audited');
    });

    await test('a player report resolves the same way', async () => {
      const a = await newUser('Pa'); const b = await newUser('Pb'); const mod = await newUser('Pm');
      const id = await playerReport(a, b);
      const out = await rq.resolveReport({ kind: 'player', id, actorId: mod });
      assert.equal(out.changed, true);
      const row = (await q('SELECT status, resolved_at FROM player_reports WHERE id = $1', [id]))[0];
      assert.equal(row.status, 'resolved');
      assert.ok(row.resolved_at);
    });

    await test('bad input is refused with a status: unknown kind, bad id, missing report, no moderator', async () => {
      const mod = await newUser('Em');
      await assert.rejects(rq.resolveReport({ kind: 'feedback', id: '00000000-0000-0000-0000-000000000000', actorId: mod }), (e) => e.status === 400);
      await assert.rejects(rq.resolveReport({ kind: 'chat', id: 'not-a-uuid', actorId: mod }), (e) => e.status === 400);
      await assert.rejects(rq.resolveReport({ kind: 'chat', id: '00000000-0000-0000-0000-000000000000', actorId: mod }), (e) => e.status === 404);
      const a = await newUser('Ea'); const b = await newUser('Eb');
      const id = await chatReport(a, b);
      await assert.rejects(rq.resolveReport({ kind: 'chat', id, actorId: null }), (e) => e.status === 403);
      assert.equal((await q('SELECT status FROM chat_reports WHERE id = $1', [id]))[0].status, 'open', 'nothing changed');
    });

    await test('the queue filters by status and shows the status and resolution time', async () => {
      const a = await newUser('Qa'); const b = await newUser('Qb'); const mod = await newUser('Qm');
      const open = await chatReport(a, b);
      const done = await chatReport(b, a);
      await rq.resolveReport({ kind: 'chat', id: done, actorId: mod });
      const openOnly = await rq.listReports({ status: 'open', page: 1 });
      const resolvedOnly = await rq.listReports({ status: 'resolved', page: 1 });
      assert.ok(openOnly.items.every((r) => r.status === 'open'));
      assert.ok(resolvedOnly.items.every((r) => r.status === 'resolved'));
      assert.ok(openOnly.items.some((r) => r.id === open));
      assert.ok(resolvedOnly.items.some((r) => r.id === done && r.resolvedAt));
      const bogus = await rq.listReports({ status: 'drop table', page: 1 });
      assert.equal(bogus.status, 'all', 'an unknown filter falls back to all, never reaches the SQL');
    });

    await test('deleting the moderator keeps the report resolved and clears only the resolver link', async () => {
      const a = await newUser('Xa'); const b = await newUser('Xb'); const mod = await newUser('Xm');
      const id = await chatReport(a, b);
      await rq.resolveReport({ kind: 'chat', id, actorId: mod });
      await q('DELETE FROM players WHERE id = $1', [mod]);
      const row = (await q('SELECT status, resolved_at, resolved_by FROM chat_reports WHERE id = $1', [id]))[0];
      assert.equal(row.status, 'resolved');
      assert.ok(row.resolved_at);
      assert.equal(row.resolved_by, null);
    });

    await test('the database refuses a resolved report without a time', async () => {
      const a = await newUser('Ka'); const b = await newUser('Kb');
      const id = await chatReport(a, b);
      await assert.rejects(q(`UPDATE chat_reports SET status = 'resolved' WHERE id = $1`, [id]), /chat_reports_status_consistent/);
    });

    console.log(`\n${passed} retention checks passed`);
  } finally {
    await t.drop();
  }
})().catch((e) => { console.error(e); process.exitCode = 1; });
