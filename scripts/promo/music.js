'use strict';
/**
 * The music and the sounds of a promo video, made here note by note from the game's own two instruments: a wooden bar and a knock on wood
 * (public/sound.js). Nothing is sampled or licensed, so a video can be posted anywhere. 96 beats a minute: one beat is five eighths of a second.
 */
const RATE = 44100, BEAT = 0.625;
let seed = 7; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

function mixer(seconds) {
  const n = Math.ceil(seconds * RATE), L = new Float32Array(n), R = new Float32Array(n);
  const put = (at, len, pan, f) => { const s = Math.round(at * RATE), m = Math.min(n, s + Math.round(len * RATE)); for (let i = Math.max(0, s); i < m; i++) { const v = f((i - s) / RATE); L[i] += v * Math.cos((pan + 1) * Math.PI / 4); R[i] += v * Math.sin((pan + 1) * Math.PI / 4); } };
  /** A wooden bar: the note, the overtone that dies at once, the mallet. */
  const bar = (freq, at, vol = 0.3, pan = 0, dur = 0.7) => put(at, dur, pan, (t) => vol * Math.min(1, t * 400) * (Math.sin(2 * Math.PI * freq * t) * Math.exp(-t * (4 + freq / 260)) + 0.35 * Math.sin(2 * Math.PI * freq * 3.93 * t) * Math.exp(-t * 26) + 0.12 * Math.sin(2 * Math.PI * freq * 9.2 * t) * Math.exp(-t * 60)));
  /** Wood on wood: noise rung through a narrow filter. */
  const knock = (freq, at, vol = 0.5, pan = 0, dur = 0.12) => { let a = 0, b = 0; const w = 2 * Math.sin(Math.PI * freq / RATE); put(at, dur, pan, (t) => { const x = (rnd() * 2 - 1) * Math.exp(-t * 90); a += w * b; b += w * (x - a - 0.16 * b); return vol * 2.2 * b * Math.exp(-t * 22); }); };
  const shaker = (at, vol = 0.05, pan = 0.3) => { let last = 0; put(at, 0.05, pan, (t) => { const x = rnd() * 2 - 1, v = x - last; last = x; return vol * v * Math.exp(-t * 70); }); };
  const thump = (at, vol = 0.55) => put(at, 0.3, 0, (t) => vol * Math.sin(2 * Math.PI * (52 * t + 3.2 * (1 - Math.exp(-t * 28)))) * Math.exp(-t * 13));
  const swish = (at, vol = 0.14, dur = 0.26) => { let a = 0, b = 0; put(at, dur, 0, (t) => { const w = 2 * Math.sin(Math.PI * (900 + 3600 * t / dur) / RATE); a += w * b; b += w * (rnd() * 2 - 1 - a - 0.7 * b); return vol * b * Math.sin(Math.PI * t / dur); }); };
  return { L, R, n, bar, knock, shaker, thump, swish };
}

const HZ = (midi) => 440 * 2 ** ((midi - 69) / 12);
const CHORDS = [[48, 64, 67, 72, 76], [45, 64, 69, 72, 76], [41, 65, 69, 72, 77], [43, 62, 67, 71, 74]]; // C, Am, F, G
const RIFF = [3, 1, 2, 4, 3, 2, 1, 2]; // which note of the chord on each half beat

/** cues: [{ at, kind: 'knock' | 'swish' | 'chime' | 'count', n }]. Returns a WAV file. */
function wav(seconds, cues = [], { calmFrom = seconds - 3 } = {}) {
  const m = mixer(seconds + 0.02), beats = Math.floor(seconds / BEAT);
  for (let b = 0; b < beats; b++) {
    const at = b * BEAT, chord = CHORDS[Math.floor(b / 4) % 4], calm = at >= calmFrom, full = b >= 6 && !calm;
    if (calm) continue;
    if (b % 2 === 0 || full) m.thump(at, b % 2 ? 0.25 : 0.55);
    if (b % 4 === 0 || (full && b % 4 === 2)) m.bar(HZ(chord[0]), at, 0.4, 0, 1.2);
    if (full && b % 2) m.knock(1150, at, 0.42, -0.25);
    for (const half of [0, 1]) {
      const k = (b * 2 + half) % 8, t = at + half * BEAT / 2;
      if (full || k % 2 === 0) m.bar(HZ(chord[RIFF[k]]), t, full ? 0.2 : 0.15, k % 2 ? 0.4 : -0.4);
      if (full) { m.shaker(t, 0.06); m.shaker(t + BEAT / 4, 0.03); }
    }
    if (full && b % 8 >= 6) m.bar(HZ(chord[4] + 12), at + BEAT / 2, 0.09, 0.5);
  }
  for (const c of cues) {
    if (c.kind === 'knock') m.knock(260 + (c.n || 0) * 24, c.at, 0.6, ((c.n || 0) % 5) / 4 - 0.5);
    if (c.kind === 'swish') m.swish(c.at);
    if (c.kind === 'chime') [60, 67, 72, 76, 79, 84].forEach((k, i) => m.bar(HZ(k), c.at + i * 0.085, 0.3, i / 5 - 0.5, 2.2));
  }
  let top = 0; for (let i = 0; i < m.n; i++) top = Math.max(top, Math.abs(m.L[i]), Math.abs(m.R[i]));
  const g = 0.98 / Math.max(top, 0.01), fade = 0.35 * RATE, soft = (x) => Math.tanh(x * 1.5) / Math.tanh(1.5);
  const out = Buffer.alloc(44 + m.n * 4);
  out.write('RIFF', 0); out.writeUInt32LE(36 + m.n * 4, 4); out.write('WAVEfmt ', 8); out.writeUInt32LE(16, 16); out.writeUInt16LE(1, 20); out.writeUInt16LE(2, 22);
  out.writeUInt32LE(RATE, 24); out.writeUInt32LE(RATE * 4, 28); out.writeUInt16LE(4, 32); out.writeUInt16LE(16, 34); out.write('data', 36); out.writeUInt32LE(m.n * 4, 40);
  for (let i = 0; i < m.n; i++) { const f = Math.min(1, (m.n - i) / fade); out.writeInt16LE(Math.round(soft(m.L[i] * g) * f * 32000), 44 + i * 4); out.writeInt16LE(Math.round(soft(m.R[i] * g) * f * 32000), 46 + i * 4); }
  return out;
}
module.exports = { wav, BEAT };
