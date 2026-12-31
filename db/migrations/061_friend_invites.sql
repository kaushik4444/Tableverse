-- 061_friend_invites.sql: who joined Tableverse through whose invite link (lib/invites.js, db/invites.js), and two new kinds of ledger rows.
-- Additive: one table, and the ledger's checks are widened with 'invite' (coins for bringing or being brought by a friend) and 'gift'
-- (an item given for free, so its amount is 0). An older application version reads and writes none of it.
-- What is stored: the new account, the account that invited it, and when the reward was paid. No address, contact or message: links are
-- shared by the players themselves. The row goes with the new account; when the inviter's account goes, only the link to them is cleared.
-- Backup/restore: an ordinary table, covered by db:backup. Rolling the application back leaves it harmlessly unused.

CREATE TABLE IF NOT EXISTS friend_invites (
  friend_id  UUID PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE,
  inviter_id UUID REFERENCES players(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  paid_at    TIMESTAMPTZ,
  CONSTRAINT friend_invites_not_self CHECK (friend_id <> inviter_id)
);
CREATE INDEX IF NOT EXISTS idx_friend_invites_inviter ON friend_invites (inviter_id, created_at DESC);

ALTER TABLE coin_ledger DROP CONSTRAINT IF EXISTS coin_ledger_valid_reason;
ALTER TABLE coin_ledger ADD CONSTRAINT coin_ledger_valid_reason CHECK (reason IN ('game', 'buy', 'badge', 'bonus', 'team', 'invite', 'gift'));
ALTER TABLE coin_ledger DROP CONSTRAINT IF EXISTS coin_ledger_sign;
ALTER TABLE coin_ledger ADD CONSTRAINT coin_ledger_sign CHECK ((reason IN ('game', 'badge', 'bonus', 'team', 'invite') AND delta > 0) OR (reason = 'buy' AND delta < 0) OR (reason = 'gift' AND delta = 0));
