'use strict';
// The player notes of a release: what they are made from, what stays out, and how the server and the app get them.
const assert = require('node:assert/strict');
const { added, forPlayers, pullsIn, build, markdown, dataIn, main, FALLBACK } = require('../scripts/release/notes');
const { createReleaseNotes } = require('../lib/releaseNotes');
let passed = 0;
const test = async (name, fn) => { try { await fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.error('  FAIL  ' + name + '\n' + e.stack); process.exitCode = 1; } };
const file = (...titles) => `window.TV_RELEASES = [{ date: '2027-01-02', items: ${JSON.stringify(titles.map((t) => ({ level: 'major', ico: '🎳', title: t, text: 'Text.' })))} }];`;

(async () => {
  await test('only what was added to What’s new is news', () => {
    assert.deepEqual(added(file('Old'), file('New one', 'Old')).map((i) => i.title), ['New one']);
    assert.deepEqual(added('broken(', 'also broken('), []);
  });
  await test('the "For players" part of a pull request', () => {
    const body = '## What\nx\n## For players\r\n- 🎱 **Pool is here**: Two players, eight balls. (big)\n- Faster loading: Tables open sooner.\n* Carrom no longer jumps\n<!-- - hidden: no -->\n## Tests\n- not: this';
    assert.deepEqual(forPlayers(body), [
      { level: 'major', ico: '🎱', title: 'Pool is here', text: 'Two players, eight balls.' },
      { level: 'minor', ico: '✨', title: 'Faster loading', text: 'Tables open sooner.' },
      { level: 'minor', ico: '✨', title: 'Carrom no longer jumps', text: '' }]);
    for (const none of ['', '## For players\n- None', '## For players\nNone\n', 'For players: x']) assert.deepEqual(forPlayers(none), []);
    assert.deepEqual(forPlayers('## For players\n- Admin console: a new tab\n- <img src=x onerror=alert(1)>Bold: move').map((i) => i.title), ['Bold'], 'no staff work, no markup');
  });
  await test('pull requests are found in merge and squash commits', () => assert.deepEqual(pullsIn(['Merge pull request #12 from a/b', 'Fix it (#13)', 'Fix #14', 'Merge pull request #12 from a/b']), [12, 13]));
  await test('a release: both sources once, a fallback for silent changes, nothing for work behind the scenes', () => {
    const r = build({ before: file('Old'), after: file('New one', 'Old'), bodies: ['## For players\n- New one: again\n- Quieter bots: they wait'], files: ['public/app.js'] });
    assert.deepEqual([r.items.map((i) => i.title), r.extra.map((i) => i.title)], [['New one', 'Quieter bots'], ['Quieter bots']]);
    assert.deepEqual(build({ before: file('Old'), after: file('Old'), files: ['public/app.js'] }).items, [FALLBACK]);
    assert.deepEqual(build({ before: file('Old'), after: file('Old'), files: ['docs/x.md', 'tests/y.js', 'public/admin.js', 'db/z.js'] }).items, []);
  });
  await test('the text carries its data, whatever is in it', () => {
    const extra = [{ level: 'minor', ico: '✨', title: 'A --> b', text: 'x -- y' }];
    const text = markdown('2027-01-02', { items: extra, extra });
    assert.match(text, /### Also better/); assert.equal((text.match(/-->/g) || []).length, 2, 'one in the words, one that ends the comment');
    assert.equal(dataIn(text).items[0].text, 'x -- y'); assert.equal(dataIn('nothing'), null); assert.equal(dataIn('<!-- tv-notes {bad} -->'), null);
  });
  await test('a run on main writes one release, and a second run writes none', async () => {
    const sent = [], releases = [];
    const run = (cmd, ...a) => ({ 'rev-parse': () => (a[0] === 'HEAD' ? 'bbbbbbbbbb' : 'aaaaaaaaaa'), tag: () => '', log: () => 'Merge pull request #7 from x/y\0', diff: () => 'public/app.js', show: () => file('Old') })[cmd]();
    const fetchFn = async (url, o) => { sent.push([o.method, url.replace(/.*repos\/o\/r/, '')]); const body = /pulls/.test(url) ? { body: '## For players\n- 🎲 **Dice**: roll' } : o.method === 'POST' ? (releases.push(JSON.parse(o.body)), {}) : releases; return { ok: true, json: async () => body }; };
    const go = () => main({ argv: [], env: { GITHUB_REPOSITORY: 'o/r', GITHUB_TOKEN: 't' }, fetchFn, run, now: new Date('2027-01-02T03:00:00Z'), log() {} });
    assert.equal((await go()).outcome, 'written'); assert.equal(releases[0].tag_name, 'notes-2027-01-02-bbbbbbb'); assert.match(releases[0].body, /🎲 \*\*Dice\*\*: roll/);
    assert.equal((await go()).outcome, 'there'); assert.equal(releases.length, 1);
    await assert.rejects(main({ argv: [], env: {}, run, fetchFn, log() {} }), /needed/);
  });
  await test('the server reads them in production only, and keeps what it has when GitHub does not answer', async () => {
    const body = markdown('2027-01-02', { items: [], extra: [{ level: 'minor', ico: '🎲', title: 'Dice', text: 'roll' }] });
    let answer = async () => ({ ok: true, json: async () => [{ body }, { body, draft: true }, { body: 'by hand' }, null] });
    let asked = null;
    const make = (env) => createReleaseNotes({ env, repo: 'o/r', fetchFn: (u, o) => { asked = o; return answer(); }, log: null });
    assert.equal(make({}).on, false); assert.equal(make({ NODE_ENV: 'production', RELEASE_NOTES: '0' }).on, false);
    const n = make({ NODE_ENV: 'production' }); assert.equal(n.on, true); await n.refresh();
    assert.deepEqual(n.list(), [{ date: '2027-01-02', items: [{ level: 'minor', ico: '🎲', title: 'Dice', text: 'roll' }] }]);
    assert.equal(asked.headers['User-Agent'], 'release-notes');
    answer = async () => { throw new Error('offline'); }; await n.refresh(); assert.equal(n.list().length, 1);
  });
  console.log(`\n${passed} release note tests passed`);
})();
