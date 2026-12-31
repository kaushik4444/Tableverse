# Changelog

## 1.0.0, beta launch, 1 January 2027
- **Alerts for the owner:** error mails (`lib/alerts.js`), errors from players' pages (`public/page-errors.js`), and a check from outside seven times a day (`site-check.yml`).
- **Devices that stay signed in** are listed on Profile, Account, and can be signed out one by one. **Broadcasts** can be stopped (migration 063). **Invite a friend** is in the account menu and the Shop.
- **Notifications in the Android app** through Firebase, and three new kinds everywhere: the daily puzzle, the table challenge and news (`lib/appPush.js`, `lib/reminders.js`, migration 062). Home asks once, politely. Off until the owner sets the keys: `docs/NOTIFICATIONS.md`.
- **Versions start again:** the website and the apps are both 1.0.0 (`package.json`, `mobile/version.json`). Accounts, coins and matches are not touched. For the next app version raise `mobile/version.json`.
- **Android version code** is the number of the release run, starting at 4. A time stamp made 263651913, which Google Play refused as too big a jump. Devices without a microphone can install the app.

## Legal pages, ready to publish
- **Privacy notice, Terms and Impressum** are complete and dated 1 January 2027. Each is served only once its switch is on and the owner's details are set; until then it answers 404. The privacy notice also turns on `/delete-account` and lets Google sign-in be offered.
- **Suspended accounts** are told the reason typed in the console, after the right password or Google sign-in. Long messages stay on screen longer.
- **Less data kept:** guest play counts are deleted after 12 months, and a guest who registers loses the device hash. The cleanup workflow on GitHub is gone, so GitHub has no access to the database.

## Bring a friend, and special characters
- **Bring a friend:** every account has its own link (Friends page). When somebody new makes an account through it, confirms the address and finishes 3 games with other people, the friend gets 50 coins and you get 100, for up to 10 friends. The third friend brings Maple, the red panda. Rules in `lib/invites.js`, table `friend_invites` (migration 061), ledger reasons `invite` and `gift`.
- **Special characters:** six more to play as, from 1,000 to 5,000 coins: Tinker, Stardust, Aurora, Ember, Maple and Goldmane. They are never the item of the week and never given to bots, and the server only lets somebody play as one they own.

## Little ones, and strict rules for Flup
- **Fourteen new characters:** a baby penguin, panda, koala, bunny, kitten, puppy, bear cub, tiger cub, fox cub, owlet, frog and monkey, and two of our own: Drizzle, a little storm cloud, and Comet, a baby hero. All drawn for Tableverse. Every hat and outfit fits them.
- **Flup, Strict rules (off by default):** Wild Take 4 only without a card of the colour in play, call your last card or draw two, and a last Take card is still drawn before the points are counted.

## Carrom by its own rules
- Carrom borrowed too much from pool. Now a coin of the other colour stays down and counts for the other team; it used to go back to the centre.
- The queen comes before the last coin: until a team has covered it, nobody's last coin counts and it goes back. Until now a team could clear its nine and take the queen alone at the end.
- The queen can be covered in the same shot or the next one, which the shooter always gets, and only a team with a coin down may take it. The table says when to cover, and the bots play by the same rules.

## A fair start, words from votes, saved scorecards, and darts you throw
- **Ready means everybody:** until every seat has pressed Ready, nobody can play or type in any game, also not a player who is ready already. Text boxes and sliders are off (`gate-shut` and `shutFields` in `public/app.js`). In Name Place Animal Thing the letter stays hidden until then.
- **Name Place Animal Thing:** the words of the last game no longer come back in a rematch. They were kept in the browser per table and round, and a rematch has the same table and rounds; each game now has its own key. Votes show who gave them. A vote counts for everybody who wrote the same word in that box. Checking has five minutes, whatever the time to write is.
- **More words:** about 5,200 more in `games/placeanimal/more-words.js`. Words that tables approve are counted in `learned_words` (migration 060) without any player; an admin adds or refuses them under Games in the console, and an added word counts at once.
- **Mystic Tricks scorecard:** points, tabs, steps and the score table can be read again on the green ground. Games are saved to the account (`scorecards`, migration 060; thirty per account) and on the device, so it works without a connection and catches up later.
- **Darts:** the dart is in the hand and the others wait beside the board. Slide to aim, flick up to throw. The aiming ring was hidden by a site-wide rule and shows now.
- **Archery:** pull back to draw the bow, slide to aim, let go. The arrows still to shoot stand beside the archer. With a keyboard or a screen reader both games play as before, and the server's rules did not change.

## Leaders, Profile, What's new and the waiting room
- **Leaders:** the first three stand on a winners' stand with their characters, everybody else has theirs beside the name, and whoever is not listed sees how many points are missing. The board answer carries avatar, hat, outfit and move of the listed players (they switched their name on themselves).
- **Profile:** today's goal and the win streak are tiles, as on the game-over screen, and the record is one card with a bar.
- **What's new:** the newest item is a poster with the pieces of its games, and news about a game shows its piece.
- **Waiting room on a wide screen:** a larger table that stays in view while the players and options scroll.
- **Friends look as they do on their profile:** the friends list showed only the plain character, without hat, outfit and pose. The same is fixed for the daily puzzle's friends, the weekly team, game nights and cups.
- **New names:** Color Clash is now **Flup**, Stage 10 is now **Stage Rummy** and Mind is now **Silent Count**. Place Animal Thing has its traditional name, **Name Place Animal Thing**. Only the names changed: the ids, ratings, saved games and links are the same. Older entries below keep the names of their time.
- **Poker on a tall phone:** larger characters and cards, spread over the table instead of in one heap. **Property Rivals on a phone:** three readable letters on each square instead of tiny names; a tap still opens the card. **Resource Isles on a wide screen:** the island fills the left side, with the players, your task and your cards beside it. **Flup on a phone:** your hand comes right under the message.
- **Home:** the two rows of boxes (daily puzzle and gifts, set times and team) touched each other when no friend was online; there is ground between them again.
- **Rows that scroll sideways** can be scrolled with a mouse: the games on Leaders and the open tables on Home have a key at each end, and the chess moves, Go Fish ranks, Secret Clues words, chat phrases, voice list and Shop shelves show a slim bar. On a phone they are swiped as before.

## Darts, Archery and Smash Bricks
- **Darts** (2 to 6): 301, 501, round the clock and high score, any field or a double to finish, up to three legs. Hold a finger on the board and the ring sways above it, settles and begins to shake; let go to throw. The table shows a way to finish.
- **Archery** (2 to 6): three arrows an end. The target moves back from 30 to 70 metres and the wind turns after each end. Most points, or last archer standing.
- **Smash Bricks** (1 to 4 at the same time): a ball, a bar and a wall, with gifts that fall and stones that long runs send to the others. The board runs in the page at sixty steps a second from the same rules as the server (`public/games/smashbricks-rules.js`); the page sends the places of the bar, and the server makes the same steps, so the server still decides.
- `public/games/steady-aim.js` holds what Darts and Archery share: holding, swaying, touch, mouse and keyboard, and showing the aim to the others.
- The box holds thirty-three games, each with its own piece, sounds, first-game tip and how-to cards.

## Stage 10, longer tricks, and Mindicoat for six and eight
- **Stage 10:** when a player at the table runs out of time, a card is drawn and one is discarded for them. Their stage is no longer laid down for them, so nobody moves up without having done it. The round result says who moves up and who stays, and the seats keep the stage of the round that was played until the next one starts. A test plays whole games and checks that a stage changes only by laying it down.
- **Tricks stay longer:** in Mystic Tricks, 29 and Mindicoat the finished trick lies on the table for two and a half seconds (it was 1.7), also the last one of a round, before the result opens (`TRICK` in `public/table-ui.js`, `trickPauseMs` in `server.js`).
- **Mindicoat for 4, 6 or 8 players:** two teams that sit in turn. With six and eight the twos are left out: 8 or 6 cards each. If tens and tricks are level, the last trick decides. Bigger tables sit in two rows with each card in front of its player (`rowLayout`). A game can now have a `step` in its seats, so a table for five or seven cannot be opened.
- **Time for longer moves:** trading, building and raising cash in Property Rivals and Resource Isles, putting a stage together in Stage 10 and finding a clue in Secret Clues get half as much time again as the table's turn limit (`turnTimeFactor`).
- The list of wins at the table says Today.
- **Two sides in Color Clash:** a third way to play. Every card has a day side and a night side, and a Turn Over card turns them all over: hands, stock and pile. The night has its own four colours and harder cards. The other side of each of your cards shows in its corner.
- **Every card of a trick can be read:** Mystic Tricks, 29 and Mindicoat lay the cards clear of each other and of the names on every screen, and the Takes it tag stands beside the card. Notices in Mindicoat, Color Clash, Go Fish and Stage 10 are a slim bar over the line they repeat, no longer a card over the table.

## Ready for the app stores
- **iPhone and iPad app:** a Capacitor project in `ios/` that opens the same site as the Android app, with its own icon and launch screen. Google sign-in is hidden there (App Review Guideline 4.8).
- **Android:** invite links open in the app, the screen keeps clear of the status and navigation bars, a branded page shows when there is no connection, and the version comes from `mobile/version.json`.
- **Releases by hand, with approval:** `android-release.yml` signs a bundle and can put it in Google Play as a draft, `ios-release.yml` sends a build to TestFlight, and the web release can wait for a click. `mobile-ci.yml` builds both apps without signing. See `docs/mobile/RELEASE.md`.
- **Chat:** slurs and strong insults are hidden in table and public chat (`lib/wordFilter.js`).
- **Account deletion on the web:** `/delete-account` says how; it goes live together with the privacy notice. `npm run legal:check` lists what the owner still has to fill in.
- **Pictures:** `npm run promo:pictures` makes posts, stories and all store pictures from the real games; one-game videos have a designed cover.
- **Calmer screens:** friends, badges, the waiting room and the result on wide screens, Penalty Rows, and more small fixes.

## One game-over screen, music, and every rule checked
- **Game over:** one screen for all thirty games (`arrangeEnd` in `public/app.js`). Who won, then what you earned: coins and what they were for, your rating change, your level with its bar, today's goal and new badges. Then the scores, tonight at the table and everybody's ratings. Two columns on a wide screen, the actions always in view, and Table folds it away to look at the final board.
- **Table music:** quiet wooden bars, made while you play (`public/music.js`). Off until you turn it on in Settings, with its own volume. It rests while you are in a voice call, muted or away.
- **Sound on iPhone:** after a call or a lock screen the sounds come back at the next tap, and cues from before the first tap no longer play in a bunch.
- **Rules:** every engine was played against its own rule text by thousands of bot games. Fixed, each with a test (`tests/rules-fixes.test.js`):
  - **Carrom:** once either team has covered the queen, the first to clear its nine wins; before, a team could be left unable to win. With three players Black, who is alone, shoots every second turn.
  - **Cup Pong:** only the two sides that cleared each other give up a second last chance; when a rival leaves during a last chance, that side stands up three cups; places at the throw limit are right.
  - **Poker:** players who go out are placed by how long they lasted, and a big blind who is short does not lower the price to call.
  - **Property Rivals:** 2,000 starting coins with a goal of 2,000 no longer ends the game on the first turn (the goal is 3,000 then); whoever is in debt cannot build or redeem first.
  - **Ludo, Snakes and Ladders:** players who are level share their place, and so their rating points.
  - **Go Fish:** the private card you draw is not announced when Fish your wish is off.
  - Rule texts and first-game tips say what the games do, with every option.
- **Everything in its place:** Home, Games, Friends, Leaders, Shop and Profile were sorted again, so each thing has one home and nothing is shown twice.
- **Color Clash Overload:** a merciless mode with bigger draw cards, stacking and a hand limit, next to new options for the pile and for drawing.
- **More ways to play** (options; the classic rules stay the default):
  - **Carrom, Points:** every coin counts for whoever pockets it, black 10, white 20 and the queen 50. First to 160 wins.
  - **Penalty Rows:** three rows instead of four, a deck of only the numbers that are dealt, and golden cards that take 3 penalty points away.
  - **Go Fish, Pairs:** two of a kind are laid down instead of four. These games do not count for Most books.
- **Moves in the Shop:** your character can hop, twirl, levitate, turn a somersault and more on your turn, when you win, on the winners' stand and on your profile. Everybody sees it (`MOVES` in `lib/shop.js`, column `doll_move`, migration 059). Reduced motion keeps everybody still.
- **More in the Shop:** four hats, two outfits, four card backs, two dice, ducks and ghosts as pawns, balloons, bubbles and crowns to win with, two tabletops and three sets. Some arrive by themselves in January, February and June 2027.
- **The menu at the table** is in three groups: the game, sound and look, and inviting. Sound and look opens a sheet over the game: volumes, music, a buzz on your turn, and your own card backs, dice, pawns, tabletops and moves to swap without leaving.
- **Chat stays where you read:** a new message adds one row and leaves the others alone, so nothing interrupts scrolling on a phone, and old messages are not dropped while you are reading them.
- **Chat:** a line above the messages you have not read, a button down to the newest ones, a highlight when somebody says your name, and one-tap phrases in table chat.
- **Daily puzzle and game of the day** say when the next one comes in your own time. Every day still starts at midnight UTC for everybody.
- **Admin console, sorted again:** fourteen sections in five groups, at the side on a wide screen. Overview says first what waits for you (reports, feedback, errors) with a way there, and folds the details away. Feedback and Reports carry a count. The address keeps the section, so reloading comes back to it. Shop & badges shows today's game, this week's offer and everything that goes on sale later.
- **Admin console:** Popular games shows finished and started games in one row ("12 of 15") and says which days it counts. Counting itself is right and now has a test (`tests/finished-count-server.test.js`).
- **Tablets, foldables and large screens:** tables use the height there is, six at Mystic Tricks no longer overlap, the weather and the pot are not covered, and the header fits between 520 and 600 pixels. `UI_SIZES=768x1024,1920x1080 node tests/ui/extremes-ui.js` checks any size.

## A card and a die on the table, and promo videos with a voice
- **Logo:** a card and a red die lie on the round table now, in the app, every icon, the splash screens, the share picture and the videos. The Android icon changes with the next app version.
- The big video is about a minute long, names all thirty games, and has slower moves, softer changes and calmer music.
- **No more flicker:** when a screen is drawn again, the figures and pieces that did not change stay as they are instead of loading once more (`public/motion.js`). In Tic-Tac-Toe and Four in a Row only the new piece moves; before, all of them dropped in again after every move.
- **Ludo:** the active player's home no longer blinks and walkable tokens no longer bob up and down, so the colours stop flickering. A dark ring that stands still shows whose turn it is.
- **Ludo, two new options:** Capture first (a token goes home only after its player has captured) and Game ends (when every place is decided, or when the first player is home). The table says which token has to wait. A person who leaves is not waited for: when everybody still there is home, the game ends (`setSeatBot`).
- **Leaving when your own game is over costs nothing.** Home in Ludo, or out in Poker, Property Rivals, Falling Blocks and Cup Pong: you keep your result, and leaving no longer cancels the game for the others (`isDone` hook, `room.leftDone`).
- **Mystic Tricks and Mind:** a big hand on a phone no longer hides its cards: two rows in Mystic Tricks, smaller cards in one row in Mind, so Play stays on the screen.
- **Sea Battle:** ships no longer make rows of the grid taller, in the sea you attack and in your own.
- **Property Rivals:** a token walks at the speed the table waits for (620 ms a square). A card that sends it right round the board takes no longer than 20 squares.
- **Place Animal Thing:** a word outside the list needs the approval of more than half of the others. Every country and many big cities are on the list now, and an answer that is still waiting says so instead of being crossed out.
- **Three big promo videos** (`npm run promo -- --part all`): each has its own opening and ten games, so together they show all 30 being played. The monthly job makes the next one each month.
- **Voice-over:** `npm run promo -- --voice male|female|both`, after `npm run promo:voice-setup` once. An open voice that runs on the computer itself; a line for every game (`SAY` in `scripts/promo/voice.js`), or your own with `--say`. The monthly workflow makes both. `docs/PROMO.md` has steps for an AI agent.

## Thirty games, and a Tableverse that runs by itself
- **Six games:** Pool, Cup Pong, Mindicoat, Wild Weather, Secret Clues and Place Animal Thing. Each has its engine, bots, how-to cards, tips, piece, share picture and tests, and its own access switch in the admin console. The Coming soon section is gone from Home until something is planned again (`COMING_SOON` in `public/home-ui.js`).
- **Twelve games reworked.** Classic rules stay the default; every new mode is an option.
  - **Falling Blocks:** hold, turning both ways, lowering, swipes, rising speed, combos, rows that wait before they arrive, and goals of 20 or 40 rows. Moves show at once and the server confirms them (`public/games/fallingblocks-rules.js` is shared).
  - **Sudoku:** notes, hints that explain themselves, numbers left, and Together, one grid for everybody. The puzzle of the day has no hints.
  - **Bingo:** your card first, six patterns, two cards each, a board of called numbers.
  - **Chess:** clocks run by the server (`clockMs` hook), draw offers, dragging, looking back through the moves, and a stronger bot (`games/chess/search.js`).
  - **Dots and Boxes:** 7 × 7 and 10 × 10, a line preview, and a bot that counts chains.
  - **Memory Match:** the fruit and animals are back as solid pieces (`public/pieces/memory`), three more picture sets, three of a kind, swapping cards, 80 cards. Its best score counts Pairs only.
  - **Tic-Tac-Toe and Four in a Row:** best of 3 or 5, nine boards, pop out.
  - **Sea Battle:** salvo, a scout plane, both seas large on a laptop.
  - **Snakes and Ladders:** two more boards, a random one, and power squares.
  - **Hidden Miners:** a bigger mine, tunnels that light up, a long mine, other numbers of Saboteurs.
  - **Ludo:** quick starts and partners.
  - **Go Fish on a short phone:** the hand picks the rank and a seat picks the player, so the ranks and names are not repeated and the whole hand shows. Tapping a player to ask no longer opens their card.
  - **Laptops:** these boards take the whole height with the rest beside them; Go Fish and Stage 10 use the width.
- **Logo:** curved seats around the round table, one flat drawing for the app, icons and splash screens (`scripts/brand/build-brand.js`).
- **Game of the day** (`lib/gameOfDay.js`): one game for everybody each UTC day, 20 coins on top of the daily limit, worked out from the date.
- **Shop:** items with a `from` date go on sale by themselves, planned until December 2027. The weekly offer takes the item that has waited longest, so none comes back early.
- **Badges** for the daily puzzle, the game of the day, seasons and friends; more table challenges.
- **Release notes write themselves** (`scripts/release/notes.js`, `release-notes.yml`, `lib/releaseNotes.js`): see `docs/RELEASES.md`.
- **Promo videos** from the real games, with their own music: `npm run promo`, or the Promo videos workflow (`docs/PROMO.md`).
- **Crowded tables:** `tests/ui/extremes-ui.js` plays every game with the most players and the biggest hands, on five screens, and fails when anything is covered, cut or outside. What it found is fixed.
- **Clean-up jobs are back:** past game nights go after 7 days and unfinished tournaments after 14 (`db/retention.js`).
- `docs/RUNS_BY_ITSELF.md`: what runs alone and what needs the owner.

## First fixes after the release of 2026-12-28
- **Snakes and Ladders:** a walking token shrank to a sliver, because the waiting pegs (`.hop`) and the token shared a class name. The token's class is now `sl-step`.
- **Poker on phones:** no oval any more. The others sit in rows, then the pot and five larger cards, then you, so a bet, seat or badge never lies on a card. Blinds are shown as bets too. Test: `tests/ui/poker-phone-ui.js`.
- **End game** in a solo game shows the result at once, instead of after the four seconds a finished game takes.
- **Play the bots** is offered for every game with two seats or more. Bingo and Snakes and Ladders were left out, because they have no bot skill to choose.
- **Game nights and tournaments** can be started from Home, also before anything is planned. With too few friends, the keys say how many it takes and lead to the Friends page. "Start a cup" is now "Start a tournament".

## Release 2026-12-28 (PR #693)
- **Shop previews** (screen only, no server change)
  - Tapping a table theme shows all of Tableverse in it. `showTried()` in `public/app.js` puts tabletops, card backs, dice, pawns and themes that are being tried on over what is worn; nothing is sent or stored, and leaving the Shop, putting it back or a reload undoes it.
  - "On a table" (`shopTable`) opens everything being tried on at a real table, with a Buy button. An eye marks what can be tried; a celebration can be played again.
  - A locked theme in Settings opens the Shop already trying it. The shelves no longer move when the fitting room changes height.
  - Test: `tests/ui/shop-ui.js`.
- **Leaders: Best** (`GET /api/ratings/board?scope=best`, `ratingBestBoard` in `db/ratings.js`; no migration): the highest lifetime rating each opted-in player has reached, as on the game-over card. On the Leaders page and in a profile's skill ratings.
- **Carrom, rebuilt** (rules and messages unchanged, see `docs/CARROM_DESIGN.md`)
  - One physics file for the server and the browser (`public/games/carrom-physics.js`, was `games/carrom/physics.js`): spin, friction between discs and with the edge, softer touches; exact arithmetic only.
  - A shot carries its start (`shot.start`), so phones run it themselves and your own starts as you let go. The keyframes are still sent for older apps.
  - Discs on a canvas with a side, a shadow and a face that turns; coins drop into the pockets and are set down when they go back; a call over the board says what a shot did; racks of nine show the score. The board is centred on phones.
  - Aiming: a pull may start anywhere on the board, in tenths of a degree; the line shows the first touch and the way the coin leaves. Others see it (`aim`, shared with Bowling).
  - Bots look for a coin and a pocket and miss by as much as their skill (`scripts/carrom-sim.js`).
  - The aiming ring rests exactly against the coin it will hit (`firstTouch`), and the striker's slider is measured again just before the board is painted.
- **Play together** (migrations 055 to 058, all additive)
  - Daily puzzle: one Sudoku a day (`lib/dailyPuzzle.js`, `db/daily.js`, `daily_results`), a streak, friends' results and a spoiler-free result to share. Message `daily`, route `GET /api/me/daily`. Tests: `tests/daily-puzzle*.test.js`, `tests/ui/daily-ui.js`.
  - Notifications: standard web push with no new dependency (`lib/webPush.js`, `lib/notifier.js`, `db/notify.js`, `public/sw.js`, `push_subscriptions`, `notify_prefs`). Three kinds (your turn, a friend's new table, invitations and plans), each with a switch. Sent only while nobody looks at the page (new message `away`). Off until `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` and `VAPID_SUBJECT` are set (`npm run push:keys`). Not available inside the Android app. See `docs/NOTIFICATIONS.md`.
  - Game nights: `db/gameNights.js`, `lib/nightKeeper.js`, message `night`, routes under `/api/me/nights`. Up to 5 planned at a time, 11 guests, friends only; a reminder 15 minutes before; the table opens by itself.
  - Cups: `lib/cup.js`, `db/cups.js`, message `cup`, routes under `/api/me/cups`. A knockout for 4 to 8 in Chess, Carrom, Four in a Row or Bowling. A tie is played again, leaving loses the match, and the host can send somebody through. Badges `cup-1` and `cup-5`.
  - Seasons: `lib/seasons.js`, `season_progress`. Twelve monthly themes, 24 Shop items sold only in their month, and one badge a month for 12 finished games.
  - Invite links open a sheet that seats a new person as a guest (when guest play is on). The game list is sent only when it changed (`gamesV`).
  - Carrom on iPhone (`public/games/carrom.js|css`): Safari rounds repainted areas to 1/64 of an SVG unit, so on a board drawn 1 unit wide the lines and dots vanished under moving discs; it is now drawn 1000 units wide. Safari also needs `-webkit-user-select`, without which aiming selected the whole board; added in every game. On a phone held sideways the page now scrolls to the striker track. While aiming, a ring shows the first contact. Test: `tests/safari-css.test.js`. The browser tests can run in Safari's engine with `TV_BROWSER=webkit`.
  - After the first tests on phones:
    - Ratings are kept up to date by default. They waited for `RATINGS_LIVE=1`, which was never set; now only `RATINGS_LIVE=0` turns them off, and the games played meanwhile are rated at the next start (`db/ratings.js`, `server.js`). A full replay stores its results in batches (`markRated`), so deleting an account no longer waits for it.
    - Game over always says something about coins: how many, today's limit, or why there were none (`endRewardsHTML`). A slow save sends them as a second message instead of leaving them out.
    - The still page (`public/onebox.css`): on a touch screen a table scrolls inside `#app`, so Safari's bars stay put and the table no longer changes height under your finger. Controls, played cards and status lines that come and go keep their room, so the hand and the board stay put (Penalty Rows, Poker, Go Fish, Chess).
    - Crowded hands lie in two or three rows with at least 60% of each card showing (`CardTable.pt.fan`): Mystic Tricks, 29, Color Clash, Go Fish and The Mind.
    - Mystic Tricks cards show one figure on a dark wall with one big number (`public/wizard-cards.js`, pictures in `public/cards/mystic/`).
    - Bowling: slide to place, pull back and let go. The Roll button is gone from sight (keyboards and screen readers still get one). New message `aim`: the table sees the player line up.
    - How to play pictures stay inside their box; the voice list has its own icon and readable names.
    - Home no longer crashes in Safari after changing how many are playing and searching (`.pegs .tvav`: no `filter` transition).
    - Tests: `tests/aim-socket.test.js`, `tests/ui/still-table-ui.js`, `tests/ui/still-turns-ui.js`.
  - Tests: `tests/together.pg.test.js`, `tests/cup.test.js`, `tests/seasons.test.js`, `tests/web-push.test.js`, `tests/service-worker-push.test.js`, `tests/ui/plans-ui.js`, `tests/ui/season-ui.js`.

## Release 2026-12-27 and earlier
- Redesign, "One Box" (`public/onebox.css`, `public/app.js`, every `public/games/*.js|css`, `public/pieces/`, `public/pegs/`, `public/sound.js`, brand assets): a new look, layout, piece set and sound for the whole product. Game rules, server messages, `data-act` names, palette ids and Shop prices are unchanged. Review guide: `docs/redesign/README.md`; brand: `docs/BRAND.md`.
  - Brand: the "Your Seat" mark (a table from above with your seat in yellow), a Jost wordmark and the caption "Your friends. Your games. One table." Every icon, favicon, share card, Android launcher icon and splash is generated by `scripts/brand/build-brand.js`. Brand ground: baize `#2D5A47`; the blue is the free palette `sky`.
  - Look: beech tables and lacquered pieces on a plain coloured ground, players as peg dolls, white paper for anything read or pressed, one red key per screen. The palettes keep their ids. All eight grounds are retuned: Butter is a cream, so the yellow turn bar shows on it; Navy and Slate use the yellow key, because red sank into them; every round table has a ring in the ground colour.
  - Tables: all 24 boards redrawn. A turn token travels to the player whose turn it is and their peg grows.
  - Home: "How many of you?" pegs hide the games that do not fit that many players.
  - Shop: `lib/shop.js` adds 8 hats, 6 card backs, 10 outfits, 5 dice sets, 3 pawn sets, 4 win celebrations, 6 sets (a fifth off what is missing) and an item of the week (a quarter off, Monday 00:00 UTC). Prices are worked out on the server under the player's lock. Items can be tried on before buying (nothing is sent). Migration 052 adds `players.outfit`, `dice`, `pawn`, `cheer`. A worn outfit is sent next to `hat` as the optional field `outfit`.
  - Badges: 12 more (31 in all), each with its own picture in `public/badges/`. Hosting, friends and daily-goal runs are counted in the new `player_tallies` (migration 052, `db/tallies.js`), from this release on. "Every table" asks for 24 games instead of 30, which nobody could reach.
  - Change the game: the new host-only message `changeGame` (`{ gameId }`, lobby only) swaps the game and keeps the table, its code and everybody at it. `room.score` in the room state counts games and wins at the table (memory only). Tests: `tests/change-game-server.test.js`, `tests/ui/table-extras-ui.js`.
  - Pick for us: suggests an open game that seats the group.
  - Tabletops: a new Shop kind `top` with 5 items (migration 053, `players.table_top`), filters (everything, can buy, mine) and one item to save up for (kept on the device).
  - Games: court cards with faces, toys in Memory Match, new snakes and ladders, turned bowling pins on a wider lane, pegs in Sea Battle; mid-game layouts fixed in Poker, Stage 10, Hidden Miners, Bingo, Sudoku, Resource Isles and Mind.
  - Characters (`public/avatars.js`, `public/pegs/`, `lib/look.js`): made again, with separate layers for face, beard, hair and glasses. A look now has 4 expressions, 6 skins, 10 hairstyles, 8 hair colours, 4 beards, 4 glasses and 8 shirts (the order in the saved text is unchanged and every saved look stays valid). The editor shows your own face on each option and has "Surprise me".
  - Mystic Tricks (`public/wizard-cards.js`, `public/cards/mystic/`): dark illustrated cards again, one figure for each people in three ranks (1-5, 6-10, 11-13), and pictures for the Mystic and the Fool. The emblem under the number stays, so colour is not the only cue.
  - Pieces of their own (`public/pieces/kit/`, 60 pictures): Go Fish, Color Clash and Stage 10 action cards, Mind, Penalty Rows, Property Rivals, Resource Isles, Sea Battle, Hidden Miners, Falling Blocks, Dots and Boxes, Bowling. Test: `tests/game-art.test.js`.
  - Motion (`public/motion.js`, replaces the unused `public/fx.js`): gives a class or a slide only to what is new since the last drawing of the table; chess pieces slide and taken ones topple. Off with reduced motion. Test: `tests/ui/pieces-motion-ui.js`.
  - Laptop heights: the hand and the action buttons show at 1280 x 800 in Mystic Tricks, Color Clash, Hidden Miners, Poker, Penalty Rows and Resource Isles (actions beside the island from 900px).
  - Admin console: a read-only "Shop & badges" tab (`db/economy.js`, `GET /api/admin/economy?days=`). See `docs/ADMIN.md`.
  - Chess bot (`games/chess/engine.js`): looks at the best reply to its move, so it protects its pieces and can win a won game (bot games drawn: 92% before, about 12% now). The rules are unchanged and it still slips as often as the other bots.
  - Home: a greeting, and the friends strip moves above the games when a friend is online. "Coming soon" no longer lists Bowling.
  - Sound: the 42 cues are rebuilt from two wooden instruments; the names are unchanged.
  - How to play: all pictures retaken by the new `scripts/howto-all.js`; Bowling has pictures for the first time.
  - Layout fixes: share buttons in the lobby wrap on narrow phones; poker bets no longer cover the pot; the Bowling scorecard shows its Total column in full; table text stays dark on the light table in dark palettes.
  - Bowling rebuilt: rigid-body ball and pins in `public/games/bowling-physics.js`, run by the server to decide a roll and by the client to draw it; new lane, scorecard, short game and bumpers. See `docs/BOWLING_DESIGN.md`. The admin switch decides who can open it, as before.
  - Bots (`games/botSkill.js`): a "Bot skill" option (Easy, Fair, Sharp) in every game with decisions, and better play in every engine. In test tournaments the new Fair beats the old bots in every game where skill decides.
  - First game: tips in `public/coach.js`, and "Play the bots" in the game sheet. Tests: `tests/ui/coach-ui.js`.
  - Weekly table challenge (`lib/tableChallenge.js`, `db/tableChallenge.js`, `public/challenge.js`, migration 054): a team of up to eight friends, one goal a week, 60 coins each. Tests: `tests/table-challenge*.test.js`, `tests/ui/table-challenge-ui.js`.
  - Loading: hopping pegs or a page outline wherever the server is awaited, a first screen before any script runs, game files fetched in the lobby, smaller hero pictures for phones, a compressed `/api/games`, and the older release notes in a file of their own (`public/whats-new-history.js`).
  - Tablets: bigger boards; Color Clash and Go Fish tables are deeper, so the piles stay clear of the players. Falling Blocks fills the height of a laptop screen.
  - Share pictures (`public/share/`) redrawn for all 24 games by `scripts/brand/share-cards.js`.
  - Clean-up: unused functions and about 70 unused style rules removed; `docs/REDESIGN_V2.md` moved to `docs/archive/`.
  - Styles: `public/tv.css`, `public/refresh.css` and the Archivo fonts are deleted.
- Retention purge (`db/retention.js`, `db/ratings.js`): a purge batch now reads the seats again after taking the account lock, so an account deleted during the batch no longer causes a foreign-key error that rolls back and stops the run (commit `1b534f26`, test `tests/retention-matches.pg.test.js`). After a purge, rating matches that the full replay would refuse are rated forward from the stored ratings, in finish order, with the same daily cap and pair limits; deleted seats are marked as applied (commit `d6c8fd67`).
- Google sign-in (`lib/authRoutes.js`): the one-time ticket is checked against its browser binding before it is consumed, so a ticket opened in another browser no longer spends the real sign-in. The binding cookie is kept until it expires, so a second sign-in in the same browser does not refuse the first one (commit `6a56db37`, tests `tests/google-flow-binding.test.js`, `tests/google-integration.pg.test.js`). See `docs/GOOGLE_SIGNIN.md`.
- Review fixes (commits `e033bc37`, `d1efcbc3`, `2fd18c37`, `0af1405b`, `142fcfc4`): Bingo's count falls back to the list length when the call count is missing; the Shop button test follows the leave flow.
- Card games (`public/app.js`, `public/table.css`, `public/games/*.css`): the hand and move buttons stay within the screen on phones (commit `d822119a`). Sea Battle grids are sized for phones and laptops (`36454e22`). Property Rivals opens a card by tapping the board, and names do not break mid-word (`914b24a2`).
- Stage 10 (`games/stagerummy`): the message reads "You lose a turn" (`86607026`).
- Memory Match: the default board is 6 × 6 (`b6bf32f4`).
- Games page: uses the same tiles as home (`6668c4eb`, `public/app.js`). The How to play test opens the sheet (`6ac3a69e`).
- First email sign-in shows the welcome, not the release popup (`fb5b4a39`).
- Resource Isles and Google sign-in errors (`e6f3c3f1`): the Resource Isles board-based points default is set, and the Google error text is taken off the address.
- Single-player pause (`server.js`, `public/app.js`, `public/table.css`): a room with exactly one seated human who is not a spectator pauses its clock (`pauseGame` / `resumeGame`). `room.paused` and `room.pausedLeft` are stored in memory; a pause clears the turn deadline and timer, and a resume sets a new deadline from what was left and reschedules. While paused, `act()` refuses moves with "The game is paused" before the Ready gate, `schedule()` and `touchTimer()` do nothing, and the room state carries `paused`. Opening the ⋯ menu for a solo player sends `pauseGame`; the "Game paused" overlay (`#pauseOverlay`) has a Resume button for that player. A solo player who disconnects while paused stays paused until they reconnect and press Resume. Tests: `tests/pause.test.js`, `tests/ui/pause-ui.js`.
- Spectator count (`public/app.js`, `public/table.css`): the 👁 pill goes into the table's top bar (`.wz-top > .row`, `.ludo-tools`, `[data-table-tools]`), showing the count with the words in `aria-label` and `title`, so the board no longer shifts when someone starts watching. Tables without a top bar keep the pill above the board. Tests: `tests/ui/spectator-layout-ui.js`, `tests/ui/spectator-sweep-ui.js`, `tests/ui/fallingblocks-ui.js`.
- Home tiles (`public/app.js`, `public/v2.css`): the home page lists compact game tiles (`gameTilesHTML`); a tile opens a game sheet (`gameDetail`) with Create table and How to play. The Games page keeps the full game cards. Tests: `tests/home-layout.test.js` and the home UI tests.
- How to play: rule text of 11 games was checked against each engine (PR #664); the picture list is regenerated (`scripts/howto-index.js`); `pick()` in `public/howto-art.js` returns a picture only for its own card index, so the last picture is no longer repeated (PR #662). Resource Isles, Penalty Rows and Falling Blocks have matching art (PR #666).
- Phone home (`public/v2.css`, `public/app.js`): text and spacing are about 25% smaller on home, lobby and profile at 520px wide or less. On phones the table art and the friends card sit side by side in the hero, and game cards are compact (icon beside the text, one-line tagline). Desktop layout is unchanged. Guests keep the full-width table art. Covered by `tests/ui/mobile-fit.js`, `tests/ui/home-cosmetic-ui.js`, `tests/ui/game-search-ui.js` (320px) and `tests/ui/game-gates-ui.js`. (`public/v2.css`, `public/app.js`): text and spacing are about 25% smaller on home, lobby and profile at 520px wide or less. On phones the table art and the friends card sit side by side in the hero, and game cards are compact (icon beside the text, one-line tagline). Desktop layout is unchanged. Guests keep the full-width table art. Covered by `tests/ui/mobile-fit.js`, `tests/ui/home-cosmetic-ui.js`, `tests/ui/game-search-ui.js` (320px) and `tests/ui/game-gates-ui.js`.
- Phone layout (`public/v2.css`): the table lobby's invite dropdown is one 56px line; the public chat drawer on home uses the cream sheet with ink text; open tables on screens 720px wide or less are one full-width row per table; the open-tables heading and ghost Join / Spectate button are readable on the cream panel. What's new entry dated 2026-12-18.
- Game-over rating card: a Best column shows each player's highest all-time rating in that game (`ratingsForMatch` returns `bestRating` from `rating_events`; no migration). Covered by `tests/rating-best.test.js` and the layout test `tests/ui/game-end-xp-ui.js`.
- Metered TURN on the Free 20 GB plan: with `METERED_API_KEY` set, the app reads logins only from the supported `GET /api/v1/turn/credentials?apiKey=` endpoint. It no longer sends the secret key to `POST /api/v1/turn/credential` first (the Free plan refuses it), so there is one request per refresh and no fallback warning on every refresh. `METERED_SECRET_KEY` is used only when no API key is set (paid plans). Tests in `tests/metered-turn.test.js` cover success, invalid key (401), HTTP 403 quota, timeout, malformed answers and key leakage.
- Release 2026-12-04 (player-facing items are under `2026-12-04` in What's new):
  - Game name: Wizard is shown as Mystic Tricks (`games/wizard/index.js` `name`). Internal id `wizard`, saved matches and stats are unchanged. The offline scorecard, the home page description, the share page and the bug-report template use the new name. The card names are now Mystic (type `wizard`) and Fool (type `jester`); the internal types are unchanged. The card art credit comment still names the publisher and must be checked (see `docs/GAME_NAMES.md`); a formal trademark search for Mystic Tricks is still needed.
  - Public chat: every connected player joins on sign-in, so new messages and the unread badge reach people who never opened it. The online number counts everyone connected (`pmembers.count`), and updates on connect and drop.
  - Carrom: `MAX_SPEED` 2.1 → 2.8 (`games/carrom/physics.js`). A full-power flick crosses the board, bounces off the far end and comes back to the near end. Regression test in `tests/carrom-physics.test.js`.
  - Stage 10: five- and six-player phone seats are two across, each seat a row (avatar and name, then laid groups and count), inside a capped scrolling list. Test: `tests/ui/stagerummy-ui.js`.
  - Merged from PR #583: poker coins and the Hands top-bar button, Sea Battle ships turn about their middle square, open tables show Rejoin, chat messages show their time.
  - Test: the Ready layout-shift check measures settled layout (finishes running animations), so a pop-in animation is not reported as a shift.
- Game name: Take 5 is shown as Penalty Rows again (its earlier name). Display names, docs, tests and the bug-report template changed; the id `penaltyrows`, saved matches and stats are unchanged. Release history above keeps the names each release shipped with.
- Public chat: one community chat from the top bar on any screen. Guests can read; posting needs an account (`public_chat_post` switch). The last 100 messages persist across restarts (migration 044, `public_chat_messages`); the server waits for the load before it listens. Account deletion scrubs the name from memory and the stored copy (three tries, logged on failure).
- Share to Public chat: the host of a public table can post a table card (Join or Watch). Private tables cannot be shared. A share is limited to one per table every five minutes.
- Community links: a pinned card on the home page and at the top of Public chat with WhatsApp Community (migration 043, `site_settings`) and an Instagram profile link (`instagram_url`). The owner and admins set both in the admin console; links are checked against an allowlist. A failed link read does not block games.
- Home page: game search box and player-count filters.
- Rejoin window: now a total of time away (default 2 minutes), counted only while the player is away and resumed from what is left, instead of a fixed window from the first departure.
- Daily goal (three finished games in 24 hours) and table looks (classic, midnight blue, ember red, gold rush), unlocked at levels 1, 3, 5 and 8.
- Shared game links show the game in link previews.
- Docs: README, runbook (migrations 043 and 044), guest play, moderation, support, deletion, cleanup and private-table docs updated to match.
- Table chat: react to a message with one of six emoji (👍 😂 😮 🔥 👏 😢). Tap an emoji under a message to add it, tap it again to take it back. The count is shown to everybody at the table; nobody's name is shown with it. Reactions from people you have blocked are hidden from you. The Reply, React and Report buttons under a message have more room.
- Bingo: the called number is a ball that rolls in from the left, rests in the middle and rolls out to the right; the "still to call" counter is removed; your card no longer highlights called numbers (marking is the player's job; the server still refuses uncalled numbers). Rules text and README follow; the how-to pictures are deferred and do not yet show the new ball.
- Falling Blocks: with no time limit, a block now falls row by row to where it lands (Drop sends it to the bottom), in every well.
- Sea Battle: intact ships are drawn with more detail; a sunk ship is shown whole but wrecked (broken in two, scorched, burning); your own fleet is a small sea that always stays in view instead of a tab.
- Beta launch: 22 games are listed to players, including Carrom (2–4 players, teams of partners with four). Carrom moves from admin testing to open play, by owner decision.
- Guest play is the owner's decision for the beta launch. Production stays off until `GUEST_PLAY_ENABLED=true` is set in Render; not verified in this repository.
- Docs: README game count and Carrom status, GUEST_PLAY status, PLANNED_GAMES, CARROM_DESIGN and TECHNICAL_ARCHITECTURE updated for the launch; a beta-launch section and owner checklist added to the README.
- New game: Sea Battle (two players). Each has a 10×10 sea with five ships, never touching. Players place their own fleet first: tap a ship, then a square; Rotate turns it; Random spreads the fleet out; Ready starts the battle. Ships are drawn as hulls. Turns alternate after every shot; hits, misses and sunk ships are shown to both players. The first to sink the whole fleet wins. Bots hunt next to unsunk hits; the turn time limit applies. Bot speed defaults to Slow (about four seconds a shot) so each result can be read.
- New game: Memory Match (2–4 players). Turn two cards over to find the pairs; a match keeps the turn, a miss passes it. Cards of 4×4, 4×6 or 6×6. Cards you have seen stay known to the table.
- New game: Falling Blocks (2–4 players). Everybody builds in their own 10×20 well from the same blocks, and drops a block by choosing its turn and column. Clearing 2, 3 or 4 rows sends 1, 2 or 4 garbage rows to each rival. A block that cannot appear tops you out; the last one still building wins. Bots are paced by Bot speed, which defaults to Slow (about four seconds a drop) so every well can be followed.
- New game: Dots and Boxes (2–4 players). Draw lines between the dots; closing a box claims it and keeps the turn. Board size 3×3, 4×4 or 5×5. The most boxes wins; a tie is a draw.
- Sudoku solo rating: a solo game gives a rating per difficulty (solo-easy, solo-medium, solo-hard), separate from race play. It is an Elo-style rating against a fixed par rating: a solve within par is a win, a slower solve half, a game over a loss. Shown on the table beside the lives. Par times are placeholders to tune from real solve times.
- New game: Bingo (2–8 players). Each player has a 5×5 card; numbers are called one at a time and the first valid Bingo wins. Options: any line or the full card, pace, and Mark for me. Bots mark and call Bingo on their own. A table's seat list now marks bots (`bot: true`) so a game can tell them from people; other games ignore the flag.
- New game: Sudoku (1–8 players; solo is for Sudoku only). Everybody gets the same generated puzzle on their own 9×9 grid; the first grid completed with every number right wins. Each player has 3 lives: a wrong number shows red at once and costs one, and the third takes you out (alone, it is game over). Each player has 3 undos, each taking back only the last move; Ctrl or Cmd with Z works too. Easy, medium or hard, a Bot speed option, and a typing and number-pad input. Other players' grids are never sent; the progress lines show only counts. Puzzles are generated by the server, each with one solution.
- Faster first load: each game's script and stylesheet load when its table opens, not on every page. The home page downloads about 519 KB instead of 930 KB, and main-thread blocking at startup is about 40% lower (measured on a throttled phone profile).
- Older iPhones: full-height screens and the table sheets use plain vh values before their dvh values, and the dvh values for custom properties sit behind a feature query, so they still size correctly on iOS before 15.4.
- Wizard on short phones: the trump corner is hidden on 4-player tables (it covered a seat at 320x568); the trump shows in the header there instead.
- Wizard on short phones: the trump suit caption stays visible (on one line) when a Wizard is turned up; it was hidden on 4-player tables under 700px high, so the suit name did not show.

## 2026-11-25 (on `main`)
- Ready button: while a seat has not pressed Ready, its button is orange (was amber) and the blink glow is orange too.
- How-to cards: the box keeps one size for every card of a game (it used to change height from card to card). Long text scrolls inside it, and moving between cards no longer replays the box's entrance animation.
- Round end: the score card and Ready box no longer flicker on each Ready tap (the overlay's fade no longer replays on every redraw); once everybody is ready the box says the next round is starting.
- Lobby code card: Copy invite link, WhatsApp and Share sit above the visibility line for public and private tables. The host's Make private / Make public button swaps its label, and the friend invitation form shows on public tables too.
- Invitations to public tables: any seated player can send a friend an invitation to a public table (server rule in `validateRoomInvite` no longer requires a private table). Public tables stay open to everyone, so this only adds a direct link for the friend.
- Sounds: Ludo no longer plays its "your turn" chime twice; a test checks every game gives one "your turn" chime and Stage 10 plays its card sounds.
- Phone layouts (Priority 2 audit): Snakes and Ladders waiting tokens no longer cover the Start label, and square numbers are at least 9px and show above the snakes and ladders; Hidden Miners shows a fade at the card hand's edge when cards are off screen; card-art banner text is at least 7px in Wizard and similar games; the Colour Clash draw pile is a 44px target; Go Fish rank chips keep a tap area of about 44px on the smallest phones; Four in a Row columns take taps in the gap between them.
- Ludo on a phone: the title, board and player chips keep the same 8px side gutter as the other tables (they touched the screen edge).
- Friends: an action (refresh, add, accept) keeps the scroll position and does not jump back to the top or the Games tab. The page no longer repaints when nothing changed.
- Game cards play their entrance animation once; they no longer replay on a redraw, and the home page no longer flickers.
- Game over: the score card comes up sooner (about 2.5 s), the winner announcement is shown once (no duplicate pop-up beside the result sheet), and the card updates in place.
- Carrom: the striker no longer shows black patches while it is dragged across the board.
- Profile: the raw legacy "Highest score" is no longer shown; the rating-based figures are used.
- Appearance: Dark (default), Light or Follow system, set in the Account tab and remembered on this device. Light mode covers the app chrome; games keep their own look.
- How-to cards show a picture for each game (Carrom keeps its own board).
- Public profiles: opening one profile and then another can no longer leave the second empty when the first answer arrives late.
- Home page: when every game is switched off, or the game list cannot be loaded, the page says so instead of showing a loading placeholder forever.
- What's new: a release note for Color Clash and Hidden Miners and the smaller phone buttons.
- New game: Hidden Miners (3–8 players), Tableverse's own hidden-role tunnel game: build tunnels toward the gold, break and repair tools, scout and collapse, with secret Digger and Saboteur roles, round scoring and bots. Removed from the coming-soon list.
- Coming soon list: Bullhead Run removed (it is Take 5, already playable); Bingo, Cup Pong, Sudoku and Falling Blocks added. Titles are working names; see `docs/PLANNED_GAMES.md` for name notes.
- Chess (2 players): rules in `games/chess/rules.js` with perft-verified move generation (standard start, Kiwipete and position 3 counts), a table game in `games/chess/engine.js`, a renderer in `public/games/chess.js`, and tests in `tests/chess-rules.test.js`, `tests/chess-engine.test.js` and `tests/ui/chess-ui.js`. Chess is in the What's New list (`public/whats-new-data.js`).
- Carrom (2–4 players; admin testing only, not open to players yet): physics in `games/carrom/physics.js`, team rules in `games/carrom/engine.js`, an SVG board in `public/games/carrom.js` with drag-to-aim and a striker slider, and tests in `tests/carrom-physics.test.js`, `tests/carrom-engine.test.js` and `tests/ui/carrom-ui.js`. Design note: `docs/CARROM_DESIGN.md`. Not in What's New yet.
- New game: Color Clash (2–8 players), Tableverse's own colour-and-number shedding game with Stop, Flip, Take 2 and Wild cards, round scoring and a choice of match length, bots, sounds and a phone layout. Off-limits titles stay out; see `docs/GAME_NAMES.md`. Removed from the coming-soon list.
- Release: fifteen games are open to everyone (Go Fish, Ludo, Take 5, Poker, Property Rivals, Snakes and Ladders, Stage 10, Mind, 29, Wizard, Tic-Tac-Toe, Four in a Row, Hidden Miners, Color Clash, Chess); Carrom stays admin-only. The owner confirms each game is set to "Enabled" for everyone in the admin console's Games tab before the release; no game is locked by a code default.
- Game logos: each game has its own SVG mark (`public/game-marks.js`), used on the home page, open tables, the rejoin banner, history, stats, game pages and the admin Games tab. The emoji stays as a fallback for an unknown game id.
- Home page: open tables sit above the games. Phones show two rows that scroll sideways; desktop (1000 px and wider) puts them in a sticky column beside the games. Join and Spectate wrap below the text on narrow cards (PR #256).
- Take 5 card art: corner numbers and penalty points shown as stars (PR #255). Stage 10 card faces, every player's stage at a glance, and a phases sheet (PR #253). Poker hand-rankings sheet (PR #251).
- Admin: the Games tab lists the home order with move up and down buttons (staff; `POST /api/admin/game-order`, migration `034_game_order.sql`, audit `game.order`) (PR #259).
- Admin: the 24-hour range on Overview, Insights and Games, and a "Tables hosted" list in the Games tab with paging (PR #250, staff only, no player named).
- Admin: a tab that is still loading after 12 seconds offers "Try again" instead of a blank panel (PR #261).
- Admin console look matches the game (panels, gold buttons, fields, tabs), and player names read from the left on phones (PR #260).
- Cleanup: unused code, two superseded documents and unused CSS rules removed; four unit tests and two browser tests that no script ran are now wired in (PR #262).
- Game names: Penalty Rows is now Take 5, Stage Rummy is now Stage 10 and The Mind is now Mind (Wizard keeps its name). Display names only: game ids, saved matches and stats are unchanged, and the rules that were already there are the same. Take 5 also adds a "Starting score 66" option: everyone starts with 66 points and penalty points are taken away. When someone reaches 0 the round is played out first, then the game ends. The three games say in their rules that they are not affiliated with any publisher. See `docs/GAME_NAMES.md`.
- Guest switches in the admin console (Guests tab): private tables, rejoin after leaving on purpose, profiles and stats, blocking and reports are locked for guests by default. Stored in the database (migration 032), applied at once, audited. Chat stays open to guests; friend requests stay account-only.
- Locked guest controls show a lock and open the account reminder instead of sending a request. The server still refuses each one.
- Owner-only redeploy of the Render service from the admin console's Logs tab, after typing REDEPLOY. Five-minute cooldown; audited (`render.redeploy`).
- Privacy notice rewritten from the owner's decisions (not published): legal basis per purpose, provider locations and transfers, retention checked against the code, staff and production access, the manual data-request process, and a corrected usage-statistics statement. Open items stay as markers in the text. Owner decisions, code check and open items: `docs/PRIVACY_NOTICE_OWNER_DECISIONS.md`. Consistency tests: `tests/privacy-notice.test.js`.
- Game switches: the owner can turn any game off and on from the admin console (Games tab), without a redeploy. A switched-off game stays listed but locked; new tables, starts and rematches are refused. Changes are audited.
- Public contact address: the Impressum, privacy notice and terms show `PUBLIC_CONTACT_EMAIL` when it is set (Render), otherwise `IMPRESSUM_EMAIL`. No address is written into the code or the legal texts. Sign-in, Google and outgoing mail are unchanged.
- Fixes from the release review: Take 5 uses its own style scope and keeps its phase when a deleted player's name is scrubbed; one awaited seat keeps its turn deadline; the account and reports wording in the privacy and retention docs now matches the code.
- Profile: the minutes to the next level and a one-time level-up notice (the notice is remembered on this device, for each account).
- Home footer: a link to @playtableverse on Instagram, opened in a new tab.
- What's new: a new top entry for the level notice and the Instagram link (`public/whats-new-data.js`).
- Sign in with Google (optional, off until `GOOGLE_CLIENT_ID` is set). Google-only accounts delete with a fresh Google sign-in. "Keep me signed in" works on Google sign-in and sign-up.
- Owner can permanently delete a stale ordinary account (typed username confirmation, audited without e-mail); Users tab filter for accounts not seen for 30+ days.
- Leaving a game with others still playing counts as a loss, unless a second person also leaves (then the game is abandoned). Bots-only leaves do not count.
- The third leave of one person in a game is a final penalty: rejoining inside the window still works, but it no longer removes the penalty.
- Take your seat back within `REJOIN_GRACE_SECONDS` (default 120) of total time away: the penalty goes. The clock pauses while you are back in the game. After the time runs out the bot keeps the seat.
- Active play time: XP and `seconds_played` count only the time a person was seated and connected. A dropped connection pauses it.
- Game over: no progress cards. One table shows each person's XP in this game and their lifetime XP in the same game (`gameTotals`, read from stored matches after this game is written).
- Level-up dialog: when you reach a new level, the next menu visit shows "Congratulations on reaching level X" with the XP to the next level, and an OK button. Shown once per level, per device.
- Admin console: every table can be sorted by its columns. The player directory and the users list sort on the server; the other tables sort in the page. The player directory shows each player's level (for the players on the page).
- Player card at the table shows the player's level and their lifetime XP in the game being played. The public profile API returns the level and each game's XP and games played (no minutes or leave counts). Privacy notice updated to match.
- Privacy notice: describes the opt-in weekly board and what staff see in the admin console.
- Leave rule: a third leave keeps its final penalty even when it is the leave that abandons the game (a test that asserted the opposite was corrected).
- Progress levels, per-game skill points, version history, shutdown saves leavers' losses (migration 025 and 026).

Details: `docs/LEAVING_AND_REJOINING.md`, `docs/PROGRESS_LEVELS.md`.
