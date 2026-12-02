'use strict';
/**
 * Site-wide switches the owner or an admin sets in the admin console (Games & Features tab).
 *
 * Two kinds, both stored in site_switches (one row per key; no migration):
 *  - Off by default (`defaultOn` not set): audio_voice, voice_default. A missing row means OFF, so nothing is enabled until
 *    someone switches it on. Fail closed: OFF until the first complete read has been applied.
 *  - On by default (`defaultOn: true`): kill switches for features that are already live, such as friends, leaderboards and
 *    the feedback form. A missing row means ON, so deploying changes nothing. An explicit OFF pauses the feature for everyone.
 *    Before the first complete read they stay available, so a restart does not pause them for a few seconds.
 *
 * Nothing here reads environment variables. A change made in the console is applied in this process at once; the other
 * processes pick it up on their next read (lib/idlePoller.js), as the guest switches do.
 */

const FEATURES = [
  {
    key: 'audio_voice',
    label: 'Audio / Voice enabled',
    hint: 'Turns table voice chat on for the whole site. Off (the default) means nobody can join voice, at any table. When it is on, each table owner can change voice for their own table, and each player must join voice and allow the microphone.',
  },
  {
    key: 'voice_default',
    label: 'New tables start with voice on',
    hint: 'Only for tables created after this is changed. Off (the default) means a new table starts with voice off; the table owner can still turn it on. Existing tables keep their setting. Has no effect while Audio / Voice enabled is off.',
  },
  {
    key: 'friends',
    label: 'Friends and friend requests',
    hint: 'On (the default). Off pauses the friends list, friend requests and friend search for everyone. Nothing is deleted; it all comes back when this is on again.',
    defaultOn: true,
  },
  {
    key: 'table_invitations',
    label: 'Table invitations to friends',
    hint: 'On (the default). Off stops new invitations and accepting or declining them. Pending invitations are kept.',
    defaultOn: true,
  },
  {
    key: 'leaderboards',
    label: 'Ratings and leaderboards',
    hint: 'On (the default). Off hides the public ratings board and the solo ratings. Results are still recorded.',
    defaultOn: true,
  },
  {
    key: 'table_chat',
    label: 'Table chat and reactions',
    hint: 'On (the default). Off stops new messages and reactions in table chat for everyone. Messages already sent stay visible. The public community chat has its own switches in the Guests tab.',
    defaultOn: true,
  },
  {
    key: 'feedback',
    label: 'Feedback form',
    hint: 'On (the default). Off stops new feedback being sent from the form. Feedback already received stays in the console.',
    defaultOn: true,
  },
];
const KEYS = new Set(FEATURES.map((f) => f.key));
const DEFAULT_ON = new Set(FEATURES.filter((f) => f.defaultOn).map((f) => f.key));
const LABEL = new Map(FEATURES.map((f) => [f.key, f.label]));

let on = new Set(); // switches that are ON (only from a complete read)
let ready = false; // true after the first complete read
let issued = 0; // reads started
let applied = 0; // the newest read applied: an older read that finishes late is dropped
let lastReadAt = 0; // when the newest read was applied (ms)
let loader = null; // reads the rows from the database; set by the server, used when the snapshot is stale
const listeners = new Set();

function same(a, b) {
  if (a.size !== b.size) return false;
  for (const k of a) if (!b.has(k)) return false;
  return true;
}

/** Marks the start of a read. Pass the token to apply, so reads are applied in the order they started. */
function begin() {
  return ++issued;
}

/** Replaces the snapshot with rows ({ feature, enabled }) read at `token`. A complete read: every known key gets a state. Returns true when it changed. */
function apply(rows, token = begin()) {
  if (token < applied) return false;
  applied = token;
  lastReadAt = Date.now();
  const next = new Set();
  for (const f of FEATURES) if (valueFrom(rows, f.key)) next.add(f.key);
  const changed = !ready || !same(on, next);
  on = next;
  ready = true;
  if (changed) notify();
  return changed;
}

/**
 * True when the feature may be used. Off-by-default switches: only after the first complete read, and only when ON.
 * On-by-default switches: unless an explicit OFF has been read (before the first read they are available).
 */
function allowed(feature) {
  if (!KEYS.has(feature)) return false;
  if (!ready) return DEFAULT_ON.has(feature);
  return on.has(feature);
}

/** The state of one switch as the given rows say it is (a missing row: the default). Pure: used for the console's list too. */
function valueFrom(rows, feature) {
  const row = (Array.isArray(rows) ? rows : []).find((r) => r.feature === feature);
  return row ? row.enabled === true : DEFAULT_ON.has(feature);
}

/** Sets how to read the rows from the database (the server passes its store). */
function setLoader(fn) {
  loader = typeof fn === 'function' ? fn : null;
}

/**
 * Re-reads the rows when the snapshot is older than maxAgeMs. Only a process that is serving HTTP alone relies on this: the
 * websocket poller refreshes the switches while somebody is connected. A failed read keeps the last snapshot.
 */
let inFlight = null; // one read at a time: a burst of guarded requests all wait for the same read
let retryAt = 0; // after a failed read, no new read until this time (an outage must not query the database on every request)
const RETRY_MS = 10000;
function refreshIfStale(maxAgeMs = 5000) {
  if (!loader || (ready && Date.now() - lastReadAt < maxAgeMs) || Date.now() < retryAt) return Promise.resolve();
  if (inFlight) return inFlight;
  const token = begin();
  inFlight = (async () => {
    try { apply(await loader(), token); } catch (e) {
      retryAt = Date.now() + RETRY_MS;
      console.error('[site-switches] re-read failed, keeping the last state (next try in 10 s): ' + e.message);
    } finally { inFlight = null; }
  })();
  return inFlight;
}

/** Sets one switch in this process at once (the admin route calls this before it re-reads). Returns true when it changed. */
function setOne(feature, enabled) {
  if (!KEYS.has(feature)) return false;
  applied = begin(); // reads that started before this change must not restore the old value
  const next = new Set(ready ? on : DEFAULT_ON);
  if (enabled) next.add(feature); else next.delete(feature);
  if (ready && same(on, next)) return false;
  on = next;
  ready = true;
  notify();
  return true;
}

/** The list for the admin console: every switch with its current state. */
function list() {
  return FEATURES.map((f) => ({ ...f, enabled: allowed(f.key) }));
}

/**
 * Wraps a route handler: while the feature is paused it answers 503 with code "feature_paused" and the feature key, and the
 * handler does not run. The auth router sends AuthError responses as JSON.
 */
function guard(feature, handler) {
  if (!KEYS.has(feature)) throw new Error(`unknown switch: ${feature}`);
  return async (req, res, ...rest) => {
    await refreshIfStale();
    if (!allowed(feature)) {
      const { AuthError } = require('../db/auth'); // loaded only here, so the switch state stays light to load
      throw Object.assign(new AuthError(`${LABEL.get(feature)} is paused on Tableverse right now. Please try again later.`, 503), { code: 'feature_paused', feature });
    }
    return handler(req, res, ...rest);
  };
}

function notify() {
  for (const fn of listeners) { try { fn(); } catch (e) { console.error('[site-switches] listener failed: ' + e.message); } }
}

function onChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Forgets the snapshot: a new server lifecycle starts with the defaults until its first complete read. */
function reset() {
  on = new Set();
  ready = false;
  lastReadAt = 0;
  retryAt = 0;
  applied = begin(); // reads that started before the reset are stale
}

module.exports = { FEATURES, begin, apply, allowed, valueFrom, setOne, list, guard, setLoader, refreshIfStale, onChange, reset, isReady: () => ready };
