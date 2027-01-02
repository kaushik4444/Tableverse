'use strict';
/**
 * Signed-in account endpoints (/api/me/...) and the public profile (/api/players/:username).
 * Built on the helpers of lib/authRoutes.js: the same cookie session, CSRF check and rate limiter.
 *
 *  - Who you are always comes from the session cookie, never from a player id in the request.
 *  - /api/players/:username returns only username, display name, avatar, join date and win totals.
 */
const dbAuth = require('../db/auth');
const { isTestMode } = require('./debugTokens');
const dbAccount = require('../db/account');
const { inOrder } = require('../db/sequence');
const { SPECIAL } = require('./look');
const dbWallet = require('../db/wallet');
const { achievementsFor } = require('./achievements');
const { getTallies } = require('../db/tallies');
const dbMatches = require('../db/matches');
const dbWelcome = require('../db/welcomeBack');
const dbPlayers = require('../db/players');
const dbRatings = require('../db/ratings');
const { monthKey } = require('./ratings');
const dailyGoal = require('./dailyGoal');

const { AuthError } = dbAuth;
const HOUR = 60 * 60 * 1000;
const MIN = 60 * 1000;

// a Google sign-in used to confirm a deletion must be this recent (a replayed earlier token is refused)
const DELETE_CONFIRM_MAX_AGE_S = 300;

function createAccountRoutes({ env, debugTokens, ctx, avatars = [], onProfileChanged = () => {}, onAccountDeleted = () => {}, tableStatus = () => null, verifyGoogle = null, googleConfirmed = () => null }) {
  const { limit, requestIp, readSessionToken, sendJson, readJsonBody, addCookie, clearedSessionCookie } = ctx;
  const rate = (prod, test, key) => Number(env[key] || (isTestMode(env) ? test : prod));
  const RL = {
    api: { scope: 'me:api:ip', limit: rate(240, 5000, 'RL_ME_IP_LIMIT'), windowMs: 10 * MIN },
    name: { scope: 'me:name:player', limit: rate(20, 500, 'RL_ME_NAME_LIMIT'), windowMs: HOUR },
    avatar: { scope: 'me:avatar:player', limit: rate(60, 500, 'RL_ME_AVATAR_LIMIT'), windowMs: HOUR },
    shop: { scope: 'me:shop:player', limit: rate(60, 500, 'RL_ME_SHOP_LIMIT'), windowMs: HOUR },
    delete: { scope: 'me:delete:player', limit: rate(5, 100, 'RL_ME_DELETE_LIMIT'), windowMs: HOUR },
    publicIp: { scope: 'players:public:ip', limit: rate(120, 5000, 'RL_PUBLIC_PROFILE_IP_LIMIT'), windowMs: 10 * MIN },
  };

  /** The signed-in player, from the cookie. Anonymous legacy sessions and sessions without an account are refused. */
  async function requireUser(req) {
    await limit([{ ...RL.api, key: requestIp(req) }]);
    const token = readSessionToken(req);
    const info = token ? await dbAuth.sessionInfo(token) : null;
    if (!info || !info.authenticated || !info.player) throw new AuthError('Please log in.', 401);
    return { id: info.player.id, token };
  }
  const query = (req) => new URL(req.url, 'http://x').searchParams;

  const routes = {
    'GET /api/me/profile': async (req, res) => {
      const u = await requireUser(req);
      await dbPlayers.recordVisit(u.id); // the welcome-back read below must see this visit's write
      const [tallies, profile, stats, progress, welcomeBack, games] = await inOrder([() => getTallies(u.id), () => dbAccount.getOwnProfile(u.id), () => dbMatches.getPlayerProfile(u.id), () => dbMatches.getProgress(u.id), () => dbWelcome.getWelcomeBack(u.id), () => dbMatches.gamesFinishedSince(u.id, dailyGoal.WINDOW_HOURS)]);
      const fullStats = { ...stats, progress, today: dailyGoal.goalState(games) };
      sendJson(res, 200, { ok: true, profile, stats: fullStats, achievements: achievementsFor({ ...fullStats, tallies }), welcomeBack });
    },

    // The skill-rating board for one game: lifetime, this UTC month, or the rating gained in the last 7 days (scope=week). Public and read-only, opted-in people only, and
    // `enabled` is false while the ratings are off (the page then shows nothing).
    'GET /api/ratings/board': async (req, res) => {
      await limit([{ ...RL.api, key: requestIp(req) }]);
      const game = query(req).get('game') || '';
      if (!/^[a-z0-9-]{1,40}$/.test(game)) throw new AuthError('Choose a game.', 400);
      const scopeQ = query(req).get('scope');
      const week = scopeQ === 'week';
      const month = scopeQ === 'month';
      const best = scopeQ === 'best'; // the highest rating ever reached, as on the game-over card
      const enabled = dbRatings.liveEnabled();
      const scope = month ? monthKey(new Date()) : 'lifetime';
      const board = enabled ? (week ? await dbRatings.ratingWeekBoard({ gameId: game }) : best ? await dbRatings.ratingBestBoard({ gameId: game }) : await dbRatings.ratingBoard({ gameId: game, scope })) : [];
      // A signed-in player also gets their own row, so they can see their rating when they are not on the boards.
      let me = null;
      const token = enabled ? readSessionToken(req) : null;
      const info = token ? await dbAuth.sessionInfo(token) : null;
      if (info && info.authenticated && info.player) me = best ? await dbRatings.ratingOwnBest({ playerId: info.player.id, gameId: game }) : await dbRatings.ratingOwn({ playerId: info.player.id, gameId: game, scope });
      sendJson(res, 200, { ok: true, enabled, game, scope: week ? 'week' : month ? 'month' : best ? 'best' : 'lifetime', board, me });
    },

    // The signed-in player's own solo Sudoku ratings, one per difficulty (scopes solo-easy, solo-medium, solo-hard). Read-only;
    // a null entry means no solo game of that difficulty is rated yet.
    'GET /api/ratings/solo': async (req, res) => {
      await limit([{ ...RL.api, key: requestIp(req) }]);
      // signed in or not is answered whatever the ratings flag says, so the table can hide the rating when it is off
      const enabled = dbRatings.liveEnabled();
      const token = readSessionToken(req);
      const info = token ? await dbAuth.sessionInfo(token) : null;
      if (!info || !info.authenticated || !info.player) throw new AuthError('Sign in to see your solo rating.', 401);
      // the rebuild for the game that just ended may still be running: answer with its result, not the one before
      if (enabled) await dbRatings.ratingsSettled().catch(() => false);
      const ratings = {};
      for (const d of ['easy', 'medium', 'hard']) {
        ratings[d] = enabled ? await dbRatings.ratingOwn({ playerId: info.player.id, gameId: 'sudoku', scope: `solo-${d}` }) : null;
      }
      sendJson(res, 200, { ok: true, enabled, ratings });
    },

    // Turns the player's own weekly board entry on or off (off by default).
    'POST /api/me/leaderboard': async (req, res) => {
      const u = await requireUser(req);
      await limit([{ ...RL.name, key: u.id }]);
      const body = await readJsonBody(req);
      if (typeof (body && body.optIn) !== 'boolean') throw new AuthError('Say whether to show you on the boards.', 400);
      sendJson(res, 200, { ok: true, optIn: await dbAccount.setLeaderboardOptIn(u.id, body.optIn) });
    },

    'POST /api/me/release-seen': async (req, res) => {
      const u = await requireUser(req);
      const body = await readJsonBody(req);
      const version = body && body.version;
      if (typeof version !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(version)) throw new AuthError('Say which release was seen.', 400);
      await dbAccount.markReleaseSeen(u.id, version);
      sendJson(res, 200, { ok: true });
    },

    'POST /api/me/welcome-seen': async (req, res) => {
      const u = await requireUser(req);
      await dbAccount.markWelcomed(u.id);
      sendJson(res, 200, { ok: true });
    },

    'POST /api/me/display-name': async (req, res) => {
      const u = await requireUser(req);
      await limit([{ ...RL.name, key: u.id }]);
      const body = await readJsonBody(req);
      const out = await dbAccount.updateDisplayName(u.id, body.displayName);
      onProfileChanged({ playerId: u.id, displayName: out.displayName });
      sendJson(res, 200, { ok: true, displayName: out.displayName });
    },

    'POST /api/me/country': async (req, res) => {
      const u = await requireUser(req);
      await limit([{ ...RL.name, key: u.id }]);
      const body = await readJsonBody(req);
      sendJson(res, 200, { ok: true, ...(await dbAccount.updateCountry(u.id, body && body.country)) });
    },

    'POST /api/me/avatar': async (req, res) => {
      const u = await requireUser(req);
      await limit([{ ...RL.avatar, key: u.id }]);
      const body = await readJsonBody(req);
      const pick = body && body.avatar;
      const out = SPECIAL.includes(pick) ? { avatar: (await dbWallet.equipItem(u.id, 'char', pick)).id } : await dbAccount.updateAvatar(u.id, pick, avatars); // a special character has to be owned
      onProfileChanged({ playerId: u.id, avatar: out.avatar });
      sendJson(res, 200, { ok: true, avatar: out.avatar });
    },

    // Coins and hats (registered accounts). The balance is derived from an append-only ledger; buying and wearing are checked here.
    'GET /api/me/shop': async (req, res) => {
      const u = await requireUser(req);
      // badges that are earned pay their coins once; the server works the badges out from the record, the client says nothing about them
      let earnedBadges = [];
      try {
        const [stats, progress, tallies] = await inOrder([() => dbMatches.getPlayerProfile(u.id), () => dbMatches.getProgress(u.id), () => getTallies(u.id)]);
        earnedBadges = achievementsFor({ ...stats, progress, tallies }).filter((b) => b.earned).map((b) => b.id);
      } catch { /* the shop opens without the badge payout; the next visit tries again */ }
      sendJson(res, 200, { ok: true, ...(await dbWallet.shopState(u.id, { earnedBadges })) });
    },
    'POST /api/me/shop/buy': async (req, res) => {
      const u = await requireUser(req);
      await limit([{ ...RL.shop, key: u.id }]);
      const body = await readJsonBody(req);
      sendJson(res, 200, { ok: true, ...(await dbWallet.buyItem(u.id, body && (body.item !== undefined ? body.item : body.hat))) });
    },
    'POST /api/me/shop/equip': async (req, res) => {
      const u = await requireUser(req);
      await limit([{ ...RL.shop, key: u.id }]);
      const body = await readJsonBody(req);
      const kind = body && typeof body.kind === 'string' ? body.kind : 'hat';
      const out = await dbWallet.equipItem(u.id, kind, body ? (body.id !== undefined ? body.id : body.hat) : null);
      if (kind === 'hat' || kind === 'outfit' || kind === 'move') onProfileChanged({ playerId: u.id, [kind]: out.id });
      else if (kind === 'char') onProfileChanged({ playerId: u.id, avatar: out.id }); // only what the doll wears is shown to other players
      sendJson(res, 200, { ok: true, kind, id: out.id, hat: kind === 'hat' ? out.id : undefined });
    },

    'GET /api/me/history': async (req, res) => {
      const u = await requireUser(req);
      const q = query(req);
      sendJson(res, 200, { ok: true, ...(await dbAccount.getHistory(u.id, { page: q.get('page'), game: q.get('game') })) });
    },

    'GET /api/me/recent': async (req, res) => {
      const u = await requireUser(req);
      // only tables that still exist on this server are returned; the stale rows are deleted, so the list never fills with dead codes
      const all = await dbAccount.listRecentTables(u.id);
      const live = all.filter((t) => tableStatus(t.code));
      if (live.length !== all.length) await dbAccount.forgetRecentTables(u.id, all.filter((t) => !tableStatus(t.code)).map((t) => t.code));
      sendJson(res, 200, { ok: true, tables: live.map((t) => ({ ...t, status: tableStatus(t.code) })) });
    },

    'POST /api/me/recent/clear': async (req, res) => {
      const u = await requireUser(req);
      await dbAccount.clearRecentTables(u.id);
      sendJson(res, 200, { ok: true });
    },

    'POST /api/me/delete-account': async (req, res) => {
      const u = await requireUser(req);
      await limit([{ ...RL.delete, key: u.id }]);
      const body = await readJsonBody(req);
      let out;
      if (typeof body.credential === 'string' && body.credential) {
        // Google-only accounts have no password: a fresh Google sign-in (same token check as sign-in, bound to this browser) confirms it
        if (!verifyGoogle) throw new AuthError('Sign in with Google is not available.', 404);
        out = await dbAccount.deleteAccountWithGoogle(u.id, await verifyGoogle(req, body.credential, { maxAgeSeconds: DELETE_CONFIRM_MAX_AGE_S }));
      } else if (body.google === true) {
        // the same, confirmed on Google's own page (GET /api/auth/google/start?mode=delete): the only way inside the Android app
        const claims = googleConfirmed(req, u.id);
        if (!claims) throw new AuthError('Google’s confirmation has expired. Confirm with Google again.', 401);
        out = await dbAccount.deleteAccountWithGoogle(u.id, claims);
      } else {
        out = await dbAccount.deleteAccount(u.id, body.password);
      }
      await onAccountDeleted({ playerId: u.id }); // closes open sockets, forgets the player and waits for the stored public chat copy
      addCookie(res, clearedSessionCookie());
      sendJson(res, 200, { ok: true, matchesKept: out.matchesKept, message: 'Your account has been deleted.' });
    },

    'GET /api/players/:username': async (req, res) => {
      await limit([{ ...RL.publicIp, key: requestIp(req) }]);
      // a signed-in viewer (if any) is told whether they have blocked this player or been blocked by them: the profile is shown as blocked
      const token = readSessionToken(req);
      const info = token ? await dbAuth.sessionInfo(token) : null;
      const viewerId = info && info.authenticated && info.player ? info.player.id : null;
      if (info && info.authenticated && info.player && info.player.is_anonymous && !require('./guestFeatures').allowed('profiles')) { // account-only unless the owner opened profiles to guests
        return sendJson(res, 403, { ok: false, code: 'guest_locked', feature: 'profiles', error: 'Create a free account to see player profiles.' });
      }
      const profile = await dbAccount.getPublicProfile(req.routeParam, { viewerId });
      if (!profile) throw new AuthError('No such player.', 404);
      sendJson(res, 200, { ok: true, profile });
    },
  };
  // Kill switch (lib/siteSwitches.js): the public ratings board and solo ratings can be paused in the console.
  const siteSwitches = require('./siteSwitches');
  for (const k of ['GET /api/ratings/board', 'GET /api/ratings/solo']) routes[k] = siteSwitches.guard('leaderboards', routes[k]);
  return routes;
}

module.exports = { createAccountRoutes };
