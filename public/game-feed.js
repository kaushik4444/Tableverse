/* Shared feed and spotlight for the table games that need them (Penalty Rows and Stage Rummy). Human-facing: the feed says who did
 * what, and the spotlight holds a card in the middle of the screen for a moment when something worth noticing happens
 * (a skip, a row taken, a stage laid). Callers pass HTML they have already escaped. Styles in game-feed.css. */
(() => {
  'use strict';
  const feeds = new Map(); // table key -> [{ id, html, tone, at }]
  const KEEP = 40;   // entries remembered per table
  // SHOW is a deliberate screen-space limit, not a promise of TTL visibility: when more than SHOW entries arrive inside one TTL
  // window, the oldest is hidden early. Showing all of them would cover the table on a phone. KEEP is the storage limit per table (40).
  const SHOW = 12;    // entries shown at once
  const TTL = 20000;  // an entry stays in the feed this long
  let spotTimer = null;

  /** Adds entries once each (by id). Returns the ones that were new. */
  function add(key, items) {
    if (!key) return [];
    let list = feeds.get(key);
    if (!list) { list = []; feeds.set(key, list); }
    const fresh = [];
    for (const it of items) {
      if (!it || !it.id || list.some((x) => x.id === it.id)) continue;
      const entry = { id: it.id, html: it.html, tone: it.tone || 'info', at: Date.now() };
      list.push(entry);
      fresh.push(entry);
    }
    while (list.length > KEEP) list.shift();
    return fresh;
  }

  /** The feed block: the newest few entries that are not too old, oldest first, newest at the bottom. */
  function html(key, cls = '') {
    const now = Date.now();
    const items = (feeds.get(key) || []).filter((x) => now - x.at < TTL).slice(-SHOW);
    if (!items.length) return '';
    return `<ol class="gf-feed ${cls}" role="log" aria-live="polite" aria-label="What just happened">${items.map((x) => `<li class="gf-item gf-${x.tone}${now - x.at < 2500 ? ' gf-new' : ''}" style="--life:${Math.max(0, TTL - (now - x.at))}ms">${x.html}</li>`).join('')}</ol>`;
  }

  /** Holds a card and a caption in the middle of the screen for a moment. Replaces one already showing. */
  /** With `over` (a selector) it is a low bar over that element instead of a sheet in the middle, for a notice that comes while cards lie on the table. */
  function spotlight({ card = '', caption = '', tone = 'info', ms = 2200, over = '' } = {}) {
    if (typeof document === 'undefined' || !document.body) return;
    document.querySelectorAll('.gf-spot').forEach((el) => el.remove());
    clearTimeout(spotTimer);
    const el = document.createElement('div');
    el.className = `gf-spot gf-${tone}`;
    el.setAttribute('role', 'status');
    el.innerHTML = `${card ? `<div class="gf-spot-card">${card}</div>` : ''}<div class="gf-spot-cap">${caption}</div>`;
    el.style.animationDuration = `${ms}ms`; // the fade in game-feed.css is spread over the same time it is on screen
    const place = over && document.querySelector(over), r = place && place.getBoundingClientRect();
    if (r && r.width) { el.classList.add('gf-bar'); Object.assign(el.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, minHeight: `${r.height}px` }); }
    document.body.appendChild(el);
    spotTimer = setTimeout(() => el.remove(), ms);
  }

  /** Forgets one room's entries (a new game starts with an empty feed). */
  function clear(key) { feeds.delete(key); }
  window.GameFeed = { add, html, spotlight, clear };
})();
