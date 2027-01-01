'use strict';
/**
 * Short-lived, single-use values for the Google browser flows: the state of a sign-in or link that is out with Google, the one-time
 * ticket that carries its result back to the app or browser, and a pending new account waiting for its username. They live in
 * memory, like the other realtime state, so they work on one server instance (see docs/GOOGLE_SIGNIN.md).
 */
const crypto = require('crypto');

function createFlowStore({ now = () => Date.now(), ttlMs = 10 * 60 * 1000, max = 5000 } = {}) {
  const items = new Map();

  function sweep() {
    const t = now();
    for (const [k, v] of items) if (v.expiresAt <= t) items.delete(k);
    while (items.size >= max) items.delete(items.keys().next().value); // oldest first; a flood cannot grow the map without bound
  }

  /** Stores a value and returns its unguessable id (or keeps it under an id the caller already has, such as the hash of a session). */
  function put(value, ttl = ttlMs, id = crypto.randomBytes(32).toString('base64url')) {
    sweep();
    items.set(id, { value, expiresAt: now() + ttl });
    return id;
  }

  /** Returns the value and removes it, so an id works once. Null when unknown, used or expired. */
  function take(id) {
    if (typeof id !== 'string' || !id || id.length > 128) return null;
    const e = items.get(id);
    items.delete(id);
    return e && e.expiresAt > now() ? e.value : null;
  }

  /** Returns the value without removing it (for a form that may need a second try). */
  function peek(id) {
    if (typeof id !== 'string' || !id || id.length > 128) return null;
    const e = items.get(id);
    if (e && e.expiresAt > now()) return e.value;
    items.delete(id);
    return null;
  }

  function drop(id) { items.delete(id); }

  return { put, take, peek, drop, size: () => items.size };
}

module.exports = { createFlowStore };
