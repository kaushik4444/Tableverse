'use strict';
// Version history: focus moves into the dialog (onto Close), Tab cycles through its controls (the minor-update disclosures) and stays inside, and closing returns focus to the account button.
const assert = require('node:assert/strict');
const { serve, scriptedPage, loadPlaywright, sessionOk, welcome } = require('./harness');
const games = require('../../games');
const { chromium } = loadPlaywright();

(async () => {
  const { server, url } = await serve({ 'GET /api/auth/session': () => sessionOk(), 'GET /api/auth/csrf': () => ({ csrfToken: 'test-csrf' }),
    'GET /api/release-notes': () => ({ ok: true, releases: [{ date: '2030-05-04', items: [{ level: 'major', ico: '🎲', title: 'Written after this build', text: 'A <b>note</b>.' }, { level: 'minor', ico: '🎲', title: 'Run a tournament', text: 'Already in the app.' }] }] }) });
  const browser = await chromium.launch();
  try {
    const { page, ctx } = await scriptedPage(browser, { viewport: { width: 390, height: 844 }, messages: [welcome({ id: 'me', name: 'Aarav', games: games.list() }), { t: 'state', room: null, view: null }] });
    await page.goto(url + '/');
    await page.waitForSelector('.v2-me', { timeout: 8000 });
    await page.click('.v2-me');
    await page.click('.menu [data-act="openWhatsNew"]', { timeout: 5000 });
    await page.click('[data-modal-act="versionHistory"]', { timeout: 5000 });
    // A dialog that says "Loading the history" comes first, so wait for the history itself, not for any dialog.
    const dated = await page.waitForSelector('#modal-overlay .wn-release h3.wn-date', { timeout: 5000 }).catch(() => null);
    assert.ok(dated, 'each date is shown in its heading');
    assert.ok(await page.$('#modal-overlay .wn-minor > summary'), 'minor updates are behind a Show minor updates disclosure');
    assert.match(await page.locator('#modal-overlay .wn-release').first().innerText(), /2030[\s\S]*Written after this build[\s\S]*A <b>note<\/b>\./, 'a note written after this build comes first, as plain text');
    assert.equal(await page.locator('#modal-overlay .wn-release b', { hasText: /^Run a tournament$/ }).count(), 1, 'a note the app already has is not shown twice');
    const onClose = () => page.evaluate(() => document.activeElement && document.activeElement.hasAttribute('data-modal-close'));
    const inDialog = () => page.evaluate(() => { const a = document.activeElement; return !!a && !!a.closest('#modal-overlay [role="dialog"]'); });
    const onSummary = () => page.evaluate(() => !!document.activeElement && document.activeElement.tagName === 'SUMMARY');
    assert.ok(await onClose(), 'focus starts on Close');
    await page.keyboard.press('Tab');
    assert.ok(await onSummary(), 'Tab reaches a Show minor updates disclosure, so keyboard users can open minor updates');
    for (let i = 0; i < 8; i++) {
      await page.keyboard.press('Tab');
      assert.ok(await inDialog(), 'Tab cycles inside the dialog and never reaches the page behind');
    }
    await page.keyboard.press('Shift+Tab');
    assert.ok(await inDialog(), 'Shift+Tab stays inside the dialog');
    await page.click('#modal-overlay [data-modal-close]');
    await page.waitForSelector('#modal-overlay', { state: 'detached', timeout: 5000 });
    assert.ok(await page.evaluate(() => document.activeElement && document.activeElement.classList.contains('v2-me')), 'focus returns to the account button');
    console.log('  ok  Version history focus: Close, Tab trap, return focus');
    await ctx.close();
  } catch (e) { console.error('FAIL\n' + e.stack); process.exitCode = 1; }
  finally { await browser.close(); server.close(); }
})();
