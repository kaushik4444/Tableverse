'use strict';
/**
 * Badges on the player's own profile. Worked out on every request from numbers the server already has (games, wins, best win streak,
 * which games, level, and the small tallies of db/tallies.js): no badge is stored, so a badge can never be out of step with the record, and nothing new is public.
 * Each badge: { id, name, text, group, earned, have, need } where have is capped at need.
 */
const { GAME_GROUPS } = require('./gameGroups');
const seasons = require('./seasons');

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
  { id: 'games-kinds-30', coins: 60, group: 'Exploring', name: 'Every table', text: 'Play 24 different games', stat: 'kinds', need: 24 }, // the id keeps its first number: it is the ledger's key
  { id: 'cards-10', coins: 40, group: 'Exploring', name: 'Card shark', text: 'Win 10 card games', stat: 'cardWins', need: 10 },
  { id: 'boards-10', coins: 40, group: 'Exploring', name: 'Board brain', text: 'Win 10 board games', stat: 'boardWins', need: 10 },
  { id: 'quick-10', coins: 40, group: 'Exploring', name: 'Quick draw', text: 'Win 10 quick games', stat: 'quickWins', need: 10 },
  { id: 'kinds-won-5', coins: 30, group: 'Exploring', name: 'All-rounder', text: 'Win 5 different games', stat: 'kindsWon', need: 5 },
  { id: 'kinds-won-12', coins: 60, group: 'Exploring', name: 'Jack of all tables', text: 'Win 12 different games', stat: 'kindsWon', need: 12 },
  { id: 'host-1', coins: 10, group: 'Together', name: 'Open house', text: 'Host a game for others', stat: 'hosted', need: 1 },
  { id: 'host-25', coins: 50, group: 'Together', name: 'Keeper of the keys', text: 'Host 25 games for others', stat: 'hosted', need: 25 },
  { id: 'friends-1', coins: 10, group: 'Together', name: 'Better together', text: 'Finish a game with a friend', stat: 'withFriends', need: 1 },
  { id: 'friends-25', coins: 50, group: 'Together', name: 'The usual crowd', text: 'Finish 25 games with friends', stat: 'withFriends', need: 25 },
  { id: 'friends-100', coins: 100, group: 'Together', name: 'Old friends', text: 'Finish 100 games with friends', stat: 'withFriends', need: 100 },
  { id: 'cup-1', coins: 40, group: 'Together', name: 'Cup winner', text: 'Win a cup', stat: 'cupsWon', need: 1 },
  { id: 'cup-5', coins: 80, group: 'Together', name: 'Full cabinet', text: 'Win 5 cups', stat: 'cupsWon', need: 5 },
  { id: 'goal-3', coins: 20, group: 'Daily', name: 'Three in a row', text: 'Meet the daily goal 3 days running', stat: 'goalBest', need: 3 },
  { id: 'goal-7', coins: 50, group: 'Daily', name: 'Full week', text: 'Meet the daily goal 7 days running', stat: 'goalBest', need: 7 },
  { id: 'goal-30', coins: 100, group: 'Daily', name: 'Creature of habit', text: 'Meet the daily goal 30 days running', stat: 'goalBest', need: 30 },
  { id: 'spot-1', coins: 10, group: 'Daily', name: 'Dish of the day', text: 'Finish a game of the day with others', stat: 'gameDays', need: 1 },
  { id: 'spot-20', coins: 60, group: 'Daily', name: 'Whatever is on', text: 'Finish 20 games of the day', stat: 'gameDays', need: 20 },
  { id: 'daily-1', coins: 10, group: 'Daily', name: 'First grid', text: 'Solve a daily puzzle', stat: 'puzzles', need: 1 },
  { id: 'daily-7', coins: 50, group: 'Daily', name: 'Seven grids', text: 'Solve the daily puzzle 7 days running', stat: 'puzzleBest', need: 7 },
  { id: 'daily-30', coins: 80, group: 'Daily', name: 'Sharp pencil', text: 'Solve 30 daily puzzles', stat: 'puzzles', need: 30 },
  { id: 'seasons-3', coins: 40, group: 'Seasons', name: 'Three months', text: 'Earn the badge of 3 different months', stat: 'months', need: 3 },
  { id: 'seasons-12', coins: 100, group: 'Seasons', name: 'All year round', text: 'Earn the badge of 12 different months', stat: 'months', need: 12 },
];

const num = (v) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Math.floor(Number(v)) : 0);

/** @param stats the object GET /api/me/profile builds: { played, wins, perGame:[{gameId, played}], streak:{best}, progress:{account:{level}} } */
function achievementsFor(stats) {
  const s = stats || {}, t = s.tallies || {};
  const games = Array.isArray(s.perGame) ? s.perGame.filter(Boolean) : [];
  const winsIn = (ids) => games.reduce((n, g) => n + (ids.includes(g.gameId) ? num(g.wins) : 0), 0);
  const have = {
    played: num(s.played),
    wins: num(s.wins),
    bestStreak: num(s.streak && s.streak.best),
    kinds: games.filter((g) => num(g.played) > 0).length,
    kindsWon: games.filter((g) => num(g.wins) > 0).length,
    cardWins: winsIn(GAME_GROUPS.cards), boardWins: winsIn(GAME_GROUPS.boards), quickWins: winsIn(GAME_GROUPS.quick),
    hosted: num(t.hosted), withFriends: num(t.withFriends), goalBest: num(t.goalBest), cupsWon: num(t.cupsWon),
    gameDays: num(t.gameDays), puzzles: num(t.puzzles), puzzleBest: num(t.puzzleBest),
    months: (Array.isArray(t.seasons) ? t.seasons : []).filter((m) => num(m.games) >= seasons.NEED).length,
    level: Math.max(1, num(s.progress && s.progress.account && s.progress.account.level)),
  };
  const list = DEFS.map((d) => ({ id: d.id, coins: d.coins, name: d.name, text: d.text, group: d.group, earned: have[d.stat] >= d.need, have: Math.min(have[d.stat], d.need), need: d.need }));
  // the badges of months: every one that was earned, and this month's on its way
  const months = Array.isArray(t.seasons) ? t.seasons : [], now = t.season;
  for (const m of months) {
    const b = seasons.badgeOf(m.season), games = num(m.games);
    if (b && (games >= b.need || m.season === now)) list.push({ id: b.id, art: b.art, coins: b.coins, name: b.name, text: b.text, group: b.group, earned: games >= b.need, have: Math.min(games, b.need), need: b.need });
  }
  return list;
}
const DEF_BY_ID = new Map(DEFS.map((d) => [d.id, d]));
/** The definition of any badge, a season's included; undefined for an unknown id. */
const defOf = (id) => DEF_BY_ID.get(id) || (/^season-/.test(id) ? seasons.badgeOf(id) || undefined : undefined);

module.exports = { achievementsFor, defOf, DEFS };
