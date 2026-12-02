'use strict';
// Site switches: the off-by-default voice switches keep their behaviour, and the on-by-default kill switches (friends, table
// invitations, leaderboards, feedback) are on until an explicit OFF is read. A paused feature answers 503 "feature_paused".
const assert = require('node:assert/strict');
// db/auth loads the native password hasher and the database pool, which a unit test does not need. The switch module
// only needs AuthError's constructor shape here; route tests in CI load the real class.
const authPath = require.resolve('../db/auth');
class AuthError extends Error {
  constructor(message, status = 400, extra = {}) { super(message); this.name = 'AuthError'; this.status = status; Object.assign(this, extra); }
}
require.cache[authPath] = { id: authPath, filename: authPath, loaded: true, exports: { AuthError } };
const siteSwitches = require('../lib/siteSwitches');

let passed = 0; let failed = 0;
// the cases run one after another (see the runner at the end), so shared switch state never interleaves
const queue = [];
function test(name, fn) { queue.push([name, fn]); }
const reset = () => siteSwitches.reset();

test('kill switches are marked on by default; voice switches are not', async () => {
  const flag = (f) => siteSwitches.FEATURES.find((x) => x.key === f);
  for (const k of ['friends', 'table_invitations', 'leaderboards', 'feedback', 'table_chat']) assert.equal(flag(k).defaultOn, true, k);
  for (const k of ['audio_voice', 'voice_default']) assert.equal(flag(k).defaultOn, undefined, k);
});

test('before the first read: kill switches are available, voice is off (fail closed)', async () => {
  reset();
  assert.equal(siteSwitches.isReady(), false);
  assert.equal(siteSwitches.allowed('friends'), true);
  assert.equal(siteSwitches.allowed('feedback'), true);
  assert.equal(siteSwitches.allowed('audio_voice'), false);
});

test('a complete read with no rows: kill switches on, voice off', async () => {
  reset();
  siteSwitches.apply([], siteSwitches.begin());
  assert.equal(siteSwitches.allowed('leaderboards'), true);
  assert.equal(siteSwitches.allowed('table_invitations'), true);
  assert.equal(siteSwitches.allowed('audio_voice'), false);
});

test('an explicit OFF pauses only that kill switch; an explicit ON enables voice', async () => {
  reset();
  siteSwitches.apply([{ feature: 'friends', enabled: false }, { feature: 'audio_voice', enabled: true }], siteSwitches.begin());
  assert.equal(siteSwitches.allowed('friends'), false);
  assert.equal(siteSwitches.allowed('table_invitations'), true, 'other kill switches unaffected');
  assert.equal(siteSwitches.allowed('audio_voice'), true);
});

test('an older read that finishes late cannot undo a newer change', async () => {
  reset();
  const older = siteSwitches.begin();
  const newer = siteSwitches.begin();
  siteSwitches.apply([{ feature: 'feedback', enabled: false }], newer);
  siteSwitches.apply([], older); // stale: dropped
  assert.equal(siteSwitches.allowed('feedback'), false);
});

test('setOne pauses and resumes at once in this process', async () => {
  reset();
  siteSwitches.apply([], siteSwitches.begin());
  assert.equal(siteSwitches.setOne('feedback', false), true);
  assert.equal(siteSwitches.allowed('feedback'), false);
  assert.equal(siteSwitches.setOne('feedback', true), true);
  assert.equal(siteSwitches.allowed('feedback'), true);
});

test('list() reports the computed state, so a default-on switch with no row shows as on', async () => {
  reset();
  siteSwitches.apply([{ feature: 'leaderboards', enabled: false }], siteSwitches.begin());
  const byKey = new Map(siteSwitches.list().map((f) => [f.key, f.enabled]));
  assert.equal(byKey.get('leaderboards'), false);
  assert.equal(byKey.get('friends'), true);
  assert.equal(byKey.get('audio_voice'), false);
});

test('guard: a paused feature does not run the handler and answers a 503 with the feature key', async () => {
  reset();
  siteSwitches.apply([{ feature: 'table_invitations', enabled: false }], siteSwitches.begin());
  let ran = false;
  const guarded = siteSwitches.guard('table_invitations', async () => { ran = true; });
  await assert.rejects(guarded({}, {}), (err) => {
    assert.equal(err.status, 503);
    assert.equal(err.code, 'feature_paused');
    assert.equal(err.feature, 'table_invitations');
    assert.match(err.message, /paused/);
    return true;
  });
  assert.equal(ran, false);
});

test('guard: an enabled feature runs the handler with its arguments', async () => {
  reset();
  siteSwitches.apply([], siteSwitches.begin());
  const guarded = siteSwitches.guard('friends', async (req, res, extra) => ({ req, res, extra }));
  assert.deepEqual(await guarded('a', 'b', 'c'), { req: 'a', res: 'b', extra: 'c' });
});

test('guard and allowed refuse unknown keys', async () => {
  reset();
  assert.equal(siteSwitches.allowed('nope'), false);
  assert.throws(() => siteSwitches.guard('nope', async () => {}), /unknown switch/);
});

test('a stale snapshot is re-read from the database before a guarded request', async () => {
  reset();
  siteSwitches.apply([], siteSwitches.begin());
  let rows = [{ feature: 'feedback', enabled: false }];
  siteSwitches.setLoader(async () => rows);
  // the snapshot was read a moment ago: no re-read yet, so the change made by another worker is not seen
  assert.equal(siteSwitches.allowed('feedback'), true);
  await siteSwitches.refreshIfStale(0); // stale by definition (maxAgeMs 0)
  assert.equal(siteSwitches.allowed('feedback'), false, 'the OFF saved by another worker is applied');
  rows = [];
  await siteSwitches.refreshIfStale(0);
  assert.equal(siteSwitches.allowed('feedback'), true, 'a row that is gone means the default (on)');
  siteSwitches.setLoader(null);
});

test('a failed re-read keeps the last state', async () => {
  reset();
  siteSwitches.apply([{ feature: 'leaderboards', enabled: false }], siteSwitches.begin());
  siteSwitches.setLoader(async () => { throw new Error('database down'); });
  await siteSwitches.refreshIfStale(0);
  assert.equal(siteSwitches.allowed('leaderboards'), false);
  siteSwitches.setLoader(null);
});

test('valueFrom: the rows decide, with the default for a missing row', () => {
  assert.equal(siteSwitches.valueFrom([], 'friends'), true);
  assert.equal(siteSwitches.valueFrom([], 'audio_voice'), false);
  assert.equal(siteSwitches.valueFrom([{ feature: 'friends', enabled: false }], 'friends'), false);
  assert.equal(siteSwitches.valueFrom([{ feature: 'audio_voice', enabled: true }], 'audio_voice'), true);
});

test('a burst of guarded requests on a stale snapshot shares one database read', async () => {
  reset();
  siteSwitches.apply([], siteSwitches.begin());
  let reads = 0;
  siteSwitches.setLoader(async () => { reads++; await new Promise((r) => setTimeout(r, 20)); return [{ feature: 'feedback', enabled: false }]; });
  await Promise.all([1, 2, 3, 4, 5, 6].map(() => siteSwitches.refreshIfStale(0)));
  assert.equal(reads, 1, 'each request started its own read');
  assert.equal(siteSwitches.allowed('feedback'), false, 'the shared read was applied');
  siteSwitches.setLoader(null);
});

test('a failing database read is not retried by every request during an outage; the last state is kept', async () => {
  reset();
  siteSwitches.apply([{ feature: 'feedback', enabled: false }], siteSwitches.begin());
  let reads = 0;
  siteSwitches.setLoader(async () => { reads++; throw new Error('database down'); });
  const logged = console.error; console.error = () => {}; // the failure is logged once; this case is about the reads
  try {
    for (let i = 0; i < 5; i++) await siteSwitches.refreshIfStale(0);
  } finally { console.error = logged; }
  assert.equal(reads, 1, 'each request queried the database again during the outage');
  assert.equal(siteSwitches.allowed('feedback'), false, 'the last known state is kept');
  siteSwitches.setLoader(null);
  reset();
});

// Runs the cases in order, then resets the shared state and prints the summary (the exit code reflects failures).
(async () => {
  for (const [name, fn] of queue) {
    try { await fn(); passed++; console.log('  ok  ' + name); } catch (e) { failed++; console.error('FAIL  ' + name + '\n' + e.stack); }
  }
  reset();
  console.log(`\n${passed} site switch gate tests passed, ${failed} failed`);
  process.exitCode = failed ? 1 : 0;
})();
