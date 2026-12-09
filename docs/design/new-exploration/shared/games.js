/* Generated from the game registry (names, taglines, seat ranges, rules). Prototype content only; not used by the app. */
window.TV_GAMES = [
 {
  "id": "wizard",
  "name": "Mystic Tricks",
  "tagline": "Predict exactly how many tricks you will win. Trump, mystics and fools make it wild.",
  "min": 3,
  "max": 6,
  "defaultSeats": 4,
  "ruleTitles": [
   "The deck",
   "Trump",
   "Predict, then play",
   "Winning a trick",
   "Scoring"
  ],
  "rules": [
   "The deck has 60 cards: four suits (1–13), four Mystics and four Fools. Round 1 deals one card each, round 2 two cards, and so on.",
   "The next card in the deck sets the trump suit. If it is a Mystic the dealer picks the trump suit; if it is a Fool (or no card is left) there is no trump.",
   "Each player predicts how many tricks they will win. Then you play tricks: follow the lead suit if you can. Mystics and Fools can always be played.",
   "A trick is won by the first Mystic, otherwise the highest trump, otherwise the highest card of the lead suit. Fools lose to everything; a Mystic led means there is no suit to follow, and a Jester led lets the next number card set the suit.",
   "Score: predict exactly right and you get 20 points plus 10 per trick. Miss, and you lose 10 points for each trick you are off."
  ],
  "emblem": "<polygon class=\"b\" points=\"50,8 60,38 92,38 66,57 76,88 50,69 24,88 34,57 8,38 40,38\"/>"
 },
 {
  "id": "twentynine",
  "name": "29",
  "tagline": "The classic South Asian trick-taking game for two teams of two. Bid, hide your trump, and take the points.",
  "min": 4,
  "max": 4,
  "defaultSeats": 4,
  "ruleTitles": [
   "Teams and cards",
   "Card points",
   "The deal and the bid",
   "Trump",
   "Playing tricks",
   "Marriage",
   "Scoring"
  ],
  "rules": [
   "Four players, two teams: you and the player sitting opposite are partners. 32 cards (7 to Ace). Card order, high to low: J, 9, A, 10, K, Q, 8, 7.",
   "Card points: Jack 3, Nine 2, Ace 1, Ten 1. That is 28 points, plus 1 for winning the last trick makes 29.",
   "Everyone gets 4 cards. If any player’s first four cards hold no point card (Jack, Nine, Ace or Ten), the round is cancelled and dealt again. Starting left of the dealer, the first two players bid head-to-head, raising from 15 to 28 or passing. If one passes before any bid, the other original bidder speaks next. Once there is a bid, the next player clockwise takes the vacant bidding seat and answers it. Passing is permanent. The auction continues until only one bidder remains; that highest bidder wins. If everyone else passes without a bid, the dealer must open at 15. A bid of 28 ends the auction immediately.",
   "The highest bidder secretly picks the trump suit (one they hold). Four more cards are then dealt to each player, and the bidder leads the first trick.",
   "Play 8 tricks and follow the lead suit if you can. If you cannot follow, you may ask to see the trump: it is then shown to everyone and you must play a trump card if you have one. Until it is shown, trump cards played as discards do not count as trump.",
   "Trump marriage (K–Q): once the game’s bid is 19 or more, and after trump has been revealed and your team has won at least one trick, declare the King and Queen of trump while it is your turn to add 4 points to your team’s hand total (or, with the Marriage changes the bid setting, change the bid by 4). It can be declared once per hand.",
   "The bidding team needs at least as many points as it bid. Make it and the team scores +1 game point, miss it and it scores −1. The first team to reach the target wins (or the other team wins if one team falls to minus the target). Game settings can change these: All 29 doubles the win, Double loss below half, Marriage changes the bid, and Double and redouble, which lets the other team challenge a bid before play by doubling it (×2), and the bidding team re-challenge by redoubling (×4). Either side may also skip the challenge."
  ],
  "emblem": "<rect class=\"a\" x=\"18\" y=\"14\" width=\"40\" height=\"60\" rx=\"4\" transform=\"rotate(-12 38 44)\"/><rect class=\"b\" x=\"40\" y=\"24\" width=\"40\" height=\"60\" rx=\"4\" transform=\"rotate(10 60 54)\"/>"
 },
 {
  "id": "poker",
  "name": "Poker",
  "tagline": "Texas Hold'em with chips and blinds. Read the table, bet, bluff, and take everyone's stack.",
  "min": 2,
  "max": 8,
  "defaultSeats": 5,
  "ruleTitles": [
   "The game",
   "Blinds",
   "Betting rounds",
   "All-in",
   "Showdown",
   "Hand ranking",
   "Winning"
  ],
  "rules": [
   "Texas Hold'em for 2 to 8 players. Everyone starts with the same chips. Each hand you get two private cards and share five community cards that are dealt face up: three (the flop), one (the turn) and one (the river). Your hand is the best five cards out of your two and the five on the table.",
   "Before the cards are dealt the two players left of the dealer button post forced bets: the small blind and the big blind. The button moves one seat each hand. With two players, the button posts the small blind.",
   "There are four betting rounds: before the flop, on the flop, on the turn and on the river. On your turn you can fold (give up the hand), check (bet nothing, if nobody has bet), call (match the bet) or raise (bet more; a raise must be at least as large as the previous bet or raise). You can also go all-in with every chip you have.",
   "If you are all-in for less than the others bet, you can only win the part of the pot you covered: the extra chips go into a side pot that only the other players can win.",
   "If everyone else folds, the last player wins the pot without showing cards. Otherwise the best hand wins at the showdown, and equal hands split the pot.",
   "Hand ranking, best to worst: straight flush, four of a kind, full house, flush, straight, three of a kind, two pair, one pair, high card. The deck is red and black: spades and clubs are black, hearts and diamonds are red.",
   "Players with no chips left are out. The game ends when one player has all the chips, or after the number of hands the host chose, when the biggest stack wins."
  ],
  "emblem": "<circle class=\"a\" cx=\"50\" cy=\"50\" r=\"38\"/><circle class=\"c\" cx=\"50\" cy=\"50\" r=\"26\"/><circle class=\"b\" cx=\"50\" cy=\"50\" r=\"10\"/>"
 },
 {
  "id": "themind",
  "name": "Mind",
  "tagline": "No turns, no talking. Play your numbers in ascending order by feel alone.",
  "min": 2,
  "max": 4,
  "defaultSeats": 3,
  "ruleTitles": [
   "The cards",
   "No talking",
   "Mistakes",
   "Throwing star",
   "Levels and lives",
   "Winning",
   "About Mind"
  ],
  "rules": [
   "Everyone shares one deck of numbers from 1 to 100. In level 1 each player gets 1 card, in level 2 two cards, and so on. Together you must play every card onto one pile in ascending order.",
   "There are no turns and you may not speak or signal about your cards (the table chat is for before and after levels, not for hinting). Each player plays when they feel it is the right moment for their lowest card: wait longer when your number is high, go sooner when it is low. Press “Play lowest card” (or tap your lowest card) to put it down.",
   "If someone plays a card while another player still holds a lower one, the team loses a life. Every lower card still in anybody’s hand is revealed and discarded, and play carries on.",
   "Throwing star: any player can propose one. When everyone who still holds cards agrees (bots agree on their own), every player discards their lowest card face up. No life is lost.",
   "Team size decides the length: 2 players play 12 levels (start with 2 lives), 3 players 10 levels (3 lives), 4 players 8 levels (4 lives). You start with 1 star. Clearing level 2, 5 or 8 earns a star; clearing level 3, 6 or 9 earns a life (at most 5 lives and 3 stars).",
   "Clear the last level to win together. If your lives run out, the team loses.",
   "Mind is Tableverse's own game, made with our own cards, wording and artwork. It is not affiliated with, endorsed by or licensed by the publisher of any similar game."
  ],
  "emblem": "<path class=\"c\" d=\"M8 50Q50 12 92 50Q50 88 8 50Z\"/><circle class=\"b\" cx=\"50\" cy=\"50\" r=\"14\"/><circle class=\"a\" cx=\"50\" cy=\"50\" r=\"5\"/>"
 },
 {
  "id": "ludo",
  "name": "Ludo",
  "tagline": "Race your four tokens home. Roll a six to get out, send opponents back to start, and finish by exact count.",
  "min": 2,
  "max": 6,
  "defaultSeats": 4,
  "ruleTitles": [
   "The board",
   "Getting out",
   "Moving",
   "Capturing",
   "Winning"
  ],
  "rules": [
   "2-6 players, four tokens each. Everyone starts with all tokens in their yard. Two to four players use a cross-shaped board; five or six use a six-arm board, with a colour on each arm.",
   "Roll a six to bring a token out onto your starting square. A six also earns another roll.",
   "Move your tokens clockwise around the board by the number rolled. After a full lap your token turns into its own coloured home column and must reach the centre by exact count.",
   "Land on an opponent's token on a non-safe square and send it back to its yard. Safe squares protect from capture: the starts, plus the marked spots (on the cross, eight steps after each start; on the six-arm board, each start and the star on every arm).",
   "Three sixes in a row end your turn. First player to get all four tokens home wins."
  ],
  "emblem": "<rect class=\"a\" x=\"16\" y=\"16\" width=\"68\" height=\"68\" rx=\"12\"/><circle class=\"b\" cx=\"34\" cy=\"34\" r=\"6\"/><circle class=\"b\" cx=\"66\" cy=\"34\" r=\"6\"/><circle class=\"b\" cx=\"50\" cy=\"50\" r=\"6\"/><circle class=\"b\" cx=\"34\" cy=\"66\" r=\"6\"/><circle class=\"b\" cx=\"66\" cy=\"66\" r=\"6\"/>"
 },
 {
  "id": "gofish",
  "name": "Go Fish",
  "tagline": "Ask for a card, collect four of a kind and make the most books. Simple, quick and friendly.",
  "min": 2,
  "max": 6,
  "defaultSeats": 4,
  "ruleTitles": [
   "The deal",
   "Asking",
   "Go Fish",
   "Books",
   "Sitting out",
   "Winning"
  ],
  "rules": [
   "Two to six players use a standard 52-card deck. With two players each gets 7 cards, otherwise 5. The rest is the stock.",
   "On your turn ask one other player for a rank you already hold (“Do you have any 7s?”). If they have any, they must give you all of them and you ask again.",
   "If they have none, they say “Go Fish”: you draw the top card of the stock. With “Fish your wish” on, drawing the rank you asked for lets you go again. Otherwise your turn ends.",
   "Four cards of one rank make a book, which you lay down at once. If you have no cards on your turn, you draw one from the stock.",
   "If the stock is empty and you have no cards you sit out, and you cannot be asked. If you have cards but nobody else does, or nothing can be asked, your turn is skipped.",
   "The game ends when all 13 books are down, or as soon as nobody can ask anyone any more. The player with the most books wins; equal books share the win."
  ],
  "emblem": "<path class=\"a\" d=\"M10 50Q40 18 70 50Q40 82 10 50Z\"/><polygon class=\"b\" points=\"68,50 90,32 90,68\"/><circle class=\"b\" cx=\"30\" cy=\"46\" r=\"4\"/>"
 },
 {
  "id": "snakesladders",
  "name": "Snakes and Ladders",
  "tagline": "Roll, climb the ladders and dodge the snakes. First to square 100 wins.",
  "min": 2,
  "max": 6,
  "defaultSeats": 4,
  "ruleTitles": [
   "Rolling",
   "Ladders and snakes",
   "Bonus rolls",
   "Finishing",
   "Winning"
  ],
  "rules": [
   "Two to six players start off the board. Take turns to roll one die and move that many squares along the numbered path, which winds up the board from 1 to 100.",
   "If you land on the foot of a ladder, climb to its top. If you land on a snake’s head, slide down to its tail. Ladders and snakes only work when you land exactly on their start.",
   "With “Roll again on a six” on, a six that moves you gives you another roll. With “Exact roll to finish” on, a six that would overshoot 100 ends your turn; with it off, a six that reaches 100 wins. A third six in a row ends your turn without a move.",
   "With “Exact roll to finish” on, you must land on 100 exactly. If your roll is too big you stay where you are.",
   "The first player to reach square 100 wins. The others are placed by how far they got."
  ],
  "emblem": "<path class=\"c\" d=\"M36 10V90M64 10V90\"/><path class=\"a\" d=\"M36 24H64M36 42H64M36 60H64M36 78H64\" stroke-width=\"5\"/>"
 },
 {
  "id": "propertyrivals",
  "name": "Property Rivals",
  "tagline": "Buy cities, collect rent, build and trade your way to the biggest fortune on a world tour.",
  "min": 2,
  "max": 6,
  "defaultSeats": 4,
  "ruleTitles": [
   "The world tour",
   "Buying and rent",
   "Building",
   "Cards and taxes",
   "Mortgages",
   "Going broke"
  ],
  "rules": [
   "Two to six players travel round a 40-square world tour. Everybody starts with the same coins (1,500 by default) and collects 200 every time they pass Start. The last player with money wins. In a shorter game the richest player wins after the chosen number of rounds, and in a net-worth game the richest player wins once someone reaches the goal (2,000 or 3,000 net worth, checked at the end of each turn).",
   "Roll two dice and move. Landing on a free city, port or utility lets you buy it; if you do not, it is auctioned to everyone (when that option is on). Landing on someone else’s property means paying rent. Doubles let you roll again, but three doubles in a row send you to the lockup.",
   "Own every city of a colour and the rent on its bare cities doubles, and you may build: houses cost the amount on the colour (even building, up to four houses and then a hotel). Ports pay more the more ports their owner has. Utilities pay a multiple of your dice.",
   "Surprise and Community Fund squares draw a card. Taxes go to the bank. The lockup holds you until you pay 50, use a get-out card or roll doubles (a third failed try pays the fine).",
   "On your turn you can mortgage properties for half their price (no rent while mortgaged; unmortgaging costs the mortgage plus 10%), sell buildings back for half, and trade properties and coins with another player.",
   "If you owe more than you hold, raise cash by selling buildings and mortgaging. If that is not enough you go bankrupt: your properties go to the player you owe (or back to the bank)."
  ],
  "emblem": "<rect class=\"a\" x=\"12\" y=\"46\" width=\"26\" height=\"42\"/><rect class=\"b\" x=\"40\" y=\"20\" width=\"24\" height=\"68\"/><rect class=\"a\" x=\"66\" y=\"58\" width=\"22\" height=\"30\"/>"
 },
 {
  "id": "penaltyrows",
  "name": "Penalty Rows",
  "tagline": "Everyone plays a card at once. Squeeze it into a row, and avoid being the one who has to take it.",
  "min": 2,
  "max": 8,
  "defaultSeats": 4,
  "ruleTitles": [
   "Goal",
   "Setup",
   "Placing a card",
   "Below every row",
   "Scoring a round",
   "Winning",
   "Table options",
   "About Penalty Rows"
  ],
  "rules": [
   "Goal: finish with the fewest penalty points. Every card has penalty points: 1, plus 1 for a multiple of 5, plus 1 more for a multiple of 10, and 4 more for a multiple of 11 (so 55 is worth 6 and 11 is worth 5). Penalty points are paid out when you take a row.",
   "Setup: four cards are turned face up to start four rows. Each player is dealt a hand (10 cards by default). Every turn, all players secretly pick one card from their hand. When everyone has picked, the cards are shown and played one at a time from the lowest number to the highest.",
   "Placing a card: a card goes onto the row whose last card is the highest number still lower than it. A row is full at five cards by default (four or six under Cards per row). If a full row is the one your card would go onto, you take that whole row as penalty points, and your card starts a new row.",
   "Below every row: if your card is lower than the last card of every row, it fits nowhere. You then take one row of your choice (with the Cheapest row option the game chooses the row with the fewest penalty points for you). Your card starts that row.",
   "Scoring a round: when everyone has played their hand, the penalty points each player took are added to their total. A new round is dealt until someone reaches the game-length target: 66 by default, or as set under Game length.",
   "Winning: the lowest total wins, and equal totals share the win. With Starting score 66 everyone starts with 66 points instead, and penalty points are taken away. When someone reaches 0 the round is played out, then the game ends: every player who reached 0 loses, and the player with the most points left wins. If two or more reach 0 together, they all lose; if everyone reaches 0, nobody wins.",
   "The table options change these numbers: cards in hand, cards per row, scoring (simple scoring gives every card 1 point), game length, what happens to a card below every row, and pace (how long each card stays on the table).",
   "Penalty Rows is Tableverse's own game, made with our own cards, wording and artwork. It is not affiliated with, endorsed by or licensed by the publisher of any similar game."
  ],
  "emblem": "<rect class=\"a\" x=\"8\" y=\"70\" width=\"84\" height=\"10\"/><rect class=\"b\" x=\"8\" y=\"50\" width=\"58\" height=\"10\"/><rect class=\"e\" x=\"36\" y=\"14\" width=\"30\" height=\"42\" rx=\"3\"/>"
 },
 {
  "id": "stagerummy",
  "name": "Stage 10",
  "tagline": "Lay down the goal of your stage, stage by stage. First to finish the last stage wins.",
  "min": 2,
  "max": 6,
  "defaultSeats": 4,
  "ruleTitles": [
   "Goal",
   "Sets and runs",
   "Your turn",
   "Skip cards",
   "Going out",
   "The stages",
   "Winning",
   "About Stage 10"
  ],
  "rules": [
   "Goal: be the first to finish the last stage. Each round you try to lay down the goal of your current stage, a set of groups on the table in front of you. Players who lay down move up to the next stage.",
   "Groups: a set is cards with the same number, in any colours (three 7s). A run is consecutive numbers, in any colours (4, 5, 6). A colour group is any cards of one colour. A wild card can stand in for any number or colour, but every group needs at least one real number card.",
   "Your turn has three steps: draw one card from the stock or take the top of the discard pile (a skip card cannot be taken). Lay down your stage if your cards allow it. End the turn by discarding one card. Once you have laid down, you can add cards to any group on the table, including on the turn you lay down.",
   "Skip cards: when a skip card is discarded, the next player loses their turn.",
   "Going out: a round ends when a player has no cards left. Everyone else counts the cards still in their hand: 1 to 9 are 5 points, 10 to 12 are 10, skip cards are 15 and wild cards are 25.",
   "The stages: 1 Trio and run: set of 3 and run of 3. 2 Twin trios: set of 3 and set of 3. 3 Long run: run of 5. 4 Quad and run: set of 4 and run of 3. 5 Colour rush: 6 cards of one colour. 6 Trio and long run: set of 3 and run of 5. 7 Run of seven: run of 7. 8 Twin quads: set of 4 and set of 4. 9 Colour storm: 8 cards of one colour. 10 Grand finale: set of 5 and run of 4.",
   "Winning: the game ends when a round finishes and someone has completed the last stage. The player who completed the most stages wins; if players completed the same number, the one with the fewest points wins.",
   "Stage 10 is Tableverse's own game, made with our own cards, wording and artwork. It is not affiliated with, endorsed by or licensed by the publisher of any similar game."
  ],
  "emblem": "<path class=\"a\" d=\"M8 90H28V72H48V54H68V36H92V90Z\"/><circle class=\"b\" cx=\"78\" cy=\"22\" r=\"8\"/>"
 },
 {
  "id": "hiddenminers",
  "name": "Hidden Miners",
  "tagline": "Dig toward the gold together, but someone at the table is secretly working against you.",
  "min": 3,
  "max": 8,
  "defaultSeats": 5,
  "ruleTitles": [
   "Secret roles",
   "The tunnel",
   "Your turn",
   "Breaking tools",
   "Rounds",
   "The move log",
   "Winning",
   "About Hidden Miners"
  ],
  "rules": [
   "Everyone is secretly a Digger or a Saboteur (with 3 or 4 players one Saboteur, 5 or 6 two, 7 or 8 three). You only ever learn your own role. Diggers want to reach the gold; Saboteurs want the tunnel to fail.",
   "The tunnel starts on the left of a 9 by 5 grid. Three chambers wait on the right, and only one holds gold. A chamber opens when a tunnel from the start reaches it.",
   "On your turn play one card, or throw one away, then draw a card if the deck has any. Tunnel pieces must join a tunnel that runs from the start, and every side must match its neighbours (open to open, closed to closed). You may turn a piece upside down. Dead-end pieces connect but do not carry the tunnel on.",
   "Break a Lamp, Pick or Cart on another miner: they cannot add tunnel pieces until a matching Repair card mends it. Repair cards can help anyone, yourself included. Scout lets you secretly look at one chamber. Collapse removes one tunnel piece (never the start).",
   "If the gold chamber is reached the Diggers win the round: each Digger scores 3 and the miner who opened the gold scores 1 more. If the deck and every hand run out first, the Saboteurs win: each scores 3 (a lone Saboteur scores 4). All roles are shown when a round ends.",
   "Every move is shown to the whole table in the move log, with its card. Under each miner's name are that round's counts: ⛏️ tunnels dug, 🕳️ dead ends dug, ✖ tools broken and 🔧 tools repaired. Watch who breaks tools and who digs dead ends.",
   "After the chosen number of rounds the highest score wins; equal scores share the win.",
   "Hidden Miners is Tableverse's own game, made with our own cards, wording and artwork. It is not affiliated with, endorsed by or licensed by the publisher of any similar game."
  ],
  "emblem": "<polygon class=\"a\" points=\"6,90 40,28 58,60 70,42 94,90\"/><polygon class=\"b\" points=\"48,72 56,84 40,84\"/>"
 },
 {
  "id": "chess",
  "name": "Chess",
  "tagline": "The classic game of two armies. Checkmate the king to win.",
  "min": 2,
  "max": 2,
  "defaultSeats": 2,
  "ruleTitles": [
   "Moving",
   "The pieces",
   "Check and the result",
   "Resigning"
  ],
  "rules": [
   "Two players, White and Black. White moves first. Tap one of your pieces to see where it can go, then tap the square to move it.",
   "Every piece moves as in standard chess. You may castle, take en passant, and promote a pawn that reaches the last rank (you choose the piece).",
   "You may never leave your own king in check. Checkmate wins the game. Stalemate, insufficient material, 50 moves without a capture or pawn move, and threefold repetition are draws.",
   "You can resign at any time."
  ],
  "emblem": "<path class=\"a\" d=\"M32 86H68V74H60L58 54H42L40 74H32Z\"/><rect class=\"b\" x=\"26\" y=\"18\" width=\"48\" height=\"16\" rx=\"2\"/><rect class=\"a\" x=\"36\" y=\"34\" width=\"28\" height=\"18\"/>"
 },
 {
  "id": "carrom",
  "name": "Carrom",
  "tagline": "Flick the striker, pocket your coins and the queen. Play alone or in teams of two.",
  "min": 2,
  "max": 4,
  "defaultSeats": 2,
  "ruleTitles": [
   "The board",
   "Take the shot",
   "Pocketing",
   "The queen",
   "The striker",
   "Winning"
  ],
  "rules": [
   "Two to four players. With four, partners sit opposite each other and play the same colour: White for the first and third seats, Black for the second and fourth.",
   "On your turn, set the striker along your baseline with the Striker slider. Then drag on the board: drag back from the striker and let go to flick. The further you drag, the harder the flick. The arrow shows where it will go.",
   "Pocket your team’s coins in the corners. Pocketing one of your own coins gives you another shot. Coins of the other colour go back to the centre.",
   "The queen is covered when your team pockets it in the same shot as one of its coins, or once it has all nine. A covered queen is held by the team. An uncovered queen goes back to the centre.",
   "Pocketing the striker is a foul: the coins of that shot go back, and one coin your team holds goes back too.",
   "The first team to pocket all nine of its coins, with the queen held, wins. You can resign at any time."
  ],
  "emblem": "<rect class=\"a\" x=\"8\" y=\"8\" width=\"84\" height=\"84\" rx=\"4\"/><circle class=\"c\" cx=\"50\" cy=\"50\" r=\"24\"/><circle class=\"b\" cx=\"50\" cy=\"50\" r=\"9\"/><circle class=\"e\" cx=\"20\" cy=\"20\" r=\"5\"/>"
 },
 {
  "id": "colorclash",
  "name": "Color Clash",
  "tagline": "Match colours and numbers, play action cards wisely and be first to empty your hand.",
  "min": 2,
  "max": 8,
  "defaultSeats": 4,
  "ruleTitles": [
   "The deck",
   "Your turn",
   "Action cards",
   "One card left",
   "Scoring a round",
   "Winning",
   "About Color Clash"
  ],
  "rules": [
   "The deck has four colours (Ruby, Sun, Leaf and Sea) with the numbers 1 to 9, plus action cards and Wilds. Everyone starts with 7 cards. The top card of the discard pile starts the round.",
   "On your turn play one card that matches the top card by colour, by number or by action. Wild cards can always be played. If you cannot or do not want to play, draw one card: if it fits you may play it straight away, otherwise you keep it and the turn passes.",
   "Stop skips the next player. Flip turns the direction of play round (with two players it works like Stop). Take 2 makes the next player draw two cards and miss their turn. A Wild lets you choose the colour, and Wild Take 4 also makes the next player draw four and miss their turn.",
   "When you are down to one card, everyone at the table sees it.",
   "The first player to play their last card ends the round and scores the points left in the other hands: a number counts its value, Stop, Flip and Take 2 count 20, and Wilds count 50. A new round starts with a new deal.",
   "The match ends when a player reaches the target score you chose (or after one round). The highest score wins; equal scores share the win.",
   "Color Clash is Tableverse's own game, made with our own cards, wording and artwork. It is not affiliated with, endorsed by or licensed by the publisher of any similar game."
  ],
  "emblem": "<circle class=\"a\" cx=\"38\" cy=\"40\" r=\"26\"/><circle class=\"b\" cx=\"62\" cy=\"40\" r=\"26\"/><circle class=\"e\" cx=\"50\" cy=\"66\" r=\"26\"/>"
 },
 {
  "id": "bingo",
  "name": "Bingo",
  "tagline": "Numbers are called one at a time. Mark your card and shout Bingo first.",
  "min": 2,
  "max": 8,
  "defaultSeats": 4,
  "ruleTitles": [
   "The card",
   "Calling",
   "Marking",
   "Bingo",
   "Bots"
  ],
  "rules": [
   "Two to eight players. Each card has 25 squares in five columns: B 1–15, I 16–30, N 31–45, G 46–60 and O 61–75. The middle square is free.",
   "Numbers are called one at a time in a random order: a ball rolls across the table for each one. Keep track yourself and tap a number on your card to mark it once it has been called. Neither your card nor the table lists the numbers called so far, and a number that has not been called is refused.",
   "Shout Bingo with the button as soon as your card has a full line across, down or diagonally. With the Full card pattern you need every square.",
   "The first valid Bingo wins and ends the game. A Bingo that is not complete is refused, so check your card first.",
   "Bots mark their cards and call Bingo as soon as they can. With Mark for me on, your called numbers are marked for you, but you still have to call Bingo yourself."
  ],
  "emblem": "<rect class=\"c\" x=\"14\" y=\"14\" width=\"72\" height=\"72\" rx=\"4\"/><path class=\"c\" d=\"M14 38H86M14 62H86M38 14V86M62 14V86\"/><circle class=\"b\" cx=\"74\" cy=\"26\" r=\"11\"/>"
 },
 {
  "id": "sudoku",
  "name": "Sudoku",
  "tagline": "Fill your grid so every row, column and box holds 1 to 9. Alone against the clock, or race friends on the same puzzle.",
  "min": 1,
  "max": 8,
  "defaultSeats": 1,
  "ruleTitles": [
   "The grid",
   "Filling in",
   "Mistakes",
   "Undo",
   "Winning",
   "Bots"
  ],
  "rules": [
   "One to eight players, each with a 9×9 grid. Everybody starts with the same puzzle. Some squares are given; tap an empty square and choose a number from 1 to 9.",
   "Every row, every column and every 3×3 box must hold each number from 1 to 9 once. Numbers that are given cannot be changed.",
   "A wrong number shows red at once and costs one of your three lives. The third mistake takes you out: in a race you watch the others finish, and playing alone it is game over.",
   "Undo takes back your last move only, and you have three undos in a game. Undo does not give a life back.",
   "The first grid completed with every number right wins and ends the game. Playing alone, your time is your score. Nobody has to take turns, so there is no time limit.",
   "Bots fill their grids one square at a time. Bot speed sets how quick they are. Their grids are not shown; only how many squares each has right."
  ],
  "emblem": "<rect class=\"a\" x=\"14\" y=\"14\" width=\"26\" height=\"26\"/><rect class=\"b\" x=\"60\" y=\"60\" width=\"26\" height=\"26\"/><path class=\"c\" d=\"M14 40H86M14 60H86M40 14V86M60 14V86\"/>"
 },
 {
  "id": "dotsboxes",
  "name": "Dots and Boxes",
  "tagline": "Draw lines between the dots and close boxes to claim them. Close a box and you move again.",
  "min": 2,
  "max": 4,
  "defaultSeats": 2,
  "ruleTitles": [
   "Turns",
   "Closing a box",
   "Passing the turn",
   "Winning"
  ],
  "rules": [
   "Players take turns drawing one line between two neighbouring dots.",
   "When your line closes a box (its fourth side), write your mark in it and take another turn.",
   "Otherwise the turn passes to the next player. Every box you claim counts for you.",
   "When every line is drawn, the player with the most boxes wins. A tie for the most is a draw."
  ],
  "emblem": "<rect class=\"b\" x=\"20\" y=\"20\" width=\"30\" height=\"30\"/><circle class=\"a\" cx=\"20\" cy=\"20\" r=\"4\"/><circle class=\"a\" cx=\"50\" cy=\"20\" r=\"4\"/><circle class=\"a\" cx=\"80\" cy=\"20\" r=\"4\"/><circle class=\"a\" cx=\"20\" cy=\"50\" r=\"4\"/><circle class=\"a\" cx=\"50\" cy=\"50\" r=\"4\"/><circle class=\"a\" cx=\"80\" cy=\"50\" r=\"4\"/><circle class=\"a\" cx=\"20\" cy=\"80\" r=\"4\"/><circle class=\"a\" cx=\"50\" cy=\"80\" r=\"4\"/><circle class=\"a\" cx=\"80\" cy=\"80\" r=\"4\"/>"
 },
 {
  "id": "seabattle",
  "name": "Sea Battle",
  "tagline": "Hide five ships in your sea and fire at the other player’s. The first to sink the whole fleet wins.",
  "min": 2,
  "max": 2,
  "defaultSeats": 2,
  "ruleTitles": [
   "The seas",
   "Firing",
   "Hits and sinking",
   "Turns",
   "Winning"
  ],
  "rules": [
   "Two players. Each has a 10 × 10 sea with five ships: a carrier 6 long and 2 deep (a 2 × 6 block), and a battleship 4, a cruiser 3, a submarine 3 and a destroyer 2, each one row deep. The fleet starts placed at random: tap a ship to select it, then tap a square or drag it to move it. Rotate turns the selected ship, Random places them again. Ships never touch. Press Ready when you are set.",
   "Take turns firing at one square of the other sea. A hit or a miss is shown to both players.",
   "A ship is sunk when every one of its squares is hit. It is then shown whole but wrecked, broken in two and burning, on the other sea. Your own fleet stays in view beside or under the attack sea, so there is nothing to switch.",
   "A hit keeps your turn: fire again until a shot misses. A miss passes the turn.",
   "The first player to sink the whole enemy fleet wins. Nobody sees the other fleet."
  ],
  "emblem": "<path class=\"c\" d=\"M6 70Q18 62 30 70T54 70T78 70T94 70\"/><path class=\"a\" d=\"M22 44H78L68 60H32Z\"/><rect class=\"b\" x=\"44\" y=\"28\" width=\"12\" height=\"16\"/>"
 },
 {
  "id": "fallingblocks",
  "name": "Falling Blocks",
  "tagline": "Drop the same blocks into your own well. Clear rows, send garbage to rivals, and be the last one still building.",
  "min": 1,
  "max": 4,
  "defaultSeats": 1,
  "ruleTitles": [
   "The well",
   "Playing alone",
   "Dropping a block",
   "Locking in place",
   "Clearing rows and garbage",
   "Topping out and winning",
   "Bot speed"
  ],
  "rules": [
   "Two to four players, each with a 10 × 20 well. Everybody gets the same sequence of blocks, so it is down to play.",
   "Playing alone, there is no one to send garbage to. Your well is the whole game: it ends when a block cannot appear at the top, and your score is the rows you cleared.",
   "The block in your hand falls one row each second to start with, and faster as you clear rows: every 0.75 seconds from 30 rows cleared, 0.55 from 60, 0.4 from 100 and 0.25 from 150. Each player's speed depends on their own rows. Move a block left or right, turn it, and Drop it whenever you like. Nobody waits for a turn, and everybody sees the other wells fall too.",
   "Dropping lands the block at once, and then it has 1.5 seconds to be moved or turned before it locks in place. Moving it off a ledge starts a fresh 1.5 seconds when it lands again. Press Drop again on a landed block to lock it straight away. When it locks, the next block starts falling.",
   "A full row clears. Clearing two, three or four rows at once sends one, two or four garbage rows to each of the others.",
   "A block that cannot appear at the top of your well tops you out, and you are out. The last player still building wins.",
   "Bots play by the same rules: their blocks fall at the same speeds as everybody's, and lock the same way. Bot speed sets how quickly they move a block across."
  ],
  "emblem": "<rect class=\"a\" x=\"14\" y=\"62\" width=\"22\" height=\"22\"/><rect class=\"b\" x=\"38\" y=\"62\" width=\"22\" height=\"22\"/><rect class=\"a\" x=\"62\" y=\"62\" width=\"22\" height=\"22\"/><rect class=\"e\" x=\"38\" y=\"38\" width=\"22\" height=\"22\"/>"
 },
 {
  "id": "memorymatch",
  "name": "Memory Match",
  "tagline": "Turn two cards over and find the pairs. Remember where they are, and keep going while you match.",
  "min": 1,
  "max": 4,
  "defaultSeats": 1,
  "ruleTitles": [
   "Turns",
   "Playing alone",
   "A pair",
   "A miss",
   "Winning"
  ],
  "rules": [
   "Every card is face down. On your turn, turn over two cards.",
   "Playing alone, there is nobody to beat: find every pair, and your score is the number of turns it took. Fewer turns is better, and there is no clock.",
   "If they match, you keep the pair and play again. If not, they turn back over and the turn passes.",
   "Every card turned over stays known to the table, so remember where the pairs are.",
   "When all pairs are found, the player with the most pairs wins. A tie for the most is a draw."
  ],
  "emblem": "<rect class=\"a\" x=\"10\" y=\"22\" width=\"34\" height=\"50\" rx=\"4\" transform=\"rotate(-8 27 47)\"/><rect class=\"b\" x=\"56\" y=\"30\" width=\"34\" height=\"50\" rx=\"4\" transform=\"rotate(8 73 55)\"/><circle class=\"e\" cx=\"73\" cy=\"55\" r=\"7\"/>"
 },
 {
  "id": "resourceisles",
  "name": "Resource Isles",
  "tagline": "Settle an archipelago, gather what the dice bring, build roads and cities, and be first to the points.",
  "min": 4,
  "max": 4,
  "defaultSeats": 4,
  "ruleTitles": [
   "Setting up",
   "Rolling",
   "A seven",
   "Building",
   "Development cards",
   "Largest army",
   "Trading",
   "The bank",
   "Points"
  ],
  "rules": [
   "Four players, each with a colour. Settle the island in turn: two settlements and two roads each. The second settlement brings a card from each land it touches.",
   "On your turn roll two dice. Every land showing the number gives a card to each settlement and city on it (a city gives two), except a land the robber sits on. A roll of 7 moves the robber.",
   "A 7: anyone holding more than the card limit (seven by default) discards half. Then move the robber to another land and take a card from a player with a building there.",
   "Build with cards: a road costs wood and brick, a settlement wood, brick, sheep and wheat, a city two wheat and three stone. A road must join your own roads or settlements, and settlements must be two corners apart.",
   "Development cards cost sheep, wheat and stone. The 25 cards: 14 knights (move the robber and take a card), 2 road building (place two roads free), 2 year of plenty (take any two cards from the bank), 2 monopoly (take every card of one kind from the others), and 5 victory points (hidden until the game ends). Play one per turn, and not a card bought that turn. A knight can be played before you roll; the other cards are played after it.",
   "Three knights played give the largest army: two points, held until someone else plays more.",
   "Trade with the bank: four cards for one, or three for one (or two for one of a kind) with a harbour your settlement touches. On your turn you can offer cards to all the players or to one player. That player can accept, decline, or counter with their own terms, and the proposer then accepts or cancels.",
   "The bank holds 19 cards of each kind. When it cannot cover everyone owed a kind on a roll, nobody gets that kind, unless only one player is owed it: then they get what is left.",
   "Points: each settlement is one, each city two, the longest road of five or more is two, the largest army is two, and each victory card is one. Be first to the points target on your turn. If nobody can place another piece or buy a card, the most points wins."
  ],
  "emblem": "<polygon class=\"a\" points=\"36,18 55,29 55,51 36,62 17,51 17,29\"/><polygon class=\"b\" points=\"64,38 83,49 83,71 64,82 45,71 45,49\"/>"
 },
 {
  "id": "bowling",
  "name": "Bowling",
  "tagline": "Swipe to roll, curve the ball into the pocket and chase the strikes.",
  "min": 2,
  "max": 6,
  "defaultSeats": 2,
  "ruleTitles": [
   "The game",
   "Rolling",
   "Scoring",
   "Control",
   "Winning"
  ],
  "rules": [
   "Two to six players. A game is ten frames. In each frame you get two balls to knock down all ten pins; in the tenth frame a strike or a spare earns extra balls.",
   "Set your position on the lane, then swipe forward to roll. The direction of the swipe is the angle, its length is the power, and a curve in the swipe adds hook. Drag back to cancel. You can also use the sliders and the Roll button.",
   "A strike (all ten pins with the first ball) scores 10 plus your next two balls. A spare (all ten with two balls) scores 10 plus your next ball. Otherwise you score the pins you knock down.",
   "A gutter ball knocks nothing down. A very soft or very hard ball is harder to control, and a curve into the pocket between the head pin and the pin beside it carries best.",
   "The highest total after ten frames wins. If players tie for the top score they share the win; a tie between everyone is a draw."
  ],
  "emblem": "<circle class=\"a\" cx=\"50\" cy=\"18\" r=\"6\"/><circle class=\"a\" cx=\"40\" cy=\"34\" r=\"6\"/><circle class=\"a\" cx=\"60\" cy=\"34\" r=\"6\"/><circle class=\"a\" cx=\"30\" cy=\"50\" r=\"6\"/><circle class=\"a\" cx=\"50\" cy=\"50\" r=\"6\"/><circle class=\"a\" cx=\"70\" cy=\"50\" r=\"6\"/><circle class=\"b\" cx=\"50\" cy=\"78\" r=\"14\"/>"
 },
 {
  "id": "tictactoe",
  "name": "Tic-Tac-Toe",
  "tagline": "Three in a row on a 3×3 grid. Quick, classic, and hard to win against a careful player.",
  "min": 2,
  "max": 2,
  "defaultSeats": 2,
  "ruleTitles": [
   "Taking turns",
   "Winning",
   "A draw"
  ],
  "rules": [
   "Two players take turns placing their mark on a 3×3 grid.",
   "The first player to get three of their marks in a line, across, down or diagonally, wins.",
   "If the grid fills up with no line, the game is a draw."
  ],
  "emblem": "<path class=\"c\" d=\"M36 10V90M64 10V90M10 36H90M10 64H90\" stroke-width=\"4\"/><path class=\"a\" d=\"M14 14L30 30M30 14L14 30\" stroke-width=\"5\"/><circle class=\"b\" cx=\"78\" cy=\"22\" r=\"8\"/>"
 },
 {
  "id": "fourinarow",
  "name": "Four in a Row",
  "tagline": "Drop discs into the grid and connect four before your opponent does. Or go bigger and connect five.",
  "min": 2,
  "max": 2,
  "defaultSeats": 2,
  "ruleTitles": [
   "Dropping discs",
   "Winning",
   "A draw"
  ],
  "rules": [
   "Two players take turns dropping a disc into one of the columns. The disc falls to the lowest free space.",
   "The first player to connect four of their discs in a line, across, down or diagonally, wins. With “Line length” set to five you play on a bigger 9×8 grid and need five in a row.",
   "If the grid fills up with no line, the game is a draw."
  ],
  "emblem": "<rect class=\"a\" x=\"8\" y=\"18\" width=\"84\" height=\"64\" rx=\"6\"/><circle class=\"b\" cx=\"24\" cy=\"34\" r=\"6\"/><circle class=\"e\" cx=\"40\" cy=\"34\" r=\"6\"/><circle class=\"b\" cx=\"56\" cy=\"34\" r=\"6\"/><circle class=\"e\" cx=\"72\" cy=\"34\" r=\"6\"/><circle class=\"e\" cx=\"24\" cy=\"54\" r=\"6\"/><circle class=\"b\" cx=\"40\" cy=\"54\" r=\"6\"/><circle class=\"b\" cx=\"56\" cy=\"54\" r=\"6\"/><circle class=\"e\" cx=\"72\" cy=\"54\" r=\"6\"/>"
 }
];
window.TV_SAMPLE = {
 "tableCode": "KQ7M2X",
 "host": "Priya",
 "game": "Go Fish",
 "seatsTaken": 3,
 "seatsTotal": 5,
 "guestHours": 2
};
