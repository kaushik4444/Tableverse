# Tableverse brand: "Round table"

The mark is a round table seen from above with four seats around it and a die on the table. It is drawn like a sticker: chunky ink outlines (`#23314D`), flat fills, no gradients. The name stays Tableverse.

Assets live in `public/brand/` (`svg/` sources, `png/` exports, `favicon.ico`). The SVGs are the source; the PNGs and the root icons (`public/icon*.png`, `apple-touch-icon.png`, `favicon.ico`, `og-image.png`) are exports of them. Browser and install icons, the share image, the top-bar mark, the admin mark and the loading-screen mark use the same drawing.

## Colours
| Name | Value | Use |
|---|---|---|
| Ink | `#23314D` | outlines, text |
| Cream | `#F6EFDF` | default page colour, share image ground |
| Aqua | `#7FE0D8` | app icon ground |
| Table yellow | `#FFD84D` | the table |
| Orange | `#FF7A3D` / `#FF9560` | primary action, one seat, tagline |
| Pink, mint, lilac | `#FF8FB8`, `#6EE7B7`, `#C9B6FF` | seats |

The page colour is a user setting (Settings, Page colour); the brand files use cream and aqua.

## Type
Display: Bagel Fat One. Body: Nunito. Both are self-hosted in `public/fonts/` (OFL). The wordmark in the SVG lockups and cards is supplied as outlines, so they need no font.

## Files
- `mark` (colour), `mark-mono` (uses `currentColor`), `badge` (round, for notifications)
- `lockup` (mark plus name; use the mark alone where width is tight, such as a 360 px top bar)
- `app-icon` (rounded), `app-icon-square` (iOS, full bleed), `app-icon-maskable` (Android, mark inside the safe zone), `favicon` (thicker outlines and a single pip, for 16 to 48 px)
- `social-profile` (1080), `social-banner` (1500x500), `share-card` (1200x630, also `public/og-image.png`)

## Rules
- Keep clear space of one seat width around the mark.
- Do not recolour the seats or table, remove the outlines, or rotate the mark.
- The mark is round; the icon tile is a rounded square.

## Status
Implemented in the application: favicon and icons, web-app manifest (cream theme and background colour), share image and metadata, top-bar mark, admin mark and loading-screen mark.

Not yet verified: the deployed site and link previews, and the install icons on real iPhone and Android devices.
