/* Inviting friends: the card on the Friends page with this account's link, and the line a new friend sees until their welcome gift is paid.
 * Markup only; app.js owns the state (S.invites, from GET /api/me/invites) and sends the requests. */
'use strict';
window.TVInvites = function TVInvites({ S, esc, origin }) {
  const face = (p) => (window.TvAvatars ? window.TvAvatars.svg(p.avatar || '🧙', '', p.hat || undefined, p.outfit || undefined, p.move || undefined) : '');
  const link = () => `${origin}/?from=${encodeURIComponent(S.username || '')}`;
  const ready = () => !S.guest && !S.isGuest && S.invites && S.invites.rules && S.username;
  const games = (n) => `${n} ${n === 1 ? 'game' : 'games'}`;

  /** For somebody who came through a friend's link: what is left until the welcome gift. */
  function welcomeHTML() {
    const w = ready() && S.invites.welcome, r = w && S.invites.rules;
    if (!w) return '';
    const left = Math.max(0, r.games - w.games);
    return `<section class="home-section iv-welcome" aria-label="Your welcome gift"><i class="wd-coin" aria-hidden="true"></i><p><b>${r.friendCoins} coins are waiting for you.</b> ${left ? `Finish ${left === r.games ? '' : 'another '}${games(left)} with other people${w.by ? `, with ${esc(w.by)} for example` : ''}.` : 'Confirm your email address to get them.'}</p></section>`;
  }

  /** The card: a rail with a peg for every friend, the gift, the link and who joined. */
  function cardHTML() {
    if (!ready()) return '';
    const v = S.invites, r = v.rules, giftLeft = Math.max(0, r.giftAt - v.paid), full = v.paid >= r.max;
    const rail = `<div class="ch-rail" role="img" aria-label="${v.paid} of ${r.max} friends">${Array.from({ length: r.max }, (_, i) => `<i class="${i < v.paid ? 'in' : ''}"></i>`).join('')}</div>`;
    const joined = v.friends.map((f) => `<li><span class="social-avatar">${face(f)}</span><span><b>${esc(f.name)}</b><small>${f.done ? 'Settled in' : `${f.games} of ${games(r.games)}`}</small></span></li>`).join('');
    const gift = giftLeft ? `Bring ${giftLeft === r.giftAt ? giftLeft : `${giftLeft} more`} and you can play as <b>${esc(r.gift.name)}</b>.` : `You can play as <b>${esc(r.gift.name)}</b>. Pick your character on your Profile.`;
    return `<section class="home-section challenge invites" aria-label="Bring a friend"><div class="iv-top"><span class="iv-gift" aria-hidden="true">${window.TvAvatars ? window.TvAvatars.svg(r.gift.id, '') : ''}</span><h2 class="section">Bring a friend</h2>
      <p class="ch-text">${full ? `You brought ${r.max} friends, and that is as many as we pay for. Your link still works.` : `Send your link to somebody new. Once they finish ${games(r.games)} with other people, you get <b>${r.coins} coins</b> and they get <b>${r.friendCoins}</b>.`}</p><p class="ch-text">${gift}</p></div>${rail}
      <div class="iv-link"><input type="text" readonly value="${esc(link())}" aria-label="Your invite link"><button type="button" class="btn" data-act="inviteShare">${navigator.share ? 'Share link' : 'Copy link'}</button></div>
      ${joined ? `<ul class="ch-team">${joined}</ul>` : ''}</section>`;
  }

  /** In the Shop, where coins are short: the same offer in one line. */
  function shopHTML() {
    if (!ready() || S.invites.paid >= S.invites.rules.max) return '';
    const r = S.invites.rules;
    return `<section class="iv-shop" aria-label="Bring a friend"><i class="wd-coin" aria-hidden="true"></i><p><b>${r.coins} coins for every friend you bring</b><span>They get ${r.friendCoins}. Paid once they finish ${games(r.games)} with other people.</span></p><div class="iv-shop-keys"><button type="button" class="btn small" data-act="inviteShare">${navigator.share ? 'Share link' : 'Copy link'}</button><button type="button" class="linklike" data-act="openInvite">Who has joined</button></div></section>`;
  }

  return { cardHTML, welcomeHTML, shopHTML, link };
};
