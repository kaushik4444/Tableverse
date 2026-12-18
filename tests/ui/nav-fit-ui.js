'use strict';
// The top bar fits every width it is shown at: no sideways scrolling, and the right-hand controls stay on screen.
// Signed-in at tablet widths (the navigation moves to the bottom bar from 1024px down), and a guest's first screen at 320px and 360px.
const assert = require('node:assert/strict');
const { serve, scriptedPage, loadPlaywright, sessionOk, welcome, closeOpenContexts } = require('./harness');
const games = require('../../games');
const { chromium } = loadPlaywright();

const guestSession = () => ({ ok: true, authenticated: true, isGuest: true, role: 'guest', emailVerificationRequired: false, emailVerified: false, csrfToken: 'c',
  player: { id: 'ann', display_name: 'Ann', username: null, avatar: '🧙', is_anonymous: true } });

async function fitsAt(browser, url, width, height, withGuest) {
  const { page, ctx } = await scriptedPage(browser, { viewport: { width, height }, messages: [welcome({ games: games.list() })] });
  await page.goto(url + '/');
  await page.waitForSelector('.v2-top', { timeout: 10000 });
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => {}))));
  const r = await page.evaluate(() => {
    const top = document.querySelector('.v2-top').getBoundingClientRect();
    return { scroll: document.documentElement.scrollWidth, inner: window.innerWidth, topRight: Math.round(top.right) };
  });
  await ctx.close();
  return { ...r, withGuest };
}

(async () => {
  const browser = await chromium.launch();
  const failures = [];
  const signedIn = await serve({ 'GET /api/auth/session': () => sessionOk({ releaseSeen: '2026-12-01' }) });
  const guest = await serve({ 'GET /api/auth/session': () => guestSession() });
  try {
    for (const w of [821, 900, 1024]) {
      const r = await fitsAt(browser, signedIn.url, w, 800, false);
      if (r.scroll > r.inner + 1 || r.topRight > r.inner + 1) failures.push(`signed-in ${w}px: scroll ${r.scroll}, header right ${r.topRight}, window ${r.inner}`);
      else console.log(`  ok  signed-in ${w}px fits`);
    }
    for (const w of [320, 360]) {
      const r = await fitsAt(browser, guest.url, w, 640, true);
      if (r.scroll > r.inner + 1 || r.topRight > r.inner + 1) failures.push(`guest ${w}px: scroll ${r.scroll}, header right ${r.topRight}, window ${r.inner}`);
      else console.log(`  ok  guest ${w}px fits`);
    }
  } finally {
    await closeOpenContexts(); await browser.close(); signedIn.server.close(); guest.server.close();
  }
  if (failures.length) { console.error('\n' + failures.join('\n')); process.exit(1); }
  console.log('\nnav fit: 5 passed, 0 failed');
})().catch((e) => { console.error(e); process.exit(1); });
