'use strict';
/**
 * The WhatsApp Community link: one optional invite link the owner or an admin sets in the admin console. It is shown on
 * the home page and in Public chat, and hidden while it is empty.
 *
 * Only two shapes are accepted, both over https: a WhatsApp Community invite (https://chat.whatsapp.com/<code>) or a wa.me
 * link (https://wa.me/<number or path>). Anything else is refused on the server: no other host, no port, no credentials, no
 * query and no fragment. So the link can only ever lead to WhatsApp.
 *
 * Fail closed: the value is empty until a complete read from the database has been applied. A stored value that no longer
 * passes validation is treated as empty.
 */

const KEY = 'whatsapp_community_url'; // the key in site_settings (migration 043)
const MAX_LENGTH = 200;
const PATTERN = /^https:\/\/(?:chat\.whatsapp\.com\/[A-Za-z0-9_-]{4,64}|wa\.me\/[A-Za-z0-9_-]{1,100}(?:\/[A-Za-z0-9_-]{1,100})?)\/?$/;

class CommunityLinkError extends Error {
  constructor(message) { super(message); this.name = 'CommunityLinkError'; }
}

/** The cleaned value to store. '' (or nothing) clears the link. Throws CommunityLinkError for anything not allowed. */
function validate(input) {
  if (input === null || input === undefined) return '';
  if (typeof input !== 'string') throw new CommunityLinkError('The link must be text.');
  const v = input.trim();
  if (!v) return '';
  if (v.length > MAX_LENGTH || !PATTERN.test(v)) {
    throw new CommunityLinkError('Use a WhatsApp Community link (https://chat.whatsapp.com/…) or a WhatsApp link (https://wa.me/…).');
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

module.exports = { KEY, MAX_LENGTH, CommunityLinkError, validate, isAllowed, begin, apply, set, get, reset };
