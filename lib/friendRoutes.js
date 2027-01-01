'use strict';
const dbAuth = require('../db/auth');
const { isTestMode } = require('./debugTokens');
const dbFriends = require('../db/friends');
const dbChallenge = require('../db/tableChallenge');
const dbInvites = require('../db/invites');
const { AuthError } = dbAuth;
const MIN = 60 * 1000;
const HOUR = 60 * MIN;

function createFriendRoutes({ env, debugTokens, ctx }) {
  const { limit, requestIp, readSessionToken, sendJson, readJsonBody, onEvent = () => {}, track = () => {}, payInvites = async () => {}, validateRoomInvite = async () => false } = ctx;
  const rate = (prod, test, key) => Number(env[key] || (isTestMode(env) ? test : prod));
  const RL = {
    api: { scope: 'friends:api:ip', limit: rate(240, 5000, 'RL_FRIENDS_API_IP_LIMIT'), windowMs: 10 * MIN },
    userApi: { scope: 'friends:api:player', limit: rate(240, 5000, 'RL_FRIENDS_API_PLAYER_LIMIT'), windowMs: 10 * MIN },
    search: { scope: 'friends:search:player', limit: rate(30, 500, 'RL_FRIENDS_SEARCH_LIMIT'), windowMs: HOUR },
    create: { scope: 'friends:create:player', limit: rate(20, 300, 'RL_FRIENDS_CREATE_LIMIT'), windowMs: HOUR },
    invite: { scope: 'friends:invite:player', limit: rate(20, 300, 'RL_INVITATION_CREATE_LIMIT'), windowMs: HOUR },
  };
  async function requireUser(req) {
    await limit([{ ...RL.api, key: requestIp(req) }]);
    const token = readSessionToken(req);
    const info = token ? await dbAuth.sessionInfo(token) : null;
    if (info && info.authenticated && info.player && info.player.is_anonymous) {
      // guests have no username, so friends are for accounts only: the account reminder opens (code guest_locked)
      throw Object.assign(new AuthError('Create a free account to use friends.', 403), { code: 'guest_locked', feature: 'friends' });
    }
    if (!info || !info.authenticated || !info.player) throw new AuthError('Please log in.', 401);
    await limit([{ ...RL.userApi, key: info.player.id }]);
    return { id: info.player.id, name: info.player.display_name || info.player.username }; // the name is shown to a friend who was waiting
  }
  async function body(req) {
    const value = await readJsonBody(req);
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new AuthError('Invalid request.');
    return value;
  }
  async function perPlayer(rule, id) { await limit([{ ...rule, key: id }]); }
  const routes = {
    'GET /api/me/friends/search': async (req, res) => {
      const user = await requireUser(req);
      await perPlayer(RL.search, user.id);
      const query = new URL(req.url, 'http://x').searchParams.get('username');
      sendJson(res, 200, { ok: true, players: await dbFriends.searchPlayers(user.id, query) });
    },
    'GET /api/me/friends': async (req, res) => {
      const user = await requireUser(req);
      sendJson(res, 200, { ok: true, friends: await dbFriends.listFriends(user.id, ctx.presence || new Map()) });
    },
    'GET /api/me/friend-requests': async (req, res) => {
      const user = await requireUser(req);
      const direction = new URL(req.url, 'http://x').searchParams.get('direction') || 'incoming';
      if (!['incoming', 'outgoing'].includes(direction)) throw new AuthError('Invalid request.');
      sendJson(res, 200, { ok: true, requests: await dbFriends.listRequests(user.id, direction) });
    },
    'POST /api/me/friend-requests': async (req, res) => {
      const user = await requireUser(req);
      await perPlayer(RL.create, user.id);
      const data = await body(req);
      if (Object.keys(data).some((k) => k !== 'username') || typeof data.username !== 'string') throw new AuthError('Invalid request.');
      const request = await dbFriends.sendRequest(user.id, data.username);
      if (request.status === 'pending') onEvent({ type: 'friend-request', playerId: request.playerId, fromId: user.id });
      else if (request.status === 'accepted') onEvent({ type: 'friend-accepted', playerId: request.playerId, by: user.name }); // they had asked first: this completes it
      sendJson(res, 201, { ok: true, request });
    },
    'POST /api/me/friend-requests/accept': async (req, res) => {
      const user = await requireUser(req); const data = await body(req);
      if (Object.keys(data).some((k) => k !== 'requestId')) throw new AuthError('Invalid request.');
      const request = await dbFriends.transitionRequest(user.id, data.requestId, 'accept');
      onEvent({ type: 'friend-accepted', playerId: request.playerId, by: user.name });
      sendJson(res, 200, { ok: true, request });
    },
    'POST /api/me/friend-requests/decline': async (req, res) => {
      const user = await requireUser(req); const data = await body(req);
      if (Object.keys(data).some((k) => k !== 'requestId')) throw new AuthError('Invalid request.');
      sendJson(res, 200, { ok: true, request: await dbFriends.transitionRequest(user.id, data.requestId, 'decline') });
    },
    'POST /api/me/friend-requests/cancel': async (req, res) => {
      const user = await requireUser(req); const data = await body(req);
      if (Object.keys(data).some((k) => k !== 'requestId')) throw new AuthError('Invalid request.');
      sendJson(res, 200, { ok: true, request: await dbFriends.transitionRequest(user.id, data.requestId, 'cancel') });
    },
    'POST /api/me/friends/remove': async (req, res) => {
      const user = await requireUser(req); const data = await body(req);
      if (Object.keys(data).some((k) => k !== 'friendId')) throw new AuthError('Invalid request.');
      await dbFriends.removeFriend(user.id, data.friendId);
      onEvent({ type: 'friend-removed', playerId: user.id, friendId: data.friendId }); // the table loses the person who may no longer be there
      sendJson(res, 200, { ok: true });
    },
    'GET /api/me/table-invitations': async (req, res) => {
      const user = await requireUser(req);
      const direction = new URL(req.url, 'http://x').searchParams.get('direction') || 'incoming';
      if (!['incoming', 'outgoing'].includes(direction)) throw new AuthError('Invalid request.');
      sendJson(res, 200, { ok: true, invitations: await dbFriends.listInvitations(user.id, direction) });
    },
    'POST /api/me/table-invitations': async (req, res) => {
      const user = await requireUser(req);
      await perPlayer(RL.invite, user.id);
      const data = await body(req);
      if (Object.keys(data).some((k) => !['username', 'gameId', 'roomCode', 'expiresAt'].includes(k)) || !['username', 'gameId', 'roomCode', 'expiresAt'].every((k) => Object.hasOwn(data, k))) throw new AuthError('Invalid request.');
      const { inserted, ...invitation } = await dbFriends.createInvitation(user.id, data.username, data.gameId, data.roomCode, data.expiresAt, validateRoomInvite);
      if (inserted) track('invite_created', 'friend'); // sending the same invitation again only renews it: not counted twice
      onEvent({ type: 'table-invitation', playerId: invitation.playerId, invitationId: invitation.id, by: user.name, gameId: data.gameId });
      sendJson(res, 201, { ok: true, invitation });
    },
    'POST /api/me/table-invitations/accept': async (req, res) => {
      const user = await requireUser(req); const data = await body(req);
      if (Object.keys(data).some((k) => k !== 'invitationId')) throw new AuthError('Invalid request.');
      const { inviterId, ...accepted } = await dbFriends.transitionInvitation(user.id, data.invitationId, 'accept');
      sendJson(res, 200, { ok: true, invitation: accepted });
    },
    'POST /api/me/table-invitations/decline': async (req, res) => {
      const user = await requireUser(req); const data = await body(req);
      if (Object.keys(data).some((k) => k !== 'invitationId')) throw new AuthError('Invalid request.');
      const { inviterId, ...invitation } = await dbFriends.transitionInvitation(user.id, data.invitationId, 'decline');
      if (inviterId) onEvent({ type: 'invitation-declined', playerId: inviterId, invitationId: invitation.id }); // so the inviter can send it again
      sendJson(res, 200, { ok: true, invitation });
    },
    'POST /api/me/table-invitations/revoke': async (req, res) => {
      const user = await requireUser(req); const data = await body(req);
      if (Object.keys(data).some((k) => k !== 'invitationId')) throw new AuthError('Invalid request.');
      const { inviterId, ...revoked } = await dbFriends.transitionInvitation(user.id, data.invitationId, 'revoke');
      sendJson(res, 200, { ok: true, invitation: revoked });
    },
  };
  // The weekly table challenge. Every write answers with the new state, so the card is right without a second request.
  const challenge = async (res, id) => sendJson(res, 200, { ok: true, challenge: await dbChallenge.challengeState(id) });
  const challengePost = (field, act) => async (req, res) => {
    const user = await requireUser(req); const data = await body(req);
    if (Object.keys(data).some((k) => k !== field)) throw new AuthError('Invalid request.');
    await act(user, data[field]);
    await challenge(res, user.id);
  };
  routes['GET /api/me/challenge'] = async (req, res) => challenge(res, (await requireUser(req)).id);
  routes['POST /api/me/challenge/invite'] = challengePost('usernames', async (user, names) => {
    await perPlayer(RL.invite, user.id);
    for (const playerId of await dbChallenge.invite(user.id, names)) onEvent({ type: 'challenge-invite', playerId, by: user.name });
  });
  routes['POST /api/me/challenge/join'] = challengePost('id', (user, id) => dbChallenge.join(user.id, id));
  routes['POST /api/me/challenge/decline'] = challengePost('id', (user, id) => dbChallenge.decline(user.id, id));
  routes['POST /api/me/challenge/leave'] = challengePost('', (user) => dbChallenge.leave(user.id));
  // Inviting new people: the card, and the note a new account leaves about whose link it came through. What is due is paid on the way.
  routes['GET /api/me/invites'] = async (req, res) => {
    const user = await requireUser(req);
    await payInvites([user.id]);
    sendJson(res, 200, { ok: true, invites: await dbInvites.inviteState(user.id) });
  };
  routes['POST /api/me/invited'] = async (req, res) => {
    const user = await requireUser(req); await perPlayer(RL.create, user.id);
    const data = await body(req);
    if (Object.keys(data).some((k) => k !== 'from')) throw new AuthError('Invalid request.');
    sendJson(res, 200, { ok: true, ...(await dbInvites.link(user.id, data.from)) });
  };
  // Kill switches (lib/siteSwitches.js): the friends list and requests, and table invitations, can be paused in the console.
  const siteSwitches = require('./siteSwitches');
  for (const k of Object.keys(routes)) {
    routes[k] = siteSwitches.guard(/table-invitations/.test(k) ? 'table_invitations' : 'friends', routes[k]);
  }
  return routes;
}

module.exports = { createFriendRoutes };
