#!/usr/bin/env node
'use strict';
/**
 * Still pictures from the real games: posts, stories, video covers, and everything the app stores ask for (docs/PROMO.md).
 *   npm run promo:pictures                             a post and a story for every game
 *   npm run promo:pictures -- --game ludo,chess        only these games
 *   npm run promo:pictures -- --store                  the store pictures into store/ (Google Play and the App Store)
 *   options: --out <folder> (default: promo/pictures, or store)
 * Needs Playwright, as the browser tests do. No picture is drawn by hand or bought: the real engines play and the real tables are photographed.
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { serve, scriptedPage, welcome, loadPlaywright, sessionOk } = require('../../tests/ui/harness');
const { film } = require('./film');
const games = require('../../games');
const { C, mark } = require('../brand/build-brand');

/** width x height in pixels */
const SIZES = { post: [1080, 1350], story: [1080, 1920], cover: [1080, 1920] };
const STORE = {
  'google-play/phone': { size: [1080, 1920], limit: 8, view: [390, 760] },
  'google-play/tablet': { size: [1440, 2560], limit: 8, view: [800, 1280] },
  'app-store/iphone-6.9': { size: [1320, 2868], limit: 10, view: [390, 844] },
  'app-store/ipad-13': { size: [2064, 2752], limit: 10, view: [820, 1000] },
};
/** What the store pictures show, in order. No poker: a store reads chips on the first pictures as gambling. */
const SHOTS = [
  { home: true, words: 'Your friends.<br>Your games.<br>One table.', ground: 'baize' },
  { game: 'ludo', words: 'Race them home', ground: 'red' },
  { game: 'wizard', words: 'Call your tricks', ground: 'navy' },
  { game: 'bowling', words: 'Bowl a strike', ground: 'sky' },
  { game: 'carrom', words: 'Flick the striker', ground: 'butter' },
  { game: 'colorclash', words: 'Clash of colours', ground: 'plum' },
  { game: 'chess', words: 'Take the king', ground: 'lagoon' },
  { game: 'seabattle', words: 'Sink the fleet', ground: 'pink' },
];
const FEATURE = [1024, 500];

/** Photographs what a poster shows. Returns the file. */
async function photograph(browser, url, what, { view, dir, scale }) {
  const [width, height] = view;
  if (!what.home) { await film(browser, url, what.game, { seconds: 3, dir, still: true, width, height, scale }); return path.join(dir, 'still.png'); }
  fs.mkdirSync(dir, { recursive: true });
  const { page, ctx } = await scriptedPage(browser, { viewport: { width, height }, scale, messages: [welcome({ id: 'me', name: 'Maya', games: games.list() })] });
  await page.goto(url + '/'); await page.waitForSelector('#gameGrid'); await page.waitForLoadState('networkidle'); await page.waitForTimeout(1200);
  const file = path.join(dir, 'still.png'); await page.screenshot({ path: file }); await ctx.close();
  return file;
}

/** One finished picture. `shot` is a file made by photograph(). JPEG for posts, PNG without transparency for the stores. */
async function poster(browser, url, { size: [width, height], shot, out, ...o }) {
  const page = await browser.newPage({ viewport: { width, height } });
  await page.route('**/poster', (r) => r.fulfill({ contentType: 'text/html', body: fs.readFileSync(path.join(__dirname, 'poster.html'), 'utf8') }));
  await page.route('**/shot.png', (r) => r.fulfill({ contentType: 'image/png', body: fs.readFileSync(shot) }));
  await page.goto(url + '/poster');
  const ink = ['sky', 'butter', 'pink'].includes(o.ground) ? C.night : C.cream;
  await page.evaluate((p) => window.draw(p), { ...o, shot: '/shot.png', mark: mark(ink) });
  fs.mkdirSync(path.dirname(out), { recursive: true });
  await page.screenshot(out.endsWith('.jpg') ? { path: out, type: 'jpeg', quality: 93 } : { path: out });
  await page.close();
  return out;
}

/** Runs the jobs a few at a time. */
async function each(list, hands, fn) { const queue = [...list]; await Promise.all(Array.from({ length: hands }, async () => { while (queue.length) await fn(queue.shift()); })); }
const HANDS = () => Math.min(5, Math.max(2, os.cpus().length >> 2));

async function main(argv = process.argv.slice(2)) {
  const { LINES, GROUNDS, facts } = require('./make');
  const opt = (k, d) => { const i = argv.indexOf('--' + k); return i < 0 ? d : argv[i + 1]; };
  const store = argv.includes('--store'), out = path.resolve(opt('out', store ? 'store' : 'promo/pictures')), list = games.list();
  const ids = String(opt('game', '')).split(',').filter(Boolean);
  for (const id of ids) if (!list.some((g) => g.id === id)) throw new Error(`There is no game called "${id}". The games: ${list.map((g) => g.id).join(', ')}`);
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'tv-pictures-'));
  const { server, url } = await serve({ 'GET /api/auth/session': () => sessionOk({ player: { id: 'me', display_name: 'Maya', username: 'maya', avatar: '🦊' } }), 'GET /api/auth/csrf': () => ({ csrfToken: 'x' }), 'GET /api/games': () => ({ ok: true, games: list }) });
  const browser = await loadPlaywright().chromium.launch(process.env.TV_CHROME ? { executablePath: process.env.TV_CHROME } : {});
  try {
    if (store) {
      const jobs = Object.entries(STORE).flatMap(([folder, s]) => SHOTS.slice(0, s.limit).map((what, i) => ({ folder, s, what, i })));
      await each(jobs, HANDS(), async ({ folder, s, what, i }) => {
        const pad = s.view[0] > 600, pw = 78;
        const shot = await photograph(browser, url, what, { view: s.view, dir: path.join(work, folder, String(i)), scale: Math.min(3, (s.size[0] * pw) / 100 / s.view[0]) });
        console.log(await poster(browser, url, { size: s.size, shot, out: path.join(out, folder, `${i + 1}-${what.home ? 'home' : what.game}.png`), words: what.words, ground: what.ground, piece: what.home ? '' : what.game, pw, round: pad ? 4 : 8, big: pad ? 9 : what.home ? 11.4 : 12.6, top: pad ? 5 : 8 }));
      });
      console.log(await poster(browser, url, { size: FEATURE, out: path.join(out, 'google-play/feature-graphic.png'), wide: true, words: 'Your friends.<br>Your games.<br>One table.', ground: 'baize', shot: '' }));
      fs.copyFileSync(path.join(__dirname, '../../public/icon-512.png'), path.join(out, 'google-play/icon-512.png'));
      return;
    }
    const chosen = ids.length ? ids : list.map((g) => g.id);
    await each(chosen, HANDS(), async (id) => {
      const i = list.findIndex((g) => g.id === id), look = { words: LINES[id] || games.get(id).name, sub: facts(id), ground: GROUNDS[i % GROUNDS.length], piece: id };
      const shot = await photograph(browser, url, { game: id }, { view: [390, 760], dir: path.join(work, id), scale: 2.2 });
      for (const kind of ['post', 'story']) console.log(await poster(browser, url, { ...look, size: SIZES[kind], shot, site: true, top: kind === 'story' ? 21 : 5, pw: kind === 'story' ? 74 : 60, big: kind === 'story' ? 12.6 : 10.4, out: path.join(out, `${id}-${kind}.jpg`) })); // a story keeps its top free for the app's own bar
    });
  } finally { await browser.close(); server.close(); fs.rmSync(work, { recursive: true, force: true }); }
}
module.exports = { SIZES, STORE, SHOTS, FEATURE, poster, photograph };
if (require.main === module) main().then(() => process.exit(0), (e) => { console.error(e.message); process.exit(1); });
