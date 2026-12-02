'use strict';
// A paused friends switch empties only its own groups: a table invitation still shows in the bell while friends are off.
// Covers the client half of the switch (loadSocial reads each group on its own; a 503 "feature_paused" is not an error).
const assert = require('node:assert/strict');
const { serve, scriptedPage, loadPlaywright, sessionOk, welcome } = require('./harness');
const games = require('../../games');
const { chromium } = loadPlaywright();

const paused = (feature) => ({ __status: 503, body: { ok: false, error: 'Friends is paused on Tableverse right now. Please try again later.', code: 'feature_paused', feature } });

(async () => {
  const { server, url } = await serve({
    'GET /api/auth/session': () => sessionOk(),
    'GET /api/me/friends': () => paused('friends'),
    'GET /api/me/friend-requests?direction=incoming': () => paused('friends'),
    'GET /api/me/friend-requests?direction=outgoing': () => paused('friends'),
    'GET /api/me/table-invitations?direction=incoming': () => ({ ok: true, invitations: [{ id: 'i1', username: 'zoe', display_name: 'Zoe', game_id: 'wizard', room_code: 'KQRTVX', expires_at: new Date(Date.now() + 3600e3).toISOString() }] }),
    'GET /api/me/table-invitations?direction=outgoing': () => ({ ok: true, invitations: [] }),
  });
  const browser = await chromium.launch();
  const lobby = [welcome({ games: games.list() }), { t: 'state', view: null, room: { code: 'ABCDEF', gameId: 'wizard', hostId: 'me', status: 'lobby', options: {}, visibility: 'public', seats: 4, min: 3, max: 6, seatLabels: null, deadline: null, now: Date.now(), spectators: [], members: [{ id: 'me', name: 'Aarav', bot: false, avatar: '🧙', connected: true }] } }];
  let failed = 0;
  try {
    const { page, ctx } = await scriptedPage(browser, { viewport: { width: 390, height: 844 }, messages: lobby });
    await page.goto(url + '/');
    await page.waitForSelector('.tb-bell .bell-count', { timeout: 8000 });
    assert.equal(await page.textContent('.tb-bell .bell-count'), '1', 'only the table invitation is counted');
    await page.click('.tb-bell');
    const groups = (await page.locator('.bell-panel .bell-group').allTextContents()).map((g) => g.replace(/\s+/g, ' ').trim());
    assert.deepEqual(groups, ['Table invitations 1'], 'the paused friend groups are empty, not an error');
    assert.equal(await page.locator('.bell-panel').getByText(/paused on Tableverse/).count(), 0, 'a pause is not shown as a load error');
    await ctx.close();
    console.log('  ok  friends paused: the table invitation still shows; no error for the paused groups');
  } catch (e) { failed++; console.error('FAIL  friends paused\n' + (e.stack || e)); }
  await browser.close(); server.close();
  console.log(`\n${1 - failed} friends pause tests passed, ${failed} failed`);
  process.exitCode = failed ? 1 : 0;
})();
