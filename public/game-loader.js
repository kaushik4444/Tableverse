/* Loads a game's script and stylesheet the first time a table for that game opens (app.js renderGame asks for it).
 * Games used to load on every page; this keeps the home page and other tables from downloading games they do not show. */
(() => {
  'use strict';
  // game id -> file name under /games/ (linegames.js registers two games)
  const FILES = {
    wizard: 'wizard', twentynine: 'twentynine', poker: 'poker', themind: 'themind', ludo: 'ludo', gofish: 'gofish',
    mindicoat: 'mindicoat', wildweather: 'wildweather',
    colorclash: 'colorclash', hiddenminers: 'hiddenminers', secretclues: 'secretclues', placeanimal: 'placeanimal', propertyrivals: 'propertyrivals', penaltyrows: 'penaltyrows',
    stagerummy: 'stagerummy', tictactoe: 'linegames', fourinarow: 'linegames', chess: 'chess', carrom: 'carrom', snakesladders: 'snakesladders',
    bingo: 'bingo', sudoku: 'sudoku', dotsboxes: 'dotsboxes', seabattle: 'seabattle', memorymatch: 'memorymatch', fallingblocks: 'fallingblocks', resourceisles: 'resourceisles', bowling: 'bowling',
    pool: 'pool', cuppong: 'cuppong', darts: 'darts', archery: 'archery', smashbricks: 'smashbricks',
  };
  // files that have a stylesheet of their own (wizard and twentynine style themselves inside table.css)
  const HAS_CSS = new Set(['darts', 'archery', 'smashbricks', 'poker', 'themind', 'ludo', 'gofish', 'colorclash', 'mindicoat', 'wildweather', 'hiddenminers', 'secretclues', 'placeanimal', 'propertyrivals', 'penaltyrows', 'stagerummy', 'linegames', 'chess', 'carrom', 'snakesladders', 'bingo', 'fallingblocks', 'sudoku', 'dotsboxes', 'seabattle', 'memorymatch', 'resourceisles', 'bowling', 'pool', 'cuppong']);
  // scripts a game needs before its own (the physics or the moves, which the server runs too)
  const FIRST = { bowling: ['bowling-physics'], carrom: ['carrom-physics'], pool: ['pool-physics'], cuppong: ['cuppong-physics'], darts: ['darts-board', 'steady-aim'], archery: ['steady-aim'], smashbricks: ['smashbricks-rules'], fallingblocks: ['fallingblocks-rules'] };
  const loading = {};   // file -> promise while its script and stylesheet load (cleared on failure, so it can retry)
  const loaded = {};    // file -> true once both the script and the stylesheet have loaded
  const scripts = {};   // file -> promise for its script tag; kept after success so a retry never runs the script twice

  const loadFile = (file) => {
    const parts = [];
    if (HAS_CSS.has(file)) {
      parts.push(new Promise((resolve, reject) => {
        const link = document.createElement('link');
        link.rel = 'stylesheet';
        link.href = `/games/${file}.css`;
        link.onload = () => resolve();
        link.onerror = () => { link.remove(); reject(new Error(`css ${file}`)); }; // a retry adds a fresh link
        // keep the cascade: game styles sit after table.css and before game-feed.css, as they did when they were in index.html
        const anchor = document.querySelector('link[href="/game-feed.css"]');
        if (anchor) anchor.before(link); else document.head.appendChild(link);
      }));
    }
    // the script runs once per page: a retry after a stylesheet failure waits for the same script, it does not add another
    if (!scripts[file]) {
      const addScript = (name) => new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = `/games/${name}.js`;
        script.onload = () => resolve();
        script.onerror = () => { script.remove(); delete scripts[file]; reject(new Error(`js ${name}`)); };
        document.body.appendChild(script);
      });
      const first = FIRST[file];
      scripts[file] = first ? Promise.all(first.map(addScript)).then(() => addScript(file)) : addScript(file);
    }
    parts.push(scripts[file]);
    return Promise.all(parts);
  };

  const TvGames = {
    /** Is this game id one that loads on demand? */
    knows: (gameId) => Object.prototype.hasOwnProperty.call(FILES, gameId),
    /** True only when the game's script AND stylesheet have both loaded (registering the game alone is not enough). */
    isLoaded: (gameId) => TvGames.knows(gameId) && !!loaded[FILES[gameId]],
    /** Resolves once the game's script and stylesheet are in the page. A failed load can be retried later. */
    ensure(gameId) {
      if (!TvGames.knows(gameId)) return Promise.resolve();
      const file = FILES[gameId];
      if (!loading[file]) {
        loading[file] = loadFile(file).then(
          () => { loaded[file] = true; },
          (err) => { delete loading[file]; throw err; },
        );
      }
      return loading[file];
    },
  };
  window.TvGames = TvGames;
})();
