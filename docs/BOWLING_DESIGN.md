# Bowling: design (approved 2026-11-30)

Status: in progress. Delivered in five PRs; this file is updated as each lands.

| PR | Scope | State |
|---|---|---|
| B1 | Pure scoring engine (`games/bowling/scoring.js`) and tests | this PR |
| B2 | Deterministic outcome model, simulation script, calibration tests | not started |
| B3 | Server game engine: turn flow, bots, timers, validation, reconnect, results | not started |
| B4 | Client: lane, pointer swipe controls, accessible alternatives, scorecard, replay | not started |
| B5 | Artwork, sound, registration, documentation, share image, polish | not started |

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
