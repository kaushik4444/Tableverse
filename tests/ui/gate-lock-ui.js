'use strict';
// While this seat has not pressed Ready, a game takes no action: a flick on the board or a card press sends nothing, and the
// Ready button blinks. Ready itself still works.
const assert = require('node:assert/strict');
const { serve, scriptedPage, loadPlaywright, tableMessages, sessionOk } = require('./harness');
const { chromium } = loadPlaywright();

let passed = 0; let failed = 0;
async function test(name, fn) { try { await fn(); passed++; console.log('  ok  ' + name); } catch (e) { failed++; console.error('FAIL  ' + name + '\n' + e.stack); } }
const people = [{ name: 'Aarav' }, { name: 'Bo' }];

(async () => {
  const { server, url } = await serve({ 'GET /api/auth/session': () => sessionOk() });
  const browser = await chromium.launch();
  const waiting = (gameId, ready = []) => {
    const seats = gameId === 'wizard' ? [...people, { name: 'Cy' }] : gameId === 'twentynine' ? [...people, { name: 'Cy' }, { name: 'Dee' }] : people;
    const ids = seats.map((_, i) => (i === 0 ? 'me' : 'p' + i));
    return tableMessages(gameId, seats, { roomExtra: { status: 'playing', gate: { ready, waiting: ids.filter((x) => !ready.includes(x)) } } });
  };
  const open = async (msgs) => {
    const { page, ctx } = await scriptedPage(browser, { messages: msgs, viewport: { width: 1280, height: 900 } });
    await page.goto(url + '/');
    await page.waitForSelector('[data-ready-here]', { timeout: 8000 });
    await page.waitForTimeout(300);
    return { page, ctx };
  };
  const acts = (page) => page.evaluate(() => (window.__sent || []).filter((m) => m.t === 'act').length);
  try {
    await test('carrom: setting the striker and pulling it send nothing before Ready; after Ready the same pull is sent', async () => {
      const pull = async (page) => {
        const st = await page.evaluate(() => { const s = document.querySelector('.cb-svg [data-id="striker"]'); if (!s) return null; const b = s.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; });
        if (!st) return 'no striker';
        await page.mouse.move(st.x, st.y); await page.mouse.down(); await page.mouse.move(st.x, st.y + 70, { steps: 8 }); await page.mouse.up();
        await page.waitForTimeout(200);
        return 'ok';
      };
      const locked = await open(waiting('carrom'));
      try {
        const before = await locked.page.evaluate(() => document.querySelector('[data-slider]').getAttribute('aria-valuenow'));
        const tr = await locked.page.evaluate(() => { const b = document.querySelector('.cb-track').getBoundingClientRect(); return { l: b.left, r: b.right, y: b.top + b.height / 2 }; });
        await locked.page.mouse.click(tr.l + 4, tr.y); await locked.page.waitForTimeout(150);
        assert.equal(await locked.page.evaluate(() => document.querySelector('[data-slider]').getAttribute('aria-valuenow')), before, 'the striker moved on the slider before Ready');
        assert.equal(await pull(locked.page), 'ok');
        assert.equal(await acts(locked.page), 0, 'a flick was sent while Ready is pending');
      } finally { await locked.ctx.close(); }
      const ready = await open(waiting('carrom', ['me']));
      try {
        assert.equal(await pull(ready.page), 'ok');
        assert.equal(await acts(ready.page), 0, 'this seat is ready, but the other is not: nobody plays yet');
        const [, state] = waiting('carrom', ['me']); state.room.gate = null;
        await ready.page.evaluate((m) => window.__push(m), state); await ready.page.waitForTimeout(200);
        assert.equal(await pull(ready.page), 'ok');
        assert.equal(await acts(ready.page), 1, 'when everybody is ready, the pull is sent as a flick (proves the test can see a flick)');
      } finally { await ready.ctx.close(); }
    });
    await test('wizard: a card press is not sent before Ready, and the Ready button blinks', async () => {
      const { page, ctx } = await open(waiting('wizard'));
      try {
        const card = await page.evaluate(() => { const c = document.querySelector('#app .hand .card, #app .hand [class*="card"]'); if (!c) return null; const b = c.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; });
        if (card) { await page.mouse.click(card.x, card.y); await page.waitForTimeout(200); }
        assert.equal(await acts(page), 0, 'an action was sent while Ready is pending');
        const anim = await page.evaluate(() => getComputedStyle(document.querySelector('[data-act="readyUp"]')).animationName);
        assert.notEqual(anim, 'none', 'the Ready button should blink');
      } finally { await ctx.close(); }
    });
    for (const mine of [[], ['me']]) {
      await test(`every game: before everybody is ready no box, slider or list of the game can be used (${mine.length ? 'I am ready, the other is not' : 'nobody is ready'})`, async () => {
        const games = require('../../games').list().filter((g) => g.seats.max > 1 && !g.ownReadyUp).map((g) => g.id), left = [...games], open2 = [];
        await Promise.all(Array.from({ length: 6 }, async () => {
          for (let id; (id = left.shift());) {
            const def = require('../../games').get(id), n = Math.max(2, def.seats.min), names = ['Aarav', 'Bo', 'Cy', 'Dee', 'Eva', 'Finn'].slice(0, n).map((name) => ({ name })), ids = names.map((_, i) => (i ? 'p' + i : 'me'));
            const { page, ctx } = await open(tableMessages(id, names, { roomExtra: { gate: { ready: mine, waiting: ids.filter((x) => !mine.includes(x)) } } }));
            const free = await page.evaluate(() => [...document.querySelectorAll('#app .wz :is(input, textarea, select)')].filter((e) => !e.disabled && !e.closest('.chat, [data-keep-open], [data-table-tools], .ready-box')).map((e) => e.className || e.type));
            if (free.length) open2.push(`${id}: ${free.join(', ')}`);
            if (await acts(page)) open2.push(`${id} sent a move by itself`);
            await ctx.close();
          }
        }));
        assert.deepEqual(open2, []);
      });
    }
    for (const gameId of ['wizard', 'twentynine']) {
      await test(`${gameId}: player cards open before Ready while the table remains locked`, async () => {
        const { page, ctx } = await open(waiting(gameId));
        try {
          assert.equal(await page.locator('.pt').evaluate((el) => getComputedStyle(el).pointerEvents), 'none');
          await page.locator('.pt [data-act="playerCard"][data-pid="p1"] .av').click({ timeout: 3000 });
          await page.waitForSelector('#modal-overlay .modal-body[data-card="p1"]');
          assert.equal(await page.locator('#app.gate-locked').count(), 1);
          assert.equal(await acts(page), 0, 'opening a player card must not send a game action');
        } finally { await ctx.close(); }
      });
    }
    await test('keyboard navigation and rules work before Ready, and home actions work after leaving', async () => {
      const { page, ctx } = await open(waiting('carrom'));
      try {
        const tools = page.locator('[data-act="toggleTools"]');
        await tools.focus();
        await page.evaluate(() => {
          window.__tabEvents = 0;
          document.addEventListener('keydown', (e) => { if (e.key === 'Tab') window.__tabEvents++; });
        });
        await page.keyboard.press('Tab');
        assert.equal(await tools.evaluate((el) => el === document.activeElement), false, 'Tab moves focus off the menu opener');
        await page.keyboard.press('Shift+Tab');
        assert.equal(await tools.evaluate((el) => el === document.activeElement), true, 'Shift+Tab returns focus to the opener');
        assert.equal(await page.evaluate(() => window.__tabEvents), 0, 'game key listeners never receive Tab');
        await page.keyboard.press('Space');
        await page.locator('.tb-pop').getByRole('button', { name: 'How to play' }).click({ timeout: 5000 });
        await page.waitForSelector('.ht-overlay');
        await page.keyboard.press('Escape');
        assert.equal(await acts(page), 0, 'menu and rules keys do not send game actions');
        assert.equal(await page.locator('#app.gate-locked').count(), 1, 'the game is still locked before Ready');
        await page.evaluate(() => window.__push({ t: 'left' }));
        await page.locator('.game-tile[data-game="carrom"]').click();
        await page.locator('.game-sheet [data-act="create"][data-game="carrom"]').click();
        await page.waitForFunction(() => window.__sent.some((m) => m.t === 'create' && m.gameId === 'carrom'));
      } finally { await ctx.close(); }
    });
    for (const gameId of ['memorymatch', 'dotsboxes', 'sudoku', 'resourceisles']) {
      await test(`${gameId}: before Ready the board looks inactive, and clicking every control sends nothing`, async () => {
        const { page, ctx } = await open(waiting(gameId));
        try {
          const clicked = await page.evaluate(() => {
            const sel = '#app .wz > :not(.wz-top):not(.wz-status):not(.ready-slot):not(.overlay) button';
            const buttons = [...document.querySelectorAll(sel)];
            buttons.forEach((b) => b.click());
            return buttons.length;
          });
          await page.waitForTimeout(150);
          // Resource Isles shows no button on its board or dock before Ready (its build and trade controls appear only once play starts),
          // so the "has controls" premise does not apply to it. Its other checks still run: nothing is sent and the board takes no taps.
          if (gameId !== 'resourceisles') assert.ok(clicked > 0, 'the board has controls to click');
          assert.equal(await acts(page), 0, 'an action was sent while Ready is pending');
          const inert = await page.evaluate(() => {
            const board = document.querySelector('#app .wz > :not(.wz-top):not(.wz-status):not(.ready-slot):not(.overlay)');
            return board ? getComputedStyle(board).pointerEvents : 'none';
          });
          assert.equal(inert, 'none', 'the board takes no taps before Ready');
        } finally { await ctx.close(); }
      });
    }
    await test('Ready itself is sent, and nothing else is', async () => {
      const { page, ctx } = await open(waiting('carrom'));
      try {
        await page.click('[data-act="readyUp"]');
        await page.waitForTimeout(200);
        const sent = await page.evaluate(() => (window.__sent || []).map((m) => m.t));
        assert.ok(sent.includes('ready'), 'the ready message is sent');
        assert.equal(await acts(page), 0);
      } finally { await ctx.close(); }
    });
  } finally {
    await browser.close(); server.close();
  }
  console.log(`\ngate lock ui: ${passed} passed, ${failed} failed`);
  if (failed) process.exitCode = 1;
})();
