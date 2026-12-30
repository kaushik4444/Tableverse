'use strict';

const pct = (wins, played) => (played ? Math.round((wins / played) * 1000) / 10 : null); // one decimal, e.g. 45.8

/**
 * Build a player's profile statistics from their finished matches. Pure (no I/O), shared by the in-memory and Postgres stores.
 *
 * rows: one per match the player really played (no bots, no early leavers), NEWEST FIRST:
 *   { gameId, finishedAt (Date|string), isWinner, score, options, seats }
 *
 * metrics(gameId) returns that game's stats description { kind, bestLabel, bestOf(row) } (see games/<id>/index.js).
 * "Best" is only reported where a game defines a number that is comparable between games; raw scores are not
 * (poker stacks depend on the starting chips, a 29 team always ends on the target, Silent Count is co-operative).
 */
function computeProfile(rows, { memberSince = null, recentCount = 10, metrics = () => null, streak: streakIn = null, recent: recentIn = null, lastPlayed: lastIn = null, archivedBest = null } = {}) {
  // A row may stand for several identical results (`n`, default 1): the Postgres store sends SQL aggregates, not every game.
  const weight = (r) => (Number.isInteger(r.n) && r.n > 0 ? r.n : 1);
  const played = rows.reduce((a, r) => a + weight(r), 0);
  // a solo run with no winner (lib/unscoredRuns.js) is neither a win nor a draw, even if the stored flag says so
  const wins = rows.reduce((a, r) => a + (r.isWinner && !r.unscored ? weight(r) : 0), 0);
  const draws = rows.reduce((a, r) => a + (r.isDraw && !r.unscored ? weight(r) : 0), 0);
  // ... and it is neither a loss, so it is taken out of the loss count and the win-rate denominator
  const unscored = rows.reduce((a, r) => a + (r.unscored ? weight(r) : 0), 0);

  const byGame = new Map();
  for (const r of rows) {
    const meta = metrics(r.gameId);
    const g = byGame.get(r.gameId) || { gameId: r.gameId, kind: (meta && meta.kind) || 'solo', played: 0, wins: 0, draws: 0, best: null, bestLabel: (meta && meta.bestLabel) || null, formatBest: meta && meta.formatBest };
    g.played += weight(r);
    if (r.unscored) g.unscored = (g.unscored || 0) + weight(r);
    else if (r.isWinner) g.wins += weight(r);
    if (!r.unscored && r.isDraw) g.draws += weight(r);
    // an archived row (db/retention.js) has no score to rate: its best comes from archivedBest, computed when it was archived
    const v = !r.archived && meta && typeof meta.bestOf === 'function' ? meta.bestOf(r) : null;
    if (Number.isFinite(v) && (g.best === null || v > g.best)) g.best = v;
    byGame.set(r.gameId, g);
  }
  if (archivedBest) for (const [gameId, v] of archivedBest) { const g = byGame.get(gameId); if (g && Number.isFinite(v) && (g.best === null || v > g.best)) g.best = v; }
  const perGame = [...byGame.values()]
    .map(({ formatBest, unscored: u, ...g }) => ({ ...g, bestText: g.best === null ? null : formatBest ? formatBest(g.best) : String(g.best), losses: g.played - g.wins - g.draws - (u || 0), winRate: pct(g.wins, g.played - (u || 0)) }))
    .sort((a, b) => b.played - a.played || b.wins - a.wins || a.gameId.localeCompare(b.gameId));

  // streaks of consecutive wins; rows are newest first (SQL stores pass them in, already worked out over every game)
  const scored = rows.filter((r) => !r.unscored); // an unscored run neither breaks nor extends a streak
  let current = 0;
  for (const r of scored) {
    if (!r.isWinner) break;
    current++;
  }
  let best = 0;
  let run = 0;
  for (const r of scored) {
    run = r.isWinner ? run + 1 : 0;
    if (run > best) best = run;
  }

  const iso = (d) => (d ? new Date(d).toISOString() : null);
  return {
    played,
    wins,
    draws,
    losses: played - wins - draws - unscored,
    winRate: pct(wins, played - unscored),
    favouriteGame: perGame.length ? perGame[0].gameId : null, // most played; ties go to more wins
    perGame,
    streak: streakIn || { current, best },
    recent: (recentIn || rows.slice(0, recentCount)).map((r) => ({ gameId: r.gameId, finishedAt: iso(r.finishedAt), won: Boolean(r.isWinner) && !r.unscored, draw: Boolean(r.isDraw) && !r.unscored, unscored: Boolean(r.unscored), score: Number.isFinite(r.score) ? r.score : null })),
    lastPlayed: lastIn ? iso(lastIn) : rows.length && rows[0].finishedAt ? iso(rows[0].finishedAt) : null,
    memberSince: iso(memberSince),
  };
}

module.exports = { computeProfile };
