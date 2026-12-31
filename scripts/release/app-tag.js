'use strict';
/** Marks the commit an app build was made from: app-android-v1.0.0-263651230. Several builds of one version each get their own tag. */
const VERSION = /^\d+\.\d+\.\d+$/;
function tagName(platform, version, now = new Date(), build = '') {
  if (!['android', 'ios'].includes(platform)) throw new Error('Say android or ios.');
  if (!VERSION.test(version)) throw new Error('mobile/version.json must hold a version like 1.0.0.');
  if (build) return `app-${platform}-v${version}-${build}`; // the number the build itself carries
  const day = Math.floor((now - Date.UTC(now.getUTCFullYear(), 0, 0)) / 864e5);
  const two = (n) => String(n).padStart(2, '0');
  return `app-${platform}-v${version}-${String(now.getUTCFullYear()).slice(2)}${String(day).padStart(3, '0')}${two(now.getUTCHours())}${two(now.getUTCMinutes())}`;
}
module.exports = { tagName, VERSION };

if (require.main === module) {
  const e = process.env, ref = 'refs/tags/' + tagName(process.argv[2], require('../../mobile/version.json').version, new Date(), e.TV_BUILD_NUMBER);
  fetch(`https://api.github.com/repos/${e.GITHUB_REPOSITORY}/git/refs`, { method: 'POST', headers: { authorization: `Bearer ${e.GITHUB_TOKEN}`, accept: 'application/vnd.github+json', 'user-agent': 'tableverse-release' }, body: JSON.stringify({ ref, sha: e.GITHUB_SHA }) })
    .then(async (r) => { if (!r.ok) throw new Error(`The tag could not be written (${r.status}). The build itself is already uploaded.`); console.log('Tagged ' + ref); })
    .catch((err) => { console.error('::error::' + err.message); process.exitCode = 1; });
}
