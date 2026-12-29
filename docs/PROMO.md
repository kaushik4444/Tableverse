# Promo videos

Videos for Instagram, TikTok and YouTube are made from the real games: the real engines play, the real tables are filmed one frame at a time, and the music is made note by note from the game's own two instruments. Nothing in them is licensed, so they can be posted anywhere.

| Command | What it makes |
|---|---|
| `npm run promo` | The big one, a minute: every game, the players, what else there is |
| `npm run promo -- --game bowling` | Eleven seconds about one game (several: `--game bowling,carrom`) |
| `npm run promo -- --all` | One for every game |

Add `--format square` for 1080 x 1080 (the default is `vertical`, 1080 x 1920), `--out <folder>` for another folder than `promo/`. Beside each video is a cover picture. It needs Playwright, as the browser tests do, and ffmpeg.

**Without a computer:** GitHub, Actions, **Promo videos**, **Run workflow**. Type the games or leave the field empty for the big one; the videos are at the bottom of the finished run, under Artifacts. The workflow also makes the big one and one game by itself on the first of every month, with whatever is new by then.

A new game joins by itself: its piece falls onto the table, and `--game <id>` works. Three places can be tuned:

- `LINES` in `scripts/promo/make.js`: the few words over the game.
- `MOMENTS` in `scripts/promo/film.js`: which moment is filmed (a strike, a pocketed coin).
- `overview()` in `scripts/promo/make.js`: the order and length of the scenes. Lengths are in beats (96 a minute), so a scene always ends with the music. `PACE` in `film.js` is how slowly the moves follow each other.

The names in the videos (Maya, Leo and so on) are invented. No real player, name or picture is ever used.
