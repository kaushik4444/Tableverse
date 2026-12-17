'use strict';
// The shared chat panel with a Public chat tab and a Table chat tab (PR 2b), in the browser against the scripted socket.
// Covers: where each tab appears (Home shows Public only; a table shows both), that each channel keeps its own history,
// replies, typing line and unread count, the guest read-only notice, posting and reporting in the public channel, the
// rejoin after a reconnect, and a 320px phone with no sideways scroll.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { serve, scriptedPage, loadPlaywright, sessionOk, welcome, tableMessages } = require('./harness');
const games = require('../../games');
const { chromium } = loadPlaywright();

let passed = 0; let failed = 0;
async function test(name, fn) { try { await fn(); passed++; console.log('  ok  ' + name); } catch (e) { failed++; console.error('FAIL  ' + name + '\n' + e.stack); } }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, label, ms = 12000) { const t0 = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t0 > ms) throw new Error('timeout waiting for ' + label); await sleep(100); } }

const pubMsg = (over = {}) => ({ mid: crypto.randomUUID(), id: 'p9', name: 'Cleo', avatar: '🦊', text: 'community hello', ts: Date.now(), ...over });
const tableMsg = (over = {}) => ({ mid: crypto.randomUUID(), id: 'p1', name: 'Bo', avatar: '🧙', text: 'table only', ts: Date.now(), ...over });

(async () => {
  const { server, url } = await serve({ 'GET /api/auth/session': () => sessionOk() });
  const browser = await chromium.launch();

  /** Home for a signed-in player, with the public chat history the server would send on join. */
  async function home({ extra = [], w = {} } = {}) {
    return scriptedPage(browser, {
      messages: [welcome({ id: 'a', name: 'Ann', games: games.list(), ice: [], ...w }), { t: 'pchatlog', messages: [pubMsg()] }, ...extra],
    });
  }
  /** A table (lobby) with one table message from Bo, on a phone-sized or desktop screen. */
  async function table({ viewport } = {}) {
    const members = [{ id: 'a', name: 'Ann' }, { id: 'p1', name: 'Bo' }].map((m) => ({ ...m, bot: false, avatar: '🧙', connected: true, ping: null, username: null }));
    const room = { code: 'ABCDEF', gameId: 'wizard', hostId: 'a', status: 'lobby', options: {}, visibility: 'public', seats: 4, min: 3, max: 6, seatLabels: null, deadline: null, now: Date.now(), spectators: [], members };
    const msgs = [welcome({ id: 'a', name: 'Ann', games: games.list(), ice: [] }), { t: 'state', room, view: null }];
    msgs.push({ t: 'pchatlog', messages: [pubMsg({ hat: 'crown' })] });
    msgs.push({ t: 'chat', m: tableMsg({ hat: 'cap' }) });
    return scriptedPage(browser, { viewport, messages: msgs });
  }

  await test('Home shows Public chat only: the panel opens on the Public tab, the Table tab is hidden, and the channel is joined', async () => {
    const { page, ctx } = await home();
    await page.goto(url + '/');
    await page.waitForSelector('.v2-top [data-act="chat"][data-tab="public"]');
    assert.equal(await page.locator('.home-chat-row').count(), 0, 'no button in the Home body');
    await page.click('.v2-top [data-act="chat"][data-tab="public"]');
    await page.waitForSelector('#chat-list .msg');
    assert.equal(await page.locator('#chat-tab-public').getAttribute('aria-selected'), 'true');
    assert.equal(await page.locator('#chat-tab-table').isHidden(), true, 'no table chat from Home');
    assert.match(await page.locator('#chat-list').innerText(), /community hello/);
    const sent = await page.evaluate(() => window.__sent.map((m) => m.t));
    assert.ok(sent.includes('pjoin'), 'opening public chat joins it');
    await ctx.close();
  });

  await test('a player who never opened Public chat still gets its messages and the top-bar unread badge', async () => {
    const { page, ctx } = await home();
    await page.goto(url + '/');
    await page.waitForSelector('.v2-top [data-act="chat"][data-tab="public"]');
    await until(() => page.evaluate(() => window.__sent.some((m) => m.t === 'pjoin')), 'joined on welcome');
    await page.evaluate((m) => window.__push({ t: 'pchat', m }), pubMsg({ id: 'p9', name: 'Cleo', text: 'hello while away' }));
    await until(() => page.locator('.v2-top [data-act="chat"][data-tab="public"] .cb').isVisible(), 'public unread badge');
    assert.equal(await page.locator('.v2-top [data-act="chat"][data-tab="public"] .cb').innerText(), '1');
    await ctx.close();
  });

  await test('a table shows both tabs; each tab shows only its own history', async () => {
    const { page, ctx } = await table();
    await page.goto(url + '/');
    await page.waitForSelector('.chat-btn');
    await page.click('.chat-btn');
    await page.waitForSelector('#chat-list .msg');
    assert.equal(await page.locator('#chat-tab-table').isVisible(), true);
    assert.equal(await page.locator('#chat-tab-table').getAttribute('aria-selected'), 'true', 'the table opens on its own chat');
    assert.match(await page.locator('#chat-list').innerText(), /table only/);
    assert.equal(await page.locator('#chat-list .mav svg').first().evaluate((el) => el.outerHTML), await page.evaluate(() => { const d = document.createElement('div'); d.innerHTML = window.TvAvatars.svg('🧙', 'Bo', 'cap'); return d.firstElementChild.outerHTML; }));
    assert.doesNotMatch(await page.locator('#chat-list').innerText(), /community hello/);
    await page.click('#chat-tab-public');
    await until(() => page.evaluate(() => /community hello/.test(document.querySelector('#chat-list').innerText)), 'public history shown');
    assert.equal(await page.locator('#chat-list .mav svg').first().evaluate((el) => el.outerHTML), await page.evaluate(() => { const d = document.createElement('div'); d.innerHTML = window.TvAvatars.svg('🦊', 'Cleo', 'crown'); return d.firstElementChild.outerHTML; }));
    assert.doesNotMatch(await page.locator('#chat-list').innerText(), /table only/);
    await ctx.close();
  });

  await test('unread counts are kept per channel: a message on the other tab badges it, and opening it clears it', async () => {
    const { page, ctx } = await table();
    await page.goto(url + '/');
    await page.waitForSelector('.chat-btn');
    await page.click('.chat-btn');
    await page.waitForSelector('#chat-list .msg');
    // on the table tab: a public message badges the Public tab, not the Table tab
    await page.evaluate((m) => window.__push({ t: 'pchat', m }), pubMsg({ text: 'public news' }));
    await until(() => page.locator('#chat-tab-public .tb').isVisible(), 'public badge');
    assert.equal(await page.locator('#chat-tab-public .tb').innerText(), '1');
    assert.equal(await page.locator('#chat-tab-table .tb').isHidden(), true, 'the table tab has nothing new');
    // on the public tab: a table message badges the Table tab, and the public message was read
    await page.click('#chat-tab-public');
    assert.equal(await page.locator('#chat-tab-public .tb').isHidden(), true, 'opening the public tab clears its badge');
    assert.match(await page.locator('#chat-list').innerText(), /public news/);
    await page.evaluate((m) => window.__push({ t: 'chat', m }), tableMsg({ text: 'table news' }));
    await until(() => page.locator('#chat-tab-table .tb').isVisible(), 'table badge');
    assert.equal(await page.locator('#chat-tab-table .tb').innerText(), '1');
    await page.click('#chat-tab-table');
    assert.equal(await page.locator('#chat-tab-table .tb').isHidden(), true, 'opening the table tab clears its badge');
    assert.match(await page.locator('#chat-list').innerText(), /table news/);
    await ctx.close();
  });

  await test('a guest reads the public chat, sees a notice, and cannot post while posting is locked', async () => {
    const { page, ctx } = await home({ w: { role: 'guest', guestLocked: ['public_chat_post'] } });
    await page.goto(url + '/');
    await page.waitForSelector('[data-act="chat"][data-tab="public"]');
    await page.click('[data-act="chat"][data-tab="public"]');
    await page.waitForSelector('#chat-list .msg');
    assert.match(await page.locator('#chat-list').innerText(), /community hello/, 'guests can read');
    assert.equal(await page.locator('#chat-notice').isVisible(), true);
    assert.match(await page.locator('#chat-notice').innerText(), /free account to post/);
    assert.equal(await page.locator('#chat-input').isDisabled(), true);
    assert.equal(await page.locator('#chat-form button').isDisabled(), true);
    await ctx.close();
  });

  await test('a guest with posting open gets no notice and can type', async () => {
    const { page, ctx } = await home({ w: { role: 'guest', guestLocked: [] } });
    await page.goto(url + '/');
    await page.waitForSelector('[data-act="chat"][data-tab="public"]');
    await page.click('[data-act="chat"][data-tab="public"]');
    await page.waitForSelector('#chat-list .msg');
    assert.equal(await page.locator('#chat-notice').isHidden(), true);
    assert.equal(await page.locator('#chat-input').isDisabled(), false);
    await ctx.close();
  });

  await test('a signed-in player posts to the public channel, replies to a public message, and signals typing there', async () => {
    const { page, ctx } = await home();
    await page.goto(url + '/');
    await page.waitForSelector('[data-act="chat"][data-tab="public"]');
    await page.click('[data-act="chat"][data-tab="public"]');
    await page.waitForSelector('#chat-list .msg');
    const original = await page.locator('#chat-list .msg[data-mid]').first().getAttribute('data-mid');
    await page.click('#chat-list [data-mod="reply"]');
    await page.fill('#chat-input', 'agreed');
    await page.press('#chat-input', 'Enter');
    const sent = await page.evaluate(() => window.__sent.filter((m) => m.t === 'pchat'));
    assert.deepEqual(sent, [{ t: 'pchat', text: 'agreed', replyTo: original }]);
    assert.equal(await page.evaluate(() => window.__sent.some((m) => m.t === 'chat')), false, 'nothing went to table chat');
    await page.fill('#chat-input', 'typing now');
    await until(() => page.evaluate(() => window.__sent.some((m) => m.t === 'ptyping')), 'ptyping sent');
    await ctx.close();
  });

  await test('a public typing line shows on the Public tab only', async () => {
    const { page, ctx } = await table();
    await page.goto(url + '/');
    await page.waitForSelector('.chat-btn');
    await page.click('.chat-btn');
    await page.waitForSelector('#chat-list .msg');
    await page.evaluate(() => window.__push({ t: 'ptyping', id: 'p9', name: 'Cleo' }));
    await sleep(100);
    assert.equal(await page.locator('#chat-typing').innerText(), '', 'not shown on the table tab');
    await page.click('#chat-tab-public');
    await until(() => page.locator('#chat-typing').innerText().then((t) => /Cleo is typing/.test(t)), 'public typing line');
    await ctx.close();
  });

  await test('reporting a public message names the public channel to the server', async () => {
    const { page, ctx } = await home();
    await page.goto(url + '/');
    await page.waitForSelector('[data-act="chat"][data-tab="public"]');
    await page.click('[data-act="chat"][data-tab="public"]');
    await page.waitForSelector('#chat-list .msg');
    await page.click('#chat-list [data-mod="report-open"]');
    await page.click('#chat-list [data-mod="report-send"][data-reason="spam"]');
    const sent = await page.evaluate(() => window.__sent.filter((m) => m.t === 'report'));
    assert.equal(sent.length, 1);
    assert.equal(sent[0].scope, 'public');
    assert.equal(sent[0].reason, 'spam');
    await ctx.close();
  });

  await test('after a reconnect the public chat is joined again (the server forgets the membership)', async () => {
    const { page, ctx } = await home();
    await page.goto(url + '/');
    await page.waitForSelector('[data-act="chat"][data-tab="public"]');
    await page.click('[data-act="chat"][data-tab="public"]');
    await page.waitForSelector('#chat-list .msg');
    const before = await page.evaluate(() => window.__sent.filter((m) => m.t === 'pjoin').length);
    await page.evaluate((w) => window.__push(w), welcome({ id: 'a', name: 'Ann', games: games.list(), ice: [] }));
    await until(() => page.evaluate(() => window.__sent.filter((m) => m.t === 'pjoin').length), 'pjoin again');
    const after = await page.evaluate(() => window.__sent.filter((m) => m.t === 'pjoin').length);
    assert.equal(after, before + 1);
    await ctx.close();
  });

  await test('on a 320px phone the panel fits the screen, both tabs show, and nothing scrolls sideways', async () => {
    const { page, ctx } = await table({ viewport: { width: 320, height: 640 } });
    await page.goto(url + '/');
    await page.waitForSelector('.chat-btn');
    await page.click('.chat-btn');
    await page.waitForSelector('#chat-list .msg');
    const box = await page.locator('#chat').boundingBox();
    assert.ok(box.x >= 0 && box.x + box.width <= 320, `panel fits 320px (x ${box.x}, w ${box.width})`);
    for (const id of ['#chat-tab-public', '#chat-tab-table']) {
      const t = await page.locator(id).boundingBox();
      assert.ok(t.x >= 0 && t.x + t.width <= 320, `${id} fits`);
    }
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= 320), 'no sideways scroll');
    await ctx.close();
  });

  await test('the panel is no taller than 62% of a phone screen, so the top of the table stays in view', async () => {
    const { page, ctx } = await table({ viewport: { width: 360, height: 700 } });
    await page.goto(url + '/');
    await page.waitForSelector('.chat-btn');
    await page.click('.chat-btn');
    await page.waitForSelector('#chat-list .msg');
    const box = await page.locator('#chat').boundingBox();
    assert.ok(box.height <= 700 * 0.62 + 1, `height ${box.height}`);
    await ctx.close();
  });

  await test('a reaction on a public message: the React picker sends it, and every viewer sees the count (not who)', async () => {
    const m = pubMsg({ mid: 'pub-react-1' });
    const { page, ctx } = await scriptedPage(browser, {
      messages: [welcome({ id: 'a', name: 'Ann', games: games.list(), ice: [], reactions: ['👍', '😂', '😮', '🔥', '👏', '😢'] }), { t: 'pchatlog', messages: [m] }],
    });
    await page.goto(url + '/');
    await page.waitForSelector('.v2-top [data-act="chat"][data-tab="public"]');
    await page.click('.v2-top [data-act="chat"][data-tab="public"]');
    await page.waitForSelector('#chat-list .msg');
    await page.click('#chat-list [data-mod="react-open"][data-mid="pub-react-1"]');
    await page.click('#chat-list .rx-pick[data-e="👍"]');
    const sent = await until(async () => (await page.evaluate(() => window.__sent.filter((x) => x.t === 'react'))).at(-1), 'react sent');
    assert.deepEqual(sent, { t: 'react', mid: 'pub-react-1', e: '👍' });
    // the server answers with counts for this viewer only; a public update must reach the public list, not the table chat
    await page.evaluate(() => window.__push({ t: 'reaction', scope: 'public', mid: 'pub-react-1', reactions: [{ e: '👍', n: 2, mine: true }] }));
    await page.waitForSelector('#chat-list [data-mod="react"][data-mid="pub-react-1"][data-e="👍"]', { timeout: 8000 });
    assert.match(await page.locator('#chat-list [data-mod="react"][data-mid="pub-react-1"][data-e="👍"]').innerText(), /2/);
    await ctx.close();
  });

  await server.close();
  await browser.close();
  console.log(`\npublic chat UI: ${passed} passed, ${failed} failed`);
  if (failed) process.exitCode = 1;
})().catch((e) => { console.error(e); process.exit(1); });
