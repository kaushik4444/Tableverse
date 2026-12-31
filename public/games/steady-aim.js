/* Aiming with a steady hand, for Darts and Archery. The sight sways, settles, and begins to shake if you wait too long. The game says where
 * the sight is on its own stage and draws it.
 *   style 'flick' (Darts)    hold the dart, slide to aim, and flick up: the dart flies to where the sight was when the flick began
 *   style 'pull'  (Archery)  slide down until the bow is full, slide to aim, let go
 *   keys                     arrows move the sight, holding the space bar steadies it, letting go shoots
 *
 *   const aim = SteadyAim({ style, can, at, limit, step, sway, tire, min, paint, fire, note, tell, key })
 *     can()            may the viewer aim now?              key()   names the turn, so that a hold never carries over into another one
 *     at(px, py)       a place on the screen, in the game's units      limit   the furthest place that can be aimed at
 *     sway, tire       how far the sight strays at rest, and seconds until the arm tires      min   the shortest hold with a key, in ms
 *     paint()          draw again      fire({ x, y, held, pull })      note(text)      tell(on)   show the others      full()   the bow is drawn
 *   aim.bind(root) after each redraw; aim.now() is { on, x, y, held, pull, px, py }: pull is null with a key, px and py are the hand. */
(() => {
  'use strict';
  const LIFT = 62; // on a touch screen the sight is this far above the finger, so the finger does not cover it
  const FLICK = 24, SPEED = 0.3, LINGER = 200; // the shortest flick in pixels, its slowest speed in pixels per ms, and how long it still counts after the hand has stopped
  const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

  /** The flick at the end of a movement, or null. `path` is [{ t, px, py, x, y }], oldest first; x and y are where the sight was. */
  function flickOf(path, now) {
    let top = -1; for (let i = path.length - 1; i >= 0 && now - path[i].t <= LINGER; i--) if (top < 0 || path[i].py <= path[top].py) top = i;
    if (top < 1) return null;
    let i = top, ms = 0;
    for (; i > 0; i--) { const dt = clamp(path[i].t - path[i - 1].t, 1, 32), up = path[i - 1].py - path[i].py; if (up / dt < 0.2) break; ms += dt; } // a hand that rested before is not a slow flick: a step takes one frame at most
    const a = path[i], b = path[top], up = a.py - b.py, side = b.px - a.px, v = up / Math.max(1, ms);
    return up >= FLICK && v >= SPEED && Math.abs(side) < up * 1.2 ? { from: a, v, lean: clamp(side / up, -0.5, 0.5) } : null;
  }

  window.SteadyAim = (o) => {
    const s = { on: false, x: 0, y: 0, base: { x: 0, y: 0 }, goal: { x: 0, y: 0 }, held: 0, t0: 0, id: null, pull: null, path: [], px: 0, py: 0, key: null, turn: null, raf: 0, seed: 1 };
    /** Where the hand has the sight after `sec` seconds: a slow wander that settles, and a tremble that comes with a tired arm. */
    const wander = (sec, age) => {
      const a = o.sway * (1 + 2.4 * Math.exp(-sec / 0.45)) + o.sway * Math.min(3, Math.max(0, age - o.tire) * 0.9), q = s.seed;
      return { x: a * (Math.sin(sec * 3.1 + q) * 0.7 + Math.sin(sec * 5.3 + q * 2.1) * 0.4), y: a * (Math.cos(sec * 2.7 + q * 1.3) * 0.7 + Math.sin(sec * 6.1 + q * 0.7) * 0.4) };
    };
    const place = (now) => { s.held = now - s.t0; const f = byHand() && o.style === 'flick' ? flickOf(s.path, now) : null; if (f) { s.x = f.from.x; s.y = f.from.y; return; } const w = wander(s.held / 1000, (now - s.aged) / 1000); s.x = clamp(s.base.x + w.x, -o.limit, o.limit); s.y = clamp(s.base.y + w.y, -o.limit, o.limit); };
    const byHand = () => s.id !== null && s.id !== 'key';
    function loop(now) {
      if (!s.on) return;
      if (!o.can() || o.key() !== s.key) { stop(); return; }
      if (s.keys) { const v = 0.0011 * (now - s.last) * o.limit; if (s.keys.has('ArrowLeft')) s.base.x -= v; if (s.keys.has('ArrowRight')) s.base.x += v; if (s.keys.has('ArrowUp')) s.base.y -= v; if (s.keys.has('ArrowDown')) s.base.y += v; s.base.x = clamp(s.base.x, -o.limit, o.limit); s.base.y = clamp(s.base.y, -o.limit, o.limit); }
      if (byHand() && !(o.style === 'flick' && flickOf(s.path, now))) { const q = 1 - Math.exp(-Math.max(0, now - s.last) / 25); s.base.x += (s.goal.x - s.base.x) * q; s.base.y += (s.goal.y - s.base.y) * q; }
      s.last = now; place(now); o.paint(); o.tell(true); s.raf = requestAnimationFrame(loop);
    }
    function begin(id) { s.on = true; s.id = id; s.key = o.key(); s.t0 = s.last = s.aged = performance.now(); if (id === 'key') s.pull = null; s.seed = Math.random() * 6; place(s.t0); cancelAnimationFrame(s.raf); s.raf = requestAnimationFrame(loop); if (o.start) o.start(); }
    function stop() { if (!s.on) return; s.on = false; s.id = null; cancelAnimationFrame(s.raf); o.paint(); o.tell(false); if (o.done) o.done(); }
    function loose() {
      if (!s.on) return;
      const now = performance.now(), hand = byHand(), f = hand && o.style === 'flick' ? flickOf(s.path, now) : null, ready = hand ? (o.style === 'flick' ? !!f : s.full) : now - s.t0 >= o.min;
      place(now); const shot = { x: s.x, y: s.y, held: s.held, pull: s.pull }, ok = o.can() && o.key() === s.key;
      s.on = false; s.id = null; cancelAnimationFrame(s.raf);
      if (f) { shot.x += f.lean * 0.16; shot.y += f.v < 0.6 ? (0.6 - f.v) * 0.2 : -Math.min(0.04, Math.max(0, f.v - 4) * 0.02); } // a crooked flick strays a little, a lame one drops
      if (ok && ready) o.fire(shot); else { o.paint(); o.tell(false); if (ok) o.note(o.short); }
      if (o.done) o.done();
    }
    const PULL = 90; // pixels to draw the bow; less where the hand is close to the edge of the screen
    const sightAt = (e) => o.at(e.clientX, e.clientY - s.lift);
    const within = (p) => ({ x: clamp(p.x, -o.limit, o.limit), y: clamp(p.y, -o.limit, o.limit) });
    function follow(e) {
      const now = performance.now(); s.px = e.clientX; s.py = e.clientY - s.lift;
      if (o.style === 'flick') { const p = sightAt(e); s.goal = within({ x: p.x + s.off.x, y: p.y + s.off.y }); s.path.push({ t: now, px: e.clientX, py: e.clientY, x: s.x, y: s.y }); if (s.path.length > 60) s.path.shift(); return; }
      if (!s.full) { s.pull = clamp((e.clientY - s.y0) / s.need, 0, 1); if (s.pull < 1) return; s.full = true; s.aged = now; s.from = { ...s.base }; s.hook = sightAt(e); if (o.full) o.full(); } // drawn: it stays drawn, and from here the hand aims
      const p = sightAt(e); s.goal = within({ x: s.from.x + (p.x - s.hook.x) * 0.8, y: s.from.y + (p.y - s.hook.y) * 0.8 });
    }
    function down(e) {
      if (!e.target.closest('[data-aim]') || s.on || e.button !== 0 || !o.can()) return;
      e.preventDefault(); s.lift = e.pointerType === 'mouse' ? 0 : LIFT; s.path = []; s.full = false; s.y0 = e.clientY; s.need = clamp((window.innerHeight - e.clientY) * 0.7, 36, PULL);
      const p = sightAt(e), near = o.style === 'flick' && o.near(p); // on the board the sight comes to the hand; beside it, it waits where it was
      if (near) s.base = within(p); s.off = near ? { x: 0, y: 0 } : { x: s.base.x - p.x, y: s.base.y - p.y }; s.goal = { ...s.base }; s.pull = o.style === 'pull' ? 0 : null;
      begin(e.pointerId); follow(e); try { e.target.closest('[data-aim]').setPointerCapture(e.pointerId); } catch (err) { /* the pointer may already be gone */ }
    }
    const moved = (e) => { if (s.on && e.pointerId === s.id) follow(e); };
    const up = (e) => { if (s.on && e.pointerId === s.id) { if (o.style === 'pull') follow(e); loose(); } };
    const cancel = (e) => { if (s.on && e.pointerId === s.id) stop(); };

    // the keyboard: arrows move the sight, the space bar (or Enter) holds it, and letting go shoots
    const isKey = (e) => e.target.closest && e.target.closest('[data-aim-key]');
    const ARROWS = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'];
    s.keys = new Set();
    const keydown = (e) => {
      if (e.key === 'Escape' && s.on) { stop(); return; }
      if (!isKey(e)) return;
      if (ARROWS.includes(e.key)) {
        e.preventDefault(); s.keys.add(e.key);
        if (!s.on && o.can()) { const d = o.limit * 0.02; s.base.x = clamp(s.base.x + (e.key === 'ArrowRight' ? d : e.key === 'ArrowLeft' ? -d : 0), -o.limit, o.limit); s.base.y = clamp(s.base.y + (e.key === 'ArrowDown' ? d : e.key === 'ArrowUp' ? -d : 0), -o.limit, o.limit); s.x = s.base.x; s.y = s.base.y; s.lined = o.key(); o.paint(); }
      } else if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); if (!e.repeat && !s.on && o.can()) begin('key'); }
    };
    const keyup = (e) => { s.keys.delete(e.key); if ((e.key === ' ' || e.key === 'Enter') && s.on && s.id === 'key') { e.preventDefault(); loose(); } };
    // a screen reader presses the button without any key: a steady hold, then away
    const click = (e) => { if (!isKey(e) || s.on || !o.can()) return; begin('key'); setTimeout(() => { if (s.on && s.id === 'key') loose(); }, Math.max(o.min, 1000)); };
    document.addEventListener('keydown', keydown); document.addEventListener('keyup', keyup);
    window.addEventListener('blur', () => { s.keys.clear(); stop(); });

    return {
      now: () => ({ on: s.on, x: s.x, y: s.y, held: s.on ? s.held : 0, pull: s.on ? s.pull : null, hand: s.on && byHand(), px: s.px, py: s.py, lined: !s.on && s.lined === o.key() }),
      holds: () => s.on && s.key === o.key(),
      bind(root) { root.onpointerdown = down; root.onpointermove = moved; root.onpointerup = up; root.onpointercancel = cancel; root.onlostpointercapture = cancel; },
      click, stop,
    };
  };

  window.SteadyAim.flickOf = flickOf; // for the tests
  /** Shows the others where this player aims, at most ten times a second. `scale` brings the game's units into -1 to 1. */
  window.SteadyAim.teller = (scale, seqOf, can) => { let told = 0; return (on, a, power = 0) => { const send = window.CardTable.sendAim, now = Date.now(); if (!send || (on && now - told < 100) || !can()) return; told = now; send({ on, seq: seqOf(), x: a.x / scale, y: a.y / scale, angle: 0, power, hook: 0 }); }; };
})();
