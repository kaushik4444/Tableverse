'use strict';
// Reactions on table chat: one tap adds, the next takes back; only the fixed emoji list is accepted; a viewer sees counts
// and their own reaction, never who reacted; reactions from people the viewer blocks are left out.
const assert = require('node:assert/strict');
const cr = require('../lib/chatReactions');

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n' + e.stack); process.exitCode = 1; }
}

console.log('chat reactions');

test('a tap adds the reaction, a second tap takes it back', () => {
  const m = { mid: 'a' };
  assert.equal(cr.toggle(m, 'p1', '👍'), true);
  assert.deepEqual(cr.viewOf(m, 'p1', null), [{ e: '👍', n: 1, mine: true }]);
  cr.toggle(m, 'p1', '👍');
  assert.deepEqual(cr.viewOf(m, 'p1', null), [], 'gone once taken back');
  assert.equal(m.reactions['👍'], undefined, 'an empty emoji is removed from the message');
});

test('an emoji outside the fixed list is refused and changes nothing', () => {
  const m = { mid: 'a' };
  assert.equal(cr.toggle(m, 'p1', '💩'), false);
  assert.equal(cr.toggle(m, 'p1', '<script>'), false);
  assert.equal(cr.toggle(m, 'p1', undefined), false);
  assert.equal(m.reactions, undefined);
  assert.equal(cr.isReaction('👍'), true);
  assert.equal(cr.isReaction('👎'), false);
});

test('counts add up across players, and each viewer sees only their own reaction flag', () => {
  const m = { mid: 'a' };
  cr.toggle(m, 'p1', '😂');
  cr.toggle(m, 'p2', '😂');
  cr.toggle(m, 'p2', '🔥');
  assert.deepEqual(cr.viewOf(m, 'p1', null), [{ e: '😂', n: 2, mine: true }, { e: '🔥', n: 1, mine: false }].sort((a, b) => cr.REACTIONS.indexOf(a.e) - cr.REACTIONS.indexOf(b.e)));
  assert.deepEqual(cr.viewOf(m, 'p3', null), [{ e: '😂', n: 2, mine: false }, { e: '🔥', n: 1, mine: false }].sort((a, b) => cr.REACTIONS.indexOf(a.e) - cr.REACTIONS.indexOf(b.e)));
});

test('the view is in the fixed emoji order, whatever order people reacted in', () => {
  const m = { mid: 'a' };
  cr.toggle(m, 'p1', '😢');
  cr.toggle(m, 'p1', '👍');
  assert.deepEqual(cr.viewOf(m, 'p2', null).map((r) => r.e), ['👍', '😢']);
});

test('no player id is ever in a view', () => {
  const m = { mid: 'a' };
  cr.toggle(m, 'secret-player-id-123', '👏');
  const json = JSON.stringify(cr.viewOf(m, 'other', null));
  assert.ok(!json.includes('secret-player-id-123'));
});

test('reactions from people the viewer has blocked are left out of that viewer\'s counts', () => {
  const m = { mid: 'a' };
  cr.toggle(m, 'annoying', '👍');
  cr.toggle(m, 'friend', '👍');
  assert.deepEqual(cr.viewOf(m, 'me', new Set(['annoying'])), [{ e: '👍', n: 1, mine: false }]);
  assert.deepEqual(cr.viewOf(m, 'me', null), [{ e: '👍', n: 2, mine: false }]);
});

test('a missing message or no reactions gives an empty view, and a bad player id is refused', () => {
  assert.deepEqual(cr.viewOf(null, 'p', null), []);
  assert.deepEqual(cr.viewOf({ mid: 'x' }, 'p', null), []);
  assert.equal(cr.toggle({ mid: 'x' }, 42, '👍'), false, 'a player id must be a string');
});

test('table chat can list who reacted by name, with no ids and no blocked people', () => {
  const m = { mid: 'x' };
  cr.toggle(m, 'p1', '👍'); cr.toggle(m, 'p2', '👍'); cr.toggle(m, 'p3', '😂');
  const names = { p1: 'Ana', p2: 'Ben', p3: 'Cy' };
  // the viewer p2 has blocked p3: p3's 😂 is left out entirely; p2 sees their own 👍 flag and both 👍 names
  const view = cr.viewOf(m, 'p2', new Set(['p3']), (id) => names[id]);
  assert.deepEqual(view, [{ e: '👍', n: 2, mine: true, who: ['Ana', 'Ben'] }],
    'the blocked reactor is left out of the count and the names');
  assert.ok(!JSON.stringify(view).includes('p1') && !JSON.stringify(view).includes('p3'), 'no ids in the view');
});

test('without nameOf (public chat) a view has counts only, no names', () => {
  const m = { mid: 'x' };
  cr.toggle(m, 'p1', '👍');
  const view = cr.viewOf(m, 'p1', null);
  assert.deepEqual(view, [{ e: '👍', n: 1, mine: true }]);
  assert.equal('who' in view[0], false);
});

console.log(`\n${passed} chat-reaction tests passed`);
