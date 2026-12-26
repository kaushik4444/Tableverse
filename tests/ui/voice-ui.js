'use strict';
// Table voice in a real browser: the microphone and speaker buttons in the lobby and in a game, who is in voice, and a REAL
// audio connection between two pages (Chromium's fake microphone) with the setup messages relayed the way the server does.
const assert = require('node:assert/strict');
const { serve, scriptedPage, loadPlaywright, sessionOk, welcome, tableMessages } = require('./harness');
const games = require('../../games');
const { chromium } = loadPlaywright();

let passed = 0; let failed = 0;
async function test(name, fn) { try { await fn(); passed++; console.log('  ok  ' + name); } catch (e) { failed++; console.error('FAIL  ' + name + '\n' + e.stack); } }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, label, ms = 12000) { const t0 = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t0 > ms) throw new Error('timeout waiting for ' + label); await sleep(100); } }

const def = games.get('wizard');
const members = [{ id: 'a', name: 'Ann' }, { id: 'b', name: 'Bo' }].map((m) => ({ ...m, bot: false, avatar: '🧙', connected: true, ping: null, username: null }));
const lobbyRoom = { code: 'ABCDEF', gameId: 'wizard', hostId: 'a', status: 'lobby', voiceTable: true, options: {}, visibility: 'public', seats: 4, min: def.seats.min, max: def.seats.max, seatLabels: null, deadline: null, now: Date.now(), spectators: [], members };
const msgsFor = (id) => [welcome({ id, name: id === 'a' ? 'Ann' : 'Bo', games: games.list(), ice: [], voiceEnabled: true }),{ t: 'state', room: lobbyRoom, view: null }];

(async () => {
  const { server, url } = await serve({ 'GET /api/auth/session': () => sessionOk() });
  // the fake microphone flags are Chromium switches; the other engines run the same voice checks with their own media permissions
  const engineName = chromium.name();
  if (engineName !== 'chromium') { console.log(`voice UI: skipped in ${engineName} (fake-microphone switches are Chromium-only; the Chromium job covers these)`); process.exit(0); }
  const browser = await chromium.launch({ args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
  const sent = (page) => page.evaluate(() => window.__sent.filter((m) => m.t === 'voice' || m.t === 'rtc'));

  await test('with voice switched off on the server, there are no microphone or speaker buttons', async () => {
    const off = msgsFor('a').map((m) => (m.t === 'welcome' ? { ...m, voiceEnabled: false, turnStatus: 'off', ice: [] } : m));
    const { page, ctx } = await scriptedPage(browser, { messages: off });
    await page.goto(url + '/');
    await page.waitForSelector('.code-card');
    assert.equal(await page.locator('.vc-mic').count(), 0, 'no microphone button');
    assert.equal(await page.locator('.vc-spk').count(), 0, 'no speaker button');
    await ctx.close();
  });

  await test('the lobby has a microphone and a speaker button; the mic joins voice and says so to the server', async () => {
    const { page, ctx } = await scriptedPage(browser, { messages: msgsFor('a') });
    await page.goto(url + '/');
    await page.waitForSelector('.code-card');
    assert.equal(await page.locator('.vc-mic').count(), 1);
    assert.equal(await page.locator('.vc-spk').count(), 1);
    assert.equal(await page.getAttribute('.vc-mic', 'aria-pressed'), 'false');
    await page.click('.vc-mic');
    await until(async () => (await sent(page)).some((m) => m.t === 'voice' && m.on === true), 'join message');
    const join = (await sent(page)).find((m) => m.t === 'voice');
    assert.equal(join.muted, false, 'the mic is live after joining with it');
    assert.equal(await page.getAttribute('.vc-mic', 'aria-pressed'), 'true');
    await page.click('.vc-mic'); // second tap mutes, it does not leave
    await until(async () => (await sent(page)).some((m) => m.t === 'voice' && m.muted === true), 'mute message');
    assert.equal(await page.getAttribute('.vc-mic', 'aria-pressed'), 'false');
    await ctx.close();
  });

  await test('the speaker joins as a listener without asking for the microphone', async () => {
    const { page, ctx } = await scriptedPage(browser, { messages: msgsFor('a') });
    await page.goto(url + '/');
    await page.waitForSelector('.code-card');
    await page.click('.vc-spk');
    await until(async () => (await sent(page)).some((m) => m.t === 'voice' && m.on === true), 'join message');
    assert.equal((await sent(page)).find((m) => m.t === 'voice').muted, true, 'listening only: muted');
    assert.equal(await page.getAttribute('.vc-spk', 'aria-pressed'), 'true');
    await page.click('.vc-spk');
    assert.equal(await page.getAttribute('.vc-spk', 'aria-pressed'), 'false', 'the second tap silences everyone');
    await ctx.close();
  });

  await test('people in voice get a little mic in the lobby, a muted one a crossed speaker', async () => {
    const { page, ctx } = await scriptedPage(browser, { messages: msgsFor('a') });
    await page.goto(url + '/');
    await page.waitForSelector('.code-card');
    await page.evaluate(() => window.__push({ t: 'voice', ids: [{ id: 'b', muted: false }] }));
    await page.waitForSelector('.seat[data-vid="b"][data-voice="on"]');
    await page.evaluate(() => window.__push({ t: 'voice', ids: [{ id: 'b', muted: true }] }));
    await page.waitForSelector('.seat[data-vid="b"][data-voice="muted"]');
    assert.equal(await page.locator('.seat[data-vid="a"][data-voice]').count(), 0, 'you are not in voice');
    await ctx.close();
  });

  await test('every game has the buttons in its toolbar, right after the reactions, before the menu', async () => {
    for (const id of ['wizard', 'gofish', 'ludo', 'snakesladders']) {
      const msgs = tableMessages(id, [{ name: 'Ann' }, { name: 'Bo' }, { name: 'Cy' }, { name: 'Di' }], { roomExtra: { voiceTable: true } }).map((m) => (m.t === 'welcome' ? { ...m, voiceEnabled: true } : m));
      const { page, ctx } = await scriptedPage(browser, { messages: msgs, viewport: { width: 360, height: 640 } });
      await page.goto(url + '/');
      await page.waitForSelector('.wz-top .row, .ludo-tools');
      const order = await page.evaluate(() => [...document.querySelector('.wz-top > .row, .ludo-tools').children].map((c) => (c.classList.contains('chat-btn') ? 'chat' : c.classList.contains('vr-wrap') ? 'roster' : c.dataset.act === 'emotes' ? 'emotes' : c.classList.contains('vc-mic') ? 'mic' : c.classList.contains('vc-spk') ? 'speaker' : c.classList.contains('gs-chip') ? 'settings' : c.classList.contains('tb-more-wrap') ? 'more' : 'leave')).join(','));
      assert.equal(order, 'chat,emotes,mic,speaker,roster,more,leave', id); // the roster button sits in front of ⋯ // game settings are in the ⋯ menu now
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
      assert.equal(overflow, false, `${id}: no sideways scroll`);
      await ctx.close();
    }
  });

  /** Two pages joined by a tiny stand-in for the server: the voice list, and setup messages passed to the person they are for. */
  async function pair() {
    const pa = await scriptedPage(browser, { messages: msgsFor('a') });
    const pb = await scriptedPage(browser, { messages: msgsFor('b') });
    const pages = { a: pa.page, b: pb.page };
    await Promise.all([pa.page.goto(url + '/'), pb.page.goto(url + '/')]);
    await Promise.all([pa.page.waitForSelector('.code-card'), pb.page.waitForSelector('.code-card')]);
    const inVoice = new Map(); const seen = { a: 0, b: 0 };
    const pump = setInterval(async () => {
      for (const id of ['a', 'b']) {
        let all; try { all = await pages[id].evaluate(() => window.__sent.filter((m) => m.t === 'voice' || m.t === 'rtc')); } catch { return; }
        while (seen[id] < all.length) {
          const m = all[seen[id]++];
          if (m.t === 'voice') {
            if (m.on) inVoice.set(id, !!m.muted); else inVoice.delete(id);
            const ids = [...inVoice].map(([k, muted]) => ({ id: k, muted }));
            for (const p of Object.values(pages)) p.evaluate((list) => window.__push({ t: 'voice', ids: list }), ids).catch(() => {});
          } else if (m.t === 'rtc' && inVoice.has(m.to)) pages[m.to].evaluate((x) => window.__push(x), { t: 'rtc', from: id, data: m.data }).catch(() => {});
        }
      }
    }, 40);
    return { pages, pa, pb, close: async () => { clearInterval(pump); await pa.ctx.close(); await pb.ctx.close(); } };
  }
  const hasAudio = (page) => page.evaluate(() => { const au = document.querySelector('audio[data-voice-from]'); return !!au && !!au.srcObject && au.srcObject.getAudioTracks().length === 1; });

  await test('two real pages talk to each other: audio flows both ways, and leaving closes it', async () => {
    const { pages, pa, pb, close } = await pair();
    try {
      await pa.page.click('.vc-mic');
      await pb.page.click('.vc-mic');
      for (const id of ['a', 'b']) await until(() => hasAudio(pages[id]), `${id} receives audio from the other`, 20000);
      assert.equal(await pa.page.locator('.seat[data-vid="b"][data-voice="on"]').count(), 1, 'Ann sees Bo in voice');
      await until(() => pa.page.locator('.seat[data-vid="b"].speaking').count(), 'Ann sees Bo speaking (the fake microphone beeps)', 20000);
      await pb.page.click('.vc-mic'); await pb.page.click('.vc-mic'); // mute, unmute: still connected
      assert.equal(await pb.page.locator('audio[data-voice-from]').count(), 1);
      await pb.page.evaluate(() => document.querySelector('.vc-spk').click()); // Bo silences everyone
      assert.equal(await pb.page.evaluate(() => document.querySelector('audio[data-voice-from]').muted), true, 'silenced');
      await pb.page.evaluate(() => document.querySelector('.vc-spk').click());
      assert.equal(await pb.page.evaluate(() => document.querySelector('audio[data-voice-from]').muted), false, 'heard again');
      await pa.page.evaluate(() => window.__push({ t: 'left' })); // Ann leaves the table
      await until(async () => (await pa.page.locator('audio[data-voice-from]').count()) === 0, 'Ann has no audio connection left');
    } finally { await close(); }
  });

  await test('someone who first only listened can start talking later and is heard without reconnecting', async () => {
    const { pages, pa, pb, close } = await pair();
    try {
      await pa.page.click('.vc-spk'); // Ann listens only
      await pb.page.click('.vc-mic'); // Bo talks
      for (const id of ['a', 'b']) await until(() => hasAudio(pages[id]), `${id} has an audio line`, 20000);
      await until(() => pa.page.locator('.seat[data-vid="b"].speaking').count(), 'Ann hears Bo', 20000);
      assert.equal(await pb.page.locator('.seat[data-vid="a"].speaking').count(), 0, 'Ann is silent while she only listens');
      await pa.page.click('.vc-mic'); // now Ann talks
      await until(() => pb.page.locator('.seat[data-vid="a"].speaking').count(), 'Bo hears Ann on the same connection', 20000);
    } finally { await close(); }
  });

  await test('a spectator gets no voice buttons (watchers take a seat first)', async () => {
    const room = { ...lobbyRoom, members: [members[1]], spectators: [{ id: 'a', name: 'Ann', avatar: '🧙', connected: true, ping: null, username: null }] };
    const { page, ctx } = await scriptedPage(browser, { messages: [welcome({ id: 'a', name: 'Ann', games: games.list(), ice: [], voiceEnabled: true }), { t: 'state', room, view: null }] });
    await page.goto(url + '/');
    await page.waitForSelector('.code-card');
    assert.equal(await page.locator('.vc-btn').count(), 0);
    await ctx.close();
  });

  await test('during a game, a roster above the board shows everyone in voice with a microphone and a speaker, muted and silenced ones crossed out', async () => {
    const { tableMessages } = require('./harness');
    // Penalty Rows has no voice markup of its own: the roster is drawn by the table shell for every game
    const msgs = tableMessages('penaltyrows', [{ name: 'Ann', id: 'me' }, { name: 'Bo', id: 'b' }, { name: 'Cy', id: 'c' }], { roomExtra: { voiceTable: true } });
    const { page, ctx } = await scriptedPage(browser, { messages: [{ ...msgs[0], voiceEnabled: true, ice: [] }, msgs[1]] });
    await page.goto(url + '/');
    await page.waitForSelector('.pr-players, .pr-chips, .pr-score, .wz', { timeout: 10000 }).catch(() => {});
    await page.evaluate(() => window.__push({ t: 'voice', ids: [{ id: 'b', muted: true, deaf: false }, { id: 'c', muted: false, deaf: true }] }));
    await page.click('[data-act="voiceRoster"]'); // the roster is a panel in the top bar: open it
    await page.waitForSelector('#voiceRoster .vr-row');
    assert.equal(await page.locator('#voiceRoster .vr-row').count(), 3, 'every seated person is listed, always');
    assert.equal(await page.locator('#voiceRoster .vr-row.out').count(), 1, 'Ann has not joined on this device, so she is dimmed');
    assert.equal(await page.locator('#voiceRoster .vr-row:not(.out)').count(), 2, 'Bo and Cy are in voice');
    const badge = await page.evaluate(() => { const el = document.querySelector('[data-voice]'); return el ? getComputedStyle(el, '::before').content : 'none-found'; });
    assert.ok(badge === 'none' || badge === '""' || badge === 'none-found', 'no per-seat badge in a game: ' + badge);
    assert.equal(await page.locator('#voiceRoster .vr-mic.off').count(), 2, 'Bo is muted, and Ann (not in voice) is shown as off');
    assert.equal(await page.locator('#voiceRoster .vr-spk.off').count(), 2, 'Cy is silenced, and Ann is shown as off');
    assert.equal(await page.locator('#voiceRoster .vr-mic.on').count(), 1, 'Cy talks');
    assert.equal(await page.locator('#voiceRoster .vr-spk.on').count(), 1, 'Bo hears the table');
    await ctx.close();
  });

  await browser.close(); server.close();
  console.log(`\nvoice UI: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
