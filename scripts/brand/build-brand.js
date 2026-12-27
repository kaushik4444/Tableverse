'use strict';
/**
 * Tableverse brand build. Writes every logo, icon, favicon, share card, Android launcher icon and splash from one source.
 *
 *   node scripts/brand/build-brand.js            SVGs only (no dependencies)
 *   node scripts/brand/build-brand.js --png      also the PNG/ICO exports (needs `playwright` resolvable, e.g. `npm i -g playwright`;
 *                                                set TV_CHROME to a Chromium binary if Playwright's own browser is missing)
 *
 * The mark, "Turns": four quarter discs turning around a square eye, seen from above like four seats at a table. The gold quarter
 * is you, and your turn. The wordmark is Archivo at width 125, weight 800, outlined (wordmark.json) so no font is loaded.
 */
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const PUB = path.join(ROOT, 'public');
const RES = path.join(ROOT, 'android', 'app', 'src', 'main', 'res');
const WORD = require('./wordmark.json');

const C = { felt: '#143F2E', feltDeep: '#0B2A20', ivory: '#F4EFE4', gold: '#F2B630', goldDeep: '#D9971A', ink: '#15130F' };

/** The mark on a 100 x 100 grid. `seat` fills three quarters, `you` the fourth (lower left: the seat nearest you). */
function mark(seat, you, { s = 7, R = 40 } = {}) {
  return [0, 90, 180, 270].map((a, i) => `<path transform="translate(50 50) rotate(${a})" d="M0 ${s}L${R} ${s}A${R} ${R} 0 0 1 0 ${s + R}Z" fill="${i === 1 ? you : seat}"/>`).join('');
}
/** The wordmark, scaled so its x-height is `xh` units, baseline at y = 0. Returns [svg group, width]. */
function word(fill, xh) {
  const k = xh / WORD.xh;
  return [`<path transform="scale(${+k.toFixed(5)})" d="${WORD.d}" fill="${fill}"/>`, WORD.adv * k];
}
const svg = (w, h, body, label = 'Tableverse') => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${+w.toFixed(1)} ${+h.toFixed(1)}" width="${Math.round(w)}" height="${Math.round(h)}" role="img" aria-label="${label}">${body}</svg>\n`;

/** Horizontal lockup: mark, then the word; the mark is as tall as the word's ascenders plus a little. */
function lockupH(seat, you, ink, bg) {
  const [g, ww] = word(ink, 60); const h = 120;
  const W = 120 + 22 + ww + 16;
  return svg(W, h, `${bg ? `<rect width="100%" height="100%" fill="${bg}"/>` : ''}<g transform="translate(8 8) scale(1.04)">${mark(seat, you)}</g><g transform="translate(142 92)">${g}</g>`);
}
function lockupS(seat, you, ink, bg) {
  const [g, ww] = word(ink, 60); const W = ww + 40; const H = 330;
  return svg(W, H, `${bg ? `<rect width="100%" height="100%" fill="${bg}"/>` : ''}<g transform="translate(${(W - 200) / 2} 10) scale(2)">${mark(seat, you)}</g><g transform="translate(20 300)">${g}</g>`);
}
/** App icon: felt square, mark at 64% (inside Android's and iOS's safe zones). */
function appIcon({ rounded = true, size = 1024, markScale = 0.64, bg = C.felt } = {}) {
  const m = size * markScale; const o = (size - m) / 2;
  return svg(size, size, `<rect width="${size}" height="${size}" ${rounded ? `rx="${size * 0.225}"` : ''} fill="${bg}"/><g transform="translate(${o} ${o}) scale(${m / 100})">${mark(C.ivory, C.gold)}</g>`);
}
/** Favicon: the mark fills the square, with a slightly wider eye so it survives 16 px. */
function favicon() {
  return svg(64, 64, `<rect width="64" height="64" rx="14" fill="${C.felt}"/><g transform="translate(5 5) scale(.54)">${mark(C.ivory, C.gold, { s: 9, R: 41 })}</g>`);
}

const files = {
  'brand/symbol.svg': svg(100, 100, mark(C.ivory, C.gold)),
  'brand/symbol-on-light.svg': svg(100, 100, mark(C.ink, C.goldDeep)),
  'brand/symbol-mono-cream.svg': svg(100, 100, mark(C.ivory, C.ivory)),
  'brand/symbol-mono-ink.svg': svg(100, 100, mark(C.ink, C.ink)),
  'brand/app-icon.svg': appIcon(),
  'brand/favicon.svg': favicon(),
  'brand/lockup-horizontal-on-dark.svg': lockupH(C.ivory, C.gold, C.ivory),
  'brand/lockup-horizontal-on-light.svg': lockupH(C.ink, C.goldDeep, C.ink),
  'brand/lockup-stacked-on-dark.svg': lockupS(C.ivory, C.gold, C.ivory),
  'brand/lockup-stacked-on-light.svg': lockupS(C.ink, C.goldDeep, C.ink),
  'icon.svg': appIcon(),
};
for (const [f, body] of Object.entries(files)) fs.writeFileSync(path.join(PUB, f), body);
console.log('SVGs written:', Object.keys(files).length);

/** The share card (1200 x 630): felt, lockup, one line, and the game tiles as a band along the bottom. */
function shareCard() {
  const marks = loadMarks();
  const ids = ['wizard', 'poker', 'ludo', 'chess', 'carrom', 'twentynine', 'snakesladders', 'seabattle', 'colorclash', 'propertyrivals', 'sudoku', 'gofish'];
  const tiles = ids.filter((id) => marks.has(id)).map((id, i) => `<g transform="translate(${60 + i * 92} 470)"><svg width="80" height="80" viewBox="0 0 48 48"><clipPath id="sc${i}"><rect width="48" height="48" rx="11"/></clipPath><g clip-path="url(#sc${i})">${marks.get(id)}</g></svg></g>`).join('');
  const [g] = word(C.ivory, 62);
  return svg(1200, 630, `<rect width="1200" height="630" fill="${C.felt}"/><rect y="430" width="1200" height="200" fill="${C.feltDeep}"/><g transform="translate(60 84) scale(1.38)">${mark(C.ivory, C.gold)}</g><g transform="translate(240 196)">${g}</g><text x="62" y="350" font-family="Archivo, sans-serif" font-size="46" font-weight="600" fill="${C.ivory}" fill-opacity=".86">Card and board games with friends, in your browser.</text>${tiles}`);
}
/** Reads the tile markup of each game mark from public/game-marks.js. */
function loadMarks() {
  const vm = require('node:vm'); const ctx = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.join(PUB, 'game-marks.js'), 'utf8'), ctx);
  const out = new Map();
  for (const id of ctx.window.GameMarks.ids()) out.set(id, ctx.window.GameMarks.html(id).replace(/^<svg[^>]*>/, '').replace(/<\/svg>$/, ''));
  return out;
}
/** Splash: felt with the mark centred at a fixed share of the short side. */
function splash(w, h) {
  const m = Math.min(w, h) * 0.28;
  return svg(w, h, `<rect width="${w}" height="${h}" fill="${C.felt}"/><g transform="translate(${(w - m) / 2} ${(h - m) / 2}) scale(${m / 100})">${mark(C.ivory, C.gold)}</g>`);
}

if (process.argv.includes('--png')) {
  (async () => {
    let pw;
    try { pw = require('playwright'); } catch { console.error('playwright is not installed: PNG exports skipped'); process.exit(1); }
    const browser = await pw.chromium.launch(process.env.TV_CHROME ? { executablePath: process.env.TV_CHROME } : {});
    const page = await browser.newPage();
    const fontUrl = 'data:font/woff2;base64,' + fs.readFileSync(path.join(PUB, 'fonts', 'archivo.woff2')).toString('base64');
    async function png(body, w, h, out, transparent = false) {
      await page.setViewportSize({ width: w, height: h });
      await page.setContent(`<!doctype html><style>@font-face{font-family:Archivo;src:url(${fontUrl})}html,body{margin:0;background:transparent}svg{display:block;width:${w}px;height:${h}px}</style>${body}`);
      await page.evaluate(() => document.fonts.ready);
      const buf = await page.screenshot({ omitBackground: transparent, clip: { x: 0, y: 0, width: w, height: h } });
      fs.mkdirSync(path.dirname(out), { recursive: true });
      fs.writeFileSync(out, buf);
      return buf;
    }
    const P = (f) => path.join(PUB, f);
    // web icons
    await png(appIcon({ rounded: false }), 192, 192, P('icon-192.png'));
    await png(appIcon({ rounded: false }), 512, 512, P('icon-512.png'));
    await png(appIcon({ rounded: false, markScale: 0.5 }), 512, 512, P('icon-maskable-512.png'));
    await png(appIcon({ rounded: false }), 180, 180, P('apple-touch-icon.png'));
    for (const n of [180, 512, 1024]) await png(appIcon(), n, n, P(`brand/png/app-icon-${n}.png`), true);
    for (const n of [16, 32, 48, 180, 512]) await png(favicon(), n, n, P(`brand/png/favicon-${n}.png`), true);
    for (const n of [256, 1024]) {
      await png(files['brand/symbol.svg'], n, n, P(`brand/png/symbol-${n}.png`), true);
      await png(files['brand/symbol-mono-cream.svg'], n, n, P(`brand/png/symbol-mono-cream-${n}.png`), true);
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
      await png(appIcon({ size: n, rounded: true }), n, n, path.join(RES, `mipmap-${d}`, 'ic_launcher.png'), true);
      await png(svg(n, n, `<circle cx="${n / 2}" cy="${n / 2}" r="${n / 2}" fill="${C.felt}"/><g transform="translate(${n * 0.2} ${n * 0.2}) scale(${n * 0.6 / 100})">${mark(C.ivory, C.gold)}</g>`), n, n, path.join(RES, `mipmap-${d}`, 'ic_launcher_round.png'), true);
      // the adaptive icon's safe zone is the centre 66 of 108 dp: the mark sits inside 56
      await png(svg(f, f, `<g transform="translate(${f * 26 / 108} ${f * 26 / 108}) scale(${f * 56 / 108 / 100})">${mark(C.ivory, C.gold)}</g>`), f, f, path.join(RES, `mipmap-${d}`, 'ic_launcher_foreground.png'), true);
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

/** The lockup used inline by the app's top bar (public/app.js BRAND_SVG): colours come from CSS (--bm-seat, --bm-you). */
function inlineLockup() {
  const [g, ww] = word('var(--bm-seat)', 60);
  const W = Math.ceil(120 + 22 + ww + 4);
  return `<svg class="bm-lockup" viewBox="0 0 ${W} 120" aria-hidden="true" focusable="false"><g class="bm-sym" transform="translate(8 8) scale(1.04)">${mark('var(--bm-seat)', 'var(--bm-you)')}</g><g class="bm-word" transform="translate(142 92)">${g}</g></svg>`;
}
module.exports.inlineLockup = inlineLockup;
if (process.argv.includes('--inline')) process.stdout.write(inlineLockup());
