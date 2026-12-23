-- Aggregates kept when finished matches are purged (db/retention.js). Each row summarises matches; none names a match,
-- an opponent, a room or a score. Together they keep the figures that the purge would otherwise change:
--   * player_match_archive.best_value: the best per-game value (the game's own "best" rule) over the archived matches,
--     so the profile's per-game best does not lose its history;
--   * player_start_slot: games started per player, UTC day and half-hour slot. Active days and start hours in every supported
--     time zone are exact from it (every zone's offset is a whole number of half hours);
--   * player_streak_archive: the best win run, the win run that ends the archived history, and the last game time, so
--     the current and best win streaks still count across the purge line.
-- Migration 050 is in the same unpublished PR, so this is a separate migration for clarity only.

ALTER TABLE player_match_archive ADD COLUMN IF NOT EXISTS best_value NUMERIC(18, 4);

CREATE TABLE IF NOT EXISTS player_start_slot (
  player_id UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  day       DATE NOT NULL,
  slot      SMALLINT NOT NULL CHECK (slot BETWEEN 0 AND 47),
  games     INTEGER NOT NULL CHECK (games > 0),
  PRIMARY KEY (player_id, day, slot)
);

CREATE TABLE IF NOT EXISTS player_streak_archive (
  player_id      UUID PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE,
  best_run       INTEGER NOT NULL DEFAULT 0 CHECK (best_run >= 0),
  tail_run       INTEGER NOT NULL DEFAULT 0 CHECK (tail_run >= 0),
  last_played_at TIMESTAMPTZ
);
