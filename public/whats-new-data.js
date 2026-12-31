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
    date: '2026-12-31',
    items: [
      {
        level: 'major',
        ico: '🎁',
        title: 'Bring a friend, and both of you get coins',
        text: 'Your Friends page has a link of your own. When somebody new joins through it and finishes 3 games with other people, you get 100 coins and they get 50. Bring three and you can play as Maple, the red panda.'
      },
      {
        level: 'major',
        ico: '🐉',
        title: 'Special characters to save up for',
        text: 'Ember the little dragon, Stardust the night unicorn, Goldmane the lion king and three more are in the Shop. They cost a lot, and everybody at the table sees who you are.'
      },
      {
        level: 'major',
        ico: '🐧',
        title: 'Little ones to play as',
        text: 'Pick a baby penguin, a panda, a koala, a fox cub or one of ten more. Meet Drizzle, the little storm cloud, and Comet, the baby hero. Your hats and outfits fit them. You find them on your Profile.'
      },
      {
        level: 'major',
        ico: '👑',
        title: 'Carrom by the real rules',
        text: 'Coins of the other colour stay down and count for the other team. Take the queen before your last coin, and cover it with one of your own coins in the same shot or the next.'
      },
      {
        level: 'major',
        ico: '🎯',
        title: 'Throw darts, pull the bow',
        text: 'In Darts the dart is in your hand now: slide to aim, then flick up to throw. In Archery you pull back to draw the bow, slide to aim and let go. You see what you still have to throw or shoot.'
      },
      {
        level: 'major',
        ico: '✏️',
        title: 'Name Place Animal Thing: a fair start and thousands more words',
        text: 'The letter shows when everybody is ready. While you check the answers you see who voted for a word, and you have five minutes. The game knows about five thousand more words.'
      },
      {
        level: 'minor',
        ico: '🎨',
        title: 'Strict rules for Flup',
        text: 'Switch them on in the table settings: Wild Take 4 only when nothing else has the colour, call your last card or draw two, and a last Take card still counts.'
      },
      {
        level: 'minor',
        ico: '📋',
        title: 'Your scorecards are saved to your account',
        text: 'The Mystic Tricks scorecard keeps your games, on every device where you are signed in. It works without a connection, and the points are easy to read.'
      },
      {
        level: 'minor',
        ico: '✅',
        title: 'Nobody starts before everybody is ready',
        text: 'In every game the table opens for all players at the same moment.'
      },
      {
        level: 'major',
        ico: '🎯',
        title: 'Three new games: Darts, Archery and Smash Bricks',
        text: 'Hold to steady your hand and let go: at the dartboard, or with a bow in the wind. In Smash Bricks you keep the ball up and knock down the wall, alone or against three others at once.'
      },
      {
        level: 'major',
        ico: '🏷️',
        title: 'Four games have new names',
        text: 'Color Clash is now Flup, Stage 10 is now Stage Rummy, Mind is now Silent Count, and Place Animal Thing is now Name Place Animal Thing. They play exactly the same, and your matches and ratings are all still there.'
      },
      {
        level: 'major',
        ico: '🏆',
        title: 'A winners’ stand for the leaders',
        text: 'The best three of every game stand on their blocks with their characters. Your profile shows your goal, your streak and your record at a glance.'
      },
      {
        level: 'major',
        ico: '🪜',
        title: 'Stage Rummy: only you lay down your stage',
        text: 'If your time runs out, a card is drawn and one is discarded for you, but your stage is never laid down for you. After each round you see who moves up and who stays.'
      },
      {
        level: 'major',
        ico: '🔟',
        title: 'Mindicoat for six and eight',
        text: 'Play three against three or four against four. Your team sits in turn with the other one, and every card lies in front of its player.'
      },
      {
        level: 'major',
        ico: '🌗',
        title: 'Flup with two sides',
        text: 'A new way to play: every card has a day side and a harder night side, and a Turn Over card turns them all. The corner of each card shows what is on the back.'
      },
      {
        level: 'major',
        ico: '🃏',
        title: 'Time to see the trick',
        text: 'In Mystic Tricks, 29 and Mindicoat the finished trick stays on the table longer, also the last one of a round, and no card hides another one.'
      },
      {
        level: 'minor',
        ico: '⏱',
        title: 'More time for longer moves',
        text: 'Trades, building and clues get half as much time again as the turn limit of the table.'
      }
    ]
  },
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
        title: 'Flup Overload',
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
        text: 'In Mystic Tricks and Silent Count your cards no longer cover each other\'s numbers.'
      },
      {
        level: 'minor',
        ico: '✏️',
        title: 'Fairer words in Name Place Animal Thing',
        text: 'A word that is not on the list counts when more than half of the other players approve it. Every country is on the list now.'
      }
    ]
  }
  ];
})();
