'use strict';
/**
 * Badges on the player's own profile. Worked out on every request from numbers the server already has (games, wins, best win streak,
 * how many different games, level): nothing is stored, so a badge can never be out of step with the record, and nothing new is public.
 * Each badge: { id, name, text, group, earned, have, need } where have is capped at need.
 */
const DEFS = [
  { id: 'first-game', coins: 10, group: 'Playing', name: 'Pull up a chair', text: 'Finish your first game', stat: 'played', need: 1 },
  { id: 'games-10', coins: 20, group: 'Playing', name: 'Regular', text: 'Finish 10 games', stat: 'played', need: 10 },
  { id: 'games-50', coins: 40, group: 'Playing', name: 'Table fixture', text: 'Finish 50 games', stat: 'played', need: 50 },
  { id: 'games-200', coins: 100, group: 'Playing', name: 'House legend', text: 'Finish 200 games', stat: 'played', need: 200 },
  { id: 'first-win', coins: 10, group: 'Winning', name: 'First win', text: 'Win a game', stat: 'wins', need: 1 },
  { id: 'wins-10', coins: 20, group: 'Winning', name: 'Hot hand', text: 'Win 10 games', stat: 'wins', need: 10 },
  { id: 'wins-50', coins: 50, group: 'Winning', name: 'Champion', text: 'Win 50 games', stat: 'wins', need: 50 },
  { id: 'streak-3', coins: 20, group: 'Winning', name: 'On a roll', text: 'Win 3 games in a row', stat: 'bestStreak', need: 3 },
  { id: 'streak-5', coins: 40, group: 'Winning', name: 'Unstoppable', text: 'Win 5 games in a row', stat: 'bestStreak', need: 5 },
  { id: 'games-kinds-5', coins: 20, group: 'Exploring', name: 'Curious', text: 'Play 5 different games', stat: 'kinds', need: 5 },
  { id: 'games-kinds-15', coins: 40, group: 'Exploring', name: 'Game night host', text: 'Play 15 different games', stat: 'kinds', need: 15 },
  { id: 'level-5', coins: 20, group: 'Levels', name: 'Level 5', text: 'Reach level 5', stat: 'level', need: 5 },
  { id: 'level-10', coins: 40, group: 'Levels', name: 'Level 10', text: 'Reach level 10', stat: 'level', need: 10 },
  { id: 'level-15', coins: 60, group: 'Levels', name: 'Level 15', text: 'Reach level 15', stat: 'level', need: 15 },
  { id: 'level-20', coins: 80, group: 'Levels', name: 'Level 20', text: 'Reach level 20', stat: 'level', need: 20 },
  { id: 'games-500', coins: 100, group: 'Playing', name: 'Pillar of the table', text: 'Finish 500 games', stat: 'played', need: 500 },
  { id: 'wins-100', coins: 100, group: 'Winning', name: 'Legend', text: 'Win 100 games', stat: 'wins', need: 100 },
  { id: 'streak-10', coins: 80, group: 'Winning', name: 'Nobody beats us', text: 'Win 10 games in a row', stat: 'bestStreak', need: 10 },
  { id: 'games-kinds-30', coins: 60, group: 'Exploring', name: 'Every table', text: 'Play 30 different games', stat: 'kinds', need: 30 },
];

const num = (v) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Math.floor(Number(v)) : 0);

/** @param stats the object GET /api/me/profile builds: { played, wins, perGame:[{gameId, played}], streak:{best}, progress:{account:{level}} } */
function achievementsFor(stats) {
  const s = stats || {};
  const have = {
    played: num(s.played),
    wins: num(s.wins),
    bestStreak: num(s.streak && s.streak.best),
    kinds: Array.isArray(s.perGame) ? s.perGame.filter((g) => g && num(g.played) > 0).length : 0,
    level: Math.max(1, num(s.progress && s.progress.account && s.progress.account.level)),
  };
  return DEFS.map((d) => ({ id: d.id, coins: d.coins, name: d.name, text: d.text, group: d.group, earned: have[d.stat] >= d.need, have: Math.min(have[d.stat], d.need), need: d.need }));
}

module.exports = { achievementsFor, DEFS };
