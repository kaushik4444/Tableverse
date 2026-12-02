'use strict';
// Bingo in a real browser: your card, tapping a called number to mark it, the Bingo button, Mark for me, watchers and the result.
const assert = require('node:assert/strict');
const { serve, scriptedPage, loadPlaywright, tableMessages, sessionOk } = require('./harness');
const { chromium } = loadPlaywright();

let passed = 0; let failed = 0;
async function test(name, fn) { try { await fn(); passed++; console.log('  ok  ' + name); } catch (e) { failed++; console.error('FAIL  ' + name + '\n' + e.stack); } }
const four = [{ name: 'Aarav' }, { name: 'Bo' }, { name: 'Charlotte' }, { name: 'Dmitri' }];
const sent = (page) => page.evaluate(() => window.__sent.filter((m) => m.t === 'act'));
/** A card number that is not the free square, so it can be called. */
const cardNumber = (view) => view.card.find((c) => !c.free).n;

(async () => {
  const { server, url } = await serve({ 'GET /api/auth/session': () => sessionOk() });
  const browser = await chromium.launch();
  const open = async (messages, viewport) => {
    const { page, ctx } = await scriptedPage(browser, { messages, viewport });
    await page.goto(url + '/');
    await page.waitForSelector('.bg', { timeout: 8000 });
    return { page, ctx };
  };

  await test('your card shows 25 squares with the middle one free, and Bingo is disabled at the start', async () => {
    const { page, ctx } = await open(tableMessages('bingo', four));
    assert.equal(await page.locator('.bg-card .bg-sq').count(), 25);
    assert.equal(await page.locator('.bg-card .bg-sq.free').count(), 1);
    assert.equal(await page.isDisabled('[data-bg="claim"]'), true);
    await ctx.close();
  });

  await test('tapping a called number on your card marks it with exactly that number', async () => {
    const msgs = tableMessages('bingo', four);
    const n = cardNumber(msgs[1].view);
    msgs[1].view.called = [n]; msgs[1].view.lastCall = n; msgs[1].view.lastLetter = null;
    const { page, ctx } = await open(msgs);
    await page.click(`[data-bg="mark"][data-n="${n}"]`);
    const acts = await sent(page);
    assert.deepEqual(acts.at(-1).action, { type: 'mark', n });
    await ctx.close();
  });

  await test('the card never highlights called numbers: every unmarked number looks the same and is tappable', async () => {
    const msgs = tableMessages('bingo', four);
    const n = cardNumber(msgs[1].view);
    msgs[1].view.called = [n]; msgs[1].view.lastCall = n;
    const { page, ctx } = await open(msgs);
    assert.equal(await page.locator('.bg-sq.called, .bg-sq.ready').count(), 0, 'no yellow hint on called numbers');
    assert.equal(await page.locator('[data-bg="mark"]').count(), 24, 'all 24 unmarked numbers can be tapped');
    await ctx.close();
  });

  await test('there is no "still to call" counter next to the number', async () => {
    const msgs = tableMessages('bingo', four);
    msgs[1].view.called = [7]; msgs[1].view.lastCall = 7;
    const { page, ctx } = await open(msgs);
    assert.equal(await page.locator('.bg-count').count(), 0);
    assert.doesNotMatch(await page.textContent('.bg'), /still to call|to go/);
    await ctx.close();
  });

  await test('a new call rolls a ball in; a re-render during the roll does not restart it; the first look rolls nothing', async () => {
    const msgs = tableMessages('bingo', four);
    msgs[1].view.called = [7]; msgs[1].view.lastCall = 7;
    const { page, ctx } = await open(msgs);
    assert.equal(await page.locator('.bg-ball.roll').count(), 0, 'joining mid-game shows no rolling ball');
    const next = JSON.parse(JSON.stringify(msgs[1]));
    next.view.called = [7, 31]; next.view.lastCall = 31; next.view.toGo = 73;
    await page.evaluate((m) => window.__push(m), next);
    assert.match(await page.textContent('.bg-cur .bg-ball.roll'), /31/);
    await page.waitForTimeout(400);
    const again = JSON.parse(JSON.stringify(next));
    again.view.players[1].marked += 1; // another update for the same call
    await page.evaluate((m) => window.__push(m), again);
    const delay = await page.$eval('.bg-ball.roll', (el) => parseFloat(getComputedStyle(el).animationDelay)); // seconds
    assert.ok(delay <= -0.3, `the roll carries on (delay ${delay}s), it does not restart`);
    await ctx.close();
  });

  // The two places: the previous call on the left and the call now on the right. The new call rolls in from the right and takes
  // next call rolls in from and takes. The ball holds in the middle for the whole gap (its roll ends well before the next call).
  await test('two places: the previous call on the left, the call now on the right, and no third place', async () => {
    const msgs = tableMessages('bingo', four);
    msgs[1].view.called = [7, 31]; msgs[1].view.lastCall = 31; msgs[1].view.toGo = 73;
    const { page, ctx } = await open(msgs);
    const next = JSON.parse(JSON.stringify(msgs[1]));
    next.view.called = [7, 31, 52]; next.view.lastCall = 52; next.view.toGo = 72;
    await page.evaluate((m) => window.__push(m), next); // the call 52 rolls in
    const slots = await page.locator('.bg-track > .bg-slot').count();
    assert.equal(slots, 2, 'two dotted places');
    assert.match(await page.textContent('.bg-cur .bg-ball.roll'), /52/, 'the call now is on the right');
    assert.equal(await page.locator('.bg-next').count(), 0, 'there is no place for the next call: the new call rolls in from off the table');
    const hold = await page.$eval('.bg-ball.roll', (el) => parseFloat(getComputedStyle(el).animationDuration)); // seconds
    assert.ok(hold >= 2, `the roll is paced for the whole gap (${hold}s), so the ball is held in the middle`);
    await page.waitForTimeout(hold * 1000 + 300); // the roll is over, and the ball is still held
    const later = JSON.parse(JSON.stringify(next));
    later.view.players[1].marked += 1; // an update after the roll has ended
    await page.evaluate((m) => window.__push(m), later);
    assert.match(await page.textContent('.bg-prev .bg-ball.prev'), /31/, 'the call before this one is on the left, once the roll is over');
    assert.match(await page.textContent('.bg-cur .bg-ball'), /52/, 'the ball stays in the middle until the next call');
    await ctx.close();
  });

  // Each new call moves the one in the middle to the left place, and the one on the left fades out, as the new call rolls in.
  // The places are a step apart, with a clear gap between them.
  await test('each new call moves the middle call one place left and the left call out, and the places have a gap between them', async () => {
    const msgs = tableMessages('bingo', four);
    msgs[1].view.called = [7, 31]; msgs[1].view.lastCall = 31; msgs[1].view.toGo = 73;
    const { page, ctx } = await open(msgs);
    const next = JSON.parse(JSON.stringify(msgs[1]));
    next.view.called = [7, 31, 52]; next.view.lastCall = 52; next.view.toGo = 72;
    await page.evaluate((m) => window.__push(m), next);
    await page.waitForTimeout(3600); // the roll is over
    const after = JSON.parse(JSON.stringify(next));
    after.view.called = [7, 31, 52, 60]; after.view.lastCall = 60; after.view.toGo = 71;
    await page.evaluate((m) => window.__push(m), after);
    assert.match(await page.textContent('.bg-prev .bg-ball.shift'), /52/, '52 rolls from the middle into the left place');
    assert.match(await page.textContent('.bg-prev .bg-ball.out'), /31/, '31 fades out of the left place');
    assert.match(await page.textContent('.bg-cur .bg-ball.roll'), /60/, '60 rolls in to the middle');
    const gap = await page.evaluate(() => {
      const a = document.querySelector('.bg-prev').getBoundingClientRect();
      const b = document.querySelector('.bg-cur').getBoundingClientRect();
      return b.left - a.right;
    });
    assert.ok(gap >= 20, `the places are apart (${gap}px between them)`);
    await ctx.close();
  });

  // The roll starts from the server's time of the call, not from when this device heard about it: a call made long ago on
  // the server is not rolled in again.
  await test('a roll starts from when the server made the call, so a late update does not replay a finished roll', async () => {
    const msgs = tableMessages('bingo', four);
    msgs[1].view.called = [7, 31]; msgs[1].view.lastCall = 31; msgs[1].view.toGo = 73;
    const { page, ctx } = await open(msgs);
    const next = JSON.parse(JSON.stringify(msgs[1]));
    next.view.called = [7, 31, 52]; next.view.lastCall = 52; next.view.toGo = 72;
    next.view.lastCallAt = Date.now() - 60000; // made a minute ago, on the server's clock
    next.room.now = Date.now();
    await page.evaluate((m) => window.__push(m), next);
    assert.equal(await page.locator('.bg-ball.shift').count(), 0, 'nothing is rolling');
    assert.match(await page.textContent('.bg-cur .bg-ball.roll'), /52/, 'the call is in the middle');
    await ctx.close();
  });

  await test('the Bingo button sends a claim when your card has a line', async () => {
    const msgs = tableMessages('bingo', four);
    msgs[1].view.canClaim = true;
    const { page, ctx } = await open(msgs);
    assert.equal(await page.isDisabled('[data-bg="claim"]'), false);
    await page.click('[data-bg="claim"]');
    assert.deepEqual((await sent(page)).at(-1).action, { type: 'claim' });
    await ctx.close();
  });

  await test('Mark for me: nothing on the card is tappable', async () => {
    const msgs = tableMessages('bingo', four, { seed: 3 });
    const n = cardNumber(msgs[1].view);
    msgs[1].view.options.autoMark = true; msgs[1].view.called = [n];
    const { page, ctx } = await open(msgs);
    assert.equal(await page.locator('[data-bg="mark"]').count(), 0);
    await ctx.close();
  });

  await test('a watcher sees the board and no card', async () => {
    const msgs = tableMessages('bingo', four);
    msgs[1].view.me = -1; msgs[1].view.card = [];
    const { page, ctx } = await open(msgs);
    assert.equal(await page.locator('.bg-card').count(), 0);
    assert.match(await page.textContent('.wz-status'), /Watching the game/);
    assert.equal(await page.locator('.bg-board').count(), 0, 'no list of called numbers');
    await ctx.close();
  });

  await test('when the game is over the result names the winner; the host can play again', async () => {
    const msgs = tableMessages('bingo', four);
    msgs[1].view.phase = 'gameOver'; msgs[1].view.winners = [1];
    const { page, ctx } = await open(msgs);
    assert.match(await page.textContent('.overlay .sheet'), /Bo called Bingo first/);
    assert.equal(await page.locator('.bg-final li.win').count(), 1);
    assert.equal(await page.locator('[data-bg="again"]').count(), 1);
    await ctx.close();
  });

  // Players must follow the calls as they happen: the numbers already called are not listed anywhere on the table
  await test('the numbers called so far are not listed: a player has to keep up with the calls', async () => {
    const msgs = tableMessages('bingo', four);
    msgs[1].view.called = [1, 16, 75]; msgs[1].view.lastCall = 75;
    const { page, ctx } = await open(msgs);
    assert.equal(await page.locator('.bg-board').count(), 0);
    assert.equal(await page.locator('.bg-n').count(), 0);
    assert.doesNotMatch(await page.textContent('.bg'), /Called so far/);
    await ctx.close();
  });

  await test('before everybody presses Ready, no square can be marked and the Bingo button is off', async () => {
    const msgs = tableMessages('bingo', four);
    msgs[1].view.canClaim = true; // a claimable card, so the disabled button shows the gate is what blocks it
    msgs[1].room.gate = { ready: [], waiting: ['Aarav', 'Bo'] };
    const { page, ctx } = await open(msgs);
    assert.equal(await page.locator('[data-bg="mark"]:not([disabled])').count(), 0, 'no square is tappable');
    assert.ok((await page.locator('[data-bg="mark"]').count()) > 0, 'the squares stay in place (disabled), so the card keeps its boxes');
    assert.equal(await page.locator('[data-bg="claim"]').isDisabled(), true, 'the Bingo button is off');
    await ctx.close();
  });

  await server.close();
  await browser.close();
  console.log(failed ? `${failed} failed, ${passed} passed` : `bingo UI: all ${passed} passed`);
  process.exit(failed ? 1 : 0);
})();
