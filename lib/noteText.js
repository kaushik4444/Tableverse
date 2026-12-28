'use strict';
/** What one release note may look like, shared by the script that writes them (scripts/release/notes.js) and the server that shows them (lib/releaseNotes.js). */
const LEVELS = ['major', 'minor'];
const NOT_FOR_PLAYERS = /\b(admin|refactor\w*|migrations?|workflow|unit tests?|eslint|dependenc\w+|CI)\b/i;
const clean = (s, max) => String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, ' ').replace(/<[^>]*>/g, '').replace(/[*_`]+/g, '').replace(/\s+/g, ' ').trim().slice(0, max);

/** A usable note { level, ico, title, text }, or null. Work that players cannot see is left out. */
function noteOf(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const title = clean(raw.title, 90), text = clean(raw.text, 400);
  if (title.length < 3 || NOT_FOR_PLAYERS.test(`${title} ${text}`)) return null;
  const ico = clean(raw.ico, 8);
  return { level: LEVELS.includes(raw.level) ? raw.level : 'minor', ico: /\p{Extended_Pictographic}/u.test(ico) ? ico : '✨', title, text, ...(raw.voice === true ? { voice: true } : {}) };
}
const same = (a, b) => a.title.toLowerCase() === b.title.toLowerCase();
/** The notes of a list, each title once. */
const notesOf = (list, max = 40) => (Array.isArray(list) ? list : []).map(noteOf).filter(Boolean).filter((n, i, all) => all.findIndex((o) => same(o, n)) === i).slice(0, max);
module.exports = { noteOf, notesOf, clean };
