/* The weekly table challenge: the card on Home and the Friends page, the invitations in the bell, and the sheet that asks friends along.
 * Markup only; app.js owns the state (S.challenge, from GET /api/me/challenge) and sends the requests. */
'use strict';
window.TVChallenge = function TVChallenge({ S, esc }) {
  const face = (p) => (window.TvAvatars ? window.TvAvatars.svg((p && p.avatar) || '🧙', '', (p && p.hat) || undefined, (p && p.outfit) || undefined, (p && p.move) || undefined) : '');
  const daysLeft = (c) => Math.max(1, Math.ceil((Date.parse(c.endsAt) - Date.now()) / 86400000));
  const leftText = (c) => (daysLeft(c) === 1 ? 'Last day' : `${daysLeft(c)} days left`);

  /** A beech rail with one hole for each step of the goal; a peg stands in every step the team has done. */
  const railHTML = (done, target) => `<div class="ch-rail" role="img" aria-label="${done} of ${target} done">${Array.from({ length: target }, (_, i) => `<i class="${i < done ? 'in' : ''}"></i>`).join('')}</div>`;

  function memberHTML(m, c) {
    const need = Math.max(0, c.minGames - m.played);
    const line = m.paid ? `+${c.coins} coins` : `${m.played} ${m.played === 1 ? 'game' : 'games'}`;
    return `<li><span class="social-avatar">${face(m)}</span><span><b>${m.me ? 'You' : esc(m.name)}</b><small${need && c.team.progress ? ` title="${need} more for a share of the coins"` : ''}>${line}</small></span></li>`;
  }

  /** The card. With no team it says what the week asks for; with one it shows the rail and who has played. */
  function cardHTML() {
    const c = S.challenge;
    if (S.guest || S.isGuest || !c || !c.goal) return '';
    const t = c.team;
    const head = `<div class="ch-head"><h2 class="section">${esc(c.goal.title)}</h2><span class="hint">${t && t.done ? 'Done for this week' : leftText(c)}</span></div>`;
    if (!t) {
      const invites = c.invites.map((i) => `<li class="ch-ask"><span><b>${esc(i.by)}</b> wants you on their team</span><span class="bell-btns"><button type="button" class="btn small" data-act="challengeJoin" data-id="${esc(i.id)}">Join</button><button type="button" class="btn ghost small" data-act="challengeDecline" data-id="${esc(i.id)}">No thanks</button></span></li>`).join('');
      const go = S.friends.length ? '<button type="button" class="btn" data-act="challengeInvite">Pick your team</button>' : '<button type="button" class="btn" data-act="openFriendsPage">Find friends</button>';
      return `<section class="home-section challenge" aria-label="This week's table challenge">${head}${railHTML(0, c.goal.target)}<p class="ch-text">${esc(c.goal.text)} Everybody who plays at least ${c.minGames} gets <b>${c.coins} coins</b>.</p>${invites ? `<ul class="ch-invites">${invites}</ul>` : ''}<div class="ch-keys">${go}</div></section>`;
    }
    const room = c.maxTeam - t.members.length - t.invited.length;
    const asked = t.invited.length ? `<p class="ch-text">Asked: ${t.invited.map((p) => esc(p.name)).join(', ')}</p>` : '';
    const text = t.done ? `The team did it. Everybody who played ${c.minGames} games gets ${c.coins} coins.` : `${esc(c.goal.text)} Everybody who plays at least ${c.minGames} gets <b>${c.coins} coins</b>.`;
    return `<section class="home-section challenge${t.done ? ' done' : ''}" aria-label="This week's table challenge">${head}${railHTML(t.progress, c.goal.target)}<p class="ch-text">${text}</p>
      <ul class="ch-team">${t.members.map((m) => memberHTML(m, c)).join('')}</ul>${asked}
      <div class="ch-keys">${room > 0 && !t.done ? '<button type="button" class="btn ghost small" data-act="challengeInvite">Ask a friend</button>' : ''}<button type="button" class="linklike" data-act="challengeLeave">Leave the team</button></div></section>`;
  }

  /** The friends who can be asked, as a list of boxes to tick. */
  function pickHTML() {
    const c = S.challenge, t = c && c.team;
    const taken = new Set(t ? [...t.members, ...t.invited].map((p) => p.username) : []);
    const free = S.friends.filter((f) => !taken.has(f.username));
    const room = c.maxTeam - (t ? taken.size : 1);
    if (!free.length) return '<p class="hint">All your friends are asked already.</p>';
    return `<form id="challengeForm" data-room="${room}"><p class="hint ch-pickline">Pick up to ${room}. They get an invitation, and the games you finish together count from the moment they join.</p>
      <ul class="ch-pick">${free.map((f) => `<li><label><input type="checkbox" name="friend" value="${esc(f.username)}"><span class="social-avatar">${face(f)}</span><span><b>${esc(f.display_name || f.username)}</b><small>${f.online ? 'Online' : `@${esc(f.username)}`}</small></span></label></li>`).join('')}</ul>
      <button type="submit" class="btn" disabled>Send invitations</button></form>`;
  }

  /** The invitations, as rows for the bell. */
  const bellRows = () => ((S.challenge && S.challenge.invites) || []).map((i) => `<li class="bell-row"><span class="social-info"><b>${esc(i.by)}</b><small>wants you on their table challenge team</small></span><span class="bell-btns"><button type="button" class="btn small" data-act="challengeJoin" data-id="${esc(i.id)}">Join</button><button type="button" class="btn ghost small" data-act="challengeDecline" data-id="${esc(i.id)}">No thanks</button></span></li>`).join('');

  return { cardHTML, pickHTML, bellRows };
};
