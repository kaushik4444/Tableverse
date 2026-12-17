-- 047_coin_ledger.sql: Tableverse coins (earned by finishing games, spent on cosmetic hats) and the hat a player wears.
-- Additive only: one new table and one nullable column; nothing existing changes and older application versions never read either.
-- coin_ledger is append-only. A player's balance is the sum of their rows. The primary key (player_id, reason, ref) makes every
-- write idempotent: reason 'game' has ref = the match id (one award per match), reason 'buy' has ref = the hat id (one purchase per hat).
-- It is removed with the account (ON DELETE CASCADE). Backup/restore: it is an ordinary table, covered by db:backup like the others;
-- a restore brings balances back exactly, because they are derived from these rows only.

CREATE TABLE IF NOT EXISTS coin_ledger (
  player_id  UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  reason     VARCHAR(8) NOT NULL,
  ref        VARCHAR(40) NOT NULL,
  delta      INTEGER NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (player_id, reason, ref),
  CONSTRAINT coin_ledger_valid_reason CHECK (reason IN ('game', 'buy')),
  CONSTRAINT coin_ledger_sign CHECK ((reason = 'game' AND delta > 0) OR (reason = 'buy' AND delta < 0))
);
CREATE INDEX IF NOT EXISTS idx_coin_ledger_player_created ON coin_ledger (player_id, created_at DESC);

-- The hat a player wears (an id from the shop catalogue in the application); NULL means none. The application checks that it is owned.
ALTER TABLE players ADD COLUMN IF NOT EXISTS hat VARCHAR(24);
