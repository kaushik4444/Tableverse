-- 046_release_seen.sql: the newest release a player has seen in the release popup. NULL means none yet.
-- Additive only: one nullable text column (a release date such as 2026-12-01). Older application versions never read it.
-- It is not backfilled: every account sees the popup once for the next release.

ALTER TABLE players ADD COLUMN IF NOT EXISTS release_seen TEXT;
