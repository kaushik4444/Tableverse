-- 045_bowling_owner_only.sql: Bowling starts switched off for everybody except the owner, and marked Beta.
-- A game with no row in game_flags is enabled for everyone, so a new game needs its row before it is released.
-- Idempotent and additive: it inserts the row only when there is none, so an owner's later choice in the Games tab is never
-- overwritten when migrations run again. An older application version ignores the row (it does not know the game).
INSERT INTO game_flags (game_id, enabled, access, beta)
VALUES ('bowling', FALSE, 'owner', TRUE)
ON CONFLICT (game_id) DO NOTHING;
