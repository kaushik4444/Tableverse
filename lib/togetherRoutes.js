'use strict';
/** HTTP routes for the things that bring people back to the table: the daily puzzle. Added to the /api/me routes in lib/authRoutes.js. */
const dbAuth = require('../db/auth');
const dbDaily = require('../db/daily');
const { isTestMode } = require('./debugTokens');
const { AuthError } = dbAuth;
const MIN = 60 * 1000;

function createTogetherRoutes({ env, ctx }) {
  const { limit, requestIp, readSessionToken, sendJson } = ctx;
  const rate = (prod, test, key) => Number(env[key] || (isTestMode(env) ? test : prod));
  const RL = { scope: 'together:api:ip', limit: rate(240, 5000, 'RL_TOGETHER_API_IP_LIMIT'), windowMs: 10 * MIN };

  /** The person behind the session cookie; guests too when `guests` is true. */
  async function requirePlayer(req, { guests = false } = {}) {
    await limit([{ ...RL, key: requestIp(req) }]);
    const token = readSessionToken(req);
    const info = token ? await dbAuth.sessionInfo(token) : null;
    if (!info || !info.authenticated || !info.player) throw new AuthError('Please log in.', 401);
    if (info.player.is_anonymous && !guests) throw Object.assign(new AuthError('Create a free account to use this.', 403), { code: 'guest_locked', feature: 'friends' });
    return { id: info.player.id, name: info.player.display_name || info.player.username };
  }

  return {
    'GET /api/me/daily': async (req, res) => {
      const me = await requirePlayer(req, { guests: true });
      sendJson(res, 200, { ok: true, daily: await dbDaily.dailyState(me.id, { open: Boolean(ctx.dailyOpen && ctx.dailyOpen(me.id)) }) });
    },
  };
}

module.exports = { createTogetherRoutes };
