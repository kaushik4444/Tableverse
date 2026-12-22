-- 050_match_stats_archive.sql: totals kept for a player when a finished match is purged after 24 months (db/retention.js).
-- A row is the sum, for one player and one game, of that player's matches that were purged. Every counter is computed
-- with the same predicate as the statistic it feeds (db/playerStats.js, db/matches.js), so a purge does not change any
-- lifetime figure, the level or the XP. `keyed` is FALSE for a match without a result key, which the progress and
-- rating rules leave out; readers choose the keyed or unkeyed rows the same way they filter live matches.
-- Deleting the account removes its rows (ON DELETE CASCADE). Other players' rows are not touched.
-- Additive only: a new table. Nothing existing changes.

CREATE TABLE IF NOT EXISTS player_match_archive (
  player_id       UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  game_id         VARCHAR(32) NOT NULL,
  keyed           BOOLEAN NOT NULL,
  games           INTEGER NOT NULL DEFAULT 0 CHECK (games >= 0),
  left_early      INTEGER NOT NULL DEFAULT 0 CHECK (left_early >= 0),
  forfeits        INTEGER NOT NULL DEFAULT 0 CHECK (forfeits >= 0),
  rated           INTEGER NOT NULL DEFAULT 0 CHECK (rated >= 0),
  rated_wins      INTEGER NOT NULL DEFAULT 0 CHECK (rated_wins >= 0),
  rated_draws     INTEGER NOT NULL DEFAULT 0 CHECK (rated_draws >= 0),
  played          INTEGER NOT NULL DEFAULT 0 CHECK (played >= 0),
  played_wins     INTEGER NOT NULL DEFAULT 0 CHECK (played_wins >= 0),
  played_losses   INTEGER NOT NULL DEFAULT 0 CHECK (played_losses >= 0),
  played_draws    INTEGER NOT NULL DEFAULT 0 CHECK (played_draws >= 0),
  played_unscored INTEGER NOT NULL DEFAULT 0 CHECK (played_unscored >= 0),
  ranked          INTEGER NOT NULL DEFAULT 0 CHECK (ranked >= 0),
  wall_seconds    NUMERIC(18, 6) NOT NULL DEFAULT 0 CHECK (wall_seconds >= 0),
  played_seconds  BIGINT NOT NULL DEFAULT 0 CHECK (played_seconds >= 0),
  time_xp         BIGINT NOT NULL DEFAULT 0 CHECK (time_xp >= 0),
  first_game_at   TIMESTAMPTZ,
  last_game_at    TIMESTAMPTZ,
  PRIMARY KEY (player_id, game_id, keyed)
);

-- A durable marker that finished matches have been purged (db/retention.js). The rating tables can no longer be rebuilt
-- from the stored matches, because the purged matches are gone: db/ratings.js refuses a full rebuild while this marker exists,
-- so the stored ratings are never replaced by a replay of a shorter history. No personal data.
CREATE TABLE IF NOT EXISTS retention_marks (
  name VARCHAR(32) PRIMARY KEY,
  at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
