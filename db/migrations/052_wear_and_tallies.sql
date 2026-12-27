-- 052_wear_and_tallies.sql: more to wear from the shop (outfit, dice set, pawn set, win celebration) and a small per-player tally for badges.
-- Additive only: four nullable columns on players and one new table. An older application version reads none of it.
-- The worn ids come from the shop catalogue in the application, which checks that the item is owned; NULL means the default.
-- player_tallies holds counts that the stored matches cannot give back later (who hosted, whether a friend was at the table at the time)
-- and the run of days on which the daily goal was met. It is written in the transaction that saves the match, starts at zero for
-- everybody, names no match, opponent or room, and is removed with the account (ON DELETE CASCADE).
-- Backup/restore: ordinary rows, covered by db:backup. Rolling the application back leaves them harmlessly unused.

ALTER TABLE players ADD COLUMN IF NOT EXISTS outfit VARCHAR(24);
ALTER TABLE players ADD COLUMN IF NOT EXISTS dice VARCHAR(24);
ALTER TABLE players ADD COLUMN IF NOT EXISTS pawn VARCHAR(24);
ALTER TABLE players ADD COLUMN IF NOT EXISTS cheer VARCHAR(24);

CREATE TABLE IF NOT EXISTS player_tallies (
  player_id    UUID PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE,
  hosted       INTEGER NOT NULL DEFAULT 0 CHECK (hosted >= 0),
  with_friends INTEGER NOT NULL DEFAULT 0 CHECK (with_friends >= 0),
  day          DATE,
  day_games    INTEGER NOT NULL DEFAULT 0 CHECK (day_games >= 0),
  goal_day     DATE,
  goal_run     INTEGER NOT NULL DEFAULT 0 CHECK (goal_run >= 0),
  goal_best    INTEGER NOT NULL DEFAULT 0 CHECK (goal_best >= 0)
);
