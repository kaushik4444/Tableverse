-- 056_notifications_game_nights.sql: notifications on a player's own devices (lib/webPush.js, db/notify.js) and planned game nights
-- (db/gameNights.js). Additive: four new tables; an older application version reads and writes none of them.
-- What is stored: the push address and keys a browser made when its owner turned notifications on, which kinds they want, and for a game
-- night the host, the game, the time, who was asked and what they answered. No message text is stored.
-- Everything goes with the account (ON DELETE CASCADE). Past game nights are deleted by the retention job.
-- Backup/restore: ordinary tables, covered by db:backup. Rolling the application back leaves them harmlessly unused.

CREATE TABLE IF NOT EXISTS push_subscriptions (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  player_id  UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  endpoint   TEXT NOT NULL UNIQUE,
  p256dh     VARCHAR(120) NOT NULL,
  auth       VARCHAR(40) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_push_subscriptions_player ON push_subscriptions (player_id);

CREATE TABLE IF NOT EXISTS notify_prefs (
  player_id UUID PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE,
  turn      BOOLEAN NOT NULL DEFAULT TRUE,
  friends   BOOLEAN NOT NULL DEFAULT TRUE,
  invites   BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE IF NOT EXISTS game_nights (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  host_id     UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  game_id     VARCHAR(32) NOT NULL,
  starts_at   TIMESTAMPTZ NOT NULL,
  reminded_at TIMESTAMPTZ,
  opened_at   TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_game_nights_starts ON game_nights (starts_at);
CREATE INDEX IF NOT EXISTS idx_game_nights_host ON game_nights (host_id);

CREATE TABLE IF NOT EXISTS game_night_guests (
  night_id  UUID NOT NULL REFERENCES game_nights(id) ON DELETE CASCADE,
  player_id UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  answer    VARCHAR(8) NOT NULL DEFAULT 'asked' CHECK (answer IN ('asked', 'yes', 'no')),
  PRIMARY KEY (night_id, player_id)
);
CREATE INDEX IF NOT EXISTS idx_game_night_guests_player ON game_night_guests (player_id);
