'use strict';
// The shared table card in Public chat (browser): a card posted by a host shows the game and seats, and its button reads
// Join / Spectate while the table waits and Watch while it is playing. A message without a card shows no card.
const assert = require('node:assert/strict');
const { serve, scriptedPage, loadPlaywright, sessionOk, welcome } = require('./harness');
const games = require('../../games');
const { chromium } = loadPlaywright();

let passed = 0; let failed = 0;
async function test(name, fn) { try { await fn(); passed++; console.log('  ok  ' + name); } catch (e) { failed++; console.error('FAIL  ' + name + '\n' + e.stack); } }

const game = games.list()[0];

function cardMsg(status, mid) {
  return {
    mid, id: 'host1', name: 'Hosty', avatar: '🧙', ts: 1,
    text: `Hosty opened a ${game.name} table`,
    card: { kind: 'table', code: 'ABC123', gameId: game.id, gameName: game.name, status, seats: 4, players: 2, spectators: 1 },
  };
}

(async () => {
  const { server, url } = await serve({ 'GET /api/auth/session': () => sessionOk() });
  const browser = await chromium.launch();

  async function publicChatWith(messages) {
    const s = await scriptedPage(browser, { messages: [welcome({ id: 'a', name: 'Ann', games: games.list(), ice: [] }), { t: 'pchatlog', messages }] });
    await s.page.goto(url + '/');
    await s.page.waitForSelector('.v2-top [data-act="chat"][data-tab="public"]', { timeout: 15000 });
    await s.page.click('.v2-top [data-act="chat"][data-tab="public"]');
    return s;
  }

  await test('a waiting table shows its game, seats and a Join / Spectate button', async () => {
    const { page, ctx } = await publicChatWith([cardMsg('lobby', 'm1')]);
    const card = page.locator('#chat-list .table-card');
    await card.waitFor();
    const text = await card.innerText();
    assert.match(text, new RegExp(game.name));
    assert.match(text, /Waiting for players/);
    assert.match(text, /2\/4 players/);
    assert.match(text, /1 watching/);
    assert.equal((await card.locator('button').innerText()).trim(), 'Join / Spectate');
    assert.equal(await card.locator('button').getAttribute('data-code'), 'ABC123');
    await ctx.close();
  });

  await test('a playing table shows Watch instead', async () => {
    const { page, ctx } = await publicChatWith([cardMsg('playing', 'm2')]);
    const card = page.locator('#chat-list .table-card');
    await card.waitFor();
    assert.match(await card.innerText(), /In play/);
    assert.equal((await card.locator('button').innerText()).trim(), 'Watch');
    await ctx.close();
  });

  await test('a message without a card shows no card', async () => {
    const { page, ctx } = await publicChatWith([{ mid: 'm3', id: 'x', name: 'Bob', avatar: '🙂', ts: 2, text: 'hello' }]);
    await page.locator('#chat-list .msg').first().waitFor();
    assert.equal(await page.locator('.table-card').count(), 0);
    await ctx.close();
  });

  await test('the card button is at least 44px tall and the card fits a 320px phone', async () => {
    const { page, ctx } = await publicChatWith([cardMsg('lobby', 'm4')]);
    await page.setViewportSize({ width: 320, height: 640 });
    await page.locator('#chat-list .table-card').waitFor();
    const h = await page.locator('#chat-list .table-card button').evaluate((el) => el.getBoundingClientRect().height);
    assert.ok(h >= 44, 'button height ' + h);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
    assert.equal(overflow, false);
    await ctx.close();
  });

  await browser.close();
  server.close();
  console.log(`\ntable card UI: ${passed} passed, ${failed} failed`);
  if (failed) process.exitCode = 1;
})().catch((e) => { console.error(e); process.exit(1); });
