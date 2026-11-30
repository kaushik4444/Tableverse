-- 043_site_settings.sql: site-wide text settings the owner or an admin sets in the admin console (for example the
-- WhatsApp Community link). Additive only: one new table, nothing reads it in older application versions. A missing row
-- means the setting is empty (for the link: hidden). No foreign key on updated_by, as in site_switches: configuration is kept
-- when accounts are cleared.

CREATE TABLE IF NOT EXISTS site_settings (
  key        TEXT PRIMARY KEY,
  value      TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by UUID NULL
);
