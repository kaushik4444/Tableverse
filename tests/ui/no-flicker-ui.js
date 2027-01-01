'use strict';
// A redraw changes only what is different (public/patch.js): pictures, buttons and the page itself stay the same elements when a menu opens,
// news arrives or the connection drops for a moment. And what it leaves is exactly what a full redraw would have left.
const assert = require('node:assert/strict');
const { serve, scriptedPage, loadPlaywright, sessionOk, welcome } = require('./harness');
const games = require('../../games');
const { chromium } = loadPlaywright();
let failed = 0;
const test = async (name, fn) => { try { await fn(); console.log('  ok  ' + name); } catch (e) { failed++; console.error('FAIL  ' + name + '\n' + (e.stack || e)); } };

(async () => {
  const browser = await chromium.launch();
  const list = games.list().map((g) => ({ ...g, access: 'on', enabled: true })), hello = welcome({ id: 'me', name: 'Aarav', username: 'aarav', role: 'user', games: list });
  const open = async () => {
    const srv = await serve({ 'GET /api/auth/session': () => sessionOk({ welcome: false }) });
    const s = await scriptedPage(browser, { viewport: { width: 1280, height: 860 }, messages: [hello] });
    s.page.setDefaultTimeout(8000); await s.page.goto(srv.url + '/'); await s.page.waitForSelector('.home'); await s.page.waitForTimeout(500);
    return { ...s, done: async () => { await s.ctx.close(); srv.server.close(); } };
  };
  const mark = (p) => p.evaluate(() => { window.__all = [...document.querySelectorAll('#app *')]; window.__pics = window.__all.filter((n) => /^(img|image|svg)$/.test(n.localName)); });
  const lost = (p, what) => p.evaluate((w) => window[w].filter((n) => !n.isConnected).length, what);

  await test('opening and closing the menu and the bell touches nothing else on Home', async () => {
    const o = await open(), p = o.page; await mark(p);
    await p.click('[data-act="toggleMenu"]'); await p.waitForSelector('.menu'); assert.equal(await lost(p, '__all'), 0);
    assert.equal(await p.evaluate(() => document.activeElement.dataset.act), 'toggleMenu', 'the button keeps the focus');
    await p.click('[data-act="toggleMenu"]'); await p.waitForSelector('.menu', { state: 'detached' }); assert.equal(await lost(p, '__all'), 0); await o.done();
  });
  await test('from page to page the bar at the top stays', async () => {
    const o = await open(), p = o.page; await p.evaluate(() => { window.__bar = [...document.querySelectorAll('.v2-top img, .v2-top svg')]; });
    for (const act of ['goGames', 'openLeadersPage', 'goHome']) { await p.click(`.v2-nav [data-act="${act}"]`); await p.waitForTimeout(150); }
    assert.equal(await lost(p, '__bar'), 0); await o.done();
  });
  await test('a short drop: the page stays and can be used, and only a long one says Reconnecting', async () => {
    const o = await open(), p = o.page; await mark(p);
    await p.evaluate(() => { window.WebSocket = function Dead() { const s = { readyState: 0, close() {}, send() {} }; setTimeout(() => s.onclose && s.onclose({ code: 1006 }), 50); return s; }; window.__drop(); });
    await p.waitForTimeout(600); await p.click('[data-act="toggleMenu"]'); await p.waitForSelector('.menu');
    assert.equal(await p.locator('text=Setting up the table').count(), 0); assert.equal(await lost(p, '__all'), 0); assert.equal(await p.isVisible('#banner'), false);
    await p.waitForSelector('#banner:not([hidden])'); assert.match(await p.textContent('#banner'), /Reconnecting/); await o.done();
  });
  await test('the same result as a full redraw, for lists that grow, shrink and change order, and for fields', async () => {
    const o = await open();
    const bad = await o.page.evaluate(() => {
      const rnd = ((s) => () => ((s = (s * 16807) % 2147483647) / 2147483647))(7), wrong = [];
      const piece = (d) => { const n = Math.floor(rnd() * 6), t = ['div', 'section', 'b', 'span', 'img', 'input'][n], c = ['a', 'b', 'a x', ''][Math.floor(rnd() * 4)], id = Math.floor(rnd() * 4);
        if (t === 'img') return `<img alt="${id}">`; if (t === 'input') return `<input class="${c}" value="${id}"${id % 2 ? ' disabled' : ''}>`;
        return `<${t} class="${c}" data-id="${id}"${id === 3 ? ' hidden' : ''}>${d ? Array.from({ length: Math.floor(rnd() * 5) }, () => piece(d - 1)).join(' text ') : id}</${t}>`; };
      const el = document.createElement('div'), full = document.createElement('div'); document.body.append(el);
      for (let i = 0; i < 400; i++) { const html = Array.from({ length: Math.floor(rnd() * 6) }, () => piece(2)).join(''); el.querySelectorAll('input').forEach((x) => { x.value = 'typed'; }); window.TvPatch(el, html); full.innerHTML = html;
        if (el.innerHTML !== full.innerHTML || [...el.querySelectorAll('input')].some((x) => x.value !== x.defaultValue)) wrong.push(i); }
      return wrong;
    });
    assert.deepEqual(bad, []); await o.done();
  });
  await browser.close();
  if (failed) process.exit(1);
})();
