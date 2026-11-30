-- 046_resourceisles_owner_only.sql: Resource Isles starts switched off for everybody except the owner, until the owner opens it.
-- A game with no row in game_flags is enabled for everyone, so this row keeps the game with the owner while it is not released.
-- Idempotent and additive: it inserts the row only when there is none, so an owner's later choice in the Games tab is never
-- overwritten when migrations run again. An older application version ignores the row (it does not know the game).
INSERT INTO game_flags (game_id, enabled, access, beta)
VALUES ('resourceisles', FALSE, 'owner', FALSE)
ON CONFLICT (game_id) DO NOTHING;
