'use strict';
/**
 * Retakes every how-to-play picture (public/howto/<game>/<card>.jpg) with scripts/howto-shot.js, then rewrites the index.
 * Run it after a change to how the tables look:  node scripts/howto-all.js [gameId ...]      (needs Playwright, as the UI tests do)
 *
 * SHOTS lists, for each game, how many engine moves are played before the picture of each card, in card order.
 * 'over' plays to the end of the game and leaves out the result sheet. An object adds flags for howto-shot.js.
 */
const { execFile, execFileSync } = require('node:child_process');
const path = require('node:path');

const solo = (steps) => ({ steps, seats: 1 });
const SHOTS = {
  bingo: [0, { steps: 14, opts: { autoMark: true } }, { steps: 16, opts: { autoMark: true, board: true } }, { steps: 14, opts: { autoMark: true, pattern: 'cross' } }, { steps: 12, opts: { autoMark: true, cards: '2' } }, 'over', { steps: 12, seats: 8, opts: { autoMark: true } }],
  bowling: [0, 1, 3, 8, 'over'],
  carrom: [0, 1, 4, 8, 12, 16],
  chess: [0, 8, 20, 34, 44, { steps: 30, opts: { clock: '5+0' } }],
  colorclash: [0, 5, 11, 17, 24, 32],
  darts: [0, 1, 4, { steps: 32, seed: 4 }, { steps: 12, opts: { out: 'double' } }, { steps: 16, opts: { game: 'clock' } }, { steps: 15, seats: 4, opts: { game: 'high' } }, { steps: 'over', seed: 2 }],
  archery: [{ steps: 4, seats: 3 }, 0, { steps: 14, opts: { wind: 'strong' } }, 5, { steps: 'over', seed: 2 }, { steps: 14, seats: 4, opts: { mode: 'last' } }],
  smashbricks: [{ steps: 170, seats: 4 }, { steps: 0, seats: 1 }, { steps: 60, seats: 1 }, { steps: 260, seats: 1 }, { steps: 420, seats: 2 }, { steps: 640, seats: 3 }, { steps: 900, seats: 2 }],
  cuppong: [0, 1, 4, 7, 10, 'over'],
  dotsboxes: [0, 14, 22, 'over', 27],
  fallingblocks: [{ steps: 900, seats: 2, seed: 1 }, { steps: 800, seats: 1, opts: { goal: 'rows40' } }, { steps: 400, seats: 2, seed: 4, act: 'right,turn' }, { steps: 1200, seats: 2, seed: 5, act: 'hold,drop-current,drop-current' }, { steps: 1000, seats: 2, seed: 6, act: 'drop-current' },
    { steps: 520, seats: 1, opts: { speed: 'clock' } }, { steps: 2823, seats: 2, seed: 2 }, { steps: 2262, seats: 2, seed: 5 }, { steps: 700, seats: 2, seed: 1, act: Array(18).fill('drop-current').join() }, { steps: 1800, seats: 4, seed: 1 }],
  fourinarow: [0, 'over', 10, { steps: 12, opts: { pop: true } }, { steps: 30, opts: { match: '3' } }],
  gofish: [0, 6, 13, 24, 34, 'over'],
  hiddenminers: [0, 8, 14, 20, 28, 34, { steps: 24, opts: { mine: 'long' } }, { steps: 12, opts: { saboteurs: 'secret' } }, 40, 4],
  secretclues: [0, { steps: 4, seed: 5 }, { steps: 4, seed: 6 }, { steps: 47, seed: 1 }, { steps: 61, seed: 13 }, { steps: 71, seed: 2 }, { steps: 35, seed: 1 }, { steps: 29, seed: 5 }],
  placeanimal: [4, { steps: 61, seed: 1 }, { steps: 39, seed: 1 }, { steps: 41, seed: 1 }, { steps: 43, seed: 1 }, 'over', { steps: 5, seed: 1, opts: { boxes: 'day' } }],
  ludo: [4, 24, 60, 110, 170, { steps: 40, opts: { start: 'two' } }, { steps: 200, opts: { teams: true } }],
  memorymatch: [0, solo(6), 9, 16, 'over', { steps: 22, opts: { mode: 'triples', set: 'nature' } }, { steps: 14, opts: { mode: 'swap', set: 'pawns', size: '4x6' } }],
  mindicoat: [0, { steps: 27, seed: 4 }, { steps: 11, seed: 1 }, { steps: 17, seed: 4 }, { steps: 100, seed: 5 }, { steps: 52, seed: 5 }],
  penaltyrows: [0, 4, 16, 24, 32, 44, 52, 60],
  poker: [0, 2, 8, 14, 22, 30, 38],
  pool: [0, 1, 3, 6, 9, 15],
  propertyrivals: [0, 12, 40, 70, 110, 160],
  resourceisles: [0, 8, 24, 40, 60, 80, 100, 130, 170],
  seabattle: [0, 12, 40, 60, { steps: 16, opts: { fire: 'salvo' } }, { steps: 44, seed: 4, opts: { scout: true } }, 90],
  snakesladders: [0, 14, 24, 36, { steps: 24, opts: { board: 'garden' } }, { steps: 30, opts: { power: true } }, 52],
  stagerummy: [0, 14, 24, 36, 48, 66, 90],
  sudoku: [0, solo(8), { steps: 30, seats: 1, act: [[0, [2, 6]], [1, [2, 6, 7]], [2, [4, 7]], [3, [1, 4]], [4, [1, 8]], [5, [8, 9]]].map(([n, vs]) => ({ type: 'notes', nth: n, vs })) }, { steps: 14, seats: 1, act: [{ type: 'bot', wrong: true }] },
    { steps: 20, seats: 3, act: [{ type: 'bot' }] }, { steps: 12, seats: 1, act: 'hint' }, solo(48), { steps: 26, seats: 4, opts: { mode: 'together' } }, { steps: 60, seats: 5 }],
  themind: [0, 3, 4, 5, 12, 14],
  tictactoe: [0, 'over', { steps: 'over', seed: 1 }, { steps: 26, opts: { boards: 'nine' } }, { steps: 14, opts: { match: '3' } }],
  twentynine: [0, 6, 14, 24, 32, 44, 60],
  wildweather: [0, 14, { steps: 20, seed: 2 }, { steps: 19, seed: 5 }, { steps: 2, seed: 4 }, { steps: 52, seed: 1 }, { steps: 47, seed: 4 }, { steps: 45, seed: 2 }],
  wizard: [0, 9, 19, 34, 62],
};

const want = process.argv.slice(2);
const jobs = Object.entries(SHOTS).filter(([id]) => !want.length || want.includes(id)).flatMap(([id, cards]) => cards.map((c, i) => {
  const { steps, seats, seed = 3, opts = {}, act } = typeof c === 'object' ? c : { steps: c };
  return [id, String(steps === 'over' ? 5000 : steps), path.join(__dirname, '..', 'public', 'howto', id, `${i}.jpg`), String(seed),
    ...(steps === 'over' ? ['--no-sheet'] : []), ...(seats ? [`--seats=${seats}`] : []), ...(act ? [`--act=${typeof act === 'string' ? act : JSON.stringify(act)}`] : []), ...Object.entries(opts).map(([k, v]) => `--opt.${k}=${v}`)];
}));
let failed = 0;
const next = () => new Promise((done) => {
  const job = jobs.shift();
  if (!job) return done();
  execFile(process.execPath, [path.join(__dirname, 'howto-shot.js'), ...job], (err, out, errOut) => {
    if (err) { failed++; console.error(errOut.trim()); } else console.log(out.trim().replace(/ -> .*\/howto\//, ' -> '));
    next().then(done);
  });
});
Promise.all(Array.from({ length: Number(process.env.JOBS) || 6 }, next)).then(() => {
  execFileSync(process.execPath, [path.join(__dirname, 'howto-index.js')], { stdio: 'inherit' });
  if (failed) { console.error(`${failed} pictures failed`); process.exit(1); }
});
