/* Shared poker-table layout: seats sit around an oval table, each player's played card lies in front of them.
 * Games call CardTable.pt.tableHTML(...) and provide the markup for each seat and card. */
(() => {
  'use strict';
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const RX = 37; // seat ellipse radii, in % of the table area
  const RY = 38;
  const CARD_K = 0.44; // played cards lie halfway between the centre and the seat

  /** Positions for n players, with player `me` at the bottom and the turn order running clockwise. */
  function layout(n, me) {
    const m = Math.max(me, 0);
    const out = [];
    for (let i = 0; i < n; i++) {
      const k = (i - m + n) % n;
      const a = ((90 + (k * 360) / n) * Math.PI) / 180;
      const cos = Math.cos(a);
      const sin = Math.sin(a);
      const cx = 50 + CARD_K * RX * cos;
      const cy = 50 + CARD_K * RY * sin;
      out.push({
        sx: +(50 + RX * cos).toFixed(2),
        sy: +(50 + RY * sin).toFixed(2),
        cx: +cx.toFixed(2),
        cy: +cy.toFixed(2),
        fx: +(cos * 240).toFixed(0), // where a played card flies in from (in % of its own size)
        fy: +(sin * 150).toFixed(0),
        // five or six cards on a small table lie in two rows of three (.pt[data-n] in onebox.css): which column and which row
        gx: Math.abs(cos) < 0.3 ? 0 : cos > 0 ? 1 : -1,
        gy: sin > 0.1 ? 1 : -1,
        gr: 0, // and, on a low wide table, their place in one single row
      });
    }
    // left to right as the seats stand round the table: the left side, the middle, the right side
    out.map((p, i) => ({ i, x: p.sx, y: p.sy })).sort((a, b) => a.x - b.x || b.y - a.y).forEach((p, r) => { out[p.i].gr = +(r - (n - 1) / 2).toFixed(1); });
    return out;
  }

  /** Six or eight players who sit in two rows across the table, each with their card in front of them: you are in the lower row, and the
   *  turn still goes round clockwise. For games whose tables are too full for an oval on a phone. */
  function rowLayout(n, me) {
    const half = n / 2, mine = Math.floor(half / 2), width = n > 6 ? 24.6 : 32;
    return layout(n, me).map((p, i) => {
      const k = (i - Math.max(me, 0) + n) % n, low = k <= mine || k > mine + half; // the lower row runs right to left, the upper one left to right
      const col = low ? (k <= mine ? mine - k : mine + n - k) : k - mine - 1;
      const x = +(50 + (col - (half - 1) / 2) * width).toFixed(2);
      return { ...p, sx: x, cx: x, sy: low ? 87 : 13, cy: low ? 62.5 : 37.5, gy: low ? 1 : -1, fx: 0, fy: low ? 80 : -80 };
    });
  }

  const avatarColor = (s) => {
    let h = 0;
    for (const ch of String(s)) h = (h * 31 + ch.charCodeAt(0)) % 360;
    return `hsl(${h} 45% 32%)`;
  };

  /** One player's seat: avatar disc, name plate and a status line. */
  function seatHTML(o) {
    // Characters (public/avatars.js) when the avatar id is one of ours; otherwise the id itself, as before.
    const character = o.avatar && window.TvAvatars && window.TvAvatars.ids.includes(window.TvAvatars.baseOf(o.avatar)) ? window.TvAvatars.svg(o.avatar, '', window.TvHatFor ? window.TvHatFor(o.pid) : undefined, window.TvOutfitFor ? window.TvOutfitFor(o.pid) : undefined, window.TvMoveFor ? window.TvMoveFor(o.pid) : undefined) : '';
    const face = character || (o.avatar ? esc(o.avatar) : esc([...o.name][0] || '?').toUpperCase());
    return `<div class="pseat ${o.first ? 'first' : ''} ${o.turn ? 'turn' : ''} ${o.me ? 'me' : ''} ${o.team !== undefined ? 'team' + o.team : ''}" data-pid="${esc(o.pid)}" data-act="playerCard" role="button" tabindex="0" aria-label="${esc(o.name)}${o.status ? ', ' + esc(o.status) : ''}: open player card">
      <div class="badges">${o.dealer ? '<span class="bdg d" title="Dealer">Dealer</span>' : ''}${o.first ? '<span class="bdg f" title="Bids and leads first this round">1st</span>' : ''}${o.badges || ''}</div>
      <div class="av" style="--avbg:${avatarColor(o.name)}"><span class="face${character ? ' char' : ''}">${face}</span>${o.extra || ''}</div>
      <div class="plate"><b>${esc(o.name)}</b><span>${esc(o.sub || '')}</span></div>${o.under || ''}
    </div>`;
  }

  /**
   * opts: { n, me, seat(i) -> html, card(i) -> {html, win?} | null, center: html, info?: html }
   */
  function tableHTML(opts) {
    const L = (opts.rows ? rowLayout : layout)(opts.n, opts.me);
    let out = `<div class="pt${opts.rows ? ' rows' : ''}" data-n="${opts.n}"><div class="pt-felt"></div>`;
    if (opts.info) out += `<div class="pt-info">${opts.info}</div>`;
    if (opts.center) out += `<div class="pt-center">${opts.center}</div>`;
    if (opts.corner) out += `<div class="pt-corner">${opts.corner}</div>`;
    for (let i = 0; i < opts.n; i++) {
      const c = opts.card(i);
      if (c) {
        const sweep = opts.collect !== undefined && opts.collect >= 0 && L[opts.collect];
        const to = sweep ? `;--tx:${L[opts.collect].sx}%;--ty:${L[opts.collect].sy}%` : '';
        out += `<div class="pt-card ${c.win ? 'win' : ''} ${c.lead ? 'lead' : ''} ${sweep ? 'sweep' : ''} ${L[i].gy > 0 ? 'low' : ''}" style="left:${L[i].cx}%;top:calc(${L[i].cy}% + ${(-L[i].fy / 150).toFixed(2)} * var(--card-push, 16px));--gx:${L[i].gx};--gy:${L[i].gy};--gr:${L[i].gr};--fx:${L[i].fx}%;--fy:${L[i].fy}%${to}">${c.html}</div>`;
      }
    }
    for (let i = 0; i < opts.n; i++) out += `<div class="pt-seat" style="left:${L[i].sx}%;top:${L[i].sy}%">${opts.seat(i)}</div>`;
    return out + '</div>';
  }

  /** Avatar emoji for a player id, from the room's member list. */
  const avatarOf = (room, id) => {
    const m = room && room.members.find((x) => x.id === id);
    return m ? m.avatar : '';
  };

  // A finished trick stays on the table for a moment (winner highlighted), then sweeps to the winner.
  // The server waits about the same time before the next card, so nobody plays into a trick that is still shown.
  const TRICK = { show: 2100, sweep: 450 }; // long enough to read the last card as well as the ones before it
  const END_HOLD_MS = TRICK.show + TRICK.sweep + 350; // the result of a round opens after its last trick has been seen and collected
  const hold = { init: false, key: null, phase: 'done', timers: [] };
  const clearHold = () => { hold.timers.forEach(clearTimeout); hold.timers = []; };

  /**
   * Call from a game's render with its latest view (needs v.lastTrick, v.trick, v.trickNo and v.round or v.handNo).
   * Returns { phase: 'show' | 'sweep' | 'done', active: boolean }. While active the UI should treat the player as not
   * on turn yet and show the finished trick; `rerender` is called when the phase changes.
   */
  function trickHold(v, rerender, tableCode) {
    const key = v.lastTrick ? `${v.round || v.handNo}:${v.trickNo}` : null;
    // the hold belongs to one table: on another table it starts again from its first render (no replay of that table's last trick)
    const tk = tableCode || '';
    if (hold.table !== tk) { clearHold(); hold.init = false; hold.table = tk; }
    if (!hold.init) {
      hold.init = true; // first render (page load / reconnect): do not replay an old trick
      hold.key = key;
      hold.phase = 'done';
    } else if (!key) {
      clearHold();
      hold.key = null;
      hold.phase = 'done';
    } else if (v.trick.length) {
      clearHold();
      hold.key = key;
      hold.phase = 'done';
    } else if (key !== hold.key) {
      clearHold();
      hold.key = key;
      hold.phase = 'show';
      hold.timers.push(setTimeout(() => {
        hold.phase = 'sweep';
        if (window.CardTable.sound) window.CardTable.sound.play('collect');
        rerender();
      }, TRICK.show));
      hold.timers.push(setTimeout(() => { hold.phase = 'done'; rerender(); }, TRICK.show + TRICK.sweep));
    }
    return { phase: hold.phase, active: hold.phase !== 'done' };
  }

  window.CardTable = window.CardTable || {};
  window.CardTable.TRICK_HOLD_MS = TRICK.show + TRICK.sweep;
  /** The picture of a king, queen or jack (public/cards/, one doll per card); nothing for the other ranks. */
  const courtHTML = (rank, suit) => (/^[KQJ]$/.test(rank) && /^[SHDC]$/.test(suit) ? `<img class="court" src="/cards/${rank}${suit}.webp" alt="" width="226" height="360" decoding="async">` : '');
  /** Index of the single player strictly ahead on `score(i)` (at least `min`), or -1 when it is tied or nobody has scored. */
  function leaderOf(n, score, min = 1) {
    let best = -Infinity, at = -1, tie = false;
    for (let i = 0; i < n; i++) { const s = score(i); if (s > best) { best = s; at = i; tie = false; } else if (s === best) tie = true; }
    return !tie && best >= min ? at : -1;
  }
  /**
   * The Ready control every round game shows in the place where the next thing happens (the round summary, or where you bid or
   * act): who has pressed, who the table still waits for, and a Ready button. It is plain HTML; its button uses the page-wide
   * data-act="readyUp". The data-ready-here mark tells the page that this game shows Ready itself, so no extra bar is added.
   */
  function readyBoxCore(ctx, opts = {}) {
    const g = ctx && ctx.gate;
    const e = (t) => String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const title = opts.title || 'Ready for the next round?';
    // no gate: everybody has pressed Ready and the next round is starting, so the summary must not offer Ready again
    if (!g) return `<div class="ready-bar ready-box ${opts.cls || ''}" data-ready-here role="status"><span>Everybody is ready. Starting the next one…</span></div>`;
    const names = g.waiting.map(e).join(', ');
    const cls = `ready-bar ready-box ${opts.cls || ''}`;
    if (g.seated && !g.youReady) return `<div class="${cls}" data-ready-here role="status"><span><b>${e(title)}</b> ${g.ready} of ${g.total} ready${names ? ` · waiting for ${names}` : ''}</span><button class="btn" data-act="readyUp">Ready</button></div>`;
    return `<div class="${cls}" data-ready-here role="status"><span>${g.seated ? 'You are ready. ' : ''}${names ? `Waiting for ${names} to press Ready` : 'Everybody is ready. The next round starts shortly.'}</span></div>`;
  }
  function readyBox(ctx, opts = {}) {
  const html = readyBoxCore(ctx, opts);
  // In a dialog the table behind is covered, so waiting players keep a way out.
  if (!opts.cls || !/in-sheet/.test(opts.cls)) return html;
  return html + '<div class="row" style="margin-top:8px"><button class="btn ghost" data-act="leave">Leave table</button></div>';
}
window.CardTable.readyBox = readyBox;
  /** How a hand of n cards lies in a width: beside each other when there is room, then overlapping, then in two or three rows,
   *  so at least 60% of every card shows (its number, its colour and room for a thumb). Cards in rows are a little smaller (44px or more). */
  function fan(n, cw, avail, shown = 0.6) {
    const gap = 6;
    if (n < 2 || n * cw + (n - 1) * gap <= avail) return { cw, overlap: -gap, per: n };
    let rows = 1, per = n, step = (avail - cw) / (n - 1);
    // `shown`: the part of each card that must stay visible before the hand moves to a second row
    while (step < cw * shown && rows < 3) { rows++; per = Math.ceil(n / rows); step = Math.min(cw + gap, (avail - cw) / Math.max(1, per - 1)); }
    if (rows > 1) { cw = Math.min(cw, Math.max(44, Math.floor(avail / per) - 2)); step = Math.min(cw + gap, (avail - cw) / Math.max(1, per - 1)); }
    return { cw, overlap: Math.ceil(cw - step), per };
  }
  /** What goes before card i, and its style, for that fan: a new row starts with a break and no overlap. */
  const fanBreak = (z, i) => (i && i % z.per === 0 ? '<span class="hand-br" aria-hidden="true"></span>' : '');
  const fanStyle = (z, i) => (i % z.per ? `margin-left:${-z.overlap}px` : '');

  /**
   * Draws a table around a part of it that must stay where it is: an input somebody is typing in loses its text, its focus and, on a
   * phone, the open keyboard when it is replaced. `sel` names that part; it carries data-keep, and while the old and the new markup have
   * the same data-keep the old element is never taken out of the page, only everything around it changes. Returns true when it was kept.
   */
  function drawAround(root, html, sel) { return window.TvStill ? window.TvStill.redraw(root, () => around(root, html, sel)) : around(root, html, sel); }
  function around(root, html, sel) {
    const tpl = root.ownerDocument.createElement('template');
    tpl.innerHTML = html;
    let old = root.querySelector(sel), next = tpl.content.querySelector(sel);
    if (!old || !next || old.dataset.keep !== next.dataset.keep) { root.innerHTML = html; return false; }
    while (old !== root) {
      const op = old.parentNode, np = next.parentNode;
      if (!np) { root.innerHTML = html; return false; }
      for (const n of [...op.childNodes]) if (n !== old) n.remove();
      while (np.firstChild !== next) op.insertBefore(np.firstChild, old);
      while (next.nextSibling) op.appendChild(next.nextSibling);
      if (op !== root) for (const { name, value } of [...np.attributes]) if (op.getAttribute(name) !== value) op.setAttribute(name, value);
      old = op; next = np;
    }
    return true;
  }
  /** A player's figure, small, for a list or a chip: their character, or the first letter of the name. */
  function faceHTML(room, p) {
    const id = avatarOf(room, p.id), A = window.TvAvatars;
    if (id && A && A.ids.includes(A.baseOf(id))) return A.svg(id, '', window.TvHatFor ? window.TvHatFor(p.id) : undefined, window.TvOutfitFor ? window.TvOutfitFor(p.id) : undefined);
    return `<span class="face-letter" aria-hidden="true">${esc(id || ([...p.name][0] || '?').toUpperCase())}</span>`;
  }

  window.CardTable.pt = { drawAround, faceHTML, END_HOLD_MS, fan, fanBreak, fanStyle, trickHold, layout, seatHTML, tableHTML, avatarOf, avatarColor, leaderOf, courtHTML };
  /** A player's name as HTML for the table text: "You" for the viewer, the name (escaped), or "Someone" when the seat is empty. */
  window.CardTable.playerName = (v, i) => (i === v.me ? 'You' : (v.players[i] ? esc(v.players[i].name) : 'Someone'));
})();
