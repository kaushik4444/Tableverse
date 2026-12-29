/* Motion for pieces that have just arrived. The games draw their whole table again after every move, so a CSS animation on a piece would play
 * again each time. This file remembers what stood on the table and gives a class (or a slide) only to what is new since the last drawing.
 * It is decoration only: it reads the page, never the game, and does nothing when the player asked for reduced motion. */
(() => {
  'use strict';
  const still = window.matchMedia('(prefers-reduced-motion: reduce)');
  const styleKey = (el) => el.getAttribute('style');
  const labelKey = (el) => el.getAttribute('aria-label') || el.textContent;

  // the table a game draws, the pieces on it, what tells one piece from another, and the class a new one gets (styles: onebox.css, "motion")
  const PIECES = [
    ['.db-board', '.db-line.on', styleKey, (el) => (el.classList.contains('db-h') ? 'mv-across' : 'mv-down')],
    ['.db-board', '.db-box', styleKey, () => 'mv-pop'],
    ['.su-board', '.su-ok', labelKey, () => 'mv-pop'],
    ['.bg-card', '.bg-sq.on', labelKey, () => 'mv-stamp'],
    ['.hm', '.hm-cell:not(.goal) .hm-tile', (el) => labelKey(el.parentElement).split('.')[0], () => 'mv-lay'],
    ['.hm', '.hm-cell.is-gold, .hm-cell.is-rock', labelKey, () => 'mv-turn'],
    ['.pr', '.pr-houses .gi', (el) => { const sq = el.closest('[data-sq]'); return `${sq && sq.dataset.sq} ${[...el.parentElement.children].indexOf(el)} ${el.getAttribute('src')}`; }, () => 'mv-build'],
    ['.ri', '.ri-piece image', (el) => el.parentElement.getAttribute('transform') + el.getAttribute('href'), () => 'mv-build'],
    ['.gf', '.gf-books span', (el) => `${[...document.querySelectorAll('.gf-books')].indexOf(el.parentElement)} ${el.textContent}`, () => 'mv-leap'],
    ['.wz', '.pt-card .wizard, .pt-card .jester', (el) => [...document.querySelectorAll('.pt-card')].indexOf(el.closest('.pt-card')), () => 'mv-reveal'],
  ];
  const before = PIECES.map(() => null);

  function arrivals() {
    PIECES.forEach(([root, pieces, key, cls], i) => {
      const table = document.querySelector(root);
      if (!table) { before[i] = null; return; }
      const now = new Set();
      for (const el of table.querySelectorAll(pieces)) {
        const k = String(key(el));
        now.add(k);
        if (before[i] && !before[i].has(k)) el.classList.add(cls(el)); // the first look at a table only records it
      }
      before[i] = now;
    });
  }

  // a finished row, column or box of the Sudoku runs a wave through its nine squares
  let full = null;
  function sudokuWave() {
    const board = document.querySelector('.su-board');
    if (!board || board.children.length !== 81) { full = null; return; }
    const good = (k) => board.children[k].matches('.su-clue, .su-ok');
    const now = new Set();
    for (let n = 0; n < 9; n++) {
      const units = [[...Array(9)].map((_, j) => n * 9 + j), [...Array(9)].map((_, j) => j * 9 + n), [...Array(9)].map((_, j) => (Math.floor(n / 3) * 3 + Math.floor(j / 3)) * 9 + (n % 3) * 3 + (j % 3))];
      units.forEach((cells, u) => {
        if (!cells.every(good)) return;
        now.add(`${u} ${n}`);
        if (full && !full.has(`${u} ${n}`)) cells.forEach((k, j) => { board.children[k].style.setProperty('--i', j); board.children[k].classList.add('mv-wave'); });
      });
    }
    full = now;
  }

  // the Falling Blocks well gives a short thud when rows are cleared
  let rows = null;
  function clearedRows() {
    const well = document.querySelector('.fb-well.mine');
    const m = well && /(\d+) rows cleared/.exec(well.getAttribute('aria-label'));
    if (!m) { rows = null; return; }
    if (rows !== null && Number(m[1]) > rows) well.animate([{ translate: '0 0' }, { translate: '0 5px', filter: 'brightness(1.35)' }, { translate: '0 0' }], { duration: 260, easing: 'ease-out' });
    rows = Number(m[1]);
  }

  // chess: a piece slides from its old square, and a taken piece topples
  let men = null, side = null;
  function chessSlide() {
    const board = document.querySelector('.ch-board');
    if (!board) { men = null; return; }
    const now = new Map(), at = new Map();
    for (const sq of board.querySelectorAll('[data-sq]')) {
      at.set(sq.dataset.sq, sq);
      const img = sq.querySelector('.ch-piece:not(.mv-taken)');
      if (img) now.set(sq.dataset.sq, img.getAttribute('src'));
    }
    const flipped = board.classList.contains('flip');
    // a piece that was dragged is already where it belongs (public/games/chess.js marks that board)
    const moved = men && side === flipped && !board.dataset.still ? [...now].filter(([k, src]) => men.get(k) !== src) : [];
    if (moved.length && moved.length <= 2) { // more than a castling is a new position, not a move
      for (const [k, src] of moved) {
        const img = at.get(k).querySelector('.ch-piece');
        const from = [...men].find(([o, s]) => s === src && now.get(o) !== src);
        if (from) {
          const a = at.get(from[0]).getBoundingClientRect(), b = at.get(k).getBoundingClientRect();
          img.animate([{ translate: `calc(-50% + ${a.left - b.left}px) ${a.top - b.top}px`, zIndex: 3 }, { translate: '-50% 0', zIndex: 3 }], { duration: 260, easing: 'cubic-bezier(.3, 0, .1, 1)' });
        } else img.classList.add('mv-pop');
        const taken = men.get(k);
        if (taken) {
          const ghost = img.cloneNode();
          ghost.setAttribute('src', taken); ghost.className = 'ch-piece mv-taken';
          ghost.addEventListener('animationend', () => ghost.remove());
          at.get(k).append(ghost);
        }
      }
    }
    men = now; side = flipped;
  }

  function look() {
    if (still.matches) return;
    arrivals(); sudokuWave(); clearedRows(); chessSlide();
  }
  new MutationObserver(look).observe(document.body, { childList: true, subtree: true });

  /* Pictures that stay. A new <img> or SVG <image> is empty for a moment while the browser fetches and decodes it, even from its cache, so
   * a whole-table redraw made every figure and piece blink. After a redraw, each picture that was already shown takes its place again. */
  const PICTURES = 'svg.tvav, img, image';
  const drawnAs = new WeakMap(); // picture -> its markup as it was drawn, before anything (a motion class) was added to it
  const pictures = (el) => [...el.querySelectorAll(PICTURES)].filter((p) => p.localName !== 'image' || !p.closest('.tvav'));
  const LINES = '.pr-news, .pr-callout'; // a line of words fades in when it is first shown; the same line drawn again goes on from where it was
  const since = new WeakMap();
  let looping = false;
  /** Endless animations keep one common beat, so a redraw does not start them again. */
  function keepBeat() {
    looping = false;
    for (const a of document.getAnimations()) if (a.animationName && a.startTime !== 0 && a.effect.getTiming().iterations === Infinity) a.startTime = 0;
  }
  /** Runs write(), which draws the inside of `el` again, and puts the unchanged pictures back. */
  function redraw(el, write) {
    const shown = new Map();
    for (const p of pictures(el)) { const k = drawnAs.get(p) || p.outerHTML; if (shown.has(k)) shown.get(k).push(p); else shown.set(k, [p]); }
    const lines = new Map([...el.querySelectorAll(LINES)].map((n) => [n.textContent, since.get(n)]));
    const result = write();
    for (const n of el.querySelectorAll(LINES)) {
      const at = lines.get(n.textContent), now = performance.now();
      since.set(n, at === undefined ? now : at);
      if (at !== undefined) n.style.animationDelay = `${Math.round(at - now)}ms`;
    }
    for (const p of pictures(el)) {
      const k = drawnAs.get(p) || p.outerHTML, was = shown.get(k);
      drawnAs.set(p, k);
      const old = was && was.find((o) => !o.isConnected);
      if (p.isConnected && old) {
        was.splice(was.indexOf(old), 1);
        for (const { name } of [...old.attributes]) if (!p.hasAttribute(name)) old.removeAttribute(name);
        for (const { name, value } of [...p.attributes]) if (old.getAttribute(name) !== value) old.setAttribute(name, value);
        p.replaceWith(old);
      }
    }
    if (!looping) { looping = true; requestAnimationFrame(keepBeat); }
    return result;
  }
  /** Makes every later `el.innerHTML = ...` such a redraw: the app and all the games draw this way. */
  function hold(el) {
    const own = Object.getOwnPropertyDescriptor(Element.prototype, 'innerHTML');
    Object.defineProperty(el, 'innerHTML', { configurable: true, get() { return own.get.call(el); }, set(html) { redraw(el, () => own.set.call(el, html)); } });
  }
  window.TvStill = { redraw, hold };
})();
