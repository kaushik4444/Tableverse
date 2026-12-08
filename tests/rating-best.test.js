'use strict';
// The game-over card's "Best" column: ratingsForMatch takes the highest lifetime rating a player has reached in the game
// from the rating ledger. This test swaps the database pool for a fake one, so it runs without Postgres.
const assert = require('node:assert/strict');
const path = require('node:path');

const poolPath = path.join(__dirname, '..', 'db', 'pool.js');
const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const C = '33333333-3333-4333-8333-333333333333';

async function run() {
  const rows = { match: null, events: [], current: [], best: [] };
  const fake = {
    query: async (sql) => {
      if (sql.includes('FROM matches')) return { rows: rows.match ? [rows.match] : [] };
      if (sql.includes('FROM rating_events WHERE match_id')) return { rows: rows.events };
      if (sql.includes('FROM player_ratings')) return { rows: rows.current };
      if (sql.includes('MAX(rating_after)')) return { rows: rows.best };
      throw new Error('unexpected query: ' + sql.slice(0, 80));
    },
  };
  require.cache[poolPath] = { id: poolPath, filename: poolPath, loaded: true, exports: fake };
  const ratings = require(path.join(__dirname, '..', 'db', 'ratings.js'));

  rows.match = { id: 'm1', rated: true, unrated_reason: null, month: '2026-12' };
  rows.events = [{ player_id: A, scope: 'lifetime', delta: 18 }, { player_id: A, scope: '2026-12', delta: 22 }, { player_id: B, scope: 'lifetime', delta: -11 }];
  rows.current = [
    { player_id: A, scope: 'lifetime', rating: 1244 }, { player_id: A, scope: '2026-12', rating: 1268 },
    { player_id: B, scope: 'lifetime', rating: 1152 }, { player_id: B, scope: '2026-12', rating: 1131 },
  ];
  // A once reached 1290 and has since dropped to 1244: the best is 1290. B is at their best now (1152 > every earlier value).
  rows.best = [{ player_id: A, best: 1290 }, { player_id: B, best: 1152 }];
  const out = await ratings.ratingsForMatch({ matchKey: 'k1', gameId: 'memorymatch', playerIds: [A, B, C] });
  assert.equal(out[A].lifetimeRating, 1244, 'current all-time rating');
  assert.equal(out[A].bestRating, 1290, 'the best all-time rating is the peak, not the current one');
  assert.equal(out[B].bestRating, 1152, 'best equals current when nothing higher was reached');
  assert.equal(out[C].bestRating, null, 'a player with no ratings has no best yet');
  assert.equal(out[A].matchDelta, 18, 'this match change is unchanged');

  // a best value that is somehow below the current rating (never expected) still shows the higher of the two
  rows.best = [{ player_id: A, best: 1200 }];
  const out2 = await ratings.ratingsForMatch({ matchKey: 'k1', gameId: 'memorymatch', playerIds: [A] });
  assert.equal(out2[A].bestRating, 1244, 'never shows a best below the current rating');
  console.log('rating-best: all checks passed');
}
run().catch((e) => { console.error(e); process.exit(1); });
