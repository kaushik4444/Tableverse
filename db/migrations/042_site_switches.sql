-- 042_site_switches.sql: site-wide switches the owner or an admin sets in the admin console (Games & Features tab).
-- The first one is audio_voice ("Audio / Voice enabled"). A missing row means OFF, so nothing is enabled until someone
-- switches it on. Additive only: one new table, nothing reads it in older application versions.

CREATE TABLE IF NOT EXISTS site_switches (
  feature    TEXT PRIMARY KEY,
  enabled    BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by UUID NULL -- the staff member who made the change (no foreign key: configuration, kept when accounts are cleared)
);
