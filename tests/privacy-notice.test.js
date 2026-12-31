'use strict';
// Consistency between the published privacy notice (lib/legal/privacy.md) and the code and docs it describes.
// Pure checks: no server, no database. Each retention figure is read from the source constant, so a change on either side fails here.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const legal = require('../lib/legalPages');

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n' + e.stack); process.exitCode = 1; }
}

const root = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
const notice = read('lib/legal/privacy.md');
const DETAILS = { IMPRESSUM_NAME: 'Test Person', IMPRESSUM_ADDRESS: 'Teststrasse 1, 10115 Berlin', IMPRESSUM_EMAIL: 'test@example.invalid' };

console.log('privacy notice (consistency with code and docs)');

test('the notice names no literal e-mail address; the contact is the {{IMPRESSUM_EMAIL}} token', () => {
  assert.equal(/[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+\.[A-Za-z]{2,}/.test(notice), false);
  assert.ok(notice.includes('{{IMPRESSUM_EMAIL}}'));
});

test('the notice cannot be published while owner or legal markers remain', () => {
  assert.ok(/\[(OWNER|LEGAL)\b/.test(notice), 'the markers are the open items');
  assert.equal(legal.legalPageLive(notice, { ...DETAILS }, true), false, 'live with markers');
  assert.equal(legal.legalPageLive(notice, { ...DETAILS }, false), false, 'switch off');
});

test('generated prose provenance stays out of the rendered privacy notice', () => {
  const approved = notice.replace(/\[(?:OWNER|LEGAL)\b[^\]]*\]/g, 'Approved');
  const html = legal.renderLegal(approved, DETAILS);
  assert.ok(html);
  assert.equal(html.includes('coderabbit-ai-generated'), false);
  assert.ok(html.includes('purge-eligibility thresholds'));
});

test('the publication date is not filled in before approval', () => {
  assert.equal(/18 November 2026/.test(notice), false);
  assert.ok(notice.includes('Last updated: [OWNER:'));
});

test('retention: rate-limit records qualify for purge after one day, as the code does', () => {
  assert.ok(read('db/auth.js').includes("DELETE FROM auth_rate_limits WHERE window_start < NOW() - INTERVAL '1 day'"));
  assert.ok(/Network-address rate-limit records[^\n]*eligible for purge after one day/.test(notice));
});

test('retention: verification 24 hours and password reset 30 minutes match the code defaults', () => {
  const auth = read('db/auth.js');
  assert.ok(auth.includes('positive(process.env.AUTH_VERIFY_TTL_MIN, 60 * 24)'));
  assert.ok(auth.includes('positive(process.env.AUTH_RESET_TTL_MIN, 30)'));
  assert.ok(notice.includes('valid for 24 hours') && notice.includes('valid for 30 minutes'));
});

test('retention: login sessions default to 30 days, as the code documents', () => {
  assert.ok(read('db/players.js').includes('AUTH_SESSION_TTL_DAYS, default 30 days'));
  assert.ok(notice.includes('last 30 days from sign-in'));
});

test('retention: usage, feedback, audit and daily-total periods match the RETENTION constants', () => {
  const admin = read('db/admin.js');
  assert.ok(/activeDays: 35\b/.test(admin), 'active-player days');
  assert.ok(/dailyDays: 400\b/.test(admin), 'daily totals');
  assert.ok(/feedbackDays: 180\b/.test(admin), 'feedback');
  assert.ok(/auditDays: 365\b/.test(admin), 'audit');
  const retention = notice.split('## How long we keep data')[1].split('## Your choices and rights')[0];
  const usage = retention.split('\n').find((line) => line.startsWith('- **Aggregate usage statistics**:'));
  assert.ok(usage, 'usage statistics category');
  assert.match(usage, /hashes[^.]*\b35 days\b/i, 'active-player hashes');
  assert.match(usage, /daily totals[^.]*\b400 days\b/i, 'daily totals');
  for (const [category, days] of [['Feedback', 180], ['Staff audit log', 365]]) {
    const entry = retention.split('\n').find((line) => line.startsWith(`- **${category}**:`));
    assert.ok(entry, category + ' category');
    assert.match(entry, new RegExp(`\\b${days} days\\b`), category + ' duration');
  }
});

test('retention periods: the notice states the periods db/retention.js enforces, with no owner marker left on them', () => {
  const src = read('db/retention.js');
  const reports = Number(src.match(/const REPORT_MONTHS = (\d+);/)[1]);
  const matches = Number(src.match(/const MATCH_MONTHS = (\d+);/)[1]);
  assert.equal(reports, 12, 'report period');
  assert.equal(matches, 24, 'match period');
  assert.ok(notice.includes(`A resolved report is deleted ${reports} months after it was resolved.`), 'report period in the notice');
  assert.ok(notice.includes(`kept for ${matches} months after the match, and then deleted`), 'match period in the notice');
  const periodLines = notice.split('\n').filter((line) => /[Rr]eports are kept|Chat reports and player reports|Finished match results/.test(line));
  assert.equal(periodLines.length, 3, 'the three period lines');
  assert.equal(periodLines.some((line) => line.includes('[OWNER:')), false, 'no owner marker on the enforced periods');
  assert.equal(notice.includes('full history'), false, 'the match list no longer promises the full history');
});

test('usage statistics: the notice describes the keyed hash as pseudonymous, which the code confirms', () => {
  assert.ok(read('db/admin.js').includes("crypto.createHmac('sha256', s)"), 'keyed hash in code');
  assert.ok(notice.includes('keyed hash') && notice.includes('pseudonymous'));
});

test('deleted accounts: the finished-match name is the one the code writes', () => {
  assert.ok(read('db/matches.js').includes("const DELETED_NAME = 'Deleted player';"));
  assert.ok(notice.includes('"Deleted player"'));
});

test('Google: the notice matches the gate in server.js (sign-in offered only while the notice is live)', () => {
  assert.ok(read('server.js').includes('googleAllowed: privacyLive'));
  const doc = read('docs/ACCOUNT_DELETION_AND_RETENTION.md');
  assert.ok(doc.includes('googleAllowed') && doc.includes('GOOGLE_CLIENT_ID'));
  assert.ok(doc.includes('Once the privacy notice is published and Google sign-in is enabled'));
});

test('providers and locations: each provider in the code is named with its location', () => {
  for (const name of ['Render', 'Neon', 'GitHub', 'Resend', 'Metered', 'Google', 'Cloudflare']) {
    assert.ok(notice.includes(name), name + ' is named');
  }
  for (const place of ['Oregon', 'Singapore', 'Canada', 'United States']) assert.ok(notice.includes(place), place);
  assert.ok(read('lib/email.js').includes("provider === 'resend'"), 'Resend is the e-mail provider');
  assert.ok(read('lib/voiceRelay.js').includes('stun.cloudflare.com'), 'Cloudflare STUN in code');
});

test('transfers: the notice does not claim that data is stored only in the primary location', () => {
  assert.ok(notice.includes('We do not claim that your data is stored only in the primary location'));
});

test('legal bases: the three Art. 6 bases from the owner decisions are present', () => {
  assert.ok(notice.includes('Art. 6(1)(b)'));
  assert.ok(notice.includes('Art. 6(1)(f)'));
  assert.ok(notice.includes('Art. 6(1)(c)'));
});

test('retention aggregates: the notice discloses the best per game, the longest win run, the start counts and the 24-month window', () => {
  const notice = fs.readFileSync(path.join(__dirname, '..', 'lib', 'legal', 'privacy.md'), 'utf8');
  const line = notice.split('\n').find((l) => l.includes('Finished match results'));
  assert.ok(line, 'the finished-match line exists');
  for (const phrase of ['your best result in each game', 'your longest run of wins', 'the days you played', 'half hour of the day (UTC)', 'show only games from the last 24 months']) {
    assert.ok(line.includes(phrase), 'disclosed: ' + phrase);
  }
});

test('data requests: a one-month response period, identity check and the manual route are stated', () => {
  assert.ok(notice.includes('within one month'));
  assert.ok(notice.includes('one-time code'));
  assert.ok(notice.includes('There is no automatic export tool'));
});

test('staff access: the notice does not claim staff see an e-mail address, as the console does not', () => {
  assert.ok(notice.includes('does not show your e-mail address'));
  assert.ok(read('db/admin.js').includes("'user.verify_resend'"), 'the resend lookup is audited');
});

test('country: the field the code stores is described in the notice', () => {
  assert.ok(read('db/playerStats.js').includes('p.country'));
  assert.ok(notice.includes('Your country, only if you choose one'));
});

test('cookies: every cookie the server sets is named in the notice', () => {
  const src = read('lib/authRoutes.js');
  const names = new Set([...src.matchAll(/`(ct_[a-z]+)=/g)].map((m) => m[1]).concat(src.match(/TRIAL_COOKIE = '([a-z_]+)'/)[1]));
  assert.ok(names.size >= 5);
  for (const name of names) assert.ok(notice.includes(`**${name}**`), name);
});

test('providers: every one has a transfer basis, and the right to object stands on its own (Art. 21(4))', () => {
  for (const name of ['Render', 'Neon', 'GitHub', 'Resend', 'Google', 'Metered']) {
    const line = notice.split('\n').find((l) => l.startsWith(`- **${name}**`));
    assert.match(line, /standard contractual clauses|Data Privacy Framework|protects data adequately/, name);
    assert.match(line, /\]\(https:\/\//, name + ' links to its terms');
  }
  assert.match(notice, /\n## Your right to object\n/);
});

test('owner-confirmed 2026-12-31: guest play counts 12 months (enforced), hand-made backups up to 30 days', () => {
  assert.ok(read('db/guestTrials.js').includes('KEEP_MONTHS = 12') && read('db/retention.js').includes("guestTrials').purgeStale()"));
  assert.ok(notice.includes('**Guest play counts per device**: deleted 12 months after'));
  assert.ok(notice.includes('Copies that the owner makes by hand are kept for up to 30 days'));
  assert.ok(read('docs/OPERATIONS_RUNBOOK.md').includes('Delete each dump within **30 days**'));
});

test('newer features: invites, table challenges and public chat are described with their retention', () => {
  assert.match(notice, /- Friend invites: if you create/); assert.match(notice, /- \*\*Friend invites\*\*: until/);
  assert.ok(read('db/tableChallenge.js').includes('KEEP_WEEKS = 8') && notice.includes('about eight weeks'));
  assert.ok(read('db/learnedWords.js').includes('KEEP_DAYS = 180') && notice.includes('deleted 180 days after'));
});

test('the superseded draft says it is superseded and points to the live notice', () => {
  const draft = read('docs/PRIVACY_NOTICE_DRAFT.md');
  assert.ok(draft.includes('Superseded (2026-11-17)'));
  assert.ok(draft.includes('lib/legal/privacy.md'));
});

test('owner-confirmed facts (2026-11-17): owner-only production access, no other admin accounts', () => {
  assert.ok(notice.includes('The owner is the only person with routine, authorised access to player data in production.'));
  assert.ok(notice.includes('No other person holds an administrator account for production.'));
  assert.equal(/admin role/i.test(notice), false, 'the notice does not describe the code role as staff access');
});

test('owner-confirmed facts: Render logs up to 7 days and Neon point-in-time history 6 hours', () => {
  assert.ok(notice.includes('These logs are kept for up to 7 days.'));
  assert.ok(notice.includes('**Operational logs held by our hosting provider**: kept for up to 7 days.'));
  assert.ok(notice.includes('Neon keeps point-in-time restore history for 6 hours'));
  assert.equal(notice.split('\n').some((line) => /\blogs\b/i.test(line) && /30 days/.test(line)), false, 'no 30-day log period remains');
  assert.ok(read('docs/OPERATIONS_RUNBOOK.md').includes('point-in-time restore history is **6 hours**'));
});

test('owner-confirmed facts: no promotional or owner broadcast e-mail is sent during the beta', () => {
  assert.ok(notice.includes('No owner broadcast e-mails are sent during the beta.'));
  assert.ok(notice.includes('none is sent during the beta'));
});

test('complaints follow GDPR Art. 77 and name no authority that the owner has not confirmed', () => {
  assert.ok(notice.includes('lodge a complaint with a data protection supervisory authority'));
  assert.equal(/\[LEGAL: name the competent/.test(notice), false);
});

test('the contact is only the token, and no date is filled in before publication', () => {
  assert.equal(/playtableverse@gmail\.com/.test(notice), false);
  assert.equal(/Last updated: 18 November 2026/.test(notice), false);
});

test('the notice marks every unresolved item that section 9 of the decisions doc lists', () => {
  const doc = read('docs/PRIVACY_NOTICE_OWNER_DECISIONS.md');
  const section = doc.split('## 9. Publication blockers')[1];
  assert.ok(section, 'section 9 exists');
  const blockers = section.split('\n').filter((line) => line.startsWith('- '));
  // Each section 9 item maps to its marker-bearing notice lines. Extra markers are allowed.
  const required = [
    ['Publication date', [/Last updated: \[OWNER:/]],
  ];
  assert.equal(blockers.length, required.length, 'map every section 9 blocker');
  for (const [item, patterns] of required) {
    assert.ok(blockers.some((line) => line.startsWith('- ' + item)), item + ' is listed');
    for (const pattern of patterns) assert.match(notice, pattern, item + ' has its corresponding marker');
  }
  assert.equal(legal.legalPageLive(notice, DETAILS, true), false,
    'publication stays blocked until the owner resolves the open items');
});

console.log(`\n${passed} privacy notice checks passed`);
