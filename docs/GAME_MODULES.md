# Game modules: shared helpers and what each game provides

Each card or board game lives in `public/games/<id>.js` (with an optional `<id>.css`). `public/game-loader.js` maps a game id to its file and loads it the first time a table for that game opens. Games share the table look and the helpers below, so a change to a shared helper reaches every game.

## Shared helpers (on `window.CardTable`)

Games read these at load time. `table-ui.js` loads before any game.

| Name | Where | What it does |
| --- | --- | --- |
| `esc` | `table-ui.js` | Escapes text for HTML. Games destructure it: `const { esc, pt } = window.CardTable`. |
| `pt` | `table-ui.js` | Table layout: `layout`, `seatHTML`, `tableHTML`, `avatarOf`, `avatarColor`, `leaderOf`, `trickHold`. |
| `playerName(v, i)` | `table-ui.js` | "You" for the viewer, the escaped player name, or "Someone" for an empty seat. |
| `readyBox` | `table-ui.js` | The "ready" prompt shown between rounds and before a game starts. |
| `sound` | `sound.js` | Sound effects and the volume. |
| `howtoArt`, `showRules` | `app.js`, `howto-art.js` | The rules sheet and its artwork. |

| `TvIcons.g(name)` | `icons.js` | A small piece from `public/pieces/kit/`, or a solid glyph. |
| motion | `motion.js` | Gives a class to what is new since the last drawing of the table, so a piece moves once when it arrives. |

`game-loader.js` can load a file before the game's own (`FIRST`): Bowling's physics, which the server runs too.

## Tips and loading

- **First-game tips** are in `public/coach.js`: for each game up to three lines, each with the moment it belongs to and the element it points at. `tests/ui/coach-ui.js` plays every game with bots and fails when a tip points at nothing or runs off the screen, so a new game needs its tips there.
- **Waiting** always looks the same: three hopping pegs (`HOP` in `app.js`, `.hop` in `onebox.css`), or a grey outline of the page to come (`skeletonPage`, `skeletonRows`). A game's files start loading in the lobby.

## Bots

`games/botSkill.js` holds the three skills (Easy, Fair, Sharp). `games/index.js` adds the "Bot skill" option to every game with decisions and passes the skill along with the random source. A bot asks `slips(rng, what)` whether it errs now, and `choose(rng, list, score)` for a move; a weaker bot takes its second or third choice, it never plays at random. `tests/bots-legal.test.js` plays all games at all three skills and checks that Sharp beats Easy.

## What a game module provides

A game registers a renderer and these functions, which the table calls:

- `render(v, ...)`: the markup for the current view `v` (the state the server sends).
- `overlayHTML(v)`: the overlay for the end of a round or game, if any.
- `guidance(v)`: the one-line hint about what the player should do next.
- `react(v, ctx)`: the caption and sound for an event in the game's log.
- `onClick(e)`: the handler for the game's taps (usually through `data-*` attributes).

The names repeat across games on purpose: each game implements the same contract for its own rules.

## Rules for new shared code

- Put a helper in `table-ui.js` only when two or more games need the same behaviour. Keep the behaviour identical, and add a test in `tests/` (for example `tests/table-ui-player-name.test.js`).
- Do not change a game's own rules from a shared helper.
- Test a shared helper with a unit test and run the UI audit (`UI_GAME=<id> node tests/ui/game-audit.js`) for every game that uses it.

## Known differences

- Five games (`chess`, `dotsboxes`, `linegames`, `memorymatch`, `resourceisles`) now use `playerName`. Before, they threw when a seat had no player; now they show "Someone". This is a deliberate, safer change.
