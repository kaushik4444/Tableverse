# Tableverse brand: "Turns"

The mark is four quarter discs set around a small square, like four players around a table seen from above, or four turns of play. The quarter at lower left is gold: it is you, and the seat whose turn it is. Gold means "you / your turn / the main action" across the product, and a composition uses one gold element.

The wordmark is `tableverse` in lower case, set in Archivo at its widest (wdth 125, wght 800) and supplied as outlines, so it never waits for a font.

## Colours
| Name | Value | Use |
|---|---|---|
| Felt | `#143F2E` | brand ground, app icon, splash, theme colour (the Android checks pin it) |
| Ivory | `#F4EFE4` | the three other seats; text on felt |
| Turn gold | `#F2B630` | you, your turn, the primary action |
| Ink | `#15130F` | text on paper; the mark on light grounds |
| Paper | `#FAF7F0` | cards and sheets on the felt |

On light grounds use `symbol-on-light.svg` and the `-on-light` lockups: the seats turn ink and the gold deepens to `#E2A01F` for contrast.

## Type
One family, Archivo (SIL OFL, bundled in `public/fonts/`, licence in `public/fonts/OFL.txt`):
- display (headings, the table code, big numbers): weight 800 with `font-variation-settings: "wdth" 118`. Set it with `font-variation-settings`, not `font-stretch`: the `font` shorthand resets `font-stretch`, so the width would silently drop.
- text: weight 500 for body, 600 to 700 for labels and buttons, normal width.
- Sentence case everywhere. No upper-case tracked "eyebrow" labels.

## Product language
- The ground is cloth (the colourway's felt). Surfaces are paper cards: no outline, a soft shadow, 16 px radius.
- Icons are 24 px line icons (`public/icons.js`, `TvIcons.svg(name)`), 1.9 px round strokes, in `currentColor`. Interface controls never use emoji.
- Every game has an emblem (`public/game-marks.js`): a flat pictogram on its own field colour in a rounded square (23 % radius). Emblems use the shared ivory, ink, gold and red, plus the field colour. No gradients, no outlines.
- Colourways (Shop items): Box top, Baize (default), Walnut, Gabardine, Oxblood, Sage, Slate. Their tokens live at the top of `public/tv.css`; the theme colour per colourway is in `PALETTES` in `public/app.js`.

## Files
All assets are generated: `node scripts/brand/build-brand.js` writes the SVGs, and `--png` also writes every PNG, `favicon.ico`, `og-image.png` and the Android launcher icons and splash screens. Rendering needs Playwright and a Chromium:
`NODE_PATH=<dir with playwright> TV_CHROME=<chromium path> node scripts/brand/build-brand.js --png`.
`--inline` prints the inline top-bar lockup used in `public/app.js`.

- `public/brand/symbol*.svg`: the mark on felt, on light, and one-colour (ivory, ink)
- `public/brand/lockup-horizontal-*`, `lockup-stacked-*`: mark plus wordmark, on dark and light
- `public/brand/app-icon.svg`, `favicon.svg` (a smaller centre gap, for 16 to 48 px)
- `public/brand/png/`: exports of the above
- `public/icon.svg`, `icon-192.png`, `icon-512.png`, `icon-maskable-512.png`, `apple-touch-icon.png`, `favicon.ico`, `og-image.png`
- `android/app/src/main/res/`: launcher icons (the mark sits inside the adaptive-icon safe zone) and splash screens
- `scripts/brand/wordmark.json`: the outlined wordmark (path, advance, x-height)

## Rules
- Keep clear space of one quarter disc around the mark.
- Do not recolour or move the gold quarter, add outlines, or rotate the mark.
- Below 480 px wide (guest top bar) and on landscape phones the top bar shows the mark alone.
