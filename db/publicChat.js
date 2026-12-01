'use strict';
// Persistence for the public community chat (lib/publicChat.js holds the rules and the in-memory buffer). The table keeps
// only the newest messages: the server trims it to the same window the buffer keeps, so the database never holds more
// than the chat shows. Writes are one insert per message plus a trim every PRUNE_EVERY messages, to keep Neon's load low.
const db = require('./pool');

const PRUNE_EVERY = 25;
let sinceTrim = 0;

/** Stores one public message. Idempotent on the message id. */
async function saveMessage(m, keep) {
  await db.query(
    'INSERT INTO public_chat_messages (mid, player_id, data) VALUES ($1, $2, $3) ON CONFLICT (mid) DO NOTHING',
    [m.mid, m.id == null ? null : String(m.id), forStorage(m)]
  );
  if (++sinceTrim >= PRUNE_EVERY) {
    sinceTrim = 0;
    await trim(keep);
  }
}

/** Keeps only the newest `keep` messages. */
async function trim(keep) {
  await db.query(
    `DELETE FROM public_chat_messages
      WHERE seq <= (SELECT seq FROM public_chat_messages ORDER BY seq DESC OFFSET $1 LIMIT 1)`,
    [keep]
  );
}

/** The newest `keep` stored messages, oldest first. */
// Reactions are kept in memory only: who reacted is never written down, and a Set does not survive JSON (it became {} and broke
// the next reaction after a restart). Rows written before this change may still hold one, so reads drop it as well.
function forStorage(m) {
  const { reactions, ...rest } = m;
  return JSON.stringify(rest);
}

function fromStorage(data) {
  const { reactions, ...rest } = data || {};
  return rest;
}

async function loadRecent(keep) {
  const r = await db.query('SELECT data FROM public_chat_messages ORDER BY seq DESC LIMIT $1', [keep]);
  return r.rows.map((row) => fromStorage(row.data)).reverse();
}

/**
 * After an account is deleted and its in-memory copies are scrubbed: trims the table to the window, then writes each
 * remaining message back in its scrubbed form and clears the deleted account's player id on them. Older rows are gone
 * by the trim, so no unscrubbed copy of the name stays in the database.
 */
async function scrubStored(playerId, messages, keep) {
  await db.withTransaction(async (client) => {
    await client.query(
      `DELETE FROM public_chat_messages
        WHERE seq <= (SELECT seq FROM public_chat_messages ORDER BY seq DESC OFFSET $1 LIMIT 1)`,
      [keep]
    );
    for (const m of messages) {
      await client.query(
        'UPDATE public_chat_messages SET data = $2, player_id = CASE WHEN player_id = $3 THEN NULL ELSE player_id END WHERE mid = $1',
        [m.mid, forStorage(m), String(playerId)]
      );
    }
  });
}

module.exports = { saveMessage, trim, loadRecent, scrubStored, PRUNE_EVERY };
