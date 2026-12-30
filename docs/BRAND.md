# Tableverse brand: "One Box"

One toymaker made all 33 games, and they came in one box. Everything you play with is turned beech and lacquer; everything you read or press is white paper; everything stands on one plain coloured ground.

The mark is "Your Seat": a round beech table from above with a card and a red die on it, three curved seats in cream and yours in yellow. On light grounds the three seats are baize green.

The caption is: Your friends. Your games. One table. The wordmark is `tableverse` in lower case, Jost 600, supplied as outlines so it never waits for a font.

## Colours
| Name | Value | Use |
|---|---|---|
| Baize | `#2D5A47`, edge `#183A2C` | the default ground, app icon, splash, theme colour (the Android checks pin it) |
| Night | `#16182B` | text; the plate of whoever's turn it is |
| Paper | `#FFFFFF` | anything you read or press |
| Cream | `#FBF4E2` | text on baize |
| Red | `#D8351A`, edge `#97230F` | the one main action on paper, on a yellow strip and on light grounds |
| Yellow | `#F9C846`, edge `#C08D10` | you, your turn; the main action on baize |
| Beech | `#EDC38F`, `#D59E61`, edge `#9A6A38` | tables and boards |

Lacquers for seats, suits and pieces: red `#E23A1E`, blue `#1D4ED8`, yellow `#F6B100`, green `#0F8A5A` (as text `#0F7A50`), pink `#F48FB1`, purple `#7A4FCF`, teal `#2BA597`, orange `#F08030`, plus white and ink.

## Type
One family, Jost (SIL OFL, in `public/fonts/`, licence in `public/fonts/OFL.txt`): 400, 500 and 600. Sentence case everywhere.

## Product language
- A table is a round beech top seen from the front. Players are peg dolls that stand around it (`public/pegs/`, `public/avatars.js`).
- **Whose turn it is:** their peg grows, their plate turns night, and the turn token travels to them.
- One main key per screen: yellow on baize, red on paper and on light grounds. Other keys are paper. A key is a solid block with a darker lower edge; it goes down when pressed.
- No glow, no gradient washes, no emoji as icons. Interface icons are line icons (`public/icons.js`, `TvIcons.svg(name)`).
- Each game is shown by a piece from its own box (`public/pieces/<game>.webp`). The admin console keeps the line emblems of `public/game-marks.js`.
- Text that stands on a beech table is always night, whichever ground is chosen: the table is light in every palette.
- Kings, queens and jacks are peg dolls (`public/cards/`), used by Poker and 29. Go Fish has a sea creature for each rank instead.
- The Mystic Tricks deck (`public/wizard-cards.js`, card rules in `public/table.css`, art in `public/cards/mystic/`) uses the character art on a dark wall, framed in one colour per people: Humans red, Dwarves gold, Elves green, Giants blue. The Mystic is lilac and the Fool silver, so no two cards share a frame colour. Each card keeps its number and emblem in the same colour. The card back is the one the player chose.
- Every game's small pieces are in `public/pieces/kit/`, rendered with the same light as the rest. In code: `TvIcons.g('lamp')` for a piece that is named in `PIECE` (`public/icons.js`).
- **Motion:** a piece moves once, when it arrives, and says what happened: a house drops, a line is drawn, a chess piece slides. `public/motion.js` finds what is new; the movements are in the "motion" part of `public/onebox.css`. Nothing moves with reduced motion.
- Tabletops from the Shop change `--top-art`, `--beech` and `--beech-edge` (`[data-top]` in `public/onebox.css`). Every top is light, because the words on a table are night.
- Sounds are two instruments, a knock on wood and a wooden bar (`public/sound.js`).
- Every round table has a ring in the ground's colour, so the table belongs to the theme. The main key is yellow on dark grounds and red on light ones.
- Palettes (Shop items, the ids are older than the colours): Baize `baize` (default), Sky `sky` and Butter `boxtop` are free; Walnut `walnut`, Navy `gabardine`, Oxblood `oxblood`, Sage `sage`, Slate `slate`. Tokens are at the top of `public/onebox.css`; the browser's theme colour is in `PALETTES` in `public/app.js`.

## Files
All brand assets are generated: `node scripts/brand/build-brand.js` writes the SVGs, and `--png` also writes every PNG, `favicon.ico`, `og-image.png`, and the Android launcher icons and splash screens. Rendering needs Playwright and a Chromium:
`NODE_PATH=<dir with playwright> TV_CHROME=<chromium path> node scripts/brand/build-brand.js --png`.

- The mark is one flat drawing, in `build-brand.js`, `public/app.js` (`MARK`), `public/index.html` and `scripts/promo/stage.html`; a test keeps them the same. `scripts/brand/wordmark.json`: the outlined wordmark
- `public/brand/`: the mark, the lockups, one-colour versions (white, ink) and their PNG exports
- `public/icon.svg`, `icon-192.png`, `icon-512.png`, `icon-maskable-512.png`, `apple-touch-icon.png`, `favicon.ico`, `og-image.png`
- `android/app/src/main/res/`: launcher icons and splash screens

The How to play pictures are photographs of the real tables. After a change to how a table looks, run `node scripts/howto-all.js` (all games) or `node scripts/howto-all.js ludo chess`.

The pictures that chats show for a shared game (`public/share/<game>.jpg`) come from `scripts/brand/share-cards.js`; run it after a new game, piece or game line.

## Rules
- Keep clear space of one seat's length around the mark.
- Do not recolour the table, the card or the die, turn the mark, or put it on a photograph. Your seat is always the one at the bottom.
- On narrow guest top bars and landscape phones the bar shows the mark alone.
