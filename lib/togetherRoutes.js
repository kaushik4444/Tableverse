'use strict';
/** HTTP routes for the things that bring people back to the table: the daily puzzle, notifications, game nights and cups. Added to the /api/me routes in lib/authRoutes.js. */
const dbAuth = require('../db/auth');
const dbDaily = require('../db/daily');
const dbNights = require('../db/gameNights');
const dbCups = require('../db/cups');
const dbNotify = require('../db/notify');
const { cleanApp } = require('./appPush');
const dbCards = require('../db/scorecards');
const db = require('../db/pool');
const { gameOfDay } = require('./gameOfDay');
const { gameDayDone } = require('../db/wallet');
const { seasonState } = require('../db/tallies');
const siteSwitches = require('./siteSwitches');
const { cleanSubscription } = require('./webPush');
const { isTestMode } = require('./debugTokens');
const { AuthError } = dbAuth;
const MIN = 60 * 1000;

function createTogetherRoutes({ env, ctx }) {
  const { limit, requestIp, readSessionToken, sendJson, readJsonBody, tellPeople = () => {} } = ctx;
  const rate = (prod, test, key) => Number(env[key] || (isTestMode(env) ? test : prod));
  const RL = { scope: 'together:api:ip', limit: rate(240, 5000, 'RL_TOGETHER_API_IP_LIMIT'), windowMs: 10 * MIN };

  /** The person behind the session cookie; guests too when `guests` is true. */
  async function requirePlayer(req, { guests = false } = {}) {
    await limit([{ ...RL, key: requestIp(req) }]);
    const token = readSessionToken(req);
    const info = token ? await dbAuth.sessionInfo(token) : null;
    if (!info || !info.authenticated || !info.player) throw new AuthError('Please log in.', 401);
    if (info.player.is_anonymous && !guests) throw Object.assign(new AuthError('Create a free account to use this.', 403), { code: 'guest_locked', feature: 'friends' });
    return { id: info.player.id, name: info.player.display_name || info.player.username, isGuest: Boolean(info.player.is_anonymous) };
  }

  /** The body of a request: an object with only these fields. */
  async function body(req, ...fields) {
    const v = await readJsonBody(req);
    if (!v || typeof v !== 'object' || Array.isArray(v) || Object.keys(v).some((k) => !fields.includes(k))) throw new AuthError('Invalid request.');
    return v;
  }
  const PLANS = { scope: 'together:plan:player', limit: rate(20, 500, 'RL_PLAN_LIMIT'), windowMs: 60 * MIN };
  const TESTS = { scope: 'together:notify-test:player', limit: rate(10, 500, 'RL_NOTIFY_TEST_LIMIT'), windowMs: 60 * MIN };
  const needDb = () => { if (!db.hasDatabase()) throw new AuthError('This needs the database to be configured.', 503); };
  const gameOpen = (id, gameId) => { const g = typeof gameId === 'string' && ctx.gameFor ? ctx.gameFor(id, gameId) : null; if (!g) throw new AuthError('That game is not open right now.', 400); return g; };
  const nights = async (res, id) => sendJson(res, 200, { ok: true, nights: await dbNights.nightsOf(id) });
  const cups = async (res, id) => sendJson(res, 200, { ok: true, cups: await dbCups.cupsOf(id) });
  const notifyState = async (id) => ({ key: ctx.pushKey ? ctx.pushKey() : null, app: Boolean(ctx.pushApp && ctx.pushApp()), prefs: await dbNotify.prefsOf(id) });

  const routes = {
    'GET /api/me/daily': async (req, res) => {
      const me = await requirePlayer(req, { guests: true });
      const [today, season] = await Promise.all([dbDaily.dailyState(me.id, { open: Boolean(ctx.dailyOpen && ctx.dailyOpen(me.id)) }), db.hasDatabase() && !me.isGuest ? seasonState(me.id) : null]);
      const spot = gameOfDay();
      sendJson(res, 200, { ok: true, daily: today, gameDay: spot && { ...spot, done: !me.isGuest && await gameDayDone(me.id, spot.day) }, ...(season ? { season } : {}) });
    },

    // Scorecards of games played with real cards. Every write answers with the new list.
    'GET /api/me/scorecards': async (req, res) => { const me = await requirePlayer(req); needDb(); sendJson(res, 200, { ok: true, cards: await dbCards.cardsOf(me.id) }); },
    'POST /api/me/scorecards': async (req, res) => {
      const me = await requirePlayer(req); needDb();
      const card = dbCards.cleanCard((await body(req, 'card')).card);
      if (!card) throw new AuthError('That scorecard cannot be saved.', 400);
      await dbCards.saveCard(me.id, card);
      sendJson(res, 200, { ok: true, cards: await dbCards.cardsOf(me.id) });
    },
    'POST /api/me/scorecards/delete': async (req, res) => {
      const me = await requirePlayer(req); needDb();
      await dbCards.dropCard(me.id, (await body(req, 'id')).id);
      sendJson(res, 200, { ok: true, cards: await dbCards.cardsOf(me.id) });
    },

    // Notifications: `key` is this server's public key for browsers, or null while they are not set up here; `app` says the same for the Android app.
    'GET /api/me/notify': async (req, res) => { const me = await requirePlayer(req); needDb(); sendJson(res, 200, { ok: true, ...await notifyState(me.id) }); },
    'POST /api/me/notify/device': async (req, res) => {
      const me = await requirePlayer(req); needDb();
      const given = (await body(req, 'subscription')).subscription, sub = cleanApp(given) || cleanSubscription(given);
      if (!sub) throw new AuthError('This device cannot get notifications from us.', 400);
      await dbNotify.addDevice(me.id, sub);
      sendJson(res, 200, { ok: true, ...await notifyState(me.id) });
    },
    'POST /api/me/notify/off': async (req, res) => { // this device, or with { all: true } every device of the account
      const me = await requirePlayer(req); needDb();
      const b = await body(req, 'endpoint', 'all');
      await (b.all === true ? dbNotify.removeAll(me.id) : dbNotify.removeDevice(me.id, b.endpoint));
      sendJson(res, 200, { ok: true });
    },
    'POST /api/me/notify/test': async (req, res) => { // this device only
      const me = await requirePlayer(req); needDb();
      const { endpoint } = await body(req, 'endpoint');
      await limit([{ ...TESTS, key: me.id }]);
      const device = await dbNotify.deviceOf(me.id, endpoint), wait = device && device.endpoint.startsWith('app:') ? 8000 : 0;
      const out = device ? await ctx.pushTest(device, { wait }) : 'gone';
      if (out === 'gone') throw new AuthError('This device is not signed up any more. Turn notifications off and on again.', 409);
      if (out !== 'sent') throw new AuthError('The test could not be delivered. Try again in a minute.', 502);
      sendJson(res, 200, { ok: true, waitSeconds: wait / 1000 });
    },
    'POST /api/me/notify/prefs': async (req, res) => {
      const me = await requirePlayer(req); needDb();
      const b = await body(req, 'kind', 'on');
      if (!dbNotify.KINDS.includes(b.kind) || typeof b.on !== 'boolean') throw new AuthError('Invalid request.');
      await dbNotify.setPref(me.id, b.kind, b.on);
      sendJson(res, 200, { ok: true, ...await notifyState(me.id) });
    },

    // Game nights and cups in one answer, for the card on Home.
    'GET /api/me/plans': async (req, res) => {
      const me = await requirePlayer(req);
      const [n, c] = await Promise.all([dbNights.nightsOf(me.id), dbCups.cupsOf(me.id)]);
      sendJson(res, 200, { ok: true, nights: n, cups: c });
    },

    // Game nights. Every write answers with the new list.
    'GET /api/me/nights': async (req, res) => nights(res, (await requirePlayer(req)).id),
    'POST /api/me/nights': async (req, res) => {
      const me = await requirePlayer(req), b = await body(req, 'gameId', 'startsAt', 'usernames');
      await limit([{ ...PLANS, key: me.id }]);
      const g = gameOpen(me.id, b.gameId);
      if (g.seats.max < 2) throw new AuthError('Pick a game for two or more people.', 400);
      const r = await dbNights.plan(me.id, b);
      if (ctx.nightsChanged) ctx.nightsChanged();
      tellPeople(r.guestIds, 'night-invite', `${me.name} asks you to a game night: ${g.name}.`, { tag: `night-${r.id}` });
      await nights(res, me.id);
    },
    'POST /api/me/nights/answer': async (req, res) => {
      const me = await requirePlayer(req), b = await body(req, 'id', 'yes');
      const host = await dbNights.answer(me.id, b.id, b.yes);
      tellPeople([host], 'night-answer', `${me.name} ${b.yes === true ? 'is coming to' : 'cannot come to'} your game night.`, { tag: `night-${b.id}` });
      await nights(res, me.id);
    },
    'POST /api/me/nights/cancel': async (req, res) => {
      const me = await requirePlayer(req), b = await body(req, 'id');
      const r = await dbNights.callOff(me.id, b.id);
      if (ctx.nightsChanged) ctx.nightsChanged();
      tellPeople(r.guestIds, 'night-off', `${me.name} called off the game night.`, { tag: `night-${b.id}` });
      await nights(res, me.id);
    },

    // Cups. Every write answers with the new list.
    'GET /api/me/cups': async (req, res) => cups(res, (await requirePlayer(req)).id),
    'POST /api/me/cups': async (req, res) => {
      const me = await requirePlayer(req), b = await body(req, 'gameId', 'usernames');
      await limit([{ ...PLANS, key: me.id }]);
      const g = gameOpen(me.id, b.gameId), r = await dbCups.open(me.id, b);
      tellPeople(r.playerIds, 'cup-invite', `${me.name} asks you to a cup in ${g.name}.`, { tag: `cup-${r.id}` });
      await cups(res, me.id);
    },
    'POST /api/me/cups/answer': async (req, res) => {
      const me = await requirePlayer(req), b = await body(req, 'id', 'yes');
      const host = await dbCups.answer(me.id, b.id, b.yes);
      tellPeople([host], 'cup-answer', `${me.name} ${b.yes === true ? 'plays in' : 'does not play in'} your cup.`, { tag: `cup-${b.id}` });
      await cups(res, me.id);
    },
    'POST /api/me/cups/begin': async (req, res) => {
      const me = await requirePlayer(req), b = await body(req, 'id');
      const ids = await dbCups.begin(me.id, b.id);
      tellPeople(ids.filter((x) => x !== me.id), 'cup-draw', `${me.name} made the draw. The cup has started.`, { tag: `cup-${b.id}` });
      await cups(res, me.id);
    },
    'POST /api/me/cups/through': async (req, res) => { // the host sends somebody through whose opponent never came
      const me = await requirePlayer(req), b = await body(req, 'id', 'username');
      const r = await dbCups.walkover(me.id, b.id, b.username, ctx.cupTableBusy);
      if (ctx.afterCupResult) ctx.afterCupResult(b.id, r);
      await cups(res, me.id);
    },
    'POST /api/me/cups/cancel': async (req, res) => {
      const me = await requirePlayer(req), b = await body(req, 'id');
      const r = await dbCups.callOff(me.id, b.id);
      tellPeople(r.playerIds, 'cup-off', `${me.name} called off the cup.`, { tag: `cup-${b.id}` });
      await cups(res, me.id);
    },
  };
  // The friends switch in the console pauses what friends plan together, like the friends list itself.
  for (const k of Object.keys(routes)) if (/plans|nights|cups/.test(k)) routes[k] = siteSwitches.guard('friends', routes[k]);
  return routes;
}

module.exports = { createTogetherRoutes };
