'use strict';
// The month on the page: its row on Home, its two items in the Shop, its card back and celebration, and its badge on the profile.
const assert = require('node:assert/strict');
const { serve, scriptedPage, loadPlaywright, sessionOk, welcome } = require('./harness');
const games = require('../../games'), shop = require('../../lib/shop'), daily = require('../../lib/dailyPuzzle');
const { THEMES } = require('../../lib/seasons'), { achievementsFor } = require('../../lib/achievements');
const { chromium } = loadPlaywright();
let failed = 0;
const test = async (name, fn) => { try { await fn(); console.log('  ok  ' + name); } catch (e) { failed++; console.error('FAIL  ' + name + '\n' + (e.stack || e)); } };
(async () => {
  const gift = THEMES[11], endsAt = new Date(Date.now() + 4.5 * 86400000).toISOString();
  let season = { id: gift.id, name: gift.name, endsAt, games: 7, need: 12 };
  const forSale = (list) => list.filter((i) => !i.month || i.month === 12).map((i) => ({ ...i, owned: false }));
  const api = {
    'GET /api/auth/session': () => sessionOk(), 'GET /api/me/daily': () => ({ ok: true, daily: { ...daily.puzzleOf('2026-12-27'), open: false, mine: null, streak: 0, best: 0, friends: [] }, season }),
    'GET /api/me/shop': () => ({ ok: true, coins: 500, equipped: null, wear: {}, earnedToday: 0, dailyCap: 100, hats: forSale(shop.HATS), colours: forSale(shop.COLOURS), backs: forSale(shop.BACKS), cheers: forSale(shop.CHEERS), season: { id: gift.id, name: gift.name, endsAt } }),
  };
  const { server, url } = await serve(api), browser = await chromium.launch();
  const open = async (hash, viewport) => { const s = await scriptedPage(browser, { viewport, messages: [welcome({ role: 'user', games: games.list().map((g) => ({ ...g, access: 'on', enabled: true })) })] }); s.page.setDefaultTimeout(6000); await s.page.goto(url + '/' + hash); return s; };
  const shot = (loc, n) => (process.env.SHOT ? loc.screenshot({ path: `${process.env.SHOT}-${n}.png` }) : null);
  await test('Home: the theme, how far along you are, and the way to the Shop; it fits a small phone', async () => {
    const { page, ctx } = await open('', { width: 340, height: 700 });
    await page.waitForSelector('.season'); const text = await page.textContent('.season');
    assert.match(text, /Gifts[\s\S]*5 days left[\s\S]*12 games this month[\s\S]*7 of 12/); assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    assert.ok(await page.evaluate(() => { const i = document.querySelector('.season img'); return i.scrollIntoView(), i.decode().then(() => i.naturalWidth > 0); }), 'the badge picture is there'); await shot(page.locator('.season'), 'home');
    await page.click('.season [data-act="openWardrobePage"]'); await page.waitForSelector('.wd-season'); await ctx.close();
  });
  await test('Home: once earned it says so', async () => {
    season = { ...season, games: 15 }; const { page, ctx } = await open(''); await page.waitForSelector('.season'); assert.match(await page.textContent('.season'), /badge is yours/); assert.equal(await page.locator('.season progress').count(), 0); await ctx.close();
  });
  await test('Shop: this month’s two items stand together, can be tried, and say they are for this month only', async () => {
    const { page, ctx } = await open('#wardrobe', { width: 1100, height: 900 }); await page.waitForSelector('.wd-season');
    assert.equal(await page.locator('.wd-month-item').count(), 2); assert.equal(await page.locator('.wd-month').count(), 2); await shot(page.locator('.wd-season'), 'shop');
    await page.click('.wd-month-item[data-kind="cheer"]'); await page.waitForSelector('.cheer-try .confetti.cheer-gifts i');
    assert.match(await page.evaluate(() => getComputedStyle(document.querySelector('.cheer-try i')).backgroundImage), /seasons\/gifts\.webp/); await ctx.close();
  });
  await test('every month’s card back and celebration has its picture', async () => {
    const { page, ctx } = await open(''); await page.waitForSelector('.home');
    const missing = await page.evaluate((ids) => ids.filter((id) => { document.documentElement.setAttribute('data-back', id); const back = getComputedStyle(document.documentElement).getPropertyValue('--tv-back'); const d = document.createElement('div'); d.className = `confetti cheer-${id}`; d.innerHTML = '<i></i>'; document.body.append(d); const c = getComputedStyle(d.firstChild).backgroundImage; d.remove(); return !back.includes(`/seasons/${id}.webp`) || !c.includes(`/seasons/${id}.webp`); }), THEMES.map((t) => t.id));
    assert.deepEqual(missing, []); await ctx.close();
  });
  await test('profile: the month’s badge has the theme’s picture', async () => {
    api['GET /api/me/profile'] = () => ({ ok: true, profile: { username: 'aarav', display_name: 'Aarav', avatar: '🧙', created_at: '2026-01-01T00:00:00Z' }, stats: { played: 3, wins: 1, perGame: [], recent: [] }, achievements: achievementsFor({ tallies: { season: '2026-12', seasons: [{ season: '2026-11', games: 14 }, { season: '2026-12', games: 7 }] } }) });
    const { page, ctx } = await open('#profile'); await page.waitForSelector('.pp-badge');
    assert.equal(await page.locator('.pp-badge img[src="/badges/season-mugs.webp"]').count(), 1); assert.match(await page.textContent('.pp-badge:has(img[src="/badges/season-gifts.webp"])'), /Gifts 2026[\s\S]*7 of 12/); await ctx.close();
  });
  await browser.close(); server.close(); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
