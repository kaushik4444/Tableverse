'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { inOrder } = require('../db/sequence');

test('inOrder runs each task after the previous one finishes', async () => {
  const log = [];
  const task = (name, ms) => async () => { log.push(`start ${name}`); await new Promise((r) => setTimeout(r, ms)); log.push(`end ${name}`); return name; };
  const out = await inOrder([task('a', 20), task('b', 1), task('c', 0)]);
  assert.deepEqual(out, ['a', 'b', 'c']);
  assert.deepEqual(log, ['start a', 'end a', 'start b', 'end b', 'start c', 'end c']);
});

test('inOrder stops at the first failure and passes it on', async () => {
  let ran = false;
  await assert.rejects(inOrder([async () => { throw new Error('boom'); }, async () => { ran = true; }]), /boom/);
  assert.equal(ran, false);
});
