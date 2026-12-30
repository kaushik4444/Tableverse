'use strict';
/**
 * Every game at its extremes: the most players, long names, the biggest hand and the fullest table that real play reaches. On phones, on
 * their side and on a laptop, no word, number or card may be covered, cut off or outside the screen.
 *   UI_GAME=wizard node tests/ui/extremes-ui.js     one game        UI_SHOTS=/dir   also saves pictures
 *   UI_SIZES=768x1024,1024x768                      other screens   TV_BROWSER=webkit  Safari's engine
 */
const assert = require('node:assert/strict');
const { serve, scriptedPage, loadPlaywright, sessionOk, welcome } = require('./harness');
const games = require('../../games');
const { chromium } = loadPlaywright();

const NAMES = ['Maximiliana', 'Christopher W', 'Annabel-Rose', 'Bartholomew', 'Wilhelmina G', 'Montgomery', 'Guinevere MW', 'Alexandrina'];
const SIZES = process.env.UI_SIZES ? process.env.UI_SIZES.split(',').map((x) => x.split('x').map(Number)) : [[393, 659], [360, 640], [320, 568], [844, 390], [1280, 720]];
const SEEDS = { hiddenminers: 2, resourceisles: 2, propertyrivals: 2, carrom: 1, pool: 1, cuppong: 2, bowling: 1, chess: 1, sudoku: 1, fallingblocks: 1, darts: 1, archery: 1, smashbricks: 1 };
// hands that grow past what bots let happen: a person who keeps drawing can hold this many
const GROW = { colorclash: 24, gofish: 18, wildweather: 26 };
const random = (a) => () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

/** Bots play whole games; the moment with the longest hand and the one with the most on the table are kept. */
function extremes(id, n) {
  const def = games.get(id), best = {};
  for (let seed = 1; seed <= (SEEDS[id] || 4); seed++) {
    const players = NAMES.slice(0, n).map((name, i) => ({ id: i ? 'p' + i : 'me', name, avatar: '🧙' })), rng = random(seed * 77);
    const g = def.create(players, { ...Object.fromEntries((def.options || []).filter((o) => o.default !== undefined).map((o) => [o.key, o.default])), timeLimit: 'off' }, rng);
    const until = Date.now() + 1500;
    for (let k = 0; k < 2500 && Date.now() < until; k++) {
      const v = g.view('me'), over = g.isOver();
      const hand = Array.isArray(v.hand) ? v.hand.length : 0, full = JSON.stringify({ ...v, log: 0, hand: 0, history: 0, options: 0, feed: 0 }).length;
      const mine = [].concat(g.awaiting() || []).includes('me') ? 0.5 : 0;
      if (!over && v.phase !== 'gameOver') {
        if (hand && (!best.hand || hand + mine > best.hand.score)) best.hand = { score: hand + mine, view: JSON.parse(JSON.stringify(v)) };
        if (!best.full || full + mine > best.full.score) best.full = { score: full + mine, view: JSON.parse(JSON.stringify(v)) };
      }
      if (over) break;
      const ids = [].concat(g.awaiting() || []);
      let r;
      if (ids.length) { const a = g.botAction(ids[0]); r = a ? g.act(ids[0], a) : null; if (!r || r.ok === false) { const b = g.autoAction && g.autoAction(); r = b ? g.act(b.by === undefined ? null : b.by, b) : null; } }
      else { const a = g.autoAction && g.autoAction(); r = a ? g.act(null, a) : null; }
      if (!r || r.ok === false) break;
    }
  }
  if (GROW[id] && best.hand) { const v = best.hand.view; for (let i = 0; v.hand.length < GROW[id]; i++) v.hand.push({ ...v.hand[i], id: `${v.hand[i].id}~${i}` }); }
  return Object.entries(best).map(([label, b]) => ({ label, view: b.view }));
}

/** Runs in the page: what is covered, cut or outside. Pointer events are switched on everywhere, so the topmost thing is the painted one. */
function look() {
  const css = document.createElement('style'); css.textContent = '*{pointer-events:auto !important;animation:none !important;transition:none !important}'; document.head.appendChild(css);
  const root = document.querySelector('.wz') || document.getElementById('app'), out = [], W = innerWidth;
  const name = (e) => `${e.tagName.toLowerCase()}.${[...e.classList].slice(0, 3).join('.')} "${e.textContent.trim().replace(/\s+/g, ' ').slice(0, 22)}"`;
  const hiddenBy = (e) => { for (let x = e; x && x !== document.body; x = x.parentElement) { const c = getComputedStyle(x); if (c.visibility === 'hidden' || c.display === 'none' || Number(c.opacity) < 0.05 || (c.clipPath !== 'none' && x.getBoundingClientRect().width < 3) || c.clipPath === 'inset(50%)') return true; } return false; };
  const scrolls = (e) => { for (let x = e.parentElement; x && x !== root; x = x.parentElement) { const c = getComputedStyle(x); if (/auto|scroll/.test(c.overflowX + c.overflowY) && (x.scrollWidth > x.clientWidth + 1 || x.scrollHeight > x.clientHeight + 1)) return true; } return false; };
  const card = (x) => x.closest('.card, .pkc, .ri-hex-hit'); // a picture on the same card is part of the card
  // a clear box over the words hides nothing: something must be painted between the thing on top and what both stand in
  const paints = (o, e, [x, y]) => {
    if (card(o) && card(o) === card(e)) return false;
    if (/^(img|canvas|image)$/i.test(o.tagName)) { // a figure is cut out: the edges of its picture are clear
      const b = o.getBoundingClientRect(); return x > b.left + b.width * 0.22 && x < b.right - b.width * 0.22 && y > b.top + b.height * 0.14;
    }
    if (o instanceof SVGElement && e instanceof SVGElement && o.ownerSVGElement === e.ownerSVGElement && o.compareDocumentPosition(e) & Node.DOCUMENT_POSITION_FOLLOWING) return false; // drawn before the words, so under them (Safari's engine finds it between the letters)
    if (o instanceof SVGElement) { const c = getComputedStyle(o); return c.fill !== 'none' && !/, 0\)$|transparent/.test(c.fill) && Number(c.fillOpacity) > 0.1 && Number(c.opacity) > 0.1; }
    for (let x = o; x && !x.contains(e); x = x.parentElement) { const c = getComputedStyle(x); if (c.backgroundImage !== 'none' || !/, 0\)$|transparent/.test(c.backgroundColor)) return true; }
    return false;
  };
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT), done = new Set();
  for (let t = walker.nextNode(); t; t = walker.nextNode()) {
    const e = t.parentElement, text = t.textContent.trim();
    if (!e || !text || !/[\p{L}\p{N}♠♣♥♦]/u.test(text) || done.has(e) || e.closest('script, style, .overlay, .sr-only')) continue;
    done.add(e);
    const range = document.createRange(); range.selectNodeContents(t);
    const seen = () => { // the part of the words that is not clipped by a box around them
      const b = range.getBoundingClientRect(), k = { left: b.left, right: b.right, top: b.top, bottom: b.bottom };
      for (let x = e; x && x !== root; x = x.parentElement) if (/hidden|clip|auto|scroll/.test(getComputedStyle(x).overflowX)) { const o = x.getBoundingClientRect(); k.left = Math.max(k.left, o.left); k.right = Math.min(k.right, o.right); k.top = Math.max(k.top, o.top); k.bottom = Math.min(k.bottom, o.bottom); }
      return { ...k, width: k.right - k.left, height: k.bottom - k.top };
    };
    const r = seen();
    if (r.width < 2 || r.height < 2 || hiddenBy(e)) continue;
    if ((r.left < -2 || r.right > W + 2) && !scrolls(e)) { out.push(`outside: ${name(e)} ${Math.round(r.left)}..${Math.round(r.right)}`); continue; }
    if (scrolls(e)) continue;
    const c = getComputedStyle(e);
    if (/hidden|clip/.test(c.overflowX) && c.textOverflow !== 'ellipsis' && range.getBoundingClientRect().width > e.getBoundingClientRect().width + 2) out.push(`cut: ${name(e)}`);
    window.scrollTo(0, Math.max(0, r.top + scrollY - innerHeight / 2)); // instant; the point has to be on the screen to be asked about
    const q = seen(), points = [0.2, 0.5, 0.8].map((k) => [q.left + q.width * k, q.top + q.height / 2]);
    const over = points.map(([x, y]) => document.elementFromPoint(x, y)).map((o, i) => [o, points[i]]).filter(([o, at]) => o && !(o === e || o.contains(e) || e.contains(o)) && root.contains(o) && paints(o, e, at)).map(([o]) => o);
    if (over.length >= 2) out.push(`covered: ${name(e)} by ${name(over[0])}`);
  }
  window.scrollTo(0, 0);
  return [...new Set(out)];
}
// Seen, and fine as they are: [game, what]
const FINE = [
  [/./, /^covered: span\.rk\.br/], // the second, upside-down number of a card in a fan; the first one is what must show
  [/./, /^covered: i\. .* by button\.card/], // the suit under that second number
  [/^mindicoat$/, /^covered: i\. .* by (span\.pip|div\.card|img\.court)/], // the suit under that second number, in the hand and in a trick on the smallest phones
  [/^gofish$/, /^covered: span\. "\w+" by image/], // the clear top of the next doll's picture
  [/^resourceisles$/, /^covered: text\.ri-num/], // the clear shape that takes the tap, and the robber on his land
  [/^(propertyrivals|snakesladders)$/, /by span\.(pr-tok|sl-token|pr-owner)/], // a piece stands on its square
];

(async () => {
  const srv = await serve({ 'GET /api/auth/session': () => sessionOk() });
  const browser = await chromium.launch();
  const jobs = [];
  for (const def of games.list()) {
    if (process.env.UI_GAME && !process.env.UI_GAME.split(',').includes(def.id)) continue;
    const seats = [def.seats.max, ...({ wizard: [3], mindicoat: [4, 6], themind: [2], stagerummy: [2], colorclash: [2], wildweather: [2], gofish: [2] }[def.id] || [])];
    for (const n of seats) for (const [w, h] of SIZES) jobs.push({ id: def.id, n, w, h });
  }
  const kept = new Map(); let failed = 0, checked = 0;
  await Promise.all(Array.from({ length: Number(process.env.UI_JOBS || 6) }, async () => {
    for (let j = jobs.shift(); j; j = jobs.shift()) {
      const key = `${j.id}/${j.n}`;
      if (!kept.has(key)) kept.set(key, extremes(j.id, j.n));
      for (const s of kept.get(key)) {
        const room = { code: 'ABCDEF', gameId: j.id, hostId: 'me', status: 'playing', options: {}, visibility: 'public', seats: j.n, min: 1, max: 8, seatLabels: null, deadline: null, now: Date.now(), spectators: [],
          members: NAMES.slice(0, j.n).map((name, i) => ({ id: i ? 'p' + i : 'me', name, bot: false, avatar: ['🧙', '🦊', '🐼', '🐸', '🦉', '🐙', '🦄', '🐯'][i], connected: true, ping: null, username: null })) };
        const { page, ctx } = await scriptedPage(browser, { viewport: { width: j.w, height: j.h }, messages: [welcome({ id: 'me', name: NAMES[0], games: games.list() }), { t: 'state', room, view: s.view }] });
        const label = `${j.id}, ${j.n} players, ${s.label === 'hand' ? `${s.view.hand.length} cards in hand` : 'fullest table'}, ${j.w}x${j.h}`;
        try {
          await page.goto(srv.url + '/'); await page.waitForSelector('[data-table-tools]', { timeout: 12000 }); await page.waitForTimeout(500);
          if (process.env.UI_SHOTS) await page.screenshot({ path: `${process.env.UI_SHOTS}/${j.id}-${j.n}-${s.label}-${j.w}x${j.h}.png` });
          const found = (await page.evaluate(look)).filter((x) => !FINE.some(([g, re]) => g.test(j.id) && re.test(x)));
          checked++;
          assert.deepEqual(found, [], label);
        } catch (e) { failed++; console.error(`FAIL  ${label}\n${e.code === 'ERR_ASSERTION' && Array.isArray(e.actual) ? e.actual.map((x) => '      ' + x).slice(0, 14).join('\n') : e.stack}`); }
        await ctx.close();
      }
    }
  }));
  await browser.close(); srv.server.close();
  console.log(`\n${checked} screens at the extremes, ${failed} with something covered, cut or outside`);
  process.exit(failed ? 1 : 0);
})();
