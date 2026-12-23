'use strict';
// Regression for the node-tar advisories Dependabot reported (tar < 8.0.2): the Capacitor CLI extracts its bundled templates
// with tar, so the installed tar must be patched, extract ordinary archives, and refuse a symlink that escapes the target.
// The malicious archive is built by hand here, so the test does not depend on tar's own writer.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { extract } = require('tar');

let passed = 0;
function header({ name, type = '0', size = 0, link = '' }) {
  const h = Buffer.alloc(512, 0);
  h.write(name, 0, 100, 'utf8');
  h.write('0000644\0', 100); h.write('0000000\0', 108); h.write('0000000\0', 116);
  h.write(size.toString(8).padStart(11, '0') + '\0', 124);
  h.write('00000000000\0', 136);
  h.write('        ', 148); // checksum field counts as spaces while summing
  h.write(type, 156, 1, 'ascii');
  h.write(link, 157, 100, 'utf8');
  h.write('ustar\0', 257); h.write('00', 263);
  let sum = 0; for (const b of h) sum += b;
  h.write(sum.toString(8).padStart(6, '0') + '\0 ', 148);
  return h;
}
function archive(entries) {
  const parts = [];
  for (const e of entries) {
    parts.push(header(e));
    if (e.data) { parts.push(Buffer.from(e.data)); parts.push(Buffer.alloc((512 - (e.data.length % 512)) % 512)); }
  }
  parts.push(Buffer.alloc(1024));
  return Buffer.concat(parts);
}
async function test(name, fn) {
  try { await fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n' + e.stack); process.exitCode = 1; }
}

(async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tar-extract-'));
  try {
    await test('the installed tar is at or above the first patched release (8.0.2)', () => {
      const v = require('tar/package.json').version.split('.').map(Number);
      assert.ok(v[0] > 8 || (v[0] === 8 && (v[1] > 0 || v[2] >= 2)), 'tar ' + v.join('.'));
    });

    await test('an ordinary archive extracts into its directory', async () => {
      const dir = path.join(root, 'ok'); fs.mkdirSync(dir);
      const file = path.join(root, 'ok.tar');
      fs.writeFileSync(file, archive([{ name: 'sub/', type: '5' }, { name: 'sub/a.txt', size: 5, data: 'hello' }]));
      await extract({ file, cwd: dir });
      assert.equal(fs.readFileSync(path.join(dir, 'sub', 'a.txt'), 'utf8'), 'hello');
    });

    await test('a symlink that points outside the target is not followed to write a file outside it', async () => {
      const outside = path.join(root, 'outside'); fs.mkdirSync(outside);
      const dir = path.join(root, 'target'); fs.mkdirSync(dir);
      const file = path.join(root, 'evil.tar');
      fs.writeFileSync(file, archive([
        { name: 'evil', type: '2', link: path.relative(dir, outside) }, // relative, climbing out of the target
        { name: 'evil/pwned.txt', size: 4, data: 'pwn!' },
      ]));
      await extract({ file, cwd: dir }).catch(() => {}); // refusing the entry is an acceptable outcome
      assert.equal(fs.existsSync(path.join(outside, 'pwned.txt')), false, 'nothing written outside the target');
    });
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
  console.log(`\n${passed} tar extraction checks passed`);
})().catch((e) => { console.error(e); process.exitCode = 1; });
