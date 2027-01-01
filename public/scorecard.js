/* Mystic Tricks scorecard (the Wizard-rules scorekeeper): scorekeeping for games played with a real deck. Works offline once loaded. Every card is kept on this
 * device at once and goes to the player's account when there is a connection (/api/me/scorecards), so it opens on another device too. */
(() => {
  'use strict';
  const $ = document.getElementById('sc');
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const read = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
  const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; /* private mode */ } };
  const newId = () => (window.crypto && window.crypto.randomUUID ? window.crypto.randomUUID() : Array.from({ length: 32 }, () => Math.floor(Math.random() * 16).toString(16)).join(''));

  // ---------------------------------------------------------------- the cards on this device and in the account
  // box: { cards: [card], open: id of the card on screen or null, unsent: [ids], gone: [ids deleted here, not yet in the account] }
  let owner = '', box = { cards: [], open: null, unsent: [], gone: [] }, csrf = '', sync = 'local', timer = null, sending = false;
  const KEEP = 30;
  const keyOf = () => 'ct_scorecard_v3_' + owner;
  const keepBox = () => write(keyOf(), box);
  const byNewest = (a, b) => (b.at || 0) - (a.at || 0);
  const good = (c) => c && typeof c.id === 'string' && Array.isArray(c.names) && c.names.length >= 3 && Array.isArray(c.done);
  function openBox(id) {
    owner = String(id);
    const had = read(keyOf()) || {};
    box = { cards: (had.cards || []).filter(good), open: had.open || null, unsent: had.unsent || [], gone: had.gone || [] };
    for (const old of ['ct_scorecard_v2_wizard', 'ct_scorecard_v2_default']) { // the one card earlier versions kept on this device
      const c = read(old);
      if (c && Array.isArray(c.names)) { const card = { ...c, id: newId(), at: Date.now() }; box.cards.push(card); box.unsent.push(card.id); if (!box.open) box.open = card.id; }
      try { if (keepBox()) localStorage.removeItem(old); } catch { /* private mode */ }
    }
    const c = box.cards.find((x) => x.id === box.open);
    G = c ? { editing: null, tab: 'play', ...c } : null;
    if (G && !G.cur) G.cur = fresh();
  }
  const save = () => {
    if (!G) return;
    G.at = Date.now();
    box.cards = [G, ...box.cards.filter((c) => c.id !== G.id)].slice(0, KEEP); box.open = G.id;
    if (!box.unsent.includes(G.id)) box.unsent.push(G.id);
    keepBox(); later();
  };
  const later = (ms = 1200) => { clearTimeout(timer); timer = setTimeout(send, ms); };
  async function post(path, body) {
    const go = () => fetch(path, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf }, body: JSON.stringify(body) });
    let res = await go();
    if (res.status === 403) { csrf = ((await (await fetch('/api/auth/csrf', { credentials: 'same-origin' })).json()) || {}).csrfToken || ''; res = await go(); }
    const out = await res.json();
    if (!res.ok || !out.ok) throw Object.assign(new Error(out.error || 'Not saved'), { status: res.status });
    return out;
  }
  /** Cards from the account join the ones here; for a card in both places the newer one is kept. */
  function merge(cards) {
    for (const c of (cards || []).filter(good)) {
      if (box.gone.includes(c.id)) continue;
      const mine = box.cards.find((x) => x.id === c.id);
      if (!mine) box.cards.push(c);
      else if ((c.at || 0) > (mine.at || 0) && !box.unsent.includes(c.id)) Object.assign(mine, c);
    }
    box.cards.sort(byNewest); box.cards = box.cards.slice(0, KEEP); keepBox();
  }
  /** Sends what the account does not have yet. Without a connection it stays here and goes later. */
  async function send() {
    if (sending || !owner) return;
    sending = true; setSync('saving');
    try {
      for (const id of box.gone.slice()) { await post('/api/me/scorecards/delete', { id }); box.gone = box.gone.filter((x) => x !== id); keepBox(); }
      for (const id of box.unsent.slice()) {
        const c = box.cards.find((x) => x.id === id), at = c && c.at;
        if (c) { const { names, rounds, dealer0, plusMinus, done, cur } = c; try { await post('/api/me/scorecards', { card: { id, at, names, rounds, dealer0, plusMinus, done, cur: c.editing === null || c.editing === undefined ? cur : null } }); } catch (e) { if (e.status !== 400) throw e; } }
        if (!c || c.at === at) box.unsent = box.unsent.filter((x) => x !== id);
        keepBox();
      }
      setSync(box.unsent.length ? 'saving' : 'account');
      if (box.unsent.length) later();
    } catch { setSync('local'); } finally { sending = false; }
  }
  const SYNC = { account: 'Saved to your account', saving: 'Saving…', local: 'Saved on this device. It goes to your account when you are online.' };
  function setSync(state) { sync = state; const el = document.getElementById('sync'); if (el) { el.textContent = SYNC[state]; el.dataset.s = state; } }
  const syncHTML = () => `<p class="sync" id="sync" data-s="${sync}" role="status">${SYNC[sync]}</p>`;

  const toast = (t) => {
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = t;
    document.getElementById('toasts').appendChild(el);
    setTimeout(() => el.remove(), 3000);
  };

  const scoreFor = (bid, won) => (bid === won ? 20 + 10 * won : -10 * Math.abs(bid - won));
  const defaultRounds = (n) => Math.floor(60 / n);

  // G = null (setup) or { names, rounds, dealer0, plusMinus, done: [{bids, won}], cur: {bids, won, stage}, editing: null|index, tab, setup }
  let G = null;
  let setup = { names: ['', '', ''], rounds: 0, plusMinus: false };

  const n = () => G.names.length;
  const roundNo = () => (G.editing !== null ? G.editing : G.done.length) + 1; // 1-based = cards per player
  const dealerOf = (r) => (G.dealer0 + r - 1) % n(); // r is 1-based
  const totals = () => G.names.map((_, i) => G.done.reduce((s, r) => s + scoreFor(r.bids[i], r.won[i]), 0));
  const sum = (a) => a.reduce((x, y) => x + y, 0);
  const fresh = () => ({ bids: G.names.map(() => 0), won: G.names.map(() => 0), stage: 'bid' });

  function startGame() {
    const names = setup.names.map((s, i) => s.trim() || `Player ${i + 1}`);
    if (new Set(names.map((s) => s.toLowerCase())).size !== names.length) return toast('Give each player a different name');
    const rounds = Math.max(1, Math.min(defaultRounds(names.length), Number(setup.rounds) || defaultRounds(names.length)));
    G = { id: newId(), names, rounds, dealer0: Math.floor(Math.random() * names.length), plusMinus: !!setup.plusMinus, done: [], cur: null, editing: null, tab: 'play' };
    G.cur = fresh();
    save();
    render();
  }

  /** Earlier cards: who played, how far it is, who leads. Tap one to go on or to look at it. */
  function cardsHTML() {
    if (!box.cards.length) return '';
    const row = (c) => {
      const t = c.names.map((_, i) => c.done.reduce((s, r) => s + scoreFor(r.bids[i], r.won[i]), 0)), best = Math.max(...t), over = c.done.length >= c.rounds;
      const lead = c.names.filter((_, i) => t[i] === best).join(' and '), when = new Date(c.at || Date.now()).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
      return `<li><button type="button" class="card-open" data-act="open" data-id="${esc(c.id)}"><b>${c.names.map(esc).join(', ')}</b><span>${over ? 'Finished' : `Round ${c.done.length + 1} of ${c.rounds}`} · ${c.done.length ? `${esc(lead)} ${over ? 'won with' : 'with'} ${best}` : 'no round saved yet'} · ${when}</span></button><button type="button" class="btn ghost small" data-act="drop" data-id="${esc(c.id)}" aria-label="Delete the scorecard of ${c.names.map(esc).join(', ')}">Delete</button></li>`;
    };
    return `<section class="panel names"><h2>Your scorecards</h2><ul class="cards">${box.cards.map(row).join('')}</ul>${syncHTML()}</section>`;
  }

  function setupHTML() {
    const cnt = setup.names.length;
    const rows = setup.names
      .map((nm, i) => `<div class="row"><input type="text" maxlength="20" data-name="${i}" placeholder="Player ${i + 1}" value="${esc(nm)}" aria-label="Player ${i + 1} name">${cnt > 3 ? `<button class="btn ghost small" data-act="rm" data-i="${i}" aria-label="Remove player ${i + 1}">✕</button>` : ''}</div>`)
      .join('');
    const max = defaultRounds(cnt);
    return `<main class="sc">
      <div class="sc-top"><h1>Mystic Tricks scorecard</h1><a href="/">Tableverse</a></div>
      <p class="sub">Keep score for a game of Mystic Tricks played with a real deck. It works without a connection, and your games are saved to your account.</p>
      <section class="panel names"><div class="label">Players (3 to 6, in seating order)</div>${rows}
        ${cnt < 6 ? '<button class="btn ghost small" data-act="add" style="justify-self:start">+ Add player</button>' : ''}</section>
      <section class="panel names">
        <label class="label" for="rounds">Rounds to play</label>
        <input id="rounds" type="text" inputmode="numeric" data-rounds value="${setup.rounds || max}" aria-label="Rounds">
        <p class="sub">A full game with ${cnt} players is ${max} rounds (the deck has 60 cards).</p>
        <label class="chk"><input type="checkbox" data-pm ${setup.plusMinus ? 'checked' : ''}><span><b>Plus / Minus 1 rule</b><br><span class="sub">The dealer may not make the total of all bids equal the number of tricks. The scorecard warns you.</span></span></label>
      </section>
      <button class="btn big" data-act="start">Start game</button>
      ${cardsHTML()}
    </main>`;
  }

  function stepper(i, val, max) {
    return `<div class="step"><button type="button" data-act="dec" data-i="${i}" aria-label="Less">−</button><output aria-live="polite">${val}</output><button type="button" data-act="inc" data-i="${i}" aria-label="More">+</button></div>`;
  }

  const placeOf = (tot, i) => { const p = 1 + tot.filter((t) => t > tot[i]).length; return p === 1 ? 'in the lead' : `${p}${p === 2 ? 'nd' : p === 3 ? 'rd' : 'th'}`; };

  function playHTML() {
    const r = roundNo();
    const dealer = dealerOf(r);
    const first = (dealer + 1) % n();
    const c = G.cur;
    const key = c.stage === 'bid' ? 'bids' : 'won';
    const tot = totals();
    const rows = G.names
      .map((nm, i) => `<div class="prow ${i === dealer ? 'dealer' : ''} ${c.stage === 'bid' && i === first ? 'first' : ''}">
        <div class="who"><b>${esc(nm)}${i === dealer ? '<span class="bdg d">Dealer</span>' : ''}${c.stage === 'bid' && i === first ? '<span class="bdg f">Bids first</span>' : ''}</b><small><strong>${tot[i]}</strong> ${Math.abs(tot[i]) === 1 ? 'point' : 'points'}${G.done.length ? ` · ${placeOf(tot, i)}` : ''}</small></div>
        ${stepper(i, c[key][i], r)}</div>`)
      .join('');
    const s = sum(c[key]);
    let bar;
    let bidForbidden = false;
    if (c.stage === 'bid') {
      const d = s - r;
      bidForbidden = G.plusMinus && s === r;
      bar = `<div class="sumbar ${bidForbidden ? 'warn' : ''}">Total bid <b>${s}</b> / <b>${r}</b> tricks · ${d === 0 ? (bidForbidden ? `the dealer must change their bid (Plus / Minus 1 rule)` : 'exactly right') : d > 0 ? `over by ${d}` : `under by ${-d}`}</div>`;
    } else bar = `<div class="sumbar ${s === r ? 'ok' : 'warn'}">Tricks won <b>${s}</b> / <b>${r}</b>${s === r ? ' ✓' : s < r ? ` · ${r - s} still to enter` : ` · ${s - r} too many`}</div>`;
    const last = G.editing === null && G.done.length + 1 >= G.rounds;
    return `<div class="stage"><span class="${c.stage === 'bid' ? 'on' : ''}">1 · Bids</span><span class="${c.stage === 'won' ? 'on' : ''}">2 · Tricks won</span></div>
      <h2>${G.editing !== null ? 'Editing round ' + r : 'Round ' + r + ' of ' + G.rounds}</h2>
      <p class="sub">${r} card${r === 1 ? '' : 's'} each${c.stage === 'bid' ? ` · ${esc(G.names[first])} bids first` : ''}</p>
      <div class="plist">${rows}</div>${bar}
      <div class="row">${c.stage === 'won' ? '<button class="btn ghost" data-act="back">← Bids</button>' : ''}
      ${c.stage === 'bid' ? `<button class="btn big" data-act="tricks" ${bidForbidden ? 'disabled' : ''}>Bids are in →</button>` : `<button class="btn big" data-act="save" ${s === r ? '' : 'disabled'}>${last ? 'Save and finish' : G.editing !== null ? 'Save changes' : 'Save round'}</button>`}</div>`;
  }

  function scoresHTML() {
    const head = `<tr><th>Rd</th>${G.names.map((nm) => `<th>${esc(nm)}</th>`).join('')}</tr>`;
    const body = G.done
      .map((r, k) => `<tr class="edit" data-act="edit" data-k="${k}"><td>${k + 1}</td>${G.names.map((_, i) => { const d = scoreFor(r.bids[i], r.won[i]); return `<td class="cell"><span class="${d >= 0 ? 'pos' : 'neg'}">${d > 0 ? '+' : ''}${d}</span><small>${r.bids[i]} / ${r.won[i]}</small></td>`; }).join('')}</tr>`)
      .join('');
    // the round on the table: its bids, once they are in
    const r = roundNo(), now = G.editing === null && !over() && G.cur.stage === 'won', d = now ? sum(G.cur.bids) - r : 0;
    const live = now ? `<tr class="now"><td>${r}</td>${G.cur.bids.map((b) => `<td class="cell"><span>${b}</span><small>bid</small></td>`).join('')}</tr>` : '';
    const tot = totals();
    const best = Math.max(...tot);
    const foot = G.done.length ? `<tfoot><tr><td>Total</td>${tot.map((t) => `<td class="${G.done.length && t === best ? 'lead' : ''}">${t}</td>`).join('')}</tr></tfoot>` : '';
    return `<h2>Scores</h2><p class="sub">Each cell shows the points, then bid / won. Tap a round to correct it.</p>
      ${now ? `<div class="sumbar">Round ${r} bids: <b>${r + d}</b> for <b>${r}</b> ${r === 1 ? 'trick' : 'tricks'}${d ? `, ${d > 0 ? 'over' : 'under'} by ${Math.abs(d)}` : ''}</div>` : ''}
      <div class="score-wrap"><table class="score"><thead>${head}</thead><tbody>${body + live || `<tr><td colspan="${n() + 1}" class="hint">No rounds saved yet</td></tr>`}</tbody>${foot}</table></div>`;
  }

  function finishHTML() {
    const tot = totals();
    const order = G.names.map((nm, i) => ({ nm, t: tot[i] })).sort((a, b) => b.t - a.t);
    const best = order[0].t;
    return `<h2>Game over</h2>
      <ol class="podium">${order.map((o, k) => `<li><span>${1 + order.filter((q) => q.t > o.t).length}.</span><span>${esc(o.nm)}</span><span class="pts">${o.t}</span></li>`).join('')}</ol>
      <button class="btn big" data-act="new">New game</button>`;
  }

  const over = () => G.done.length >= G.rounds && G.editing === null;

  function gameHTML() {
    const body = G.tab === 'scores' ? scoresHTML() : over() ? finishHTML() : playHTML();
    return `<main class="sc">
      <div class="sc-top"><h1>Mystic Tricks scorecard</h1><a href="/">Tableverse</a></div>
      <div class="tabs" role="tablist"><button class="${G.tab === 'scores' ? '' : 'on'}" data-act="tab" data-t="play">Round</button><button class="${G.tab === 'scores' ? 'on' : ''}" data-act="tab" data-t="scores">Scores</button></div>
      ${body}
      <div class="sc-actions"><button class="btn ghost small" data-act="undo" ${G.done.length ? '' : 'disabled'}>Undo last round</button><button class="btn ghost small" data-act="copy" ${G.done.length ? '' : 'disabled'}>Copy scores</button><button class="btn ghost small" data-act="new">All games</button></div>
      ${syncHTML()}
    </main>`;
  }

  function render() {
    const keep = document.activeElement && document.activeElement.dataset ? { name: document.activeElement.dataset.name, rounds: document.activeElement.dataset.rounds } : {};
    $.innerHTML = G ? gameHTML() : setupHTML();
    if (keep.name !== undefined) {
      const el = $.querySelector(`[data-name="${keep.name}"]`);
      if (el) { el.focus(); try { el.setSelectionRange(el.value.length, el.value.length); } catch { /* ignore */ } }
    }
  }

  function summary() {
    const tot = totals();
    return `Mystic Tricks scores after ${G.done.length} round${G.done.length === 1 ? '' : 's'}:\n` + G.names.map((nm, i) => ({ nm, t: tot[i] })).sort((a, b) => b.t - a.t).map((o, k) => `${k + 1}. ${o.nm}: ${o.t}`).join('\n');
  }

  const acts = {
    add: () => { if (setup.names.length < 6) { setup.names.push(''); setup.rounds = 0; render(); } },
    rm: (el) => { if (setup.names.length > 3) { setup.names.splice(Number(el.dataset.i), 1); setup.rounds = 0; render(); } },
    start: startGame,
    inc: (el) => { const k = G.cur.stage === 'bid' ? 'bids' : 'won'; const i = Number(el.dataset.i); G.cur[k][i] = Math.min(roundNo(), G.cur[k][i] + 1); save(); render(); },
    dec: (el) => { const k = G.cur.stage === 'bid' ? 'bids' : 'won'; const i = Number(el.dataset.i); G.cur[k][i] = Math.max(0, G.cur[k][i] - 1); save(); render(); },
    tricks: () => { G.cur.stage = 'won'; save(); render(); },
    back: () => { G.cur.stage = 'bid'; save(); render(); },
    save: () => {
      if (sum(G.cur.won) !== roundNo()) return toast(`Tricks won must add up to ${roundNo()}`);
      const rec = { bids: G.cur.bids.slice(), won: G.cur.won.slice() };
      if (G.editing !== null) { G.done[G.editing] = rec; G.editing = null; G.tab = 'scores'; } else G.done.push(rec);
      G.cur = fresh();
      save();
      render();
    },
    tab: (el) => { G.tab = el.dataset.t; save(); render(); },
    edit: (el) => {
      const k = Number(el.dataset.k);
      G.editing = k;
      G.cur = { bids: G.done[k].bids.slice(), won: G.done[k].won.slice(), stage: 'bid' };
      G.tab = 'play';
      save();
      render();
    },
    undo: () => {
      if (!G.done.length || !confirm('Remove the last saved round?')) return;
      G.done.pop();
      G.editing = null;
      G.cur = fresh();
      save();
      render();
    },
    copy: async () => {
      try { await navigator.clipboard.writeText(summary()); toast('Scores copied'); } catch { window.prompt('Copy the scores:', summary()); }
    },
    new: () => { // back to the start: this game stays in the list
      setup = { names: G ? G.names.slice() : ['', '', ''], rounds: 0, plusMinus: Boolean(G && G.plusMinus) };
      if (G && !G.done.length && !G.cur.bids.some(Boolean)) forget(G.id); // nothing was written on it
      G = null; box.open = null; keepBox();
      render(); window.scrollTo(0, 0);
    },
    open: (el) => {
      const c = box.cards.find((x) => x.id === el.dataset.id); if (!c) return;
      G = c; G.editing = null; G.tab = G.done.length >= G.rounds ? 'scores' : 'play'; if (!G.cur) G.cur = fresh();
      box.open = G.id; keepBox(); render(); window.scrollTo(0, 0);
    },
    drop: (el) => { if (!confirm('Delete this scorecard? It is removed from your account too.')) return; forget(el.dataset.id); render(); },
  };
  function forget(id) {
    box.cards = box.cards.filter((c) => c.id !== id); box.unsent = box.unsent.filter((x) => x !== id);
    if (!box.gone.includes(id)) box.gone.push(id);
    keepBox(); later(300);
  }

  $.addEventListener('click', (e) => {
    const el = e.target.closest('[data-act]');
    if (el && !el.disabled && Object.hasOwn(acts, el.dataset.act)) acts[el.dataset.act](el);
  });
  $.addEventListener('input', (e) => {
    const t = e.target;
    if (t.dataset.name !== undefined) setup.names[Number(t.dataset.name)] = t.value;
    else if (t.dataset.rounds !== undefined) setup.rounds = Number(t.value.replace(/\D/g, '')) || 0;
  });
  $.addEventListener('change', (e) => { if (e.target.dataset.pm !== undefined) setup.plusMinus = e.target.checked; });

  function showAccessGate(message, retryable = false) {
    $.innerHTML = `<main class="sc sc-gate">
      <div class="sc-top"><h1>Mystic Tricks scorecard</h1><a href="/">Tableverse</a></div>
      <section class="panel gate-panel" role="status">
        <h2>Log in to use the scorecard</h2>
        <p class="sub">${esc(message || 'The Mystic Tricks offline scorecard is part of your Tableverse account experience. Log in to continue.')}</p>
        <div class="row gate-actions">
          <a class="btn big" href="/">Go to Tableverse and log in</a>
          ${retryable ? '<button class="btn ghost" type="button" data-act="retry">Try again</button>' : ''}
        </div>
      </section>
    </main>`;
  }

  async function startAfterAuth() {
    showAccessGate('Checking your Tableverse account…');
    try {
      let response;
      try { response = await fetch('/api/auth/session', { credentials: 'same-origin', cache: 'no-store' }); } catch (e) {
        const last = read('ct_scorecard_owner'); // no connection: the account that used the scorecard here last goes on
        if (!last) throw new Error('There is no connection. Open the scorecard once while you are online, then it works without one.');
        openBox(last); setSync('local'); render(); return;
      }
      if (!response.ok) throw new Error('We could not verify your session. Check your connection and try again.');
      const session = await response.json();
      const requiresVerification = Object.prototype.hasOwnProperty.call(session || {}, 'emailVerificationRequired')
        ? !!session.emailVerificationRequired
        : Object.prototype.hasOwnProperty.call(session || {}, 'requiresVerification')
          ? !!session.requiresVerification : true;
      if (!session || !session.ok || !session.authenticated) {
        showAccessGate('Please log in or create a Tableverse account first.');
        return;
      }
      if (requiresVerification && !session.emailVerified) {
        showAccessGate('Please verify your account email before opening the scorecard. You can resend the verification link after logging in.');
        return;
      }
      if (session.isGuest) { showAccessGate('The scorecard is saved to an account. Create a free account first.'); return; }
      csrf = session.csrfToken || '';
      openBox((session.player && session.player.id) || 'me'); write('ct_scorecard_owner', owner);
      render();
      try { const r2 = await fetch('/api/me/scorecards', { credentials: 'same-origin', cache: 'no-store' }), out = await r2.json(); if (r2.ok && out.ok) { merge(out.cards); if (!G) render(); } } catch { /* the cards here are enough for now */ }
      send();
    } catch (error) {
      showAccessGate(error.message || 'Could not check your account. Please try again.', true);
    }
  }

  $.addEventListener('click', (e) => {
    if (e.target.closest('[data-act="retry"]')) startAfterAuth();
  });

  window.addEventListener('online', () => { if (owner) send(); });
  startAfterAuth();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
})();
