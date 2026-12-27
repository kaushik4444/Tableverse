'use strict';
/**
 * A character's look. The avatar column keeps one short string: the base character (one of the avatar ids, an emoji), and
 * optionally its parts written as ":" and seven digits. So "🧙" is the plain character and "🧙:2345101" is the same character
 * with the parts 2 3 4 5 1 0 1. Every place that already carries the avatar (players, tables, chat) carries the look too.
 * Only the ranges below are allowed; anything else is refused. public/avatars.js draws the same parts (a test keeps the ranges equal).
 */
const PARTS = [
  { key: 'skin', max: 6 }, // skin tone
  { key: 'hair', max: 8 }, // hair colour
  { key: 'style', max: 10 }, // hair style
  { key: 'shirt', max: 8 }, // shirt colour
  { key: 'glasses', max: 4 }, // 0 none, 1 round, 2 square, 3 dark
  { key: 'beard', max: 4 }, // 0 none, 1 full, 2 moustache, 3 goatee
  { key: 'mouth', max: 4 }, // the face: 0 smile, 1 laugh, 2 wink, 3 content
];
const SEP = ':';
const DIGITS = new RegExp(`^(.+)${SEP}(\\d{${PARTS.length}})$`, 'u');

/** The base character id: the part before the ":" (or the whole value when there are no parts). */
function baseOf(value) {
  if (typeof value !== 'string') return '';
  const i = value.indexOf(SEP);
  return i < 0 ? value : value.slice(0, i);
}

/** True when `value` is an allowed avatar: a plain id from `bases`, or an id from `bases` with parts in range. */
function isAllowedAvatar(value, bases) {
  if (typeof value !== 'string' || value.length > 16 || !Array.isArray(bases)) return false;
  if (bases.includes(value)) return true;
  const m = DIGITS.exec(value);
  if (!m || !bases.includes(m[1])) return false;
  return m[2].split('').every((d, i) => Number(d) < PARTS[i].max);
}

/** The parts of a look as numbers, in PARTS order (missing when the value has none). */
function partsOf(value) {
  const m = typeof value === 'string' ? DIGITS.exec(value) : null;
  return m ? m[2].split('').map(Number) : null;
}

/** Builds the stored value for a base id and seven part numbers (each in range). Returns null if anything is out of range. */
function encodeLook(base, parts) {
  if (!Array.isArray(parts) || parts.length !== PARTS.length) return null;
  if (!parts.every((n, i) => Number.isInteger(n) && n >= 0 && n < PARTS[i].max)) return null;
  return `${base}${SEP}${parts.join('')}`;
}

module.exports = { PARTS, SEP, baseOf, isAllowedAvatar, partsOf, encodeLook };
