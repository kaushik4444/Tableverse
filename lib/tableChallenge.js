'use strict';
/**
 * The weekly table challenge: friends form a team, and the games they finish together count towards one shared goal. When the goal is
 * reached, everybody on the team who played their part gets the same coins. The goal changes every Monday (UTC) and is the same for all.
 */
const DAY = 24 * 60 * 60 * 1000;
const TEAM_COINS = 60;   // for each member, once a week, outside the daily cap on game coins
const TEAM_MAX = 8;      // members and open invitations together
const MIN_PLAYED = 2;    // counted games a member needs for a share of the reward

// metric: what is counted over the team's games of the week. games: every game; kinds: different games; days: different UTC days
const GOALS = [
  { id: 'games-10', metric: 'games', target: 10, title: 'Ten games together', text: 'Finish 10 games with somebody from your team at the table.' },
  { id: 'kinds-5', metric: 'kinds', target: 5, title: 'Five different games', text: 'Finish 5 different games with somebody from your team at the table.' },
  { id: 'days-4', metric: 'days', target: 4, title: 'Four days in a week', text: 'Finish a game with somebody from your team on 4 different days.' },
  { id: 'games-14', metric: 'games', target: 14, title: 'Two a day', text: 'Finish 14 games with somebody from your team at the table.' },
  { id: 'kinds-7', metric: 'kinds', target: 7, title: 'Seven different games', text: 'Finish 7 different games with somebody from your team at the table.' },
  { id: 'days-5', metric: 'days', target: 5, title: 'Five days in a week', text: 'Finish a game with somebody from your team on 5 different days.' },
];
const GOAL_BY_ID = new Map(GOALS.map((g) => [g.id, g]));

/** The Monday of the week a moment falls in, as YYYY-MM-DD (UTC). */
function weekOf(now = Date.now()) {
  const d = new Date(now), back = (d.getUTCDay() + 6) % 7;
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - back * DAY).toISOString().slice(0, 10);
}
const weekEnds = (week) => new Date(Date.parse(`${week}T00:00:00Z`) + 7 * DAY).toISOString();
/** The goal of a week: they take turns, counted in weeks since a fixed Monday. */
const goalOf = (week) => GOALS[(((Math.round(Date.parse(`${week}T00:00:00Z`) / DAY) + 3) / 7) % GOALS.length + GOALS.length) % GOALS.length];

/** How far a team is, from its rows of { game_id, day, games }. Never above the target. */
function progressOf(goal, rows) {
  const n = goal.metric === 'games' ? rows.reduce((s, r) => s + r.games, 0) : new Set(rows.map((r) => (goal.metric === 'kinds' ? r.game_id : String(r.day)))).size;
  return Math.min(goal.target, n);
}

module.exports = { TEAM_COINS, TEAM_MAX, MIN_PLAYED, GOALS, GOAL_BY_ID, weekOf, weekEnds, goalOf, progressOf };
