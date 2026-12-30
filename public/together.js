/* What brings people back to the table: the daily puzzle card on Home and its result at the end of the game.
 * Markup only; app.js owns the state (S.daily, from GET /api/me/daily) and sends the requests. */
'use strict';
window.TVTogether = function TVTogether({ S, esc, gameMark }) {
  const face = (p) => (window.TvAvatars ? window.TvAvatars.svg((p && p.avatar) || '🧙', '', (p && p.hat) || undefined, (p && p.outfit) || undefined, (p && p.move) || undefined) : '');
  const LEVEL = { easy: 'Easy', medium: 'Medium', hard: 'Hard' };
  const clock = (s) => (s >= 3600 ? `${Math.floor(s / 3600)}:${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}` : String(Math.floor(s / 60))) + `:${String(s % 60).padStart(2, '0')}`;
  /** Every day starts at midnight UTC for everybody; it is said in the player's own time. */
  const nextAt = () => new Date((Math.floor(Date.now() / 86400000) + 1) * 86400000).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const days = (n) => `${n} ${n === 1 ? 'day' : 'days'}`;

  /** The start of today's grid as nine boxes: beech for a solved day, paper until then. Decoration; the words beside it say the same. */
  const gridHTML = (d) => `<div class="dl-grid${d.mine && d.mine.solved ? ' done' : ''}" aria-hidden="true">${Array.from({ length: 9 }, (_, i) => `<i>${d.mine && d.mine.solved ? i + 1 : (i + d.number) % 3 === 0 ? ((i * 4 + d.number) % 9) + 1 : ''}</i>`).join('')}</div>`;
  const resultText = (m) => (m.solved ? `Solved in ${clock(m.seconds)}${m.mistakes ? `, ${m.mistakes} ${m.mistakes === 1 ? 'mistake' : 'mistakes'}` : ', no mistakes'}` : 'Not solved today');
  const streakText = (d) => (d.streak > 0 ? `${days(d.streak)} in a row${d.best > d.streak ? `, best ${d.best}` : ''}` : '');

  const friendsHTML = (d) => (d.friends && d.friends.length ? `<ul class="ch-team dl-friends" aria-label="Your friends today">${d.friends.map((f) => `<li><span class="social-avatar">${face(f)}</span><span><b>${esc(f.name)}</b><small>${f.solved ? clock(f.seconds) : 'Not solved'}</small></span></li>`).join('')}</ul>` : '');

  function dailyCardHTML() {
    const d = S.daily;
    const g = (S.games || []).find((x) => x.id === 'sudoku');
    if (!d || !g || g.enabled === false) return '';
    const key = d.mine ? '<button type="button" class="btn ghost small" data-act="dailyShare">Share your result</button>'
      : `<button type="button" class="btn" data-act="dailyPlay">${d.open ? 'Go on with your grid' : 'Play today’s puzzle'}</button>`;
    const line = d.mine ? resultText(d.mine) : d.open ? 'Your grid is waiting, and the clock is still running.' : 'One Sudoku a day, the same for everybody.';
    const streak = streakText(d);
    return `<section class="home-section challenge daily" aria-label="Daily puzzle">${gridHTML(d)}
      <div class="dl-text"><div class="ch-head"><h2 class="section">Daily puzzle ${d.number}</h2><span class="hint">${LEVEL[d.difficulty] || ''}</span></div>
      <p class="ch-text">${line}${d.mine && streak ? '.' : ''}${streak ? ` <b>${streak}.</b>` : ''}</p>${d.mine ? `<p class="hint">The next puzzle comes at ${nextAt()}, your time.</p>${friendsHTML(d)}` : ''}<div class="ch-keys">${key}</div></div></section>`;
  }

  /** The end of a daily puzzle, in the game's own result sheet: the streak, the friends, and what comes next. */
  function dailyEndHTML() {
    const d = S.daily;
    if (!d || !d.mine) return '<div class="dl-end"><p class="hint">Saving your result…</p></div>';
    const streak = streakText(d);
    return `<div class="dl-end"><p><b>${resultText(d.mine)}</b>${streak ? `<br>${streak}` : ''}</p>${friendsHTML(d)}<p class="hint">The next puzzle comes at ${nextAt()}, your time.</p></div>`;
  }

  /** What is shared: no numbers from the grid, so nobody's puzzle is spoiled. */
  function shareText() {
    const d = S.daily;
    const hearts = d.mine.solved ? '🟩'.repeat(3 - Math.min(3, d.mine.mistakes)) + '🟥'.repeat(Math.min(3, d.mine.mistakes)) : '🟥🟥🟥';
    return `Tableverse daily puzzle ${d.number} (${LEVEL[d.difficulty]})\n${hearts} ${d.mine.solved ? clock(d.mine.seconds) : 'not solved'}${d.streak > 1 ? `\n${days(d.streak)} in a row` : ''}`;
  }

  /** The game of the day: one game put forward, with coins for finishing it in company. */
  function gameDayHTML() {
    const d = S.gameDay, g = d && (S.games || []).find((x) => x.id === d.id);
    if (!g || g.enabled === false) return '';
    const hours = Math.max(1, Math.ceil((Date.parse(d.endsAt) - Date.now()) / 3600000));
    const line = d.done ? `You have had today’s ${d.coins} coins. The next game comes at ${nextAt()}, your time.` : `Finish it with others today for <b>${d.coins} coins</b>.`;
    return `<section class="home-section challenge gameday" aria-label="Game of the day"><span class="gd-art" aria-hidden="true">${gameMark(g)}</span><div class="dl-text"><div class="ch-head"><h2 class="section">Today: ${esc(g.name)}</h2><span class="hint">${hours} ${hours === 1 ? 'hour' : 'hours'} left</span></div>
      <p class="ch-text">${line}</p><div class="ch-keys"><button type="button" class="btn${d.done ? ' ghost' : ''}" data-act="create" data-game="${esc(g.id)}">Open a table</button><button type="button" class="btn ghost" data-act="gameDetail" data-game="${esc(g.id)}">How it goes</button></div></div></section>`;
  }

  /** This month's theme in one row: the badge it gives and how far along you are. */
  function seasonHTML() {
    const s = S.season;
    if (!s || S.guest || S.isGuest) return '';
    const left = Math.max(1, Math.ceil((Date.parse(s.endsAt) - Date.now()) / 86400000)), done = s.games >= s.need;
    return `<section class="home-section challenge season" aria-label="This month"><img src="/badges/season-${esc(s.id)}.webp" alt="" width="88" height="88" loading="lazy"><div class="dl-text"><div class="ch-head"><h2 class="section">${esc(s.name)}</h2><span class="hint">${left === 1 ? 'Last day' : `${days(left)} left`}</span></div>
      <p class="ch-text">${done ? 'This month’s badge is yours. It will not come back.' : `Finish ${s.need} games this month for a badge that never comes back.`}</p>${done ? '' : `<div class="sn-bar"><progress max="${s.need}" value="${Math.min(s.games, s.need)}" aria-label="Games this month"></progress><span>${s.games} of ${s.need}</span></div>`}<button type="button" class="linklike" data-act="openWardrobePage">See what the Shop has this month</button></div></section>`;
  }

  return { gameDayHTML, seasonHTML, dailyCardHTML, dailyEndHTML, shareText, clock };
};
