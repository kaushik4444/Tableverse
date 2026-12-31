'use strict';
// The privacy notice says GitHub has no access to the database. So no workflow may take a database address from a stored secret or
// variable, and none may run a cleanup script. (CI uses a throwaway PostgreSQL with a password written in the file.)
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const dir = path.join(root, '.github', 'workflows');
const files = fs.readdirSync(dir).filter((f) => /\.ya?ml$/.test(f));
let passed = 0;
function check(name, fn) { fn(); passed++; console.log('  ok  ' + name); }

check('no workflow reads a database address from a secret or variable, or runs a cleanup script', () => {
  assert.ok(files.includes('ci.yml'));
  for (const f of files) {
    const text = fs.readFileSync(path.join(dir, f), 'utf8');
    assert.doesNotMatch(text, /(secrets|vars)\.\w*(DATABASE|POSTGRES|NEON|PG_)\w*/i, f);
    assert.doesNotMatch(text, /scripts\/cleanup-|db-backup|db-restore\.js/, f);
  }
});

check('the privacy notice says the same', () => {
  const notice = fs.readFileSync(path.join(root, 'lib', 'legal', 'privacy.md'), 'utf8');
  assert.match(notice, /\*\*GitHub\*\*[^\n]*It has no access to the database and receives no player data\./);
});

console.log(`\n${passed} workflow checks passed`);
