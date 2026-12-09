'use strict';
// Settings: the table look row shows which looks the level has reached, and choosing one changes the table background.
const assert = require('node:assert/strict');
const { serve, scriptedPage, loadPlaywright, welcome, sessionOk, closeOpenContexts, tableMessages } = require('./harness');
const { chromium } = loadPlaywright();

let passed = 0; let failed = 0;
async function test(name, fn) { try { await fn(); passed++; console.log('  ok  ' + name); } catch (e) { failed++; console.error('FAIL  ' + name + '\n' + e.stack); } }

(async () => {
  const profile = () => ({ ok: true, profile: { id: 'me', username: 'aarav', display_name: 'Aarav', avatar: '🧙', created_at: '2026-01-01T00:00:00Z' },
    stats: { progress: { account: { level: 4, into: 0, need: 100, minutes: 0 }, games: {}, penalisedLeaves: 0 }, today: { games: 1, goal: 3, done: false, windowHours: 24 } },
    welcomeBack: null });
  const { server, url } = await serve({ 'GET /api/auth/session': () => sessionOk(), 'GET /api/me/profile': () => profile() });
  const browser = await chromium.launch();
  const { page, ctx } = await scriptedPage(browser, { messages: [welcome({ games: [] })] });
  // the default appearance is light; looks are a dark-appearance feature, so these tests start in dark
  await page.addInitScript(() => { try { if (!localStorage.getItem('tv_theme')) localStorage.setItem('tv_theme', 'dark'); } catch (e) {} });
  await page.goto(url + '/');
  await page.waitForSelector('.tb-avatar-btn', { timeout: 10000 });

  await test('the account menu shows today\'s goal', async () => {
    await page.click('.tb-avatar-btn');
    assert.match(await page.locator('.menu .goal').first().innerText(), /Today: 1 of 3 games/);
  });

  await test('at level 4 the midnight and ember looks are shown as open or locked accordingly', async () => {
    if (!(await page.locator('.menu').count())) await page.click('.tb-avatar-btn');
    await page.locator('[data-act="openSettings"]').click();
    const group = page.locator('[aria-label="Table look"]');
    assert.equal(await group.locator('button[data-skin="classic"]').isEnabled(), true);
    assert.equal(await group.locator('button[data-skin="midnight"]').isEnabled(), true, 'level 3 is open at level 4');
    assert.equal(await group.locator('button[data-skin="ember"]').isEnabled(), false, 'level 5 is locked at level 4');
    assert.match(await group.locator('button[data-skin="gold"]').innerText(), /level 8/);
  });

  await test('choosing an open look changes the table background colours', async () => {
    await page.locator('[aria-label="Table look"] button[data-skin="midnight"]').click();
    const felt = await page.evaluate(() => document.documentElement.style.getPropertyValue('--skin-felt-1').trim());
    assert.equal(felt.toLowerCase(), '#1b2b4a');
  });

  await test('the look shows on the page background, and the light appearance keeps its own colours', async () => {
    await page.locator('[aria-label="Table look"] button[data-skin="midnight"]').click();
    // the page background is painted with the look, not only the variable: html uses the look's dark colour
    assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).backgroundColor), 'rgb(8, 13, 28)');
    await page.locator('[aria-label="Appearance"] button[data-theme="light"]').click();
    assert.equal(await page.evaluate(() => document.documentElement.style.getPropertyValue('--skin-felt-1').trim()), '', 'the look is not applied in the light appearance');
    assert.notEqual(await page.evaluate(() => getComputedStyle(document.documentElement).backgroundColor), 'rgb(8, 13, 28)');
    await page.locator('[aria-label="Appearance"] button[data-theme="dark"]').click();
  });

  await test('the table felt takes the chosen look', async () => {
    const t = await scriptedPage(browser, { viewport: { width: 390, height: 844 }, messages: tableMessages('wizard', [{ name: 'Aarav' }, { name: 'Bo' }, { name: 'Cy' }]) });
    await t.page.addInitScript(() => { try { localStorage.setItem('tv_skin', 'midnight'); localStorage.setItem('tv_theme', 'dark'); } catch (e) {} });
    await t.page.goto(url + '/');
    await t.page.waitForSelector('.pt-felt', { timeout: 10000 });
    // the look waits for the account level (profile), so wait for it to be applied before reading the felt
    await t.page.waitForFunction(() => document.documentElement.style.getPropertyValue('--skin-felt-1').trim().toLowerCase() === '#1b2b4a', null, { timeout: 10000 });
    const felt = await t.page.evaluate(() => getComputedStyle(document.querySelector('.pt-felt')).backgroundImage);
    // the old fixed green (#1b5640 / #123a2b) is gone; the felt is drawn from the chosen look (Midnight is open at level 4)
    assert.doesNotMatch(felt, /rgb\(27, 86, 64\)|rgb\(18, 58, 43\)/);
    assert.match(felt, /rgb\(27, 43, 74\)/, 'the felt is drawn from the chosen look');
    await t.ctx.close();
  });

  console.log(`\n${passed} table-look UI tests passed, ${failed} failed`);
  await closeOpenContexts(); await browser.close(); server.close();
  process.exit(failed ? 1 : 0);
})();
