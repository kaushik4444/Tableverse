-- 053_table_top.sql: the tabletop a player has chosen in the shop (what tables and wooden boards are made of on their own screen).
-- Additive only: one nullable column on players; an older application version never reads it. NULL means the free beech top.
-- The id comes from the shop catalogue in the application, which checks that the item is owned.
-- Backup/restore: an ordinary column, covered by db:backup. Rolling the application back leaves it harmlessly unused.

ALTER TABLE players ADD COLUMN IF NOT EXISTS table_top VARCHAR(24);
