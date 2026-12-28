# "One Box" redesign: review guide

A new look, layout, sound and set of pieces for Tableverse on web, mobile web and the Android app. The idea: one toymaker made all 24 games, and they came in one box. Game rules, server messages, `data-act` names, palette ids and Shop prices are unchanged. The brand is documented in `docs/BRAND.md`.

## Before and after

| Screen | Before | After |
|---|---|---|
| Home, desktop | ![](before/home-1440.jpg) | ![](after/home-1440.jpg) |
| Home, phone | ![](before/home-390.jpg) | ![](after/home-390.jpg) |
| Game sheet, phone | ![](before/sheet-390.jpg) | ![](after/sheet-390.jpg) |
| Lobby, phone | ![](before/lobby-390.jpg) | ![](after/lobby-390.jpg) |
| Lobby, desktop | ![](before/lobby-1440.jpg) | ![](after/lobby-1440.jpg) |
| Poker, desktop | ![](before/g-poker-1440.jpg) | ![](after/g-poker-1440.jpg) |
| Ludo, phone | ![](before/g-ludo-390.jpg) | ![](after/g-ludo-390.jpg) |
| Mystic Tricks, phone | ![](before/g-wizard-390.jpg) | ![](after/g-wizard-390.jpg) |
| Chess, phone | ![](before/g-chess-390.jpg) | ![](after/g-chess-390.jpg) |
| Resource Isles, desktop | ![](before/g-resourceisles-1440.jpg) | ![](after/g-resourceisles-1440.jpg) |
| Shop, phone | ![](before/shop-390.jpg) | ![](after/shop-390.jpg) |

## Test it locally

No database is needed: guest play runs in memory.

```bash
git fetch origin
git switch development
npm ci
GUEST_PLAY_ENABLED=true PORT=3000 npm start      # Windows PowerShell: $env:GUEST_PLAY_ENABLED="true"; npm start
```

Open http://localhost:3000 and:

1. **Home** at desktop, 820 px, 390 px and 320 px. Tap a peg under "How many of you?": only games for that many players stay.
2. **Play as a guest**, tap a game, **Start a table**, then start with bots. Watch the turn token travel around the table. Try Poker, Ludo, Chess and Mystic Tricks.
3. **Landscape phone** (667 × 375): the top bar and the More menu fit.
4. **Settings → Table theme**: Baize, Sky and Butter are free; the other five are bought in the Shop, where a tap shows the whole app in one first.
5. **How to play**: the pictures are photographs of the new tables.
6. **Sound on**: knocks, cards, wins.
7. **Keyboard**: every control shows a focus ring. **Reduced motion** in the system settings turns the movement off.
8. Signed-in screens need the local database: see `docs/LOCAL_DEVELOPMENT.md`.

Automated checks: `npm run build`, `npm test`, `npm run test:ui`. Android: `npx cap sync android`, then open the project in Android Studio.

## What changed

| Area | Now |
|---|---|
| Identity | "Your Seat" mark, Jost wordmark, baize ground, the caption "Your friends. Your games. One table."; every icon, splash and share card regenerated |
| Styles | `public/onebox.css` holds the design; it is loaded unlayered, after `style.css`, `table.css` and `game-ux.css` (each in a cascade layer), and each game has its own stylesheet after it |
| Pieces and players | Rendered wooden pieces (`public/pieces/`) and peg dolls (`public/pegs/`) replace the emblems and the drawn characters |
| Home, game sheet, lobby, sign-in, profile, shop, leaders, friends, settings, admin, mail pages, scorecard | New layout |
| Table frame and all 24 boards | Redrawn |
| Characters | Made again from separate layers (face, beard, hair, glasses, shirt); more hairstyles and colours; "Surprise me" |
| Mystic Tricks | Character art on a dark wall, framed in the colour of its people; the number and the emblem stand in the corner |
| Pieces | 60 small pieces for 12 games in `public/pieces/kit/` |
| Themes | Eight grounds retuned; a ring in the theme's colour on every round table |
| Admin | A read-only "Shop & badges" tab |
| Turn signal | New: a token travels to the player whose turn it is, and their peg grows |
| Motion | Cards and pieces move from where they came, and a new piece moves once when it arrives (`public/motion.js`); loops that only decorated are gone |
| Sound | All 42 cues rebuilt from two wooden instruments; names unchanged |
| How to play | All pictures retaken with `scripts/howto-all.js`; Bowling has pictures for the first time |
| Removed | `tv.css`, `refresh.css` and the Archivo fonts (no longer loaded anywhere) |
| New for players | Change the game without leaving the table, tonight's score, Pick for us, tabletops, saving up for an item |
| Later additions | First-game tips and Play the bots, weekly table challenge, bot skill, Bowling rebuilt on real pin physics, one loading animation everywhere, bigger boards on tablets, share pictures for every game |
| Rules | Not changed, except how Bowling decides a roll (scoring is the same) |
| Server | One new message, `changeGame`; one new room field, `score`; one new staff route, `GET /api/admin/economy`; the challenge routes under `/api/me/challenge` |
| Saved data | Three additive migrations, 052, 053 and 054 |

## Tests changed

Tests that pinned the old look were updated with the same intent: colours, class names of redrawn parts, and changed wording. One limit moved: the phone home page is longer because each game now shows its piece, so the page-length budget in `tests/ui/mobile-fit.js` is `1350 + 200 per row of three games`.

## Shop items and badges
Hats, outfits, dice sets, pawn sets and badges are rendered with the same camera and materials as the first pieces, then saved as WebP:
`public/pegs/hat-<id>.webp`, `public/pegs/wear-<name>.webp` (one layer over the body, under the head), `public/pieces/die-<name><1-6>.webp`,
`public/pieces/pawn-<name>-<colour>.webp` and `public/badges/<badge id>.webp`. Dice and pawns are read through CSS variables (`--die1`, `--pawn-red`),
so a worn set replaces them everywhere. `tests/coins.test.js`, `tests/achievements.test.js`, `tests/look.test.js` and `tests/game-art.test.js` fail when an item for sale or a badge has no picture.
