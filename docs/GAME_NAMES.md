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
| Mystic Tricks | Mystic Tricks (internal id `wizard`) | **Not verified** (two-word name) | Owner decision (2026-12-04): the game is shown as "Mystic Tricks" instead of "Wizard", which is a registered word mark for card games (see the note below). "Mystic Tricks" was checked only with web searches: no product or registration with that exact name turned up, but MYSTIC WIZARD and MYSTIC CARDS are registered, so the name needs a formal register search (IP India, EUIPO, USPTO) before a commercial launch. The deck's cards are now **Mystic** (internal type `wizard`) and **Fool** (type `jester`) in the rules, the table and the card art. **Still open:** the card-art comments in `public/wizard-cards.js` say the artwork is "original Ken Fisher / Amigo" card art. That contradicts the rule in this file that no publisher artwork is used. Check where the art came from, and replace it if it was copied from the publisher. Not legal advice; not verified. |
| Twenty-nine | Twenty-nine / 29 | Low | Traditional card game, no known owner of the name. |
| Poker | Poker | Low | Generic game name. Avoid "World Series of Poker", "Texas Hold'em" branding of third parties (we only use the generic name). |
| Silent Count | Silent Count (internal id `themind`) | **Not verified** (two plain words) | Owner decision (2026-12-30): "Silent Count" instead of "Mind", which was close to "The Mind", the title of a published game (Pandasaurus / NSV). Our implementation is original, with our own cards and wording. |
| Ludo | Ludo | Low | Generic/traditional name. ("Parcheesi" and "Mensch ärgere dich nicht" are brands/trade names: do not use them.) |
| Go Fish | Go Fish | Low | Traditional children's game. Do not use publisher card artwork. |
| Snakes and Ladders | Snakes and Ladders | Low | Traditional. **Do not use "Chutes and Ladders"** (Hasbro/Milton Bradley trademark). Own board layout is used. |
| Mindicoat | Mindicoat | Low | Traditional Indian card game, also written Mendikot or Mindi Coat, close to Dehla Pakad. A generic name with no known owner. Standard cards. See its section below. |
| Wild Weather | Wild Weather | **Not verified** (two plain words) | Our own game, name, cards and wording. See its section below. |
| Property Rivals | Property Rivals | Low | Neutral name. Avoid "Monopoly", "Free Parking" etc. and the original board, token and card wording. |
| Tic-Tac-Toe | Tic-Tac-Toe | Low | Generic. |
| Four in a Row | Four in a Row | Low-medium | "Connect Four" is a Hasbro trademark; we use the generic descriptive name only. Keep it that way. |
| Penalty Rows | Penalty Rows | **Not verified** (generic name) | Owner decision (2026-12-03): the game is shown as "Penalty Rows" again, its original name, after being "Take 5" from 2026-11-19. Internal id `penaltyrows` unchanged. "Take 5" is a known English title of AMIGO's "6 nimmt!", so it is not used. Do **not** use "6 nimmt!" or "Category 5", the cow-head artwork or the rule-book text. Own penalty table, own wording and artwork. Not legal advice; not verified. |
| Stage Rummy | Stage Rummy (internal id `stagerummy`) | Low-medium | Owner decision (2026-12-30): "Stage Rummy" instead of "Stage 10", which was a close variant of "Phase 10", a registered trademark (U.S. Reg. No. 1849974, Mattel). Do **not** use "Phase 10", "Stage 10", its card set, logos or phase-card wording. Not verified. |

## Non-affiliation

The in-app rules of Penalty Rows, Stage Rummy, Silent Count, Flup and Wild Weather say that they are Tableverse's own games, not affiliated with, endorsed by or licensed by the publisher of any similar game. Keep that line, and do not use any publisher's logo, artwork, packaging or rule-book text. The rename itself contacted no publisher and changed no legal setting or legal text.

## Flup

Flup (shown as "Color Clash" until 2026-12-30) is Tableverse's own colour-and-number shedding game. Its cards, colour names (Ruby, Sun, Leaf, Sea), action names (Stop, Flip, Take 2, Wild, Wild Take 4), artwork and rules text are written for Tableverse; the 104-card deck and scoring are our own design. The in-app rules end with the non-affiliation line. Name-risk check: "Uno" is a protected title and stays on the never-use list; "Color Clash" was chosen because it names the idea without borrowing that title. Re-check before any marketing use.

## Mindicoat

Mindicoat is a traditional partnership game from India about catching the four tens. The name is the common name of the game and is written in several ways (Mindicoat, Mendikot, Mindi Coat); no publisher is known to own it. The rules are public. The table, the wording and the pictures are Tableverse's own, and the cards are the standard deck that 29 and Poker use. Not verified: a register search in India before a commercial launch.

## Wild Weather

Wild Weather is Tableverse's own shedding game for two to eight players: colours, numbers, specials, and a weather deck that hits the whole table. Shedding cards by colour or number, trading hands and event cards are game mechanics that many published games share; copyright and trademark do not protect them. What is ours: the name, the four colours (Sun, Rain, Breeze, Dusk), the card names (Detour, Trade Winds, Downpour, Parcel, Forecast, Cloudburst, Umbrella, Storm), the sixteen kinds of weather, the numbers in the deck, the scoring, the rules text and every picture (rendered for Tableverse). The in-app rules end with the non-affiliation line.

- Keep names, card names, event names and wording of published games with event cards out of the game, its rules and its marketing. Never call it "like" one of them.
- Not verified: "Wild Weather" is two plain words, so check the target markets for games with that title before a public release.

## Hidden Miners

Hidden Miners is Tableverse's own hidden-role tunnel game. The rules, card set (tunnel pieces, Lamp / Pick / Cart breaks and repairs, Scout, Collapse), scoring, grid and artwork are written for Tableverse, and the player-facing role names are Digger and Saboteur as plain words. The name avoids the titles of existing commercial games, and the "Saboteur" game title stays on the never-use list as a *title*. The in-app rules end with the non-affiliation line. Re-check before any marketing use.

## Bingo

Bingo is Tableverse's own number-calling card game. "Bingo" is a generic word for the game, so the name is kept as is. The 5×5 card layout (B–I–N–G–O columns, free middle square), call order, win patterns and rules text are written for Tableverse, and the card art is drawn in code. Do not use hall, brand or licensed-game names, or any publisher's card or call sheets.
## Sudoku

- Sudoku is a generic puzzle name, so the game keeps it. Puzzles are generated by Tableverse (`games/sudoku/puzzle.js`), never copied from a publisher, and the grid has its own style.

## Never use

Phase 10, Stage 10, Color Clash, Saboteur (as a game title), 6 nimmt!, Category 5, The Mind (as a title), Connect Four, Chutes and Ladders, Monopoly, Uno, Parcheesi, Scrabble, Catan, Cluedo,
Tetris, Frantic, Bullhead Run (the removed working title for what is now Penalty Rows), Beer Pong (as a *brand*-style product name), and any publisher's art or rule-book text.

## Other things to keep clean

- **Artwork**: all card and board art is drawn in code (CSS/SVG) or original. No scans, no copied icon sets.
- **Rule text** in `rules` arrays is written in our own words.
- **Fonts and sounds**: only those already licensed in the repository.

## Suggested follow-up (owner decision)

1. Done 2026-12-04: the game is shown as **Mystic Tricks** (id `wizard`). Still open: a formal search for Mystic Tricks, and the card-art origin check (see the Mystic Tricks row). **The Mind** is already shown as **Mind** (owner decision, 2026-11-19).
2. Run a proper trademark search in the target markets for every name in the table.
3. Re-check this table whenever a game is added (see `docs/PLANNED_GAMES.md`).

## Dots and Boxes

- Dots and Boxes is a classic paper game with no publisher-owned name in common use, so the game keeps it. The rules, board, art and icon are Tableverse's own (`games/dotsboxes/`).

## Sea Battle

- "Battleship" is a registered trademark of Hasbro. The game does not use it: the name is Sea Battle, and the sea, ships, markers and screens are Tableverse's own (`games/seabattle/`, `public/games/seabattle.*`).
- A name check is still needed before any release, as for every name in this table. "Sea Battle" is a generic phrase, but check it in the target markets.
## Memory Match

- Memory Match is a generic name for a card-pair game, so the game keeps it. The cards use generic fruit, plant and creature pictures modelled for Tableverse (`public/pieces/memory`), and the card back and layout are Tableverse's own (`games/memorymatch/`).
## Resource Isles (owner use; access set by the admin game switch)

- "Resource Isles" is Tableverse's working name for its own three-to-six-player hex-island game (`games/resourceisles/`, `public/games/resourceisles.*`). The name is a descriptive phrase, not a brand. "Catan" is on the never-use list, and it is not used anywhere in the game, its art or its rules text.
- The board is drawn in code (SVG). Tile names (Timber, Clay, Wool, Grain, Stone) and the rules text are Tableverse's own. Trading with a bank at harbour rates and building roads, settlements and cities are game mechanics, which copyright and trademark do not protect. Patents on any unusual mechanic would still need a check before launch.
- Not verified: a trademark search for the name in the target markets, before any public release.

## Bowling (access set by the admin game switch)

- "Bowling" is the generic name of the sport and is not a brand. The game uses no league, brand or alley names and no commercial artwork: the lane, pins, ball, icon, how-to pictures and share image are drawn by Tableverse (`games/bowling/`, `public/games/bowling.*`, `public/share/bowling.jpg`).
- Ten-pin scoring (strikes, spares, ten frames) is a public rule set; the code and text are Tableverse's own.
- Not verified: a trademark search for the name in the target markets, before any public release (owner).

## Pool

"Pool" and "eight-ball" are generic names of a traditional game, so the name is kept as is. The table, the balls, the cue, the physics and the rules text are made for Tableverse. The two groups are called "plain" and "striped" in our own words. Do not use the names, logos or look of any pool app, league, tour, cloth or cue maker ("8 Ball Pool" is the title of a well-known app: do not use it as a title or in marketing).

## Cup Pong

"Cup Pong" describes the game: a ball is thrown into cups. Ours is played with lemonade, and nothing in it shows or mentions alcohol. The cups, the lemonade stand, the physics and the rules text are made for Tableverse. Always write the name in full: "Pong" alone is a registered title of a video game, and "Beer Pong" stays on the never-use list. Do not use the look of any maker's branded cup.

## Falling Blocks

- The owner named the game Falling Blocks (2026-11-27). A final name check is still needed before any release, as for every name in this table.
- Tetris is a registered trademark. The game uses no Tetris name, logo or art. Its wells, colours, garbage rules and screens are Tableverse's own (`games/fallingblocks/`, `public/games/fallingblocks.*`).
- Owner to confirm: the seven block shapes are the standard free-form set (I, O, T, S, Z, J, L). They are not Tetris artwork, but the piece set is the part of this idea that the planned list asks to keep distinct.

## Secret Clues

- "Secret Clues" is a plain description of the game: two teams, one-word clues, a hidden key. Giving one-word clues for words on a shared board is a game mechanic. The published game best known for it, and its name, are not used anywhere in the game, its rules or its art.
- The word list (over 300 everyday words) and the links between words were written for Tableverse (`games/secretclues/words.js`), not taken from another game. Our own terms are used throughout: clue giver, guessers, key, trap, nobody's word. The teams' marks (disc and triangle), the tray and the pictures are Tableverse's own.
- The in-app rules end with the line that says the game is not affiliated with any publisher.
- Not verified: a trademark search for the name in the target markets, before any public release (owner).

## Name Place Animal Thing

Owner decision (2026-12-30): shown under its traditional name; it was "Place Animal Thing" before. The id `placeanimal` is unchanged.

- Name, Place, Animal, Thing is a traditional paper game with no owner, played under many names. The game uses that name. Trade names of published category games are not used.
- The bots' word lists, the box sets and the wording of the rules were written for Tableverse (`games/placeanimal/words.js`). They hold general words, place names and first names, and no brand names.
- Not verified: a trademark search for the name in the target markets, before any public release (owner).

## Darts and Archery

- Both are generic names of traditional sports, so the names are kept as they are. The boards, the bow, the physics and the rules text are made for Tableverse. Do not use the names, logos or look of any darts or archery federation, tournament or app.

## Smash Bricks

- A bat, a ball and a wall of bricks is an old game idea with many versions. "Breakout" and "Arkanoid" are titles of published games and must not be used. The walls, pieces and rules text are Tableverse's own (`games/smashbricks/`, `public/games/smashbricks.*`).
- Not verified: a trademark search for the name in the target markets, before any public release (owner). Apps with similar names exist.

## New names of 2026-12-30 (owner decision)

The owner chose new names after a plain web search, which is not a search of any trademark register. The ids did not change.

| Id | Was | Now | Why, and what the search showed |
|---|---|---|---|
| `colorclash` | Color Clash | **Flup** | "Color Clash" is a published card game (Blue Orange Games) and a mobile app. No game, app or mark called "Flup" was found; there are several "Flip" marks for card games. |
| `stagerummy` | Stage 10 | **Stage Rummy** | "Phase 10" is a registered trademark for card games; without the number the name only describes the game. |
| `themind` | Mind | **Silent Count** | "The Mind" is a published game. No exact match for "Silent Count" was found. |
| `placeanimal` | Place Animal Thing | **Name Place Animal Thing** | Its traditional name. A boxed game is sold under that name too. |

- Rejected because they are taken: Kolo, Oko, Hush, Hush Mind, Hue Hustle, Hue Turn, Rulo, Tiko.
- **Mystic Tricks:** no exact match; a game called "Mystery Tricks" exists. **Wild Weather:** a small web-published card game used the name in 2013. No match for Secret Clues, Hidden Miners, Resource Isles or Property Rivals.
- Not verified: a search of the US and EU trademark registers for the new names, before the store release (owner).
