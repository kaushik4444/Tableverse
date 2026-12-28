'use strict';
/** A page at a table whose moves go to the real engine: what the page sends is applied for `me`, and every seat's move comes back as a new state. */
const { scriptedPage, welcome } = require('./harness');
const games = require('../../games');

const NAMES = ['Maximiliana', 'Christopher W', 'Annabel-Rose', 'Bartholomew', 'Wilhelmina G', 'Montgomery', 'Guinevere MW', 'Alexandrina'];
const SIZES = [[393, 659], [320, 568], [844, 390], [1280, 720]];
const random = (a) => () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

async function table(browser, url, gameId, n, { size = [393, 659], seed = 1, options = {}, until = () => true, viewer = 'me' } = {}) {
  const def = games.get(gameId);
  const players = NAMES.slice(0, n).map((name, i) => ({ id: i ? 'p' + i : 'me', name, bot: i > 0 }));
  const g = def.create(players, { ...Object.fromEntries(def.options.filter((o) => o.default !== undefined).map((o) => [o.key, o.default])), timeLimit: 'off', ...options }, random(seed));
  const step = (who) => (who ? g.act(who, g.botAction(who)) : g.act(null, g.autoAction()));
  for (let k = 0; k < 3000 && !until(g.view(viewer)); k++) { if (g.isOver()) throw new Error('the moment never came'); step(g.awaiting()[k % Math.max(1, g.awaiting().length)]); }
  const state = (extra = {}) => ({ t: 'state', room: { code: 'ABCDEF', gameId, hostId: 'me', status: g.isOver() ? 'finished' : 'playing', options: {}, visibility: 'public', seats: n, min: def.seats.min, max: def.seats.max, seatLabels: null, deadline: null, now: Date.now(), spectators: viewer === 'me' ? [] : [{ id: 'me', name: 'Watcher' }],
    members: players.map((p) => ({ id: viewer === 'me' ? p.id : p.id === 'me' ? 'p0' : p.id, name: p.name, bot: false, avatar: '🧙', connected: true, ping: null, username: null })), ...(g.isOver() ? { outcome: { winners: [], sinceMs: 9000 } } : {}), ...extra }, view: JSON.parse(JSON.stringify(g.view(viewer))) });
  const { page, ctx } = await scriptedPage(browser, { viewport: { width: size[0], height: size[1] }, messages: [welcome({ id: 'me', name: NAMES[0], games: games.list() }), state()] });
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(() => { try { localStorage.setItem('tv_coach', 'off'); } catch { /* no storage */ } });
  await page.goto(url + '/'); await page.waitForSelector('.wz[data-game]', { timeout: 12000 });
  let read = 0; const refused = [];
  const push = async (extra) => { await page.evaluate((m) => window.__push(m), state(extra)); await page.waitForTimeout(60); };
  /** Hands what the page has sent since the last call to the engine; returns those moves. */
  const sync = async () => {
    const sent = (await page.evaluate(() => window.__sent)).filter((m) => m.t === 'act').slice(read); read += sent.length;
    for (const m of sent) { const r = g.act('me', m.action); if (!r.ok) refused.push(r.error); }
    await push(); return sent.map((m) => m.action);
  };
  /** The same seat opened on another device, which gets the table as it is now. */
  const elsewhere = async () => { const d = await scriptedPage(browser, { messages: [welcome({ id: 'me', name: NAMES[0], games: games.list() }), state()] }); await d.page.goto(url + '/'); await d.page.waitForSelector('.wz[data-game]'); return d; };
  return { elsewhere, page, ctx, g, step, push, sync, state, errors, refused };
}

/** Nothing wider than the screen, and every control big enough for a finger (words of the board may be lower than 44 on the smallest phone). */
const fits = (page, sel, min = 40) => page.evaluate(([s, m]) => ({ wide: document.documentElement.scrollWidth > innerWidth, small: [...document.querySelectorAll(s)].filter((b) => b.getClientRects().length).map((b) => b.getBoundingClientRect()).filter((r) => r.width < m || r.height < m || r.left < -1 || r.right > innerWidth + 1).length }), [sel, min]);

module.exports = { table, fits, SIZES, NAMES };
