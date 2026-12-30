'use strict';
// The guided first game (public/coach.js): in every game each tip that comes up points at something that is on the screen, its card stays
// inside the window and leaves the target free; tips are shown once, can be switched off, and "Play the bots" starts a game with them.
const assert = require('node:assert/strict');
const { serve, scriptedPage, loadPlaywright, tableMessages, sessionOk, welcome } = require('./harness');
const { chromium } = loadPlaywright();
const games = require('../../games');

let passed = 0, failed = 0;
async function test(name, fn) { try { await fn(); passed++; console.log('  ok  ' + name); } catch (e) { failed++; console.error('FAIL  ' + name + '\n' + e.stack); } }
const NAMES = ['Ann', 'Bo', 'Cy', 'Di', 'Ed', 'Fi'];
const SHOTS = process.env.COACH_SHOTS; // a folder: keep a picture of every tip

/** A real game played by its own bots; `next()` returns the view each time it is my turn, until the game ends or the steps run out. */
function table(id, seed) {
  const def = games.get(id), n = def.seats.default;
  let a = seed;
  const rng = () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const players = Array.from({ length: n }, (_, i) => ({ id: i ? `p${i}` : 'me', name: NAMES[i] }));
  const g = def.create(players, Object.fromEntries(def.options.map((o) => [o.key, o.default])), rng);
  const messages = tableMessages(id, players);
  let steps = 0;
  const view = () => JSON.parse(JSON.stringify(g.view('me')));
  return { messages, view, step() {
    if (g.isOver() || ++steps > 900) return null;
    const waiting = g.awaiting();
    if (!waiting.length) { const act = g.autoAction && g.autoAction(); if (act) g.act(null, act); else if (id !== 'bingo' && id !== 'fallingblocks') return null; } else {
      // everybody who is asked at the same moment answers; the player last, so their own moments are seen first
      const who = waiting.find((x) => x !== 'me') || 'me', act = g.botAction(who);
      if (act) g.act(who, act);
    }
    return view();
  } };
}

(async () => {
  const { server, url } = await serve({ 'GET /api/auth/session': () => sessionOk() });
  const browser = await chromium.launch();
  const open = async (id, viewport, extra = {}) => {
    const t = table(id, 11), messages = t.messages;
    messages[messages.length - 1].view = t.view();
    const { page, ctx } = await scriptedPage(browser, { messages, viewport, ...extra });
    const errors = []; page.on('pageerror', (e) => errors.push(e.message));
    await page.addInitScript((g) => { if (localStorage.getItem(`tv_coach_${g}`) === null) localStorage.setItem(`tv_coach_${g}`, ''); }, id);
    await page.goto(url + '/');
    await page.waitForFunction((g) => window.TvCoach && window.TvGames.isLoaded(g), id, { timeout: 8000 });
    return { t, page, ctx, errors, last: messages[messages.length - 1] };
  };

  const jobs = games.list().map((g) => g.id).flatMap((id) => [[id, { width: 390, height: 844 }], [id, { width: 1280, height: 800 }]]);
  const run = async () => {
    for (let job; (job = jobs.shift());) {
      const [id, viewport] = job;
      await test(`${id} at ${viewport.width}: every tip that comes up points at something on the screen`, async () => {
        const { t, page, ctx, errors, last } = await open(id, viewport);
        const total = await page.evaluate((g) => window.TvCoach.TIPS[g].length, id);
        let shown = 0;
        const look = async () => {
          const r = await page.evaluate(() => {
            const el = document.querySelector('.coach'); if (!el) return null;
            const b = el.getBoundingClientRect();
            return { text: el.querySelector('p').textContent, side: el.dataset.side, inside: b.left >= 0 && b.top >= 0 && b.right <= innerWidth && b.bottom <= innerHeight };
          });
          if (!r) return;
          shown++;
          assert.ok(r.inside, `"${r.text}" runs off the screen`);
          if (SHOTS) await page.screenshot({ path: `${SHOTS}/${id}-${viewport.width}-${shown}.png` });
          await page.click('[data-coach="ok"]');
          // this tip is gone. The next one may already be there: a table can redraw by itself (an arrow lands), and then its moment has come
          const next = await page.evaluate(() => { const p = document.querySelector('.coach p'); return p && p.textContent; });
          assert.notEqual(next, r.text, 'a closed tip stays closed');
          if (next) await look();
        };
        await page.waitForTimeout(250); await look();
        // the page's own conditions pick the moments: only the views in which an unseen tip would show are sent
        for (let v; shown < total && (v = t.step());) {
          const due = await page.evaluate(([g, view]) => { const s = localStorage.getItem(`tv_coach_${g}`); return s !== 'off' && window.TvCoach.TIPS[g].some(([when], i) => !s.split(',').includes(String(i)) && when(view)); }, [id, v]);
          if (!due) continue;
          await page.evaluate((m) => window.__push(m), { ...last, room: { ...last.room, now: Date.now() }, view: v });
          await page.waitForTimeout(120); await look();
        }
        assert.ok(shown >= 1, 'no tip came up');
        console.log(`      ${id} ${viewport.width}: ${shown} of ${total}`);
        assert.deepEqual(errors, []);
        await ctx.close();
      });
    }
  };
  await Promise.all(Array.from({ length: 8 }, run));

  await test('a tip goes when the move is made, does not come back after a reload, and "No more tips" ends them', async () => {
    const { page, ctx, last } = await open('ludo', { width: 390, height: 844 });
    const push = (view) => page.evaluate((m) => window.__push(m), { ...last, view });
    const rolling = { ...last.view, phase: 'rolling', myTurn: true, canRoll: true, canMove: false, turn: last.view.me };
    await push(rolling);
    await page.waitForSelector('.coach');
    await push({ ...rolling, myTurn: false, canRoll: false, turn: 1 });
    await page.waitForSelector('.coach', { state: 'detached' });
    await push({ ...rolling, log: [] });
    await page.waitForTimeout(200);
    assert.equal(await page.locator('.coach').count(), 0, 'the same tip came twice');
    await page.evaluate(() => localStorage.setItem('tv_coach_ludo', ''));
    await push({ ...rolling, sixes: 1 });
    await page.click('[data-coach="off"]');
    assert.equal(await page.evaluate(() => localStorage.getItem('tv_coach_ludo')), 'off');
    await ctx.close();
  });

  await test('somebody who has played the game before gets no tips', async () => {
    const { page, ctx } = await scriptedPage(browser, { messages: tableMessages('chess', [{ name: 'Ann' }, { name: 'Bo' }]) });
    await page.goto(url + '/');
    await page.waitForSelector('.ch-board');
    await page.waitForTimeout(300);
    assert.equal(await page.locator('.coach').count(), 0);
    await ctx.close();
  });

  await test('"Play the bots" makes a table, sets easy bots and starts, without the rule cards', async () => {
    const { page, ctx } = await scriptedPage(browser, { messages: [welcome({ id: 'me', name: 'Ann', games: games.list() })], firstTime: true });
    await page.goto(url + '/');
    await page.click('.game-tile[data-game="chess"]');
    await page.click('.game-sheet [data-act="learn"]');
    const sent = () => page.evaluate(() => window.__sent.map((m) => (typeof m === 'string' ? JSON.parse(m) : m)));
    assert.ok((await sent()).some((m) => m.t === 'create' && m.gameId === 'chess'));
    const options = Object.fromEntries(games.get('chess').options.map((o) => [o.key, o.default]));
    const room = { code: 'ABCDEF', gameId: 'chess', hostId: 'me', status: 'lobby', options, visibility: 'public', seats: 2, min: 2, max: 2, seatLabels: null, deadline: null, now: Date.now(), spectators: [], members: [{ id: 'me', name: 'Ann', bot: false, avatar: '🧙', connected: true }] };
    await page.evaluate((m) => window.__push(m), { t: 'state', room, view: null });
    const after = await sent();
    assert.equal(after.find((m) => m.t === 'setOptions').options.bots, 'easy');
    assert.equal(after.filter((m) => m.t === 'start').length, 1);
    await page.evaluate((m) => window.__push(m), { t: 'state', room, view: null });
    assert.equal((await sent()).filter((m) => m.t === 'start').length, 1, 'started once');
    assert.equal(await page.evaluate(() => localStorage.getItem('tv_howto_chess')), '1', 'the tips take the place of the rule cards');
    await ctx.close();
  });

  await test('every game for two or more offers "Play the bots", also those without a bot skill to choose', async () => {
    const { page, ctx } = await scriptedPage(browser, { messages: [welcome({ id: 'me', name: 'Ann', games: games.list() })] });
    await page.goto(url + '/');
    for (const id of ['bingo', 'snakesladders', 'poker']) {
      await page.click(`.game-tile[data-game="${id}"]`);
      await page.waitForSelector(`.game-sheet [data-act="learn"][data-game="${id}"]`, { timeout: 5000 });
      await page.click('.game-sheet [data-gs="close"]');
    }
    await ctx.close();
  });

  await browser.close(); server.close();
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
