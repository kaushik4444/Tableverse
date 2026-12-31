-- 060_scorecards_learned_words.sql: the offline scorecard kept with the account (db/scorecards.js), and words of Name Place Animal Thing
-- that tables voted on (db/learnedWords.js).
-- Additive: two new tables; an older application version reads and writes neither.
-- scorecards: the names a person typed for the players, the rounds, bids and tricks. Rows go with the account (ON DELETE CASCADE); at most 30 per account.
-- learned_words: a box, a word and how many rounds approved it or turned it down. Nobody who wrote it or voted is stored. An admin puts a word
--   on the list or turns it down; words nobody decided on are deleted 180 days after they were last seen by the retention job.
-- Backup/restore: ordinary tables, covered by db:backup. Rolling the application back leaves them harmlessly unused.

CREATE TABLE IF NOT EXISTS scorecards (
  player_id  UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  id         VARCHAR(36) NOT NULL,
  data       JSONB NOT NULL,
  saved_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (player_id, id)
);

CREATE TABLE IF NOT EXISTS learned_words (
  box        VARCHAR(12) NOT NULL,
  word       VARCHAR(48) NOT NULL,
  shown      VARCHAR(48) NOT NULL,
  approved   INTEGER NOT NULL DEFAULT 0 CHECK (approved >= 0),
  refused    INTEGER NOT NULL DEFAULT 0 CHECK (refused >= 0),
  status     VARCHAR(4) NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'in', 'out')),
  last_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (box, word)
);
CREATE INDEX IF NOT EXISTS idx_learned_words_status ON learned_words (status, approved DESC);
