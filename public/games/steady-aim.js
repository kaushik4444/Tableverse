/* Aiming with a steady hand, for Darts and Archery: hold a finger, the mouse button or the space bar, and a sight sways, settles, and begins
 * to shake if you wait too long; let go and it is away. The game says where the sight is on its own stage and draws it.
 *
 *   const aim = SteadyAim({ can, at, limit, step, sway, tire, min, paint, fire, note, tell, key })
 *     can()            may the viewer aim now?              key()   names the turn, so that a hold never carries over into another one
 *     at(px, py)       a place on the screen, in the game's units      limit   the furthest place that can be aimed at
 *     sway, tire       how far the sight strays at rest, and seconds until the arm tires      min   the shortest hold, in ms
 *     paint()          draw again      fire({ x, y, held })      note(text)      tell(on)   show the others
 *   aim.bind(root) after each redraw; aim.now() is { on, x, y, held }. */
(() => {
  'use strict';
  const LIFT = 62; // on a touch screen the sight is this far above the finger, so the finger does not cover it
  const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

  window.SteadyAim = (o) => {
    const s = { on: false, x: 0, y: 0, base: { x: 0, y: 0 }, held: 0, t0: 0, id: null, key: null, turn: null, raf: 0, seed: 1 };
    /** Where the hand has the sight after `sec` seconds: a slow wander that settles, and a tremble that comes with a tired arm. */
    const wander = (sec) => {
      const a = o.sway * (1 + 2.4 * Math.exp(-sec / 0.45)) + o.sway * Math.min(3, Math.max(0, sec - o.tire) * 0.9), q = s.seed;
      return { x: a * (Math.sin(sec * 3.1 + q) * 0.7 + Math.sin(sec * 5.3 + q * 2.1) * 0.4), y: a * (Math.cos(sec * 2.7 + q * 1.3) * 0.7 + Math.sin(sec * 6.1 + q * 0.7) * 0.4) };
    };
    const place = (now) => { s.held = now - s.t0; const w = wander(s.held / 1000); s.x = clamp(s.base.x + w.x, -o.limit, o.limit); s.y = clamp(s.base.y + w.y, -o.limit, o.limit); };
    function loop(now) {
      if (!s.on) return;
      if (!o.can() || o.key() !== s.key) { stop(); return; }
      if (s.keys) { const v = 0.0011 * (now - s.last) * o.limit; if (s.keys.has('ArrowLeft')) s.base.x -= v; if (s.keys.has('ArrowRight')) s.base.x += v; if (s.keys.has('ArrowUp')) s.base.y -= v; if (s.keys.has('ArrowDown')) s.base.y += v; s.base.x = clamp(s.base.x, -o.limit, o.limit); s.base.y = clamp(s.base.y, -o.limit, o.limit); }
      s.last = now; place(now); o.paint(); o.tell(true); s.raf = requestAnimationFrame(loop);
    }
    function begin(id) { s.on = true; s.id = id; s.key = o.key(); s.t0 = s.last = performance.now(); s.seed = Math.random() * 6; place(s.t0); cancelAnimationFrame(s.raf); s.raf = requestAnimationFrame(loop); if (o.start) o.start(); }
    function stop() { if (!s.on) return; s.on = false; s.id = null; cancelAnimationFrame(s.raf); o.paint(); o.tell(false); if (o.done) o.done(); }
    function loose() {
      if (!s.on) return;
      place(performance.now()); const shot = { x: s.x, y: s.y, held: s.held }, ok = o.can() && o.key() === s.key;
      s.on = false; s.id = null; cancelAnimationFrame(s.raf);
      if (ok && shot.held >= o.min) o.fire(shot); else { o.paint(); o.tell(false); if (ok) o.note(o.short); }
      if (o.done) o.done();
    }
    const follow = (e) => { const p = o.at(e.clientX, e.clientY - (e.pointerType === 'mouse' ? 0 : LIFT)); s.base.x = clamp(p.x, -o.limit, o.limit); s.base.y = clamp(p.y, -o.limit, o.limit); };
    const down = (e) => { if (!e.target.closest('[data-aim]') || s.on || e.button !== 0 || !o.can()) return; e.preventDefault(); follow(e); begin(e.pointerId); try { e.target.closest('[data-aim]').setPointerCapture(e.pointerId); } catch (err) { /* the pointer may already be gone */ } };
    const moved = (e) => { if (s.on && e.pointerId === s.id) follow(e); };
    const up = (e) => { if (s.on && e.pointerId === s.id) { follow(e); loose(); } };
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
      now: () => ({ on: s.on, x: s.x, y: s.y, held: s.on ? s.held : 0, lined: !s.on && s.lined === o.key() }),
      holds: () => s.on && s.key === o.key(),
      bind(root) { root.onpointerdown = down; root.onpointermove = moved; root.onpointerup = up; root.onpointercancel = cancel; root.onlostpointercapture = cancel; },
      click, stop,
    };
  };

  /** Shows the others where this player aims, at most ten times a second. `scale` brings the game's units into -1 to 1. */
  window.SteadyAim.teller = (scale, seqOf, can) => { let told = 0; return (on, a, power = 0) => { const send = window.CardTable.sendAim, now = Date.now(); if (!send || (on && now - told < 100) || !can()) return; told = now; send({ on, seq: seqOf(), x: a.x / scale, y: a.y / scale, angle: 0, power, hook: 0 }); }; };
})();
