-- 058_season_progress.sql: how many games a player finished in each month (lib/seasons.js), for the month's badge.
-- Additive: one new table; an older application version reads and writes none of it. Counted from the release that adds it.
-- What is stored: per account and month, one number. It is deleted with the account (ON DELETE CASCADE) and kept otherwise, because the badges are worked out from it.
-- Backup/restore: an ordinary table, covered by db:backup. Rolling the application back leaves it harmlessly unused.

CREATE TABLE IF NOT EXISTS season_progress (
  player_id UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  season    CHAR(7) NOT NULL CHECK (season ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  games     INTEGER NOT NULL DEFAULT 0 CHECK (games >= 0),
  PRIMARY KEY (player_id, season)
);
