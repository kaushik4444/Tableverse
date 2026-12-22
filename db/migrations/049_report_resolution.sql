-- 049_report_resolution.sql: a moderation report gets a resolved status and the time it was resolved.
-- The retention period for reports starts at resolved_at (12 months, see db/retention.js). Reports that exist when this
-- runs stay 'open': nothing is deleted or changed by this migration, and the owner decides how to handle the backlog.
-- Additive only: new columns with defaults, a check, and partial indexes. Older application versions keep working.

ALTER TABLE chat_reports
  ADD COLUMN IF NOT EXISTS status VARCHAR(16) NOT NULL DEFAULT 'open',
  ADD COLUMN IF NOT EXISTS resolved_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS resolved_by UUID REFERENCES players(id) ON DELETE SET NULL;

ALTER TABLE chat_reports
  ADD CONSTRAINT chat_reports_status_consistent
  CHECK ((status = 'open' AND resolved_at IS NULL) OR (status = 'resolved' AND resolved_at IS NOT NULL));

ALTER TABLE player_reports
  ADD COLUMN IF NOT EXISTS status VARCHAR(16) NOT NULL DEFAULT 'open',
  ADD COLUMN IF NOT EXISTS resolved_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS resolved_by UUID REFERENCES players(id) ON DELETE SET NULL;

ALTER TABLE player_reports
  ADD CONSTRAINT player_reports_status_consistent
  CHECK ((status = 'open' AND resolved_at IS NULL) OR (status = 'resolved' AND resolved_at IS NOT NULL));

-- The purge finds resolved reports by age; the partial indexes keep that cheap as open reports accumulate.
CREATE INDEX IF NOT EXISTS idx_chat_reports_resolved ON chat_reports(resolved_at) WHERE status = 'resolved';
CREATE INDEX IF NOT EXISTS idx_player_reports_resolved ON player_reports(resolved_at) WHERE status = 'resolved';
-- Deleting a moderator must find the reports they resolved (ON DELETE SET NULL) without a scan.
CREATE INDEX IF NOT EXISTS idx_chat_reports_resolved_by ON chat_reports(resolved_by) WHERE resolved_by IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_player_reports_resolved_by ON player_reports(resolved_by) WHERE resolved_by IS NOT NULL;
