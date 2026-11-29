'use strict';
// Table chat replies and the "is typing" line in the browser: Reply shows a bar and sends replyTo, a quote jumps to the
// original (or says it is gone), typing is announced while someone types, and nothing overflows on a phone.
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

  await test('Reply shows a bar naming the author, sends replyTo with the message id, and clears afterwards', async () => {
    const { page, ctx, first } = await openTableChat();
    await page.click('[data-mod="reply"]');
    assert.equal(await page.locator('#chat-replying').isVisible(), true);
    assert.match(await page.locator('#chat-replying').innerText(), /Replying to\s+Bo/);
    await page.fill('#chat-input', 'agreed');
    await page.press('#chat-input', 'Enter');
    const [sent] = await page.evaluate(() => window.__sent.filter((m) => m.t === 'chat'));
    assert.deepEqual(sent, { t: 'chat', text: 'agreed', replyTo: first.mid });
    assert.equal(await page.locator('#chat-replying').isVisible(), false, 'the bar is gone after sending');
    await ctx.close();
  });

  await test('the cancel button drops the reply, and a plain message carries no replyTo', async () => {
    const { page, ctx } = await openTableChat();
    await page.click('[data-mod="reply"]');
    await page.click('[data-mod="reply-cancel"]');
    await page.fill('#chat-input', 'hello');
    await page.press('#chat-input', 'Enter');
    const [sent] = await page.evaluate(() => window.__sent.filter((m) => m.t === 'chat'));
    assert.deepEqual(sent, { t: 'chat', text: 'hello' });
    await ctx.close();
  });

  await test('a reply shows its quote; tapping it flashes the original, and a missing original gives a notice', async () => {
    const { page, ctx, first } = await openTableChat();
    const reply = { id: 'a', name: 'Ann', text: 'me too', mid: crypto.randomUUID(), reply: { mid: first.mid, id: 'b', name: 'Bo', text: 'first message' } };
    await page.evaluate((m) => window.__push({ t: 'chat', m }), reply);
    await page.waitForSelector('#chat-list .quote');
    assert.match(await page.locator('#chat-list .quote').first().innerText(), /Bo\s+first message/);
    await page.click('#chat-list .quote');
    await page.waitForSelector(`#chat-list .msg.flash[data-mid="${first.mid}"]`);
    const gone = { id: 'a', name: 'Ann', text: 'old one', mid: crypto.randomUUID(), reply: { mid: crypto.randomUUID(), id: 'b', name: 'Bo', text: 'long gone' } };
    await page.evaluate((m) => window.__push({ t: 'chat', m }), gone);
    await until(() => page.evaluate(() => document.querySelectorAll('#chat-list .quote').length === 2), 'second quote drawn');
    await page.locator('#chat-list .quote').nth(1).click();
    await page.waitForSelector('.toast, #toast', { timeout: 3000 }).catch(() => {});
    assert.match(await page.evaluate(() => document.body.innerText), /no longer available/);
    await ctx.close();
  });

  await test('a hidden quote (blocked author) shows a placeholder and no text', async () => {
    const { page, ctx, first } = await openTableChat();
    await page.evaluate((m) => window.__push({ t: 'chat', m }), { id: 'a', name: 'Ann', text: 'hmm', mid: crypto.randomUUID(), reply: { mid: first.mid, hidden: true } });
    await page.waitForSelector('#chat-list .quote.gone');
    assert.match(await page.locator('#chat-list .quote.gone').innerText(), /Message hidden/);
    await ctx.close();
  });

  await test('"is typing" shows one, two and several names, clears when their message arrives, and ignores yourself', async () => {
    const { page, ctx } = await openTableChat();
    const typing = (id, name) => page.evaluate((m) => window.__push(m), { t: 'typing', id, name });
    const line = () => page.locator('#chat-typing').innerText();
    await typing('b', 'Bo');
    await until(async () => /Bo is typing/.test(await line()), 'one typist');
    await typing('c', 'Cy');
    await until(async () => /Bo and Cy are typing/.test(await line()), 'two typists');
    await typing('d', 'Di');
    await until(async () => /Several people are typing/.test(await line()), 'three typists');
    await typing('a', 'Ann'); // that is us
    await page.evaluate((m) => window.__push({ t: 'chat', m }), { id: 'b', name: 'Bo', text: 'done', mid: crypto.randomUUID() });
    await until(async () => /Cy and Di are typing/.test(await line()), 'Bo cleared by his message');
    await ctx.close();
  });

  await test('typing in the box tells the server at most every two seconds, and only with text', async () => {
    const { page, ctx } = await openTableChat();
    await page.focus('#chat-input');
    await page.keyboard.press('Space'); // whitespace only: nothing to announce
    assert.equal((await page.evaluate(() => window.__sent.filter((m) => m.t === 'typing'))).length, 0);
    await page.keyboard.type('hello there');
    assert.equal((await page.evaluate(() => window.__sent.filter((m) => m.t === 'typing'))).length, 1, 'a burst of keys is one signal');
    await ctx.close();
  });

  await test('on a 360px phone the quote, reply bar and typing line do not overflow the chat panel', async () => {
    const { page, ctx, first } = await openTableChat();
    await page.setViewportSize({ width: 360, height: 640 });
    await page.evaluate((m) => window.__push({ t: 'chat', m }), { id: 'a', name: 'Ann', text: 'a fairly long reply that goes on for a while so it needs to wrap', mid: crypto.randomUUID(), reply: { mid: first.mid, id: 'b', name: 'Bo', text: 'x'.repeat(80) } });
    await page.waitForSelector('#chat-list .quote');
    await page.click('[data-mod="reply"]');
    await page.evaluate(() => window.__push({ t: 'typing', id: 'b', name: 'A rather long player name' }));
    await until(async () => /typing/.test(await page.locator('#chat-typing').innerText()), 'typing line');
    const over = await page.evaluate(() => {
      const panel = document.getElementById('chat').getBoundingClientRect();
      return [...document.querySelectorAll('#chat .quote, #chat-replying, #chat-typing, #chat-form')].filter((el) => { const r = el.getBoundingClientRect(); return r.right > panel.right + 1 || r.left < panel.left - 1; }).length
        + (document.documentElement.scrollWidth > window.innerWidth ? 1 : 0);
    });
    assert.equal(over, 0, 'nothing sticks out of the panel or the page: ' + JSON.stringify(await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth, panel: document.getElementById('chat').getBoundingClientRect().toJSON(), q: [...document.querySelectorAll('#chat .quote, #chat-replying, #chat-typing, #chat-form')].map((e) => [e.id || e.className, Math.round(e.getBoundingClientRect().left), Math.round(e.getBoundingClientRect().right)]) }))));
    await ctx.close();
  });

  await browser.close(); server.close();
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exitCode = 1;
})();
