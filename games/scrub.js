'use strict';
/**
 * Replace a person's name everywhere inside a game's state (players, log lines, last-trick records, anything else that
 * holds text). Used when an account is deleted during a running game, so the real name cannot reach a later state
 * broadcast or the saved match. A name only matches as a whole word: deleting "Sam" must not touch "Samantha".
 */
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function nameRegex(name) {
  return new RegExp(`(?<![\\p{L}\\p{N}_])${esc(name)}(?![\\p{L}\\p{N}_])`, 'gu');
}

/** Returns the string with every whole-word occurrence of each name in `names` replaced by `to`. */
function scrubText(text, names, to) {
  let out = text;
  for (const n of names) if (n && n !== to) out = out.replace(nameRegex(n), () => to);
  return out;
}

/**
 * Keys that hold a game's own words (a phase, a card type, a role, a suit), never a person's name. A user may be called
 * "betting" or "wizard", and rewriting these would freeze the table or change the cards, so they are left alone.
 */
const STRUCTURAL_KEYS = new Set(['phase', 'type', 'kind', 'role', 'status', 'mode', 'suit', 'rank', 'action', 'stage', 'step', 'state', 'color', 'colour', 'trump', 'variant', 'gameId', 'reason', 't', 'id', 'face', 'value', 'shape', 'dir', 'roles', 'types', 'kinds', 'suits', 'phases',
  'deck', 'decks', 'rounds', 'pace', 'difficulty', 'bonus', 'pattern', 'size', 'length', 'level', 'speed', 'goal', 'starter', 'line', 'board']);
// Whole branches that hold the table's settings or a game's rule data (sometimes shared between tables), never a name.
const SKIP_BRANCHES = new Set(['options', 'v', 'variant', 'rules', 'config', 'def']);
const isStructural = (key) => STRUCTURAL_KEYS.has(key) || /(?:Id|Phase|Type|Kind|Role|Suit|Mode)s?$/.test(key);

/** Rewrites strings in place inside plain objects and arrays (Sets and Maps hold only numbers and ids here). */
function scrubDeep(root, names, to) {
  const wanted = [...new Set([].concat(names).filter(Boolean))].filter((n) => n !== to);
  if (!wanted.length) return;
  const seen = new WeakSet();
  const walk = (node) => {
    if (!node || typeof node !== 'object' || seen.has(node)) return;
    seen.add(node);
    if (node instanceof Set || node instanceof Map) return;
    for (const key of Object.keys(node)) {
      const v = node[key];
      if (SKIP_BRANCHES.has(key) && v && typeof v === 'object') continue;
      if (typeof v === 'string') { if (!isStructural(key)) node[key] = scrubText(v, wanted, to); }
      else if (Array.isArray(v) && isStructural(key) && v.every((x) => typeof x === 'string')) continue; // e.g. a list of roles
      else walk(v);
    }
  };
  walk(root);
}

module.exports = { scrubText, scrubDeep };
