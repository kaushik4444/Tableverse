-- 054_table_challenge.sql: the weekly table challenge, a shared goal for a small team of friends (lib/tableChallenge.js, db/tableChallenge.js).
-- Additive: three new tables, and the ledger's reason check is widened with 'team' (ref = the Monday of the week, so a player is paid
-- once a week whichever team they are on). An older application version reads and writes none of it.
-- What is stored: which players are on a team or invited to one, how many counted games each played, and how many games the team finished
-- per game and UTC day. No match, opponent, room or score. A player's rows go with the account (ON DELETE CASCADE); teams of past weeks
-- are deleted by the retention job.
-- Backup/restore: ordinary tables, covered by db:backup. Rolling the application back leaves them harmlessly unused.

CREATE TABLE IF NOT EXISTS table_challenges (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  week       DATE NOT NULL,
  goal       VARCHAR(16) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  done_at    TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_table_challenges_week ON table_challenges (week);

CREATE TABLE IF NOT EXISTS table_challenge_members (
  challenge_id UUID NOT NULL REFERENCES table_challenges(id) ON DELETE CASCADE,
  player_id    UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  week         DATE NOT NULL,
  status       VARCHAR(8) NOT NULL CHECK (status IN ('invited', 'in')),
  invited_by   UUID REFERENCES players(id) ON DELETE SET NULL,
  played       INTEGER NOT NULL DEFAULT 0 CHECK (played >= 0),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (challenge_id, player_id)
);
-- one team a week for each player; invitations are not limited by it
CREATE UNIQUE INDEX IF NOT EXISTS idx_table_challenge_one_team ON table_challenge_members (player_id, week) WHERE status = 'in';
CREATE INDEX IF NOT EXISTS idx_table_challenge_members_player ON table_challenge_members (player_id, week);

CREATE TABLE IF NOT EXISTS table_challenge_games (
  challenge_id UUID NOT NULL REFERENCES table_challenges(id) ON DELETE CASCADE,
  game_id      VARCHAR(32) NOT NULL,
  day          DATE NOT NULL,
  games        INTEGER NOT NULL DEFAULT 1 CHECK (games > 0),
  PRIMARY KEY (challenge_id, game_id, day)
);

ALTER TABLE coin_ledger DROP CONSTRAINT IF EXISTS coin_ledger_valid_reason;
ALTER TABLE coin_ledger ADD CONSTRAINT coin_ledger_valid_reason CHECK (reason IN ('game', 'buy', 'badge', 'bonus', 'team'));
ALTER TABLE coin_ledger DROP CONSTRAINT IF EXISTS coin_ledger_sign;
ALTER TABLE coin_ledger ADD CONSTRAINT coin_ledger_sign CHECK ((reason IN ('game', 'badge', 'bonus', 'team') AND delta > 0) OR (reason = 'buy' AND delta < 0));
