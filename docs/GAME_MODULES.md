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
