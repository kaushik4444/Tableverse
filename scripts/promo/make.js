#!/usr/bin/env node
'use strict';
/**
 * Makes promo videos from the real games, with pictures and sound, ready for Instagram, TikTok or YouTube (docs/PROMO.md).
 *   npm run promo                          the big one: every game, the players, what else there is
 *   npm run promo -- --game bowling        ten seconds about one game (several: --game bowling,carrom)
 *   npm run promo -- --all                 one for every game
 *   options: --format vertical|square      --out <folder> (default: promo)      --fps 30
 * Needs Playwright (as the browser tests do) and ffmpeg.
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { serve, loadPlaywright, sessionOk } = require('../../tests/ui/harness');
const { film } = require('./film');
const { wav } = require('./music');
const games = require('../../games');

const FORMATS = { vertical: 1920, square: 1080 };
const LINES = { // a few words for the video; a game without its own line uses its name
  bowling: 'Bowl a strike', carrom: 'Flick the striker', wizard: 'Call your tricks', colorclash: 'Clash of colours', ludo: 'Race them home', poker: 'Hold your nerve', chess: 'Take the king', pool: 'Sink the eight', cuppong: 'Land the last cup',
  wildweather: 'Weather the storm', mindicoat: 'Catch the tens', snakesladders: 'Mind the snakes', fourinarow: 'Get four in a row', bingo: 'Shout bingo', gofish: 'Go fish', resourceisles: 'Settle the isles', propertyrivals: 'Own the city', secretclues: 'Give a good clue', placeanimal: 'Think fast',
  twentynine: 'Bid. Bluff. Win.', themind: 'No talking', penaltyrows: 'Dodge the bombs', stagerummy: 'Ten stages', hiddenminers: 'Trust nobody', sudoku: 'Fill the grid', dotsboxes: 'Close the box', seabattle: 'Sink the fleet', fallingblocks: 'Clear the rows', memorymatch: 'Find the pair', tictactoe: 'Three in a row',
};
const GROUNDS = ['red', 'sky', 'navy', 'butter', 'plum', 'pink', 'lagoon', 'walnut'];
const PALETTE = 'baize';

const has = (id) => games.list().some((g) => g.id === id);
const play = (id, len, i) => ({ kind: 'play', game: id, len, words: LINES[id] || games.get(id).name, ground: GROUNDS[i % GROUNDS.length] });
/** The big one. The games in it are the ones that look best in two seconds; new ones join when they exist. */
function overview() {
  const list = games.list().map((g) => g.id), first = ['bowling', 'chess', 'ludo', 'poker', 'carrom'];
  const show = [['bowling', 2.5], ['wizard', 1.5], ['pool', 2.5], ['colorclash', 1.5], ['ludo', 1.5], ['cuppong', 2], ['carrom', 2], ['wildweather', 1.5], ['poker', 1.5], ['chess', 1.5]].filter(([id]) => has(id));
  return [
    { kind: 'pieces', len: 3, games: [...first, ...list.filter((id) => !first.includes(id))] },
    ...show.map(([id, len], i) => play(id, len, i)),
    { kind: 'dress', len: 2.5, each: 0.5, words: 'Dress your player', ground: 'butter', looks: [['🦊', 'catears', 'wear-sweater'], ['🐸', 'cowboy', 'wear-sash'], ['🦄', 'crown', 'wear-cape'], ['🐼', 'chef', 'wear-apron'], ['🧙', 'wizard', 'wear-robe']] },
    { kind: 'list', len: 3, each: 0.5, words: 'Bring everyone', ground: 'navy', rows: [['/badges/host-1.webp', 'Plan a game night'], ['/badges/cup-1.webp', 'Run a tournament'], ['/pieces/coin.webp', 'A game of the day'], ['/pieces/die5.webp', 'Bots fill the seats']] },
    { kind: 'end', len: 3.5, ground: 'baize' },
  ];
}
const oneGame = (id, i) => [{ ...play(id, 6, i), words: LINES[id] || games.get(id).name }, { kind: 'end', len: 3.5, ground: 'baize' }];

async function make(name, scenes, { format, out, fps, browser, url, work }) {
  const height = FORMATS[format], total = scenes.reduce((n, s) => n + s.len, 0), dir = path.join(work, name); fs.mkdirSync(path.join(dir, 'frames'), { recursive: true });
  const plays = scenes.filter((s) => s.kind === 'play');
  await Promise.all(plays.map(async (s) => { s.film = `${name}/film/${s.game}`; s.fps = fps; s.frames = await film(browser, url, s.game, { seconds: s.len, fps, dir: path.join(work, s.film), scale: 840 / 390, palette: PALETTE }); }));
  const cues = []; let at = 0;
  for (const s of scenes) {
    if (at) cues.push({ at: at - 0.2, kind: 'swish' });
    if (s.kind === 'pieces') s.games.forEach((_, i) => cues.push({ at: 0.01 + i * (s.len - 1.35) / s.games.length, kind: 'knock', n: i % 12 }));
    if (s.kind === 'play') cues.push({ at: at + 0.3, kind: 'knock', n: 2 });
    if (s.kind === 'dress' || s.kind === 'list') for (let k = 0; k < s.len / s.each - 0.01 && k < (s.rows || s.looks).length; k++) cues.push({ at: at + k * s.each + 0.25, kind: 'knock', n: 4 + k * 2 });
    if (s.kind === 'end') { [0, 1, 2, 3].forEach((k) => cues.push({ at: at + 0.25 + k * 0.15, kind: 'knock', n: k * 3 })); cues.push({ at: at + 0.75, kind: 'chime' }); }
    at += s.len;
  }
  fs.writeFileSync(path.join(dir, 'sound.wav'), wav(total, cues, { calmFrom: total - 3.5 }));
  const frames = Math.round(total * fps), hands = Math.min(6, Math.max(2, os.cpus().length >> 2));
  await Promise.all(Array.from({ length: hands }, async (_, h) => {
    const page = await browser.newPage({ viewport: { width: 1080, height } });
    await page.route('**/stage', (r) => r.fulfill({ contentType: 'text/html', body: fs.readFileSync(path.join(__dirname, 'stage.html'), 'utf8') }));
    await page.route('**/film/**', (r) => r.fulfill({ contentType: 'image/jpeg', body: fs.readFileSync(path.join(work, decodeURIComponent(new URL(r.request().url()).pathname).replace(/^\/film\//, ''))) }));
    await page.goto(url + '/stage'); await page.evaluate((p) => window.build(p), { height, scenes });
    for (let f = Math.floor(frames * h / hands); f < Math.floor(frames * (h + 1) / hands); f++) { await page.evaluate((t) => window.seek(t), f / fps); await page.screenshot({ path: path.join(dir, 'frames', `${String(f).padStart(5, '0')}.jpg`), type: 'jpeg', quality: 94 }); }
    await page.close();
  }));
  fs.mkdirSync(out, { recursive: true });
  const file = path.join(out, `tableverse-${name}-${format}.mp4`);
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(fps), '-i', path.join(dir, 'frames/%05d.jpg'), '-i', path.join(dir, 'sound.wav'), '-vf', 'scale=in_range=pc:out_range=tv:out_color_matrix=bt709,format=yuv420p', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709',
    '-c:v', 'libx264', '-preset', 'medium', '-crf', '17', '-af', 'loudnorm=I=-15:TP=-1.2:LRA=9', '-c:a', 'aac', '-b:a', '192k', '-ar', '44100', '-movflags', '+faststart', '-shortest', file]);
  fs.copyFileSync(path.join(dir, 'frames', `${String(Math.round((scenes[0].kind === 'pieces' ? 2.4 : 1.2) * fps)).padStart(5, '0')}.jpg`), file.replace(/\.mp4$/, '-cover.jpg'));
  return file;
}

async function main(argv = process.argv.slice(2)) {
  const opt = (k, d) => { const i = argv.indexOf('--' + k); return i < 0 ? d : argv[i + 1]; };
  const format = opt('format', 'vertical'), fps = Number(opt('fps', 30)), out = path.resolve(opt('out', 'promo'));
  if (!FORMATS[format]) throw new Error('--format is vertical or square');
  const ids = argv.includes('--all') ? games.list().map((g) => g.id) : String(opt('game', '')).split(',').filter(Boolean);
  for (const id of ids) if (!has(id)) throw new Error(`There is no game called "${id}". The games: ${games.list().map((g) => g.id).join(', ')}`);
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'tv-promo-'));
  const { server, url } = await serve({ 'GET /api/auth/session': () => sessionOk(), 'GET /api/auth/csrf': () => ({ csrfToken: 'x' }) });
  const browser = await loadPlaywright().chromium.launch(process.env.TV_CHROME ? { executablePath: process.env.TV_CHROME } : {});
  try {
    const jobs = ids.length ? ids.map((id, i) => [id, oneGame(id, i)]) : [['overview', overview()]];
    for (const [name, scenes] of jobs) console.log(await make(name, scenes, { format, out, fps, browser, url, work }));
  } finally { await browser.close(); server.close(); fs.rmSync(work, { recursive: true, force: true }); }
}
module.exports = { overview, oneGame, LINES };
if (require.main === module) main().then(() => process.exit(0), (e) => { console.error(e.message); process.exit(1); });
