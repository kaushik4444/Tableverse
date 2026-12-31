'use strict';
// Darts and Archery on the real page: both fit every screen with the most players, a flick up throws a dart and a full pull shoots an arrow,
// once; a tap, a slide or a half-drawn bow shoots nothing; a finger sees the sight above it, the flight hides the result until it lands, others see the aim, and it works by keyboard, by a
// screen reader's click and with reduced motion.
const assert = require('node:assert/strict');
const { serve, scriptedPage, loadPlaywright, welcome, sessionOk } = require('./harness');
const games = require('../../games');
const { chromium } = loadPlaywright();

let passed = 0, failed = 0;
async function test(name, fn) { try { await fn(); passed++; console.log('  ok  ' + name); } catch (e) { failed++; console.error('FAIL  ' + name + '\n' + e.stack); } }
const NAMES = ['Ann', 'Bartholomew', 'Maximiliana', 'Wilhelmina G', 'Theodora', 'Christopher'];
const G = {
  darts: { E: require('../../games/darts/engine'), act: 'throw', stage: '.dt-board', hook: 'DartsTable', on: { type: 'throw', x: 0, y: 0 } },
  archery: { E: require('../../games/archery/engine'), act: 'shoot', stage: '.ar-canvas', hook: 'ArcheryTable', on: { type: 'shoot', x: 0, y: 0, draw: 1 } },
};
const make = (id, n = 2, o = {}) => { const g = G[id].E.createGame(NAMES.slice(0, n).map((name, i) => ({ id: i ? `p${i}` : 'me', name })), { rng: () => 0.5, wind: 'off', ...o }); g.turn = g.first = 0; return g; };
const stateOf = (id, g, who = 'me') => ({ t: 'state', room: { code: 'ABCDEF', gameId: id, hostId: 'me', status: 'playing', options: {}, visibility: 'public', seats: g.players.length, min: 2, max: 6, seatLabels: null, deadline: null, now: Date.now(), spectators: [], members: g.players.map((p) => ({ id: p.id, name: p.name, avatar: '🦊', bot: false, connected: true, ping: null, username: null })) }, view: JSON.parse(JSON.stringify(G[id].E.viewFor(g, who))) });

(async () => {
  const { server, url } = await serve({ 'GET /api/auth/session': () => sessionOk() });
  const browser = await chromium.launch();
  const open = async (id, g, { who = 'me', w = 393, h = 659, still = false } = {}) => {
    const { page, ctx } = await scriptedPage(browser, { viewport: { width: w, height: h }, messages: [welcome({ id: who, name: 'Ann', games: games.list() }), stateOf(id, g, who)] });
    page.errors = []; page.on('pageerror', (e) => page.errors.push(e.message));
    if (still) await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(url + '/'); await page.waitForSelector(G[id].stage, { timeout: 8000 }); await page.waitForTimeout(250);
    return { page, ctx };
  };
  const sent = (page, type) => page.evaluate((t) => window.__sent.filter((m) => m.t === 'act' && m.action.type === t).map((m) => m.action), type);
  const push = (page, id, g, who) => page.evaluate((m) => window.__push(m), stateOf(id, g, who));
  const middle = async (page, id) => { const b = await page.locator(G[id].stage).boundingBox(); return [b.x + b.width / 2, b.y + b.height * 0.45]; };
  try {
    await Promise.all(['darts', 'archery'].map(async (id) => {
      const t = G[id];
      for (const [w, h] of [[393, 659], [320, 568], [844, 390], [1280, 720]]) await test(`${id}, ${w}x${h}, six players: everything fits without scrolling`, async () => {
        const { page, ctx } = await open(id, make(id, 6), { w, h });
        const m = await page.evaluate((q) => { const r = (x) => document.querySelector(x).getBoundingClientRect(), s = r(q); return { over: document.documentElement.scrollHeight - innerHeight, wide: document.documentElement.scrollWidth - innerWidth, low: r('.wz-status').bottom - innerHeight, stage: Math.min(s.height, s.width), numbers: [...document.querySelectorAll('.sa-plate strong')].filter((e) => e.scrollWidth > e.clientWidth + 1).length }; }, t.stage);
        assert.ok(m.over <= 1 && m.wide <= 1 && m.low <= 1, JSON.stringify(m)); assert.ok(m.stage >= 190, `the stage is ${m.stage}`); assert.equal(m.numbers, 0); assert.deepEqual(page.errors, []); await ctx.close();
      });

      await test(`${id}: ${id === 'darts' ? 'a tap, a hold and a slow slide throw nothing; a flick up throws once, where the ring was' : 'a tap and a half-drawn bow shoot nothing; pulled back, aimed and let go, it shoots once'}`, async () => {
        const g = make(id), { page, ctx } = await open(id, g), [x, y] = await middle(page, id), none = async (why) => assert.equal((await sent(page, t.act)).length, 0, why), says = () => page.textContent('.wz-status');
        await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.up(); await none('a tap'); assert.match(await says(), id === 'darts' ? /slide up quickly/ : /[Pp]ull further back/);
        await page.mouse.down(); await page.waitForTimeout(500); let from;
        if (id === 'darts') {
          await page.mouse.up(); await none('a hold without a flick');
          await page.mouse.down(); for (let i = 1; i <= 12; i++) { await page.mouse.move(x, y - i * 3); await page.waitForTimeout(40); } await page.mouse.up(); await none('a slow slide only aims');
          await page.mouse.move(x, y); await page.mouse.down(); await page.waitForTimeout(700); from = await page.evaluate(() => window.DartsTable.aim()); assert.ok(await page.evaluate(() => document.querySelector('.dt-ring').getBoundingClientRect().width) > 10, 'the ring can be seen while aiming');
          for (let i = 1; i <= 6; i++) { await page.mouse.move(x, y - i * 18); await page.waitForTimeout(8); }
        } else {
          await page.mouse.move(x, y + 30); await page.mouse.up(); await none('a half-drawn bow'); await page.mouse.move(x, y); await page.mouse.down();
          await page.mouse.move(x, y + 120, { steps: 6 }); await page.mouse.move(x, y + 60, { steps: 3 }); await page.waitForTimeout(900); from = await page.evaluate(() => window.ArcheryTable.aim()); assert.equal(from.pull, 1, 'a full bow stays drawn'); assert.match(await says(), /let go/);
        }
        await none('nothing is sent while it is held'); await page.mouse.up(); const [a, more] = await sent(page, t.act); assert.ok(a, 'it is away'); assert.equal(more, undefined); assert.equal(a.seq, 0);
        assert.ok(Math.abs(a.x - from.x) < 0.2 && Math.abs(a.y - from.y) < 0.2, `aimed at ${from.x.toFixed(2)}, ${from.y.toFixed(2)}; sent ${JSON.stringify(a)}`); if (id === 'archery') assert.equal(a.draw, 1);
        assert.match(await says(), /Away it goes/); await ctx.close();
      });

      if (id === 'darts') await test('darts: the darts still to throw are on the stage and never on the board; one taken from there throws at the ring', async () => {
        for (const [w, h] of [[393, 659], [320, 568], [844, 390], [1280, 720]]) {
          const { page, ctx } = await open(id, make(id), { w, h });
          const m = await page.evaluate(() => { const st = document.querySelector('.sa-stage').getBoundingClientRect(), b = document.querySelector('.dt-board').getBoundingClientRect(), R = Math.min(b.width, b.height) / 2, cx = b.left + b.width / 2, cy = b.top + b.height / 2; return [...document.querySelectorAll('.dt-held, .dt-wait')].map((e) => { const r = e.getBoundingClientRect(); return { cls: e.getAttribute('class'), out: r.left < st.left - 1 || r.right > st.right + 1 || r.bottom > st.bottom + 1, on: Math.hypot(Math.max(r.left - cx, 0, cx - r.right), Math.max(r.top - cy, 0, cy - r.bottom)) < R * 0.985, x: r.left + r.width / 2, y: r.top + r.height / 2 }; }); });
          assert.deepEqual(m.map((d) => d.cls).sort(), ['dt-held', 'dt-wait', 'dt-wait']); assert.deepEqual(m.filter((d) => d.out || d.on), [], `${w}x${h}`);
          const d = m.find((q) => q.cls === 'dt-held'); await page.mouse.move(d.x, d.y); await page.mouse.down(); await page.waitForTimeout(500); for (let i = 1; i <= 5; i++) { await page.mouse.move(d.x, d.y - i * 18); await page.waitForTimeout(8); } await page.mouse.up();
          const [a] = await sent(page, t.act); assert.ok(a && Math.hypot(a.x, a.y) < 0.3, `${w}x${h}: ${JSON.stringify(a)}`); await ctx.close();
        }
      });

      if (id === 'archery') await test('archery: Escape puts a drawn bow away', async () => {
        const { page, ctx } = await open(id, make(id)), [x, y] = await middle(page, id); await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x, y + 120, { steps: 5 }); await page.keyboard.press('Escape'); await page.mouse.up(); assert.equal((await sent(page, t.act)).length, 0); assert.equal(await page.evaluate(() => window.ArcheryTable.aim().on), false); await ctx.close();
      });
      else await test(`${id}: under a finger the sight stands above it, and Escape puts the shot away`, async () => {
        const { page, ctx } = await open(id, make(id)), [x, y] = await middle(page, id);
        const touch = (type) => page.evaluate(([q, X, Y, T]) => document.querySelector(q).dispatchEvent(new PointerEvent(T, { bubbles: true, cancelable: true, pointerId: 5, pointerType: 'touch', isPrimary: true, button: 0, clientX: X, clientY: Y })), [t.stage, x, y, type]);
        const read = () => page.evaluate((h) => window[h].aim(), t.hook);
        await touch('pointerdown'); await page.waitForTimeout(900); const finger = await read(); await page.keyboard.press('Escape'); await touch('pointerup'); assert.equal((await sent(page, t.act)).length, 0);
        await page.mouse.move(x, y); await page.mouse.down(); await page.waitForTimeout(900); const mouse = await read(); await page.keyboard.press('Escape'); await page.mouse.up(); assert.ok(finger.y < mouse.y - 0.15, `${finger.y} ${mouse.y}`); assert.equal((await read()).on, false); await ctx.close();
      });

      await test(`${id}: another player's aim shows, and the score waits for the landing`, async () => {
        const g = make(id), { page, ctx } = await open(id, g, { who: 'p1' }); const score = () => page.textContent('.sa-plate:nth-child(1) strong'), before = await score();
        await page.evaluate(() => window.__push({ t: 'aim', id: 'me', seq: 0, on: true, x: 0.1, y: 0.1, angle: 0, power: 0.5, hook: 0 })); if (id === 'darts') assert.ok(await page.evaluate(() => document.querySelector('.dt-ring').getBoundingClientRect().width) > 10, 'the ring can be seen');
        assert.ok(t.E.applyAction(g, 'me', { ...t.on, seq: 0 }).ok); await push(page, id, g, 'p1'); assert.equal(await page.evaluate((h) => window[h].playing(), t.hook), true); assert.equal(await score(), before);
        await page.waitForFunction((h) => !window[h].playing(), t.hook, { timeout: 4000 }); assert.notEqual(await score(), before); assert.equal(await page.isVisible('.sa-call'), true); assert.deepEqual(page.errors, []); await ctx.close();
      });

      await test(`${id}: by keyboard, arrows move the sight and the held space bar shoots; a click by a screen reader shoots too`, async () => {
        const g = make(id), { page, ctx } = await open(id, g); await page.focus('[data-aim-key]'); for (let i = 0; i < 6; i++) await page.keyboard.press('ArrowLeft');
        await page.keyboard.down(' '); await page.waitForTimeout(1000); await page.keyboard.up(' '); const [a, more] = await sent(page, t.act); assert.ok(a.x < 0, JSON.stringify(a)); assert.equal(more, undefined);
        assert.ok(t.E.applyAction(g, 'me', a).ok); await push(page, id, g); await page.waitForFunction((h) => !window[h].playing(), t.hook); assert.equal(await page.evaluate(() => document.activeElement.matches('[data-aim-key]')), true, 'the button keeps the focus');
        await page.waitForTimeout(200); await page.evaluate(() => document.querySelector('[data-aim-key]').click()); await page.waitForTimeout(1300); assert.equal((await sent(page, t.act)).length, 2); await ctx.close();
      });

      await test(`${id}: a state that changes nothing does not take a held aim away; a new turn does`, async () => {
        const g = make(id), { page, ctx } = await open(id, g), [x, y] = await middle(page, id), on = () => page.evaluate((h) => window[h].aim().on, t.hook);
        await page.mouse.move(x, y); await page.mouse.down(); await page.waitForTimeout(300); await push(page, id, g); await page.waitForTimeout(150); assert.equal(await on(), true);
        g.turn = 1; g.seq += 1; await push(page, id, g); await page.waitForTimeout(150); assert.equal(await on(), false); await page.mouse.up(); assert.equal((await sent(page, t.act)).length, 0); await ctx.close();
      });

      await test(`${id}: with reduced motion the result shows at once, and the end says who won`, async () => {
        const g = make(id), { page, ctx } = await open(id, g, { still: true }); assert.ok(t.E.applyAction(g, 'me', { ...t.on, seq: 0 }).ok); await push(page, id, g); await page.waitForTimeout(150); assert.equal(await page.evaluate((h) => window[h].playing(), t.hook), false);
        assert.ok(t.E.applyAction(g, 'p1', { type: 'resign' }).ok); await push(page, id, g); await page.waitForTimeout(1300); assert.match(await page.textContent('.overlay h2'), /won/); assert.deepEqual(page.errors, []); await ctx.close();
      });
    }));
  } finally { await browser.close(); server.close(); }
  console.log(`\n${passed} steady aim UI tests passed, ${failed} failed`); process.exit(failed ? 1 : 0);
})();
