'use strict';
/**
 * Account screens on phones and tablets: the Profile page and the Settings dialog, opened from the account menu. Each one has no
 * horizontal scrolling, its controls do not overlap, and on phones and tablets its controls are at least 44 px tall. The Settings
 * dialog may scroll inside itself, but its last control must be reachable. Playwright/Chromium only; skips, exit 0, without it.
 */
const assert = require('node:assert/strict');
const { serve, scriptedPage, loadPlaywright, sessionOk, welcome } = require('./harness');
const games = require('../../games');
const { chromium } = loadPlaywright();

const SIZES = [['iPhone SE', 320, 568], ['Android 360', 360, 640], ['iPhone 14', 390, 844], ['landscape phone', 667, 375], ['tablet', 768, 1024]];
const PROFILE = { ok: true, profile: { id: 'me', username: 'aarav', displayName: 'Aarav', avatar: '🧙', joinedAt: '2026-01-01T00:00:00Z' }, stats: { progress: { account: { level: 4, into: 0, need: 100, minutes: 0 }, games: {}, penalisedLeaves: 0 }, today: { games: 1, goal: 3, done: false, windowHours: 24 } }, welcomeBack: null };

// Visible, enabled controls inside one area, measured once their entrance animations have settled.
const MEASURE = (selector) => {
  const vw = innerWidth;
  const name = (el) => (el.getAttribute('aria-label') || el.innerText || el.className || el.tagName).toString().trim().replace(/\s+/g, ' ').slice(0, 40);
  const els = [...document.querySelectorAll(selector)].filter((el) => {
    if (el.closest('[hidden],[aria-hidden=true]') || el.disabled) return false;
    if (el.matches('input[type=checkbox], input[type=radio]')) return false; // custom switches: the hidden input sits on purpose over its visible switch
    const cs = getComputedStyle(el);
    return cs.display !== 'none' && cs.visibility !== 'hidden' && el.getBoundingClientRect().width > 0;
  });
  const boxes = els.map((el) => el.getBoundingClientRect());
  const out = { overflowX: Math.max(0, document.documentElement.scrollWidth - vw), count: els.length, short: [], overlaps: [], unreachable: [] };
  els.forEach((el, i) => {
    const r = boxes[i];
    if (r.height < 44) out.short.push(`${name(el)} (${Math.round(r.width)}x${Math.round(r.height)})`);
    if (r.right > vw + 1 || r.left < -1) out.unreachable.push(`${name(el)} (${Math.round(r.left)}..${Math.round(r.right)} of ${vw})`);
    for (let j = i + 1; j < els.length; j++) {
      const b = boxes[j];
      if (els[i].contains(els[j]) || els[j].contains(els[i])) continue;
      if (Boolean(els[i].closest('.v2-bar')) !== Boolean(els[j].closest('.v2-bar'))) continue; // the page scrolls under the fixed bar; that its end clears the bar is checked below
      if (r.left < b.right - 1 && b.left < r.right - 1 && r.top < b.bottom - 1 && b.top < r.bottom - 1) out.overlaps.push(`${name(els[i])} / ${name(els[j])}`);
    }
  });
  return out;
};
const settle = (page) => page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect && a.effect.getComputedTiming().iterations !== Infinity).map((a) => a.finished.catch(() => {}))));
const CONTROLS = 'button, a[href], input, select, textarea, [role=button]';
// every alternative inside one area: a bare "input" would also match the controls under the dialog or the page
const within = (root) => CONTROLS.split(', ').map((part) => `${root} ${part}`).join(', ');

let failed = 0;
async function check(name, fn) {
  try { await fn(); console.log('ok    ' + name); } catch (e) { failed++; console.error('FAIL  ' + name + '\n      ' + e.message.split('\n').slice(0, 5).join('\n      ')); }
}

(async () => {
  const browser = await chromium.launch();
  const srv = await serve({
    'GET /api/auth/session': () => sessionOk(),
    'GET /api/me/profile': () => PROFILE,
    // the real shape (db/account.js): items, total and pages, with a populated row so the History count is shown
    'GET /api/me/history': () => ({ ok: true, items: [{ gameId: 'wizard', finishedAt: '2026-01-02T00:00:00Z', seats: 4, humans: 4, score: 12, result: 'won' }], page: 1, pages: 1, total: 3, pageSize: 10 }),
  });
  try {
    for (const [label, width, height] of SIZES) {
      const phoneOrTablet = width <= 768;
      const openFromMenu = async (page, act) => {
        await page.waitForSelector('[data-act="toggleMenu"]', { timeout: 5000 });
        await page.click('[data-act="toggleMenu"]');
        await page.click(`.menu [data-act="${act}"]`); // the menu item, not the same action on the tab bar
      };
      const boot = async (messages) => {
        const { page, ctx } = await scriptedPage(browser, { viewport: { width, height }, messages });
        await page.goto(srv.url + '/', { waitUntil: 'load' });
        await page.waitForSelector('.v2-top', { timeout: 5000 });
        return { page, ctx };
      };
      const rules = (r) => {
        assert.equal(r.overflowX, 0, 'the screen scrolls sideways');
        assert.deepEqual(r.unreachable, [], 'controls cut off at the screen edge');
        assert.deepEqual(r.overlaps, [], 'controls overlap each other');
        if (phoneOrTablet) assert.deepEqual(r.short, [], 'controls under 44 px');
      };

      await check(`profile page, ${label} ${width}x${height}: no sideways scroll, no overlaps, controls reachable`, async () => {
        const { page, ctx } = await boot([welcome({ games: games.list() })]);
        try {
          await openFromMenu(page, 'openProfilePage');
          await page.waitForTimeout(600); // the profile view replaces the home view once its data has arrived
          await settle(page);
          const r = await page.evaluate(MEASURE, within('#app'));
          assert.ok(r.count >= 2, `expected the profile controls, found ${r.count}`);
          rules(r);
          // the page scrolls under the fixed bottom bar, so its last control has to come out above it
          const end = await page.evaluate(() => {
            window.scrollTo(0, document.documentElement.scrollHeight);
            const bar = document.querySelector('.v2-bar'); if (!bar || !bar.offsetHeight || getComputedStyle(bar).position !== 'fixed') return null;
            const last = [...document.querySelectorAll('#app button, #app a[href]')].filter((e) => e.offsetHeight && !e.closest('.v2-bar')).map((e) => e.getBoundingClientRect().bottom);
            return { last: Math.max(...last), bar: bar.getBoundingClientRect().top };
          });
          if (end) assert.ok(end.last <= end.bar + 1, `the last control is under the bottom bar: ${JSON.stringify(end)}`);
        } finally { await ctx.close(); }
      });

      await check(`settings dialog, ${label} ${width}x${height}: no sideways scroll, no overlaps, last control reachable`, async () => {
        const { page, ctx } = await boot([welcome({ games: games.list() })]);
        try {
          await openFromMenu(page, 'openSettings');
          await page.waitForSelector('#modal-overlay .modal-sheet', { timeout: 5000 });
          await settle(page);
          const r = await page.evaluate(MEASURE, within('#modal-overlay .modal-sheet'));
          assert.ok(r.count >= 3, `expected the settings controls, found ${r.count}`);
          rules(r);
          // the dialog scrolls inside itself when it is taller than the screen: its last control must be scrollable into view
          // scroll the last enabled control into view, then check it is actually on screen and inside the dialog
          const reach = await page.evaluate(() => {
            const sheet = document.querySelector('#modal-overlay .modal-sheet');
            const cs = getComputedStyle(sheet);
            const controls = [...sheet.querySelectorAll('button, input, select, textarea, a[href]')].filter((el) => !el.disabled && !el.closest('[hidden],[aria-hidden=true]') && el.getBoundingClientRect().width > 0);
            const last = controls[controls.length - 1];
            if (!last) return { none: true };
            last.scrollIntoView({ block: 'end' });
            const r = last.getBoundingClientRect(); const s = sheet.getBoundingClientRect();
            return { none: false, overflowY: cs.overflowY, onScreen: r.top >= -1 && r.bottom <= innerHeight + 1, inSheet: r.top >= s.top - 1 && r.bottom <= s.bottom + 1 };
          });
          assert.equal(reach.none, false, 'the settings dialog has no enabled control');
          assert.ok(reach.onScreen, `the last control of the settings dialog cannot be reached on screen (overflow-y: ${reach.overflowY})`);
          assert.ok(reach.inSheet, 'the last control is outside the dialog');
        } finally { await ctx.close(); }
      });
    }
  } finally {
    await browser.close();
    srv.server.close();
  }
  if (failed) { console.error(`\n${failed} account-screen check(s) failed`); process.exit(1); }
  console.log('\nall account-screen checks passed');
})().catch((e) => { console.error(e); process.exit(1); });
