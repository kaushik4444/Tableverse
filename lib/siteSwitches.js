'use strict';
/**
 * Site-wide switches the owner or an admin sets in the admin console (Games & Features tab). Today there is one:
 * `audio_voice` ("Audio / Voice enabled"). Every game shares it: there are no per-game audio settings.
 *
 * Fail closed: a switch is OFF until a complete read from the database has been applied, and it is OFF when its row is
 * missing. Nothing here reads environment variables. A change made in the console is applied in this process at once; the
 * other processes pick it up on their next read (lib/idlePoller.js), as the guest switches do.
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
];
const KEYS = new Set(FEATURES.map((f) => f.key));

let on = new Set(); // switches that are ON (only from a complete read)
let ready = false; // true after the first complete read
let issued = 0; // reads started
let applied = 0; // the newest read applied: an older read that finishes late is dropped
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

/** Replaces the snapshot with rows ({ feature, enabled }) read at `token`. Unknown keys are ignored. Returns true when it changed. */
function apply(rows, token = begin()) {
  if (token < applied) return false;
  applied = token;
  const next = new Set();
  for (const r of Array.isArray(rows) ? rows : []) if (KEYS.has(r.feature) && r.enabled === true) next.add(r.feature);
  const changed = !ready || !same(on, next);
  on = next;
  ready = true;
  if (changed) notify();
  return changed;
}

/** True only when the switch is ON and the first complete read has been applied. */
function allowed(feature) {
  return ready && KEYS.has(feature) && on.has(feature);
}

/** Sets one switch in this process at once (the admin route calls this before it re-reads). Returns true when it changed. */
function setOne(feature, enabled) {
  if (!KEYS.has(feature)) return false;
  applied = begin(); // reads that started before this change must not restore the old value
  const next = new Set(on);
  if (enabled) next.add(feature); else next.delete(feature);
  if (same(on, next) && ready) return false;
  on = next;
  ready = true;
  notify();
  return true;
}

/** The list for the admin console: every switch with its current state. */
function list() {
  return FEATURES.map((f) => ({ ...f, enabled: allowed(f.key) }));
}

function notify() {
  for (const fn of listeners) { try { fn(); } catch (e) { console.error('[site-switches] listener failed: ' + e.message); } }
}

function onChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Forgets the snapshot: a new server lifecycle starts OFF until its first complete read. */
function reset() {
  on = new Set();
  ready = false;
  applied = begin(); // reads that started before the reset are stale
}

module.exports = { FEATURES, begin, apply, allowed, setOne, list, onChange, reset, isReady: () => ready };
