'use strict';
/**
 * Report queue for the admin console (staff only). It lists chat reports and player reports (from a card) together, and
 * lets a moderator mark a report resolved. Resolving starts the report's retention period (db/retention.js).
 *
 * Shows each report with what a moderator needs to triage it: the reason, the message copy kept with a chat report (up to
 * 200 characters; player reports have none), the room, when it was made, whether it is open or resolved and when it was
 * resolved, the reporter's and the reported account's usernames, whether the reported account is suspended, and how often
 * that account has been reported (all time and in the last 30 days).
 * No e-mail address, network address, token or display-name history is selected. Opening the queue is written to the audit
 * log ("reports.view") in the same transaction as the read; the audit row holds no report content.
 *
 * Severity is a fixed mapping from the reason, so the queue can be sorted by urgency without reading the message text.
 */
const db = require('./pool');

const PAGE = 25;
const RECENT_DAYS = 30;
// Fixed by reason. Threats and sexual content come first; spam and other reasons last.
const SEVERITY = { threats: 'high', sexual: 'high', harassment: 'medium', hate: 'medium', spam: 'low', other: 'low' };
const STATUSES = ['open', 'resolved', 'all'];
const TABLES = { chat: 'chat_reports', player: 'player_reports' };
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const page = (p) => { const n = Math.floor(Number(p)); return Number.isSafeInteger(n) && n >= 1 ? Math.min(n, 10000) - 1 : 0; };
const num = (v) => Number(v) || 0;

/** A moderation error with an HTTP status. The admin routes turn it into a response with that status. */
class ReportError extends Error {
  constructor(message, status = 400) { super(message); this.name = 'ReportError'; this.status = status; }
}

async function listReports({ page: pg = 1, actorId = null, status = 'all' } = {}) {
  const want = STATUSES.includes(status) ? status : 'all';
  // the filter is one of two fixed strings, so it is safe to put in the SQL text; the values are never interpolated
  const statusSql = want === 'all' ? '' : ` WHERE status = '${want}'`;
  return db.withTransaction(async (c) => {
    const total = (await c.query(
      `SELECT COUNT(*)::int AS n FROM (
         SELECT status FROM chat_reports${statusSql} UNION ALL SELECT status FROM player_reports${statusSql}) t`)).rows[0].n;
    const r = await c.query(
      `SELECT r.id, r.kind, r.reason, r.details, r.message_text, r.room_code, r.created_at, r.status, r.resolved_at,
              r.reported_display_name, rep.username AS reporter_username, rep.is_anonymous AS reporter_guest,
              rd.username AS reported_username, (rd.suspended_at IS NOT NULL) AS reported_suspended,
              -- a deleted reported account leaves reported_id NULL (migrations 015, 023): its counts are unknown, not zero
              CASE WHEN r.reported_id IS NULL THEN NULL ELSE
                ((SELECT COUNT(*) FROM chat_reports x WHERE x.reported_id = r.reported_id)
               + (SELECT COUNT(*) FROM player_reports y WHERE y.reported_id = r.reported_id))::int END AS reported_total,
              CASE WHEN r.reported_id IS NULL THEN NULL ELSE
                ((SELECT COUNT(*) FROM chat_reports x WHERE x.reported_id = r.reported_id
                   AND x.created_at > NOW() - ($1::int * INTERVAL '1 day'))
               + (SELECT COUNT(*) FROM player_reports y WHERE y.reported_id = r.reported_id
                   AND y.created_at > NOW() - ($1::int * INTERVAL '1 day')))::int END AS reported_recent
         FROM (
           SELECT id, 'chat' AS kind, reason, details, message_text, room_code, created_at, reported_display_name, reporter_id, reported_id, status, resolved_at FROM chat_reports${statusSql}
           UNION ALL
           SELECT id, 'player', reason, '' AS details, NULL AS message_text, NULL AS room_code, created_at, reported_display_name, reporter_id, reported_id, status, resolved_at FROM player_reports${statusSql}
         ) r
         LEFT JOIN players rep ON rep.id = r.reporter_id
         LEFT JOIN players rd ON rd.id = r.reported_id
        ORDER BY r.created_at DESC, r.id
        LIMIT ${PAGE} OFFSET $2`,
      [RECENT_DAYS, page(pg) * PAGE]
    );
    if (actorId) {
      await c.query('INSERT INTO admin_audit_log (actor_id, action, target_type, target_id, detail) VALUES ($1, $2, $3, $4, $5::jsonb)',
        [actorId, 'reports.view', 'chat_reports', null, '{}']);
    }
    return {
      total, pageSize: PAGE, recentDays: RECENT_DAYS, status: want,
      items: r.rows.map((x) => ({
        id: x.id, kind: x.kind, reason: x.reason, severity: SEVERITY[x.reason] || 'low', details: x.details || '', message: x.message_text,
        room: x.room_code, createdAt: x.created_at, status: x.status, resolvedAt: x.resolved_at || null,
        // guests have no username; a reporter with no row left is not shown as a guest
        reporter: x.reporter_username || (x.reporter_guest ? 'a guest' : null),
        reported: x.reported_username || x.reported_display_name || 'Deleted player', reportedSuspended: Boolean(x.reported_suspended),
        reportedTotal: x.reported_total == null ? null : num(x.reported_total),
        reportedRecent: x.reported_recent == null ? null : num(x.reported_recent),
      })),
    };
  });
}

/**
 * Marks one report resolved. Resolving an open report sets status 'resolved', resolved_at to now and resolved_by to the
 * moderator, and writes a "reports.resolve" audit row in the same transaction. Resolving a report that is already resolved
 * changes nothing and keeps the first resolution time, so a repeated click cannot extend the retention period.
 */
async function resolveReport({ kind, id, actorId }) {
  const table = Object.prototype.hasOwnProperty.call(TABLES, kind) ? TABLES[kind] : undefined;
  if (!table) throw new ReportError('Choose a chat report or a player report.', 400);
  if (!UUID_RE.test(String(id || ''))) throw new ReportError('That report id is not valid.', 400);
  if (!UUID_RE.test(String(actorId || ''))) throw new ReportError('Only a signed-in moderator can resolve a report.', 403);
  return db.withTransaction(async (c) => {
    const cur = (await c.query(`SELECT status, resolved_at FROM ${table} WHERE id = $1 FOR UPDATE`, [id])).rows[0];
    if (!cur) throw new ReportError('No such report.', 404);
    if (cur.status === 'resolved') return { kind, id, status: 'resolved', resolvedAt: cur.resolved_at, changed: false };
    const updated = (await c.query(
      `UPDATE ${table} SET status = 'resolved', resolved_at = NOW(), resolved_by = $2 WHERE id = $1 RETURNING resolved_at`,
      [id, actorId])).rows[0];
    await c.query('INSERT INTO admin_audit_log (actor_id, action, target_type, target_id, detail) VALUES ($1, $2, $3, $4, $5::jsonb)',
      [actorId, 'reports.resolve', table, id, JSON.stringify({ kind })]);
    return { kind, id, status: 'resolved', resolvedAt: updated.resolved_at, changed: true };
  });
}

module.exports = { listReports, resolveReport, ReportError, SEVERITY, PAGE, STATUSES };
