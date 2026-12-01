'use strict';
// After a release, a signed-in player sees one popup with OK that lists the newest release's major and minor updates.
const assert = require('node:assert/strict');
const { serve, scriptedPage, loadPlaywright, sessionOk, closeOpenContexts } = require('./harness');
const { chromium } = loadPlaywright();

let passed = 0; let failed = 0;
async function test(name, fn) { try { await fn(); passed++; console.log('  ok  ' + name); } catch (e) { failed++; console.error('FAIL  ' + name + '\n' + e.stack); } }

(async () => {
  const browser = await chromium.launch();
  const profile = { ok: true, profile: { id: 'me', username: 'aarav', display_name: 'Aarav', avatar: '🧙', created_at: '2026-01-01T00:00:00Z' }, stats: { progress: { account: { level: 1, into: 0, need: 100, minutes: 0 }, games: {}, penalisedLeaves: 0 }, today: { games: 0, goal: 3, done: false, windowHours: 24 } }, welcomeBack: null };

  // one page load with the given session answer; returns the page, the server calls and the popup text
  async function load(session) {
    const { server, url } = await serve({ 'GET /api/auth/session': () => session, 'GET /api/me/profile': () => profile });
    const { page, ctx } = await scriptedPage(browser, { viewport: { width: 390, height: 844 }, messages: [] });
    await page.goto(url + '/');
    await page.waitForSelector('.tb-avatar-btn, .home, #app', { timeout: 10000 }).catch(() => {});
    await page.waitForTimeout(600);
    const release = await page.evaluate(() => (window.TV_RELEASES && window.TV_RELEASES[0]) || null);
    return { page, ctx, server, url, release };
  }

  await test('a player who has not seen the newest release gets the popup with the major and minor updates, and OK closes it', async () => {
    const { page, ctx, server, url, release } = await load(sessionOk({ releaseSeen: '2026-01-01' }));
    const popup = page.locator('[role="dialog"][aria-label="What’s new in Tableverse"]');
    await popup.waitFor({ timeout: 10000 });
    const text = await popup.innerText();
    assert.match(text, /Major updates/);
    const minors = release.items.filter((w) => w.level !== 'major');
    if (minors.length) assert.match(text, /Minor updates/);
    // voice: true items are hidden when voice chat is off (whats-new-data.js), which this session has
    for (const w of release.items.filter((x) => x.level === 'major' && !x.voice)) assert.ok(text.includes(w.title), 'major listed: ' + w.title);
    await popup.getByRole('button', { name: 'OK' }).click();
    assert.equal(await page.locator('[role="dialog"][aria-label="What’s new in Tableverse"]').count(), 0, 'OK closes the popup');
    await ctx.close(); server.close();
  });

  await test('a player who has seen the newest release does not get the popup', async () => {
    const probe = await load(sessionOk({ releaseSeen: '2000-01-01' }));
    const release = probe.release;
    await probe.ctx.close(); probe.server.close();
    assert.ok(release && release.date, 'the release data is on the page');
    const seen = await load(sessionOk({ releaseSeen: release.date }));
    await seen.page.waitForTimeout(400);
    assert.equal(await seen.page.locator('[role="dialog"][aria-label="What’s new in Tableverse"]').count(), 0);
    await seen.ctx.close(); seen.server.close();
  });

  await test('a session answer without releaseSeen (no account data) shows no popup', async () => {
    const { page, ctx, server } = await load(sessionOk());
    await page.waitForTimeout(400);
    assert.equal(await page.locator('[role="dialog"][aria-label="What’s new in Tableverse"]').count(), 0);
    await ctx.close(); server.close();
  });

  console.log(`\n${passed} release popup UI tests passed, ${failed} failed`);
  await closeOpenContexts(); await browser.close();
  process.exit(failed ? 1 : 0);
})();
