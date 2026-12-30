# Planned games

Nothing is waiting: every game that was on this list has been built, and the box holds thirty-three.

The last six arrived together on 2026-12-28: Cup Pong, Pool, Secret Clues, Name Place Animal Thing, Mindicoat and Wild Weather. Darts, Archery and Smash Bricks came right after them. Each game's access is set in the admin console (Games & Features).

## Planning the next one

1. Write down the players, the rules, what a turn is, how it ends, and what a bot does.
2. Check the name (`docs/GAME_NAMES.md`): a traditional game keeps its traditional name; a game in the style of a commercial one gets our own name, our own words and our own art.
3. Add a line to `COMING_SOON` in `public/home-ui.js`: Home shows a Coming soon section as soon as the list has one, and none while it is empty.
4. Build it as `docs/GAME_MODULES.md` describes. The game of the day, the promo videos, the admin console and the count on Home take the new game from `games/index.js` by themselves.

Games with physics share one rule: the server decides the shot, the page plays it back (`docs/CARROM_DESIGN.md`, `docs/BOWLING_DESIGN.md`).
