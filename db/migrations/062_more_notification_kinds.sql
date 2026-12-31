-- 062_more_notification_kinds.sql: three more kinds of notifications a player can switch on and off: the daily puzzle, the weekly table
-- challenge, and news about Tableverse (db/notify.js, lib/reminders.js).
-- Additive: three columns; an older application version neither reads nor writes them. No new personal data.
-- Whoever turned notifications on before today agreed to the first three kinds only, so the new ones start switched off for them.
ALTER TABLE notify_prefs
  ADD COLUMN IF NOT EXISTS daily     BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS challenge BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS news      BOOLEAN NOT NULL DEFAULT TRUE;

INSERT INTO notify_prefs (player_id, daily, challenge, news)
  SELECT DISTINCT player_id, FALSE, FALSE, FALSE FROM push_subscriptions
  ON CONFLICT (player_id) DO UPDATE SET daily = FALSE, challenge = FALSE, news = FALSE;
