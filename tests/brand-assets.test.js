'use strict';
// The "Your Seat" brand wiring: every icon the pages and the manifest point at exists with the size it claims, the share image is the
// size its meta tags say, and the old emoji mark is gone from the public pages. A missing or wrong-sized file fails here, not on a phone.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const PUB = path.join(__dirname, '..', 'public');
let passed = 0;
function test(name, fn) { try { fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n' + e.stack); process.exit(1); } }
const read = (f) => fs.readFileSync(path.join(PUB, f), 'utf8');
function pngSize(file) {
  const b = fs.readFileSync(path.join(PUB, file));
  assert.equal(b.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', file + ' is a PNG');
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
}

test('the manifest icons exist and are the size and kind they declare', () => {
  const m = JSON.parse(read('manifest.webmanifest'));
  const png = m.icons.filter((i) => i.type === 'image/png');
  assert.ok(png.length >= 3, 'PNG icons for 192, 512 and maskable');
  for (const i of png) {
    const { w, h } = pngSize(i.src.replace(/^\//, ''));
    assert.equal(`${w}x${h}`, i.sizes, i.src + ' matches its declared size');
  }
  assert.ok(m.icons.some((i) => i.purpose === 'maskable'), 'a maskable icon is declared');
  assert.ok(m.icons.some((i) => i.src === '/icon.svg'), 'the SVG icon is declared');
  assert.ok(fs.existsSync(path.join(PUB, 'icon.svg')));
});

test('the home page links its icons and they exist', () => {
  const html = read('index.html');
  for (const href of ['/icon.svg', '/favicon.ico', '/apple-touch-icon.png', '/manifest.webmanifest']) {
    assert.ok(html.includes(`href="${href}"`), `index.html links ${href}`);
    assert.ok(fs.existsSync(path.join(PUB, href.slice(1))), `${href} exists`);
  }
  assert.deepEqual(pngSize('apple-touch-icon.png'), { w: 180, h: 180 });
  const ico = fs.readFileSync(path.join(PUB, 'favicon.ico'));
  assert.equal(ico.readUInt16LE(0), 0); assert.equal(ico.readUInt16LE(2), 1, 'favicon.ico is an icon file');
});

test('the share image is 1200x630 and the meta tags say so', () => {
  const html = read('index.html');
  assert.deepEqual(pngSize('og-image.png'), { w: 1200, h: 630 });
  assert.match(html, /property="og:image" content="https:\/\/playtableverse\.com\/og-image\.png"/);
  assert.match(html, /property="og:image:width" content="1200"/);
  assert.match(html, /property="og:image:height" content="630"/);
  assert.match(html, /name="twitter:image" content="https:\/\/playtableverse\.com\/og-image\.png"/);
});

test('the admin page carries the same icons', () => {
  const html = read('admin.html');
  assert.ok(html.includes('href="/icon.svg"') && html.includes('href="/favicon.ico"'));
});

test('the old emoji mark is not used by any public page or script', () => {
  for (const f of ['index.html', 'admin.html', 'scorecard.html', 'app.js', 'admin.js', 'style.css']) {
    assert.ok(!read(f).includes('\u{1F0A1}'), f + ' still uses the old card-glyph mark');
  }
});

test('the mark is one drawing: the builder, the app, the first page and the promo film agree', () => {
  const paths = (t) => (t.match(/M[\d. ]+A47 47[^"MZ]*Z/g) || []).sort();
  const want = paths(read('brand/symbol.svg')); assert.equal(want.length, 4, 'four seats');
  // the card and the die: every place, size and turn, without the colours (a file uses fills, the page uses classes)
  const onTable = (t) => [...t.slice(t.indexOf('r="28.5"')).matchAll(/(?:transform|x|y|cx|cy|r|rx|width|height)="([^"]+)"/g)].map((m) => m[1]).slice(1, 28);
  const thing = onTable(read('brand/symbol.svg')); assert.ok(thing.includes('translate(43 48) rotate(-14)') && thing.includes('translate(60 58) rotate(12)'), 'a card and a die');
  const svgAt = (t, from) => t.slice(t.indexOf(from), t.indexOf('</svg>', t.indexOf(from)));
  for (const [name, t] of [['app.js', svgAt(read('app.js'), '<svg class="tv-mark"')], ['index.html', svgAt(read('index.html'), '<svg class="tv-mark')], ['icon.svg', read('icon.svg')],
    ['the promo film', svgAt(fs.readFileSync(path.join(__dirname, '..', 'scripts/promo/stage.html'), 'utf8'), 'const MARK')]]) { assert.deepEqual(paths(t), want, name); assert.deepEqual(onTable(t), thing, name + ': what lies on the table'); }
});

test('the loading pulse has a target and respects reduced motion', () => {
  const app = read('app.js'); const i = app.indexOf('<svg class="tv-mark"');
  assert.ok(app.includes("MARK.replace('tv-mark', 'tv-mark brand-seat')"), 'the loading screen uses the mark');
  assert.ok(i > 0, 'the loading screen draws the brand seat');
  assert.ok(app.slice(i, app.indexOf('</svg>', i)).includes('seat-halo"'), 'the loading mark contains the element the pulse animates');
  const css = read('style.css');
  assert.match(css, /\.brand \.seat-halo\s*\{[^}]*animation:\s*seat-pulse/);
  assert.match(css, /prefers-reduced-motion:\s*reduce\)\s*\{\s*\.brand \.seat-halo\s*\{\s*animation:\s*none/);
});

test('game marks render registered IDs and escape fallbacks for unknown and inherited IDs', () => {
  const context = { window: {} };
  vm.runInNewContext(read('game-marks.js'), context);
  const marks = context.window.GameMarks;
  assert.ok(marks.ids().length > 0);
  for (const id of marks.ids()) assert.match(marks.html(id), /^<svg class="gmark"/);
  for (const id of ['unknown', ...Object.getOwnPropertyNames(Object.prototype)]) {
    assert.equal(marks.html(id, `<&>"'`), '&lt;&amp;&gt;&quot;&#39;', id);
    assert.equal(marks.html(id), '🎴', id);
  }
});

test('game mark IDs are stable snapshots and every mark has a decorative scalable SVG', () => {
  const context = { window: {} };
  vm.runInNewContext(read('game-marks.js'), context);
  const marks = context.window.GameMarks;
  const ids = Array.from(marks.ids());
  assert.equal(new Set(ids).size, ids.length);
  const snapshot = marks.ids();
  snapshot.pop(); snapshot.push('fake-game');
  assert.deepEqual(Array.from(marks.ids()), ids, 'callers cannot mutate the registry');
  for (const id of ids) {
    const html = marks.html(id, '<img src=x onerror=alert(1)>');
    assert.match(html, /viewBox="0 0 48 48"/);
    assert.match(html, /aria-hidden="true"/);
    assert.match(html, /focusable="false"/);
    assert.match(html, /<rect width="48" height="48"/);
    assert.match(html, /<\/svg>$/);
    assert.doesNotMatch(html, /<img|onerror/, 'registered marks ignore caller-provided fallback');
  }
});

test('unknown game marks use the default for empty fallbacks and preserve escaped text', () => {
  const context = { window: {} };
  vm.runInNewContext(read('game-marks.js'), context);
  const { html } = context.window.GameMarks;
  for (const fallback of [undefined, null, '', false, 0]) assert.equal(html('new-game', fallback), '🎴');
  assert.equal(html('new-game', '🐟'), '🐟');
  assert.equal(html('new-game', '&lt;script&gt;'), '&amp;lt;script&amp;gt;');
  assert.equal(html(null, 'unknown'), 'unknown');
  assert.equal(html(undefined, 'unknown'), 'unknown');
  assert.equal(html('LUDO', 'case-sensitive'), 'case-sensitive');
});

test('both entry pages load game marks before their consumer scripts', () => {
  for (const [page, consumer] of [['index.html', 'app.js'], ['admin.html', 'admin.js']]) {
    const scripts = [...read(page).matchAll(/<script\b[^>]*src="([^"]+)"[^>]*>/g)];
    const mark = scripts.findIndex((m) => m[1] === '/game-marks.js');
    const client = scripts.findIndex((m) => m[1] === '/' + consumer);
    assert.ok(mark >= 0 && client > mark, page + ' loads marks first');
    assert.match(scripts[mark][0], /\bdefer\b/);
    assert.match(scripts[client][0], /\bdefer\b/);
  }
});

console.log(`\n${passed} passed`);
