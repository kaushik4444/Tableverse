-- 057_cups.sql: cups, small knockouts between friends (lib/cup.js, db/cups.js).
-- Additive: three new tables; an older application version reads and writes none of them.
-- What is stored: who started a cup, the game, who was asked or plays, and the winner of each match. No scores, chat or room.
-- A player's rows go with the account: their places are cleared (SET NULL) so the others can finish; a cup goes with the person who started it.
-- Unfinished cups are deleted after two weeks by the retention job; finished ones are kept, because the badges count them.
-- Backup/restore: ordinary tables, covered by db:backup. Rolling the application back leaves them harmlessly unused.

CREATE TABLE IF NOT EXISTS cups (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  host_id    UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  game_id    VARCHAR(32) NOT NULL,
  status     VARCHAR(8) NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'playing', 'done')),
  winner_id  UUID REFERENCES players(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  done_at    TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_cups_host ON cups (host_id);
CREATE INDEX IF NOT EXISTS idx_cups_winner ON cups (winner_id) WHERE winner_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS cup_players (
  cup_id    UUID NOT NULL REFERENCES cups(id) ON DELETE CASCADE,
  player_id UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  status    VARCHAR(8) NOT NULL DEFAULT 'asked' CHECK (status IN ('asked', 'in')),
  PRIMARY KEY (cup_id, player_id)
);
CREATE INDEX IF NOT EXISTS idx_cup_players_player ON cup_players (player_id);

CREATE TABLE IF NOT EXISTS cup_matches (
  cup_id    UUID NOT NULL REFERENCES cups(id) ON DELETE CASCADE,
  round     SMALLINT NOT NULL CHECK (round BETWEEN 1 AND 3),
  slot      SMALLINT NOT NULL CHECK (slot BETWEEN 0 AND 3),
  a_id      UUID REFERENCES players(id) ON DELETE SET NULL,
  b_id      UUID REFERENCES players(id) ON DELETE SET NULL,
  winner_id UUID REFERENCES players(id) ON DELETE SET NULL,
  decided   BOOLEAN NOT NULL DEFAULT FALSE,
  PRIMARY KEY (cup_id, round, slot)
);
