'use strict';
// Runs the browser UI checks (the files named in package.json's test:ui) several at a time, and prints a summary.
// Each file starts its own server on a free port and its own browser, so they do not share state. Unlike `npm run test:ui`,
// every file runs, also after one has failed, and the output of each failed file is printed.
// UI_JOBS sets how many run at once (default: the CPU count, at most 4).
const { spawn } = require('child_process');
const os = require('os');
const path = require('path');

const root = path.join(__dirname, '..');
const pkg = require(path.join(root, 'package.json'));

// test:ui is a list of groups (npm run test:ui:<group>); collect each group's files, in order, once.
const expandUi = (name, depth = 0) => {
  if (depth > 5) throw new Error('test:ui groups nest too deeply');
  return pkg.scripts[name].split(' && ').flatMap((step) => {
    const group = step.trim().match(/^npm run (\S+)$/);
    return group ? expandUi(group[1], depth + 1) : [...step.matchAll(/node (tests\/ui\/[\w.\-\/]+\.js)/g)].map((m) => m[1]);
  });
};

const files = [...new Set(expandUi('test:ui'))];
const limit = Math.max(1, Math.min(4, Number(process.env.UI_JOBS) || os.cpus().length));
const started = Date.now();
const failed = [];
let next = 0;
let passed = 0;

function runOne(file) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [file], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { out += d; });
    const timer = setTimeout(() => child.kill('SIGKILL'), 30 * 60 * 1000);
    child.on('close', (code) => { clearTimeout(timer); resolve({ file, code, out }); });
  });
}

async function main() {
  const workers = [];
  const pump = async () => {
    while (next < files.length) { // a failure does not stop the others: one run shows everything that is wrong
      const file = files[next++];
      const { code, out } = await runOne(file);
      if (code === 0) {
        passed++;
        console.log(`PASS ${file}`);
      } else {
        failed.push(file);
        console.log(`FAIL ${file} (exit ${code})`);
        if (process.env.GITHUB_ACTIONS) { // shown on the pull request itself, without opening the log
          const why = out.split('\n').filter((l) => /FAIL|Error/.test(l)).slice(0, 4).join(' | ').slice(0, 600);
          console.log(`::error file=${file}::${why.replace(/%/g, '%25').replace(/\r/g, '')}`);
        }
        // print the whole output: a file such as admin-ui.js keeps going after a failed check, so the failing check can be early
        for (const line of out.split('\n').map((l) => l.trimEnd()).filter(Boolean)) console.log(`     ${line.slice(0, 300)}`);
      }
    }
  };
  for (let i = 0; i < limit; i++) workers.push(pump());
  await Promise.all(workers);
  const seconds = Math.round((Date.now() - started) / 1000);
  console.log(`\n${passed} passed, ${failed.length} failed, ${files.length - next} not started (${limit} at a time, ${seconds}s)`);
  if (failed.length) {
    console.error(`Failed: ${failed.join(', ')}`);
    process.exitCode = 1;
  }
}

main().catch((e) => { console.error(e); process.exitCode = 1; });
