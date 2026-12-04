'use strict';
// The public community chat on the real server (in-memory mode): separation from table chat, who may join and post,
// guests (read-only until the owner opens the switch), typing, replies, discovery, invitations, reports and rate limits.
require('./helpers/env');
const { sessionSocket, registerAndVerify, Browser } = require('./helpers/auth');
const assert = require('node:assert/strict');
const WebSocket = require('ws');
const { start } = require('../server');
const guestFeatures = require('../lib/guestFeatures');
const pc = require('../lib/publicChat');

const guard = setTimeout(() => { console.error('FAIL public chat test timed out'); process.exit(1); }, 90000);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, label, ms = 6000) {
  const t0 = Date.now();
  for (;;) { const v = fn(); if (v) return v; if (Date.now() - t0 > ms) throw new Error('timeout waiting for ' + label); await sleep(15); }
}
let passed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n' + e.stack); process.exitCode = 1; }
}
function client(port, token) {
  const c = { room: null, tchat: [], pchat: [], plog: null, typing: [], ptyping: [], members: null, errors: [], errs: [], notices: [], ws: new WebSocket(`ws://127.0.0.1:${port}/ws`, sessionSocket(token)) };
  c.send = (m) => c.ws.send(JSON.stringify(m));
  c.ws.on('open', () => c.send({ t: 'hello' }));
  c.ws.on('message', (raw) => {
    const m = JSON.parse(raw);
    if (m.t === 'welcome') { c.id = m.id; c.role = m.role; c.locked = m.guestLocked; }
    if (m.t === 'state') c.room = m.room;
    if (m.t === 'left') c.room = null;
    if (m.t === 'chat' && !m.m.sys) c.tchat.push(m.m);
    if (m.t === 'pchat') c.pchat.push(m.m);
    if (m.t === 'pchatlog') c.plog = m.messages;
    if (m.t === 'reaction') (c.reactions = c.reactions || []).push(m);
    if (m.t === 'ptyping') c.ptyping.push(m);
    if (m.t === 'typing') c.typing.push(m);
    if (m.t === 'pmembers') c.members = m;
    if (m.t === 'notice') c.notices.push(m.text);
    if (m.t === 'error') { c.errors.push(m.message); c.errs.push(m); }
  });
  return c;
}

// ---- pure rules
test('the public log keeps the newest 100 and finds replies by id, never system lines', () => {
  const log = pc.createPublicChat();
  for (let i = 0; i < 130; i++) log.add({ mid: 'm' + i, id: 'a', name: 'A', text: 'hi ' + i });
  assert.equal(log.history().length, 100);
  assert.equal(log.history()[0].mid, 'm30');
  assert.ok(log.find('m129')); assert.equal(log.find('m0'), undefined);
});
test('the channel has a member cap, and a member already in is never refused', () => {
  const log = pc.createPublicChat();
  for (let i = 0; i < pc.MAX_MEMBERS; i++) assert.equal(log.join('p' + i), true);
  assert.equal(log.join('extra'), false);
  assert.equal(log.join('p0'), true);
});
test('passive members are not capped, and an active join is still refused when the active cap is full', () => {
  const log = pc.createPublicChat();
  for (let i = 0; i < pc.MAX_MEMBERS; i++) assert.equal(log.join('p' + i), true);
  assert.equal(log.join('quiet', { passive: true }), true, 'a passive join never fails');
  assert.equal(log.has('quiet'), true);
  assert.equal(log.join('extra'), false, 'an active join is refused while the active cap is full');
  assert.equal(log.join('p0', { passive: true }), true);
  assert.equal(log.isActive('quiet'), false, 'a passive member cannot post, reply, type or share');
  assert.equal(log.leave('quiet'), true);
  assert.equal(log.has('quiet'), false);
});
test('a full active cap still leaves the player a passive member, and says the chat is full', () => {
  const log = pc.createPublicChat();
  for (let i = 0; i < pc.MAX_MEMBERS; i++) log.join('p' + i);
  assert.deepEqual(pc.admitToChat(log, 'late'), { ok: false });
  assert.equal(log.has('late'), true, 'the late player still gets notifications');
  assert.equal(log.isActive('late'), false, 'and cannot post');
  assert.deepEqual(pc.admitToChat(log, 'quiet', { passive: true }), { ok: true });
});
test('a passive member who opens the chat becomes active when there is room', () => {
  const log = pc.createPublicChat();
  assert.equal(log.join('a', { passive: true }), true);
  assert.equal(log.size(), 1);
  assert.equal(log.join('a'), true);
  assert.deepEqual(log.ids(), ['a']);
});
(async () => {
  const srv = await start({ port: 0, trustProxy: false, env: { ...process.env, GUEST_PLAY_ENABLED: 'true' }, botDelay: [0, 3], autoAdvanceMs: 20, trickPauseMs: 0, forcedMs: 0, timeScale: 0.01, absentMs: 60000, maxMsgsPerSec: Infinity, matchLog: { log() {}, warn() {}, error() {} } });
  try {
    const mk = async (name) => {
      const u = await registerAndVerify(srv.port, { email: `${name.toLowerCase()}@test.local`, displayName: name, password: 'TestPass123!', memoryAccount: true });
      const c = client(srv.port, u.token);
      await until(() => c.id, name + ' welcome');
      return c;
    };
    const mkGuest = async (name) => {
      const b = new Browser(srv.port); await b.csrf();
      const r = await b.must('/api/auth/guest', { displayName: name });
      const c = client(srv.port, decodeURIComponent(b.cookies.get('ct_session')));
      await until(() => c.id, name + ' welcome');
      return c;
    };
    const host = await mk('Hosty'); const ann = await mk('Ann'); const bea = await mk('Bea'); const guest = await mkGuest('Gus');
    const join = async (c) => { c.send({ t: 'pjoin' }); await until(() => c.plog, 'log for ' + c.id); };
    const settle = () => sleep(120);

    await test('nobody receives public chat until they join it', async () => {
      await join(ann);
      ann.send({ t: 'pchat', text: 'hello public' });
      await until(() => ann.pchat.length === 1, 'own message ' + JSON.stringify(ann.errors));
      await sleep(550);
      assert.equal(host.pchat.length, 0, 'host has not joined');
      assert.equal(bea.pchat.length, 0);
    });

    await test('the public chat never touches a table chat, and the table chat never reaches the public one', async () => {
      host.send({ t: 'create', gameId: 'wizard', visibility: 'private' });
      await until(() => host.room, 'table');
      await join(host);
      host.send({ t: 'chat', text: 'table secret' });
      await until(() => host.tchat.length === 1, 'table message');
      await sleep(2100);
      host.send({ t: 'pchat', text: 'public hello' });
      await until(() => ann.pchat.some((m) => m.text === 'public hello'), 'public reaches ann');
      assert.equal(ann.pchat.some((m) => m.text === 'table secret'), false, 'table text is not in public chat');
      assert.equal(host.tchat.some((m) => m.text === 'public hello'), false, 'public text is not in the table chat');
      assert.equal(JSON.stringify(ann.tchat).includes('table secret'), false);
    });

    await test('a new member gets the recent public history', async () => {
      await join(bea);
      assert.ok(bea.plog.some((m) => m.text === 'hello public') && bea.plog.some((m) => m.text === 'public hello'));
    });

    await test('posting is rate-limited to one message every two seconds', async () => {
      await sleep(2100);
      const n = bea.pchat.length;
      bea.send({ t: 'pchat', text: 'one' }); bea.send({ t: 'pchat', text: 'two' });
      await until(() => bea.errors.some((e) => /slow down/i.test(e)), 'slow down');
      await sleep(100);
      assert.equal(bea.pchat.length, n + 1);
    });

    await test('a message from someone who has not joined is ignored', async () => {
      const outside = await mk('Outsider');
      outside.send({ t: 'pchat', text: 'sneaky' });
      await sleep(200);
      assert.equal(ann.pchat.some((m) => m.text === 'sneaky'), false);
    });

    await test('a guest can read the public chat but cannot post while the owner switch is off', async () => {
      assert.ok(guest.locked.includes('public_chat_post'), 'the page is told it is locked');
      await join(guest);
      assert.ok(guest.plog.length >= 2, 'guest reads the history');
      guest.send({ t: 'pchat', text: 'guest hi' });
      await until(() => guest.errs.some((e) => e.code === 'guest_locked' && e.feature === 'public_chat_post'), 'locked');
      await sleep(100);
      assert.equal(ann.pchat.some((m) => m.text === 'guest hi'), false);
    });

    await test('guests are not listed for discovery', async () => {
      await until(() => ann.members && ann.members.count >= 5, 'members list');
      assert.equal(ann.members.members.some((m) => m.id === guest.id), false);
      assert.equal(ann.members.count, 5, 'the count includes the guest');
      assert.equal(ann.members.members.length, 2, 'the list is signed-in players other than yourself');
    });

    await test('with the owner switch on a guest can post, marked as a guest; switching it off stops them again', async () => {
      guestFeatures.setOne('public_chat_post', true);
      await sleep(2100);
      guest.send({ t: 'pchat', text: 'guest hi' });
      await until(() => ann.pchat.some((m) => m.text === 'guest hi'), 'guest message');
      assert.equal(ann.pchat.find((m) => m.text === 'guest hi').guest, true);
      guestFeatures.setOne('public_chat_post', false);
      await sleep(2100);
      const before = ann.pchat.length;
      guest.send({ t: 'pchat', text: 'again' });
      await sleep(200);
      assert.equal(ann.pchat.length, before);
    });

    await test('typing in the public chat reaches members only, with the name from the server, and is rate-limited', async () => {
      const outside = await mk('Watcher');
      ann.send({ t: 'ptyping', name: 'Forged' });
      await until(() => bea.ptyping.length === 1, 'bea sees typing');
      assert.deepEqual(bea.ptyping[0], { t: 'ptyping', id: ann.id, name: 'Ann' });
      ann.send({ t: 'ptyping' }); ann.send({ t: 'ptyping' });
      await sleep(150);
      assert.equal(bea.ptyping.length, 1);
      assert.equal(ann.ptyping.length, 0, 'not echoed');
      assert.equal(outside.ptyping.length, 0, 'someone who has not joined sees nothing');
      assert.equal(host.typing.length, 0, 'table typing is a different message');
    });

    await test('a public reply quotes the public message; ids from a table chat or made up give no quote', async () => {
      const orig = ann.pchat.find((m) => m.text === 'hello public');
      await sleep(2100);
      bea.send({ t: 'pchat', text: 'replying', replyTo: orig.mid });
      await until(() => ann.pchat.some((m) => m.text === 'replying'), 'reply');
      assert.deepEqual(ann.pchat.find((m) => m.text === 'replying').reply, { mid: orig.mid, id: ann.id, name: 'Ann', text: 'hello public' });
      const tableMid = host.tchat[0].mid;
      await sleep(2100);
      bea.send({ t: 'pchat', text: 'forged', replyTo: tableMid });
      await until(() => ann.pchat.some((m) => m.text === 'forged'), 'forged');
      assert.equal(ann.pchat.find((m) => m.text === 'forged').reply, undefined);
    });

    await test('leaving the public chat stops delivery; reconnecting needs a fresh join', async () => {
      bea.send({ t: 'pleave' });
      await sleep(100);
      const n = bea.pchat.length;
      await sleep(2100);
      host.send({ t: 'pchat', text: 'after bea left' });
      await until(() => ann.pchat.some((m) => m.text === 'after bea left'), 'delivered');
      assert.equal(bea.pchat.length, n);
    });

    await test('a replacement connection does not inherit public chat membership until it joins itself', async () => {
      const u = await registerAndVerify(srv.port, { email: 'swap@test.local', displayName: 'Swap', password: 'TestPass123!', memoryAccount: true });
      const one = client(srv.port, u.token);
      await until(() => one.id, 'first socket');
      await join(one);
      const two = client(srv.port, u.token);
      await until(() => two.id, 'second socket');
      await until(() => one.ws.readyState === WebSocket.CLOSED, 'the first socket is replaced');
      await sleep(2100);
      ann.send({ t: 'pchat', text: 'after the swap' });
      await until(() => host.pchat.some((m) => m.text === 'after the swap'), 'members get it');
      await sleep(250);
      assert.equal(two.pchat.some((m) => m.text === 'after the swap'), false, 'the new socket has not joined');
      two.send({ t: 'pchat', text: 'sneaky from the new socket' });
      await sleep(250);
      assert.equal(host.pchat.some((m) => m.text === 'sneaky from the new socket'), false, 'and cannot post');
      await join(two);
      await sleep(2100);
      two.send({ t: 'pchat', text: 'now joined' });
      await until(() => host.pchat.some((m) => m.text === 'now joined'), 'after its own pjoin it can post');
    });

    await test('the member list follows table changes: someone who sits down stops being free, and is free again when they leave', async () => {
      const freeOf = (viewer, id) => { const m = viewer.members && viewer.members.members.find((x) => x.id === id); return m && m.free; };
      await join(bea);
      await until(() => freeOf(ann, bea.id) === true, 'bea listed as free');
      bea.send({ t: 'create', gameId: 'wizard', visibility: 'public' });
      await until(() => freeOf(ann, bea.id) === false, 'bea listed as at a table');
      bea.send({ t: 'leave' });
      await until(() => freeOf(ann, bea.id) === true, 'bea free again');
    });

    await test('reporting a public message needs you to be in the public chat; the report names the public chat, not a table', async () => {
      const outsider = await mk('Reporter');
      const mid = ann.pchat[0].mid;
      outsider.send({ t: 'report', scope: 'public', messageId: mid, reason: 'spam' });
      await until(() => outsider.errors.some((e) => /community chat/i.test(e)), 'refused outside the chat');
      const m = require('../lib/moderation').validateReport({ messageId: mid, reason: 'spam' });
      assert.ok(m.messageId, 'the same report shape as table chat');
    });

    await test('unknown message types and bad payloads do not crash it', async () => {
      host.send({ t: 'pchat', text: { a: 1 } }); host.send({ t: 'pchat', text: 'x', replyTo: { a: 1 } }); host.send({ t: 'report', scope: 'public', messageId: 5 });
      await sleep(150);
      host.send({ t: 'ping' });
      await sleep(100);
      assert.equal(host.ws.readyState, 1);
    });
    await test('a reaction on a public message: viewers get counts only, history carries them, a second tap takes it back', async () => {
      await join(host); await join(bea); await join(ann);
      ann.send({ t: 'pchat', text: 'react to this' });
      const sentMsg = await until(() => host.pchat.find((x) => x.text === 'react to this'), 'public message');
      host.send({ t: 'react', mid: sentMsg.mid, e: '👍' });
      const r = await until(() => (bea.reactions || []).find((x) => x.mid === sentMsg.mid), 'public reaction');
      assert.equal(r.scope, 'public');
      assert.deepEqual(r.reactions, [{ e: '👍', n: 1, mine: false }]);
      assert.equal(JSON.stringify(r).includes(host.id), false, 'no reactor id is sent');
      host.plog = null; host.send({ t: 'pjoin' });
      const log = await until(() => host.plog, 'history');
      assert.deepEqual(log.find((x) => x.mid === sentMsg.mid).reactions, [{ e: '👍', n: 1, mine: true }], 'history carries the counts for this viewer');
      await sleep(350); // the server asks for a short gap between reactions
      host.send({ t: 'react', mid: sentMsg.mid, e: '👍' });
      await until(() => (bea.reactions || []).filter((x) => x.mid === sentMsg.mid).length >= 2, 'take back');
      assert.deepEqual(bea.reactions.filter((x) => x.mid === sentMsg.mid).at(-1).reactions, []);
    });
    console.log(`\n${passed} passed`);
  } finally {
    clearTimeout(guard);
    await srv.close();
    process.exit(process.exitCode || 0);
  }
})().catch((e) => { console.error(e); process.exit(1); });
