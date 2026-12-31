'use strict';
require('./helpers/env');
// Friend invites and special characters on a REAL PostgreSQL: who can be linked, when both sides are paid, that it happens once, the limit,
// the gift, and that a special character can only be worn by somebody who owns it.
const assert = require('node:assert/strict');
const testdb = require('./helpers/testdb');
const R = require('../lib/invites');

let passed = 0;
async function test(name, fn) { try { await fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n' + e.stack); process.exitCode = 1; } }

(async () => {
  const t = await testdb.create();
  process.env.DATABASE_URL = t.url;
  let x = null;
  try {
    await require('../db/migrate').migrate();
    x = await t.client();
    const q = async (sql, params) => (await x.query(sql, params)).rows;
    const invites = require('../db/invites'), wallet = require('../db/wallet'), matches = require('../db/matches');
    let seq = 0;
    const mk = async (u, { days = 0, verified = true, anon = false } = {}) => {
      const id = (await q("INSERT INTO players (username, display_name, is_anonymous, created_at) VALUES ($1, $2, $3, NOW() - ($4::int * INTERVAL '1 day') + ($5::int * INTERVAL '1 millisecond')) RETURNING id", [anon ? null : u, u, anon, days, ++seq]))[0].id;
      if (!anon) await q("INSERT INTO auth_identities (player_id, provider, provider_user_id, email, email_verified_at) VALUES ($1, 'email', $2, $2, $3)", [id, `${u}@example.test`, verified ? new Date() : null]);
      return id;
    };
    const play = (a, b) => matches.recordMatch({ matchKey: require('node:crypto').randomUUID(), roomCode: 'ROOM', gameId: 'chess', seats: 2, options: {}, completed: true, tableHumans: 2,
      participants: [a, b].map((id, seat) => ({ playerId: id, name: 'x', seat, score: 0, isWinner: false, isBot: false, leftEarly: false, isGuest: false })) });
    const ledger = (id) => q("SELECT reason, ref, delta FROM coin_ledger WHERE player_id = $1 AND reason IN ('invite', 'gift') ORDER BY reason, ref", [id]);
    const [ann, other] = [await mk('ann', { days: 90 }), await mk('other', { days: 90 })];
    const join = async (u, o) => { const id = await mk(u, o); await invites.link(id, 'ann'); return id; };

    await test('a new account is linked once; old accounts, guests, unknown names, yourself and people who already played are refused', async () => {
      const ben = await mk('ben');
      assert.deepEqual(await invites.link(ben, ' Ann '), { games: R.INVITE_GAMES, coins: R.FRIEND_COINS });
      await assert.rejects(() => invites.link(ben, 'other'), (e) => e.status === 409, 'the first link stays');
      assert.equal((await q('SELECT inviter_id FROM friend_invites WHERE friend_id = $1', [ben]))[0].inviter_id, ann);
      await assert.rejects(() => invites.link(other, 'ann'), (e) => e.status === 409);
      const fresh = await mk('fresh');
      for (const bad of ['fresh', 'nobody_here']) await assert.rejects(() => invites.link(fresh, bad), (e) => e.status === 409);
      for (const bad of ["x' OR 1=1", '', null, { a: 1 }]) await assert.rejects(() => invites.link(fresh, bad), (e) => e.status === 400);
      await play(fresh, other);
      await assert.rejects(() => invites.link(fresh, 'ann'), (e) => e.status === 409, 'played before');
      const guest = await mk('guest', { anon: true });
      await assert.rejects(() => invites.link(guest, 'ann'), (e) => e.status === 409);
    });
    await test('nothing is paid before the third game; then both sides once, however often it is asked and at the same moment', async () => {
      const cat = await join('cat');
      for (let i = 1; i < R.INVITE_GAMES; i++) await play(cat, other);
      assert.deepEqual(await invites.settle([cat, ann]), []);
      assert.deepEqual((await invites.inviteState(cat)).welcome, { by: 'ann', games: R.INVITE_GAMES - 1 });
      await play(cat, other);
      const all = (await Promise.all([invites.settle([cat]), invites.settle([ann]), invites.settle([cat, ann])])).flat();
      assert.deepEqual(all.map((p) => [p.playerId, p.coins]), [[cat, R.FRIEND_COINS], [ann, R.INVITER_COINS]]);
      assert.deepEqual(await invites.settle([cat, ann]), []);
      assert.deepEqual(await ledger(ann), [{ reason: 'invite', ref: 'friend-1', delta: R.INVITER_COINS }]);
      const s = await invites.inviteState(ann);
      assert.equal(s.paid, 1); assert.equal(s.friends.find((f) => f.username === 'cat').done, true); assert.equal(s.friends.find((f) => f.username === 'ben').games, 0);
      assert.equal((await invites.inviteState(cat)).welcome, null);
    });
    await test('games against bots do not count, and an address that was never confirmed pays nothing until it is', async () => {
      const dot = await join('dot', { verified: false });
      for (let i = 0; i < R.INVITE_GAMES; i++) await play(dot, other);
      assert.deepEqual(await invites.settle([dot]), []);
      await q('UPDATE auth_identities SET email_verified_at = NOW() WHERE player_id = $1', [dot]);
      assert.equal((await invites.settle([dot])).length, 2);
      const eve = await join('eve');
      for (let i = 0; i < 5; i++) await matches.recordMatch({ matchKey: require('node:crypto').randomUUID(), roomCode: 'R', gameId: 'chess', seats: 2, options: {}, completed: true, tableHumans: 1, participants: [{ playerId: eve, name: 'e', seat: 0, score: 0, isWinner: true, isBot: false, leftEarly: false, isGuest: false }, { playerId: null, name: 'bot', seat: 1, score: 0, isWinner: false, isBot: true, leftEarly: false }] });
      assert.deepEqual(await invites.settle([eve]), []);
    });
    await test('the third friend brings the gift, and it stops at the limit; the friend still gets the welcome coins', async () => {
      const ready = async (u) => { const id = await join(u); await q("INSERT INTO coin_ledger (player_id, reason, ref, delta) SELECT $1, 'game', 'seed' || n, 10 FROM generate_series(1, $2::int) n", [id, R.INVITE_GAMES]); return id; };
      const third = await ready('friend3'), paid = await invites.settle([third]);
      assert.match(paid.find((p) => p.playerId === ann).gift, /^Maple/);
      const shop = await wallet.shopState(ann);
      assert.equal(shop.chars.find((c) => c.id === R.GIFT_ITEM).owned, true);
      await assert.rejects(() => wallet.buyItem(ann, R.GIFT_ITEM), (e) => e.status === 409, 'a gift is not sold again');
      const rest = [];
      for (let i = 4; i <= R.MAX_PAID_FRIENDS + 1; i++) rest.push(await ready('friend' + i));
      await Promise.all(rest.map((id) => invites.settle([id]))); // everybody at once
      const rows = await ledger(ann);
      assert.equal(rows.filter((r) => r.reason === 'invite').length, R.MAX_PAID_FRIENDS);
      assert.equal(rows.filter((r) => r.reason === 'gift').length, 1);
      for (const id of rest) assert.equal((await ledger(id)).length, 1);
    });
    await test('a special character: only for its owner, never taken off to nothing, and the avatar everybody sees', async () => {
      const account = require('../db/account');
      await assert.rejects(() => wallet.equipItem(other, 'char', 'pet-ember'), (e) => e.status === 403);
      await assert.rejects(() => account.updateAvatar(other, 'pet-ember', ['🧙']), (e) => e.status === 400);
      await q("INSERT INTO coin_ledger (player_id, reason, ref, delta) VALUES ($1, 'badge', 'seed', 2500)", [other]);
      const before = (await wallet.shopState(other)).coins, price = ITEM('pet-ember').price;
      assert.equal((await wallet.buyItem(other, 'pet-ember')).coins, before - price);
      await wallet.equipItem(other, 'char', 'pet-ember');
      assert.equal((await q('SELECT avatar FROM players WHERE id = $1', [other]))[0].avatar, 'pet-ember');
      assert.equal((await wallet.shopState(other)).wear.char, 'pet-ember');
      await assert.rejects(() => wallet.equipItem(other, 'char', null), (e) => e.status === 400);
    });
    await test('accounts can go: the friend\'s row with them, the inviter\'s only as a link; the console counts the coins', async () => {
      assert.ok((await require('../db/economy').economy({ days: 1 })).earned.invites >= R.MAX_PAID_FRIENDS * R.INVITER_COINS);
      const n = (await q('SELECT COUNT(*)::int AS n FROM friend_invites'))[0].n;
      await q("DELETE FROM players WHERE username = 'cat'");
      assert.equal((await q('SELECT COUNT(*)::int AS n FROM friend_invites'))[0].n, n - 1);
      const last = await join('last');
      await q('DELETE FROM players WHERE id = $1', [ann]);
      assert.equal((await q('SELECT COUNT(*)::int AS n FROM friend_invites WHERE inviter_id IS NOT NULL'))[0].n, 0);
      for (let i = 0; i < R.INVITE_GAMES; i++) await play(last, other);
      assert.deepEqual(await invites.settle([last]), [{ playerId: last, coins: R.FRIEND_COINS }], 'the new friend keeps the welcome gift');
    });
    function ITEM(id) { return require('../lib/shop').ITEM_BY_ID.get(id); }
  } finally {
    if (x) await x.end();
    await require('../db/pool').closePool?.();
    await t.drop();
  }
  console.log(`\n${passed} invite tests passed`);
})().catch((e) => { console.error(e); process.exit(1); });
