// Generates docs/design/new-exploration/shared/games.js from the real registry.
// Emblems are simple 100x100 SVG primitives. Classes: a = ink fill, b = accent, e = second accent, c = line only.
const path = process.argv[2];
const reg = require(path + '/games/index.js').list();
const E = {
  wizard: '<polygon class="b" points="50,8 60,38 92,38 66,57 76,88 50,69 24,88 34,57 8,38 40,38"/>',
  twentynine: '<rect class="a" x="18" y="14" width="40" height="60" rx="4" transform="rotate(-12 38 44)"/><rect class="b" x="40" y="24" width="40" height="60" rx="4" transform="rotate(10 60 54)"/>',
  poker: '<circle class="a" cx="50" cy="50" r="38"/><circle class="c" cx="50" cy="50" r="26"/><circle class="b" cx="50" cy="50" r="10"/>',
  themind: '<path class="c" d="M8 50Q50 12 92 50Q50 88 8 50Z"/><circle class="b" cx="50" cy="50" r="14"/><circle class="a" cx="50" cy="50" r="5"/>',
  ludo: '<rect class="a" x="16" y="16" width="68" height="68" rx="12"/><circle class="b" cx="34" cy="34" r="6"/><circle class="b" cx="66" cy="34" r="6"/><circle class="b" cx="50" cy="50" r="6"/><circle class="b" cx="34" cy="66" r="6"/><circle class="b" cx="66" cy="66" r="6"/>',
  gofish: '<path class="a" d="M10 50Q40 18 70 50Q40 82 10 50Z"/><polygon class="b" points="68,50 90,32 90,68"/><circle class="b" cx="30" cy="46" r="4"/>',
  snakesladders: '<path class="c" d="M36 10V90M64 10V90"/><path class="a" d="M36 24H64M36 42H64M36 60H64M36 78H64" stroke-width="5"/>',
  propertyrivals: '<rect class="a" x="12" y="46" width="26" height="42"/><rect class="b" x="40" y="20" width="24" height="68"/><rect class="a" x="66" y="58" width="22" height="30"/>',
  penaltyrows: '<rect class="a" x="8" y="70" width="84" height="10"/><rect class="b" x="8" y="50" width="58" height="10"/><rect class="e" x="36" y="14" width="30" height="42" rx="3"/>',
  stagerummy: '<path class="a" d="M8 90H28V72H48V54H68V36H92V90Z"/><circle class="b" cx="78" cy="22" r="8"/>',
  hiddenminers: '<polygon class="a" points="6,90 40,28 58,60 70,42 94,90"/><polygon class="b" points="48,72 56,84 40,84"/>',
  chess: '<path class="a" d="M32 86H68V74H60L58 54H42L40 74H32Z"/><rect class="b" x="26" y="18" width="48" height="16" rx="2"/><rect class="a" x="36" y="34" width="28" height="18"/>',
  carrom: '<rect class="a" x="8" y="8" width="84" height="84" rx="4"/><circle class="c" cx="50" cy="50" r="24"/><circle class="b" cx="50" cy="50" r="9"/><circle class="e" cx="20" cy="20" r="5"/>',
  colorclash: '<circle class="a" cx="38" cy="40" r="26"/><circle class="b" cx="62" cy="40" r="26"/><circle class="e" cx="50" cy="66" r="26"/>',
  bingo: '<rect class="c" x="14" y="14" width="72" height="72" rx="4"/><path class="c" d="M14 38H86M14 62H86M38 14V86M62 14V86"/><circle class="b" cx="74" cy="26" r="11"/>',
  sudoku: '<rect class="a" x="14" y="14" width="26" height="26"/><rect class="b" x="60" y="60" width="26" height="26"/><path class="c" d="M14 40H86M14 60H86M40 14V86M60 14V86"/>',
  dotsboxes: '<rect class="b" x="20" y="20" width="30" height="30"/><circle class="a" cx="20" cy="20" r="4"/><circle class="a" cx="50" cy="20" r="4"/><circle class="a" cx="80" cy="20" r="4"/><circle class="a" cx="20" cy="50" r="4"/><circle class="a" cx="50" cy="50" r="4"/><circle class="a" cx="80" cy="50" r="4"/><circle class="a" cx="20" cy="80" r="4"/><circle class="a" cx="50" cy="80" r="4"/><circle class="a" cx="80" cy="80" r="4"/>',
  seabattle: '<path class="c" d="M6 70Q18 62 30 70T54 70T78 70T94 70"/><path class="a" d="M22 44H78L68 60H32Z"/><rect class="b" x="44" y="28" width="12" height="16"/>',
  fallingblocks: '<rect class="a" x="14" y="62" width="22" height="22"/><rect class="b" x="38" y="62" width="22" height="22"/><rect class="a" x="62" y="62" width="22" height="22"/><rect class="e" x="38" y="38" width="22" height="22"/>',
  memorymatch: '<rect class="a" x="10" y="22" width="34" height="50" rx="4" transform="rotate(-8 27 47)"/><rect class="b" x="56" y="30" width="34" height="50" rx="4" transform="rotate(8 73 55)"/><circle class="e" cx="73" cy="55" r="7"/>',
  resourceisles: '<polygon class="a" points="36,18 55,29 55,51 36,62 17,51 17,29"/><polygon class="b" points="64,38 83,49 83,71 64,82 45,71 45,49"/>',
  bowling: '<circle class="a" cx="50" cy="18" r="6"/><circle class="a" cx="40" cy="34" r="6"/><circle class="a" cx="60" cy="34" r="6"/><circle class="a" cx="30" cy="50" r="6"/><circle class="a" cx="50" cy="50" r="6"/><circle class="a" cx="70" cy="50" r="6"/><circle class="b" cx="50" cy="78" r="14"/>',
  tictactoe: '<path class="c" d="M36 10V90M64 10V90M10 36H90M10 64H90" stroke-width="4"/><path class="a" d="M14 14L30 30M30 14L14 30" stroke-width="5"/><circle class="b" cx="78" cy="22" r="8"/>',
  fourinarow: '<rect class="a" x="8" y="18" width="84" height="64" rx="6"/><circle class="b" cx="24" cy="34" r="6"/><circle class="e" cx="40" cy="34" r="6"/><circle class="b" cx="56" cy="34" r="6"/><circle class="e" cx="72" cy="34" r="6"/><circle class="e" cx="24" cy="54" r="6"/><circle class="b" cx="40" cy="54" r="6"/><circle class="b" cx="56" cy="54" r="6"/><circle class="e" cx="72" cy="54" r="6"/>',
};
const games = reg.map((g) => {
  if (!E[g.id]) throw new Error('missing emblem ' + g.id);
  return {
    id: g.id, name: g.name, tagline: g.tagline,
    min: g.seats.min, max: g.seats.max, defaultSeats: g.seats.default,
    ruleTitles: g.ruleTitles, rules: g.rules, emblem: E[g.id],
  };
});
const sample = { tableCode: 'KQ7M2X', host: 'Priya', game: 'Go Fish', seatsTaken: 3, seatsTotal: 5, guestHours: 2 };
const out = '/* Generated from the game registry (names, taglines, seat ranges, rules). Prototype content only; not used by the app. */\n' +
  'window.TV_GAMES = ' + JSON.stringify(games, null, 1) + ';\n' +
  'window.TV_SAMPLE = ' + JSON.stringify(sample, null, 1) + ';\n';
require('fs').writeFileSync(process.argv[3], out);
console.log('games', games.length, 'bytes', out.length);
