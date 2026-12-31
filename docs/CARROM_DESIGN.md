# Carrom: how it works

Built and open to players (the owner's switch is in the admin console, Games tab). Two to four players in teams, bots included.

## One physics for both sides

`public/games/carrom-physics.js` simulates the striker and the coins. The server runs a shot to decide it; every phone runs the same shot to draw it, so the coins you see fall are the coins that count.

- It uses only `+ - * /` and `Math.sqrt` on simulated values, which are exact in every JavaScript engine (the sine of an aim is summed by hand). A test keeps it that way: a last digit that differs between two phones grows into a different break.
- Discs bounce and rub. A thin hit turns both and throws the coin a little off the line of centres; a soft touch is deader than a hard one; sliding and spinning share the friction of the board. The striker is 2.6 times as heavy as a coin.
- A fixed step of 1/240 s, until every disc has stopped or 20 seconds have passed. Speed grows with the square root of power, so the distance the striker slides grows in a straight line with the pull. A full flick slides about 2.7 board lengths.
- Raise `VERSION` in that file whenever a shot could come out differently.

## Who decides what

- The client sends only `{ x, angle, power, seq }`. The server checks them, runs the shot and applies the rules (`games/carrom/engine.js`).
- `shot.start` is the board before the shot and the striker's place and speed: all a phone needs. `shot.keyframes` (30 a second) and `shot.events` are still sent, for an app with another version of the physics.
- Your own shot starts as you let go. The server's answer finds it already moving; if the shot was refused, the striker goes back to its place. When a shot is over the table always shows the server's board.
- After a reconnect the last shot is not played again.

## Rules (the usual ones, with mild penalties)

- With four, partners sit opposite each other and share a colour: seats 0 and 2 play White, seats 1 and 3 Black. Three may play too (seats 0 and 2 White, seat 1 Black). Each seat plays from its own baseline.
- Pocketing one of your own coins gives another shot. Coins of the other colour stay down and count for the other team, with no extra shot; they can win that team the game.
- The queen may be taken once the team has a coin down, and is covered by one of its coins in the same shot or the next (`queenDue`), which the shooter always gets. An uncovered queen goes back.
- Until the queen is covered by either team, a team's last coin goes back to the centre when it is pocketed. In tournaments that loses the board; here it only ends the turn.
- Pocketing the striker is a foul: the shooter's coins of that shot and an uncovered queen go back, and one coin the team holds goes back too. The other team's coins stay down.
- The first team with all nine coins down wins once the queen is covered. Resigning, and a limit of 300 shots (a draw), also end a game.

## Aiming

- The slider under the board places the striker. A pull that starts anywhere on the board aims it, so the hand never has to cover it: how far is the speed, and the striker goes the other way, at most 75 degrees to a side. A tap does nothing.
- The line shows the striker's way to its first touch and which way that coin leaves. It is the physics itself, run up to that touch.
- Keyboard, on the striker: left and right place it, Shift turns it, up and down set the power, Enter flicks.
- While a player lines up, the others see their striker and its line (`aim` messages, shared with Bowling: checked, at most ten a second, never stored).

## The bot

It looks for shots as a player does: each coin worth pocketing, each pocket, and the places on the baseline from which the striker meets the coin where it must. It tries the easiest out on a copy of the table, picks one, and plays it with a hand as steady as its skill.

`node scripts/carrom-sim.js` plays games between bots. Last run, 14 games a pair:

| Bots | Shots a game | Scoring shots |
|---|---|---|
| Easy | 99 | 18% |
| Fair | 67 | 25% |
| Sharp | 53 | 32% |

## Drawing

The board is SVG, the discs lie on a canvas over it (`public/games/carrom.js`), each a face that turns with its spin, a side, a shadow and a light that stays. Browser tests ask `window.CarromPlayback.discs()` what the canvas shows.

## Files

`games/carrom/` (`engine.js`, `index.js`), `public/games/carrom-physics.js`, `public/games/carrom.js` and `.css`, `scripts/carrom-sim.js`. Tests: `tests/carrom-*.test.js`, `tests/aim-socket.test.js`, `tests/ui/carrom*-ui.js`.
