/*
 * What's new: the customer release history, newest first, grouped by date.
 *  - Each date lists its major updates in full. Minor updates are folded under "Show minor updates".
 *  - Only changes a player can see or use are listed. Admin-only work is not listed here.
 *  - The home What's new shows the first three major updates of the newest date.
 *  - What's new > All versions (also in the account menu) lists every date.
 * Keep the wording player-facing. An item with voice: true is hidden when voice chat is off.
 * Add a new date at the top when a change ships. The first date is the newest. Every page loads this file, so it keeps only the newest
 * dates (at most three): move the oldest one to the top of whats-new-history.js, which loads when somebody opens All versions.
 */
(function () {
  window.TV_RELEASES = [
  {
    date: '2026-12-28',
    items: [
      {
        level: 'major',
        ico: '🎱',
        title: 'Six new games',
        text: 'Pool and Cup Pong, with real rolling and bouncing. Mindicoat, the card game where two teams hunt the tens. Wild Weather, a storm of colour cards. Secret Clues, where one word points your team to several. And Place Animal Thing, a race for words. That makes thirty games in one box.'
      },
      {
        level: 'major',
        ico: '🎲',
        title: 'Twelve games made better',
        text: 'Hold a block and build combos in Falling Blocks. Take notes or share one grid in Sudoku. Play Chess with a clock. Fire a salvo in Sea Battle, light up the tunnels in Hidden Miners, and play Ludo with a partner. New modes are in the table options; the classic rules stay as they were.'
      },
      {
        level: 'major',
        ico: '🍒',
        title: 'Memory Match: the fruit and animals are back',
        text: 'Cherries, frogs, foxes and 37 more, now as solid pieces. There are three other picture sets, a board of 80 cards, and two new ways to play: three of a kind, and cards that swap places.'
      },
      {
        level: 'major',
        ico: '☀️',
        title: 'A game of the day',
        text: 'Every day one game is put forward. Finish it with others and get 20 extra coins, on top of the daily limit. You find it on Home.'
      },
      {
        level: 'major',
        ico: '🛍️',
        title: 'New things in the Shop, all year',
        text: 'Hats, outfits, card backs, dice, pawns, tabletops and colours arrive by themselves through the year. New ones carry a tag, and the Shop tells you what comes next.'
      },
      {
        level: 'minor',
        ico: '🏅',
        title: 'More badges',
        text: 'For the puzzle of the day, the game of the day, whole seasons and a hundred games with friends.'
      },
      {
        level: 'minor',
        ico: '🃏',
        title: 'Full tables fit',
        text: 'With the most players and the biggest hands, every name, number and card stays readable, on a small phone too.'
      },
      {
        level: 'major',
        ico: '📅',
        title: 'Plan a game night',
        text: 'Pick a game, a day and a time, and ask your friends. They say if they can come, everybody gets a reminder, and the table opens by itself. Start one from Home or the Friends page.'
      },
      {
        level: 'major',
        ico: '🏆',
        title: 'Run a tournament',
        text: 'A knockout cup for four to eight friends in Chess, Carrom, Four in a Row or Bowling. Each match starts when both players are there, and the winner gets a badge.'
      },
      {
        level: 'major',
        ico: '🔔',
        title: 'Know when it is your turn',
        text: 'Turn on notifications in Settings and Tableverse can reach you when it is closed: your turn, a friend’s new table, invitations and plans. You choose which.'
      },
      {
        level: 'major',
        ico: '🧩',
        title: 'A daily puzzle',
        text: 'One Sudoku a day, the same for everybody. Keep your run of days going, see how your friends did, and share your result without giving anything away.'
      },
      {
        level: 'major',
        ico: '🎁',
        title: 'Something new every month',
        text: 'Each month has its own theme, a card back and a celebration that are only sold in it, and a badge for finishing 12 games. The badge never comes back.'
      },
      {
        level: 'major',
        ico: '🎯',
        title: 'Carrom, rebuilt',
        text: 'Coins spin, rub and drop into the pockets like real ones, and your shot starts the moment you let go. Pull back from anywhere on the board to aim, see which way the coin will leave, and watch your friends line up. The computer players now aim properly.'
      },
      {
        level: 'minor',
        ico: '👀',
        title: 'Try it before you buy it',
        text: 'Tap a table theme in the Shop to see all of Tableverse in it, then choose On a table to see your cards, dice, pawns and tabletop together. Nothing is bought until you say so.'
      },
      {
        level: 'minor',
        ico: '🔗',
        title: 'Invite links open at the table',
        text: 'A friend without an account can sit down from your link as a guest, with tips for their first game, where guest play is on.'
      },
      {
        level: 'minor',
        ico: '⚡',
        title: 'Less to download',
        text: 'Signed-in players no longer fetch the whole game list on every visit.'
      },
      {
        level: 'minor',
        ico: '🛠️',
        title: 'First fixes',
        text: 'Poker on phones has a new layout, so nothing covers the cards. Tokens in Snakes and Ladders stay visible while they walk. Ending a solo game shows the result at once, and you can play the bots in Bingo and Snakes and Ladders.'
      },
      {
        level: 'minor',
        ico: '🥇',
        title: 'Best ratings on Leaders',
        text: 'Leaders now has a Best board: the highest rating each player has ever reached in a game, the same Best you see when a game ends.'
      },
      {
        level: 'minor',
        ico: '📱',
        title: 'Steadier on iPhones',
        text: 'Changing how many are playing on Home and then searching could close the page in Safari. That is fixed, and the Carrom striker’s slider lines up with the board on small phones.'
      },
      {
        level: 'minor',
        ico: '🎳',
        title: 'Bowling: pull back and let go',
        text: 'Slide the ball into place, pull back for speed and to the side for aim, then let go. Everybody at the table can watch you line it up.'
      },
      {
        level: 'minor',
        ico: '🃏',
        title: 'Tables that hold still',
        text: 'On phones the table no longer jumps while you scroll. Big hands lie in rows so you can see every card.'
      },
      {
        level: 'minor',
        ico: '🪙',
        title: 'Coins and ratings after a game',
        text: 'The game-over card tells you what you earned and why, and skill ratings change after every rated game.'
      }
    ]
  },
  {
    date: '2026-12-27',
    items: [
      {
        level: 'major',
        ico: '🎁',
        title: 'A whole new look',
        text: 'Every game now comes from one box of wooden pieces, on the green baize you know. The tables, cards, boards, characters and sounds are all new, and every king, queen and jack has a face. Your coins, hats, friends and history are as you left them.'
      },
      {
        level: 'major',
        ico: '🧑',
        title: 'New characters',
        text: 'Every character has been made again, with real hair, beards, glasses and expressions. There are more hairstyles and hair colours to choose from, and Surprise me picks a look for you. The look you saved is kept.'
      },
      {
        level: 'major',
        ico: '🧙',
        title: 'Mystic Tricks has its dark cards back',
        text: 'Humans, Dwarves, Elves and Giants are now figures that grow grander as the number rises, and the Mystic and the Fool have pictures of their own.'
      },
      {
        level: 'major',
        ico: '🐙',
        title: 'Every game has its own pieces',
        text: 'Thirteen sea creatures in Go Fish, toy boats in Sea Battle, houses and hotels in Property Rivals, goods and buildings in Resource Isles, tools and gold in Hidden Miners, and more. New pieces drop, slide or pop into place when they are played.'
      },
      {
        level: 'major',
        ico: '🎲',
        title: 'Change the game, keep the table',
        text: 'The host can switch to another game in the lobby, and everybody stays. Tonight counts who has won what since you sat down, over every game you play at that table.'
      },
      {
        level: 'major',
        ico: '🤝',
        title: 'A weekly challenge for your table',
        text: 'Pick a team of friends and reach the goal of the week together, such as ten games or five different games. When you make it, everybody who played at least two of them gets 60 coins.'
      },
      {
        level: 'major',
        ico: '👋',
        title: 'Learn a game by playing it',
        text: 'The first time you play a game, short tips show you what to press and why. Play the bots, in a game’s card, starts a practice table straight away.'
      },
      {
        level: 'major',
        ico: '🤖',
        title: 'Better bots, in three strengths',
        text: 'The host can choose Easy, Fair or Sharp bots. They remember cards, block you and plan ahead, and the easier ones slip up the way people do.'
      },
      {
        level: 'minor',
        ico: '⚡',
        title: 'Quicker to open',
        text: 'Tableverse shows itself sooner on slow phones, games load while you wait in the lobby, and you can always see when something is on its way.'
      },
      {
        level: 'minor',
        ico: '📱',
        title: 'Bigger boards on tablets',
        text: 'Boards use the room a tablet has, and Falling Blocks is as tall as your screen.'
      },
      {
        level: 'minor',
        ico: '🎨',
        title: 'Clearer table themes',
        text: 'All eight themes have better colours. Every round table carries a ring in the colour of your theme, and your turn stands out on each of them.'
      },
      {
        level: 'minor',
        ico: '💻',
        title: 'Your hand fits on a laptop',
        text: 'Card tables, Poker and Resource Isles show your hand and your buttons without scrolling on a laptop. In Resource Isles the actions now sit beside the island.'
      },
      {
        level: 'minor',
        ico: '🤔',
        title: 'Pick for us',
        text: 'Cannot decide? Say how many of you there are and Tableverse suggests a game that fits.'
      },
      {
        level: 'minor',
        ico: '🪵',
        title: 'Tabletops, and saving up',
        text: 'Play on birch, cherry, blue lacquer, terrazzo or marble. Pick something to save up for and see how many coins are left to go.'
      },
      {
        level: 'major',
        ico: '🎯',
        title: 'See whose turn it is',
        text: 'A token travels to the player whose turn it is, and their character grows.'
      },
      {
        level: 'major',
        ico: '🛍️',
        title: 'A bigger shop, with a fitting room',
        text: 'Tap anything to try it on before you buy. There are new hats, outfits, card backs, dice, pawns and win celebrations, sets at a lower price, and one item a quarter off each week.'
      },
      {
        level: 'minor',
        ico: '🏅',
        title: 'Twelve new badges',
        text: 'For winning card, board and quick games, hosting, playing with friends, and meeting your daily goal several days running. Hosting, friends and daily goals count from today.'
      },
      {
        level: 'major',
        ico: '👥',
        title: 'Find a game for your group',
        text: 'On the home page, choose how many of you there are. Only games for that many players stay on the page.'
      },
      {
        level: 'minor',
        ico: '📖',
        title: 'New How to play pictures',
        text: 'The pictures show the new tables, and Bowling has pictures too.'
      },
      {
        level: 'minor',
        ico: '🔐',
        title: 'Google sign-in is more reliable',
        text: 'Starting Google sign-in twice in one browser, in another tab or with a second click, now finishes both attempts. A sign-in link opened in another browser no longer uses up your sign-in.'
      },
      {
        level: 'minor',
        ico: '🃏',
        title: 'Your hand stays on screen',
        text: 'In card games your hand and move buttons stay visible on phones.'
      },
      {
        level: 'minor',
        ico: '🚢',
        title: 'Bigger Sea Battle grids',
        text: 'The Sea Battle grids are larger on phones and laptops.'
      },
      {
        level: 'minor',
        ico: '🏠',
        title: 'Property Rivals card on tap',
        text: 'Tap a square on the board to open its card. Property names no longer break mid-word.'
      },
      {
        level: 'minor',
        ico: '🧩',
        title: 'Memory Match starts 6 × 6',
        text: 'The default Memory Match board is 6 × 6. You can still pick 4 × 4 or 4 × 6.'
      },
      {
        level: 'minor',
        ico: '🎯',
        title: 'Games page matches home',
        text: 'The Games page shows the same game tiles as the home page.'
      },
      {
        level: 'minor',
        ico: '👋',
        title: 'Welcome on your first email sign-in',
        text: 'Your first email sign-in shows the welcome, not the release notes.'
      },
      {
        level: 'minor',
        ico: '🎱',
        title: 'Bingo call count',
        text: 'Bingo shows the right number of called numbers, even when the count is missing.'
      },
      {
        level: 'minor',
        ico: '⚠️',
        title: 'Stage 10 wording',
        text: 'The Stage 10 message now reads "You lose a turn", with the grammar corrected.'
      }
    ]
  },
  {
    date: '2026-12-26',
    items: [
      {
        level: 'major',
        ico: '⏸️',
        title: 'Single-player games pause',
        text: 'When you are the only person playing a table, the turn clock stops. Opening the ⋯ menu pauses the game too. A "Game paused" box appears over the table, and Resume starts it again.'
      },
      {
        level: 'major',
        ico: '🎲',
        title: 'Games on the home page are tiles',
        text: 'Each game is a tile with its icon and name. Tap a tile to open its sheet, with the seats, Create table and How to play.'
      },
      {
        level: 'minor',
        ico: '👁',
        title: 'Watching no longer moves the table',
        text: 'When someone starts watching, a 👁 count appears in the table\'s top bar, so the table no longer shifts up and down when a spectator joins.'
      },
      {
        level: 'minor',
        ico: '📖',
        title: 'Clearer How to play',
        text: 'The rules for 11 games now match how each game plays. The How to play pictures for Resource Isles, Penalty Rows and Falling Blocks show the game as it is played, and a picture is no longer repeated on the cards that follow.'
      },
      {
        level: 'minor',
        ico: '📜',
        title: 'One Log in the ⋯ menu',
        text: 'Resource Isles keeps its own Log button, so the menu shows one Log for every game. The voice buttons stay in the top bar rather than the menu.'
      }
    ]
  }
  ];
})();
