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
async function test(name, fn) { try { await fn(); passed++; console.log('  ok  ' + name); } catch (e) { failed++; console.error('FAIL  ' + name + '\n' + e.stack); } }

const flag = (f) => siteSwitches.FEATURES.find((x) => x.key === f);
const reset = () => siteSwitches.reset();

test('kill switches are marked on by default; voice switches are not', async () => {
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

// the tests are async: the summary is printed when the process is done, so it counts every test
process.on('exit', () => { console.log(`\n${passed} site switch gate tests passed, ${failed} failed`); if (failed) process.exitCode = 1; });
reset();
