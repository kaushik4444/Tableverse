// Text on the cream paper surfaces (How to play sheet, the Leaders card) must stay readable in every colour theme.
// Regression: the dark themes set light text for the green ground, which made the How to play body and the Leaders note invisible on cream.
const assert = require('node:assert/strict');
const path = require('node:path');
const { serve, scriptedPage, loadPlaywright, sessionOk, welcome, closeOpenContexts } = require('./harness');
const games = require(path.join(__dirname, '..', '..', 'games'));
const { chromium } = loadPlaywright();

const PALETTES = ['baize', 'walnut', 'gabardine', 'oxblood', 'slate', 'boxtop', 'sage'];
const MIN = 4.5;

function contrastScript() {
  const lum = (c) => {
    const m = c.match(/rgba?\(([^)]+)\)/);
    const [r, g, b] = m[1].split(',').slice(0, 3).map((v) => Number(v.trim()) / 255);
    const f = (x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4);
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
  };
  // effective background: walk up until a non-transparent colour
  const bgOf = (el) => {
    for (let e = el; e; e = e.parentElement) {
      const c = getComputedStyle(e).backgroundColor;
      if (!/rgba\(\s*\d+,\s*\d+,\s*\d+,\s*0\)/.test(c) && c !== 'transparent') return c;
    }
    return 'rgb(255, 255, 255)';
  };
  const ratio = (fg, bg) => {
    const a = lum(fg), b = lum(bg);
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  };
  return { lum, bgOf, ratio };
}

(async () => {
  const { server, url } = await serve({ 'GET /api/auth/session': () => sessionOk() });
  const browser = await chromium.launch();
  const home = [welcome({ id: 'me', name: 'Aarav', games: games.list(), voiceEnabled: true }), { t: 'state', room: null, view: null }];
  let failed = 0; let passed = 0;
  const helpers = contrastScript();
  for (const pal of PALETTES) {
    const { page, ctx } = await scriptedPage(browser, { viewport: { width: 390, height: 693 }, messages: home, firstTime: false });
    try {
      await page.goto(url + '/');
      await page.evaluate((p) => localStorage.setItem('tv_palette', p), pal);
      await page.reload();
      await page.goto(url + '/#games');
      await page.waitForTimeout(700);
      // the Games page tiles open the game's sheet; How to play is in the sheet
      await page.evaluate(() => document.querySelector('[data-act="gameDetail"][data-game="poker"]')?.click());
      await page.waitForSelector('.game-sheet [data-act="rules"]', { timeout: 3000 });
      await page.evaluate(() => document.querySelector('.game-sheet [data-act="rules"]')?.click());
      await page.waitForTimeout(600);
      const r = await page.evaluate(
        ({ src, names }) => {
          const h = (new Function('return (' + src + ')()'))();
          const pick = (sel) => document.querySelector(sel);
          const out = {};
          const rule = pick('.ht-sheet .rule');
          out.howto = rule ? h.ratio(getComputedStyle(rule).color, h.bgOf(rule)) : null;
          return out;
        },
        { src: contrastScript.toString(), names: [] },
      );
      if (r.howto === null) throw new Error('How to play body not found');
      assert.ok(r.howto >= MIN, `${pal}: How to play body ${r.howto.toFixed(2)}:1 is below ${MIN}:1`);
      passed++; console.log(`  ok  ${pal}: How to play body ${r.howto.toFixed(1)}:1`);

      // Leaders: the empty-state note on the cream card
      await page.goto(url + '/#leaders');
      await page.waitForTimeout(900);
      const hint = await page.evaluate(({ src }) => {
        const h = (new Function('return (' + src + ')()'))();
        const el = document.querySelector('.ld-card .hint');
        return el ? h.ratio(getComputedStyle(el).color, h.bgOf(el)) : null;
      }, { src: contrastScript.toString() });
      assert.ok(hint !== null, `${pal}: Leaders note is missing, so its contrast cannot be checked`);
      assert.ok(hint >= MIN, `${pal}: Leaders note ${hint.toFixed(2)}:1 is below ${MIN}:1`);
      passed++; console.log(`  ok  ${pal}: Leaders note ${hint.toFixed(1)}:1`);
    } catch (e) { failed++; console.error(`FAIL  ${pal}\n` + (e.stack || e)); }
    await ctx.close();
  }
  await closeOpenContexts(); await browser.close(); server.close();
  console.log(`\ntheme surface contrast: ${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
})().catch((e) => { console.error(e); process.exit(1); });
