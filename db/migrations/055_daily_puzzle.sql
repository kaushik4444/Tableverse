-- 055_daily_puzzle.sql: results of the daily puzzle (lib/dailyPuzzle.js, db/daily.js). One row per player and UTC day.
-- Additive: one new table; an older application version never reads it.
-- What is stored: whether the puzzle was solved, the seconds it took and the wrong numbers. The puzzle itself comes from the date and is
-- not stored. Rows go with the account (ON DELETE CASCADE).
-- Backup/restore: an ordinary table, covered by db:backup. Rolling the application back leaves it harmlessly unused.

CREATE TABLE IF NOT EXISTS daily_results (
  player_id  UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  day        DATE NOT NULL,
  solved     BOOLEAN NOT NULL,
  seconds    INTEGER NOT NULL CHECK (seconds >= 0),
  mistakes   SMALLINT NOT NULL CHECK (mistakes BETWEEN 0 AND 9),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (player_id, day)
);
CREATE INDEX IF NOT EXISTS idx_daily_results_day ON daily_results (day);
