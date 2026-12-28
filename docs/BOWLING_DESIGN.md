# Bowling: how it works

Built and tested. Whether players can open it is the owner's choice: the game switch in the admin console (Games tab). There is no code-level default, and a game with no switch row is open to everyone.

## The game

- 2 to 6 players, bots included. A full game of ten frames or a short one, and side bumpers for beginners, are table options.
- Slide the ball to place it, then pull back and let go. How far back is the speed, how far to the side is the aim (the other way, like the striker in Carrom), and the Curve slider bends the ball. There is no Roll button to see: a keyboard or a screen reader finds the sliders and a Roll button as soon as they get focus.
- While a player lines up, the others see their ball and its line (`aim` messages: checked, at most ten a second, never stored, and they decide nothing).
- Standard ten-pin scoring (`games/bowling/scoring.js` is the only source of the rules). A tie shares the win.

## One physics for both sides

`public/games/bowling-physics.js` simulates the ball and the ten pins as solid bodies. The server runs it to decide a roll; the browser runs the same file to draw it. So the pins you see fall are the pins that count, and a roll travels as a few numbers.

- It uses only `+ - * /` and `Math.sqrt` on simulated values, which are exact in every JavaScript engine. Do not add `Math.sin`, `Math.pow`, `Math.random` or a clock.
- A ball in the gutter touches no pins.

## Who decides what

- The client sends only its throw (`x`, `angle`, `power`, `hook`) and the roll counter `seq`. It never sends pins.
- The server checks every number (`cleanInput` in `games/bowling/model.js`), adds the small error of a real hand, stands each pin a hair off its spot, and runs the physics. The error comes from a private stream made from the match seed, seat, frame and ball: nobody can predict or re-roll a result.
- The match seed never leaves the server. The throw as it left the hand is sent after the roll, for the replay on screen.
- After a reconnect the last roll is not played again; the table shows how it ended.

## Balance

`node scripts/bowling-sim.js` plays games for typical kinds of player. Last run, 100 games each:

| Player | Average score | Strikes on a full rack |
|---|---|---|
| Ideal aim | 212 | 57% |
| Expert | 191 | 44% |
| Good | 168 | 28% |
| Average | 147 | 16% |
| Novice | 112 | 8% |
| Wild | 78 | 7% |

Always throwing at full power (158), always with full hook (152) or always softly (129) scores less than good aim.

## Files

`games/bowling/` (`scoring.js`, `model.js`, `engine.js`, `index.js`), `public/games/bowling-physics.js`, `public/games/bowling.js` and `.css`, `public/pieces/kit/bowl-*.webp`. Tests: `tests/bowling-*.test.js`, `tests/ui/bowling-ui.js`.
