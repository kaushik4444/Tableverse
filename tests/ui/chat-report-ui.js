'use strict';
// The table chat report menu must survive chat updates: an incoming message redraws the chat list, but the open reason
// menu and the keyboard focus on it stay where they were, and sending a report closes the menu.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { serve, scriptedPage, loadPlaywright, sessionOk, welcome } = require('./harness');
const games = require('../../games');
const { chromium } = loadPlaywright();

let passed = 0; let failed = 0;
async function test(name, fn) { try { await fn(); passed++; console.log('  ok  ' + name); } catch (e) { failed++; console.error('FAIL  ' + name + '\n' + e.stack); } }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, label, ms = 12000) { const t0 = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t0 > ms) throw new Error('timeout waiting for ' + label); await sleep(100); } }

const def = games.get('wizard');
const members = [{ id: 'a', name: 'Ann' }, { id: 'b', name: 'Bo' }].map((m) => ({ ...m, bot: false, avatar: '🧙', connected: true, ping: null, username: null }));
const lobbyRoom = { code: 'ABCDEF', gameId: 'wizard', hostId: 'a', status: 'lobby', options: {}, visibility: 'public', seats: 4, min: def.seats.min, max: def.seats.max, seatLabels: null, deadline: null, now: Date.now(), spectators: [], members };
const boMessage = () => ({ id: 'b', name: 'Bo', text: 'first message', mid: crypto.randomUUID() });
const newer = () => ({ id: 'b', name: 'Bo', text: 'a newer message arrives', mid: crypto.randomUUID() });

(async () => {
  const { server, url } = await serve({ 'GET /api/auth/session': () => sessionOk() });
  const browser = await chromium.launch();

  /** A table with chat open and one message from Bo, as the server would send it. */
  async function openTableChat() {
    const first = boMessage();
    const { page, ctx } = await scriptedPage(browser, {
      messages: [
        welcome({ id: 'a', name: 'Ann', games: games.list(), ice: [] }),
        { t: 'state', room: lobbyRoom, view: null },
        { t: 'chatlog', messages: [first] },
      ],
    });
    await page.goto(url + '/');
    await page.waitForSelector('.code-card');
    await page.click('.chat-btn');
    await page.waitForSelector('#chat-list .msg');
    return { page, ctx, first };
  }

  await test('an incoming chat message keeps an open report menu and the focus on its reason button', async () => {
    const { page, ctx, first } = await openTableChat();
    await page.click('[data-mod="report-open"]');
    await page.waitForSelector('.report-menu');
    await page.focus('[data-mod="report-send"][data-reason="spam"]');
    await page.evaluate((m) => window.__push({ t: 'chat', m }), newer());
    await until(() => page.evaluate(() => document.querySelectorAll('#chat-list .msg').length === 2), 'the new message is drawn');
    assert.equal(await page.locator('.report-menu').count(), 1, 'the menu is still open after the redraw');
    assert.equal(await page.evaluate(() => document.activeElement && document.activeElement.dataset.reason), 'spam', 'focus is on the same reason');
    assert.ok(first.mid, 'the first message carried its id');
    await ctx.close();
  });

  // Regression: two moderation buttons for the same author shared one focus signature, so a redraw could move focus to the
  // wrong message's control. Each button carries its message id, so focus stays on the one that had it.
  await test('focus stays on the Report button of the same message when another message from that author arrives', async () => {
    const { page, ctx } = await openTableChat();
    await page.evaluate((m) => window.__push({ t: 'chat', m }), newer());
    await until(() => page.evaluate(() => document.querySelectorAll('#chat-list .msg').length === 2), 'the second message is drawn');
    await page.locator('[data-mod="report-open"]').nth(1).focus();
    const expected = await page.evaluate(() => document.activeElement.dataset.mid);
    await page.evaluate((m) => window.__push({ t: 'chat', m }), { id: 'b', name: 'Bo', text: 'a third message', mid: crypto.randomUUID() });
    await until(() => page.evaluate(() => document.querySelectorAll('#chat-list .msg').length === 3), 'the third message is drawn');
    const after = await page.evaluate(() => document.activeElement && document.activeElement.dataset.mid);
    assert.ok(expected, 'the focused Report button carries its message id');
    assert.equal(after, expected, 'focus is still on the same message\'s Report button');
    await ctx.close();
  });

  await test('focused moderation controls stay visible when incoming chat overflows the list', async () => {
    const { page, ctx } = await openTableChat();
    await page.evaluate(() => {
      for (let i = 0; i < 35; i++) window.__push({ t: 'chat', m: { id: 'b', name: 'Bo', text: 'overflow message ' + i, mid: crypto.randomUUID() } });
    });
    await until(() => page.locator('#chat-list .msg').count().then((n) => n === 36), 'overflow history');
    const control = page.locator('[data-mod="report-open"]').nth(20);
    await control.scrollIntoViewIfNeeded();
    await control.focus();
    const before = await page.evaluate(() => ({ mid: document.activeElement.dataset.mid, scrollTop: document.getElementById('chat-list').scrollTop }));
    await page.evaluate((m) => window.__push({ t: 'chat', m }), newer());
    await until(() => page.locator('#chat-list .msg').count().then((n) => n === 37), 'overflow redraw');
    const after = await page.evaluate(() => {
      const list = document.getElementById('chat-list');
      const rect = document.activeElement.getBoundingClientRect();
      const bounds = list.getBoundingClientRect();
      return { mid: document.activeElement.dataset.mid, scrollTop: list.scrollTop, visible: rect.top >= bounds.top && rect.bottom <= bounds.bottom };
    });
    assert.equal(after.mid, before.mid, 'the same moderation control retains focus');
    assert.equal(after.scrollTop, before.scrollTop, 'chat scroll position is preserved');
    assert.equal(after.visible, true, 'the focused control remains inside the visible chat area');
    await ctx.close();
  });

  // Regression: a game action redraws the chat. A reader who had scrolled up to older messages was pulled back to the
  // newest one; a reader already at the bottom still follows new messages.
  await test('a redraw keeps a reader who scrolled up in place, and a reader at the bottom follows new messages', async () => {
    const { page, ctx } = await openTableChat();
    await page.evaluate(() => {
      for (let i = 0; i < 35; i++) window.__push({ t: 'chat', m: { id: 'b', name: 'Bo', text: 'history ' + i, mid: crypto.randomUUID() } });
    });
    await until(() => page.locator('#chat-list .msg').count().then((n) => n === 36), 'history');
    await page.evaluate(() => { document.getElementById('chat-list').scrollTop = 40; });
    const upAt = await page.evaluate(() => document.getElementById('chat-list').scrollTop);
    await page.evaluate((m) => window.__push({ t: 'chat', m }), newer());
    await until(() => page.locator('#chat-list .msg').count().then((n) => n === 37), 'a new message while scrolled up');
    const kept = await page.evaluate(() => document.getElementById('chat-list').scrollTop);
    assert.equal(kept, upAt, 'the reader stays where they were');
    await page.evaluate(() => { const l = document.getElementById('chat-list'); l.scrollTop = l.scrollHeight; });
    await page.evaluate((m) => window.__push({ t: 'chat', m }), { id: 'b', name: 'Bo', text: 'the latest one', mid: crypto.randomUUID() });
    await until(() => page.locator('#chat-list .msg').count().then((n) => n === 38), 'a message while at the bottom');
    const gap = await page.evaluate(() => { const l = document.getElementById('chat-list'); return l.scrollHeight - l.scrollTop - l.clientHeight; });
    assert.ok(gap <= 24, 'a reader at the bottom is taken to the newest message');
    await ctx.close();
  });

  await test('scrolled up to read: new messages, reactions and typing move nothing and redraw no old message; a tap goes to the newest', async () => {
    const { page, ctx } = await openTableChat();
    const push = (n, from) => page.evaluate(([n, from]) => { for (let i = 0; i < n; i++) window.__push({ t: 'chat', m: { id: 'b', name: 'Bo', text: 'line ' + (from + i), mid: 'l' + (from + i) } }); }, [n, from]);
    await push(50, 0);
    await until(() => page.locator('#chat-list .msg').count().then((n) => n >= 50), 'history');
    await page.waitForTimeout(500); // the panel has finished sliding in
    await page.evaluate(() => { const l = document.getElementById('chat-list'); l.scrollTop = 900; window.__mark = [...l.children].find((c) => c.offsetTop > 950); window.__y = window.__mark.getBoundingClientRect().top; window.__writes = 0; const d = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollTop'); Object.defineProperty(l, 'scrollTop', { get() { return d.get.call(this); }, set(v) { window.__writes++; d.set.call(this, v); } }); });
    const at = () => page.evaluate(() => ({ kept: window.__mark.isConnected, moved: Math.abs(window.__mark.getBoundingClientRect().top - window.__y) }));
    await push(4, 50);
    await until(() => page.locator('#chat-more').isVisible(), 'the button to the new messages');
    let r = await at(); assert.ok(r.kept && r.moved <= 1, 'new messages: ' + JSON.stringify(r));
    assert.equal(await page.evaluate(() => window.__writes), 0, 'the list is not scrolled at all, so a moving finger is not stopped');
    await page.evaluate(() => { window.__push({ t: 'reaction', scope: 'table', mid: 'l49', reactions: [{ e: '👍', n: 1, who: ['Bo'] }] }); window.__push({ t: 'typing', id: 'b', name: 'Bo' }); });
    await page.waitForTimeout(200);
    r = await at(); assert.ok(r.kept && r.moved <= 1, 'a reaction: ' + JSON.stringify(r));
    await push(40, 54); // more than the history keeps: nothing is dropped from under the reader
    await page.waitForTimeout(200);
    r = await at(); assert.ok(r.kept && r.moved <= 1, 'a long history: ' + JSON.stringify(r));
    await page.click('#chat-more');
    assert.ok(await page.evaluate(() => { const l = document.getElementById('chat-list'); return l.scrollHeight - l.scrollTop - l.clientHeight; }) <= 24, 'at the newest');
    await push(1, 94);
    await until(() => page.locator('#chat-list .msg').count().then((n) => n === 60), 'back at the newest, the oldest messages go');
    await ctx.close();
  });

  await test('overflowing history received while the chat is closed opens at the newest message', async () => {
    const { page, ctx } = await scriptedPage(browser, {
      messages: [
        welcome({ id: 'a', name: 'Ann', games: games.list(), ice: [] }),
        { t: 'state', room: lobbyRoom, view: null },
        { t: 'chatlog', messages: [boMessage()] },
      ],
    });
    await page.goto(url + '/');
    await page.waitForSelector('.code-card');
    // the scripted chatlog replaces the history, so wait for it before adding the overflowing history
    await page.waitForSelector('#chat-list .msg', { state: 'attached' });
    await page.evaluate(() => {
      for (let i = 0; i < 35; i++) window.__push({ t: 'chat', m: { id: 'b', name: 'Bo', text: 'history ' + i, mid: crypto.randomUUID() } });
    });
    await page.click('.chat-btn');
    await until(() => page.locator('#chat-list .msg').count().then((n) => n === 36), 'history while closed');
    const gap = await page.evaluate(() => { const l = document.getElementById('chat-list'); return l.scrollHeight - l.scrollTop - l.clientHeight; });
    assert.ok(gap <= 24, 'the list opens at the newest message, not the oldest');
    await ctx.close();
  });

  await test('a chat message offers Report, and no Block (Block is on the player\'s profile card)', async () => {
    const { page, ctx } = await openTableChat();
    assert.equal(await page.locator('#chat-list [data-mod="block"]').count(), 0, 'no Block in the chat row');
    const report = page.locator('#chat-list [data-mod="report-open"]').first();
    assert.equal((await report.textContent()).trim(), 'Report');
    await ctx.close();
  });

  await test('choosing a reason sends one report for that message and closes the menu', async () => {
    const { page, ctx, first } = await openTableChat();
    await page.click('[data-mod="report-open"]');
    await page.waitForSelector('.report-menu');
    await page.click('[data-mod="report-send"][data-reason="harassment"]');
    await until(async () => (await page.evaluate(() => window.__sent.filter((m) => m.t === 'report'))).length === 1, 'report sent');
    const [sent] = await page.evaluate(() => window.__sent.filter((m) => m.t === 'report'));
    assert.equal(sent.messageId, first.mid);
    assert.equal(sent.reason, 'harassment');
    assert.equal(await page.locator('.report-menu').count(), 0, 'the menu closes after sending');
    assert.equal(await page.evaluate(() => document.activeElement && document.activeElement.dataset.mod), 'report-open', 'focus returns to the Report button');
    assert.equal(await page.evaluate(() => document.activeElement.dataset.mid), first.mid, 'of the same message');
    await ctx.close();
  });

  await test('the report button toggles its menu, and closing the chat closes the menu', async () => {
    const { page, ctx } = await openTableChat();
    await page.click('[data-mod="report-open"]');
    await page.waitForSelector('.report-menu');
    await page.click('[data-mod="report-open"]');
    assert.equal(await page.locator('.report-menu').count(), 0, 'a second tap closes it');
    await page.click('[data-mod="report-open"]');
    await page.waitForSelector('.report-menu');
    await page.click('[data-chat="close"]');
    await page.click('.chat-btn');
    await page.waitForSelector('#chat-list .msg');
    assert.equal(await page.locator('.report-menu').count(), 0, 'reopening the chat starts with no menu');
    await ctx.close();
  });

  await browser.close(); server.close();
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exitCode = 1;
})();
