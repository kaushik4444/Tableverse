'use strict';
// Admin console and banners in a real browser (Chromium) against a mocked API: tabs, owner-only controls, escaping of stored
// text, CSRF header on every POST, phone layout (no sideways scroll), and the home banners (dismissal, feedback form).
// The server-side rules are tested in tests/admin.test.js; this checks what the page shows and sends.
const assert = require('node:assert/strict');
const { serve, scriptedPage, loadPlaywright, sessionOk, welcome } = require('./harness');
const { chromium } = loadPlaywright();

let passed = 0; let failed = 0;
async function test(name, fn) { try { await fn(); passed++; console.log('  ok  ' + name); } catch (e) { failed++; console.error('FAIL  ' + name + '\n' + e.stack); } }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, label, ms = 8000) { const t0 = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t0 > ms) throw new Error('timeout waiting for ' + label); await sleep(50); } }

const EVIL = '<img src=x onerror="window.__xss=1"> <b>bold</b>';
const U = (o) => ({ id: 'u1', username: 'ann', display_name: 'Ann', role: 'user', is_anonymous: false, verified: true, created_at: '2026-11-01T10:00:00Z', last_seen_at: '2026-11-08T09:00:00Z', ...o });
const insightsFixture = (days, zone) => ({ ok: true, days, zone, labels: ['2026-11-08', '2026-11-09', '2026-11-10'],
  games: [{ gameId: 'ludo', matches: 12, avgMinutes: 21.4, avgSeats: 3.2, withLeaver: 3, draws: 0, humans: 30, leftEarly: 4, started: 16, finished: 12 }, { gameId: 'tictactoe', matches: 5, avgMinutes: 2.1, avgSeats: 2, withLeaver: 0, draws: 2, humans: 10, leftEarly: 0, started: 5, finished: 5 }],
  heat: [{ dow: 5, hour: 20, matches: 4, playerGames: 11 }, { dow: 6, hour: 21, matches: 3, playerGames: 7 }],
  playtime: { players: 9, totalMinutes: 310, avgMinutes: 34.4, medianMinutes: 22, buckets: [2, 3, 2, 1, 1] },
  returning: { activePlayers: 9, newPlayers: 5, returningPlayers: 4, newPerDay: [2, 3, 0], returningPerDay: [0, 1, 3], cohort: { size: 4, d1: 2, d7: 3 } },
  visits: { zone, byHour: Array.from({ length: 24 }, (_, h) => (h === 19 ? 30 : 1)), length: [{ name: 'under 1 min', total: 5 }, { name: '1–5 min', total: 9 }, { name: '5–15 min', total: 7 }, { name: '15–60 min', total: 4 }, { name: 'over 1 h', total: 1 }] },
  countryEngagement: { minPlayers: 10, rows: [{ country: 'DE', players: 12, gamesPerPlayer: 4.5, minutesPerPlayer: 38.2, leftEarlyPct: 8, daysPerPlayer: 2.1 }] },
  countries: [{ country: 'DE', players: 5 }, { country: 'IN', players: 3 }, { country: null, players: 1 }],
  top: [{ username: 'ann', displayName: 'Ann', games: 14, wins: 6, minutes: 130, peakHour: 20 }] });
const playersFixture = (sort, total = 1) => ({ ok: true, total, pageSize: 25, sort, players: [{ username: 'ann', displayName: 'Ann', country: 'DE', role: 'user', joinedAt: '2026-11-01T10:00:00Z', lastSeenAt: '2026-11-08T09:00:00Z', suspended: false, games: 14, rated: 11, wins: 6, draws: 1, leftEarly: 2, minutes: 130, lastGameAt: '2026-11-08T08:00:00Z' }] });
// the Right now figures: a test changes these between refreshes; `fail` makes the next answer an error
const live = { players: 3, tables: 1, sockets: 4, fail: false };
const liveFixture = () => (live.fail ? { __status: 500, body: { ok: false } } : { ok: true, at: new Date().toISOString(), players: live.players, tables: live.tables, sockets: live.sockets });
const funnelFixture = (days) => ({ ok: true, days, totals: { signups: 6, played: 5, returned: 1 }, daily: [{ day: '2026-11-07', signups: 4, played: 3, returned: 1 }] });
const gamesFixture = (days) => ({ ok: true, days, games: [
  { gameId: 'ludo', finished: 12, finished7d: 5, signedInPlayers: 9, playerGames: 40, avgMinutes: 21.4, penalisedLeaves: 2, leftWithoutPenalty: 1, leftEarly: 3 },
  { gameId: 'tictactoe', finished: 5, finished7d: 0, signedInPlayers: 4, playerGames: 10, avgMinutes: 2.1, penalisedLeaves: 0, leftWithoutPenalty: 0, leftEarly: 0 }] });
// tables hosted: the first page, then the older one the cursor points to
const tablesFixture = (before) => (before
  ? { ok: true, tables: [{ id: '22222222-2222-4222-8222-222222222222', roomCode: 'XYZ789', gameId: 'poker', seats: 2, humans: 2, bots: 0, startedAt: '2026-11-16T10:00:00.000Z', finishedAt: '2026-11-16T11:00:00.000Z', completed: false }], nextCursor: null }
  : { ok: true, tables: [{ id: '11111111-1111-4111-8111-111111111111', roomCode: 'ABC123', gameId: 'wizard', seats: 4, humans: 3, bots: 1, startedAt: '2026-11-17T10:00:00.000Z', finishedAt: '2026-11-17T10:30:00.000Z', completed: true }], nextCursor: '2026-11-17T10:30:00.000Z|11111111-1111-4111-8111-111111111111' });
const economyFixture = (days) => ({ ok: true, days, auto: require('../../lib/adminRoutes').runsItself(Date.UTC(2026, 11, 29)), earned: { games: 1200, firstWin: 90, badges: 150 }, spent: 480, buyers: 4, held: { coins: 960, players: 7 },
  items: [{ id: 'chef', name: 'Chef hat', kind: 'hat', price: 120, sold: 3, coins: 360, total: 5, worn: 2 }, { id: 'top-marble', name: EVIL, kind: 'top', price: 260, sold: 0, coins: 0, total: 1, worn: 1 }, { id: 'viking', name: 'Viking helmet', kind: 'hat', price: 200, sold: 0, coins: 0, total: 0, worn: 0 }],
  badges: [{ id: 'first-game', name: 'Pull up a chair', text: 'Finish your first game', players: 6 }, { id: 'games-500', name: 'Pillar of the table', text: 'Finish 500 games', players: 0 }] });
const api = (role) => ({
  'GET /api/admin/economy?days=30': () => economyFixture(30),
  'GET /api/admin/economy?days=7': () => economyFixture(7),
  'GET /api/admin/matches': ({ url }) => tablesFixture(url.searchParams.get('before')),
  'GET /api/admin/games?days=30': () => gamesFixture(30),
  'GET /api/admin/games?days=7': () => gamesFixture(7),
  'GET /api/admin/live': () => liveFixture(),
  'GET /api/admin/funnel?days=30': () => funnelFixture(30),
  'GET /api/admin/funnel?days=7': () => funnelFixture(7),
  'GET /api/admin/seat-balance?days=7': () => ({ ok: true, days: 7, minGames: 30, rows: [] }),
  'GET /api/admin/seat-balance?days=30': () => ({ ok: true, days: 30, minGames: 30, rows: [{ gameId: 'ludo', seats: 2, seat: 0, games: 40, wins: 26, winRate: 65, expectedRate: 50, z: 2.53, enoughGames: true, flagged: false }, { gameId: 'snakesladders', seats: 4, seat: 1, games: 45, wins: 27, winRate: 60, expectedRate: 25, z: 4.2, enoughGames: true, flagged: true }] }),
  'GET /api/auth/csrf': () => ({ ok: true, csrfToken: 'tok' }),
  'GET /api/admin/me': () => ({ ok: true, role, isAdmin: role !== 'user', isOwner: role === 'owner' }),
  'GET /api/admin/insights?days=7&tz=UTC': () => insightsFixture(7, 'UTC'),
  'GET /api/admin/insights?days=30&tz=UTC': () => insightsFixture(30, 'UTC'),
  'GET /api/admin/insights?days=7&tz=Asia%2FKolkata': () => insightsFixture(7, 'Asia/Kolkata'),
  'GET /api/admin/players?q=&sort=seen&page=1': () => playersFixture('seen'),
  'GET /api/admin/players?q=&sort=games&page=1': () => playersFixture('games'),
  'GET /api/admin/players?q=&sort=wins&page=1': () => playersFixture('wins', 40),
  'GET /api/admin/players?q=&sort=wins&page=2': () => playersFixture('wins', 40),
  'GET /api/admin/players/profile?username=ann': () => ({ ok: true, player: { username: 'ann', displayName: 'Ann', country: 'DE', role: 'user', verified: true, joinedAt: '2026-11-01T10:00:00Z', lastSeenAt: '2026-11-08T09:00:00Z', suspended: false },
    totals: { games: 14, rated: 11, wins: 6, draws: 1, losses: 4, leftEarly: 2, minutes: 130, activeDays: 5, firstGameAt: '2026-11-02T10:00:00Z', lastGameAt: '2026-11-08T08:00:00Z' },
    perGame: [{ gameId: 'ludo', games: 10, rated: 7, wins: 4, draws: 0, leftEarly: 2, minutes: 120 }],
    progress: { level: 3, xp: 180, into: 30, need: 150, minutes: 180, penalisedLeaves: 1, games: [{ gameId: 'ludo', points: 15, played: 7, rule: 'placing' }, { gameId: 'tictactoe', points: -10, played: 1, rule: 'win-lose' }] },
    hourly: { UTC: Array.from({ length: 24 }, (_, h) => (h === 19 ? 9 : 0)), 'Europe/Berlin': Array.from({ length: 24 }, (_, h) => (h === 20 ? 9 : 0)), 'Asia/Kolkata': Array.from({ length: 24 }, (_, h) => (h === 0 ? 9 : 0)) },
    recent: [{ gameId: 'ludo', at: '2026-11-08T08:00:00Z', seats: 4, won: true, draw: false, leftEarly: false, unknown: false, minutes: 22 },
      { gameId: 'ludo', at: '2026-11-07T08:00:00Z', seats: 4, won: false, draw: false, leftEarly: false, unknown: true, minutes: 18 }] }),
  'GET /api/admin/overview?days=30': () => ({ ok: true, days: 30, labels: ['2026-11-08', '2026-11-09', '2026-11-10'], activeDaily: [3, 7, 5], series: { error: [0, 2, 1], session: [1, 5, 2], game_finished: [0, 2, 1], registration: [0, 1, 0] }, totals: { registration: 4, session: 8, game_finished: 3, error: 1, invite_created: 6, invite_joined: 4, share_clicked: 9, guest_created: 20, guest_upgraded: 5 }, active: { dau: 2, wau: 5, mau: 9 }, accounts: { registered: 12, registered_24h: 1, staff: 2 }, popularGames: [{ name: 'wizard', total: 3 }], startedGames: [], errors: [{ name: 'ws_handler', total: 1 }], invitesJoinedBy: [{ name: 'link', total: 3 }, { name: 'friend', total: 1 }], sharedBy: [{ name: 'whatsapp', total: 7 }, { name: '<b>x</b>', total: 2 }], retention: { activeDays: 35, dailyDays: 400 } }),
  'GET /api/admin/overview?days=7': () => ({ ok: true, days: 7, labels: ['2026-11-08', '2026-11-09', '2026-11-10'], activeDaily: [3, 7, 5], series: { error: [0, 2, 1], session: [1, 5, 2], game_finished: [0, 2, 1], registration: [0, 1, 0] }, totals: { registration: 4, session: 8, game_finished: 3, error: 1 }, active: { dau: 2, wau: 5, mau: 9 }, accounts: { registered: 12, registered_24h: 1, staff: 2 }, popularGames: [{ name: 'wizard', total: 3 }], startedGames: [], errors: [{ name: 'ws_handler', total: 1 }], retention: { activeDays: 35, dailyDays: 400 } }),
  'GET /api/admin/users?q=&page=1': () => ({ ok: true, total: 3, pageSize: 25, users: [U({ id: 'u1', display_name: EVIL }), U({ id: 'u2', username: 'bob', display_name: 'Bob', role: 'admin' }), U({ id: 'u3', username: 'own', display_name: 'Owner', role: 'owner' })] }),
  'GET /api/admin/feedback?status=&page=1': () => ({ ok: true, total: 1, pageSize: 25, items: [{ id: 'f1', category: 'bug', status: 'new', message: EVIL, created_at: '2026-11-08T08:00:00Z', username: null }] }),
  'GET /api/admin/announcements': () => ({ ok: true, limits: { maxMessage: 200, maxDays: 90 }, items: [{ id: 'a1', message: EVIL, level: 'info', audience: 'all', status: 'live', starts_at: '2026-11-08T08:00:00Z', ends_at: '2026-11-09T08:00:00Z', ended_at: null }] }),
  'GET /api/admin/health': () => ({ ok: true, platform: { uptimeSec: 4000, sockets: 3, players: 2, rooms: 1, memoryMb: 90, mode: 'postgres', node: 'v22' }, db: { ok: true, dbMs: 4, migrations: 13, feedback_new: 1 }, analytics: { enabled: true, buffered: 2, failures: 0, dropped: 0 } }),
  'GET /api/admin/logs?level=&component=&event=&limit=100': () => ({ ok: true, held: 2, dropped: 0, capacity: 500, items: [{ time: '2026-11-08T08:00:00Z', level: 'error', component: 'db', event: 'db.pool_error', message: EVIL }, { time: '2026-11-08T07:00:00Z', level: 'info', component: 'app', event: 'server.started', port: 3000 }] }),
  'GET /api/admin/audit?page=1': () => ({ ok: true, total: 1, pageSize: 25, items: [{ id: 'x', at: '2026-11-08T08:00:00Z', actor: 'boss', action: 'role.grant_admin', target_type: 'player', target_id: 'abcdef1234', detail: { to: 'admin' } }] }),
  'POST /api/admin/announcements': () => ({ ok: true, announcement: { id: 'a2' } }),
  'POST /api/admin/announcements/update': () => ({ ok: true, announcement: { id: 'a1' } }),
  'GET /api/admin/broadcasts': () => ({ ok: true, total: 1, pageSize: 25, items: [{ id: 'b1', created_at: '2026-11-08T08:00:00Z', audience: 'all', category: 'promo', subject: `${EVIL}`, status: 'sent', recipient_count: 6, sent_count: 5, failed_count: 1, created_by: 'boss' }] }),
  'GET /api/admin/broadcasts/preview?audience=all&category=account': () => ({ ok: true, count: 6 }),
  'GET /api/admin/broadcasts/preview?audience=verified&category=account': () => ({ ok: true, count: 5 }),
  'POST /api/admin/broadcasts': () => ({ ok: true, id: 'b2', recipientCount: 6 }),
  'GET /api/admin/render-logs?text=&limit=100': () => ({ ok: true, configured: false, items: [] }),
  'GET /api/admin/guest-features': () => ({ ok: true, features: [
    { key: 'private_tables', label: 'Create private tables', hint: 'Guests can only open public tables while this is locked.', enabled: false, updatedAt: null },
    { key: 'rejoin', label: 'Rejoin a table they left', hint: 'A guest who leaves on purpose cannot get back in.', enabled: true, updatedAt: '2026-11-08T08:00:00Z' },
  ] }),
  'POST /api/admin/guest-features': () => ({ ok: true, feature: 'private_tables', enabled: true }),
  'GET /api/admin/users/lookup?username=ann': () => ({ ok: true, user: { id: 'u1', username: 'ann', display_name: 'Ann', role: 'user', verified: true, created_at: '2026-11-01T10:00:00Z', last_seen_at: '2026-11-08T09:00:00Z', suspended_at: '2026-11-09T09:00:00Z', suspended_reason: 'spam', active_sessions: 0 } }),
  'POST /api/admin/users/suspend': () => ({ ok: true, suspended: true, sessions: 1 }),
});

(async () => {
  const browser = await chromium.launch();
  const open = async (role, viewport = { width: 1100, height: 800 }, more = {}) => {
    const { server, url, calls } = await serve({ ...api(role), ...more });
    const ctx = await browser.newContext({ viewport, hasTouch: viewport.width < 800 });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('dialog', (d) => d.accept());
    await page.goto(url + '/admin.html');
    return { page, ctx, server, calls, errors, close: async () => { await ctx.close(); server.close(); } };
  };
  const tab = (p, name) => p.click(`[data-tab="${name}"]`);

  await test('Shop and badges: totals, what sells, a filter by kind, a range, escaped names, and no sideways scroll on a phone', async () => {
    const s = await open('admin', { width: 360, height: 740 }); await tab(s.page, 'shop'); await s.page.waitForSelector('#shopKind');
    const text = () => s.page.textContent('#adMain');
    assert.match(await text(), /1,440\s*coins earned/); assert.match(await text(), /Never bought \(1\):\s*Viking helmet/); assert.match(await text(), /Not reached yet:\s*Pillar of the table/);
    const sold = s.page.locator('#adMain .ad-t:has(td[data-l="Worn now"]) tbody tr');
    assert.equal(await sold.count(), 2, 'one row for each item that has sold');
    assert.equal(await s.page.evaluate(() => window.__xss), undefined, 'names are escaped');
    await s.page.selectOption('#shopKind', 'hat');
    assert.equal(await sold.count(), 1);
    await s.page.click('[data-sd="7"]'); await s.page.waitForSelector('[data-sd="7"][aria-pressed="true"]');
    assert.equal(await s.page.inputValue('#shopKind'), 'hat', 'the filter is kept when the range changes');
    assert.ok(await s.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scroll');
    await s.close();
  });
  await test('table pages retry the same cursor and preserve existing rows', async () => {
    const s = await open('admin');
    let attempts = 0; const cursors = [];
    await s.page.route('**/api/admin/matches*', async (route) => {
      const before = new URL(route.request().url()).searchParams.get('before');
      cursors.push(before); attempts++;
      if (attempts === 1 || attempts === 3) return route.fulfill({ status: 500, json: { ok: false } });
      return route.fulfill({ json: tablesFixture(before) });
    });
    await tab(s.page, 'games');
    await s.page.waitForSelector('#tablesMore:text("Retry loading tables")');
    await s.page.click('#tablesMore');
    await s.page.waitForSelector('#tablesList tbody tr');
    await s.page.click('#tablesMore');
    await s.page.waitForSelector('#tablesMore:text("Retry loading tables")');
    assert.equal(await s.page.locator('#tablesList tbody tr').count(), 1);
    await s.page.click('#tablesMore');
    await until(async () => await s.page.locator('#tablesList tbody tr').count() === 2, 'older rows');
    assert.deepEqual(cursors, [null, null, tablesFixture(null).nextCursor, tablesFixture(null).nextCursor]);
    assert.equal(await s.page.locator('#tablesList [role="alert"]').count(), 0);
    await s.close();
  });
  await test('owner game switches load while table history is still loading, and a late table answer is not drawn after leaving Games', async () => {
    const s = await open('owner');
    let release; const held = new Promise((r) => { release = r; }); let requested = false;
    await s.page.route('**/api/admin/matches*', async (route) => {
      requested = true; await held; await route.fulfill({ json: tablesFixture(null) });
    });
    await tab(s.page, 'games');
    await until(() => requested, 'held tables request');
    await tab(s.page, 'users');
    release();
    await sleep(150);
    assert.ok(s.calls.some((c) => c.path === '/api/admin/game-flags'), 'switches are not held back by the table history');
    assert.ok(!await s.page.locator('#tablesList').count(), 'the late table answer is not drawn on another tab');
    await s.close();
  });

  await test('a non-admin sees no console and no admin data is requested', async () => {
    const s = await open('user');
    await s.page.waitForSelector('.ad-msg.err');
    assert.match(await s.page.textContent('#adMain'), /administrators/);
    assert.equal(await s.page.isHidden('#adTabs'), true);
    assert.ok(!s.calls.some((c) => /overview|users|feedback/.test(c.path)));
    await s.close();
  });
  await test('an admin sees the overview and every tab renders', async () => {
    const s = await open('admin');
    await s.page.waitForSelector('.ad-grid');
    assert.match(await s.page.textContent('#adMain'), /active today/);
    for (const [name, text] of [['users', /Accounts/], ['feedback', /Feedback/], ['announcements', /Announcements/], ['health', /Platform health/], ['logs', /Logs/], ['audit', /role\.grant_admin/]]) {
      await tab(s.page, name);
      await until(async () => text.test(await s.page.textContent('#adMain')), name);
    }
    assert.deepEqual(s.errors, []);
    await s.close();
  });
  await test('what waits is said first and leads to its section; the address keeps the section over a reload; Shop says what comes by itself', async () => {
    const s = await open('admin', { width: 1280, height: 900 });
    await s.page.waitForSelector('.ad-wait');
    assert.match(await s.page.textContent('.ad-wait'), /1 error in this range/);
    await s.page.click('.ad-todo[data-goto="logs"]');
    await s.page.waitForSelector('[data-tab="logs"][aria-selected="true"]');
    assert.equal(await s.page.evaluate(() => location.hash), '#logs');
    await tab(s.page, 'shop');
    await until(async () => /Running by itself/.test(await s.page.textContent('#adMain')), 'shop');
    assert.match(await s.page.textContent('#adMain'), /game of the day[\s\S]*theme of the month[\s\S]*2027-02-01/);
    await s.page.reload();
    await s.page.waitForSelector('[data-tab="shop"][aria-selected="true"]');
    assert.deepEqual(s.errors, []);
    await s.close();
  });
  await test('the overview shows invites, sharing and guest conversion: counts, labelled dimensions, and stored text as text', async () => {
    const s = await open('admin');
    await s.page.waitForSelector('#growthTiles', { state: 'attached' }); // folded away under its heading
    const tiles = await s.page.textContent('#growthTiles');
    for (const [n, label] of [['6', 'invitations sent'], ['4', 'joined through'], ['9', 'share buttons'], ['20', 'guest sessions'], ['5', 'guests who made an account'], ['25%', 'share']]) assert.ok(new RegExp(n.replace('%', '%') + '[\\s\\S]*' + label).test(tiles), n + ' ' + label);
    const main = await s.page.textContent('#adMain');
    assert.match(main, /Table link/); assert.match(main, /Friend invitation/); assert.match(main, /WhatsApp/);
    assert.ok(main.includes('<b>x</b>'), 'an odd dimension is shown as text');
    assert.equal(await s.page.locator('#adMain b:text-is("x")').count(), 0, 'and does not become markup');
    assert.deepEqual(s.errors, []);
    await s.close();
  });
  await test('the overview draws three line charts with data tables, and the range buttons ask for that range', async () => {
    const s = await open('admin');
    await s.page.waitForSelector('.ad-grid');
    assert.equal(await s.page.locator('.ad-chart svg').count(), 3, 'active players, registrations and errors');
    assert.equal(await s.page.locator('.ad-chart table').count(), 3, 'each chart has its data table');
    assert.equal(await s.page.locator('[data-days="30"][aria-pressed="true"]').count(), 1, '30 days is the default');
    assert.equal(await s.page.textContent('[data-days="1"]'), 'Today (UTC)');
    await s.page.click('[data-days="7"]');
    await until(() => s.calls.some((c) => /overview\?days=7/.test(c.path)), 'the 7-day range is requested');
    await s.page.waitForSelector('[data-days="7"][aria-pressed="true"]');
    assert.deepEqual(s.errors, []);
    await s.close();
  });

  await test('stored text is shown as text: no markup runs from names, feedback or announcements', async () => {
    const s = await open('owner');
    for (const name of ['users', 'feedback', 'announcements']) { await tab(s.page, name); await s.page.waitForSelector('#adMain .ad-t, #adMain .ad-card'); }
    await tab(s.page, 'users');
    await until(async () => (await s.page.textContent('#adMain')).includes('<img src=x'), 'escaped name');
    assert.equal(await s.page.evaluate(() => window.__xss), undefined);
    assert.equal(await s.page.$('#adMain img'), null);
    await s.close();
  });
  await test('role controls: the owner sees them (not for the owner row); an admin sees none', async () => {
    const o = await open('owner'); await tab(o.page, 'users'); await o.page.waitForSelector('.ad-t');
    assert.equal(await o.page.locator('[data-role="admin"]').count(), 1);
    assert.equal(await o.page.locator('[data-role="user"]').count(), 1);
    assert.equal(await o.page.locator('tr:has-text("Owner") [data-role]').count(), 0, 'no role control on the owner');
    await o.close();
    const a = await open('admin'); await tab(a.page, 'users'); await a.page.waitForSelector('.ad-t');
    assert.equal(await a.page.locator('[data-role]').count(), 0);
    assert.equal(await a.page.locator('tr:has-text("Bob") button').count(), 0, 'an admin cannot act on another admin');
    await a.close();
  });
  await test('publishing a 1-day announcement posts the preset (the CSRF header is covered by tests/admin.test.js)', async () => {
    const s = await open('admin'); await tab(s.page, 'announcements'); await s.page.waitForSelector('#aForm');
    await s.page.fill('#aForm textarea', 'Maintenance tonight');
    await s.page.click('#aGo');
    const post = await until(() => s.calls.find((c) => c.method === 'POST' && c.path === '/api/admin/announcements'), 'POST');
    assert.deepEqual(JSON.parse(post.body), { message: 'Maintenance tonight', level: 'info', audience: 'all', durationHours: 24 });
    await s.close();
  });
  await test('an announcement can be edited: the form loads it, and saving sends only the text, style and audience', async () => {
    const s = await open('admin'); await tab(s.page, 'announcements'); await s.page.waitForSelector('#aForm');
    await s.page.click('[data-edit="a1"]');
    assert.equal(await s.page.inputValue('#aForm textarea'), EVIL);
    assert.equal(await s.page.textContent('#aGo'), 'Save changes');
    await s.page.fill('#aForm textarea', 'Edited text');
    await s.page.click('#aGo');
    const post = await until(() => s.calls.find((c) => c.method === 'POST' && c.path === '/api/admin/announcements/update'), 'update POST');
    assert.deepEqual(JSON.parse(post.body), { id: 'a1', message: 'Edited text', level: 'info', audience: 'all' });
    assert.equal(s.calls.filter((c) => c.method === 'POST' && c.path === '/api/admin/announcements').length, 0, 'an edit does not publish a new banner');
    await s.close();
  });
  await test('cancelling an edit goes back to publishing a new announcement', async () => {
    const s = await open('admin'); await tab(s.page, 'announcements'); await s.page.waitForSelector('#aForm');
    await s.page.click('[data-edit="a1"]');
    await s.page.click('#aCancel');
    assert.equal(await s.page.textContent('#aGo'), 'Publish');
    await s.page.fill('#aForm textarea', 'Brand new');
    await s.page.click('#aGo');
    const post = await until(() => s.calls.find((c) => c.method === 'POST' && c.path === '/api/admin/announcements'), 'publish POST');
    assert.equal(JSON.parse(post.body).message, 'Brand new');
    await s.close();
  });
  await test('custom dates are sent as UTC instants', async () => {
    const s = await open('admin'); await tab(s.page, 'announcements'); await s.page.waitForSelector('#aForm');
    await s.page.fill('#aForm textarea', 'Later');
    await s.page.selectOption('[name="preset"]', 'custom');
    await s.page.click('#aGo');
    const post = await until(() => s.calls.find((c) => c.method === 'POST' && c.path === '/api/admin/announcements'), 'POST');
    const b = JSON.parse(post.body);
    assert.match(b.startsAt, /Z$/); assert.match(b.endsAt, /Z$/); assert.ok(!('durationHours' in b));
    await s.close();
  });
  await test('the date fields are selectable at once; picking one chooses custom dates and sends it as such', async () => {
    const s = await open('admin'); await tab(s.page, 'announcements'); await s.page.waitForSelector('#aForm');
    await s.page.fill('#aForm textarea', 'Picked a date');
    assert.equal(await s.page.$eval('[name="startsAt"]', (el) => el.disabled), false, 'start is not disabled');
    assert.equal(await s.page.$eval('[name="endsAt"]', (el) => el.disabled), false, 'end is not disabled');
    await s.page.fill('[name="startsAt"]', '2030-01-02T10:00');
    await s.page.dispatchEvent('[name="startsAt"]', 'change');
    assert.equal(await s.page.$eval('[name="preset"]', (el) => el.value), 'custom', 'a picked date switches to custom');
    await s.page.fill('[name="endsAt"]', '2030-01-03T10:00');
    await s.page.dispatchEvent('[name="endsAt"]', 'change');
    await s.page.click('#aGo');
    const post = await until(() => s.calls.find((c) => c.method === 'POST' && c.path === '/api/admin/announcements'), 'POST');
    const body = JSON.parse(post.body);
    // the selected wall-clock times, converted to UTC by the browser itself (its own time zone), must be exactly what is sent
    const expectStart = await s.page.evaluate(() => new Date('2030-01-02T10:00').toISOString());
    const expectEnd = await s.page.evaluate(() => new Date('2030-01-03T10:00').toISOString());
    assert.equal(body.startsAt, expectStart, 'start is the selected instant');
    assert.equal(body.endsAt, expectEnd, 'end is the selected instant');
    assert.ok(!('durationHours' in body), 'no preset duration is sent');
    await s.close();
  });
  await test('Right now: figures show, refresh every 15 seconds, one loop after a range change, stop on a tab change, and say so on an error', async () => {
    live.players = 3; live.tables = 1; live.sockets = 4; live.fail = false;
    const { server, url, calls } = await serve(api('admin'));
    const ctx = await browser.newContext({ viewport: { width: 1100, height: 800 } });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.clock.install();
    await page.goto(url + '/admin.html');
    const first = () => page.locator('#liveNow .ad-card b').first().textContent();
    const liveCalls = () => calls.filter((c) => /\/api\/admin\/live/.test(c.path)).length;
    await until(async () => (await first()) === '3', 'the first figures');
    live.players = 5;
    await page.clock.runFor(15000);
    await until(async () => (await first()) === '5', 'figures refreshed after 15 seconds');
    // a range change draws the overview again and starts one loop; the old loop must not keep polling beside it
    await page.click('[data-days="7"]');
    await until(() => calls.some((c) => /overview\?days=7/.test(c.path)), 'the 7-day range is requested');
    await page.waitForSelector('[data-days="7"][aria-pressed="true"]');
    await until(async () => (await first()) === '5', 'figures shown after the redraw');
    const mark = liveCalls();
    await page.clock.runFor(15000);
    await sleep(400);
    assert.equal(liveCalls() - mark, 1, 'exactly one refresh per 15 seconds after the redraw');
    // a tab change takes the block off the page and the polling stops
    await tab(page, 'users');
    await page.waitForFunction(() => !document.getElementById('liveNow'));
    const left = liveCalls();
    await page.clock.runFor(60000);
    await sleep(400);
    assert.equal(liveCalls(), left, 'no refresh once Overview is left');
    // back on Overview, a failed refresh says so instead of showing old figures
    await tab(page, 'overview');
    await page.waitForSelector('#liveNow .ad-card b');
    live.fail = true;
    await page.clock.runFor(15000);
    await until(async () => (await page.textContent('#liveNow')).includes('could not load right now'), 'the error message');
    assert.deepEqual(errors, []);
    await ctx.close(); server.close();
  });
  await test('Right now pauses when hidden or idle and resumes only while Overview is open', async () => {
    let sample = 0;
    const { server, url } = await serve({
      ...api('admin'),
      'GET /api/admin/live': () => ({ ok: true, at: new Date().toISOString(), players: ++sample, tables: 1, sockets: 4 }),
    });
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    // Count at fetch start so a forbidden poll cannot escape an assertion while its request is still on the way to the server.
    await page.addInitScript(() => {
      const fetch = window.fetch.bind(window);
      window.liveRequests = 0;
      window.fetch = (path, options) => {
        if (path === '/api/admin/live') window.liveRequests++;
        return fetch(path, options);
      };
    });
    const liveCalls = () => page.evaluate(() => window.liveRequests);
    // The next timer is scheduled after rendering the response, so wait for that specific sample before advancing the clock.
    const waitForSample = (n) => until(async () =>
      await page.locator('#liveNow .ad-card b').first().textContent() === String(n), `live sample ${n}`);
    const visibility = (value) => page.evaluate((value) => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, value });
      document.dispatchEvent(new Event('visibilitychange'));
    }, value);
    const input = () => page.evaluate(() => window.dispatchEvent(new Event('keydown')));
    try {
      await page.clock.install();
      await page.goto(url + '/admin.html');
      await waitForSample(1);
      const before = await liveCalls();
      await visibility('hidden');
      await page.clock.runFor(30000);
      await input();
      assert.equal(await liveCalls(), before, 'neither a timer nor hidden input polls');

      await visibility('visible');
      await input();
      assert.equal(await liveCalls(), before + 1, 'returning starts one immediate refresh');
      await waitForSample(2);
      await page.clock.fastForward(11 * 60000);
      assert.equal(await liveCalls(), before + 1, 'the overdue timer does not poll after eleven idle minutes');
      await input();
      await input();
      assert.equal(await liveCalls(), before + 2, 'the first input resumes polling once');
      await waitForSample(3);
      await page.clock.runFor(15000);
      assert.equal(await liveCalls(), before + 3, 'one loop continues after resuming');
      await waitForSample(4);

      await visibility('hidden');
      await page.clock.runFor(15000);
      await tab(page, 'users');
      await page.waitForFunction(() => !document.getElementById('liveNow'));
      await visibility('visible');
      await page.clock.runFor(30000);
      assert.equal(await liveCalls(), before + 3, 'return cannot revive an Overview that has been left');
    } finally { await ctx.close(); server.close(); }
  });
  await test('signup funnel: the Insights tab shows the three stages and a CSV link for the range', async () => {
    const s = await open('admin');
    await tab(s.page, 'insights');
    await s.page.waitForSelector('#funnel .ad-card');
    const text = await s.page.textContent('#funnel');
    assert.ok(text.includes('signed up') && text.includes('played a first game') && text.includes('came back on a later day'));
    assert.equal(await s.page.getAttribute('#funnel a[download]', 'href'), '/api/admin/funnel.csv?days=30');
    await s.page.waitForSelector('#seatBalance table');
    assert.equal(await s.page.locator('#seatBalance tr.ad-flag').count(), 1, 'only the lopsided seat is flagged');
    assert.ok((await s.page.textContent('#seatBalance')).includes('worth a look: more wins than chance'));
    assert.deepEqual(s.errors, []);
    await s.close();
  });
  await test('insights shows the figures, a heatmap with a table fallback, and the range and zone buttons ask again', async () => {
    const s = await open('admin');
    await s.page.waitForSelector('.ad-grid');
    await tab(s.page, 'insights');
    await s.page.waitForSelector('.ad-heat');
    const text = await s.page.textContent('#adMain');
    assert.match(text, /Insights/); assert.match(text, /ludo/); assert.match(text, /Busiest hour overall: 20:00/); assert.match(text, /@ann/); assert.match(text, /Germany/); assert.match(text, /Not set/); assert.match(text, /When people open the site/); assert.match(text, /Busiest around 19:00/); assert.match(text, /How long a visit lasts/); assert.match(text, /5–15 min/); assert.match(text, /How players from each country play/); assert.match(text, /not everyone/);
    assert.equal(await s.page.locator('.ad-hc').count(), 168, 'seven days of 24 hours');
    await s.page.click('[data-days="7"]');
    await s.page.click('[data-zone="Asia/Kolkata"]');
    await until(() => s.calls.some((c) => /insights\?days=7&tz=Asia%2FKolkata/.test(c.path)), 'range and zone are sent');
    await s.page.waitForSelector('[data-zone="Asia/Kolkata"][aria-pressed="true"]');
    assert.deepEqual(s.errors, []);
    await s.close();
  });
  await test('overview charts errors per day next to the errors by kind', async () => {
    const s = await open('admin');
    await s.page.waitForSelector('.ad-grid');
    const text = await s.page.textContent('#adMain');
    assert.match(text, /Errors per day/); assert.match(text, /Errors by kind/);
    await s.close();
  });
  await test('players: the directory lists registered players, sorts, opens a profile with a per-game table, and switches zone without asking again', async () => {
    const s = await open('admin');
    await s.page.waitForSelector('.ad-grid');
    await tab(s.page, 'players');
    await s.page.waitForSelector('[data-view="ann"]');
    assert.match(await s.page.textContent('#adMain'), /1 registered/);
    await s.page.click('[data-sort="games"]');
    await s.page.waitForSelector('[data-sort="games"][aria-pressed="true"]');
    await s.page.click('[data-view="ann"]');
    await s.page.waitForSelector('#pBack');
    const text = await s.page.textContent('#adMain');
    assert.match(text, /Germany/); assert.match(text, /ludo/); assert.match(text, /Usually starts around 19:00/);
    assert.match(text, /result not recorded/, 'a game with no recorded result is not shown as a loss');
    assert.match(text, /60%/, 'win rate is wins over rated games without draws: 6 of 10');
    const asked = () => s.calls.filter((c) => /players\/profile/.test(c.path)).length;
    const before = asked();
    await s.page.click('[data-zone="Europe/Berlin"]');
    await s.page.waitForFunction(() => /around 20:00/.test(document.getElementById('adMain').textContent));
    assert.equal(asked(), before, 'a zone switch redraws from the same answer, so it is not audited again');
    assert.equal(await s.page.locator('.ad-col').count(), 24);
    await s.page.click('#pBack');
    await s.page.waitForSelector('[data-view="ann"]');
    assert.deepEqual(s.errors, []);
    await s.close();
  });
  await test('paging a table shows the wait at once, not the old rows', async () => {
    const s = await open('admin');
    await s.page.waitForSelector('.ad-grid');
    await tab(s.page, 'players');
    await s.page.waitForSelector('[data-view="ann"]');
    await s.page.click('[data-sort="wins"]');
    await s.page.waitForSelector('[data-sort="wins"][aria-pressed="true"]');
    // the click handler sets the wait before it asks the server, so it is visible in the same tick
    const waiting = await s.page.evaluate(() => { document.getElementById('pNext').click(); return document.getElementById('adMain').innerHTML.includes('data-loading'); });
    assert.ok(waiting, 'the wait is shown when the next page is asked for');
    await s.page.waitForFunction(() => /Page 2 of 2/.test(document.getElementById('adMain').textContent));
    assert.deepEqual(s.errors, []);
    await s.close();
  });
  await test('players: going back from a profile returns to the page of the list that was open (not page 1)', async () => {
    const s = await open('admin');
    await s.page.waitForSelector('.ad-grid');
    await tab(s.page, 'players');
    await s.page.waitForSelector('[data-view="ann"]');
    await s.page.click('[data-sort="wins"]');
    await s.page.waitForSelector('[data-sort="wins"][aria-pressed="true"]');
    await s.page.click('#pNext');
    await s.page.waitForFunction(() => /Page 2 of 2/.test(document.getElementById('adMain').textContent));
    await s.page.click('[data-view="ann"]');
    await s.page.waitForSelector('#pBack');
    const mark = s.calls.length;
    await s.page.click('#pBack');
    await s.page.waitForFunction(() => /Page 2 of 2/.test(document.getElementById('adMain').textContent));
    assert.ok(s.calls.slice(mark).some((c) => /players\?q=&sort=wins&page=2/.test(c.path)), 'the list is asked for page 2 again');
    assert.deepEqual(s.errors, []);
    await s.close();
  });
  await test('on a 360px phone no tab scrolls sideways and tap targets are at least 40px', async () => {
    const s = await open('owner', { width: 360, height: 740 });
    await s.page.waitForSelector('.ad-grid');
    for (const name of ['overview', 'insights', 'players', 'users', 'feedback', 'announcements', 'health', 'audit']) {
      await tab(s.page, name); await sleep(150);
      const over = await s.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      assert.ok(over <= 1, `${name} overflows by ${over}px`);
    }
    await tab(s.page, 'users'); await s.page.waitForSelector('.ad-t');
    const small = await s.page.evaluate(() => [...document.querySelectorAll('button, input, select')].filter((e) => e.offsetParent && e.getBoundingClientRect().height < 40).map((e) => e.outerHTML.slice(0, 60)));
    assert.deepEqual(small, []);
    await s.close();
  });

  // ---- banners and feedback on the home page of the main app
  const homeApi = (banners, signedIn) => ({
    'GET /api/auth/session': () => (signedIn ? sessionOk() : { ok: true, authenticated: false, csrfToken: 'tok' }),
    'GET /api/auth/csrf': () => ({ ok: true, csrfToken: 'tok' }),
    'GET /api/games': () => ({ ok: true, games: [], tables: [], announcement: 'Legacy banner' }),
    'GET /api/announcements': () => ({ ok: true, signedIn, announcements: banners }),
    'GET /api/admin/me': () => ({ ok: true, role: 'admin', isAdmin: true, isOwner: false }),
  });
  const BANNERS = [{ id: 'b1', revision: 1, message: 'Server restart at noon', level: 'warning', endsAt: '2026-11-09T00:00:00Z' }, { id: 'b2', revision: 1, message: EVIL, level: 'info', endsAt: '2026-11-09T00:00:00Z' }];
  await test('a guest sees managed banners next to the legacy one, dismisses one, and it stays dismissed in this browser', async () => {
    const { server, url } = await serve(homeApi(BANNERS, false));
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await ctx.newPage();
    await page.goto(url + '/');
    await page.waitForSelector('.notice-bar.notice-warning');
    assert.equal(await page.locator('.notice-bar').count(), 3);
    assert.match(await page.textContent('.notice-bar'), /Server restart at noon|Legacy banner/);
    assert.equal(await page.evaluate(() => window.__xss), undefined);
    assert.equal(await page.locator('.notice-bar img').count(), 0, 'banner text is escaped');
    await page.click('[data-act="dismissBanner"][data-id="b1"]');
    assert.equal(await page.locator('.notice-warning').count(), 0);
    await page.reload();
    await page.waitForSelector('.notice-bar.notice-info');
    assert.equal(await page.locator('.notice-warning').count(), 0, 'remembered by this browser');
    await ctx.close(); server.close();
  });
  // A guest who dismissed under the earlier format (`id:text`) keeps no hidden banner: the old key is never read.
  async function guestWithOldKey(banners, oldEntries, selector, message) {
    const { server, url } = await serve(homeApi(banners, false));
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await ctx.newPage();
    await page.addInitScript((entries) => { try { if (!sessionStorage.getItem('seeded')) { localStorage.setItem('ct_ann_ids', JSON.stringify(entries)); sessionStorage.setItem('seeded', '1'); } } catch { /* no storage */ } }, oldEntries);
    await page.goto(url + '/');
    await page.waitForSelector(selector);
    assert.equal(await page.locator(selector).count(), 1, 'the banner shows: the old entry is not read');
    // the text is "<level icon> <message>": the message must be the whole trailing text ("12" is not "2")
    const shown = (await page.textContent(`${selector} > span`)).trim();
    assert.ok(shown === message || shown.endsWith(' ' + message), `shows "${message}", got "${shown}"`);
    await page.click(`[data-act="dismissBanner"][data-id="b1"]`);
    assert.equal(await page.evaluate(() => localStorage.getItem('ct_ann_ids')), null, 'the old key is removed');
    assert.equal(await page.evaluate(() => localStorage.getItem('ct_ann_rev')), '["b1:' + banners[0].revision + '"]', 'the new dismissal is stored with its revision');
    await page.reload();
    await page.waitForSelector('.notice-bar.notice-info');
    assert.equal(await page.locator(selector).count(), 0, 'the new dismissal survives a reload');
    await ctx.close(); server.close();
  }
  await test('a guest entry from before revisions (id and text) does not hide the banner; a new revision dismissal survives reload', async () => {
    await guestWithOldKey(BANNERS, ['b1:Server restart at noon'], '.notice-warning', 'Server restart at noon');
  });
  await test('an old guest entry whose text is exactly "2" cannot hide revision 2 of a banner', async () => {
    const TWO = [{ id: 'b1', revision: 2, message: '2', level: 'warning', endsAt: '2026-11-09T00:00:00Z' }, { id: 'b2', revision: 1, message: 'Other notice', level: 'info', endsAt: '2026-11-09T00:00:00Z' }];
    await guestWithOldKey(TWO, ['b1:2'], '.notice-warning', '2');
  });
  // A guest's dismissal of revision 2 must hide revision 2 and any older copy a stale server instance still sends; a newer revision shows.
  async function guestWithStoredRevision(banner, storedEntry) {
    // a second, always-shown info banner marks the moment the list has loaded
    const marker = { id: 'b9', revision: 1, message: 'List loaded', level: 'info', endsAt: '2026-11-09T00:00:00Z' };
    const { server, url } = await serve(homeApi([banner, marker], false));
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await ctx.newPage();
    await page.addInitScript((entry) => { try { if (!sessionStorage.getItem('seeded')) { localStorage.setItem('ct_ann_rev', JSON.stringify([entry])); sessionStorage.setItem('seeded', '1'); } } catch { /* no storage */ } }, storedEntry);
    await page.goto(url + '/');
    await page.waitForSelector('.notice-info');
    const shown = await page.locator('.notice-warning').count();
    await ctx.close(); server.close();
    return shown;
  }
  await test('a guest dismissal of revision 2 hides a stale revision 1 from a cache; a newer revision 3 still shows', async () => {
    const endsAt = '2026-11-09T00:00:00Z';
    assert.equal(await guestWithStoredRevision({ id: 'b1', revision: 1, message: 'Stale copy', level: 'warning', endsAt }, 'b1:2'), 0, 'stale copy hidden');
    assert.equal(await guestWithStoredRevision({ id: 'b1', revision: 3, message: 'Newer copy', level: 'warning', endsAt }, 'b1:2'), 1, 'newer revision shown');
  });
  await test('with 50 stored guest dismissals, a newer revision of the oldest one is kept as the most recent when another banner is dismissed', async () => {
    const endsAt = '2026-11-09T00:00:00Z';
    const banners = [{ id: 'old0', revision: 2, message: 'Edited banner', level: 'warning', endsAt }, { id: 'fresh', revision: 1, message: 'New banner', level: 'info', endsAt }];
    const stored = Array.from({ length: 50 }, (_, i) => `old${i}:1`);
    const { server, url } = await serve(homeApi(banners, false));
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await ctx.newPage();
    await page.addInitScript((entries) => { try { if (!sessionStorage.getItem('seeded')) { localStorage.setItem('ct_ann_rev', JSON.stringify(entries)); sessionStorage.setItem('seeded', '1'); } } catch { /* no storage */ } }, stored);
    await page.goto(url + '/');
    await page.waitForSelector('[data-act="dismissBanner"][data-id="old0"]'); // revision 2 shows: only revision 1 was dismissed
    await page.click('[data-act="dismissBanner"][data-id="old0"]');
    await page.click('[data-act="dismissBanner"][data-id="fresh"]');
    const kept = JSON.parse(await page.evaluate(() => localStorage.getItem('ct_ann_rev')));
    assert.equal(kept.length, 50, 'the list stays at its limit');
    assert.ok(kept.includes('old0:2'), 'the dismissal that was just updated is not the one trimmed');
    assert.ok(kept.includes('fresh:1'), 'the newest dismissal is kept');
    assert.ok(!kept.includes('old1:1'), 'the oldest untouched entry is trimmed instead');
    await ctx.close(); server.close();
  });
  await test('a signed-in player dismisses on the server (so every device agrees) and gets the feedback form; staff get the Admin entry', async () => {
    const { server, url, calls } = await serve({ ...homeApi(BANNERS, true), 'POST /api/feedback': () => ({ ok: true, message: 'Thank you!' }) });
    const { page, ctx } = await scriptedPage(browser, { messages: [welcome({ games: [] })] });
    await page.goto(url + '/');
    await page.waitForSelector('[data-act="dismissBanner"]');
    await page.click('[data-act="dismissBanner"][data-id="b1"]');
    const d = await until(() => calls.find((c) => c.path === '/api/announcements/dismiss'), 'dismiss call');
    assert.deepEqual(JSON.parse(d.body), { id: 'b1', revision: 1 }, 'the revision on screen is sent');
    await page.click('[data-act="toggleMenu"]');
    await page.waitForSelector('[data-act="openAdmin"]');
    await page.click('[data-act="openFeedback"]');
    await page.fill('#fbMsg', 'Love it');
    await page.click('#fbForm button[type="submit"]');
    const f = await until(() => calls.find((c) => c.path === '/api/feedback'), 'feedback call');
    assert.deepEqual(JSON.parse(f.body), { category: 'idea', message: 'Love it' });
    await ctx.close(); server.close();
  });
  await test('a signed-in non-staff player gets no Admin entry', async () => {
    const a = homeApi([], true); a['GET /api/admin/me'] = () => ({ ok: true, role: 'user', isAdmin: false, isOwner: false });
    const { server, url } = await serve(a);
    const { page, ctx } = await scriptedPage(browser, { messages: [welcome({ games: [] })] });
    await page.goto(url + '/');
    await page.waitForSelector('[data-act="toggleMenu"]');
    await page.click('[data-act="toggleMenu"]');
    await page.waitForSelector('[data-act="openFeedback"]');
    assert.equal(await page.locator('[data-act="openAdmin"]').count(), 0);
    await ctx.close(); server.close();
  });

  await test('e-mail: the tab is shown to the owner only, and the owner\'s history shows stored text as text', async () => {
    const a = await open('admin'); await a.page.waitForSelector('#adTabs:not([hidden])');
    assert.equal(await a.page.locator('[data-tab="email"]').isVisible(), false, 'admins do not see the e-mail tab');
    await a.close();
    const o = await open('owner'); await o.page.waitForSelector('#adTabs:not([hidden])');
    assert.equal(await o.page.locator('[data-tab="email"]').isVisible(), true);
    await tab(o.page, 'email'); await o.page.waitForSelector('#mailForm');
    await o.page.waitForSelector('#mHistory table');
    assert.equal(await o.page.locator('#mHistory img').count(), 0, 'no markup from a subject runs');
    await o.close();
  });
  await test('e-mail: the send stays locked until the recipient count is checked and typed; changing the audience resets it', async () => {
    const o = await open('owner'); await tab(o.page, 'email'); await o.page.waitForSelector('#mailForm');
    assert.equal(await o.page.isDisabled('#mSend'), true, 'locked at first');
    await o.page.fill('#mSub', 'Diwali offer'); await o.page.fill('#mBody', 'Happy Diwali from Tableverse');
    assert.equal(await o.page.isDisabled('#mConfirm'), true, 'the confirmation waits for a check');
    await o.page.click('#mCheck');
    await o.page.waitForSelector('#mCount:has-text("6 recipients")');
    assert.equal(await o.page.isDisabled('#mConfirm'), false);
    assert.equal(await o.page.isDisabled('#mSend'), true, 'still locked until the count is typed');
    await o.page.fill('#mConfirm', '5');
    assert.equal(await o.page.isDisabled('#mSend'), true, 'a wrong count keeps it locked');
    await o.page.fill('#mConfirm', '6');
    assert.equal(await o.page.isDisabled('#mSend'), false);
    await o.page.selectOption('#mAud', 'verified');
    assert.equal(await o.page.isDisabled('#mSend'), true, 'a changed audience needs a new check');
    assert.equal(await o.page.inputValue('#mConfirm'), '');
    await o.close();
  });
  await test('e-mail: the queued send carries the count the owner confirmed; the form then clears', async () => {
    const o = await open('owner'); await tab(o.page, 'email'); await o.page.waitForSelector('#mailForm');
    await o.page.fill('#mSub', 'Release 2'); await o.page.fill('#mBody', 'New table themes are out');
    await o.page.click('#mCheck'); await o.page.waitForSelector('#mCount:has-text("6 recipients")');
    await o.page.fill('#mConfirm', '6');
    await o.page.click('#mSend');
    await o.page.waitForSelector('#mMsg:has-text("Queued for 6")');
    const post = o.calls.find((c) => c.method === 'POST' && c.path === '/api/admin/broadcasts');
    assert.ok(post, 'the POST was sent');
    const body = JSON.parse(post.body);
    assert.deepEqual([body.audience, body.category, body.expectedCount], ['all', 'account', 6]);
    assert.equal(body.subject, 'Release 2');
    assert.equal(await o.page.inputValue('#mSub'), '', 'the form is cleared after queuing');
    await o.close();
  });

  await test('e-mail: one that is still being sent can be stopped, after a question', async () => {
    let status = 'sending'; const row = () => ({ id: 'b9', created_at: '2026-11-08T08:00:00Z', audience: 'all', category: 'account', subject: 'Oops', status, recipient_count: 6, sent_count: 2, failed_count: 0, created_by: 'olivia' });
    const more = { 'GET /api/admin/broadcasts': () => ({ ok: true, total: 1, pageSize: 25, items: [row()] }), 'POST /api/admin/broadcasts/cancel': () => { status = 'cancelled'; return { ok: true, sent: 2 }; } };
    const o = await open('owner', undefined, more); await tab(o.page, 'email'); await o.page.waitForSelector('[data-stop="b9"]');
    await o.page.click('[data-stop="b9"]'); await o.page.waitForSelector('#mMsg:has-text("Stopped. 2 had already gone out.")');
    await o.page.waitForSelector('#mHistory:has-text("Stopped")'); assert.equal(await o.page.locator('[data-stop]').count(), 0);
    assert.deepEqual(o.errors, []); await o.close();
  });
  await test('users: sign-out and suspension are owner only; an admin sees neither; lookup shows the state of an account', async () => {
    const a = await open('admin'); await tab(a.page, 'users'); await a.page.waitForSelector('.ad-t');
    assert.equal(await a.page.locator('[data-so]').count(), 0, 'admins cannot sign players out');
    assert.equal(await a.page.locator('[data-susp]').count(), 0, 'admins cannot suspend');
    await a.close();
    const o = await open('owner'); await tab(o.page, 'users'); await o.page.waitForSelector('.ad-t');
    assert.ok(await o.page.locator('[data-so]').count() >= 1, 'the owner can sign out');
    assert.ok(await o.page.locator('[data-susp]').count() >= 1, 'the owner can suspend an ordinary player');
    await o.page.fill('#lookupForm input', 'ann'); await o.page.click('#lookupForm button');
    await o.page.waitForSelector('#lookupOut:has-text("Suspended")');
    assert.equal(await o.page.locator('#lookupOut').innerText().then((t) => t.includes('@ann')), true);
    assert.equal(await o.page.locator('#lookupOut').innerText().then((t) => /@.*\.(com|test)|@example/.test(t)), false, 'no address shown');
    await o.close();
  });

  await test('logs: Render history is owner only and says when it is not set up', async () => {
    const o = await open('owner'); await tab(o.page, 'logs'); await o.page.waitForSelector('#rHist:has-text("not set up")');
    await o.close();
    const a = await open('admin'); await tab(a.page, 'logs'); await a.page.waitForSelector('.ad-t');
    assert.equal(await a.page.locator('#rHistWrap').count(), 0, 'admins do not see Render history');
    assert.equal(a.calls.some((c) => c.path.startsWith('/api/admin/render-logs')), false, 'and nothing is requested for them');
    await a.close();
  });

  await test('games: tables hosted lists each finished table, and Load older tables asks for the next page', async () => {
    const s = await open('admin');
    await s.page.waitForSelector('.ad-grid');
    await tab(s.page, 'games');
    await s.page.waitForSelector('#tablesList .ad-t');
    const text = await s.page.textContent('#tablesList');
    assert.match(text, /ABC123/); assert.match(text, /wizard/); assert.match(text, /3 people \+ 1 bot/);
    assert.equal(/\bann\b/i.test(text), false, 'no player is named');
    assert.equal(await s.page.isVisible('#tablesMore'), true, 'an older page is offered');
    await s.page.click('#tablesMore');
    await s.page.waitForSelector('#tablesList td:text-is("XYZ789")');
    assert.equal(await s.page.isVisible('#tablesMore'), false, 'no older page is left');
    assert.ok(s.calls.some((c) => c.path.startsWith('/api/admin/matches?before=')), 'the cursor is sent for the next page');
    await s.close();
  });
  await test('games: the Games tab shows each game with its counts, a range choice, and no player name', async () => {
    const s = await open('admin');
    await s.page.waitForSelector('.ad-grid');
    await tab(s.page, 'games');
    await s.page.waitForSelector('[data-gd="30"][aria-pressed="true"]');
    const text = await s.page.textContent('#adMain');
    assert.match(text, /ludo/); assert.match(text, /tictactoe/);
    assert.match(text, /Penalised leave rate/);
    assert.equal(/\bann\b/i.test(text), false, 'no player is named');
    await s.page.click('[data-gd="7"]');
    await s.page.waitForSelector('[data-gd="7"][aria-pressed="true"]');
    assert.ok(s.calls.some((c) => c.path === '/api/admin/games?days=7'), 'the 7-day range is asked for');
    await s.close();
  });

  await test('players: a profile shows the overall level and Player Progress XP, and no Game XP', async () => {
    const s = await open('admin');
    await s.page.waitForSelector('.ad-grid');
    await tab(s.page, 'players');
    await s.page.waitForSelector('[data-view="ann"]');
    await s.page.click('[data-view="ann"]');
    await s.page.waitForSelector('#pBack');
    const text = await s.page.textContent('#adMain');
    assert.match(text, /overall level/); assert.match(text, /Player Progress XP/);
    assert.doesNotMatch(text, /Game XP/, 'the legacy per-game XP is not shown');
    assert.doesNotMatch(text, /Win or lose|Placing/, 'no XP rule labels are shown');
    await s.close();
  });

  await test('guests: the Guests tab shows each switch and a change is sent and shown at once', async () => {
    const a = await open('admin'); await tab(a.page, 'guests'); await a.page.waitForSelector('[data-gfeat="private_tables"]');
    assert.equal(await a.page.isChecked('[data-gfeat="rejoin"]'), true);
    assert.equal(await a.page.isChecked('[data-gfeat="private_tables"]'), false);
    await a.page.check('[data-gfeat="private_tables"]');
    await a.page.waitForSelector('#gMsg:has-text("Saved")');
    const post = a.calls.find((c) => c.method === 'POST' && c.path === '/api/admin/guest-features');
    assert.deepEqual(post && JSON.parse(post.body), { feature: 'private_tables', enabled: true });
    assert.equal(await a.page.locator('[data-gfeat="private_tables"]').locator('xpath=ancestor::label').innerText().then((t) => /Allowed/.test(t)), true);
    await a.close();
  });

  await test('redeploy: the owner sees the typed-word control, it stays off until REDEPLOY is typed and this server is set up', async () => {
    const o = await open('owner'); await tab(o.page, 'logs'); await o.page.waitForSelector('#rdBtn');
    assert.equal(await o.page.isDisabled('#rdBtn'), true);
    await o.page.fill('#rdForm input[name="confirm"]', 'REDEPLOY');
    assert.equal(await o.page.isDisabled('#rdBtn'), true, 'still off: Render is not set up in this fixture');
    await o.page.waitForSelector('#rdMsg:has-text("not set up")');
    await o.close();
    const a = await open('admin'); await tab(a.page, 'logs'); await a.page.waitForSelector('.ad-t');
    assert.equal(await a.page.locator('#rdBtn').count(), 0, 'admins do not see the redeploy control');
    await a.close();
  });

  await test('home order: moves are a draft until Save changes; one save sends the order, locks the moves, and keeps access', async () => {
    const s = await open('owner');
    const entries = [
      { id: 'wizard', name: 'Wizard', access: 'on' },
      { id: 'ludo', name: 'Ludo', access: 'owner' },
      { id: 'poker', name: 'Poker', access: 'admins' },
    ];
    let current = entries.slice(); let finish;
    const saved = new Promise((resolve) => { finish = resolve; });
    const requests = [];
    await s.page.route('**/api/admin/game-flags', (route) => route.fulfill({ json: { ok: true, modes: ['on', 'owner', 'admins'], games: current } }));
    await s.page.route('**/api/admin/game-order', async (route) => {
      requests.push(route.request().postDataJSON());
      await saved;
      current = requests.at(-1).order.map((id) => entries.find((g) => g.id === id));
      await route.fulfill({ json: { ok: true, order: requests.at(-1).order } });
    });
    try {
      await tab(s.page, 'games');
      await s.page.waitForSelector('[data-gmove]');
      assert.equal(await s.page.isDisabled('[data-gid="wizard"][data-gmove="up"]'), true);
      assert.equal(await s.page.isDisabled('[data-gid="poker"][data-gmove="down"]'), true);
      await s.page.click('[data-gid="ludo"][data-gmove="up"]');
      await s.page.waitForSelector('[data-gsave]');
      assert.equal(requests.length, 0, 'a move alone sends nothing');
      assert.equal(await s.page.locator('[data-gmove="up"]').evaluateAll((buttons) => buttons.map((b) => b.dataset.gid).join(',')), 'ludo,wizard,poker', 'the draft shows the new order');
      await s.page.click('[data-gid="poker"][data-gmove="up"]');
      await s.page.click('[data-gid="poker"][data-gmove="down"]');
      assert.equal(await s.page.locator('[data-gmove="up"]').evaluateAll((buttons) => buttons.map((b) => b.dataset.gid).join(',')), 'ludo,wizard,poker');
      await s.page.click('[data-gsave]');
      await until(() => requests.length === 1, 'order POST');
      await until(() => s.page.locator('[data-gmove]:disabled').count().then((n) => n === 6), 'all moves locked during save');
      assert.deepEqual(requests, [{ order: ['ludo', 'wizard', 'poker'] }]);
      finish();
      await until(() => s.page.locator('[data-gmove="up"]').evaluateAll((buttons) => buttons.map((b) => b.dataset.gid).join(',')).then((ids) => ids === 'ludo,wizard,poker'), 'saved order');
      await until(() => s.page.locator('[data-gsave]').count().then((n) => n === 0), 'draft cleared after save');
      assert.equal(await s.page.inputValue('[data-gaccess="ludo"]'), 'owner');
      // the moves unlock when the tab has redrawn from the server, which can finish after the draft has cleared
      await until(() => s.page.isDisabled('[data-gid="wizard"][data-gmove="up"]').then((d) => !d), 'moves unlocked after save');
      await s.page.click('[data-gid="ludo"][data-gmove="down"]');
      assert.equal(requests.length, 1, 'a second move is again only a draft');
      await s.page.click('[data-gsave]');
      await until(() => requests.length === 2, 'downward move saved');
      assert.deepEqual(requests[1], { order: ['wizard', 'ludo', 'poker'] });
    } finally { finish(); await s.close(); }
  });

  await test('a rejected home order shows the error, keeps the draft, and Save can be retried', async () => {
    const s = await open('owner');
    const entries = [{ id: 'wizard', name: 'Wizard', access: 'on' }, { id: 'ludo', name: 'Ludo', access: 'owner' }];
    let attempts = 0;
    await s.page.route('**/api/admin/game-flags', (route) => route.fulfill({ json: { ok: true, modes: ['on', 'owner'], games: entries } }));
    await s.page.route('**/api/admin/game-order', (route) => {
      attempts++;
      return route.fulfill({ status: 503, json: { ok: false, error: 'Order could not be saved' } });
    });
    try {
      await tab(s.page, 'games');
      await s.page.click('[data-gid="ludo"][data-gmove="up"]');
      await s.page.click('[data-gsave]');
      await until(() => s.page.textContent('#gMsg').then((text) => text.includes('Order could not be saved')), 'save error');
      assert.equal(await s.page.isDisabled('[data-gid="wizard"][data-gmove="up"]'), false, 'controls unlock after a failed save');
      assert.deepEqual(await s.page.locator('[data-gmove="up"]').evaluateAll((buttons) => buttons.map((b) => b.dataset.gid)), ['ludo', 'wizard'], 'the draft order is still shown');
      assert.equal(await s.page.locator('[data-gsave]').count(), 1, 'the draft is still there to retry');
      await s.page.click('[data-gsave]');
      await until(() => attempts === 2, 'retry');
    } finally { await s.close(); }
  });

  await test('Beta has a name per game and keeps the saved checkbox state when Games cannot refresh', async () => {
    const s = await open('owner');
    const games = [
      { id: 'wizard', name: 'Wizard & "Friends"', access: 'on', beta: false },
      { id: 'ludo', name: 'Ludo', access: 'on', beta: true },
    ];
    let failRead = '';
    let rejectSave = false;
    const readError = (error) => ({ status: 503, json: { ok: false, error } });
    await s.page.route('**/api/admin/games?days=30', (route) => route.fulfill(
      failRead === 'games' ? readError('Game counts unavailable') : { json: gamesFixture(30) }));
    await s.page.route('**/api/admin/game-flags', (route) => route.fulfill(
      failRead === 'flags' ? readError('Game flags unavailable') : { json: { ok: true, modes: ['on'], games } }));
    await s.page.route('**/api/admin/game-beta', (route) => {
      const { gameId, beta } = route.request().postDataJSON();
      if (rejectSave) return route.fulfill({ status: 503, json: { ok: false, error: 'Save unavailable' } });
      games.find((g) => g.id === gameId).beta = beta;
      return route.fulfill({ json: { ok: true, gameId, beta } });
    });
    try {
      await tab(s.page, 'games');
      const wizard = s.page.getByRole('checkbox', { name: 'Beta for Wizard & "Friends"', exact: true });
      const ludo = s.page.getByRole('checkbox', { name: 'Beta for Ludo', exact: true });
      await wizard.waitFor();
      assert.equal(await wizard.isChecked(), false);
      assert.equal(await ludo.isChecked(), true);

      failRead = 'games';
      await wizard.check();
      await s.page.getByRole('alert').filter({ hasText: /Game counts unavailable.*Beta saved/ }).waitFor();
      assert.equal(await wizard.isChecked(), true);
      assert.equal(await ludo.isChecked(), true);

      failRead = 'flags';
      await ludo.uncheck();
      await s.page.getByRole('alert').filter({ hasText: /Game flags unavailable.*Beta saved/ }).waitFor();
      assert.equal(await wizard.isChecked(), true);
      assert.equal(await ludo.isChecked(), false);

      rejectSave = true;
      await wizard.click();
      await s.page.getByRole('alert').filter({ hasText: /could not be refreshed.*Beta mark could not be saved/ }).waitFor();
      assert.equal(await wizard.isChecked(), true);
    } finally { await s.close(); }
  });

  await test('guest plays: the checkbox limits guests, 1 to 9 with 3 by default, and the saved limit can be changed or removed', async () => {
    const s = await open('owner');
    const games = [{ id: 'wizard', name: 'Wizard', access: 'on', trialLimit: null }, { id: 'ludo', name: 'Ludo', access: 'on', trialLimit: 5 }];
    const requests = [];
    await s.page.route('**/api/admin/game-flags', (route) => route.fulfill({ json: { ok: true, modes: ['on', 'owner'], games: games.map((g) => ({ ...g })) } }));
    await s.page.route('**/api/admin/game-trials', (route) => {
      const body = route.request().postDataJSON();
      requests.push(body);
      const g = games.find((x) => x.id === body.gameId);
      if (g) g.trialLimit = body.limit;
      return route.fulfill({ json: { ok: true, gameId: body.gameId, limit: body.limit } });
    });
    try {
      await tab(s.page, 'games');
      await s.page.waitForSelector('[data-gtrial-on="ludo"]');
      assert.equal(await s.page.isChecked('[data-gtrial-on="wizard"]'), false);
      assert.equal(await s.page.isDisabled('[data-gtrial-n="wizard"]'), true, 'no limit: the dropdown is off');
      assert.equal(await s.page.isChecked('[data-gtrial-on="ludo"]'), true);
      assert.equal(await s.page.inputValue('[data-gtrial-n="ludo"]'), '5');
      assert.deepEqual(await s.page.$$eval('[data-gtrial-n="wizard"] option', (o) => o.map((x) => x.value)), ['1', '2', '3', '4', '5', '6', '7', '8', '9']);
      assert.equal(await s.page.inputValue('[data-gtrial-n="wizard"]'), '3', 'the first choice shows 3');
      await s.page.check('[data-gtrial-on="wizard"]');
      assert.equal(requests.length, 0, 'a change alone sends nothing');
      await s.page.click('[data-gsave]');
      await until(() => requests.length === 1, 'limit saved on Save');
      assert.deepEqual(requests[0], { gameId: 'wizard', limit: 3 });
      await until(() => s.page.isChecked('[data-gtrial-on="wizard"]'), 'checked after save');
      await s.page.selectOption('[data-gtrial-n="ludo"]', '7');
      await s.page.click('[data-gsave]');
      await until(() => requests.length === 2, 'limit changed');
      assert.deepEqual(requests[1], { gameId: 'ludo', limit: 7 });
      await s.page.uncheck('[data-gtrial-on="ludo"]');
      await s.page.click('[data-gsave]');
      await until(() => requests.length === 3, 'limit removed');
      assert.deepEqual(requests[2], { gameId: 'ludo', limit: null });
      await until(() => s.page.isChecked('[data-gtrial-on="ludo"]').then((c) => c === false), 'unchecked after save');
    } finally { await s.close(); }
  });

  await browser.close();
  console.log(`\n${passed} admin UI tests passed${failed ? `, ${failed} FAILED` : ''}`);
  if (failed) process.exit(1);
})();
