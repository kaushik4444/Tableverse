'use strict';
/**
 * Pictures for the how-to-play cards. Each game registers CardTable.howtoArt[gameId] = (cardIndex) => svg; a card without a picture
 * (or a game without an entry) shows the game's mark. Carrom draws its own board in games/carrom.js; the others are drawn here from
 * the same board layouts and card faces the real tables use, kept small and static (no game state is read).
 */
(function () {
  const A = (window.CardTable = window.CardTable || {}).howtoArt = window.CardTable.howtoArt || {};
  const C = { ink: '#16182B', felt: '#EDC38F', line: 'rgba(22,24,43,.45)', gold: '#D8351A', mint: '#0F7A50', red: '#E23A1E', blue: '#1D4ED8', green: '#0F8A5A', yellow: '#F6B100', paper: '#FFFFFF', dark: '#16182B', wood: '#D59E61', woodDark: '#9A6A38' };
  const svg = (w, h, inner, cls = '') => `<svg class="ht-svg ${cls}" viewBox="0 0 ${w} ${h}" role="img" aria-hidden="true" xmlns="http://www.w3.org/2000/svg">${inner}</svg>`;
  const T = (x, y, s, size = 16, fill = C.ink, extra = '') => `<text x="${x}" y="${y}" font-size="${size}" fill="${fill}" text-anchor="middle" dominant-baseline="central" font-family="system-ui,sans-serif" font-weight="700" ${extra}>${s}</text>`;
  const arrow = (x1, y1, x2, y2, col = C.gold) => {
    const a = Math.atan2(y2 - y1, x2 - x1), h = 7;
    return `<g stroke="${col}" fill="${col}" stroke-width="3" stroke-linecap="round"><line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/><path d="M${x2} ${y2} l${-h * Math.cos(a - .5)} ${-h * Math.sin(a - .5)} l${h * Math.cos(a - .5) - h * Math.cos(a + .5)} ${h * Math.sin(a - .5) - h * Math.sin(a + .5)} z" stroke="none"/></g>`;
  };
  /** A playing card, centre (x,y); `face` is the text, `col` its colour, `bg` the paper. */
  const card = (x, y, face, col = C.ink, { rot = 0, w = 40, h = 56, bg = C.paper, sub = '' } = {}) => `<g transform="translate(${x} ${y}) rotate(${rot})"><rect x="${-w / 2}" y="${-h / 2}" width="${w}" height="${h}" rx="6" fill="${bg}" stroke="rgba(0,0,0,.35)"/>${T(0, sub ? -4 : 0, face, w * .5, col)}${sub ? T(0, 15, sub, w * .3, col) : ''}</g>`;
  const fan = (faces, y = 62, spread = 46) => faces.map((f, k) => card(160 + (k - (faces.length - 1) / 2) * spread, y + Math.abs(k - (faces.length - 1) / 2) * 3, f[0], f[1], { rot: (k - (faces.length - 1) / 2) * 7, sub: f[2] || '' })).join('');
  const grid = (cols, rows, size, x0, y0, fnFill) => { let o = ''; for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) o += `<rect x="${x0 + c * size}" y="${y0 + r * size}" width="${size}" height="${size}" fill="${fnFill(c, r)}"/>`; return o; };
  // card i gets picture i, and nothing beyond the last picture: repeating the last one put the wrong picture on later cards
  const pick = (arr) => (i) => (i >= 0 && i < arr.length && arr[i] ? arr[i]() : '');

  // ---------------------------------------------------------------- three in a row, four in a row
  const xo = (x, y, s, k) => (k === 'x' ? `<g stroke="${C.red}" stroke-width="6" stroke-linecap="round"><line x1="${x - s}" y1="${y - s}" x2="${x + s}" y2="${y + s}"/><line x1="${x + s}" y1="${y - s}" x2="${x - s}" y2="${y + s}"/></g>` : `<circle cx="${x}" cy="${y}" r="${s}" fill="none" stroke="${C.blue}" stroke-width="6"/>`);
  const ttt = (marks, win) => {
    const o = 150, s = 56, x0 = 160 - 84;
    let g = `<rect x="${x0 - 8}" y="0" width="${s * 3 + 16}" height="${s * 3 + 16}" rx="14" fill="${C.felt}"/><g stroke="${C.line}" stroke-width="3" stroke-linecap="round"><line x1="${x0 + s}" y1="12" x2="${x0 + s}" y2="${s * 3 + 4}"/><line x1="${x0 + 2 * s}" y1="12" x2="${x0 + 2 * s}" y2="${s * 3 + 4}"/><line x1="${x0 + 8}" y1="${s}" x2="${x0 + 3 * s - 8}" y2="${s}"/><line x1="${x0 + 8}" y1="${2 * s}" x2="${x0 + 3 * s - 8}" y2="${2 * s}"/></g>`;
    marks.forEach((m, n) => { if (m) g += xo(x0 + (n % 3) * s + s / 2, 8 + Math.floor(n / 3) * s + s / 2, 14, m); });
    if (win) g += `<line x1="${x0 + win[0] * s + s / 2}" y1="${8 + win[1] * s + s / 2}" x2="${x0 + win[2] * s + s / 2}" y2="${8 + win[3] * s + s / 2}" stroke="${C.gold}" stroke-width="6" stroke-linecap="round" opacity=".9"/>`;
    return svg(320, o + 28, g);
  };
  A.tictactoe = pick([
    () => ttt(['x', 'o', '', '', 'x', '', '', '', 'o']),
    () => ttt(['x', 'o', 'o', '', 'x', '', '', '', 'x'], [0, 0, 2, 2]),
    () => ttt(['x', 'o', 'x', 'x', 'o', 'o', 'o', 'x', 'x']),
  ]);
  const c4 = (discs, win, drop) => {
    const s = 34, x0 = 160 - 3.5 * s, y0 = 14;
    let g = `<rect x="${x0 - 6}" y="${y0 - 6}" width="${7 * s + 12}" height="${6 * s + 12}" rx="14" fill="#1d4ed8"/>`;
    for (let r = 0; r < 6; r++) for (let c = 0; c < 7; c++) { const d = discs[r] && discs[r][c]; g += `<circle cx="${x0 + c * s + s / 2}" cy="${y0 + r * s + s / 2}" r="13" fill="${d === 'r' ? C.red : d === 'y' ? C.yellow : C.ink}"/>`; }
    if (win) g += `<line x1="${x0 + win[0] * s + s / 2}" y1="${y0 + win[1] * s + s / 2}" x2="${x0 + win[2] * s + s / 2}" y2="${y0 + win[3] * s + s / 2}" stroke="#fff" stroke-width="5" stroke-linecap="round" opacity=".85"/>`;
    if (drop != null) g += arrow(x0 + drop * s + s / 2, -2, x0 + drop * s + s / 2, y0 + 8, C.gold);
    return svg(320, 6 * s + 36, g);
  };
  const board4 = (n) => { const b = Array.from({ length: 6 }, () => Array(7).fill('')); (n || []).forEach(([c, r, v]) => { b[r][c] = v; }); return b; };
  A.fourinarow = pick([
    () => c4(board4([[3, 5, 'r'], [2, 5, 'y'], [3, 4, 'y'], [4, 5, 'r']]), null, 3),
    () => c4(board4([[0, 5, 'r'], [1, 4, 'r'], [2, 3, 'r'], [3, 2, 'r'], [1, 5, 'y'], [2, 5, 'y'], [2, 4, 'y'], [3, 5, 'y'], [3, 4, 'y'], [3, 3, 'y']]), [0, 5, 3, 2]),
    () => c4(Array.from({ length: 6 }, (_, r) => Array.from({ length: 7 }, (_, c) => ((c + (r >> 1)) % 2 ? 'r' : 'y')))),
  ]);

  // ---------------------------------------------------------------- chess
  const GLYPH = { K: '♔', Q: '♕', R: '♖', B: '♗', N: '♘', P: '♙', k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟' };
  const chessBoard = (pieces, over = '') => {
    const s = 30, x0 = 160 - 4 * s, y0 = 6;
    let g = grid(8, 8, s, x0, y0, (c, r) => ((c + r) % 2 ? '#8a5a2b' : '#e8d3a8'));
    for (const [sq, p] of Object.entries(pieces)) { const c = sq.charCodeAt(0) - 97, r = 8 - Number(sq[1]); g += T(x0 + c * s + s / 2, y0 + r * s + s / 2 + 1, GLYPH[p], 25, p === p.toUpperCase() ? '#fff' : '#111', `stroke="${p === p.toUpperCase() ? '#111' : '#fff'}" stroke-width=".6" paint-order="stroke"`); }
    return svg(320, 8 * s + 12, g + over);
  };
  const startPos = () => { const o = {}; 'rnbqkbnr'.split('').forEach((p, c) => { const f = String.fromCharCode(97 + c); o[f + '8'] = p; o[f + '7'] = 'p'; o[f + '2'] = 'P'; o[f + '1'] = p.toUpperCase(); }); return o; };
  const hint = (sq, col = 'rgba(134,239,172,.8)') => { const c = sq.charCodeAt(0) - 97, r = 8 - Number(sq[1]); return `<circle cx="${160 - 120 + c * 30 + 15}" cy="${6 + r * 30 + 15}" r="6" fill="${col}"/>`; };
  A.chess = pick([
    () => chessBoard(startPos(), hint('e3') + hint('e4')),
    () => chessBoard({ e1: 'K', d1: 'Q', a1: 'R', c1: 'B', b1: 'N', e2: 'P', e8: 'k', d8: 'q' }),
    () => chessBoard({ g1: 'K', a8: 'r', g8: 'k', f7: 'p', g7: 'p', h7: 'p', a1: 'R' }, `<rect x="${160 - 120 + 6 * 30}" y="${6 + 7 * 30}" width="30" height="30" fill="rgba(248,113,113,.45)"/>`),
    () => svg(320, 90, `<g transform="translate(130 10)"><line x1="6" y1="0" x2="6" y2="70" stroke="${C.line}" stroke-width="4" stroke-linecap="round"/><path d="M8 4 h52 l-14 18 l14 18 h-52 z" fill="${C.paper}" stroke="rgba(0,0,0,.4)"/></g>`),
  ]);

  // ---------------------------------------------------------------- ludo
  const LUDO = [C.red, C.green, C.yellow, C.blue];
  const ludoBoard = (tokens = [], extra = '') => {
    const s = 17, x0 = 160 - 7.5 * s, y0 = 4;
    const cell = (c, r, f) => `<rect x="${x0 + c * s}" y="${y0 + r * s}" width="${s}" height="${s}" fill="${f}" stroke="rgba(0,0,0,.25)" stroke-width=".6"/>`;
    let g = `<rect x="${x0}" y="${y0}" width="${15 * s}" height="${15 * s}" rx="8" fill="#f4efe1"/>`;
    [[0, 0, 0], [9, 0, 1], [9, 9, 2], [0, 9, 3]].forEach(([c, r, k]) => { g += `<rect x="${x0 + c * s}" y="${y0 + r * s}" width="${6 * s}" height="${6 * s}" fill="${LUDO[k]}" opacity=".92"/><rect x="${x0 + (c + 1) * s}" y="${y0 + (r + 1) * s}" width="${4 * s}" height="${4 * s}" rx="10" fill="#fff" opacity=".85"/>`; });
    for (let i = 0; i < 15; i++) for (const j of [6, 7, 8]) { g += cell(i, j, '#fff'); g += cell(j, i, '#fff'); }
    for (let i = 1; i < 6; i++) { g += cell(i, 7, LUDO[0]) + cell(7, i, LUDO[1]) + cell(14 - i, 7, LUDO[2]) + cell(7, 14 - i, LUDO[3]); }
    g += cell(1, 6, LUDO[0]) + cell(8, 1, LUDO[1]) + cell(13, 8, LUDO[2]) + cell(6, 13, LUDO[3]);
    g += `<polygon points="${x0 + 6 * s},${y0 + 6 * s} ${x0 + 9 * s},${y0 + 6 * s} ${x0 + 7.5 * s},${y0 + 7.5 * s}" fill="${LUDO[1]}"/><polygon points="${x0 + 9 * s},${y0 + 6 * s} ${x0 + 9 * s},${y0 + 9 * s} ${x0 + 7.5 * s},${y0 + 7.5 * s}" fill="${LUDO[2]}"/><polygon points="${x0 + 6 * s},${y0 + 9 * s} ${x0 + 9 * s},${y0 + 9 * s} ${x0 + 7.5 * s},${y0 + 7.5 * s}" fill="${LUDO[3]}"/><polygon points="${x0 + 6 * s},${y0 + 6 * s} ${x0 + 6 * s},${y0 + 9 * s} ${x0 + 7.5 * s},${y0 + 7.5 * s}" fill="${LUDO[0]}"/>`;
    tokens.forEach(([c, r, k]) => { g += `<circle cx="${x0 + c * s + s / 2}" cy="${y0 + r * s + s / 2}" r="${s * .38}" fill="${LUDO[k]}" stroke="#fff" stroke-width="2"/>`; });
    return svg(320, 15 * s + 8, g + extra.replace(/\$X/g, x0).replace(/\$Y/g, y0).replace(/\$S/g, s));
  };
  const die = (x, y, n) => { const pips = { 1: [[0, 0]], 2: [[-1, -1], [1, 1]], 3: [[-1, -1], [0, 0], [1, 1]], 4: [[-1, -1], [1, -1], [-1, 1], [1, 1]], 5: [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]], 6: [[-1, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [1, 1]] }[n]; return `<g><rect x="${x - 20}" y="${y - 20}" width="40" height="40" rx="9" fill="#fff" stroke="rgba(0,0,0,.35)"/>${pips.map(([a, b]) => `<circle cx="${x + a * 10}" cy="${y + b * 10}" r="3.6" fill="${C.ink}"/>`).join('')}</g>`; };
  A.ludo = pick([
    () => ludoBoard([[2, 2, 0], [3, 2, 0], [11, 2, 1], [12, 3, 1], [2, 11, 3], [12, 12, 2]]),
    () => svg(320, 110, `<g>${die(110, 55, 6)}${arrow(145, 55, 185, 55)}<circle cx="228" cy="55" r="17" fill="${C.red}" stroke="#fff" stroke-width="3"/></g>`),
    () => ludoBoard([[1, 6, 0]], `<g>${[2, 3, 4, 5].map((c) => `<circle cx="${160 - 7.5 * 17 + c * 17 + 8.5}" cy="${4 + 6 * 17 + 8.5}" r="2.5" fill="${C.ink}"/>`).join('')}</g>`),
    () => ludoBoard([[4, 6, 0], [6, 6, 1]], arrow(112, 114, 138, 114, '#111')),
    () => ludoBoard([[2, 7, 0], [3, 7, 0], [4, 7, 0], [5, 7, 0]]),
  ]);

  // ---------------------------------------------------------------- snakes & ladders
  const snl = (hl) => {
    const s = 29, x0 = 160 - 5 * s, y0 = 4, pos = (n) => { const r = Math.floor((n - 1) / 10), c = (n - 1) % 10; return [x0 + (r % 2 ? 9 - c : c) * s + s / 2, y0 + (9 - r) * s + s / 2]; };
    let g = grid(10, 10, s, x0, y0, (c, r) => ((c + r) % 2 ? '#f6d68a' : '#fde9b8'));
    const lad = (a, b) => { const [x1, y1] = pos(a), [x2, y2] = pos(b); return `<g stroke="${C.woodDark}" stroke-width="3" stroke-linecap="round"><line x1="${x1 - 5}" y1="${y1}" x2="${x2 - 5}" y2="${y2}"/><line x1="${x1 + 5}" y1="${y1}" x2="${x2 + 5}" y2="${y2}"/>${[.2, .4, .6, .8].map((t) => `<line x1="${x1 - 5 + (x2 - x1) * t}" y1="${y1 + (y2 - y1) * t}" x2="${x1 + 5 + (x2 - x1) * t}" y2="${y1 + (y2 - y1) * t}" stroke-width="2"/>`).join('')}</g>`; };
    const snake = (a, b) => { const [x1, y1] = pos(a), [x2, y2] = pos(b); const mx = (x1 + x2) / 2; return `<path d="M${x1} ${y1} C ${mx + 40} ${y1 + (y2 - y1) * .25}, ${mx - 40} ${y1 + (y2 - y1) * .75}, ${x2} ${y2}" fill="none" stroke="${C.red}" stroke-width="6" stroke-linecap="round"/><circle cx="${x1}" cy="${y1}" r="6" fill="${C.red}"/>`; };
    g += lad(4, 36) + lad(51, 79) + snake(97, 61) + snake(70, 28);
    if (hl) { const [x, y] = pos(hl); g += `<circle cx="${x}" cy="${y}" r="10" fill="${C.blue}" stroke="#fff" stroke-width="3"/>`; }
    return svg(320, 10 * s + 8, g);
  };
  A.snakesladders = pick([() => svg(320, 110, `${die(130, 55, 4)}${arrow(168, 55, 208, 55)}<circle cx="236" cy="55" r="15" fill="${C.blue}" stroke="#fff" stroke-width="3"/>`), () => snl(36), () => svg(320, 110, `${die(100, 55, 6)}${die(160, 55, 6)}${T(222, 55, '+ 🎲', 26, C.ink)}`), () => snl(100), () => snl(100)]);

  // ---------------------------------------------------------------- card games
  const SU = { s: ['♠', C.ink], h: ['♥', '#E23A1E'], d: ['♦', '#E23A1E'], c: ['♣', C.ink] };
  const pc = (r, s) => [r + SU[s][0], SU[s][1]];
  const felt = (inner, h = 130) => svg(320, h, `<rect x="6" y="6" width="308" height="${h - 12}" rx="22" fill="${C.felt}" stroke="rgba(255,255,255,.12)"/>${inner}`);
  A.wizard = pick([
    () => felt(fan([pc('W', 's'), pc('13', 'h'), pc('7', 'c'), pc('J', 'd')].map((f, k) => (k === 0 ? ['W', C.gold] : k === 3 ? ['J', '#9ca3af'] : f)))),
    () => felt(card(120, 65, '♥', '#E23A1E', { sub: 'K' }) + card(200, 65, '♠', C.gold, { w: 56, bg: C.ink, sub: 'trump' })),
    () => felt(fan([pc('4', 'h'), pc('9', 'c'), pc('Q', 'd')]) + T(160, 22, 'I predict 2', 14, C.ink)),
    () => felt(card(100, 65, '5', C.ink, { sub: '♠' }) + card(160, 65, '9', C.ink, { sub: '♠' }) + card(220, 65, 'W', C.gold) + arrow(235, 100, 250, 40)),
    () => felt(T(160, 55, '20 + 10 per trick', 18, C.ink) + T(160, 82, 'wrong guess: −10 each', 14, C.mint)),
  ]);
  A.twentynine = pick([
    () => felt(fan([pc('J', 's'), pc('9', 's'), pc('A', 's'), pc('10', 's')])),
    () => felt(fan([pc('J', 'h'), pc('9', 'h'), pc('A', 'h'), pc('10', 'h')]) + T(160, 22, '3 · 2 · 1 · 1', 14, C.gold)),
    () => felt(T(160, 40, 'Bid 16', 26, C.ink) + T(160, 82, '4 cards, then 4 more', 14, C.mint)),
    () => felt(card(160, 65, '♠', C.ink, { sub: 'trump', w: 52, h: 70, bg: C.gold })),
    () => felt(fan([pc('A', 'c'), pc('10', 'c'), pc('K', 'c')]) + arrow(160, 118, 160, 100)),
    () => felt(card(120, 65, 'K', '#E23A1E', { sub: '♥' }) + card(200, 65, 'Q', '#E23A1E', { sub: '♥' }) + T(160, 24, 'Declare K–Q (+4)', 14, C.gold)),
  ]);
  A.poker = pick([
    () => felt(fan([pc('A', 's'), pc('K', 's')], 66, 56) + T(160, 20, 'your hand', 12, C.mint)),
    () => felt(`<circle cx="120" cy="65" r="20" fill="${C.blue}"/>${T(120, 65, 'SB', 14, C.ink)}<circle cx="200" cy="65" r="20" fill="${C.red}"/>${T(200, 65, 'BB', 14, C.ink)}`),
    () => felt(fan([pc('10', 'h'), pc('J', 'h'), pc('Q', 'h'), pc('2', 'c'), pc('7', 's')].slice(0, 5), 66, 52)),
    () => felt(T(160, 65, 'ALL IN', 28, C.gold)),
    () => felt(fan([pc('A', 'h'), pc('K', 'h'), pc('Q', 'h'), pc('J', 'h'), pc('10', 'h')], 66, 52)),
    () => felt(T(160, 48, 'Pair · Two pair · Trips', 14, C.ink) + T(160, 78, 'Straight · Flush · Full house', 14, C.ink)),
    () => felt(T(160, 65, '🏆', 44, C.ink)),
  ]);
  A.themind = pick([
    () => felt(card(100, 65, '12', C.ink, { bg: '#e0f2fe' }) + card(160, 65, '47', C.ink, { bg: '#e0f2fe' }) + card(220, 65, '83', C.ink, { bg: '#e0f2fe' })),
    () => felt(T(160, 65, '🤫', 48, C.ink)),
    () => felt(card(110, 65, '47', C.ink, { bg: '#fee2e2' }) + card(190, 65, '12', C.ink, { bg: '#e0f2fe' }) + T(160, 18, 'out of order', 12, C.red)),
    () => felt(T(160, 65, '⭐', 52, C.gold)),
    () => felt(T(160, 50, 'Level 3', 22, C.ink) + T(160, 86, '❤️ ❤️ ❤️', 22, C.ink)),
    () => felt(T(160, 65, '🏆', 44, C.ink)),
  ]);
  // ---------------------------------------------------------------- bingo
  const bingoCard = (x0, y0, cell, marked, lineRow) => {
    const nums = [[4, 19, 33, 52, 70], [9, 22, 38, 47, 64], [2, 30, 0, 59, 61], [13, 26, 41, 58, 75], [1, 18, 35, 55, 68]];
    let g = '';
    nums.forEach((row, r) => row.forEach((n, c) => {
      const x = x0 + c * cell, y = y0 + r * cell;
      const on = n === 0 || marked.includes(n);
      g += `<rect x="${x + 2}" y="${y + 2}" width="${cell - 4}" height="${cell - 4}" rx="5" fill="${on ? C.green : 'rgba(255,255,255,.14)'}"/>`
        + T(x + cell / 2, y + cell / 2, n === 0 ? '★' : n, 13, on ? C.ink : C.paper);
    }));
    if (lineRow !== undefined) g += `<rect x="${x0}" y="${y0 + lineRow * cell}" width="${cell * 5}" height="${cell}" rx="6" fill="none" stroke="${C.gold}" stroke-width="3"/>`;
    return g;
  };
  A.bingo = pick([
    () => felt(bingoCard(60, 14, 24, [4, 19, 33, 52, 70], 0) + T(160, 138, 'A full line wins', 15, C.ink), 150),
    () => felt(`<circle cx="160" cy="62" r="34" fill="${C.paper}"/>` + T(160, 52, 'B', 11, '#9a3412') + T(160, 74, '4', 24, C.ink)
      + arrow(200, 62, 236, 62) + bingoCard(244, 36, 13, [4], undefined) + T(160, 128, 'Mark it once it is called', 14, C.ink), 140),
    null, null, null, // the called numbers, the patterns and two cards have their photographs
    () => felt(T(160, 60, 'BINGO!', 38, C.gold) + T(160, 98, 'Shout it when your line is full', 15, C.ink), 130),
  ]);
  // Sudoku: a 9x9 grid with thicker lines between the boxes; the picture shows givens, the player's right and wrong numbers
  const PUZZLE = '530070000600195000098000060800060003400803001700020006060000280000419005000080079';
  const ANSWER = '534678912672195348198342567859761423426853791713924856961537284287419635345286179';
  function sudokuGrid(cells, x0, y0, cell) {
    let out = '';
    for (let k = 0; k < 81; k++) {
      const r = Math.floor(k / 9), c = k % 9;
      const x = x0 + c * cell, y = y0 + r * cell;
      const given = cells[k] && cells[k].given;
      out += `<rect x="${x}" y="${y}" width="${cell}" height="${cell}" fill="${cells[k] && cells[k].wrong ? 'rgba(239,68,68,.45)' : 'transparent'}" stroke="rgba(255,255,255,.25)" stroke-width="0.6"/>`;
      if (cells[k]) out += `<text x="${x + cell / 2}" y="${y + cell * 0.72}" text-anchor="middle" font-size="${cell * 0.8}" font-weight="${given ? 800 : 600}" fill="${given ? '#fff' : C.gold}">${cells[k].n}</text>`;
    }
    for (let b = 0; b <= 9; b += 3) {
      out += `<line x1="${x0 + b * cell}" y1="${y0}" x2="${x0 + b * cell}" y2="${y0 + 9 * cell}" stroke="#fff" stroke-width="1.6"/>`;
      out += `<line x1="${x0}" y1="${y0 + b * cell}" x2="${x0 + 9 * cell}" y2="${y0 + b * cell}" stroke="#fff" stroke-width="1.6"/>`;
    }
    return out;
  }
  const givensOnly = () => Array.from({ length: 81 }, (_, k) => (PUZZLE[k] !== '0' ? { n: PUZZLE[k], given: true } : null));
  A.sudoku = pick([
    () => felt(sudokuGrid(givensOnly(), 115, 10, 10)),
    () => felt(sudokuGrid(Array.from({ length: 81 }, (_, k) => {
      if (PUZZLE[k] !== '0') return { n: PUZZLE[k], given: true };
      if (k === 2) return { n: 7, wrong: true };
      if (k === 3) return { n: ANSWER[k] };
      return null;
    }), 115, 10, 10) + T(160, 102, 'Red is wrong, gold is yours', 9, C.ink)),
    null, null, null, null, // notes, mistakes, undo and hints have their photographs
    () => felt(sudokuGrid(Array.from({ length: 81 }, (_, k) => ({ n: ANSWER[k], given: PUZZLE[k] !== '0' })), 115, 10, 10) + T(160, 102, '🏆', 16, C.ink)),
  ]);

  // Dots and Boxes: a 3x3 box grid of dots; a line, a closed box that keeps the turn, and the boxes each seat won
  const DB = { x0: 115, y0: 10, cell: 30, n: 3 };
  const dbDots = () => { let o = ''; for (let r = 0; r <= DB.n; r++) for (let c = 0; c <= DB.n; c++) o += `<circle cx="${DB.x0 + c * DB.cell}" cy="${DB.y0 + r * DB.cell}" r="2.6" fill="#fff"/>`; return o; };
  const dbH = (r, c, col = '#1D4ED8') => `<line x1="${DB.x0 + c * DB.cell}" y1="${DB.y0 + r * DB.cell}" x2="${DB.x0 + (c + 1) * DB.cell}" y2="${DB.y0 + r * DB.cell}" stroke="${col}" stroke-width="5" stroke-linecap="round"/>`;
  const dbV = (r, c, col = '#1D4ED8') => `<line x1="${DB.x0 + c * DB.cell}" y1="${DB.y0 + r * DB.cell}" x2="${DB.x0 + c * DB.cell}" y2="${DB.y0 + (r + 1) * DB.cell}" stroke="${col}" stroke-width="5" stroke-linecap="round"/>`;
  const dbBox = (r, c, col, letter) => `<rect x="${DB.x0 + c * DB.cell + 3}" y="${DB.y0 + r * DB.cell + 3}" width="${DB.cell - 6}" height="${DB.cell - 6}" rx="3" fill="${col}" opacity=".4"/>` + T(DB.x0 + c * DB.cell + DB.cell / 2, DB.y0 + r * DB.cell + DB.cell / 2, letter, 13, col);
  A.dotsboxes = pick([
    () => felt(dbDots() + dbH(0, 0) + T(160, 116, 'Draw a line between two dots', 10, C.ink)),
    () => felt(dbDots() + dbH(0, 0) + dbV(0, 0) + dbH(1, 0) + dbV(0, 1) + dbBox(0, 0, '#1D4ED8', 'B') + dbH(1, 1, '#E23A1E') + dbV(1, 2, '#E23A1E') + T(160, 116, 'A closed box is yours: move again', 10, C.ink)),
    () => felt(dbDots() + dbBox(0, 0, '#1D4ED8', 'B') + dbBox(0, 1, '#E23A1E', 'R') + dbBox(1, 0, '#1D4ED8', 'B') + T(160, 116, 'The most boxes wins', 10, C.ink)),
  ]);

  // Sea Battle: a sea of squares, a hit and a miss, and a sunk ship
  const SB = { x0: 118, y0: 14, cell: 17 };
  const sbCell = (c, r, fill, mark = '') => `<rect x="${SB.x0 + c * SB.cell}" y="${SB.y0 + r * SB.cell}" width="${SB.cell - 2}" height="${SB.cell - 2}" rx="2" fill="${fill}"/>${mark}`;
  const sbSea = (f) => { let o = ''; for (let r = 0; r < 6; r++) for (let c = 0; c < 6; c++) o += f(c, r); return o; };
  A.seabattle = pick([
    () => felt(sbSea((c, r) => sbCell(c, r, 'rgba(56,189,248,.25)')) + [0, 1, 2].map((i) => sbCell(1 + i, 2, '#94a3b8')).join('') + T(160, 116, 'Hide your ships and fire at the other sea', 10, C.ink)),
    () => felt(sbSea((c, r) => sbCell(c, r, 'rgba(56,189,248,.25)')) + sbCell(2, 2, '#E23A1E', T(SB.x0 + 2 * SB.cell + SB.cell / 2 - 1, SB.y0 + 2 * SB.cell + SB.cell / 2, '✕', 9, C.ink)) + sbCell(4, 4, 'rgba(255,255,255,.7)') + T(160, 116, 'A hit is red, a miss is white', 10, C.ink)),
    () => felt(sbSea((c, r) => sbCell(c, r, 'rgba(56,189,248,.25)')) + [0, 1].map((i) => sbCell(1 + i, 1, '#7f1d1d')).join('') + T(160, 116, 'A sunk ship is shown to everyone', 10, C.ink)),
  ]);
  // Memory Match: face-down cards; two turned over, a matched pair in a seat colour, and the most pairs at the end
  const MM = { w: 40, h: 46, gap: 8 };
  const mmCard = (c, r, face, fill = '#f8fafc', ink = '#111827', opacity = 1) => {
    const x = 118 + c * (MM.w + MM.gap), y = 14 + r * (MM.h + MM.gap);
    return `<rect x="${x}" y="${y}" width="${MM.w}" height="${MM.h}" rx="7" fill="${fill}" opacity="${opacity}"/>` + (face ? T(x + MM.w / 2, y + MM.h / 2, face, 20, ink) : T(x + MM.w / 2, y + MM.h / 2, '✦', 14, 'rgba(255,255,255,.5)'));
  };
  const mmGrid = (cells) => cells.map((cell, i) => (cell ? mmCard(i % 4, Math.floor(i / 4), cell.face, cell.fill, cell.ink, cell.opacity) : '')).join('');
  const facedown = () => Array.from({ length: 8 }, () => ({ face: null }));
  A.memorymatch = pick([
    () => felt(mmGrid(facedown().map((c, i) => (i === 1 || i === 6 ? { face: '⭐', fill: '#f8fafc' } : c))) + T(160, 122, 'Turn two cards over to find a pair', 10, C.ink)),
    () => felt(mmGrid(facedown().map((c, i) => (i === 1 || i === 6 ? { face: '⭐', fill: '#1D4ED8' } : i === 0 ? { face: '🍎', fill: '#E23A1E' } : c))) + T(160, 122, 'A pair is yours: play again', 10, C.ink)),
    () => felt(mmGrid(Array.from({ length: 8 }, (_, i) => ({ face: ['⭐', '🍎', '🌙', '🍀'][i % 4], fill: i < 4 ? '#1D4ED8' : '#E23A1E', opacity: 0.8 }))) + T(160, 122, '🏆 The most pairs wins', 10, C.ink)),
  ]);

  // Pool: a piece of the green cloth with its balls, big enough to read the numbers and the stripes
  const PB = ['#F6F1E4', '#F6B100', '#1D4ED8', '#E23A1E', '#6D3FB4', '#E8752A', '#0F8A5A', '#7A2B2B', '#16182B'];
  const pb = (n, x, y, r = 11) => {
    const col = n === 0 ? PB[0] : PB[n > 8 ? n - 8 : n], w = r * 0.78;
    return `<circle cx="${x + 2}" cy="${y + 3}" r="${r}" fill="rgba(0,0,0,.25)"/><circle cx="${x}" cy="${y}" r="${r}" fill="${n > 8 ? PB[0] : col}" stroke="rgba(255,255,255,.55)" stroke-width="1"/>${n > 8 ? `<path d="M${x - w} ${y - r * 0.62} L${x + w} ${y - r * 0.62} A${r} ${r} 0 0 1 ${x + w} ${y + r * 0.62} L${x - w} ${y + r * 0.62} A${r} ${r} 0 0 1 ${x - w} ${y - r * 0.62}Z" fill="${col}"/>` : ''}${n ? `<circle cx="${x}" cy="${y}" r="${r * 0.55}" fill="#fff"/>${T(x, y + 0.5, String(n), r * 0.75, C.ink)}` : ''}`;
  };
  const hole = (x, y) => `<circle cx="${x}" cy="${y}" r="15" fill="${C.ink}"/>`;
  const cloth = (inner, holes = [[24, 20], [296, 20]]) => svg(320, 140, `<rect width="320" height="140" rx="14" fill="${C.felt}"/><rect x="14" y="10" width="292" height="120" rx="6" fill="#128A5E"/>${holes.map(([x, y]) => hole(x, y)).join('')}${inner}`);
  const cueTo = (x, y, a, len = 92) => `<g transform="translate(${x} ${y}) rotate(${a})"><rect x="16" y="-2.5" width="${len}" height="5" rx="2.5" fill="#F0D29C"/><rect x="${16 + len * 0.6}" y="-3" width="${len * 0.4}" height="6" rx="3" fill="${C.red}"/><rect x="16" y="-2.5" width="4" height="5" rx="1.5" fill="${C.blue}"/></g>`;
  const dash = (x1, y1, x2, y2) => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#fff" stroke-width="2.5" stroke-dasharray="6 5" stroke-linecap="round"/>`;
  A.pool = pick([
    () => cloth([1, 2, 3, 4, 5, 6, 7].map((n, i) => pb(n, 82 + i * 26, 42)).join('') + [9, 10, 11, 12, 13, 14, 15].map((n, i) => pb(n, 82 + i * 26, 72)).join('') + pb(8, 160, 104) + pb(0, 126, 104), []),
    () => cloth(dash(150, 86, 206, 60) + arrow(222, 52, 278, 27, '#fff') + pb(3, 216, 55) + pb(0, 140, 90) + cueTo(140, 90, 155, 80)),
    () => cloth(`<circle cx="104" cy="70" r="42" fill="${PB[0]}"/><circle cx="104" cy="92" r="9" fill="${C.red}"/>` + T(222, 40, 'High: runs on', 14, '#fff') + T(222, 70, 'Low: comes back', 14, '#fff') + T(222, 100, 'Side: turns off', 14, '#fff'), []),
    () => cloth(pb(2, 72, 78, 17) + pb(5, 112, 78, 17) + pb(10, 208, 78, 17) + pb(13, 248, 78, 17) + T(92, 42, 'plain', 15, '#fff') + T(228, 42, 'striped', 15, '#fff') + T(160, 78, 'or', 14, '#fff'), []),
    () => cloth(dash(188, 78, 42, 29) + pb(0, 44, 30) + pb(6, 232, 60) + pb(12, 262, 92) + T(160, 112, 'Foul: the white fell', 14, '#fff')),
    () => cloth(`<circle cx="296" cy="20" r="20" fill="none" stroke="${C.yellow}" stroke-width="4"/>` + dash(150, 92, 200, 66) + arrow(216, 58, 272, 31, '#fff') + pb(8, 210, 61) + pb(0, 140, 97) + cueTo(140, 97, 153, 70)),
  ]);

  // Cup Pong: lemonade cups on the wooden table, seen a little from above
  const cup = (x, y, col = C.red, k = 1) => `<g transform="translate(${x} ${y}) scale(${k})"><ellipse cx="2" cy="33" rx="13" ry="4" fill="rgba(0,0,0,.2)"/><path d="M-15 0 L-11 32 A11 4 0 0 0 11 32 L15 0Z" fill="${col}"/><path d="M-13.6 10 L-12 23 A12 4 0 0 0 12 23 L13.6 10 A13.6 4.500 0 0 1 -13.6 10Z" fill="#fff"/><circle cx="0" cy="19" r="4.200" fill="${C.yellow}"/><ellipse rx="15" ry="5" fill="#fff"/><ellipse rx="12.500" ry="3.800" fill="${C.yellow}"/></g>`;
  const cups = (x, y, col, gone = [], k = 1) => [[-32, 0], [0, 0], [32, 0], [-16, 13], [16, 13], [0, 26]].map(([dx, dy], i) => (gone.includes(i) ? '' : cup(x + dx * k, y + dy * k, col, k))).join('');
  const pong = (x, y, r = 8) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#FF8A2A"/><circle cx="${x - r * 0.3}" cy="${y - r * 0.35}" r="${r * 0.3}" fill="#FFD0A3"/>`;
  const wood = (inner) => svg(320, 140, `<rect width="320" height="140" rx="14" fill="#A9D2F5"/><path d="M0 62 H320 V126 A14 14 0 0 1 306 140 H14 A14 14 0 0 1 0 126Z" fill="${C.felt}"/>${inner}`);
  const flight = (d) => `<path d="${d}" fill="none" stroke="#fff" stroke-width="3" stroke-dasharray="2 7" stroke-linecap="round"/>`;
  A.cuppong = pick([
    () => wood(cups(88, 44, C.red) + cups(232, 44, C.blue) + pong(160, 104)),
    () => wood(cup(238, 58) + cup(270, 58) + flight('M84 96 Q150 -20 236 50') + arrow(84, 96, 46, 122, C.red) + pong(84, 96)),
    () => wood(cups(210, 44, C.blue, [1]) + pong(74, 96) + pong(104, 104) + T(88, 76, 'two balls', 13, C.ink)),
    () => wood(flight('M40 40 Q92 30 130 108 Q170 20 222 52') + cup(226, 58) + cup(262, 58) + pong(130, 108) + T(280, 36, '2 cups', 14, C.ink)),
    () => wood(cup(44, 50, C.blue) + cup(108, 50, C.blue) + cup(76, 82, C.blue) + arrow(142, 88, 178, 88, C.red) + cup(222, 60, C.blue) + cup(254, 60, C.blue) + cup(238, 74, C.blue)),
    () => wood(cup(60, 60) + cup(92, 60) + cup(76, 74) + cup(228, 60, C.blue) + cup(260, 60, C.blue) + cup(244, 74, C.blue) + T(160, 34, 'One last chance', 15, C.ink) + pong(160, 100)),
  ]);

  // Darts and Archery: the board, the target, the ring that shows the aim, darts and arrows
  const aimAt = (x, y, on) => `<circle cx="${x}" cy="${y}" r="11" fill="none" stroke="${C.ink}" stroke-width="5"/><circle cx="${x}" cy="${y}" r="11" fill="none" stroke="${on ? C.yellow : '#fff'}" stroke-width="2.6"/><circle cx="${x}" cy="${y}" r="2.4" fill="${C.red}"/>`;
  const slice = (cx, cy, r0, r1, i) => { const p = (r, k) => `${(cx + r * Math.sin((k * 18 - 9) * Math.PI / 180)).toFixed(1)} ${(cy - r * Math.cos((k * 18 - 9) * Math.PI / 180)).toFixed(1)}`; return `M${p(r0, i)}L${p(r1, i)}A${r1} ${r1} 0 0 1 ${p(r1, i + 1)}L${p(r0, i + 1)}A${r0} ${r0} 0 0 0 ${p(r0, i)}Z`; };
  const dartboard = (cx, cy, r, lit = '') => `<circle cx="${cx}" cy="${cy}" r="${r * 1.2}" fill="${C.ink}"/>${Array.from({ length: 20 }, (_, i) => `<path d="${slice(cx, cy, r * .15, r, i)}" fill="${i % 2 ? '#FBF4E2' : '#3a3d55'}"/><path d="${slice(cx, cy, r * .55, r * .65, i)}${slice(cx, cy, r * .9, r, i)}" fill="${i % 2 ? C.green : C.red}"/>`).join('')}<circle cx="${cx}" cy="${cy}" r="${r * .15}" fill="${C.green}"/><circle cx="${cx}" cy="${cy}" r="${r * .07}" fill="${C.red}"/>${lit}`;
  const dart = (x, y, col = C.blue) => `<g transform="translate(${x} ${y})"><path d="M0 0L12 14" stroke="#c9cbd8" stroke-width="4" stroke-linecap="round"/><path d="M10 12l8 1 4 11-6-2-3 4-4-11z" fill="${col}" stroke="#fff"/></g>`;
  const lit = (d) => `<path d="${d}" fill="none" stroke="${C.yellow}" stroke-width="3" stroke-linejoin="round"/>`;
  A.darts = pick([
    () => felt(dartboard(160, 70, 48) + dart(154, 38) + dart(166, 40) + dart(172, 74), 140),
    () => felt(dartboard(120, 70, 48) + aimAt(120, 42, true) + `<circle cx="120" cy="108" r="13" fill="${C.yellow}" stroke="${C.ink}" stroke-width="2"/>` + T(244, 60, 'Hold,', 16) + T(244, 82, 'then let go', 16), 140),
    () => felt(dartboard(96, 70, 48) + arrow(200, 30, 100, 27) + T(250, 30, 'double', 15) + arrow(200, 60, 100, 42) + T(250, 60, 'treble', 15) + arrow(200, 92, 104, 72) + T(256, 92, 'bull 50', 15), 140),
    () => felt(card(70, 65, '40', C.ink, { w: 60 }) + arrow(108, 65, 140, 65) + card(178, 65, '20', C.ink, { w: 60 }) + arrow(216, 65, 246, 65) + card(276, 65, '0', C.green, { w: 44 })),
    () => felt(dartboard(110, 70, 48, lit(slice(110, 70, 43.2, 48, 0))) + dart(110, 25) + T(236, 60, 'The last dart:', 15) + T(236, 82, 'a double', 15), 140),
    () => felt(dartboard(90, 70, 48, lit(slice(90, 70, 7, 48, 1)) + lit(slice(90, 70, 7, 48, 8))) + T(222, 70, '1, 2, 3 … 20', 18), 140),
    () => felt([['60', 100], ['45', 160], ['100', 220]].map(([n, x]) => card(x, 52, n, C.ink, { w: 50 })).join('') + T(160, 104, '8 turns each', 15)),
    () => felt(card(100, 62, '2', C.green, { w: 52, sub: 'legs' }) + T(160, 62, 'to', 15) + card(220, 62, '1', C.ink, { w: 52, sub: 'leg' })),
  ]);
  const face = (cx, cy, r) => [['#fff', 1], [C.ink, .8], [C.blue, .6], [C.red, .4], [C.yellow, .2]].map(([c, k]) => `<circle cx="${cx}" cy="${cy}" r="${r * k}" fill="${c}"/>`).join('') + `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${C.woodDark}" stroke-width="3"/>`;
  const range = (inner) => svg(320, 140, `<rect width="320" height="140" rx="14" fill="#A9D2F5"/><path d="M0 84 H320 V126 A14 14 0 0 1 306 140 H14 A14 14 0 0 1 0 126Z" fill="#4b8f6d"/>${inner}`);
  const shaft = (x, y, col = C.blue) => `<path d="M${x} ${y}L${x + 6} ${y + 24}" stroke="${C.ink}" stroke-width="4.5" stroke-linecap="round"/><path d="M${x} ${y}L${x + 6} ${y + 24}" stroke="${C.felt}" stroke-width="2.4"/><path d="M${x + 4} ${y + 17}L${x + 6} ${y + 25}" stroke="${col}" stroke-width="6"/>`;
  const flag = (x, y, d = 1) => `<path d="M${x} ${y}V${y + 64}" stroke="${C.felt}" stroke-width="4" stroke-linecap="round"/><path d="M${x} ${y}l${36 * d} 8l${-36 * d} 10z" fill="${C.red}"/>`;
  const bow = (x, y, pull = 0) => `<path d="M${x - 44} ${y}Q${x} ${y - 34} ${x + 44} ${y}" fill="none" stroke="${C.woodDark}" stroke-width="7" stroke-linecap="round"/><path d="M${x - 44} ${y}L${x} ${y + pull}L${x + 44} ${y}" fill="none" stroke="#fff" stroke-width="2"/><path d="M${x} ${y - 34 + pull}V${y + pull}" stroke="${C.ink}" stroke-width="4" stroke-linecap="round"/>`;
  A.archery = pick([
    () => range(face(70, 66, 40) + shaft(66, 60) + shaft(82, 70) + shaft(64, 80) + arrow(124, 66, 158, 66) + face(200, 72, 26) + arrow(236, 72, 256, 72) + face(284, 76, 16)),
    () => range(face(110, 58, 40) + aimAt(110, 52, true) + bow(110, 122, 14) + T(232, 104, 'Hold, then let go', 15, '#fff')),
    () => range(face(140, 66, 42) + flag(230, 30, 1) + aimAt(122, 66) + `<path d="M128 66h26" stroke="${C.ink}" stroke-width="3" stroke-dasharray="2 6" stroke-linecap="round"/>` + shaft(158, 66)),
    () => range(face(100, 68, 54) + [['10', 26, C.yellow], ['8', 52, C.red], ['6', 78, C.blue], ['4', 104, C.ink]].map(([n, y, c]) => `<circle cx="226" cy="${y}" r="11" fill="${c}" stroke="#fff" stroke-width="2"/>` + T(226, y, n, 12, c === C.yellow ? C.ink : '#fff')).join('')),
    () => range(card(110, 62, '131', C.green, { w: 60 }) + T(160, 62, ':', 20) + card(210, 62, '128', C.ink, { w: 60 })),
    () => range([['A', 27], ['B', 24], ['C', 19]].map(([n, p], i) => card(90 + i * 70, 58, String(p), i === 2 ? C.red : C.ink, { sub: n })).join('') + `<path d="M206 34L254 82" stroke="${C.red}" stroke-width="5" stroke-linecap="round"/>` + T(230, 112, 'out', 15, '#fff')),
  ]);

  // Smash Bricks: a dark board with its wall, the bar, the ball and what falls
  const BR = [C.red, C.yellow, C.green, C.blue];
  const bricks = (x, y, rows, n, gone = [], w = 24) => Array.from({ length: rows * n }, (_, i) => (gone.includes(i) ? '' : `<rect x="${x + (i % n) * w + 1}" y="${y + Math.floor(i / n) * 11 + 1}" width="${w - 2}" height="9" rx="2" fill="${BR[Math.floor(i / n) % 4]}"/>`)).join('');
  const pit = (inner, x = 88, w = 144) => svg(320, 140, `<rect width="320" height="140" rx="14" fill="${C.felt}"/><rect x="${x}" y="8" width="${w}" height="124" rx="6" fill="#23253A" stroke="${C.woodDark}" stroke-width="4"/>${inner}`);
  const bar = (x, y = 116, w = 40) => `<rect x="${x - w / 2}" y="${y}" width="${w}" height="7" rx="3.5" fill="${C.felt}"/><rect x="${x - 6}" y="${y}" width="12" height="7" fill="${C.blue}"/>`;
  const orb = (x, y, c = '#fff') => `<circle cx="${x}" cy="${y}" r="5" fill="${c}"/>`;
  const trail = (d) => `<path d="${d}" fill="none" stroke="#fff" stroke-width="2" stroke-dasharray="2 6" stroke-linecap="round" opacity=".8"/>`;
  const gift = (x, y, inner) => `<circle cx="${x}" cy="${y}" r="13" fill="${C.yellow}" stroke="#b67f00" stroke-width="2"/><g stroke="${C.ink}" stroke-width="2.6" fill="none" stroke-linecap="round" stroke-linejoin="round">${inner}</g>`;
  const pits = [0, 1, 2, 3].map((i) => 12 + i * 76);
  A.smashbricks = pick([
    () => svg(320, 140, `<rect width="320" height="140" rx="14" fill="${C.felt}"/>${pits.map((x, i) => `<rect x="${x}" y="18" width="68" height="104" rx="5" fill="#23253A" stroke="${BR[(i + 3) % 4]}" stroke-width="3"/>${bricks(x + 4, 28, 3, 4, [8 + i, 5], 15)}${bar(x + 34, 108, 24)}${orb(x + 24 + i * 6, 80)}`).join('')}`),
    () => pit(bricks(88, 18, 3, 6) + bar(160) + orb(160, 108) + arrow(148, 128, 112, 128, C.yellow) + arrow(172, 128, 208, 128, C.yellow)),
    () => pit(bricks(88, 18, 3, 6) + bar(160, 116, 60) + trail('M136 112L104 60') + trail('M160 112V60') + trail('M184 112L216 60') + orb(160, 108)),
    () => pit(bricks(88, 18, 4, 6, [18, 19, 13, 20]) + T(120, 78, '10', 13, '#fff') + T(150, 88, '11', 13, '#fff') + T(182, 78, '12', 13, '#fff') + bar(160) + orb(134, 100)),
    () => pit(bricks(88, 18, 2, 6) + gift(110, 72, '<path d="M103 72h14M106 69l-3 3 3 3M114 69l3 3-3 3"/>') + gift(142, 72, '<circle cx="142" cy="68" r="2"/><circle cx="138" cy="76" r="2"/><circle cx="146" cy="76" r="2"/>') + gift(176, 72, '<circle cx="176" cy="72" r="7"/><path d="M176 68v4l3 2"/>') + gift(210, 72, '<path d="M210 79V66M205 71l5-6 5 6"/>') + bar(160)),
    () => pit(`<g fill="#A4AFC8">${[0, 1, 2, 3, 5].map((i) => `<rect x="${89 + i * 24}" y="19" width="22" height="9" rx="2"/>`).join('')}</g>` + bricks(88, 29, 3, 6) + arrow(66, 23, 84, 23, C.red) + bar(160) + orb(180, 90)),
    () => pit(bricks(88, 18, 2, 6, [7, 8]) + bar(128) + orb(196, 126) + trail('M170 84L194 120') + [0, 1, 2].map((i) => `<circle cx="${252 + i * 22}" cy="40" r="8" fill="${i < 2 ? '#fff' : 'none'}" stroke="${C.ink}" stroke-width="2"/>`).join('')),
  ]);

  // Bowling: a lane seen from above, the pins at the far end, the swipe that rolls the ball and the scorecard marks
  const lane = (inner) => felt(`<rect x="124" y="12" width="72" height="116" rx="4" fill="#d9a964"/><rect x="116" y="12" width="8" height="116" fill="#3b3f46"/><rect x="196" y="12" width="8" height="116" fill="#3b3f46"/>${inner}`, 140);
  const rack = (n = 10, cx = 160, y0 = 24) => { const pts = [[0, 0], [-6, 8], [6, 8], [-12, 16], [0, 16], [12, 16], [-18, 24], [-6, 24], [6, 24], [18, 24]].slice(0, n); return pts.map(([dx, dy]) => `<ellipse cx="${cx + dx}" cy="${y0 + 24 - dy}" rx="2.6" ry="3.4" fill="#fff" stroke="#6b7280" stroke-width=".6"/>`).join(''); };
  A.bowling = pick([
    () => lane(rack() + '<circle cx="160" cy="112" r="6" fill="#1D4ED8"/>' + T(262, 70, 'Ten frames', 11, C.ink) + T(262, 86, 'two balls each', 9, C.ink)),
    () => lane(rack() + '<circle cx="160" cy="112" r="6" fill="#1D4ED8"/>' + arrow(160, 112, 160, 134) + T(262, 70, 'Pull back,', 11, C.ink) + T(262, 86, 'then let go', 11, C.ink)),
    () => felt(T(160, 40, 'X   /   7', 30, C.ink) + T(160, 82, 'Strike: 10 + next two balls', 11, C.ink) + T(160, 100, 'Spare: 10 + next ball', 11, C.ink), 130),
    () => lane(rack() + '<path d="M150 112 C 140 80, 150 60, 166 44" fill="none" stroke="#D8351A" stroke-width="2.5" stroke-dasharray="4 3"/><circle cx="150" cy="112" r="6" fill="#1D4ED8"/>' + T(262, 70, 'Slide Curve', 11, C.ink) + T(262, 86, 'to bend it', 11, C.ink)),
    () => felt(T(160, 50, '🎳', 30) + T(160, 90, 'Highest total wins', 12, C.ink) + T(160, 108, 'a tie shares the win', 10, C.ink), 130),
  ]);

  // Resource Isles: a few hexes of land on the sea, a settlement, a road and a city in the seat colours
  const hexPts = (cx, cy, r = 22) => Array.from({ length: 6 }, (_, k) => { const a = ((60 * k + 30) * Math.PI) / 180; return `${(cx + r * Math.cos(a)).toFixed(1)},${(cy + r * Math.sin(a)).toFixed(1)}`; }).join(' ');
  const hexAt = (cx, cy, fill) => `<polygon points="${hexPts(cx, cy)}" fill="${fill}" stroke="#fff8e7" stroke-width="2"/>`;
  const island = () => hexAt(120, 60, '#3f7d3a') + hexAt(154, 80, '#e9b949') + hexAt(120, 100, '#a7d26a') + hexAt(154, 120, '#9aa3ab');
  A.resourceisles = pick([
    () => felt(island() + '<circle cx="120" cy="38" r="6" fill="#1D4ED8"/>' + T(160, 150, 'Settle on a corner of two lands', 10, C.ink), 170),
    () => felt(island() + '<line x1="120" y1="38" x2="154" y2="58" stroke="#E23A1E" stroke-width="5" stroke-linecap="round"/>' + T(160, 150, 'Roads join your settlements', 10, C.ink), 170),
    () => felt(island() + '<rect x="148" y="70" width="12" height="12" rx="2" fill="#ea580c"/>' + T(160, 150, '🌾 Cities score two points', 10, C.ink), 170),
    // card 3: build costs, a road between two settlements
    () => felt(island() + '<line x1="120" y1="38" x2="154" y2="58" stroke="#E23A1E" stroke-width="5" stroke-linecap="round"/><circle cx="120" cy="38" r="6" fill="#1D4ED8"/><circle cx="154" cy="58" r="6" fill="#1D4ED8"/>' + T(160, 150, 'Road: wood + brick', 11, C.ink), 170),
    // card 4: development cards, bought with sheep, wheat and stone
    () => felt(fan([['?', C.ink], ['?', C.ink], ['?', C.ink]], 60, 46) + T(160, 150, 'Buy: 🐑 🌾 🪨', 11, C.ink), 170),
    // card 5: three knights give the largest army
    () => felt(fan([['⚔️', C.ink], ['⚔️', C.ink], ['⚔️', C.ink]], 60, 46) + T(160, 150, 'Three knights: largest army +2', 11, C.ink), 170),
    // card 6: bank trade, four cards for one
    () => felt(card(96, 62, '4', C.ink, { sub: 'same' }) + arrow(128, 62, 186, 62) + card(218, 62, '1', C.ink, { sub: 'any' }) + T(160, 150, 'Bank trade: four for one', 11, C.ink), 170),
    // card 7: the bank's stock of 19 of each kind
    () => felt(T(160, 62, '🏦  19 of each', 20, C.ink) + T(160, 150, 'Short bank: nobody gets that kind', 11, C.mint), 170),
    // card 8: what scores points
    () => felt([['Settlement', '1'], ['City', '2'], ['Longest road', '2'], ['Largest army', '2'], ['Victory card', '1']].map(([a, b], k) => T(120, 34 + k * 18, a, 12, C.ink) + T(214, 34 + k * 18, b, 12, C.gold)).join('') + T(160, 150, 'First to the points target', 11, C.mint), 170),
  ]);

  A.gofish = pick([
    () => felt(fan([pc('7', 's'), pc('7', 'h'), pc('3', 'c'), pc('J', 'd'), pc('9', 's')], 66, 44)),
    () => felt(T(160, 55, 'Ask for 7s', 20, C.ink) + arrow(110, 90, 210, 90)),
    () => felt(T(160, 65, '🐟', 48, C.ink)),
    () => felt(fan([pc('7', 's'), pc('7', 'h'), pc('7', 'd'), pc('7', 'c')], 66, 44) + T(160, 20, '📚 7s complete!', 12, C.gold)),
    () => felt(T(160, 65, 'sit out', 22, C.ink)),
    () => felt(T(160, 65, '🏆', 44, C.ink)),
  ]);
  const CC = { r: '#E23A1E', b: '#3b82f6', g: '#22c55e', y: '#eab308' };
  const cc = (x, face, k, rot = 0) => card(x, 65, face, '#fff', { bg: CC[k], rot, w: 44, h: 62 });
  const kit = (names) => felt(names.map((n, k) => `<image href="/pieces/kit/act-${n}.webp" x="${160 - names.length * 30 + k * 60}" y="37" width="56" height="56"/>`).join(''));
  A.colorclash = pick([
    () => felt(cc(100, '7', 'r', -6) + cc(160, '2', 'b') + cc(220, '9', 'g', 6)),
    () => felt(cc(120, '5', 'r') + arrow(150, 65, 175, 65) + cc(210, '8', 'r')),
    () => felt(cc(100, '⊘', 'g') + cc(160, '⇄', 'b') + cc(220, '+2', 'y')),
    () => felt(T(160, 65, 'One card left!', 16, C.ink)),
    () => felt(T(160, 55, 'winner scores other hands', 18, C.ink) + T(160, 85, 'highest total wins', 14, C.mint)),
    () => felt(cc(100, '+2', 'y') + cc(160, '+2', 'r') + arrow(188, 65, 212, 65) + T(252, 65, 'draw 4', 20, C.ink)),
    () => felt(cc(90, '3', 'b', -4) + cc(130, '8', 'y') + cc(170, '5', 'g') + arrow(198, 65, 220, 65) + cc(252, '4', 'r')),
    () => kit(['freeze', 'clear', 'swap', 'take10', 'hunt']),
    () => felt(T(160, 65, 'no cards left', 20, C.ink)),
    () => felt(T(160, 65, '🏆', 44, C.ink)),
  ]);
  const tens = (n) => ['s', 'h', 'c', 'd'].slice(0, n).map((s) => pc('10', s));
  A.mindicoat = pick([
    () => felt(fan([pc('A', 's'), pc('K', 's'), pc('Q', 's'), pc('J', 's'), pc('10', 's')], 66, 52)),
    () => felt(fan(tens(4), 66, 56)),
    () => felt(fan([pc('K', 'h'), pc('10', 'h'), pc('4', 'h'), pc('A', 'h')], 66, 56) + T(160, 20, 'the ace wins the ten', 13, C.ink)),
    () => felt(card(120, 65, '♠', C.ink, { sub: 'trump', w: 52, h: 70 }) + T(222, 65, 'cannot follow', 13, C.ink)),
    () => felt(T(160, 65, '3 tens beat 1', 24, C.ink)),
    () => felt(T(160, 40, 'hand 1', 18, C.ink) + T(160, 66, 'mindicoat 2', 18, C.ink) + T(160, 92, 'whitewash 3', 18, C.ink)),
  ]);
  const wx = (names) => felt(names.map((n, k) => `<image href="/pieces/weather/${n}.webp" x="${160 - names.length * 38 + k * 76}" y="30" width="72" height="72"/>`).join(''));
  A.wildweather = pick([
    () => felt(card(100, 65, '7', '#16182b', { bg: '#f9b915' }) + card(145, 65, '2', '#fff', { bg: '#1d5fd8' }) + card(190, 65, '9', '#fff', { bg: '#0c7a4f' }) + card(235, 65, '4', '#fff', { bg: '#b92f78' })),
    () => felt(card(120, 65, '5', '#fff', { bg: '#1d5fd8' }) + arrow(150, 65, 175, 65) + card(210, 65, '5', '#fff', { bg: '#b92f78' })),
    () => wx(['detour', 'trade', 'pour', 'parcel']),
    () => wx(['forecast', 'burst']),
    () => wx(['umbrella']),
    () => wx(['storm', 'tornado', 'rainbow']),
    () => felt(T(160, 65, 'lowest total wins', 22, C.ink)),
  ]);
  A.stagerummy = pick([
    () => felt(T(160, 65, 'Stage 1 → 10', 26, C.ink)),
    () => felt(card(60, 65, '8', '#E23A1E', { sub: '●', w: 34, h: 48 }) + card(98, 65, '8', C.ink, { sub: '■', w: 34, h: 48 }) + card(136, 65, '8', C.ink, { sub: '▲', w: 34, h: 48 }) + [4, 5, 6, 7].map((n, k) => card(190 + k * 34, 65, n, '#fff', { bg: C.blue, w: 34, h: 48 })).join('') + T(98, 108, 'set', 12, C.mint) + T(253, 108, 'run', 12, C.mint), 130),
    () => felt(T(160, 50, 'draw one', 18, C.ink) + T(160, 82, 'discard one', 18, C.gold)),
    () => felt(card(160, 65, '⊘', '#fff', { bg: C.red, w: 48, h: 66 })),
    () => felt(T(160, 65, 'out of cards = out!', 20, C.ink)),
    () => felt(T(160, 65, '10 stages', 24, C.ink)),
    () => felt(T(160, 65, '🏆', 44, C.ink)),
  ]);
  const penRows = (rows, hand, extra = '') => felt(rows.map((row, r) => row.map((n, c) => card(46 + c * 34, 22 + r * 26, n, C.ink, { w: 30, h: 22 })).join('')).join('') + hand.map((h, k) => card(230 + (k % 2) * 40, 40 + Math.floor(k / 2) * 52, h[0], h[1], { w: 34, h: 46 })).join('') + extra, 130);
  A.penaltyrows = pick([
    () => felt(T(160, 65, 'fewest 💣 wins', 22, C.ink)),
    () => penRows([[12, 15], [31], [48, 50], [77, 80]], [[23, C.ink], [58, C.ink], [64, C.ink]]),
    () => penRows([[12, 15, 19], [31], [48, 50], [77, 80, 83]], [[23, C.ink]], arrow(176, 52, 214, 52)),
    () => felt(card(120, 65, '4', C.ink) + T(210, 65, 'fits no row: take one', 12, C.gold)),
    () => felt(T(160, 65, '6th card takes the row', 18, C.ink)),
    () => felt(T(160, 65, '🏆', 44, C.ink)),
    null, // card 6 (the scoring and pace options) has a real picture
    // card 7: the bomb marker next to a row, showing odd or even
    () => penRows([[12, 15], [31], [48, 50], [77, 80]], [], '<circle cx="19" cy="48" r="11" fill="' + C.gold + '"/>' + T(19, 48, 'odd', 7, C.ink) + T(262, 22, 'Parity bomb', 12, C.gold)),
    () => felt(card(120, 65, '26', '#16182b', { bg: '#ffc93c', w: 44, h: 62 }) + T(214, 65, '3 points off', 20, C.ink)),
  ]);
  A.hiddenminers = pick([
    () => felt(T(160, 65, '⛏️  🕳️', 38, C.ink)),
    () => svg(320, 130, `<rect x="6" y="6" width="308" height="118" rx="20" fill="#3b2a1d"/>${[0, 1, 2, 3, 4].map((c) => `<rect x="${44 + c * 46}" y="42" width="40" height="46" rx="6" fill="${c === 4 ? C.gold : '#7c5a3a'}"/>`).join('')}${T(266, 65, '🪙', 26, C.ink)}`),
    () => felt(fan([['⛏️', C.ink], ['🔭', C.ink], ['💥', C.red]], 66, 56)),
    () => felt(T(160, 65, '⛏️ ✖ broken', 22, C.ink)),
    () => felt(T(160, 65, '3 rounds', 26, C.ink)),
    () => felt(T(160, 65, 'move log', 24, C.ink)),
    () => felt(T(160, 65, '🏆', 44, C.ink)),
  ]);
  const clueTiles = (own) => svg(320, 150, `<rect x="30" y="8" width="260" height="134" rx="16" fill="${C.felt}"/>${own.map((o, i) => { const x = 42 + (i % 5) * 48, y = 20 + Math.floor(i / 5) * 40; return `<rect x="${x}" y="${y}" width="44" height="32" rx="5" fill="${[C.blue, C.red, '#d8c6a8', C.dark, C.paper][o]}"/>${o === 0 ? `<circle cx="${x + 22}" cy="${y + 16}" r="7" fill="#fff"/>` : o === 1 ? `<path d="M${x + 22} ${y + 8}l9 16h-18z" fill="#fff"/>` : o === 3 ? T(x + 22, y + 17, '✕', 18, C.yellow) : o === 4 ? `<rect x="${x + 9}" y="${y + 14}" width="26" height="4" rx="2" fill="${C.dark}"/>` : ''}`; }).join('')}`);
  A.secretclues = pick([
    () => clueTiles([4, 4, 0, 4, 4, 1, 4, 4, 0, 4, 4, 4, 1, 4, 4]),
    () => clueTiles([0, 1, 2, 0, 1, 2, 0, 3, 1, 0, 1, 0, 2, 0, 1]),
    () => felt(T(160, 65, 'OCEAN 3', 30, C.blue)),
    () => clueTiles([4, 4, 0, 4, 4, 4, 0, 4, 4, 4, 4, 4, 0, 4, 4]),
    () => clueTiles([4, 2, 0, 4, 4, 4, 0, 4, 1, 4, 4, 4, 4, 4, 4]),
    () => clueTiles([0, 0, 0, 4, 0, 4, 0, 3, 4, 0, 0, 4, 0, 4, 4]),
    () => felt(T(160, 65, 'best of 3', 28, C.ink)),
    () => felt(T(160, 65, '?', 60, C.red)),
  ]);
  const slip = (lines) => svg(320, 150, `<rect x="60" y="6" width="200" height="138" rx="8" fill="#fffdf6"/><path d="M82 6v138" stroke="#ef8f8f" stroke-width="2"/>${lines.map((l, i) => `<path d="M92 ${38 + i * 32}h154" stroke="#a9cbeb" stroke-width="2"/><text x="94" y="${32 + i * 32}" font-size="18" fill="${C.blue}" font-family="system-ui,sans-serif" font-weight="600">${l}</text>`).join('')}`);
  A.placeanimal = pick([
    () => slip(['Bella', 'Berlin', 'Bear', 'Bucket']),
    () => felt(T(160, 65, 'Stop!', 40, C.red)),
    () => slip(['Bella', 'Berlin', 'Bzzzt ✕', 'Bucket']),
    () => slip(['Bella  10', 'Berlin  5', 'Bear  5', '–  0']),
    () => felt(T(160, 65, '1.  2.  3.', 30, C.ink)),
    () => slip(['Bread', 'Baker', 'Boots', 'Blender']),
  ]);
  A.propertyrivals = pick([
    () => svg(320, 150, `<rect x="30" y="8" width="260" height="134" rx="14" fill="${C.felt}"/>${[0, 1, 2, 3, 4, 5, 6, 7].map((i) => `<rect x="${42 + i * 30}" y="16" width="26" height="26" rx="4" fill="${[C.red, C.blue, C.green, C.yellow][i % 4]}"/><rect x="${42 + i * 30}" y="108" width="26" height="26" rx="4" fill="${[C.blue, C.yellow, C.red, C.green][i % 4]}"/>`).join('')}${T(160, 75, '🎲', 36, C.ink)}`),
    () => felt(T(160, 50, 'Buy it', 22, C.ink) + T(160, 86, 'others pay you rent', 14, C.mint)),
    () => felt(T(160, 65, '🏠 → 🏨', 32, C.ink)),
    () => felt(card(110, 65, '❓', C.ink, { bg: C.gold }) + card(210, 65, '💰', C.ink, { bg: C.paper })),
    () => felt(T(160, 65, 'mortgage for cash', 20, C.ink)),
    () => felt(T(160, 65, '💸 → 💀', 26, C.ink)),
  ]);
  // Real-footage pictures (public/howto/<game>/<card>.jpg, listed in howto/index.js) replace the drawn picture wherever one exists.
  const photoOf = (game, i) => (((window.CardTable.howtoImages || {})[game] || []).includes(i)
    ? `<img class="ht-photo" src="/howto/${game}/${i}.jpg" alt="" width="390" height="693" loading="lazy" decoding="async">` : '');
  // Falling Blocks: a block dropped where it fits, a full row clearing, and garbage sent to a rival's well
  const FB = { x0: 115, y0: 10, cell: 9 };
  const fbCell = (c, r, col, op = 1) => `<rect x="${FB.x0 + c * FB.cell}" y="${FB.y0 + r * FB.cell}" width="${FB.cell - 2}" height="${FB.cell - 2}" rx="2" fill="${col}" opacity="${op}"/>`;
  const fbWell = (inner) => `<rect x="${FB.x0 - 3}" y="${FB.y0 - 3}" width="${10 * FB.cell + 4}" height="${10 * FB.cell + 4}" rx="4" fill="none" stroke="#fff" stroke-opacity=".35" stroke-width="2"/>${inner}`;
  const fbPics = [

    () => felt(fbWell([[3, 0], [4, 0], [5, 0], [4, 1]].map(([c, r]) => fbCell(c, r, '#7A4FCF')).join('') + [[3, 8], [4, 8], [5, 8], [4, 9]].map(([c, r]) => fbCell(c, r, '#7A4FCF', 0.3)).join('') + T(160, 116, 'Drop a block where it fits', 10, C.ink))),
    () => felt(fbWell([0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((c) => fbCell(c, 9, '#0F8A5A')).join('') + [0, 1].map((c) => fbCell(c, 8, '#F6B100')).join('') + T(160, 116, 'A full row clears', 10, C.ink))),
    () => felt(fbWell([0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((c) => (c === 5 ? '' : fbCell(c, 9, '#6b7080'))).join('') + T(160, 116, 'Two rows at once send garbage', 10, C.ink))),
  ];
  // a stack that has reached the top of the well: grey rows up to the top, with the top row marked red
  const fbTop = () => felt(fbWell([0, 1, 2, 3].flatMap((r) => [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((c) => (c === 4 && r === 0 ? '' : fbCell(c, r, '#6b7080')))).join('') + [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((c) => (c === 4 ? '' : fbCell(c, 0, '#E23A1E', 0.9))).join('') + T(160, 116, 'Stack at the top: out', 10, C.ink)));
  // one picture per rule card, in card order (null: the photograph only)
  // the last card: bots fall at the same speed as the player's well
  const fbBots = () => felt(fbWell([[4, 1], [5, 1], [4, 2], [5, 2]].map(([c, r]) => fbCell(c, r, '#F6B100')).join('') + [1, 2, 3, 4].map((c) => fbCell(c, 8, '#7A4FCF')).join('') + T(160, 116, 'Bots fall at your speed', 10, C.ink)));
  A.fallingblocks = pick([fbPics[0], fbPics[1], fbPics[0], null, fbPics[0], null, fbPics[2], fbPics[1], fbTop, fbBots]);
  for (const game of Object.keys(window.CardTable.howtoImages || {})) {
    const drawn = A[game];
    A[game] = (i, g) => photoOf(game, i) || (drawn ? drawn(i, g) : '');
  }
})();
