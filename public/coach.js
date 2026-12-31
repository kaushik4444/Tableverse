/* The guided first game: short tips that point at the thing to press, on your own turns, the first time you play a game on this device.
 * A tip shows when its moment comes (`when` reads the view this player was sent), goes when the moment has passed or the player closes it,
 * and is never shown again. It never blocks the table: only its own card takes taps. app.js starts it and calls sync() after each redraw. */
'use strict';
(() => {
  const mine = (v) => v.myTurn;
  const phase = (...names) => (v) => v.myTurn && names.includes(v.phase);
  // game id -> tips in the order they are likely to come: [moment, what to point at, what to say]
  const TIPS = {
    wizard: [
      [phase('bidding'), '.bidbox', 'Say how many tricks you think you will win. High cards and trumps win tricks.'],
      [phase('playing'), '.hand', 'Tap a card to play it. If you hold the suit that was led, you must follow it.'],
      [(v) => v.myTurn && v.phase === 'playing' && v.trickNo > 0, '.pt', 'Win exactly as many tricks as you said. One more or one fewer costs points.'],
    ],
    twentynine: [
      [phase('bidding'), '.bidbox', 'Bid how many of the 29 points your team can win, or pass. Jacks and nines are worth the most.'],
      [phase('chooseTrump'), '.bidbox', 'You won the bid, so you choose the trump suit. Pick the suit you hold most of.'],
      [phase('playing'), '.hand', 'Tap a card. Follow the suit that was led if you can. The jack beats the nine, then ace, ten, king.'],
    ],
    poker: [
      [(v) => v.myTurn && v.toCall > 0, '.pk-btns', 'Call to stay in, raise to ask for more, or fold and lose only what you have put in.'],
      [(v) => v.myTurn && v.canCheck, '.pk-btns', 'Nobody has bet, so you can check: stay in for free.'],
      [(v) => v.myTurn && v.board && v.board.length > 0, '.pk-center', 'These cards belong to everybody. Your best five from them and your own two make your hand.'],
    ],
    themind: [
      [phase('ready'), '.tm-actions, .tm-ready, .ready-slot, .tm-status-guidance', 'Nobody may talk about their numbers. Press Ready when everybody is set.'],
      [phase('playing'), '.tm-hand', 'All cards go down from low to high. Wait if your number is high; play it when it feels right.'],
    ],
    ludo: [
      [(v) => v.myTurn && v.canRoll, '.ludo-dice-panel', 'Tap the die to roll. You need a six to bring a pawn out.'],
      [(v) => v.myTurn && v.canMove && !v.autoPlay, '.ludo-board', 'Tap the pawn you want to move. Land on another colour to send it home.'],
    ],
    gofish: [
      [mine, '.gf-ask', 'Pick a rank you hold, then a player to ask. If they have it, you get all of them and go again.'],
      [(v) => v.myTurn && v.hand && v.hand.length > 7, '.gf-books, .hand', 'Collect all four of a rank to lay down a book. The most books win.'],
    ],
    snakesladders: [[(v) => v.myTurn && v.canRoll, '.sl-panel', 'Tap to roll. Ladders carry you up, snakes take you down, and square 100 wins.']],
    propertyrivals: [
      [phase('roll'), '.pr-actions', 'Roll the dice to move around the board.'],
      [phase('buy'), '.pr-actions', 'Nobody owns this yet. Buy it, and everyone who lands here pays you rent.'],
      [phase('manage'), '.pr-actions', 'Own a whole colour group to build houses on it. End your turn when you are done.'],
    ],
    penaltyrows: [
      [phase('choose'), '.pr-hand', 'Pick a card. Everybody shows theirs at once, and the cards join the rows from low to high.'],
      [phase('takeRow'), '.pr-rows', 'Your card is lower than every row, so you must take one. Take the row with the fewest points.'],
    ],
    stagerummy: [
      [phase('draw'), '.sr-piles', 'Start your turn by drawing: from the stock, or the card on top of the discards.'],
      [phase('play'), '.sr-goal', 'This is your goal for the round. Lay it down when you hold it, then get rid of the rest.'],
      [phase('play'), '.sr-hand', 'Tap the card you need least and discard it to end your turn.'],
    ],
    hiddenminers: [
      [phase('playing'), '.hm-youare, .hm-role', 'Only you know your role. Diggers tunnel to the gold. Saboteurs try to stop them without being noticed.'],
      [phase('playing'), '.hm-hand', 'Tap a card, then a lit square. A tunnel has to connect to the start.'],
    ],
    secretclues: [
      [phase('clue'), '.sc-form', 'You see the key. Type one word that fits several of your team\'s words, and pick how many.'],
      [phase('guess'), '.sc-board', 'Your team has a clue. Tap a word that fits it: your team sees your mark. Then turn it over.'],
      [(v) => v.myTurn && v.phase === 'guess' && v.clue && v.clue.guesses > 0, '.sc-choose', 'You may stop whenever you like. A wrong word ends your turn, and the trap loses the round.'],
    ],
    placeanimal: [
      [phase('write'), '.pa-paper', 'Fill the four lines with words that begin with the letter on the wooden block.'],
      [(v) => v.myTurn && v.phase === 'write' && v.players[v.me].filled === v.boxes.length, '.pa-stop', 'All full? Call stop, and the others have 8 seconds left.'],
      [phase('check'), '.pa-answers', 'Is a word not on the list, but right? Tap it to approve it. It counts when more than half of the other players do.'],
    ],
    chess: [[mine, '.ch-board', 'Tap a piece to see where it can go, then tap the square. Trap the king to win.']],
    pool: [[mine, '.pl-pull', 'Tap the table to aim, slide to turn the line. Then pull the cue down and let go.'], [mine, '.pl-spin', 'Touch the ball here to give the white some spin.']],
    cuppong: [[mine, '.cu-stage', 'Pull back on the table and let go. The further back, the further it flies.']],
    darts: [[mine, '.sa-stage', 'Hold the dart and slide to move the ring. When it is steady, flick up to throw.']],
    archery: [[mine, '.sa-stage', 'Pull back to draw the bow. Then slide to aim, and let go.'], [(v) => v.myTurn && v.windy, '.ar-wind', 'The wind pushes your arrow this way. Aim a little against it.']],
    smashbricks: [[(v) => v.myTurn && v.running, '.sb-stage', 'Slide anywhere here and the bar follows. Tap to let the ball go.']],
    carrom: [[mine, '.cb-slider', 'Slide the striker along the line, then pull back and let go. Pocket the coins of your own colour.'],
      [(v) => v.myTurn && v.queenDue, '.cb-score', 'The queen is in. Pocket a coin with this shot to cover it, or it goes back to the centre.']],
    colorclash: [
      [mine, '.hand', 'Play a card that matches the colour or the number on the pile. First to empty their hand wins.'],
      [(v) => v.myTurn && v.pile, '.hand, .cc-stock', 'Take cards are piling up. Answer with one as big or bigger, or draw them all.'],
      [(v) => v.mustCall || (v.options && v.options.strict && v.myTurn && v.hand.length === 2), '.wz-status', 'Nearly out! Press One card before the next move, or you draw two.'],
      [(v) => v.myTurn && v.hand.some((c) => c.k === 'swap'), '.hand', 'Swap changes your whole hand for another player\'s. Best when they hold fewer cards.'],
      [(v) => v.myTurn && v.canDraw && v.discards > 3, '.cc-stock', 'Nothing fits? Draw a card.'],
    ],
    mindicoat: [
      [phase('hideTrump'), '.hand', 'Tap a card of the suit you hold most of and lay it aside. That suit is the hidden trump.'],
      [phase('playing'), '.hand', 'Tap a card to play it. Follow the suit that was led if you can. The highest card wins the trick.'],
      [(v) => v.myTurn && v.phase === 'playing' && v.trickNo > 0, '.mc-strip', 'Only the four tens count. Win the tricks they are played in, and keep your own ten for a trick your team wins.'],
      [(v) => v.myTurn && v.makesTrump, '.hand', 'You cannot follow suit, so the card you play now decides the trump. Pick a suit you hold plenty of.'],
    ],
    wildweather: [
      [phase('playing'), '.hand', 'Play a card with the same colour or number. Black cards fit on anything. Get rid of them all.'],
      [(v) => v.myTurn && v.phase === 'playing' && v.canDraw && !v.hand.some((c) => c.ok), '.ww-stock', 'Nothing fits? Draw a card.'],
      [(v) => v.myTurn && v.phase === 'playing' && v.hand.some((c) => c.k === 'storm' && c.ok), '.hand', 'A Storm turns over the weather, and that hits everybody at the table. You too.'],
    ],
    bingo: [
      [(v) => v.phase === 'playing' && !v.options.autoMark, '.bg-card', 'When your number is called, tap it on your card. Shout Bingo as soon as your pattern is full.'],
      [(v) => v.phase === 'playing' && v.options.autoMark, '.bg-card', 'Your numbers are marked for you. Shout Bingo as soon as your pattern is full.'],
    ],
    sudoku: [[(v) => v.phase === 'playing', '.su-board', 'Tap an empty square, then a number. Every row, column and box needs 1 to 9 once.']],
    dotsboxes: [
      [mine, '.db-board', 'Tap between two dots to draw a line. Draw the fourth side of a box and it is yours.'],
      [(v) => v.myTurn && v.drawn && v.drawn.filter(Boolean).length > 9, '.db-board', 'Careful: the third side of a box hands it to the next player.'],
    ],
    seabattle: [
      [(v) => v.phase === 'placing', '.sb-controls', 'Drag your ships where you want them, or let us place them. Then press Ready.'],
      [(v) => v.myTurn && v.phase === 'playing' && v.options.fire !== 'salvo', '.sb-boards', 'Tap a square of the enemy sea to fire. A hit gives you another shot.'],
      [(v) => v.myTurn && v.phase === 'playing' && v.options.fire === 'salvo', '.sb-boards', 'Tap a square for each shot you have, then press Fire. You have one shot for every ship still afloat.'],
    ],
    fallingblocks: [[(v) => v.phase === 'playing', '.fb-controls', 'Move, turn and drop the pieces. A full row disappears.']],
    memorymatch: [[mine, '.mm-board', 'Turn cards over to find the ones that match. A match is yours, and you go again.']],
    resourceisles: [
      [phase('setup'), '.ri-board', 'Pick a corner for your first town. The land around it pays you when its number is rolled.'],
      [phase('roll'), '.ri-acts', 'Roll the dice. Every land with that number pays the towns beside it.'],
      [phase('main'), '.ri-tray, .ri-acts', 'Spend your cards to build, or trade for what you miss. End your turn when you are done.'],
    ],
    bowling: [
      [mine, '.bw-stage', 'Slide the ball to place it. Then pull back and let go: further back is faster, and pulling left sends it right.'],
      [(v) => v.myTurn && v.ball === 2, '.bw-stage', 'Second ball: aim at the pins still standing. All ten in two is a spare.'],
    ],
    tictactoe: [
      [(v) => v.myTurn && !v.nine, '.lg-board', 'Tap a square. Three in a row wins, so watch your friend’s two.'],
      [(v) => v.myTurn && v.nine, '.lg-board', 'Tap a square in an open board. The square you pick decides which board your friend plays in next.'],
    ],
    fourinarow: [
      [(v) => v.myTurn && v.win !== 5, '.lg-board', 'Tap a column to drop your disc. Four in a line wins: across, down or slanting.'],
      [(v) => v.myTurn && v.win === 5, '.lg-board', 'Tap a column to drop your disc. Five in a line wins: across, down or slanting.'],
    ],
  };

  const store = { get(k) { try { return localStorage.getItem(k); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch { /* private mode */ } } };
  const key = (game) => `tv_coach_${game}`;
  // what is stored for a game: absent (never started) or the numbers of the tips already seen, e.g. "0,2"; "off" once all are seen
  const seen = (game) => { const s = store.get(key(game)); return s === null || s === 'off' ? null : new Set(s.split(',').filter(Boolean).map(Number)); };
  let el = null, shown = null; // the card on screen, and which tip it shows

  function hide() { if (el) el.remove(); el = null; shown = null; }
  function finish(game, n) {
    const done = seen(game);
    if (!done) return;
    done.add(n);
    store.set(key(game), done.size >= TIPS[game].length ? 'off' : [...done].join());
  }

  /** Puts the card beside its target: under it, else over it, else over its lower edge. It stays inside the screen. */
  function place() {
    if (!el || !shown) return;
    const target = document.querySelector(shown.at);
    if (!target) return hide();
    const t = target.getBoundingClientRect(), w = el.offsetWidth, h = el.offsetHeight, gap = 12, top = 64;
    const below = t.bottom + gap + h <= innerHeight - 8, above = t.top - gap - h >= top;
    const side = above ? 'above' : below ? 'below' : 'over';
    const y = side === 'above' ? t.top - gap - h : side === 'below' ? t.bottom + gap : top, low = innerHeight - h - 8;
    const x = Math.min(Math.max(8, t.left + t.width / 2 - w / 2), innerWidth - w - 8);
    el.dataset.side = y > low ? 'over' : side; // a target below the fold: the card waits at the lower edge, without a corner
    el.style.transform = `translate(${Math.round(x)}px, ${Math.round(Math.min(y, low))}px)`;
    el.style.setProperty('--tip', `${Math.round(Math.min(Math.max(24, t.left + t.width / 2 - x), w - 24))}px`);
  }

  /** Called after every redraw of a table. `ok` is false while something else has the player's attention (How to play, the Ready bar). */
  function sync(game, view, ok) {
    const covered = document.querySelector('.overlay'); // a sheet: the round result, a dialog
    const tips = TIPS[game], done = tips && ok && !covered && view ? seen(game) : null;
    if (!done) return hide();
    const visible = (at) => [...document.querySelectorAll(at)].some((n) => n.getClientRects().length);
    if (shown && shown.game === game) {
      if (tips[shown.n][0](view)) return place(); // still its moment
      finish(game, shown.n); hide(); // the player made the move: the tip has done its work
      return;
    }
    hide();
    const n = tips.findIndex(([when, at], i) => !done.has(i) && when(view) && visible(at));
    if (n < 0) return;
    shown = { game, n, at: tips[n][1] };
    el = document.createElement('div');
    el.className = 'coach'; el.setAttribute('role', 'status');
    el.innerHTML = '<p></p><div><button type="button" class="btn small" data-coach="ok">Got it</button><button type="button" class="linklike" data-coach="off">No more tips</button></div>';
    el.querySelector('p').textContent = tips[n][2];
    el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-coach]');
      if (!b) return;
      if (b.dataset.coach === 'off') store.set(key(game), 'off'); else finish(game, n);
      hide();
    });
    el.addEventListener('keydown', (e) => e.stopPropagation()); // Space and Enter press its buttons, they do not play a card
    document.body.appendChild(el);
    place();
  }
  window.addEventListener('resize', place);
  window.addEventListener('scroll', place, { passive: true });

  window.TvCoach = {
    /** The first game of this kind on this device: from now on its tips may show. */
    start(game) { if (TIPS[game] && store.get(key(game)) === null) store.set(key(game), ''); },
    sync, hide, TIPS,
  };
})();
