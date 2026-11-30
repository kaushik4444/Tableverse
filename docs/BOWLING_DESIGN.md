# Bowling: design (approved 2026-11-30)

Status: in progress. Delivered in five PRs; this file is updated as each lands.

| PR | Scope | State |
|---|---|---|
| B1 | Pure scoring engine (`games/bowling/scoring.js`) and tests | draft PR #511 |
| B2 | Deterministic outcome model, simulation script, calibration tests | draft PR #517 |
| B3 | Server game engine: turn flow, bots, timers, validation, reconnect, results | draft PR #520 |
| B4 | Client: lane, pointer swipe controls, accessible alternatives, scorecard, replay | draft PR #522 |
| B5 | Artwork, sound, registration, documentation, share image, polish | this PR (draft) |

## Owner decisions

- A deterministic, server-authoritative, swipe-driven **probability model**. No physics simulation.
- 2 to 6 players. Human-paced bots.
- Ties share the win (a draw for two players). No roll-off in version 1.
- Hook control is included. One fixed **Normal** lane condition; the model keeps the lane condition as a parameter so others can be added later, but it is not a match option.
- No fouls and no handicaps. Stats kind `none`.
- Hidden behind the existing admin game switch, **disabled by default**.

## Rules (standard ten-pin)

Ten frames. Frames 1 to 9 have up to two balls, and a strike ends the frame. The rack is set up again after a strike, a spare or the second ball. Frame 10 has up to three balls: a strike or a spare earns the extra ball(s). A strike scores 10 plus the next two balls, a spare 10 plus the next ball, an open frame its pins. A score that still depends on balls to come is pending and is never guessed. The maximum is 300. Each player bowls a whole frame before the next player.

`games/bowling/scoring.js` is the single source of these rules. A player's game is only the list of pins knocked down by each ball; the next ball, the standing pins, the card and the marks are all worked out from that list.

## Server authority (applies to B2 to B4)

- The client sends only its input (lane position, angle, power, hook and the roll counter `seq`). It never sends pins.
- The server validates every value (range, type, stale `seq`) and works out the result.
- Each roll has its own random stream derived from a private match seed, the seat, the frame and the ball. The same input in the same state always gives the same result, so reconnects, timeouts and event order cannot change an outcome. The seed and any future outcome are never sent to a client.
- A reconnect shows the last shot's final state. A shot is replayed only when its `seq` is new, as in Carrom.

## Likely files (to be re-checked before each PR)

`games/bowling/` (`scoring.js`, `model.js`, `engine.js`, `index.js`), `public/games/bowling.js` and `.css`, `games/index.js`, the client loader, marks and how-to art lists, `tests/bowling-*.test.js`, `tests/ui/bowling-ui.js`, `tests/ui/mobile-fit.js`, `scripts/bowling-sim.js`, and the docs.

## Outcome model (B2)

`games/bowling/model.js` decides which pins fall. It is a seeded, parametric model, not a physics simulation.

- Input: `{x, angle, power, hook}` only (x, angle, hook in -1..1, power 0..1). Anything else, or a non-finite or out-of-range number, is refused (`cleanInput`). The sequence number is checked by the game engine (B3), not here.
- Randomness: one stream per roll, derived from the private match seed, seat, frame and ball. Same arguments give the same pins; results never contain the seed.
- Steps: input gives an entry point and slope at the head pin plus bounded noise (within 2.5 standard deviations; larger for a very fast or very slow ball and for heavy hook); outside the lane edge is a gutter ball; every standing pin the ball path touches may fall; every fallen pin may knock its neighbours along a fixed pin-action graph, with a probability that depends on pocket quality, entry angle and speed.
- Result: `pinsDown` (sorted), `count`, `gutter`, and `fall` (pin, time in ms, which pin knocked it) so a later physics model can replace this one without changing the shape.
- Lane: `LANES.normal` is the only lane; further conditions are further entries with different numbers (not exposed as an option).
- `aimFor` (a skilled player's input, used by bots) and `SAFE_INPUT` (the timeout ball) live here too.

Calibration (`node scripts/bowling-sim.js`, seeded; 3000 games per profile): ideal aim strikes about 47% of full racks (target 45-55%) and averages about 197; no swept input strikes above about 58% on fresh seeds. Expert 182, good 156, average 123, novice 91, wild 62. Tricks do not pay: full hook spam 131, soft lob 75, full power 154, all below honest good play. `tests/bowling-model.test.js` asserts these bands, determinism, symmetry, validation and bot-game completion.

## Game engine (B3)

`games/bowling/engine.js` (rules and turn flow) and `games/bowling/index.js` (the plugin). **Not registered** in `games/index.js` yet: registration, the owner-only default and the client come in B4/B5, so nothing is reachable by players.

- Action: `{type:'roll', x, angle, power, hook, seq}`. Refused: wrong seat, finished game, non-integer or stale/duplicate `seq`, any missing, non-finite or out-of-range number. A refused action changes nothing.
- Turn flow: a seat bowls its whole frame (one ball after a strike, two otherwise, up to three in the tenth) before the next seat; the game ends when the last seat finishes frame 10. 2-6 players.
- The match seed comes from the table's rng at creation, lives only in the server state and is never in a view or shot. Each roll's randomness comes from seed + seat + frame + ball index.
- View: players, whose turn, frame, ball, the rack now, a scorecard per seat (`scoring.scorecard`), `seq`, the last `shot` (input, pins down, fall order and times, gutter/strike/spare), log, winners. A reconnecting client gets this same state and replays a shot only when `seq` changed.
- Pacing: each roll holds bots and the end-of-game pop-up for `playbackMs(shot)` (1.5 s ball travel + last pin fall + 0.7 s). The B4 client must animate within the same time.
- Bots: `botAction` aims with `model.aimFor` plus human-sized error and the shared slip rate from `games/botSkill.js` (random legal input). Delay 1.4-1.9 s. The server's turn timer and disconnected-player cover both call `botAction`, so a timeout plays a bot roll (like every game) rather than the design's separate "safe centred ball"; `model.SAFE_INPUT` stays available if that is wanted later.
- Results: score = total pins. Single top score wins; players tied for top share the win; a tie between everybody (for two players, any tie) is a draw. Stats kind `none`.
- No resign action: a leaving player is covered by the server's existing bot cover.

## Client (B4)

`public/games/bowling.js` and `bowling.css`; `public/game-loader.js` knows the file. Still **not registered** on the server, so players cannot reach it. Tested with scripted views from the real engine (`tests/ui/bowling-ui.js`).

- The lane is an SVG. Geometry (`v.lane`, including the pin layout) and timing (`v.timing`) come from the server view, so the preview line and replay use the server's numbers. The client never decides which pins fall; it only plays back `v.shot`.
- Swipe: press on the lane, drag up, let go. Direction = angle (20 degrees is full), length = power (half the lane height is full), a bend in the path = hook (a path bulging left curves the ball right). Letting go near the press point, a downward swipe, Escape or a cancelled pointer cancels and restores the old aim. Dragging the ball sideways sets the position and never rolls.
- Without a pointer: the Position slider, the Angle, Power and Hook sliders (under "Sliders and Roll button") and the Roll button. All are native range inputs and a button.
- One roll per state: after rolling, controls lock until a new state arrives (or 2.5 s pass with no answer). The action carries `seq`; the server refuses stale ones.
- Replay only when `shot.seq` changes. The first state a client sees (join or reconnect) shows the table as it is. Reduced motion skips the animation. Sounds reuse existing ones (`place`, `clack`, `win`, `lose`, `round`); dedicated sounds and artwork are B5.
- Scorecard: one row per player (two to six), ten frames with marks and running scores, a total; it scrolls inside its box when it is wider or taller than the screen, with a sticky header.
- Layout checked at 360x640 with six players: no sideways page scroll, Roll button on screen, lane at least 40 px wide.

## Release wiring (B5)

- Registered in `games/index.js`, with rule-card titles, a home-menu mark, how-to pictures (one per rule), three sounds (`rumble`, `crash`, `strike`) and `public/share/bowling.jpg` (1200x630). The share page only exists for games visible to the viewer, so a switched-off game has none.
- **Off by default.** A game with no `game_flags` row is enabled for everyone, so `db/migrations/045_bowling_owner_only.sql` inserts `('bowling', FALSE, 'owner', TRUE)` (owner only, Beta) with `ON CONFLICT DO NOTHING`; it never overwrites an owner's later choice. The migration must run before or with the deploy; until the switches are first read, no game is enabled anyway. The game shows on the home page greyed out for everyone but the owner, like any switched-off game.
- To release: the owner sets Bowling to "Enabled for everyone" in the Games tab (no redeploy) after a human playtest. In a database-less dev run there is no row, so the game is enabled.
- Stats kind `none`; no rating family; no What's new entry (add one when the owner releases it).
- Not verified: a real-players playtest of swipe feel and the model's difficulty; the trademark check in `docs/GAME_NAMES.md`.
