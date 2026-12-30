/* The sound of wooden pieces on a wooden table, synthesized (Web Audio, no audio files). Mute is remembered per browser. */
(() => {
  'use strict';
  let ctx = null;
  let muted = false;
  try { muted = localStorage.getItem('ct_mute') === '1'; } catch { /* ignore */ }
  // the volume (0 to 100, kept on this device): every sound goes through one gain node, so one setting sets them all
  let volume = 100;
  try { const v = Number(localStorage.getItem('ct_volume')); if (Number.isFinite(v) && localStorage.getItem('ct_volume') !== null) volume = Math.min(100, Math.max(0, v)); } catch { /* ignore */ }
  let music = 0;
  try { music = Math.min(100, Math.max(0, Number(localStorage.getItem('ct_music')) || 0)); } catch { /* ignore */ }
  let master = null;
  function out(a) {
    if (!master) { master = a.createGain(); master.gain.value = volume / 100; master.connect(a.destination); }
    return master;
  }

  // 'suspended' before the first tap; 'interrupted' on an iPhone after a call, a lock or another app's sound
  function wake() { if (ctx && ctx.state !== 'running' && ctx.state !== 'closed') { try { const p = ctx.resume(); if (p && p.catch) p.catch(() => {}); } catch { /* the next tap tries again */ } } }
  let touched = 0; // when the player last tapped or pressed a key
  /** While the browser holds audio back, the clock of the context stands still: every cue would wait and then all would sound at once. Only the cue of the tap itself may wait. */
  const awake = () => { const a = ac(); return Boolean(a) && (a.state === 'running' || Date.now() - touched < 600); };

  function ac() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
    }
    wake();
    return ctx;
  }

  function tone(freq, t0, dur, { type = 'sine', vol = 0.18, slide = 0 } = {}) {
    const a = ac();
    if (!a) return;
    const o = a.createOscillator();
    const g = a.createGain();
    const t = a.currentTime + t0;
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(freq * slide, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(out(a));
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  function noise(t0, dur, vol = 0.2, hp = 1800) {
    const a = ac();
    if (!a) return;
    const buf = a.createBuffer(1, Math.floor(a.sampleRate * dur), a.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
    const s = a.createBufferSource();
    const f = a.createBiquadFilter();
    const g = a.createGain();
    f.type = 'highpass';
    f.frequency.value = hp;
    g.gain.value = vol;
    s.buffer = buf;
    s.connect(f).connect(g).connect(out(a));
    s.start(a.currentTime + t0);
  }

  let noiseBuf = null;
  /** Band-passed noise whose centre frequency sweeps from f0 to f1: the "swish" of a card moving through air. */
  function swish(t0, dur, { vol = 0.3, f0 = 3000, f1 = 900, q = 1 } = {}) {
    const a = ac();
    if (!a) return;
    if (!noiseBuf) {
      noiseBuf = a.createBuffer(1, a.sampleRate, a.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    const s = a.createBufferSource();
    const f = a.createBiquadFilter();
    const g = a.createGain();
    const t = a.currentTime + t0;
    s.buffer = noiseBuf;
    f.type = 'bandpass';
    f.Q.value = q;
    f.frequency.setValueAtTime(f0, t);
    f.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + Math.min(0.012, dur / 3));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(out(a));
    s.start(t, Math.random() * 0.5);
    s.stop(t + dur + 0.03);
  }

  /** Wood on wood: a very short burst of noise rung through a narrow filter. Low is a table, high is a small peg. */
  function knock(freq, t0, { vol = 0.8, dur = 0.09, q = 9 } = {}) {
    const a = ac();
    if (!a) return;
    const n = Math.floor(a.sampleRate * dur);
    const buf = a.createBuffer(1, n, a.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / (n * 0.16));
    const s = a.createBufferSource();
    const f = a.createBiquadFilter();
    const g = a.createGain();
    f.type = 'bandpass';
    f.frequency.value = freq * (0.97 + Math.random() * 0.06); // no two knocks are the same
    f.Q.value = q;
    g.gain.value = vol * 5; // the narrow filter keeps only a sliver of the noise
    s.buffer = buf;
    s.connect(f).connect(g).connect(out(a));
    s.start(a.currentTime + t0);
  }
  /** A tuned wooden bar (like a marimba): the note, its bright overtone that dies at once, and the mallet. */
  function bar(freq, t0, { vol = 0.2, dur = 0.34 } = {}) {
    tone(freq, t0, dur, { type: 'sine', vol });
    tone(freq * 3.93, t0, dur * 0.22, { type: 'sine', vol: vol * 0.3 });
    knock(freq * 2, t0, { vol: vol * 0.3, dur: 0.04, q: 4 });
  }
  // the bars, in one scale (C major pentatonic), so any two cues that overlap still agree
  const D4 = 293.66, G4 = 392, A4 = 440, C5 = 523.25, D5 = 587.33, E5 = 659.25, G5 = 783.99, A5 = 880, C6 = 1046.5;
  const run = (notes, step, opts) => notes.forEach((f, i) => bar(f, i * step, opts));
  const hit = (power) => Math.min(1, Math.max(0.15, power / 1.2));

  const SOUNDS = {
    // a card: the paper, then the table under it
    card: () => { swish(0, 0.08, { vol: 0.2, f0: 3400, f1: 1300, q: 0.8 }); knock(240, 0.05, { vol: 0.55, dur: 0.07, q: 5 }); },
    deal: () => { for (let i = 0; i < 5; i++) { swish(i * 0.06, 0.05, { vol: 0.16, f0: 4000, f1: 1700, q: 0.9 }); knock(230 + i * 14, i * 0.06 + 0.035, { vol: 0.26, dur: 0.05, q: 5 }); } },
    // a trick swept to its winner
    collect: () => { swish(0, 0.26, { vol: 0.24, f0: 900, f1: 2600, q: 0.75 }); knock(300, 0.24, { vol: 0.6, q: 6 }); knock(420, 0.31, { vol: 0.35, q: 7 }); },
    // a piece set down
    place: () => { knock(520, 0, { vol: 0.95, q: 9 }); knock(190, 0.006, { vol: 0.5, dur: 0.1, q: 5 }); },
    // a disc dropped into a column: the fall, then the landing and a small bounce
    fall: () => swish(0, 0.2, { vol: 0.1, f0: 2400, f1: 700, q: 0.9 }),
    land: () => { knock(360, 0, { vol: 1, q: 8 }); knock(430, 0.11, { vol: 0.4, dur: 0.06, q: 8 }); knock(470, 0.17, { vol: 0.18, dur: 0.05, q: 8 }); },
    chat: () => { knock(900, 0, { vol: 0.5, dur: 0.05 }); knock(1150, 0.07, { vol: 0.45, dur: 0.05 }); },
    tick: () => knock(1300, 0, { vol: 0.45, dur: 0.045, q: 12 }),
    // your turn: the token knocks twice on your side of the table, then one clear note
    turn: () => { knock(330, 0, { vol: 0.9, q: 7 }); knock(330, 0.12, { vol: 0.9, q: 7 }); bar(G5, 0.25, { vol: 0.2, dur: 0.4 }); },
    win: () => run([C5, E5, G5, C6], 0.09, { vol: 0.19, dur: 0.36 }),
    lose: () => run([A4, G4, D4], 0.13, { vol: 0.15, dur: 0.34 }),
    round: () => run([G4, C5], 0.13, { vol: 0.18 }),
    fanfare: () => { run([C5, E5, G5, A5, C6], 0.1, { vol: 0.19, dur: 0.4 }); bar(G5, 0.62, { vol: 0.15, dur: 0.7 }); bar(C6, 0.62, { vol: 0.18, dur: 0.7 }); knock(200, 0.62, { vol: 0.8, dur: 0.14, q: 5 }); },
    emote: () => { bar(E5, 0, { vol: 0.12, dur: 0.14 }); bar(A5, 0.06, { vol: 0.12, dur: 0.18 }); },
    // a game starts: the lid of the box, then the notes go up
    start: () => { knock(170, 0, { vol: 0.9, dur: 0.12, q: 4 }); [C5, E5, G5].forEach((f, i) => bar(f, 0.12 + i * 0.1, { vol: 0.15 })); },
    // someone takes a chair, or leaves it
    join: () => { knock(260, 0, { vol: 0.8, q: 6 }); bar(D5, 0.09, { vol: 0.14, dur: 0.24 }); },
    leave: () => { knock(300, 0, { vol: 0.6, q: 6 }); knock(210, 0.1, { vol: 0.5, q: 6 }); },
    // a friend request or table invitation: somebody at the door
    notify: () => { [0, 0.11, 0.22].forEach((t) => knock(640, t, { vol: 0.8, q: 10 })); bar(E5, 0.34, { vol: 0.12, dur: 0.3 }); },
    // the app's own buttons
    tap: () => knock(980, 0, { vol: 0.3, dur: 0.035, q: 7 }),
    coin: () => { knock(1700, 0, { vol: 0.6, dur: 0.06, q: 16 }); bar(C6, 0.06, { vol: 0.14, dur: 0.26 }); },
    check: () => { knock(760, 0, { vol: 0.95, q: 10 }); knock(760, 0.13, { vol: 0.95, q: 10 }); },
    // a die: rattles in the hand, then tumbles to a stop, each bounce lower and closer together
    dice: () => {
      for (let i = 0; i < 5; i++) knock(1250 + (i % 3) * 210, i * 0.045, { vol: 0.42, dur: 0.045, q: 10 });
      [0.27, 0.37, 0.44, 0.49].forEach((t, i) => knock(620 - i * 60, t, { vol: 0.95 - i * 0.2, dur: 0.07, q: 8 }));
    },
    chip: () => [0, 0.05, 0.1].forEach((t, i) => knock(1900 + i * 240, t, { vol: 0.5, dur: 0.05, q: 14 })),
    allin: () => { for (let i = 0; i < 9; i++) knock(1750 + (i % 4) * 230, i * 0.045, { vol: 0.42, dur: 0.05, q: 14 }); knock(200, 0.42, { vol: 0.9, dur: 0.12, q: 5 }); },
    fold: () => { swish(0, 0.12, { vol: 0.14, f0: 3200, f1: 1000, q: 0.7 }); knock(210, 0.1, { vol: 0.35, dur: 0.07, q: 5 }); },
    // carrom: `power` is the impact speed, 0 to about 2; harder impacts are louder and a little brighter
    clack: (power = 0.5) => { const k = hit(power); knock(1050 + 750 * k, 0, { vol: 0.25 + 0.75 * k, dur: 0.05, q: 9 }); },
    rail: (power = 0.5) => { const k = hit(power); knock(270 + 90 * k, 0, { vol: 0.25 + 0.7 * k, dur: 0.09, q: 6 }); },
    pocket: () => { knock(330, 0, { vol: 0.8, q: 6 }); knock(240, 0.09, { vol: 0.6, q: 6 }); knock(180, 0.17, { vol: 0.5, dur: 0.12, q: 5 }); },
    // Sea Battle: a shot that falls into the water, a hit, and a ship going down
    splash: () => { swish(0, 0.32, { vol: 0.16, f0: 2600, f1: 500, q: 0.8 }); knock(420, 0, { vol: 0.3, q: 6 }); },
    boom: () => { knock(150, 0, { vol: 1, dur: 0.22, q: 3 }); noise(0, 0.16, 0.1, 300); [0.08, 0.13, 0.2].forEach((t, i) => knock(700 + i * 180, t, { vol: 0.4, dur: 0.05 })); },
    sink: () => { [0, 0.14, 0.3, 0.5].forEach((t, i) => knock(420 - i * 75, t, { vol: 0.8 - i * 0.12, dur: 0.12, q: 6 })); swish(0.45, 0.5, { vol: 0.12, f0: 1200, f1: 250, q: 0.8 }); },
    // Bowling: the ball on the boards, the pins, and a run for a strike
    rumble: () => { noise(0, 0.9, 0.05, 120); for (let i = 0; i < 9; i++) knock(130 + i * 5, i * 0.1, { vol: 0.32, dur: 0.12, q: 3 }); },
    crash: () => { for (let i = 0; i < 9; i++) knock(620 + ((i * 7) % 9) * 95, i * 0.032 + (i > 5 ? 0.05 : 0), { vol: 0.85 - i * 0.06, dur: 0.08, q: 8 }); knock(170, 0, { vol: 0.8, dur: 0.14, q: 4 }); },
    strike: () => [C5, E5, G5, C6].forEach((f, i) => bar(f, 0.16 + i * 0.07, { vol: 0.16, dur: 0.26 })),
    // Cup Pong: the throw, the ball on the table and on a rim, and into the lemonade (with a flourish for two cups)
    toss: () => swish(0, 0.24, { vol: 0.12, f0: 700, f1: 1900, q: 0.8 }),
    bounce: (power = 0.5) => { const k = hit(power); knock(840 + 160 * k, 0, { vol: 0.35 + 0.5 * k, dur: 0.05, q: 11 }); },
    rim: (power = 0.5) => { const k = hit(power); knock(480 + 120 * k, 0, { vol: 0.35 + 0.5 * k, dur: 0.06, q: 6 }); },
    plop: () => { knock(300, 0, { vol: 0.8, dur: 0.09, q: 7 }); knock(620, 0.06, { vol: 0.5, dur: 0.07, q: 9 }); swish(0.02, 0.22, { vol: 0.1, f0: 2400, f1: 700, q: 0.8 }); bar(E5, 0.1, { vol: 0.12, dur: 0.22 }); },
    plop2: () => { knock(300, 0, { vol: 0.8, dur: 0.09, q: 7 }); knock(620, 0.06, { vol: 0.5, dur: 0.07, q: 9 }); swish(0.02, 0.26, { vol: 0.12, f0: 2400, f1: 700, q: 0.8 }); [E5, G5, C6].forEach((f, i) => bar(f, 0.1 + i * 0.07, { vol: 0.13, dur: 0.24 })); },
    // Darts and Archery: into the board, a good one, the bow being drawn and let go
    thud: () => { knock(210, 0, { vol: 1, dur: 0.07, q: 4 }); knock(900, 0, { vol: 0.35, dur: 0.03, q: 8 }); },
    thud2: () => { knock(210, 0, { vol: 1, dur: 0.07, q: 4 }); knock(900, 0, { vol: 0.35, dur: 0.03, q: 8 }); [G5, C6].forEach((f, i) => bar(f, 0.08 + i * 0.08, { vol: 0.13, dur: 0.24 })); },
    string: () => { for (let i = 0; i < 5; i++) knock(260 + i * 26, i * 0.14, { vol: 0.16, dur: 0.05, q: 9 }); },
    loose: () => { knock(190, 0, { vol: 0.7, dur: 0.08, q: 9 }); swish(0.02, 0.4, { vol: 0.13, f0: 2600, f1: 900, q: 0.9 }); },
    // Falling Blocks: a piece locking, junk rows arriving, a row cleared
    lock: () => { knock(430, 0, { vol: 0.8, dur: 0.07, q: 7 }); },
    garbage: () => [0, 0.05, 0.1, 0.15].forEach((t, i) => knock(210 - i * 12, t, { vol: 0.75, dur: 0.1, q: 4 })),
    clear: () => run([C5, D5, G5, C6], 0.05, { vol: 0.13, dur: 0.2 }),
    // Memory Match: a pair found, and two cards that do not match
    match: () => { bar(G5, 0, { vol: 0.16, dur: 0.2 }); bar(C6, 0.08, { vol: 0.16, dur: 0.3 }); },
    mismatch: () => { knock(300, 0, { vol: 0.6, q: 6 }); knock(230, 0.13, { vol: 0.6, q: 6 }); },
    // any action the server refuses: two dull knocks
    refuse: () => { knock(210, 0, { vol: 0.75, dur: 0.08, q: 5 }); knock(170, 0.09, { vol: 0.75, dur: 0.1, q: 5 }); },
  };

  const SVG = (inner) => `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;
  const ICON_ON = SVG('<path d="M4 9v6h4l5 4V5L8 9z"/><path d="M16.5 9a4 4 0 0 1 0 6M19 6.5a8 8 0 0 1 0 11"/>');
  const ICON_OFF = SVG('<path d="M4 9v6h4l5 4V5L8 9z"/><path d="M17 9.5l4 5M21 9.5l-4 5"/>');
  window.CardTable = window.CardTable || {};
  window.CardTable.sound = {
    play(name, arg) { if (muted || !volume || !SOUNDS[name] || !awake()) return; try { SOUNDS[name](arg); } catch { /* ignore */ } },
    toggle() {
      muted = !muted;
      try { localStorage.setItem('ct_mute', muted ? '1' : '0'); } catch { /* ignore */ }
      if (!muted) SOUNDS.tick();
      if (window.TvMusic) window.TvMusic.refresh();
      return muted;
    },
    isMuted: () => muted,
    context: () => ctx,
    /** Table music: 0 is off (the default), otherwise its own volume. The player is loaded the first time it is wanted. */
    music: () => music,
    setMusic(v) {
      music = Math.min(100, Math.max(0, Math.round(Number(v) || 0)));
      try { localStorage.setItem('ct_music', String(music)); } catch { /* ignore */ }
      if (music) ac();
      loadMusic();
    },
    volume: () => volume,
    setVolume(v) {
      volume = Math.min(100, Math.max(0, Math.round(Number(v) || 0)));
      try { localStorage.setItem('ct_volume', String(volume)); } catch { /* ignore */ }
      if (master && ctx) master.gain.setValueAtTime(volume / 100, ctx.currentTime);
    },
    button: () => `<button class="btn ghost small sound-btn" data-act="sound" aria-label="${muted ? 'Turn sound on' : 'Turn sound off'}">${muted ? ICON_OFF : ICON_ON}</button>`,
  };

  function loadMusic() {
    if (window.TvMusic) { window.TvMusic.refresh(); return; }
    if (!music || document.querySelector('script[src="/music.js"]')) return;
    const s = document.createElement('script');
    s.src = '/music.js';
    s.onerror = () => s.remove(); // the next change of the setting tries again
    document.head.appendChild(s);
  }

  // Browsers allow audio only after the player does something, and Safari counts the end of a touch, not its start. The listeners
  // stay: a call or a locked screen can stop the audio again at any time.
  const unlock = (e) => { if (e.type !== 'pointerdown') touched = Date.now(); ac(); if (music) loadMusic(); };
  for (const type of ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown']) window.addEventListener(type, unlock, { capture: true, passive: true });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) wake(); });
})();
