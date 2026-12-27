'use strict';
/**
 * The picture a chat shows for a shared table or game link: public/share/<game>.jpg (1200 x 630), one for each game, made from the
 * game's piece, its name and its line. Run it after a new game, a new piece or a changed line:
 *   NODE_PATH=<dir with playwright> TV_CHROME=<chromium path> node scripts/brand/share-cards.js [game ids]
 */
const fs = require('fs');
const path = require('path');
const games = require('../../games');

const PUB = path.join(__dirname, '../../public');
const data = (file, type) => `data:${type};base64,${fs.readFileSync(path.join(PUB, file)).toString('base64')}`;
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
const FONT = data('fonts/jost.woff2', 'font/woff2'), LOCKUP = data('brand/lockup-horizontal-on-dark.svg', 'image/svg+xml');

const card = (g) => `<!doctype html><style>
@font-face { font-family: Jost; font-weight: 100 900; src: url(${FONT}); }
body { margin: 0; width: 1200px; height: 630px; box-sizing: border-box; position: relative; overflow: hidden; background: #2D5A47; color: #FBF4E2; font-family: Jost; }
.lockup { position: absolute; left: 60px; top: 54px; height: 64px; }
.words { position: absolute; left: 64px; bottom: 56px; width: 540px; }
h1 { margin: 0 0 14px; color: #fff; font-weight: 600; font-size: ${g.name.length > 9 ? 74 : 92}px; line-height: 1; letter-spacing: -.03em; }
p { margin: 0; font-weight: 500; font-size: 31px; line-height: 1.28; }
.top { position: absolute; right: -70px; top: 250px; width: 640px; height: 300px; border-radius: 50%; background: #EDC38F; box-shadow: 0 26px 0 #9A6A38; }
.piece { position: absolute; right: 40px; top: 40px; width: 440px; height: 440px; object-fit: contain; }
</style><img class="lockup" src="${LOCKUP}"><div class="top"></div><img class="piece" src="${data(`pieces/${g.id}.webp`, 'image/webp')}"><div class="words"><h1>${esc(g.name)}</h1><p>${esc(g.blurb || g.tagline)}</p></div>`;

(async () => {
  const { chromium } = require('playwright');
  const browser = await chromium.launch(process.env.TV_CHROME ? { executablePath: process.env.TV_CHROME } : {});
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
  const only = process.argv.slice(2), list = games.list().filter((g) => !only.length || only.includes(g.id));
  for (const g of list) {
    await page.setContent(card(g));
    await page.evaluate(async () => { await document.fonts.load('600 80px Jost'); await Promise.all([...document.images].map((i) => i.decode())); });
    await page.screenshot({ path: path.join(PUB, 'share', `${g.id}.jpg`), type: 'jpeg', quality: 86 });
  }
  await browser.close();
  console.log(`share pictures written: ${list.length}`);
})().catch((e) => { console.error(e); process.exit(1); });
