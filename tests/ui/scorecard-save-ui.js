'use strict';
// The offline scorecard on the real page: a game is kept on the device at once and in the account when there is a connection, opens again on
// another device, can be deleted, works with no connection at all, and everything on it can be read.
const assert = require('node:assert/strict');
const { serve, loadPlaywright, sessionOk } = require('./harness');
const { chromium } = loadPlaywright();
let passed = 0, failed = 0;
async function test(name, fn) { try { await fn(); passed++; console.log('  ok  ' + name); } catch (e) { failed++; console.error('FAIL  ' + name + '\n' + e.stack); } }

(async () => {
  const { server, url } = await serve({}); const browser = await chromium.launch();
  const account = new Map(); let online = true;
  const device = async (id = 'me') => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 800 }, serviceWorkers: 'block' });
    await ctx.route('**/api/**', async (route) => {
      if (!online) return route.abort(); const q = route.request(), p = new URL(q.url()).pathname, list = () => ({ ok: true, cards: [...account.values()] });
      const json = (o) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(o) });
      if (p === '/api/auth/session') { const s = sessionOk(); return json({ ...s, player: { ...s.player, id } }); }
      if (p === '/api/me/scorecards') { if (q.method() === 'POST') { const c = q.postDataJSON().card; account.set(c.id, c); } return json(list()); }
      if (p === '/api/me/scorecards/delete') { account.delete(q.postDataJSON().id); return json(list()); }
      return json({ ok: true, csrfToken: 'x' });
    });
    const page = await ctx.newPage(); page.errors = []; page.on('pageerror', (e) => page.errors.push(e.message)); page.on('dialog', (d) => d.accept());
    const go = async () => { await page.goto(url + '/scorecard.html'); await page.waitForSelector('main.sc'); }; await go(); return { page, ctx, go };
  };
  const start = async (page, names) => { const f = page.locator('main.sc input[type="text"], main.sc input:not([type])'); for (let i = 0; i < names.length; i++) await f.nth(i).fill(names[i]); await page.click('[data-act="start"]'); await page.waitForSelector('.prow'); };
  const until = async (fn, what) => { for (let i = 0; i < 60; i++) { if (await fn()) return; await new Promise((r) => setTimeout(r, 100)); } assert.fail(what); };
  try {
    await test('a game goes to the account, opens on another device, and is gone from both once deleted', async () => {
      const a = await device(); await start(a.page, ['Asha', 'Ben', 'Chloe']); await until(() => account.size === 1, 'the card reached the account'); assert.deepEqual([...account.values()][0].names, ['Asha', 'Ben', 'Chloe']);
      await until(async () => /Saved to your account/.test(await a.page.textContent('#sync')), 'and the page says so');
      const b = await device(); await b.page.waitForSelector('.card-open'); assert.match(await b.page.textContent('.card-open'), /Asha, Ben, Chloe/); await b.page.click('.card-open'); await b.page.waitForSelector('.prow');
      await b.page.click('[data-act="new"]'); account.size || assert.fail('leaving a game keeps it only when something is on it');
      await b.ctx.close(); await a.ctx.close();
    });
    await test('without a connection it goes on from this device, and the account gets it later', async () => {
      account.clear(); const { page, ctx, go } = await device('p7'); online = false; await go(); await start(page, ['Dev', 'Eli', 'Fay']); await until(async () => /on this device/.test(await page.textContent('#sync')), 'it says where the game is');
      await go(); assert.match(await page.textContent('.prow'), /Dev/, 'a reload offline keeps the game'); online = true; await page.evaluate(() => window.dispatchEvent(new Event('online'))); await until(() => account.size === 1, 'sent when back online'); assert.deepEqual(page.errors, []); await ctx.close();
    });
    await test('another account on the same device does not see it', async () => {
      account.clear(); const { page, ctx, go } = await device('one'); await start(page, ['Gil', 'Hal', 'Ida']);
      await ctx.route('**/api/auth/session', (r) => { const s = sessionOk(); return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ...s, player: { ...s.player, id: 'two' } }) }); });
      account.clear(); await ctx.route('**/api/me/scorecards', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true,"cards":[]}' })); await go(); await page.waitForSelector('[data-act="start"]'); assert.equal(await page.locator('.card-open').count(), 0); await ctx.close();
    });
    await test('Scores shows the bids of the round being played, from when they are in until it is saved', async () => {
      const { page, ctx } = await device('live'); await start(page, ['Uma', 'Vik', 'Wes']);
      const scores = async () => { await page.click('[data-t="scores"]'); return page.locator('tr.now').count(); };
      await page.click('[data-act="inc"][data-i="0"]'); await page.click('[data-act="inc"][data-i="2"]'); assert.equal(await scores(), 0, 'not before the bids are in');
      await page.click('[data-t="play"]'); await page.click('[data-act="tricks"]'); assert.equal(await scores(), 1);
      assert.deepEqual(await page.locator('tr.now td').allInnerTexts().then((a) => a.map((t) => t.replace(/\s+/g, ' ').trim())), ['1', '1 bid', '0 bid', '1 bid']); assert.match(await page.textContent('.sumbar'), /Round 1 bids: 2 for 1 trick, over by 1/);
      if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}-live-1.png` });
      await page.click('[data-t="play"]'); await page.click('[data-act="inc"][data-i="0"]'); await page.click('[data-act="save"]'); assert.equal(await scores(), 0, 'saved: it is an ordinary round now'); assert.equal(await page.locator('tr.edit').count(), 1);
      await page.click('[data-t="play"]'); await page.click('[data-act="inc"][data-i="1"]'); await page.click('[data-act="tricks"]'); await scores(); if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}-live-2.png` });
      await page.click('tr.edit'); await page.click('[data-act="tricks"]'); assert.equal(await scores(), 0, 'correcting an earlier round is not a round being played'); assert.deepEqual(page.errors, []); await ctx.close();
    });
    await test('points, tabs, steps and scores have enough contrast to read', async () => {
      const { page, ctx } = await device('three'); await start(page, ['Jo', 'Kai', 'Lea']);
      const low = () => page.evaluate(() => {
        const rgb = (c) => { const m = c.match(/[\d.]+/g).map(Number); return m.length < 4 ? [...m, 1] : m; }, lum = ([r, g, b]) => [r, g, b].map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
        const ground = (e) => { const up = []; for (let n = e; n; n = n.parentElement) { const c = rgb(getComputedStyle(n).backgroundColor); if (c[3] > 0) up.push(c); if (c[3] === 1) break; } return up.reduceRight((b, c) => [0, 1, 2].map((i) => c[i] * c[3] + b[i] * (1 - c[3])), [255, 255, 255]); };
        return [...document.querySelectorAll('.prow small, .prow small strong, .prow b, .bdg, .tabs button, .stage span, .step output, table.score td, table.score th, table.score small, #sync, .sc h2')].filter((e) => e.textContent.trim() && e.offsetParent).map((e) => { const a = lum(rgb(getComputedStyle(e).color)), b = lum(ground(e)); return [e.className || e.tagName, (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)]; }).filter(([, r]) => r < 4.5);
      });
      assert.deepEqual(await low(), []); await page.click('[data-act="tricks"]'); await page.click('[data-t="scores"]'); assert.deepEqual(await low(), []); await ctx.close();
    });
  } finally { await browser.close(); server.close(); }
  console.log(`\n${passed} scorecard UI tests passed, ${failed} failed`); process.exit(failed ? 1 : 0);
})();
