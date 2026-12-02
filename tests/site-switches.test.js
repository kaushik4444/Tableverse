'use strict';
// Site switches (Games & Features tab): Audio / Voice is OFF until a complete read says otherwise, and only a complete read
// or an admin change turns it on. Pure unit tests: no server, no database.
const assert = require('assert');
const S = require('../lib/siteSwitches');

async function test(name, fn) {
  try { await fn(); console.log('  ok  ' + name); }
  catch (e) { console.error('  FAIL ' + name + '\n       ' + e.message); process.exitCode = 1; }
  finally { S.reset(); }
}

(async () => {
  await test('audio / voice is OFF by default, before any read', () => {
    assert.equal(S.allowed('audio_voice'), false);
    assert.equal(S.isReady(), false);
  });

  await test('a switch missing from the database is OFF; only ON rows count', () => {
    S.apply([{ feature: 'audio_voice', enabled: false }]);
    assert.equal(S.allowed('audio_voice'), false);
    S.reset();
    S.apply([]);
    assert.equal(S.isReady(), true);
    assert.equal(S.allowed('audio_voice'), false, 'ready but no row: still OFF');
    S.reset();
    S.apply([{ feature: 'audio_voice', enabled: 'true' }]);
    assert.equal(S.allowed('audio_voice'), false, 'only the boolean true turns it on');
  });

  await test('a complete read turns it on; unknown keys are ignored', () => {
    S.apply([{ feature: 'audio_voice', enabled: true }, { feature: 'made_up', enabled: true }]);
    assert.equal(S.allowed('audio_voice'), true);
    assert.equal(S.allowed('made_up'), false);
  });

  await test('an older read that finishes late cannot undo a newer one', () => {
    const older = S.begin();
    const newer = S.begin();
    S.apply([{ feature: 'audio_voice', enabled: true }], newer);
    S.apply([{ feature: 'audio_voice', enabled: false }], older);
    assert.equal(S.allowed('audio_voice'), true);
  });

  await test('an admin change takes effect at once and reads started before it are dropped', () => {
    const before = S.begin();
    assert.equal(S.setOne('audio_voice', true), true);
    assert.equal(S.allowed('audio_voice'), true);
    S.apply([{ feature: 'audio_voice', enabled: false }], before);
    assert.equal(S.allowed('audio_voice'), true, 'a read from before the change is stale');
    assert.equal(S.setOne('audio_voice', false), true);
    assert.equal(S.allowed('audio_voice'), false);
  });

  await test('the default for new tables is OFF, and it is independent of the audio switch', () => {
    assert.equal(S.allowed('voice_default'), false, 'OFF before any read');
    S.setOne('voice_default', true);
    assert.equal(S.allowed('voice_default'), true);
    assert.equal(S.allowed('audio_voice'), false, 'the default does not turn audio on');
    S.setOne('audio_voice', true);
    S.setOne('voice_default', false);
    assert.equal(S.allowed('audio_voice'), true, 'turning the default off does not touch audio');
  });

  await test('the switch is per site: there is no per-game audio switch', () => {
    assert.deepEqual(S.FEATURES.filter((f) => !f.defaultOn).map((f) => f.key), ['audio_voice', 'voice_default'], 'the voice switches (the kill switches are covered in site-switch-gates)');
    assert.equal(S.setOne('audio_voice_bingo', true), false, 'unknown keys are refused');
    assert.equal(S.allowed('audio_voice_bingo'), false);
  });

  await test('listeners run on a real change only, and can be removed', () => {
    let calls = 0;
    const off = S.onChange(() => { calls++; });
    S.setOne('audio_voice', true);
    S.setOne('audio_voice', true);
    assert.equal(calls, 1, 'no second call for the same state');
    off();
    S.setOne('audio_voice', false);
    assert.equal(calls, 1);
  });

  await test('the admin list shows each switch with its state and hint', () => {
    S.setOne('audio_voice', true);
    const [row] = S.list();
    assert.equal(row.key, 'audio_voice');
    assert.equal(row.label, 'Audio / Voice enabled');
    assert.equal(row.enabled, true);
    assert.ok(row.hint.length > 0);
  });

  console.log('site-switch tests finished');
})();
