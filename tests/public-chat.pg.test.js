'use strict';
require('./helpers/env');
// The public community chat on a REAL PostgreSQL, through the running server over WebSockets (throw-away database from
// tests/helpers/testdb.js). Runs only with TEST_DATABASE_URL. Covers what memory mode cannot: roles, blocks, stored reports,
// the admin switch for guest posting, and account deletion scrubbing the public log and reply quotes.
const assert = require('node:assert/strict');
const WebSocket = require('ws');
const { Browser, registerAndVerify } = require('./helpers/auth');
const testdb = require('./helpers/testdb');

let passed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n' + e.stack); process.exitCode = 1; }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, label, ms = 30000) {
  const t0 = Date.now();
  for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t0 > ms) throw new Error('timeout waiting for ' + label); await sleep(25); }
}
const quiet = () => ({ log() {}, warn() {}, error() {} });
const PW = 'TestPass123!';
const POST_GAP = 2100; // one public post per 2 s per player

function socket(port, cookie) {
  const c = { msgs: [], closed: null, ws: new WebSocket(`ws://127.0.0.1:${port}/ws`, { headers: { cookie } }) };
  c.ws.on('open', () => c.ws.send(JSON.stringify({ t: 'hello' })));
  c.ws.on('message', (raw) => { const m = JSON.parse(raw); c.msgs.push(m); if (m.t === 'state') c.room = m.room; });
  c.ws.on('close', (code) => { c.closed = code; });
  c.ws.on('error', () => {});
  c.send = (m) => c.ws.send(JSON.stringify(m));
  c.of = (t) => c.msgs.filter((m) => m.t === t);
  c.welcome = () => c.msgs.find((m) => m.t === 'welcome');
  c.ptexts = () => c.of('pchat').map((m) => m.m.text);
  c.pmsg = (text) => { const hit = c.of('pchat').find((m) => m.m.text === text); return hit && hit.m; };
  c.lastLog = () => c.of('pchatlog').pop();
  c.lastMembers = () => c.of('pmembers').pop();
  c.errors = () => c.of('error').map((m) => m.message);
  c.notices = () => c.of('notice').map((m) => m.text);
  c.guestLockedFor = (feature) => c.of('error').some((m) => m.code === 'guest_locked' && m.feature === feature);
  return c;
}

(async () => {
  const t = await testdb.create(); // exits (SKIPPED) when PostgreSQL tests are not configured
  process.env.GUEST_PLAY_ENABLED = 'true';
  process.env.DATABASE_URL = t.url;
  const socks = [];
  let srv = null;
  try {
    const { start } = require('../server');
    const x = await t.client();
    const q = async (sql, params) => (await x.query(sql, params)).rows;
    srv = await start({ port: 0, trustProxy: false, botDelay: [0, 3], autoAdvanceMs: 20, trickPauseMs: 0, forcedMs: 0, timeScale: 0.01, absentMs: 60000, maxMsgsPerSec: Infinity, matchRetryDelays: [20, 40, 80], matchLog: quiet() });

    let seq = 1;
    const newUser = async (tag, role) => {
      const email = `${tag.toLowerCase()}.pub.${seq++}@test.local`;
      const u = await registerAndVerify(srv.port, { email, username: `${tag.toLowerCase()}pub${seq}`.slice(0, 24), displayName: tag, password: PW });
      const me = (await u.browser.get('/api/auth/session')).json.player;
      if (role) await q('UPDATE players SET role = $2 WHERE id = $1', [me.id, role]);
      return { ...u, id: me.id, tag };
    };
    const connect = async (u) => { const s = socket(srv.port, u.browser.cookieHeader); socks.push(s); await until(() => s.welcome(), 'welcome ' + u.tag); return s; };
    const join = async (s) => { s.send({ t: 'pjoin' }); const n = s.of('pchatlog').length; await until(() => s.of('pchatlog').length > n || s.of('pchatlog').length >= 1, 'log'); };
    const say = async (s, text, extra = {}) => { await sleep(POST_GAP); s.send({ t: 'pchat', text, ...extra }); };

    const owner = await newUser('Olga', 'owner');
    const admin = await newUser('Adam', 'admin');
    const A = await newUser('Alpha');
    const B = await newUser('Beta');
    const C = await newUser('Gamma');
    const D = await newUser('Delta');
    const guestBrowser = new Browser(srv.port); await guestBrowser.csrf();
    const g = await guestBrowser.must('/api/auth/guest', { displayName: 'Gus' });
    const G = { browser: guestBrowser, id: g.json.player.id, tag: 'Gus' };

    const sa = await connect(A); const sb = await connect(B); const sc = await connect(C); const sd = await connect(D);
    const so = await connect(owner); const sad = await connect(admin); const sg = await connect(G);

    console.log('public community chat (PostgreSQL)');

    await test('the first message after joining reaches the sender and every member, with a server-issued id and the account as author', async () => {
      for (const s of [sa, sb, sc]) await join(s);
      await say(sa, 'first message');
      await until(() => sa.ptexts().includes('first message') && sb.ptexts().includes('first message') && sc.ptexts().includes('first message'), 'delivery to all');
      const m = sb.pmsg('first message');
      assert.match(m.mid, /^[0-9a-f-]{36}$/);
      assert.equal(m.id, A.id);
      assert.equal(m.name, 'Alpha');
    });

    await test('roles: registered players, an admin and the owner may post; staff and players are not guests', async () => {
      for (const [s, text] of [[sad, 'admin here'], [so, 'owner here'], [sd, 'delta here']]) {
        await join(s);
        await say(s, text);
        await until(() => sa.ptexts().includes(text), text + ' delivered');
      }
    });

    await test('a guest can read the history but cannot post, is told the switch is locked, and is not listed for anyone', async () => {
      await join(sg);
      const log = await until(() => sg.lastLog(), 'guest history');
      assert.ok(log.messages.some((m) => m.text === 'first message'), 'the guest reads the public history');
      assert.ok(sg.welcome().guestLocked.includes('public_chat_post'));
      await say(sg, 'guest says hi');
      await until(() => sg.guestLockedFor('public_chat_post'), 'locked answer');
      await sleep(300);
      assert.equal(sa.ptexts().includes('guest says hi'), false);
      const list = await until(() => sa.lastMembers(), 'members');
      await sleep(600);
      assert.equal(sa.lastMembers().members.some((m) => m.id === G.id), false, 'guests are never listed');
      assert.ok(sa.lastMembers().count >= 7, 'the count still includes the guest');
    });

    await test('only staff can change the guest posting switch: a player gets 403; an admin opens it, a guest can then post, and closing it stops them', async () => {
      assert.equal((await A.browser.post('/api/admin/guest-features', { feature: 'public_chat_post', enabled: true })).status, 403);
      assert.equal((await G.browser.post('/api/admin/guest-features', { feature: 'public_chat_post', enabled: true })).status, 403);
      assert.equal((await q("SELECT count(*)::int AS n FROM guest_features WHERE feature = 'public_chat_post'"))[0].n, 0, 'nothing stored by the refused calls');
      const open = await admin.browser.post('/api/admin/guest-features', { feature: 'public_chat_post', enabled: true });
      assert.equal(open.status, 200, JSON.stringify(open.json));
      await say(sg, 'guest is allowed now');
      await until(() => sa.ptexts().includes('guest is allowed now'), 'guest message');
      assert.equal(sa.pmsg('guest is allowed now').guest, true, 'marked as a guest');
      assert.equal((await admin.browser.post('/api/admin/guest-features', { feature: 'public_chat_post', enabled: false })).status, 200);
      await say(sg, 'guest after close');
      await sleep(400);
      assert.equal(sa.ptexts().includes('guest after close'), false);
    });

    await test('table chat and public chat stay apart: neither text reaches the other', async () => {
      sa.send({ t: 'create', gameId: 'wizard', visibility: 'public' });
      const code = (await until(() => sa.room, 'table')).code;
      sd.send({ t: 'join', code });
      await until(() => sd.room && sd.room.code === code, 'delta seated');
      await sleep(700);
      sa.send({ t: 'chat', text: 'table only words' });
      await until(() => sd.of('chat').some((m) => m.m.text === 'table only words'), 'table delivery');
      await say(sa, 'public only words');
      await until(() => sb.ptexts().includes('public only words'), 'public delivery');
      assert.equal(sb.ptexts().includes('table only words'), false, 'a non-member never sees table text');
      assert.equal(sd.of('pchat').some((m) => m.m.text === 'table only words'), false, 'table text is not in the public stream, even for someone at the table');
      assert.equal(sd.of('chat').some((m) => m.m.text === 'public only words'), false, 'public text is not in the table stream');
      assert.equal(JSON.stringify(sd.of('chatlog')).includes('public only words'), false);
    });

    await test('blocking: the blocker gets none of the blocked player\'s messages, typing or quotes, in the stream, the history or the member list', async () => {
      const logsBefore = sb.of('pchatlog').length;
      sb.send({ t: 'block', id: A.id });
      await until(() => sb.notices().some((n) => /Blocked/.test(n)), 'block confirmed');
      // the history already on screen is refreshed straight away, without a rejoin
      await until(() => sb.of('pchatlog').length > logsBefore, 'a refreshed public history');
      assert.equal(sb.lastLog().messages.some((m) => m.id === A.id), false, 'earlier messages of the blocked player are gone from the history');
      await say(sa, 'alpha after block');
      await until(() => sc.ptexts().includes('alpha after block'), 'others still get it');
      sa.send({ t: 'ptyping' });
      await sleep(400);
      assert.equal(sb.ptexts().includes('alpha after block'), false, 'not delivered to the blocker');
      assert.equal(sb.of('ptyping').some((m) => m.id === A.id), false, 'no typing either');
      const logs = sb.of('pchatlog').length;
      const lists = sb.of('pmembers').length;
      sb.send({ t: 'pjoin' });
      await until(() => sb.of('pchatlog').length > logs && sb.of('pmembers').length > lists, 'a fresh history and member list');
      const log = sb.lastLog();
      assert.equal(log.messages.some((m) => m.id === A.id), false, 'the history leaves the blocked player out');
      assert.equal(sb.lastMembers().members.some((m) => m.id === A.id), false, 'and so does the member list');
      // a reply to the blocked player's words reaches the blocker with the quote hidden
      const orig = sc.pmsg('alpha after block');
      await say(sc, 'gamma replies', { replyTo: orig.mid });
      await until(() => sb.ptexts().includes('gamma replies'), 'reply arrives');
      assert.deepEqual(sb.pmsg('gamma replies').reply, { mid: orig.mid, hidden: true });
      assert.equal(JSON.stringify(sb.msgs).includes('alpha after block'), false, 'nothing of the blocked words reached the blocker');
      // a block hides one way, as in table chat: the blocker is still heard by the blocked player
      await say(sb, 'beta speaks');
      await until(() => sc.ptexts().includes('beta speaks') && sa.ptexts().includes('beta speaks'), 'others and the blocked player get beta');
      // but neither lists the other for discovery
      const lists2 = sa.of('pmembers').length;
      sa.send({ t: 'pjoin' });
      await until(() => sa.of('pmembers').length > lists2, 'a fresh member list');
      assert.equal(sa.lastMembers().members.some((m) => m.id === B.id), false, 'the blocked player does not see the blocker listed');
    });

    await test('reporting stores the server copy with room code PUBLIC; a repeat is not stored twice; a non-member is refused', async () => {
      const m = sc.pmsg('alpha after block');
      sc.send({ t: 'report', scope: 'public', messageId: m.mid, reason: 'spam', text: 'forged text', id: B.id });
      await until(() => sc.notices().some((n) => /Thanks/.test(n)), 'confirmed');
      const rows = await q('SELECT reporter_id, reported_id, room_code, message_text, reason FROM chat_reports WHERE reporter_id = $1', [C.id]);
      assert.equal(rows.length, 1);
      assert.equal(rows[0].reported_id, A.id, 'the author comes from the server');
      assert.equal(rows[0].room_code, 'PUBLIC');
      assert.equal(rows[0].message_text, 'alpha after block', 'the text is the server copy');
      await sleep(3200);
      sc.send({ t: 'report', scope: 'public', messageId: m.mid, reason: 'spam' });
      await until(() => sc.notices().some((n) => /already reported/.test(n)), 'duplicate answered');
      assert.equal((await q('SELECT count(*)::int AS n FROM chat_reports WHERE reporter_id = $1', [C.id]))[0].n, 1);
      const outsider = await newUser('Zed');
      const sz = await connect(outsider);
      sz.send({ t: 'report', scope: 'public', messageId: m.mid, reason: 'spam' });
      await until(() => sz.errors().some((e) => /community chat/i.test(e)), 'refused');
      assert.equal((await q('SELECT count(*)::int AS n FROM chat_reports WHERE reporter_id = $1', [outsider.id]))[0].n, 0);
    });

    await test('guests cannot report (account-only), and the report is not stored', async () => {
      await sleep(300);
      const m = sc.pmsg('first message');
      sg.send({ t: 'report', scope: 'public', messageId: m.mid, reason: 'spam' });
      await until(() => sg.guestLockedFor('reports'), 'guest refused');
      assert.equal((await q('SELECT count(*)::int AS n FROM chat_reports WHERE reporter_id = $1', [G.id]))[0].n, 0);
    });

    await test('deleting an account scrubs the public log: the name, the words and every reply quote of them, and the member list', async () => {
      await say(sd, 'my name is Delta and I like cheese');
      await until(() => sc.ptexts().includes('my name is Delta and I like cheese'), 'delta message');
      const orig = sc.pmsg('my name is Delta and I like cheese');
      await say(sc, 'cheese is fine', { replyTo: orig.mid });
      await until(() => sd.ptexts().includes('cheese is fine'), 'quote delivered');
      assert.match(sc.pmsg('cheese is fine').reply.text, /Delta/, 'before deleting, the quote carries the words');
      const del = await D.browser.post('/api/me/delete-account', { password: PW });
      assert.equal(del.status, 200, JSON.stringify(del.json));
      await until(() => sd.closed !== null, 'the deleted account is disconnected');
      const late = await newUser('Late');
      const sl = await connect(late);
      sl.send({ t: 'pjoin' });
      const log = await until(() => sl.lastLog(), 'history for a new member');
      await until(() => sl.lastMembers(), 'member list for a new member');
      const text = JSON.stringify(log.messages);
      assert.equal(/Delta|cheese is fine.*Delta/.test(text.replace(/Deleted player/g, '')), false, 'the real name appears nowhere: ' + text.slice(0, 600));
      assert.ok(log.messages.some((m) => m.id === D.id || m.name === 'Deleted player'), 'their messages stay, anonymised');
      const reply = log.messages.find((m) => m.text === 'cheese is fine');
      assert.equal(reply.reply.name, 'Deleted player');
      assert.equal(/Delta/.test(reply.reply.text), false, 'the quote of their words is scrubbed too');
      assert.equal(sl.lastMembers().members.some((m) => m.id === D.id), false, 'no longer listed');
    });

    console.log(`\n${passed} passed`);
  } finally {
    for (const s of socks) { try { s.ws.close(); } catch { /* ignore */ } }
    if (srv) await srv.close();
    await t.drop();
  }
})().catch((e) => { console.error('FAIL public chat pg', e); process.exit(1); });
