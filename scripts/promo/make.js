#!/usr/bin/env node
'use strict';
/**
 * Makes promo videos from the real games, with pictures and sound, ready for Instagram, TikTok or YouTube (docs/PROMO.md).
 *   npm run promo                          the big one: every game, the players, what else there is
 *   npm run promo -- --part 2               the second of three films (1, 2, 3 or all): ten other games, another opening
 *   npm run promo -- --game bowling        eleven seconds about one game (several: --game bowling,carrom)
 *   npm run promo -- --all                 one for every game
 *   npm run promo -- --voice male          also with a voice-over (male, female or both); first once: npm run promo:voice-setup
 *   options: --say <lines.json> (your own words, {"bowling": "..."})   --format vertical|square      --out <folder> (default: promo)      --fps 30
 * Needs Playwright (as the browser tests do) and ffmpeg.
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { serve, loadPlaywright, sessionOk } = require('../../tests/ui/harness');
const { film } = require('./film');
const { wav, BEAT } = require('./music');
const { VOICES, speak, ready } = require('./voice');
const { poster } = require('./pictures');
const games = require('../../games');

const FORMATS = { vertical: 1920, square: 1080 };
const LINES = { // a few words for the video; a game without its own line uses its name
  darts: 'Steady your hand', archery: 'Find the gold', smashbricks: 'Smash the wall',
  bowling: 'Bowl a strike', carrom: 'Flick the striker', wizard: 'Call your tricks', colorclash: 'Clash of colours', ludo: 'Race them home', poker: 'Hold your nerve', chess: 'Take the king', pool: 'Sink the eight', cuppong: 'Land the last cup',
  wildweather: 'Ride the storm', mindicoat: 'Catch the tens', snakesladders: 'Mind the snakes', fourinarow: 'Get four in a row', bingo: 'Shout bingo', gofish: 'Go fish', resourceisles: 'Settle the isles', propertyrivals: 'Own the city', secretclues: 'Give a good clue', placeanimal: 'Think fast',
  twentynine: 'Bid. Bluff. Win.', themind: 'No talking', penaltyrows: 'Dodge the bombs', stagerummy: 'Ten stages', hiddenminers: 'Trust nobody', sudoku: 'Fill the grid', dotsboxes: 'Close the box', seabattle: 'Sink the fleet', fallingblocks: 'Clear the rows', memorymatch: 'Find the pair', tictactoe: 'Three in a row',
};
const GROUNDS = ['red', 'sky', 'navy', 'butter', 'plum', 'pink', 'lagoon', 'walnut'];
const PALETTE = 'baize';
/** Who can play it, in a few words: "2 to 8 players". */
const facts = (id) => { const { min, max, step = 1 } = games.get(id).seats; return max === 1 ? 'For one player' : min === max ? `${min} players` : step > 1 ? `${min}, ${min + step} or ${max} players` : min === 1 ? `1 to ${max} players` : max - min === 1 ? `${min} or ${max} players` : `${min} to ${max} players`; };

const has = (id) => games.list().some((g) => g.id === id);
/** Lengths are in beats, so every scene ends on the music. */
const play = (id, beats, i) => ({ kind: 'play', game: id, len: beats * BEAT, words: LINES[id] || games.get(id).name, ground: GROUNDS[i % GROUNDS.length] });
/** Three films of about a minute, eleven games each, so together they show every game being played: [game, beats]. */
const PARTS = {
  1: [['bowling', 7], ['wizard', 6], ['pool', 8], ['colorclash', 6], ['ludo', 6], ['cuppong', 6], ['darts', 6], ['carrom', 7], ['wildweather', 5], ['poker', 5], ['chess', 6]],
  2: [['snakesladders', 7], ['fallingblocks', 6], ['seabattle', 6], ['mindicoat', 6], ['memorymatch', 6], ['archery', 7], ['resourceisles', 6], ['gofish', 6], ['fourinarow', 6], ['hiddenminers', 6], ['secretclues', 6]],
  3: [['propertyrivals', 7], ['bingo', 6], ['twentynine', 6], ['dotsboxes', 6], ['stagerummy', 6], ['smashbricks', 6], ['themind', 6], ['penaltyrows', 7], ['sudoku', 6], ['placeanimal', 6], ['tictactoe', 6]],
};
const LOOKS = [['🦊', 'catears', 'wear-sweater'], ['🐸', 'cowboy', 'wear-sash'], ['🦄', 'crown', 'wear-cape'], ['🐼', 'chef', 'wear-apron'], ['🧙', 'wizard', 'wear-robe']];
/** The big one, in three parts; each has its own opening, its own eleven games and its own last words. The scenes stay long enough to read the words and follow a move or two. */
function overview(part = 1) {
  const list = games.list().map(({ id, name }) => ({ id, name })), first = ['bowling', 'chess', 'ludo', 'poker', 'carrom'], mine = PARTS[part].filter(([id]) => has(id));
  const names = { kind: 'names', len: 9 * BEAT, words: `All ${list.length} games`, ground: 'lagoon', games: [...list].sort((a, b) => a.name.localeCompare(b.name)) };
  const rows = (...r) => ({ kind: 'list', len: 10 * BEAT, each: 2 * BEAT, ground: 'navy', rows: r });
  const open = {
    1: { kind: 'pieces', len: 7 * BEAT, games: [...first, ...list.map((g) => g.id).filter((id) => !first.includes(id))] },
    2: { kind: 'arrive', len: 8 * BEAT, each: 0.75 * BEAT, ground: 'baize', looks: LOOKS, say: 'Hey, you made it! Welcome to Tableverse! Come on, grab a seat!' },
    3: { kind: 'deal', len: 8 * BEAT, each: 0.4 * BEAT, words: 'What shall<br>we play?', ground: 'plum', games: mine.map(([id]) => list.find((g) => g.id === id)), say: 'Game night! What shall we play? Welcome to Tableverse!' },
  }[part];
  const more = {
    1: [names, { kind: 'dress', len: 10 * BEAT, each: 2 * BEAT, words: 'Dress your player', ground: 'butter', looks: LOOKS },
      { ...rows(['/badges/host-1.webp', 'Plan a game night'], ['/badges/cup-1.webp', 'Run a tournament'], ['/pieces/coin.webp', 'A game of the day'], ['/pieces/die5.webp', 'Bots fill the seats']), words: 'Bring everyone' }],
    2: [{ ...names, say: 'And that is not all! There are thirty-three in the box. Which one is yours?' },
      { ...rows(['/pieces/sudoku.webp', 'A puzzle every day'], ['/pieces/coin.webp', 'A game of the day'], ['/badges/cup-1.webp', 'Badges to win'], ['/pieces/pawn-crown-yel.webp', 'New looks to wear']), words: 'New every day', say: 'A new puzzle every day! Badges to win, coins to earn, and new looks to wear!' }],
    3: [{ ...names, say: 'Thirty-three games! One box! How many can you win?' },
      { ...rows(['/badges/host-1.webp', 'Plan a game night'], ['/pieces/ludo.webp', 'Bring your friends'], ['/pieces/die5.webp', 'Or play the bots'], ['/badges/cup-1.webp', 'Take the cup']), words: 'Your game night', say: 'Pick a night, bring your friends, or play the bots. And then, take the cup!' }],
  }[part];
  const last = { 1: {}, 2: { say: 'Your seat is waiting! Play Tableverse, dot com!' }, 3: { say: 'So, whose turn is it? Yours! Play Tableverse, dot com!' } }[part];
  return [open, ...mine.map(([id, beats], i) => play(id, beats, i + (part - 1) * 3)), ...more, { kind: 'end', len: 7 * BEAT, ground: 'baize', ...last }];
}
const oneGame = (id, i) => [{ ...play(id, 11, i), words: LINES[id] || games.get(id).name, sub: `${facts(id)}, free in your browser` }, { kind: 'end', len: 7 * BEAT, ground: 'baize' }];

async function make(name, scenes, { format, out, fps, browser, url, work }) {
  const height = FORMATS[format], total = scenes.reduce((n, s) => n + s.len, 0), dir = path.join(work, name); fs.mkdirSync(path.join(dir, 'frames'), { recursive: true });
  const plays = scenes.filter((s) => s.kind === 'play');
  await Promise.all(plays.map(async (s) => { s.film = `${name}/film/${s.game}`; s.fps = fps; s.frames = await film(browser, url, s.game, { seconds: s.len, fps, dir: path.join(work, s.film), scale: 840 / 390, palette: PALETTE }); }));
  const cues = []; let at = 0;
  for (const s of scenes) {
    if (at) cues.push({ at: at - 0.3, kind: 'swish' });
    if (s.kind === 'pieces') s.games.forEach((_, i) => cues.push({ at: 0.01 + i * (s.len - 1.8) / s.games.length, kind: 'knock', n: i % 12 }));
    if (s.kind === 'arrive' || s.kind === 'deal') (s.looks || s.games).forEach((_, i) => cues.push({ at: 0.15 + i * s.each + (s.kind === 'deal' ? 0.4 : 0.6), kind: 'knock', n: 2 + i }));
    if (s.kind === 'play') cues.push({ at: at + 0.45, kind: 'knock', n: 2 });
    if (s.kind === 'dress' || s.kind === 'list') for (let k = 0; k < s.len / s.each - 0.01 && k < (s.rows || s.looks).length; k++) cues.push({ at: at + k * s.each + 0.25, kind: 'knock', n: 4 + k * 2 });
    if (s.kind === 'end') { [0, 1, 2, 3].forEach((k) => cues.push({ at: at + (0.25 + k * 0.15) * 1.6, kind: 'knock', n: k * 3 })); cues.push({ at: at + 0.75 * 1.6, kind: 'chime' }); }
    at += s.len;
  }
  fs.writeFileSync(path.join(dir, 'sound.wav'), wav(total, cues, { calmFrom: total - scenes[scenes.length - 1].len }));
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
  const cover = file.replace(/\.mp4$/, '-cover.jpg'), one = scenes[0].kind === 'play' && format === 'vertical' ? scenes[0] : null;
  if (one) await poster(browser, url, { size: [1080, height], shot: path.join(work, one.film, `${String(Math.floor(one.frames * 0.6)).padStart(5, '0')}.jpg`), words: one.words, sub: facts(one.game), ground: one.ground, piece: one.game, top: 26, site: true, out: cover }); // inside the middle part that a profile page shows
  else fs.copyFileSync(path.join(dir, 'frames', `${String(Math.round((scenes[0].kind === 'play' ? 1.5 : scenes[0].len - 0.6) * fps)).padStart(5, '0')}.jpg`), cover);
  return file;
}

async function main(argv = process.argv.slice(2)) {
  const opt = (k, d) => { const i = argv.indexOf('--' + k); return i < 0 ? d : argv[i + 1]; };
  const format = opt('format', 'vertical'), fps = Number(opt('fps', 30)), out = path.resolve(opt('out', 'promo'));
  if (!FORMATS[format]) throw new Error('--format is vertical or square');
  const ids = argv.includes('--all') ? games.list().map((g) => g.id) : String(opt('game', '')).split(',').filter(Boolean);
  for (const id of ids) if (!has(id)) throw new Error(`There is no game called "${id}". The games: ${games.list().map((g) => g.id).join(', ')}`);
  const voice = opt('voice', ''), voices = voice === 'both' ? Object.keys(VOICES) : voice ? [voice] : [], words = opt('say', '') ? JSON.parse(fs.readFileSync(opt('say'), 'utf8')) : {};
  if (argv.includes('--voice') && !(voices.length && voices.every((v) => VOICES[v]))) throw new Error(`--voice is ${Object.keys(VOICES).join(', ')} or both`);
  if (voices.length && !ready()) throw new Error('The voice is not set up yet. Run once: npm run promo:voice-setup');
  const part = opt('part', '1'), parts = part === 'all' ? Object.keys(PARTS) : [String(part)];
  if (!parts.every((p) => PARTS[p])) throw new Error('--part is 1, 2, 3 or all');
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'tv-promo-'));
  const { server, url } = await serve({ 'GET /api/auth/session': () => sessionOk(), 'GET /api/auth/csrf': () => ({ csrfToken: 'x' }) });
  const browser = await loadPlaywright().chromium.launch(process.env.TV_CHROME ? { executablePath: process.env.TV_CHROME } : {});
  try {
    const jobs = ids.length ? ids.map((id, i) => [id, oneGame(id, i)]) : parts.map((p) => [p === '1' ? 'overview' : `overview-${p}`, overview(Number(p))]);
    for (const [name, scenes] of jobs) {
      const video = await make(name, scenes, { format, out, fps, browser, url, work }); console.log(video);
      for (const who of voices) console.log(speak(video, scenes, who, { words, work }));
    }
  } finally { await browser.close(); server.close(); fs.rmSync(work, { recursive: true, force: true }); }
}
module.exports = { PARTS, overview, oneGame, LINES, GROUNDS, facts };
if (require.main === module) main().then(() => process.exit(0), (e) => { console.error(e.message); process.exit(1); });
