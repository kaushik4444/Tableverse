'use strict';
// Name Place Animal Thing in a real browser: typing is never lost, the boxes stay above a phone's keyboard, stop, approvals, scores, all sizes.
const assert = require('node:assert/strict');
const { serve, loadPlaywright, sessionOk } = require('./harness');
const { table, fits, SIZES } = require('./wordgame-table');
const { chromium } = loadPlaywright();
let passed = 0, failed = 0;
async function test(name, fn) { try { await fn(); passed++; console.log('  ok  ' + name); } catch (e) { failed++; console.error('FAIL  ' + name + '\n' + e.stack); } }

(async () => {
  const { server, url } = await serve({ 'GET /api/auth/session': () => sessionOk() });
  const browser = await chromium.launch();
  const open = (n, o) => table(browser, url, 'placeanimal', n, o);
  const box = (t, i) => t.page.locator('.pa-in').nth(i);
  const written = (t) => t.page.$$eval('.pa-in', (l) => l.map((i) => i.value));

  await test('the table redraws at every move of the others: the same boxes stay, with text, cursor and focus', async () => {
    const t = await open(8), L = t.g.view('me').letter;
    await box(t, 0).click(); await t.page.keyboard.type(L + 'abc');
    await t.page.evaluate(() => { window.__box = document.querySelector('.pa-in'); window.__blurs = 0; window.__box.addEventListener('blur', () => window.__blurs++); window.__box.setSelectionRange(1, 1); });
    for (let k = 1; k < 8; k++) { t.step('p' + k); await t.push(); await t.page.keyboard.type(String.fromCharCode(96 + k)); }
    assert.deepEqual(await t.page.evaluate(() => [document.querySelector('.pa-in') === window.__box, document.activeElement === window.__box, window.__blurs, window.__box.value]), [true, true, 0, L + 'abcdefg' + 'abc']);
    assert.equal(await t.page.locator('.wz-top').count(), 1); assert.equal(await t.page.locator('.pa-people').count(), 1); assert.equal(await t.page.locator('.ct-timer').count(), 1);
    assert.deepEqual(t.errors, []); await t.ctx.close();
  });

  await test('what is typed goes to the server by itself, and comes back after a reload and on another device', async () => {
    const t = await open(3), L = t.g.view('me').letter;
    await box(t, 1).fill(L + 'erlin'); await t.page.waitForTimeout(900); await t.sync();
    assert.equal(t.g.view('me').mine[1], L + 'erlin');
    await box(t, 2).fill(L + 'ear'); await t.page.reload(); await t.page.waitForSelector('.pa-in');
    assert.deepEqual(await written(t), ['', L + 'erlin', L + 'ear', ''], 'also the word the server had not heard yet');
    const d = await t.elsewhere();
    assert.deepEqual(await written(d), ['', L + 'erlin', '', ''], 'another device gets the server\'s copy');
    await d.ctx.close();
    await t.ctx.close();
  });

  await test('with the keyboard open all four boxes and the button stay in the half of the screen that is left', async () => {
    for (const [w, h, left] of [[393, 659, 360], [320, 568, 272], [844, 390, 215]]) {
      const t = await open(8, { size: [w, h] });
      await box(t, 3).click(); await t.page.waitForTimeout(80);
      const bottom = await t.page.evaluate(() => Math.max(...[...document.querySelectorAll('.pa-in, .pa-stop .btn')].map((e) => e.getBoundingClientRect().bottom)));
      const top = await t.page.evaluate(() => document.querySelector('.pa-letter').getBoundingClientRect().top);
      assert.ok(top >= -4 && bottom <= left, `${w}x${h}: from ${top} to ${bottom}, ${left} is free`); await t.ctx.close();
    }
  });

  await test('Enter walks to the next empty box; Stop appears when four words fit the letter; the last seconds count down and send at once', async () => {
    const t = await open(2), L = t.g.view('me').letter;
    await box(t, 0).click();
    for (let i = 0; i < 3; i++) { await t.page.keyboard.type(L + 'ooo'); await t.page.keyboard.press('Enter'); }
    assert.equal(await t.page.locator('.pa-big').count(), 0); await t.page.keyboard.type('9wrong'); assert.equal(await t.page.locator('.pa-line.off').count(), 1); assert.equal(await t.page.locator('.pa-big').count(), 0);
    await box(t, 3).fill(L + 'ooo'); await t.page.click('.pa-big'); await t.sync();
    assert.equal(t.g.view('me').phase, 'grace'); assert.ok(await box(t, 0).isDisabled()); assert.match(await t.page.textContent('.pa-hurry'), /You called stop/);
    await t.ctx.close();
    const u = await open(2), M = u.g.view('me').letter;
    await box(u, 0).click(); await u.page.keyboard.type(M + 'aa');
    u.g.act('p1', { type: 'finish', round: 1, answers: Array(4).fill(M + 'ooo') }); await u.push();
    assert.equal(await u.page.evaluate(() => document.activeElement.className), 'pa-in', 'still typing');
    await u.page.waitForTimeout(250); await u.sync(); assert.equal(u.g.view('me').mine[0], M + 'aa');
    const a = Number(await u.page.textContent('.pa-secs')); await u.page.waitForTimeout(1300); assert.ok(Number(await u.page.textContent('.pa-secs')) < a);
    await u.ctx.close();
  });

    await test('before everybody is ready the letter is hidden and no box takes text; a rematch starts with empty boxes; votes carry names', async () => {
      const H = require('./harness'), games = require('../../games'), names = ['Ann', 'Bo', 'Cy'], ids = ['me', 'p1', 'p2'];
      const [wel, st] = H.tableMessages('placeanimal', names.map((name) => ({ name }))), at = (g, gate) => ({ ...st, room: { ...st.room, gate }, view: JSON.parse(JSON.stringify(g.view('me'))) });
      const fresh = () => games.get('placeanimal').create(ids.map((id, i) => ({ id, name: names[i] })), {}, () => 0.3), first = fresh(), L = first.view('me').letter;
      const { page, ctx } = await H.scriptedPage(browser, { viewport: { width: 1280, height: 800 }, messages: [wel, at(first, { ready: ['me'], waiting: ['p1', 'p2'] })] }), push = async (m) => { await page.evaluate((x) => window.__push(x), m); await page.waitForTimeout(250); };
      await page.goto(url + '/'); await page.waitForSelector('.pa-in'); await page.waitForTimeout(250);
      const boxes = () => page.evaluate(() => [...document.querySelectorAll('.pa-in')].map((e) => [e.disabled, e.value]));
      assert.deepEqual(await boxes(), Array(4).fill([true, ''])); assert.ok(!(await page.textContent('.wz.pa .wz-status, .wz.pa')).includes(`begin with ${L}`), 'the letter is not given away');
      await push(at(first, null)); assert.deepEqual(await boxes(), Array(4).fill([false, ''])); await page.locator('.pa-in').first().fill(`${L}zorg`); await page.waitForTimeout(100);
      await push(at(fresh(), { ready: [], waiting: ids })); assert.deepEqual(await boxes(), Array(4).fill([true, '']), 'the same table, round and letter, but another game'); await push(at(fresh(), null)); assert.deepEqual((await boxes()).map((b) => b[1]), ['', '', '', '']);
      const g = fresh(); ids.forEach((id) => { g.act(id, { type: 'draft', round: 1, answers: id === 'me' ? ['', '', '', ''] : [`${L}q${id}`.replace(/\d/, id === 'p1' ? 'a' : 'b'), '', '', ''] }); }); ids.forEach((id) => g.act(id, { type: 'endTurn' }));
      g.act('me', { type: 'approve', seat: 1, box: 0 }); g.act('p2', { type: 'approve', seat: 1, box: 0 }); await push(at(g, null)); assert.deepEqual(await page.locator('.pa-by').allTextContents().then((l) => l.map((t) => t.trim().split(/\s*(?=You)/).pop())), ['You, Cy']); await ctx.close();
    });

  await test('answers are shown as text, never as markup; a word not on the list needs approvals, and a tap approves it', async () => {
    const t = await open(3), L = t.g.view('me').letter;
    t.g.act('p1', { type: 'draft', round: 1, answers: [`${L}<img src=x>&"'`, L + 'x', '', ''] });
    for (const id of ['me', 'p1', 'p2']) t.g.act(id, { type: 'endTurn' }); await t.push();
    assert.equal(await t.page.locator('.pa-answers .pa-text img').count(), 0); assert.ok((await t.page.textContent('[data-approve="1.0"]')).includes('<img src=x>'));
    assert.equal(await t.page.locator('[data-approve="1.0"].out').count(), 1, 'nobody has approved it yet');
    await t.page.click('[data-approve="1.0"]'); assert.deepEqual(await t.sync(), [{ type: 'approve', seat: 1, box: 0 }]);
    assert.match(await t.page.textContent('[data-approve="1.0"]'), /1\/2/);
    t.g.act('p2', { type: 'approve', seat: 1, box: 0 }); await t.push();
    assert.equal(await t.page.locator('[data-approve="1.0"].out').count(), 0, 'two of three approve it, so it stands');
    assert.match(await t.page.textContent('[data-approve="1.0"]'), /2\/2/);
    assert.equal(await t.page.locator('.pa-list [data-approve^="0."]').count(), 0, 'not your own');
    await t.page.click('[data-pa="next"]'); assert.equal(await t.page.locator('.pa-tabs .on').textContent(), 'Place');
    await t.page.click('[data-pa="done"]'); assert.deepEqual(await t.sync(), [{ type: 'done' }]); assert.deepEqual(t.errors, []); await t.ctx.close();
  });

  await test('all sizes with 8 players: writing, checking and scores fit, and the answers can be read before Ready', async () => {
    await Promise.all(SIZES.map(async (size) => {
      for (const phase of ['write', 'check', 'roundEnd']) {
        const t = await open(8, { size, until: (v) => v.phase === phase });
        if (phase === 'roundEnd') {
          await t.push({ gate: { ready: [], waiting: ['me', 'p1'] } });
          if (size[0] < 900) { await t.page.click('[data-tab="2"]'); assert.equal(await t.page.locator('.pa-tabs .on').textContent(), 'Place'); }
          assert.equal(await t.page.locator('.pa-col.show .pa-pts, .pa-col .pa-pts').first().count(), 1);
        }
        assert.deepEqual(await fits(t.page, '.pa button, .pa-in'), { wide: false, small: 0 }, `${phase} ${size.join('x')}`); await t.ctx.close();
      }
    }));
  });

  await browser.close(); server.close();
  console.log(`\n${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
})();
