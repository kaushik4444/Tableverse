# Tableverse brand: "One Box"

One toymaker made all 24 games, and they came in one box. Everything you play with is turned beech and lacquer; everything you read or press is white paper; everything stands on one plain coloured ground.

The mark is the red pawn from that box. The wordmark is `tableverse` in lower case, Jost 600, supplied as outlines so it never waits for a font.

## Colours
| Name | Value | Use |
|---|---|---|
| Sky | `#A9CBEB` | the default ground, app icon, splash, theme colour (the Android checks pin it) |
| Night | `#16182B` | text; the plate of whoever's turn it is |
| Paper | `#FFFFFF` | anything you read or press |
| Red | `#D8351A`, edge `#97230F` | the one main action on a screen |
| Yellow | `#F9C846` | you, your turn |
| Beech | `#EDC38F`, `#D59E61`, edge `#9A6A38` | tables and boards |

Lacquers for seats, suits and pieces: red `#E23A1E`, blue `#1D4ED8`, yellow `#F6B100`, green `#0F8A5A` (as text `#0F7A50`), pink `#F48FB1`, purple `#7A4FCF`, teal `#2BA597`, orange `#F08030`, plus white and ink.

## Type
One family, Jost (SIL OFL, in `public/fonts/`, licence in `public/fonts/OFL.txt`): 400, 500 and 600. Sentence case everywhere.

## Product language
- A table is a round beech top seen from the front. Players are peg dolls that stand around it (`public/pegs/`, `public/avatars.js`).
- **Whose turn it is:** their peg grows, their plate turns night, and the turn token travels to them.
- One red key per screen. Other keys are paper. A key is a solid block with a darker lower edge; it goes down when pressed.
- No glow, no gradient washes, no emoji as icons. Interface icons are line icons (`public/icons.js`, `TvIcons.svg(name)`).
- Each game is shown by a piece from its own box (`public/pieces/<game>.webp`). The admin console keeps the line emblems of `public/game-marks.js`.
- Text that stands on a beech table is always night, whichever ground is chosen: the table is light in every palette.
- Sounds are two instruments, a knock on wood and a wooden bar (`public/sound.js`).
- Palettes (Shop items, the ids are older than the colours): Sky `baize` (default), Butter `boxtop`, Walnut `walnut`, Navy `gabardine`, Oxblood `oxblood`, Sage `sage`, Slate `slate`. Tokens are at the top of `public/onebox.css`; the browser's theme colour is in `PALETTES` in `public/app.js`.

## Files
All brand assets are generated: `node scripts/brand/build-brand.js` writes the SVGs, and `--png` also writes every PNG, `favicon.ico`, `og-image.png`, and the Android launcher icons and splash screens. Rendering needs Playwright and a Chromium:
`NODE_PATH=<dir with playwright> TV_CHROME=<chromium path> node scripts/brand/build-brand.js --png`.

- `scripts/brand/pawn.png`: the pawn the mark is made from; `scripts/brand/wordmark.json`: the outlined wordmark
- `public/brand/`: the mark, the lockups, one-colour versions (white, ink) and their PNG exports
- `public/icon.svg`, `icon-192.png`, `icon-512.png`, `icon-maskable-512.png`, `apple-touch-icon.png`, `favicon.ico`, `og-image.png`
- `android/app/src/main/res/`: launcher icons and splash screens

The How to play pictures are photographs of the real tables. After a change to how a table looks, run `node scripts/howto-all.js` (all games) or `node scripts/howto-all.js ludo chess`.

## Rules
- Keep clear space of half the pawn's width around the mark.
- Do not recolour or tilt the pawn, or put it on a photograph.
- On narrow guest top bars and landscape phones the bar shows the pawn alone.
