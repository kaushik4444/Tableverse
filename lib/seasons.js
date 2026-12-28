'use strict';
/**
 * Seasons: every calendar month (UTC) has a theme with a badge that can only be earned in that month, and Shop items that are only sold in it.
 * The themes come round every year, the badges do not: each one carries its year. Pictures: public/seasons/<theme>.webp and public/badges/season-<theme>.webp.
 */
const THEMES = [['kites', 'Kites'], ['hearts', 'Paper hearts'], ['sprouts', 'Sprouts'], ['umbrellas', 'Umbrellas'], ['bees', 'Bees'], ['lemons', 'Lemons'],
  ['sails', 'Sails'], ['comets', 'Comets'], ['pencils', 'Pencils'], ['lanterns', 'Lanterns'], ['mugs', 'Warm mugs'], ['gifts', 'Gifts']].map(([id, name], i) => ({ id, name, month: i + 1 }));
const NEED = 12; // finished games for the month's badge
const COINS = 40;
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** The season a moment falls in: { key: '2027-01', id, name, month, endsAt }. */
function seasonOf(now = Date.now()) {
  const d = new Date(now), y = d.getUTCFullYear(), m = d.getUTCMonth();
  return { ...THEMES[m], key: `${y}-${String(m + 1).padStart(2, '0')}`, endsAt: new Date(Date.UTC(y, m + 1, 1)).toISOString() };
}
/** The badge of a season, by its ledger id ('season-2027-01') or its key; null for anything else. */
function badgeOf(id) {
  const m = /^(?:season-)?(\d{4})-(0[1-9]|1[0-2])$/.exec(String(id || ''));
  if (!m) return null;
  const t = THEMES[Number(m[2]) - 1];
  return { id: `season-${m[1]}-${m[2]}`, art: `season-${t.id}`, coins: COINS, group: 'Seasons', name: `${t.name} ${m[1]}`, text: `Finish ${NEED} games in ${MONTHS[t.month - 1]} ${m[1]}`, need: NEED };
}

module.exports = { THEMES, NEED, COINS, MONTHS, seasonOf, badgeOf };
