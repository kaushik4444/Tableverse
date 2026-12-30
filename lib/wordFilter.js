'use strict';
/**
 * Hides slurs and strong insults in chat: "word" becomes "w***". Only whole words are matched, so ordinary words that contain one
 * (Scunthorpe, classic, cockpit) stay as they are. Mild swearing between friends is left alone. This is a first line, not a judge:
 * blocking, reporting and the owner's review do the rest (docs/CHAT_MODERATION.md). The list is deliberately short.
 */
const WORDS = [
  // slurs
  'nigger', 'nigga', 'niggers', 'niggas', 'faggot', 'fag', 'faggots', 'fags', 'kike', 'spic', 'chink', 'gook', 'wetback', 'tranny', 'paki', 'coon', 'retard', 'retards', 'retarded', 'dyke',
  // strong insults and sexual words
  'cunt', 'cunts', 'whore', 'whores', 'slut', 'sluts', 'motherfucker', 'motherfuckers', 'fuck', 'fucker', 'fuckers', 'fucking', 'fucked', 'cocksucker', 'pussy', 'rapist', 'rape', 'kys',
  // Hindi and Urdu, in Latin letters
  'madarchod', 'madarchodh', 'behenchod', 'bhenchod', 'benchod', 'bhosdike', 'chutiya', 'chutiye', 'gaandu', 'gandu',
  // Telugu, in Latin letters
  'lanja', 'lanjakodaka',
  // German
  'fotze', 'hurensohn', 'schlampe', 'missgeburt', 'kanake',
];
const LIST = new Set(WORDS);
const LOOKALIKE = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', '@': 'a', $: 's' };
const plain = (word) => word.toLowerCase().replace(/[013457@$]/g, (c) => LOOKALIKE[c]);
const listed = (word) => { const w = plain(word); return LIST.has(w) || LIST.has(w.replace(/(.)\1{2,}/g, '$1')); }; // "fuuuuck" too; a normal double letter stays

/** The text with listed words masked: the first character and one star for each other one, so its length does not change. */
function mask(text) {
  if (typeof text !== 'string' || !text) return '';
  return text.replace(/[\p{L}\p{N}@$]+/gu, (word) => (listed(word) ? word[0] + '*'.repeat(word.length - 1) : word));
}

module.exports = { mask, WORDS };
