'use strict';
// The Instagram link rules (lib/instagramLink.js): only an https instagram.com profile is accepted, the value is hidden until
// a complete read, and a stored value that no longer passes is treated as empty. The same shape as community-link.test.js.
const assert = require('node:assert/strict');
const instagramLinks = require('../lib/instagramLink');

const GOOD = [
  'https://www.instagram.com/tableverse/',
  'https://instagram.com/tableverse',
  'https://www.instagram.com/my.name_1',
];
const BAD = [
  'http://www.instagram.com/tableverse/', // not https
  'https://evil.example/www.instagram.com/x', // another host
  'https://www.instagram.com.evil.example/x',
  'https://www.instagram.com/',
  'https://www.instagram.com/tableverse/?utm=1', // no query
  'https://www.instagram.com/tableverse/#x', // no fragment
  'https://user@www.instagram.com/tableverse', // no credentials
  'https://www.instagram.com:444/tableverse', // no port
  'https://www.instagram.com/a/b/c', // one path segment only
  'javascript:alert(1)',
  'https://www.instagram.com/' + 'a'.repeat(31), // handle too long
];

const tests = [];
const test = (name, fn) => tests.push({ name, fn });

test('the good profile links are accepted and trimmed', () => {
  for (const v of GOOD) assert.doesNotThrow(() => instagramLinks.validate(v), v);
  assert.equal(instagramLinks.validate('  https://www.instagram.com/tableverse/  '), 'https://www.instagram.com/tableverse/');
});

test('empty input clears the link', () => {
  assert.equal(instagramLinks.validate(''), '');
  assert.equal(instagramLinks.validate(null), '');
  assert.equal(instagramLinks.validate(undefined), '');
});

test('everything else is refused with an InstagramLinkError', () => {
  for (const v of BAD) assert.throws(() => instagramLinks.validate(v), (e) => e.name === 'InstagramLinkError', v);
  assert.throws(() => instagramLinks.validate(42), (e) => e.name === 'InstagramLinkError');
  assert.throws(() => instagramLinks.validate('x'.repeat(201)), (e) => e.name === 'InstagramLinkError');
});

test('hidden until a complete read is applied, and a bad stored value reads as empty', () => {
  instagramLinks.reset();
  assert.equal(instagramLinks.get(), '', 'hidden before the first read');
  const t = instagramLinks.begin();
  instagramLinks.apply('javascript:alert(1)', t);
  assert.equal(instagramLinks.get(), '', 'a stored value that fails the rule is treated as empty');
  instagramLinks.apply('https://www.instagram.com/tableverse/', instagramLinks.begin());
  assert.equal(instagramLinks.get(), 'https://www.instagram.com/tableverse/');
});

test('an older read that finishes late cannot overwrite a newer value', () => {
  instagramLinks.reset();
  const older = instagramLinks.begin();
  const newer = instagramLinks.begin();
  instagramLinks.apply('https://www.instagram.com/new/', newer);
  instagramLinks.apply('https://www.instagram.com/old/', older);
  assert.equal(instagramLinks.get(), 'https://www.instagram.com/new/');
});

test('set takes effect in this process at once, and reset hides it again', () => {
  instagramLinks.reset();
  instagramLinks.set('https://www.instagram.com/tableverse/');
  assert.equal(instagramLinks.get(), 'https://www.instagram.com/tableverse/');
  instagramLinks.reset();
  assert.equal(instagramLinks.get(), '');
});

test('the storage key is its own row in site_settings', () => {
  assert.equal(instagramLinks.KEY, 'instagram_url');
  assert.notEqual(instagramLinks.KEY, require('../lib/communityLinks').KEY);
});

(() => {
  let failed = 0;
  for (const t of tests) {
    try { t.fn(); console.log('  ok  ' + t.name); } catch (e) { failed++; console.log('  FAIL ' + t.name + '\n       ' + e.message); }
  }
  console.log(failed ? `${failed} of ${tests.length} failed` : `${tests.length} Instagram link tests passed`);
  process.exit(failed ? 1 : 0);
})();
