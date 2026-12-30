'use strict';
// The daily release decision (scripts/release/promote.js): every gate, the Berlin time slot, the health check and one full flow.
const assert = require('node:assert/strict');
const { decide, berlinHour, checkHealth, main, prState, REQUIRED_CHECKS, REVIEW_CHECK, REVIEW_REVIEWER, REVIEW_NEEDS_SUBMISSION } = require('../scripts/release/promote');
// The reviewer login comes from the release script, so the fixtures follow the documented CodeRabbit switch too.
const REVIEWER = REVIEW_REVIEWER;
let passed = 0;
const test = async (name, fn) => {
  try { await fn(); passed += 1; console.log('  ok  ' + name); } catch (e) { console.error('  FAIL  ' + name + '\n' + (e && e.stack)); process.exitCode = 1; }
};

const RULES = ['required_status_checks', 'pull_request', 'non_fast_forward', 'deletion'];
// A Copilot check run belongs to one commit; GitHub returns head_sha on every check run, and the gate reads only the PR head's.
const greenChecks = (sha = 'abc1234') => [...REQUIRED_CHECKS.map((name) => ({ name, status: 'completed', conclusion: 'success' })), { name: REVIEW_CHECK, status: 'completed', conclusion: 'success', head_sha: sha, id: 1 }];
const shaOf = (url) => (url.match(/\/commits\/([0-9a-f]+)\//) || [])[1];
const goodPr = (over = {}) => ({
  number: 130, base: 'main', head: 'development', head_sha: 'abc1234', mergeable: true,
  checks: greenChecks(), reviewConclusion: 'success', reviewSubmitted: true, threads: { unresolved: 0, hasNextPage: false }, ...over,
});
const base = (over = {}) => ({
  frozen: false, scheduled: true, berlinHour: 2, devTree: 'T1', mainTree: 'T0', mergeTree: 'T1',
  openPrs: [], rules: { main: RULES, development: RULES }, pr: null, ...over,
});

(async () => {
  console.log('daily release');
  await test('a scheduled run before 02:00 or from 09:00 Berlin time does nothing', async () => {
    assert.equal(decide(base({ berlinHour: 1 })).action, 'skip');
    assert.equal(decide(base({ berlinHour: 9 })).action, 'skip');
    assert.equal(decide(base({ berlinHour: 0 })).action, 'skip');
  });
  await test('a scheduled run that GitHub starts late still releases, up to 08:59 Berlin time', async () => {
    for (const hour of [2, 3, 6, 8]) assert.notEqual(decide(base({ berlinHour: hour })).action, 'skip', `${hour}:xx releases`);
    // The first scheduled runs on 14 Nov 2026 started at 05:19 and 07:28 UTC, which is 06:19 and 08:28 Berlin time.
    assert.equal(berlinHour(new Date('2026-11-14T05:19:15Z')), 6);
    assert.equal(berlinHour(new Date('2026-11-14T07:28:53Z')), 8);
  });
  await test('a release freeze stops every run, scheduled or manual', async () => {
    assert.equal(decide(base({ frozen: true })).action, 'skip');
    assert.equal(decide(base({ frozen: true, scheduled: false })).action, 'skip');
  });
  await test('no changes: main and development have the same content, so no PR is created', async () => {
    const d = decide(base({ mainTree: 'T1' }));
    assert.equal(d.action, 'skip');
    assert.match(d.reasons[0], /No changes/);
  });
  await test('main with changes development lacks blocks the release (it would undo them)', async () => {
    const d = decide(base({ mergeTree: 'T9' }));
    assert.equal(d.action, 'block');
    assert.match(d.reasons[0], /main has changes/);
  });
  await test('a merge conflict blocks the release', async () => {
    assert.equal(decide(base({ mergeTree: null })).action, 'block');
  });
  await test('two open release PRs block, so duplicates are never merged', async () => {
    const d = decide(base({ openPrs: [{ number: 1 }, { number: 2 }] }));
    assert.equal(d.action, 'block');
    assert.match(d.reasons[0], /2 open release PRs/);
  });
  await test('missing expected branch rules block the release', async () => {
    const d = decide(base({ rules: { main: RULES.slice(1), development: RULES } }));
    assert.equal(d.action, 'block');
    assert.match(d.reasons[0], /missing expected rules: required_status_checks/);
  });
  await test('changes and no PR yet: the decision is to create the PR', async () => {
    assert.equal(decide(base()).action, 'create');
  });
  await test('an eligible PR with every gate green is merged', async () => {
    assert.equal(decide(base({ openPrs: [{ number: 130 }], pr: goodPr() })).action, 'merge');
  });
  await test('a failed required check blocks', async () => {
    const checks = greenChecks().map((c) => (c.name === 'Build and test (Node 22)' ? { ...c, conclusion: 'failure' } : c));
    const d = decide(base({ openPrs: [{ number: 130 }], pr: goodPr({ checks }) }));
    assert.equal(d.action, 'block');
    assert.match(d.reasons.join(' '), /Required check failed: "Build and test \(Node 22\)"/);
  });
  await test('a required check still running blocks, and a missing one blocks', async () => {
    const running = greenChecks().map((c) => (c.name === 'Production dependency audit' ? { ...c, status: 'in_progress', conclusion: null } : c));
    assert.match(decide(base({ openPrs: [{ number: 130 }], pr: goodPr({ checks: running }) })).reasons.join(' '), /still running: "Production dependency audit"/);
    const missing = greenChecks().filter((c) => c.name !== 'Browser layout and interaction checks');
    assert.match(decide(base({ openPrs: [{ number: 130 }], pr: goodPr({ checks: missing }) })).reasons.join(' '), /missing: "Browser layout/);
  });
  await test('an incomplete Copilot review blocks, with the owner note', async () => {
    const d = decide(base({ openPrs: [{ number: 130 }], pr: goodPr({ reviewConclusion: undefined }) }));
    assert.equal(d.action, 'block');
    assert.match(d.reasons.join(' '), /review has not run on this PR head/); // provider-independent, so the documented CodeRabbit switch keeps this test valid
    assert.equal(decide(base({ openPrs: [{ number: 130 }], pr: goodPr({ reviewConclusion: 'in_progress' }) })).action, 'block');
  });
  await test('a passing review check is not enough: the review must be submitted for this head', async () => {
    const d = decide(base({ openPrs: [{ number: 130 }], pr: goodPr({ reviewSubmitted: false }) }));
    assert.equal(d.action, 'block');
    assert.match(d.reasons.join(' '), /review is not published yet/);
  });
  await test('an unresolved conversation blocks, and so does a list too long to confirm', async () => {
    assert.match(decide(base({ openPrs: [{ number: 130 }], pr: goodPr({ threads: { unresolved: 1, hasNextPage: false } }) })).reasons.join(' '), /1 review conversation/);
    assert.match(decide(base({ openPrs: [{ number: 130 }], pr: goodPr({ threads: { unresolved: 0, hasNextPage: true } }) })).reasons.join(' '), /More than 100/);
  });
  await test('a merge conflict on the PR blocks; mergeability not yet computed blocks too', async () => {
    assert.match(decide(base({ openPrs: [{ number: 130 }], pr: goodPr({ mergeable: false }) })).reasons.join(' '), /Merge conflict/);
    assert.match(decide(base({ openPrs: [{ number: 130 }], pr: goodPr({ mergeable: null }) })).reasons.join(' '), /not computed/);
  });
  await test('a manual run is not limited to the 02:xx slot', async () => {
    assert.equal(decide(base({ scheduled: false, berlinHour: 15, openPrs: [{ number: 130 }], pr: goodPr() })).action, 'merge');
  });
  await test('Berlin hour follows daylight saving: 02:xx in both summer and winter time', async () => {
    assert.equal(berlinHour(new Date('2026-07-01T00:30:00Z')), 2, 'summer: 00:30 UTC is 02:30 Berlin');
    assert.equal(berlinHour(new Date('2026-12-01T01:30:00Z')), 2, 'winter: 01:30 UTC is 02:30 Berlin');
    assert.equal(berlinHour(new Date('2026-12-01T00:30:00Z')), 1, 'winter: 00:30 UTC is 01:30 Berlin, so the 00:00 UTC slot skips');
  });
  await test('health passes only after three good readings in a row; a failure resets the streak', async () => {
    const replies = [];
    const fakeFetch = async (url) => {
      if (url.endsWith('/healthz')) return { status: 200, text: async () => 'ok' };
      const next = replies.shift();
      if (next === 'boom') throw Object.assign(new Error('x'), { code: 'ECONNRESET' });
      return { status: next, text: async () => (next === 200 ? 'ready' : 'not ready') };
    };
    replies.push(200, 503, 200, 200, 200); // readyz readings: a failure resets the streak, three in a row pass
    const r = await checkHealth('https://example.test', fakeFetch, { attempts: 6, sleep: async () => {} });
    assert.equal(r.ok, true);
    const bad = await checkHealth('https://example.test', async (url) => ({ status: url.endsWith('/healthz') ? 200 : 503, text: async () => 'not ready' }), { attempts: 3, sleep: async () => {} });
    assert.equal(bad.ok, false);
  });
  await test('a full run merges the PR pinned to its verified head, tags it, and reports healthy', async () => {
    const calls = [];
    const pr = { number: 130, base: { ref: 'main' }, head: { ref: 'development', sha: 'abc1234', repo: { full_name: 'kaushik4444/Tableverse' } }, mergeable: true };
    const fakeFetch = async (url, opts = {}) => {
      const method = opts.method || 'GET';
      if (url.includes('/git/matching-refs/')) return { status: 200, ok: true, text: async () => '[]', json: async () => [] };
      if (url.includes('/pulls?state=closed')) return { status: 200, ok: true, text: async () => '[]', json: async () => [] };
      calls.push(`${method} ${url}`);
      const json = (data, status = 200) => ({ status, ok: status < 300, text: async () => JSON.stringify(data), json: async () => data });
      if (url.endsWith('/rules/branches/main?per_page=100') || url.endsWith('/rules/branches/development?per_page=100')) return json(RULES.map((type) => ({ type })));
      if (url.includes('/pulls?state=open')) return json([{ ...pr, number: 130 }]);
      if (url.endsWith('/pulls/130') && method === 'GET') return json(pr);
      if (url.includes('/reviews?per_page=100')) return json([{ user: { login: REVIEWER }, state: 'COMMENTED', commit_id: 'abc1234' }, { user: { login: REVIEWER }, state: 'COMMENTED', commit_id: 'newpush9' }]);
      if (url.includes('/commits/abc1234/check-runs?per_page=100')) return json({ check_runs: greenChecks(shaOf(url)).map((c) => ({ ...c, status: c.status, conclusion: c.conclusion })) });
      if (url.endsWith('/git/ref/heads/development')) return { status: 200, ok: true, text: async () => JSON.stringify({ object: { sha: 'abc1234' } }) };
      if (url.endsWith('/git/ref/heads/main')) return { status: 200, ok: true, text: async () => JSON.stringify({ object: { sha: 'M0' } }) };
      if (url.endsWith('/pulls/130/merge') && method === 'PUT') { assert.equal(JSON.parse(opts.body).sha, 'abc1234', 'the merge is pinned to the verified head'); return json({ sha: 'fff0001' }); }
      if (url.includes('/git/commits/')) return json({ tree: { sha: 'T1' } });
      if (url.endsWith('/git/refs')) return json({}, 201);
      if (url.startsWith('https://api.github.com/graphql')) return json({ data: { repository: { pullRequest: { reviewThreads: { nodes: [{ isResolved: true }], pageInfo: { hasNextPage: false } } } } } });
      if (url.endsWith('/healthz')) return { status: 200, ok: true, text: async () => 'ok' };
      if (url.endsWith('/readyz')) return { status: 200, ok: true, text: async () => 'ready' };
      if (url.endsWith('/requested_reviewers')) return { status: 201, ok: true, text: async () => '{}', json: async () => ({}) };
      throw new Error('unexpected ' + method + ' ' + url);
    };
    const git = {
      gitOutput: (args) => ({ 'rev-parse,origin/development^{tree}': 'T1', 'rev-parse,origin/main^{tree}': 'T0', 'rev-parse,origin/development': 'abc1234', 'rev-parse,origin/main': 'M0' })[args.join(',')] || null,
      mergeTreeOf: () => 'T1',
    };
    const env = { GITHUB_REPOSITORY: 'kaushik4444/Tableverse', GITHUB_TOKEN: 't', GITHUB_EVENT_NAME: 'schedule', PRODUCTION_URL: 'https://example.test' };
    const r = await main({ env, fetchFn: fakeFetch, now: new Date('2026-12-01T01:30:00Z'), git, sleep: async () => {} });
    assert.equal(r.outcome, 'released');
    assert.ok(calls.some((c) => c.startsWith('POST https://api.github.com/repos/kaushik4444/Tableverse/git/refs') || c.includes('/git/refs')));
  });
  await test('a head that moves between the gate check and the merge is not merged', async () => {
    const pr = { number: 130, base: { ref: 'main' }, head: { ref: 'development', sha: 'abc1234', repo: { full_name: 'kaushik4444/Tableverse' } }, mergeable: true };
    let prReads = 0;
    const merges = [];
    const fakeFetch = async (url, opts = {}) => {
      const method = opts.method || 'GET';
      if (url.includes('/git/matching-refs/')) return { status: 200, ok: true, text: async () => '[]', json: async () => [] };
      if (url.includes('/pulls?state=closed')) return { status: 200, ok: true, text: async () => '[]', json: async () => [] };
      const json = (data) => ({ status: 200, ok: true, text: async () => JSON.stringify(data), json: async () => data });
      if (url.includes('/rules/branches/')) return json(RULES.map((type) => ({ type })));
      if (url.includes('/pulls?state=open')) return json([{ ...pr }]);
      if (url.endsWith('/pulls/130') && method === 'GET') { prReads += 1; return json(prReads === 1 ? pr : { ...pr, head: { ...pr.head, sha: 'newpush9' } }); }
      if (url.includes('/reviews?per_page=100')) return json([{ user: { login: REVIEWER }, state: 'COMMENTED', commit_id: 'abc1234' }, { user: { login: REVIEWER }, state: 'COMMENTED', commit_id: 'newpush9' }]);
      if (url.includes('/commits/abc1234/check-runs?per_page=100') || url.includes('/commits/newpush9/check-runs?per_page=100')) return json({ check_runs: greenChecks(shaOf(url)) });
      if (url.startsWith('https://api.github.com/graphql')) return json({ data: { repository: { pullRequest: { reviewThreads: { nodes: [], pageInfo: { hasNextPage: false } } } } } });
      if (url.endsWith('/git/ref/heads/development')) return { status: 200, ok: true, text: async () => JSON.stringify({ object: { sha: 'abc1234' } }) };
      if (url.endsWith('/git/ref/heads/main')) return { status: 200, ok: true, text: async () => JSON.stringify({ object: { sha: 'M0' } }) };
      if (url.endsWith('/merge') && method === 'PUT') { merges.push(url); return json({ sha: 'x' }); }
      if (url.endsWith('/requested_reviewers')) return { status: 201, ok: true, text: async () => '{}', json: async () => ({}) };
      throw new Error('unexpected ' + method + ' ' + url);
    };
    const git = { gitOutput: (args) => ({ 'rev-parse,origin/development^{tree}': 'T1', 'rev-parse,origin/main^{tree}': 'T0', 'rev-parse,origin/development': 'abc1234', 'rev-parse,origin/main': 'M0' })[args.join(',')] || null, mergeTreeOf: () => 'T1' };
    const env = { GITHUB_REPOSITORY: 'kaushik4444/Tableverse', GITHUB_TOKEN: 't', GITHUB_EVENT_NAME: 'schedule', PRODUCTION_URL: 'https://example.test' };
    const r = await main({ env, fetchFn: fakeFetch, now: new Date('2026-12-01T01:30:00Z'), git, sleep: async () => {} });
    assert.equal(r.outcome, 'block');
    assert.equal(merges.length, 0, 'nothing is merged when the head moved');
  });
  await test('development moving after the gates were read, but before the merge, blocks the merge', async () => {
    const pr = { number: 130, base: { ref: 'main' }, head: { ref: 'development', sha: 'abc1234', repo: { full_name: 'kaushik4444/Tableverse' } }, mergeable: true };
    const merges = [];
    const fakeFetch = async (url, opts = {}) => {
      const method = opts.method || 'GET';
      if (url.includes('/git/matching-refs/')) return { status: 200, ok: true, text: async () => '[]', json: async () => [] };
      if (url.includes('/pulls?state=closed')) return { status: 200, ok: true, text: async () => '[]', json: async () => [] };
      const json = (data) => ({ status: 200, ok: true, text: async () => JSON.stringify(data), json: async () => data });
      if (url.includes('/rules/branches/')) return json(RULES.map((type) => ({ type })));
      if (url.includes('/pulls?state=open')) return json([pr]);
      if (url.endsWith('/pulls/130') && method === 'GET') return json(pr);
      if (url.includes('/reviews?per_page=100')) return json([{ user: { login: REVIEWER }, state: 'COMMENTED', commit_id: 'abc1234' }, { user: { login: REVIEWER }, state: 'COMMENTED', commit_id: 'newpush9' }]);
      if (url.includes('/check-runs?per_page=100')) return json({ check_runs: greenChecks(shaOf(url)) });
      if (url.startsWith('https://api.github.com/graphql')) return json({ data: { repository: { pullRequest: { reviewThreads: { nodes: [], pageInfo: { hasNextPage: false } } } } } });
      if (url.endsWith('/git/ref/heads/development')) return json({ object: { sha: 'def5678' } });
      if (url.endsWith('/git/ref/heads/main')) return json({ object: { sha: 'M0' } });
      if (url.endsWith('/merge') && method === 'PUT') { merges.push(url); return json({ sha: 'x' }); }
      if (url.endsWith('/requested_reviewers')) return { status: 201, ok: true, text: async () => '{}', json: async () => ({}) };
      throw new Error('unexpected ' + method + ' ' + url);
    };
    const git = { gitOutput: (args) => ({ 'rev-parse,origin/development^{tree}': 'T1', 'rev-parse,origin/main^{tree}': 'T0', 'rev-parse,origin/development': 'abc1234', 'rev-parse,origin/main': 'M0' })[args.join(',')] || null, mergeTreeOf: () => 'T1' };
    const r = await main({ env: { GITHUB_REPOSITORY: 'kaushik4444/Tableverse', GITHUB_TOKEN: 't', GITHUB_EVENT_NAME: 'schedule', PRODUCTION_URL: 'https://example.test' }, fetchFn: fakeFetch, now: new Date('2026-12-01T01:30:00Z'), git, sleep: async () => {} });
    assert.equal(r.outcome, 'block');
    assert.equal(merges.length, 0, 'nothing is merged when development moved');
  });
  await test('a dry run also reports a missing PRODUCTION_URL, so the blocker shows before a real release', async () => {
    const pr = { number: 130, base: { ref: 'main' }, head: { ref: 'development', sha: 'abc1234', repo: { full_name: 'kaushik4444/Tableverse' } }, mergeable: true };
    const fakeFetch = async (url, opts = {}) => {
      const method = opts.method || 'GET';
      const json = (data) => ({ status: 200, ok: true, text: async () => JSON.stringify(data), json: async () => data });
      if (url.includes('/git/matching-refs/')) return json([]);
      if (url.includes('/pulls?state=closed')) return { status: 200, ok: true, text: async () => '[]', json: async () => [] };
      if (url.includes('/rules/branches/')) return json(RULES.map((type) => ({ type })));
      if (url.includes('/pulls?state=open')) return json([pr]);
      if (url.endsWith('/pulls/130') && method === 'GET') return json(pr);
      if (url.includes('/reviews?per_page=100')) return json([{ user: { login: REVIEWER }, state: 'COMMENTED', commit_id: 'abc1234' }, { user: { login: REVIEWER }, state: 'COMMENTED', commit_id: 'newpush9' }]);
      if (url.includes('/check-runs?per_page=100')) return json({ total_count: 6, check_runs: greenChecks(shaOf(url)) });
      if (url.startsWith('https://api.github.com/graphql')) return json({ data: { repository: { pullRequest: { reviewThreads: { nodes: [], pageInfo: { hasNextPage: false } } } } } });
      if (url.endsWith('/git/ref/heads/development')) return json({ object: { sha: 'abc1234' } });
      if (url.endsWith('/git/ref/heads/main')) return json({ object: { sha: 'M0' } });
      if (url.endsWith('/requested_reviewers')) return { status: 201, ok: true, text: async () => '{}', json: async () => ({}) };
      throw new Error('unexpected ' + method + ' ' + url);
    };
    const git = { gitOutput: (args) => ({ 'rev-parse,origin/development^{tree}': 'T1', 'rev-parse,origin/main^{tree}': 'T0', 'rev-parse,origin/development': 'abc1234', 'rev-parse,origin/main': 'M0' })[args.join(',')] || null, mergeTreeOf: () => 'T1' };
    const r = await main({ env: { GITHUB_REPOSITORY: 'kaushik4444/Tableverse', GITHUB_TOKEN: 't', GITHUB_EVENT_NAME: 'workflow_dispatch', DRY_RUN: 'true' }, fetchFn: fakeFetch, now: new Date('2026-12-01T01:30:00Z'), git, sleep: async () => {} });
    assert.equal(r.outcome, 'block');
    // The workflow's first step stops when everything is ready (this fake GitHub refuses any merge), whoever approves the second one.
    const step = (more, now) => main({ env: { GITHUB_REPOSITORY: 'kaushik4444/Tableverse', GITHUB_TOKEN: 't', GITHUB_EVENT_NAME: 'schedule', PRODUCTION_URL: 'https://example.test', STOP_BEFORE_MERGE: 'true', ...more }, fetchFn: fakeFetch, now: new Date(now), git, sleep: async () => {} });
    assert.equal((await step({}, '2026-12-01T01:30:00Z')).outcome, 'ready', 'ready, and nothing merged');
    assert.equal((await step({}, '2026-12-01T13:30:00Z')).outcome, 'skip', 'outside the night window the first step does nothing');
    assert.equal((await step({ APPROVED: 'true' }, '2026-12-01T13:30:00Z')).outcome, 'ready', 'an approval in the afternoon still counts');
  });
  await test('a second scheduled run on the same Berlin day does nothing (the autumn rollback has two 02:xx slots)', async () => {
    const fakeFetch = async (url, opts = {}) => {
      const json = (data) => ({ status: 200, ok: true, text: async () => JSON.stringify(data), json: async () => data });
      if (url.includes('/git/matching-refs/tags/release-2026-10-25-')) return json([{ ref: 'refs/tags/release-2026-10-25-fff0001' }]);
      if (url.includes('/pulls?state=closed')) return json([]);
      if (url.endsWith('/requested_reviewers')) return { status: 201, ok: true, text: async () => '{}', json: async () => ({}) };
      throw new Error('unexpected ' + (opts.method || 'GET') + ' ' + url);
    };
    const env = { GITHUB_REPOSITORY: 'kaushik4444/Tableverse', GITHUB_TOKEN: 't', GITHUB_EVENT_NAME: 'schedule', PRODUCTION_URL: 'https://example.test' };
    const r = await main({ env, fetchFn: fakeFetch, now: new Date('2026-10-25T01:30:00Z'), git: { gitOutput: () => 'T1', mergeTreeOf: () => 'T1' }, sleep: async () => {} });
    assert.equal(r.outcome, 'skip');
  });
  await test('a release PR merged today counts even when its tag was never written', async () => {
    const fakeFetch = async (url, opts = {}) => {
      const json = (data) => ({ status: 200, ok: true, text: async () => JSON.stringify(data), json: async () => data });
      if (url.includes('/git/matching-refs/')) return json([]);
      if (url.includes('/pulls?state=closed')) return json([{ number: 130, merged_at: '2026-10-25T00:20:00Z', head: { ref: 'development', repo: { full_name: 'kaushik4444/Tableverse' } } }]);
      if (url.endsWith('/requested_reviewers')) return { status: 201, ok: true, text: async () => '{}', json: async () => ({}) };
      throw new Error('unexpected ' + (opts.method || 'GET') + ' ' + url);
    };
    const env = { GITHUB_REPOSITORY: 'kaushik4444/Tableverse', GITHUB_TOKEN: 't', GITHUB_EVENT_NAME: 'schedule', PRODUCTION_URL: 'https://example.test' };
    const r = await main({ env, fetchFn: fakeFetch, now: new Date('2026-10-25T01:30:00Z'), git: { gitOutput: () => 'T1', mergeTreeOf: () => 'T1' }, sleep: async () => {} });
    assert.equal(r.outcome, 'skip');
  });
  await test('a fork PR from a branch named development does not count as today\'s release', async () => {
    const fakeFetch = async (url, opts = {}) => {
      const json = (data) => ({ status: 200, ok: true, text: async () => JSON.stringify(data), json: async () => data });
      if (url.includes('/git/matching-refs/')) return json([]);
      if (url.includes('/pulls?state=closed')) return json([{ number: 99, merged_at: '2026-10-25T00:20:00Z', head: { ref: 'development', repo: { full_name: 'someone/Tableverse' } } }]);
      if (url.includes('/rules/branches/')) return json(RULES.map((type) => ({ type })));
      if (url.includes('/pulls?state=open')) return json([]);
      if (url.endsWith('/requested_reviewers')) return { status: 201, ok: true, text: async () => '{}', json: async () => ({}) };
      throw new Error('unexpected ' + (opts.method || 'GET') + ' ' + url);
    };
    const env = { GITHUB_REPOSITORY: 'kaushik4444/Tableverse', GITHUB_TOKEN: 't', GITHUB_EVENT_NAME: 'schedule', PRODUCTION_URL: 'https://example.test', DRY_RUN: 'true' };
    const git = { gitOutput: (args) => ({ 'rev-parse,origin/development^{tree}': 'T1', 'rev-parse,origin/main^{tree}': 'T0', 'rev-parse,origin/development': 'abc1234', 'rev-parse,origin/main': 'M0' })[args.join(',')] || null, mergeTreeOf: () => 'T1' };
    const r = await main({ env, fetchFn: fakeFetch, now: new Date('2026-10-25T01:30:00Z'), git, sleep: async () => {} });
    assert.equal(r.outcome, 'dry-run');
  });
  await test('an endless closed-PR list stops the run instead of reading an incomplete scan as no release', async () => {
    let calls = 0;
    const fakeFetch = async (url, opts = {}) => {
      const json = (data) => ({ status: 200, ok: true, text: async () => JSON.stringify(data), json: async () => data });
      if (url.includes('/git/matching-refs/')) return json([]);
      if (url.includes('/pulls?state=closed')) {
        calls += 1;
        return json(Array.from({ length: 100 }, (_, i) => ({ number: i, merged_at: null, head: { ref: 'feature', repo: { full_name: 'kaushik4444/Tableverse' } } })));
      }
      if (url.endsWith('/requested_reviewers')) return { status: 201, ok: true, text: async () => '{}', json: async () => ({}) };
      throw new Error('unexpected ' + (opts.method || 'GET') + ' ' + url);
    };
    const env = { GITHUB_REPOSITORY: 'kaushik4444/Tableverse', GITHUB_TOKEN: 't', GITHUB_EVENT_NAME: 'schedule', PRODUCTION_URL: 'https://example.test' };
    await assert.rejects(
      main({ env, fetchFn: fakeFetch, now: new Date('2026-10-25T01:30:00Z'), git: { gitOutput: () => 'T1', mergeTreeOf: () => 'T1' }, sleep: async () => {} }),
      /refusing to release without a complete scan/,
    );
    assert.equal(calls, 50);
  });
  await test('no PRODUCTION_URL: the release is blocked before anything is merged', async () => {
    const pr = { number: 130, base: { ref: 'main' }, head: { ref: 'development', sha: 'abc1234', repo: { full_name: 'kaushik4444/Tableverse' } }, mergeable: true };
    const merges = [];
    const fakeFetch = async (url, opts = {}) => {
      const method = opts.method || 'GET';
      const json = (data) => ({ status: 200, ok: true, text: async () => JSON.stringify(data), json: async () => data });
      if (url.includes('/git/matching-refs/')) return json([]);
      if (url.includes('/pulls?state=closed')) return { status: 200, ok: true, text: async () => '[]', json: async () => [] };
      if (url.includes('/rules/branches/')) return json(RULES.map((type) => ({ type })));
      if (url.includes('/pulls?state=open')) return json([pr]);
      if (url.endsWith('/pulls/130') && method === 'GET') return json(pr);
      if (url.includes('/reviews?per_page=100')) return json([{ user: { login: REVIEWER }, state: 'COMMENTED', commit_id: 'abc1234' }, { user: { login: REVIEWER }, state: 'COMMENTED', commit_id: 'newpush9' }]);
      if (url.includes('/check-runs?per_page=100')) return json({ total_count: 6, check_runs: greenChecks(shaOf(url)) });
      if (url.startsWith('https://api.github.com/graphql')) return json({ data: { repository: { pullRequest: { reviewThreads: { nodes: [], pageInfo: { hasNextPage: false } } } } } });
      if (url.endsWith('/git/ref/heads/development')) return json({ object: { sha: 'abc1234' } });
      if (url.endsWith('/git/ref/heads/main')) return json({ object: { sha: 'M0' } });
      if (url.endsWith('/merge') && method === 'PUT') { merges.push(url); return json({ sha: 'x' }); }
      if (url.endsWith('/requested_reviewers')) return { status: 201, ok: true, text: async () => '{}', json: async () => ({}) };
      throw new Error('unexpected ' + method + ' ' + url);
    };
    const git = { gitOutput: (args) => ({ 'rev-parse,origin/development^{tree}': 'T1', 'rev-parse,origin/main^{tree}': 'T0', 'rev-parse,origin/development': 'abc1234', 'rev-parse,origin/main': 'M0' })[args.join(',')] || null, mergeTreeOf: () => 'T1' };
    const r = await main({ env: { GITHUB_REPOSITORY: 'kaushik4444/Tableverse', GITHUB_TOKEN: 't', GITHUB_EVENT_NAME: 'schedule' }, fetchFn: fakeFetch, now: new Date('2026-12-01T01:30:00Z'), git, sleep: async () => {} });
    assert.equal(r.outcome, 'block');
    assert.equal(merges.length, 0);
  });
  await test('main that does not match the checked tree after the merge is reported as a mismatch, and no tag is written', async () => {
    const pr = { number: 130, base: { ref: 'main' }, head: { ref: 'development', sha: 'abc1234', repo: { full_name: 'kaushik4444/Tableverse' } }, mergeable: true };
    const tags = [];
    const fakeFetch = async (url, opts = {}) => {
      const method = opts.method || 'GET';
      const json = (data) => ({ status: 200, ok: true, text: async () => JSON.stringify(data), json: async () => data });
      if (url.includes('/git/matching-refs/')) return json([]);
      if (url.includes('/pulls?state=closed')) return { status: 200, ok: true, text: async () => '[]', json: async () => [] };
      if (url.includes('/rules/branches/')) return json(RULES.map((type) => ({ type })));
      if (url.includes('/pulls?state=open')) return json([pr]);
      if (url.endsWith('/pulls/130') && method === 'GET') return json(pr);
      if (url.includes('/reviews?per_page=100')) return json([{ user: { login: REVIEWER }, state: 'COMMENTED', commit_id: 'abc1234' }, { user: { login: REVIEWER }, state: 'COMMENTED', commit_id: 'newpush9' }]);
      if (url.includes('/check-runs?per_page=100')) return json({ total_count: 6, check_runs: greenChecks(shaOf(url)) });
      if (url.startsWith('https://api.github.com/graphql')) return json({ data: { repository: { pullRequest: { reviewThreads: { nodes: [], pageInfo: { hasNextPage: false } } } } } });
      if (url.endsWith('/git/ref/heads/development')) return json({ object: { sha: 'abc1234' } });
      if (url.endsWith('/git/ref/heads/main')) return json({ object: { sha: 'M0' } });
      if (url.endsWith('/merge') && method === 'PUT') return json({ sha: 'fff0001' });
      if (url.includes('/git/commits/')) return json({ tree: { sha: 'OTHER' } });
      if (url.endsWith('/git/refs')) { tags.push(url); return json({}, 201); }
      if (url.endsWith('/requested_reviewers')) return { status: 201, ok: true, text: async () => '{}', json: async () => ({}) };
      throw new Error('unexpected ' + method + ' ' + url);
    };
    const git = { gitOutput: (args) => ({ 'rev-parse,origin/development^{tree}': 'T1', 'rev-parse,origin/main^{tree}': 'T0', 'rev-parse,origin/development': 'abc1234', 'rev-parse,origin/main': 'M0' })[args.join(',')] || null, mergeTreeOf: () => 'T1' };
    const r = await main({ env: { GITHUB_REPOSITORY: 'kaushik4444/Tableverse', GITHUB_TOKEN: 't', GITHUB_EVENT_NAME: 'schedule', PRODUCTION_URL: 'https://example.test' }, fetchFn: fakeFetch, now: new Date('2026-12-01T01:30:00Z'), git, sleep: async () => {} });
    assert.equal(r.outcome, 'mismatch');
    assert.equal(r.code, 1);
    assert.equal(tags.length, 0, 'no release tag for a release that does not match');
  });
  await test('check runs beyond the first page are read, so a failure on page two blocks the release', async () => {
    const pr = { number: 130, base: { ref: 'main' }, head: { ref: 'development', sha: 'abc1234', repo: { full_name: 'kaushik4444/Tableverse' } }, mergeable: true };
    const many = Array.from({ length: 100 }, (_, i) => ({ id: i + 1, name: 'extra ' + i, status: 'completed', conclusion: 'success' }));
    const fakeFetch = async (url, opts = {}) => {
      const method = opts.method || 'GET';
      const json = (data) => ({ status: 200, ok: true, text: async () => JSON.stringify(data), json: async () => data });
      if (url.includes('/git/matching-refs/')) return json([]);
      if (url.includes('/pulls?state=closed')) return { status: 200, ok: true, text: async () => '[]', json: async () => [] };
      if (url.includes('/rules/branches/')) return json(RULES.map((type) => ({ type })));
      if (url.includes('/pulls?state=open')) return json([pr]);
      if (url.endsWith('/pulls/130') && method === 'GET') return json(pr);
      if (url.includes('/reviews?per_page=100')) return json([{ user: { login: REVIEWER }, state: 'COMMENTED', commit_id: 'abc1234' }, { user: { login: REVIEWER }, state: 'COMMENTED', commit_id: 'newpush9' }]);
      if (url.includes('/check-runs?per_page=100&page=1')) return json({ total_count: 107, check_runs: [...greenChecks().map((c, i) => ({ ...c, id: i + 1 })), ...many.slice(0, 100 - greenChecks().length)] });
      if (url.includes('/reviews?per_page=100')) return json([{ user: { login: REVIEWER }, state: 'COMMENTED', commit_id: 'abc1234' }, { user: { login: REVIEWER }, state: 'COMMENTED', commit_id: 'newpush9' }]);
      if (url.includes('/check-runs?per_page=100&page=2')) return json({ total_count: 107, check_runs: [{ id: 999, name: 'Production dependency audit', status: 'completed', conclusion: 'failure' }] });
      if (url.startsWith('https://api.github.com/graphql')) return json({ data: { repository: { pullRequest: { reviewThreads: { nodes: [], pageInfo: { hasNextPage: false } } } } } });
      if (url.endsWith('/requested_reviewers')) return { status: 201, ok: true, text: async () => '{}', json: async () => ({}) };
      throw new Error('unexpected ' + method + ' ' + url);
    };
    const git = { gitOutput: (args) => ({ 'rev-parse,origin/development^{tree}': 'T1', 'rev-parse,origin/main^{tree}': 'T0', 'rev-parse,origin/development': 'abc1234', 'rev-parse,origin/main': 'M0' })[args.join(',')] || null, mergeTreeOf: () => 'T1' };
    const r = await main({ env: { GITHUB_REPOSITORY: 'kaushik4444/Tableverse', GITHUB_TOKEN: 't', GITHUB_EVENT_NAME: 'schedule', PRODUCTION_URL: 'https://example.test' }, fetchFn: fakeFetch, now: new Date('2026-12-01T01:30:00Z'), git, sleep: async () => {} });
    assert.equal(r.outcome, 'block');
  });
  await test('the open release PR is looked up by head and base, so a later page cannot hide it', async () => {
    const seen = [];
    const fakeFetch = async (url) => {
      seen.push(url);
      if (url.includes('/git/matching-refs/')) return { status: 200, ok: true, text: async () => '[]', json: async () => [] };
      if (url.includes('/pulls?state=closed')) return { status: 200, ok: true, text: async () => '[]', json: async () => [] };
      const json = (data) => ({ status: 200, ok: true, text: async () => JSON.stringify(data) });
      if (url.includes('/git/matching-refs/')) return json([]);
      if (url.includes('/pulls?state=closed')) return { status: 200, ok: true, text: async () => '[]', json: async () => [] };
      if (url.includes('/rules/branches/')) return json(RULES.map((type) => ({ type })));
      if (url.includes('/pulls?state=open')) return json([]);
      if (url.endsWith('/requested_reviewers')) return { status: 201, ok: true, text: async () => '{}', json: async () => ({}) };
      throw new Error('unexpected ' + url);
    };
    const git = { gitOutput: (args) => ({ 'rev-parse,origin/development^{tree}': 'T1', 'rev-parse,origin/main^{tree}': 'T0', 'rev-parse,origin/development': 'abc1234', 'rev-parse,origin/main': 'M0' })[args.join(',')] || null, mergeTreeOf: () => 'T1' };
    const env = { GITHUB_REPOSITORY: 'kaushik4444/Tableverse', GITHUB_TOKEN: 't', GITHUB_EVENT_NAME: 'schedule', DRY_RUN: 'true' };
    await main({ env, fetchFn: fakeFetch, now: new Date('2026-12-01T01:30:00Z'), git, sleep: async () => {} });
    assert.ok(seen.some((u) => u.includes('head=kaushik4444%3Adevelopment') || u.includes('head=kaushik4444:development')), 'the request filters by head');
  });
  await test('the merge method is a merge commit by default, and squash only when the owner sets RELEASE_MERGE_METHOD=squash', async () => {
    const methods = [];
    for (const extra of [{}, { RELEASE_MERGE_METHOD: 'merge' }, { RELEASE_MERGE_METHOD: 'squash' }]) {
      const pr = { number: 130, base: { ref: 'main' }, head: { ref: 'development', sha: 'abc1234', repo: { full_name: 'kaushik4444/Tableverse' } }, mergeable: true };
      const fakeFetch = async (url, opts = {}) => {
        const method = opts.method || 'GET';
      if (url.includes('/git/matching-refs/')) return { status: 200, ok: true, text: async () => '[]', json: async () => [] };
      if (url.includes('/pulls?state=closed')) return { status: 200, ok: true, text: async () => '[]', json: async () => [] };
        const json = (data, status = 200) => ({ status, ok: status < 300, text: async () => JSON.stringify(data), json: async () => data });
        if (url.includes('/rules/branches/')) return json(RULES.map((type) => ({ type })));
        if (url.includes('/pulls?state=open')) return json([pr]);
        if (url.endsWith('/pulls/130') && method === 'GET') return json(pr);
        if (url.includes('/reviews?per_page=100')) return json([{ user: { login: REVIEWER }, state: 'COMMENTED', commit_id: 'abc1234' }, { user: { login: REVIEWER }, state: 'COMMENTED', commit_id: 'newpush9' }]);
        if (url.includes('/check-runs?per_page=100')) return json({ check_runs: greenChecks(shaOf(url)) });
        if (url.startsWith('https://api.github.com/graphql')) return json({ data: { repository: { pullRequest: { reviewThreads: { nodes: [], pageInfo: { hasNextPage: false } } } } } });
      if (url.endsWith('/git/ref/heads/development')) return { status: 200, ok: true, text: async () => JSON.stringify({ object: { sha: 'abc1234' } }) };
      if (url.endsWith('/git/ref/heads/main')) return { status: 200, ok: true, text: async () => JSON.stringify({ object: { sha: 'M0' } }) };
        if (url.endsWith('/merge') && method === 'PUT') { methods.push(JSON.parse(opts.body).merge_method); return json({ sha: 'fff0001' }); }
        if (url.includes('/git/commits/')) return json({ tree: { sha: 'T1' } });
      if (url.endsWith('/git/refs')) return json({}, 201);
        if (url.endsWith('/healthz')) return { status: 200, ok: true, text: async () => 'ok' };
        if (url.endsWith('/readyz')) return { status: 200, ok: true, text: async () => 'ready' };
        if (url.endsWith('/requested_reviewers')) return { status: 201, ok: true, text: async () => '{}', json: async () => ({}) };
        throw new Error('unexpected ' + method + ' ' + url);
      };
      const git = { gitOutput: (args) => ({ 'rev-parse,origin/development^{tree}': 'T1', 'rev-parse,origin/main^{tree}': 'T0', 'rev-parse,origin/development': 'abc1234', 'rev-parse,origin/main': 'M0' })[args.join(',')] || null, mergeTreeOf: () => 'T1' };
      await main({ env: { GITHUB_REPOSITORY: 'kaushik4444/Tableverse', GITHUB_TOKEN: 't', GITHUB_EVENT_NAME: 'schedule', PRODUCTION_URL: 'https://example.test', ...extra }, fetchFn: fakeFetch, now: new Date('2026-12-01T01:30:00Z'), git, sleep: async () => {} });
    }
    assert.deepEqual(methods, ['merge', 'merge', 'squash']);
  });
  await test('an unknown RELEASE_MERGE_METHOD stops the run before any GitHub call', async () => {
    let calls = 0;
    const fakeFetch = async () => { calls += 1; throw new Error('no GitHub call expected'); };
    await assert.rejects(
      main({ env: { GITHUB_REPOSITORY: 'kaushik4444/Tableverse', GITHUB_TOKEN: 't', GITHUB_EVENT_NAME: 'schedule', PRODUCTION_URL: 'https://example.test', RELEASE_MERGE_METHOD: 'rebase' }, fetchFn: fakeFetch, now: new Date('2026-12-01T01:30:00Z'), git: { gitOutput: () => 'T1', mergeTreeOf: () => 'T1' }, sleep: async () => {} }),
      /RELEASE_MERGE_METHOD must be "merge"/,
    );
    assert.equal(calls, 0);
  });
  await test('mergeMethodOf: merge when unset, empty or "merge" (any case and spacing); squash only for squash; anything else throws', async () => {
    const { mergeMethodOf } = require('../scripts/release/promote');
    assert.equal(mergeMethodOf({}), 'merge');
    assert.equal(mergeMethodOf({ RELEASE_MERGE_METHOD: '' }), 'merge');
    assert.equal(mergeMethodOf({ RELEASE_MERGE_METHOD: ' Merge ' }), 'merge');
    assert.equal(mergeMethodOf({ RELEASE_MERGE_METHOD: ' SQUASH ' }), 'squash');
    assert.throws(() => mergeMethodOf({ RELEASE_MERGE_METHOD: 'rebase' }), /RELEASE_MERGE_METHOD must be "merge"/);
  });
  await test('every docs/RELEASES.md section that promote.js points to exists as a heading', async () => {
    const fs = require('node:fs');
    const path = require('node:path');
    const source = fs.readFileSync(path.join(__dirname, '..', 'scripts', 'release', 'promote.js'), 'utf8');
    const runbook = fs.readFileSync(path.join(__dirname, '..', 'docs', 'RELEASES.md'), 'utf8');
    // Both orders: docs/RELEASES.md, "Section" and "Section" in docs/RELEASES.md
    const sections = [...new Set([
      ...[...source.matchAll(/docs\/RELEASES\.md,?\s+"([^"]+)"/g)].map((m) => m[1]),
      ...[...source.matchAll(/"([^"]+)"\s+in\s+docs\/RELEASES\.md/g)].map((m) => m[1]),
    ])];
    assert.ok(sections.length >= 2, `promote.js names at least two runbook sections (found ${sections.length})`);
    for (const section of sections) {
      assert.match(runbook, new RegExp(`^#{2,4} ${section.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'm'), `missing runbook heading "${section}"`);
    }
  });
  await test('only the newest run per check name counts: an older green run cannot pass a newer running one', async () => {
    const { latestRuns } = require('../scripts/release/promote');
    const runs = [
      { id: 10, name: REVIEW_CHECK, status: 'completed', conclusion: 'success' },
      { id: 42, name: REVIEW_CHECK, status: 'in_progress', conclusion: null },
      { id: 7, name: 'Build and test (Node 20)', status: 'completed', conclusion: 'success' },
      { id: 8, name: 'Build and test (Node 20)', status: 'completed', conclusion: 'failure' },
    ];
    const newest = latestRuns(runs);
    assert.equal(newest.length, 2);
    assert.equal(newest.find((r) => r.name === REVIEW_CHECK).status, 'in_progress');
    assert.equal(newest.find((r) => r.name === 'Build and test (Node 20)').conclusion, 'failure');
    const checks = newest.map((r) => ({ name: r.name, status: r.status, conclusion: r.conclusion }));
    const d = decide(base({ openPrs: [{ number: 130 }], pr: goodPr({ checks, reviewConclusion: 'in_progress' }) }));
    assert.equal(d.action, 'block');
  });
  await test('a duplicate run after the release finds no changes and does nothing', async () => {
    const env = { GITHUB_REPOSITORY: 'kaushik4444/Tableverse', GITHUB_TOKEN: 't', GITHUB_EVENT_NAME: 'schedule' };
    const fakeFetch = async (url) => {
      const json = (data) => ({ status: 200, ok: true, text: async () => JSON.stringify(data) });
      if (url.includes('/git/matching-refs/')) return json([]);
      if (url.includes('/pulls?state=closed')) return { status: 200, ok: true, text: async () => '[]', json: async () => [] };
      if (url.includes('/rules/branches/')) return json(RULES.map((type) => ({ type })));
      if (url.includes('/pulls?state=open')) return json([]);
      if (url.endsWith('/requested_reviewers')) return { status: 201, ok: true, text: async () => '{}', json: async () => ({}) };
      throw new Error('unexpected ' + url);
    };
    const git = { gitOutput: (args) => (args[1].includes('main') ? 'T1' : 'T1'), mergeTreeOf: () => 'T1' };
    const r = await main({ env, fetchFn: fakeFetch, now: new Date('2026-12-01T01:30:00Z'), git, sleep: async () => {} });
    assert.equal(r.outcome, 'skip');
  });

  // A fake GitHub for one release run. checkRuns({ sha }) returns the check runs for the PR head. Returns the outcome of main()
  // and every call made.
  const releaseRun = ({ checkRuns, productionUrl = true }) => {
    const calls = [];
    const pr = { number: 130, base: { ref: 'main' }, head: { ref: 'development', sha: 'abc1234', repo: { full_name: 'kaushik4444/Tableverse' } }, mergeable: true };
    const json = (data, status = 200) => ({ status, ok: status < 300, text: async () => JSON.stringify(data), json: async () => data });
    const fetchFn = async (url, opts = {}) => {
      const method = opts.method || 'GET';
      if (url.includes('/git/matching-refs/')) return json([]);
      if (url.includes('/pulls?state=closed')) return json([]);
      calls.push(`${method} ${url}`);
      if (url.endsWith('/rules/branches/main?per_page=100') || url.endsWith('/rules/branches/development?per_page=100')) return json(RULES.map((type) => ({ type })));
      if (url.includes('/pulls?state=open')) return json([pr]);
      if (url.endsWith('/pulls/130') && method === 'GET') return json(pr);
      if (url.includes('/reviews?per_page=100')) return json([{ user: { login: REVIEWER }, state: 'COMMENTED', commit_id: 'abc1234' }, { user: { login: REVIEWER }, state: 'COMMENTED', commit_id: 'newpush9' }]);
      if (url.includes('/check-runs?per_page=100')) return json({ total_count: 6, check_runs: checkRuns({ sha: shaOf(url) }) });
      if (url.endsWith('/git/ref/heads/development')) return json({ object: { sha: 'abc1234' } });
      if (url.endsWith('/git/ref/heads/main')) return json({ object: { sha: 'M0' } });
      if (url.endsWith('/pulls/130/merge') && method === 'PUT') return json({ sha: 'fff0001' });
      if (url.includes('/git/commits/')) return json({ tree: { sha: 'T1' } });
      if (url.endsWith('/git/refs')) return json({}, 201);
      if (url.startsWith('https://api.github.com/graphql')) return json({ data: { repository: { pullRequest: { reviewThreads: { nodes: [{ isResolved: true }], pageInfo: { hasNextPage: false } } } } } });
      if (url.endsWith('/healthz')) return { status: 200, ok: true, text: async () => 'ok' };
      if (url.endsWith('/readyz')) return { status: 200, ok: true, text: async () => 'ready' };
      throw new Error('unexpected ' + method + ' ' + url);
    };
    const git = {
      gitOutput: (args) => ({ 'rev-parse,origin/development^{tree}': 'T1', 'rev-parse,origin/main^{tree}': 'T0', 'rev-parse,origin/development': 'abc1234', 'rev-parse,origin/main': 'M0' })[args.join(',')] || null,
      mergeTreeOf: () => 'T1',
    };
    const env = { GITHUB_REPOSITORY: 'kaushik4444/Tableverse', GITHUB_TOKEN: 't', GITHUB_EVENT_NAME: 'schedule', ...(productionUrl ? { PRODUCTION_URL: 'https://example.test' } : {}) };
    return { calls, run: () => main({ env, fetchFn, now: new Date('2026-12-01T01:30:00Z'), git, sleep: async () => {} }) };
  };

  await test('a missing Copilot review blocks the release, and nothing is requested from GitHub', async () => {
    const f = releaseRun({ checkRuns: ({ sha }) => greenChecks(sha).filter((c) => c.name !== REVIEW_CHECK) });
    const r = await f.run();
    assert.equal(r.outcome, 'block');
    assert.equal(f.calls.filter((c) => c.includes('requested_reviewers')).length, 0, 'no review is requested');
  });
  await test('a Copilot review still running blocks until it finishes; it is not requested again', async () => {
    const f = releaseRun({ checkRuns: ({ sha }) => greenChecks(sha).map((c) => (c.name === REVIEW_CHECK ? { ...c, status: 'in_progress', conclusion: null } : c)) });
    const r = await f.run();
    assert.equal(r.outcome, 'block');
    assert.equal(f.calls.filter((c) => c.includes('requested_reviewers')).length, 0, 'no review is requested');
  });
  await test('every blocked release fails the run with a Release blocked error, including a missing PRODUCTION_URL', async () => {
    const f = releaseRun({ checkRuns: ({ sha }) => greenChecks(sha), productionUrl: false });
    const logged = [];
    const orig = console.log;
    console.log = (line) => { logged.push(String(line)); };
    let r;
    try { r = await f.run(); } finally { console.log = orig; }
    assert.equal(r.outcome, 'block');
    assert.equal(r.code, 1);
    assert.ok(logged.some((l) => l.startsWith('::error::Release blocked: ') && /PRODUCTION_URL/.test(l)), 'the error names the blocker');
  });

  // The review gate reads the GitHub state through prState(). A small fake client answers the three calls it makes.
  const fakePrClient = ({ reviews, reviewRun, reviewPages }) => {
    const prNumber = 130;
    const check = { id: 5, name: REVIEW_CHECK, status: 'completed', conclusion: 'success', head_sha: 'abc1234', started_at: reviewRun, completed_at: reviewRun };
    return {
      call: async (method, url) => {
        if (url === `/pulls/${prNumber}`) return { data: { base: { ref: 'main' }, head: { ref: 'development', sha: 'abc1234' }, mergeable: true } };
        if (url.includes('/check-runs?per_page=100')) {
          const data = [...REQUIRED_CHECKS.map((name, i) => ({ id: 10 + i, name, status: 'completed', conclusion: 'success' })), check];
          return { data: { total_count: data.length, check_runs: data } };
        }
        const m = url.match(/\/reviews\?per_page=100&page=(\d+)/);
        if (m) return { data: reviewPages ? reviewPages[Number(m[1]) - 1] || [] : (Number(m[1]) === 1 ? reviews : []) };
        throw new Error('unexpected ' + url);
      },
      graphql: async () => ({ repository: { pullRequest: { reviewThreads: { nodes: [], pageInfo: { hasNextPage: false } } } } }),
    };
  };
  const copilotReview = (over = {}) => ({ user: { login: REVIEWER }, state: 'COMMENTED', commit_id: 'abc1234', submitted_at: '2026-12-01T10:05:00Z', ...over });

  await test('a Copilot review submitted before the selected check started does not satisfy the gate for this run', async () => {
    const client = fakePrClient({ reviews: [copilotReview({ submitted_at: '2026-11-30T09:00:00Z' })], reviewRun: '2026-12-01T10:00:00Z' });
    const pr = await prState(client, 'kaushik4444', 'Tableverse', 130);
    assert.equal(pr.reviewSubmitted, false);
    // Copilot needs its submission for this run; CodeRabbit's completed check alone is the gate (see promote.js)
    assert.equal(decide(base({ openPrs: [{ number: 130 }], pr })).action, REVIEW_NEEDS_SUBMISSION ? 'block' : 'merge');
  });

  await test('a Copilot review submitted after the selected check started satisfies the gate', async () => {
    const client = fakePrClient({ reviews: [copilotReview()], reviewRun: '2026-12-01T10:00:00Z' });
    const pr = await prState(client, 'kaushik4444', 'Tableverse', 130);
    assert.equal(pr.reviewSubmitted, true);
    assert.equal(decide(base({ openPrs: [{ number: 130 }], pr })).action, 'merge');
  });

  await test('the review list is read to the end: a matching review on page two still counts', async () => {
    const filler = Array.from({ length: 100 }, () => copilotReview({ commit_id: 'older999' }));
    const client = fakePrClient({ reviewPages: [filler, [copilotReview()]], reviewRun: '2026-12-01T10:00:00Z' });
    const pr = await prState(client, 'kaushik4444', 'Tableverse', 130);
    assert.equal(pr.reviewSubmitted, true);
  });

  await test('CodeRabbit may finish a clean re-review without a submission on each head: its check result is the gate', async () => {
    const pr = goodPr({ reviewSubmitted: false, reviewNeedsSubmission: false });
    assert.equal(decide(base({ openPrs: [{ number: 130 }], pr })).action, 'merge');
    assert.equal(decide(base({ openPrs: [{ number: 130 }], pr: goodPr({ reviewSubmitted: false }) })).action, 'block', 'Copilot still needs its submission');
  });

  console.log(`${passed} daily release tests passed`);
})();
