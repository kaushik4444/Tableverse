-- 048_coin_items.sql: more ways to earn coins (badges, the first win of the day) and more to spend them on (colourways, table felt, card backs).
-- Additive and compatible with the previous release: the ledger's reason check is only widened (older code never writes the new reasons),
-- and three nullable columns are added to players. Nothing is rewritten or removed.
-- New ledger reasons: 'badge' (ref = badge id, one payout per badge, delta > 0) and 'bonus' (ref = the UTC date, one per day, delta > 0).
-- Backup/restore: ordinary rows in an existing table, covered by db:backup. Rolling the application back leaves them harmlessly unused.

ALTER TABLE coin_ledger DROP CONSTRAINT IF EXISTS coin_ledger_valid_reason;
ALTER TABLE coin_ledger ADD CONSTRAINT coin_ledger_valid_reason CHECK (reason IN ('game', 'buy', 'badge', 'bonus'));
ALTER TABLE coin_ledger DROP CONSTRAINT IF EXISTS coin_ledger_sign;
ALTER TABLE coin_ledger ADD CONSTRAINT coin_ledger_sign CHECK ((reason IN ('game', 'badge', 'bonus') AND delta > 0) OR (reason = 'buy' AND delta < 0));

-- What a player wears: a colourway id, a felt id and a card back id from the shop catalogue; NULL means the default. The application checks ownership.
ALTER TABLE players ADD COLUMN IF NOT EXISTS colour VARCHAR(24);
ALTER TABLE players ADD COLUMN IF NOT EXISTS felt VARCHAR(24);
ALTER TABLE players ADD COLUMN IF NOT EXISTS card_back VARCHAR(24);
