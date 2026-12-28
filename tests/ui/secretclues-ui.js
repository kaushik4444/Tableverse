'use strict';
// Secret Clues in a real browser: the key only for clue givers, giving a clue, marking and turning words over, typing through a redraw, all sizes.
const assert = require('node:assert/strict');
const { serve, loadPlaywright, sessionOk } = require('./harness');
const { table, fits, SIZES } = require('./wordgame-table');
const { chromium } = loadPlaywright();
let passed = 0, failed = 0;
async function test(name, fn) { try { await fn(); passed++; console.log('  ok  ' + name); } catch (e) { failed++; console.error('FAIL  ' + name + '\n' + e.stack); } }

(async () => {
  const { server, url } = await serve({ 'GET /api/auth/session': () => sessionOk() });
  const browser = await chromium.launch();
  const open = (n, o) => table(browser, url, 'secretclues', n, o);
  const giving = (v) => v.phase === 'clue' && v.myTurn, guessing = (v) => v.phase === 'guess' && v.myTurn;

  await test('a clue giver sees who owns every word, by shape and by name; a guesser and a watcher see only the turned ones', async () => {
    const a = await open(4, { until: giving });
    assert.equal(await a.page.locator('.sc-w').count(), 25); assert.equal(await a.page.locator('.sc-w .sc-shape').count(), 25);
    assert.match(await a.page.locator('.sc-w.k3').getAttribute('aria-label'), /the trap/);
    await a.ctx.close();
    for (const o of [{ until: (v) => guessing(v) && v.clues.length > 2 }, { viewer: null, until: (v) => v.phase === 'guess' && v.clues.length > 2 }]) {
      const b = await open(4, o), up = b.g.view(null).cells.filter((c) => c.up).length;
      assert.equal(await b.page.locator('.sc-w .sc-shape').count(), up); assert.equal(await b.page.locator('.sc-w.key').count(), 0);
      if (o.viewer === null) assert.equal(await b.page.locator('.sc-w[data-word], .sc-form').count(), 0, 'a watcher has nothing to press');
      await b.ctx.close();
    }
  });

  await test('giving a clue: the word and the number go out; a refused clue stays in the box', async () => {
    const t = await open(4, { until: giving }), input = t.page.locator('.sc-input'), board = t.g.view('me').cells[0].w;
    await input.fill(board); await t.page.click('.sc-give'); await t.sync();
    assert.equal(t.refused.length, 1); assert.equal(await input.inputValue(), board, 'nothing typed is lost');
    await input.fill('Zyzzyva'); await t.page.click('[data-sc="more"]'); await t.page.keyboard.press('Tab'); await input.press('Enter');
    assert.deepEqual((await t.sync()).at(-1), { type: 'clue', word: 'zyzzyva', count: 3 });
    assert.match(await t.page.textContent('.sc-clue'), /zyzzyva/); assert.equal(await t.page.locator('.sc-form').count(), 0);
    assert.deepEqual(t.errors, []); await t.ctx.close();
  });

  await test('the table redraws while somebody types: the same box keeps its text, the cursor and the focus', async () => {
    const t = await open(8, { until: giving }), input = t.page.locator('.sc-input');
    await input.click(); await t.page.keyboard.type('oce');
    await t.page.evaluate(() => { window.__box = document.querySelector('.sc-input'); window.__blurs = 0; window.__box.addEventListener('blur', () => window.__blurs++); window.__box.setSelectionRange(1, 1); });
    for (let k = 0; k < 4; k++) await t.push();
    await t.page.keyboard.type('X');
    assert.deepEqual(await t.page.evaluate(() => [document.querySelector('.sc-input') === window.__box, document.activeElement === window.__box, window.__blurs, window.__box.value]), [true, true, 0, 'oXce']);
    assert.equal(await t.page.locator('.wz-top').count(), 1); assert.equal(await t.page.locator('.wz').count(), 1); await t.ctx.close();
  });

  await test('guessing: a tap marks for the team, a second look, then the button turns the word over', async () => {
    const t = await open(6, { until: (v) => guessing(v) && v.marks.every((m) => m.seat !== v.me) });
    assert.ok(await t.page.locator('.sc-turn').isDisabled());
    const i = t.g.view('me').cells.findIndex((c) => !c.up);
    await t.page.click(`[data-word="${i}"]`); assert.deepEqual(await t.sync(), [{ type: 'mark', index: i }]);
    assert.equal(await t.page.locator(`[data-word="${i}"]`).getAttribute('aria-pressed'), 'true'); assert.equal(await t.page.locator(`[data-word="${i}"] .sc-marks .me`).count(), 1);
    await t.page.click('.sc-turn'); assert.deepEqual(await t.sync(), [{ type: 'reveal', index: i }]);
    assert.ok(t.g.view(null).cells[i].up); assert.equal(await t.page.locator('.sc-w.up').count(), t.g.view(null).cells.filter((c) => c.up).length);
    if (t.g.view('me').phase === 'guess' && t.g.view('me').myTurn) { await t.page.click('[data-sc="stop"]'); assert.deepEqual(await t.sync(), [{ type: 'endTurn' }]); }
    assert.deepEqual(t.errors, []); await t.ctx.close();
  });

  await test('all sizes with 8 players: the board, the clue and the buttons fit; the round summary shows Ready and the open key', async () => {
    await Promise.all(SIZES.map(async (size) => {
      for (const until of [giving, (v) => guessing(v) && v.clues.length > 4, (v) => v.phase === 'roundEnd']) {
        const t = await open(8, { size, until });
        if (t.g.view(null).phase === 'roundEnd') { await t.push({ gate: { ready: [], waiting: ['me', 'p1'] } }); assert.equal(await t.page.locator('[data-ready-here] [data-act="readyUp"]').count(), 1); assert.equal(await t.page.locator('.sc-w .sc-shape').count(), 25); }
        const f = await fits(t.page, '.sc-w, .sc-dock button, .sc-input');
        assert.deepEqual(f, { wide: false, small: 0 }, size.join('x'));
        assert.deepEqual(await t.page.evaluate(() => [...document.querySelectorAll('.sc-w')].filter((c) => c.querySelector('.sc-t').getBoundingClientRect().width > c.getBoundingClientRect().width).map((c) => c.textContent)), [], `every word inside its card at ${size.join('x')}`);
        await t.ctx.close();
      }
    }));
  });

  await browser.close(); server.close();
  console.log(`\n${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
})();
