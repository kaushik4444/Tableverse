/*
 * What's new: the customer release history, newest first, grouped by date.
 *  - Each date lists its major updates in full. Minor updates are folded under "Show minor updates".
 *  - Only changes a player can see or use are listed. Admin-only work is not listed here.
 *  - The home What's new shows the first three major updates of the newest date.
 *  - What's new > All versions lists every date.
 * Keep the wording player-facing. An item with voice: true is hidden when voice chat is off.
 * Add a new date at the top when a change ships. The first date is the newest. Every page loads this file, so it keeps only the newest
 * dates (at most three): move the oldest one to the top of whats-new-history.js, which loads when somebody opens All versions.
 */
(function () {
  window.TV_RELEASES = [
  {
    date: '2026-12-30',
    items: [
      {
        level: 'major',
        ico: '🏆',
        title: 'A new game-over screen',
        text: 'See at once who won and what you earned: coins, rating, level, today\'s goal and new badges. The buttons stay in view, and Table shows the final board again.'
      },
      {
        level: 'major',
        ico: '🎵',
        title: 'Music at the table',
        text: 'Quiet wooden music while you play. Turn it on in Settings and choose how loud it is.'
      },
      {
        level: 'major',
        ico: '📖',
        title: 'Fairer rules',
        text: 'Carrom can always be won once the queen is covered. In Poker your place depends on how long you last. Level players in Ludo and Snakes and Ladders share their place.'
      },
      {
        level: 'major',
        ico: '🕺',
        title: 'Your character moves',
        text: 'New in the Shop: moves. Hop, twirl, levitate or turn a somersault on your turn and when you win. Everybody at the table sees it.'
      },
      {
        level: 'major',
        ico: '🃏',
        title: 'Color Clash Overload',
        text: 'A merciless way to play: bigger draw cards, stacking, and a hand limit that puts you out. Choose it when you open a table.'
      },
      {
        level: 'major',
        ico: '🎯',
        title: 'New ways to play',
        text: 'Carrom for points, Go Fish with pairs, and Penalty Rows with three rows, a tight deck or golden cards. Choose them when you open a table.'
      },
      {
        level: 'minor',
        ico: '🛍️',
        title: 'More to collect',
        text: 'Jester and unicorn hats, a spacesuit, rainbow card backs, duck pawns, balloons to win with, a honeycomb table and more, and new things arrive by themselves.'
      },
      {
        level: 'minor',
        ico: '🎚️',
        title: 'Sound and look at the table',
        text: 'The menu at the table opens a sheet with volumes, music, a buzz on your turn, and your own card backs, dice and pawns to swap while you play.'
      },
      {
        level: 'minor',
        ico: '💬',
        title: 'Chat that is easier to follow',
        text: 'See where the new messages start, jump to the newest, notice when somebody says your name, and answer with one tap. New messages no longer move the ones you are reading.'
      },
      {
        level: 'minor',
        ico: '📱',
        title: 'Better on tablets and big screens',
        text: 'Tables use more of the screen, and names, cards and weather no longer cover each other.'
      }
    ]
  },
  {
    date: '2026-12-29',
    items: [
      {
        level: 'major',
        ico: '🎲',
        title: 'A new logo',
        text: 'A card and a red die lie on the round table now. The mark is on the app icon, the splash screens and the sharing pictures. The Android icon changes with the next app version.'
      },
      {
        level: 'major',
        ico: '🎲',
        title: 'Ludo your way',
        text: 'Two new table options. Capture first: your tokens can go home only after you have sent one back. Game ends: play for every place, or stop when the first player is home. A steady ring shows whose turn it is.'
      },
      {
        level: 'major',
        ico: '🚪',
        title: 'Done early? Leave with your result',
        text: 'When you are home in Ludo, or out in Poker, Property Rivals, Falling Blocks or Cup Pong, you can leave the table. You keep your place, it is no loss, and the others play on.'
      },
      {
        level: 'minor',
        ico: '🃏',
        title: 'Big hands are easy to read on a phone',
        text: 'In Mystic Tricks and Mind your cards no longer cover each other\'s numbers.'
      },
      {
        level: 'minor',
        ico: '✏️',
        title: 'Fairer words in Place Animal Thing',
        text: 'A word that is not on the list counts when more than half of the other players approve it. Every country is on the list now.'
      }
    ]
  },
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
  }
  ];
})();
