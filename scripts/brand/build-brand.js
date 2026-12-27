'use strict';
/**
 * Tableverse brand build. Writes every logo, icon, favicon, share card, Android launcher icon and splash from one source.
 *
 *   node scripts/brand/build-brand.js            SVGs only (no dependencies)
 *   node scripts/brand/build-brand.js --png      also the PNG/ICO exports (needs `playwright` resolvable, e.g. `npm i -g playwright`;
 *                                                set TV_CHROME to a Chromium binary if Playwright's own browser is missing)
 *
 * The mark is "Your Seat": a round table from above with four seats, and yours in yellow. Icons, splash screens and the share card use the
 * rendered one (seat.png, next to this file); SVG files, which must stay small and flat, use the drawn one below. The wordmark is Jost 600, outlined
 * (wordmark.json), so no font is loaded.
 */
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const PUB = path.join(ROOT, 'public');
const RES = path.join(ROOT, 'android', 'app', 'src', 'main', 'res');
const WORD = require('./wordmark.json');

const C = { baize: '#2D5A47', green: '#1F6B4C', cream: '#FBF4E2', yellow: '#F9C846', red: '#D8351A', beech: '#EDC38F', edge: '#9A6A38', ink: '#16182B', paper: '#FFFFFF' };
const SEAT = 'data:image/png;base64,' + fs.readFileSync(path.join(__dirname, 'seat.png')).toString('base64');

/** "Your Seat" on a 100 x 100 grid: the table from above, three seats, and yours at the bottom in its own colour. */
function mark(seats, you = C.yellow) {
  return `<g fill="${seats}"><rect x="33" y="3" width="34" height="15" rx="7.5"/><rect x="3" y="33" width="15" height="34" rx="7.5"/><rect x="82" y="33" width="15" height="34" rx="7.5"/></g><rect x="33" y="82" width="34" height="15" rx="7.5" fill="${you}"/><circle cx="50" cy="51.5" r="28.5" fill="${C.edge}"/><circle cx="50" cy="49.5" r="28.5" fill="${C.beech}"/><g transform="rotate(14 50 49.5)"><rect x="40" y="36" width="20" height="27" rx="4" fill="#fff"/><circle cx="50" cy="49.5" r="4.6" fill="${C.red}"/></g>`;
}
/** The one-colour mark: the card is a gap in the table, and your seat is a ring, so it still reads. */
const mono = (c) => `<g fill="${c}"><rect x="33" y="3" width="34" height="15" rx="7.5"/><rect x="3" y="33" width="15" height="34" rx="7.5"/><rect x="82" y="33" width="15" height="34" rx="7.5"/><path fill-rule="evenodd" d="M50 21.500A28.500 28.500 0 1 1 49.990 21.500ZM40 40V59A4 4 0 0 0 44 63H56A4 4 0 0 0 60 59V40A4 4 0 0 0 56 36H44A4 4 0 0 0 40 40Z"/></g><rect x="35.500" y="84.500" width="29" height="10" rx="5" fill="none" stroke="${c}" stroke-width="5"/>`.replace(/(\.\d*?)0+(?=\D)/g, '$1');
/** The rendered mark, for PNG exports. */
const piece = () => `<image href="${SEAT}" width="100" height="100"/>`;
/** The wordmark, scaled so its x-height is `xh` units, baseline at y = 0. Returns [svg group, width]. */
function word(fill, xh) {
  const k = xh / WORD.xh;
  return [`<path transform="scale(${+k.toFixed(5)})" d="${WORD.d}" fill="${fill}"/>`, WORD.adv * k];
}
const svg = (w, h, body, label = 'Tableverse') => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${+w.toFixed(1)} ${+h.toFixed(1)}" width="${Math.round(w)}" height="${Math.round(h)}" role="img" aria-label="${label}">${body}</svg>\n`;

/** Horizontal lockup: mark, then the word; the mark is as tall as the word's ascenders plus a little. */
function lockupH(pawn, ink, bg) {
  const [g, ww] = word(ink, 60); const h = 120;
  const W = 124 + ww + 16;
  return svg(W, h, `${bg ? `<rect width="100%" height="100%" fill="${bg}"/>` : ''}<g transform="translate(8 8) scale(1.04)">${pawn}</g><g transform="translate(124 92)">${g}</g>`);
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
for (const [f, body] of Object.entries(files)) fs.writeFileSync(path.join(PUB, f), body);
console.log('SVGs written:', Object.keys(files).length);

/** The share card (1200 x 630): the table from Home, the name, and one line. */
function shareCard() {
  const hero = 'data:image/webp;base64,' + fs.readFileSync(path.join(PUB, 'pieces', 'hero.webp')).toString('base64');
  const [g] = word(C.cream, 44);
  return svg(1200, 630, `<rect width="1200" height="630" fill="${C.baize}"/><image href="${hero}" x="510" y="40" width="760" height="570"/><g transform="translate(64 268)">${g}</g><g font-family="Jost" font-weight="500" font-size="38" fill="${C.cream}"><text x="66" y="352">Your friends.</text><text x="66" y="400">Your games.</text><text x="66" y="448">One table.</text></g><g transform="translate(62 92) scale(.96)">${piece()}</g>`);
}
/** Splash: baize with the mark centred at a fixed share of the short side. */
function splash(w, h) {
  const m = Math.min(w, h) * 0.42;
  return svg(w, h, `<rect width="${w}" height="${h}" fill="${C.baize}"/><g transform="translate(${(w - m) / 2} ${(h - m) / 2}) scale(${m / 100})">${piece()}</g>`);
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
    await png(appIcon({ rounded: false, art: piece() }), 192, 192, P('icon-192.png'));
    await png(appIcon({ rounded: false, art: piece() }), 512, 512, P('icon-512.png'));
    await png(appIcon({ rounded: false, markScale: 0.68, art: piece() }), 512, 512, P('icon-maskable-512.png'));
    await png(appIcon({ rounded: false, art: piece() }), 180, 180, P('apple-touch-icon.png'));
    for (const n of [180, 512, 1024]) await png(appIcon({ art: piece() }), n, n, P(`brand/png/app-icon-${n}.png`), true);
    for (const n of [16, 32, 48, 180, 512]) await png(favicon(), n, n, P(`brand/png/favicon-${n}.png`), true);
    for (const n of [256, 1024]) {
      await png(svg(100, 100, piece()), n, n, P(`brand/png/symbol-${n}.png`), true);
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
      await png(appIcon({ size: n, rounded: true, art: piece() }), n, n, path.join(RES, `mipmap-${d}`, 'ic_launcher.png'), true);
      await png(svg(n, n, `<circle cx="${n / 2}" cy="${n / 2}" r="${n / 2}" fill="${C.baize}"/><g transform="translate(${n * 0.12} ${n * 0.12}) scale(${n * 0.76 / 100})">${piece()}</g>`), n, n, path.join(RES, `mipmap-${d}`, 'ic_launcher_round.png'), true);
      // the adaptive icon's safe zone is the centre 66 of 108 dp: the mark sits inside 68
      await png(svg(f, f, `<g transform="translate(${f * 20 / 108} ${f * 20 / 108}) scale(${f * 68 / 108 / 100})">${piece()}</g>`), f, f, path.join(RES, `mipmap-${d}`, 'ic_launcher_foreground.png'), true);
    }
    const port = { mdpi: [320, 480], hdpi: [480, 800], xhdpi: [720, 1280], xxhdpi: [960, 1600], xxxhdpi: [1280, 1920] };
    for (const [d, [w, h]] of Object.entries(port)) {
      await png(splash(w, h), w, h, path.join(RES, `drawable-port-${d}`, 'splash.png'));
      await png(splash(h, w), h, w, path.join(RES, `drawable-land-${d}`, 'splash.png'));
    }
    await png(splash(480, 320), 480, 320, path.join(RES, 'drawable', 'splash.png'));
    await browser.close();
    console.log('PNG, ICO and Android exports written');
  })().catch((e) => { console.error(e); process.exit(1); });
}

module.exports = { C, mark, word };
