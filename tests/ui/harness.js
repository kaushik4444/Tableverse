'use strict';
/**
 * Shared helpers for the browser UI tests (Playwright/Chromium, no server, no database): serves public/, answers /api/ from a
 * table of mock responses, and replaces the WebSocket with a scripted one so the real client code runs against messages we
 * choose (including real engine views). Tests skip, exit 0, when Playwright is not installed.
 */
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const PUBLIC = path.join(__dirname, '..', '..', 'public');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json', '.webmanifest': 'application/json', '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg' };

// TV_BROWSER picks the engine the UI checks run in: chromium (default), firefox or webkit (Safari's engine).
// The returned object keeps the name `chromium` so the test files do not change; it is the selected engine.
function loadPlaywright() {
  let pw;
  try { pw = require('playwright'); } catch { console.log('SKIPPED: playwright is not installed'); process.exit(0); }
  const name = process.env.TV_BROWSER || 'chromium';
  if (!['chromium', 'firefox', 'webkit'].includes(name)) throw new Error(`TV_BROWSER must be chromium, firefox or webkit, not ${name}`);
  return { ...pw, chromium: pw[name] };
}

/** api: { 'GET /api/me/profile': (req) => json | { status, body }, ... }. Unknown /api/ calls get {ok:true}. */
function serve(api = {}) {
  const calls = [];
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    const rel = decodeURIComponent(u.pathname);
    if (rel.startsWith('/api/')) {
      const handler = api[`${req.method} ${rel}`] || api[`${req.method} ${rel}${u.search}`];
      let body = '';
      req.on('data', (d) => (body += d));
      req.on('end', async () => {
        calls.push({ method: req.method, path: rel + u.search, body });
        let out = handler ? await handler({ url: u, body }) : { ok: true }; // handlers may be async (a test can hold a response)
        let status = 200;
        if (out && out.__status) { status = out.__status; out = out.body; }
        res.writeHead(status, { 'content-type': 'application/json' });
        res.end(JSON.stringify(out));
      });
      return;
    }
    const file = path.normalize(path.join(PUBLIC, rel.endsWith('/') ? rel + 'index.html' : rel));
    if (!file.startsWith(PUBLIC)) { res.writeHead(403); return res.end(); }
    fs.readFile(file, (e, d) => { if (e) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream' }); res.end(d); });
  });
  return new Promise((r) => server.listen(0, '127.0.0.1', () => r({ server, calls, url: `http://127.0.0.1:${server.address().port}` })));
}

/**
 * A page whose WebSocket is scripted. messages: sent after the client's `hello` (10 ms apart). Returns the page; the
 * client's own outgoing messages are collected in page.__sent via window.__sent. Use page.evaluate to push more messages
 * later: window.__push({ t: 'latency', ms: 42 }).
 */
const openContexts = new Set();
async function scriptedPage(browser, { viewport = { width: 390, height: 844 }, messages = [], hasTouch = viewport.width < 800, firstTime = false, scale = 2 } = {}) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: scale, hasTouch });
  // the how-to-play cards open by themselves the first time a game is played; tests switch that off unless they are about it
  if (!firstTime) await ctx.addInitScript(() => { try { localStorage.setItem('tv_howto_all', '1'); } catch (e) { /* ignore */ } });
  openContexts.add(ctx);
  ctx.on('close', () => openContexts.delete(ctx));
  const page = await ctx.newPage();
  // a page that crashes or closes unexpectedly is logged with its engine, so a browser-only failure shows its cause in CI
  page.on('crash', () => console.error(`PAGE CRASH (${browser.browserType().name()}) ${new Date().toISOString()}`));
  await page.addInitScript((msgs) => {
    window.__sent = [];
    let sock = null;
    window.__push = (m) => sock && sock.onmessage && sock.onmessage({ data: JSON.stringify(m) });
    // Simulates the connection dropping (as a network loss would): the client sees a closed socket.
    window.__sock = () => sock; // tests may mark the socket closed without its close event (see stuck-ui.js)
    window.__drop = () => { if (sock) { sock.readyState = 3; sock.onclose && sock.onclose({ code: 1006 }); } };
    window.WebSocket = class {
      constructor() { sock = this; this.readyState = 0; setTimeout(() => { this.readyState = 1; this.onopen && this.onopen({}); }, 0); }
      send(raw) { try { window.__sent.push(JSON.parse(raw)); } catch { /* ignore */ } if (JSON.parse(raw).t === 'hello') msgs.forEach((x, i) => setTimeout(() => window.__push(x), 10 * (i + 1))); }
      close() { this.readyState = 3; }
    };
  }, messages);
  return { page, ctx };
}

const welcome = (extra = {}) => ({ t: 'welcome', id: 'me', name: 'Aarav', avatar: '🧙', avatars: ['🧙', '🦊', '🐉'], emotes: ['👍'], games: [], tables: [], rejoin: [], ...extra });
const sessionOk = (extra = {}) => ({ ok: true, authenticated: true, player: { id: 'me', display_name: 'Aarav', username: 'aarav', avatar: '🧙', email: 'a@b.c' }, emailVerified: true, csrfToken: 'x', ...extra });

/** welcome + a running table of `gameId` built by the real engine. extras: per-seat room info (username, ping, bot, ...). */
function tableMessages(gameId, extras = [], { games = require('../../games'), seed = 1, roomExtra = {} } = {}) {
  const def = games.get(gameId);
  const players = extras.map((x, i) => ({ id: x.id || (i === 0 ? 'me' : 'p' + i), name: x.name, avatar: x.avatar || '🧙' }));
  let a = seed; const rng = () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const g = def.create(players, Object.fromEntries((def.options || []).filter((o) => o.default !== undefined).map((o) => [o.key, o.default])), rng);
  const room = { code: 'ABCDEF', gameId, hostId: 'me', status: 'playing', options: {}, visibility: 'public', seats: players.length, min: def.seats.min, max: def.seats.max, seatLabels: null, deadline: null, now: Date.now(), spectators: [],
    members: players.map((p, i) => ({ id: p.id, name: p.name, bot: false, avatar: p.avatar, connected: true, ping: null, username: null, ...extras[i] })), ...roomExtra };
  return [welcome({ id: 'me', name: players[0].name, games: games.list() }), { t: 'state', room, view: g.view('me') }];
}

/** Closes every context scriptedPage opened and has not closed yet (a failed test may have left some open). */
async function closeOpenContexts() {
  for (const c of [...openContexts]) { openContexts.delete(c); await c.close().catch(() => {}); }
}

/** One finger on the glass: finger('touchStart' | 'touchMove' | 'touchEnd', { x, y }). Chromium gets real touch input. The other engines
 *  have no such input in Playwright, so the page gets the pointer events that a finger makes there. */
async function finger(ctx, page) {
  if ((process.env.TV_BROWSER || 'chromium') === 'chromium') {
    const cdp = await ctx.newCDPSession(page);
    return (type, p) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: p ? [p] : [] });
  }
  let last = null, down = null;
  return async (type, p) => {
    last = p || last;
    if (type === 'touchStart') down = last;
    await page.evaluate(({ name, at, from }) => {
      // like a real finger, a touch keeps sending to the element it started on
      const el = document.elementFromPoint(from.x, from.y) || document.body;
      el.dispatchEvent(new PointerEvent(name, { bubbles: true, cancelable: true, pointerId: 7, pointerType: 'touch', isPrimary: true, clientX: at.x, clientY: at.y, buttons: name === 'pointerup' ? 0 : 1 }));
    }, { name: { touchStart: 'pointerdown', touchMove: 'pointermove', touchEnd: 'pointerup' }[type], at: last, from: down });
  };
}

module.exports = { finger, tableMessages, serve, scriptedPage, loadPlaywright, welcome, sessionOk, PUBLIC, closeOpenContexts };
