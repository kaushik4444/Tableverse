-- 059_doll_move.sql: the move a player's character makes on their turn and when they win, chosen in the shop. Seen by everybody, like a hat.
-- Additive only: one nullable column on players; an older application version never reads it. NULL means the character stands still.
-- The id comes from the shop catalogue in the application, which checks that the item is owned.
-- Backup/restore: an ordinary column, covered by db:backup. Rolling the application back leaves it harmlessly unused.

ALTER TABLE players ADD COLUMN IF NOT EXISTS doll_move VARCHAR(24);
