'use strict';
/**
 * A player's progress from stored match rows, and the XP each finished match gave. Pure: no database.
 * Rules are in docs/PROGRESS_LEVELS.md.
 *
 * Two kinds of XP, kept apart everywhere they are shown:
 *  - ACCOUNT XP (overall progress): 1 XP per full minute of active play. It drives the one overall level.
 *  - GAME XP (per game): the skill points of that game (lib/gameSkill.js), summed. There are no levels per game.
 *
 * `rows` are the participant rows of every match the player took part in (all participants of each match, because a
 * game's points compare players with each other): { matchId, gameId, seat, playerId, score, place, isWinner, isDraw,
 * isBot, leftEarly, forfeit, secondsPlayed }, oldest match first. `playerId` is the account id or null.
 */
const { gameSkillPoints, ruleKindOf } = require('./gameSkill');
const { timeXp, levelProgress } = require('./xp');

// a seat number is the key: bots and deleted accounts have no id, and two people never share a seat
const seatKey = (r) => 's' + r.seat;

/** The game points of every ranked seat in one match, keyed by seat key. Unranked seats (bots, unpenalised leaves) are absent. */
function pointsOfMatch(gameId, participants) {
  return gameSkillPoints(gameId, participants.map((r) => ({
    playerId: seatKey(r), score: r.score, place: r.place, isWinner: r.isWinner, isDraw: r.isDraw, isBot: r.isBot, leftEarly: r.leftEarly, forfeit: r.forfeit,
  })));
}

const ZERO = () => ({ seconds: 0, xp: 0, leaves: 0, ranked: 0 });

/**
 * Per account and per game, what its matches gave: Map playerId -> Map gameId -> { seconds, xp, leaves, ranked }. `ranked`
 * counts the matches the player's points count in (an unpenalised leave does not), `leaves` the penalised leaves, and
 * `xp` the account XP of those matches. Bots and rows with no account are not counted. Each match adds its XP on its own
 * (timeXp floors per match), so the totals can be added to the totals of purged matches (db/retention.js) without a change.
 * Used by the live progress (computeProgress) and by the purge, so both count the same way.
 */
function progressTotalsByPlayerGame(rows) {
  const byMatch = new Map();
  for (const r of rows) {
    if (!byMatch.has(r.matchId)) byMatch.set(r.matchId, []);
    byMatch.get(r.matchId).push(r);
  }
  const out = new Map();
  for (const list of byMatch.values()) {
    let pts = null; // the match's points, worked out once and only when a player from it is counted
    for (const mine of list) {
      if (mine.isBot || !mine.playerId) continue;
      if (!pts) pts = pointsOfMatch(mine.gameId, list);
      if (!out.has(mine.playerId)) out.set(mine.playerId, new Map());
      const games = out.get(mine.playerId);
      if (!games.has(mine.gameId)) games.set(mine.gameId, ZERO());
      const t = games.get(mine.gameId);
      t.seconds += Number(mine.secondsPlayed) || 0;
      t.xp += timeXp(mine.secondsPlayed);
      if (mine.forfeit) t.leaves += 1;
      // an unpenalised leave is not ranked: it is not a game played (its time above still counts)
      if (seatKey(mine) in pts) t.ranked += 1;
    }
  }
  return out;
}

/**
 * The progress object for one account. `archived` is the account's purged-match totals, one entry per game: { gameId,
 * seconds, xp, leaves, ranked } (from player_match_archive, keyed matches only). Added to the totals of the stored matches.
 */
function computeProgress(rows, playerId, archived = []) {
  const live = progressTotalsByPlayerGame(rows).get(playerId) || new Map();
  const total = ZERO();
  const games = {};
  const add = (gameId, t) => {
    total.seconds += Number(t.seconds) || 0;
    total.xp += Number(t.xp) || 0;
    total.leaves += Number(t.leaves) || 0;
    const ranked = Number(t.ranked) || 0;
    if (ranked > 0) {
      const g = (games[gameId] = games[gameId] || { played: 0, rule: ruleKindOf(gameId) });
      g.played += ranked;
    }
  };
  for (const [gameId, t] of live) add(gameId, t);
  for (const a of archived || []) add(a.gameId, a);
  return {
    account: { ...levelProgress(total.xp), minutes: Math.floor(total.seconds / 60) },
    games,
    penalisedLeaves: total.leaves,
  };
}

/**
 * The XP one finished match gave each seat, from its record (the same rules as computeProgress, so what a game-over
 * screen shows is what is stored). Returns one entry per participant in the record, in seat order:
 *   { seat, isBot, saved, minutes, timeXp, penalised }
 * `saved` is true only for a seat whose player is in `registeredIds` (the signed-in accounts at the table when the game
 * ended); guests and bots are shown but not kept. An id's shape does not prove an account: anonymous players also have ids.
 * Bots earn no time. Per-game points are not returned: they are no longer part of the API.
 */
function matchXpOf(record, registeredIds = new Set()) {
  const parts = (record && record.participants) || [];
  return parts
    .map((r) => ({
      seat: r.seat,
      isBot: Boolean(r.isBot),
      saved: Boolean(r.playerId) && !r.isBot && registeredIds.has(r.playerId),
      minutes: r.isBot ? 0 : Math.floor((Number(r.secondsPlayed) || 0) / 60),
      timeXp: r.isBot ? 0 : timeXp(r.secondsPlayed),
      penalised: Boolean(r.forfeit),
    }))
    .sort((a, b) => a.seat - b.seat);
}

module.exports = { computeProgress, progressTotalsByPlayerGame, matchXpOf };
