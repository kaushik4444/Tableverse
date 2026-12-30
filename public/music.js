/* Quiet music for the table, played live on the same wooden bars as the sound effects (public/sound.js). Nothing is sampled or licensed.
 * It never repeats note for note: slow chords, a low note under each, and a few notes that wander over them. Loaded only when somebody
 * turns music on in Settings (off by default). It stops while the page is hidden, the sound is off, or the microphone is in use. */
(() => {
  'use strict';
  const BEAT = 0.86; // seconds: about 70 beats a minute, slower than anything that happens on the table
  const HZ = (midi) => 440 * 2 ** ((midi - 69) / 12);
  // four calm chords in C, the key of every cue in sound.js, so a cue never clashes with the music: [low note, the notes above it]
  const CHORDS = [[36, [55, 60, 64, 67]], [33, [57, 60, 64, 67]], [41, [57, 60, 65, 67]], [43, [55, 62, 64, 67]]];
  const AIR = [72, 74, 76, 79, 81, 84]; // the wandering notes: a five-note scale
  let gain = null, timer = null, next = 0, beat = 0, at = 2;

  function note(a, freq, t, dur, vol, pan) {
    const o = a.createOscillator(), g = a.createGain(), p = a.createStereoPanner ? a.createStereoPanner() : null;
    o.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g);
    if (p) { p.pan.value = pan; g.connect(p).connect(gain); } else g.connect(gain);
    o.start(t); o.stop(t + dur + 0.05);
  }
  const bar = (a, midi, t, vol, dur, pan) => { note(a, HZ(midi), t, dur, vol, pan); note(a, HZ(midi) * 3.93, t, dur * 0.16, vol * 0.16, pan); };

  function play(a, t) {
    const [low, chord] = CHORDS[Math.floor(beat / 8) % CHORDS.length], k = beat % 8;
    const late = () => t + Math.random() * 0.025; // a hand, not a machine
    if (k === 0) bar(a, low + 12, late(), 0.2, 3.4, 0);
    if (k === 4) bar(a, low + 19, late(), 0.1, 2.6, 0);
    if (k % 2 === 0) bar(a, chord[(k / 2) % 4], late(), 0.085, 2.2, -0.35);
    if (Math.random() < (k % 2 ? 0.42 : 0.24)) {
      at = Math.min(AIR.length - 1, Math.max(0, at + Math.round(Math.random() * 3 - 1.5)));
      bar(a, AIR[at], late() + (Math.random() < 0.3 ? BEAT / 2 : 0), 0.06, 1.9, 0.35);
    }
    beat += 1;
  }

  const sound = () => window.CardTable.sound;
  const talking = () => Boolean(window.CardTable.voiceOn && window.CardTable.voiceOn());
  const wanted = () => sound().music() > 0 && !sound().isMuted() && !document.hidden && !talking();

  function tick() {
    const a = sound().context();
    if (!wanted() || !a || a.state !== 'running') { hush(a); return; }
    if (!gain) { gain = a.createGain(); gain.gain.value = 0; gain.connect(a.destination); }
    gain.gain.setTargetAtTime(sound().music() / 100, a.currentTime, 0.6);
    if (next < a.currentTime) next = a.currentTime + 0.15; // first note, or the page was asleep: go on from now, never catch up
    while (next < a.currentTime + 1.6) { play(a, next); next += BEAT; }
  }
  function hush(a) { if (gain && a) gain.gain.setTargetAtTime(0, a.currentTime, 0.12); }

  window.TvMusic = { refresh() { if (sound().music() > 0) { if (!timer) timer = setInterval(tick, 500); tick(); } else { clearInterval(timer); timer = null; hush(sound().context()); } } };
  document.addEventListener('visibilitychange', () => window.TvMusic.refresh());
  window.TvMusic.refresh();
})();
