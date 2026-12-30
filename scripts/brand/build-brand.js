'use strict';
/**
 * Tableverse brand build. Writes every logo, icon, favicon, share card, Android launcher icon and splash from one source.
 *
 *   node scripts/brand/build-brand.js            SVGs only (no dependencies)
 *   node scripts/brand/build-brand.js --png      also the PNG/ICO exports (needs `playwright` resolvable, e.g. `npm i -g playwright`;
 *                                                set TV_CHROME to a Chromium binary if Playwright's own browser is missing)
 *
 * The mark is "Your Seat": a round table from above with four seats, and yours in yellow. The same drawing is
 * in public/app.js (MARK), public/index.html and scripts/promo/stage.html; tests/brand-assets.test.js keeps them equal. The wordmark is Jost 600, outlined
 * (wordmark.json), so no font is loaded.
 */
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const PUB = path.join(ROOT, 'public');
const RES = path.join(ROOT, 'android', 'app', 'src', 'main', 'res');
const WORD = require('./wordmark.json');

const C = { baize: '#2D5A47', green: '#1F6B4C', cream: '#FBF4E2', yellow: '#F9C846', red: '#D8351A', beech: '#EDC38F', edge: '#9A6A38', ink: '#16182B', paper: '#FFFFFF' };

/** The four seats on a 100 x 100 grid: each is a curved bar that follows the round table, with round ends. */
const TOP = 'M27.93 8.5A47 47 0 0 1 72.07 8.5A7 7 0 0 1 65.49 20.86A33 33 0 0 0 34.51 20.86A7 7 0 0 1 27.93 8.5Z'; const RIGHT = 'M91.5 27.93A47 47 0 0 1 91.5 72.07A7 7 0 0 1 79.14 65.49A33 33 0 0 0 79.14 34.51A7 7 0 0 1 91.5 27.93Z'; const LEFT = 'M8.5 72.07A47 47 0 0 1 8.5 27.93A7 7 0 0 1 20.86 34.51A33 33 0 0 0 20.86 65.49A7 7 0 0 1 8.5 72.07Z'; const YOU = 'M72.07 91.5A47 47 0 0 1 27.93 91.5A7 7 0 0 1 34.51 79.14A33 33 0 0 0 65.49 79.14A7 7 0 0 1 72.07 91.5Z';
/** What lies on the table: a card, and a die beside it. */
const things = (white, red) => `<g transform="translate(43 48) rotate(-14)"><rect ${white} x="-11" y="-15" width="22" height="30" rx="4.4"/><circle ${red} cx="-3" cy="-4" r="4.6"/></g><g transform="translate(60 58) rotate(12)"><rect ${red} x="-9.25" y="-9.25" width="18.5" height="18.5" rx="4.4"/><circle ${white} cx="-4.6" cy="-4.6" r="2.1"/><circle ${white} cx="0" cy="0" r="2.1"/><circle ${white} cx="4.6" cy="4.6" r="2.1"/></g>`;
/** "Your Seat": the table from above, three seats, and yours at the bottom in its own colour. */
function mark(seats, you = C.yellow) {
  return `<path d="${TOP}${RIGHT}${LEFT}" fill="${seats}"/><path d="${YOU}" fill="${you}"/><circle cx="50" cy="50" r="28.5" fill="${C.beech}"/>${things(`fill="${C.paper}"`, `fill="${C.red}"`)}`;
}
/** The one-colour mark: the card is a gap in the table with its spot left standing, the die stands in a gap of its own, and your seat is an outline, so it still reads. */
const mono = (c) => `<path d="${TOP}${RIGHT}${LEFT}" fill="${c}"/><path d="M71.36 90.17A45.5 45.5 0 0 1 28.64 90.17A5.5 5.5 0 0 1 33.8 80.46A34.5 34.5 0 0 0 66.2 80.46A5.5 5.5 0 0 1 71.36 90.17Z" fill="none" stroke="${c}" stroke-width="3"/><mask id="tv-table"><circle cx="50" cy="50" r="28.5" fill="#fff"/><g transform="translate(43 48) rotate(-14)"><rect x="-11" y="-15" width="22" height="30" rx="4.4"/><circle cx="-3" cy="-4" r="4.6" fill="#fff"/></g><g transform="translate(60 58) rotate(12)"><rect x="-11.25" y="-11.25" width="22.5" height="22.5" rx="6.4"/><rect x="-9.25" y="-9.25" width="18.5" height="18.5" rx="4.4" fill="#fff"/><circle cx="-4.6" cy="-4.6" r="2.1"/><circle r="2.1"/><circle cx="4.6" cy="4.6" r="2.1"/></g></mask><rect x="20" y="20" width="60" height="60" fill="${c}" mask="url(#tv-table)"/>`;
/** The wordmark, scaled so its x-height is `xh` units, baseline at y = 0. Returns [svg group, width]. */
function word(fill, xh) {
  const k = xh / WORD.xh;
  return [`<path transform="scale(${+k.toFixed(5)})" d="${WORD.d}" fill="${fill}"/>`, WORD.adv * k];
}
const svg = (w, h, body, label = 'Tableverse') => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${+w.toFixed(1)} ${+h.toFixed(1)}" width="${Math.round(w)}" height="${Math.round(h)}" role="img" aria-label="${label}">${body}</svg>\n`;

/** Horizontal lockup: mark, then the word; the mark is as tall as the word's ascenders plus a little. */
function lockupH(pawn, ink, bg) {
  const [g, ww] = word(ink, 60); const h = 144;
  const W = 124 + ww + 16;
  return svg(W, h, `${bg ? `<rect width="100%" height="100%" fill="${bg}"/>` : ''}<g transform="translate(8 20) scale(1.04)">${pawn}</g><g transform="translate(124 114)">${g}</g>`);
}
function lockupS(pawn, ink, bg) {
  const [g, ww] = word(ink, 60); const W = ww + 40; const H = 330;
  return svg(W, H, `${bg ? `<rect width="100%" height="100%" fill="${bg}"/>` : ''}<g transform="translate(${(W - 200) / 2} 10) scale(2)">${pawn}</g><g transform="translate(20 300)">${g}</g>`);
}
/** App icon: a baize square, the mark at 78% (inside Android's and iOS's safe zones). */
function appIcon({ rounded = true, size = 1024, markScale = 0.86, art = mark(C.cream) } = {}) {
  const m = size * markScale; const o = (size - m) / 2;
  return svg(size, size, `<rect width="${size}" height="${size}" ${rounded ? `rx="${size * 0.225}"` : ''} fill="${C.baize}"/><g transform="translate(${o} ${o}) scale(${m / 100})">${art}</g>`);
}
/** Favicon: the mark fills the square, so it survives 16 px. */
function favicon() {
  return svg(64, 64, `<rect width="64" height="64" rx="14" fill="${C.baize}"/><g transform="translate(4 4) scale(.56)">${mark(C.cream)}</g>`);
}

const files = {
  'brand/symbol.svg': svg(100, 100, mark(C.green)),
  'brand/symbol-on-dark.svg': svg(100, 100, mark(C.cream)),
  'brand/symbol-mono-white.svg': svg(100, 100, mono(C.paper)),
  'brand/symbol-mono-ink.svg': svg(100, 100, mono(C.ink)),
  'brand/app-icon.svg': appIcon(),
  'brand/favicon.svg': favicon(),
  'brand/lockup-horizontal-on-dark.svg': lockupH(mark(C.cream), C.paper),
  'brand/lockup-horizontal-on-light.svg': lockupH(mark(C.green), C.ink),
  'brand/lockup-stacked-on-dark.svg': lockupS(mark(C.cream), C.paper),
  'brand/lockup-stacked-on-light.svg': lockupS(mark(C.green), C.ink),
  'icon.svg': appIcon(),
};
if (require.main === module) { // the promo pictures only borrow mark() from here
  for (const [f, body] of Object.entries(files)) fs.writeFileSync(path.join(PUB, f), body);
  console.log('SVGs written:', Object.keys(files).length);
}

/** The share card (1200 x 630): the table from Home, the name, and one line. */
function shareCard() {
  const hero = 'data:image/webp;base64,' + fs.readFileSync(path.join(PUB, 'pieces', 'hero.webp')).toString('base64');
  const [g] = word(C.cream, 44);
  return svg(1200, 630, `<rect width="1200" height="630" fill="${C.baize}"/><image href="${hero}" x="510" y="40" width="760" height="570"/><g transform="translate(64 268)">${g}</g><g font-family="Jost" font-weight="500" font-size="38" fill="${C.cream}"><text x="66" y="352">Your friends.</text><text x="66" y="400">Your games.</text><text x="66" y="448">One table.</text></g><g transform="translate(62 92) scale(.96)">${mark(C.cream)}</g>`);
}
/** Splash: baize with the mark centred at a fixed share of the short side. */
function splash(w, h, share = 0.42) {
  const m = Math.min(w, h) * share;
  return svg(w, h, `<rect width="${w}" height="${h}" fill="${C.baize}"/><g transform="translate(${(w - m) / 2} ${(h - m) / 2}) scale(${m / 100})">${mark(C.cream)}</g>`);
}

if (process.argv.includes('--png')) {
  (async () => {
    let pw;
    try { pw = require('playwright'); } catch { console.error('playwright is not installed: PNG exports skipped'); process.exit(1); }
    const browser = await pw.chromium.launch(process.env.TV_CHROME ? { executablePath: process.env.TV_CHROME } : {});
    const page = await browser.newPage();
    const fontUrl = 'data:font/woff2;base64,' + fs.readFileSync(path.join(PUB, 'fonts', 'jost.woff2')).toString('base64');
    async function png(body, w, h, out, transparent = false) {
      await page.setViewportSize({ width: w, height: h });
      await page.setContent(`<!doctype html><style>@font-face{font-family:Jost;font-weight:100 900;src:url(${fontUrl})}html,body{margin:0;background:transparent}svg{display:block;width:${w}px;height:${h}px}</style>${body}`);
      await page.evaluate(async () => { await document.fonts.load('500 38px Jost'); await document.fonts.ready; await Promise.all([...document.querySelectorAll('image')].map((i) => i.decode && i.decode().catch(() => {}))); });
      const buf = await page.screenshot({ omitBackground: transparent, clip: { x: 0, y: 0, width: w, height: h } });
      fs.mkdirSync(path.dirname(out), { recursive: true });
      fs.writeFileSync(out, buf);
      return buf;
    }
    const P = (f) => path.join(PUB, f);
    // web icons
    await png(appIcon({ rounded: false, art: mark(C.cream) }), 192, 192, P('icon-192.png'));
    await png(appIcon({ rounded: false, art: mark(C.cream) }), 512, 512, P('icon-512.png'));
    await png(appIcon({ rounded: false, markScale: 0.68, art: mark(C.cream) }), 512, 512, P('icon-maskable-512.png'));
    await png(appIcon({ rounded: false, art: mark(C.cream) }), 180, 180, P('apple-touch-icon.png'));
    for (const n of [180, 512, 1024]) await png(appIcon({ art: mark(C.cream) }), n, n, P(`brand/png/app-icon-${n}.png`), true);
    for (const n of [16, 32, 48, 180, 512]) await png(favicon(), n, n, P(`brand/png/favicon-${n}.png`), true);
    for (const n of [256, 1024]) {
      await png(svg(100, 100, mark(C.cream)), n, n, P(`brand/png/symbol-${n}.png`), true);
      await png(files['brand/symbol-mono-white.svg'], n, n, P(`brand/png/symbol-mono-white-${n}.png`), true);
      await png(files['brand/symbol-mono-ink.svg'], n, n, P(`brand/png/symbol-mono-ink-${n}.png`), true);
    }
    for (const kind of ['horizontal', 'stacked']) for (const tone of ['on-dark', 'on-light']) {
      const s = files[`brand/lockup-${kind}-${tone}.svg`]; const [, vw, vh] = s.match(/viewBox="0 0 ([\d.]+) ([\d.]+)"/).map(Number);
      for (const W of [1200, 2400]) await png(s, W, Math.round(W * vh / vw), P(`brand/png/lockup-${kind}-${tone}-${W}.png`), true);
    }
    // favicon.ico: 16, 32 and 48 px PNGs in one icon file
    const icoParts = [];
    for (const n of [16, 32, 48]) icoParts.push([n, await png(favicon(), n, n, path.join(require('node:os').tmpdir(), `tv-fav-${n}.png`), true)]);
    const head = Buffer.alloc(6 + 16 * icoParts.length); head.writeUInt16LE(0, 0); head.writeUInt16LE(1, 2); head.writeUInt16LE(icoParts.length, 4);
    let off = head.length;
    icoParts.forEach(([n, b], i) => { const e = 6 + i * 16; head.writeUInt8(n, e); head.writeUInt8(n, e + 1); head.writeUInt16LE(1, e + 4); head.writeUInt16LE(32, e + 6); head.writeUInt32LE(b.length, e + 8); head.writeUInt32LE(off, e + 12); off += b.length; });
    fs.writeFileSync(P('favicon.ico'), Buffer.concat([head, ...icoParts.map(([, b]) => b)]));
    // share card
    await png(shareCard(), 1200, 630, P('og-image.png'));
    // Android launcher icons (legacy square + round, and the adaptive foreground on a transparent 108dp canvas)
    const dens = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
    for (const [d, k] of Object.entries(dens)) {
      const n = Math.round(48 * k); const f = Math.round(108 * k);
      await png(appIcon({ size: n, rounded: true, art: mark(C.cream) }), n, n, path.join(RES, `mipmap-${d}`, 'ic_launcher.png'), true);
      await png(svg(n, n, `<circle cx="${n / 2}" cy="${n / 2}" r="${n / 2}" fill="${C.baize}"/><g transform="translate(${n * 0.12} ${n * 0.12}) scale(${n * 0.76 / 100})">${mark(C.cream)}</g>`), n, n, path.join(RES, `mipmap-${d}`, 'ic_launcher_round.png'), true);
      // the adaptive icon's safe zone is the centre 66 of 108 dp: the mark sits inside 68
      await png(svg(f, f, `<g transform="translate(${f * 20 / 108} ${f * 20 / 108}) scale(${f * 68 / 108 / 100})">${mark(C.cream)}</g>`), f, f, path.join(RES, `mipmap-${d}`, 'ic_launcher_foreground.png'), true);
    }
    const port = { mdpi: [320, 480], hdpi: [480, 800], xhdpi: [720, 1280], xxhdpi: [960, 1600], xxxhdpi: [1280, 1920] };
    for (const [d, [w, h]] of Object.entries(port)) {
      await png(splash(w, h), w, h, path.join(RES, `drawable-port-${d}`, 'splash.png'));
      await png(splash(h, w), h, w, path.join(RES, `drawable-land-${d}`, 'splash.png'));
    }
    await png(splash(480, 320), 480, 320, path.join(RES, 'drawable', 'splash.png'));
    // iPhone app: one square icon without rounded corners or transparency, and the picture behind the launch screen (cut to any screen's shape)
    const IOS = path.join(ROOT, 'ios', 'App', 'App', 'Assets.xcassets');
    await png(appIcon({ rounded: false, art: mark(C.cream) }), 1024, 1024, path.join(IOS, 'AppIcon.appiconset', 'AppIcon-512@2x.png'));
    await png(splash(2732, 2732, 0.3), 2732, 2732, path.join(IOS, 'Splash.imageset', 'splash-2732x2732.png'));
    await browser.close();
    console.log('PNG, ICO, iOS and Android exports written');
  })().catch((e) => { console.error(e); process.exit(1); });
}

module.exports = { C, mark, word };
