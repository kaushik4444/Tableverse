# Game names: trademark and copyright review

**Not legal advice.** This is a working risk review by the engineering team. Owners, registration status and classes were
researched from public sources and are **not verified** on USPTO / EUIPO / DPMA. Before a public (commercial) launch, check
each name in the target markets (a trademark search or a short lawyer review is cheap compared with a forced rename).

## The rule we follow

- **Game rules and mechanics are not protected** by copyright or trademark (those two only: a specific mechanic can still be covered by a **patent**, so check for patents on anything unusual before building it). Implementing "a game where you ..." is generally allowed under those two.
- **Names, logos, artwork, card designs, rule-book wording, and distinctive component sets** are protected.
- So: our own implementation, our own wording, our own art, and a **name that is neither another company's brand nor confusingly similar to it** (spelling variants, sound-alikes and added words can still infringe: check similar marks, not only exact names).
  Where a well-known brand is the natural name, we use a neutral name instead.

## Audit

| Game | Name in app | Risk | Notes / action |
|---|---|---|---|
| Wizard | Wizard | **Medium** | "Wizard" is the trade name of a commercial trick-taking card game (U.S. Games Systems). The word is generic in fantasy, but as a *game title* it is the brand. Not verified. **Recommend a neutral rename before commercial launch** (e.g. "Trick Prophet"); rename only with owner approval. |
| Twenty-nine | Twenty-nine / 29 | Low | Traditional card game, no known owner of the name. |
| Poker | Poker | Low | Generic game name. Avoid "World Series of Poker", "Texas Hold'em" branding of third parties (we only use the generic name). |
| Mind | Mind | **Medium** | Owner decision (2026-11-19): shown as "Mind", internal id `themind` unchanged. "The Mind" is the title of a published game (Pandasaurus / NSV) and "Mind" is close to it. Our implementation is original, with our own cards and wording. Not verified. Keep it under review before a commercial launch. |
| Ludo | Ludo | Low | Generic/traditional name. ("Parcheesi" and "Mensch ärgere dich nicht" are brands/trade names: do not use them.) |
| Go Fish | Go Fish | Low | Traditional children's game. Do not use publisher card artwork. |
| Snakes and Ladders | Snakes and Ladders | Low | Traditional. **Do not use "Chutes and Ladders"** (Hasbro/Milton Bradley trademark). Own board layout is used. |
| Property Rivals | Property Rivals | Low | Neutral name. Avoid "Monopoly", "Free Parking" etc. and the original board, token and card wording. |
| Tic-Tac-Toe | Tic-Tac-Toe | Low | Generic. |
| Four in a Row | Four in a Row | Low-medium | "Connect Four" is a Hasbro trademark; we use the generic descriptive name only. Keep it that way. |
| Take 5 | Take 5 | **Medium-high** | Owner decision (2026-11-19): shown as "Take 5", internal id `penaltyrows` unchanged. "Take 5" is a known English title of AMIGO's "6 nimmt!", and the owner has said they are awaiting a response from AMIGO (that contact is the owner's own; it is not recorded in this repository). Do **not** use "6 nimmt!" or "Category 5", the cow-head artwork or the rule-book text. Own penalty table, own wording and artwork. Not legal advice; not verified. |
| Stage 10 | Stage 10 | **Medium** | Owner decision (2026-11-19): shown as "Stage 10", internal id `stagerummy` unchanged. "Phase 10" is a registered trademark (U.S. Reg. No. 1849974, Mattel) and "Stage 10" is a close variant: a sound-alike can still be confusing. Do **not** use "Phase 10", its card set, logos or phase-card wording. Own cards, own scoring wording. Not verified. |

## Non-affiliation

The in-app rules of Take 5, Stage 10 and Mind say that they are Tableverse's own games, not affiliated with, endorsed by or licensed by the publisher of any similar game. Keep that line, and do not use any publisher's logo, artwork, packaging or rule-book text. The rename itself contacted no publisher and changed no legal setting or legal text.

## Color Clash

Color Clash is Tableverse's own colour-and-number shedding game. Its cards, colour names (Ruby, Sun, Leaf, Sea), action names (Stop, Flip, Take 2, Wild, Wild Take 4), artwork and rules text are written for Tableverse; the 104-card deck and scoring are our own design. The in-app rules end with the non-affiliation line. Name-risk check: "Uno" is a protected title and stays on the never-use list; "Color Clash" was chosen because it names the idea without borrowing that title. Re-check before any marketing use.

## Hidden Miners

Hidden Miners is Tableverse's own hidden-role tunnel game. The rules, card set (tunnel pieces, Lamp / Pick / Cart breaks and repairs, Scout, Collapse), scoring, grid and artwork are written for Tableverse, and the player-facing role names are Digger and Saboteur as plain words. The name avoids the titles of existing commercial games, and the "Saboteur" game title stays on the never-use list as a *title*. The in-app rules end with the non-affiliation line. Re-check before any marketing use.

## Bingo

Bingo is Tableverse's own number-calling card game. "Bingo" is a generic word for the game, so the name is kept as is. The 5×5 card layout (B–I–N–G–O columns, free middle square), call order, win patterns and rules text are written for Tableverse, and the card art is drawn in code. Do not use hall, brand or licensed-game names, or any publisher's card or call sheets.
## Sudoku

- Sudoku is a generic puzzle name, so the game keeps it. Puzzles are generated by Tableverse (`games/sudoku/puzzle.js`), never copied from a publisher, and the grid has its own style.

## Never use

Phase 10, Saboteur (as a game title), 6 nimmt!, Category 5, The Mind (as a title), Connect Four, Chutes and Ladders, Monopoly, Uno, Parcheesi, Scrabble, Catan, Cluedo,
Tetris, Bullhead Run (the removed working title for what is now Take 5), Beer Pong (as a *brand*-style product name), and any publisher's art or rule-book text.

## Other things to keep clean

- **Artwork**: all card and board art is drawn in code (CSS/SVG) or original. No scans, no copied icon sets.
- **Rule text** in `rules` arrays is written in our own words.
- **Fonts and sounds**: only those already licensed in the repository.

## Suggested follow-up (owner decision)

1. Decide whether to rename **Wizard** before any commercial launch (code change is small: `name`, `tagline`, docs, tests). **The Mind** is already shown as **Mind** (owner decision, 2026-11-19).
2. Run a proper trademark search in the target markets for every name in the table.
3. Re-check this table whenever a game is added (see `docs/PLANNED_GAMES.md`).

## Dots and Boxes

- Dots and Boxes is a classic paper game with no publisher-owned name in common use, so the game keeps it. The rules, board, art and icon are Tableverse's own (`games/dotsboxes/`).

## Sea Battle

- "Battleship" is a registered trademark of Hasbro. The game does not use it: the name is Sea Battle, and the sea, ships, markers and screens are Tableverse's own (`games/seabattle/`, `public/games/seabattle.*`).
- A name check is still needed before any release, as for every name in this table. "Sea Battle" is a generic phrase, but check it in the target markets.
## Memory Match

- Memory Match is a generic name for a card-pair game, so the game keeps it. The cards use generic fruit, plant and creature symbols drawn from standard emoji, and the card back and layout are Tableverse's own (`games/memorymatch/`).
## Resource Isles (owner use; access set by the admin game switch)

- "Resource Isles" is Tableverse's working name for its own four-player hex-island game (`games/resourceisles/`, `public/games/resourceisles.*`). The name is a descriptive phrase, not a brand. "Catan" is on the never-use list, and it is not used anywhere in the game, its art or its rules text.
- The board is drawn in code (SVG). Tile names (Timber, Clay, Wool, Grain, Stone) and the rules text are Tableverse's own. Trading with a bank at harbour rates and building roads, settlements and cities are game mechanics, which copyright and trademark do not protect. Patents on any unusual mechanic would still need a check before launch.
- Not verified: a trademark search for the name in the target markets, before any public release.

## Bowling (owner use; access set by the admin game switch)

- "Bowling" is the generic name of the sport and is not a brand. The game uses no league, brand or alley names and no commercial artwork: the lane, pins, ball, icon, how-to pictures and share image are drawn by Tableverse (`games/bowling/`, `public/games/bowling.*`, `public/share/bowling.jpg`).
- Ten-pin scoring (strikes, spares, ten frames) is a public rule set; the code and text are Tableverse's own.
- Not verified: a trademark search for the name in the target markets, before any public release (owner).

## Falling Blocks

- The owner named the game Falling Blocks (2026-11-27). A final name check is still needed before any release, as for every name in this table.
- Tetris is a registered trademark. The game uses no Tetris name, logo or art. Its wells, colours, garbage rules and screens are Tableverse's own (`games/fallingblocks/`, `public/games/fallingblocks.*`).
- Owner to confirm: the seven block shapes are the standard free-form set (I, O, T, S, Z, J, L). They are not Tetris artwork, but the piece set is the part of this idea that the planned list asks to keep distinct.
