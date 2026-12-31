-- 063_broadcast_cancelled.sql: the owner can stop an e-mail broadcast that is waiting or being sent. Mail that already went out stays sent.
ALTER TABLE email_broadcasts DROP CONSTRAINT IF EXISTS email_broadcasts_status_check;
ALTER TABLE email_broadcasts ADD CONSTRAINT email_broadcasts_status_check CHECK (status IN ('queued', 'sending', 'sent', 'cancelled'));
