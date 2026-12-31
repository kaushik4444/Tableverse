'use strict';
/* Admin console client (Stage 20.5). It only DISPLAYS and sends requests: the server decides who may do what on every call
   (session cookie + role read from the database + CSRF), so hiding a button here protects nothing and is not relied on. */
(() => {
  const main = document.getElementById('adMain');
  const tabs = document.getElementById('adTabs');
  const who = document.getElementById('adWho');
  const state = { me: null, tab: 'overview', csrf: '', gen: 0 }; // gen: which view is current; answers for an older view are dropped
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const countryName = (c) => { if (!c) return ''; try { return new Intl.DisplayNames(['en'], { type: 'region' }).of(c) || c; } catch { return c; } };
  const when = (v) => (v ? new Date(v).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : '—');

  // Column sorting for every table the page draws in full. A header click sorts ascending, the next click descending. Empty
  // values (—, –, …) always sort last. Tables the server pages or limits carry data-paged, and the player directory carries
  // data-server-sort (its order comes from the server): those keep their own order here.
  const EMPTY = new Set(['', '—', '–', '…']);
  const sortValue = (cell) => {
    const raw = (cell.dataset.v != null ? cell.dataset.v : cell.textContent).replace(/\s+/g, ' ').trim();
    if (EMPTY.has(raw)) return null;
    const dur = /^([\d.]+)\s*(h|min)$/.exec(raw);
    if (dur) return { n: Number(dur[1]) * (dur[2] === 'h' ? 60 : 1) };
    const bare = raw.replace(/[%+,·]|XP/g, '').replace(/−/g, '-').trim();
    if (bare !== '' && /^-?\d*\.?\d+$/.test(bare)) return { n: Number(bare) };
    if (/\b\d{4}\b/.test(raw) && !Number.isNaN(Date.parse(raw))) return { n: Date.parse(raw) };
    return { s: raw.toLowerCase() };
  };
  function enhanceTable(table) {
    const head = table.tHead && table.tHead.rows[0];
    const body = table.tBodies[0];
    if (!head || !body || table.dataset.sorted || table.hasAttribute('data-paged') || table.hasAttribute('data-server-sort')) return;
    table.dataset.sorted = '1';
    [...head.cells].forEach((th, col) => {
      const label = th.textContent.trim();
      if (!label) return;
      const btn = document.createElement('button');
      btn.type = 'button'; btn.className = 'ad-sortbtn'; btn.textContent = label;
      th.textContent = ''; th.appendChild(btn); th.setAttribute('aria-sort', 'none');
      btn.addEventListener('click', () => {
        const dir = th.getAttribute('aria-sort') === 'ascending' ? -1 : 1;
        [...head.cells].forEach((h) => h.setAttribute('aria-sort', 'none'));
        th.setAttribute('aria-sort', dir === 1 ? 'ascending' : 'descending');
        const keyed = [...body.rows].map((tr) => ({ tr, v: tr.cells[col] ? sortValue(tr.cells[col]) : null }));
        keyed.sort((a, b) => {
          if (!a.v || !b.v) return (a.v ? 0 : 1) - (b.v ? 0 : 1); // empty values last, whatever the direction
          const c = a.v.n !== undefined && b.v.n !== undefined ? a.v.n - b.v.n
            : String(a.v.s ?? a.v.n).localeCompare(String(b.v.s ?? b.v.n), undefined, { numeric: true });
          return c * dir;
        });
        keyed.forEach((k) => body.appendChild(k.tr));
      });
    });
  }
  new MutationObserver(() => main.querySelectorAll('table.ad-t').forEach(enhanceTable)).observe(main, { childList: true, subtree: true });

  async function csrf(force) {
    if (state.csrf && !force) return state.csrf;
    const r = await fetch('/api/auth/csrf', { credentials: 'same-origin' });
    state.csrf = ((await r.json()) || {}).csrfToken || '';
    return state.csrf;
  }
  // Game ids are internal (penaltyrows, stagerummy, themind); the admin sees the names players see. An unknown id is shown as it is.
  const gameNames = new Map();
  const gname = (id) => gameNames.get(id) || id;
  let view = null; // AbortController of the tab on screen: switching tabs cancels the requests of the one before
  // Owner draft of the game switches: moves, who-may-play and guest-limit choices wait here until "Save changes".
  // The draft is dropped when the owner leaves the Games tab.
  let gameDraft = null; // { order: [ids] | null, access: Map gameId -> mode, trial: Map gameId -> limit (null = no limit) } or null
  let gameSwitchData = null; // the last game-flags answer plus confirmed Beta saves
  let gameSaveError = ''; // shown after a failed save, until the next change or save
  let gameSaveNote = ''; // "Saved." after a full save
  let gameSaving = false;
  let betaSaving = false; // one Beta save at a time, so the server keeps the owner's last choice
  let generation = 0; // counts tab switches: an answer that arrives for an earlier tab is dropped, even without AbortController
  const cancelled = () => { const e = new Error('cancelled'); e.name = 'AbortError'; return e; };
  // keep: the request finishes even if the owner leaves the tab (a save that the server has already accepted must be seen)
  async function api(path, body, retried, keep = false) {
    const mine = generation;
    const opts = { credentials: 'same-origin', headers: {}, signal: view && !keep ? view.signal : undefined };
    if (body !== undefined) {
      opts.method = 'POST';
      opts.headers = { 'Content-Type': 'application/json', 'X-CSRF-Token': await csrf() };
      opts.body = JSON.stringify(body);
    }
    const r = await fetch(path, opts);
    // an abort while the body is read must reach the cancellation guard, not look like an empty answer
    const out = await r.json().catch((e) => { if (e && e.name === 'AbortError') throw e; return {}; });
    if (mine !== generation && !keep) throw cancelled(); // the tab changed while this request was in flight
    if (r.status === 403 && /CSRF/i.test(out.error || '') && !retried && body !== undefined) { await csrf(true); return api(path, body, true, keep); }
    if (!r.ok || out.ok === false) { const e = new Error(out.error || `Request failed (${r.status})`); e.status = r.status; throw e; }
    return out;
  }
  const say = (id, text, kind) => { const el = document.getElementById(id); if (el) { el.textContent = text; el.className = 'ad-msg ' + (kind || ''); } };
  const fail = (e) => { if (e && e.name === 'AbortError') return; main.innerHTML = `<p class="ad-msg err">${esc(e.message)}</p>`; };

  // ---------------------------------------------------------------- overview
  const bars = (rows, empty) => rows.length
    ? `<div class="ad-bars">${rows.map((r) => { const max = Math.max(...rows.map((x) => x.total), 1); return `<div class="ad-bar"><span>${esc(r.name)}</span><i style="width:${Math.max(2, Math.round((r.total / max) * 100))}%"></i><span>${r.total}</span></div>`; }).join('')}</div>`
    : `<p class="ad-muted">${esc(empty)}</p>`;
  /** One bar a game: how many were finished, and how many were started in the same days. A game nobody finished is listed too. */
  const finishedBars = (finished, started) => {
    const by = new Map();
    for (const [rows, key] of [[finished, 'done'], [started, 'begun']]) for (const r of rows || []) by.set(r.name, { done: 0, begun: 0, ...by.get(r.name), [key]: r.total });
    const rows = [...by].map(([id, r]) => ({ name: gname(id), ...r })).sort((a, b) => b.done - a.done || b.begun - a.begun);
    const max = Math.max(...rows.map((r) => r.done), 1);
    return rows.length ? `<div class="ad-bars">${rows.map((r) => `<div class="ad-bar"><span>${esc(r.name)}</span><i style="width:${Math.max(2, Math.round((r.done / max) * 100))}%"></i><span>${r.done}${r.begun ? ` <small class="ad-muted">of ${r.begun}</small>` : ''}</span></div>`).join('')}</div>` : '<p class="ad-muted">No games yet.</p>';
  };
  // One wait look for every view: the hopping pegs and a word, never a bare line of text or an empty panel.
  const LOADING = '<p class="ad-muted ad-loading" data-loading role="status"><span class="hop" aria-hidden="true"><i></i><i></i><i></i></span> Loading…</p>';
  const WAIT = '<p class="ad-muted ad-loading" role="status"><span class="hop" aria-hidden="true"><i></i><i></i><i></i></span> Loading…</p>';
  // A view that is re-asked in place (paging, search, sort, a new filter) shows the wait instead of the old rows
  const busyMain = () => { if (!main.querySelector('[data-loading]')) main.innerHTML = LOADING; };
  const spark = (values, label) => { const max = Math.max(...values, 1); return `<div class="ad-spark" role="img" aria-label="${esc(label)}">${values.map((v) => `<i style="height:${Math.round((v / max) * 100)}%" title="${v}"></i>`).join('')}</div>`; };
  /** A line chart as SVG with a data table under it (the chart is for sight, the table for screen readers and copying). */
  const lineChart = (values, labels, label) => {
    // null = not kept (outside the retention window): drawn as a gap, never as zero
    const nums = values.map((v) => (v == null ? null : Number(v) || 0));
    const known = nums.filter((v) => v !== null);
    const w = 600; const h = 170; const pad = 30;
    // an integer scale top of at least 2, so every tick label is a whole count at its true position
    const top = Math.max(2, Math.ceil(Math.max(...known, 0)));
    const max = top;
    const n = nums.length;
    const x = (i) => (n <= 1 ? pad : pad + (i * (w - 2 * pad)) / (n - 1));
    const y = (v) => h - pad - (v / max) * (h - 2 * pad);
    const grid = [0, Math.round(top / 2), top].map((tick) => {
      const yy = y(tick).toFixed(1);
      return `<line x1="${pad}" x2="${w - pad}" y1="${yy}" y2="${yy}" class="ad-grid-line"/><text x="${pad - 6}" y="${yy}" class="ad-axis" text-anchor="end" dominant-baseline="middle">${tick}</text>`;
    }).join('');
    const pts = nums.map((v, i) => (v === null ? null : `${x(i).toFixed(1)},${y(v).toFixed(1)}`)).filter(Boolean).join(' ');
    const dots = nums.map((v, i) => (v === null ? '' : `<circle cx="${x(i).toFixed(1)}" cy="${y(v).toFixed(1)}" r="3" class="ad-dot"><title>${esc(labels[i] || '')}: ${v}</title></circle>`)).join('');
    const first = esc(labels[0] || ''); const last = esc(labels[n - 1] || '');
    const rows = nums.map((v, i) => `<tr><td>${esc(labels[i] || '')}</td><td>${v === null ? 'not kept' : v}</td></tr>`).reverse().join('');
    return `<figure class="ad-chart"><svg viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(label)}">${grid}<polyline points="${pts}" class="ad-line" fill="none"/>${dots}<text x="${pad}" y="${h - 6}" class="ad-axis">${first}</text><text x="${w - pad}" y="${h - 6}" class="ad-axis" text-anchor="end">${last}</text></svg><details><summary>${esc(label)}: data table</summary><table class="ad-t"><thead><tr><th>Day</th><th>${esc(label)}</th></tr></thead><tbody>${rows}</tbody></table></details></figure>`;
  };
  const RANGES = [1, 7, 30, 90]; // 1 = the last 24 hours
  const rangeLabel = (d, calendar = false) => (Number(d) === 1 ? (calendar ? 'Today (UTC)' : '24 hours') : `${d} days`);

  /** The number of things waiting, on the tab where they are handled. */
  const badge = (tab, n) => { const b = tabs.querySelector(`[data-tab="${tab}"]`); if (!b) return; const had = b.querySelector('.ad-count'); if (had) had.remove(); if (n > 0) b.insertAdjacentHTML('beforeend', ` <span class="ad-count" aria-label="${Number(n)} waiting">${Number(n) > 99 ? '99+' : Number(n)}</span>`); };
  async function overview(days = 30) {
    const gen = state.gen;
    const range = RANGES.includes(Number(days)) ? Number(days) : 30;
    const o = await api(`/api/admin/overview?days=${range}`);
    if (gen !== state.gen) return; // the admin has switched tabs since this was asked
    const t = (m) => o.totals[m] || 0;
    const tile = (n, l) => `<div class="ad-card"><b>${esc(n)}</b><small>${esc(l)}</small></div>`;
    const q = o.queues || {};
    const rangeButtons = RANGES.map((d) => `<button class="ad-btn ${d === range ? 'primary' : ''}" data-days="${d}" aria-pressed="${d === range}">${rangeLabel(d, true)}</button>`).join('');
    badge('feedback', q.feedback_new); badge('reports', q.reports_total);
    // what waits for a person, each a way to where it is handled
    const waiting = [[q.reports_total, 'open report', 'open reports', 'reports'], [q.feedback_new, 'message to read', 'messages to read', 'feedback'], [t('error'), 'error in this range', 'errors in this range', 'logs']].filter((w) => w[0] > 0);
    main.innerHTML = `<h2>Overview <small class="ad-muted">${Number(o.days) === 1 ? rangeLabel(o.days, true) : `last ${rangeLabel(o.days)}`}</small></h2>
      <div class="ad-row" role="group" aria-label="Date range" style="margin-bottom:12px">${rangeButtons} <button class="ad-btn" type="button" data-refresh>Refresh</button></div>
      <div class="ad-wait" role="group" aria-label="Waiting for you">${waiting.length ? waiting.map(([n, one, many, tab]) => `<button type="button" class="ad-todo" data-goto="${tab}"><b>${esc(n)}</b> ${n === 1 ? one : many}</button>`).join('') : '<p class="ad-muted">Nothing is waiting for you.</p>'}</div>
      <h3>Right now <small class="ad-muted">updates every 15 seconds</small></h3>
      <div class="ad-grid" id="liveNow" aria-live="off"><div class="ad-card"><b>…</b><small>loading</small></div></div>
      <h3>Players and games</h3>
      <div class="ad-grid">${tile(o.active.dau, 'active today')}${tile(o.active.wau, 'active, 7 days')}${tile(o.active.mau, 'active, 30 days')}${tile(o.accounts.registered, 'registered accounts')}${tile(o.accounts.registered_24h, 'new in 24 hours')}${tile(t('registration'), 'new in this range')}${tile(t('session'), 'visits in this range')}${tile(t('game_finished'), 'games finished in this range')}</div>
      <p class="ad-muted" aria-live="polite">Figures as of ${esc(when(new Date()))}. Counts are saved every 15 seconds, so a game that just ended can take up to that long to show.</p>
      <div class="ad-two">
        <section><h3>Active players per day</h3>${lineChart(o.activeDaily || [], o.labels || [], 'Active players')}</section>
        <section><h3>Registrations per day</h3>${lineChart(o.series.registration || (o.labels || []).map(() => 0), o.labels || [], 'Registrations')}</section>
        <section><h3>Games finished per day</h3>${spark(o.series.game_finished || [], 'Games finished per day')}</section>
        <section><h3>Visits per day</h3>${spark(o.series.session || [], 'Visits per day')}</section>
      </div>
      <h3>Popular games <small class="ad-muted">finished, of all that were started</small></h3>
      <p class="ad-muted">Counted in ${Number(o.days) === 1 ? rangeLabel(o.days, true) : `the last ${rangeLabel(o.days)}`} only (days are UTC), so a number can stay level or fall as older days drop out. A game counts as finished when it is played to its end. One that everybody leaves early is only started.</p>
      ${finishedBars(o.popularGames, o.startedGames)}
      <details class="ad-more"><summary>Invites, sharing and guests</summary>
      <div class="ad-grid" id="growthTiles">${tile(t('invite_created'), 'invitations sent to friends')}${tile(t('invite_joined'), 'joined through a link or invitation')}${tile(t('share_clicked'), 'share buttons tapped')}${tile(t('guest_created'), 'guest sessions started')}${tile(t('guest_upgraded'), 'guests who made an account')}${tile(pctText(t('guest_upgraded'), t('guest_created')), 'guests made an account (share)')}</div>
      <h3>Joined by</h3>${bars((o.invitesJoinedBy || []).map((r) => ({ ...r, name: ({ link: 'Table link', friend: 'Friend invitation' })[r.name] || r.name })), 'No one has joined through a link or invitation in this range.')}
      <h3>Shared by</h3>${bars((o.sharedBy || []).map((r) => ({ ...r, name: ({ copy: 'Copy link', whatsapp: 'WhatsApp', native: 'Share sheet' })[r.name] || r.name })), 'No share button was tapped in this range.')}
      <p class="ad-muted">Counters per day, no names or table codes. A guest who confirms their account later is counted on the day they confirm, so the share is a rough ratio, not a cohort. A tap on a share button does not prove anyone opened the link. Registrations above include guests who made an account.</p>
      </details>
      <details class="ad-more"><summary>Sign-ins, feedback and leaving early</summary>
      <div class="ad-grid">${tile(t('login'), 'sign-ins in this range')}${tile(t('feedback'), 'feedback sent in this range')}${tile(q.reports7d || 0, 'reports, 7 days')}${tile(q.forfeits7d || 0, 'penalised leaves, 7 days')}${tile(q.forfeits_total || 0, 'penalised leaves, all time')}</div>
      <h3>Sign-ins per day</h3>${spark(o.series.login || [], 'Sign-ins per day')}
      <h3>Feedback by category</h3>${bars(o.feedbackBy || [], 'No feedback in this range.')}
      </details>
      <details class="ad-more"${t('error') ? ' open' : ''}><summary>Errors</summary>
      <h3>Errors per day</h3>${lineChart(o.series.error || (o.labels || []).map(() => 0), o.labels || [], 'Errors')}
      <h3>Errors by kind</h3>${bars(o.errors, 'No errors recorded.')}
      </details>
      <p class="ad-muted">Counters only: no addresses, names or messages are recorded. Active users are counted from a keyed hash, never an account id. Detail rows are kept ${o.retention ? esc(o.retention.activeDays) : '35'} days, daily totals ${o.retention ? esc(o.retention.dailyDays) : '400'} days.</p>`;
    main.querySelectorAll('[data-goto]').forEach((b) => { b.onclick = () => show(b.dataset.goto); });
    startLive();
    // a new range makes every answer still on its way out of date: bump the view generation so only the latest one is drawn
    // each click takes its own generation: an older request that fails later must not replace the current view
    main.querySelectorAll('[data-days]').forEach((b) => {
      b.onclick = () => {
        state.gen += 1;
        const mine = state.gen;
        main.innerHTML = LOADING; // show the wait at once; the old figures would look current
        overview(Number(b.dataset.days)).catch((e) => { if (mine === state.gen) fail(e); });
      };
    });
    main.querySelector('[data-refresh]')?.addEventListener('click', () => { state.gen += 1; const mine = state.gen; main.innerHTML = LOADING; overview(range).catch((e) => { if (mine === state.gen) fail(e); }); });
  }

  // ---------------------------------------------------------------- insights
  const ZONES = [['UTC', 'UTC'], ['Europe/Berlin', 'Germany'], ['Asia/Kolkata', 'India']];
  const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const pct = (a, b) => (b > 0 && Number.isFinite(a) ? Math.round((a / b) * 100) : null);
  const pctText = (a, b) => { const p = pct(a, b); return p === null ? '—' : p + '%'; };
  const hh = (h) => String(h).padStart(2, '0') + ':00';
  const mins = (m) => (m >= 120 ? (m / 60).toFixed(1) + ' h' : Math.round(m) + ' min');
  const stackBars = (a, b, labels, la, lb) => {
    const max = Math.max(...a.map((v, i) => v + b[i]), 1);
    const cols = a.map((v, i) => `<div class="ad-col" title="${esc(labels[i])}: ${v} new, ${b[i]} returning"><i class="r" style="height:${(b[i] / max) * 100}%"></i><i class="n" style="height:${(v / max) * 100}%"></i></div>`).join('');
    const rows = a.map((v, i) => `<tr><td>${esc(labels[i])}</td><td>${v}</td><td>${b[i]}</td></tr>`).reverse().join('');
    return `<figure class="ad-chart"><div class="ad-stack" role="img" aria-label="${esc(la)} and ${esc(lb)} players per day">${cols}</div>
      <p class="ad-muted"><span class="ad-key n"></span>${esc(la)} <span class="ad-key r"></span>${esc(lb)} (a player counts once a day)</p>
      <details><summary>Data table</summary><table class="ad-t"><thead><tr><th>Day</th><th>${esc(la)}</th><th>${esc(lb)}</th></tr></thead><tbody>${rows}</tbody></table></details></figure>`;
  };
  const heatmap = (heat, zone) => {
    const grid = Array.from({ length: 7 }, () => Array(24).fill(0));
    heat.forEach((c) => { grid[c.dow][c.hour] = c.playerGames; });
    const max = Math.max(...grid.flat(), 0);
    if (!max) return '<p class="ad-muted">No finished games in this range yet.</p>';
    const cells = grid.map((row, d) => `<span class="ad-hl">${DAYS[d]}</span>${row.map((v, h) => `<i class="ad-hc" style="--k:${(v / max).toFixed(2)}" title="${DAYS[d]} ${hh(h)}: ${v} player-games"></i>`).join('')}`).join('');
    const axis = '<span></span>' + [0, 3, 6, 9, 12, 15, 18, 21].map((h) => `<span class="ad-hx" style="grid-column:${h + 2}/span 3">${hh(h)}</span>`).join('');
    const all = heat.slice().sort((x, y) => (x.dow - y.dow) || (x.hour - y.hour));
    const best = heat.slice().sort((x, y) => y.playerGames - x.playerGames).slice(0, 5);
    const byHour = Array(24).fill(0); heat.forEach((c) => { byHour[c.hour] += c.playerGames; });
    const peak = byHour.indexOf(Math.max(...byHour));
    return `<div class="ad-heat" role="img" aria-label="Player-games by weekday and hour, ${esc(zone)}">${axis}${cells}</div>
      <p class="ad-muted">Busiest hour overall: <b>${hh(peak)}–${hh((peak + 1) % 24)}</b> (${esc(zone)}). Darker is busier.</p>
      <p class="ad-muted">Busiest slots: ${best.map((c) => `${DAYS[c.dow]} ${hh(c.hour)} (${c.playerGames})`).join(', ')}.</p>
      <details><summary>All hours as a table</summary><table class="ad-t"><thead><tr><th>Slot</th><th>Games started</th><th>Player-games</th></tr></thead><tbody>${all.map((c) => `<tr><td>${DAYS[c.dow]} ${hh(c.hour)}</td><td>${c.matches}</td><td>${c.playerGames}</td></tr>`).join('')}</tbody></table></details>`;
  };

  const sel = { days: 30, tz: 'UTC' }; // the range and zone the admin chose last, even if that answer has not arrived yet
  async function insights(days = 30, tz = 'UTC') {
    busyMain();
    const gen = state.gen;
    const range = RANGES.includes(Number(days)) ? Number(days) : 30;
    sel.days = range; sel.tz = tz;
    const o = await api(`/api/admin/insights?days=${range}&tz=${encodeURIComponent(tz)}`);
    if (gen !== state.gen) return;
    const tile = (n, l) => `<div class="ad-card"><b>${esc(n)}</b><small>${esc(l)}</small></div>`;
    const g = o.games || [];
    const sum = (k) => g.reduce((a, r) => a + r[k], 0);
    const matches = sum('matches'); const humans = sum('humans'); const left = sum('leftEarly');
    const rangeButtons = RANGES.map((d) => `<button class="ad-btn ${d === range ? 'primary' : ''}" data-days="${d}" aria-pressed="${d === range}">${rangeLabel(d)}</button>`).join('');
    const zoneButtons = ZONES.map(([z, n]) => `<button class="ad-btn ${z === o.zone ? 'primary' : ''}" data-zone="${z}" aria-pressed="${z === o.zone}">${n}</button>`).join('');
    const gameRows = g.map((r) => `<tr><td data-l="Game">${esc(gname(r.gameId))}</td><td data-l="Finished">${r.matches}</td><td data-l="Avg length">${mins(r.avgMinutes)}</td><td data-l="Median length">${mins(r.medianMinutes)}</td><td data-l="Avg seats">${r.avgSeats}</td><td data-l="Left early">${pctText(r.leftEarly, r.humans)}</td><td data-l="With a leaver">${pctText(r.withLeaver, r.matches)}</td><td data-l="Drawn">${pctText(r.draws, r.matches)}</td><td data-l="Finished of started">${pctText(r.finished, r.started)}</td></tr>`).join('');
    const pt = o.playtime; const buckets = ['under 10 min', '10–30 min', '30–60 min', '1–3 h', '3 h +'];
    const top = (o.top || []).map((r) => `<tr><td data-l="Player">${esc(r.displayName || r.username)} <span class="ad-muted">@${esc(r.username)}</span></td><td data-l="Games">${r.games}</td><td data-l="Wins">${r.wins}</td><td data-l="Played">${mins(r.minutes)}</td><td data-l="Usual hour">${r.peakHour == null ? '—' : hh(r.peakHour)}</td></tr>`).join('');
    const c = o.returning.cohort;
    main.innerHTML = `<h2>Insights <small class="ad-muted">last ${rangeLabel(o.days)}, ${esc(o.zone)}</small></h2>
      <div class="ad-row" role="group" aria-label="Date range" style="margin-bottom:8px">${rangeButtons}</div>
      <div class="ad-row" role="group" aria-label="Time zone" style="margin-bottom:12px">${zoneButtons}</div>
      <div class="ad-grid">${tile(matches, 'games finished')}${tile(g.filter((r) => r.matches).length, 'different games played')}${tile(pt.players, 'signed-in players')}${tile(mins(pt.avgMinutes), 'avg play time per player')}${tile(pctText(left, humans), 'players who left early')}${tile(pctText(c.d1, c.size), 'came back next day')}${tile(pctText(c.d7, c.size), 'came back within a week')}${tile(pctText(c.d7Exact, c.size), 'back on day 7 exactly')}${tile(pctText(c.d30Exact, c.size30), 'back on day 30 exactly')}</div>
      <h3>When people play</h3>${heatmap(o.heat || [], o.zone)}
      <h3>When people open the site</h3>${hourColumns({ [o.zone]: (o.visits && o.visits.byHour) || Array(24).fill(0) }, o.zone, 'connections')}
      <p class="ad-muted">Connections per hour of the day, from counters only (no account or device). Uses today's offset for ${esc(o.zone)}. Counting started when this feature shipped, so earlier days are empty.${Number(o.days) === 1 ? ' For the last 24 hours these charts cover today (UTC) only.' : ''}</p>
      <h3>How long a visit lasts</h3>${bars(((o.visits && o.visits.length) || []), 'No visits counted yet.')}
      <p class="ad-muted">A visit is one connection, so a reconnect starts a new visit. Connections under 3 seconds are not counted, and a visit is counted when it ends, under the hour it opened in.</p>
      <h3>How each game goes</h3>${g.length ? `<table class="ad-t stack"><thead><tr><th>Game</th><th>Finished</th><th>Avg length</th><th>Median length</th><th>Avg seats</th><th>Left early</th><th>With a leaver</th><th>Drawn</th><th>Finished of started</th></tr></thead><tbody>${gameRows}</tbody></table>` : '<p class="ad-muted">No games yet.</p>'}
      <p class="ad-muted">Finished of started uses ${esc(o.counterScope || (Number(o.days) === 1 ? 'Today (UTC)' : `Last ${o.days} UTC calendar days`))} counters.</p>
      <h3>New and returning players</h3>${Number(o.days) === 1 ? '<p class="ad-muted">The new and returning chart is per UTC day, so it covers today only. The tiles above count the last 24 hours, except the return tiles, which use earlier cohorts.</p>' : ''}${stackBars(o.returning.newPerDay, o.returning.returningPerDay, o.labels, 'New', 'Returning')}
      <p class="ad-muted">Next-day, one-week and day-7 return use players whose first game was between ${o.days + 7} and 7 days ago (${c.size} players), so each has had a full week to come back. Day-30 return uses players whose first game was between ${o.days + 30} and 30 days ago (${c.size30} players).</p>
      <h3>Time spent playing</h3>${bars(buckets.map((name, i) => ({ name, total: pt.buckets[i] })), 'No play yet.')}
      <p class="ad-muted">Median ${mins(pt.medianMinutes)}, total ${mins(pt.totalMinutes)}. Players per time bucket; games a player left early are not counted as time.</p>
      <h3>Where players are from</h3>${bars((o.countries || []).map((r) => ({ name: r.country ? countryName(r.country) : 'Not set', total: r.players })), 'No players yet.')}
      <p class="ad-muted">Players who played in this range, by the country they chose on their profile.</p>
      <h3>How players from each country play</h3>${(o.countryEngagement && o.countryEngagement.rows.length) ? `<table class="ad-t stack"><thead><tr><th>Country</th><th>Players</th><th>Games each</th><th>Minutes each</th><th>Days each</th><th>Games left early</th></tr></thead><tbody>${o.countryEngagement.rows.map((r) => `<tr><td data-l="Country">${r.country ? esc(countryName(r.country)) : 'Other countries'}</td><td data-l="Players">${r.players}</td><td data-l="Games each">${r.gamesPerPlayer}</td><td data-l="Minutes each">${r.minutesPerPlayer}</td><td data-l="Days each">${r.daysPerPlayer}</td><td data-l="Games left early">${r.leftEarlyPct === null ? '—' : r.leftEarlyPct + '%'}</td></tr>`).join('')}</tbody></table>` : `<p class="ad-muted">Not enough data yet: a country is shown once at least ${(o.countryEngagement && o.countryEngagement.minPlayers) || 10} players who chose it have played in this range.</p>`}
      <p class="ad-muted">Only players who chose a country on their profile are counted, so this is not everyone. Countries with fewer than ${(o.countryEngagement && o.countryEngagement.minPlayers) || 10} players are grouped, or hidden, so no single player can be picked out.</p>
      <h3>Most active players</h3>${top ? `<table class="ad-t stack"><thead><tr><th>Player</th><th>Games</th><th>Wins</th><th>Played</th><th>Usual hour</th></tr></thead><tbody>${top}</tbody></table>` : '<p class="ad-muted">No signed-in players yet.</p>'}
      <p class="ad-muted">Signed-in players only: guests and bots are left out. Figures come from finished games; nothing personal beyond the public username is shown.</p>`;
    main.insertAdjacentHTML('beforeend', '<h3>Signup funnel</h3><div id="funnel">' + WAIT + '</div><h3>Seat order check</h3><div id="seatBalance">' + WAIT + '</div>');
    loadFunnel(range);
    loadSeatBalance(range);
    const again = (d, z) => { sel.days = d; sel.tz = z; state.gen += 1; const mine = state.gen; insights(d, z).catch((e) => { if (mine === state.gen) fail(e); }); };
    main.querySelectorAll('[data-days]').forEach((b) => { b.onclick = () => again(Number(b.dataset.days), sel.tz); });
    main.querySelectorAll('[data-zone]').forEach((b) => { b.onclick = () => again(sel.days, b.dataset.zone); });
  }

  // Signup funnel: signed-up accounts, those that played a first game, and those that came back on a later day. Counts only.
  async function loadFunnel(range) {
    const gen = state.gen;
    const f = await api(`/api/admin/funnel?days=${range}`).catch(() => null);
    const el = document.getElementById('funnel');
    if (!el || gen !== state.gen) return;
    if (!f) { el.innerHTML = '<p class="ad-muted">The funnel could not be loaded.</p>'; return; }
    const t = f.totals;
    const tile = (n, l) => `<div class="ad-card"><b>${esc(n)}</b><small>${esc(l)}</small></div>`;
    el.innerHTML = `<div class="ad-grid">${tile(t.signups, 'signed up')}${tile(pctText(t.played, t.signups), 'played a first game')}${tile(pctText(t.returned, t.signups), 'came back on a later day')}</div>
      <p class="ad-muted">${Number(f.days) === 1 ? 'Accounts that signed up today (UTC)' : `Accounts that signed up in the last ${f.days} days`}, by UTC day. "Came back" means a game on a later day than their first, so the newest signups have had less time to return.
      <a class="ad-btn" href="/api/admin/funnel.csv?days=${f.days}" download>Download CSV</a></p>`;
  }

  // Seat-order check: does one seat win more often than the share chance gives it? Only flagged with enough games and a large z-score.
  async function loadSeatBalance(range) {
    const gen = state.gen;
    const sb = await api(`/api/admin/seat-balance?days=${range}`).catch(() => null);
    const el = document.getElementById('seatBalance');
    if (!el || gen !== state.gen) return;
    if (!sb) { el.innerHTML = '<p class="ad-muted">The seat check could not be loaded.</p>'; return; }
    if (!sb.rows.length) { el.innerHTML = '<p class="ad-muted">No finished games with seats in this range.</p>'; return; }
    // only more wins than the chance share is flagged; fewer wins is shown as not flagged, not as chance
    const note = (r) => (!r.enoughGames ? `not enough games yet (${sb.minGames} needed)` : r.flagged ? 'worth a look: more wins than chance' : 'not flagged for excess wins');
    el.innerHTML = `<div class="ad-scroll"><table class="ad-t stack"><thead><tr><th>Game</th><th>Seats</th><th>Seat</th><th>Games</th><th>Win rate</th><th>Chance share</th><th>z</th><th>Note</th></tr></thead><tbody>${
      sb.rows.map((r) => `<tr class="${r.flagged ? 'ad-flag' : ''}"><td data-l="Game">${esc(gname(r.gameId))}</td><td data-l="Seats">${esc(r.seats)}</td><td data-l="Seat">${esc(r.seat + 1)}</td><td data-l="Games">${esc(r.games)}</td><td data-l="Win rate">${esc(r.winRate)}%</td><td data-l="Chance share">${esc(r.expectedRate)}%</td><td data-l="z">${esc(r.z)}</td><td data-l="Note">${esc(note(r))}</td></tr>`).join('')
    }</tbody></table></div>
      <p class="ad-muted">Counts finished games, leaving out players who left early. A seat is flagged only with at least ${sb.minGames} games and a z-score of 3 or more, and checking several seats at once makes a chance flag more likely, so a flag is a prompt to look, not proof.</p>`;
  }

  // ---------------------------------------------------------------- players (directory and per-player stats)
  const SORTS = [['seen', 'Last seen'], ['joined', 'Newest'], ['games', 'Games'], ['wins', 'Wins'], ['minutes', 'Time played'], ['leaving', 'Left early']];
  const hourColumns = (hourly, zone, noun = 'games') => {
    hourly = hourly[zone] || hourly.UTC;
    const max = Math.max(...hourly, 1);
    const cols = hourly.map((v, h) => `<div class="ad-col" title="${hh(h)}: ${v} ${noun}"><i class="n" style="height:${(v / max) * 100}%"></i></div>`).join('');
    const peak = hourly.indexOf(Math.max(...hourly));
    return `<figure class="ad-chart"><div class="ad-stack" role="img" aria-label="${noun === 'games' ? 'Games started' : 'Connections'} per hour of the day, ${esc(zone)}">${cols}</div>
      <p class="ad-muted">${Math.max(...hourly) ? `${noun === 'games' ? 'Usually starts around' : 'Busiest around'} <b>${hh(peak)}</b>` : 'No games yet'} (${esc(zone)}). Left is midnight, right is 23:00.</p>
      <details><summary>Data table</summary><table class="ad-t"><thead><tr><th>Hour</th><th>${noun === 'games' ? 'Games' : 'Connections'}</th></tr></thead><tbody>${hourly.map((v, h) => `<tr><td>${hh(h)}</td><td>${v}</td></tr>`).join('')}</tbody></table></details></figure>`;
  };
  const playerSel = { q: '', sort: 'seen', dir: '', page: 1, tz: 'UTC' };
  // The table headers sort by these keys (the server's column keys). Clicking the active header flips its direction.
  const COLUMN_SORTS = [['player', 'Player'], ['games', 'Games'], ['wins', 'Wins'], ['winrate', 'Win rate'], ['leftrate', 'Left early'], ['minutes', 'Played'], ['seen', 'Last seen']];

  async function players(q = playerSel.q, sort = playerSel.sort, pageNo = playerSel.page, dir = playerSel.dir) {
    busyMain();
    const gen = state.gen;
    Object.assign(playerSel, { q, sort, page: pageNo, dir: dir || '' });
    // `dir` is added only when a header chose a direction, so the preset buttons keep their own request
    const o = await api(`/api/admin/players?q=${encodeURIComponent(q)}&sort=${encodeURIComponent(sort)}${dir ? `&dir=${encodeURIComponent(dir)}` : ''}&page=${pageNo}`);
    if (gen !== state.gen) return;
    const pages = Math.max(1, Math.ceil(o.total / o.pageSize));
    const sortButtons = SORTS.map(([k, n]) => `<button class="ad-btn ${k === o.sort ? 'primary' : ''}" data-sort="${k}" aria-pressed="${k === o.sort}">${n}</button>`).join('');
    const head = (key, label) => {
      const active = key === o.sort;
      const arrow = active ? (o.dir === 'asc' ? ' ▲' : ' ▼') : '';
      const aria = active ? (o.dir === 'asc' ? 'ascending' : 'descending') : 'none';
      return `<th aria-sort="${aria}"><button type="button" class="ad-sortbtn" data-col="${key}">${label}${arrow}</button></th>`;
    };
    const headers = COLUMN_SORTS.map(([k, label]) => head(k, label)).join('');
    const rows = o.players.map((p) => `<tr><td data-l="Player"><b>${esc(p.displayName)}</b><br><small class="ad-muted">@${esc(p.username)}${p.country ? ' · ' + esc(countryName(p.country)) : ''}</small>${p.suspended ? ' <span class="ad-pill danger">suspended</span>' : ''}</td>
      <td data-l="Games">${p.games}</td><td data-l="Wins">${p.wins}</td><td data-l="Win rate">${pctText(p.wins, p.rated - p.draws)}</td><td data-l="Left early">${pctText(p.leftEarly, p.games)}</td><td data-l="Played">${mins(p.minutes)}</td>
      <td data-l="Last seen">${esc(when(p.lastSeenAt))}</td><td data-l="Level">${p.level == null ? '–' : Number(p.level)}</td><td><button class="ad-btn" data-view="${esc(p.username)}" aria-label="Open the profile of ${esc(p.username)}">Open</button></td></tr>`).join('');
    main.innerHTML = `<h2>Players <small class="ad-muted">${o.total} registered</small></h2>
      <form class="ad-search ad-row" id="pForm"><input name="q" value="${esc(q)}" placeholder="Search username or name" maxlength="40" aria-label="Search players" style="flex:1"><button class="ad-btn primary" type="submit">Search</button></form>
      <div class="ad-row" role="group" aria-label="Sort by" style="margin:8px 0 12px">${sortButtons}</div>
      ${o.players.length ? `<table class="ad-t stack" data-server-sort><thead><tr>${headers}<th>Level</th><th></th></tr></thead><tbody>${rows}</tbody></table>` : '<p class="ad-muted">No players match.</p>'}
      <div class="ad-row" style="margin-top:12px"><button class="ad-btn" id="pPrev" ${pageNo <= 1 ? 'disabled' : ''}>Previous</button><span class="ad-muted">Page ${pageNo} of ${pages}</span><button class="ad-btn" id="pNext" ${pageNo >= pages ? 'disabled' : ''}>Next</button></div>
      <p class="ad-muted">Registered players only. Wins and win rate count only games with a recorded result that the player stayed to the end of, and leave out draws; time played leaves out games a player left early. Opening a profile is recorded in the audit log.</p>`;
    const go = (a, b, c, d = '') => { state.gen += 1; const mine = state.gen; players(a, b, c, d).catch((e) => { if (mine === state.gen) fail(e); }); };
    document.getElementById('pForm').onsubmit = (e) => { e.preventDefault(); go(new FormData(e.target).get('q') || '', o.sort, 1, o.dir); };
    main.querySelectorAll('[data-sort]').forEach((b) => { b.onclick = () => go(q, b.dataset.sort, 1); });
    // A header sorts its column in its default direction; the active header flips it
    main.querySelectorAll('[data-col]').forEach((b) => { b.onclick = () => { const k = b.dataset.col; const flip = k === o.sort ? (o.dir === 'asc' ? 'desc' : 'asc') : ''; go(q, k, 1, flip); }; });
    document.getElementById('pPrev').onclick = () => go(q, o.sort, pageNo - 1, o.dir);
    document.getElementById('pNext').onclick = () => go(q, o.sort, pageNo + 1, o.dir);
    main.querySelectorAll('[data-view]').forEach((b) => { b.onclick = () => { state.gen += 1; const mine = state.gen; playerProfile(b.dataset.view, 'UTC').catch((e) => { if (mine === state.gen) fail(e); }); }; });
  }

  async function playerProfile(username, tz = 'UTC') {
    const gen = state.gen;
    const o = await api(`/api/admin/players/profile?username=${encodeURIComponent(username)}`);
    if (gen !== state.gen) return;
    if (!o.player) { main.innerHTML = '<p class="ad-muted">No registered player with that username.</p><button class="ad-btn" id="pBack">Back to players</button>'; document.getElementById('pBack').onclick = () => { state.gen += 1; players().catch(fail); }; return; }
    const p = o.player; const t = o.totals; const pg = o.progress;
    const draw = (zone) => {
    o.zone = zone;
    const tile = (n, l) => `<div class="ad-card"><b>${esc(n)}</b><small>${esc(l)}</small></div>`;
    const zoneButtons = ZONES.map(([z, n]) => `<button class="ad-btn ${z === o.zone ? 'primary' : ''}" data-zone="${z}" aria-pressed="${z === o.zone}">${n}</button>`).join('');
    const perGame = o.perGame.map((g) => `<tr><td data-l="Game">${esc(gname(g.gameId))}</td><td data-l="Games">${g.games}</td><td data-l="Wins">${g.wins}</td><td data-l="Win rate">${pctText(g.wins, g.rated - g.draws)}</td><td data-l="Drawn">${g.draws}</td><td data-l="Left early">${g.leftEarly}</td><td data-l="Played">${mins(g.minutes)}</td></tr>`).join('');
    const recent = o.recent.map((r) => `<tr><td data-l="When">${esc(when(r.at))}</td><td data-l="Game">${esc(gname(r.gameId))}</td><td data-l="Seats">${r.seats}</td><td data-l="Result">${r.leftEarly ? 'left early' : r.unknown ? 'result not recorded' : r.unscored ? 'solo run, no result' : r.draw ? 'draw' : r.won ? 'won' : 'lost'}</td><td data-l="Length">${mins(r.minutes)}</td></tr>`).join('');
    main.innerHTML = `<div class="ad-row"><button class="ad-btn" id="pBack">Back to players</button></div>
      <h2>${esc(p.displayName)} <small class="ad-muted">@${esc(p.username)}</small></h2>
      <p class="ad-muted">${p.country ? esc(countryName(p.country)) + ' · ' : ''}Role: ${esc(p.role)} · ${p.verified ? 'verified' : 'not verified'} · Joined ${esc(when(p.joinedAt))} · Last seen ${esc(when(p.lastSeenAt))}${p.suspended ? ' · <b>suspended</b>' : ''}</p>
      <div class="ad-grid">${tile(t.games, 'games played')}${tile(t.wins, 'wins')}${tile(pctText(t.wins, t.rated - t.draws), 'win rate (draws left out)')}${tile(t.draws, 'draws')}${tile(pctText(t.leftEarly, t.games), 'games left early')}${tile(mins(t.minutes), 'time played')}${tile(t.activeDays, 'days played')}</div>
      <p class="ad-muted">First game ${esc(when(t.firstGameAt))} · latest game ${esc(when(t.lastGameAt))}</p>
      <h3>Progress</h3><div class="ad-grid">${tile(pg.level, 'overall level')}${tile(pg.xp, 'Player Progress XP (time only)')}${tile(pg.penalisedLeaves, 'penalised leaves')}</div>
      <p class="ad-muted">Player Progress is 1 XP per full minute of play and sets the level.</p>
      <h3>When this player plays</h3><div class="ad-row" role="group" aria-label="Time zone" style="margin-bottom:8px">${zoneButtons}</div>${hourColumns(o.hourly, o.zone)}
      <h3>By game</h3>${o.perGame.length ? `<table class="ad-t stack"><thead><tr><th>Game</th><th>Games</th><th>Wins</th><th>Win rate</th><th>Drawn</th><th>Left early</th><th>Played</th></tr></thead><tbody>${perGame}</tbody></table>` : '<p class="ad-muted">No finished games yet.</p>'}
      <h3>Latest games</h3>${o.recent.length ? `<table class="ad-t stack"><thead><tr><th>When</th><th>Game</th><th>Seats</th><th>Result</th><th>Length</th></tr></thead><tbody>${recent}</tbody></table>` : '<p class="ad-muted">No finished games yet.</p>'}
      <p class="ad-muted">Opening this profile was recorded in the audit log. No e-mail address, network address or chat message is shown.</p>`;
    document.getElementById('pBack').onclick = () => { state.gen += 1; const mine = state.gen; players().catch((e) => { if (mine === state.gen) fail(e); }); };
    main.querySelectorAll('[data-zone]').forEach((b) => { b.onclick = () => draw(b.dataset.zone); });
    };
    draw(tz);
  }

  // ---------------------------------------------------------------- logs
  /** Recent lines of this process: already redacted by lib/log.js, never shown raw beyond what the server kept. */
  async function logs(filters = {}) {
    busyMain();
    const gen = state.gen;
    const f = { level: filters.level || '', component: filters.component || '', event: filters.event || '' };
    const o = await api(`/api/admin/logs?${new URLSearchParams({ ...f, limit: '100' }).toString()}`);
    if (gen !== state.gen) return; // the admin has switched tabs since this was asked
    const newestFirst = (o.items || []).slice().sort((x, y) => (Date.parse(y.time) || 0) - (Date.parse(x.time) || 0));
    const rows = newestFirst.map((e) => {
      const { time, level, component, event, ...rest } = e;
      const details = JSON.stringify(rest).slice(0, 300);
      return `<tr><td data-l="Time">${esc(when(time))}</td><td data-l="Level"><span class="ad-pill ${level === 'error' ? 'danger' : level === 'warn' ? 'warn' : ''}">${esc(level)}</span></td><td data-l="Component">${esc(component)}</td><td data-l="Event">${esc(event)}</td><td data-l="Details"><code>${esc(details === '{}' ? '' : details)}</code></td></tr>`;
    }).join('');
    main.innerHTML = `<h2>Logs <small class="ad-muted">${o.items.length} shown, ${o.held} held</small></h2>
      <form class="ad-search ad-row" id="lFilter">
        <select name="level" aria-label="Level"><option value="">Any level</option>${['info', 'warn', 'error'].map((v) => `<option value="${v}" ${f.level === v ? 'selected' : ''}>${v}</option>`).join('')}</select>
        <input name="component" value="${esc(f.component)}" placeholder="Component, e.g. db" maxlength="60" aria-label="Component">
        <input name="event" value="${esc(f.event)}" placeholder="Event contains, e.g. pool" maxlength="60" aria-label="Event" style="flex:1">
        <button class="ad-btn primary">Filter</button>
      </form>
      <p class="ad-muted">Recent lines of this server since its last restart, secrets masked. Buffer capacity ${esc(o.capacity)}; ${esc(o.dropped)} older lines dropped. Render's log view keeps the full history.</p>
      <div class="ad-scroll"><table class="ad-t stack" data-paged><thead><tr><th>Time</th><th>Level</th><th>Component</th><th>Event</th><th>Details</th></tr></thead><tbody>${rows || '<tr><td colspan="5" class="ad-muted">No lines match.</td></tr>'}</tbody></table></div>`;
    document.getElementById('lFilter').onsubmit = (e) => {
      e.preventDefault();
      const d = new FormData(e.target);
      state.gen += 1; // a newer filter makes every older answer out of date, including its error
      const mine = state.gen;
      // through the Logs view, so the Render history panel is drawn again with it (logs() replaces the whole tab)
      views.logs({ level: d.get('level'), component: d.get('component'), event: d.get('event') }).catch((err) => { if (mine === state.gen) fail(err); });
    };
  }

  // ---------------------------------------------------------------- users
  // each search, filter or page change gets a number: only the newest request may draw the list or report an error
  let usersSeq = 0;
  async function users(q = '', page = 1, stale = 0, sort = '', dir = '') {
    busyMain();
    const gen = state.gen;
    const req = ++usersSeq;
    state.usersSel = { q, page, stale, sort, dir }; // the last selection asked for: what a refresh after an action reloads
    let o;
    try {
      o = await api(`/api/admin/users?q=${encodeURIComponent(q)}&page=${page}${stale ? '&stale=' + encodeURIComponent(stale) : ''}${sort ? `&sort=${encodeURIComponent(sort)}${dir ? `&dir=${encodeURIComponent(dir)}` : ''}` : ''}`);
    } catch (e) {
      if (req !== usersSeq) return; // a newer request has replaced this one
      throw e;
    }
    if (gen !== state.gen || req !== usersSeq) return; // the admin has switched tabs, or asked for something newer, since this was asked
    if (o.page) page = o.page; // the server answers with the last page that exists when this one has gone past the end
    state.usersSel = { q, page, stale, sort: o.sort || sort, dir: o.dir || dir };
    const owner = state.me.isOwner;
    // column headers: the server sorts the whole list, so a click asks for page 1 in the new order
    const uHead = (key, label) => {
      const active = (o.sort || sort) === key;
      const aria = active ? ((o.dir || dir) === 'asc' ? 'ascending' : 'descending') : 'none';
      const arrow = active ? (aria === 'ascending' ? ' ▲' : ' ▼') : '';
      return `<th aria-sort="${aria}"><button type="button" class="ad-sortbtn" data-ucol="${key}">${label}${arrow}</button></th>`;
    };
    const uHeaders = uHead('name', 'Player') + uHead('role', 'Role') + uHead('verified', 'Verified') + uHead('joined', 'Joined') + uHead('seen', 'Last seen');
    const rows = o.users.map((u) => {
      const staff = u.role !== 'user';
      const acts = [];
      if (owner && (u.role === 'user' || u.role === 'admin')) acts.push(`<button class="ad-btn" data-so="${esc(u.id)}">Sign out</button>`); // owner only (Stage 20.8)
      if (owner && u.role === 'user' && !u.is_anonymous) acts.push(u.suspended_at
        ? `<button class="ad-btn" data-unsusp="${esc(u.id)}">Lift suspension</button>`
        : `<button class="ad-btn danger" data-susp="${esc(u.id)}">Suspend</button>`);
      if (!u.verified && !u.is_anonymous && (u.role === 'user' || (u.role === 'admin' && owner))) acts.push(`<button class="ad-btn" data-rv="${esc(u.id)}">Resend verification</button>`);
      if (owner && u.role === 'user' && !u.is_anonymous) acts.push(`<button class="ad-btn danger" data-del="${esc(u.id)}" data-name="${esc(u.username)}">Delete</button>`);
      if (owner && u.role === 'user' && !u.is_anonymous) acts.push(`<button class="ad-btn" data-role="admin" data-id="${esc(u.id)}">Make admin</button>`);
      if (owner && u.role === 'admin') acts.push(`<button class="ad-btn danger" data-role="user" data-id="${esc(u.id)}">Remove admin</button>`);
      return `<tr><td data-l="Player"><b>${esc(u.display_name)}</b><br><small class="ad-muted">${u.username ? '@' + esc(u.username) : 'guest'}${u.country ? ' · ' + esc(countryName(u.country)) : ''}</small></td><td data-l="Role"><span class="ad-pill ${esc(u.role)}">${esc(u.role)}</span>${u.suspended_at ? ' <span class="ad-pill danger">suspended</span>' : ''}</td><td data-l="Verified">${u.verified ? 'yes' : 'no'}</td><td data-l="Joined">${esc(when(u.created_at))}</td><td data-l="Last seen">${esc(when(u.last_seen_at))}</td><td data-l="">${staff && !owner ? '' : `<div class="ad-row">${acts.join('')}</div>`}</td></tr>`;
    }).join('');
    const pages = Math.max(1, Math.ceil(o.total / o.pageSize));
    main.innerHTML = `<h2>Accounts <small class="ad-muted">${o.total}</small></h2>
      <form class="ad-search ad-row" id="uSearch"><input name="q" value="${esc(q)}" placeholder="Search name or username" maxlength="40" aria-label="Search users" style="flex:1"><select name="stale" aria-label="Activity filter"><option value="0"${!stale ? ' selected' : ''}>All accounts</option>${[30, 60, 90, 180].map((d) => `<option value="${d}"${Number(stale) === d ? ' selected' : ''}>Not seen for ${d}+ days</option>`).join('')}</select><button class="ad-btn primary">Search</button></form>
      <form class="ad-search ad-row" id="lookupForm"><input name="username" placeholder="Exact username for lookup" maxlength="24" aria-label="Look up a username" style="flex:1"><button class="ad-btn">Look up</button></form>
      <div id="lookupOut" aria-live="polite"></div>
      <p id="uMsg" class="ad-msg" role="status"></p>
      <div class="ad-scroll"><table class="ad-t stack" data-paged><thead><tr>${uHeaders}<th></th></tr></thead><tbody>${rows || '<tr><td colspan="6" class="ad-muted">No players found.</td></tr>'}</tbody></table></div>
      <div class="ad-row" style="margin-top:12px"><button class="ad-btn" id="uPrev" ${page <= 1 ? 'disabled' : ''}>Previous</button><span class="ad-muted">Page ${page} of ${pages}</span><button class="ad-btn" id="uNext" ${page >= pages ? 'disabled' : ''}>Next</button></div>
      <p class="ad-muted">E-mail addresses are never shown here. ${owner ? 'As the owner you manage admin roles; the owner role itself cannot be changed.' : 'Only the owner can manage admin roles.'}</p>`;
    document.getElementById('uSearch').onsubmit = (e) => { e.preventDefault(); { const d = new FormData(e.target); const cur = state.usersSel || {}; users(d.get('q'), 1, Number(d.get('stale')) || 0, cur.sort || '', cur.dir || '').catch(fail); } };
    // Refreshes the list the admin is looking at now (their latest search or filter), not the one this view was drawn with
    const reloadUsers = () => {
      const sel = state.usersSel || { q, page, stale };
      return users(sel.q, sel.page, sel.stale, sel.sort || '', sel.dir || '');
    };
    main.querySelectorAll('[data-ucol]').forEach((b) => { b.onclick = () => { const k = b.dataset.ucol; const cur = state.usersSel || {}; const flip = k === (cur.sort || '') ? (cur.dir === 'asc' ? 'desc' : 'asc') : ''; users(q, 1, stale, k, flip).catch(fail); }; });
    document.getElementById('uPrev').onclick = () => users(q, page - 1, stale, o.sort || sort, o.dir || dir).catch(fail);
    document.getElementById('lookupForm').onsubmit = async (e) => {
      e.preventDefault();
      const name = String(new FormData(e.target).get('username') || '').trim().toLowerCase();
      const out = document.getElementById('lookupOut');
      if (!name) return;
      const seq = ++lookupSeq;
      try {
        const r = await api('/api/admin/users/lookup?username=' + encodeURIComponent(name));
        if (seq !== lookupSeq) return; // a later lookup has been asked for: this answer is out of date
        if (!r.user) { out.innerHTML = '<p class="ad-muted">No account with that username.</p>'; return; }
        const x = r.user;
        out.innerHTML = `<div class="ad-card"><b>${esc(x.display_name)}</b> <small class="ad-muted">@${esc(x.username)}</small>
          <p>Country: ${x.country ? esc(countryName(x.country)) : 'not set'} · Role: ${esc(x.role)} · Verified: ${x.verified ? 'yes' : 'no'} · Joined ${esc(when(x.created_at))} · Last seen ${esc(when(x.last_seen_at))}</p>
          <p>Active sessions: ${x.active_sessions}${x.suspended_at ? ` · <b>Suspended</b> since ${esc(when(x.suspended_at))}${x.suspended_reason ? ': ' + esc(x.suspended_reason) : ''}` : ''}</p></div>`;
      } catch (err) { if (seq === lookupSeq) out.innerHTML = `<p class="ad-msg err">${esc(err.message)}</p>`; }
    };
    let lookupSeq = 0;
    document.getElementById('uNext').onclick = () => users(q, page + 1, stale, o.sort || sort, o.dir || dir).catch(fail);
    main.querySelectorAll('[data-rv]').forEach((b) => { b.onclick = async () => { if (!confirm('Send this player a new verification e-mail?')) return; try { await api('/api/admin/users/resend-verification', { playerId: b.dataset.rv }); say('uMsg', 'Verification e-mail sent.', 'ok'); } catch (e) { say('uMsg', e.message, 'err'); } }; });
    main.querySelectorAll('[data-susp]').forEach((b) => { b.onclick = async () => {
      const reason = prompt('Reason for the suspension. The player sees it when signing in. It is also kept in the audit log, and staff with lookup access can see it:', '');
      if (reason === null) return;
      if (!confirm('Suspend this account? Its sessions end now and it cannot sign in until the suspension is lifted.')) return;
      try { await api('/api/admin/users/suspend', { playerId: b.dataset.susp, reason }); await reloadUsers(); say('uMsg', 'Account suspended.', 'ok'); } catch (e) { say('uMsg', e.message, 'err'); }
    }; });
    main.querySelectorAll('[data-del]').forEach((b) => { b.onclick = async () => {
      const name = b.dataset.name;
      const typed = prompt(`Permanently delete @${name}? This cannot be undone. Their finished games stay, shown as "Deleted player"; their login, sessions and friends go.\n\nType the username to confirm:`, '');
      if (typed === null) return;
      try { await api('/api/admin/users/delete', { playerId: b.dataset.del, confirm: typed }); await reloadUsers(); say('uMsg', `@${name} was deleted.`, 'ok'); } catch (e) { say('uMsg', e.message, 'err'); }
    }; });
    main.querySelectorAll('[data-unsusp]').forEach((b) => { b.onclick = async () => {
      if (!confirm('Lift the suspension? The player can sign in again (old sessions stay ended).')) return;
      try { await api('/api/admin/users/unsuspend', { playerId: b.dataset.unsusp }); await reloadUsers(); say('uMsg', 'Suspension lifted.', 'ok'); } catch (e) { say('uMsg', e.message, 'err'); }
    }; });
    main.querySelectorAll('[data-so]').forEach((b) => { b.onclick = async () => { if (!confirm('Sign this player out of every device?')) return; try { const r = await api('/api/admin/users/sign-out', { playerId: b.dataset.so }); say('uMsg', `Signed out (${r.revoked} session${r.revoked === 1 ? '' : 's'}).`, 'ok'); } catch (e) { say('uMsg', e.message, 'err'); } }; });
    main.querySelectorAll('[data-role]').forEach((b) => { b.onclick = async () => { if (!confirm(b.dataset.role === 'admin' ? 'Give this player admin access?' : 'Remove admin access from this player?')) return; try { await api('/api/admin/roles', { playerId: b.dataset.id, role: b.dataset.role }); await reloadUsers(); say('uMsg', 'Role updated.', 'ok'); } catch (e) { say('uMsg', e.message, 'err'); } }; });
  }

  // ---------------------------------------------------------------- feedback
  async function feedback(status = '', page = 1) {
    busyMain();
    const gen = state.gen;
    const o = await api(`/api/admin/feedback?status=${encodeURIComponent(status)}&page=${page}`);
    if (gen !== state.gen) return; // the admin has switched tabs since this was asked
    const items = o.items.map((f) => `<div class="ad-card"><div class="ad-row"><span class="ad-pill">${esc(f.category)}</span><span class="ad-pill ${f.status === 'new' ? 'warn' : ''}">${esc(f.status)}</span><small class="ad-muted">${esc(when(f.created_at))} · ${f.username ? '@' + esc(f.username) : 'guest'}</small></div><p style="white-space:pre-wrap;margin:8px 0">${esc(f.message)}</p><div class="ad-row">${['new', 'read', 'resolved'].filter((s) => s !== f.status).map((s) => `<button class="ad-btn" data-fid="${esc(f.id)}" data-st="${s}">Mark ${s}</button>`).join('')}</div></div>`).join('');
    main.innerHTML = `<h2>Feedback <small class="ad-muted">${o.total}</small></h2>
      <div class="ad-row" style="margin-bottom:12px">${['', 'new', 'read', 'resolved'].map((s) => `<button class="ad-btn ${s === status ? 'primary' : ''}" data-f="${s}">${s || 'All'}</button>`).join('')}</div>
      <p id="fMsg" class="ad-msg" role="status"></p><div class="ad-list">${items || '<p class="ad-muted">Nothing here.</p>'}</div>
      <div class="ad-row" style="margin-top:12px"><button class="ad-btn" id="fPrev" ${page <= 1 ? 'disabled' : ''}>Previous</button><span class="ad-muted">Page ${page}</span><button class="ad-btn" id="fNext" ${page * o.pageSize >= o.total ? 'disabled' : ''}>Next</button></div>`;
    main.querySelectorAll('[data-f]').forEach((b) => { b.onclick = () => feedback(b.dataset.f, 1).catch(fail); });
    document.getElementById('fPrev').onclick = () => feedback(status, page - 1).catch(fail);
    document.getElementById('fNext').onclick = () => feedback(status, page + 1).catch(fail);
    main.querySelectorAll('[data-fid]').forEach((b) => { b.onclick = async () => { try { await api('/api/admin/feedback/status', { id: b.dataset.fid, status: b.dataset.st }); await feedback(status, page); } catch (e) { say('fMsg', e.message, 'err'); } }; });
  }

  // ---------------------------------------------------------------- games (counts and averages only)
  // After a save the tab is read again. The switches stay on screen with their draft: a slow read shows a marker (so the
  // watchdog can offer Retry), and a failed read keeps the controls and the save error instead of replacing the view.
  const redrawGames = () => {
    state.gen += 1;
    const gen = state.gen;
    main.insertAdjacentHTML('afterbegin', LOADING);
    return renderView('games', () => gamesTab(state.gamesDays || 30, true).catch((e) => {
      if (e && e.name === 'AbortError') return;
      if (gen !== state.gen || !main.querySelector('#gameSwitches')) throw e;
      main.querySelector('[data-loading]')?.remove();
      const saveStatus = gameSaveError || gameSaveNote;
      gameSaveError = `The games could not be refreshed (${e.message}). ${saveStatus || 'Your changes are still here.'}`;
      paintGameSwitches();
    }));
  };
  async function gamesTab(days = 30, refreshing = false) {
    state.gamesDays = days; // the range on screen, so a redraw after a save keeps it
    const gen = state.gen;
    const o = await api(`/api/admin/games?days=${days}`);
    if (gen !== state.gen) return; // the admin has switched tabs since this was asked
    // Keep the existing switches until both refresh reads succeed.
    const switches = refreshing && state.me.isOwner ? await api('/api/admin/game-flags') : null;
    if (gen !== state.gen) return;
    const rows = o.games.map((g) => `<tr><td data-l="Game">${esc(gname(g.gameId))}</td><td data-l="Finished">${g.finished}</td><td data-l="Last 7 days">${g.finished7d}</td><td data-l="Signed-in players">${g.signedInPlayers}</td><td data-l="Player-games">${g.playerGames}</td><td data-l="Avg minutes each">${g.avgMinutes}</td><td data-l="Penalised leaves">${g.penalisedLeaves}</td><td data-l="Penalised leave rate">${pctText(g.penalisedLeaves, g.playerGames)}</td><td data-l="Left, no penalty">${g.leftWithoutPenalty}</td></tr>`).join('');
    main.innerHTML = `<h2>Games <small class="ad-muted">last ${rangeLabel(o.days)}</small></h2>
      <div class="ad-row" role="group" aria-label="Range" style="margin-bottom:12px">${RANGES.map((d) => `<button class="ad-btn ${d === o.days ? 'primary' : ''}" data-gd="${d}" aria-pressed="${d === o.days}">${rangeLabel(d)}</button>`).join('')}</div>
      ${o.games.length ? `<div class="ad-scroll"><table class="ad-t stack"><thead><tr><th>Game</th><th>Finished</th><th>Last 7 days</th><th>Signed-in players</th><th>Player-games</th><th>Avg minutes each</th><th>Penalised leaves</th><th>Penalised leave rate</th><th>Left, no penalty</th></tr></thead><tbody>${rows}</tbody></table></div>` : '<p class="ad-muted">No finished games in this range.</p>'}
      <p class="ad-muted">Counts and averages only; no player is named. A penalised leave is leaving while others were still playing. Guests count as player-games but not as signed-in players.</p>`;
    main.querySelectorAll('[data-gd]').forEach((b) => { b.onclick = () => { state.gen += 1; renderView('games', () => gamesTab(Number(b.dataset.gd))); }; });
    main.insertAdjacentHTML('beforeend', `<div id="tablesSection"><h3 style="margin-top:24px">Tables hosted</h3>
      <p class="ad-muted">Every table that finished in the last 24 months, newest first. Older tables are removed under the retention period, so this list is not a full history. Players are not named.</p>
      <div id="tablesList"></div>
      <p><button class="ad-btn" id="tablesMore" hidden>Load older tables</button></p></div>`);
    loadTables(gen, null).catch(() => {}); // not awaited: owner game switches must not wait for the table history
    featuresSection(gen).catch(() => {}); // not awaited: the game switches below do not wait for it
    wordsSection(gen).catch(() => {}); // not awaited either
    if (gen !== state.gen) return;
    if (state.me.isOwner) await gameSwitches(switches);
  }

  // Name Place Animal Thing: words tables approved that the game does not know. Adding one makes it count everywhere at once.
  async function wordsSection(gen) {
    const box = document.createElement('section');
    box.id = 'wordsSection';
    const draw = (o, note = '') => {
      const btn = (w, status, text, primary) => `<button class="ad-btn ${primary ? 'primary' : ''}" data-word="${esc(w.word)}" data-box="${esc(w.box)}" data-status="${status}" aria-label="${text}: ${esc(w.shown)}, ${esc(w.boxName)}">${text}</button>`;
      box.innerHTML = `<h3 style="margin-top:24px">Words for ${esc(gname('placeanimal'))}</h3>
        <p class="ad-muted">Words that tables approved but the game does not know yet, the most approved first. Add one and it counts for everybody from now on. Nobody who wrote it or voted is stored.</p>
        <div class="ad-msg" id="wordsMsg" role="status">${esc(note)}</div>
        ${o.open.length ? `<div class="ad-scroll"><table class="ad-t stack"><thead><tr><th>Word</th><th>Box</th><th>Approved</th><th>Turned down</th><th></th></tr></thead><tbody>${o.open.map((w) => `<tr><td data-l="Word"><b>${esc(w.shown)}</b></td><td data-l="Box">${esc(w.boxName)}</td><td data-l="Approved">${w.approved}</td><td data-l="Turned down">${w.refused}</td><td data-l=""><span class="ad-row">${btn(w, 'in', 'Add', true)}${btn(w, 'out', 'No')}</span></td></tr>`).join('')}</tbody></table></div>` : '<p>No words are waiting.</p>'}
        ${o.added.length ? `<details class="ad-more"><summary>Added words (${o.added.length})</summary><p class="ad-row">${o.added.map((w) => btn(w, 'out', `Remove ${esc(w.shown)}`)).join('')}</p></details>` : ''}`;
    };
    let o;
    try { o = await api('/api/admin/words'); } catch (e) { if (e.name === 'AbortError' || gen !== state.gen) return; box.innerHTML = `<h3 style="margin-top:24px">Words for ${esc(gname('placeanimal'))}</h3><div class="ad-msg err">${esc(e.message)}</div>`; main.appendChild(box); return; }
    if (gen !== state.gen) return;
    draw(o); main.appendChild(box);
    box.onclick = async (e) => {
      const b = e.target.closest('button[data-word]'); if (!b) return;
      b.disabled = true;
      try { draw(await api('/api/admin/words', { box: b.dataset.box, word: b.dataset.word, status: b.dataset.status }, false, true), 'Saved.'); } catch (err) { b.disabled = false; say('wordsMsg', err.message, 'err'); }
    };
  }

  // Shop and badges: what coins are earned for, what sells, what is worn, which badges are reached. Totals only.
  const KIND_NAMES = { hat: 'Hat', outfit: 'Outfit', move: 'Move', colour: 'Table theme', top: 'Tabletop', back: 'Card back', dice: 'Dice', pawn: 'Pawns', cheer: 'Win celebration', char: 'Special character' };
  /** What the Shop and Home change by themselves: today's game, this week's offer, this month, and what goes on sale next. */
  const autoHTML = (a) => (a ? `<h3>Running by itself</h3>
        <div class="ad-grid">${[[gname(a.gameDay) || '—', 'game of the day'], [a.weekly.name, `offer until ${a.weekly.until.slice(0, 10)}, ${a.weekly.price} instead of ${a.weekly.was}`], [a.season.name, 'theme of the month']].map(([n, l]) => `<div class="ad-card ad-word"><b>${esc(n)}</b><small>${esc(l)}</small></div>`).join('')}</div>
        <details class="ad-more"><summary>Goes on sale later (${a.arriving.length})</summary><div class="ad-scroll"><table class="ad-t stack"><thead><tr><th>Day</th><th>Item</th><th>Kind</th><th>Price</th></tr></thead><tbody>${a.arriving.map((i) => `<tr><td data-l="Day">${esc(i.from)}</td><td data-l="Item">${esc(i.name)}</td><td data-l="Kind">${KIND_NAMES[i.kind] || esc(i.kind)}</td><td data-l="Price">${i.price}</td></tr>`).join('') || '<tr><td colspan="4">Nothing is planned.</td></tr>'}</tbody></table></div></details>` : '');
  async function shopTab(days = 30, kind = '') {
    const gen = state.gen;
    const o = await api(`/api/admin/economy?days=${days}`);
    if (gen !== state.gen) return;
    const num = (n) => Number(n).toLocaleString('en-GB');
    const tile = (n, l) => `<div class="ad-card"><b>${esc(num(n))}</b><small>${esc(l)}</small></div>`;
    const earned = o.earned.games + o.earned.firstWin + o.earned.badges + (o.earned.teams || 0) + (o.earned.invites || 0);
    const draw = (k) => {
      const items = o.items.filter((i) => !k || i.kind === k);
      const unsold = items.filter((i) => !i.total);
      main.innerHTML = `<h2>Shop &amp; badges <small class="ad-muted">last ${rangeLabel(o.days)}</small></h2>
        <div class="ad-row" role="group" aria-label="Range" style="margin-bottom:12px">${RANGES.map((d) => `<button class="ad-btn ${d === o.days ? 'primary' : ''}" data-sd="${d}" aria-pressed="${d === o.days}">${rangeLabel(d)}</button>`).join('')}</div>
        <div class="ad-grid">${tile(earned, 'coins earned')}${tile(o.spent, 'coins spent')}${tile(o.buyers, 'players who bought something')}${tile(o.held.coins, 'coins held now, all players')}${tile(o.held.players, 'players with coins')}</div>
        ${autoHTML(o.auto)}
        <h3>Where coins come from</h3>${bars([{ name: 'Finished games and wins', total: o.earned.games }, { name: 'First win of the day', total: o.earned.firstWin }, { name: 'Badges', total: o.earned.badges }, { name: 'Weekly table challenge', total: o.earned.teams || 0 }, { name: 'Friend invites', total: o.earned.invites || 0 }].filter((r) => r.total), 'No coins were earned in this range.')}
        <h3>What sells</h3>
        <div class="ad-row" style="margin-bottom:12px"><label>Kind <select id="shopKind"><option value="">Everything</option>${Object.entries(KIND_NAMES).map(([id, n]) => `<option value="${id}"${id === k ? ' selected' : ''}>${n}</option>`).join('')}</select></label></div>
        <div class="ad-scroll"><table class="ad-t stack"><thead><tr><th>Item</th><th>Kind</th><th>Price</th><th>Sold in range</th><th>Coins in range</th><th>Sold in all</th><th>Worn now</th></tr></thead><tbody>${items.filter((i) => i.total).map((i) => `<tr><td data-l="Item">${esc(i.name)}</td><td data-l="Kind">${KIND_NAMES[i.kind] || esc(i.kind)}</td><td data-l="Price">${i.price}</td><td data-l="Sold in range">${i.sold}</td><td data-l="Coins in range">${num(i.coins)}</td><td data-l="Sold in all">${i.total}</td><td data-l="Worn now">${i.worn}</td></tr>`).join('') || '<tr><td colspan="7">Nothing has been sold yet.</td></tr>'}</tbody></table></div>
        ${unsold.length ? `<p class="ad-muted"><b>Never bought (${unsold.length}):</b> ${unsold.map((i) => esc(i.name)).join(', ')}.</p>` : ''}
        <h3>Badges</h3><p class="ad-muted">Players who have been paid for each badge. A badge is paid when its owner next opens the Shop or finishes a game.</p>
        ${bars(o.badges.filter((b) => b.players).map((b) => ({ name: b.name, total: b.players })), 'No badge has been paid yet.')}
        ${o.badges.some((b) => !b.players) ? `<p class="ad-muted"><b>Not reached yet:</b> ${o.badges.filter((b) => !b.players).map((b) => esc(`${b.name} (${b.text})`)).join(', ')}.</p>` : ''}
        <p class="ad-muted">Totals only; no player is named. Guests cannot earn or spend coins.</p>`;
      main.querySelectorAll('[data-sd]').forEach((b) => { b.onclick = () => { state.gen += 1; renderView('shop', () => shopTab(Number(b.dataset.sd), k)); }; });
      const pick = document.getElementById('shopKind');
      pick.onchange = () => { draw(pick.value); document.getElementById('shopKind').focus(); };
    };
    draw(kind);
  }

  // Site features (owner and admins): switches that apply to every game. Off is the default, and the server decides.
  async function featuresSection(gen) {
    let o;
    let slow = null;
    try {
      // a request that never answers shows the retry box, not a blank page (the timer is cleared once the request settles)
      o = await Promise.race([api('/api/admin/site-switches'), new Promise((_, reject) => { slow = setTimeout(() => reject(new Error('the server took too long to answer')), 8000); })]);
    } catch (e) {
      clearTimeout(slow);
      if (gen !== state.gen) return;
      const box = document.createElement('section');
      box.id = 'featuresSection';
      box.innerHTML = `<h3 style="margin-top:24px">Site features</h3><div class="ad-msg err" role="alert">Site features could not be loaded: ${esc(e.message || 'try again')}.</div><p><button class="ad-btn" id="featuresRetry">Try again</button></p>`;
      main.appendChild(box);
      box.querySelector('#featuresRetry').onclick = () => { box.remove(); featuresSection(gen).catch(() => {}); };
      return;
    }
    clearTimeout(slow);
    if (gen !== state.gen) return;
    const rows = o.switches.map((f) => `<tr>
        <td data-l="Feature"><b>${esc(f.label)}</b><div class="ad-muted">${esc(f.hint)}</div></td>
        <td data-l="On"><label class="ad-row"><input type="checkbox" data-sw="${esc(f.key)}" ${f.enabled ? 'checked' : ''} aria-label="${esc(f.label)}"> <span>${f.enabled ? 'On' : 'Off'}</span></label></td>
        <td data-l="Last changed">${esc(f.updatedAt ? when(f.updatedAt) : 'Never changed')}</td></tr>`).join('');
    const sec = document.createElement('section');
    sec.id = 'featuresSection';
    sec.innerHTML = `<h3 style="margin-top:24px">Site features</h3>
      <p class="ad-muted">These apply to every game. Voice is off until you turn it on: nobody can join voice before then, and then each table owner decides for their own table. Friends, table invitations, table chat, ratings and the feedback form are on by default; switch one off to pause it for everyone. Nothing is deleted, and it comes back when switched on.</p>
      <div id="swMsg" class="ad-msg" role="status"></div>
      <div class="ad-scroll"><table class="ad-t stack"><thead><tr><th>Feature</th><th>On</th><th>Last changed</th></tr></thead><tbody>${rows}</tbody></table></div>`;
    main.appendChild(sec);
    // The WhatsApp Community link: shown on the home page; empty hides it. The server accepts only chat.whatsapp.com or wa.me.
    const community = document.createElement('section');
    community.id = 'communityLinkSection';
    community.innerHTML = `<h3 style="margin-top:24px">WhatsApp Community link</h3>
      <p class="ad-muted">Shown on the home page. Leave it empty to hide it. Only https links to chat.whatsapp.com or wa.me are accepted.</p>
      <form id="communityForm" class="ad-row" style="gap:8px;flex-wrap:wrap"><label for="communityUrl" class="ad-muted">Link</label><input id="communityUrl" type="url" maxlength="200" placeholder="https://chat.whatsapp.com/…" style="min-width:min(100%,360px)"><button class="ad-btn" type="submit">Save</button></form>
      <div id="communityMsg" class="ad-msg" role="status"></div>`;
    main.appendChild(community);
    // The Instagram link: the same form and rules as the WhatsApp link above. The server accepts only an instagram.com profile.
    const insta = document.createElement('section');
    insta.id = 'instagramLinkSection';
    insta.innerHTML = `<h3 style="margin-top:24px">Instagram link</h3>
      <p class="ad-muted">Shown in the community card on the home page and in Public chat. Leave it empty to hide it. Only https links to an instagram.com profile are accepted.</p>
      <form id="instagramForm" class="ad-row" style="gap:8px;flex-wrap:wrap"><label for="instagramUrl" class="ad-muted">Link</label><input id="instagramUrl" type="url" maxlength="200" placeholder="https://www.instagram.com/your_name/" style="min-width:min(100%,360px)"><button class="ad-btn" type="submit">Save</button></form>
      <div id="instagramMsg" class="ad-msg" role="status"></div>`;
    main.appendChild(insta);
    const instaInput = insta.querySelector('#instagramUrl');
    api('/api/admin/instagram-link').then((r) => { if (instaInput.isConnected) instaInput.value = r.url || ''; }).catch((e) => say('instagramMsg', e.message, 'err'));
    insta.querySelector('#instagramForm').onsubmit = async (ev) => {
      ev.preventDefault();
      try {
        const r = await api('/api/admin/instagram-link', { url: instaInput.value });
        instaInput.value = r.url || '';
        say('instagramMsg', r.url ? 'Saved. The link now shows in the community card.' : 'Saved. The link is hidden.', 'ok');
      } catch (e) { say('instagramMsg', e.message, 'err'); }
    };
    const communityInput = community.querySelector('#communityUrl');
    api('/api/admin/community-link').then((r) => { if (communityInput.isConnected) communityInput.value = r.url || ''; }).catch((e) => say('communityMsg', e.message, 'err'));
    community.querySelector('#communityForm').onsubmit = async (ev) => {
      ev.preventDefault();
      try {
        const r = await api('/api/admin/community-link', { url: communityInput.value });
        communityInput.value = r.url || '';
        say('communityMsg', r.url ? 'Saved. The link now shows on the home page.' : 'Saved. The link is hidden.', 'ok');
      } catch (e) { say('communityMsg', e.message, 'err'); }
    };
    sec.querySelectorAll('input[data-sw]').forEach((box) => {
      box.onchange = async () => {
        const want = box.checked;
        box.disabled = true;
        try {
          await api('/api/admin/site-switches', { feature: box.dataset.sw, enabled: want });
          // the view may have been replaced while the save was in flight: only the section still on screen is updated
          if (box.isConnected) { box.closest('label').querySelector('span').textContent = want ? 'On' : 'Off'; say('swMsg', 'Saved. Players see the change at once; voice is cleared everywhere when it is turned off.', 'ok'); }
        } catch (e) { if (box.isConnected) { box.checked = !want; say('swMsg', e.message, 'err'); } }
        finally { box.disabled = false; }
      };
    });
  }

  // one page of tables hosted; the next page is asked for with the cursor the server gave (the list keeps growing down the page)
  async function loadTables(gen, before) {
    const list = main.querySelector('#tablesList');
    const more = main.querySelector('#tablesMore');
    if (!list || !more) return;
    more.disabled = true;
    list.querySelector('.ad-msg.err')?.remove();
    let o;
    try {
      o = await api(`/api/admin/matches${before ? `?before=${encodeURIComponent(before)}` : ''}`);
    } catch (e) {
      if (gen !== state.gen) return;
      more.disabled = false;
      more.hidden = false;
      more.textContent = 'Retry loading tables';
      more.onclick = () => loadTables(gen, before);
      list.insertAdjacentHTML('beforeend', '<p class="ad-msg err" role="alert">The list could not be loaded. Try again.</p>');
      return;
    }
    if (gen !== state.gen) return; // the admin has switched tabs since this was asked
    const rows = (o.tables || []).map((t) => {
      const people = t.humans === null || t.humans === undefined ? `${t.seats} seats` : `${t.humans} ${t.humans === 1 ? 'person' : 'people'}${t.bots ? ` + ${t.bots} bot${t.bots === 1 ? '' : 's'}` : ''}`;
      return `<tr><td data-l="Game">${esc(gname(t.gameId))}</td><td data-l="Room">${esc(t.roomCode)}</td><td data-l="Started">${esc(when(t.startedAt))}</td><td data-l="Ended">${esc(when(t.finishedAt))}</td><td data-l="Players">${esc(people)}</td><td data-l="Completed">${t.completed ? 'yes' : 'closed early'}</td></tr>`;
    }).join('');
    const body = list.querySelector('tbody');
    if (body) body.insertAdjacentHTML('beforeend', rows);
    else if (rows) list.innerHTML = `<div class="ad-scroll"><table class="ad-t stack" data-paged><thead><tr><th>Game</th><th>Room</th><th>Started</th><th>Ended</th><th>Players</th><th>Completed</th></tr></thead><tbody>${rows}</tbody></table></div>`;
    else list.innerHTML = '<p class="ad-muted">No tables have finished in the last 24 months.</p>';
    more.textContent = 'Load older tables';
    more.hidden = !(o && o.nextCursor);
    more.disabled = false;
    more.onclick = () => loadTables(state.gen, o.nextCursor);
  }

  // ---------------------------------------------------------------- game switches (owner only; the server checks the role too)
  // ---- owner draft for the game switches
  const draftCount = () => (gameDraft ? (gameDraft.order ? 1 : 0) + gameDraft.access.size + gameDraft.trial.size : 0);
  const sameOrder = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
  // a draft entry that already matches the server is dropped (after a save, or when the server changed underneath)
  function reconcileDraft(o) {
    if (!gameDraft) return;
    const byId = new Map(o.games.map((g) => [g.id, g]));
    // the order draft is for the games on screen; if the list changed underneath it (a game added or removed), it is dropped
    const ids = o.games.map((g) => g.id);
    if (gameDraft.order && (gameDraft.order.length !== ids.length || !ids.every((id) => gameDraft.order.includes(id)))) gameDraft.order = null;
    if (gameDraft.order && sameOrder(gameDraft.order, ids)) gameDraft.order = null;
    for (const [id, mode] of [...gameDraft.access]) if (!byId.has(id) || byId.get(id).access === mode) gameDraft.access.delete(id);
    for (const [id, limit] of [...gameDraft.trial]) if (!byId.has(id) || (byId.get(id).trialLimit ?? null) === limit) gameDraft.trial.delete(id);
    if (!draftCount()) gameDraft = null;
  }
  const draftFor = () => { if (!gameDraft) gameDraft = { order: null, access: new Map(), trial: new Map() }; return gameDraft; };
  // the games as the owner now sees them: the server's list with the draft laid over it
  function shownGames(o) {
    const d = gameDraft;
    const base = d && d.order ? d.order.map((id) => o.games.find((g) => g.id === id)).filter(Boolean) : o.games;
    return base.map((g) => ({
      ...g,
      access: d && d.access.has(g.id) ? d.access.get(g.id) : g.access,
      trialLimit: d && d.trial.has(g.id) ? d.trial.get(g.id) : (g.trialLimit ?? null),
    }));
  }
  function gameSwitchesHTML(o) {
    const labels = o.labels || {};
    const label = (m) => labels[m] || m;
    const busy = gameSaving;
    const games = shownGames(o);
    const last = games.length - 1;
    const serverOrder = o.games.map((g) => g.id);
    const opts = (cur) => o.modes.map((m) => `<option value="${esc(m)}"${m === cur ? ' selected' : ''}>${esc(label(m))}</option>`).join('');
    // Guest plays: a checkbox limits guests in this game; the dropdown picks 1 to 9 plays (3 when first switched on).
    const trialControls = (g) => {
      const on = g.trialLimit !== null;
      const nums = [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `<option value="${n}"${n === (on ? g.trialLimit : 3) ? ' selected' : ''}>${n}</option>`).join('');
      return `<label><input type="checkbox" data-gtrial-on="${esc(g.id)}"${on ? ' checked' : ''}${busy ? ' disabled' : ''}> Limit guests</label> `
        + `<select data-gtrial-n="${esc(g.id)}" aria-label="Plays per guest for ${esc(g.name)}"${on && !busy ? '' : ' disabled'}>${nums}</select>`;
    };
    const pill = (g) => (g.access === 'on' ? '<span class="ad-pill">on</span>' : `<span class="ad-pill warn">${esc(label(g.access))}</span>`);
    const serverGame = (id) => o.games.find((g) => g.id === id);
    const rows = games.map((g, i) => {
      const unsaved = !!gameDraft && (gameDraft.access.has(g.id) || gameDraft.trial.has(g.id) || (gameDraft.order && serverOrder[i] !== g.id));
      const sg = serverGame(g.id);
      // One tile per game, like the home screen: the game's mark and name, then its controls with a visible label each.
      return `<article class="ad-gtile${unsaved ? ' ad-draft' : ''}" aria-label="${esc(g.name)}">
        <header class="ad-gtop"><span class="ad-gart" aria-hidden="true">${window.GameMarks ? window.GameMarks.html(g.id, g.icon || '') : esc(g.icon || '')}</span>
          <div class="ad-gname"><b>${esc(g.name)}</b><span class="ad-muted">${pill(g)}${unsaved ? ' <span class="ad-pill warn">unsaved</span>' : ''}</span></div></header>
        <div class="ad-gctl"><span class="ad-gl">Home order</span>
          <div class="ad-gmoves"><button type="button" class="ad-btn" data-gmove="up" data-gid="${esc(g.id)}" aria-label="Move ${esc(g.name)} up"${i === 0 || busy ? ' disabled' : ''}>▲</button> <button type="button" class="ad-btn" data-gmove="down" data-gid="${esc(g.id)}" aria-label="Move ${esc(g.name)} down"${i === last || busy ? ' disabled' : ''}>▼</button> <span class="ad-muted">${i + 1} of ${games.length}</span></div></div>
        <div class="ad-gctl"><label class="ad-gl" for="gaccess-${esc(g.id)}">Who may play</label>
          <select id="gaccess-${esc(g.id)}" data-gaccess="${esc(g.id)}" aria-label="Who may play ${esc(g.name)}"${busy ? ' disabled aria-disabled="true"' : ''}>${opts(g.access)}</select></div>
        <div class="ad-gctl"><span class="ad-gl">Guest plays</span>${trialControls(g)}</div>
        <div class="ad-gctl"><label><input type="checkbox" data-gbeta="${esc(g.id)}" aria-label="Beta for ${esc(g.name)}"${g.beta ? ' checked' : ''}${busy || betaSaving || !(state.me && state.me.isOwner) ? ' disabled' : ''}> Beta</label></div>
        <p class="ad-muted ad-gfoot">Changed ${sg?.updatedAt ? esc(when(sg.updatedAt)) : 'never'}</p>
      </article>`;
    }).join('');
    const n = draftCount();
    const bar = n
      ? `<div class="ad-row" role="region" aria-label="Unsaved game changes" style="margin:10px 0"><span class="ad-muted">${n} unsaved ${n === 1 ? 'change' : 'changes'}</span> <button type="button" class="ad-btn primary" data-gsave${busy ? ' disabled' : ''}>${busy ? 'Saving…' : 'Save changes'}</button> <button type="button" class="ad-btn" data-gdiscard${busy ? ' disabled' : ''}>Discard</button></div>`
      : '';
    const msg = gameSaveError ? `<p id="gMsg" class="ad-msg err" role="alert">${esc(gameSaveError)}</p>`
      : `<p id="gMsg" class="ad-msg" role="status">${esc(gameSaveNote)}</p>`;
    return `${msg}${bar}<div class="ad-gtiles" role="group" aria-label="Games">${rows}</div>`;
  }
  function paintGameSwitches() {
    const box = main.querySelector('#gameSwitches');
    if (!box || !gameSwitchData) return;
    reconcileDraft(gameSwitchData);
    box.innerHTML = gameSwitchesHTML(gameSwitchData);
    bindGameSwitches(box, gameSwitchData);
  }
  function changed() { gameSaveError = ''; gameSaveNote = ''; if (!draftCount()) gameDraft = null; paintGameSwitches(); }
  function bindGameSwitches(box, o) {
    const serverOrder = o.games.map((g) => g.id);
    const games = shownGames(o);
    box.querySelectorAll('[data-gmove]').forEach((btn) => { btn.onclick = () => {
      if (gameSaving) return;
      const ids = games.map((g) => g.id);
      const at = ids.indexOf(btn.dataset.gid); const to = btn.dataset.gmove === 'up' ? at - 1 : at + 1;
      if (at < 0 || to < 0 || to >= ids.length) return;
      [ids[at], ids[to]] = [ids[to], ids[at]];
      draftFor().order = sameOrder(ids, serverOrder) ? null : ids;
      changed();
    }; });
    // Beta saves at once (one switch, owner only) and then redraws the Games tab from the server
    box.querySelectorAll('[data-gbeta]').forEach((cb) => { cb.onchange = async () => {
      if (betaSaving) { cb.checked = !cb.checked; return; } // one at a time: the tab redraws from the server after each save
      betaSaving = true; cb.disabled = true;
      try {
        await api('/api/admin/game-beta', { gameId: cb.dataset.gbeta, beta: cb.checked }, false, true);
        // the confirmed value, so a failed refresh after this still shows what the server holds
        const saved = gameSwitchData && gameSwitchData.games.find((g) => g.id === cb.dataset.gbeta);
        if (saved) saved.beta = cb.checked;
        gameSaveError = ''; gameSaveNote = 'Beta saved.';
      } catch (e) {
        gameSaveError = `The Beta mark could not be saved (${e.message}).`;
      } finally {
        betaSaving = false;
      }
      if (state.tab === 'games') redrawGames();
    }; });
    box.querySelectorAll('[data-gaccess]').forEach((sel) => { sel.onchange = () => {
      const id = sel.dataset.gaccess; const server = o.games.find((g) => g.id === id);
      if (sel.value === server.access) draftFor().access.delete(id); else draftFor().access.set(id, sel.value);
      changed();
    }; });
    const setTrial = (id, limit) => {
      const server = o.games.find((g) => g.id === id);
      if (limit === (server.trialLimit ?? null)) draftFor().trial.delete(id); else draftFor().trial.set(id, limit);
      changed();
    };
    box.querySelectorAll('[data-gtrial-on]').forEach((cb) => { cb.onchange = () => {
      const id = cb.dataset.gtrialOn; const sel = box.querySelector(`[data-gtrial-n="${id}"]`);
      setTrial(id, cb.checked ? (sel ? Number(sel.value) : 3) : null);
    }; });
    box.querySelectorAll('[data-gtrial-n]').forEach((sel) => { sel.onchange = () => setTrial(sel.dataset.gtrialN, Number(sel.value)); });
    const save = box.querySelector('[data-gsave]');
    if (save) save.onclick = () => saveGameDraft();
    const discard = box.querySelector('[data-gdiscard]');
    if (discard) discard.onclick = () => { gameDraft = null; gameSaveError = ''; gameSaveNote = ''; paintGameSwitches(); };
  }
  // One Save sends every change, in order: the home order, then who may play, then guest limits. Each request keeps its
  // owner check and audit entry on the server. If one fails, the ones before it stay saved and the rest stay in the draft.
  async function saveGameDraft() {
    if (!gameDraft || gameSaving) return;
    const d = gameDraft;
    gameSaving = true; gameSaveError = ''; gameSaveNote = ''; paintGameSwitches();
    let failed = null;
    try {
      if (d.order) { await api('/api/admin/game-order', { order: d.order }, false, true); d.order = null; }
      for (const [id, mode] of [...d.access]) { await api('/api/admin/game-flags', { gameId: id, access: mode }, false, true); d.access.delete(id); }
      for (const [id, limit] of [...d.trial]) { await api('/api/admin/game-trials', { gameId: id, limit }, false, true); d.trial.delete(id); }
    } catch (e) { failed = e; }
    gameSaving = false;
    if (failed) gameSaveError = `Some changes were not saved (${failed.message}). The saved ones are in place; the rest are still here to retry.`;
    else { gameDraft = null; gameSaveNote = 'Saved.'; }
    paintGameSwitches(); // the controls are usable again at once, not after the read-back
    if (state.tab === 'games') redrawGames(); // the server's state is read back and the draft is reconciled with it
  }
  async function gameSwitches(data = null) {
    const gen = state.gen;
    const o = data || await api('/api/admin/game-flags');
    if (gen !== state.gen) return; // the admin has switched tabs since this was asked
    gameSwitchData = o;
    reconcileDraft(o);
    const switchesHTML = `<h3 style="margin-top:24px">Game switches</h3>
      <p class="ad-muted">Home order: move a game up or down to change where it appears in the home menu. Choose who may play each game. Enabled is the default. "Disabled for non-admins" keeps owner and admins only. "Disabled for guests only" lets registered players in and keeps guests out. Guest plays limits a guest device to a number of games in that game. Beta marks a game as experimental: it shows a Beta tag on the home menu and changes nothing else (the owner ticks it, and it saves at once). Changes are kept until you press Save changes; Discard drops them.</p>
      <div id="gameSwitches"></div>`;
    // placed above Tables hosted: the order on screen is last 30 days, game switches, then tables hosted
    const anchor = main.querySelector('#tablesSection');
    if (anchor) anchor.insertAdjacentHTML('beforebegin', switchesHTML); else main.insertAdjacentHTML('beforeend', switchesHTML);
    paintGameSwitches();
  }

  // ---------------------------------------------------------------- chat reports (read-only queue)
  const SEV_LABEL = { high: 'high', medium: 'medium', low: 'low' };
  async function reports(page = 1) {
    busyMain();
    const gen = state.gen;
    const o = await api(`/api/admin/reports?page=${page}`);
    if (gen !== state.gen) return; // the admin has switched tabs since this was asked
    const items = o.items.map((r) => `<div class="ad-card"><div class="ad-row"><span class="ad-pill ${r.severity === 'high' ? 'bad' : r.severity === 'medium' ? 'warn' : ''}">${esc(SEV_LABEL[r.severity] || r.severity)}</span><span class="ad-pill">${esc(r.reason)}</span><span class="ad-pill ${r.status === 'resolved' ? '' : 'warn'}">${r.status === 'resolved' ? 'resolved' : 'open'}</span>${r.reportedSuspended ? '<span class="ad-pill danger">suspended</span>' : ''}<small class="ad-muted">${esc(when(r.createdAt))} · room ${esc(r.room)}</small></div>
      <p><b>${esc(r.reported)}</b> reported by <b>${esc(r.reporter || 'an account no longer on record')}</b> · ${r.reportedTotal == null ? 'report counts unavailable: the reported account was deleted' : `reported ${r.reportedTotal} time${r.reportedTotal === 1 ? '' : 's'} in all, ${r.reportedRecent} in the last ${o.recentDays} days`}</p>
      ${r.kind === 'player' ? '<p class="ad-muted">Reported from the player’s card, not from a chat message.</p>' : `<blockquote class="ad-muted" style="margin:6px 0">${esc(r.message)}</blockquote>`}${r.details ? `<p class="ad-muted">Note from the reporter: ${esc(r.details)}</p>` : ''}${r.status === 'resolved' ? `<p class="ad-muted">Resolved ${esc(new Date(r.resolvedAt).toLocaleString())}</p>` : `<button class="ad-btn" data-resolve="${esc(r.kind)}:${esc(r.id)}">Mark resolved</button>`}</div>`).join('');
    main.innerHTML = `<h2>Reports <small class="ad-muted">${o.total} in total</small></h2>
      <p class="ad-muted">Newest first. The severity is set by the reason given. Opening this list and marking a report resolved are recorded in the audit log. A resolved report is deleted 12 months after it is resolved.</p><p id="rMsg" class="ad-muted" role="status"></p>
      <div class="ad-list">${items || '<p class="ad-muted">No reports.</p>'}</div>
      <div class="ad-row" style="margin-top:12px"><button class="ad-btn" id="rPrev" ${page <= 1 ? 'disabled' : ''}>Previous</button><span class="ad-muted">Page ${page}</span><button class="ad-btn" id="rNext" ${page * o.pageSize >= o.total ? 'disabled' : ''}>Next</button></div>`;
    // each click takes a new generation, so an older page request that finishes late cannot overwrite the page on screen
    const go = (p) => { state.gen += 1; const mine = state.gen; reports(p).catch((e) => { if (mine === state.gen) fail(e); }); };
    document.getElementById('rPrev').onclick = () => go(page - 1);
    document.getElementById('rNext').onclick = () => go(page + 1);
    main.querySelectorAll('[data-resolve]').forEach((b) => { b.onclick = async () => {
      const [kind, id] = b.dataset.resolve.split(':');
      b.disabled = true;
      try { await api('/api/admin/reports/resolve', { kind, id }); go(page); } catch (e) { b.disabled = false; document.getElementById('rMsg').textContent = e.message; }
    }; });
  }

  // ---------------------------------------------------------------- announcements
  const localInput = (d) => { const p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`; };
  async function announcements() {
    const gen = state.gen;
    const o = await api('/api/admin/announcements');
    if (gen !== state.gen) return; // the admin has switched tabs since this was asked
    const rows = o.items.map((a) => `<tr><td data-l="Message">${esc(a.message)}</td><td data-l="Status"><span class="ad-pill ${esc(a.status)}">${esc(a.status)}</span></td><td data-l="Who">${esc(a.audience.replace('_', ' '))}</td><td data-l="Starts">${esc(when(a.starts_at))}</td><td data-l="Ends">${esc(when(a.ended_at && new Date(a.ended_at) < new Date(a.ends_at) ? a.ended_at : a.ends_at))}</td><td data-l="">${a.status === 'live' || a.status === 'scheduled' ? `<button class="ad-btn" data-edit="${esc(a.id)}">Edit</button> <button class="ad-btn danger" data-end="${esc(a.id)}">End now</button>` : ''}</td></tr>`).join('');
    main.innerHTML = `<h2>Announcements</h2>
      <form class="ad-form two" id="aForm">
        <label class="span2">Message <textarea name="message" rows="2" maxlength="${o.limits.maxMessage}" required></textarea></label>
        <label>Style <select name="level"><option value="info">Info</option><option value="warning">Warning</option><option value="success">Good news</option></select></label>
        <label>Who sees it <select name="audience"><option value="all">Everyone</option><option value="signed_in">Signed-in players</option><option value="guests">Guests (not signed in)</option><option value="admins">Admins only</option></select></label>
        <label>Runs for <select name="preset"><option value="24">1 day</option><option value="1">1 hour</option><option value="168">1 week</option><option value="custom">Custom dates…</option></select></label>
        <label>Starts <input type="datetime-local" name="startsAt"></label>
        <label>Ends <input type="datetime-local" name="endsAt"></label>
        <div class="span2"><small class="ad-muted">Preview</small><div class="ad-preview" id="aPrev"></div></div>
        <input type="hidden" name="editId" value=""><div class="span2 ad-row"><button class="ad-btn primary" id="aGo">Publish</button><button type="button" class="ad-btn" id="aCancel" hidden>Cancel edit</button><small class="ad-muted">The start is now unless you choose custom dates. Times are in your time zone. Every banner expires (at most ${o.limits.maxDays} days).</small></div>
      </form>
      <p id="aMsg" class="ad-msg" role="status"></p>
      <h3>Recent and upcoming</h3>
      <div class="ad-scroll"><table class="ad-t stack"><thead><tr><th>Message</th><th>Status</th><th>Who</th><th>Starts</th><th>Ends</th><th></th></tr></thead><tbody>${rows || '<tr><td colspan="6" class="ad-muted">No announcements yet.</td></tr>'}</tbody></table></div>
      <p class="ad-muted">Signed-in players dismiss a banner once for all their devices; guests dismiss it in their own browser. Changing the text shows it again to everyone.</p>`;
    const f = document.getElementById('aForm');
    const prev = () => { const d = new FormData(f); document.getElementById('aPrev').textContent = (d.get('message') || 'Your message appears here.'); };
    // The date fields are always selectable. Choosing a date picks "Custom dates" for the admin; the fields are required only then.
    const isCustom = () => f.preset.value === 'custom';
    const custom = () => {
      if (isCustom()) {
        if (!f.startsAt.value) f.startsAt.value = localInput(new Date());
        if (!f.endsAt.value) f.endsAt.value = localInput(new Date(new Date(f.startsAt.value).getTime() + 86400000));
      }
      f.startsAt.required = f.endsAt.required = isCustom();
    };
    // picking (or clearing) a date only chooses custom dates: it must not refill a field the admin just emptied
    const pickedDate = () => { f.preset.value = 'custom'; f.startsAt.required = f.endsAt.required = true; };
    f.preset.onchange = custom;
    f.startsAt.onchange = f.endsAt.onchange = pickedDate;
    f.message.oninput = prev; prev(); custom();
    // Edit: the text, style and audience can change on a live or scheduled announcement. Its times stay as they are.
    const stopEdit = () => { f.reset(); f.editId.value = ''; document.getElementById('aGo').textContent = 'Publish'; document.getElementById('aCancel').hidden = true; prev(); custom(); };
    const startEdit = (a) => {
      f.editId.value = a.id;
      f.message.value = a.message;
      f.level.value = a.level || 'info';
      f.audience.value = a.audience;
      document.getElementById('aGo').textContent = 'Save changes';
      document.getElementById('aCancel').hidden = false;
      prev();
      say('aMsg', 'Editing an announcement. Its times stay as they are; to change them, end it and publish a new one.', 'ok');
      f.message.focus();
    };
    document.getElementById('aCancel').onclick = stopEdit;
    main.querySelectorAll('[data-edit]').forEach((b) => { b.onclick = () => startEdit(o.items.find((a) => a.id === b.dataset.edit)); });
    f.onsubmit = async (e) => {
      e.preventDefault();
      const go = document.getElementById('aGo'); go.disabled = true;
      try {
        const d = new FormData(f);
        if (d.get('editId')) {
          await api('/api/admin/announcements/update', { id: d.get('editId'), message: d.get('message'), level: d.get('level'), audience: d.get('audience') });
          await announcements();
          say('aMsg', 'Saved. Players see the new text and style.', 'ok');
          return;
        }
        const body = { message: d.get('message'), level: d.get('level'), audience: d.get('audience') };
        if (d.get('preset') === 'custom') {
          const starts = new Date(d.get('startsAt'));
          const ends = new Date(d.get('endsAt'));
          if (Number.isNaN(starts.getTime()) || Number.isNaN(ends.getTime())) throw new Error('Choose a valid start and end time.');
          body.startsAt = starts.toISOString();
          body.endsAt = ends.toISOString();
        } else body.durationHours = Number(d.get('preset'));
        await api('/api/admin/announcements', body);
        await announcements();
        say('aMsg', 'Published.', 'ok');
      } catch (err) { say('aMsg', err.message, 'err'); go.disabled = false; }
    };
    main.querySelectorAll('[data-end]').forEach((b) => { b.onclick = async () => { if (!confirm('End this announcement now?')) return; try { await api('/api/admin/announcements/end', { id: b.dataset.end }); await announcements(); } catch (e) { say('aMsg', e.message, 'err'); } }; });
  }

  // ---------------------------------------------------------------- health and audit
  async function health() {
    const gen = state.gen;
    const h = await api('/api/admin/health');
    if (gen !== state.gen) return; // the admin has switched tabs since this was asked
    const p = h.platform || {};
    const tile = (n, l, cls) => `<div class="ad-card"><b class="${cls || ''}">${esc(n)}</b><small>${esc(l)}</small></div>`;
    const up = p.uptimeSec != null ? `${Math.floor(p.uptimeSec / 3600)}h ${Math.floor((p.uptimeSec % 3600) / 60)}m` : '—';
    main.innerHTML = `<h2>Platform health</h2><div class="ad-grid">
      ${tile(h.db.ok ? 'OK' : 'DOWN', 'database', h.db.ok ? '' : 'ad-pill bad')}${tile(h.db.dbMs != null ? h.db.dbMs + ' ms' : '—', 'database round trip')}${tile(up, 'uptime')}${tile(p.sockets ?? '—', 'open connections')}${tile(p.players ?? '—', 'players on this server')}${tile(p.rooms ?? '—', 'tables')}${tile(p.memoryMb != null ? p.memoryMb + ' MB' : '—', 'memory')}${tile(h.db.feedback_new ?? '—', 'new feedback')}${tile(h.db.migrations ?? '—', 'migrations applied')}</div>
      <h3>Deployment and connections</h3><div class="ad-grid">${tile(p.deployedCommit || 'not set', 'deployed commit')}${tile(p.startedAt ? when(p.startedAt) : '—', 'process started')}${tile(p.socketCloses ? p.socketCloses.normal : '—', 'normal closes (since start)')}${tile(p.socketCloses ? p.socketCloses.replaced : '—', 'replaced by the app (since start)')}${tile(p.socketCloses ? p.socketCloses.lost : '—', 'lost or dropped (since start)', p.socketCloses && p.socketCloses.lost ? 'ad-pill warn' : '')}</div>
      <h3>Analytics</h3><div class="ad-grid">${tile(h.analytics.enabled ? 'on' : 'off', 'collection')}${tile(h.analytics.buffered ?? 0, 'counters waiting to be saved')}${tile(h.analytics.failures ?? 0, 'failed saves', h.analytics.failures ? 'ad-pill warn' : '')}${tile(h.analytics.dropped ?? 0, 'dropped counts')}</div>
      <p class="ad-muted">${esc(p.mode === 'postgres' ? 'Running on PostgreSQL.' : 'Running in memory mode.')} Node ${esc(p.node || '')}. ${p.shuttingDown ? 'The server is shutting down.' : ''} ${h.analytics.lastErrorCode ? 'Last analytics error code: ' + esc(h.analytics.lastErrorCode) : ''}</p>`;
  }
  // The live block refreshes itself while it is on the page. Each overview draw starts one loop with a new token; an older loop
  // stops at its next tick, and a loop also stops once its block has left the page.
  let liveToken = 0;
  // The figures are a convenience for someone watching: a hidden tab, or a console nobody has touched for 10 minutes, does not
  // ask the server (every request checks the session in the database, which would keep it awake). Looking again refreshes at once.
  const LIVE_IDLE_MS = 10 * 60 * 1000;
  let lastInputAt = Date.now();
  let liveResume = null;
  if (typeof window !== 'undefined' && window.addEventListener) {
    for (const ev of ['pointerdown', 'keydown', 'touchstart', 'wheel', 'mousemove']) {
      window.addEventListener(ev, () => { lastInputAt = Date.now(); if (liveResume) liveResume(); }, { passive: true, capture: true });
    }
  }
  if (typeof document !== 'undefined' && document.addEventListener) {
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { lastInputAt = Date.now(); if (liveResume) liveResume(); } });
  }
  function startLive() {
    const token = ++liveToken;
    const tick = async () => {
      if (token !== liveToken || !document.getElementById('liveNow')) return;
      if (document.visibilityState !== 'visible' || Date.now() - lastInputAt >= LIVE_IDLE_MS) {
        // paused: no request, no timer; the next input or return to the tab starts the loop again
        liveResume = () => { liveResume = null; if (token === liveToken) tick(); };
        return;
      }
      try {
        const l = await api('/api/admin/live');
        const el = document.getElementById('liveNow');
        if (token !== liveToken || !el) return;
        const t = (n, label, cls = '') => `<div class="ad-card"><b class="${cls}">${esc(n ?? '—')}</b><small>${esc(label)}</small></div>`;
        const sampled = new Date(l.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
        el.innerHTML = t(l.players, 'players connected') + t(l.tables, 'tables open') + t(l.sockets, 'open connections') + t(sampled, 'sampled at, your local time', 'ad-time');
      } catch (e) {
        const el = document.getElementById('liveNow');
        if (el && token === liveToken) el.innerHTML = '<div class="ad-card"><b>—</b><small>could not load right now</small></div>';
      }
      setTimeout(tick, 15000);
    };
    liveResume = null;
    tick();
  }
  async function audit(page = 1) {
    busyMain();
    const gen = state.gen;
    const o = await api(`/api/admin/audit?page=${page}`);
    if (gen !== state.gen) return; // the admin has switched tabs since this was asked
    const rows = o.items.map((a) => `<tr><td data-l="When">${esc(when(a.at))}</td><td data-l="Who">${a.actor ? '@' + esc(a.actor) : '<span class="ad-muted">(removed account)</span>'}</td><td data-l="Action"><code>${esc(a.action)}</code></td><td data-l="Target">${esc(a.target_type || '')} <small class="ad-muted">${esc((a.target_id || '').slice(0, 8))}</small></td><td data-l="Detail"><small class="ad-muted">${esc(a.detail && Object.keys(a.detail).length ? JSON.stringify(a.detail) : '')}</small></td></tr>`).join('');
    main.innerHTML = `<h2>Audit log <small class="ad-muted">${o.total}</small></h2>
      <div class="ad-scroll"><table class="ad-t stack" data-paged><thead><tr><th>When</th><th>Who</th><th>Action</th><th>Target</th><th>Detail</th></tr></thead><tbody>${rows || '<tr><td colspan="5" class="ad-muted">Nothing recorded yet.</td></tr>'}</tbody></table></div>
      <div class="ad-row" style="margin-top:12px"><button class="ad-btn" id="pPrev" ${page <= 1 ? 'disabled' : ''}>Previous</button><span class="ad-muted">Page ${page}</span><button class="ad-btn" id="pNext" ${page * o.pageSize >= o.total ? 'disabled' : ''}>Next</button></div>
      <p class="ad-muted">The log can only be added to from this console; entries are removed automatically after one year.</p>`;
    document.getElementById('pPrev').onclick = () => audit(page - 1).catch(fail);
    document.getElementById('pNext').onclick = () => audit(page + 1).catch(fail);
  }

  // ---------------------------------------------------------------- e-mail (owner only; the server checks every call again)
  // The send is two steps: the owner checks the recipient count, then types that number. The server refuses the send if the list
  // changed in between, so the count the owner confirmed is the count that goes out.
  const AUDIENCE_LABELS = { all: 'Everyone with an address', verified: 'Verified accounts', unverified: 'Unverified accounts',
    admins: 'Admins and the owner', players: 'Ordinary players', inactive: 'Inactive for 30 days or more' };
  const KIND_LABELS = { account: 'Account e-mail (service notice; also reaches unverified accounts)', promo: 'Promotion or greeting (verified accounts that have not opted out; adds an unsubscribe link)' };
  const STATUS_LABELS = { queued: 'Queued', sending: 'Sending', sent: 'Sent', cancelled: 'Stopped' };
  async function emailTab() {
    main.innerHTML = `
      <section class="ad-card" aria-labelledby="mailHead">
        <h2 id="mailHead">Send e-mail</h2>
        <p class="ad-muted">Only the owner can send e-mail. Mail goes out in small batches after you queue it and cannot be recalled. The message text is not kept in the audit log.</p>
        <form id="mailForm" class="ad-form" novalidate>
          <label>Who receives it
            <select id="mAud">${Object.keys(AUDIENCE_LABELS).map((k) => `<option value="${k}">${esc(AUDIENCE_LABELS[k])}</option>`).join('')}</select>
          </label>
          <label>Kind of e-mail
            <select id="mCat">${Object.keys(KIND_LABELS).map((k) => `<option value="${k}">${esc(KIND_LABELS[k])}</option>`).join('')}</select>
          </label>
          <label>Subject <input id="mSub" maxlength="160" autocomplete="off"></label>
          <label>Message <textarea id="mBody" maxlength="5000" rows="8"></textarea></label>
          <div class="ad-row">
            <button type="button" id="mCheck" class="ad-btn">Check recipients</button>
            <span id="mCount" class="ad-muted" aria-live="polite"></span>
          </div>
          <label>Type the recipient count to confirm <input id="mConfirm" inputmode="numeric" autocomplete="off" disabled></label>
          <div class="ad-row"><button type="submit" id="mSend" class="ad-btn" disabled>Queue the send</button></div>
          <p id="mMsg" class="ad-msg" role="status"></p>
        </form>
      </section>
      <section class="ad-card" aria-labelledby="sentHead">
        <h2 id="sentHead">Sent</h2>
        <div id="mHistory">${WAIT}</div>
      </section>`;
    const f = { aud: document.getElementById('mAud'), cat: document.getElementById('mCat'), sub: document.getElementById('mSub'),
      body: document.getElementById('mBody'), check: document.getElementById('mCheck'), count: document.getElementById('mCount'),
      confirm: document.getElementById('mConfirm'), send: document.getElementById('mSend'), form: document.getElementById('mailForm') };
    let checked = null; // the count the owner just saw, for this audience and kind
    let checkSeq = 0; // a preview answer counts only if the selection has not changed since it was asked for
    let sending = false; // one submit at a time: the button's state alone is not a guard
    const reset = () => { checkSeq++; checked = null; f.count.textContent = ''; f.confirm.value = ''; f.confirm.disabled = true; f.send.disabled = true; };
    const ready = () => { f.send.disabled = sending || !(checked !== null && f.confirm.value.trim() === String(checked) && f.sub.value.trim() && f.body.value.trim()); };
    f.aud.onchange = reset; f.cat.onchange = reset;
    f.sub.oninput = ready; f.body.oninput = ready;
    f.confirm.oninput = ready;
    f.check.onclick = async () => {
      say('mMsg', '', '');
      const seq = ++checkSeq;
      try {
        const q = new URLSearchParams({ audience: f.aud.value, category: f.cat.value });
        const out = await api('/api/admin/broadcasts/preview?' + q.toString());
        if (seq !== checkSeq) return; // the audience or kind changed while this was pending: that count is not for the current selection
        checked = out.count;
        f.count.textContent = `${out.count} recipient${out.count === 1 ? '' : 's'} now`;
        f.confirm.disabled = out.count === 0;
        ready();
      } catch (e) { if (seq !== checkSeq) return; reset(); say('mMsg', e.message, 'err'); }
    };
    f.form.onsubmit = async (e) => {
      e.preventDefault();
      if (sending || f.send.disabled) return;
      sending = true; f.send.disabled = true;
      try {
        const out = await api('/api/admin/broadcasts', { audience: f.aud.value, category: f.cat.value, subject: f.sub.value, body: f.body.value, expectedCount: checked });
        say('mMsg', `Queued for ${out.recipientCount} recipient${out.recipientCount === 1 ? '' : 's'}. It is sent in batches; the history below shows progress.`, 'ok');
        f.sub.value = ''; f.body.value = ''; reset();
        await history(1);
      } catch (err) { say('mMsg', err.message, 'err'); }
      finally { sending = false; ready(); }
    };
    await history(1);
  }
  // history: pages of 25 (newest first), and a refresh while anything is still queued or sending
  let mailPage = 1;
  let mailTimer = null;
  async function history(page = mailPage) {
    const box = document.getElementById('mHistory');
    if (!box) return;
    clearTimeout(mailTimer);
    mailPage = page;
    const o = await api('/api/admin/broadcasts?page=' + page);
    const rows = o.items.map((b) => `<tr>
        <td data-l="When">${esc(when(b.created_at))}</td>
        <td data-l="Who">${esc(AUDIENCE_LABELS[b.audience] || b.audience)}</td>
        <td data-l="Kind">${b.category === 'promo' ? 'Promotion' : 'Account'}</td>
        <td data-l="Subject">${esc(b.subject)}</td>
        <td data-l="Status">${esc(STATUS_LABELS[b.status] || b.status)}${b.status === 'queued' || b.status === 'sending' ? ` <button type="button" class="ad-btn danger" data-stop="${esc(b.id)}" aria-label="Stop sending ${esc(b.subject)}">Stop</button>` : ''}</td>
        <td data-l="Recipients">${b.recipient_count}</td>
        <td data-l="Sent / failed">${b.sent_count} / ${b.failed_count}</td>
        <td data-l="By">${esc(b.created_by || '—')}</td></tr>`).join('');
    const last = Math.max(1, Math.ceil(o.total / o.pageSize));
    const nav = o.total > o.pageSize
      ? `<div class="ad-row"><button type="button" class="ad-btn" id="mNewer" ${page <= 1 ? 'disabled' : ''}>Newer</button><span class="ad-muted">Page ${page} of ${last}</span><button type="button" class="ad-btn" id="mOlder" ${page >= last ? 'disabled' : ''}>Older</button></div>`
      : '';
    box.innerHTML = (o.items.length
      ? `<div class="ad-scroll"><table class="ad-t stack" data-paged><thead><tr><th>When</th><th>Who</th><th>Kind</th><th>Subject</th><th>Status</th><th>Recipients</th><th>Sent / failed</th><th>By</th></tr></thead><tbody>${rows}</tbody></table></div>`
      : '<p class="ad-muted">Nothing has been sent yet.</p>') + nav;
    box.querySelectorAll('[data-stop]').forEach((el) => { el.onclick = async () => {
      if (!confirm('Stop this e-mail? Everybody who has not got it yet will not get it. What has gone out cannot be called back.')) return;
      try { const r = await api('/api/admin/broadcasts/cancel', { id: el.dataset.stop }); say('mMsg', `Stopped. ${r.sent} had already gone out.`, 'ok'); } catch (e) { say('mMsg', e.message, 'err'); }
      await history(mailPage).catch(() => {});
    }; });
    box.querySelector('#mNewer')?.addEventListener('click', () => history(page - 1).catch(() => {}));
    box.querySelector('#mOlder')?.addEventListener('click', () => history(page + 1).catch(() => {}));
    // delivery runs in the background: keep the list current until every send has finished (the timer stops with the tab)
    if (o.items.some((b) => b.status === 'queued' || b.status === 'sending')) mailTimer = setTimeout(() => history(mailPage).catch(() => {}), 15000);
  }

  // Render history (owner only, Stage 20.8): Render's own log of this service for the last 24 hours, read on the server.
  let renderSeq = 0; // each Render search has its own sequence: a slower, older search must not overwrite a newer one
  async function renderHistory(text = '') {
    const gen = state.gen;
    const seq = ++renderSeq;
    if (!document.getElementById('rHistWrap')) {
      main.insertAdjacentHTML('beforeend', `<section class="ad-card" id="rHistWrap" aria-labelledby="rHead" style="margin-top:16px">
        <h2 id="rHead">Render history <small class="ad-muted">last 24 hours</small></h2>
        <form class="ad-search ad-row" id="rForm"><input name="text" maxlength="100" placeholder="Contains, e.g. error" aria-label="Filter Render lines" style="flex:1"><button class="ad-btn">Load</button></form>
        <div id="rHist">${WAIT}</div>
        <div class="ad-redeploy" style="margin-top:18px;border-top:1px solid var(--line);padding-top:14px">
          <h3>Redeploy the app</h3>
          <p class="ad-muted">Asks Render to build and start the latest version of this app. Connected players are disconnected for a few minutes and then reconnect. Use it when the app is stuck, not for ordinary changes.</p>
          <form class="ad-row" id="rdForm">
            <input name="confirm" autocomplete="off" placeholder="Type REDEPLOY" aria-label="Type REDEPLOY to confirm" maxlength="10">
            <button class="ad-btn danger" id="rdBtn" disabled>Redeploy app</button>
          </form>
          <div id="rdMsg" class="ad-msg" role="status"></div>
        </div>
      </section>`);
      document.getElementById('rForm').onsubmit = (e) => { e.preventDefault(); renderHistory(new FormData(e.target).get('text') || '').catch(() => {}); };
      const rdForm = document.getElementById('rdForm');
      const rdBtn = document.getElementById('rdBtn');
      rdForm.confirm.oninput = () => { rdBtn.disabled = rdForm.confirm.value !== 'REDEPLOY' || rdForm.dataset.ready !== '1'; };
      rdForm.onsubmit = async (e) => {
        e.preventDefault();
        const word = rdForm.confirm.value;
        if (word !== 'REDEPLOY') return say('rdMsg', 'Type REDEPLOY exactly to confirm.', 'err');
        if (!confirm('Redeploy the app now? Connected players will be disconnected and reconnect in a few minutes.')) return;
        rdBtn.disabled = true;
        try {
          const o = await api('/api/admin/render/redeploy', { confirm: word });
          say('rdMsg', o.message || 'Redeploy requested.', 'ok');
          rdForm.reset();
        } catch (err) {
          say('rdMsg', err.message, 'err');
          rdBtn.disabled = rdForm.dataset.ready !== '1';
        }
      };
    }
    const out = document.getElementById('rHist');
    try {
      const r = await api('/api/admin/render-logs?' + new URLSearchParams({ text, limit: '100' }).toString());
      if (gen !== state.gen || seq !== renderSeq) return;
      // Redeploy needs the same Render settings as this history: without them the button stays off and says why.
      const rdForm = document.getElementById('rdForm');
      if (rdForm) {
        rdForm.dataset.ready = r.redeployReady ? '1' : '0';
        if (!r.redeployReady) say('rdMsg', 'Redeploy is not set up on this server (RENDER_API_KEY and RENDER_SERVICE_ID are needed).', 'err');
        const rdBtn = document.getElementById('rdBtn');
        if (rdBtn) rdBtn.disabled = !r.redeployReady || rdForm.confirm.value !== 'REDEPLOY';
      }
      if (!r.configured) { out.innerHTML = '<p class="ad-muted">Render history is not set up on this server. Set RENDER_API_KEY, RENDER_SERVICE_ID and RENDER_OWNER_ID in the Render service\'s environment.</p>'; return; }
      if (r.error) { out.innerHTML = `<p class="ad-msg err">${esc(r.error)}</p>`; return; }
      const rows = r.items.map((e) => `<tr><td data-l="Time">${esc(when(e.time))}</td><td data-l="Level"><span class="ad-pill ${e.level === 'error' ? 'danger' : e.level === 'warn' ? 'warn' : ''}">${esc(e.level)}</span></td><td data-l="Source">${esc(e.source)}</td><td data-l="Line" style="word-break:break-word">${esc(e.text)}</td></tr>`).join('');
      out.innerHTML = rows
        ? `<div class="ad-scroll"><table class="ad-t stack" data-paged><thead><tr><th>Time</th><th>Level</th><th>Source</th><th>Line</th></tr></thead><tbody>${rows}</tbody></table></div>${r.hasMore ? '<p class="ad-muted">More lines exist; narrow the filter to see them.</p>' : ''}`
        : '<p class="ad-muted">No lines in the last 24 hours for this filter.</p>';
    } catch (e) { if (e && e.name !== 'AbortError' && gen === state.gen && seq === renderSeq) out.innerHTML = `<p class="ad-msg err">${esc(e.message)}</p>`; }
  }

  // Guests (staff, Stage 20.9): which things a guest may use. The server decides and reads the stored switch on every request;
  // this page only shows the switches and sends a change. A change applies to the server at once; a guest already connected
  // sees it when they next reconnect or load the page.
  async function guestsTab() {
    const gen = state.gen;
    const o = await api('/api/admin/guest-features');
    if (gen !== state.gen) return;
    const rows = o.features.map((f) => `<tr>
        <td data-l="Feature"><b>${esc(f.label)}</b><div class="ad-muted">${esc(f.hint)}</div></td>
        <td data-l="Guests"><label class="ad-row"><input type="checkbox" data-gfeat="${esc(f.key)}" ${f.enabled ? 'checked' : ''} aria-label="Allow guests: ${esc(f.label)}"> <span>${f.enabled ? 'Allowed' : 'Locked'}</span></label></td>
        <td data-l="Last changed">${esc(f.updatedAt ? when(f.updatedAt) : 'Never changed')}</td></tr>`).join('');
    main.innerHTML = `<section class="ad-card" aria-labelledby="gHead">
      <h2 id="gHead">Guests</h2>
      <p class="ad-muted">Guests can always read and send table chat. Everything below stays locked until you allow it. Friend requests always need an account and are not listed here.</p>
      <div id="gMsg" class="ad-msg" role="status"></div>
      <div class="ad-scroll"><table class="ad-t stack"><thead><tr><th>Feature</th><th>Guests</th><th>Last changed</th></tr></thead><tbody>${rows}</tbody></table></div>
    </section>`;
    main.querySelectorAll('input[data-gfeat]').forEach((box) => {
      box.onchange = async () => {
        const want = box.checked;
        box.disabled = true;
        try {
          await api('/api/admin/guest-features', { feature: box.dataset.gfeat, enabled: want });
          box.closest('label').querySelector('span').textContent = want ? 'Allowed' : 'Locked';
          say('gMsg', 'Saved. Guests who are already connected see the change after they reconnect.', 'ok');
        } catch (e) { box.checked = !want; say('gMsg', e.message, 'err'); }
        finally { box.disabled = false; }
      };
    });
  }

  const views = { guests: () => guestsTab(), overview: () => overview(), insights: () => insights(), games: () => gamesTab(), shop: () => shopTab(), players: () => players(), users: () => users(), feedback: () => feedback(), reports: () => reports(), announcements, health, logs: async (f) => { const g = state.gen; await logs(f); if (state.me.isOwner && g === state.gen) await renderHistory(); }, audit: () => audit(), email: () => emailTab() };
  const SLOW_MS = 12000; // how long a view may load before the panel offers a retry
  let loadingTimer;
  function renderView(tab, render) {
    clearTimeout(loadingTimer);
    const gen = state.gen;
    // Each replacement owns its timer: settling an older request cannot cancel the current watchdog.
    const slow = setTimeout(() => {
      if (gen !== state.gen || !main.querySelector('[data-loading]')) return;
      main.innerHTML = '<p class="ad-msg err" role="status">This is taking longer than usual. <button type="button" class="ad-btn" data-retry>Try again</button></p>';
      main.querySelector('[data-retry]').onclick = () => show(tab);
    }, SLOW_MS);
    loadingTimer = slow;
    return render().catch((e) => { if (gen === state.gen) fail(e); }).finally(() => clearTimeout(slow));
  }
  function show(tab) {
    if (tab !== state.tab) { gameDraft = null; gameSaveError = ''; gameSaveNote = ''; } // an unsaved game draft does not survive leaving the tab
    state.tab = tab;
    if (globalThis.history) globalThis.history.replaceState(null, '', tab === 'overview' ? location.pathname : `#${tab}`); // reloading the page, or a bookmark, comes back to this section
    generation++; // answers still on their way for the previous tab are dropped when they arrive
    if (view) view.abort(); // and their requests are cancelled, where the browser supports it
    view = typeof AbortController === 'function' ? new AbortController() : null;
    tabs.querySelectorAll('button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === tab)));
    { const on = tabs.querySelector('[aria-selected="true"]'); if (on && tabs.scrollWidth > tabs.clientWidth) tabs.scrollLeft = on.offsetLeft - (tabs.clientWidth - on.offsetWidth) / 2; } // on a phone the open section's tab stays in view
    state.gen++;
    main.innerHTML = LOADING;
    // Offer a retry for a hanging view, until it draws or the admin moves on.
    renderView(tab, views[tab]);
  }
  tabs.addEventListener('click', (e) => { const b = e.target.closest('button[data-tab]'); if (b) show(b.dataset.tab); });

  (async () => {
    try {
      const me = await api('/api/admin/me');
      if (!me.isAdmin) { main.innerHTML = '<p class="ad-msg err">This page is for administrators. <a href="/">Back to Tableverse</a></p>'; return; }
      state.me = me;
      who.textContent = me.isOwner ? 'Signed in as owner' : 'Signed in as admin';
      const mailTab = tabs.querySelector('[data-tab="email"]');
      if (mailTab) mailTab.hidden = !me.isOwner; // hidden for admins; the server refuses them anyway
      tabs.hidden = false;
      Object.entries(me.gameNames || {}).forEach(([id, name]) => gameNames.set(id, name)); // without names the tables show the ids
      const asked = [...tabs.querySelectorAll('[data-tab]')].find((b) => globalThis.location && b.dataset.tab === globalThis.location.hash.slice(1));
      show(asked && !asked.hidden ? asked.dataset.tab : 'overview');
    } catch (e) {
      main.innerHTML = e.status === 401
        ? '<p class="ad-msg err">Please log in to Tableverse first, then come back. <a href="/">Go to Tableverse</a></p>'
        : `<p class="ad-msg err">${esc(e.message)}</p>`;
    }
  })();
})();
