-- 044_public_chat.sql: the public community chat keeps its last messages in the database, so a server restart does not
-- empty it. Only the newest messages are kept (the server trims the table to its window). Additive and idempotent: an older
-- application version never reads this table and simply keeps its chat in memory as before.
-- player_id is TEXT and has no foreign key: guests have ids that are not accounts, and the column is cleared when an account
-- is deleted (the message text is anonymised in the same step). Rollback: DROP TABLE public_chat_messages (loses the stored
-- chat only; nothing else depends on it).

CREATE TABLE IF NOT EXISTS public_chat_messages (
  seq        BIGSERIAL PRIMARY KEY,
  mid        TEXT NOT NULL UNIQUE,
  player_id  TEXT NULL,
  data       JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
