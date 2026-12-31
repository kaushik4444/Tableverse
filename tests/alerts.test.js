'use strict';
// The owner's error mails (lib/alerts.js), what a page may report (lib/pageErrors.js, public/page-errors.js) and the check from outside.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createAlerts, sentence } = require('../lib/alerts');
const { cleanPageError } = require('../lib/pageErrors');
const read = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
let failed = 0;
const test = async (name, fn) => { try { await fn(); console.log('  ok  ' + name); } catch (e) { failed++; console.error('FAIL  ' + name + '\n' + e.stack); } };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const env = { ALERT_EMAIL: 'owner@site.test' };
const setup = (over = {}) => { const mails = [], clock = { at: 1e12 }; const sender = { enabled: true, sendAlert: async (m) => { mails.push(m); if (over.broken) throw new Error('no mail'); } }; return { mails, clock, a: createAlerts({ env, sender, now: () => clock.at, waitMs: 5, ...over }) }; };

(async () => {
  await test('off without an address or a mail provider; the owner\'s address is the fallback', () => {
    const sender = { enabled: true };
    assert.equal(createAlerts({ env: {}, sender }), null); assert.equal(createAlerts({ env, sender: { enabled: false } }), null); assert.equal(createAlerts({ env: { ALERT_EMAIL: 'a@b, c@d' }, sender }), null);
    assert.ok(createAlerts({ env: { ADMIN_OWNER_EMAIL: 'owner@site.test' }, sender }));
  });
  await test('many errors make one mail, the same error is counted, and the next mail waits six hours', async () => {
    const { a, mails, clock } = setup();
    for (let i = 0; i < 40; i++) a.note(`[auth] GET /api/x failed: timeout after ${i} ms`);
    a.note(JSON.stringify({ level: 'error', component: 'page', event: 'page.error', message: 'x is not a function', at: '/app.js:10' })); a.note(JSON.stringify({ level: 'warn', component: 'ws', event: 'ws.slow' })); a.note(JSON.stringify({ level: 'error', component: 'db', event: 'db.pool_error', code: '57P01', err: { message: 'terminating connection' } }));
    await wait(30); assert.equal(mails.length, 1); assert.equal(mails[0].to, 'owner@site.test'); assert.equal(mails[0].subject, 'Tableverse: 41 errors');
    assert.match(mails[0].text, /40 × \[auth\] GET/); assert.match(mails[0].text, /1 × page: page\.error: x is not a function: \/app\.js:10/); assert.doesNotMatch(mails[0].text, /ws\.slow|pool_error|terminating/, 'a database going to sleep is no fault');
    a.note('something else'); await wait(30); assert.equal(mails.length, 1, 'six hours have not passed'); a.stop();
    clock.at += 6 * 3600 * 1000; await a.flush(); assert.equal(mails.length, 2); assert.notEqual(mails[0].idempotencyKey, mails[1].idempotencyKey);
  });
  await test('a crash is told at once, and a server that keeps crashing sends one mail in six hours', async () => {
    const one = setup(), two = setup();
    one.a.note('process.crash'); two.a.note('process.crash again'); await one.a.flush('crash'); await two.a.flush('crash');
    assert.match(one.mails[0].subject, /stopped/); assert.equal(one.mails[0].idempotencyKey, two.mails[0].idempotencyKey, 'the provider drops the second');
  });
  await test('no secret, address or link gets into a mail, and a mail that fails does not cause the next one', async () => {
    assert.doesNotMatch(sentence('failed for ann@example.com with postgres://u:pw@host/db and password=hunter2 see https://evil.example/x'), /ann@example|hunter2|u:pw|evil/);
    assert.equal(sentence('[email] delivery failed (alert) to o***: HTTP 500'), '');
    const { a, mails } = setup({ broken: true }); a.note('<img src=x> broke'); assert.equal(await a.flush(), false); assert.match(mails[0].html, /&lt;img/); assert.equal(await a.flush(), false); assert.equal(mails.length, 1);
  });
  await test('watching the log keeps writing it', async () => {
    const lines = [], out = { error: (...x) => lines.push(x.join(' ')) }, { a, mails } = setup(); a.watch(out); out.error('[db] gone', new Error('timeout')); assert.deepEqual(lines, ['[db] gone Error: timeout']); await a.flush(); assert.match(mails[0].text, /\[db\] gone timeout/);
  });
  await test('a page\'s report is cut to plain short text', () => {
    assert.equal(cleanPageError(null), null); assert.equal(cleanPageError([]), null); assert.equal(cleanPageError({ message: ' \n ' }), null);
    const e = cleanPageError({ message: 'a\nb\u0007' + 'x'.repeat(500), at: 5, stack: 's'.repeat(5000), browser: 'Chrome/140', name: 'Ann' });
    assert.deepEqual([e.message.length, e.message.slice(0, 4), e.at, e.stack.length, Object.keys(e)], [200, 'a b ', '', 800, ['message', 'at', 'stack', 'browser']]);
  });
  await test('the page reports its own errors only: three a visit, each once, nothing personal', () => {
    const on = {}, sent = [];
    const context = { location: { origin: 'https://t.test' }, navigator: { userAgent: 'Mozilla/5.0 (Linux; Android 14) Chrome/140.0 Mobile' }, document: { cookie: 'a=b; ct_csrf=tok%3D' }, fetch: (url, o) => { sent.push([url, o]); return Promise.resolve(); }, window: { addEventListener: (t, f) => { on[t] = f; } } };
    vm.runInNewContext(read('public/page-errors.js'), context);
    const err = (m, stack = 'at f (https://t.test/app.js?v=1:3:4)') => ({ message: m, name: 'TypeError', stack });
    const fire = (m, stack, file = 'https://t.test/app.js?v=1') => on.error({ error: err(m, stack), message: m, filename: file, lineno: 3 });
    fire('Failed to fetch'); fire('theirs', 'at chrome-extension://abc/x.js', ''); on.error({ message: 'Script error.', filename: '', lineno: 0 }); assert.equal(sent.length, 0);
    fire('one'); fire('one'); fire('two'); fire('three'); fire('four'); assert.equal(sent.length, 3);
    assert.equal(sent[0][0], '/api/page-error'); assert.equal(sent[0][1].headers['X-CSRF-Token'], 'tok=');
    assert.deepEqual(JSON.parse(sent[0][1].body), { message: 'TypeError: one', at: '/app.js:3', stack: 'at f (/app.js?v=1:3:4)', browser: 'Chrome/140 phone' });
  });
  await test('the check from outside has no secret, no rights and leaves the database asleep most of the day', () => {
    const y = read('.github/workflows/site-check.yml'); assert.doesNotMatch(y, /secrets\./); assert.match(y, /^permissions: \{\}$/m); assert.doesNotMatch(y, /pull_request/);
    const hours = /cron: '20 ([\d,]+) \* \* \*'/.exec(y)[1].split(',').map(Number); assert.ok(hours.length <= 8);
    for (const offset of [1, 2]) assert.ok(hours.filter((h) => h + offset >= 16 && h + offset < 20).length >= 2, 'awake for the reminders in summer and winter');
  });
  console.log(failed ? `${failed} failed` : 'alerts: all passed');
  process.exit(failed ? 1 : 0);
})();
