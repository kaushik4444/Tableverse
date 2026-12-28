'use strict';
/**
 * Release notes that were written after this version was built (scripts/release/notes.js), read from the project's public GitHub releases,
 * so Version history is up to date without anybody editing a file. Read at most once an hour, only on a deployed server, and never in
 * a request's way: without an answer the app shows the notes it was built with.
 * RELEASE_NOTES_REPO names another repository; RELEASE_NOTES=0 turns it off.
 */
const { dataIn } = require('../scripts/release/notes');
const HOUR = 60 * 60 * 1000;

function createReleaseNotes({ env = process.env, fetchFn = fetch, repo = env.RELEASE_NOTES_REPO || require('../package.json').releaseNotes, log = console } = {}) {
  let releases = [], timer = null;
  const on = env.NODE_ENV === 'production' && env.RELEASE_NOTES !== '0' && /^[\w.-]+\/[\w.-]+$/.test(String(repo || ''));
  async function refresh() {
    try {
      const r = await fetchFn(`https://api.github.com/repos/${repo}/releases?per_page=30`, { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'release-notes' }, signal: AbortSignal.timeout(8000) });
      if (!r.ok) throw new Error(`status ${r.status}`);
      const list = await r.json(), byDate = new Map();
      for (const d of (Array.isArray(list) ? list : []).filter((x) => x && !x.draft && !x.prerelease).map((x) => dataIn(x.body)).filter((x) => x && x.items.length)) byDate.set(d.date, [...(byDate.get(d.date) || []), ...d.items]);
      releases = [...byDate].map(([date, items]) => ({ date, items })).sort((a, b) => (a.date < b.date ? 1 : -1));
    } catch (e) { if (log && log.warn) log.warn(`[notes] the release notes could not be read: ${e.message}`); }
    return releases;
  }
  return {
    on, refresh, list: () => releases,
    start() { if (!on || timer) return; refresh(); timer = setInterval(refresh, HOUR); timer.unref(); },
    stop() { clearInterval(timer); timer = null; },
  };
}
module.exports = { createReleaseNotes };
