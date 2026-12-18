'use strict';
// Light theme: the text colours that used to be pale (How-to rule text, error, result, warning, ping) must stay readable on the
// cream sheet. Each sample is measured in the browser with WCAG contrast; the target is 4.5:1 for body text.
const assert = require('node:assert/strict');
const { serve, scriptedPage, loadPlaywright, welcome } = require('./harness');
const { chromium } = loadPlaywright();
let passed = 0; let failed = 0;

const SAMPLES = [
  ['.rule', '<p class="rule">Roll the dice and move your piece.</p>'],
  ['.error-block', '<div class="error-block"><p>Something went wrong.</p></div>'],
  ['.result.lost', '<div class="result lost">You lost this round.</div>'],
  ['.hint.bad', '<p class="hint bad">That move is not allowed.</p>'],
  ['.notice-bar.notice-warning', '<div class="notice-bar notice-warning">Your session will end soon.</div>'],
  ['.ping.q-great', '<span class="ping q-great">42 ms</span>'],
  ['.ping.q-good', '<span class="ping q-good">90 ms</span>'],
  ['.ping.q-fair', '<span class="ping q-fair">160 ms</span>'],
  ['.ping.q-poor', '<span class="ping q-poor">300 ms</span>'],
];

(async () => {
  const srv = await serve({});
  const browser = await chromium.launch();
  try {
    const { page, ctx } = await scriptedPage(browser, { viewport: { width: 390, height: 844 }, messages: [welcome({ id: 'me', name: 'Aarav', games: [] })] });
    try {
      await page.addInitScript(() => { try { localStorage.setItem('tv_theme', 'light'); localStorage.setItem('tv_palette', 'boxtop'); } catch {} });
      await page.goto(srv.url + '/verify-email.html');
      await page.waitForFunction(() => document.documentElement.getAttribute('data-theme') === 'light');
      for (const [name, html] of SAMPLES) {
        try {
          const ratio = await page.evaluate((markup) => {
            const sheet = document.createElement('div');
            sheet.style.cssText = 'background:#fffaf0;padding:12px;position:relative';
            sheet.innerHTML = markup;
            document.body.appendChild(sheet);
            const el = sheet.firstElementChild;
            const lum = (rgb) => {
              const c = rgb.match(/[\d.]+/g).slice(0, 3).map((v) => { const x = Number(v) / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; });
              return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
            };
            const fg = getComputedStyle(el).color;
            const r = lum(fg);
            const bg = lum('rgb(255, 250, 240)');
            const out = (Math.max(r, bg) + 0.05) / (Math.min(r, bg) + 0.05);
            sheet.remove();
            return out;
          }, html);
          assert.ok(ratio >= 4.5, `${name} is ${ratio.toFixed(2)}:1 on the cream sheet (need 4.5)`);
          passed++; console.log('  ok  ' + name + ' ' + ratio.toFixed(1) + ':1');
        } catch (e) { failed++; console.error('FAIL  ' + name + '\n' + (e.stack || e)); }
      }
    } finally { await ctx.close(); }
  } finally { await browser.close(); srv.server.close(); }
  console.log(`${passed} light-theme contrast checks passed, ${failed} failed`);
  if (failed) process.exitCode = 1;
})();
