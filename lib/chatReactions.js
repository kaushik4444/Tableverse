'use strict';
/**
 * Reactions on table chat messages. A player taps an emoji under a message to react; tapping it again takes it back.
 *
 *  - Only the fixed REACTIONS list is accepted (the server checks every emoji; a client cannot invent one).
 *  - Each player has at most one reaction per emoji per message.
 *  - The server keeps who reacted (in message.reactions, as a set of ids), but nothing sent to a player includes an id:
 *    a viewer gets a count per emoji and whether they reacted themselves.
 *  - Reactions from people a viewer has blocked are left out of that viewer's counts, the same as their messages.
 *
 * Pure: no sockets, no clock. server.js decides who may react and sends the result.
 */
const REACTIONS = ['👍', '😂', '😮', '🔥', '👏', '😢'];

const isReaction = (e) => typeof e === 'string' && REACTIONS.includes(e);

/** Turns this player's reaction on a message on or off. Returns true when the message changed (false for a bad emoji). */
function toggle(message, playerId, e) {
  if (!message || !isReaction(e) || typeof playerId !== 'string') return false;
  if (!message.reactions) message.reactions = {};
  const ids = message.reactions[e] || (message.reactions[e] = new Set());
  if (ids.has(playerId)) ids.delete(playerId);
  else ids.add(playerId);
  if (!ids.size) delete message.reactions[e];
  return true;
}

/**
 * What one viewer may see of a message's reactions: [{ e, n, mine }] in the fixed REACTIONS order, only the ones with a count.
 * Never includes a player id.
 */
function viewOf(message, viewerId, blockedIds) {
  if (!message || !message.reactions) return [];
  return REACTIONS.filter((e) => message.reactions[e]).map((e) => {
    const ids = [...message.reactions[e]].filter((id) => !(blockedIds && blockedIds.has(id)));
    return { e, n: ids.length, mine: ids.includes(viewerId) };
  }).filter((r) => r.n > 0);
}

module.exports = { REACTIONS, isReaction, toggle, viewOf };
