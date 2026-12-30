'use strict';
/**
 * The voice-over of the promo videos: one short, excited line for each scene (docs/PROMO.md).
 * The voice is Kokoro (Apache 2.0), an open model that runs on this computer: no account, no key, and the videos may be used commercially.
 *   npm run promo:voice-setup     once: puts Python packages and the model (about 350 MB) in .promo-voice/, which git ignores
 */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');

const HOME = process.env.TV_PROMO_VOICE || path.join(__dirname, '../../.promo-voice');
const PYTHON = path.join(HOME, 'venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
const PACKAGES = ['kokoro-onnx==0.7.0', 'soundfile==0.14.0'];
const FILES = [ // pinned: a file that is not exactly this one is refused
  ['kokoro-v1.0.onnx', '7d5df8ecf7d4b1878015a32686053fd0eebe2bc377234608764cc0ef3636a6c5'],
  ['voices-v1.0.bin', 'bca610b8308e8d99f32e6fe4197e7ec01679264efed0cac9140fe9c29f1fbf7d'],
];
const FROM = 'https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/';
const VOICES = { male: 'am_fenrir', female: 'af_heart' };

/** What is said. A game's line must fit a scene of three seconds; the exclamation marks are what makes the voice excited. */
const SAY = {
  pieces: 'Thirty-three games! One box! This... is Tableverse!',
  names: 'And there is so much more! Which one will you play first?',
  dress: 'Dress up your player. A crown? A wizard hat? Oh, you look amazing!',
  list: 'Plan a game night. Run a tournament. No friends online? Bots fill the seats!',
  end: 'Your friends. Your games. One table! Play Tableverse, dot com!',
  bowling: 'Bowl a strike, and watch those pins fly!', wizard: 'Call your tricks. Dare to get it right?', pool: 'Line it up, take your shot, and sink the eight!', colorclash: 'Match it, stack it, clash it!',
  darts: 'Steady hand... one hundred and eighty!', archery: 'Mind the wind, and find the gold!', smashbricks: 'Keep it up, and smash that wall!',
  ludo: 'Race them home, in Ludo!', cuppong: 'Land the last cup! Oh yes!', carrom: 'Flick the striker, and clear the board!', wildweather: 'Hold on tight, ride the storm!', poker: 'Hold your nerve, at Poker!', chess: 'Think ahead, and take the king!',
  mindicoat: 'Two teams, four tens. Catch them all!', snakesladders: 'Up the ladder! Oh no, mind the snake!', fourinarow: 'Drop it in, and get four in a row!', bingo: 'One more number, and shout Bingo!', gofish: 'Got any sevens? Go fish!',
  resourceisles: 'Build your roads, and settle the isles!', propertyrivals: 'Buy it, build it, own the city!', secretclues: 'One word. Can your team crack it?', placeanimal: 'Place! Animal! Thing! Think fast!', twentynine: 'Bid. Bluff. Win!',
  themind: 'No talking. Just feel the moment!', penaltyrows: 'Pick a card, and dodge the penalty!', stagerummy: 'Ten stages. Can you finish first?', hiddenminers: 'Dig for gold, and trust nobody!', sudoku: 'Fill the grid, before they do!',
  dotsboxes: 'One little line, and the box is yours!', seabattle: 'Aim, fire, and sink the fleet!', fallingblocks: 'Turn it, drop it, clear the rows!', memorymatch: 'Where was that frog? Find the pair!', tictactoe: 'Three in a row. Easy? Try nine boards!',
};

const sha = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const ready = () => fs.existsSync(PYTHON) && FILES.every(([f]) => fs.existsSync(path.join(HOME, f)));

async function setup() {
  fs.mkdirSync(HOME, { recursive: true });
  if (!fs.existsSync(PYTHON)) execFileSync(process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3'), ['-m', 'venv', path.join(HOME, 'venv')], { stdio: 'inherit' });
  execFileSync(PYTHON, ['-m', 'pip', 'install', '--quiet', '--disable-pip-version-check', ...PACKAGES], { stdio: 'inherit' });
  for (const [name, sum] of FILES) {
    const file = path.join(HOME, name);
    if (fs.existsSync(file) && sha(file) === sum) continue;
    console.log(`Downloading ${name}`);
    const r = await fetch(FROM + name);
    if (!r.ok) throw new Error(`${name}: the download answered ${r.status}`);
    fs.writeFileSync(file + '.part', Buffer.from(await r.arrayBuffer()));
    if (sha(file + '.part') !== sum) { fs.rmSync(file + '.part'); throw new Error(`${name} is not the file we expected, so it was not kept`); }
    fs.renameSync(file + '.part', file);
  }
  console.log(`The voice is ready in ${HOME}`);
}

/** Which line is said when: [{ say, at, end }], in seconds. words: lines that replace SAY, by scene kind or game id. */
function lines(scenes, words = {}) {
  const out = []; let at = 0;
  for (const s of scenes) {
    const key = s.kind === 'play' ? s.game : s.kind, say = words[key] || s.say || SAY[key];
    if (say) out.push({ say, at: at + (s.kind === 'end' || !at ? 0.15 : 0.4), end: at + s.len - 0.05 });
    at += s.len;
  }
  return out;
}

/** Speaks over a finished video: the music dips under each line. Returns the new file. */
function speak(video, scenes, who, { words, work }) {
  if (!VOICES[who]) throw new Error(`--voice is ${Object.keys(VOICES).join(', ')} or both`);
  if (!ready()) throw new Error('The voice is not set up yet. Run once: npm run promo:voice-setup');
  const plan = path.join(work, `say-${who}.json`), sound = path.join(work, `say-${who}.wav`), file = video.replace(/\.mp4$/, `-voice-${who}.mp4`);
  fs.writeFileSync(plan, JSON.stringify({ voice: VOICES[who], seconds: scenes.reduce((n, s) => n + s.len, 0), model: FILES.map(([f]) => path.join(HOME, f)), lines: lines(scenes, words) }));
  execFileSync(PYTHON, [path.join(__dirname, 'say.py'), plan, sound], { stdio: ['ignore', 'inherit', 'inherit'] });
  const mix = '[1:a]aresample=44100,pan=stereo|c0=c0|c1=c0,highpass=f=80,acompressor=threshold=0.09:ratio=3:attack=5:release=90:makeup=2.2,equalizer=f=3500:t=q:w=1:g=2.5,asplit[v][k];'
    + '[0:a]volume=0.62[m];[m][k]sidechaincompress=threshold=0.03:ratio=7:attack=25:release=380[d];[d][v]amix=inputs=2:normalize=0,loudnorm=I=-15:TP=-1.2:LRA=9,aresample=44100[a]';
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', video, '-i', sound, '-filter_complex', mix, '-map', '0:v', '-map', '[a]', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', file]);
  return file;
}

module.exports = { SAY, VOICES, lines, speak, setup, ready };
if (require.main === module) setup().catch((e) => { console.error(e.message); process.exit(1); });
