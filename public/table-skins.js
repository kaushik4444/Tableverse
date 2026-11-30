/* Table looks, unlocked by the overall level. The felt colours are the page's two background colours (--felt-1, --felt-2).
 * Pure: the rules are the same in the browser and in tests (module.exports under Node). Unlocking uses the level the server
 * computes (lib/xp.js): a skin the player has not reached is shown locked, and the first skin is always open. */
(function (root) {
  'use strict';
  const SKINS = [
    { id: 'classic', name: 'Classic green', level: 1, felt1: '#153228', felt2: '#071510' },
    { id: 'midnight', name: 'Midnight blue', level: 3, felt1: '#1b2b4a', felt2: '#080d1c' },
    { id: 'ember', name: 'Ember red', level: 5, felt1: '#4a1c1c', felt2: '#160707' },
    { id: 'gold', name: 'Gold rush', level: 8, felt1: '#4a3a12', felt2: '#15110a' },
  ];
  const DEFAULT = 'classic';
  const skinById = (id) => SKINS.find((s) => s.id === id) || null;
  /** Whether a level has reached this skin. A missing or bad level is level 1. */
  const levelOf = (level) => { const n = level === null || level === undefined || level === '' ? NaN : Number(level); return Number.isFinite(n) ? n : 1; };
  const unlocked = (skin, level) => Boolean(skin) && levelOf(level) >= skin.level;
  /** The skin to use: the saved one when it is known and unlocked, otherwise the classic look. */
  const effective = (savedId, level) => { const s = skinById(savedId); return s && unlocked(s, level) ? s : skinById(DEFAULT); };
  const api = { SKINS, DEFAULT, skinById, unlocked, effective };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.TvSkins = api;
})(typeof self !== 'undefined' ? self : this);
