'use strict';
/**
 * The Instagram link: one optional profile link the owner or an admin sets in the admin console. It is shown in the pinned
 * community card (home page and Public chat, next to the WhatsApp Community link) and hidden while it is empty.
 *
 * Only one shape is accepted: an https profile on instagram.com (https://www.instagram.com/<handle>/, the www is optional).
 * Anything else is refused on the server: no other host, no port, no credentials, no query and no fragment. So the link can
 * only ever lead to an Instagram profile.
 *
 * Fail closed: the value is empty until a complete read from the database has been applied. A stored value that no longer
 * passes validation is treated as empty. The same state rules as lib/communityLinks.js.
 */

const KEY = 'instagram_url'; // the key in site_settings (no new migration: site_settings is migration 043)
const MAX_LENGTH = 200;
const PATTERN = /^https:\/\/(?:www\.)?instagram\.com\/[A-Za-z0-9._]{1,30}\/?$/;

class InstagramLinkError extends Error {
  constructor(message) { super(message); this.name = 'InstagramLinkError'; }
}

/** The cleaned value to store. '' (or nothing) clears the link. Throws InstagramLinkError for anything not allowed. */
function validate(input) {
  if (input === null || input === undefined) return '';
  if (typeof input !== 'string') throw new InstagramLinkError('The link must be text.');
  const v = input.trim();
  if (!v) return '';
  if (v.length > MAX_LENGTH || !PATTERN.test(v)) {
    throw new InstagramLinkError('Use an Instagram profile link (https://www.instagram.com/your_name/).');
  }
  return v;
}

/** True when a value would be shown as a link. The client checks the same rule before it renders an href. */
function isAllowed(v) {
  return typeof v === 'string' && v.length <= MAX_LENGTH && PATTERN.test(v);
}

// The in-process value. Reads are applied in the order they started, so an older read that finishes late cannot win.
let current = '';
let ready = false;
let issued = 0;
let applied = 0;

function begin() { return ++issued; }

/** Applies the stored value (a site_settings row's value, or '' when there is none). Returns true when it changed. */
function apply(value, token = begin()) {
  if (token < applied) return false;
  applied = token;
  let next = '';
  try { next = validate(value); } catch { next = ''; }
  const changed = !ready || next !== current;
  current = next;
  ready = true;
  return changed;
}

/** Sets the value in this process at once (the admin route calls this after saving). */
function set(value) {
  applied = begin();
  current = validate(value);
  ready = true;
  return current;
}

/** The link to show, or '' when it is unset or not yet read. */
function get() {
  return ready ? current : '';
}

/** Forgets the value: a new server lifecycle shows no link until its first complete read. */
function reset() {
  current = '';
  ready = false;
  applied = begin();
}

module.exports = { KEY, MAX_LENGTH, InstagramLinkError, validate, isAllowed, begin, apply, set, get, reset };
