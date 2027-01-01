'use strict';
// public/sw.js: what it shows for a push, what it shows when the player is looking, and where a tap goes.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const load = (windows) => {
  const on = {}, shown = [], opened = [];
  const self = { addEventListener: (k, f) => { on[k] = f; }, skipWaiting() {}, clients: { claim() {}, matchAll: async () => windows, openWindow: async (u) => { opened.push(u); } },
    registration: { showNotification: async (title, o) => { shown.push({ title, ...o, close() { this.closed = true; } }); }, getNotifications: async ({ tag }) => shown.filter((n) => n.tag === tag && !n.closed) } };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'public', 'sw.js'), 'utf8'), { self, location: { origin: 'https://play.example' }, URL, caches: {}, fetch() {} });
  const fire = async (k, e) => { let p; on[k]({ ...e, waitUntil: (x) => { p = x; } }); await p; };
  return { fire, shown, opened };
};
(async () => {
  const data = (o) => ({ data: { json: () => o } });
  let w = load([]);
  await w.fire('push', data({ title: 'Chess', body: 'It’s your turn.', url: '/#ABCDEF', tag: 'turn-ABCDEF' }));
  assert.deepEqual([w.shown[0].title, w.shown[0].tag, w.shown[0].silent, Boolean(w.shown[0].closed)], ['Chess', 'turn-ABCDEF', false, false]);
  await w.fire('push', { data: null }); assert.equal(w.shown[1].title, 'Tableverse', 'a push with no message still shows something');
  await w.fire('notificationclick', { notification: { close() {}, data: { url: '/#ABCDEF' } } });
  await w.fire('notificationclick', { notification: { close() {}, data: { url: 'https://evil.example/x' } } });
  assert.deepEqual(w.opened, ['https://play.example/#ABCDEF', 'https://play.example/'], 'never to another site');
  const posts = []; let focused = 0;
  const page = { url: 'https://play.example/#friends', visibilityState: 'visible', focused: true, postMessage: (m) => posts.push({ ...m }), focus: async () => { focused += 1; } };
  w = load([page]);
  await w.fire('push', data({ title: 'Chess', body: 'x', tag: 't' })); assert.deepEqual([w.shown[0].silent, w.shown[0].closed], [true, true], 'quiet while the player looks');
  await w.fire('push', data({ title: 'Tableverse', body: 'x', tag: 'test', test: true })); assert.deepEqual([w.shown[1].silent, Boolean(w.shown[1].closed)], [false, false], 'a test from Settings is shown to somebody who looks');
  await w.fire('notificationclick', { notification: { close() {}, data: { url: '/#night=1' } } });
  assert.deepEqual([posts, focused, w.opened], [[{ t: 'open', hash: '#night=1' }], 1, []], 'the open page is used');
  console.log('service worker push: all passed');
})().catch((e) => { console.error(e); process.exit(1); });
