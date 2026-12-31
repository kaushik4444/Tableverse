'use strict';
require('./helpers/env');
// Coins and hats on a REAL PostgreSQL: one award per saved match, bots/guests/leavers earn nothing, the daily cap, purchases (balance,
// already owned, concurrent double buy), wearing only owned hats, and removal with the account.
const assert = require('node:assert/strict');
const testdb = require('./helpers/testdb');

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
    const matches = require('../db/matches');
    const wallet = require('../db/wallet');
    const mk = async (u, anon = false) => (await q('INSERT INTO players (username, display_name, is_anonymous) VALUES ($1,$2,$3) RETURNING id', [anon ? null : u, u, anon]))[0].id;
    const [ann, bob, gus] = [await mk('ann'), await mk('bob'), await mk('gus', true)];
    const coins = async (id) => (await wallet.shopState(id)).coins;
    const play = (parts, extra = {}) => matches.recordMatch({ matchKey: require('node:crypto').randomUUID(), roomCode: 'ROOM', gameId: 'chess', seats: parts.length, options: {}, completed: true, tableHumans: 2, participants: parts, ...extra });
    const P = (id, seat, over = {}) => ({ playerId: id, name: 'x', seat, score: 0, isWinner: false, isBot: false, leftEarly: false, isGuest: false, ...over });

    await test('a finished game with two people pays 10, the winner 20 plus the first-win bonus of the day', async () => {
      await play([P(ann, 0, { isWinner: true }), P(bob, 1)]);
      assert.equal(await coins(ann), 30);
      assert.equal(await coins(bob), 10);
    });
    await test('a game is paid once: the same match key again pays nothing more', async () => {
      const key = require('node:crypto').randomUUID();
      await matches.recordMatch({ matchKey: key, roomCode: 'R', gameId: 'chess', seats: 2, options: {}, completed: true, tableHumans: 2, participants: [P(ann, 0), P(bob, 1, { isWinner: true })] });
      const a = await coins(ann); const b = await coins(bob);
      await matches.recordMatch({ matchKey: key, roomCode: 'R', gameId: 'chess', seats: 2, options: {}, completed: true, tableHumans: 2, participants: [P(ann, 0), P(bob, 1, { isWinner: true })] });
      assert.equal(await coins(ann), a); assert.equal(await coins(bob), b);
    });
    await test('bots-only tables, leavers, guests and unfinished games earn nothing', async () => {
      const before = [await coins(ann), await coins(bob)];
      await play([P(ann, 0, { isWinner: true }), P(null, 1, { isBot: true })], { tableHumans: 1 });
      await play([P(ann, 0), P(bob, 1, { leftEarly: true, isWinner: true })]);
      await play([P(ann, 0), P(bob, 1)], { completed: false });
      assert.deepEqual([await coins(ann), await coins(bob)].map((c, i) => c - before[i]), [10, 0], 'only the one who stayed earns, and only from the game that finished with two people (+10)');
      await assert.rejects(() => wallet.shopState(gus), /free account/);
    });
    await test('the daily cap bounds what games pay in one UTC day', async () => {
      const c = (await q('INSERT INTO players (username, display_name, is_anonymous) VALUES ($1,$1,FALSE) RETURNING id', ['cap']))[0].id;
      await q("INSERT INTO coin_ledger (player_id, reason, ref, delta) VALUES ($1, 'game', 'seed', 95)", [c]);
      await play([P(c, 0, { isWinner: true }), P(bob, 1)]);
      assert.equal(await coins(c), 100, 'the win was worth 20 but only 5 fit under the cap');
      await play([P(c, 0, { isWinner: true }), P(bob, 1)]);
      assert.equal(await coins(c), 100, 'nothing more today');
      const s = await wallet.shopState(c); assert.equal(s.earnedToday, 100);
    });
    await test('buying: not enough coins, then enough, then already owned', async () => {
      const b = (await q('INSERT INTO players (username, display_name, is_anonymous) VALUES ($1,$1,FALSE) RETURNING id', ['buyer']))[0].id;
      await assert.rejects(() => wallet.buyHat(b, 'beanie'), (e) => e.status === 402 && /more coins/.test(e.message));
      await q("INSERT INTO coin_ledger (player_id, reason, ref, delta) VALUES ($1, 'game', 'gift', 100)", [b]);
      const s = await wallet.buyHat(b, 'beanie');
      assert.equal(s.coins, 40); assert.equal(s.hats.find((h) => h.id === 'beanie').owned, true);
      await assert.rejects(() => wallet.buyHat(b, 'beanie'), (e) => e.status === 409);
      await assert.rejects(() => wallet.buyHat(b, 'nope'), (e) => e.status === 400);
      await assert.rejects(() => wallet.buyHat(b, { $ne: 1 }), (e) => e.status === 400);
    });
    await test('two purchases at the same moment cannot spend the same coins twice', async () => {
      const b = (await q('INSERT INTO players (username, display_name, is_anonymous) VALUES ($1,$1,FALSE) RETURNING id', ['racer']))[0].id;
      await q("INSERT INTO coin_ledger (player_id, reason, ref, delta) VALUES ($1, 'game', 'gift', 100)", [b]);
      const r = await Promise.allSettled([wallet.buyHat(b, 'chef'), wallet.buyHat(b, 'beret'), wallet.buyHat(b, 'chef')]);
      assert.equal(r.filter((x) => x.status === 'fulfilled').length, 1, 'only one of three fits in 100 coins (all cost 100)');
      assert.equal(await coins(b), 0);
    });
    await test('wearing: only an owned hat, and none to take it off', async () => {
      const b = (await q('INSERT INTO players (username, display_name, is_anonymous) VALUES ($1,$1,FALSE) RETURNING id', ['wearer']))[0].id;
      await q("INSERT INTO coin_ledger (player_id, reason, ref, delta) VALUES ($1, 'game', 'gift', 100)", [b]);
      await assert.rejects(() => wallet.equipHat(b, 'cap'), (e) => e.status === 403);
      await wallet.buyHat(b, 'cap');
      assert.deepEqual(await wallet.equipHat(b, 'cap'), { hat: 'cap' });
      assert.equal((await q('SELECT hat FROM players WHERE id = $1', [b]))[0].hat, 'cap');
      assert.equal((await wallet.shopState(b)).equipped, 'cap');
      assert.deepEqual(await wallet.equipHat(b, null), { hat: null });
      await assert.rejects(() => wallet.equipHat(b, 'crown'), (e) => e.status === 403);
      await assert.rejects(() => wallet.equipHat(b, 'x'.repeat(40)), (e) => e.status === 400);
    });
    await test('equipping waits for the match player lock before taking the wallet lock', async () => {
      const b = await mk('lockorder');
      await x.query('BEGIN');
      let equip;
      try {
        await x.query('SELECT id FROM players WHERE id = $1 FOR SHARE', [b]);
        equip = wallet.equipHat(b, null);
        const deadline = Date.now() + 5000;
        while (!(await q("SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND pid <> pg_backend_pid() AND wait_event_type = 'Lock'")).length) {
          if (Date.now() > deadline) throw new Error('equip did not wait for the player lock');
          await new Promise((resolve) => setTimeout(resolve, 20));
        }
        const locked = await q('SELECT pg_try_advisory_xact_lock(hashtextextended($1::text, 7)) AS acquired', [b]);
        assert.equal(locked[0].acquired, true, 'the waiting equip must not hold the wallet lock');
      } finally {
        await x.query('ROLLBACK');
        if (equip) await equip;
      }
    });
    await test('the game of the day pays 20 once, on top of the cap, and counts for its badge', async () => {
      const d = await mk('dayone'), { gameOfDay } = require('../lib/gameOfDay'), wallet2 = require('../db/wallet'), pool = require('../db/pool');
      await require('../lib/gameFlags').load?.();
      const spot = gameOfDay(Date.now(), () => true), other = require('../lib/gameOfDay').LIST.find((g) => g !== spot.id);
      const pay = (gameId, matchId) => pool.withTransaction((c) => wallet2.awardForMatch(c, { matchId, gameId, completed: true, tableHumans: 2, participants: [{ accountId: d }] }));
      const flags = require('../lib/gameFlags'), was = flags.isEnabled; flags.isEnabled = () => true;
      try {
        assert.deepEqual(await pay(other, 'gd-0'), { [d]: 10 }); assert.equal(await wallet2.gameDayDone(d, spot.day), false);
        assert.deepEqual(await pay(spot.id, 'gd-1'), { [d]: 30 }, '10 for the game and 20 for the day');
        assert.deepEqual(await pay(spot.id, 'gd-2'), { [d]: 10 }, 'once a day'); assert.equal(await wallet2.gameDayDone(d, spot.day), true);
        const e = await mk('daycap'); await q("INSERT INTO coin_ledger (player_id, reason, ref, delta) VALUES ($1, 'game', 'full', 100)", [e]);
        assert.deepEqual(await pool.withTransaction((c) => wallet2.awardForMatch(c, { matchId: 'gd-3', gameId: spot.id, completed: true, tableHumans: 2, participants: [{ accountId: e }] })), { [e]: 20 }, 'also when the day is full');
        assert.equal((await wallet2.shopState(e)).earnedToday, 100, 'it does not use up the cap');
        assert.deepEqual(await pool.withTransaction((c) => wallet2.awardForMatch(c, { matchId: 'gd-4', gameId: spot.id, completed: true, tableHumans: 1, participants: [{ accountId: e }] })), {}, 'not against bots');
      } finally { flags.isEnabled = was; }
      assert.equal((await require('../db/tallies').getTallies(d)).gameDays, 1);
    });
    await test('the first-win bonus is paid once a day, counts toward the cap, and badges pay once', async () => {
      const d = await mk('bonus');
      await play([P(d, 0, { isWinner: true }), P(bob, 1)]);
      assert.equal(await coins(d), 30, 'first win of the day: 10 + 10 + 10');
      await play([P(d, 0, { isWinner: true }), P(bob, 1)]);
      assert.equal(await coins(d), 50, 'the second win the same day: no second bonus');
      assert.equal((await wallet.shopState(d)).earnedToday, 50);
      const e = await mk('bonuscap');
      await q("INSERT INTO coin_ledger (player_id, reason, ref, delta) VALUES ($1, 'game', 'seed', 85)", [e]);
      await play([P(e, 0, { isWinner: true }), P(bob, 1)]);
      assert.equal(await coins(e), 100, 'game 15 fits, the bonus is cut to 0: the cap holds');
      const f = await mk('badger');
      let s = await wallet.shopState(f, { earnedBadges: ['first-game', 'first-win', 'not-a-badge'] });
      assert.equal(s.coins, 20, 'two real badges pay 10 each; an unknown id pays nothing');
      s = await wallet.shopState(f, { earnedBadges: ['first-game', 'first-win'] });
      assert.equal(s.coins, 20, 'the second visit pays nothing more');
      assert.equal(s.earnedToday, 0, 'badge coins are outside the daily game cap');
    });
    await test('colours and card backs: buy, wear the right kind only, and back to the default', async () => {
      const g = await mk('stylist');
      await q("INSERT INTO coin_ledger (player_id, reason, ref, delta) VALUES ($1, 'badge', 'seed', 500)", [g]);
      await assert.rejects(() => wallet.equipItem(g, 'colour', 'colour-walnut'), (e) => e.status === 403, 'not owned yet');
      let s = await wallet.buyItem(g, 'colour-walnut');
      assert.equal(s.coins, 500 - require('../lib/shop').priceOf(require('../lib/shop').ITEM_BY_ID.get('colour-walnut')), 'its price today'); assert.equal(s.colours.find((c) => c.id === 'colour-walnut').owned, true);
      await assert.rejects(() => wallet.equipItem(g, 'back', 'colour-walnut'), (e) => e.status === 400, 'a colour is not a card back');
      await assert.rejects(() => wallet.equipItem(g, 'ceiling', null), (e) => e.status === 400);
      await wallet.equipItem(g, 'colour', 'colour-walnut');
      await wallet.buyItem(g, 'back-stripes');
      await wallet.equipItem(g, 'back', 'back-stripes');
      s = await wallet.shopState(g);
      assert.deepEqual(s.wear, { colour: 'colour-walnut', back: 'back-stripes', outfit: null, dice: null, pawn: null, cheer: null, top: null, move: null, char: null });
      await wallet.equipItem(g, 'colour', null);
      assert.equal((await wallet.shopState(g)).wear.colour, null);
    });
    await test('a ledger row cannot have the wrong sign or reason', async () => {
      await assert.rejects(() => q("INSERT INTO coin_ledger (player_id, reason, ref, delta) VALUES ($1, 'game', 'bad', -5)", [ann]));
      await assert.rejects(() => q("INSERT INTO coin_ledger (player_id, reason, ref, delta) VALUES ($1, 'gift', 'bad', 5)", [ann]));
      await assert.rejects(() => q("INSERT INTO coin_ledger (player_id, reason, ref, delta) VALUES ($1, 'badge', 'bad', -5)", [ann]));
      await assert.rejects(() => q("INSERT INTO coin_ledger (player_id, reason, ref, delta) VALUES ($1, 'bonus', 'bad', -5)", [ann]));
    });
    await test('the game-over rewards: the coins of this match, the new balance, and each badge once', async () => {
      const dee = await mk('dee');
      const key = require('node:crypto').randomUUID();
      await play([P(dee, 0, { isWinner: true, score: 3 }), P(bob, 1)], { matchKey: key });
      const r = await wallet.gameRewards(dee, key);
      assert.equal(r.coins, 30, 'the match award and the first-win bonus of the day');
      assert.equal(r.total, await coins(dee), 'the total is the balance after the badges are paid');
      const ids = r.badges.map((b) => b.id);
      assert.ok(ids.includes('first-game') && ids.includes('first-win'), 'the first game and the first win are new badges: ' + ids.join(','));
      const again = await wallet.gameRewards(dee, key);
      assert.deepEqual(again.badges, [], 'a badge is paid once, so a second look shows nothing new');
      assert.equal(again.coins, 30);
      assert.equal(await wallet.gameRewards(gus, key), null, 'a guest gets no rewards');
    });
    const rich = async (name, coinsIn) => { const id = await mk(name); await q("INSERT INTO coin_ledger (player_id, reason, ref, delta) VALUES ($1, 'badge', 'seed', $2)", [id, coinsIn]); return id; };
    await test('a set is bought once, for its own price, and only what is missing is paid for', async () => {
      const { SETS, setPrice } = require('../lib/shop');
      const set = SETS.find((s) => s.id === 'set-chef'), hana = await rich('hana', 1000);
      const s = await wallet.buyItem(hana, set.id);
      assert.equal(s.coins, 1000 - setPrice(set).price, 'the ledger rows of the pieces add up to the set price');
      assert.equal((await q("SELECT 1 FROM coin_ledger WHERE player_id = $1 AND reason = 'buy' AND delta < 0", [hana])).length, set.items.length);
      assert.ok(s.sets.find((x) => x.id === set.id).owned && s.hats.find((h) => h.id === 'chef').owned && s.outfits.find((o) => o.id === 'wear-apron').owned);
      await assert.rejects(() => wallet.buyItem(hana, set.id), /already own/);
      const ivo = await rich('ivo', 1000); await wallet.buyItem(ivo, 'chef'); const before = await coins(ivo);
      assert.equal((await wallet.buyItem(ivo, set.id)).coins, before - setPrice(set, ['chef']).price);
      const poor = await rich('poor', 20);
      await assert.rejects(() => wallet.buyItem(poor, set.id), (e) => e.status === 402 || /more coins/.test(e.message));
      assert.equal(await coins(poor), 20, 'a refused set costs nothing and gives nothing');
      const two = await rich('two', 1000);
      const r = await Promise.allSettled([wallet.buyItem(two, set.id), wallet.buyItem(two, set.id)]);
      assert.equal(r.filter((x) => x.status === 'fulfilled').length, 1, 'a double click buys it once');
    });
    await test('the item of the week is charged at its lower price', async () => {
      const w = require('../lib/shop').weekly(), jo = await rich('joan', 1000);
      assert.equal((await wallet.shopState(jo)).weekly.id, w.id);
      assert.equal((await wallet.buyItem(jo, w.id)).coins, 1000 - w.price);
    });
    await test('outfit, dice, pawns, celebration and tabletop are worn when owned and refused when not', async () => {
      const kim = await rich('kim', 2000);
      delete require('../lib/shop').ITEM_BY_ID.get('move-hop').from; // on sale whatever day the test runs
      for (const [kind, id] of [['outfit', 'wear-cape'], ['dice', 'dice-red'], ['pawn', 'pawn-cat'], ['cheer', 'cheer-stars'], ['top', 'top-birch'], ['move', 'move-hop']]) {
        await assert.rejects(() => wallet.equipItem(kim, kind, id), /Buy this first/);
        await wallet.buyItem(kim, id); await wallet.equipItem(kim, kind, id);
        assert.equal((await wallet.shopState(kim)).wear[kind], id);
      }
      await assert.rejects(() => wallet.equipItem(kim, 'dice', 'pawn-cat'), /not in the shop/);
      await wallet.equipItem(kim, 'outfit', null);
      assert.equal((await wallet.shopState(kim)).wear.outfit, null);
      assert.equal((await require('../db/account').getOwnProfile(kim)).outfit, null);
    });
    await test('tallies: hosting others, a friend at the table, and days the daily goal was met', async () => {
      const all = require('../db/tallies').getTallies, getTallies = async (id) => (({ hosted, withFriends, goalBest }) => ({ hosted, withFriends, goalBest }))(await all(id));
      const [lou, max, zoe] = [await mk('lou'), await mk('max'), await mk('zoe')];
      const [a, b] = [lou, max].sort(); await q('INSERT INTO friendships (player_a_id, player_b_id) VALUES ($1, $2)', [a, b]);
      assert.deepEqual(await getTallies(lou), { hosted: 0, withFriends: 0, goalBest: 0 });
      const key = require('node:crypto').randomUUID();
      await play([P(lou, 0, { hosted: true }), P(max, 1)], { matchKey: key });
      await play([P(lou, 0, { hosted: true }), P(max, 1)], { matchKey: key });
      assert.deepEqual(await getTallies(lou), { hosted: 1, withFriends: 1, goalBest: 0 }, 'the same match counts once');
      assert.deepEqual(await getTallies(max), { hosted: 0, withFriends: 1, goalBest: 0 });
      await play([P(lou, 0, { hosted: true }), P(null, 1, { isBot: true })], { tableHumans: 1 });
      assert.deepEqual(await getTallies(lou), { hosted: 1, withFriends: 1, goalBest: 0 }, 'a table of bots is not hosting');
      await play([P(lou, 0), P(zoe, 1, { leftEarly: true, forfeit: true })]);
      assert.equal((await getTallies(lou)).goalBest, 1, 'the third game of the day meets the goal');
      assert.deepEqual(await getTallies(zoe), { hosted: 0, withFriends: 0, goalBest: 0 }, 'leaving counts for nothing');
      await play([P(lou, 0), P(zoe, 1)]);
      assert.equal((await getTallies(lou)).goalBest, 1, 'the goal is met once a day');
      // yesterday's goal: today's makes it two in a row; a gap starts again and the best stays
      const day = async (n) => { await q('UPDATE player_tallies SET day = day - $2::int, goal_day = goal_day - $2::int WHERE player_id = $1', [lou, n]); for (let i = 0; i < 3; i++) await play([P(lou, 0), P(zoe, 1)]); };
      await day(1); assert.equal((await getTallies(lou)).goalBest, 2);
      await day(1); assert.equal((await getTallies(lou)).goalBest, 3);
      await day(2); assert.equal((await getTallies(lou)).goalBest, 3);
      assert.equal((await q('SELECT goal_run FROM player_tallies WHERE player_id = $1', [lou]))[0].goal_run, 1);
      await q('DELETE FROM players WHERE id = $1', [lou]);
      assert.equal((await q('SELECT 1 FROM player_tallies WHERE player_id = $1', [lou])).length, 0, 'the tally goes with the account');
    });
    await test('the month: games count toward its badge, the badge pays once, and its items are sold only in it', async () => {
      const { seasonOf, NEED } = require('../lib/seasons'), { getTallies, seasonState } = require('../db/tallies'), { achievementsFor } = require('../lib/achievements'), shop = require('../lib/shop');
      const now = seasonOf(), amy = await rich('amy', 1000), bea = await rich('bea', 1);
      for (let i = 0; i < NEED - 1; i++) await play([P(amy, 0), P(bea, 1, i ? {} : { leftEarly: true, forfeit: true })]);
      const badge = async (id) => achievementsFor({ tallies: await getTallies(id) }).find((b) => b.id === `season-${now.key}`);
      assert.deepEqual([(await badge(amy)).have, (await badge(amy)).earned, (await badge(bea)).have], [NEED - 1, false, NEED - 2], 'leaving does not count');
      await play([P(amy, 0), P(bea, 1)]);
      assert.equal((await badge(amy)).earned, true); assert.deepEqual([(await seasonState(amy)).games, (await seasonState(amy)).need], [NEED, NEED]);
      assert.deepEqual(await wallet.claimBadgeCoins(amy, [`season-${now.key}`, 'season-2020-99', 'nope']), [`season-${now.key}`]);
      assert.deepEqual(await wallet.claimBadgeCoins(amy, [`season-${now.key}`]), [], 'paid once');
      const mine = shop.BACKS.find((b) => b.month === now.month), other = shop.BACKS.find((b) => b.month === (now.month % 12) + 1);
      const s = await wallet.shopState(amy);
      assert.equal(s.season.id, now.id); assert.ok(s.backs.some((b) => b.id === mine.id) && !s.backs.some((b) => b.id === other.id), 'only this month’s are listed');
      await assert.rejects(() => wallet.buyItem(amy, other.id), /comes back in/);
      assert.ok((await wallet.buyItem(amy, mine.id)).backs.find((b) => b.id === mine.id).owned);
      await q("INSERT INTO coin_ledger (player_id, reason, ref, delta) VALUES ($1, 'buy', $2, -120)", [amy, other.id]); // bought in another month
      assert.ok((await wallet.shopState(amy)).backs.find((b) => b.id === other.id).owned, 'what you own stays yours');
      await wallet.equipItem(amy, 'back', other.id); assert.equal((await wallet.shopState(amy)).wear.back, other.id);
    });
    await test('deleting the account removes its coins', async () => {
      assert.ok((await q('SELECT 1 FROM coin_ledger WHERE player_id = $1', [ann])).length > 0);
      await q('DELETE FROM players WHERE id = $1', [ann]);
      assert.equal((await q('SELECT 1 FROM coin_ledger WHERE player_id = $1', [ann])).length, 0);
    });
    console.log(passed + ' coin tests passed');
  } catch (e) { console.error('FAIL\n' + e.stack); process.exitCode = 1; }
  finally { try { if (x) await x.end(); } catch { /* ignore */ } await t.drop(); }
})();
