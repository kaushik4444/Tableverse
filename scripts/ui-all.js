'use strict';
// Runs every browser UI check file (the list in package.json's test:ui) one after another, even when one fails,
// and prints a summary. The regular test:ui stops at the first failing file; the other-engine CI job uses this so
// it shows how every file behaves in that engine.
const { execFileSync } = require('child_process');
const path = require('path');
const root = path.join(__dirname, '..');
const pkg = require(path.join(root, 'package.json'));
// test:ui is a list of groups (npm run test:ui:<group>); collect each group's files, in order, once.
const expandUi = (name, depth = 0) => {
  if (depth > 5) throw new Error('test:ui groups nest too deeply');
  return pkg.scripts[name].split(' && ').flatMap((step) => {
    const g = step.trim().match(/^npm run (\S+)$/);
    return g ? expandUi(g[1], depth + 1) : [...step.matchAll(/node (tests\/ui\/[\w.\-\/]+\.js)/g)].map((m) => m[1]);
  });
};
const files = [...new Set(expandUi('test:ui'))];
const results = [];
for (const file of files) {
  try {
    execFileSync(process.execPath, [file], { cwd: root, stdio: 'pipe', timeout: 1800000, maxBuffer: 64 * 1024 * 1024 });
    results.push({ file, ok: true });
    console.log(`PASS ${file}`);
  } catch (e) {
    results.push({ file, ok: false });
    console.log(`FAIL ${file}`);
    // the last lines of the file's output hold the failing check and the error; print them so a CI log is enough to act on
    const out = `${e.stdout || ''}${e.stderr || ''}`.split('\n').map((l) => l.trimEnd()).filter(Boolean).slice(-14);
    for (const line of out) console.log(`     ${line.slice(0, 300)}`);
  }
}
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length} of ${results.length} files passed (${process.env.TV_BROWSER || 'chromium'})`);
if (failed.length) { console.log(`failed: ${failed.map((r) => r.file).join(', ')}`); process.exit(1); }
