'use strict';
/**
 * Stops an app release before it can touch a signing key, unless it runs from main and its GitHub environment asks somebody to approve.
 * GitHub creates a missing environment by itself, without any protection, so this is checked instead of assumed.
 */
async function check({ environment, ref, repo, token, fetchFn = fetch }) {
  if (ref !== 'refs/heads/main') return `Start this workflow from main (it was started from ${String(ref).replace('refs/heads/', '')}).`;
  const r = await fetchFn(`https://api.github.com/repos/${repo}/environments/${environment}`, { headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json', 'user-agent': 'tableverse-release' } });
  if (r.status === 404) return `The environment "${environment}" does not exist yet. Create it under Settings > Environments and add yourself as a required reviewer.`;
  if (!r.ok) return `The environment "${environment}" could not be read (${r.status}).`;
  const rules = (await r.json()).protection_rules || [];
  if (!rules.some((x) => x.type === 'required_reviewers' && (x.reviewers || []).length)) return `The environment "${environment}" has no required reviewer, so a release would start without approval. Add one under Settings > Environments.`;
  return null;
}
module.exports = { check };

if (require.main === module) {
  const e = process.env;
  check({ environment: process.argv[2], ref: e.GITHUB_REF, repo: e.GITHUB_REPOSITORY, token: e.GITHUB_TOKEN })
    .then((problem) => { if (problem) { console.error('::error::' + problem); process.exitCode = 1; } else console.log('Ready: it waits for approval next.'); })
    .catch((err) => { console.error('::error::' + err.message); process.exitCode = 1; });
}
