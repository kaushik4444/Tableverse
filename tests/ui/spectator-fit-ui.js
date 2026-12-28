'use strict';
// A seated player with spectators watching, at 360x640. The watchers' pill sits above the table, so the game must still fit:
// every visible button of the seated player has to end above the bottom of the screen. Games that reserve a full viewport
// (Poker's felt, Carrom's board) used to push the bottom actions below it.
const assert = require('node:assert/strict');
const { tableMessages, serve, scriptedPage, loadPlaywright, closeOpenContexts, sessionOk } = require('./harness');
const games = require('../../games');

const PLAYERS = [{ name: 'Aarav' }, { name: 'Bea' }, { name: 'Chen' }, { name: 'Dara' }];
const CASES = ['poker', 'carrom', 'pool', 'cuppong'];

(async () => {
  const { chromium } = loadPlaywright();
  const srv = await serve({ 'GET /api/auth/session': () => sessionOk() });
  const browser = await chromium.launch();
  const failures = [];
  try {
    for (const id of CASES) {
      const def = games.get(id);
      const n = Math.max(def.seats.min, Math.min(def.seats.max, PLAYERS.length));
      const msgs = tableMessages(id, PLAYERS.slice(0, n), { seed: 3 });
      const [welcome, state] = msgs;
      welcome.id = 'me'; welcome.name = 'Aarav';
      state.room.spectators = [{ id: 'w1', name: 'Watcher' }, { id: 'w2', name: 'Other' }];
      const { page, ctx } = await scriptedPage(browser, { messages: msgs, viewport: { width: 360, height: 640 } });
      try {
        await page.goto(srv.url + '/');
        await page.waitForFunction(() => [...document.getElementById('app').children].some((c) => c.id !== 'watchers' && c.getBoundingClientRect().height > 40), null, { timeout: 15000 });
        await page.waitForTimeout(400);
        const r = await page.evaluate(() => {
          const pill = document.getElementById('watchers');
          const pillShown = !!pill && !pill.hidden && pill.getBoundingClientRect().height > 0;
          const buttons = [...document.querySelectorAll('#app button')].filter((b) => {
            const rc = b.getBoundingClientRect();
            return rc.width > 0 && rc.height > 0 && getComputedStyle(b).visibility !== 'hidden' && !b.closest('[hidden]');
          });
          const lowest = buttons.reduce((m, b) => Math.max(m, b.getBoundingClientRect().bottom), 0);
          return { pillShown, lowest, screen: window.innerHeight, count: buttons.length };
        });
        assert.ok(r.pillShown, `${id}: the watchers' pill is not shown`);
        assert.ok(r.count > 0, `${id}: no buttons found for the seated player`);
        if (r.lowest > r.screen + 1) failures.push(`${id}: a button ends at ${Math.round(r.lowest)}px on a ${r.screen}px screen`);
        else console.log(`ok    ${id}: lowest button ${Math.round(r.lowest)}px, screen ${r.screen}px`);
      } finally { await ctx.close().catch(() => {}); }
    }
  } finally {
    await closeOpenContexts(); await browser.close(); srv.server.close();
  }
  if (failures.length) { console.error('\n' + failures.join('\n')); process.exit(1); }
  console.log(`\nspectator fit: ${CASES.length} passed, 0 failed`);
})().catch((e) => { console.error(e); process.exit(1); });
