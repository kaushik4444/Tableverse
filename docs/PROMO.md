# Promo videos

Videos for Instagram, TikTok and YouTube are made from the real games: the real engines play, the real tables are filmed one frame at a time, and the music is made note by note from the game's own two instruments. Nothing in them is licensed, so they can be posted anywhere.

| Command | What it makes |
|---|---|
| `npm run promo` | The first big one, about a minute: ten games, the names of all of them, the players, what else there is |
| `npm run promo -- --part 2` | The second: friends come to the table, ten other games. `--part 3` deals the last ten like cards; `--part all` makes all three |
| `npm run promo -- --game bowling` | Eleven seconds about one game (several: `--game bowling,carrom`) |
| `npm run promo -- --all` | One for every game |

Add `--format square` for 1080 x 1080 (the default is `vertical`, 1080 x 1920), `--out <folder>` for another folder than `promo/`. Beside each video is a cover picture. It needs Playwright, as the browser tests do, and ffmpeg.

**Without a computer:** GitHub, Actions, **Promo videos**, **Run workflow**. Type the games or leave the field empty for the big one, and choose the voice; the videos are at the bottom of the finished run, under Artifacts. The workflow also makes the big one and one game by itself on the first of every month, with whatever is new by then.

## Pictures

```
npm run promo:pictures                          # a post (1080 x 1350) and a story (1080 x 1920) for every game
npm run promo:pictures -- --game ludo,chess     # only these
npm run promo:pictures -- --store               # everything Google Play and the App Store ask for, into store/
```

The engine plays to a good moment (`MOMENTS` in `scripts/promo/film.js`), the real table is photographed, and `scripts/promo/poster.html` puts it
behind the front edge of the table with a few words, the game's piece and the address. One design makes every size. The covers of the one-game
videos are made the same way; their words stay in the middle part that a profile page shows. Which games the store pictures show, and in which
order, is `SHOTS` in `scripts/promo/pictures.js`.

## Voice-over

```
npm run promo:voice-setup            # once per computer: about 350 MB into .promo-voice/, which git ignores
npm run promo -- --voice both        # the big one: music only, and with each voice
npm run promo -- --game bowling --voice male
```

`--voice` is `male`, `female` or `both`. Each video is made once with music only, and again as `...-voice-male.mp4` and `...-voice-female.mp4`; the music dips under the words. It needs Python 3.10 or newer. The voice is [Kokoro](https://huggingface.co/hexgrad/Kokoro-82M) (Apache 2.0): it runs on the computer itself, needs no account or key, and the videos may be used commercially. Some platforms ask you to mark sound made by a computer.

The words are in `SAY` in `scripts/promo/voice.js`: one line for each scene and each game. To try other words without changing the code, put them in a file and add `--say my-words.json`:

```json
{ "pieces": "Game night? We have thirty-three!", "bowling": "Strike!", "end": "Tableverse, dot com. See you there!" }
```

The keys are `pieces` (the opening), `names` (the list of every game), `dress`, `list`, `end`, and any game id. Exclamation marks and short sentences make it sound excited. A line that is too long for its scene is said a little faster; if it still does not fit, the command stops and says which line.

## For an AI agent

1. From the root of the repository: `npm ci`, then `npm install --no-save playwright@1.61.0 && npx playwright install chromium`. `ffmpeg` must be installed.
2. `npm run promo:voice-setup`, once.
3. Make it: `npm run promo -- --voice both --out <folder>`. The big one takes a few minutes, so run it in the background.
4. Look before you hand it over: `ffmpeg -i <video> -vf "fps=0.6,scale=180:-1,tile=12x3" -frames:v 1 sheet.png` puts the whole video in one picture.
5. Say only what is true of the app: the number of games, the names, the address. `node tests/promo.test.js` checks the lengths, the pictures and that every game has a line.

A new game joins by itself: its piece falls onto the table, and `--game <id>` works. Four places can be tuned:

- `LINES` in `scripts/promo/make.js`: the few words over the game.
- `SAY` in `scripts/promo/voice.js`: what the voice says.
- `MOMENTS` in `scripts/promo/film.js`: which moment is filmed (a strike, a pocketed coin).
- `PARTS` in `scripts/promo/make.js`: which ten games are in which big video. Together they show every game once; the test asks for a new game to be added.
- `overview()` in `scripts/promo/make.js`: the order and length of the scenes. Lengths are in beats (96 a minute), so a scene always ends with the music. `PACE` in `film.js` is how slowly the moves follow each other.

The names in the videos (Maya, Leo and so on) are invented. No real player, name or picture is ever used.
