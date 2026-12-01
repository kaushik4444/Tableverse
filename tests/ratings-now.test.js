'use strict';
// ratingsNow: the current ratings of seated players, read only. The database is replaced by a stub, so no PostgreSQL is needed.
const assert = require('node:assert/strict');
const db = require('../db/pool');
const { ratingsNow } = require('../db/ratings');

const calls = [];
const realQuery = db.query;
db.query = async (sql, params) => {
  calls.push({ sql, params });
  return { rows: [{ player_id: 'a1', rating: 1234, rated_games: 7 }] };
};

(async () => {
  // no players: no query at all
  assert.deepEqual(await ratingsNow({ playerIds: [], gameId: 'wizard' }), {});
  assert.equal(calls.length, 0);

  // one row comes back keyed by player id, and only the lifetime scope is read
  const out = await ratingsNow({ playerIds: ['a1', 'b2'], gameId: 'wizard' });
  assert.deepEqual(out, { a1: { rating: 1234, ratedGames: 7 } });
  assert.equal(calls.length, 1);
  assert.match(calls[0].sql, /scope = 'lifetime'/);
  assert.deepEqual(calls[0].params, ['wizard', ['a1', 'b2']]);

  // junk ids are dropped, and at most eight are looked up
  calls.length = 0;
  const many = Array.from({ length: 12 }, (_, i) => `p${i}`);
  await ratingsNow({ playerIds: [...many, 'x'.repeat(65), 42], gameId: 'x'.repeat(60) });
  assert.equal(calls[0].params[1].length, 8);
  assert.equal(calls[0].params[0].length, 40);
  assert.ok(calls[0].params[1].every((x) => typeof x === 'string' && x.length <= 64));

  db.query = realQuery;
  console.log('ratings now: all tests passed');
})().catch((e) => { db.query = realQuery; console.error(e); process.exit(1); });
