'use strict';
// Ratings are brought up to date after every match unless RATINGS_LIVE is exactly '0'. Pure: no database is touched.
const assert = require('node:assert/strict');
const { liveEnabled } = require('../db/ratings');

assert.equal(liveEnabled({}), true, 'on when nothing is set');
assert.equal(liveEnabled({ RATINGS_LIVE: '1' }), true);
assert.equal(liveEnabled({ RATINGS_LIVE: '' }), true, 'an empty setting is no setting');
assert.equal(liveEnabled({ RATINGS_LIVE: '0' }), false, '0 turns them off');
assert.equal(liveEnabled({ RATINGS_LIVE: ' 0 ' }), false);

console.log('ratings live switch: all tests passed');
