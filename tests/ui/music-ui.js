'use strict';
/** Sound that wakes up again, and the table music: off by default, its own volume, silent with the sound off, in a hidden page and in a call. */
const assert = require('node:assert/strict');
const games = require('../../games');
const { serve, scriptedPage, loadPlaywright, welcome, sessionOk } = require('./harness');
const { chromium } = loadPlaywright();
let passed = 0, failed = 0;
async function test(name, fn) { try { await fn(); passed++; console.log('  ok  ' + name); } catch (e) { failed++; console.error('FAIL  ' + name + '\n' + (e.stack || e)); } }

/** A stand-in for the browser's audio that a test can put to sleep, and that counts the notes started. */
function fakeAudio() {
  window.__notes = 0; window.__resumes = 0; window.__audio = null;
  const param = () => ({ value: 0, setValueAtTime() {}, exponentialRampToValueAtTime() {}, setTargetAtTime(v) { this.value = v; } });
  const node = () => ({ gain: param(), frequency: param(), Q: param(), pan: param(), connect: (x) => x, start() { window.__notes++; }, stop() {} });
  window.AudioContext = window.webkitAudioContext = class {
    constructor() { window.__audio = this; this.state = window.__asleep ? 'suspended' : 'running'; this.sampleRate = 8000; this.t0 = performance.now(); }
    get currentTime() { return (performance.now() - this.t0) / 1000; }
    resume() { window.__resumes++; if (!window.__asleep) this.state = 'running'; return Promise.resolve(); }
    createOscillator() { return node(); } createGain() { return node(); } createBiquadFilter() { return node(); } createBufferSource() { return node(); } createStereoPanner() { return node(); }
    createBuffer(c, n) { return { getChannelData: () => new Float32Array(n) }; }
  };
}

(async () => {
  const { server, url } = await serve({ 'GET /api/auth/session': () => sessionOk() });
  const browser = await chromium.launch();
  const open = async (setup) => {
    const r = await scriptedPage(browser, { messages: [welcome({ games: games.list() })] });
    await r.page.addInitScript(fakeAudio);
    if (setup) await r.page.addInitScript(setup);
    await r.page.goto(url + '/'); await r.page.waitForSelector('#app *');
    return r;
  };
  const notes = (page) => page.evaluate(() => window.__notes);

  await test('before the first tap no cue is kept back to sound later; an interrupted iPhone wakes up at the next tap', async () => {
    const { page, ctx } = await open(() => { window.__asleep = true; });
    for (let i = 0; i < 5; i++) await page.evaluate(() => window.CardTable.sound.play('card'));
    assert.equal(await notes(page), 0, 'nothing waits in a sleeping audio context');
    await page.evaluate(() => { window.__asleep = false; });
    await page.mouse.click(5, 5);
    await page.evaluate(() => window.CardTable.sound.play('card'));
    assert.ok(await notes(page) > 0, 'after a tap there is sound');
    await page.evaluate(() => { window.__audio.state = 'interrupted'; window.__resumes = 0; }); // a phone call
    await page.mouse.click(5, 5);
    assert.ok(await page.evaluate(() => window.__resumes > 0 && window.__audio.state === 'running'), 'the next tap wakes the sound');
    await ctx.close();
  });

  await test('music is off until somebody turns it on in Settings; it has its own volume and the choice is kept', async () => {
    const { page, ctx } = await open();
    assert.equal(await page.evaluate(() => Boolean(document.querySelector('script[src="/music.js"]'))), false, 'the player is not even loaded');
    await page.evaluate(() => { const b = document.createElement('button'); b.dataset.act = 'openSettings'; b.id = 'openSettings'; document.getElementById('app').append(b); b.click(); });
    await page.waitForSelector('[data-modal-act="toggleMusic"]');
    assert.equal(await page.getAttribute('[data-modal-act="toggleMusic"]', 'aria-pressed'), 'false');
    assert.equal(await page.locator('[data-music-volume]').count(), 0);
    await page.click('[data-modal-act="toggleMusic"]');
    assert.equal(await page.getAttribute('[data-modal-act="toggleMusic"]', 'aria-pressed'), 'true');
    await page.waitForFunction(() => window.TvMusic, null, { timeout: 4000 });
    const was = await notes(page); await page.waitForFunction((n) => window.__notes > n, was, { timeout: 5000 });
    await page.locator('[data-music-volume]').fill('30');
    assert.equal(await page.evaluate(() => localStorage.getItem('ct_music')), '30');
    await page.evaluate(() => window.CardTable.sound.toggle()); // sound off
    await page.waitForTimeout(700);
    const quiet = await notes(page); await page.waitForTimeout(1300);
    assert.equal(await notes(page), quiet, 'no new notes with the sound off');
    await page.evaluate(() => window.CardTable.sound.toggle());
    await page.waitForFunction((n) => window.__notes > n + 3, quiet, { timeout: 5000 });
    await page.evaluate(() => { window.CardTable.voiceOn = () => true; }); // in a call
    await page.waitForTimeout(700);
    const call = await notes(page); await page.waitForTimeout(1300);
    assert.equal(await notes(page), call, 'no new notes while people talk');
    await ctx.close();
  });

  await browser.close(); server.close();
  console.log(`\nmusic UI: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
