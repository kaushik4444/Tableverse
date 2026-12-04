'use strict';
/**
 * The public community chat: one shared conversation, held in memory for the people who are in it. When a database is
 * configured, db/publicChat.js keeps the newest messages so a restart does not empty the chat; this module only holds the
 * buffer and its rules. It is deliberately separate from the table chat: its own buffer, its own members and its own message
 * types. Nothing in here knows about tables.
 *
 * Pure state and rules; server.js does the sending, the guest gate and the block filtering.
 */

const KEEP = 100; // messages remembered
const POST_GAP_MS = 2000; // between one player's messages
const TYPING_GAP_MS = 1500;
const QUOTE_LEN = 80;
const MAX_MEMBERS = 500; // a sanity cap for one small instance

function createPublicChat({ keep = KEEP, maxMembers = MAX_MEMBERS } = {}) {
  // Two kinds of member. An active member opened the chat, and only these count toward the cap. A passive member is signed in
  // and was joined automatically (so notifications and unread counts work), and never takes a slot from someone who wants to chat.
  // Passive members are bounded by the players connected right now, so they need no cap of their own.
  const members = new Set();
  const passive = new Set();
  const log = [];
  return {
    has: (id) => members.has(id) || passive.has(id), // any member: notifications and the member list
    isActive: (id) => members.has(id), // an active member: may post, reply, type and share
    size: () => members.size + passive.size,
    ids: () => [...members, ...passive],
    /** Adds a member. A passive join always succeeds. An active join returns false when the cap of active members is full;
     *  a player already in stays in, and an active join turns a passive member into an active one. */
    join(id, { passive: isPassive = false } = {}) {
      if (members.has(id)) return true;
      if (isPassive) { passive.add(id); return true; }
      if (members.size >= maxMembers) return false;
      passive.delete(id);
      members.add(id);
      return true;
    },
    leave(id) {
      const wasActive = members.delete(id);
      const wasPassive = passive.delete(id);
      return wasActive || wasPassive;
    },
    /** Stores a message (stamped here) and returns it. */
    add(m, now = Date.now()) {
      const stored = { ...m, ts: now };
      log.push(stored);
      if (log.length > keep) log.shift();
      return stored;
    },
    /** Loads stored messages at start-up, before anyone is connected. Keeps the newest `keep`; stamps nothing. */
    restore(list) {
      for (const m of list) if (m && typeof m.mid === 'string') log.push({ ...m });
      while (log.length > keep) log.shift();
    },
    history: () => log.slice(),
    find: (mid) => log.find((x) => x.mid === mid && !x.sys),
  };
}

/** The quote shown for a reply: built from the stored message, never from what the client sent. */
function quoteOf(orig) {
  return { mid: orig.mid, id: orig.id, name: orig.name, text: orig.text.slice(0, QUOTE_LEN) };
}

/**
 * A socket asks to join. An active join that finds the active places full still keeps passive membership (so notifications and
 * unread counts arrive), and reports { ok: false } so the caller can say the chat is full.
 */
function admitToChat(chat, id, { passive = false } = {}) {
  if (chat.join(id, { passive })) return { ok: true };
  chat.join(id, { passive: true });
  return { ok: false };
}

module.exports = { admitToChat, createPublicChat, quoteOf, KEEP, POST_GAP_MS, TYPING_GAP_MS, QUOTE_LEN, MAX_MEMBERS };
