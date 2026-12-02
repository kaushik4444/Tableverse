'use strict';
// Table chat reactions: the chip and a line under the message say who reacted, by name. Public chat shows counts only.
const assert = require('node:assert/strict');
const { serve, scriptedPage, loadPlaywright, sessionOk, welcome, closeOpenContexts } = require('./harness');
const games = require('../../games');
const { chromium } = loadPlaywright();

let passed = 0; let failed = 0;
async function test(name, fn) { try { await fn(); passed++; console.log('  ok  ' + name); } catch (e) { failed++; console.error('FAIL  ' + name + '\n' + e.stack); } }


const def = games.get('wizard');
const members = [{ id: 'a', name: 'Ann' }, { id: 'b', name: 'Bo' }].map((m) => ({ ...m, bot: false, avatar: '🧙', connected: true, ping: null, username: null }));
const lobbyRoom = { code: 'ABCDEF', gameId: 'wizard', hostId: 'a', status: 'lobby', options: {}, visibility: 'public', seats: 4, min: def.seats.min, max: def.seats.max, seatLabels: null, deadline: null, now: Date.now(), spectators: [], members };
const msg = () => ({ id: 'b', name: 'Bo', text: 'good game', mid: 'tbl-names-1', reactions: [{ e: '👍', n: 2, mine: false, who: ['Bo', 'Cy'] }, { e: '😂', n: 1, mine: true, who: ['Ann'] }] });

(async () => {
  const { server, url } = await serve({ 'GET /api/auth/session': () => sessionOk() });
  const browser = await chromium.launch();

  await test('table chat: the reaction chips and a line under the message name who reacted', async () => {
    const { page, ctx } = await scriptedPage(browser, {
      messages: [welcome({ id: 'a', name: 'Ann', games: games.list(), ice: [], reactions: ['👍', '😂', '😮', '🔥', '👏', '😢'] }),
        { t: 'state', room: lobbyRoom, view: null }, { t: 'chatlog', messages: [msg()] }],
    });
    await page.goto(url + '/');
    await page.waitForSelector('.code-card');
    await page.click('.chat-btn');
    await page.waitForSelector('#chat-list .msg');
    const who = await page.locator('#chat-list .rx-who').first().textContent();
    assert.match(who, /👍\s*Bo, Cy/);
    assert.match(who, /😂\s*Ann/);
    const title = await page.locator('#chat-list .rx[data-e="👍"]').first().getAttribute('title');
    assert.equal(title, 'Bo, Cy');
    await ctx.close();
  });

  await test('the line shows exactly the names the server sent', async () => {
    const { page, ctx } = await scriptedPage(browser, {
      messages: [welcome({ id: 'a', name: 'Ann', games: games.list(), ice: [], reactions: ['👍', '😂', '😮', '🔥', '👏', '😢'] }),
        { t: 'state', room: lobbyRoom, view: null }, { t: 'chatlog', messages: [{ ...msg(), reactions: [{ e: '👍', n: 1, mine: false, who: ['Dee'] }] }] }],
    });
    await page.goto(url + '/');
    await page.waitForSelector('.code-card');
    await page.click('.chat-btn');
    await page.waitForSelector('#chat-list .rx-who');
    assert.match(await page.locator('#chat-list .rx-who').first().textContent(), /👍\s*Dee/);
    await ctx.close();
  });

  await test('a long name is cut short and more than three reactors show as +N more, with the full list in the tooltip', async () => {
    const long = 'Bartholomew-the-Magnificent-Wizard';
    const crowd = { ...msg(), reactions: [{ e: '👍', n: 6, mine: false, who: [long, 'Ann', 'Bo', 'Cy', 'Dee', 'Eve'] }] };
    const { page, ctx } = await scriptedPage(browser, {
      messages: [welcome({ id: 'a', name: 'Ann', games: games.list(), ice: [], reactions: ['👍', '😂', '😮', '🔥', '👏', '😢'] }),
        { t: 'state', room: lobbyRoom, view: null }, { t: 'chatlog', messages: [crowd] }],
    });
    await page.goto(url + '/');
    await page.waitForSelector('.code-card');
    await page.click('.chat-btn');
    await page.waitForSelector('#chat-list .rx-who');
    const line = await page.locator('#chat-list .rx-who').first().textContent();
    assert.match(line, /\+3 more/);
    assert.doesNotMatch(line, /Bartholomew-the-Magnificent-Wizard/, 'the long name is cut short in the line');
    const title = await page.locator('#chat-list .rx[data-e="👍"]').first().getAttribute('title');
    assert.match(title, /Bartholomew-the-Magnificent-Wizard, Ann, Bo, Cy, Dee, Eve/);
    // tapping "+3 more" reveals everyone who reacted with that emoji, and "show less" folds it back
    await page.click('#chat-list .rx-more[data-mod="react-who"][data-e="👍"]');
    const open = await page.locator('#chat-list .rx-who').first().textContent();
    assert.match(open, /Bartholomew-the-Magnificent-Wizard, Ann, Bo, Cy, Dee, Eve/, 'the full list is shown when expanded');
    await page.click('#chat-list .rx-more[data-mod="react-who"][data-e="👍"]');
    assert.match(await page.locator('#chat-list .rx-who').first().textContent(), /\+3 more/, 'folded back to three names');
    await ctx.close();
  });

  await test('light theme: the "+N more" link has at least 4.5:1 contrast on the cream table chat', async () => {
    const crowd = { ...msg(), reactions: [{ e: '👍', n: 6, mine: false, who: ['Ann', 'Bo', 'Cy', 'Dee', 'Eve', 'Fay'] }] };
    const { page, ctx } = await scriptedPage(browser, {
      messages: [welcome({ id: 'a', name: 'Ann', games: games.list(), ice: [], reactions: ['👍', '😂', '😮', '🔥', '👏', '😢'] }),
        { t: 'state', room: lobbyRoom, view: null }, { t: 'chatlog', messages: [crowd] }],
    });
    await page.goto(url + '/');
    await page.waitForSelector('.code-card');
    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));
    await page.click('.chat-btn');
    await page.waitForSelector('#chat-list .rx-more');
    const { link, bg } = await page.evaluate(() => {
      const rgb = (s) => s.match(/\d+(\.\d+)?/g).slice(0, 3).map(Number);
      const lin = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
      const L = ([r, g, b]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
      const linkEl = document.querySelector('#chat-list .rx-more');
      const chatEl = document.querySelector('.chat');
      return { link: L(rgb(getComputedStyle(linkEl).color)), bg: L(rgb(getComputedStyle(chatEl).backgroundColor)) };
    });
    const ratio = (Math.max(link, bg) + 0.05) / (Math.min(link, bg) + 0.05);
    assert.ok(ratio >= 4.5, `contrast ${ratio.toFixed(2)}:1 is below 4.5:1`);
    await ctx.close();
  });

  await test('phone width: each emoji has its own row, its names are not cut off, and "+N more" stays visible', async () => {
    const long = 'Bartholomew-the-Magnificent-Wizard';
    const mixed = { ...msg(), reactions: [
      { e: '👍', n: 6, mine: false, who: [long, 'Ann', 'Bo', 'Cy', 'Dee', 'Eve'] }, // more than three: cut short, "+3 more"
      { e: '😂', n: 2, mine: false, who: [long, 'Fay'] }, // three or fewer: every name in full, wrapped
      { e: '🔥', n: 1, mine: false, who: ['Gus'] },
    ] };
    const { page, ctx } = await scriptedPage(browser, {
      viewport: { width: 360, height: 780 },
      messages: [welcome({ id: 'a', name: 'Ann', games: games.list(), ice: [], reactions: ['👍', '😂', '😮', '🔥', '👏', '😢'] }),
        { t: 'state', room: lobbyRoom, view: null }, { t: 'chatlog', messages: [mixed] }],
    });
    await page.goto(url + '/');
    await page.waitForSelector('.code-card');
    await page.click('.chat-btn');
    await page.waitForSelector('#chat-list .rx-who-row');
    const rows = page.locator('#chat-list .rx-who-row');
    assert.equal(await rows.count(), 3, 'one row per emoji');
    const tops = await rows.evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top)));
    assert.ok(tops[0] < tops[1] && tops[1] < tops[2], 'the rows are stacked, not overlapping');
    // a row with three or fewer names shows them all, wrapped: none may be cut off. (A folded row with "+N more" is cut
    // short on purpose; its full list is one tap away.)
    const clipped = () => page.evaluate(() => [...document.querySelectorAll('#chat-list .rx-who-row')]
      .filter((r) => !r.querySelector('.rx-more') || r.classList.contains('open'))
      .map((r) => r.querySelector('.rx-who-names')).filter((n) => n.scrollWidth > n.clientWidth + 1).length);
    assert.equal(await clipped(), 0, 'a name is cut off in a row that shows its names in full');
    assert.equal(await page.locator('#chat-list .rx-more').filter({ hasText: '+3 more' }).isVisible(), true, '"+3 more" is visible');
    // expanded: the full list shows, still unclipped, and the toggle stays visible
    await page.click('#chat-list .rx-more[data-e="👍"]');
    assert.equal(await clipped(), 0, 'a name is cut off once expanded');
    assert.equal(await page.locator('#chat-list .rx-more[data-e="👍"]').isVisible(), true, '"show less" is visible');
    await ctx.close();
  });

  await closeOpenContexts(); await browser.close(); server.close();
  console.log(`\n${passed} table chat reaction name tests passed, ${failed} failed`);
  process.exitCode = failed ? 1 : 0;
})();
