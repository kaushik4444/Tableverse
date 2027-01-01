/* Card Table client: connection, home, lobby. Games render themselves via CardTable.register(). */
(() => {
  'use strict';

  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  /** The Tableverse lockup: the red pawn and the name in lower case (docs/BRAND.md). */
  // the mark, "Your Seat": the table from above, with your seat in the colour of the main key (the same drawing as scripts/brand/build-brand.js)
  const HOP = '<span class="hop" aria-hidden="true"><i></i><i></i><i></i></span>'; // the waiting pegs
  const MARK = '<svg class="tv-mark" viewBox="0 0 100 100" width="40" height="40" aria-hidden="true" focusable="false"><path class="s" d="M27.93 8.5A47 47 0 0 1 72.07 8.5A7 7 0 0 1 65.49 20.86A33 33 0 0 0 34.51 20.86A7 7 0 0 1 27.93 8.5ZM91.5 27.93A47 47 0 0 1 91.5 72.07A7 7 0 0 1 79.14 65.49A33 33 0 0 0 79.14 34.51A7 7 0 0 1 91.5 27.93ZM8.5 72.07A47 47 0 0 1 8.5 27.93A7 7 0 0 1 20.86 34.51A33 33 0 0 0 20.86 65.49A7 7 0 0 1 8.5 72.07Z"/><path class="y seat-halo" d="M72.07 91.5A47 47 0 0 1 27.93 91.5A7 7 0 0 1 34.51 79.14A33 33 0 0 0 65.49 79.14A7 7 0 0 1 72.07 91.5Z"/><circle class="t" cx="50" cy="50" r="28.5"/><g transform="translate(43 48) rotate(-14)"><rect class="c" x="-11" y="-15" width="22" height="30" rx="4.4"/><circle class="d" cx="-3" cy="-4" r="4.6"/></g><g transform="translate(60 58) rotate(12)"><rect class="d" x="-9.25" y="-9.25" width="18.5" height="18.5" rx="4.4"/><circle class="c" cx="-4.6" cy="-4.6" r="2.1"/><circle class="c" cx="0" cy="0" r="2.1"/><circle class="c" cx="4.6" cy="4.6" r="2.1"/></g></svg>';
  const BRAND = MARK + '<span>tableverse</span>';
  const ico = (n, c) => (window.TvIcons ? window.TvIcons.svg(n, c) : '');
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch { /* private mode */ } },
    remove(k) { try { localStorage.removeItem(k); } catch { /* private mode */ } },
  };
  // Older versions kept a bearer token here. The session is now an HttpOnly cookie, so the old value is never used: delete it.
  store.remove('ct_token');
  store.remove('ct_recent'); // recent tables used to be kept per browser; they now live on the account
  store.remove('ct_ann_ids'); // guest banner dismissals before revisions (id and text): never read again

  const $app = document.getElementById('app');
  if (window.TvStill) window.TvStill.hold($app); // pictures that did not change stay through a redraw (public/motion.js)
  const $banner = document.getElementById('banner');
  const $toasts = document.getElementById('toasts');

  let sessionGen = 0; // bumped when the signed-in account changes, so an answer for the previous account is dropped
  let settingsRedraw = null; // redraws the open Settings dialog (set by openSettingsDialog)
  let colourEquip = Promise.resolve(); // colour saves go one after another, so the last pick is the one the server keeps
  let colourEquipPending = 0; // colour picks still waiting to be saved
  let colourRev = 0; // bumped on every colour pick, so a shop read that started before a pick cannot put the old colour back
  let colourSettled = 0; // bumped when a colour save finishes, so a read sent before the save cannot put the old colour back either
  /** A mark of the colour saves at this moment; a read whose mark is unchanged when it arrives is newer than every save. */
  function colourMark() { return colourRev + ':' + colourSettled; }
  // how long a seat change may hold the seat controls while waiting for the server's state (a fallback; an error or the new order ends it sooner)
  const SEAT_CHANGE_FALLBACK_MS = 10000;
  const S = {
    id: null,
    token: '', // short-lived websocket auth credential (never persisted)
    csrf: '', // fetched from the server (cookie-backed), never stored
    emailVerified: false,
    email: '',
    name: store.get('ct_name') || '',
    username: store.get('ct_username') || '',
    games: [],
    communityLink: '', // the WhatsApp Community link (admin console); '' hides it
    instagramLink: '', // the Instagram profile link (admin console); '' hides it
    gameQuery: '', // the Home search text
    gameSeats: 'all', // the Home player-count filter: all, 2, 34 or 5
    gamesLoaded: false, // the game list has arrived at least once (an empty list is then an answer, not a loading state)
    gamesFailed: false, // the guest request for the list failed and nothing has arrived since
    room: null,
    view: null,
    ready: false,
    draftCode: '',
    avatar: store.get('ct_avatar') || '',
    outfit: null, move: null, cheer: null, // the shop outfit, move and win celebration worn
    hat: null, // the shop hat worn (an id from the shop), from the server's welcome
    shop: { data: null, loading: false, error: '', busy: '' }, // coins and hats (Wardrobe); data comes from GET /api/me/shop
    avatars: [],
    emotes: [],
    reactions: [], // the emoji that can be put under a table chat message (sent by the server in welcome)
    named: !!store.get('ct_name'),
    chat: [],
    chatOpen: false,
    chatTab: 'table', // the open channel: 'table' or 'public' (see openChat)
    pchat: [], // public chat history (the server's pchatlog / pchat frames)
    punread: 0,
    pReplyTo: null,
    pOnline: 0, // public chat members (pmembers.count)
    wantPublic: false, // joined the public chat; the welcome sends pjoin again after a reconnect
    reportMenuFor: null, // message id whose report reason menu is open; kept in state so redraws keep it
    unread: 0,
    skew: 0, // server clock minus this device's clock, for the turn countdown
    announcement: '',
    banners: [], // managed announcements from /api/announcements (server decides schedule, audience and dismissals)
    isStaff: false, // a hint for showing the menu entry only; the server checks the role on every admin request
    dismissedAnnouncement: store.get('ct_ann'), // the text that was dismissed, so a changed announcement shows again
    recentTables: [], // the signed-in player's recent tables, from the server (follow the account across devices)
    friends: [],
    friendRequests: { incoming: [], outgoing: [] },
    invitations: { incoming: [], outgoing: [] },
    socialLoading: false,
    season: null, // this month: its theme and the games finished in it
    plans: null, // game nights and cups, from GET /api/me/plans
    notify: null, // notifications: { key, prefs, on } (on: this device gets them)
    daily: null, // the daily puzzle, from GET /api/me/daily (a visitor gets only its number and difficulty, from GET /api/games)
    challenge: null, // this week's table challenge, from GET /api/me/challenge
    socialError: '',
    socialNotice: '',
    friendSearch: [],
    friendSearchBusy: false,
    inviteFriendOptions: '',
    friendQuery: '',
    page: 'home', // 'home' | 'profile' | 'player' (a public profile); the table and game screens take over while a room is open
    profile: null, // own profile page: { loading, error, data, tab, history }
    player: null, // a public profile page: { username, loading, error, data }
    publicTables: [],
    rejoin: [], // running games where a bot is playing this player's seat
    avatarOpen: false,
    pendingModalTarget: null, // player id acted on by an open modal (make host / kick)
    menuOpen: false, // the account dropdown in the top bar
    bellOpen: false, // the notifications dropdown in the top bar
    toolsOpen: false, // the "more" menu in a game's toolbar
    wnSeen: store.get('ct_wn_seen') || '', // the last What's new version this person opened
    sessionListOpen: store.get('ct_sessions_open') !== '0',
    guest: false, // true when the home screen is the public snapshot (no socket, no session)
    isGuest: false, // a guest session: a temporary account made by "Play as a guest" (lib/guestPolicy.js)
    role: null, // owner | admin | user | guest, once known (decides which games are open, see gameOpenFor)
    guestPlay: false, // the server allows new guest sessions (GUEST_PLAY_ENABLED)
    guestHours: 72, // how long a guest session lasts, from the server
    signingIn: false, // logged in on the server, waiting for the socket's welcome: the top bar shows the profile and taps are blocked
    auth: null, // the open auth sheet: 'login' or 'register'
    requireEmailVerification: true, // current server policy; secure default until the server says otherwise
    pending: [], // play actions that wait for a successful login, then run once the lobby opens
  };
  const plugins = {};
  let ws = null;
  let retry = 0;
  let loginBusy = false;
  let wasMyTurn = false;
  // After a reconnect the server may no longer have this table (a restart, or the table was closed while this device slept).
  // It then sends no state and no 'left', so a table still on screen with no fresh state is dropped after a short wait.
  let welcomeSeq = 0, stateSeq = 0, staleRoomTimer = null;
  let nameTimer = null;

  function toast(text) {
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = text;
    $toasts.appendChild(el);
    setTimeout(() => el.remove(), Math.max(3200, String(text).length * 60)); // a long message stays long enough to read
  }

  /**
   * One line of a game log, the same for every game. Engines log { by, card }: Wizard writes whole sentences under
   * "System" (the names are already inside), the other games put the actor in `by` and only the action in `card`
   * ("played 12", "folds", "bids 16"). Showing `card` alone is what dropped the names.
   */
  const logLine = (e) => {
    if (typeof e === 'string') return e.trim();
    const text = String((e && (e.card || e.text)) || '').trim();
    const by = String((e && e.by) || '').trim();
    if (!by || by === 'System' || by === 'Table' || text.startsWith(by)) return text;
    return `${by} ${text}`;
  };


  // This node lives outside #app, whose innerHTML is replaced on every game update.
  // Keeping it mounted lets assistive technology observe text changes reliably.
  function announceStatus(text) {
    let node = document.getElementById('game-status-announcer');
    if (!node) {
      node = document.createElement('div');
      node.id = 'game-status-announcer';
      node.className = 'game-status-announcer';
      node.setAttribute('role', 'status');
      node.setAttribute('aria-live', 'polite');
      node.setAttribute('aria-atomic', 'true');
      document.body.appendChild(node);
    }
    const next = String(text || '').trim();
    if (node.textContent !== next) node.textContent = next;
  }

  const isSpectator = () => !!(S.room && (S.room.spectators || []).some((s) => s.id === S.id));
  /** Other people are still playing this game with us: leaving then counts as a loss. Against bots only it does not. */
  const otherHumansPlaying = () => !!(S.room && S.room.status === 'playing' && !isSpectator() && (S.room.members || []).some((m) => m.id !== S.id && !m.bot));
  /** What leaving now does, as the server decides it: 'counts' (a loss), 'abandons' (the game is abandoned, only final penalties count) or 'abandoned'. */
  const leaveInfo = () => (S.room && S.room.leaveInfo) || { abandoned: false, pending: [], counts: {}, done: [] };
  /** What leaving now does for this player: 'done' (their own game is over: they keep the result), 'counts' (a loss), 'abandons' (someone else's penalty is pending) or 'abandoned'. */
  const leaveState = () => { const li = leaveInfo(); if ((li.done || []).includes(S.id)) return 'done'; if (li.abandoned) return 'abandoned'; return li.pending.some((id) => id !== S.id) ? 'abandons' : 'counts'; };
  /** How many times this player has left this game. The third leave is final: its penalty stays even after a rejoin. */
  const leavesSoFar = () => leaveInfo().counts[S.id] || 0;
  /** Extra sentence for the prompt when this leave would be the third (or a later) one. */
  const finalLeaveNote = () => (leavesSoFar() >= 2 ? ' This would be your third leave in this game: the penalty is final, and coming back inside the time window does not remove it.' : '');
  /** One sentence for the profile and leave prompts, matching what leaving now actually does. */
  const leaveConsequence = () => {
    const state = leaveState();
    if (state === 'done') return ' Your part of this game is over, so leaving costs nothing and you keep your result.';
    if (state === 'abandons') return ' Another player has already left, so leaving now abandons the game: only non-final penalties are removed; final penalties still count.';
    if (state === 'abandoned') return ' The game is already abandoned, so leaving costs nothing.';
    return ' Leaving counts as a loss for you.';
  };
  /** How long a person who leaves may take the seat back, as the server sets it (REJOIN_GRACE_SECONDS). */
  const rejoinWithin = () => { const s = (S.room && S.room.rejoinWindowSeconds) ?? 120; return s % 60 === 0 ? (s / 60) + ' minute' + (s === 60 ? '' : 's') : s + ' seconds'; };
  /** Every leave goes through here: with other people still playing, ask first, because the leave may cost something. */
  /** The result is written in the background and can finish after the player has left: refresh the level a few times. */
  function scheduleLevelRefresh() {
    refreshLevel();
    setTimeout(refreshLevel, 4000);
    setTimeout(refreshLevel, 15000);
  }
  /** Leaves the table. A finished game refreshes the level once the result is written, even if the player leaves early. */
  function leaveNow() {
    if (S.room && S.room.status === 'finished') scheduleLevelRefresh();
    send({ t: 'leave' });
  }
  /** A seated player at a one-seat table that is still playing: its toolbar button ends the game rather than leaving it. */
  const soloGame = () => Boolean(S.room && S.room.seats === 1 && S.room.status === 'playing' && !isSpectator());
  function requestLeave() {
    if (!otherHumansPlaying()) { leaveNow(); return; }
    const state = leaveState();
    if (state === 'done') { leaveNow(); return; } // home or out already: the result stands, so there is nothing to warn about
    if (state === 'abandoned') {
      openModal('Leave game?', '<p class="hint">The game is already abandoned, so leaving costs nothing. A bot takes your seat, and the others keep playing. You can watch the game from the home screen.</p><div class="row" style="margin-top:12px;gap:10px"><button type="button" class="btn ghost small" data-modal-close>Stay</button><button type="button" class="btn danger" data-modal-act="leaveGameConfirm">Leave</button></div>');
      return;
    }
    if (state === 'abandons') {
      openModal('Leave game?', '<p class="hint">Another player has already left, so leaving now abandons the game. Only non-final penalties are removed; final penalties still count, and the people who stayed get no result.' + finalLeaveNote() + ' A bot takes your seat. Once the game is abandoned, you cannot take your seat back. You can watch the game from the home screen.</p><div class="row" style="margin-top:12px;gap:10px"><button type="button" class="btn ghost small" data-modal-close>Stay</button><button type="button" class="btn danger" data-modal-act="leaveGameConfirm">Leave and abandon the game</button></div>');
      return;
    }
    openModal('Leave game?', '<p class="hint">Are you sure? Leaving counts as a loss for you if the game finishes.' + finalLeaveNote() + ' A bot takes your seat, and the others keep playing. If another player also leaves, the game is abandoned: only non-final penalties are removed; final penalties still count. You can take your seat back from the home screen within ' + rejoinWithin() + ' of your first leave in this game. The time does not restart if you leave and come back again. After that the bot keeps the seat. Taking your seat back removes only non-final penalties; a final penalty still counts. Once the game is abandoned, you cannot take your seat back.</p><div class="row" style="margin-top:12px;gap:10px"><button type="button" class="btn ghost small" data-modal-close>Stay</button><button type="button" class="btn danger" data-modal-act="leaveGameConfirm">Leave and count as a loss</button></div>');
  }

  window.CardTable = Object.assign(window.CardTable || {}, {
    esc,
    soloGame,
    toast,
    register: (id, p) => { plugins[id] = p; },
    announceStatus,
    chat: {
      button: () => `<button class="btn ghost small chat-btn" data-act="chat" aria-label="Open chat">${ico('chat')}<span class="cb" ${S.unread + S.punread ? '' : 'hidden'}>${S.unread + S.punread}</span></button>`,
      /** The public chat button in the top bar: opens the panel on Public chat. Its badge counts public messages only. */
      publicButton: () => `<button type="button" class="btn ghost small tb-chat chat-btn" data-act="chat" data-tab="public" aria-label="Public chat${S.punread ? `, ${S.punread} unread` : ''}" title="Public chat">${ico('globe')}<span class="cb" ${S.punread ? '' : 'hidden'}>${S.punread}</span></button>`,
    },
    // Shared toolbar seed: sound, chat, reactions, game-specific controls, then leave.
    // A solo game is ended, not left: its button says so (the score counts as the game ended)
    /** Shows the others where this player is aiming (Bowling). Lost when offline: the roll itself is what counts. */
    sendAim: (aim) => { send({ t: 'aim', ...aim }); },
    /** In a voice call, speaking or listening: the table music rests. */
    voiceOn: () => Boolean(voice && voice.state.joined && !(voice.state.muted && voice.state.deafened)),
    toolbarSeed: (midHTML, leaveKey, cls) => { const solo = window.CardTable.soloGame(); return `<div class="${cls || 'row'}" data-table-tools${cls ? '' : ' style="gap:6px"'}>${window.CardTable.sound.button()}${window.CardTable.chat.button()}<button class="btn ghost small" data-act="emotes" aria-label="Send a reaction">${ico('smile')}</button>${midHTML}${solo ? (S.room.daily ? '<button class="btn ghost small" data-act="leave" aria-label="Leave, your grid is kept">Leave</button>' : '<button class="btn ghost small" data-act="leave" aria-label="End game">End game</button>') : `<button class="btn ghost small" data-act="leave" aria-label="Leave table">${ico('close')}</button>`}</div>`; },
  });

  const gameMeta = (id) => S.games.find((g) => g.id === id);
  // the game's own piece, a render from public/pieces; a game without one falls back to its SVG mark (public/game-marks.js), then its icon
  const PIECES = new Set(['archery', 'bingo', 'bowling', 'carrom', 'chess', 'colorclash', 'cuppong', 'darts', 'dotsboxes', 'fallingblocks', 'fourinarow', 'gofish', 'hiddenminers', 'ludo', 'memorymatch', 'mindicoat', 'penaltyrows', 'placeanimal', 'poker', 'pool', 'propertyrivals', 'resourceisles', 'seabattle', 'secretclues', 'smashbricks', 'snakesladders', 'stagerummy', 'sudoku', 'themind', 'tictactoe', 'twentynine', 'wildweather', 'wizard']);
  const gameMark = (g) => (PIECES.has(g.id) ? `<img class="gpiece" src="/pieces/${g.id}.webp" alt="" width="480" height="480" loading="lazy" decoding="async">` : window.GameMarks ? window.GameMarks.html(g.id, g.icon || '') : esc(g.icon || '🎴'));
  /** The account reminder for a guest on this page (lib/guest.js decides whether it may show now); '' for everybody else. */
  const guestNudge = (ctx) => (S.isGuest && window.TvGuest ? window.TvGuest.nudgeHTML(ctx, { guest: true, hours: S.guestHours }) : '');
  const addNudge = (ctx) => {
    const host = $app.querySelector('main, .page');
    if (!host || host.querySelector(`.guest-nudge[data-guest-ctx="${ctx}"]`)) return; // a reminder already on screen is not repeated
    const n = guestNudge(ctx);
    if (n) host.insertAdjacentHTML('afterbegin', n);
  };
  /** May this viewer play the game now: the owner's access mode (public/game-access.js) for this viewer's role. Before the
   *  viewer is known (the public page), only a game open to everybody counts. The server is the authority. */
  const gameOpenFor = (g) => {
    if (!g) return false;
    if (S.role && window.TvGameAccess && g.access) return window.TvGameAccess.allows(g.access, S.role);
    return g.enabled !== false;
  };
  /** Locked only because this viewer is a guest: a registered player could play it, so the account prompt applies. */
  const guestLockedFor = (g) => !!g && !gameOpenFor(g) && S.role === 'guest' && !!window.TvGameAccess && window.TvGameAccess.allows(g.access, 'user');
  // Invites point at /play/<game>#CODE so chat apps' preview bots see the game card, but only for a game a signed-out visitor may see
  // (the server serves /play/<game> for those alone). Any other game keeps /#CODE, which reaches the app's sign-in and admission checks.
  const signedOutSees = (g) => !!g && g.enabled !== false && (!window.TvGameAccess || !g.access || window.TvGameAccess.allows(g.access, 'guest'));
  const inviteUrl = () => (signedOutSees(gameMeta(S.room.gameId)) ? `${location.origin}/play/${S.room.gameId}#${S.room.code}` : `${location.origin}/#${S.room.code}`);
  const safeTableUrl = () => S.room && S.room.visibility === 'public' ? inviteUrl() : `${location.origin}/`;

  // ------------------------------------------------------------ how to play: cards
  // Each rule paragraph of a game is one card (the "made with our own cards" notice goes under the last one). Games can draw
  // a picture for a card: CardTable.howtoArt[gameId] = (cardIndex, game) => html; without one the game's mark is shown.
  // The cards open by themselves the first time someone is seated in a running game, and from "How to play" in the ⋯ menu.
  window.CardTable.howtoArt = window.CardTable.howtoArt || {};
  const OWN_GAME = /made with our own cards/i;
  function howtoCards(g) {
    const rules = g.rules || [], titles = g.ruleTitles || [];
    const cards = [];
    let note = '';
    rules.forEach((text, i) => {
      if (OWN_GAME.test(text)) { note = text; return; }
      cards.push({ title: titles[i] || `Step ${cards.length + 1}`, text, art: i });
    });
    const variants = (g.options || [])
      .filter((o) => (o.type === 'select' || o.desc) && !o.noRules)
      .map((o) => {
        if (o.type === 'boolean') return `<dt>${esc(o.label)}</dt><dd>${esc(o.desc)}</dd>`;
        return o.choices.filter((c) => c.value !== o.default || o.choices.length > 2).map((c) => `<dt>${esc(o.label)}: ${esc(c.label)}</dt><dd>${esc(c.desc)}</dd>`).join('');
      })
      .join('');
    if (variants) cards.push({ title: 'Options', html: `<dl class="variants">${variants}</dl>`, art: -1 });
    return { cards, note };
  }

  let howtoOpen = null; // the open overlay, so there is only ever one
  /** A game's sheet from its tile: the name, what it is, the seats, Create table and How to play. */
  function showGameSheet(gameId) {
    const g = gameMeta(gameId);
    if (!g) return;
    document.querySelectorAll('.game-sheet-overlay').forEach((o) => o.remove());
    const open = gameOpenFor(g);
    const opener = document.activeElement;
    const inerted = [...document.body.children].filter((n) => n.tagName !== 'SCRIPT' && n.id !== 'toasts' && n.id !== 'liveStatus' && !n.hasAttribute('inert'));
    const el = document.createElement('div');
    el.className = 'overlay game-sheet-overlay';
    el.innerHTML = `
      <section class="game-sheet panel" role="dialog" aria-modal="true" aria-labelledby="gsTitle" style="--accent:${esc(g.accent || '#7b4bd0')}">
        <button class="gs-close" type="button" data-gs="close" aria-label="Close">×</button>
        <span class="gs-art" aria-hidden="true">${gameMark(g)}</span>
        <div class="gs-head">
          <div>
            <h2 id="gsTitle" tabindex="-1">${esc(g.name)} ${g.beta ? '<span class="beta-tag" title="Experimental: still being improved">Beta</span>' : ''}</h2>
            <p class="gs-seats">${esc(range(g.seats))}</p>
          </div>
        </div>
        <p class="gs-tagline">${esc(g.tagline)}</p>
        ${gameNoteFor(g, open)}
        <div class="gs-actions row">
          <button class="btn" type="button" data-act="create" data-game="${esc(g.id)}"${open || guestLockedFor(g) ? '' : ' aria-disabled="true"'}${!open && !guestLockedFor(g) && g.access === 'admins' ? ` title="${DEV_OFF_TEXT}"` : ''}>Start a table</button>
          <button class="btn ghost" type="button" data-act="rules" data-game="${esc(g.id)}">How to play</button>
          ${open && g.seats.max > 1 ? `<button class="btn ghost" type="button" data-act="learn" data-game="${esc(g.id)}">Play the bots</button>` : ''}
        </div>
        ${g.id === 'wizard' ? `<p class="game-extra">${S.guest ? '<button type="button" class="linklike" data-act="showLogin">Log in for the offline scorecard</button>' : '<a href="/scorecard.html?game=wizard">Offline scorecard</a>'}</p>` : ''}
      </section>`;
    const close = () => {
      inerted.forEach((n) => n.removeAttribute('inert'));
      el.remove();
      document.removeEventListener('keydown', onKey, true);
      if (opener && opener.isConnected && opener.focus) opener.focus();
    };
    const onKey = (e) => {
      if (e.key !== 'Escape') return;
      if (document.getElementById('auth-overlay') || document.getElementById('modal-overlay')) return; // a sheet opened on top handles its own Escape
      e.stopPropagation(); close();
    };
    el.addEventListener('click', (e) => {
      if (e.target === el || e.target.closest('[data-gs="close"]')) return close();
      // Create table or How to play: leave the sheet first, then run the action. The sheet sits outside $app, so the page's action router never sees these taps.
      const act = e.target.closest('[data-act="create"], [data-act="rules"], [data-act="learn"]');
      if (act) { close(); if (!act.disabled) actions[act.dataset.act](act, e); }
    });
    inerted.forEach((n) => n.setAttribute('inert', ''));
    document.addEventListener('keydown', onKey, true);
    document.body.appendChild(el);
    el.querySelector('h2').focus();
  }
  /** The tips of the first game: only for a seated player in a running game, and not while something else is in front. */
  function syncCoach() {
    if (!window.TvCoach) return;
    const r = S.room, g = gateInfo();
    window.TvCoach.sync(r && r.gameId, S.view, Boolean(r && r.status === 'playing' && !isSpectator() && !howtoOpen && !r.paused && !(g && g.seated && !g.youReady)));
  }
  /** "Play the bots": a table of your own that starts at once with easy bots, and tips instead of the rule cards. */
  let learning = '';
  function startLearning(r) {
    if (!learning || !r || r.gameId !== learning || r.status !== 'lobby' || r.hostId !== S.id) return;
    learning = '';
    store.set(`tv_howto_${r.gameId}`, '1');
    if (window.TvCoach) window.TvCoach.start(r.gameId);
    if (r.members.length > 1) return; // somebody sat down already: it is an ordinary table now
    if (r.options && 'bots' in r.options) send({ t: 'setOptions', options: { ...r.options, bots: 'easy' } });
    send({ t: 'start' });
  }
  function showRules(gameId, opts = {}) {
    const g = gameMeta(gameId);
    if (!g) return;
    if (howtoOpen) howtoOpen.close();
    const { cards, note } = howtoCards(g);
    if (!cards.length) return;
    let i = 0;
    const el = document.createElement('div');
    el.className = 'overlay ht-overlay';
    // the live regions stay announced while the How-to sheet is open (reconnect and duplicate-tab messages)
    const inerted = [...document.body.children].filter((n) => n.tagName !== 'SCRIPT' && n.id !== 'toasts' && n.id !== 'liveStatus' && !n.hasAttribute('inert'));
    const opener = document.activeElement;
    const close = () => {
      inerted.forEach((n) => n.removeAttribute('inert'));
      el.remove();
      howtoOpen = null;
      syncCoach();
      store.set(`tv_howto_${gameId}`, '1');
      // A redraw can replace the opener while the dialog is open.
      const back = opener && opener.isConnected && opener.focus ? opener
        : document.querySelector(`button[data-act="rules"][data-game="${CSS.escape(gameId)}"]:not([hidden], [hidden] *)`) || document.querySelector('.tb-more-btn');
      if (back && back.focus) back.focus();
    };
    const paint = () => {
      const c = cards[i], last = i === cards.length - 1;
      const artFn = window.CardTable.howtoArt[gameId];
      const art = (c.art >= 0 && artFn && artFn(c.art, g)) || `<span class="ht-mark">${gameMark(g)}</span>`;
      // The sheet stays in place between cards (only its contents change), so its size and entrance animation do not repeat per card.
      const inner = `
        <div class="ht-kicker">How to play ${esc(g.name)} · ${i + 1} of ${cards.length}</div>
        <h2 tabindex="-1">${esc(c.title)}</h2>
        <div class="ht-art" aria-hidden="true">${art}</div>
        ${c.html || `<p class="rule">${esc(c.text)}</p>`}
        ${last && note ? `<p class="ht-note">${esc(note)}</p>` : ''}
        <div class="ht-dots" aria-hidden="true">${cards.map((_, k) => `<i class="${k === i ? 'on' : ''}"></i>`).join('')}</div>
        <div class="row ht-actions">${i > 0 ? '<button class="btn ghost" type="button" data-ht="back">Back</button>' : ''}${last ? '<button class="btn" type="button" data-ht="done" data-close="1">Got it</button>' : '<button class="btn" type="button" data-ht="next">Next</button>'}${last ? '' : '<button class="btn ghost" type="button" data-ht="done" data-close="1">Skip</button>'}</div>
      `;
      if (el.firstElementChild) el.firstElementChild.innerHTML = inner;
      else el.innerHTML = `<div class="sheet ht-sheet" role="dialog" aria-modal="true" aria-label="How to play ${esc(g.name)}">${inner}</div>`;
      const sheet = el.firstElementChild;
      sheet.scrollTop = 0;
      const primary = sheet.querySelector('[data-ht="next"], [data-ht="done"]');
      const buttonBounds = primary.getBoundingClientRect();
      const sheetBounds = sheet.getBoundingClientRect();
      // When the action is clipped, start keyboard focus at the card's heading.
      const target = buttonBounds.bottom <= sheetBounds.bottom - sheet.clientTop ? primary : sheet.querySelector('h2');
      target.focus({ preventScroll: true });
    };
    el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-ht]');
      if (e.target === el) return close();
      if (!b) return;
      if (b.dataset.ht === 'next') { i = Math.min(cards.length - 1, i + 1); paint(); }
      else if (b.dataset.ht === 'back') { i = Math.max(0, i - 1); paint(); }
      else close();
    });
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); close(); }
      else if (e.key === 'ArrowRight' && i < cards.length - 1) { i++; paint(); }
      else if (e.key === 'ArrowLeft' && i > 0) { i--; paint(); }
      else if (e.key === 'Tab') { // keep focus inside the card
        const f = [...el.querySelectorAll('button')];
        if (!f.length) return;
        const first = f[0], lastB = f[f.length - 1];
        if (e.shiftKey && (document.activeElement === first || document.activeElement === el.querySelector('h2'))) { e.preventDefault(); lastB.focus(); }
        else if (!e.shiftKey && document.activeElement === lastB) { e.preventDefault(); first.focus(); }
        else if (!el.contains(document.activeElement)) { e.preventDefault(); first.focus(); }
      }
    });
    document.body.appendChild(el);
    inerted.forEach((n) => n.setAttribute('inert', ''));
    howtoOpen = { close };
    paint();
  }
  window.CardTable.showRules = showRules;

  /** The first time someone is seated in a running game of this kind on this device, the cards open by themselves. */
  function autoHowTo() {
    const r = S.room;
    if (!r || r.status !== 'playing' || isSpectator() || howtoOpen || store.get('tv_howto_all') || store.get(`tv_howto_${r.gameId}`)) return;
    store.set(`tv_howto_${r.gameId}`, '1'); // decided once: a closed or skipped card is not shown again
    if (window.TvCoach) window.TvCoach.start(r.gameId); // and the tips of the first game follow (public/coach.js)
    showRules(r.gameId, { auto: true });
  }

  // ------------------------------------------------------------ auth + connection
  // Every click that waits on the server puts up the hopping pegs that blocks all other taps until the answer arrives.
  // Socket messages (table actions) clear it when the server answers; HTTP actions use withBusy().
  const BUSY_LABELS = {
    join: 'Joining table…', create: 'Creating your table…', start: 'Starting the game…', rematch: 'Setting up another game…', sit: 'Taking your seat…', night: 'Opening the table…', cup: 'Opening the table…', daily: 'Opening your puzzle…', leave: 'Leaving…',
    addBot: 'Adding a bot…', removeBot: 'Removing the bot…', setSeats: 'Updating seats…', setOptions: 'Saving table options…', setVisibility: 'Updating the table…',
    makeHost: 'Making them the host…', kick: 'Removing the player…', block: 'Blocking…', unblock: 'Unblocking…', report: 'Sending your report…',
  };
  // Quick table tweaks: if the server somehow stays silent, give up sooner than for joining or starting a game.
  const BUSY_FAST = new Set(['addBot', 'removeBot', 'setSeats', 'setOptions', 'setVisibility', 'makeHost', 'kick', 'block', 'unblock', 'report']);
  const BUSY_MOD = new Set(['block', 'unblock', 'report']); // answered with a 'notice' or 'blocks' message instead of a new table state
  let busyTimer = null;
  let busyKind = '';
  let httpBusy = 0; // HTTP actions in flight: socket messages must not take their wait card away
  let httpBusyEpoch = 0;
  let busyFocus = null;
  const inerted = [];
  function showBusy(label, ms = 20000, kind = '') {
    let el = document.getElementById('busyBlock');
    if (!el) {
      el = document.createElement('div');
      el.id = 'busyBlock'; el.className = 'busy-block'; el.setAttribute('role', 'alert'); el.setAttribute('aria-live', 'assertive');
      el.innerHTML = `<div class="busy-card">${HOP}<b></b></div>`;
      document.body.appendChild(el);
    }
    el.querySelector('b').textContent = label;
    busyKind = kind;
    // Nothing behind the wait card can be tapped, tabbed to or typed into: the app, open dialogs, the chat panel.
    // Chat block/report act in place on the open chat, which keeps keyboard focus on the button the person used, so they
    // get the wait card (taps are blocked) but are not made inert.
    if (!inerted.length && !BUSY_MOD.has(kind)) {
      busyFocus = document.activeElement && document.activeElement !== document.body ? document.activeElement : null;
      for (const n of document.body.children) {
        if (n === el || n.id === 'toasts' || n.id === 'liveStatus' || n.id === 'banner' || n.tagName === 'SCRIPT' || n.hasAttribute('inert')) continue; // the live regions stay announced
        n.setAttribute('inert', '');
        inerted.push(n);
      }
    }
    clearTimeout(busyTimer);
    busyTimer = setTimeout(() => {
      const wasSigningIn = S.signingIn;
      if (httpBusy) { httpBusy = 0; httpBusyEpoch++; }
      reqVeilOwned = false; // the veil is gone: a request that settles later must not hide a veil that comes after it
      // The person was told to try again. Requests still waiting stop counting toward the veil, so they cannot bring it back;
      // a request started later counts again.
      reqPending.clear();
      clearTimeout(reqVeilTimer); reqVeilTimer = null;
      S.signingIn = false;
      hideBusy();
      toast('That is taking longer than usual. Check your connection and try again.');
      if (wasSigningIn) render(); // back to Log in / Sign up if the sign-in never finished
    }, ms);
  }
  function hideBusy() {
    clearTimeout(busyTimer);
    busyKind = '';
    const el = document.getElementById('busyBlock');
    if (el) el.remove();
    for (const n of inerted.splice(0)) n.removeAttribute('inert');
    // an inert subtree drops keyboard focus: give it back before the next redraw reads it
    if (busyFocus && busyFocus.isConnected) { try { busyFocus.focus({ preventScroll: true }); } catch { /* ignore */ } }
    busyFocus = null;
  }
  /** Run an HTTP action behind the wait card. Always clears it, whether the action worked or threw. */
  async function withBusy(label, fn) {
    const epoch = httpBusyEpoch;
    httpBusy++;
    showBusy(label);
    try { return await fn(); } finally {
      if (epoch === httpBusyEpoch) { httpBusy--; if (!httpBusy && !reqVeilOwned) hideBusy(); }
    }
  }
  // Every user-started request (postJson / getJson) shows a loading veil if it is still running after a short delay,
  // so quick answers do not flash. Background polls pass { quiet: true } and never show it.
  let reqPending = new Set(); // requests that may still own the veil; a timed-out veil clears it
  let reqVeilTimer = null;
  let reqVeilOwned = false;
  // After 350 ms, take the veil unless another action holds it. If one does, look again shortly: the veil must still come
  // when that action releases it while this request is still waiting.
  function armReqVeil() {
    reqVeilTimer = setTimeout(() => {
      reqVeilTimer = null;
      if (reqPending.size === 0 || reqVeilOwned) return;
      if (httpBusy || document.getElementById('busyBlock')) { armReqVeil(); return; }
      reqVeilOwned = true;
      showBusy('Loading…', 20000, 'load');
    }, 350);
  }
  async function trackRequest(opts, fn) {
    if (opts && opts.quiet) return fn();
    const token = {};
    reqPending.add(token);
    if (!reqVeilTimer && !reqVeilOwned) armReqVeil();
    try { return await fn(); } finally {
      reqPending.delete(token);
      if (reqPending.size === 0) {
        clearTimeout(reqVeilTimer); reqVeilTimer = null;
        if (reqVeilOwned) {
          reqVeilOwned = false;
          // a sign-in that is waiting for the socket keeps its own veil until welcome arrives
          if (!httpBusy && !S.signingIn) hideBusy();
        }
      }
    }
  }
  /** Right after a successful login the socket still has to say welcome. Until then show the profile, spin, and block taps. */
  function beginSignIn() {
    S.signingIn = true;
    showBusy('Signing you in…');
    render();
  }
  const send = (msg) => {
    if (!(ws && ws.readyState === 1)) return false; // nothing was sent (not connected)
    ws.send(JSON.stringify(msg));
    if (BUSY_LABELS[msg.t]) showBusy(BUSY_LABELS[msg.t], BUSY_FAST.has(msg.t) ? 8000 : 20000, msg.t);
    return true;
  };

  // ------------------------------------------------------------ table voice chat (public/voice.js)
  const voiceAudio = document.createElement('div');
  // the <audio> elements of the other people at the table live here. Visually hidden, NOT display:none: some mobile
  // browsers (iOS Safari) do not play audio from an element that is not rendered.
  voiceAudio.style.cssText = 'position:fixed;left:0;bottom:0;width:1px;height:1px;overflow:hidden;opacity:0;pointer-events:none';
  document.body.appendChild(voiceAudio);
  const voice = window.TVVoice({ send, getIce: () => S.ice, myId: () => S.id, ready: () => !S.iceOnJoin || S.iceFresh, relayOnly: () => S.relayOnly, onEnd: () => { S.iceFresh = false; S.ice = []; S.relayOnly = false; }, onChange: () => { refreshVoiceUI(); if (voice.state.error && voice.state.error !== lastVoiceError) toast(voice.state.error); lastVoiceError = voice.state.error; }, audioRoot: voiceAudio });
  let lastVoiceError = '';
  /** Microphone and speaker buttons: shown in the lobby header and in every game's toolbar. */
  function voiceButtonsHTML() {
    const st = voice.state;
    const r = S.room;
    // The table owner's switch for voice at this table: shown to the owner in the lobby only (the game toolbar has no room for it on small phones), and only when the site allows voice.
    const ownerSwitch = (r && r.hostId === S.id && !S.isGuest && S.voiceEnabled && r.status === 'lobby') ? `<button type="button" class="btn ghost small vc-table ${r.voiceTable === true ? 'on' : 'muted'}" data-act="tableVoice" aria-pressed="${r.voiceTable === true}">${r.voiceTable === true ? 'Voice: on at this table' : 'Voice: off at this table'}</button>` : '';
    // Off on the site (the owner's Audio / Voice switch, or VOICE_ENABLED), off at this table, for guests, or for watchers
    // (who can listen to nobody and talk to nobody: take a seat first).
    if (!S.voiceEnabled || !st.supported || S.isGuest || !(r && r.voiceTable === true) || (S.room && isSpectator())) return ownerSwitch;
    const talking = st.joined && !st.muted;
    const hearing = st.joined && !st.deafened;
    return ownerSwitch + `<button type="button" class="btn ghost small vc-btn vc-mic ${talking ? 'on' : 'muted'}" data-act="voiceMic" aria-pressed="${talking}" aria-label="${talking ? 'Mute your microphone' : st.joined ? 'Unmute your microphone' : 'Join voice chat and talk'}" title="${talking ? 'Microphone on: tap to mute' : st.joined ? 'Microphone muted: tap to talk' : 'Talk to the table'}"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0014 0M12 18v3"/></svg></button>`
      + `<button type="button" class="btn ghost small vc-btn vc-spk ${hearing ? 'on' : 'muted'}" data-act="voiceSpeaker" aria-pressed="${hearing}" aria-label="${hearing ? 'Silence the other players' : st.joined ? 'Hear the other players' : 'Join voice chat and listen'}" title="${hearing ? 'Hearing everyone: tap to silence' : st.joined ? 'Silenced: tap to hear' : 'Listen to the table'}">${hearing ? `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9.5h3.5L12 5.5v13L7.5 14.5H4z"/><path d="M15.5 9a4 4 0 010 6M18 6.5a8 8 0 010 11"/></svg>` : `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9.5h3.5L12 5.5v13L7.5 14.5H4z"/></svg>`}</button>`;
  }
  /** Update the voice buttons, the little mic next to people in voice, and the ring around whoever is talking, in place. */
  // The table's voice roster: everyone in voice, each with a microphone (on or muted) and a speaker (hearing or silenced).
  // It sits above every game's own board, so no game needs its own markup for voice.
  const VR_MIC = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0014 0M12 18v3"/></svg>';
  const VR_MIC_OFF = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0014 0M12 18v3M4 4l16 16"/></svg>';
  const VR_SPK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.5h3.5L12 5.5v13L7.5 14.5H4z"/><path d="M15.5 9a4 4 0 010 6M18 6.5a8 8 0 010 11"/></svg>';
  const VR_SPK_OFF = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.5h3.5L12 5.5v13L7.5 14.5H4z"/><path d="M16 9l5 6M21 9l-5 6"/></svg>';
  const VR_LIST = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="8" r="3.4"/><path d="M2.5 19.5c.5-4 3-6 6.5-6s6 2 6.5 6M16 5a3.2 3.2 0 010 6.2M18 14c2 .8 3.2 2.6 3.5 5"/></svg>'; // two people: this opens the list of who is in voice
  const $voiceRoster = document.createElement('div');
  $voiceRoster.id = 'voiceRoster';
  $voiceRoster.className = 'voice-roster';
  $voiceRoster.hidden = true;
  $voiceRoster.setAttribute('role', 'list');
  $voiceRoster.setAttribute('aria-label', 'Voice chat: who is in it, microphone and speaker');
  /** Every seated person, always: in voice they show their mic and speaker, out of voice they are dimmed and marked as not in voice. */
  function voiceRosterHTML() {
    const st = voice.state;
    const r = S.room;
    if (!r || !S.voiceEnabled || !st.supported || !(r.voiceTable === true) || isSpectator()) return '';
    const seated = r.members.filter((m) => !m.bot);
    // the local player counts from this device (joined, muted, silenced); others from the server's list
    return seated.map((m) => {
      const me = m.id === S.id;
      const v = me ? null : st.list.find((x) => x.id === m.id);
      const inVoice = me ? st.joined : !!v;
      const muted = me ? st.muted : (v ? !!v.muted : true);
      const deaf = me ? st.deafened : (v ? !!v.deaf : false);
      const name = esc(m.name || 'Player');
      const speaking = inVoice && st.speaking.has(m.id);
      const state = !inVoice ? 'not in voice' : `${muted ? 'microphone muted' : 'microphone on'}, ${deaf ? 'not hearing the table' : 'hearing the table'}`;
      return `<span class="vr-row ${me ? 'me' : ''} ${inVoice ? '' : 'out'} ${speaking ? 'speaking' : ''}" role="listitem" title="${name}: ${state}">
        <span class="vr-name">${name}${me ? ' (you)' : ''}</span>
        <span class="vr-ic vr-mic ${!inVoice || muted ? 'off' : 'on'}" aria-label="${name}: ${!inVoice ? 'not in voice' : muted ? 'microphone muted' : 'microphone on'}">${!inVoice || muted ? VR_MIC_OFF : VR_MIC}</span>
        <span class="vr-ic vr-spk ${!inVoice || deaf ? 'off' : 'on'}" aria-label="${name}: ${!inVoice ? 'not in voice' : deaf ? 'not hearing the table' : 'hearing the table'}">${!inVoice || deaf ? VR_SPK_OFF : VR_SPK}</span>
      </span>`;
    }).join('');
  }
  /** The roster lives in the game's top bar: one button ("in voice of total", with a muted count) opens it as a panel,
   *  so it costs no height on a phone. A game without a top bar gets the roster as a strip above the board. */
  function placeVoiceRoster() {
    const html = voiceRosterHTML();
    const bar = $app ? $app.querySelector('.wz-top > .row, .ludo-tools') : null;
    let wrap = bar ? bar.querySelector(':scope > .vr-wrap') : null;
    if (!html) { $voiceRoster.hidden = true; $voiceRoster.innerHTML = ''; $voiceRoster.dataset.html = ''; if (wrap) wrap.remove(); if (bar) bar.style.gap = ''; return; }
    if (bar && !wrap) {
      wrap = document.createElement('span');
      wrap.className = 'vr-wrap';
      wrap.innerHTML = `<button type="button" class="btn ghost small vr-btn" data-act="voiceRoster" aria-haspopup="true" aria-expanded="false"></button>`;
      bar.insertBefore(wrap, bar.querySelector(':scope > .tb-more-wrap') || null);
    }
    if (wrap) {
      if ($voiceRoster.parentElement !== wrap) wrap.appendChild($voiceRoster);
      $voiceRoster.classList.add('in-pop');
      $voiceRoster.hidden = !S.rosterOpen;
    } else {
      if ($app && $voiceRoster.parentElement !== $app) $app.prepend($voiceRoster);
      $voiceRoster.classList.remove('in-pop');
      $voiceRoster.hidden = false;
    }
    const t = document.createElement('div'); t.innerHTML = html;
    const inVoice = t.querySelectorAll('.vr-row:not(.out)').length, total = t.querySelectorAll('.vr-row').length, muted = t.querySelectorAll('.vr-row:not(.out) .vr-mic.off').length;
    if (wrap) {
      const btn = wrap.querySelector('.vr-btn');
      const label = `Voice: ${inVoice} of ${total} in voice${muted ? `, ${muted} muted` : ''}`;
      if (btn.dataset.label !== label) {
        btn.dataset.label = label;
        btn.setAttribute('aria-label', label);
        btn.title = label;
        btn.innerHTML = `${VR_LIST}<span class="vr-count" aria-hidden="true">${inVoice}/${total}</span>${muted ? '<span class="vr-dot" aria-hidden="true"></span>' : ''}`;
        btn.classList.toggle('has-muted', muted > 0);
      }
      btn.setAttribute('aria-expanded', String(!!S.rosterOpen));
    }
    // one more button in the bar: the bar packs tighter and the roster button is 40px, so the bar keeps its width on a phone
    // (set here, not in CSS: the game's own touch-size rules win over a stylesheet rule for this button)
    if (bar) { bar.style.gap = wrap ? '3px' : ''; }
    if (wrap) { wrap.style.width = '40px'; wrap.style.height = '40px'; const b = wrap.querySelector('.vr-btn'); b.style.width = '40px'; b.style.minWidth = '40px'; b.style.minHeight = '40px'; }
    if ($voiceRoster.dataset.html !== html) { $voiceRoster.innerHTML = html; $voiceRoster.dataset.html = html; }
  }
  if ($app) new MutationObserver(() => { if (S.room && S.room.status === 'playing' && !$app.querySelector('.vr-wrap') && !$voiceRoster.isConnected) placeVoiceRoster(); }).observe($app, { childList: true });
  // a tap anywhere else closes the roster panel
  document.addEventListener('click', (e) => { if (S.rosterOpen && !e.target.closest('.vr-wrap')) { S.rosterOpen = false; placeVoiceRoster(); } }, true);
  function refreshVoiceUI() {
    const st = voice.state;
    const root = $app;
    if (!root) return;
    if (S.room && S.room.status === 'playing') placeVoiceRoster();
    const html = voiceButtonsHTML();
    const mic = root.querySelector('.vc-mic'), spk = root.querySelector('.vc-spk');
    if (mic && spk && html) {
      const tmp = document.createElement('div'); tmp.innerHTML = html;
      mic.className = tmp.querySelector('.vc-mic').className; mic.setAttribute('aria-pressed', tmp.querySelector('.vc-mic').getAttribute('aria-pressed')); mic.setAttribute('aria-label', tmp.querySelector('.vc-mic').getAttribute('aria-label')); mic.title = tmp.querySelector('.vc-mic').title;
      spk.className = tmp.querySelector('.vc-spk').className; spk.setAttribute('aria-pressed', tmp.querySelector('.vc-spk').getAttribute('aria-pressed')); spk.setAttribute('aria-label', tmp.querySelector('.vc-spk').getAttribute('aria-label')); spk.title = tmp.querySelector('.vc-spk').title; spk.innerHTML = tmp.querySelector('.vc-spk').innerHTML;
    }
    const byId = new Map(st.list.map((v) => [v.id, v]));
    root.querySelectorAll('[data-vid], .pseat[data-pid]').forEach((el) => {
      const id = el.dataset.vid || el.dataset.pid;
      const v = byId.get(id);
      if (v) el.dataset.voice = v.muted && id !== S.id ? 'muted' : id === S.id && st.muted ? 'muted' : 'on'; else delete el.dataset.voice;
      el.classList.toggle('speaking', st.speaking.has(id));
    });
    const note = root.querySelector('.vc-note');
    if (note) { note.textContent = st.error; note.hidden = !st.error; }
  }
  // browsers start audio only after a tap
  document.addEventListener('click', () => voice.resumeAudio(), true);

  // CSRF: the server sets a ct_csrf cookie; every POST repeats its value in a header (the cookie alone proves nothing).
  async function ensureCsrf(force) {
    if (S.csrf && !force) return S.csrf;
    try {
      const r = await fetch('/api/auth/csrf', { credentials: 'same-origin' });
      const out = await r.json();
      S.csrf = (out && out.csrfToken) || '';
    } catch { S.csrf = ''; }
    return S.csrf;
  }

  function postJson(url, body, retried, opts) {
    return trackRequest(opts, () => postJsonNow(url, body, retried));
  }
  async function postJsonNow(url, body, retried) {
    await ensureCsrf();
    let r;
    try {
      r = await fetch(url, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': S.csrf },
        body: JSON.stringify(body || {}),
      });
    } catch {
      const err = new Error('Could not reach the server. Check your connection, wait a moment, then try again.');
      throw err; // no answer at all: the sign-in may still finish on the server, so it is not retried automatically
    }
    let data = {};
    try { data = await r.json(); } catch { /* ignore */ }
    if (r.status === 403 && /CSRF/i.test(data.error || '') && !retried) { // cookie expired or was cleared: fetch a fresh pair once
      await ensureCsrf(true);
      return postJsonNow(url, body, true); // the outer call is already tracked, so the retry skips a second count
    }
    if (data && data.csrfToken) S.csrf = data.csrfToken;
    if (!r.ok || data.ok === false) {
      const err = new Error(data.error || `Request failed (${r.status})`);
      err.status = r.status;
      err.retryable = data.retryable === true;
      throw err;
    }
    return data;
  }

  /** Take the account the server returned into client state and remember it for the next visit. `fallback` is used when the server omits a field. */
  function adoptPlayer(player, fallback = {}) {
    S.name = player && player.display_name ? player.display_name : (fallback.name !== undefined ? fallback.name : S.name);
    S.username = player && player.username ? player.username : (fallback.username !== undefined ? fallback.username : S.username);
    S.avatar = player && player.avatar ? player.avatar : S.avatar;
    S.email = player && player.email ? player.email : '';
    S.named = !!S.name;
    if (S.name) store.set('ct_name', S.name);
    if (S.username) store.set('ct_username', S.username);
    if (S.avatar) store.set('ct_avatar', S.avatar);
  }

  async function hydrateSession() {
    try {
      const r = await fetch('/api/auth/session', { credentials: 'same-origin' });
      const out = await r.json();
      if (out && out.csrfToken) S.csrf = out.csrfToken;
      if (out && out.ok) S.requireEmailVerification = policyRequiresVerification(out); // secure default stays true when field is missing/invalid
      if (!out || !out.ok || !out.authenticated) return false;
      adoptPlayer(out.player);
      S.emailVerified = !!out.emailVerified;
      S.isGuest = out.isGuest === true;
      S.role = out.role || (S.isGuest ? 'guest' : 'user');
      S.welcomeDue = out.welcome === true; // first login: the welcome dialog is shown once, after the lobby starts
      S.releaseSeen = out.releaseSeen; // the newest release this account has seen (undefined: the server did not say)
      refreshLevel();
      return true;
    } catch {
      return false;
    }
  }

  /** The URL hash, decoded. A malformed escape such as "#%" gives '' instead of throwing. */
  function safeHash() {
    try { return decodeURIComponent(location.hash.slice(1)); } catch { return ''; }
  }

  function clearClientSession() {
    S.isStaff = false;
    S.welcomeBack = null; S.welcomeFor = null; S.welcomeLoaded = undefined; // another account must not see this one's card
    // requests of the previous session must not hold the loading veil into the next sign-in
    reqVeilOwned = false; reqPending.clear(); clearTimeout(reqVeilTimer); reqVeilTimer = null;
    colourEquip = Promise.resolve(); colourEquipPending = 0; // queued colour picks of the previous account are not sent
    S.banners = []; S.challenge = null; S.daily = null; S.gameDay = null; S.season = null; S.plans = null; S.notify = null;
    S.token = '';
    S.csrf = '';
    S.emailVerified = false;
    S.email = '';
    S.isGuest = false; S.role = null;
    S.id = null;
    S.hat = null; S.outfit = null; S.move = null; S.cheer = null; S.shop = { data: null, loading: false, error: '', busy: '' }; // the next account must not see this one's coins or hat
    for (const a of ['data-back', 'data-dice', 'data-pawn']) document.documentElement.removeAttribute(a); // nor its card back, dice and pawns on the tables
    // nor a bought table colour: the next person has not bought it (applied without a render; the caller renders next)
    if (!FREE_COLOURS.includes(themeMode())) { themeChoice = 'baize'; try { localStorage.setItem('tv_palette', 'baize'); } catch { /* applied now anyway */ } applyTheme(); }
    store.set('ct_csrf', ''); // older versions kept it in localStorage
    S.ping = null; S.seen = false; S.page = 'home'; S.profile = S.profileSeen = null; S.devices = null; S.account = null; S.boardsOn = undefined; S.perGame = null; S.levelUp = null; S.country = undefined; sessionGen += 1; levelRequest += 1; S.latestProgress = null; S.latestProgressUser = null; S.latestProgressRequest = 0; closeModal(); S.player = null; S.recentTables = []; // nothing of the old account stays on screen
    S.friends = []; S.friendRequests = { incoming: [], outgoing: [] }; S.invitations = { incoming: [], outgoing: [] }; S.friendSearch = []; S.friendQuery = ''; S.socialError = ''; socialKeys = null;
    if (location.hash === '#profile' || location.hash === '#account') { try { history.replaceState(null, '', location.pathname + location.search); } catch { /* ignore */ } }
  }

  async function doLogoutAll() {
    await withBusy('Logging out everywhere…', async () => {
      try {
        await dropDevice();
        await postJson('/api/auth/logout-all', {});
      } catch {
        // ignore network failures; clear local state regardless
      }
      S.signedOutIntentionally = true;
      clearClientSession();
      S.ready = false;
      S.room = null;
      S.view = null;
      await loadSnapshot();
    });
    toast('Logged out everywhere.');
  }

  async function doLogout() {
    await withBusy('Logging out…', async () => {
      try {
        await dropDevice();
        await postJson('/api/auth/logout', {});
      } catch {
        // ignore network failures; clear local state regardless
      }
      S.signedOutIntentionally = true;
      clearClientSession();
      S.ready = false;
      S.room = null;
      S.view = null;
      await loadSnapshot();
    });
    toast('Logged out.');
  }

  function policyRequiresVerification(out) {
    if (Object.prototype.hasOwnProperty.call(out || {}, 'emailVerificationRequired')) return !!out.emailVerificationRequired;
    if (Object.prototype.hasOwnProperty.call(out || {}, 'requiresVerification')) return !!out.requiresVerification;
    return true;
  }

  // Always the same: a registered account verifies its e-mail first. (Not tied to the flag a guest session changes.)
  function authPolicyHintHTML() {
    return '<p class="auth-policy-hint">We email you a link. Confirm it, then you can play.</p>';
  }

  /** What a guest is told when the owner has locked an area for guests (server code guest_locked, with the feature name). */
  const GUEST_LOCK_TEXT = {
    private_tables: 'Create a free account to open a private table.',
    rejoin: 'Create a free account to go back to a table you left.',
    profiles: 'Create a free account to see player profiles and stats.',
    blocking: 'Create a free account to block players.',
    reports: 'Create a free account to report players or messages.',
    trial: 'You have used your free plays of this game. Create a free account to keep playing.',
    public_chat_post: 'Create a free account to post in the public chat.',
  };
  /** The WhatsApp Community link, or '' when it is unset or not an allowed WhatsApp link (the server checks the same rule). */
  const communityHref = (u) => (typeof u === 'string' && /^https:\/\/(?:chat\.whatsapp\.com\/[A-Za-z0-9_-]{4,64}|wa\.me\/[A-Za-z0-9_-]{1,100}(?:\/[A-Za-z0-9_-]{1,100})?)\/?$/.test(u) ? u : '');
  // The Instagram profile: the same rule as the server (lib/instagramLink.js). Only an https instagram.com profile is linked.
  const instagramHref = (u) => (typeof u === 'string' && /^https:\/\/(?:www\.)?instagram\.com\/[A-Za-z0-9._]{1,30}\/?$/.test(u) ? u : '');
  /** The pinned community card: the WhatsApp Community and Instagram links. One component for the home page and Public chat.
   *  withShare adds the "Share Tableverse with friends" button to the same link row (Public chat). The share button sends the
   *  app's address, so a friend can open Tableverse and join the public chat. '' when there is nothing to draw. */
  function communityCardHTML(withShare = false) {
    const wa = communityHref(S.communityLink);
    const ig = instagramHref(S.instagramLink);
    const share = withShare ? `<button type="button" class="btn ghost small community-link" data-act="shareApp">${ico('link')} Share Tableverse with friends</button>` : '';
    // No community link: no card, only the share button on its own, in the same link style.
    if (!wa && !ig) return share ? `<div class="share-app">${share}</div>` : '';
    return `<div class="community-card" role="region" aria-label="Community links"><span class="cc-title">Community</span><div class="cc-links">${wa ? `<a class="btn ghost small community-link" href="${esc(wa)}" target="_blank" rel="noopener noreferrer">${ico('chat')} WhatsApp Community</a>` : ''}${ig ? `<a class="btn ghost small community-link" href="${esc(ig)}" target="_blank" rel="noopener noreferrer">Instagram</a>` : ''}${share}</div></div>`;
  }
  const DEV_OFF_TEXT = 'In development and testing: currently disabled.';
  const guestLockedHere = (feature) => !!S.isGuest && Array.isArray(S.guestLocked) && S.guestLocked.includes(feature);
  /** Marks a control as locked for this guest (styled by [data-guest-lock]). Empty when the area is open. */
  const lockAttr = (feature) => guestLockedHere(feature) ? ` data-guest-lock="${feature}" aria-disabled="true"` : '';
  // A tap on a locked control shows the account reminder and sends nothing (the server would refuse it anyway).
  document.addEventListener('click', (e) => {
    const el = e.target.closest && e.target.closest('[data-guest-lock]');
    if (!el || !guestLockedHere(el.dataset.guestLock)) return;
    e.preventDefault(); e.stopImmediatePropagation();
    openAuthSheet('register', GUEST_LOCK_TEXT[el.dataset.guestLock]);
  }, true);

  // The auth sheet: a small dialog over the (public) home page. Logging in is never a place you get sent to —
  // it is a step you take when you try to play, and afterwards you land where you were heading.
  // `isError` makes the message an alert, so a failed login or sign-up is announced at once by screen readers.
  // the sign-in sheet may already be open when the server's answer arrives: add or remove its guest option to match
  function syncGuestOption() {
    const overlay = document.getElementById('auth-overlay');
    if (!overlay) return;
    const want = S.guestPlay && !S.isGuest;
    const have = overlay.querySelector('[data-act="playAsGuest"]');
    if (want && !have) { const quick = overlay.querySelector('.auth-quick'); if (quick) quick.insertAdjacentHTML('beforeend', '<button type="button" class="btn ghost auth-guest" data-act="playAsGuest">Play as a guest</button>'); }
    if (!want && have) have.remove();
  }
  // the display name the owner typed when a sign-up was refused: the sheet is rebuilt with it, not with the guest's old name
  let pendingRegisterName = null;
  // Changes only the message of an open sheet, so what was typed and the focus stay as they are.
  function setAuthMessage(overlay, msg, isError) {
    const slot = overlay.querySelector('.auth-msg-slot');
    if (!slot || !msg) return;
    slot.innerHTML = `<p class="auth-msg" role="${isError ? 'alert' : 'status'}">${esc(msg)}</p>`;
  }
  function openAuthSheet(tab = 'login', msg = '', isError = false) {
    // Already open on this tab (a reconnect, a refused login, a failed sign-up): keep what was typed and where the focus is.
    // The sheet is rebuilt only when it opens on another tab or was not open.
    const open = document.getElementById('auth-overlay');
    if (open && open.dataset.tab === tab) { S.auth = tab; setAuthMessage(open, msg, isError); return; }
    const draftName = pendingRegisterName;
    pendingRegisterName = null;
    S.auth = tab;
    const origin = authOpener || document.activeElement; // the control that started this sheet keeps focus-return
    closeOverlay();
    const loginOn = tab === 'login';
    const resend = S.requireEmailVerification ? '<button type="button" class="linklike" data-act="resendVerification">Resend verification email</button>' : '';
    const overlay = document.createElement('div');
    overlay.id = 'auth-overlay';
    overlay.className = 'overlay';
    overlay.dataset.tab = tab;
    overlay.innerHTML = `<div class="sheet auth-sheet" data-stop="1" role="dialog" aria-label="${loginOn ? 'Log in' : 'Create account'}">
      <div class="row auth-head"><h2>${loginOn ? 'Welcome back' : 'New here?'}</h2><div class="auth-msg-slot">${msg ? `<p class="auth-msg" role="${isError ? 'alert' : 'status'}">${esc(msg)}</p>` : ''}</div><button class="btn ghost small" data-auth-close aria-label="Close">✕</button></div>
      <div class="row auth-tabs">
        <button class="btn ${loginOn ? '' : 'ghost'} small" data-act="showLogin">Log in</button>
        <button class="btn ${loginOn ? 'ghost' : ''} small" data-act="showRegister">Create account</button>
      </div>
      <div class="auth-quick"><div id="googleSlot" class="google-slot" hidden><div id="googleBtn"></div></div>${S.guestPlay && !S.isGuest ? '<button type="button" class="btn ghost auth-guest" data-act="playAsGuest">Play as a guest</button>' : ''}</div>
      <p class="auth-or"><span>or use your email</span></p>
      ${loginOn ? `
        <form id="loginForm" class="auth-form">
          <input id="loginEmail" type="email" required placeholder="Email" autocomplete="email">
          <span class="pw-field"><input id="loginPassword" type="password" required minlength="8" placeholder="Password" autocomplete="current-password"><button type="button" class="pw-show" data-pw-show aria-label="Show password">Show</button></span>
          <label class="check-row"><input id="loginRemember" type="checkbox"> Keep me signed in on this device <small class="hint">Only on a device you own.</small></label>
          <button class="btn big" type="submit">Log in</button>
        </form>
        <div class="row auth-links"><button type="button" class="linklike" data-act="forgotPassword">Forgot password?</button>${resend}</div>
      ` : `
        <form id="registerForm" class="auth-form">
          <input id="registerName" type="text" maxlength="20" required placeholder="Display name" autocomplete="nickname" value="${esc(draftName ?? (S.isGuest ? (S.name || '') : ''))}">
          <input id="registerUsername" type="text" maxlength="24" required pattern="[a-z0-9_]{3,24}" placeholder="Username (lowercase)" autocomplete="username" autocapitalize="off" spellcheck="false">
          <small id="registerUsernameHint" class="hint"></small>
          <input id="registerEmail" type="email" required placeholder="Email" autocomplete="email">
          ${authPolicyHintHTML()}
          <span class="pw-field"><input id="registerPassword" type="password" required minlength="8" placeholder="Password (8+ characters)" autocomplete="new-password" aria-describedby="registerPwHint"><button type="button" class="pw-show" data-pw-show aria-label="Show password">Show</button></span>
          <small id="registerPwHint" class="hint" aria-live="polite">Use at least 8 characters. Avoid obvious words such as "password".</small>
          <label class="auth-check"><input id="registerAdult" type="checkbox" required> I am 18 or older.</label>
          <button class="btn big" type="submit">Create account</button>
        </form>
      `}
      ${legalLinksHtml()}
    </div>`;
    overlay.addEventListener('click', (e) => { if (e.target === overlay || e.target.closest('[data-auth-close]')) closeOverlay(); });
    authOpener = origin;
    authOpenerSel = openerSelector(origin);
    document.body.appendChild(overlay);
    mountGoogle();
    const first = document.getElementById(loginOn ? 'loginEmail' : 'registerName');
    if (first && !matchMedia('(pointer: coarse)').matches) first.focus();
    if (!loginOn) {
      // The hint is wired once, when the sheet opens, so it follows the password, the e-mail and the username in any order.
      // It uses the same check as the server (public/password-policy.js), so it cannot say "Looks good." for a refused password.
      const pwInput = document.getElementById('registerPassword');
      const pwHint = document.getElementById('registerPwHint');
      const emailInput = document.getElementById('registerEmail');
      const u = document.getElementById('registerUsername');
      const trimmed = (el) => String((el && el.value) || '').trim().toLowerCase();
      const updateHint = () => {
        if (!pwInput || !pwHint || !window.TvPassword) return;
        const h = window.TvPassword.hint(pwInput.value, { email: trimmed(emailInput), username: trimmed(u) });
        pwHint.classList.toggle('bad', h.bad);
        pwHint.textContent = h.text;
      };
      if (pwInput) pwInput.addEventListener('input', updateHint);
      if (emailInput) emailInput.addEventListener('input', updateHint);
      updateHint();
      if (u) u.addEventListener('input', async () => {
        const value = trimmed(u);
        u.value = value;
        updateHint();
        const hint = document.getElementById('registerUsernameHint');
        if (!hint) return;
        if (!value) { hint.textContent = ''; return; }
        if (!/^[a-z0-9_]{3,24}$/.test(value)) { hint.textContent = 'Use 3-24 chars: lowercase letters, numbers, underscore.'; return; }
        try {
          const out = await fetch(`/api/auth/username-available?username=${encodeURIComponent(value)}`).then((r) => r.json());
          hint.textContent = out.available ? 'Username is available.' : 'Username is already taken.';
        } catch { hint.textContent = ''; }
      });
    }
  }

  // "Continue with Google": shown only when the server has it configured. The page never decides who someone is: it forwards
  // Google's token to the server, which verifies it.
  async function mountGoogle() {
    const slot = document.getElementById('googleSlot');
    if (!slot || !window.TvGoogle) return;
    const btn = document.getElementById('googleBtn');
    if (!btn || !btn.isConnected) return;
    // Google's own page, in this tab or (the app) in the phone's browser. Google refuses sign-in inside an embedded WebView.
    if (await window.TvGoogle.browserAvailable()) {
      btn.innerHTML = window.TvGoogle.buttonHTML('Continue with Google');
      btn.querySelector('#googleBrowserBtn').addEventListener('click', () => beginBrowserGoogle('login'));
      slot.hidden = false;
      return;
    }
    if (window.TvGoogle.isApp()) return;
    if (!(await window.TvGoogle.available())) return;
    slot.hidden = false;
    window.TvGoogle.mount(btn, onGoogleCredential, () => { slot.hidden = true; });
  }

  /** Google's own page: 'login' from the sign-in sheet, 'link' from the account tab, 'delete' to confirm a deletion. */
  async function beginBrowserGoogle(mode) {
    const remember = !!(document.getElementById('loginRemember') || {}).checked;
    try { await withBusy('Opening Google…', () => window.TvGoogle.startBrowser({ mode, remember })); }
    catch (err) { toast(err.message || 'Google sign-in is not available right now.'); }
  }

  let googleBusy = false;
  async function onGoogleCredential(credential) {
    if (googleBusy) return;
    googleBusy = true;
    try {
      const remember = !!(document.getElementById('loginRemember') || {}).checked;
      const out = await withBusy('Signing in with Google…', () => postJson('/api/auth/google', { credential, rememberDevice: remember }));
      if (out.needsSignup) return openGoogleSignupSheet(credential, { ...out, remember });
      finishSignIn(out);
    } catch (err) {
      openAuthSheet(S.auth || 'login', err.message || 'Google sign-in failed.', true);
    } finally { googleBusy = false; }
  }

  // A new person: Google proved the address, they still choose a username and confirm they are an adult.
  function openGoogleSignupSheet(credential, info, msg = '') { // credential: Google's token on the website; null for a browser sign-up (the server holds the claims)
    closeOverlay();
    S.auth = 'google';
    const overlay = document.createElement('div');
    overlay.id = 'auth-overlay';
    overlay.className = 'overlay';
    overlay.innerHTML = `<div class="sheet auth-sheet" data-stop="1" role="dialog" aria-label="Finish creating your account">
      <div class="row" style="justify-content:space-between"><h2>Almost there</h2><button class="btn ghost small" data-auth-close aria-label="Close">✕</button></div>
      <p class="hint" style="text-align:left">Signing up with Google as <b>${esc(info.email)}</b>. Choose how you appear at the table.</p>
      ${msg ? `<p class="auth-msg" role="alert">${esc(msg)}</p>` : ''}
      <form id="googleSignupForm" class="auth-form">
        <input id="googleName" type="text" maxlength="20" required placeholder="Display name" autocomplete="nickname" value="${esc(info.suggestedName || '')}">
        <input id="googleUsername" type="text" maxlength="24" required pattern="[a-z0-9_]{3,24}" placeholder="Username (lowercase)" autocomplete="username" autocapitalize="off" spellcheck="false">
        <small id="googleUsernameHint" class="hint"></small>
        <label class="auth-check"><input id="googleAdult" type="checkbox" required> I am 18 or older.</label>
        <label class="auth-check"><input id="googleKeep" type="checkbox"${info.remember ? ' checked' : ''}> Keep me signed in on this device <small class="hint">Only on a device you own.</small></label>
        <button class="btn big" type="submit">Create account</button>
      </form>
      ${legalLinksHtml()}
    </div>`;
    overlay.addEventListener('click', (e) => { if (e.target === overlay || e.target.closest('[data-auth-close]')) closeOverlay(); });
    overlay.querySelector('form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const username = String(overlay.querySelector('#googleUsername').value || '').trim().toLowerCase();
      const displayName = overlay.querySelector('#googleName').value;
      const adultConfirmed = overlay.querySelector('#googleAdult').checked;
      const remember = overlay.querySelector('#googleKeep').checked;
      try {
        const body = { username, displayName, avatar: S.avatar || undefined, adultConfirmed, rememberDevice: remember };
        const out = await withBusy('Creating your account…', () => (credential
          ? postJson('/api/auth/google/complete', { credential, ...body })
          : postJson('/api/auth/google/signup', body)));
        finishSignIn(out);
      } catch (err) { openGoogleSignupSheet(credential, { ...info, remember }, err.message || 'Could not create the account.'); }
    });
    const u = overlay.querySelector('#googleUsername');
    u.addEventListener('input', async () => {
      const value = String(u.value || '').trim().toLowerCase(); u.value = value;
      const hint = overlay.querySelector('#googleUsernameHint');
      if (!value) { hint.textContent = ''; return; }
      if (!/^[a-z0-9_]{3,24}$/.test(value)) { hint.textContent = 'Use 3-24 chars: lowercase letters, numbers, underscore.'; return; }
      try { const o = await fetch(`/api/auth/username-available?username=${encodeURIComponent(value)}`).then((r) => r.json()); hint.textContent = o.available ? 'Username is available.' : 'Username is already taken.'; } catch { hint.textContent = ''; }
    });
    document.body.appendChild(overlay);
    if (!matchMedia('(pointer: coarse)').matches) overlay.querySelector('#googleUsername').focus();
  }

  let authOpener = null; // the control that opened the sheet: focus returns to it when the sheet closes
  let authOpenerSel = null; // a selector for that control (data-act and data-game), used when a redraw has replaced it
  // The selector finds the same control again after a redraw: the action and, for a per-game button, its game.
  const openerSelector = (el) => {
    const act = el && el.getAttribute ? el.getAttribute('data-act') : null;
    if (!act) return null;
    const game = el.getAttribute('data-game');
    return `[data-act="${act}"]` + (game ? `[data-game="${game}"]` : '');
  };
  function closeOverlay() {
    const el = document.getElementById('auth-overlay');
    if (el) el.remove();
    S.auth = null;
    const back = authOpener, sel = authOpenerSel; authOpener = null; authOpenerSel = null;
    const target = back && back.isConnected ? back : (sel ? document.querySelector(sel) : null);
    if (target && target.focus) target.focus();
  }

  // Only retry a database lookup explicitly marked safe by the server; ambiguous responses may have created a session.
  async function postLogin(email, password, rememberDevice = false) {
    for (let attempt = 0; ; attempt++) {
      try { return await postJson('/api/auth/login', { email, password, rememberDevice: rememberDevice === true }); } catch (err) {
        if (!err.retryable || attempt >= 2) throw err;
        await new Promise((resolve) => setTimeout(resolve, 750 * (attempt + 1)));
      }
    }
  }

  async function doLogin(email, password, rememberDevice = false) {
    const out = await withBusy('Logging in…', () => postLogin(email, password, rememberDevice));
    finishSignIn(out);
  }

  // After the server has started a session (password login or Google): adopt the player and connect.
  function finishSignIn(out) {
    S.token = '';
    if (out.csrfToken) S.csrf = out.csrfToken;
    adoptPlayer(out.player);
    // a registered sign-in is not a guest, even if this page was a guest a moment ago (the welcome message confirms the role)
    S.isGuest = false; S.role = null;
    S.requireEmailVerification = policyRequiresVerification(out);
    S.emailVerified = !!(out.player && out.player.email_verified);
    S.signedOutIntentionally = false;
    if (S.requireEmailVerification && !S.emailVerified) {
      openAuthSheet('login', 'Please verify your email before playing. Use “Resend verification email” if the link did not arrive.');
      return;
    }
    S.welcomeDue = out.welcome === true;
    closeOverlay();
    beginSignIn();
    if (S.welcomeDue) showWelcome(); else refreshReleaseAfterSignIn();
    connect();
    if (!S.emailVerified) toast('Verify your email to enter the lobby.');
  }

  /** "Play as a guest": the server makes a temporary account and a session cookie. The page connects as that guest. */
  function finishGuestSignIn(out) {
    S.token = '';
    if (out.csrfToken) S.csrf = out.csrfToken;
    adoptPlayer(out.player || {}, { name: out.player && out.player.name });
    S.isGuest = true; S.role = 'guest';
    S.guestHours = Number(out.expiresInHours) || 72;
    S.requireEmailVerification = false; S.emailVerified = false;
    S.signedOutIntentionally = false;
    S.welcomeDue = false;
    closeOverlay();
    beginSignIn();
    connect();
  }
  async function doPlayAsGuest(name) {
    const out = await withBusy('Starting your guest visit…', () => postJson('/api/auth/guest', { displayName: name || undefined, avatar: S.avatar || undefined }));
    finishGuestSignIn(out);
  }
  /** Somebody without an account opened a table link: who is asking, which game, and one button that sits them down as a guest.
   *  Returns false when that is not possible (guest play is off, the table is private or gone, the game needs an account): they log in instead. */
  let inviteSit = ''; // the table a new guest chose to sit at: joined without another question once connected
  function openInviteSheet(code) {
    const t = tableByCode(code), g = t && gameMeta(t.gameId);
    if (!S.guestPlay || S.isGuest || !g || !signedOutSees(g)) return false;
    const watch = t.status === 'playing' || t.members >= t.seats;
    openGuestSheet('', window.TvGuest.inviteSheetHTML({ host: t.host, game: g.name, table: roundTableHTML(g, t.seats, t.members), seats: seatsLeftText(t), watch, code }));
    return true;
  }
  function openGuestSheet(msg = '', html = '') {
    // the control that started this (even through the login sheet) gets focus back when the guest sheet closes
    const origin = authOpener || document.activeElement;
    closeOverlay();
    const overlay = document.createElement('div');
    overlay.id = 'auth-overlay';
    overlay.className = 'overlay';
    overlay.dataset.guest = '1';
    overlay.innerHTML = (html || window.TvGuest.guestSheetHTML({ hours: S.guestHours })) + (msg ? `<p class="auth-msg" role="status">${esc(msg)}</p>` : '');
    overlay.addEventListener('click', (e) => { if (e.target === overlay) closeOverlay(); });
    // Tab stays inside the sheet, as in the other dialogs
    overlay.addEventListener('keydown', (e) => {
      if (e.key !== 'Tab') return;
      const items = [...overlay.querySelectorAll('button, input, select, textarea, a[href]')].filter((el) => !el.disabled);
      if (!items.length) return;
      const first = items[0], last = items[items.length - 1];
      const inside = overlay.contains(document.activeElement);
      if (e.shiftKey && (!inside || document.activeElement === first)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && (!inside || document.activeElement === last)) { e.preventDefault(); first.focus(); }
    });
    authOpener = origin;
    authOpenerSel = openerSelector(origin);
    document.body.appendChild(overlay);
    syncImpressumLink(); // guests can chat too, so they are told about the terms before they start
    // a text field would open the on-screen keyboard on touch screens, so focus a button there
    const coarse = matchMedia('(pointer: coarse)').matches;
    const target = coarse ? overlay.querySelector('button') : document.getElementById('guestName');
    if (target && target.focus) target.focus();
  }
  // The guest sheet's "create a free account" and the reminder's button both open the register sheet. guest.js loads after this
  // file, so it announces the tap with an event rather than through a hook that would not exist yet.
  document.addEventListener('tv:guest-upgrade', () => openAuthSheet('register'));
  document.addEventListener('tv:guest-close', () => closeOverlay());

  /**
   * Asks to turn the guest into an account. Nothing changes yet: the server e-mails a confirmation link, and the guest stays a
   * guest (same game, same locks) until that link is used. The account then takes effect on the server at once.
   */
  async function doUpgradeGuest(name, username, email, password, adultConfirmed) {
    const out = await withBusy('Sending your confirmation…', () => postJson('/api/auth/upgrade-guest', { displayName: name, username, email, password, adultConfirmed: adultConfirmed === true }));
    if (out.csrfToken) S.csrf = out.csrfToken;
    closeOverlay();
    toast(out.message || 'Check your email to confirm your account.');
  }

  async function doRegister(name, username, email, password, adultConfirmed) {
    if (S.isGuest) return doUpgradeGuest(name, username, email, password, adultConfirmed);
    const out = await withBusy('Creating your account…', () => postJson('/api/auth/register', { displayName: name, username, email, password, avatar: S.avatar || undefined, adultConfirmed: adultConfirmed === true }));
    S.token = '';
    if (out.csrfToken) S.csrf = out.csrfToken;
    S.requireEmailVerification = policyRequiresVerification(out);
    S.signedOutIntentionally = false;
    // Registration never signs the browser in. The player verifies the email, then logs in here. The same answer is given
    // whether or not the address already had an account.
    openAuthSheet('login', out.message || 'Check your email for a verification link, then log in here.');
  }

  async function doResendVerification() {
    const email = window.prompt('Enter the email you registered with:');
    if (!email) return;
    try {
      await withBusy('Sending the email…', () => postJson('/api/auth/resend-verification', { email }));
      toast('If this account needs verifying, a new link has been sent.');
    } catch (e) {
      toast(e.message || 'Could not send the email. Try again in a minute.');
    }
  }

  async function doForgotPassword() {
    // the address typed in the log-in form; asked for there when it is still empty
    const box = document.getElementById('loginEmail'), email = String((box && box.value) || '').trim();
    if (!box || !email || !box.checkValidity()) { setAuthMessage(document.getElementById('auth-overlay'), 'Type your email first, then press “Forgot password?” again.', true); if (box) box.focus(); return; }
    try {
      await withBusy('Sending the email…', () => postJson('/api/auth/forgot-password', { email }));
      setAuthMessage(document.getElementById('auth-overlay'), 'If this account exists, we sent a link to choose a new password. Signed up with Google? Use “Continue with Google”.', false);
    } catch (e) {
      toast(e.message || 'Could not send the reset link. Try again in a minute.');
    }
  }

  // The session cookie rides along with the WebSocket upgrade, so the page never handles the session token.
  let reconnectTimer = null, bannerTimer = null;
  const noBanner = () => { clearTimeout(bannerTimer); bannerTimer = null; $banner.hidden = true; };
  // counts every socket that opens: a game can tell a reconnect from the first look at a table (the game context carries it)
  let connectionId = 0;
  // the connection that the room on screen was received on, and how many times the player has entered a table
  let viewConnection = 0, tableVisit = 0;
  function connect() {
    // Exactly one socket at a time. A second one (a reconnect timer firing after a login, or a slow first connection)
    // would take the account over from the first with "replaced", and the page could end up talking to the dead one.
    clearTimeout(reconnectTimer); reconnectTimer = null;
    if (ws) { const old = ws; ws = null; old.onopen = old.onmessage = old.onclose = null; try { old.close(); } catch { /* already closed */ } }
    const sock = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
    ws = sock;
    ws.onopen = () => {
      if (sock !== ws) return;
      connectionId += 1;
      retry = 0;
      noBanner();
      { const kept = keptGames(); send({ t: 'hello', ...(kept ? { gamesV: kept.v } : {}) }); }
    };
    ws.onmessage = (e) => {
      if (sock !== ws) return;
      let m;
      try { m = JSON.parse(e.data); } catch { return; }
      onMessage(m);
    };
    ws.onclose = (e) => {
      if (sock !== ws) return;
      S.ready = false;
      if ([1008, 4000, 4001, 4002].includes(e.code)) noBanner(); // the connection is not coming back by itself
      // A block or unblock still waiting when the socket drops may never have reached the server, so the optimistic state on
      // screen is not trusted: show the last state the server confirmed, and check again when the socket is back (welcome).
      if (S.player && S.player.busy && S.player.data && S.player.confirmedBlockedByMe !== undefined && S.player.data.blockedByMe !== S.player.confirmedBlockedByMe) {
        S.player.data.blockedByMe = S.player.confirmedBlockedByMe;
        if (S.page === 'player') render();
      }
      clearPlayerBusy(S.player); // an answer to a request sent on this socket can no longer arrive
      // A profile waiting for the server's 'left' cannot open after a drop: the leave may never arrive, and a later leave must not open it.
      S.pendingPage = null;
      voice.reset(); // the server drops us from voice when the connection drops
      if (e.code === 4000) {
        $banner.textContent = 'Tableverse is open in another tab. Reload to play here.';
        $banner.hidden = false;
        return;
      }
      if (e.code === 4001) { // signed out elsewhere, or the password was reset
        S.signingIn = false;
        hideBusy();
        clearClientSession();
        $banner.hidden = true;
        loadSnapshot();
        if (S.signedOutIntentionally) S.signedOutIntentionally = false; // this tab clicked Log out: show the public home, do not nag
        else openAuthSheet('login', 'You have been signed out. Please log in again.');
        return;
      }
      if (e.code === 4002) { // a newer login (another device) took over the single active session
        S.signingIn = false;
        hideBusy();
        clearClientSession();
        $banner.hidden = true;
        loadSnapshot();
        openAuthSheet('login', 'You signed in on another device, so this one was signed out. Log in again to play here.');
        return;
      }
      if (e.code === 1008) { if (S.signingIn) { S.signingIn = false; hideBusy(); loadSnapshot(); } return; } // refused (not logged in, not verified): the login sheet is already showing, do not loop
      // most drops are over within a second: the line appears only when one lasts, and stays until the connection is back
      if (!bannerTimer) { bannerTimer = setTimeout(() => { $banner.textContent = 'Reconnecting…'; $banner.hidden = false; }, 2000); }
      reconnectTimer = setTimeout(connect, Math.min(5000, 500 * 2 ** retry++));
    };
  }

  const hashCode = () => {
    const c = safeHash().toUpperCase();
    return /^[A-Z]{6}$/.test(c) ? c : '';
  };
  const setHash = (code) => {
    try { history.replaceState(null, '', code ? '#' + code : location.pathname + location.search); } catch { /* ignore */ }
  };

  /** Recent tables belong to the account: fetched from the server, so every device shows the same list. */
  async function loadRecent() {
    if (S.guest) { S.recentTables = []; return; }
    try {
      const r = await fetch('/api/me/recent', { credentials: 'same-origin' });
      const out = await r.json();
      if (!r.ok || !out.ok) return;
      S.recentTables = (out.tables || []).map((t) => ({ code: t.code, gameId: t.gameId, status: t.status, name: (gameMeta(t.gameId) || {}).name || t.gameId }));
      if (!S.room) render();
    } catch { /* offline: the list simply stays as it was */ }
  }

  // the incoming requests and invitations seen at the last load, by id: a new id is a new item even if another left
  let socialKeys = null;
  async function loadSocial({ quiet = false } = {}) {
    if (!S.ready || S.guest) return;
    let before = -1;
    let latestKeys = null;
    const gen = sessionGen;
    if (!quiet) { S.socialLoading = true; S.socialError = ''; }
    loadChallenge();
    loadInvites();
    loadDaily();
    loadPlans();
    try {
      const paths = [
      '/api/me/friends',
      '/api/me/friend-requests?direction=incoming',
      '/api/me/friend-requests?direction=outgoing',
      '/api/me/table-invitations?direction=incoming',
      '/api/me/table-invitations?direction=outgoing',
    ];
      const results = await Promise.all(paths.map(async (url) => {
        const r = await fetch(url, { credentials: 'same-origin' });
        // a proxy or server error page is not JSON: say the friends list could not load, not show a parse error
        const data = await r.json().catch(() => ({ ok: false }));
        // a paused switch (friends or table invitations) empties only its own group; the other groups still load
        if (r.status === 503 && data.code === 'feature_paused') return { paused: true };
        if (!r.ok || !data.ok) throw new Error(data.error || 'Could not load friends. Try again.');
        return data;
      }));
      if (gen !== sessionGen) return; // signed out or switched account while this was loading
      const list = (i, key) => (results[i].paused ? [] : results[i][key] || []);
      before = (S.friendRequests.incoming || []).length + (S.invitations.incoming || []).length;
      S.friends = list(0, 'friends');
      S.friendRequests = { incoming: list(1, 'requests'), outgoing: list(2, 'requests') };
      S.invitations = { incoming: list(3, 'invitations'), outgoing: list(4, 'invitations') };
      S.socialError = '';
      latestKeys = [...S.friendRequests.incoming.map((r) => 'f:' + (r.id ?? r.username ?? JSON.stringify(r))), ...S.invitations.incoming.map((r) => 'i:' + (r.id ?? r.code ?? JSON.stringify(r)))];
    } catch (error) {
      if (gen === sessionGen) S.socialError = error.message || 'Could not load friends.';
    } finally {
      S.socialLoading = false;
      if (gen !== sessionGen) return;
      const after = (S.friendRequests.incoming || []).length + (S.invitations.incoming || []).length;
      if (latestKeys) {
        const fresh = socialKeys && latestKeys.some((k) => !socialKeys.includes(k));
        if (fresh && CardTable.sound) CardTable.sound.play('notify'); // a new friend request or invitation
        socialKeys = latestKeys;
      }
      if (!S.room || S.room.status === 'lobby' || after !== before) render(); // in a running game only redraw when the bell count changed
    }
  }

  async function loadDaily() {
    const gen = sessionGen;
    const data = await fetch('/api/me/daily', { credentials: 'same-origin' }).then((r) => r.json()).catch(() => null);
    if (gen !== sessionGen || !data || !data.ok) return;
    if (data.season && JSON.stringify(data.season) !== JSON.stringify(S.season)) { S.season = data.season; if (!S.room) render(); }
    if (JSON.stringify(data.gameDay || null) !== JSON.stringify(S.gameDay || null)) { S.gameDay = data.gameDay || null; if (!S.room) render(); }
    setDaily(data.daily);
  }
  function setDaily(next) {
    if (!next || JSON.stringify(next) === JSON.stringify(S.daily)) return;
    S.daily = next;
    if (!S.room || (S.room.daily && S.room.status === 'finished')) render();
  }

  /** Game nights and cups, for accounts. A paused friends area answers with an error and the card is simply not shown. */
  async function loadPlans() {
    const gen = sessionGen;
    const data = S.isGuest ? null : await fetch('/api/me/plans', { credentials: 'same-origin' }).then((r) => r.json()).catch(() => null);
    if (gen === sessionGen && data) setPlans(data.ok && Array.isArray(data.nights) && Array.isArray(data.cups) ? { nights: data.nights, cups: data.cups } : null);
  }
  let plansTimer = null;
  function setPlans(next) {
    clearTimeout(plansTimer);
    // the card's button changes when a table opens: draw again at that moment
    const waits = next ? next.nights.map((n) => Date.parse(n.startsAt)).flatMap((t) => [t - plans.OPENS_MS, t]).map((t) => t - Date.now()).filter((t) => t > 0 && t < 6 * 3600000) : [];
    if (waits.length) plansTimer = setTimeout(() => { if (!S.room) render(); setPlans(S.plans); }, Math.min(...waits) + 500);
    if (JSON.stringify(next) === JSON.stringify(S.plans)) return;
    S.plans = next;
    if (next && !S.room) render();
  }
  /** One change to a game night or a cup; the answer is the new list. */
  async function planPost(path, body, success, label) {
    return withBusy(label, async () => {
      try {
        const out = await postJson(`/api/me/${path}`, body);
        setPlans({ nights: [], cups: [], ...S.plans, ...(out.nights ? { nights: out.nights } : {}), ...(out.cups ? { cups: out.cups } : {}) });
        if (success) toast(success);
        return true;
      } catch (error) { toast(error.message || 'That did not work. Try again.'); loadPlans(); return false; }
    });
  }
  /** Planning without enough friends: says how many it takes and goes to the Friends page. */
  function needFriends(title, cup) {
    modalActions.plansFriends = () => { closeModal(); openPage('friends'); };
    openModal(title, plans.needFriendsHTML(cup));
  }
  /** The sheet that plans a night or a cup: at least data-min friends, at most data-max. What went wrong is said in the sheet, and what was picked stays. */
  function openPlanForm(title, html, path, read, done) {
    openModal(title, html, (o) => {
      const form = o.querySelector('#planForm'), min = Number(form.dataset.min), max = Number(form.dataset.max), err = form.querySelector('.plan-error'), key = form.querySelector('[type="submit"]');
      const picked = () => [...form.querySelectorAll('[name="friend"]:checked')].map((b) => b.value);
      const check = () => { const n = picked().length; form.querySelectorAll('[name="friend"]').forEach((b) => { b.disabled = n >= max && !b.checked; }); key.disabled = n < min; };
      form.addEventListener('change', () => { err.hidden = true; check(); });
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (picked().length < min) return;
        key.disabled = true;
        try {
          const out = await withBusy('Asking your friends…', () => postJson(`/api/me/${path}`, { ...read(form), usernames: picked() }));
          setPlans({ nights: [], cups: [], ...S.plans, ...(out.nights ? { nights: out.nights } : {}), ...(out.cups ? { cups: out.cups } : {}) });
          closeModal(); toast(done);
        } catch (error) { err.textContent = error.message || 'That did not work. Try again.'; err.hidden = false; check(); }
      });
    });
  }

  /** Whether this server sends notifications, what this account wants, and whether this device gets them. */
  async function loadNotify() {
    if (S.guest || S.isGuest || S.notify) return;
    const gen = sessionGen, who = S.id;
    const data = await fetch('/api/me/notify', { credentials: 'same-origin' }).then((r) => r.json()).catch(() => null);
    if (gen !== sessionGen || !data || !data.ok || !data.prefs) return;
    let sub = data.key || data.app ? await plans.current().catch(() => null) : null;
    if (sub && store.get('tv_push') !== who) await sub.unsubscribe().catch(() => {}); // it was somebody else's, who did not log out
    if (gen !== sessionGen) return;
    // A browser can drop the address by itself, and the server's key can change: whoever had turned notifications on gets a new one without being asked
    const mine = store.get('tv_push') === who, fresh = mine && data.key ? await plans.renew(data.key, sub).catch(() => null) : null;
    if (gen !== sessionGen) return;
    if (fresh) { await saveDevice(fresh).catch(() => {}); sub = await plans.current().catch(() => null); }
    if (gen !== sessionGen) return;
    S.notify = { key: data.key, app: data.app, prefs: data.prefs, on: Boolean(sub && store.get('tv_push') === who) };
    // Firebase can give the app a new address: the server hears of it on the next visit
    if (S.notify.on && sub.endpoint.startsWith('app:') && sub.endpoint !== store.get('tv_push_app')) saveDevice({ app: 'android', id: sub.endpoint.slice(4) }).catch(() => {});
    if (!S.room) render();
    fillPushSlot();
  }
  /** The welcome and What's new have a place for the notification question. It is filled when the server's answer is here, which can be after they opened. */
  const PUSH_SLOT = '<div data-push-slot></div>';
  function fillPushSlot() { const slot = document.querySelector('#modal-overlay [data-push-slot]'); if (slot) slot.innerHTML = plans.askLineHTML(); }
  async function saveDevice(subscription) {
    await postJson('/api/me/notify/device', { subscription });
    store.set('tv_push', S.id);
    if (subscription.app) store.set('tv_push_app', `app:${subscription.id}`);
  }
  /** Sends a test to this device. Answers with words for the player. */
  async function testNotify() {
    try {
      const sub = await plans.current();
      const out = await postJson('/api/me/notify/test', { endpoint: sub ? sub.endpoint : '' });
      return out.waitSeconds ? `Now leave Tableverse. The test arrives in about ${out.waitSeconds} seconds.` : 'Sent. Nothing to see? Then this computer or phone is hiding it: turn on notifications for your browser in the system settings, and turn off “Do not disturb” or “Focus”.';
    } catch (err) { return err.message || 'The test could not be sent. Try again in a minute.'; }
  }
  async function turnNotify(on) {
    const n = S.notify; if (!n) return;
    try {
      if (on) { await saveDevice(await plans.subscribe(n.key)); n.on = true; toast('Notifications are on. You can change them in Settings.'); }
      else { await dropDevice(); n.on = false; toast('Notifications are off for this device.'); }
    } catch (error) { toast(error.message || 'Could not change notifications on this device.'); }
    if (!S.room) render();
  }
  /** This device stops getting the account's notifications: from Settings, and before logging out. */
  async function dropDevice() {
    const sub = await plans.current().catch(() => null);
    store.set('tv_push', '');
    if (!sub) return;
    await postJson('/api/me/notify/off', { endpoint: sub.endpoint }).catch(() => {});
    await sub.unsubscribe().catch(() => {});
  }
  /** A notification or a link that names a game night or a cup (#night=…, #cup=…) goes to its table. */
  function followPlanLink() {
    const to = /^(daily|challenge|news)$/.exec(safeHash());
    if (to) {
      setHash(S.room ? S.room.code : '');
      if (S.room) return;
      if (to[1] === 'news') { openWhatsNewDialog(); return; }
      if (S.page !== 'home') openPage('home');
      const sel = to[1] === 'daily' ? '.daily' : '[aria-label="This week\'s table challenge"]';
      let tries = 20; // the cards load after the page
      const show = () => { const el = document.querySelector(sel); if (el) el.scrollIntoView({ block: 'center' }); else if (tries-- > 0) setTimeout(show, 250); };
      show();
      return;
    }
    const m = /^(night|cup)=([0-9a-f-]{36})$/i.exec(safeHash());
    if (!m) return;
    setHash(S.room ? S.room.code : '');
    if (S.room && S.room.status === 'playing') { toast('Finish the game you are in first. The table waits for you in your plans.'); return; }
    send({ t: m[1].toLowerCase(), id: m[2].toLowerCase() });
  }

  /** The weekly challenge loads beside the friends list and never holds it up; without an answer its card is simply not shown. */
  async function loadChallenge() {
    const gen = sessionGen;
    const data = S.isGuest ? null : await fetch('/api/me/challenge', { credentials: 'same-origin' }).then((r) => r.json()).catch(() => null);
    if (gen === sessionGen) setChallenge(data && data.ok ? data.challenge : null);
  }
  function setChallenge(next) {
    if (JSON.stringify(next) === JSON.stringify(S.challenge)) return;
    const was = S.challenge && S.challenge.team;
    S.challenge = next;
    if (was && !was.done && next && next.team && next.team.done) toast('Your team finished this week’s table challenge.');
    if (!S.room) render();
  }
  /** Friend invites: what this account's link brought in. A new account first tells the server whose link it came through. */
  async function loadInvites() {
    const gen = sessionGen;
    if (S.isGuest || S.guest) return;
    const from = store.get('tv_invited_by');
    if (from) {
      try {
        await postJson('/api/me/invited', { from }); // the card on Home then says what is waiting
        if (gen !== sessionGen) return;
        store.remove('tv_invited_by');
      } catch (error) { if (error && error.status >= 400 && error.status < 500 && error.status !== 401 && error.status !== 429) store.remove('tv_invited_by'); } // not a new account: the note is no use any more
    }
    const data = await fetch('/api/me/invites', { credentials: 'same-origin' }).then((r) => r.json()).catch(() => null);
    if (gen !== sessionGen) return;
    const next = data && data.ok ? data.invites : null;
    if (JSON.stringify(next) === JSON.stringify(S.invites || null)) return;
    S.invites = next;
    if (!S.room) render();
  }
  async function challengePost(path, body, success, label) {
    await withBusy(label, async () => {
      try {
        setChallenge((await postJson(`/api/me/challenge/${path}`, body)).challenge);
        if (success) toast(success);
      } catch (error) { toast(error.message || 'Could not update the challenge.'); loadChallenge(); }
    });
  }

  async function searchFriends(query) {
    S.friendQuery = query.trim();
    if (S.friendQuery.length < 1) { S.friendSearch = []; render(); return; }
    S.friendSearchBusy = true;
    render();
    const gen = sessionGen;
    try {
      const r = await fetch(`/api/me/friends/search?username=${encodeURIComponent(S.friendQuery)}`, { credentials: 'same-origin' });
      const data = await r.json();
      if (!r.ok || !data.ok) throw new Error(data.error || 'Search failed.');
      if (gen !== sessionGen) return;
      S.friendSearch = data.players || [];
      S.socialError = '';
    } catch (error) { S.friendSearch = []; S.socialError = error.message || 'Search failed.'; } // a failed search must not leave older results on screen
    finally { S.friendSearchBusy = false; if (!S.room) render(); }
  }

  async function socialPost(path, body, success, label = 'Updating…') {
    await withBusy(label, async () => {
      try {
        await postJson(path, body);
        S.socialError = '';
        if (success) toast(success);
        await loadSocial({ quiet: true });
      } catch (error) {
        S.socialError = error.message || 'Could not update friends.';
        if (!S.room) render();
      }
    });
  }

  function joinAcceptedInvitation(invitation) {
    if (!invitation || invitation.status !== 'accepted') { hideBusy(); return toast('Accept the invitation before joining.'); }
    const game = gameMeta(invitation.game_id || invitation.gameId);
    toast(`Joining ${(game && game.name) || 'private'} table…`);
    const code = invitation.room_code || invitation.roomCode;
    if (!code) { hideBusy(); return toast('This invitation has no table code. Ask the host to invite you again.'); }
    joinTable(code, 'join', 'friend');
  }

  function recentTablesHTML() {
    if (!S.recentTables.length) return '';
    const rows = S.recentTables.map((r) => {
      const mine = S.rejoin.find((x) => x.code === r.code);
      if (mine && mine.canReclaim === false && mine.noSeatedHumans) {
        return `<div class="recent-table"><span>↺</span><b>${esc(r.name)}</b><code>${esc(r.code)}</code><small>Game paused</small></div>`;
      }
      const reclaim = mine && mine.canReclaim !== false;
      const status = reclaim ? 'Your seat is waiting' : mine ? 'Watch game' : r.status === 'playing' ? 'In progress' : 'Open';
      const action = mine && !reclaim ? 'watch' : 'rejoin';
      return `<button class="recent-table ${reclaim ? 'mine' : ''}" data-act="${action}" data-code="${esc(r.code)}"><span>↺</span><b>${esc(r.name)}</b><code>${esc(r.code)}</code>${reclaim ? '<em class="rj-badge">Rejoin</em>' : `<small>${status}</small>`}</button>`;
    }).join('');
    return `<section class="home-section"><h2 class="section">Recent tables</h2><div class="recent-tables">${rows}</div></section>`;
  }

  /** Big banner at the top of the home screen: a game is running and a bot is playing your seat. */
  function rejoinBannerHTML() {
    if (!S.rejoin.length) return '';
    return S.rejoin.map((r) => {
      const g = gameMeta(r.gameId) || { id: r.gameId, name: r.gameId, icon: '🎴' };
      const canReclaim = r.canReclaim !== false;
      const message = canReclaim
        ? `${r.paused ? 'Everyone stepped out, so it is paused' : 'A bot is playing your seat'} at table <code>${esc(r.code)}</code>. Jump back in to carry on.`
        : `${r.noSeatedHumans ? 'The rejoin window has passed, so this game cannot resume.' : 'The rejoin window has passed, but you can still watch'} at table <code>${esc(r.code)}</code>.`;
      const action = canReclaim
        ? `<button class="btn" data-act="rejoin" data-code="${esc(r.code)}">Rejoin</button>`
        : r.noSeatedHumans ? '' : `<button class="btn" data-act="watch" data-code="${esc(r.code)}">Watch</button>`;
      return `<div class="rejoin-banner panel" role="status"><span class="rj-ico">${gameMark(g)}</span><div class="rj-text"><b>Your ${esc(g.name)} game is still running</b><span>${message}</span></div>${action}</div>`;
    }).join('');
  }

  function tableByCode(code) {
    return S.publicTables.find((t) => t.code === code) || null;
  }

  // ---- managed announcements (Stage 20.5). Legacy ANNOUNCEMENT text above keeps working; these are added next to it.
  const LEVEL_ICON = { info: 'bell', warning: 'flag', success: 'check' };
  // Guest dismissals live under their own key, `ct_ann_rev`, as `id:revision` entries. The key the earlier format used is never
  // read, so no old entry can hide a banner (whatever its text, even "2").
  const GUEST_DISMISS_KEY = 'ct_ann_rev';
  const guestDismissed = () => { try { return JSON.parse(store.get(GUEST_DISMISS_KEY) || '[]').filter((e) => typeof e === 'string'); } catch { return []; } };
  // A dismissal is kept per revision: an edit of a banner (text, level, audience or schedule) makes a new revision, and the banner
  // shows again. Signed-in dismissals are stored on the account with the revision the player saw; guests keep the same key here.
  // The highest revision this guest dismissed, per announcement. A dismissal of revision N hides N and any older revision (a
  // server instance may still send an older cached copy); a newer revision is shown.
  const dismissedMax = () => {
    const max = new Map();
    for (const e of guestDismissed()) {
      const i = e.lastIndexOf(':'); const id = e.slice(0, i); const rev = Number(e.slice(i + 1));
      if (id && Number.isSafeInteger(rev) && rev >= 1 && rev > (max.get(id) || 0)) max.set(id, rev);
    }
    return max;
  };
  // Guest entries written before revisions (`id:text`) are not honoured: an edit made after such an entry was written cannot be
  // told from an unedited banner, so the safe choice is to show it once more rather than hide a changed banner.
  function guestHidden(list) {
    const max = dismissedMax();
    return new Set(list.filter((a) => (max.get(a.id) || 0) >= a.revision).map((a) => a.id));
  }
  async function loadBanners() {
    try {
      const r = await fetch('/api/announcements', { credentials: 'same-origin' });
      const out = await r.json();
      if (!out || !out.ok) return;
      const all = out.announcements || [];
      const hidden = out.signedIn ? new Set() : guestHidden(all); // signed-in dismissals are already applied by the server
      const next = all.filter((a) => !hidden.has(a.id));
      if (JSON.stringify(next) !== JSON.stringify(S.banners)) { S.banners = next; render(); }
    } catch { /* offline: keep what is shown */ }
  }
  // only the newest request may set the staff flag, so a delayed older answer cannot undo a newer role change
  let staffHintSeq = 0;
  async function loadStaffHint() {
    const seq = ++staffHintSeq;
    try {
      const r = await fetch('/api/admin/me', { credentials: 'same-origin' });
      const out = await r.json();
      if (seq !== staffHintSeq) return;
      const staff = !!(out && out.ok && out.isAdmin);
      if (staff !== S.isStaff) { S.isStaff = staff; render(); }
    } catch { /* ignore */ }
  }
  const bannersHTML = () => S.banners.map((b) => `<div class="notice-bar notice-${esc(b.level)}" role="status"><span><span aria-hidden="true">${LEVEL_ICON[b.level] ? ico(LEVEL_ICON[b.level]) : ''}</span> ${esc(b.message)}</span><button type="button" class="wn-close" data-act="dismissBanner" data-id="${esc(b.id)}" aria-label="Dismiss announcement">✕</button></div>`).join('');
  async function dismissBanner(id) {
    const dismissed = S.banners.find((b) => b.id === id);
    S.banners = S.banners.filter((b) => b.id !== id);
    render();
    if (S.guest) {
      if (dismissed) {
        const max = dismissedMax();
        // keep the highest revision, and re-insert the id so it counts as the most recent one: Map.set on an existing key keeps its old
        // position, and the oldest entries are the ones trimmed below
        const highest = Math.max(max.get(dismissed.id) || 0, dismissed.revision);
        max.delete(dismissed.id);
        max.set(dismissed.id, highest);
        store.set(GUEST_DISMISS_KEY, JSON.stringify([...max].map(([id, rev]) => `${id}:${rev}`).slice(-50)));
      }
      return;
    }
    // the revision on screen is sent, so an edit that lands meanwhile is not hidden by this dismissal
    try { await postJson('/api/announcements/dismiss', { id, revision: dismissed ? dismissed.revision : undefined }); } catch { /* it comes back on the next refresh if the server did not record it */ }
  }
  // the schedule is decided on the server, so a banner can appear, expire or be ended while the page is open: look again now and then
  // Background refreshes follow use: they run only while the page is visible and the person has done something in the last
  // 5 minutes. A tab left open all day would otherwise ask the server (and so the database) every minute, which keeps the
  // database awake for nobody. Coming back, or the first input after a pause, refreshes at once.
  const POLL_IDLE_MS = 5 * 60 * 1000;
  let lastInputAt = Date.now();
  let polling = true; // false once the pause has begun
  const pollWanted = () => document.visibilityState === 'visible' && Date.now() - lastInputAt < POLL_IDLE_MS;
  const refreshBackground = () => { loadBanners(); if (S.ready && !S.room) loadSocial({ quiet: true }); };
  const noteInput = () => {
    lastInputAt = Date.now();
    if (!polling && document.visibilityState === 'visible') { polling = true; refreshBackground(); }
  };
  for (const ev of ['pointerdown', 'keydown', 'touchstart', 'wheel', 'mousemove']) window.addEventListener(ev, noteInput, { passive: true, capture: true });
  setInterval(() => { if (pollWanted()) refreshBackground(); else polling = false; }, 60 * 1000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { lastInputAt = Date.now(); polling = true; refreshBackground(); } });

  function openFeedbackModal() {
    openModal('Send feedback', `<form id="fbForm" class="fb-form">
        <label class="label" for="fbCat">What is it about?</label>
        <select id="fbCat"><option value="idea">An idea</option><option value="bug">A problem</option><option value="other">Something else</option></select>
        <label class="label" for="fbMsg">Your message</label>
        <textarea id="fbMsg" rows="5" maxlength="1000" required placeholder="Tell us what happened or what you would like."></textarea>
        <small class="hint">We read every message. Please do not include passwords or personal details.</small>
        <p id="fbOut" role="status"></p>
        <button class="btn" type="submit">Send</button>
      </form>`, (o) => {
      const form = o.querySelector('#fbForm');
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const out = o.querySelector('#fbOut');
        const btn = form.querySelector('button[type="submit"]');
        btn.disabled = true;
        try {
          const r = await postJson('/api/feedback', { category: form.querySelector('#fbCat').value, message: form.querySelector('#fbMsg').value });
          closeModal();
          toast(r.message || 'Thank you!');
        } catch (err) { out.textContent = err.message; btn.disabled = false; }
      });
    });
  }

  /** Home data for visitors (no socket): the public games list, the live table directory and the site announcement. */
  // The server says which legal pages are live (privacy, terms, Impressum). Each link is shown only when its page answers 200.
  function applyLegal(m) {
    if (typeof m.impressumPublished === 'boolean') S.impressumPublished = m.impressumPublished;
    if (typeof m.privacyPublished === 'boolean') S.privacyPublished = m.privacyPublished;
    if (typeof m.termsPublished === 'boolean') S.termsPublished = m.termsPublished;
  }
  /** Links for the sign-in and sign-up sheet. Empty when no legal page is live. */
  function legalLinksHtml(guest = false) {
    const links = [];
    if (S.privacyPublished) links.push('<a href="/privacy">Privacy notice</a>');
    if (S.termsPublished) links.push('<a href="/terms">Terms</a>');
    if (S.impressumPublished) links.push('<a href="/impressum.html">Impressum</a>');
    return links.length ? `<p class="hint auth-legal">${S.termsPublished ? (guest ? 'By playing as a guest you accept the Terms.<br>' : 'By creating an account you accept the Terms.<br>') : ''}${links.join(' · ')}</p>` : '';
  }
  // A sign-in sheet that was already open when the flags arrived gets the links added (or removed) in place, so typed input survives.
  function syncImpressumLink() {
    const sheet = document.querySelector('#auth-overlay .sheet');
    if (!sheet) return;
    sheet.querySelectorAll('.auth-legal').forEach((el) => el.remove());
    const html = legalLinksHtml(document.getElementById('auth-overlay').dataset.guest === '1');
    if (html) sheet.insertAdjacentHTML('beforeend', html);
  }

  /* The rules and options of the games are long and change only with a release, so the page keeps the last list it was sent with its version.
   * It names that version when it connects, and the server then sends only each game's switches (see gamesFor in server.js). */
  let gamesKept = null;
  function keptGames() {
    if (!gamesKept) { try { const k = JSON.parse(localStorage.getItem('tv_games') || 'null'); if (k && typeof k.v === 'string' && Array.isArray(k.list) && k.list.length) gamesKept = k; } catch { /* ask for the whole list */ } }
    return gamesKept;
  }
  function takeGames(m) {
    if (Array.isArray(m.games)) {
      if (typeof m.gamesV === 'string' && !(gamesKept && gamesKept.v === m.gamesV)) {
        gamesKept = { v: m.gamesV, list: m.games };
        try { localStorage.setItem('tv_games', JSON.stringify(gamesKept)); } catch { /* storage is full or off: kept until the page closes */ }
      }
      return m.games;
    }
    const kept = keptGames();
    if (!Array.isArray(m.gameSwitches) || !kept || kept.v !== m.gamesV) return S.games || [];
    const byId = new Map(kept.list.map((g) => [g.id, g]));
    return m.gameSwitches.filter(([id]) => byId.has(id)).map(([id, access, enabled, beta]) => ({ ...byId.get(id), access, enabled, beta }));
  }

  async function loadSnapshot() {
    S.guest = true;
    S.rejoin = []; // a stale "your game is waiting" banner must not survive into guest browsing
    try {
      const r = await fetch('/api/games', { credentials: 'same-origin' });
      const out = await r.json();
      if (out && out.ok) {
        S.games = takeGames(out);
        S.gamesLoaded = true; S.gamesFailed = false;
        S.guestPlay = out.guestPlay === true;
        if (Number(out.guestHours) > 0) S.guestHours = Number(out.guestHours);
        syncGuestOption();
        S.publicTables = out.tables || [];
        if (S.guest) { S.daily = out.daily || null; S.gameDay = out.gameDay || null; }
        S.communityLink = typeof out.communityLink === 'string' ? out.communityLink : '';
        S.instagramLink = typeof out.instagramLink === 'string' ? out.instagramLink : '';
        S.announcement = typeof out.announcement === 'string' ? out.announcement : '';
        // signed-out visitors get the publication flag here (they have no welcome); only a real boolean may change it
        applyLegal(out);
        syncImpressumLink();
      } else if (!S.gamesLoaded) S.gamesFailed = true; // the server answered with an error: say so, do not show a loading state forever
    } catch { S.gamesFailed = !S.gamesLoaded; /* offline: the home screen still renders; the game list says so instead of loading forever */ }
    render();
    loadBanners();
  }

  /** Play actions need a live lobby session: guests are asked to log in, and the action they tapped runs right after. */
  const authed = () => !S.guest && !!ws && ws.readyState === 1;
  function gateLogin(fn) {
    if (authed()) {
      fn();
      return;
    }
    S.pending = [fn];
    if (S.signingIn) return; // the login already succeeded: run the action when the table connection is ready, do not ask again
    if (!S.guest) {
      // logged in with a valid session, the socket is just down: keep the action for the reconnect instead of nagging
      if (!ws || ws.readyState >= 2) connect();
      return;
    }
    const code = hashCode();
    openAuthSheet('login', code ? `Log in to join table ${code}.` : 'Log in to play. You go straight back to what you tapped.');
  }

  function tableJoinModeOptions(t) {
    if (!t) return ['join', 'spectate'];
    if (t.status === 'playing') return ['spectate'];
    return ['join', 'spectate'];
  }

  function openJoinModeDialog(code, t, onPick) {
    const modes = tableJoinModeOptions(t);
    if (modes.length === 1) return onPick(modes[0]);
    const overlay = document.createElement('div');
    overlay.className = 'overlay';
    const label = t
      ? (t.status === 'playing' ? 'This table is in progress.' : 'This table is waiting in the lobby.')
      : 'Choose how to enter this table.';
    overlay.innerHTML = `<div class="sheet" data-stop="1" role="dialog" aria-label="Join or spectate"><h2>Join table ${esc(code)}</h2><p class="hint">${esc(label)}</p><div class="row" style="margin-top:12px; gap:10px; flex-wrap:wrap">${modes.includes('join') ? '<button class="btn" data-join-mode="join">Join as player</button>' : ''}${modes.includes('spectate') ? '<button class="btn ghost" data-join-mode="spectate">Spectate</button>' : ''}</div><div class="row" style="margin-top:10px"><button class="btn ghost small" data-join-close="1">Cancel</button></div></div>`;
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay || e.target.closest('[data-join-close]')) {
        overlay.remove();
        return;
      }
      const pick = e.target.closest('[data-join-mode]');
      if (!pick) return;
      overlay.remove();
      onPick(pick.dataset.joinMode);
    });
    document.body.appendChild(overlay);
  }

  /** Joining any table (directory, recent, code box or invite link) goes through the same gate: guests are asked to log in first. */
  function askJoinMode(code, t, via) {
    if (!authed()) return gateLogin(() => askJoinMode(code, tableByCode(code), via));
    openJoinModeDialog(code, t, (mode) => joinTable(code, mode, via));
  }

  function publicTableAction(t) {
    // a seat the viewer can still reclaim gives the same Rejoin as the banner above, not Spectate
    const seat = S.rejoin.find((r) => r.code === t.code && r.canReclaim !== false);
    if (seat) return { label: 'Rejoin', disabled: false, cls: '', act: 'rejoin' };
    if (t.status === 'playing') return { label: 'Spectate', disabled: false, cls: 'ghost' };
    if (t.members >= t.seats) return { label: 'Full', disabled: true, cls: 'ghost' };
    return { label: 'Join / Spectate', disabled: false, cls: '' };
  }

  const LACQUER = ['#e23a1e', '#1d4ed8', '#f6b100', '#0f8a5a', '#f48fb1', '#7a4fcf', '#2ba597', '#f08030'];
  /** A round beech table seen from above: the game in the middle, a coloured peg for every player, a dashed ring for every free seat. */
  function roundTableHTML(g, seats, taken) {
    const n = Math.min(seats, 8);
    const pegs = Array.from({ length: n }, (_, k) => {
      const a = ((-90 + (k * 360) / n) * Math.PI) / 180;
      const at = `left:${(50 + 42 * Math.cos(a)).toFixed(1)}%;top:${(48 + 40 * Math.sin(a)).toFixed(1)}%`;
      return k < taken ? `<b style="${at};background:${LACQUER[k]}"></b>` : `<b class="free" style="${at}"></b>`;
    }).join('');
    return `<span class="round" aria-hidden="true"><i></i>${gameMark(g)}${pegs}</span>`;
  }
  /** What a person deciding whether to sit down needs to know about an open table. */
  function seatsLeftText(t) {
    if (t.status === 'playing') return 'Playing now';
    const left = t.seats - t.members;
    return left <= 0 ? 'Table is full' : left === 1 ? 'Last seat' : `${left} seats left`;
  }

  /** A row that scrolls sideways, with a key at each end for people with a mouse (a finger just swipes). */
  const railHTML = (row) => `<div class="rail">${row}<button type="button" class="rail-key prev" data-rail="-1" aria-label="Scroll back" hidden>‹</button><button type="button" class="rail-key next" data-rail="1" aria-label="Scroll on" hidden>›</button></div>`;
  function publicTablesHTML() {
    const count = S.publicTables.length;
    if (!count) return ''; // nothing open: no empty block on the home page
    const rows = S.publicTables.map((t) => {
      const g = gameMeta(t.gameId) || { id: t.gameId, name: t.gameId, icon: '' };
      const action = publicTableAction(t);
      return `<div class="public-table">${roundTableHTML(g, t.seats, t.members)}<div class="public-table-info"><b>${esc(g.name)}</b><span>${esc(t.host)}’s table, ${t.members} of ${t.seats} in</span><span class="left">${seatsLeftText(t)}${t.spectators ? `, ${t.spectators} watching` : ''}</span><button class="btn ${action.cls} small" data-act="${action.act || 'joinPublic'}" data-code="${esc(t.code)}" ${action.disabled ? 'disabled' : ''}>${action.label}</button></div></div>`;
    }).join('');
    return `<section class="home-section public-tables-panel open-tables${S.sessionListOpen ? '' : ' shut'}"><div><h2>Seats open right now</h2><button class="linklike" data-act="toggleSessions" aria-expanded="${S.sessionListOpen}">${S.sessionListOpen ? 'Hide' : `Show ${count} table${count === 1 ? '' : 's'}`}</button></div>${S.sessionListOpen ? `${railHTML(`<div class="public-tables">${rows}</div>`)}` : ''}</section>`;
  }

  /** `via` says how the person arrived, for the invite counter only: 'link' (a shared table link) or 'friend' (an accepted invitation). */
  function joinTable(code, mode, via) {
    if (!S.named || !S.name) return toast('Choose a player name first.');
    const msg = { t: 'join', code, name: S.name, avatar: S.avatar || undefined };
    if (mode === 'spectate') msg.spectate = true;
    if (via === 'link' || via === 'friend') msg.via = via;
    send(msg);
  }


  // TURN logins expire (see lib/voiceRelay.js). Ask for new ones ten minutes before the current ones stop working.
  const ICE_REFRESH_LEAD_MS = 10 * 60 * 1000;
  const ICE_ASK_GAP_MS = 21000; // the server answers at most once per 20 s (ICE_REFRESH_MIN_MS); a closer request is ignored
  let iceTimer = null;
  let lastIceAsk = 0;
  function scheduleIceRefresh() {
    clearTimeout(iceTimer); iceTimer = null;
    if (!S.iceExpiresAt) return; // no time-limited logins: nothing to refresh
    // Due when the lead time is reached. If that is already past (for example after a sleep, or a late reply), ask now,
    // but no sooner than the gap after the last request, so the request is not ignored by the server.
    const due = S.iceExpiresAt - ICE_REFRESH_LEAD_MS - Date.now();
    const wait = Math.max(0, due, lastIceAsk + ICE_ASK_GAP_MS - Date.now());
    iceTimer = setTimeout(() => { iceTimer = null; lastIceAsk = Date.now(); send({ t: 'ice' }); }, wait);
  }

  // Voice relay (TURN) status from the server. Tells the player once when it stops working, and when it works again.
  const TURN_NOTICE = {
    unavailable: 'The voice relay cannot be reached right now. Players on strict networks may not hear each other; it is retried automatically.',
    quota: 'The voice relay refused new logins, so some players may not be able to connect through it. It is retried automatically.',
  };
  // one notice when the relay stops working; the "back" notice only after that one. Pending or other states change nothing.
  function noteTurnStatus(s) {
    if (!s || s === S.turnStatus) return;
    S.turnStatus = s;
    if (TURN_NOTICE[s]) {
      if (!S.turnNoticeOpen) toast(TURN_NOTICE[s]);
      S.turnNoticeOpen = true;
    } else if (s === 'ready' && S.turnNoticeOpen) {
      S.turnNoticeOpen = false;
      toast('The voice relay is back.');
    }
  }

  function onMessage(m) {
    // A veil that a loading request owns stays until that request settles; any other veil (sign-in, an action) goes now
    if (m.t === 'state' || m.t === 'left' || m.t === 'error' || m.t === 'welcome') { S.signingIn = false; if (!httpBusy && !reqVeilOwned) hideBusy(); }
    else if ((m.t === 'notice' || m.t === 'blocks') && BUSY_MOD.has(busyKind) && !httpBusy) hideBusy();
    switch (m.t) {
      case 'role': {
        // the owner changed this account's role while it was connected
        S.role = m.role; S.isGuest = m.role === 'guest';
        loadStaffHint();
        render();
        break;
      }
      case 'games': {
        // the owner switched a game on or off: the home page and the create buttons update at once
        S.games = takeGames(m);
        S.gamesLoaded = true; S.gamesFailed = false;
        render();
        break;
      }
      case 'identity': {
        // this guest's account was confirmed (from the e-mail link, in this tab or another): the page drops its guest state now
        S.isGuest = m.isGuest === true;
        S.role = m.role || S.role;
        S.guestLocked = Array.isArray(m.guestLocked) ? m.guestLocked : [];
        if (m.username) { S.username = m.username; store.set('ct_username', S.username); }
        if (!S.isGuest) toast('Your account is confirmed. Your games and history are yours.');
        render();
        loadLockedPageData();
        break;
      }
      case 'welcome': {
        welcomeSeq += 1;
        clearTimeout(staleRoomTimer);
        if (S.room) {
          const seq = welcomeSeq;
          staleRoomTimer = setTimeout(() => { if (S.room && seq === welcomeSeq && stateSeq < seq) onMessage({ t: 'left' }); }, 8000);
        }
        S.id = m.id;
        S.role = m.role || 'user'; // owner | admin | user | guest: decides which games are open (see gameOpenFor)
        S.isGuest = S.role === 'guest'; // the server's role decides guest reminders and the upgrade path, not an earlier sign-in
        if (!S.isGuest && !(S.shop && S.shop.data)) setTimeout(() => { loadShop({ quiet: true }); }, 0); // the colourway and card back this account wears (and any coins its badges earned)
        S.guestLocked = Array.isArray(m.guestLocked) ? m.guestLocked : []; // areas the owner has locked for guests
        S.communityLink = typeof m.communityLink === 'string' ? m.communityLink : ''; // the WhatsApp Community link; '' hides it
        S.instagramLink = typeof m.instagramLink === 'string' ? m.instagramLink : ''; // the Instagram link; '' hides it
        // Join public chat on every welcome, not only once it has been opened: the server sends new messages only to members,
        // so a player who never opened it would get no messages and no unread badge. The server forgets membership when the socket changes.
        S.wantPublic = true;
        // Public chat open on this screen: rejoin actively, so posting works at once. Otherwise join passively (notifications only).
        send({ t: 'pjoin', passive: !(S.chatOpen && S.chatTab === 'public') });
        if (S.page === 'player' && S.player && S.player.data) resyncPlayerBlock(); // the server's state after a drop, not the optimistic one
        applyLegal(m); // the server decides each link (see server.js legalFlags)
        S.token = '';
        S.guest = false;
        refreshLevel(); // detect levels only after welcome confirms the signed-in account
        S.games = takeGames(m);
        S.gamesLoaded = true; S.gamesFailed = false;
        S.publicTables = m.tables || [];
        S.rejoin = m.rejoin || [];
        S.announcement = typeof m.announcement === 'string' ? m.announcement : '';
        loadBanners();
        loadStaffHint();
        S.avatars = m.avatars || [];
        S.emotes = m.emotes || [];
        S.reactions = Array.isArray(m.reactions) ? m.reactions : [];
        S.ice = Array.isArray(m.ice) ? m.ice : [];
        S.iceExpiresAt = typeof m.iceExpiresAt === 'number' ? m.iceExpiresAt : null;
        S.voiceEnabled = m.voiceEnabled === true; // the server decides; voice controls stay hidden unless it says yes
        S.iceOnJoin = m.iceOnJoin === true; // the TURN logins come when voice is joined, not with the welcome
        S.iceFresh = false; S.relayOnly = false;
        noteTurnStatus(m.turnStatus);
        scheduleIceRefresh();
        if (!S.name) S.name = m.name;
        if (!S.avatar) S.avatar = m.avatar;
        S.hat = typeof m.hat === 'string' ? m.hat : null;
        S.outfit = typeof m.outfit === 'string' ? m.outfit : null; S.move = typeof m.move === 'string' ? m.move : null;
        S.ready = S.seen = true; // seen: this account's page has been shown
        render();
        loadRecent();
        loadSocial({ quiet: true });
        loadNotify();
        if (document.hidden) send({ t: 'away', on: true });
        loadLockedPageData(); // a guest who confirmed their account while disconnected reconnects as registered
        if (!S.routed) { S.routed = true; applyRoute(); } // open #profile or #u/<name> if that is where the person came in
        const queue = S.pending;
        S.pending = [];
        for (const fn of queue) {
          try { fn(); } catch { /* a stale action must not break the session */ }
        }
        if (!queue.length) followPlanLink();
        const code = hashCode();
        const sitAt = inviteSit; inviteSit = '';
        if (code && !S.room && !queue.length) {
          const t = tableByCode(code);
          if (sitAt === code) joinTable(code, t && (t.status === 'playing' || t.members >= t.seats) ? 'spectate' : 'join', 'link'); // the invitation sheet already asked
          else askJoinMode(code, t, 'link'); // arrived through a table link (#CODE)
        }
        break;
      }
      case 'authRequired': {
        applyLegal(m); // signed-out sheet has no welcome, so the flags ride on this message too
        const hadAccount = Boolean(S.id); // a player who was signed in (their cookie expired while disconnected) is still told so
        S.signingIn = false;
        hideBusy();
        clearClientSession();
        S.ready = false;
        loadSnapshot();
        // A visitor who has no session (a reconnect on the home page, or after logging out) is not asked to log in: the login
        // sheet opens when they tap something that needs an account (gateLogin).
        if (m.reason === 'visitor' && !hadAccount) break;
        // A reconnect of a visitor lands here too. Keep the sheet that is already open (sign-up included), so what was typed stays.
        openAuthSheet(document.getElementById('auth-overlay')?.dataset.tab || 'login', m.message || 'Log in to play.');
        break;
      }
      case 'blocks':
        S.blocked = Array.isArray(m.blocks) ? m.blocks : [];
        if (S.page === 'profile') render();
        else if (S.page === 'player') resyncPlayerBlock();
        break;
      case 'ice':
        // fresh TURN logins: used by new connections, and applied to the ones already open
        S.ice = Array.isArray(m.ice) ? m.ice : [];
        S.iceExpiresAt = typeof m.iceExpiresAt === 'number' ? m.iceExpiresAt : null;
        const voiceWasOn = S.voiceEnabled;
        S.voiceEnabled = m.voiceEnabled === true;
        if (voice && !S.voiceEnabled && voice.state.joined) voice.leave(); // voice is off: end our call and release the microphone
        S.iceOnJoin = m.iceOnJoin === true;
        S.iceFresh = S.ice.length > 0; // logins for a call have arrived (an empty list is what leaving voice sends)
        const wasRelayOnly = S.relayOnly;
        S.relayOnly = m.relayOnly === true; // set by the server for testing only
        if (S.relayOnly && !wasRelayOnly) toast('Voice test mode: audio is forced through the relay.');
        noteTurnStatus(m.turnStatus);
        scheduleIceRefresh();
        if (voice) { voice.refreshIce(); voice.reconcile(); }
        if (voiceWasOn !== S.voiceEnabled) render(); // the voice controls appear or go as availability changes
        break;
      case 'tables': {
        const key = JSON.stringify([m.tables, m.rejoin]);
        S.publicTables = m.tables || [];
        S.rejoin = m.rejoin || [];
        if (key === S.tablesKey) break; // nothing changed: do not rebuild the screen
        S.tablesKey = key;
        if (!S.room) render();
        break;
      }
      case 'aim':
        if (CardTable.onAim && S.room) CardTable.onAim(m);
        break;
      case 'emote':
        showEmote(m.id, m.e, m);
        CardTable.sound.play('emote');
        break;
      case 'chat':
        onChat(m.m);
        break;
      case 'reaction':
        onReaction(m);
        break;
      case 'voice':
        voice.updateList(m.ids);
        break;
      case 'rtc':
        voice.handleRtc(m.from, m.data);
        break;
      case 'typing':
        onTyping(m);
        break;
      case 'chatlog':
        clearTypers();
        S.replyTo = null;
        drawReply();
        S.chat = m.messages || [];
        S.unread = 0;
        drawChat();
        updateBadges();
        break;
      case 'pchatlog':
        S.pchat = m.messages || [];
        if (S.chatOpen && S.chatTab === 'public') { drawChat(); drawTabs(); }
        break;
      case 'pchat':
        onPublic(m.m);
        break;
      case 'ptyping':
        onTyping(m, ptypers);
        break;
      case 'pmembers':
        S.pOnline = m.count || 0;
        if (S.chatOpen && S.chatTab === 'public') $chat.querySelector('.chat-watch').textContent = publicCountText();
        break;
      case 'notice':
        toast(m.text);
        break;
      case 'daily':
        setDaily(m.daily);
        break;
      case 'cups':
        loadPlans();
        break;
      case 'socialNotice':
        S.socialNotice = m.text || 'You have a new friends update.';
        toast(S.socialNotice);
        if (S.ready) loadSocial({ quiet: true });
        render();
        break;
      case 'latency':
        S.ping = Number.isFinite(m.ms) ? m.ms : null;
        for (const el of document.querySelectorAll('[data-ping-self]')) el.outerHTML = pingBadge(S.ping, { label: el.dataset.label === '1', live: 'self' });
        break;
      case 'socialPresence':
        if (Array.isArray(m.friends)) S.friends = m.friends;
        else {
          const friend = S.friends.find((f) => f.id === m.playerId);
          if (friend) { friend.online = Boolean(m.online); friend.playing = m.playing || null; friend.ping = Number.isFinite(m.ping) ? m.ping : null; friend.last_seen = m.lastSeen || friend.last_seen; }
        }
        if (!S.room) render();
        break;
      case 'state': {
        stateSeq = welcomeSeq;
        const { now, ...stable } = m.room;
        const stateKey = JSON.stringify([stable, m.view]);
        const same = stateKey === S.stateKey && S.room;
        S.stateKey = stateKey;
        prevRoom = S.room;
        S.room = m.room;
        S.view = m.view;
        startLearning(m.room);
        // the game context changes its session only when a view from a new connection, or a new table, arrives
        const newSession = viewConnection !== connectionId || !prevRoom || prevRoom.code !== m.room.code;
        viewConnection = connectionId;
        if (!prevRoom || prevRoom.code !== m.room.code) tableVisit += 1;
        // a seat change is confirmed when the table shows a new order; an error or the fallback timeout also ends the wait
        if (S.seatChange && (Date.now() > S.seatChange.until || m.room.members.map((x) => x.id).join() !== S.seatChange.from)) S.seatChange = null;
        S.skew = (m.room.now || Date.now()) - Date.now();
        // identical to what is on screen (a presence or ping tick): keep the DOM, the focus and any animation; a new connection still
        // redraws, so the game learns its new session before the next change arrives
        if (same) { if (newSession && S.room) render(); break; }
        setHash(m.room.code);
        roomSoundsFor(prevRoom, m.room);
        if (S.chatOpen) drawQuick(); // the one-tap phrases follow the game: lobby, playing, finished
        soundsFor(prevView, m.view);
        prevView = m.view;
        const mine = !!(m.view && m.view.myTurn);
        if (mine && !wasMyTurn) {
          try { if (buzzOn() && navigator.vibrate) navigator.vibrate(70); } catch { /* ignore */ }
          if (document.hidden) document.title = '● Your turn · Tableverse';
        }
        wasMyTurn = mine;
        render();
        break;
      }
      case 'left':
        $app.classList.remove('gate-locked', 'gate-shut', 'ready-wait');
        voice.reset();
        S.card = null; closeModal();
        S.rosterOpen = false; // the next table's voice list starts closed
        S.page = 'home';
        loadRecent();
        S.room = null;
        S.view = null;
        S.chat = [];
        // Refresh directory after returning to the home screen; the last tables
        // update may have arrived while this client was still inside a room.
        S.unread = 0;
        closeChat();
        wasMyTurn = false;
        // A profile asked for from a table opens only now: the table is gone, so the page can show.
        if (S.pendingPage) { const pending = S.pendingPage; S.pendingPage = null; openPage(pending.page, pending.arg); break; }
        setHash('');
        render();
        break;
      case 'tableRatings':
        // the current skill ratings of the people seated at this table, for this game (only for people at this table)
        if (S.room && S.room.code === m.code && S.room.gameId === m.gameId) {
          S.tableRatings = { code: m.code, gameId: m.gameId, enabled: m.enabled === true, ratings: m.ratings || {} };
          // redraw only the card that is still on screen: a reply that arrives after it was closed (or after another dialog
          // opened) must not reopen the card or replace that dialog
          const open = document.querySelector('#modal-overlay .modal-body');
          if (S.card && open && open.dataset.card === S.card.pid) drawCard();
        }
        break;
      case 'gameTotals':
        // the skill ratings for the finished game at this table; the game-over table is redrawn with them
        if (S.room && S.room.code === m.code && S.room.outcome && S.room.outcome.id === m.id) {
          // a late pending reply, or a failed lookup, must not replace a final answer already stored for this match
          const haveFinal = S.gameTotals && S.gameTotals.code === m.code && S.gameTotals.id === m.id && !S.gameTotals.pending && !S.gameTotals.failed;
          if (!((m.pending || m.failed) && haveFinal)) { S.gameTotals = { code: m.code, id: m.id, ratings: m.ratings || null, rewards: m.rewards || null, pending: Boolean(m.pending), failed: Boolean(m.failed) }; if (!updateEndCard()) render(); }
        }
        break;
      case 'error':
        S.seatChange = null; // a rejected seat change must not keep the seat controls blocked
        // Leave a newer link alone if the rejected join was for a different table.
        if (!S.room && m.tableCode && (m.code === 'join_failed' || m.code === 'guest_locked') && m.tableCode === hashCode()) setHash('');
        if (m.code === 'guest_locked') { openAuthSheet('register', (m.feature && GUEST_LOCK_TEXT[m.feature]) || m.message || 'Create a free account to play this game.'); break; }
        toast(m.message);
        if (CardTable.sound) CardTable.sound.play('refuse'); // a refused move or action: the same cue in every game
        // a refused leave means the profile this tap asked for must not open later, on some other leave. Only the server's
        // leave_failed says so: an unrelated error (a totals lookup, say) arriving before 'left' must not cancel the profile.
        if (m.code === 'leave_failed') S.pendingPage = null;
        if (S.page === 'player') resyncPlayerBlock(true, m.message); // a refused block or unblock must not stay on the page
        break;
    }
  }

  document.addEventListener('visibilitychange', () => { if (!document.hidden) document.title = 'Tableverse'; });
  // the server sends a notification only while nobody looks at the page
  document.addEventListener('visibilitychange', () => { if (S.ready && ws && ws.readyState === 1) send({ t: 'away', on: document.hidden }); });
  // a tapped notification opens here when Tableverse is already open (public/sw.js)
  if ('serviceWorker' in navigator) navigator.serviceWorker.addEventListener('message', (e) => { if (e.data && e.data.t === 'open') openNote(e.data.hash); });
  window.addEventListener('tv-app-push', (e) => { if (e.detail && 'open' in e.detail) openNote(e.detail.open); }); // the same from the Android app
  function openNote(hash) {
    if (typeof hash !== 'string' || !S.ready) return;
    if (/^#((night|cup)=|(daily|challenge|news)$)/.test(hash)) { try { history.replaceState(null, '', hash); } catch { return; } followPlanLink(); }
    else if (/^#[A-Z]{6}$/.test(hash)) { if (!S.room) askJoinMode(hash.slice(1), tableByCode(hash.slice(1)), 'link'); }
    else if (hash === '#friends' && !S.room) openPage('friends');
  }

  document.addEventListener('submit', async (e) => {
    if (e.target.id === 'loginForm') {
      e.preventDefault();
      const email = (document.getElementById('loginEmail') || {}).value;
      const password = (document.getElementById('loginPassword') || {}).value;
      if (loginBusy) return; // a second press while the first is still running would end the first one's session
      loginBusy = true;
      const btn = e.target.querySelector('[type="submit"]');
      if (btn) { btn.disabled = true; btn.textContent = 'Signing in…'; }
      try {
        await doLogin(email, password, !!(document.getElementById('loginRemember') || {}).checked);
      } catch (err) {
        openAuthSheet('login', err.message || 'Login failed', true);
        const again = document.getElementById('loginEmail');
        if (again) again.value = email || ''; // keep what was typed
      } finally {
        loginBusy = false;
        if (btn && btn.isConnected) { btn.disabled = false; btn.textContent = 'Log in'; } // the sheet stays open on a failed login
      }
    }
    if (e.target.id === 'guestForm') {
      e.preventDefault();
      const name = String((document.getElementById('guestName') || {}).value || '').trim();
      const btn = e.target.querySelector('[type="submit"]');
      if (btn) btn.disabled = true;
      inviteSit = e.target.dataset.code || '';
      try { await doPlayAsGuest(name); } catch (err) { inviteSit = ''; toast(err.message || 'Could not start your guest visit. Try again.'); if (btn) btn.disabled = false; }
    }
    if (e.target.id === 'registerForm') {
      e.preventDefault();
      const name = (document.getElementById('registerName') || {}).value;
      const username = String((document.getElementById('registerUsername') || {}).value || '').trim().toLowerCase();
      const email = (document.getElementById('registerEmail') || {}).value;
      const password = (document.getElementById('registerPassword') || {}).value;
      const adultConfirmed = Boolean((document.getElementById('registerAdult') || {}).checked);
      // check the password here first, so a weak one is explained without the sheet being rebuilt and the fields emptied
      const weakPw = window.TvPassword && window.TvPassword.check(password, { email: String(email || '').trim().toLowerCase(), username });
      if (weakPw) { const hint = document.getElementById('registerPwHint'); if (hint) { hint.textContent = weakPw; hint.classList.add('bad'); } const pwEl = document.getElementById('registerPassword'); if (pwEl) pwEl.focus(); return; }
      try {
        await doRegister(name, username, email, password, adultConfirmed);
      } catch (err) {
        pendingRegisterName = name; // keep what was typed; the password is left blank
        openAuthSheet('register', err.message || 'Registration failed', true);
      }
    }
  });

  document.addEventListener('click', async (e) => {
    const a = e.target.closest('[data-act]');
    if (!a) return;
    if (a.dataset.act === 'showLogin') return openAuthSheet('login');
    if (a.dataset.act === 'showRegister') return openAuthSheet('register');
    if (a.dataset.act === 'playAsGuest') return openGuestSheet();
    if (a.dataset.act === 'showAuth') return openAuthSheet(S.auth || 'login');
    if (a.dataset.act === 'forgotPassword') return doForgotPassword();
    if (a.dataset.act === 'resendVerification') return doResendVerification();
    if (a.dataset.act === 'gameSettings') return openGameSettings();
  });

  window.addEventListener('popstate', () => { if (!S.room) applyRoute(); });

  document.addEventListener('keydown', (e) => {
    if ((e.key === 'Enter' || e.key === ' ') && e.target.matches && e.target.matches('.pseat[role="button"]:not([data-gf-seat])')) { e.preventDefault(); openPlayerCard(e.target.dataset.pid); return; }
    if (e.key !== 'Escape') return;
    if (S.auth || document.getElementById('auth-overlay')) closeOverlay();
    else if (document.getElementById('modal-overlay')) closeModal();
    else if (S.toolsOpen) { setTools(false); document.querySelector('.tb-more-btn')?.focus(); }
    else if (S.bellOpen) { S.bellOpen = false; render(); document.querySelector('.tb-bell')?.focus(); }
    else if (S.menuOpen) { closeMenu(); document.querySelector('.v2-me')?.focus(); }
  });
  // a click anywhere outside the open account menu closes it
  document.addEventListener('click', (e) => {
    if (S.toolsOpen && (!e.target.closest('.tb-more-wrap') || e.target.closest('.tb-pop button'))) setTools(false);
    if (S.bellOpen && !e.target.closest('.bell-wrap')) { S.bellOpen = false; render(); }
    if (S.menuOpen && !e.target.closest('.menu-wrap')) closeMenu();
  });

  // Opened through a friend's invite link: remembered on this device until an account is made, then sent once (loadInvites)
  (function keepInvite() {
    const from = String(new URLSearchParams(location.search).get('from') || '').trim().toLowerCase();
    if (!/^[a-z0-9_]{3,24}$/.test(from)) return;
    store.set('tv_invited_by', from);
    try { history.replaceState(null, '', location.pathname + location.hash); } catch { /* ignore */ }
  })();

  // Back from Google's browser sign-in or link (see /api/auth/google/ticket): says what happened, and opens the username step for a new person.
  function handleGoogleReturn() {
    const q = new URLSearchParams(location.search);
    const g = q.get('google');
    if (!g) return;
    const back = window.TvGoogle ? window.TvGoogle.takeBack() : { mode: 'login', hash: '' }; // the table or page they left for Google
    if (g === 'signedin') { location.replace('/' + back.hash); return; }
    const account = back.mode !== 'login'; // linking and deleting start on the Account tab, and end there
    try { history.replaceState(null, '', location.pathname + (account || g === 'linked' || g === 'delete' ? '#account' : back.hash)); } catch { /* ignore */ }
    if (g === 'delete') { S.pending.push(() => openDeleteAccountDialog({ confirmed: true })); return; } // once the account is connected and its tab is open
    if (g === 'linked') { loadSnapshot(); toast(q.get('already') ? 'That Google account is already linked to this account.' : 'Google account linked. You can sign in with it too.'); return; }
    if (g === 'error') {
      // the reason comes from the server in a one-minute cookie (never from the address, which anyone can write); read it once
      let why = '';
      const c = document.cookie.split('; ').find((x) => x.startsWith('tv_gerr='));
      if (c) { try { why = decodeURIComponent(c.slice(8)); } catch { /* the standard message */ } document.cookie = 'tv_gerr=; Path=/; Max-Age=0; SameSite=Lax'; }
      loadSnapshot();
      why = why || 'Signing in with Google did not work. Try again.';
      if (account) { toast(why); return; }
      // the log-in window opens again with the reason, unless this browser is signed in to an account anyway
      getJson('/api/auth/session', { quiet: true }).catch(() => null).then((s) => { if (s && s.authenticated && !s.isGuest) toast(why); else openAuthSheet('login', why, true); });
      return;
    }
    if (g === 'signup') {
      fetch('/api/auth/google/pending', { credentials: 'same-origin' })
        .then((r) => r.json().then((j) => ({ ok: r.ok, j })))
        .then(({ ok, j }) => { if (ok) openGoogleSignupSheet(null, j); else toast((j && j.error) || 'This sign-in has expired. Please sign in with Google again.'); })
        .catch(() => toast('Could not finish signing in with Google. Try again.'));
    }
  }
  handleGoogleReturn();

  const verifyToken = new URLSearchParams(location.search).get('token');
  if (location.pathname.endsWith('/verify-email.html') && verifyToken) {
    withBusy('Verifying your email…', () => postJson('/api/auth/verify-email', { token: verifyToken }))
      .then(() => { loadSnapshot(); openAuthSheet('login', 'Email verified. You can log in now.'); })
      .catch((e) => { loadSnapshot(); openAuthSheet('login', e.message || 'Verification failed.'); });
  }
  if (location.pathname.endsWith('/reset-password.html') && verifyToken) {
    // a real form (hidden password field, confirmation) instead of window.prompt, which shows the password in plain text
    loadSnapshot();
    openModal('Choose a new password', `<form id="resetForm" class="auth-form"><span class="pw-field"><input id="resetPw" type="password" minlength="8" required placeholder="New password (8+ characters)" autocomplete="new-password"><button type="button" class="pw-show" data-pw-show aria-label="Show password">Show</button></span><span class="pw-field"><input id="resetPw2" type="password" minlength="8" required placeholder="Repeat the password" autocomplete="new-password"><button type="button" class="pw-show" data-pw-show aria-label="Show password">Show</button></span><p id="resetMsg" class="auth-msg" role="status" hidden></p><button class="btn big" type="submit">Update password</button></form>`, (o) => {
      o.querySelector('#resetForm').addEventListener('submit', async (e) => {
        e.preventDefault();
        const msg = o.querySelector('#resetMsg');
        const show = (t) => { msg.textContent = t; msg.hidden = false; };
        const pw = o.querySelector('#resetPw').value;
        if (pw !== o.querySelector('#resetPw2').value) return show('The two passwords do not match.');
        try {
          await withBusy('Updating your password…', () => postJson('/api/auth/reset-password', { token: verifyToken, newPassword: pw }));
          closeModal();
          history.replaceState(null, '', '/');
          openAuthSheet('login', 'Password updated. Log in with the new one.');
        } catch (err) { show(err.message || 'Reset failed. Ask for a new link.'); }
      });
    });
  }

  (async () => {
    await ensureCsrf();
    const ok = await hydrateSession();
    if (!ok) {
      clearClientSession();
      await loadSnapshot(); // the home page must open for visitors without a session
      S.routed = true;
      if (['player', 'games', 'leaders'].includes(routeFromHash().page)) applyRoute(); // public pages open on a fresh visit too
      if (hashCode()) {
        const code = hashCode();
        if (!openInviteSheet(code)) openAuthSheet('login', `Log in to join table ${code}.`);
      } else if (/^(night|cup)=/.test(safeHash())) openAuthSheet('login', 'Log in to go to your table.');
      return;
    }
    if (S.requireEmailVerification && !S.emailVerified) {
      await loadSnapshot();
      openAuthSheet('login', 'Please verify your email to enter the lobby.');
      return;
    }
    if (S.welcomeDue) showWelcome(); else showReleaseIfDue();
    connect();
    if (!S.emailVerified) toast('Email verification pending. Verify your email to enter the lobby.');
  })();

  // ------------------------------------------------------------ rendering
  const avatarColor = (s) => {
    let h = 0;
    for (const ch of String(s)) h = (h * 31 + ch.charCodeAt(0)) % 360;
    return `hsl(${h} 55% 42%)`;
  };
  const initial = (name) => esc([...name][0] || '?').toUpperCase();
  /** A round avatar for anything with a name and an optional emoji; `cls` adds a size/placement class ('big', 'tb-av'). */
  /** The shop hat a player wears: their own comes from our state (so it shows at once), others' from what the server sent with them. */
  const hatFor = (id, sent) => wornBy('hat', id, sent);
  const outfitFor = (id, sent) => wornBy('outfit', id, sent);
  const moveFor = (id, sent) => wornBy('move', id, sent);
  function wornBy(kind, id, sent) {
    if (id && id === S.id) return S[kind] || undefined;
    if (sent) return sent;
    const r = S.room;
    const m = r && ((r.members || []).find((x) => x.id === id) || (r.spectators || []).find((x) => x.id === id));
    return (m && m[kind]) || undefined;
  }
  window.TvHatFor = (id) => hatFor(id);
  window.TvOutfitFor = (id) => outfitFor(id);
  window.TvMoveFor = (id) => moveFor(id);
  const avatar = (m, cls = '') => window.TvAvatars ? `<span class="avatar v2-av${cls ? ' ' + cls : ''}" data-avatar="${esc(m.avatar || '')}">${window.TvAvatars.svg(m.avatar, m.name, hatFor(m.id, m.hat), outfitFor(m.id, m.outfit), moveFor(m.id, m.move))}</span>` : `<span class="avatar${cls ? ' ' + cls : ''}" style="background:${avatarColor(m.name)}">${m.avatar ? esc(m.avatar) : initial(m.name)}</span>`;

  const buzzOn = () => store.get('ct_buzz') !== '0';
  let prevView = null;
  let prevRoom = null; // the room as it was before the last state message
  const bidSig = (v) => JSON.stringify(v.bids || (v.players || []).map((p) => (p.bid !== undefined && p.bid !== null ? p.bid : p.hasBid ? 1 : null)));
  /** Play a sound for whatever changed between two game views. Only the trick-taking games (Wizard, 29) have the
   *  `trick`/`lastTrick`/`bids` fields this looks at; every other game plays its own sounds, including its final
   *  result (a plain "gameOver" check here could not tell a winner from a loser without knowing each game's shape). */
  /** Room-level cues: the game starts, a person sits down at the table or leaves it. Bots are not announced. */
  function roomSoundsFor(a, b) {
    const snd = CardTable.sound;
    if (!snd || !a || !b || a.code !== b.code) return;
    if (a.status === 'lobby' && b.status === 'playing') snd.play('start');
    const humans = (r) => new Set((r.members || []).filter((x) => !x.bot).map((x) => x.id));
    const was = humans(a); const now = humans(b);
    if ([...now].some((id) => !was.has(id))) snd.play('join');
    else if ([...was].some((id) => !now.has(id))) snd.play('leave');
  }
  // a soft tap on the app's own buttons (menus, tabs, dialogs, the table's controls); the game board has its own sounds
  document.addEventListener('click', (e) => {
    const b = e.target && e.target.closest ? e.target.closest('button, .menu-item') : null;
    if (!b || b.disabled || b.getAttribute('aria-disabled') === 'true' || b.closest('[data-no-tap]')) return;
    if (b.matches('[data-act="sound"], [data-modal-act="toggleSound"]')) return; // these already play their own sound
    if (CardTable.sound) CardTable.sound.play('tap');
  }, true);
  function soundsFor(a, b) {
    const snd = CardTable.sound;
    if (!b || !snd) return;
    if (!a || a.phase === undefined) return;
    if ((b.phase === 'roundEnd' || b.phase === 'handEnd') && a.phase !== b.phase) return snd.play('round');
    if (b.lastTrick && (!a.lastTrick || JSON.stringify(a.lastTrick) !== JSON.stringify(b.lastTrick)) && b.trick && !b.trick.length) {
      snd.play(b.lastTrick.winner === b.me ? 'win' : 'card');
    } else if (b.trick && a.trick && b.trick.length > a.trick.length) snd.play('card');
    else if (b.phase === 'bidding' && bidSig(a) !== bidSig(b)) snd.play('tick');
    else if (a.phase !== b.phase && (b.phase === 'bidding' || b.phase === 'playing') && !(b.trick && b.trick.length)) snd.play('deal');
    // after a finished trick the winner is asked to lead only once the cards have been collected
    const trickDone = b.lastTrick && b.trick && !b.trick.length && (!a.lastTrick || a.trickNo !== b.trickNo || a.round !== b.round || a.handNo !== b.handNo);
    if (b.myTurn && (!a.myTurn || trickDone)) setTimeout(() => snd.play('turn'), trickDone ? CardTable.TRICK_HOLD_MS + 80 : 220);
  }

  function showEmote(id, e, who) {
    // a seat has an avatar; a Penalty Rows chip or a spectator has none, so fall back to the element that carries the player's id
    const seat = document.querySelector(`[data-pid="${CSS.escape(id)}"] .av`) || document.querySelector(`[data-pid="${CSS.escape(id)}"]`);
    const r = seat ? seat.getBoundingClientRect() : { left: innerWidth / 2, top: 80, width: 0, height: 0 };
    const el = document.createElement('div');
    el.className = 'emote-pop';
    el.textContent = e;
    // Every reaction names who sent it. A spectator has no seat, so their name gets the 👁 mark.
    if (who && who.name) { const tag = document.createElement('div'); tag.className = 'emote-tag'; tag.textContent = (who.spectator ? '👁 ' : '') + who.name; el.appendChild(tag); }
    el.style.left = r.left + r.width / 2 + 'px';
    el.style.top = r.top + r.height / 2 + 'px';
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 2500);
  }

  function toggleEmoteBar() {
    const old = document.getElementById('emote-bar');
    if (old) return old.remove();
    const bar = document.createElement('div');
    bar.id = 'emote-bar';
    bar.className = 'emote-bar';
    bar.innerHTML = S.emotes.map((e) => `<button type="button" data-e="${esc(e)}" aria-label="Send ${esc(e)}">${esc(e)}</button>`).join('');
    bar.addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-e]');
      if (b) { send({ t: 'emote', e: b.dataset.e }); bar.remove(); }
    });
    document.body.appendChild(bar);
    setTimeout(() => document.addEventListener('click', function close(ev) {
      if (!bar.contains(ev.target)) { bar.remove(); document.removeEventListener('click', close); }
      else if (!bar.isConnected) document.removeEventListener('click', close);
    }), 0);
  }


  // ------------------------------------------------------------ player card (tap a player at the table)
  const sameName = (a, b) => String(a || '').toLowerCase() === String(b || '').toLowerCase();
  /** How you and this person are connected right now: me | bot | guest | friend | outgoing | incoming | none. */
  function relationTo(person) {
    if (!person) return { kind: 'gone' };
    if (person.id === S.id) return { kind: 'me' };
    if (person.bot) return { kind: 'bot' };
    if (!person.username) return { kind: 'guest' };
    const friend = (S.friends || []).find((f) => sameName(f.username, person.username));
    if (friend) return { kind: 'friend', friend };
    const out = ((S.friendRequests || {}).outgoing || []).find((r) => sameName(r.username, person.username));
    if (out) return { kind: 'outgoing', request: out };
    const inc = ((S.friendRequests || {}).incoming || []).find((r) => sameName(r.username, person.username));
    if (inc) return { kind: 'incoming', request: inc };
    return { kind: 'none' };
  }
  const roomPerson = (pid) => S.room && [...(S.room.members || []), ...(S.room.spectators || [])].find((x) => x.id === pid);

  /** The level on a player card (from time played). Game XP is not shown; skill ratings are on the profile. */
  function cardXpHTML(prof) {
    const prog = prof && prof.progress;
    if (!prog || prog.level == null) return '';
    return `<p class="pcard-xp">Level ${Number(prog.level)}</p>`;
  }

  /** This game's current skill rating for a signed-in person at this table (from the server). Nothing when ratings are off. */
  function cardRatingHTML(person) {
    const T = S.tableRatings;
    if (!T || !S.room || T.code !== S.room.code || T.gameId !== S.room.gameId || !T.enabled || person.bot || !person.username) return '';
    const name = esc((gameMeta(S.room.gameId) || {}).name || 'This game');
    const r = T.ratings[person.id];
    return r ? `<p class="pcard-xp">${name} rating: <b>${Number(r.rating)}</b> from ${Number(r.ratedGames)} rated games</p>`
      : `<p class="pcard-xp">${name} rating: not rated yet</p>`;
  }

  function cardHTML() {
    const C = S.card;
    const person = roomPerson(C.pid) || C.last;
    if (!person) return '<p class="hint">This player is no longer at the table.</p>';
    C.last = person;
    // Show the whole card at once: while the numbers are loading, nothing else appears, so the dialog does not change in steps.
    if (C.loading) return `<div class="pcard-loading" role="status" aria-live="polite">${HOP} Loading profile…</div>`;
    const rel = relationTo(person);
    const here = Boolean(roomPerson(C.pid));
    const prof = C.profile;
    const stats = prof ? `<div class="pcard-stats"><div><b>${prof.played}</b><span>Games</span></div><div><b>${prof.wins}</b><span>Wins</span></div><div><b>${prof.winRate === null ? '–' : prof.winRate + '%'}</b><span>Win rate</span></div></div>${cardXpHTML(prof)}` : '';
    const sub = person.bot ? 'Bot' : person.username ? `@${esc(person.username)}` : 'Guest player';
    const conn = !person.bot && here ? `<p class="pp-conn">${person.connected === false ? 'Disconnected' : pingBadge(person.ping, { label: true })}</p>` : '';
    const busy = C.busy ? ' disabled' : '';
    const add = [];
    if (rel.kind === 'none') add.push(`<button type="button" class="btn"${busy} data-modal-act="cardAdd">➕ Add friend</button>`);
    if (rel.kind === 'outgoing') add.push(`<button type="button" class="btn ghost"${busy} data-modal-act="cardCancel">⏳ Request sent · Cancel</button>`);
    if (rel.kind === 'incoming') add.push(`<button type="button" class="btn"${busy} data-modal-act="cardAccept">✔ Accept friend request</button>`, `<button type="button" class="btn ghost"${busy} data-modal-act="cardDecline">Decline</button>`);
    if (rel.kind === 'friend') add.push('<p class="pcard-note">✔ You are friends.</p>', `<button type="button" class="btn ghost"${busy} data-modal-act="cardRemove">Remove friend</button>`);
    if (rel.kind === 'guest') add.push('<p class="pcard-note">Guests have no username, so they cannot be added as friends.</p>');
    if (rel.kind === 'none' && S.guest) add.length = 0;
    const others = [];
    if (rel.kind === 'me') others.push('<button type="button" class="btn ghost" data-modal-act="cardEditMe">Edit my profile</button>');
    if (person.username && rel.kind !== 'me') others.push(`<button type="button" class="btn ghost"${busy} data-modal-act="cardProfile">View full profile</button>`);
    // The loaded profile says whether this account is already blocked; the button then undoes that block instead.
    if (here && rel.kind !== 'me' && rel.kind !== 'bot') {
      others.push(prof && prof.blockedByMe
        ? `<button type="button" class="btn ghost"${busy} data-modal-act="cardUnblock">Unblock</button>`
        : `<button type="button" class="btn ghost"${busy} data-modal-act="cardBlock"${lockAttr('blocking')}>${ico('lock')} Block</button>`);
    }
    // A report about a registered player (their conduct, not one message): a reason menu, like the chat report's.
    if (person.username && rel.kind !== 'me' && rel.kind !== 'bot' && rel.kind !== 'guest') {
      if (C.reporting) others.push(`<div class="report-menu" role="group" aria-label="Reason for report">${REPORT_REASONS.map(([k, l]) => `<button type="button" class="mod-btn" data-modal-act="cardReportSend" data-reason="${k}">${l}</button>`).join('')}<button type="button" class="btn ghost" data-modal-act="cardReport">Cancel</button></div>`);
      else others.push(`<button type="button" class="btn ghost"${busy} data-modal-act="cardReport" aria-expanded="false"${lockAttr('reports')}>${ico('flag')} Report player</button>`);
    }
    if (rel.kind !== 'me' && rel.kind !== 'bot') others.push(`<button type="button" class="btn ghost" data-modal-act="cardMute">${ico('bell')} ${muted.has(person.id) ? 'Unmute in chat' : 'Mute in chat'}</button>`);
    return `<div class="pcard-head">${avatar(person, 'big')}<div><h3>${esc(person.name)}</h3><p>${sub}${person.id === S.id ? ' · you' : ''}</p>${conn}</div></div>${stats}${C.error ? `<p class="auth-msg" role="alert">${esc(C.error)}</p>` : ''}${cardRatingHTML(person)}<div class="pcard-actions">${add.join('')}${others.join('')}</div>${S.guest && rel.kind === 'none' ? '<p class="pcard-note">Log in to add friends.</p>' : ''}`;
  }
  function drawCard() {
    if (!S.card) return;
    const body = document.querySelector('#modal-overlay .modal-body');
    if (body && body.dataset.card === S.card.pid) window.TvPatch(body, cardHTML());
    else openModal('Player', cardHTML(), (o) => { o.querySelector('.modal-body').dataset.card = S.card.pid; });
  }
  function openPlayerCard(pid) {
    const person = roomPerson(pid);
    if (!person) return;
    const loading = Boolean(person.username && !person.bot);
    const card = { pid, profile: null, busy: false, error: '', last: person, loading };
    S.card = card;
    if (person.username && !person.bot) send({ t: 'tableRatings' }); // this game's current rating, shown on the card
    drawCard();
    // While loading, the body has no buttons, so keep keyboard focus in the dialog on its Close control.
    if (loading) { const x = document.querySelector('#modal-overlay [data-modal-close][aria-label="Close"]'); if (x) x.focus(); }
    if (loading) {
      // Redraw only into this card's own dialog: if it was closed (or replaced by another dialog) while loading, leave it alone.
      const done = () => {
        if (S.card !== card) return; // this request belongs to an earlier opening of the card
        card.loading = false;
        const body = document.querySelector('#modal-overlay .modal-body');
        if (body && body.dataset.card === pid) drawCard();
      };
      getJson(`/api/players/${encodeURIComponent(person.username)}`)
        .then((d) => { if (S.card === card) card.profile = d.profile; })
        .catch(() => { /* the card works without the numbers */ })
        .finally(done);
    }
  }
  async function cardAction(path, body, success, label = 'Updating…') {
    const C = S.card; if (!C || C.busy) return;
    C.busy = true; C.error = ''; drawCard();
    await withBusy(label, async () => {
      try {
        await postJson(path, body);
        if (success) toast(success);
        await loadSocial({ quiet: true });
      } catch (e) { C.error = e.message || 'That did not work. Try again.'; }
    });
    C.busy = false;
    drawCard();
  }

  // ------------------------------------------------------------ chat, watchers, turn timer
  const $chat = document.createElement('div');
  $chat.id = 'chat';
  $chat.className = 'chat';
  $chat.hidden = true;
  $chat.innerHTML = `<div class="chat-head"><div class="chat-tabs" role="tablist" aria-label="Chat channels"><button type="button" role="tab" class="chat-tab" id="chat-tab-public" data-chat-tab="public" aria-selected="false" aria-controls="chat-list">Public chat<span class="tb" hidden></span></button><button type="button" role="tab" class="chat-tab" id="chat-tab-table" data-chat-tab="table" aria-selected="false" aria-controls="chat-list" hidden>Table chat<span class="tb" hidden></span></button></div><span class="chat-watch"></span><button type="button" class="chat-x" data-chat="close" aria-label="Close chat">✕</button></div>
    <div class="chat-notice" id="chat-notice" hidden></div>
    <div class="chat-pinned" id="chat-pinned" hidden></div>
    <div class="chat-list" id="chat-list" aria-live="polite"></div>
    <button type="button" class="chat-more" id="chat-more" data-mod="to-new" hidden></button>
    <div class="chat-typing" id="chat-typing" aria-live="polite"></div>
    <div class="chat-replying" id="chat-replying" hidden><span class="rq"></span><button type="button" class="chat-x" data-mod="reply-cancel" aria-label="Cancel reply">✕</button></div>
    <div class="chat-quick" id="chat-quick" role="group" aria-label="Quick messages" hidden></div>
    <form class="chat-form" id="chat-form"><input id="chat-input" type="text" maxlength="200" placeholder="Say something…" autocomplete="off"><button class="btn small" type="submit">Send</button></form>`;
  document.body.appendChild($chat);
  const $watch = document.createElement('button');
  $watch.id = 'watchers';
  $watch.type = 'button';
  $watch.className = 'watchers';
  $watch.setAttribute('data-keep-open', ''); // app chrome: the Ready gate must not swallow its clicks
  $watch.hidden = true;
  document.body.appendChild($watch);

  /** People you muted in chat (kept on this device only). Their messages are hidden for you; nobody is told. */
  const muted = new Set((() => { try { return JSON.parse(store.get('ct_muted') || '[]').filter((x) => typeof x === 'string').slice(-200); } catch { return []; } })());
  const saveMuted = () => store.set('ct_muted', JSON.stringify([...muted].slice(-200)));

  /** A shared table in the public chat: the game, its state and Join / Watch. The server built the card; the buttons reuse the table list's join rules. */
  function tableCardHTML(c) {
    if (!c || c.kind !== 'table') return '';
    const g = gameMeta(c.gameId) || { name: c.gameName || c.gameId, icon: '🎴' };
    const playing = c.status === 'playing';
    const state = playing ? 'In play' : 'Waiting for players';
    const action = playing ? 'Watch' : 'Join / Spectate';
    return `<div class="table-card" role="group" aria-label="Shared table"><div class="tc-head"><span class="public-game-icon">${gameMark(g)}</span><div><b>${esc(g.name)}</b><span class="tc-meta">${state} · ${Number(c.players) || 0}/${Number(c.seats) || 0} players${Number(c.spectators) ? ` · ${Number(c.spectators)} watching` : ''}</span></div></div><button type="button" class="btn small" data-act="joinSharedTable" data-code="${esc(c.code)}" data-status="${esc(c.status)}">${action}</button></div>`;
  }
  /** Does this message say my name? Whole words only, so "Ann" is not found in "Annoying". */
  function namesMe(m) {
    const me = (S.name || '').trim().toLowerCase();
    if (me.length < 2 || m.sys || m.id === S.id) return false;
    const text = ` ${String(m.text || '').toLowerCase()} `;
    for (let at = text.indexOf(me); at >= 0; at = text.indexOf(me, at + 1)) if (!/[\p{L}\p{N}]/u.test(text[at - 1]) && !/[\p{L}\p{N}]/u.test(text[at + me.length])) return true;
    return false;
  }
  // The first message that came while a channel was not on screen: the "New messages" line stands above it until the panel is closed.
  const firstUnread = { public: null, table: null };
  let chatNew = null;
  let chatBelow = 0; // messages that came while the reader was further up
  function drawBelow() { const b = document.getElementById('chat-more'); if (b) { b.hidden = !chatBelow; b.textContent = chatBelow === 1 ? '1 new message' : `${chatBelow} new messages`; } }
  // One-tap phrases for the table: typing on a phone in the middle of a game takes too long
  const QUICK = { lobby: ['Hi all!', 'Ready when you are', 'One moment', 'Shall we start?'], playing: ['Nice move!', 'Your turn', 'Take your time', 'So lucky!', 'Oh no!'], finished: ['Well played!', 'Good game', 'One more?', 'That was close'] };
  function drawQuick() {
    const el = document.getElementById('chat-quick'); if (!el) return;
    const list = !isPublicTab() && S.room ? QUICK[S.room.status] || QUICK.playing : null;
    const html = list ? list.map((t) => `<button type="button" class="chip" data-mod="say">${esc(t)}</button>`).join('') : '';
    if (el.dataset.now !== html) { el.dataset.now = html; el.innerHTML = html; }
    el.hidden = !list;
  }
  /** One chat message. publicTab: the public chat list, which shows reaction counts only (no names of who reacted). */
  function msgHTML(m, publicTab = false) {
    if (!m.sys && muted.has(m.id) && m.id !== S.id) return '';
    if (m.sys) return `<div class="msg sys">${esc(m.text)}</div>`;
    const mine = m.id === S.id;
    // Report is enforced by the server; the button only sends the request. Block is on the player's profile card, not here.
    const reportBtn = mine || !m.mid ? '' : `<button type="button" class="mod-btn" data-mod="report-open" data-mid="${esc(m.mid)}"${lockAttr('reports')}>Report</button>`;
    const menu = !mine && m.mid && S.reportMenuFor === m.mid ? reportMenuHTML(m.mid) : '';
    // a reply shows who and what it answers; tapping the quote jumps to the original if it is still in the history
    const q = m.reply ? (m.reply.hidden
      ? '<div class="quote gone">Message hidden</div>'
      : `<button type="button" class="quote" data-mod="goto" data-mid="${esc(m.reply.mid)}" aria-label="Reply to ${esc(m.reply.name)}: go to the message"><b>${esc(m.reply.name)}</b> ${esc(m.reply.text)}</button>`) : '';
    const replyBtn = m.mid ? `<button type="button" class="mod-btn" data-mod="reply" data-mid="${esc(m.mid)}">Reply</button>` : '';
    const open = m.mid && S.reactPickerFor === m.mid;
    const reactBtn = m.mid ? `<button type="button" class="mod-btn" data-mod="react-open" data-mid="${esc(m.mid)}" aria-expanded="${open ? 'true' : 'false'}">React</button>` : '';
    // table chat: who reacted, by name (the server sends names only for table chat; public chat has counts only)
    const named = !publicTab ? (m.reactions || []).filter((r) => Array.isArray(r.who) && r.who.length) : [];
    const chips = (m.reactions || []).map((r) => `<button type="button" class="rx${r.mine ? ' on' : ''}" data-mod="react" data-mid="${esc(m.mid)}" data-e="${esc(r.e)}" aria-pressed="${r.mine ? 'true' : 'false'}" aria-label="${esc(r.e)} ${r.n}${r.mine ? ', you reacted' : ''}${Array.isArray(r.who) && r.who.length ? ', by ' + esc(r.who.join(', ')) : ''}" title="${Array.isArray(r.who) ? esc(r.who.join(', ')) : ''}">${esc(r.e)} <span>${r.n}</span></button>`).join('');
    // a long name is cut short and only three names are listed; "+N more" reveals the full list (tap again to hide it)
    // cut by code point, so an emoji in a name is never split in two
    const shortName = (w) => { const cs = Array.from(String(w)); return cs.length > 16 ? cs.slice(0, 15).join('') + '…' : String(w); };
    const whoOpen = S.reactWhoOpen || new Set();
    // one row per emoji: the emoji, the names on one line (cut short when folded), and the "+N more" toggle at the end
    const whoLine = named.length ? `<div class="rx-who">${named.map((r) => {
      const key = `${m.mid}|${r.e}`;
      const expanded = whoOpen.has(key);
      const more = r.who.length - 3;
      // names are cut short only when "+N more" can show the rest; with three or fewer, every name is shown in full
      const names = expanded || more <= 0 ? r.who.map((w) => esc(w)).join(', ') : r.who.slice(0, 3).map((w) => esc(shortName(w))).join(', ');
      const toggle = more > 0 ? `<button type="button" class="rx-more" data-mod="react-who" data-mid="${esc(m.mid)}" data-e="${esc(r.e)}" aria-expanded="${expanded ? 'true' : 'false'}">${expanded ? 'show less' : `+${more} more`}</button>` : '';
      return `<div class="rx-who-row${expanded ? ' open' : ''}${more <= 0 ? ' full' : ''}"><span class="rx-who-e">${esc(r.e)}</span><span class="rx-who-names">${names}</span>${toggle}</div>`;
    }).join('')}</div>` : '';
    const picker = open ? `<span class="rx-picker" role="group" aria-label="Pick a reaction">${(S.reactions || []).map((e) => `<button type="button" class="rx-pick" data-mod="react" data-mid="${esc(m.mid)}" data-e="${esc(e)}" aria-label="React ${esc(e)}">${esc(e)}</button>`).join('')}</span>` : '';
    const reactRow = m.mid && (chips || open) ? `<div class="rxrow">${chips}${picker}</div>${whoLine}` : '';
    // when it was sent, in the viewer's own time zone; the full date is in the tooltip
    const when = Number.isFinite(m.ts) ? new Date(m.ts) : null;
    const time = when ? `<time class="msg-time" datetime="${when.toISOString()}" title="${esc(when.toLocaleString())}">${esc(when.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }))}</time>` : '';
    return `<div class="msg ${mine ? 'mine' : ''}${m === chatNew ? ' first-new' : ''}${namesMe(m) ? ' names-me' : ''}" data-mid="${esc(m.mid || '')}">${window.TvAvatars ? `<span class="mav v2-av" data-avatar="${esc(m.avatar || '')}">${window.TvAvatars.svg(m.avatar, m.name, hatFor(m.id, m.hat), outfitFor(m.id, m.outfit))}</span>` : `<span class="mav" style="background:${avatarColor(m.name)}">${m.avatar ? esc(m.avatar) : initial(m.name)}</span>`}<div class="mb"><b>${esc(m.name)}${m.spec ? ' <i title="Spectator">👁</i>' : ''}</b>${time}${q}<p>${esc(m.text)}</p>${tableCardHTML(m.card)}${reactRow}<span class="mod-actions">${reactBtn}${replyBtn}${reportBtn}</span>${menu}</div></div>`;
  }
  const REPORT_REASONS = [['harassment', 'Harassment'], ['hate', 'Hate'], ['threats', 'Threats'], ['sexual', 'Sexual content'], ['spam', 'Spam'], ['other', 'Other']];
  function reportMenuHTML(mid) {
    return `<div class="report-menu" role="group" aria-label="Reason for report">${REPORT_REASONS.map(([k, l]) => `<button type="button" class="mod-btn" data-mod="report-send" data-mid="${esc(mid)}" data-reason="${k}">${l}</button>`).join('')}</div>`;
  }
  /** A signature for the chat control that has focus, so the same control can be found after the list is rebuilt. */
  function focusedChatControl(list) {
    const el = document.activeElement;
    if (!el || !list.contains(el) || !el.matches('[data-mod]')) return null;
    return [el.dataset.mod, el.dataset.mid || '', el.dataset.id || '', el.dataset.reason || '', el.dataset.e || ''].join('|');
  }
  function restoreChatFocus(list, sig) {
    if (!sig) return;
    const match = [...list.querySelectorAll('[data-mod]')].find((b) => [b.dataset.mod, b.dataset.mid || '', b.dataset.id || '', b.dataset.reason || '', b.dataset.e || ''].join('|') === sig);
    if (match) match.focus({ preventScroll: true });
  }
  // the messages drawn last time, in order (one element each), for keeping the reader's place
  let chatRows = [];
  // set by openChat: the next draw shows the newest messages, whatever the list held while the panel was hidden
  let chatFresh = false;
  // One panel, two channels. Table chat (S.chat) belongs to the table you are seated at or watching and exists only while
  // you are there. Public chat (S.pchat) is the community channel the server runs. Each keeps its own history, unread
  // count, reply and typing line; the panel shows whichever tab is open.
  const isPublicTab = () => S.chatTab === 'public';
  const replyKey = () => (isPublicTab() ? 'pReplyTo' : 'replyTo');
  const msgsNow = () => (isPublicTab() ? S.pchat : S.chat);
  /** The channel to show: table chat only while there is a table; public chat otherwise. */
  const pickTab = (tab) => (tab === 'public' || !S.room ? 'public' : 'table');
  const publicCountText = () => `${S.pOnline || 0} online`;
  let lastPinnedCard = null;
  /** Draws the messages, keeping every row that is the same as before. A new message only adds a row, so somebody scrolling through older ones is not interrupted. */
  function patchChat(list, rows) {
    const old = new Map();
    if (chatRows.length === list.children.length) chatRows.forEach((m, i) => old.set(m, list.children[i]));
    const make = document.createElement('template');
    const next = rows.map((r) => {
      const had = old.get(r.m);
      if (had && had.tvHtml === r.html) return had;
      make.innerHTML = r.html.trim();
      const el = make.content.firstElementChild;
      el.tvHtml = r.html;
      return el;
    });
    const keep = new Set(next);
    [...list.children].forEach((c) => { if (!keep.has(c)) c.remove(); });
    next.forEach((el, i) => { if (list.children[i] !== el) list.insertBefore(el, list.children[i] || null); });
    chatRows = rows.map((r) => r.m);
  }
  function drawChat() {
    const list = document.getElementById('chat-list');
    if (!list) return;
    const focusSig = focusedChatControl(list);
    const previousScrollTop = list.scrollTop;
    const fresh = chatFresh;
    chatFresh = false;
    // Follow the newest message only when the reader is already at the bottom. Someone who scrolled up to read
    // older messages keeps their place when a game action redraws the chat.
    const atBottom = list.scrollHeight - list.scrollTop - list.clientHeight <= 24;
    // Remember the first message the reader can see, so the rebuild can put it back in the same place: when the
    // history trim removes a message from the top, a pixel offset would show the message below instead.
    let anchor = null;
    if (!fresh && !focusSig && !atBottom) {
      const kids = list.children;
      for (let i = 0; i < kids.length; i++) {
        if (kids[i].offsetTop + kids[i].offsetHeight > previousScrollTop) {
          if (chatRows[i]) anchor = { msg: chatRows[i], dy: previousScrollTop - kids[i].offsetTop };
          break;
        }
      }
    }
    const msgs = msgsNow();
    const rows = msgs.map((m) => ({ m, html: msgHTML(m, isPublicTab()) })).filter((r) => r.html);
    if (!rows.length) { list.innerHTML = `<p class="hint">${isPublicTab() ? 'No public messages yet. Say hello!' : 'No messages yet. Say hello!'}</p>`; chatRows = []; }
    else patchChat(list, rows);
    restoreChatFocus(list, focusSig);
    // Do not auto-scroll a focused moderation control out of view when new chat arrives.
    const at = anchor ? chatRows.indexOf(anchor.msg) : -1;
    // up to a dozen new messages: open where they start. After a long absence the newest ones matter more, as before
    const line = fresh && chatNew && list.querySelectorAll('.first-new ~ .msg').length < 12 ? list.querySelector('.first-new') : null;
    // written only when it differs: setting it again would stop a finger's own scrolling on a phone
    const put = (y) => { if (Math.abs(list.scrollTop - y) > 1) list.scrollTop = y; };
    if (fresh) { list.scrollTop = list.scrollHeight; if (line) { const up = line.getBoundingClientRect().top - list.getBoundingClientRect().top; if (up < 0) list.scrollTop += up; } } // more than a screenful came: start where the reader left off
    else if (!focusSig && at >= 0 && list.children[at]) put(list.children[at].offsetTop + anchor.dy);
    else put(focusSig || !atBottom ? previousScrollTop : list.scrollHeight - list.clientHeight);
    if (list.scrollHeight - list.scrollTop - list.clientHeight <= 24) chatBelow = 0;
    drawBelow(); drawQuick();
    const w = S.room && S.room.spectators && S.room.spectators.length ? `${ico('eye')} ${S.room.spectators.map((x) => esc(x.name)).join(', ')} watching` : '';
    $chat.querySelector('.chat-watch').innerHTML = isPublicTab() ? esc(publicCountText()) : w;
    const pinned = $chat.querySelector('#chat-pinned');
    const card = isPublicTab() ? communityCardHTML(true) : '';
    // rebuild only when the card changed: a fresh button would drop keyboard focus on every chat message
    if (card !== lastPinnedCard) { pinned.innerHTML = card; lastPinnedCard = card; }
    pinned.hidden = !card;
  }
  // ---- reply and "is typing" (nothing here is stored; the server checks and builds every quote)
  function drawReply() {
    const bar = document.getElementById('chat-replying');
    if (!bar) return;
    const r = S[replyKey()];
    bar.hidden = !r;
    if (r) bar.querySelector('.rq').innerHTML = `Replying to <b>${esc(r.name)}</b> ${esc(r.text.slice(0, 60))}`;
  }
  const typers = new Map(); // table chat: player id -> { name, timer }
  const ptypers = new Map(); // public chat: the same, for the public channel
  const typersNow = () => (isPublicTab() ? ptypers : typers);
  function drawTyping() {
    const el = document.getElementById('chat-typing');
    if (!el) return;
    const names = [...typersNow().values()].map((t) => t.name);
    el.textContent = !names.length ? '' : names.length === 1 ? `${names[0]} is typing…` : names.length === 2 ? `${names[0]} and ${names[1]} are typing…` : 'Several people are typing…';
  }
  function clearTyper(id, map = typers) {
    const t = map.get(id);
    if (t) { clearTimeout(t.timer); map.delete(id); drawTyping(); }
  }
  function clearTypers(map = typers) {
    for (const t of map.values()) clearTimeout(t.timer);
    map.clear();
    drawTyping();
  }
  function onTyping(m, map = typers) {
    if (!m || typeof m.id !== 'string' || m.id === S.id || muted.has(m.id)) return;
    const old = map.get(m.id);
    if (old) clearTimeout(old.timer);
    map.set(m.id, { name: String(m.name || '').slice(0, 40), timer: setTimeout(() => clearTyper(m.id, map), 4000) });
    drawTyping();
  }
  /** The tabs, the guest notice and the composer follow the open channel and what this viewer may do in it. */
  function drawTabs() {
    for (const [tab, n] of [['public', S.punread], ['table', S.unread]]) {
      const b = $chat.querySelector(`[data-chat-tab="${tab}"]`);
      if (!b) continue;
      const active = S.chatTab === tab;
      b.hidden = tab === 'table' && !S.room;
      b.setAttribute('aria-selected', String(active));
      b.classList.toggle('on', active);
      const badge = b.querySelector('.tb');
      badge.textContent = n > 99 ? '99+' : String(n);
      badge.hidden = !n || active;
    }
    const pub = isPublicTab();
    const locked = pub && guestLockedHere('public_chat_post');
    const notice = $chat.querySelector('#chat-notice');
    notice.hidden = !locked;
    notice.textContent = locked ? `Guests can read the public chat. ${GUEST_LOCK_TEXT.public_chat_post}` : '';
    const inp = document.getElementById('chat-input');
    if (inp) {
      inp.disabled = locked;
      inp.placeholder = locked ? 'Posting is off for guests' : pub ? 'Message the public chat…' : 'Say something…';
    }
    const send = $chat.querySelector('#chat-form button');
    if (send) send.disabled = locked;
  }
  function updateBadges() {
    const total = S.unread + S.punread;
    document.querySelectorAll('[data-act="chat"]:not(.tb-chat) .cb').forEach((el) => {
      el.textContent = total;
      el.hidden = !total;
    });
    document.querySelectorAll('.tb-chat .cb').forEach((el) => {
      el.textContent = S.punread;
      el.hidden = !S.punread;
    });
  }
  /** Marks the open channel as read. */
  function resetUnread() {
    const tab = isPublicTab() ? 'public' : 'table', first = firstUnread[tab];
    chatNew = first && (msgsNow().find((x) => x === first || (x.mid && x.mid === first.mid)) || first);
    firstUnread[tab] = null; chatBelow = 0;
    if (isPublicTab()) S.punread = 0;
    else S.unread = 0;
  }
  /** Joins the public chat the first time it is looked at. The server forgets membership when the socket changes,
   *  so the welcome sends this again (S.wantPublic). */
  function joinPublic() {
    S.wantPublic = true;
    if (S.id) send({ t: 'pjoin' });
  }
  /** New reaction counts for one message (the server sends each viewer their own view; names only for table chat). */
  function onReaction(m) {
    const list = m.scope === 'public' ? S.pchat : S.chat; // the server says which history the message is in
    const x = list.find((c) => c.mid === m.mid);
    if (!x) return;
    x.reactions = Array.isArray(m.reactions) ? m.reactions : [];
    if (S.chatOpen) drawChat();
  }
  /** How many messages to keep. Nothing is dropped from under somebody who has scrolled up to read; the old ones go once they are back at the newest. */
  function keepMsgs(tab, n) {
    const l = S.chatOpen && isPublicTab() === (tab === 'public') && document.getElementById('chat-list');
    return l && l.scrollHeight - l.scrollTop - l.clientHeight > 24 ? 500 : n;
  }
  function onChat(m) {
    if (m.id) clearTyper(m.id); // their message arrived, so they have stopped typing
    S.chat.push(m);
    while (S.chat.length > keepMsgs('table', 60)) S.chat.shift();
    if (S.chatOpen && !isPublicTab()) { if (!m.sys && m.id !== S.id && !muted.has(m.id)) chatBelow++; drawChat(); }
    else if (!m.sys && m.id !== S.id && !muted.has(m.id)) {
      if (!firstUnread.table || !S.unread) firstUnread.table = m;
      S.unread++;
      updateBadges();
      drawTabs();
      CardTable.sound.play('chat');
    }
  }
  function onPublic(m) {
    if (m.id) clearTyper(m.id, ptypers);
    S.pchat.push(m);
    while (S.pchat.length > keepMsgs('public', 100)) S.pchat.shift();
    if (S.chatOpen && isPublicTab()) { if (!m.sys && m.id !== S.id && !muted.has(m.id)) chatBelow++; drawChat(); }
    else if (!m.sys && m.id !== S.id && !muted.has(m.id)) {
      if (!firstUnread.public || !S.punread) firstUnread.public = m;
      if (namesMe(m)) CardTable.sound.play('chat'); // public chat is quiet, unless somebody says your name
      S.punread++;
      updateBadges();
      drawTabs();
    }
  }
  function openChat(tab) {
    S.chatTab = pickTab(tab);
    S.chatOpen = true;
    $chat.hidden = false;
    chatFresh = true;
    resetUnread();
    if (isPublicTab()) joinPublic();
    drawTabs();
    drawReply();
    drawTyping();
    drawChat();
    updateBadges();
    const inp = document.getElementById('chat-input');
    if (inp && !matchMedia('(pointer: coarse)').matches) inp.focus();
  }
  /** Switches channel inside the open panel. Each channel keeps its own reply and typing line. */
  function setTab(tab) {
    const next = pickTab(tab);
    if (next === S.chatTab) return;
    S.chatTab = next;
    S.reportMenuFor = null;
    chatFresh = true;
    resetUnread();
    if (isPublicTab()) joinPublic();
    drawTabs();
    drawReply();
    drawTyping();
    drawChat();
    updateBadges();
  }
  function closeChat() {
    S.chatOpen = false;
    S.reportMenuFor = null;
    S.replyTo = null;
    S.pReplyTo = null;
    chatNew = null; chatBelow = 0;
    drawReply();
    clearTypers();
    clearTypers(ptypers);
    $chat.hidden = true;
  }
  $chat.addEventListener('click', (e) => {
    if (e.target.closest('[data-chat="close"]')) return closeChat();
    const tab = e.target.closest('[data-chat-tab]');
    if (tab) return setTab(tab.dataset.chatTab);
    const b = e.target.closest('[data-mod]');
    if (!b) return;
    if (b.dataset.mod === 'reply') {
      const orig = msgsNow().find((x) => x.mid === b.dataset.mid);
      if (orig && !orig.sys) {
        S[replyKey()] = { mid: orig.mid, name: orig.name, text: orig.text };
        drawReply();
        const inp = document.getElementById('chat-input');
        if (inp) inp.focus();
      }
    } else if (b.dataset.mod === 'reply-cancel') {
      S[replyKey()] = null;
      drawReply();
    } else if (b.dataset.mod === 'say') {
      if (!send({ t: 'chat', text: b.textContent })) toast('Not connected. Your message was not sent.');
      const list = document.getElementById('chat-list'); if (list) list.scrollTop = list.scrollHeight;
    } else if (b.dataset.mod === 'to-new') {
      const list = document.getElementById('chat-list'); list.scrollTop = list.scrollHeight; chatBelow = 0; drawBelow();
    } else if (b.dataset.mod === 'react-open') {
      S.reactPickerFor = S.reactPickerFor === b.dataset.mid ? null : b.dataset.mid;
      drawChat();
    } else if (b.dataset.mod === 'react-who') {
      // "+N more" on a reaction: show everyone who reacted with that emoji, or fold the list back
      if (!S.reactWhoOpen) S.reactWhoOpen = new Set();
      const key = `${b.dataset.mid}|${b.dataset.e}`;
      if (S.reactWhoOpen.has(key)) S.reactWhoOpen.delete(key); else S.reactWhoOpen.add(key);
      drawChat();
    } else if (b.dataset.mod === 'react') {
      send({ t: 'react', mid: b.dataset.mid, e: b.dataset.e });
      S.reactPickerFor = null; // the new counts arrive from the server; the picker closes now
      drawChat();
    } else if (b.dataset.mod === 'goto') {
      const target = [...document.querySelectorAll('#chat-list .msg[data-mid]')].find((x) => x.dataset.mid === b.dataset.mid);
      if (!target) return toast('That message is no longer available.');
      target.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
      target.classList.add('flash');
      setTimeout(() => target.classList.remove('flash'), 1500);
    } else if (b.dataset.mod === 'block') {
      send({ t: 'block', id: b.dataset.id });
    } else if (b.dataset.mod === 'report-open') {
      S.reportMenuFor = S.reportMenuFor === b.dataset.mid ? null : b.dataset.mid;
      drawChat();
      const first = S.reportMenuFor && $chat.querySelector('.report-menu [data-reason]');
      if (first) first.focus();
    } else if (b.dataset.mod === 'report-send') {
      // a public message is reported in the public channel: the server looks it up there
      send({ t: 'report', messageId: b.dataset.mid, reason: b.dataset.reason, ...(isPublicTab() ? { scope: 'public' } : {}) });
      S.reportMenuFor = null;
      drawChat();
      // the menu's buttons are gone now: keyboard focus goes back to the Report button of the same message
      const back = $chat.querySelector(`[data-mod="report-open"][data-mid="${b.dataset.mid}"]`);
      if (back) back.focus();
    }
  });
  $chat.addEventListener('submit', (e) => {
    e.preventDefault();
    const inp = document.getElementById('chat-input');
    const text = inp.value.trim();
    const key = replyKey();
    const r = S[key];
    let sent = true;
    if (isPublicTab()) {
      if (text && !guestLockedHere('public_chat_post')) sent = send({ t: 'pchat', text, ...(r ? { replyTo: r.mid } : {}) });
    } else if (text) sent = send({ t: 'chat', text, ...(r ? { replyTo: r.mid } : {}) });
    if (!sent) { toast('Not connected. Your message was not sent.'); return; } // keep the text so it can be sent again
    inp.value = '';
    S[key] = null;
    drawReply();
  });
  $chat.addEventListener('scroll', (e) => { const l = e.target; if (chatBelow && l.id === 'chat-list' && l.scrollHeight - l.scrollTop - l.clientHeight <= 24) { chatBelow = 0; drawBelow(); } }, true);
  // tell the channel we are typing, at most every 2 seconds and only while there is text
  let typingSentAt = 0;
  let pTypingSentAt = 0;
  $chat.addEventListener('input', (e) => {
    if (e.target.id !== 'chat-input' || !e.target.value.trim()) return;
    const now = Date.now();
    if (isPublicTab()) {
      if (guestLockedHere('public_chat_post') || now - pTypingSentAt < 2000) return;
      pTypingSentAt = now;
      send({ t: 'ptyping' });
      return;
    }
    if (now - typingSentAt < 2000) return;
    typingSentAt = now;
    send({ t: 'typing' });
  });
  $watch.addEventListener('click', () => openChat());

  /** The one person at a table of bots, seated (a watcher is never the one who can pause or resume). */
  function soloHere() {
    const r = S.room;
    if (!r || r.status !== 'playing') return false;
    const hs = (r.members || []).filter((m) => !m.bot);
    return hs.length === 1 && hs[0].id === S.id && !isSpectator();
  }
  /** A paused game: a "Game paused" overlay over the table. Only the single player gets Resume. */
  function paintPauseOverlay() {
    const el = document.getElementById('pauseOverlay');
    // Only the player who paused can resume, so only they get the blocking dialog. A watcher (who could never close it, and
    // whose Leave and chat would sit underneath) sees the paused state in the table's status instead.
    if (!S.room || !S.room.paused || S.room.status !== 'playing' || !soloHere()) { if (el) el.remove(); return; }
    const box = el || document.createElement('div');
    if (!el) { box.id = 'pauseOverlay'; box.className = 'overlay pause-overlay'; document.body.appendChild(box); }
    box.innerHTML = `<div class="sheet" role="dialog" aria-modal="true" aria-label="Game paused" data-stop="1"><h2>Game paused</h2><p class="hint">The turn clock is stopped until you resume.</p><div class="row" style="gap:10px"><button class="btn ghost" type="button" data-act="leave">End game</button><button class="btn" type="button" data-act="resumeGame">Resume game</button></div></div>`;
    // an overlay on the body is outside #app's action table, so its buttons are wired here
    box.querySelector('[data-act="resumeGame"]').addEventListener('click', () => send({ t: 'resumeGame' }));
    box.querySelector('[data-act="leave"]').addEventListener('click', () => actions.leave());
  }
  function updateWatchers() {
    const sp = (S.room && S.room.spectators) || [];
    $watch.hidden = !S.room || !sp.length;
    paintWatchers();
    placeWatchers();
  }
  /** The words for the pill: in a game's top bar only the count fits, so the words go to the label and the tooltip. */
  function paintWatchers() {
    const sp = (S.room && S.room.spectators) || [];
    const full = isSpectator() ? `You are watching · ${sp.length} spectator${sp.length === 1 ? '' : 's'}` : `${sp.length} watching`;
    if (watchBar()) { $watch.innerHTML = `${ico('eye')} ${sp.length}`; $watch.setAttribute('aria-label', full); $watch.title = full; }
    else { $watch.innerHTML = `${ico('eye')} ${isSpectator() ? esc(full) : sp.length}`; $watch.removeAttribute('aria-label'); $watch.removeAttribute('title'); }
  }
  /** The watchers pill sits in the page flow above the table, not fixed over it. Every game and table screen redraws
   *  $app, which removes the pill, so it is put back after each redraw. Hidden: it is taken out of the page. */
  // a redraw removes the pill (and browsers do not blur a removed element), so remember whether a keyboard user had it
  let watchHasFocus = false;
  // the pill is app chrome inside #app: its keys must not reach a game's own handlers (Escape still does, for app shortcuts)
  const keepKeysOut = (e) => { if (e.key !== 'Escape') e.stopPropagation(); };
  $watch.addEventListener('keydown', keepKeysOut);
  $watch.addEventListener('keyup', keepKeysOut);
  $watch.addEventListener('focus', () => { watchHasFocus = true; });
  // another control taking focus (a game's own dialog, for example) ends the pill's claim on it
  document.addEventListener('focusin', (e) => { if (e.target !== $watch) watchHasFocus = false; }, true);
  // A redraw removes the focused pill and fires a blur with no new target; only a move to another control or a press elsewhere means the user left it.
  $watch.addEventListener('blur', (e) => { if (e.relatedTarget) watchHasFocus = false; });
  document.addEventListener('pointerdown', (e) => { if (!$watch.contains(e.target)) watchHasFocus = false; }, true);
  /** The table's top bar, when a game shows one. The pill goes inside it, so the page keeps the same height and the table
   *  is not re-fitted when the first spectator arrives. Lobby and other screens without a bar keep the line above the content. */
  const watchBar = () => ($app && $app.querySelector('.wz-top > .row, .ludo-tools, [data-table-tools]')) || null;
  function placeWatchers() {
    if ($watch.hidden) { watchHasFocus = false; $watch.remove(); return; }
    if (!$app) return;
    const bar = watchBar();
    const want = bar || $app;
    if ($watch.parentElement !== want) {
      if (bar) bar.prepend($watch); else $app.prepend($watch);
      paintWatchers();
      // restore focus only when nothing else has taken it (a game may have focused its own control in the meantime)
      const free = !document.activeElement || document.activeElement === document.body;
      if (watchHasFocus && free) $watch.focus({ preventScroll: true });
      // a game took focus during the redraw: the user has moved on, so the pill must not steal it on the next redraw
      else if (!free) watchHasFocus = false;
    }
  }
  // a game can redraw #app, and its top bar, between app renders; put the pill back whenever that removes it
  // placeWatchers only moves the pill when it is in the wrong place, so this settles after one move
  if ($app) new MutationObserver(() => { if (!$watch.hidden) placeWatchers(); }).observe($app, { childList: true, subtree: true });

  let lastTickSec = -1;
  let timebarDl = null, timebarTotal = 0; // the deadline being drawn, and its length as first seen (used when the server does not say)
  function updateTimer() {
    if (!S.room && lastTickSec === -1) return; // home screen: no timers to update
    const dl = S.room && S.room.status === 'playing' ? S.room.deadline : null;
    const left = dl ? Math.max(0, Math.ceil((dl - (Date.now() + S.skew)) / 1000)) : null;
    document.querySelectorAll('.ct-timer').forEach((el) => {
      if (left === null) {
        el.hidden = true;
        return;
      }
      el.hidden = false;
      el.textContent = `⏱ ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
      el.classList.toggle('warn', left <= 10);
    });
    // the same clock as a bar under the status line: it drains and turns red in the last ten seconds
    if (left !== null && dl !== timebarDl) { timebarDl = dl; timebarTotal = left; }
    const total = S.room && S.room.turnMs ? S.room.turnMs / 1000 : timebarTotal;
    document.querySelectorAll('.ct-timebar').forEach((el) => {
      el.classList.toggle('on', left !== null);
      el.classList.toggle('warn', left !== null && left <= 10);
      const fill = el.firstElementChild;
      if (fill) fill.style.transform = `scaleX(${left === null || !total ? 0 : Math.max(0, Math.min(1, (dl - (Date.now() + S.skew)) / 1000 / total))})`;
    });
    if (left !== null && left <= 5 && left > 0 && left !== lastTickSec && S.view && S.view.myTurn) CardTable.sound.play('tick');
    lastTickSec = left === null ? -1 : left;
  }
  setInterval(updateTimer, 500);

  const range = (s) => (s.min === s.max ? `${s.min} players` : `${s.min}–${s.max} players`);

  // ------------------------------------------------------------ profile pages
  const emptyState = (icon, title, text) => `<div class="empty"><span class="empty-ico" aria-hidden="true">${icon}</span><b>${esc(title)}</b><p>${esc(text)}</p></div>`;
  /** Three pegs hopping along a rail: the one waiting sign of the site (styles: onebox.css, "waiting"). */
  const loadingBlock = (text = 'Loading…') => `<div class="loading" role="status">${HOP}<span>${esc(text)}</span></div>`;
  /** The shape of what is coming, drawn in plain bars, under the waiting line: `rows` rows of a face, a name and a number. */
  const skeletonRows = (rows, text) => `${loadingBlock(text)}<ul class="sk-rows" aria-hidden="true">${'<li><i></i><b></b><s></s></li>'.repeat(rows)}</ul>`;
  const skeletonPage = (text) => `<div class="sk-page"><div class="sk-head" aria-hidden="true"><i></i><span><b></b><b></b></span></div>${loadingBlock(text)}<div class="sk-tiles" aria-hidden="true"><i></i><i></i><i></i><i></i></div></div>`;
  const errorBlock = (text, retryAct) => `<div class="error-block" role="alert"><p>${esc(text)}</p>${retryAct ? `<button type="button" class="btn ghost small" data-act="${retryAct}">Try again</button>` : ''}</div>`;
  const RESULT_LABEL = { won: 'Won', lost: 'Lost', draw: 'Draw', left: 'Left (not counted)', forfeit: 'Left (counts as a loss)', unscored: 'Solo run (no result)' };

  function getJson(url, opts) {
    return trackRequest(opts, () => getJsonNow(url));
  }
  async function getJsonNow(url) {
    const r = await fetch(url, { credentials: 'same-origin' });
    let out = null;
    try { out = await r.json(); } catch { /* not json */ }
    if (r.status === 401) { const e = new Error('Please log in again.'); e.status = 401; throw e; }
    if (r.status === 403 && out && out.code === 'guest_locked') {
      openAuthSheet('register', GUEST_LOCK_TEXT[out.feature] || out.error || 'Create a free account to use this.');
      const e = new Error(out.error || 'Create a free account to use this.'); e.status = 403; e.code = 'guest_locked'; throw e;
    }
    if (!r.ok || !out || out.ok === false) { const e = new Error((out && out.error) || `Request failed (${r.status})`); e.status = r.status; if (out && out.code) e.code = out.code; throw e; }
    return out;
  }

  /** Hash routes: #profile (own page) and #u/<username> (public). A 6-letter hash is still a table code. */
  function routeFromHash() {
    const h = safeHash();
    if (h === 'profile') return { page: 'profile' };
    if (h === 'account') return { page: 'profile', tab: 'account' };
    if (h === 'friends') return { page: 'friends' };
    if (h === 'wardrobe') return { page: 'wardrobe' };
    if (h === 'leaders') return { page: 'leaders' };
    if (h === 'games') return { page: 'games' };
    const m = /^u\/([a-z0-9_]{3,24})$/i.exec(h);
    if (m) return { page: 'player', username: m[1].toLowerCase() };
    return { page: 'home' };
  }
  function applyRoute() {
    const r = routeFromHash();
    if (r.page === 'profile' && S.guest) { S.page = 'home'; openAuthSheet('register', GUEST_LOCK_TEXT.profiles); return; }
    if (r.page === 'friends' && S.guest) { S.page = 'home'; openAuthSheet('register', 'Create a free account to use friends.'); return; }
    if (r.page === 'wardrobe') return void openPage('wardrobe', null, true);
    if (r.page === 'leaders') return void openPage('leaders', null, true);
    if (r.page === 'games') return void openPage('games', null, true);
    if (r.page === 'profile') { if (r.tab) S.profile = { tab: r.tab }; return void openPage('profile', null, true); }
    if (r.page === 'friends') return void openPage('friends', null, true);
    if (r.page === 'player') return void openPage('player', r.username, true);
    S.page = 'home';
    render();
  }
  /** A page that was locked for a guest loads its data once the person is registered (nothing was fetched while locked). */
  function loadLockedPageData() {
    if (!S.room && S.page === 'wardrobe' && !S.isGuest) loadShop(); // a guest who registered while Wardrobe was open
    if (S.room || !S.guestLockedView) return; // only a page that was actually shown locked
    // still locked for this guest: nothing is fetched. An owner who unlocked the page (e.g. after a reconnect) gets its data.
    if (S.page === 'friends' ? guestLockedHere('friends') : guestLockedHere('profiles')) return;
    S.guestLockedView = false;
    if (S.page === 'profile') loadProfile();
    else if (S.page === 'friends') loadSocial({ quiet: true });
    else if (S.page === 'player') { const r = routeFromHash(); if (r.page === 'player') loadPlayer(r.username); }
  }
  /** A page a guest cannot use yet: shown blurred, with one button that opens the account dialog. The server still refuses it. */
  function lockedPageHTML(feature, what) {
    S.guestLockedView = true; // remembered, so the page loads its data once the person is registered
    return `<div class="page locked-page">
      <div class="locked-preview" aria-hidden="true"><div class="locked-blur"><h2>Player profile</h2><p>Games played · Wins · Rating</p><div class="locked-rows"><span></span><span></span><span></span></div></div></div>
      <div class="locked-cta" role="region" aria-label="Create an account">
        <h2>Create a free account</h2>
        <p>${esc(GUEST_LOCK_TEXT[feature] || what)}</p>
        <button type="button" class="btn" data-act="showRegister">Create account</button>
      </div>
    </div>`;
  }
  /**
   * Leaders: the real skill-rating boards (GET /api/ratings/board), one game at a time: all time, the best ever reached, this UTC month or the last 7 days.
   * Only players who switched the boards on appear, with at least 5 rated games. Public; the server says when ratings are off.
   */
  /** The games you play most come first, the rest keep the order of the shelf. */
  const playsOf = (id) => ((S.perGame || []).find((x) => x.gameId === id) || {}).played || 0;
  function leaderGames() { return (S.games || []).filter((g) => !(g.access === 'owner' && S.role !== 'owner')).map((g, i) => [g, i]).sort((a, b) => playsOf(b[0].id) - playsOf(a[0].id) || a[1] - b[1]).map((x) => x[0]); }
  /** One switch for every board, on the Leaders page and on the account tab. Nothing while the server has not said how it stands. */
  function boardRowHTML() {
    const on = S.boardsOn;
    if (S.isGuest || typeof on !== 'boolean') return '';
    return `<div class="setting-row board-row"><div><b>Your name on the boards</b><small>${on ? 'Everybody can see your rating in the games you have played enough.' : 'Off: only you can see your ratings.'}</small></div><button type="button" class="btn ${on ? '' : 'ghost'} small" data-act="boardOptIn" aria-pressed="${on}" aria-label="Your name on the boards">${on ? 'On' : 'Off'}</button></div>`;
  }
  /** The chips are redrawn whole: put focus back on the chip the person used, unless they have already moved on. */
  function paintLeaders(focusSel) {
    render();
    if (focusSel && (!document.activeElement || document.activeElement === document.body)) {
      const f = document.querySelector(focusSel); if (f) f.focus({ preventScroll: true });
    }
  }
  function loadLeaders(focusSel) {
    const L = S.leaders = S.leaders || { game: '', scope: 'lifetime', gen: 0 };
    const games = leaderGames();
    if (!L.game || !games.some((g) => g.id === L.game)) L.game = games[0] ? games[0].id : '';
    if (!L.game) { render(); return; }
    const gen = L.gen = (L.gen || 0) + 1, game = L.game, scope = L.scope, session = sessionGen;
    L.data = null;
    paintLeaders(focusSel);
    const current = () => session === sessionGen && S.leaders === L && L.gen === gen;
    getJson(`/api/ratings/board?game=${encodeURIComponent(game)}&scope=${scope}`, { quiet: true })
      .then((b) => { if (current()) { L.data = b; paintLeaders(focusSel); } })
      .catch((err) => { if (current()) { L.data = { failed: true, paused: !!(err && err.code === 'feature_paused') }; paintLeaders(focusSel); } });
  }
  function leadersHTML() {
    const L = S.leaders || { game: '', scope: 'lifetime' };
    const games = leaderGames();
    const cur = games.find((g) => g.id === L.game) || games[0];
    const month = L.scope === 'month', week = L.scope === 'week', best = L.scope === 'best';
    const chips = games.map((g) => `<button type="button" class="chip" data-act="leadersGame" data-g="${esc(g.id)}" aria-pressed="${!!cur && g.id === cur.id}">${esc(g.name)}</button>`).join('');
    const seg = (scope, label) => `<button type="button" class="seg-btn" data-act="leadersScope" data-scope="${scope}" aria-pressed="${L.scope === scope}">${label}</button>`;
    const d = L.data;
    /** How far a listed place is, for somebody who is not on the board. */
    const toBoard = () => { const last = d.board && d.board.length >= 10 && !d.board.some((r) => r.username === S.username) ? d.board[d.board.length - 1] : null, n = last ? Number(last.rating) - Math.round(d.me.rating) + 1 : 0; return n > 0 ? ` ${n} more for place ${d.board.length}.` : ''; };
    let body;
    if (!cur) body = loadingBlock('Loading games…');
    else if (!d) body = skeletonRows(6, 'Loading ratings…');
    else if (d.failed) body = `<p class="hint" role="status">${d.paused ? 'Ratings are paused right now.' : 'Could not load the ratings. Try again in a moment.'}</p>`;
    else if (d.enabled === false) body = '<p class="hint" role="status">Ratings are paused right now.</p>';
    else if (!(d.board || []).length) body = `<p class="hint" role="status">Nobody has ${week ? 3 : 5} rated ${esc(cur.name)} games ${week ? 'this week' : month ? 'this month' : 'yet'}. Be the first: play, then switch your name on below.</p>`;
    else body = `<ol class="ld-list${d.board.length > 2 ? ' stand' : ''}">${d.board.map((r, i) => `<li class="${S.username && r.username === S.username ? 'me' : ''}"><span class="ld-doll" aria-hidden="true">${avatar({ ...r, name: r.displayName })}</span><span class="ld-rank r${i + 1}">${i + 1}</span><a class="ld-name" href="#u/${encodeURIComponent(r.username)}">${esc(r.displayName)}</a><span class="ld-games">${Number(r.ratedGames)} games</span><b class="ld-rating">${week ? (r.gain > 0 ? '+' : '') + Number(r.gain) : Number(r.rating)}</b></li>`).join('')}</ol>`;
    const mine = d && !d.failed && d.me && !week ? `<p class="ld-me">Your ${best ? 'best' : 'rating'}: <b>${Math.round(d.me.rating)}</b> from ${Number(d.me.ratedGames)} rated games${month ? ' this month' : ''}.${toBoard()}</p>` : '';
    return `<main class="page leaders" id="leaders">
      <header class="wd-head"><h1>Leaders</h1><p>Skill ratings by game. Everyone starts at 1000; beating stronger players raises yours. Only players who switched their name on are listed.</p></header>
      ${railHTML(`<div class="ld-chips" role="group" aria-label="Game">${chips}</div>`)}
      <section class="ld-card" aria-label="${cur ? esc(cur.name) + ' ratings' : 'Ratings'}">
        <div class="ld-top"><h2>${cur ? esc(cur.name) : ''}</h2><div class="seg" role="group" aria-label="Rating period">${seg('lifetime', 'All time')}${seg('best', 'Best')}${seg('month', 'This month')}${seg('week', 'This week')}</div></div>
        ${best ? '<p class="ld-me">The highest rating each player has ever reached.</p>' : ''}        ${mine}${body}
        ${boardRowHTML()}
      </section>
    </main>`;
  }

  /** Wardrobe: the real picker for the characters the server allows (S.avatars). Saving goes through changeAvatar, as everywhere else. */
  /** Up to four games this account has finished most often, one tap from their sheet. */
  function yourGamesHTML() {
    const mine = shelfGames().filter((g) => playsOf(g.id) > 0).sort((a, b) => playsOf(b.id) - playsOf(a.id)).slice(0, 4);
    return mine.length < 2 ? '' : `<section class="your-games" aria-label="Games you play most"><h2>You play most</h2><div class="yg-row">${mine.map((g) => `<button type="button" class="yg" data-act="gameDetail" data-game="${esc(g.id)}"><span aria-hidden="true">${gameMark(g)}</span><b>${esc(g.name)}</b><small>${playsOf(g.id)} played</small></button>`).join('')}</div></section>`;
  }
  /** The Games page: the whole shelf, with the group-size pegs and the search box above it. */
  function gamesPageHTML() {
    return `<main class="page games-page" id="gamespage">
      <header class="wd-head"><h1>Games</h1></header>
      <section class="home-section" id="games">
        <div class="game-filters"><div class="home-ask">${askHTML()}</div>${searchHTML()}</div>
        ${yourGamesHTML()}
        <div id="gameGrid">${gameGridHTML()}</div>
      </section>
    </main>`;
  }

  /** The selector of a shop control, so the same control can be focused again after the shop is redrawn. */
  function shopFocusSel(el) {
    if (!el || !el.closest || !el.closest('.wd-shop') || !el.dataset || !el.dataset.act) return '.wd-shop';
    const attr = (k) => (el.dataset[k] !== undefined ? `[data-${k}="${el.dataset[k]}"]` : '');
    return `[data-act="${el.dataset.act}"]${attr('item')}${attr('kind')}`;
  }
  /** Redraw only the shop section (not the whole page), so a character button the person has focused is not replaced under them. */
  function paintShop(focusSel) {
    if (S.page !== 'wardrobe') return;
    const el = document.querySelector('.wd-shop');
    if (!el) return render();
    // the fitting room changes height when something is put on or back: what you are looking at stays where it is
    const face = [...el.querySelectorAll('button.wd-hatface')].find((b) => { const y = b.getBoundingClientRect().top; return y > innerHeight * 0.2 && y < innerHeight; });
    const at = face && face.getBoundingClientRect().top;
    window.TvPatch.self(el, shopHTML());
    const same = face && document.querySelector(`.wd-shop button.wd-hatface[data-kind="${face.dataset.kind}"][data-item="${face.dataset.item}"]`);
    if (same && window.scrollY > 0) { const by = same.getBoundingClientRect().top - at; if (Math.abs(by) > 1) window.scrollBy({ top: by, behavior: 'instant' }); }
    if (focusSel) { const f = document.querySelector(focusSel); if (f) f.focus({ preventScroll: true }); }
  }

  /** After a game ends the result is saved in the background and pays coins; a few seconds later, say what this game added to the wallet. */
  function announceCoins() {
    if (S.isGuest || !(S.shop && S.shop.data)) return; // a guest earns nothing, and without a balance on screen there is nothing to compare with
    const gen = sessionGen, shop = S.shop, before = shop.data.coins;
    setTimeout(async () => {
      try {
        const d = await getJson('/api/me/shop', { quiet: true });
        if (gen !== sessionGen || S.shop !== shop || !d || !Array.isArray(d.hats)) return;
        shop.data = d;
        paintShop(shopFocusSel(document.activeElement)); // the Wardrobe, if it is open, shows the new balance and what can be bought; the control in use keeps focus
        if (d.coins > before) toast(`+${d.coins - before} coins. You have ${d.coins}.${savingNote(d)}`);
      } catch { /* the wallet is in the Wardrobe whenever it is wanted */ }
    }, 3500);
  }

  /** Coins and hats for a registered account. A guest sees a short note instead and nothing is fetched. */
  async function loadShop(opts = {}) {
    const shop = S.shop, gen = sessionGen;
    const current = () => gen === sessionGen && S.shop === shop;
    if (S.isGuest || shop.loading) return;
    shop.loading = true; shop.error = '';
    try {
      const mark = colourMark();
      const d = await getJson('/api/me/shop', opts);
      if (!current()) return;
      if (!d || !Array.isArray(d.hats)) throw new Error('Could not load the shop.');
      shop.data = d; S.hat = d.equipped || null; S.outfit = (d.wear || {}).outfit || null; S.move = (d.wear || {}).move || null; applyWear(d, mark === colourMark());
    } catch (err) { if (!current()) return; shop.error = (err && err.message) || 'Could not load the shop.'; }
    if (!current()) return;
    shop.loading = false;
    paintShop();
    // Settings may have opened before ownership arrived: its colour buttons were drawn as locked
    if (settingsRedraw && document.querySelector('#modal-overlay [aria-label="Settings"]')) settingsRedraw(document.activeElement);
  }

  /** One shop request (buy, wear, take off). The server decides; the screen shows what it says and never what we hoped for. */
  async function shopCall(path, body, busyKey, okMsg) {
    const shop = S.shop, gen = sessionGen;
    const current = () => gen === sessionGen && S.shop === shop;
    if (shop.busy) return;
    // what this kind wore before the request: after a take-off its Wear button is where focus goes
    const wasWorn = body.kind === 'hat' ? (shop.data && shop.data.equipped) : (shop.data && shop.data.wear && shop.data.wear[body.kind]);
    shop.busy = busyKey; shop.error = ''; paintShop();
    let focusSel = '.wd-shop';
    try {
      const colourSave = busyKey === 'wear' && body.kind === 'colour' ? saveColour(body.id || null) : null;
      const rev = colourRev; // after the pick above: this action's revision, which a later colour pick moves past
      const mark = colourMark(); // a save finishing or a pick made while this request is out makes its colour stale
      const out = colourSave ? await colourSave : await postJson(path, body);
      if (!current()) return;
      let d = out;
      if (!d || !Array.isArray(d.hats)) {
        d = await getJson('/api/me/shop');
        if (!current()) return;
        if (!d || !Array.isArray(d.hats)) throw new Error('Could not load the shop.');
      }
      shop.data = d; S.hat = d.equipped || null; S.outfit = (d.wear || {}).outfit || null; S.move = (d.wear || {}).move || null;
      if (busyKey === 'wear' && body.kind === 'char') S.avatar = body.id;
      if (busyKey === 'wear' && shop.trying) { delete shop.trying[body.kind]; if (!Object.keys(shop.trying).length) { shop.trying = null; shop.tried = null; } } // worn or taken off for real: no longer tried
      applyWear(d, mark === colourMark());
      // the colour this action chose is worn here; taking one off goes back to the free default
      if (busyKey === 'wear' && body.kind === 'colour' && rev === colourRev) chooseTheme(body.id ? body.id.slice(7) : 'baize'); // not if a newer pick was made meanwhile
      if (okMsg) toast(okMsg);
      if (busyKey === 'buy' && CardTable.sound) CardTable.sound.play('coin');
      if (busyKey !== 'wear' && /^set-/.test(body.item)) focusSel = `[data-act="shopWearSet"][data-item="${body.item}"]`;
      else if (busyKey !== 'wear') focusSel = `[data-act="shopWear"][data-item="${body.item}"]`;
      else if (body.kind === 'char') focusSel = `li.wd-hat[data-kind="char"] [data-act="shopTry"][data-item="${body.id}"]`;
      else if (body.id) focusSel = `li.wd-hat[data-kind="${body.kind}"].on [data-act="shopWear"]`;
      else focusSel = wasWorn ? `li.wd-hat[data-kind="${body.kind}"] [data-act="shopWear"][data-item="${wasWorn}"]` : `li.wd-hat[data-kind="${body.kind}"] [data-act="shopWear"]`;
    } catch (err) { if (!current()) return; shop.error = (err && err.message) || 'That did not work.'; focusSel = busyKey === 'buy' ? `[data-act="shopBuy"][data-item="${body.item || ''}"]` : `[data-act="shopWear"][data-kind="${body.kind || ''}"][data-item="${body.id || ''}"]`; }
    if (!current()) return;
    shop.busy = '';
    if (busyKey === 'wear') { // your own picture elsewhere on the page (stage, header) changes with the hat, so the whole page is drawn
      render();
      const f = document.querySelector(focusSel); if (f) f.focus({ preventScroll: true });
    } else paintShop(focusSel);
  }

  /** Applies what the account wears that shows on this device: its colourway (when it wears a bought one) and its card back. */
  /** Saves one colour choice (the wire id, or null for the free default) after the choices before it, for the account it was made on. */
  function saveColour(want) {
    const gen = sessionGen;
    colourRev++; colourEquipPending++;
    const run = colourEquip.then(() => (gen === sessionGen ? postJson('/api/me/shop/equip', { kind: 'colour', id: want }) : Promise.reject(new Error('The account changed.'))));
    colourEquip = run.catch(() => {}).finally(() => { if (gen !== sessionGen) return; colourSettled++; colourEquipPending = Math.max(0, colourEquipPending - 1); }); // a save of a previous account changes nothing here
    return run;
  }
  /** Applies what the account wears. The colour is applied only when the read is newer than the last pick and no pick is still being saved. */
  function applyWear(d, colourFresh = true) {
    const w = (d && d.wear) || {};
    const root = document.documentElement;
    if (w.back && /^back-[a-z]+$/.test(w.back)) root.setAttribute('data-back', w.back.slice(5)); else root.removeAttribute('data-back');
    for (const [kind, art] of [['dice', (n) => [1, 2, 3, 4, 5, 6].map((i) => `die-${n}${i}`)], ['pawn', (n) => ['red', 'blue', 'grn', 'yel', 'org', 'pur'].map((c) => `pawn-${n}-${c}`)]]) {
      const m = /^(?:dice|pawn)-([a-z]+)$/.exec(w[kind] || '');
      if (!m) root.removeAttribute('data-' + kind);
      else if (root.getAttribute('data-' + kind) !== m[1]) { root.setAttribute('data-' + kind, m[1]); for (const f of art(m[1])) new Image().src = `/pieces/${f}.webp`; } // fetched ahead, so the first roll does not blink
    }
    if (/^top-[a-z]+$/.test(w.top || '')) root.setAttribute('data-top', w.top.slice(4)); else root.removeAttribute('data-top');
    S.cheer = w.cheer || null;
    showTried(); // what is being tried on in the Shop stays on top of it
    if (!colourFresh || colourEquipPending > 0) return; // a pick made or still saving is not overwritten by a read that predates it
    if (w.colour && /^colour-[a-z]+$/.test(w.colour)) { const id = w.colour.slice(7); if (PALETTES.some((p) => p[0] === id) && themeMode() !== id) chooseTheme(id); }
    else if (!FREE_COLOURS.includes(themeMode())) chooseTheme('baize'); // a bought colour this account no longer wears (taken off elsewhere, or another account) is not kept here; a free choice stays
  }
  const FREE_COLOURS = ['baize', 'sky', 'boxtop'];
  /** Whether a colourway can be chosen: the free ones for everyone, the rest only once bought on the account. */
  function colourOpen(id) {
    if (FREE_COLOURS.includes(id)) return true;
    const d = S.shop && S.shop.data;
    return Boolean(d && Array.isArray(d.colours) && d.colours.some((c) => c.id === 'colour-' + id && c.owned));
  }

  /** Your character as it can be drawn: one everybody can pick, or a special one (the server only stores one you own). */
  const isSpecial = (a) => Boolean(window.TvAvatars && window.TvAvatars.special.includes(a));
  const myCharacter = () => (S.avatar && ((S.avatars || []).includes(window.TvAvatars.baseOf(S.avatar)) || isSpecial(S.avatar)) ? S.avatar : (S.avatars || [])[0]);
  function shopHTML() {
    if (S.isGuest || S.guest) return '<section class="wd-shop" aria-label="Shop"><h2>Shop</h2><p class="hint">Create a free account to earn coins for the games you finish and spend them on hats, outfits, moves, dice, pawns, card backs and more.</p></section>';
    const sh = S.shop, d = sh.data;
    if (!d) return `<section class="wd-shop" aria-label="Shop"><h2>Shop</h2>${sh.error ? `<p class="hint err" role="alert">${esc(sh.error)}</p>` : `${loadingBlock('Loading the shop…')}<div class="sk-shop" aria-hidden="true">${'<i></i>'.repeat(8)}</div>`}</section>`;
    const cur = myCharacter();
    const wear = d.wear || {}, trying = sh.trying || {};
    const wornOf = { ...wear, hat: d.equipped || null, char: isSpecial(S.avatar) ? S.avatar : null };
    const price = (it) => `<i class="wd-coin" aria-hidden="true"></i>${it.was > it.price ? `<s><span class="sr-only">was </span>${it.was}</s> ` : ''}${it.price}`;
    const buyBtn = (it) => { const can = d.coins >= it.price; return `<button type="button" class="btn small ${can ? '' : 'ghost'}" data-act="shopBuy" data-item="${esc(it.id)}" ${sh.busy || !can ? 'disabled' : ''} aria-label="Buy ${esc(it.name)} for ${it.price} coins">Buy</button>`; };
    const ownBtn = (kind, it) => (kind === 'char' ? `<button type="button" class="btn small" data-act="shopWear" data-kind="char" data-item="${esc(it.id)}" ${sh.busy || wornOf.char === it.id ? 'disabled' : ''}>Play as</button>` : wornOf[kind] === it.id ? `<button type="button" class="btn ghost small" data-act="shopWear" data-kind="${kind}" data-item="" ${sh.busy ? 'disabled' : ''}>Take off</button>` : `<button type="button" class="btn small" data-act="shopWear" data-kind="${kind}" data-item="${esc(it.id)}" ${sh.busy ? 'disabled' : ''}>Wear</button>`);
    // an item that costs more than the wallet holds can be saved for: its key says so, and the shop then shows how far along you are
    const goalId = savingFor();
    const saveBtn = (it) => `<button type="button" class="btn ghost small" data-act="shopSave" data-item="${esc(it.id)}" aria-pressed="${goalId === it.id}" aria-label="${goalId === it.id ? 'Stop saving' : 'Save'} for ${esc(it.name)}">${goalId === it.id ? 'Saving' : 'Save up'}</button>`;
    const view = sh.view || 'all';
    const shown = (it) => view === 'new' ? Boolean(it.fresh || it.month) : view === 'mine' ? it.owned : view === 'can' ? !it.owned && d.coins >= it.price : true;
    const card = (kind, it, preview) => {
      const worn = wornOf[kind] === it.id;
      const face = `<button type="button" class="wd-hatface" data-act="shopTry" data-kind="${kind}" data-item="${esc(it.id)}" aria-pressed="${trying[kind] === it.id}" aria-label="${kind === 'cheer' ? 'Play' : 'Try'} ${esc(it.name)}">${preview}<span class="wd-eye" aria-hidden="true">${ico(kind === 'cheer' ? 'play' : 'eye')}</span></button>`;
      const save = !it.owned && d.coins < it.price;
      return `<li class="wd-hat ${worn ? 'on' : ''}" data-kind="${kind}">${face}<b>${esc(it.name)}</b><span class="wd-price">${it.owned ? (worn ? (kind === 'char' ? 'This is you' : 'Wearing') : 'Owned') : price(it)}</span>${it.month && !it.owned ? '<span class="wd-month">This month only</span>' : it.fresh && !it.owned ? '<span class="wd-month">New</span>' : ''}${it.owned ? ownBtn(kind, it) : save ? saveBtn(it) : buyBtn(it)}</li>`;
    };
    const short = (id) => esc(id.slice(id.indexOf('-') + 1));
    const swatch = (c) => { const p = PALETTES.find((x) => 'colour-' + x[0] === c.id); return p ? `<span class="wd-sw" style="--a:${p[2]};--b:${p[3]}" aria-hidden="true"></span>` : null; };
    const on = (k) => trying[k] || wornOf[k] || undefined;
    const iv = S.invites && S.invites.rules;
    const SHELVES = [
      ['hat', 'Hats', 'Everybody at the table sees your hat.', d.hats, (h) => avatarFace(cur, h.id)],
      ['outfit', 'Outfits', 'Worn over your shirt, and seen by everybody too.', d.outfits, (o) => avatarFace(cur, undefined, o.id)],
      ['move', 'Moves', 'What your character does on your turn, when you win and on your profile. Everybody sees it.', d.moves, (m) => avatarFace(cur, on('hat'), on('outfit'), m.id)],
      ['colour', 'Table themes', 'Baize, Sky and Butter are free. Tap one to see all of Tableverse in it. The one you wear follows you to every device you sign in on.', d.colours, swatch],
      ['top', 'Tabletops', 'What your table and the wooden boards are made of, on your own screen. Tap one, then see it on a table.', d.tops, (x) => `<span class="wd-top" data-top="${short(x.id)}" aria-hidden="true"></span>`],
      ['back', 'Card backs', 'Shown on your own screen at card tables.', d.backs, (b) => `<span class="wd-back" data-back="${short(b.id)}" aria-hidden="true"></span>`],
      ['dice', 'Dice', 'Shown on your own screen in Ludo and Property Rivals.', d.dice, (x) => `<span class="wd-dice" data-dice="${short(x.id)}" aria-hidden="true"><i></i><i></i></span>`],
      ['pawn', 'Pawns', 'Shown on your own screen in board games. Every player keeps their own colour.', d.pawns, (x) => `<span class="wd-pawns" data-pawn="${short(x.id)}" aria-hidden="true"><i></i><i></i><i></i></span>`],
      ['cheer', 'Celebrations', 'What falls on your screen when you win, in place of confetti.', d.cheers, (x) => `<span class="wd-cheer ${esc(x.id)}" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></span>`],
      ['char', 'Special characters', `The dearest things in the Shop, for those who save up. Everybody sees who you are.${iv ? ` ${esc(iv.gift.name)}, is also the gift for <button type="button" class="linklike" data-act="openFriendsPage">bringing ${iv.giftAt} friends</button>.` : ''}`, d.chars, (c) => avatarFace(c.id)],
    ].filter((s) => Array.isArray(s[3]) && s[3].length);
    const shelf = ([kind, title, note, items, preview]) => `<section class="wd-shelf" id="shelf-${kind}" aria-label="${title}"><h3 class="wd-sub">${title}</h3><p class="hint">${note}</p><ul class="wd-hats">${items.filter(shown).map((it) => { const p = preview(it); return p ? card(kind, it, p) : ''; }).join('')}</ul></section>`;
    const all = SHELVES.flatMap(([kind, , , items]) => items.map((it) => ({ ...it, kind })));
    const byId = new Map(all.map((it) => [it.id, it]));
    // sets: what goes together, for less than one by one
    const sets = (d.sets || []).map((s) => {
      const its = s.items.map((id) => byId.get(id)).filter(Boolean), at = (k) => (its.find((i) => i.kind === k) || {}).id;
      const allOn = its.every((i) => wornOf[i.kind] === i.id);
      return `<li class="wd-set ${allOn ? 'on' : ''}"><button type="button" class="wd-hatface" data-act="shopTry" data-kind="set" data-item="${esc(s.id)}" aria-pressed="${sh.tried === s.id}" aria-label="Try the set ${esc(s.name)}"${at('top') ? ` data-top="${short(at('top'))}"` : ''}>${avatarFace(cur, at('hat'), at('outfit'), at('move'))}${tableBits({ back: at('back'), dice: at('dice'), pawn: at('pawn'), top: at('top') }, true)}</button>
        <div><b>${esc(s.name)}</b><span class="wd-set-items">${its.map((i) => esc(i.name) + (i.owned && !s.owned ? ' (owned)' : '')).join(', ')}</span><span class="wd-price">${s.owned ? (allOn ? 'Wearing' : 'Owned') : price(s)}</span>${s.owned ? `<button type="button" class="btn small" data-act="shopWearSet" data-item="${esc(s.id)}" ${sh.busy || allOn ? 'disabled' : ''}>Wear the set</button>` : buyBtn(s)}</div></li>`;
    }).join('');
    // the item of the week
    const wk = d.weekly && byId.get(d.weekly.id);
    const ends = wk ? new Date(d.weekly.until).toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' }) : '';
    const shelfOf = wk && SHELVES.find((s) => s[0] === wk.kind);
    const week = wk ? `<button type="button" class="wd-week" data-act="shopTry" data-kind="${wk.kind}" data-item="${esc(wk.id)}"><span class="wd-week-art">${shelfOf[4](wk) || ''}</span><span><b>This week: ${esc(wk.name)}</b><span>${wk.owned ? 'You already own it' : `${d.weekly.price} coins instead of ${d.weekly.was}`}, until ${esc(ends)}</span></span></button>` : '';
    // this month's theme and the things that are only sold in it
    const sn = d.season, monthly = sn ? SHELVES.flatMap(([kind, , , items, preview]) => items.filter((it) => it.month && it.id.endsWith('-' + sn.id)).map((it) => `<button type="button" class="wd-month-item" data-act="shopTry" data-kind="${kind}" data-item="${esc(it.id)}">${preview(it)}<b>${esc(it.name)}</b></button>`)) : [];
    const month = monthly.length ? `<section class="wd-season" aria-label="This month"><img src="/seasons/${esc(sn.id)}.webp" alt="" width="96" height="96"><div><h3>${esc(sn.name)}</h3><p>Only this month, until ${esc(new Date(Date.parse(sn.endsAt) - 1).toLocaleDateString([], { day: 'numeric', month: 'long', timeZone: 'UTC' }))}.</p></div><div class="wd-month-items">${monthly.join('')}</div></section>` : '';
    const next = d.next ? `<p class="wd-next">Next in the Shop: <b>${esc(d.next.name)}</b>, on ${esc(new Date(d.next.on).toLocaleDateString([], { day: 'numeric', month: 'long', timeZone: 'UTC' }))}.</p>` : '';
    const jumps = [...(sets ? [['set', 'Sets']] : []), ...SHELVES].map(([k, title]) => `<button type="button" class="chip" data-act="shopJump" data-kind="${k}">${title}</button>`).join('');
    // the fitting room: your doll and your things, with whatever you are trying
    const last = sh.tried && ((d.sets || []).find((s) => s.id === sh.tried) || byId.get(sh.tried));
    const lastBtn = !last ? '' : last.items ? (last.owned ? `<button type="button" class="btn small" data-act="shopWearSet" data-item="${esc(last.id)}" ${sh.busy ? 'disabled' : ''}>Wear the set</button>` : buyBtn(last)) : last.owned ? ownBtn(last.kind, last) : buyBtn(last);
    const second = !last ? '' : last.kind === 'cheer' ? `<button type="button" class="btn ghost small" data-act="shopTry" data-kind="cheer" data-item="${esc(last.id)}">Play again</button>` : '<button type="button" class="btn ghost small" data-act="shopTable">On a table</button>';
    const fit = `<aside class="wd-fit ${last ? 'trying' : ''}" aria-label="Fitting room"><div class="wd-fit-stage"${on('top') ? ` data-top="${short(on('top'))}"` : ''}>${avatarFace(on('char') || cur, on('hat'), on('outfit'), on('move'))}${tableBits({ back: on('back'), dice: on('dice'), pawn: on('pawn') })}</div>
      <div class="wd-fit-text"><p role="status">${last ? `<b>${esc(last.name)}</b><span class="wd-price">${last.owned ? 'Owned' : `${price(last)}${d.coins < last.price ? `<small>${last.price - d.coins} more to go</small>` : ''}`}</span>` : '<b>Your things</b><span>Tap anything to try it on</span>'}</p>${last ? `<div class="wd-fit-keys">${lastBtn}${second}</div><button type="button" class="btn ghost small wd-undo" data-act="shopTryClear" aria-label="Put it back"><span>Put it back</span><i aria-hidden="true">✕</i></button>` : '<button type="button" class="btn ghost small wd-see" data-act="shopTable">See them on a table</button>'}</div></aside>`;
    const goal = goalId && byId.get(goalId);
    const goalHTML = goal && !goal.owned ? `<div class="wd-goal"><span class="wd-goal-art">${goal.kind === 'colour' ? swatch(goal) || '' : (SHELVES.find((s) => s[0] === goal.kind) || [])[4](goal)}</span><div><b>${d.coins >= goal.price ? `You can buy ${esc(goal.name)} now` : `Saving for ${esc(goal.name)}`}</b><progress max="${goal.price}" value="${Math.min(d.coins, goal.price)}" aria-label="Coins saved for ${esc(goal.name)}"></progress><span>${d.coins >= goal.price ? `${goal.price} coins` : `${d.coins} of ${goal.price} coins, ${goal.price - d.coins} to go`}</span></div>${d.coins >= goal.price ? buyBtn(goal) : `<button type="button" class="btn ghost small" data-act="shopSave" data-item="${esc(goal.id)}" aria-pressed="true">Stop saving</button>`}</div>` : '';
    const r = d.rules || { game: 10, win: 10, firstWinBonus: 10 };
    return `<section class="wd-shop" aria-label="Shop">
      <div class="wd-shop-head"><h2>Shop</h2><span class="wd-coins" role="status" aria-label="${d.coins} coins"><i class="wd-coin" aria-hidden="true"></i><b>${d.coins}</b> coins</span></div>
      <details class="wd-earn"><summary>How to earn coins <small>${d.earnedToday} of ${d.dailyCap} today</small></summary><p class="hint">Earn ${r.game} coins for every game you finish with other people and ${r.win} more for a win, plus ${r.firstWinBonus} for your first win each day, up to ${d.dailyCap} a day (${d.earnedToday} so far today). The game of the day pays 20 on top. Each badge you earn pays coins once. Games against bots alone do not count.${iv ? ` <button type="button" class="linklike" data-act="openFriendsPage">Bring a new friend</button> for ${iv.coins} more.` : ''}</p></details>
      ${invites.shopHTML()}${sh.error ? `<p class="hint err" role="alert">${esc(sh.error)}</p>` : ''}
      <div class="wd-floor">${fit}<div class="wd-shelves">${week}${month}${next}<nav class="wd-jumps" aria-label="Shelves">${jumps}</nav>
      ${goalHTML}<div class="wd-view" role="group" aria-label="Show">${[['all', 'Everything'], ['new', 'New'], ['can', 'I can buy'], ['mine', 'Mine']].map(([k, label]) => `<button type="button" class="chip" data-act="shopView" data-kind="${k}" aria-pressed="${view === k}">${label}</button>`).join('')}</div>
      ${sets && view === 'all' ? `<section class="wd-shelf" id="shelf-set" aria-label="Sets"><h3 class="wd-sub">Sets</h3><p class="hint">A fifth off, and you only pay for what you do not own yet.</p><ul class="wd-sets">${sets}</ul></section>` : ''}
      ${SHELVES.filter((s) => s[3].some(shown)).map(shelf).join('') || `<p class="wd-empty" role="status">${view === 'mine' ? 'Nothing here yet. The first thing you buy shows up on this shelf.' : 'Nothing fits your coins yet. Finish a game with friends to earn some, or pick something to save up for.'}</p>`}</div></div>
    </section>`;
  }
  /** The things beside the doll: a card, a die and a pawn, each in the look given (the default when none). */
  function tableBits(w, onlyGiven) {
    const n = (v) => esc(v.slice(v.indexOf('-') + 1));
    const bit = (k, cls, attr, inner) => (w[k] || !onlyGiven ? `<span class="${cls}"${w[k] ? ` ${attr}="${n(w[k])}"` : ''} aria-hidden="true">${inner}</span>` : '');
    return `<span class="wd-bits">${onlyGiven ? bit('top', 'wd-top', 'data-top', '') : ''}${bit('back', 'wd-back', 'data-back', '')}${bit('dice', 'wd-dice', 'data-dice', '<i></i>')}${bit('pawn', 'wd-pawns', 'data-pawn', '<i></i>')}</span>`;
  }
  /** The one item this account is saving for (kept on this device, per account). */
  const saveKey = () => `tv_saving_${(S.account && S.account.username) || ''}`;
  const savingFor = () => store.get(saveKey()) || '';
  /** " 40 more for the Gold crown." after a game paid coins, when something is being saved for. */
  function savingNote(d) {
    const id = savingFor(), it = id && ['hats', 'outfits', 'moves', 'colours', 'backs', 'dice', 'pawns', 'cheers', 'tops', 'chars'].flatMap((k) => d[k] || []).find((x) => x.id === id);
    if (!it || it.owned) return '';
    return d.coins >= it.price ? ` Enough for ${it.name}!` : ` ${it.price - d.coins} more for ${it.name}.`;
  }
  /** What the page shows: what the account wears, with what is being tried on over it. Trying on lasts while the Shop is open: render()
   *  calls this too, so leaving it, sitting down at a table or signing out puts everything back. Nothing is stored or sent. */
  const LOOKS = [['back', 'data-back'], ['dice', 'data-dice'], ['pawn', 'data-pawn'], ['top', 'data-top']];
  let lookTried = false;
  function showTried() {
    const sh = S.shop, t = (sh && sh.data && sh.trying) || null, on = Boolean(t && S.page === 'wardrobe' && !S.room);
    if (!on && !lookTried) return;
    if (!on && t) { sh.trying = null; sh.tried = null; }
    lookTried = on;
    const wear = (sh && sh.data && sh.data.wear) || {}, root = document.documentElement;
    for (const [kind, attr] of LOOKS) {
      const m = /^[a-z]+-([a-z]+)$/.exec((on && t[kind]) || wear[kind] || '');
      if (m) root.setAttribute(attr, m[1]); else root.removeAttribute(attr);
    }
    const colour = on && t.colour ? t.colour.slice(7) : null;
    if (colour !== themeTried) { themeTried = colour; applyTheme(); }
  }
  /** Everything being tried on, on a real table: the seats, cards and pieces are the ones the games draw. */
  function openTablePreview(opener) {
    const sh = S.shop, d = sh.data, pt = CardTable.pt;
    if (!d) return;
    const t = sh.trying || {}, wear = d.wear || {}, on = (k, worn) => t[k] || worn || undefined;
    const me = myCharacter();
    const others = (S.avatars || []).filter((a) => a !== window.TvAvatars.baseOf(me || '')).slice(0, 3);
    const seat = (i) => `<div class="pseat${i ? '' : ' me'}"><div class="av"><span class="face char">${i ? avatarFace(others[i - 1] || me) : avatarFace(on('char', me), on('hat', d.equipped), on('outfit', wear.outfit), on('move', wear.move))}</span></div><div class="plate"><b>${i ? ['', 'Maya', 'Theo', 'Ines'][i] : 'You'}</b></div></div>`;
    const table = pt.tableHTML({ n: 4, me: 0, seat, card: () => null, center: `<div class="tp-cards">${'<div class="card back"></div>'.repeat(3)}</div><div class="tp-pawns">${['red', 'blue', 'yel', 'grn'].map((c) => `<i style="background-image:var(--pawn-${c})"></i>`).join('')}</div><div class="tp-dice"><i style="background-image:var(--die5)"></i><i style="background-image:var(--die3)"></i></div>` });
    const last = sh.tried && ((d.sets || []).find((x) => x.id === sh.tried) || ['hats', 'outfits', 'moves', 'colours', 'backs', 'dice', 'pawns', 'cheers', 'tops', 'chars'].flatMap((k) => d[k] || []).find((x) => x.id === sh.tried));
    const key = last && !last.owned && d.coins >= last.price ? `<button type="button" class="btn" data-modal-act="previewBuy" data-item="${esc(last.id)}">Buy for ${last.price} coins</button>` : '';
    openModal(last ? last.name : 'Your things', `<div class="tp" role="img" aria-label="A table for four with ${last ? esc(last.name) : 'your things'} on it">${table}</div><p class="tp-note">${last && !last.owned ? (key ? 'Only you see this for now.' : `${last.price} coins. You need ${last.price - d.coins} more.`) : 'This is how your next table looks to you.'}</p>${key}`, (o) => o.querySelector('.modal-sheet').classList.add('tp-sheet'));
    modalOnClose = () => { const el = (opener && opener.isConnected && opener) || document.querySelector('[data-act="shopTable"]'); if (el) el.focus({ preventScroll: true }); };
  }
  /** Try something on in the fitting room (nothing is sent). A celebration plays once instead. */
  function shopTry(kind, id) {
    const sh = S.shop, d = sh.data;
    if (!d) return;
    const kindOf = { hats: 'hat', outfits: 'outfit', moves: 'move', colours: 'colour', backs: 'back', dice: 'dice', pawns: 'pawn', cheers: 'cheer', tops: 'top', chars: 'char' };
    const set = kind === 'set' ? (d.sets || []).find((s) => s.id === id) : null;
    const picks = set ? set.items.map((x) => { const l = Object.keys(kindOf).find((k) => (d[k] || []).some((i) => i.id === x)); return [kindOf[l], x]; }) : [[kind, id]];
    sh.trying = set ? {} : { ...(sh.trying || {}) };
    for (const [k, x] of picks) if (k) sh.trying[k] = x;
    sh.tried = id;
    const cheer = picks.find(([k]) => k === 'cheer');
    if (cheer) playCheer(cheer[1]);
    showTried();
    paintShop(shopFocusSel(document.activeElement));
  }
  let cheerTimer = 0;
  function playCheer(id) {
    clearTimeout(cheerTimer);
    document.querySelectorAll('.cheer-try').forEach((n) => n.remove());
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return void toast('Your device asks for less motion, so celebrations stay off.');
    document.body.insertAdjacentHTML('beforeend', `<div class="cheer-try end-pop" aria-hidden="true">${confettiHTML(id)}</div>`);
    cheerTimer = setTimeout(() => document.querySelectorAll('.cheer-try').forEach((n) => n.remove()), 3600);
  }
  /** Wear every piece of a set, one after the other (each is its own request, checked by the server). */
  async function wearSet(id) {
    const sh = S.shop, d = sh.data, set = d && (d.sets || []).find((s) => s.id === id);
    if (!set || sh.busy) return;
    const lists = { hat: d.hats, outfit: d.outfits, move: d.moves, colour: d.colours, back: d.backs, dice: d.dice, pawn: d.pawns, cheer: d.cheers, top: d.tops };
    for (const item of set.items) {
      const kind = Object.keys(lists).find((k) => (lists[k] || []).some((i) => i.id === item));
      if (S.shop !== sh || sh.error) return;
      if (kind) await shopCall('/api/me/shop/equip', { kind, id: item }, 'wear', item === set.items[set.items.length - 1] ? 'Now wearing the set.' : '');
    }
  }

  /** The character picker and the look editor: they live on the Profile page (segregation: the Shop is for coins). Saving goes through the avatar actions. */
  const LOOK_KEYS = ['skin', 'hair', 'style', 'shirt', 'glasses', 'beard', 'mouth'];
  function lookEditorHTML(parts) {
    const A = window.TvAvatars, base = A.baseOf(S.avatar);
    const groups = [
      ['mouth', 'Face', ['Smile', 'Laugh', 'Wink', 'Content']],
      ['skin', 'Skin', A.skins.map((c, i) => ['Skin tone ' + (i + 1), c])],
      ['style', 'Hair style', ['Short', 'Bob', 'Curls', 'Long', 'Bun', 'Quiff', 'Afro', 'Two buns', 'Plaits', 'Shaved']],
      ['hair', 'Hair colour', ['Dark brown', 'Chestnut', 'Blonde', 'Black', 'Ginger', 'Silver', 'Pink', 'Blue'].map((n, i) => [n + ' hair', A.hairs[i]])],
      ['beard', 'Beard', ['No beard', 'Full beard', 'Moustache', 'Goatee']],
      ['glasses', 'Glasses', ['No glasses', 'Round glasses', 'Square glasses', 'Sunglasses']],
      ['shirt', 'Shirt', A.shirts.map((c, i) => ['Shirt colour ' + (i + 1), c])],
    ];
    const rows = groups.map(([key, label, opts]) => {
      const at = LOOK_KEYS.indexOf(key);
      const buttons = opts.map((o, v) => {
        const [name, sw] = Array.isArray(o) ? o : [o, null];
        const isOn = parts[at] === v;
        // colours are swatches; everything else is tried on this player's own character
        const inner = sw ? '<span class="look-sw" aria-hidden="true"></span>' : '<span class="look-face" aria-hidden="true">' + A.svg(A.encodeLook(base, parts.map((x, i) => (i === at ? v : x))), '') + '</span>';
        return '<button type="button" class="look-opt' + (isOn ? ' on' : '') + '" data-act="lookPart" data-part="' + key + '" data-v="' + v + '" aria-pressed="' + isOn + '" aria-label="' + esc(name) + '" title="' + esc(name) + '"' + (sw ? ' style="--sw:' + sw + '"' : '') + '>' + inner + '</button>';
      }).join('');
      return '<fieldset class="look-group"><legend>' + label + '</legend><div class="look-opts">' + buttons + '</div></fieldset>';
    }).join('');
    return '<section class="look-editor" aria-label="Customise your character"><div class="look-head"><h3>Customise your character</h3><button type="button" class="btn ghost small" data-act="lookRandom">Surprise me</button></div><p class="hint">Your look is saved with your character and shows at every table and in chat.</p>' + rows + '</section>';
  }
  function characterPickerHTML() {
    const A = window.TvAvatars;
    const name = S.named && S.name ? S.name : 'Player';
    const base = A && S.avatar ? A.baseOf(S.avatar) : '';
    const known = (S.avatars || []).includes(base) || isSpecial(base);
    const cur = known ? S.avatar : null;
    const parts = cur && A ? A.lookOf(cur) : null;
    const pets = A ? A.pets : [], pick = (list) => '<div class="wd-grid">' + list.map((a) => '<button type="button" class="wd-pick ' + (a === base ? 'on' : '') + '" data-act="avatar" data-a="' + esc(a) + '" aria-label="' + esc(A ? A.nameOf(a) : a) + '" aria-pressed="' + (a === base) + '">' + avatarFace(a) + '</button>').join('') + '</div>';
    const all = S.avatars || [], little = all.filter((a) => pets.includes(a));
    const mine = [...new Set([...((S.shop && S.shop.data && S.shop.data.chars) || []).filter((c) => c.owned).map((c) => c.id), ...(isSpecial(base) ? [base] : [])])];
    return '<section class="profile-character" aria-label="Your character"><div class="wd-layout">' +
      '<section class="wd-now" aria-label="Your character">' +
      '<div class="wd-stage">' + (cur ? avatarFace(cur, S.hat || undefined, S.outfit || undefined, S.move || undefined) : '<span class="wd-none">Pick one</span>') + '</div>' +
      '<div class="wd-tag">' + esc(name) + '</div>' +
      (S.guest ? '<p class="hint">Guests keep a character for this visit only. Create a free account to keep it.</p>' : '<p class="hint">Saved to your account when you pick.</p>') +
      '</section>' +
      '<section class="wd-all" aria-label="All characters">' + (mine.length ? '<h3 class="wd-sub">Your special characters</h3>' + pick(mine) : '') + (little.length ? '<h3 class="wd-sub">Little ones</h3>' + pick(little) + '<h3 class="wd-sub">People</h3>' : '') + pick(all.filter((a) => !pets.includes(a))) + '</section>' +
      '</div>' + (cur && parts && !pets.includes(base) && !isSpecial(base) ? lookEditorHTML(parts) : cur && (pets.includes(base) || isSpecial(base)) ? '<p class="hint wd-pet">This character keeps its own look. Hats and outfits from the Shop fit them too.</p>' : '') + '</section>';
  }
  function wardrobeHTML() {
    return `<main class="page wardrobe" id="wardrobe">
      <header class="wd-head"><h1>Shop</h1><p>Tap anything to try it on.${S.isGuest ? '' : ' <button type="button" class="linklike" data-act="openCharacter">Change your character</button>'}</p></header>
      ${shopHTML()}
    </main>`;
  }

  function openPage(page, arg, fromHash) {
    S.menuOpen = false; S.bellOpen = false;
    S.page = page;
    if (!fromHash) { try { history.pushState(null, '', page === 'profile' ? '#profile' : page === 'friends' ? '#friends' : page === 'wardrobe' ? '#wardrobe' : page === 'leaders' ? '#leaders' : page === 'games' ? '#games' : page === 'player' ? '#u/' + arg : location.pathname + location.search); } catch { /* ignore */ } }
    window.scrollTo(0, 0);
    // a guest sees these pages locked (lockedPageHTML): nothing is fetched for them
    if (page === 'profile') { if (guestLockedHere('profiles')) render(); else loadProfile(); } else if (page === 'player') { if (guestLockedHere('profiles')) render(); else loadPlayer(arg); } else if (page === 'friends') { render(); if (!S.isGuest) loadSocial({ quiet: true }); } else if (page === 'leaders') { render(); loadLeaders(); } else if (page === 'wardrobe') { render(); loadShop(); } else render();
  }

  /** Overall level (time played) shown beside the avatar. Null when the progress is missing. */
  function setAccount(progress) {
    const a = progress && progress.account;
    S.account = a ? { level: a.level, into: a.into, need: a.need } : null;
  }
  /**
   * The last level this device showed for this account, kept per device (a convenience, not a record). The first time a
   * device sees an account it only remembers the level: nothing is announced for levels reached before.
   */
  function noteLevelUp() {
    if (!S.username || !S.account || S.guest) return;
    const k = 'ct_level_seen_' + S.username;
    const seen = store.get(k);
    if (seen === null) { S.levelUp = null; store.set(k, String(S.account.level)); return; }
    S.levelUp = S.account.level > Number(seen) ? { username: S.username, from: Number(seen), to: S.account.level } : null;
  }
  /**
   * The level-up dialog: shown once, on the next menu (home) visit after a new level. The level is remembered on this
   * device as soon as the dialog opens, so closing it in any way (OK, the close button, a click outside) counts as seen.
   */
  function showLevelUpDialog() {
    const n = S.levelUp;
    if (!n || n.username !== S.username || S.guest || S.room || S.page !== 'home') return;
    if (document.getElementById('modal-overlay')) return; // one dialog at a time: the notice waits for the next visit
    store.set('ct_level_seen_' + n.username, String(n.to));
    S.levelUp = null;
    const left = S.account ? Math.max(0, Number(S.account.need) - Number(S.account.into)) : null;
    if (CardTable.sound) CardTable.sound.play('fanfare'); // when the dialog shows, not while a table holds it back
    openModal('Level up', `<p>Congratulations on reaching level ${Number(n.to)}!</p>${left !== null ? `<p class="hint">Next level in ${left} min of play.</p>` : ''}<div class="row" style="margin-top:12px;flex-wrap:wrap;gap:8px"><button class="btn" type="button" data-modal-close="1">OK</button></div>`);
  }
  /** Refreshes the overall level. Silent on failure: the badge just stays as it was. Redraws when progress or its notice changes. */
  let levelRequest = 0; // shared ordering for both profile loaders
  // Welcome-back answers come from three profile requests (first load, reconnect refresh, profile page). They are applied in
  // the order they were asked for, so an older answer that arrives late cannot overwrite a newer one.
  let welcomeAsked = 0;
  let welcomeAccepted = 0;
  function applyWelcome(me, gen, asked) {
    if (gen !== sessionGen || asked < welcomeAccepted) return;
    welcomeAccepted = asked;
    const wb = (me && me.welcomeBack) || null;
    const changed = JSON.stringify(wb) !== JSON.stringify(S.welcomeBack) || S.welcomeFor !== gen;
    S.welcomeBack = wb; S.welcomeFor = gen; S.welcomeLoaded = gen;
    if (changed && S.page === 'home') render();
  }
  /** The switch for the rating boards and the games this account plays most, from any answer that carries the profile. */
  function noteAccount(me) {
    const before = S.boardsOn, on = me && me.profile && me.profile.leaderboardOptIn;
    if (typeof on === 'boolean') S.boardsOn = on;
    if (me && me.stats && Array.isArray(me.stats.perGame)) S.perGame = me.stats.perGame;
    return S.boardsOn !== before;
  }
  async function refreshLevel() {
    const gen = sessionGen;
    const mine = ++levelRequest;
    const asked = ++welcomeAsked;
    try {
      const me = await getJson('/api/me/profile', { quiet: true });
      if (gen !== sessionGen) return; // another account signed in
      // a returning socket reconnect keeps the session, so the welcome-back answer is taken from this refresh too
      if (!S.guest) applyWelcome(me, gen, asked);
      if (mine !== levelRequest) return; // a newer profile response won the progress
      S.today = (me && me.stats && me.stats.today) || null; // the daily play goal (lib/dailyGoal.js)
      if (noteAccount(me) && S.page === 'leaders' && !S.room) render();
      const progress = me && me.stats && me.stats.progress;
      const key = (a) => (a ? `${a.level}|${a.into}|${a.need}` : '');
      const before = key(S.account);
      const priorProgress = S.latestProgressUser === (S.username || null) && S.latestProgress ? S.latestProgress : (S.profile && S.profile.data && S.profile.data.stats && S.profile.data.stats.progress || null);
      const progressBefore = JSON.stringify(priorProgress);
      const noticeBefore = JSON.stringify(S.levelUp);
      S.latestProgress = progress || null;
      S.latestProgressUser = S.username || null;
      S.latestProgressRequest = mine;
      setAccount(progress);
      noteLevelUp();
      // Keep the open profile in step, including game changes that do not advance a time-based level.
      if (S.profile && S.profile.data && S.profile.data.stats && progress) S.profile.data.stats.progress = progress;
      const progressAfter = JSON.stringify(S.profile && S.profile.data && S.profile.data.stats && S.profile.data.stats.progress || null);
      if (key(S.account) !== before || progressAfter !== progressBefore || JSON.stringify(S.levelUp) !== noticeBefore) render();
    } catch { /* the level badge is optional */ }
  }

  async function loadProfile(historyPage = 1) {
    const keepTab = S.profile && S.profile.tab;
    const gen = sessionGen; // an answer for an account that has since signed out (or changed) is dropped
    const mine = ++levelRequest; // profile and background refreshes share one response-ordering policy
    const asked = ++welcomeAsked;
    // what was loaded before stays on screen while the new numbers come
    const had = S.profileSeen && S.profileSeen.who === S.id ? S.profileSeen : null;
    S.profile = { loading: !had, error: '', data: had && had.data, history: had && had.history, tab: keepTab || 'overview', historyPage };
    if (keepTab === 'account') loadAccountTab();
    render();
    try {
      const [me, hist] = await Promise.all([getJson('/api/me/profile'), getJson(`/api/me/history?page=${historyPage}`)]);
      if (gen !== sessionGen) return;
      noteAccount(me);
      if (!S.guest) applyWelcome(me, gen, asked); // this profile is as current as any, so its welcome-back answer counts too
      const hasNewerAcceptedProgress = S.latestProgressRequest > mine
        && S.latestProgressUser === (S.username || null)
        && S.latestProgress;
      if (hasNewerAcceptedProgress) {
        // A newer request has already succeeded; don't put this older snapshot back on screen.
        if (me && me.stats) me.stats.progress = S.latestProgress;
      } else {
        // A newer request may still be pending or may fail. Accept this successful profile response
        // unless a newer response has already been accepted, then let any later success supersede it.
        const progress = me && me.stats && me.stats.progress;
        S.latestProgress = progress || null;
        S.latestProgressUser = S.username || null;
        S.latestProgressRequest = mine;
        setAccount(progress);
        noteLevelUp();
      }
      S.profile = { ...S.profile, loading: false, data: me, history: hist };
      S.profileSeen = { who: S.id, data: me, history: hist };
      S.name = me.profile.displayName; S.named = true;
    } catch (e) {
      if (gen !== sessionGen) return;
      S.profile = { ...S.profile, loading: false, error: e.message || 'Could not load your profile.' };
    }
    render();
  }
  async function loadPlayer(username) {
    const req = { username, loading: true, error: '', data: null };
    S.player = req;
    render();
    try {
      const profile = (await getJson(`/api/players/${encodeURIComponent(username)}`)).profile;
      if (S.player !== req) return; // the person has opened another profile since: that answer is the one on screen
      req.data = profile; req.confirmedBlockedByMe = profile.blockedByMe;
    } catch (e) {
      if (S.player !== req) return;
      req.error = e.status === 404 ? 'There is no player with that username.' : (e.message || 'Could not load this profile.');
    }
    req.loading = false;
    render();
  }
  // The profile page shows a block or unblock at once, before the server has answered. When the server answers (the new list,
  // or an error such as a cooldown or the block limit), the page is checked against the server again, so it never keeps
  // showing a block that was refused or hiding one that went through. It redraws only if something changed.
  // `failed` is true when the server refused the request. If the check itself cannot be made after a refusal, the page goes back to
  // the last state the server confirmed (confirmedBlockedByMe) instead of leaving a refused block on screen.
  let playerResync = 0;
  let playerBlockAction = 0;
  // One block or unblock is awaiting the server at a time (playerBusy). The other button then says it is saving, so an
  // acknowledgement always belongs to the optimistic state on screen. The lock is released only by the server's answer
  // (a list or a refusal) or by the socket closing; the check against the server then settles the state.
  function clearPlayerBusy(P) {
    if (P) P.busy = false;
  }
  function playerBusy(P) {
    if (P.busy) { toast('Saving… one moment.'); return true; }
    P.busy = true;
    return false;
  }
  // The refusals a block or unblock can get back. Other errors (a report, a chat message) say nothing about the lock.
  const isBlockRefusal = (text) => /^(That player could not be found\.|You cannot block yourself\.|You can block up to |Slow down a little$|Could not save that (block|unblock)\. Your profile has been checked again\.$)/.test(String(text || ''));
  async function resyncPlayerBlock(failed = false, reason = '') {
    const P = S.player;
    if (failed && !isBlockRefusal(reason)) return; // not an answer to this page's block or unblock
    clearPlayerBusy(P); // the server has answered (a list, or a refusal)
    if (S.page !== 'player' || !P || !P.data) return;
    const stamp = ++playerResync;
    const action = playerBlockAction;
    if (!failed) P.confirmedBlockedByMe = P.data.blockedByMe;
    let confirmed; let fresh = false;
    try {
      confirmed = (await getJson(`/api/players/${encodeURIComponent(P.data.username)}`)).profile.blockedByMe;
      fresh = true;
    } catch {
      if (!failed) return;
      confirmed = P.confirmedBlockedByMe;
    }
    if (stamp !== playerResync || action !== playerBlockAction || S.player !== P || S.page !== 'player') return; // a newer check, action, or page took over
    // Only a response that passed the guard above may change the confirmed state; a discarded one must not.
    if (fresh) P.confirmedBlockedByMe = confirmed;
    if (confirmed === undefined || P.data.blockedByMe === confirmed) return;
    // The redraw replaces the block button, so keep the keyboard on the control if it was there.
    const hadFocus = /^player(Block|Unblock)$/.test((document.activeElement && document.activeElement.dataset.act) || '');
    P.data.blockedByMe = confirmed;
    render();
    if (hadFocus) { const el = document.querySelector('.pp-actions [data-act="playerBlock"], .pp-actions [data-act="playerUnblock"]'); if (el) el.focus(); }
  }

  const joinedText = (iso) => (iso ? `Joined ${fmtDate(iso)}` : '');

  /** Connection quality from a round-trip time in ms. Colour is never the only signal: the label is always there. */
  const pingQuality = (ms) => (ms < 60 ? ['great', 'Excellent'] : ms < 120 ? ['good', 'Good'] : ms < 250 ? ['fair', 'Fair'] : ['poor', 'Poor']);
  const pingBadge = (ms, { label = false, live = '' } = {}) => {
    const attrs = `${live ? ` data-ping-${live}` : ''}${label ? ' data-label="1"' : ''}`;
    if (!Number.isFinite(ms)) return `<span class="ping none"${attrs}>– ms</span>`;
    const [cls, word] = pingQuality(ms);
    return `<span class="ping q-${cls}" title="Round trip to the server: ${word}"${attrs}>${ms} ms${label ? ' · ' + word : ''}</span>`;
  };

  function historyHTML(h) {
    const windowNote = h && h.retention && h.retention.trimmed ? ` Only games from the last ${h.retention.months} months are listed. Older games are removed, but your totals still include them.` : '';
    if (!h || !h.total) return emptyState(ico('history'), h && h.retention && h.retention.trimmed ? `No games in the last ${h.retention.months} months` : 'No games yet', h && h.retention && h.retention.trimmed ? 'Older games are removed, but your totals still include them. Finished games show up here with the game, the date and how it went.' : 'Finished games show up here with the game, the date and how it went.');
    const rows = h.items.map((g) => {
      const meta = statsGame(g.gameId);
      return `<li class="hist-row"><span class="hist-ico" aria-hidden="true">${gameMark(meta)}</span><span class="hist-main"><b>${esc(meta.name)}</b><small>${esc(fmtDate(g.finishedAt))} · ${g.humans} player${g.humans === 1 ? '' : 's'}${g.seats > g.humans ? ` + ${g.seats - g.humans} bot${g.seats - g.humans === 1 ? '' : 's'}` : ''}</small></span><span class="result ${g.result}">${RESULT_LABEL[g.result]}</span></li>`;
    }).join('');
    const pager = h.pages > 1 ? `<nav class="pager" aria-label="History pages"><button type="button" class="btn ghost small" data-act="historyPage" data-page="${h.page - 1}" ${h.page <= 1 ? 'disabled' : ''}>← Newer</button><span>Page ${h.page} of ${h.pages}</span><button type="button" class="btn ghost small" data-act="historyPage" data-page="${h.page + 1}" ${h.page >= h.pages ? 'disabled' : ''}>Older →</button></nav>` : '';
    return `<ul class="hist-list">${rows}</ul>${pager}<p class="hint" style="text-align:left">Leaving while others were still playing counts as a loss. Leaving against bots only, or in a game that was abandoned, is listed but not counted.${windowNote}</p>`;
  }

  /** Accounts this person has blocked, with a button to unblock each. Names are shown only here, to the blocker. */
  function blockedHTML() {
    const list = S.blocked;
    const head = `<div class="setting-row"><div><b>Blocked players</b><small>You will not see their table chat, and you will not hear each other in table voice. You cannot invite each other. You can still share a table. They are not told. Unblocking restores chat and voice.</small></div></div>`;
    if (!list) return head + skeletonRows(2, 'Loading…');
    if (!list.length) return `${head}<p class="hint" style="text-align:left">You have not blocked anyone.</p>`;
    const rows = list.map((b) => `<div class="setting-row"><div><b>${esc(b.name || 'Player')}</b></div><button type="button" class="btn ghost small" data-act="unblock" data-id="${esc(b.id)}" aria-label="Unblock ${esc(b.name || 'player')}">Unblock</button></div>`).join('');
    return `${head}${rows}`;
  }

  /** What only the Account tab shows, whichever way it was opened. */
  function loadAccountTab() { send({ t: 'blocks' }); loadDevices(); }
  function openAccountTab() { S.menuOpen = false; S.profile = { tab: 'account' }; openPage('profile'); }
  /** The devices this account stays signed in on ("keep me signed in"). */
  async function loadDevices() {
    if (S.isGuest) return;
    const gen = sessionGen;
    const list = await getJson('/api/auth/devices', { quiet: true }).then((r) => r.devices, () => []);
    if (gen !== sessionGen) return;
    S.devices = list;
    if (S.page === 'profile' && S.profile && S.profile.tab === 'account') render();
  }
  function devicesHTML() {
    if (S.isGuest || !S.devices || !S.devices.length) return '';
    const day = (d) => new Date(d).toLocaleDateString([], { day: 'numeric', month: 'long', year: 'numeric' });
    return `<div class="setting-row"><div><b>Devices that stay signed in</b><small>Sign out a phone or computer you no longer use. If one is lost, use “Log out everywhere” below: it stops notifications there too.</small></div></div><div class="dev-list" tabindex="-1" role="group" aria-label="Devices that stay signed in">${S.devices.map((d) => `<div class="setting-row"><div><b>${esc(d.label)}</b><small>${d.current ? 'This device' : `Last used ${esc(day(d.usedAt))}`}, added ${esc(day(d.addedAt))}</small></div>${d.current ? '' : `<button type="button" class="btn ghost small" data-act="forgetDevice" data-id="${esc(d.id)}" aria-label="Sign out ${esc(d.label)}, last used ${esc(day(d.usedAt))}">Sign out</button>`}</div>`).join('')}</div>`;
  }

  /** Badges on your own profile. The server works them out from your record (lib/achievements.js); this only draws them. */
  const badgeArt = (id) => (/^[a-z0-9-]+$/.test(id || '') ? `<img class="badge-art" src="/badges/${id}.webp" alt="" width="88" height="88" loading="lazy">` : '');
  const BADGE_GROUPS = [['Playing', 'Playing'], ['Winning', 'Winning'], ['Exploring', 'Exploring the box'], ['Together', 'Together'], ['Daily', 'Day after day'], ['Seasons', 'Seasons'], ['Levels', 'Levels']];
  function badgesHTML(list) {
    if (!Array.isArray(list) || !list.length) return '';
    const got = list.filter((a) => a.earned).length;
    const next = list.filter((a) => !a.earned && a.have > 0).sort((a, b) => b.have / b.need - a.have / a.need)[0];
    const item = (a) => `<li class="pp-badge ${a.earned ? 'on' : ''}">${badgeArt(a.art || a.id)}<b>${esc(a.name)}</b><span class="pp-badge-text">${esc(a.text)}</span>${a.earned ? '<span class="pp-badge-state">Earned</span>' : `<span class="pp-badge-state">${a.have} of ${a.need}</span><span class="pp-badge-bar" aria-hidden="true"><i style="width:${Math.round((a.have / a.need) * 100)}%"></i></span>`}</li>`;
    const earned = list.filter((a) => a.earned), coming = list.filter((a) => !a.earned).sort((a, b) => b.have / b.need - a.have / a.need).slice(0, 4);
    const rest = list.filter((a) => !a.earned && !coming.includes(a));
    const known = BADGE_GROUPS.map(([g]) => g);
    const groups = [...BADGE_GROUPS, ...[...new Set(list.map((a) => a.group))].filter((g) => !known.includes(g)).map((g) => [g, g])];
    const shelves = groups.map(([g, title]) => { const l = rest.filter((a) => a.group === g); return l.length ? `<h3 class="pp-badge-group">${esc(title)}</h3><ul class="pp-badge-list">${l.map(item).join('')}</ul>` : ''; }).join('');
    const front = `${earned.length ? `<ul class="pp-badge-list">${earned.map(item).join('')}</ul>` : ''}${coming.length ? `<h3 class="pp-badge-group">Next up</h3><ul class="pp-badge-list">${coming.map(item).join('')}</ul>` : ''}`;
    return `<section class="pp-badges" aria-label="Badges"><div class="pp-badges-head"><h2>Badges</h2><span>${got} of ${list.length} earned</span></div>${next ? `<p class="pp-badge-next">Closest: <b>${esc(next.name)}</b>, ${next.have} of ${next.need}</p>` : ''}${front}${rest.length ? `<details class="pp-badge-all"><summary>${rest.length} more to earn</summary>${shelves}</details>` : ''}</section>`;
  }

  function renderProfilePage() {
    const P = S.profile || { loading: true };
    let inner;
    if (P.loading) inner = skeletonPage('Loading your profile…');
    else if (P.error) inner = errorBlock(P.error, 'reloadProfile');
    else {
      const me = P.data.profile;
      const name = me.displayName;
      const tab = P.tab || 'overview';
      const tabBtn = (id, label) => `<button type="button" role="tab" class="tab ${tab === id ? 'on' : ''}" aria-selected="${tab === id}" data-act="profileTab" data-tab="${id}">${label}</button>`;
      const panel = tab === 'history' ? historyHTML(P.history)
        : tab === 'character' ? characterPickerHTML()
        : tab === 'account' ? `<div class="account-list">
            <h2 class="set-h">Signing in</h2>
            <div class="setting-row"><div><b>Email</b><small>${esc(me.email || 'No email on this account')}${me.email ? (me.emailVerified ? ' · verified' : ' · not verified') : ''}. Only you can see this.</small></div></div>
            <div class="setting-row"${S.isGuest ? ' hidden style="display:none"' : ''}><div><b>Password</b><small>${!me.hasPassword ? 'This account has none: you sign in with Google.' : me.emailVerified ? 'We email you a link to choose a new one. After that you log in again on every device.' : 'Verify your email first. Then you can change it here.'}</small></div>${me.hasPassword && me.emailVerified ? '<button type="button" class="btn ghost small" data-act="changePassword">Change password</button>' : ''}</div>
            <div class="setting-row"${S.isGuest ? ' hidden style="display:none"' : ''}><div><b>Google</b><small>${me.hasGoogle ? 'Linked. You can also sign in with Google.' : 'Not linked. Link it to sign in with Google too.'}</small></div>${me.hasGoogle ? '' : '<button type="button" class="btn ghost small" data-act="linkGoogle">Link Google</button>'}</div>
            ${devicesHTML()}
            <div class="setting-row"${S.isGuest ? ' hidden style="display:none"' : ''}><div><b>Log out everywhere</b><small>Signs you out on every phone and computer, this one too.</small></div><button type="button" class="btn ghost small" data-act="logoutAll">Log out everywhere</button></div>
            <h2 class="set-h">Privacy</h2>
            <div class="setting-row"${S.isGuest ? ' hidden style="display:none"' : ''}><div><b>Public profile</b><small>Anyone with the link can see your username, display name, avatar, join date and win totals.</small></div><button type="button" class="btn ghost small" data-act="copyProfileLink">Copy link</button></div>
            ${boardRowHTML()}
            ${blockedHTML()}
            <div class="danger-zone"${S.isGuest ? ' hidden style="display:none"' : ''}><div><b>Delete account</b><small>Permanently removes your account and sign-in. This cannot be undone.</small></div><button type="button" class="btn danger small" data-act="openDeleteAccount">Delete account…</button></div>
          </div>`
        : P.game ? gameDetailHTML(P) : statsHTML(P.data.stats, true, true) + badgesHTML(P.data.achievements);
      inner = `<header class="pp-head">
          ${avatar({ name, avatar: me.avatar, hat: S.hat || undefined, outfit: S.outfit || undefined, move: S.move || undefined }, 'big')}
          <div class="pp-id"><h1>${esc(name)}</h1><p>${me.username ? `@${esc(me.username)} · ` : ''}${esc(joinedText(me.joinedAt))}</p><p class="pp-conn">Connection ${pingBadge(S.ping, { label: true, live: 'self' })}</p></div>
          <button type="button" class="btn ghost small" data-act="editProfile">Edit profile</button>
        </header>
        <div class="tabs" role="tablist">${tabBtn('overview', 'Overview')}${tabBtn('character', 'Character')}${tabBtn('history', `History${P.history && P.history.total ? ` <small>${P.history.total}</small>` : ''}`)}${tabBtn('account', 'Account')}</div>
        <section class="tab-panel" role="tabpanel">${panel}</section>`;
    }
    paintApp(`${topbarHTML()}<main class="page profile-page"><a class="back-link" href="/" data-act="goHome">← Back to games</a>${inner}</main>`);
  }

  /** Only people you are friends with show their status and connection on their page (it comes from your own friends list). */
  function friendLine(username) {
    const f = (S.friends || []).find((x) => String(x.username).toLowerCase() === String(username).toLowerCase());
    if (!f) return '';
    if (!f.online) return '<p class="pp-conn">Friend · offline</p>';
    const watch = f.playing && !S.guest ? `<button type="button" class="btn ghost small" data-act="spectateFriend" data-username="${esc(username)}">${ico('eye')} Spectate their table</button>` : '';
    return `<p class="pp-conn">Friend · ${f.playing ? 'Playing ' + esc((gameMeta(f.playing) || {}).name || f.playing) : 'Online'} · ${pingBadge(f.ping, { label: true })}</p>${watch}`;
  }

  /** Block / unblock and report for another registered player's page. Signed-in viewers only; the server resolves the username. */
  function playerActionsHTML(P, d) {
    // Unblock only for a block this viewer made; a block the other player made is theirs to lift.
    const blockBtn = d.blockedByMe
      ? '<button type="button" class="btn ghost small" data-act="playerUnblock">Unblock</button>'
      : `<button type="button" class="btn ghost small" data-act="playerBlock"${lockAttr('blocking')}>${ico('lock')} Block</button>`;
    const reportPart = P.reporting
      ? `<div class="report-menu" role="group" aria-label="Reason for report">${REPORT_REASONS.map(([k, l]) => `<button type="button" class="mod-btn" data-act="playerReportSend" data-reason="${k}">${l}</button>`).join('')}<button type="button" class="btn ghost small" data-act="playerReport" aria-expanded="true">Cancel</button></div>`
          : `<button type="button" class="btn ghost small" data-act="playerReport" aria-expanded="false"${lockAttr('reports')}>${ico('flag')} Report player</button>`;
    return `<div class="pp-actions">${blockBtn}${reportPart}</div>`;
  }

  function renderPlayerPage() {
    const P = S.player || { loading: true };
    let inner;
    if (P.loading) inner = skeletonPage('Loading profile…');
    else if (P.error) inner = errorBlock(P.error);
    else {
      const d = P.data;
      inner = `<header class="pp-head">${avatar({ name: d.displayName, avatar: d.avatar, hat: d.hat || undefined, outfit: d.outfit || undefined, move: d.move || undefined }, 'big')}<div class="pp-id"><h1>${esc(d.displayName)}</h1><p>@${esc(d.username)} · ${esc(joinedText(d.joinedAt))}</p>${d.blockedByMe ? '<p class="pp-blocked"><b>Blocked</b></p>' : friendLine(d.username)}</div></header>
        ${progressHTML(d.progress, false)}
        <div class="stat-grid"><div class="stat-tile"><span class="stat-v">${d.played}</span><span class="stat-l">Games played</span></div><div class="stat-tile good"><span class="stat-v">${d.wins}</span><span class="stat-l">Wins</span></div><div class="stat-tile"><span class="stat-v">${d.winRate === null ? '–' : d.winRate + '%'}</span><span class="stat-l">Win rate</span></div></div>
        ${!S.guest && S.username && S.username.toLowerCase() !== String(d.username).toLowerCase() ? playerActionsHTML(P, d) : ''}`;
    }
    paintApp(`${topbarHTML()}<main class="page profile-page"><a class="back-link" href="/" data-act="goHome">← Back to games</a>${inner}</main>`);
  }

  // ---- account deletion
  function openDeleteAccountDialog({ confirmed = false } = {}) { // confirmed: back from Google's page, which said who it is
    const viaGoogle = !confirmed && !!(S.profile && S.profile.data && S.profile.data.profile && S.profile.data.profile.hasPassword === false);
    openModal('Delete your account', `<form id="deleteForm" class="auth-form">
        <p class="hint" style="text-align:left;color:var(--ink)">This permanently deletes your account. It cannot be undone.</p>
        <ul class="plain-list">
          <li><b>Deleted:</b> your sign-in, your username and display name, your avatar, your sessions on every device and your recent tables.</li>
          <li><b>Kept:</b> the games you finished, so other players’ history and results stay correct. Your seat in them is shown as “Deleted player” and is no longer linked to you.</li>
        </ul>
        ${confirmed ? '<p class="hint" style="text-align:left;color:var(--ink)">Google confirmed that it is you. Press the button within five minutes.</p>' : viaGoogle
          ? `<p class="hint" style="text-align:left;color:var(--ink)">This account signs in with Google. Confirm with Google that it is you first.</p><div id="deleteGoogleBtn" class="google-slot"></div>`
          : `<label class="label" for="deletePw">Enter your password to confirm</label>
        <span class="pw-field"><input id="deletePw" type="password" required autocomplete="current-password" placeholder="Password"><button type="button" class="pw-show" data-pw-show aria-label="Show password">Show</button></span>`}
        <p id="deleteMsg" class="auth-msg" role="alert" hidden></p>
        <div class="row" style="justify-content:flex-end;gap:8px"><button type="button" class="btn ghost" data-modal-close>Cancel</button>${viaGoogle ? '' : '<button type="submit" class="btn danger">Delete my account</button>'}</div>
      </form>`, (o) => {
      const finishDeletion = () => {
        closeModal();
        S.signedOutIntentionally = true;
        clearClientSession();
        for (const k of ['ct_name', 'ct_username', 'ct_avatar']) store.remove(k);
        S.invites = null; S.name = ''; S.username = ''; S.named = false; S.avatar = ''; S.hat = null; S.outfit = null; S.move = null; S.cheer = null; S.shop = { data: null, loading: false, error: '', busy: '' }; S.profile = null; S.recentTables = [];
        S.ready = false; S.room = null; S.view = null; S.page = 'home';
        try { history.replaceState(null, '', location.pathname); } catch { /* ignore */ }
        loadSnapshot();
        toast('Your account has been deleted.');
      };
      if (viaGoogle && window.TvGoogle) {
        const target = o.querySelector('#deleteGoogleBtn');
        const msg = o.querySelector('#deleteMsg');
        window.TvGoogle.browserAvailable().then((own) => {
          if (!target.isConnected) return;
          if (own) { target.innerHTML = window.TvGoogle.buttonHTML('Confirm with Google'); target.querySelector('button').addEventListener('click', () => beginBrowserGoogle('delete')); return; }
          window.TvGoogle.mount(target, async (credential) => {
          try {
            await withBusy('Deleting your account…', () => postJson('/api/me/delete-account', { credential }));
            finishDeletion();
          } catch (err) { msg.textContent = err.message || 'Could not delete the account.'; msg.hidden = false; }
        }, () => { msg.textContent = 'Google could not be loaded. Try again later.'; msg.hidden = false; }, { forDelete: true });
        });
      }
      o.addEventListener('submit', async (e) => {
        if (e.target.id !== 'deleteForm') return;
        e.preventDefault();
        const msg = o.querySelector('#deleteMsg');
        const btn = e.target.querySelector('button[type=submit]');
        if (!btn) return; // Google accounts confirm with Google's button instead
        btn.disabled = true;
        try {
          const proof = confirmed ? { google: true } : { password: o.querySelector('#deletePw').value };
          await withBusy('Deleting your account…', () => postJson('/api/me/delete-account', proof));
          finishDeletion();
        } catch (err) {
          msg.textContent = err.message || 'Could not delete the account.';
          msg.hidden = false;
          btn.disabled = false;
        }
      });
    });
  }

  // ------------------------------------------------------------ top bar, account menu and its dialogs
  // Release history lives in public/whats-new-data.js. The home page shows the newest release's first three items.
  const RELEASES = Array.isArray(window.TV_RELEASES) ? window.TV_RELEASES : [];
  const WHATS_NEW_VERSION = RELEASES.length ? RELEASES[0].date : '';
  const challenge = window.TVChallenge({ S, esc });
  const invites = window.TVInvites({ S, esc, origin: location.origin });
  const together = window.TVTogether({ S, esc, gameMark: (g) => gameMark(g) });
  const plans = window.TVPlans({ S, esc, gameMeta, store });
  const HU = window.TVHomeUI({ S, esc, gameMeta, pingBadge, pendingSocial: () => pendingSocial(), challenge, invites, plans });
  const { socialHTML, inviteFriendsHTML, friendsStripHTML, friendsPageHTML, bellHTML, comingSoonHTML } = HU;
  /** Friend requests + table invitations waiting for an answer (drives the menu badge and the home strip). */
  const pendingSocial = () => S.friendRequests.incoming.length + S.invitations.incoming.length + ((S.challenge && S.challenge.invites) || []).length;
  const hasNewNews = () => S.wnSeen !== WHATS_NEW_VERSION;

  function topbarHTML() {
    const brand = `<a class="v2-brand" href="/" aria-label="Tableverse home">${BRAND}</a>`;
    if (S.guest && S.signingIn) {
      const who = S.named && S.name ? S.name : 'Player';
      return `<nav class="v2-top" aria-label="Main">${brand}<div class="v2-right"><span class="v2-pill v2-me tb-signing" role="status" aria-live="polite" aria-atomic="true"><span class="sr-only">Signing in as ${esc(who)}</span>${avatar({ name: who, avatar: S.avatar })}${HOP}</span></div></nav>`;
    }
    if (S.guest) {
      return `<nav class="v2-top v2-top-guest" aria-label="Main">${brand}<div class="v2-right"><button type="button" class="v2-btn alt small" data-act="openFeedback">Feedback</button><button type="button" class="v2-btn alt small" data-act="showLogin">Log in</button><button type="button" class="v2-btn small" data-act="showRegister">Sign up</button></div></nav>`;
    }
    const name = S.named ? S.name : 'Player';
    const av = avatar({ id: S.id, name, avatar: S.avatar });
    const item = (act, icon, label, extra = '', cls = '') => `<button type="button" role="menuitem" class="menu-item ${cls}" data-act="${act}"><span class="mi-ico" aria-hidden="true">${icon}</span><span class="mi-label">${label}</span>${extra}</button>`;
    const menu = S.menuOpen ? `<div class="menu" role="menu" aria-label="Account">
        <div class="menu-head">${av}<div class="menu-who"><b>${esc(name)}</b>${S.username ? `<small>@${esc(S.username)}</small>` : ''}${S.today ? `<small class="goal">${ico('target')} ${S.today.done ? 'Daily goal done' : `Today: ${Number(S.today.games)} of ${Number(S.today.goal)} games`}</small>` : ''}</div></div>
        ${item('openProfilePage', ico('user'), 'Profile and history')}
        ${item('openCharacter', ico('sparkle'), 'Your character')}
        ${S.isGuest ? '' : item('openAccountTab', ico('lock'), 'Account and sign-in')}
        ${item('openSettings', ico('gear'), 'Settings')}
        ${S.isGuest ? '' : item('openInvite', ico('users'), 'Invite a friend', S.invites && S.invites.rules && S.invites.paid < S.invites.rules.max ? `<span class="mi-coins">${Number(S.invites.rules.coins)} coins</span>` : '')}
        ${item('openWhatsNew', ico('history'), 'What’s new', hasNewNews() ? '<span class="mi-new">New</span>' : '')}
        ${item('openFeedback', ico('feedback'), 'Send feedback')}
        ${S.isStaff ? item('openAdmin', ico('tools'), 'Admin console') : ''}
        <div class="menu-sep" role="separator"></div>
        ${item('logout', ico('logout'), 'Log out')}
      </div>` : '';
    const tab = (act, label, on) => `<button type="button" data-act="${act}"${on ? ' aria-current="page"' : ''}>${label}</button>`;
    const tabs = `<div class="v2-nav" role="group" aria-label="Sections">${tab('goHome', 'Home', S.page !== 'friends' && S.page !== 'profile' && S.page !== 'wardrobe' && S.page !== 'leaders' && S.page !== 'games')}${tab('goGames', 'Games', S.page === 'games')}${tab('openFriendsPage', 'Friends', S.page === 'friends')}${tab('openLeadersPage', 'Leaders', S.page === 'leaders')}${tab('openWardrobePage', 'Shop', S.page === 'wardrobe')}</div>`;
    const PIECE = { goHome: 'home', goGames: 'die5', openFriendsPage: 'pawn-yel', openLeadersPage: 'trophy', openWardrobePage: 'coin' };
    const btab = (act, label, on) => `<button type="button" data-act="${act}"${on ? ' aria-current="page"' : ''}><img src="/pieces/${PIECE[act]}.webp" alt="" width="34" height="34"><span>${label}</span></button>`;
    const bottom = `<nav class="v2-bar" aria-label="Sections">${btab('goHome', 'Home', S.page !== 'friends' && S.page !== 'profile' && S.page !== 'wardrobe' && S.page !== 'leaders' && S.page !== 'games')}${btab('goGames', 'Games', S.page === 'games')}${btab('openFriendsPage', 'Friends', S.page === 'friends')}${btab('openLeadersPage', 'Leaders', S.page === 'leaders')}${btab('openWardrobePage', 'Shop', S.page === 'wardrobe')}</nav>`;
    return `<nav class="v2-top" aria-label="Main">${brand}${tabs}<div class="v2-right">${CardTable.chat.publicButton()}${bellHTML()}<div class="menu-wrap"><button type="button" class="v2-pill v2-me" data-act="toggleMenu" aria-haspopup="menu" aria-expanded="${S.menuOpen}" aria-label="Account menu for ${esc(name)}${S.account ? `, level ${Number(S.account.level)}` : ''}">${av}${S.account ? `<span class="v2-lv" title="Your overall level">Lv ${Number(S.account.level)}</span>` : ''}${hasNewNews() ? '<span class="tb-dot" aria-hidden="true"></span>' : ''}<span class="tb-caret" aria-hidden="true">${ico('caret')}</span></button>${menu}</div></div></nav>${bottom}`;
  }

  /**
   * Every game gets the same compact toolbar: chat, reactions, a "more" menu (sound, log, scores/chips/stats) and leave.
   * The games render their own buttons; this moves the secondary ones into the menu so one row fits any phone.
   */
  const MENU_SOUND = ['sound', 'tableMusic', 'tableLook'], MENU_SHARE = ['copyLink', 'shareTable'];
  function unifyToolbar() {
    const bar = $app.querySelector('.wz-top > .row, .ludo-tools');
    if (!bar || bar.dataset.kept) return; // kept: a game that changes its table in place (Falling Blocks) left this bar as it was
    const isLeave = (b) => Object.values(b.dataset).includes('leave');
    const leave = [...bar.querySelectorAll('button')].find(isLeave);
    const chat = bar.querySelector('.chat-btn');
    const emote = bar.querySelector('[data-act="emotes"]');
    // The voice roster, the microphone and speaker buttons and the spectators pill stay in the bar; only the game's own buttons go into the menu
    const extras = [...bar.querySelectorAll('button')].filter((b) => b !== leave && b !== chat && b !== emote && !b.closest('.vr-wrap') && !b.matches('.vc-mic, .vc-spk') && !b.classList.contains('watchers'));
    // How to play lives in the ⋯ menu for every game. A game that already has its own rules entry keeps it.
    const isRules = (b) => b.dataset.act === 'rules' || /rules|how to play/i.test(b.textContent || '');
    if (S.room && !extras.some(isRules)) {
      const rb = document.createElement('button');
      rb.type = 'button'; rb.className = 'btn ghost small'; rb.dataset.act = 'rules'; rb.dataset.game = S.room.gameId;
      rb.setAttribute('aria-label', 'How to play'); rb.innerHTML = `${ico('book')}<span>How to play</span>`;
      // Space on a focused button must not reach the document-level Space shortcuts (Silent Count plays a card on Space)
      rb.addEventListener('keydown', (e) => { if (e.code === 'Space') e.stopPropagation(); });
      extras.push(rb);
    }
    // The host of an open public table can post it to Public chat from a running game too (the lobby card has the same button)
    if (S.room && S.room.visibility === 'public' && S.room.hostId === S.id && !S.guest && !extras.some((b) => b.dataset.act === 'shareTable')) {
      const sb = document.createElement('button');
      sb.type = 'button'; sb.className = 'btn ghost small'; sb.dataset.act = 'shareTable'; sb.setAttribute('aria-label', 'Share this table to Public chat'); sb.innerHTML = `${ico('share')}<span>Share to Public chat</span>`;
      extras.push(sb);
    }
    // Go Fish has no log: it would show what other players asked for
    // A game with its own Log button (Resource Isles) keeps that one, so the menu shows one Log
    if (!bar.closest('.gf') && !extras.some((b) => b.dataset.act === 'activityLog' || /^\W*Log\s*$/.test((b.textContent || '').trim()))) {
      const log = document.createElement('button');
      log.type = 'button'; log.className = 'btn ghost small'; log.dataset.act = 'activityLog'; log.setAttribute('aria-label', 'Open game log'); log.innerHTML = `${ico('list')}<span>Log</span>`;
      extras.push(log);
    }
    // Music, the sound and look of this table, and the invite link are the same in every game
    const item = (act, icon, label, more = {}) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'btn ghost small'; b.dataset.act = act; b.innerHTML = `${ico(icon)}<span>${label}</span>`; for (const [k, v] of Object.entries(more)) b.setAttribute(k, v); b.addEventListener('keydown', (e) => { if (e.code === 'Space') e.stopPropagation(); }); return b; };
    if (S.room) {
      extras.push(item('tableMusic', 'note', CardTable.sound.music() ? 'Turn music off' : 'Turn music on'), item('tableLook', 'sliders', 'Sound and look'));
      if (!window.CardTable.soloGame()) extras.push(item('copyLink', 'link', 'Copy invite link'));
    }
    // One label and one order in every game: a game's own Rules button says How to play, and the items run in the same order
    // (the game's figures, How to play, the log, its settings; then sound, music and look; then sharing the table).
    extras.forEach((b) => {
      if (isRules(b)) b.dataset.toolbarRules = '';
      const said = (b.textContent || '').trim();
      if (said === 'Rules') { b.innerHTML = `${ico('book')}<span>How to play</span>`; b.setAttribute('aria-label', 'How to play'); }
      else if (!b.querySelector('svg')) { const pic = /^log$/i.test(said) ? 'list' : /^(scores|stats|chips|standings)$/i.test(said) ? 'trophy' : ''; if (pic) b.insertAdjacentHTML('afterbegin', ico(pic)); }
    });
    const menuRank = (b) => (/^(Scores|Stats|Chips)$/i.test((b.textContent || '').trim()) ? 0
      : b.dataset.act === 'rules' || /how to play/i.test(b.textContent || '') ? 1
      : b.dataset.act === 'activityLog' || /^\W*log$/i.test((b.textContent || '').trim()) ? 2 : MENU_SOUND.indexOf(b.dataset.act) >= 0 ? 5 + MENU_SOUND.indexOf(b.dataset.act) : MENU_SHARE.includes(b.dataset.act) ? 9 : 3);
    extras.sort((a, b) => menuRank(a) - menuRank(b)); // stable: equal ranks keep their order
    const wrap = document.createElement('div');
    wrap.className = 'tb-more-wrap';
    wrap.innerHTML = `<button type="button" class="btn ghost small tb-more-btn" data-act="toggleTools" aria-haspopup="true" aria-expanded="${!!S.toolsOpen}" aria-label="More options">${ico('more')}</button><div class="tb-pop" role="group" aria-label="More options" ${S.toolsOpen ? '' : 'hidden'}></div>`;
    const pop = wrap.querySelector('.tb-pop');
    let group = null;
    for (const b of extras) {
      const g = MENU_SHARE.includes(b.dataset.act) ? 2 : MENU_SOUND.includes(b.dataset.act) ? 1 : 0;
      if (group !== null && g !== group) pop.appendChild(document.createElement('hr'));
      group = g; pop.appendChild(b);
    }
    const vc = document.createElement('span'); vc.innerHTML = voiceButtonsHTML(); // microphone and speaker
    const bell = document.createElement('span'); bell.innerHTML = S.guest || !pendingSocial() ? '' : bellHTML(); // friend requests and invitations waiting
    bar.replaceChildren(...[chat, emote, ...bell.children, ...vc.children, wrap, leave].filter(Boolean)); // chat, reactions, voice, ⋯, then leave as the last button
    placeVoiceRoster(); // the roster button sits in front of ⋯ (the bar was just rebuilt without it)
  }
  // A game can redraw its own page between full renders (a timer that turns cards back, a click that shows a move at once).
  // Those redraws leave the bar as the game drew it, without the ⋯ menu, voice and the shared order. Whenever the bar turns
  // up without its menu it is tidied again. unifyToolbar leaves a menu behind, so this does not repeat itself.
  let toolbarWatch = null;
  function watchToolbar() {
    if (toolbarWatch || typeof MutationObserver === 'undefined') return;
    toolbarWatch = new MutationObserver(() => {
      const bar = $app.querySelector('.wz-top > .row, .ludo-tools');
      if (bar && !bar.querySelector(':scope > .tb-more-wrap')) {
        unifyToolbar();
        // the game's redraw took its Game settings item with the old menu; put it back once (never twice)
        if (!$app.querySelector('.gs-chip')) addSettingsChip();
      }
    });
    toolbarWatch.observe($app, { childList: true, subtree: true });
  }
  function setTools(open) {
    S.toolsOpen = open;
    const btn = $app.querySelector('.tb-more-btn'); const pop = $app.querySelector('.tb-pop');
    if (btn) btn.setAttribute('aria-expanded', String(open));
    if (pop) pop.hidden = !open;
  }

  function closeMenu() {
    if (!S.menuOpen) return false;
    S.menuOpen = false;
    render();
    return true;
  }

  const modalActions = {
    previewBuy: (el) => { const item = el.dataset.item; closeModal(); actions.shopBuy({ dataset: { item } }); },
    versionHistory: () => openVersionHistoryDialog(),
    welcomeStart: () => closeModal(),
    pushOn: async (el, o) => {
      el.disabled = true; await turnNotify(true);
      if (!o.isConnected) return;
      const slot = o.querySelector('[data-push-slot]');
      if (S.notify && S.notify.on) { slot.innerHTML = '<p class="push-done" role="status" tabindex="-1">Notifications are on.</p>'; slot.firstChild.focus({ preventScroll: true }); } else if (plans.canAsk()) { el.disabled = false; el.focus({ preventScroll: true }); } else slot.innerHTML = ''; // blocked: the message has said where to allow them
    },
    cardAdd: () => { const p = S.card && S.card.last; if (p && p.username) cardAction('/api/me/friend-requests', { username: p.username }, 'Friend request sent.', 'Sending request…'); },
    cardCancel: () => { const r = relationTo(S.card && S.card.last); if (r.request) cardAction('/api/me/friend-requests/cancel', { requestId: r.request.id }, undefined, 'Cancelling…'); },
    cardAccept: () => { const r = relationTo(S.card && S.card.last); if (r.request) cardAction('/api/me/friend-requests/accept', { requestId: r.request.id }, 'Friend request accepted.', 'Accepting…'); },
    cardDecline: () => { const r = relationTo(S.card && S.card.last); if (r.request) cardAction('/api/me/friend-requests/decline', { requestId: r.request.id }, undefined, 'Declining…'); },
    cardRemove: () => { const r = relationTo(S.card && S.card.last); if (!r.friend) return; openModal('Remove friend', '<p class="hint">Remove this friend? Any pending invitations between you will also be revoked.</p><div class="row" style="margin-top:12px;gap:10px"><button type="button" class="btn ghost small" data-modal-close>Cancel</button><button type="button" class="btn danger" data-modal-act="cardRemoveConfirm">Remove friend</button></div>'); },
    cardRemoveConfirm: () => { const r = relationTo(S.card && S.card.last); closeModal(); if (r.friend) cardAction('/api/me/friends/remove', { friendId: r.friend.id }, 'Friend removed.', 'Removing friend…'); },
    removeFriendConfirm: () => { const id = S.pendingFriendRemovalId; S.pendingFriendRemovalId = null; closeModal(); if (id) socialPost('/api/me/friends/remove', { friendId: id }, 'Friend removed.', 'Removing friend…'); },
    leaveGameConfirm: () => { closeModal(); leaveNow(); },
    cardMute: () => { const p = S.card && S.card.last; if (!p) return; if (muted.has(p.id)) muted.delete(p.id); else muted.add(p.id); saveMuted(); drawChat(); drawCard(); },
    cardEditMe: () => { closeModal(); openEditProfileDialog(); },
    // Opening a profile is a page, and the app only shows a page when no table is open. From a table, confirm first:
    // leaving the table is what makes room for the profile.
    cardProfile: () => {
      const p = S.card && S.card.last;
      if (!p || !p.username) return;
      if (!S.room) { closeModal(); openPage('player', p.username); return; }
      // Only a seated player in a running game has a seat a bot takes; in the lobby, after a game, or spectating, opening the profile just leaves the table.
      const seatedInGame = S.room.status === 'playing' && !isSpectator();
      const leaveText = seatedInGame ? 'This leaves the game: a bot takes your seat, and you can take your seat back from the home screen. You have 2 minutes away in total: the clock pauses while you are back in the game.' + (otherHumansPlaying() ? leaveConsequence() : '') : 'This leaves the table.';
      openModal(seatedInGame ? 'Leave game' : 'Leave table', `<p class="hint">Open ${esc(p.name)}’s profile? ${leaveText}</p><div class="row" style="margin-top:12px;gap:10px"><button type="button" class="btn ghost small" data-modal-close>Stay</button><button type="button" class="btn small" data-modal-act="cardProfileConfirm">View profile</button></div>`);
    },
    cardProfileConfirm: () => {
      const p = S.card && S.card.last;
      closeModal();
      if (!p || !p.username) return;
      // Without a live connection nothing is sent, so nothing would open the page later: do not keep the navigation for a
      // later, unrelated leave. The player can try again once connected.
      if (!(ws && ws.readyState === 1)) { toast('Connection lost. Reconnect, then open the profile again.'); return; }
      // The page opens when the server confirms the leave ('left'); opening it now would be undone by that message.
      S.pendingPage = { page: 'player', arg: p.username };
      leaveNow();
    },
    // Blocking is account-level and works the same from a table as from chat: the blocked person is hidden from table
    // chat and table voice in both directions. The block itself is sent to the server by the player's id.
    // Reporting a player is a reason menu on the card; the server checks the account and keeps one report per reporter and player.
    // Redrawing the card replaces the focused button, so focus moves on purpose: to the first reason when the menu opens,
    // and back to Report when it closes (Cancel) or a report is sent.
    cardReport: () => {
      if (!S.card) return;
      S.card.reporting = !S.card.reporting;
      drawCard();
      const target = S.card.reporting ? '#modal-overlay .report-menu .mod-btn' : '#modal-overlay [data-modal-act="cardReport"]';
      const el = document.querySelector(target);
      if (el) el.focus();
    },
    cardReportSend: (el) => {
      const C = S.card;
      if (!C || !C.last || !C.last.id || !el.dataset.reason) return;
      send({ t: 'reportPlayer', id: C.last.id, reason: el.dataset.reason });
      C.reporting = false;
      drawCard(); // the server's notice confirms the report
      const again = document.querySelector('#modal-overlay [data-modal-act="cardReport"]');
      if (again) again.focus();
    },
    cardBlock: () => {
      const p = S.card && S.card.last;
      if (!p || p.bot || !p.id || p.id === S.id) return;
      if (!(ws && ws.readyState === 1)) { toast('Connection lost. Reconnect, then try again.'); return; } // send() would drop it
      send({ t: 'block', id: p.id });
      closeModal();
    },
    cardUnblock: () => {
      const p = S.card && S.card.last;
      if (!p || p.bot || !p.id || p.id === S.id || !S.card.profile) return;
      if (!(ws && ws.readyState === 1)) { toast('Connection lost. Reconnect, then try again.'); return; }
      send({ t: 'unblock', id: p.id }); // closes like Block: the server's notice says whether it went through
      closeModal();
    },
      makeHostConfirm: () => { closeModal(); if (S.pendingModalTarget) { const id = S.pendingModalTarget; S.pendingModalTarget = null; send({ t: 'makeHost', id }); } },
      kickPlayerConfirm: () => { closeModal(); if (S.pendingModalTarget) { const id = S.pendingModalTarget; S.pendingModalTarget = null; send({ t: 'kick', id }); } },
  };
  // an optional one-shot hook that runs when the dialog closes (used to return focus to the control that opened it)
  let modalOnClose = null;
  function closeModal() {
    const o = document.getElementById('modal-overlay');
    if (o) o.remove();
    const done = modalOnClose; modalOnClose = null;
    if (done) done();
  }
  function openModal(title, bodyHTML, onMount) {
    closeModal();
    const o = document.createElement('div');
    o.id = 'modal-overlay';
    o.className = 'overlay';
    o.innerHTML = `<div class="sheet modal-sheet" role="dialog" aria-modal="true" aria-label="${esc(title)}"><div class="row modal-head"><h2>${esc(title)}</h2><button type="button" class="btn ghost small" data-modal-close aria-label="Close">✕</button></div><div class="modal-body">${bodyHTML}</div></div>`;
    o.addEventListener('click', (e) => {
      if (e.target === o || e.target.closest('[data-modal-close]')) return closeModal();
      const el = e.target.closest('[data-modal-act]');
      if (el && !el.disabled && Object.hasOwn(modalActions, el.dataset.modalAct)) modalActions[el.dataset.modalAct](el, o);
    });
    document.body.appendChild(o);
    const first = o.querySelector('input, button:not([data-modal-close])');
    if (first && !matchMedia('(pointer: coarse)').matches) first.focus();
    if (onMount) onMount(o);
  }

  /** Edit name and avatar. The name is saved over HTTP (validated on the server); the avatar goes through the table socket as before. */
  /**
   * Change the profile picture. Signed-in players save it on their account (validated by the server, which also updates
   * the table they are sitting at); guests only have it for this session, so it goes over the socket as before.
   * The old picture comes back if the server refuses, so the screen never shows something that was not saved.
   */
  /** The character for an avatar id, falling back to the id itself if the character set is not loaded. */
  function avatarFace(id, hat, outfit, move) {
    return window.TvAvatars ? window.TvAvatars.svg(id, '', hat, outfit, move) : esc(id);
  }

  async function changeAvatar(next) {
    if (!next || next === S.avatar) return;
    const previous = S.avatar;
    S.avatar = next;
    store.set('ct_avatar', next);
    render();
    if (S.guest) { send({ t: 'setName', name: S.name || undefined, avatar: next }); return; }
    try {
      const out = await withBusy('Saving your picture…', () => postJson('/api/me/avatar', { avatar: next }));
      S.avatar = out.avatar;
      store.set('ct_avatar', out.avatar);
      if (S.profile && S.profile.data) S.profile.data.profile.avatar = out.avatar;
      toast('Profile picture saved');
    } catch (err) {
      S.avatar = previous;
      store.set('ct_avatar', previous || '');
      toast(err.message || 'Could not save the profile picture. Try again.');
    }
    render();
  }

  /** Optional country, chosen by the player and visible only to them and to the site's staff. Names come from the browser in the player's language. */
  function countryForm() {
    const codes = (window.TvCountries && window.TvCountries.CODES) || [];
    let names = null;
    try { names = new Intl.DisplayNames([navigator.language || 'en'], { type: 'region' }); } catch { names = null; }
    const label = (c) => { try { return (names && names.of(c)) || c; } catch { return c; } };
    const loaded = S.country !== undefined;
    const cur = S.country || '';
    const opts = codes.map((c) => ({ c, n: label(c) })).sort((x, y) => x.n.localeCompare(y.n)).map((o) => `<option value="${o.c}" ${o.c === cur ? 'selected' : ''}>${esc(o.n)}</option>`).join('');
    return `<form id="countryForm" class="auth-form" style="margin-top:10px">
          <label class="label" for="profileCountry">Country (optional)</label>
          <select id="profileCountry" ${loaded ? '' : 'disabled'}><option value="">${loaded ? 'Not set' : 'Loading…'}</option>${opts}</select>
          <small class="hint" style="text-align:left">Only you and the site's staff can see this. It helps us see where players come from.</small>
          <p id="countryMsg" class="auth-msg" role="alert" hidden></p>
          <button class="btn" type="submit" ${loaded ? '' : 'disabled'}>Save country</button>
        </form>`;
  }

  function openEditProfileDialog() {
    const body = () => {
      const name = S.named ? S.name : '';
      const picks = S.avatars.map((a) => `<button type="button" class="av-pick ${a === S.avatar ? 'on' : ''}" data-modal-act="pickAvatar" data-a="${esc(a)}" aria-label="${esc(window.TvAvatars ? window.TvAvatars.nameOf(a) : a)}" aria-pressed="${a === S.avatar}">${avatarFace(a)}</button>`).join('');
      return `<form id="nameForm" class="auth-form">
          <label class="label" for="profileName">Display name</label>
          <input id="profileName" type="text" minlength="2" maxlength="20" required autocomplete="nickname" value="${esc(name)}">
          <small class="hint" style="text-align:left">2 to 20 characters. Other players at your tables see this name.</small>
          <p id="nameMsg" class="auth-msg" role="alert" hidden></p>
          <button class="btn" type="submit">Save name</button>
        </form>
        <span class="label" style="margin-top:6px">Avatar</span>
        <div class="av-picks">${picks}</div>
        ${S.guest ? '' : countryForm()}`;
    };
    openModal('Edit profile', body(), (o) => {
      modalActions.pickAvatar = async (el) => {
        await changeAvatar(el.dataset.a);
        const keep = o.querySelector('#profileName').value;
        const keepCountry = o.querySelector('#profileCountry');
        const pickedCountry = keepCountry && !keepCountry.disabled ? keepCountry.value : null;
        window.TvPatch(o.querySelector('.modal-body'), body());
        o.querySelector('#profileName').value = keep;
        const again = o.querySelector('#profileCountry');
        if (again && pickedCountry !== null) again.value = pickedCountry;
      };
      if (!S.guest && S.country === undefined) {
        const mineGen = sessionGen;
        getJson('/api/me/profile', { quiet: true }).then((me) => {
          if (mineGen !== sessionGen) return; // another account signed in meanwhile
          S.country = (me && me.profile && me.profile.country) || '';
          const sel = o.querySelector('#profileCountry');
          if (!sel || !sel.disabled) return; // closed, or already usable
          const name = o.querySelector('#profileName').value;
          window.TvPatch(o.querySelector('.modal-body'), body());
          o.querySelector('#profileName').value = name;
        }).catch(() => { const m = o.querySelector('#countryMsg'); if (m) { m.textContent = 'Could not load your country. Close this window and try again.'; m.hidden = false; } });
      }
      o.addEventListener('submit', async (e) => {
        if (e.target.id === 'countryForm') {
          e.preventDefault();
          const cmsg = o.querySelector('#countryMsg');
          const cbtn = e.target.querySelector('button[type=submit]');
          cbtn.disabled = true;
          try {
            const mineGen = sessionGen;
            const out = await withBusy('Saving your country…', () => postJson('/api/me/country', { country: o.querySelector('#profileCountry').value }));
            if (mineGen !== sessionGen) return; // another account signed in meanwhile: this answer is not theirs
            S.country = out.country || '';
            if (S.profile && S.profile.data && S.profile.data.profile) S.profile.data.profile.country = out.country;
            cmsg.textContent = out.country ? 'Country saved.' : 'Country cleared.';
            cmsg.hidden = false;
          } catch (err) {
            cmsg.textContent = err.message || 'Could not save the country.';
            cmsg.hidden = false;
          }
          cbtn.disabled = false;
          return;
        }
        if (e.target.id !== 'nameForm') return;
        e.preventDefault();
        const msg = o.querySelector('#nameMsg');
        const btn = e.target.querySelector('button[type=submit]');
        btn.disabled = true;
        try {
          const newName = o.querySelector('#profileName').value;
          const out = await withBusy('Saving your name…', () => postJson('/api/me/display-name', { displayName: newName }));
          S.name = out.displayName; S.named = true;
          store.set('ct_name', S.name);
          if (S.profile && S.profile.data) S.profile.data.profile.displayName = S.name;
          closeModal();
          toast('Name saved');
          render();
        } catch (err) {
          msg.textContent = err.message || 'Could not save the name.';
          msg.hidden = false;
          btn.disabled = false;
        }
      });
    });
  }

  /** What a control is, for finding its replacement after a redraw: tag, action, label and text. */
  const focusSignature = (el) => `${el.tagName}|${el.getAttribute('data-act') || ''}|${el.getAttribute('aria-label') || ''}|${(el.textContent || '').trim().slice(0, 40)}`;

  function confirmPlan(title, text, yes) {
    modalActions.confirmPlanYes = () => { closeModal(); yes(); };
    openModal(title, `<p class="hint" style="text-align:left">${esc(text)}</p><div class="row" style="gap:10px;margin-top:14px"><button type="button" class="btn danger" data-modal-act="confirmPlanYes">Call it off</button><button type="button" class="btn ghost" data-modal-close>Keep it</button></div>`);
  }

  /** Settings: the choices a player makes for this device, and the list of recent tables. Account security and deletion stay on the profile's Account tab. */
  /** What this account owns and can swap in the middle of a game: one row a kind, the free one first. The Shop's own list decides. */
  const WORN_ROWS = [['move', 'moves', 'Your move', 'Standing still'], ['back', 'backs', 'Card back', 'Tableverse blue'], ['dice', 'dice', 'Dice', 'White dice'], ['pawn', 'pawns', 'Pawns', 'Classic pawns'], ['top', 'tops', 'Tabletop', 'Beech']];
  function wornRowsHTML() {
    const d = S.shop.data; if (S.isGuest || !d) return '';
    const short = (id) => esc(id ? id.slice(id.indexOf('-') + 1) : '');
    const art = { move: (id) => avatarFace(S.avatar, S.hat || undefined, S.outfit || undefined, id || undefined), back: (id) => `<span class="wd-back" data-back="${short(id)}"></span>`, dice: (id) => `<span class="wd-dice" data-dice="${short(id)}"><i></i></span>`, pawn: (id) => `<span class="wd-pawns" data-pawn="${short(id)}"><i></i></span>`, top: (id) => `<span class="wd-top" data-top="${short(id)}"></span>` };
    return WORN_ROWS.map(([kind, list, title, plain]) => {
      const own = (d[list] || []).filter((i) => i.owned), worn = (d.wear || {})[kind] || '';
      if (!own.length) return '';
      return `<div class="set-worn" role="group" aria-label="${title}"><b>${title}</b><div>${[{ id: '', name: plain }, ...own].map((i) => `<button type="button" data-modal-act="wearHere" data-kind="${kind}" data-item="${esc(i.id)}" aria-pressed="${worn === i.id}" ${S.shop.busy ? 'disabled' : ''}><span class="sw-art" aria-hidden="true">${art[kind](i.id)}</span>${esc(i.name)}</button>`).join('')}</div></div>`;
    }).join('');
  }
  /** Settings, or with { table: true } the part of them that makes sense in the middle of a game: sound first, then the look, and nothing that leaves the table. */
  function openSettingsDialog({ table = false } = {}) {
    plans.setTest('');
    const appearance = () => `<div class="setting-row colours-row"><div><b>Table theme</b><small>Changes the colours everywhere. Baize, Sky and Butter are free; ${table ? 'the others you own are here too.' : 'buy the others in the Shop with coins.'}</small></div><span class="palette-grid" role="group" aria-label="Table themes">${PALETTES.filter(([id]) => colourOpen(id) || (!table && !(Date.now() < Date.parse(ARRIVES[id])))).map(([id, label, bg, pri]) => `${colourOpen(id) ? `<button type="button" class="palette-btn" aria-pressed="${themeMode() === id}" data-modal-act="setTheme" data-theme="${id}"><span class="palette-sw" style="--a:${bg};--b:${pri}" aria-hidden="true"></span>${label}</button>` : `<button type="button" class="palette-btn locked" data-modal-act="openShop" data-theme="${id}" aria-label="${label}, locked. Try it in the Shop."><span class="palette-sw" style="--a:${bg};--b:${pri}" aria-hidden="true"></span>${label}<small class="palette-lock">Try in the Shop</small></button>`}`).join('')}</span></div>`;
    const buzz = () => (navigator.vibrate ? `<div class="setting-row"><div><b>Buzz on your turn</b><small>A short vibration when it is your turn. Saved on this device.</small></div><button type="button" class="btn ${buzzOn() ? '' : 'ghost'} small" data-modal-act="toggleBuzz" aria-pressed="${buzzOn()}">${buzzOn() ? 'On' : 'Off'}</button></div>` : '');
    const soundRows = () => `<h3 class="set-h">Sound and music</h3>
      <div class="setting-row"><div><b>Sound effects</b><small>Card sounds, turn alerts, taps and fanfares. Saved on this device.</small></div><button type="button" class="btn ${CardTable.sound.isMuted() ? 'ghost' : ''} small" data-modal-act="toggleSound" aria-pressed="${!CardTable.sound.isMuted()}">${CardTable.sound.isMuted() ? 'Off' : 'On'}</button></div>
      <div class="setting-row"><div><b>Volume</b><small>How loud the sound effects are. Saved on this device.</small></div><input type="range" min="0" max="100" step="5" value="${CardTable.sound.volume()}" data-volume aria-label="Sound effects volume" style="width:150px"></div>
      <div class="setting-row"><div><b>Music</b><small>Quiet wooden bars while you play. It rests while you talk in voice chat or leave the page.</small></div><button type="button" class="btn ${CardTable.sound.music() ? '' : 'ghost'} small" data-modal-act="toggleMusic" aria-pressed="${CardTable.sound.music() > 0}">${CardTable.sound.music() ? 'On' : 'Off'}</button></div>
      ${CardTable.sound.music() ? `<div class="setting-row"><div><b>Music volume</b><small>${CardTable.sound.isMuted() ? 'Sound is off, so the music is silent too.' : 'Set on its own, apart from the sound effects.'}</small></div><input type="range" min="5" max="100" step="5" value="${CardTable.sound.music()}" data-music-volume aria-label="Music volume" style="width:150px"></div>` : ''}
      ${buzz()}`;
    const body = () => table ? `${soundRows()}<h3 class="set-h">Your look</h3>${wornRowsHTML()}${appearance()}` : `${soundRows()}
      ${plans.settingsHTML() ? `<h3 class="set-h">Notifications</h3>${plans.settingsHTML()}` : ''}
      <h3 class="set-h">Look</h3>${appearance()}
      <h3 class="set-h">Your account</h3>
      ${S.isGuest ? '' : `<div class="setting-row"><div><b>Sign-in, privacy and blocked players</b><small>Email, password, Google, your devices, your public profile, blocked players and deleting your account.</small></div><button type="button" class="btn ghost small" data-modal-act="openAccount">Open</button></div>`}
      <div class="setting-row"><div><b>Recent tables</b><small>${S.recentTables.length ? `${S.recentTables.length} still open, that you sat at or watched.` : 'Tables you sit at or watch show here while they stay open. A table closes when everyone leaves.'} Clearing removes them from this list; a table you sit at again is added back.</small></div><button type="button" class="btn ghost small" data-modal-act="clearRecent" ${S.recentTables.length ? '' : 'disabled'}>Clear</button></div>`;
    openModal(table ? 'Sound and look' : 'Settings', body(), (o) => {
      o.addEventListener('input', (e) => { if (e.target.matches && e.target.matches('[data-volume]')) CardTable.sound.setVolume(e.target.value); if (e.target.matches && e.target.matches('[data-music-volume]')) CardTable.sound.setMusic(e.target.value); });
      // a redraw replaces the buttons; keep focus on the replacement of the button the player used (keyboard users keep their place)
      const redraw = (used) => {
        const key = (b) => `${b.dataset.modalAct}:${b.dataset.theme || b.dataset.skin || ''}:${b.dataset.kind || ''}:${b.dataset.item || ''}`;
        const k = used && used.dataset ? key(used) : '';
        // move focus only if the player is still in this dialog (or nowhere): a busy wait can end after they moved elsewhere
        const active = document.activeElement;
        const keepFocus = !active || active === document.body || o.contains(active);
        const slid = ['[data-volume]', '[data-music-volume]'].find((q) => active && active.matches && active.matches(q));
        window.TvPatch(o.querySelector('.modal-body'), body());
        if (!keepFocus) return;
        if (slid) { const slider = o.querySelector(slid); if (slider) { slider.focus(); return; } }
        const again = k && [...o.querySelectorAll('[data-modal-act]')].find((b) => key(b) === k && !b.disabled);
        if (again) again.focus();
        else { const close = o.querySelector('[data-modal-close]'); if (close) close.focus(); } // e.g. Clear disables itself once the list is empty
      };
      modalActions.setTheme = (el) => {
        const id = el.dataset.theme;
        if (!colourOpen(id)) return;
        chooseTheme(id);
        // a signed-in account remembers the choice: a bought colour is worn, a free one takes the bought colour off (the server checks ownership)
        if (!S.isGuest) { const gen = sessionGen, shop = S.shop, want = FREE_COLOURS.includes(id) ? null : 'colour-' + id; saveColour(want).then(() => { if (gen === sessionGen && S.shop === shop && shop.data && shop.data.wear) shop.data.wear.colour = want; }).catch(() => { /* kept on this device anyway */ }); }
        redraw(el);
      };
      settingsRedraw = redraw;
      loadNotify().then(() => { if (o.isConnected && S.notify) redraw(null); });
      modalActions.notifyOn = modalActions.notifyOff = async (el) => { const on = el.dataset.modalAct === 'notifyOn'; el.disabled = true; await turnNotify(on); if (o.isConnected) { redraw(el); const b = o.querySelector(`[data-modal-act="${S.notify && S.notify.on ? 'notifyOff' : 'notifyOn'}"]`); if (b) b.focus(); } };
      modalActions.notifyKind = async (el) => {
        const kind = el.dataset.kind, n = S.notify; if (!n) return;
        try { n.prefs = (await postJson('/api/me/notify/prefs', { kind, on: !n.prefs[kind] })).prefs; } catch (err) { toast(err.message || 'Could not save that. Try again.'); }
        if (o.isConnected) redraw(el);
      };
      modalActions.openAccount = () => { closeModal(); openAccountTab(); };
      modalActions.notifyTest = async (el) => { el.disabled = true; plans.setTest(await testNotify()); if (o.isConnected) redraw(el); };
      modalActions.toggleMusic = (el) => { CardTable.sound.setMusic(CardTable.sound.music() ? 0 : 50); redraw(el); };
      modalActions.toggleSound = (el) => { CardTable.sound.toggle(); redraw(el); };
      modalActions.toggleBuzz = (el) => { store.set('ct_buzz', buzzOn() ? '0' : '1'); if (buzzOn()) { try { navigator.vibrate(70); } catch { /* ignore */ } } redraw(el); };
      modalActions.wearHere = async (el) => { await shopCall('/api/me/shop/equip', { kind: el.dataset.kind, id: el.dataset.item || null }, 'wear', ''); if (S.shop.error) toast(S.shop.error); if (o.isConnected) redraw(el); };
      if (table && !S.isGuest && !S.shop.data) loadShop().then(() => { if (o.isConnected) redraw(null); });
      modalActions.openShop = (el) => { closeModal(); S.menuOpen = false; const id = el && el.dataset.theme; if (id) { S.shop.trying = { colour: 'colour-' + id }; S.shop.tried = 'colour-' + id; } openPage('wardrobe'); }; // a locked theme opens the Shop already trying it
      modalActions.clearRecent = async (el) => {
        try {
          await withBusy('Clearing…', () => postJson('/api/me/recent/clear', {}));
          S.recentTables = []; redraw(el);
          // the player may have moved to a control outside Settings while this waited: the home redraw must not drop their place
          const outside = document.activeElement;
          const sig = outside && outside !== document.body && !o.contains(outside) ? focusSignature(outside) : '';
          render();
          if (sig) { const again = [...document.querySelectorAll(outside.tagName)].find((b) => focusSignature(b) === sig && !b.disabled); if (again) again.focus({ preventScroll: true }); }
        } catch (err) { toast(err.message || 'Could not clear recent tables. Try again.'); }
      };
    });
  }

  /** One item of a release: its icon, title and text. */
  /** The games a release note names in its title, so that it can show their pieces. */
  const notedGames = (w) => (S.games || []).filter((g) => new RegExp(`(^|\\W)${g.name.replace(/[^\w ]/g, '.')}(\\W|$)`, 'i').test(w.title)).sort((a, b) => w.title.indexOf(a.name) - w.title.indexOf(b.name));
  /** The newest item, as a poster with the pieces of its games. */
  const releaseLeadHTML = (w) => { const list = notedGames(w).slice(0, 3); return list.length ? `<div class="wn-lead"><div class="wn-art" aria-hidden="true">${list.map((g) => gameMark(g)).join('')}</div><b>${esc(w.title)}</b><p>${esc(w.text)}</p></div>` : ''; };
  const releaseItemHTML = (w) => `<li>${notedGames(w).length ? `<span class="wn-ico wn-piece" aria-hidden="true">${gameMark(notedGames(w)[0])}</span>` : `<span class="wn-ico" aria-hidden="true">${w.ico}</span>`}<div><b>${esc(w.title)}</b><p>${esc(w.text)}</p></div></li>`;
  /** A date's release: its major updates in full, and its minor updates folded under a disclosure the player can open. */
  function releaseSectionHTML(r, lead = false) {
    const shown = (w) => S.voiceEnabled || !w.voice;
    const majors = r.items.filter((w) => w.level === 'major' && shown(w));
    const minors = r.items.filter((w) => w.level !== 'major' && shown(w));
    const when = r.date ? new Date(r.date + 'T12:00:00').toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' }) : (r.label || '');
    const poster = lead === true && majors.length ? releaseLeadHTML(majors[0]) : ''; if (poster) majors.shift();
    const majorBlock = poster + (majors.length ? `<ul class="wn-list">${majors.map(releaseItemHTML).join('')}</ul>` : '');
    const minorBlock = minors.length ? `<details class="wn-minor"><summary><span class="wn-closed">Show</span><span class="wn-open">Hide</span> minor updates (${minors.length})</summary><ul class="wn-list">${minors.map(releaseItemHTML).join('')}</ul></details>` : '';
    return `<section class="wn-release" aria-label="${esc(when)}"><h3 class="stat-h wn-date">${esc(when)}</h3>${majorBlock}${minorBlock}</section>`;
  }

  function openWhatsNewDialog() {
    S.wnSeen = WHATS_NEW_VERSION;
    store.set('ct_wn_seen', S.wnSeen);
    render();
    const newest = RELEASES[0] || { items: [] };
    openModal('What’s new', `${PUSH_SLOT}${releaseSectionHTML(newest, true)}<div class="row" style="margin-top:12px"><button type="button" class="btn ghost small" data-modal-act="versionHistory">All versions</button></div>`, (o) => { const box = o.querySelector('.sheet') || o; box.scrollTop = 0; requestAnimationFrame(() => { box.scrollTop = 0; }); }); // it opens at the newest, not at the button that has the focus
    fillPushSlot();
  }

  /**
   * First login: a welcome dialog, shown once. It says what Tableverse is and shows the newest release's highlights.
   * It is marked as seen on the server when it opens, so a reload or another device does not show it again.
   */
  function showWelcome() {
    S.welcomeDue = false;
    const newest = RELEASES[0] || { items: [] };
    const list = (newest.items || []).filter((w) => w.level === 'major' && (S.voiceEnabled || !w.voice)).slice(0, 3)
      .map(releaseItemHTML).join('');
    openModal('Welcome to Tableverse', `<p class="hint" style="text-align:left">Tableverse is a place to play classic card and board games online, with friends and other players. Find a table, sit down and play. Your games and progress are kept on your profile, so you can see how you are getting on.</p>${PUSH_SLOT}${list ? `<h3>What’s new</h3><ul class="wn-list">${list}</ul>` : ''}<div class="row" style="margin-top:12px"><button type="button" class="btn primary" data-modal-act="welcomeStart">Start playing</button></div>`);
    fillPushSlot();
    postJson('/api/me/welcome-seen', {}, false, { quiet: true }).catch(() => {}); // shown: remember it on the account (a failed save only means it may show once more)
    S.releaseSeen = WHATS_NEW_VERSION; // the welcome lists the newest release's highlights, so the release popup is not shown after it
    if (WHATS_NEW_VERSION) postJson('/api/me/release-seen', { version: WHATS_NEW_VERSION }, false, { quiet: true }).catch(() => {});
  }

  /**
   * After sign-in the session answer is not in the login reply, so ask for it once. A first sign-in (the welcome is still due)
   * gets the welcome, which already lists the newest release; anyone else gets the release popup if it is due.
   */
  async function refreshReleaseAfterSignIn() {
    const gen = sessionGen; // an answer for an account that has since signed out or changed is dropped
    try {
      const out = await getJson('/api/auth/session', { quiet: true });
      if (gen !== sessionGen) return;
      if (out && out.ok && out.authenticated) {
        S.releaseSeen = out.releaseSeen;
        if (out.welcome === true) showWelcome(); else showReleaseIfDue();
      }
    } catch { /* the popup is optional: a failed check only means it is not shown now */ }
  }

  /**
   * After every release, the first time a signed-in player is in the app: one popup listing every major and minor update of the
   * newest release, with OK. Marked as seen when it opens, so a reload or another device does not show it again.
   * Guests and accounts that already saw this release skip it. The server sends releaseSeen only for accounts.
   */
  function showReleaseIfDue() {
    if (!WHATS_NEW_VERSION || S.isGuest || S.releaseSeen === undefined || S.releaseSeen === WHATS_NEW_VERSION) return;
    S.releaseSeen = WHATS_NEW_VERSION;
    postJson('/api/me/release-seen', { version: WHATS_NEW_VERSION }, false, { quiet: true }).catch(() => {});
    const newest = RELEASES[0] || { items: [] };
    const shown = (w) => S.voiceEnabled || !w.voice;
    const majors = newest.items.filter((w) => w.level === 'major' && shown(w)).map(releaseItemHTML).join('');
    const minors = newest.items.filter((w) => w.level !== 'major' && shown(w)).map(releaseItemHTML).join('');
    const when = newest.date ? new Date(newest.date + 'T12:00:00').toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' }) : '';
    // the list scrolls inside its box, so the OK button stays in view on a phone
    openModal('What’s new in Tableverse', `<p class="hint" style="text-align:left">Released ${esc(when)}</p>${PUSH_SLOT}`
      + `<div class="release-list" style="max-height:52vh;overflow-y:auto;padding-right:4px">`
      + (majors ? `<h3 style="text-align:left">Major updates</h3><ul class="wn-list">${majors}</ul>` : '')
      + (minors ? `<h3 style="text-align:left">Minor updates</h3><ul class="wn-list">${minors}</ul>` : '')
      + '</div><div class="row" style="margin-top:12px;justify-content:flex-end"><button type="button" class="btn big" data-modal-close>OK</button></div>');
    fillPushSlot();
  }

  /** Every date, newest first. Major updates are shown; minor updates are behind "Show minor updates" (voice items only when voice chat is on). */
  let historyLoaded = false;
  /** Notes that were written after this version was built (GET /api/release-notes): each joins its date, once. */
  async function addLiveNotes() {
    const out = await fetch('/api/release-notes', { credentials: 'same-origin', signal: AbortSignal.timeout ? AbortSignal.timeout(4000) : undefined }).then((r) => r.json()).catch(() => null);
    if (!out || !Array.isArray(out.releases)) return;
    const all = window.TV_RELEASES, had = new Set(all.flatMap((r) => r.items.map((i) => i.title.toLowerCase())));
    for (const r of out.releases) {
      const items = r.items.filter((i) => !had.has(i.title.toLowerCase()) || i.title === 'Small fixes and improvements').map((i) => ({ ...i, ico: esc(i.ico) }));
      const day = all.find((x) => x.date === r.date);
      if (items.length && day) day.items = day.items.concat(items); else if (items.length) all.push({ date: r.date, items });
    }
    all.sort((a, b) => (!a.date ? 1 : !b.date ? -1 : a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  }
  function openVersionHistoryDialog() {
    if (!historyLoaded) { // the older dates are a file of their own: every other visit does without them
      openModal('Version history', loadingBlock('Loading the history…'));
      const dialog = document.getElementById('modal-overlay');
      const script = document.createElement('script');
      const show = () => { if (dialog.isConnected) openVersionHistoryDialog(); };
      script.src = '/whats-new-history.js';
      script.onload = async () => { historyLoaded = true; await addLiveNotes(); show(); };
      script.onerror = () => { script.remove(); if (dialog.isConnected) openModal('Version history', '<p class="hint">The history could not be loaded. Check your connection and try again.</p>'); };
      document.body.appendChild(script);
      return;
    }
    const body = window.TV_RELEASES.map((r) => releaseSectionHTML(r)).join('');
    openModal('Version history', body || '<p class="hint">No releases yet.</p>', (o) => {
      // focus starts on the close button; Tab and Shift+Tab move through the dialog's controls (the minor-update disclosures
      // included) and wrap at the ends, so focus never reaches the page behind
      const close = o.querySelector('[data-modal-close]');
      if (!close) return;
      close.focus();
      o.addEventListener('keydown', (e) => {
        if (e.key !== 'Tab') return;
        const items = [...o.querySelectorAll('button:not([disabled]), summary, a[href], [tabindex]:not([tabindex="-1"])')]
          .filter((el) => el === close || el.offsetParent !== null);
        if (!items.length) { e.preventDefault(); close.focus(); return; }
        const at = items.indexOf(document.activeElement);
        const last = items.length - 1;
        const next = e.shiftKey ? (at <= 0 ? last : at - 1) : (at === -1 || at === last ? 0 : at + 1);
        e.preventDefault();
        items[next].focus();
      });
      // both entry points remove the trigger on open, so focus goes back to the account button when it closes
      modalOnClose = () => { const b = document.querySelector('.v2-me'); if (b) b.focus(); };
    });
  }

  /** Fields whose text must survive a redraw (someone joins, a friend comes online) while the person is typing or choosing. */
  const KEEP_FIELDS = ['name', 'friendSearch', 'tableInviteFriend', 'code'];
  const VALUE_FIELDS = ['friendSearch', 'tableInviteFriend']; // the others are driven by state (S.name, S.draftCode): only focus and cursor come back
  /** The last HTML written to the app root. A redraw with the same markup does nothing: no DOM churn, no replayed animations. */
  let lastAppHtml = null;
  /** Ground colours: [id, name, ground, second colour, light ground?]. Kept on this device; public/palette.js applies it before paint.
   *  The ids are older than the colours: accounts own them (lib/shop.js), so they stay. */
  const ARRIVES = { lagoon: '2027-03-15', rose: '2027-07-01' }; // the day a colour comes to the Shop (lib/shop.js); Settings shows it from then on
  const PALETTES = [['baize', 'Baize', '#2d5a47', '#f9c846', false], ['sky', 'Sky', '#9fc8ec', '#d8351a', true], ['boxtop', 'Butter', '#fbe8b0', '#d8351a', true], ['walnut', 'Walnut', '#5a382a', '#f9c846', false], ['gabardine', 'Navy', '#23377c', '#f9c846', false], ['oxblood', 'Oxblood', '#7c1f30', '#f9c846', false], ['sage', 'Sage', '#aed0ab', '#d8351a', true], ['slate', 'Slate', '#333c4f', '#f9c846', false], ['plum', 'Plum', '#54305f', '#f9c846', false], ['lagoon', 'Lagoon', '#17586a', '#f9c846', false], ['rose', 'Rose', '#f3c3cc', '#d8351a', true]];
  let themeTried = null; // a table theme being tried on in the Shop: shown, never saved
  let themeChoice = null; // the choice made in this visit, kept even if storage refuses to save it
  function themeMode() {
    if (themeChoice) return themeChoice;
    try { const m = localStorage.getItem('tv_palette'); return PALETTES.some((p) => p[0] === m) ? m : 'baize'; } catch { return 'baize'; }
  }
  /** Saves the palette on this device and applies it at once. */
  function chooseTheme(m) { if (!PALETTES.some((p) => p[0] === m)) return; themeChoice = m; try { localStorage.setItem('tv_palette', m); } catch { /* not kept after this visit, but applied now */ } applyTheme(); render(); }
  function applyTheme() {
    const m = themeTried || themeMode();
    const pal = PALETTES.find((p) => p[0] === m) || PALETTES[0];
    const root = document.documentElement;
    root.setAttribute('data-palette', pal[0]);
    if (pal[4]) root.setAttribute('data-theme', 'light'); else root.removeAttribute('data-theme'); // a table stands on the same ground as the pages
    const meta = document.querySelector('meta[name="theme-color"]'); if (meta) meta.setAttribute('content', pal[2]);
    if (settingsRedraw && document.querySelector('#modal-overlay [aria-label="Settings"]')) settingsRedraw(document.activeElement);
  }
  let cardsShownAt = 0; // when the game tiles last appeared (their entrance takes about half a second)
  /** Show only the keys that lead somewhere. */
  function railKeys(rail) {
    // A .rail that is still empty (or has no keys) has nothing to scroll: skip it instead of throwing on a null row.
    const row = rail.firstElementChild, prev = rail.querySelector('.prev'), next = rail.querySelector('.next');
    if (!row || !prev || !next) return;
    const more = row.scrollWidth - row.clientWidth;
    prev.hidden = row.scrollLeft < 16;
    next.hidden = row.scrollLeft > more - 16;
  }
  const allRails = () => document.querySelectorAll('.rail').forEach(railKeys);
  document.addEventListener('scroll', (e) => { const p = e.target.parentElement; if (p && p.classList.contains('rail')) railKeys(p); }, { capture: true, passive: true });
  window.addEventListener('resize', allRails);
  document.addEventListener('click', (e) => {
    const key = e.target.closest && e.target.closest('[data-rail]'); if (!key) return;
    const row = key.parentElement.firstElementChild;
    row.scrollBy({ left: Number(key.dataset.rail) * row.clientWidth * 0.8, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
  });
  function paintApp(html) {
    if (html === lastAppHtml) return;
    const drawn = lastAppHtml !== null; // null: a game drew the root itself, so there is nothing to go on from
    lastAppHtml = html;
    const hadCards = !!$app.querySelector('.game-tile');
    const now = performance.now();
    if (drawn) window.TvPatch($app, html); else $app.innerHTML = html;
    placeWatchers(); requestAnimationFrame(allRails);
    if (!hadCards && $app.querySelector('.game-tile')) cardsShownAt = now;
    // the entrance animation of the game cards runs when they first appear, not on every redraw once they have settled
    $app.classList.toggle('no-anim', hadCards && now - cardsShownAt >= 600);
  }
  /** Which screen is showing: a redraw of the same screen keeps the person's scroll position. */
  function screenKey() { return `${S.page}|${S.room ? S.room.code + ':' + S.room.status : ''}|${S.ready || S.seen ? 1 : 0}`; }
  /** Why a game cannot be opened right now: the guest prompt, the admin-only note, or a plain unavailable line. */
  function gameNoteFor(g, open) {
    const guestLocked = guestLockedFor(g);
    const devOff = !open && !guestLocked && g.access === 'admins';
    if (open) return '';
    if (guestLocked && window.TvGuest) return window.TvGuest.lockedLabel(g.name);
    return devOff ? `<p class="game-off" role="status">${DEV_OFF_TEXT}</p>` : '<p class="game-off" role="status">Unavailable right now.</p>';
  }
  // The shelf: every game this viewer may see, in three bands. The first game of a band is shown large. A game not named here goes to the last band.
  const BANDS = [['Cards', ['poker', 'colorclash', 'wildweather', 'wizard', 'twentynine', 'mindicoat', 'themind', 'gofish', 'penaltyrows', 'stagerummy', 'hiddenminers']], ['Boards', ['ludo', 'chess', 'snakesladders', 'propertyrivals', 'carrom', 'pool', 'seabattle', 'resourceisles', 'dotsboxes']], ['Quick ones', ['bowling', 'cuppong', 'darts', 'archery', 'smashbricks', 'fourinarow', 'bingo', 'sudoku', 'fallingblocks', 'memorymatch', 'tictactoe', 'placeanimal', 'secretclues']]];
  const shelfGames = () => (S.games || []).filter((g) => !(g.access === 'owner' && S.role !== 'owner'));
  /** The number of players picked with the pegs (S.gameSeats), 0 when nobody has said. */
  const groupSize = () => Number(S.gameSeats) || 0;
  const gameFits = (g) => !groupSize() || (g.seats.min <= groupSize() && g.seats.max >= groupSize() && (groupSize() - g.seats.min) % (g.seats.step || 1) === 0);
  function gameMatches(g) {
    const q = String(S.gameQuery || '').trim().toLowerCase();
    return !q || `${g.name} ${g.tagline}`.toLowerCase().includes(q);
  }
  /** One game on the shelf: its piece, name and seats. A game that cannot seat the picked group stays in its place, faded. */
  function gameTileHTML(g, n, lead) {
    const open = gameOpenFor(g);
    return `
      <button class="game-tile${lead ? ' lead' : ''}${open ? '' : ' is-locked'}" type="button" data-act="gameDetail" data-game="${esc(g.id)}" style="--n:${n}" aria-label="${esc(g.name)}, ${esc(range(g.seats))}${open ? '' : ', unavailable right now'}">
        <span class="gt-art" aria-hidden="true">${gameMark(g)}</span>
        <span class="gt-name">${esc(g.name)}</span>
        <span class="gt-seats">${esc(range(g.seats))}</span>${lead ? `<span class="gt-line">${esc(g.tagline)}</span>` : ''}
        ${g.beta ? '<span class="beta-tag">Beta</span>' : S.gameDay && S.gameDay.id === g.id && open ? '<span class="beta-tag day-tag">Today</span>' : ''}${open ? '' : '<span class="gt-off">Unavailable</span>'}
      </button>`;
  }
  function gameTilesHTML() {
    const list = shelfGames().filter((g) => gameMatches(g) && gameFits(g));
    if (!list.length) return '';
    let n = 0;
    if (S.gameQuery) return `<section class="band band-1" aria-label="Games found"><div class="shelf">${list.map((g) => gameTileHTML(g, n++, false)).join('')}</div></section>`;
    const named = new Set(BANDS.flatMap((b) => b[1]));
    return BANDS.map(([title, ids], b) => {
      const mine = ids.map((id) => list.find((g) => g.id === id)).filter(Boolean).concat(b === BANDS.length - 1 ? list.filter((g) => !named.has(g.id)) : []);
      return mine.length ? `<section class="band band-${b}" aria-label="${title}"><h2>${title}</h2><div class="shelf">${mine.map((g, i) => gameTileHTML(g, n++, i === 0)).join('')}</div></section>` : '';
    }).join('');
  }
  /** The dolls that stand for your group: one look each (see TvAvatars for the seven digits). */
  const PEG_LOOKS = ['1450000', '2311001', '3393010', '0202100', '5344000', '4315001', '0526113', '2367000'];
  function askText() {
    const n = groupSize();
    if (!n) return 'How many of you?';
    const fit = shelfGames().filter(gameFits).length;
    return n === 1 ? `Just you? ${fit} games play solo, and bots fill the seats in the rest` : `${n} of you? ${fit} games fit`;
  }
  function askKeyText() { const n = groupSize(); return n === 1 ? 'Play solo' : n ? `Start a table for ${n}` : 'Start a table'; }
  /** "How many of you?": eight dolls in a row. Tapping one picks that many players; the games that cannot seat them fade. */
  function askHTML() {
    const n = groupSize();
    const pegs = PEG_LOOKS.map((look, i) => `<button type="button" data-act="gameFilter" data-seats="${i + 1}" class="${!n || i < n ? 'in' : ''}" aria-pressed="${n === i + 1}" aria-label="${i + 1} player${i ? 's' : ''}">${window.TvAvatars ? window.TvAvatars.svg(`${window.TvAvatars.ids[[1, 3, 0, 5, 7, 9, 6, 11][i]]}:${look}`, '') : i + 1}</button>`).join('');
    return `<div class="ask-row"><p class="ask-q" role="status">${askText()}</p><span class="ask-links"><button type="button" class="linklike" data-act="gameFilter" data-seats="all" aria-pressed="${!n}">Any</button><button type="button" class="linklike" data-act="pickForUs">Pick for us</button></span></div><div class="pegs" role="group" aria-label="Number of players">${pegs}</div>`;
  }
  /** "Pick for us": one open game that seats the group, never the same one twice in a row. */
  let lastPick = '';
  function openPick() {
    const n = groupSize();
    const pool = shelfGames().filter((g) => gameOpenFor(g) && gameFits(g) && (n !== 1 || g.seats.min <= 1));
    if (!pool.length) return toast('No open game fits that many players.');
    const others = pool.filter((g) => g.id !== lastPick), from = others.length ? others : pool;
    const g = from[Math.floor(Math.random() * from.length)];
    lastPick = g.id;
    const body = () => `<div class="pick"><span class="pick-art" aria-hidden="true">${gameMark(g)}</span><p class="pick-name" role="status"><b>${esc(g.name)}</b><span>${esc(g.tagline)}</span><small>${esc(range(g.seats))}</small></p>
      <div class="pick-keys"><button type="button" class="btn big" data-modal-act="pickPlay" data-game="${esc(g.id)}">${n === 1 ? 'Play it' : 'Start a table'}</button><button type="button" class="btn ghost" data-modal-act="pickAgain">Pick another</button></div></div>`;
    modalActions.pickPlay = (el) => { closeModal(); actions.create({ dataset: { game: el.dataset.game } }); };
    modalActions.pickAgain = () => { closeModal(); openPick(); };
    openModal('How about this?', body(), (o) => { const b = o.querySelector('[data-modal-act="pickPlay"]'); if (b) b.focus({ preventScroll: true }); });
    if (CardTable.sound) CardTable.sound.play('place');
  }
  /** The host picks another game in the lobby; everybody stays at the table (the server's changeGame). */
  function openChangeGame() {
    const r = S.room;
    if (!r || r.status !== 'lobby' || r.hostId !== S.id) return;
    const people = r.members.filter((m) => !m.bot).length;
    const list = shelfGames().filter((g) => g.id !== r.gameId && gameOpenFor(g));
    const row = (g) => { const fits = g.seats.max >= people; return `<li><button type="button" class="chg" data-modal-act="chgTo" data-game="${esc(g.id)}" ${fits ? '' : 'disabled'}><span aria-hidden="true">${gameMark(g)}</span><b>${esc(g.name)}</b><small>${fits ? esc(range(g.seats)) : `Seats ${g.seats.max} at most`}</small></button></li>`; };
    modalActions.chgTo = (el) => { closeModal(); send({ t: 'changeGame', gameId: el.dataset.game }); };
    openModal('Change game', `<p class="hint" style="text-align:left">Everybody stays at the table, and the code stays the same.</p><ul class="chg-list">${list.map(row).join('')}</ul>`, (o) => {
      const b = o.querySelector('.chg:not(:disabled)'); if (b) b.focus({ preventScroll: true });
      modalOnClose = () => { const k = document.querySelector('[data-act="changeGame"]'); if (k) k.focus({ preventScroll: true }); };
    });
  }
  /** The table's score since it opened: wins at this table over every game played at it, for the people still here. */
  function scoreHTML(r, least) {
    const s = r.score;
    if (!s || s.games < least) return '';
    const rows = r.members.map((m) => ({ m, n: s.wins[m.id] || 0 })).sort((a, b) => b.n - a.n);
    return `<section class="tonight" aria-label="Today at this table"><h3>Today <small>${s.games} ${s.games === 1 ? 'game' : 'games'}</small></h3><ul>${rows.map(({ m, n }) => `<li class="${n && n === rows[0].n ? 'top' : ''}">${avatar(m)}<b>${esc(m.name)}</b><span>${n} ${n === 1 ? 'win' : 'wins'}</span></li>`).join('')}</ul></section>`;
  }
  const searchHTML = () => `<input id="gameSearch" type="search" placeholder="Search games" aria-label="Search games" autocomplete="off" value="${esc(S.gameQuery || '')}">`;
  /** The shelf under the filters, or the message that says why it is empty. */
  function gameGridHTML() {
    const tiles = gameTilesHTML();
    return tiles ? `<div class="game-grid game-tiles">${tiles}</div>`
      : S.gamesFailed ? '<p class="game-off" role="status">Could not load the games. Check your connection, then reload the page.</p>'
      : S.gamesLoaded && S.gameQuery ? '<p class="game-off" role="status">No games match. Try another name.</p>'
      : S.gamesLoaded ? '<p class="game-off" role="status">No games are open right now.</p>'
      : loadingBlock('Loading games…') + `<div class="game-grid game-tiles skeleton" aria-hidden="true"><div class="band band-1"><div class="shelf">${'<div class="game-tile sk"><i></i><b></b></div>'.repeat(6)}</div></div></div>`;
  }
  /** Redraws the shelf and the pegs in place, so the search box and the tapped doll keep their focus. */
  function drawGameFilters() {
    const grid = document.getElementById('gameGrid');
    if (grid) window.TvPatch(grid, gameGridHTML());
    const n = groupSize();
    document.querySelectorAll('[data-act="gameFilter"]').forEach((b) => {
      const k = Number(b.dataset.seats) || 0;
      b.setAttribute('aria-pressed', String(k === n));
      if (k) b.classList.toggle('in', !n || k <= n);
    });
    document.querySelectorAll('.ask-q').forEach((e) => { e.textContent = askText(); });
    document.querySelectorAll('.btn.go').forEach((e) => { e.textContent = askKeyText(); });
  }
  document.addEventListener('input', (e) => {
    if (e.target && e.target.id === 'gameSearch') { S.gameQuery = e.target.value; drawGameFilters(); }
  });
  // On a phone a table scrolls inside #app and the page itself stays still (onebox.css, "the still page"): Safari's bars then never
  // fold away in the middle of a game, so the screen keeps one height and nothing on it changes size.
  const stillPage = () => document.body.dataset.surface === 'table' && getComputedStyle($app).overflowY === 'auto';
  const scrollTop = () => (stillPage() ? $app.scrollTop : window.scrollY);
  const scrollToY = (y) => { if (stillPage()) $app.scrollTop = y; else window.scrollTo(0, y); };
  $app.addEventListener('scroll', () => { const tk = document.getElementById('turnToken'); if (tk && !tk.hidden) { placeTurnToken(true); } window.dispatchEvent(new Event('scroll')); }, { passive: true });
  // Panels inside a screen that somebody has scrolled (a side list, the last turn, a card's text). A redraw builds them anew, at the top; keepPanels puts
  // them back. A game that places a panel itself is left alone: only one that stands at the start is moved.
  const scrolledPanels = new Set();
  $app.addEventListener('scroll', (e) => { if (e.target !== $app && e.target.classList) scrolledPanels.add(e.target); }, { passive: true, capture: true });
  function keepPanels() {
    const was = [];
    for (const el of scrolledPanels) {
      if (!el.isConnected || !(el.scrollTop > 0 || el.scrollLeft > 0) || !el.classList[0]) { if (!el.isConnected) scrolledPanels.delete(el); continue; }
      const sel = '.' + CSS.escape(el.classList[0]);
      was.push({ el, sel, n: [...$app.querySelectorAll(sel)].indexOf(el), top: el.scrollTop, left: el.scrollLeft });
    }
    return () => was.forEach(({ el, sel, n, top, left }) => {
      const now = el.isConnected ? el : $app.querySelectorAll(sel)[n];
      if (now && !now.scrollTop && !now.scrollLeft) { now.scrollTop = top; now.scrollLeft = left; }
    });
  }
  function render() {
    showTried();
    const scrollBefore = scrollTop(), screenBefore = screenKey(), putPanels = keepPanels();
    const ae = document.activeElement;
    const focusedId = ae && KEEP_FIELDS.includes(ae.id) ? ae.id : null;
    // A folded panel the person opened (game options, spectators) stays open when the screen redraws, and a changed option
    // keeps its keyboard focus: changing one setting must not slam the panel shut.
    const openFolds = [...document.querySelectorAll('details[id]')].filter((d) => d.open).map((d) => d.id);
    const focusedOpt = ae && ae.dataset && ae.dataset.opt ? ae.dataset.opt : null;
    // seat swap and shuffle controls keep keyboard focus across a redraw, including one caused by another player's change
    const focusedSeat = ae && ae.dataset && (ae.dataset.act === 'pickSeat' || ae.dataset.act === 'shuffleSeats') ? { act: ae.dataset.act, vid: ae.dataset.vid || null } : null;
    const saved = {};
    for (const id of KEEP_FIELDS) {
      const el = document.getElementById(id);
      if (el && el.value !== undefined) saved[id] = { value: el.value, start: el.selectionStart, end: el.selectionEnd };
    }
    if (!S.room || S.room.status !== 'finished') S.endFlow = null;
    if (document.body.dataset.surface !== (S.room ? 'table' : 'page')) { document.documentElement.dataset.surface = document.body.dataset.surface = S.room ? 'table' : 'page'; if (S.room) window.scrollTo(0, 0); }
    if (!S.ready && !S.seen && !S.guest && !S.room) { // not while the connection is only coming back: the page stays
      paintApp('<div class="page"><div class="brand">' + MARK.replace('tv-mark', 'tv-mark brand-seat') + `<h1>tableverse</h1>${HOP}<p>Setting up the table…</p></div></div>`);
    } else if (!S.room && S.page === 'profile' && guestLockedHere('profiles')) paintApp(topbarHTML() + lockedPageHTML('profiles', 'See player profiles and stats.'));
    else if (!S.room && S.page === 'player' && guestLockedHere('profiles')) paintApp(topbarHTML() + lockedPageHTML('profiles', 'See player profiles and stats.'));
    else if (!S.room && S.page === 'friends' && S.isGuest) paintApp(topbarHTML() + lockedPageHTML('friends', 'Use friends and table invitations.'));
    else if (!S.room && S.page === 'profile' && !S.guest) renderProfilePage();
    else if (!S.room && S.page === 'player') renderPlayerPage();
    else if (!S.room && S.page === 'friends' && !S.guest) paintApp(topbarHTML() + friendsPageHTML());
    else if (!S.room && S.page === 'wardrobe') paintApp(topbarHTML() + wardrobeHTML());
    else if (!S.room && S.page === 'leaders') paintApp(topbarHTML() + leadersHTML());
    else if (!S.room && S.page === 'games') paintApp(topbarHTML() + gamesPageHTML());
    else if (!S.room) renderHome();
    else if (S.room.status === 'lobby') renderLobby();
    else renderGame();
    // Account reminders for a guest: never over a game in progress (the game-over card has its own, see endFlow)
    if (S.isGuest && !S.room && S.page === 'profile') addNudge('profile');
    if (S.isGuest && !S.room && S.page === 'friends') addNudge('friends');
    if (S.isGuest && S.room && S.room.status === 'lobby' && S.room.hostId === S.id) addNudge('create');
    updateWatchers();
    placeTurnToken();
    paintPauseOverlay();
    if (!S.room || S.room.status !== 'playing') syncCoach();
    if ($chat && S.chatOpen) drawChat();
    showLevelUpDialog();
    for (const id of openFolds) { const d = document.getElementById(id); if (d && d.tagName === 'DETAILS') d.open = true; }
    if (screenKey() === screenBefore) putPanels();
    if (screenKey() !== screenBefore) { if (stillPage()) $app.scrollTop = 0; } else if (Math.abs(scrollTop() - scrollBefore) > 1) scrollToY(scrollBefore);
    if (focusedOpt) { const el = $app.querySelector(`[data-opt="${CSS.escape(focusedOpt)}"]`); if (el && el !== document.activeElement) el.focus({ preventScroll: true }); }
    if (focusedSeat) { const el = $app.querySelector(focusedSeat.vid ? `[data-act="${focusedSeat.act}"][data-vid="${CSS.escape(focusedSeat.vid)}"]` : `[data-act="${focusedSeat.act}"]`); if (el && el !== document.activeElement) el.focus({ preventScroll: true }); }
    for (const id of KEEP_FIELDS) {
      const el = document.getElementById(id);
      const was = saved[id];
      if (!el || !was) continue;
      if (VALUE_FIELDS.includes(id) && el.value !== was.value && (el.tagName === 'SELECT' ? [...el.options].some((o) => o.value === was.value) : true)) el.value = was.value;
      if (id === focusedId) {
        el.focus({ preventScroll: true });
        try { if (was.start !== null && was.start !== undefined) el.setSelectionRange(was.start, was.end); } catch { /* selects and some input types have no selection */ }
      }
    }
  }

  /** Whose turn it is, as a thing you can see move: a lacquered token slides to that player's place, and the ring on the table takes the
   *  colour of their doll. It lives outside the app root, so a redraw does not restart it. */
  function placeTurnToken(scrolled) {
    let tk = document.getElementById('turnToken');
    const seat = S.room && S.room.status === 'playing' ? $app.querySelector('.pt .pseat.turn') : null;
    if (!seat) { if (tk) tk.hidden = true; return; }
    if (!tk) { tk = document.createElement('div'); tk.id = 'turnToken'; tk.hidden = true; tk.setAttribute('aria-hidden', 'true'); document.body.appendChild(tk); }
    const r = (seat.querySelector('.av') || seat).getBoundingClientRect();
    tk.classList.toggle('jump', tk.hidden || scrolled === true); // the first time it appears it is simply there; after that it travels
    const plate = seat.querySelector('.plate'), q = plate && plate.getBoundingClientRect();
    const beside = q && q.left > r.left + r.width / 2 && q.top < r.bottom - 14; // on a wide table the name stands beside the player: the star goes under them, so it never covers the name
    tk.style.transform = `translate(${Math.round((beside ? r.left + r.width * .3 : r.right + 6) + window.scrollX)}px, ${Math.round(r.bottom + window.scrollY + (beside ? 6 : -14))}px)`;
    tk.hidden = false;
    const m = (S.room.members || []).find((x) => x.id === seat.dataset.pid);
    if (m && window.TvAvatars) seat.closest('.pt').style.setProperty('--turn', window.TvAvatars.colourOf(m.avatar, m.name));
  }
  window.addEventListener('resize', () => placeTurnToken());

  /** Once per session, a signed-in player's profile tells us whether they are returning after a break. */
  function loadWelcome() {
    if (S.guest || S.welcomeLoaded === sessionGen) return;
    S.welcomeLoaded = sessionGen;
    const mineGen = sessionGen;
    const asked = ++welcomeAsked;
    getJson('/api/me/profile', { quiet: true }).then((me) => {
      if (mineGen !== sessionGen) return; // another account signed in meanwhile
      applyWelcome(me, mineGen, asked);
    }).catch(() => {});
  }

  /** The welcome-back card: shown once per visit after a day or more away. Dismissing it stores that visit, so a reload does not bring it back. */
  function welcomeHTML() {
    const w = S.welcomeBack;
    if (!w || S.welcomeFor !== sessionGen || store.get('ct_welcome') === w.since) return '';
    const away = w.awayDays === 1 ? 'a day' : `${w.awayDays} days`;
    const streak = w.streak >= 2 ? `<span>You're on a ${w.streak}-day streak. Play today to keep it going.</span>` : '';
    return `<section class="notice-bar welcome-back" role="status" aria-label="Welcome back">
      <div class="welcome-text"><strong>Welcome back!</strong><span>It's been ${away} since your last visit.</span>${streak}</div>
      <button type="button" class="wn-close" data-act="dismissWelcome" aria-label="Dismiss">✕</button>
    </section>`;
  }

  /** Home: the table and everything on it, how many of you there are, a code to join with, open seats, then the shelf of games. */
  function renderHome() {
    loadWelcome();
    const oldTables = $app.querySelector('.public-tables'); // the open-tables list keeps its place when the home page redraws
    const tablesAt = oldTables ? { x: oldTables.scrollLeft, y: oldTables.scrollTop } : null;
    const friendsUp = !S.guest && (S.friends || []).some((f) => f.online); // friends who are here now come before the games; an empty list waits at the end
    const keys = !S.guest ? `<button type="button" class="btn big go" data-act="goGames">${askKeyText()}</button>`
      : S.guestPlay ? '<button type="button" class="btn big" data-act="playAsGuest">Play as a guest</button><button type="button" class="btn ghost big" data-act="showRegister">Create account</button>'
      : '<button type="button" class="btn big" data-act="showRegister">Create account</button><button type="button" class="btn ghost big" data-act="showLogin">Log in</button>';
    paintApp(`
    ${topbarHTML()}
    <main class="page wide home">
      ${S.rejoin && S.rejoin.length ? `<div class="home-notes">${rejoinBannerHTML()}</div>` : ''}
      <section class="home-hero">
        <img class="hero-table" src="/pieces/hero-1200.webp" srcset="/pieces/hero-800.webp 800w, /pieces/hero-1200.webp 1200w, /pieces/hero.webp 2000w" sizes="(max-width: 640px) 80vw, 67vw" alt="" width="1600" height="1200" fetchpriority="high">
        <div class="home-intro"><h1><span>Your friends.</span> <span>Your games.</span> <span>One table.</span></h1>${!S.guest && S.named && S.name ? `<p class="home-hi">Hi ${esc(S.name)}, what are we playing?</p>` : ''}</div>
        <div class="home-ask">
          ${askHTML()}
          <div class="ask-keys">${keys}</div>
          <form class="join-form" id="joinForm" aria-label="Join a table">
            <div class="join-row"><input id="code" type="text" maxlength="6" placeholder="Have a code?" aria-label="Table code" autocomplete="off" autocapitalize="characters" spellcheck="false" value="${esc(S.draftCode)}"><button class="btn" type="submit">Join</button></div>
          </form>
        </div>
      </section>
      <div class="home-notes">${guestNudge('home')}${plans.askHTML()}${bannersHTML()}${S.announcement && S.dismissedAnnouncement !== S.announcement ? `<div class="notice-bar" role="status"><span>${esc(S.announcement)}</span><button type="button" class="wn-close" data-act="dismissAnnouncement" aria-label="Dismiss announcement">✕</button></div>` : ''}${welcomeHTML()}</div>
      ${plans.planned() ? plans.cardHTML() : ''}
      ${publicTablesHTML()}
      ${recentTablesHTML()}
      <div class="home-pair">${together.gameDayHTML()}${together.dailyCardHTML()}${together.seasonHTML()}</div>
      ${friendsUp ? friendsStripHTML() : ''}
      ${invites.welcomeHTML()}<div class="home-pair home-with">${plans.planned() ? '' : plans.cardHTML()}${challenge.cardHTML()}</div>
      <div class="home-split">
        <section class="home-section" id="games" aria-label="Games">
          <div class="game-filters">${searchHTML()}</div>
          <div id="gameGrid">${gameGridHTML()}</div>
        </section>
      </div>
      ${friendsUp ? '' : friendsStripHTML()}
      ${comingSoonHTML()}
      ${communityCardHTML() ? `<div class="home-community">${communityCardHTML()}</div>` : ''}
      <footer class="home-foot">${[S.guest ? '' : '<button type="button" class="linklike" data-act="openWhatsNew">What’s new</button>', '<a class="foot-follow" href="https://www.instagram.com/playtableverse/" target="_blank" rel="noopener noreferrer">Follow @playtableverse</a>', S.privacyPublished ? '<a href="/privacy">Privacy notice</a>' : '', S.termsPublished ? '<a href="/terms">Terms</a>' : '', S.impressumPublished ? '<a href="/impressum.html">Impressum</a>' : ''].filter(Boolean).join('')}</footer>
    </main>`);
    const tablesNow = $app.querySelector('.public-tables');
    if (tablesNow && tablesAt) { tablesNow.scrollLeft = tablesAt.x; tablesNow.scrollTop = tablesAt.y; }
  }

  function optionHTML(o, r, isHost) {
    const dis = isHost ? '' : 'disabled';
    if (o.type === 'boolean') {
      return `<div class="opt-card"><label class="opt"><input type="checkbox" data-opt="${esc(o.key)}" ${r.options[o.key] ? 'checked' : ''} ${dis}><span><b>${esc(o.label)}</b></span></label>${o.desc ? `<p class="opt-desc">${esc(o.desc)}</p>` : ''}</div>`;
    }
    const cur = o.choices.find((c) => c.value === r.options[o.key]) || o.choices[0];
    return `<div class="opt-card"><label class="opt-label" for="opt-${esc(o.key)}">${esc(o.label)}</label>
      <select id="opt-${esc(o.key)}" data-opt="${esc(o.key)}" ${dis}>${o.choices.map((c) => `<option value="${esc(c.value)}" ${c.value === cur.value ? 'selected' : ''}>${esc(c.label)}</option>`).join('')}</select>
      <p class="opt-desc">${esc(cur.desc)}</p></div>`;
  }

  /** One short line describing the current options, e.g. "Standard · Full game · No limit". */
  function optionsSummary(g, r) {
    return (g.options || []).map((o) => {
      if (o.type === 'boolean') return r.options[o.key] ? o.label : '';
      const cur = o.choices.find((c) => c.value === r.options[o.key]) || o.choices[0];
      return cur ? cur.label : '';
    }).filter(Boolean).join(' · ') || 'Standard rules';
  }

  /** The game's settings, as the host set them in the lobby, with each choice's explanation. Read only during a game. */
  function openGameSettings() {
    const r = S.room; const g = r && gameMeta(r.gameId);
    if (!g) return;
    const rows = (g.options || []).map((o) => {
      if (o.type === 'boolean') return `<li><b>${esc(o.label)}</b>: ${r.options[o.key] ? 'on' : 'off'}${o.desc ? `<br><small class="hint">${esc(o.desc)}</small>` : ''}</li>`;
      const cur = o.choices.find((c) => c.value === r.options[o.key]) || o.choices[0];
      return cur ? `<li><b>${esc(o.label)}</b>: ${esc(cur.label)}${cur.desc ? `<br><small class="hint">${esc(cur.desc)}</small>` : ''}</li>` : '';
    }).join('');
    openModal('Game settings', `<p class="hint">Set by the host in the lobby. They cannot be changed during a game.</p><ul class="gs-list">${rows || '<li>Standard rules</li>'}</ul>`, (o) => {
      // the dialog's only control is its close button: focus it, and keep Tab on it, so focus never reaches the game behind
      const close = o.querySelector('[data-modal-close]');
      if (!close) return;
      close.focus();
      o.addEventListener('keydown', (e) => { if (e.key === 'Tab') { e.preventDefault(); close.focus(); } });
      // when it closes, focus returns to the settings chip; the chip is looked up at close time because a redraw may have replaced it
      // the ⋯ button is the visible control that opened the menu; the settings item lives inside the (now hidden) menu
      modalOnClose = () => { const more = document.querySelector('.tb-more-btn') || document.querySelector('.gs-chip'); if (more) more.focus(); };
    });
  }

  /** A chip in the top-right of every game showing the current settings in one line; tapping it opens the full list. */
  function addSettingsChip() {
    const r = S.room; const g = r && gameMeta(r.gameId);
    if (!g || !r.options || $app.querySelector('.wz-top > .row[data-kept] .gs-chip')) return;
    const summary = optionsSummary(g, r);
    const chip = document.createElement('button');
    chip.type = 'button'; chip.className = 'btn ghost small gs-chip'; chip.dataset.act = 'gameSettings';
    chip.title = `Game settings: ${summary}`;
    chip.setAttribute('aria-label', `Game settings: ${summary}. Open for details.`);
    chip.innerHTML = `<span aria-hidden="true">⚙</span> <span class="gs-sum">${esc(summary)}</span>`;
    // Space on the focused chip opens the settings; it must not reach the document-level Space shortcuts (Silent Count plays a card on Space)
    chip.addEventListener('keydown', (e) => { if (e.code === 'Space') e.stopPropagation(); });
    // Game settings live in the ⋯ menu (top right), not in the top bar. The menu item is a plain button with the summary.
    const pop = $app.querySelector('.tb-pop');
    if (pop) {
      chip.className = 'btn ghost small gs-chip gs-menu-item'; chip.innerHTML = `${ico('gear')}<span>Game settings</span>`;
      const sub = document.createElement('small'); sub.className = 'gs-menu-sum'; sub.textContent = summary;
      chip.appendChild(sub); pop.insertBefore(chip, pop.querySelector(':scope > hr')); return; // with the game's own items, before the sound group
    }
    const more = $app.querySelector('.tb-more-wrap');
    if (more && more.parentElement) { more.parentElement.insertBefore(chip, more); return; }
    const title = $app.querySelector('.wz-top > .wz-round');
    if (title) { title.classList.add('gs-host'); title.after(chip); }
    else { chip.classList.add('gs-float'); $app.prepend(chip); }
  }

  /** Seat names that are colours (Ludo, Snakes and Ladders...) are drawn in that colour; other labels (teams) keep the team tags. */
  const SEAT_HUES = { red: '#e23a1e', green: '#0f8a5a', yellow: '#f6b100', blue: '#1d4ed8', orange: '#f08030', purple: '#7a4fcf', pink: '#f48fb1', teal: '#2ba597', black: '#1a1c2b', white: '#f6f4ef' };
  /** The table filling up: a round of beech with the game on it, everybody who sat down around it, and a ring for each open seat. */
  function lobbyTableHTML(r, g) {
    const me = Math.max(0, r.members.findIndex((m) => m.id === S.id));
    const pegs = Array.from({ length: r.seats }, (_, i) => {
      const a = ((90 + ((i - me) * 360) / r.seats) * Math.PI) / 180, m = r.members[i];
      const at = `left:${(50 + 41 * Math.cos(a)).toFixed(1)}%;top:${(52 + 36 * Math.sin(a)).toFixed(1)}%;z-index:${Math.round(3 + 2 * Math.sin(a))};--i:${i}`;
      return m ? `<span class="lb-peg in" style="${at}">${avatar(m)}<b>${esc(m.name)}</b></span>` : `<span class="lb-peg" style="${at}"><i></i></span>`;
    }).join('');
    return `<div class="lb-table" aria-hidden="true"><i></i>${gameMark(g)}${pegs}</div>`;
  }
  function renderLobby() {
    const r = S.room;
    // the game's files arrive while people sit down, so pressing Start opens the table at once
    if (window.TvGames) setTimeout(() => { if (S.room && S.room.gameId === r.gameId) window.TvGames.ensure(r.gameId).catch(() => {}); }, 600);
    const g = gameMeta(r.gameId) || { id: r.gameId, name: r.gameId, options: [], seats: { min: r.min, max: r.max }, icon: '🎴' };
    if (r.cup) { // both seats and the rules are fixed, and the match starts by itself: only the wait is shown
      paintApp(`<main class="page lobby has-table"><div class="row" style="justify-content:space-between"><button class="btn ghost small lb-back" data-act="leave">${ico('back')}<span>Leave</span></button><h2 class="lb-title">${esc(g.name)}</h2><span class="row" style="gap:6px">${voiceButtonsHTML()}${CardTable.chat.button()}<button class="btn ghost small lb-rules" data-act="rules" data-game="${esc(r.gameId)}" aria-label="Rules">${ico('book')}<span>Rules</span></button></span></div>
        ${lobbyTableHTML(r, g)}<section class="panel cup-wait" role="status"><h3>Cup match</h3><p>${r.members.length < 2 ? 'Your opponent has been told. The match starts as soon as you are both here.' : 'You are both here. Starting…'}</p></section></main>`);
      if (r.members.length < 2) return refreshVoiceUI();
      if (r.hostId === S.id) $app.querySelector('.cup-wait').insertAdjacentHTML('beforeend', '<button class="btn" data-act="start">Start the match</button>');
      return refreshVoiceUI();
    }
    const isHost = r.hostId === S.id;
    const n = r.members.length;
    const open = r.seats - n;
    const spectating = isSpectator();
    const seats = [];
    for (let i = 0; i < r.seats; i++) {
      const m = r.members[i];
      const seatName = r.seatLabels ? String(r.seatLabels[i]) : '';
      const hue = SEAT_HUES[seatName.toLowerCase()];
      const label = r.seatLabels ? (hue ? `<span class="tag seat-hue" style="--hue:${hue}">${esc(seatName)}</span>` : `<span class="tag team t${i % 2}">${esc(seatName)}</span>`) : '';
      if (m) {
        seats.push(`
      <li class="seat" data-vid="${esc(m.id)}">
        ${avatar(m)}
        <span class="nm">${esc(m.name)}${m.id === S.id ? ' <em>(you)</em>' : ''}</span>
        ${label}
        ${m.id === r.hostId ? '<span class="tag host">host</span>' : ''}
        <span class="dot ${m.connected ? '' : 'off'}" title="${m.connected ? 'online' : 'offline'}"></span>
        ${isHost && r.members.length > 1 ? `<button class="btn ghost small seat-swap${S.seatPick === m.id ? ' picked' : ''}" data-act="pickSeat" data-vid="${esc(m.id)}" aria-pressed="${S.seatPick === m.id}" aria-label="Swap the seat of ${esc(m.name)}">${ico('swap')}</button>` : ''}
        ${isHost && m.bot ? `<button class="btn ghost small" data-act="removeBot" data-id="${esc(m.id)}" aria-label="Remove ${esc(m.name)}">✕</button>` : ''}
        ${isHost && !m.bot && m.id !== S.id ? `<span class="seat-actions"><button class="btn ghost small" data-act="makeHost" data-id="${esc(m.id)}" data-name="${esc(m.name)}" aria-label="Make ${esc(m.name)} the host" title="Make host">${ico('crown')}</button><button class="btn ghost small" data-act="kickPlayer" data-id="${esc(m.id)}" data-name="${esc(m.name)}" aria-label="Remove ${esc(m.name)} from the table" title="Remove from table">✕</button></span>` : ''}
      </li>`);
      } else {
        seats.push(`<li class="seat empty"><span class="avatar ghost">?</span><span class="nm">Open seat</span>${label}</li>`);
      }
    }
    // A disabled seat control is explained in visible text (the seat status line), linked to the button, not only in a tooltip.
    const lessWhy = r.seats > g.seats.min ? '' : `${g.name} needs at least ${g.seats.min} players.`;
    const moreWhy = r.seats < g.seats.max ? '' : `${g.name} allows at most ${g.seats.max} players.`;
    const seatReason = (why) => (why ? ' disabled aria-describedby="seat-why"' : '');
    const stepper =
      g.seats.min !== g.seats.max
        ? `<div class="stepper" role="group" aria-label="Number of players">
            <button class="btn ghost small" data-act="seats" data-n="${r.seats - (g.seats.step || 1)}" ${seatReason(lessWhy)} aria-label="Fewer players">−</button>
            <span><b>${r.seats}</b> players</span>
            <button class="btn ghost small" data-act="seats" data-n="${r.seats + (g.seats.step || 1)}" ${seatReason(moreWhy)} aria-label="More players">+</button>
          </div>`
        : `<span class="label">${r.seats} players</span>`;
    const seatStatus = `${n} of ${r.seats} seat${r.seats === 1 ? '' : 's'} filled${open > 0 ? `; empty seats become bots when the game starts` : ''}.`;
    const opts = (g.options || []).map((o) => optionHTML(o, r, isHost)).join('');
    paintApp(`
    <main class="page lobby has-table">
      <div class="row" style="justify-content:space-between">
        <button class="btn ghost small lb-back" data-act="leave">${ico('back')}<span>Leave</span></button>
        <h2 class="lb-title">${esc(g.name)}</h2>
        <span class="row" style="gap:6px">${S.guest || !pendingSocial() ? '' : bellHTML()}${voiceButtonsHTML()}${CardTable.chat.button()}<button class="btn ghost small lb-rules" data-act="rules" data-game="${esc(r.gameId)}" aria-label="Rules">${ico('book')}<span>Rules</span></button></span>
      </div>
      ${lobbyTableHTML(r, g)}
      ${isHost ? '<button type="button" class="btn ghost small lb-change" data-act="changeGame">Change game</button>' : ''}
      ${scoreHTML(r, 1)}
      ${spectating ? `<section class="panel"><h3>${ico('eye')} You are watching</h3><p class="hint" style="text-align:left;margin:6px 0 10px">The next game starts when the host presses Start. ${open > 0 ? 'There is an open seat if you want to play.' : 'Ask the host to free a seat if you want to play.'}</p>${open > 0 ? '<button class="btn" data-act="sit">Take a seat</button>' : ''}</section>` : ''}
      ${r.spectators && r.spectators.length ? `<details id="fold-spectators" class="spectator-list"><summary>${ico('eye')} ${r.spectators.length} watching</summary>${isHost ? `<ul class="spectator-people">${r.spectators.map((x) => `<li><span class="nm">${esc(x.name)}</span><button class="btn ghost small" data-act="kickPlayer" data-id="${esc(x.id)}" data-name="${esc(x.name)}" aria-label="Remove ${esc(x.name)} from the table" title="Remove from table">✕</button></li>`).join('')}</ul>` : `<div class="spectator-names">${r.spectators.map((x) => esc(x.name)).join(', ')}</div>`}</details>` : ''}
      <section class="panel code-card">
        <div class="label">Table code</div>
        <div class="code">${esc(r.code)}</div>
        <div class="row" style="justify-content:center">
          <button class="btn ghost small" data-act="copyLink">${ico('link')} Copy invite link</button>
          ${isHost && r.visibility === 'public' ? '<button class="btn ghost small" data-act="shareTable">Share to Public chat</button>' : ''}
          <button class="btn ghost small" data-act="whatsapp">WhatsApp</button>
          ${navigator.share ? '<button class="btn ghost small" data-act="share">Share…</button>' : ''}
        </div>
        ${isHost ? `<div class="visibility-control">${guestLockedHere('private_tables') ? `<p class="guest-lock-note" role="note">${ico('lock')} Private tables need a free account. Tap Private to create one.</p>` : ''}<span class="visibility-status ${r.visibility === 'public' ? 'public' : 'private'}" title="${r.visibility === 'public' ? 'Anyone can find this table in Open tables.' : 'Only friends with an accepted invitation can join.'}">${r.visibility === 'public' ? `${ico('globe')} Public table` : `${ico('lock')} Private table`}</span><button class="btn ghost small" data-act="toggleVisibility">${r.visibility === 'public' ? 'Make private' : 'Make public'}</button></div>` : ''}
        ${inviteFriendsHTML()}
      </section>
      <section class="panel">
        <div class="row" style="justify-content:space-between">
          <h3>Players <span class="label">${n} joined</span></h3>
          ${isHost ? stepper : `<span class="label">${r.seats} seats</span>`}
        </div>
        <p class="hint seat-status" id="seat-why" style="text-align:left;margin:8px 0 0">${esc([seatStatus, lessWhy, moreWhy].filter(Boolean).join(' '))}</p>
        <ul class="seats">${seats.join('')}</ul>
        ${isHost && n >= 2 ? `<div class="row seat-tools" style="justify-content:space-between"><button class="btn ghost small" data-act="shuffleSeats">${ico('shuffle')} Shuffle seats</button><span class="hint">${S.seatPick ? 'Now tap the seat to swap with (tap the swap button again to cancel).' : 'Tap the swap button on two players to swap their seats.'}</span></div>` : ''}
        ${isHost && open > 0 ? `<div class="row" style="margin-top:12px"><button class="btn ghost small" data-act="addBot">+ Add a bot</button><button class="btn ghost small" data-act="fillBots">Fill ${open} open seat${open === 1 ? '' : 's'} with bots</button></div>` : ''}
      </section>
      ${opts ? `<details id="fold-options" class="panel fold"><summary><span class="fold-title">Game options</span><span class="fold-hint">${esc(optionsSummary(g, r))}</span></summary><div class="opts">${opts}</div>${isHost ? '' : '<p class="hint" style="margin-top:8px">Only the host can change these.</p>'}</details>` : ''}
      ${
        isHost
          ? `<div class="start-bar"><button class="btn big" data-act="start">Start game${open > 0 ? ` <small>with ${open} bot${open === 1 ? '' : 's'}</small>` : ''}</button></div>`
          : `<div class="start-bar wait"><p class="label" style="text-align:center;margin:0">Waiting for the host to start… ${esc(seatStatus)}</p></div>`
      }
    </main>`);
    refreshVoiceUI();
  }

  // ------------------------------------------------------------ player stats
  const statsGame = (id) => gameMeta(id) || { id, name: id, icon: '🎴' }; // the id too, so a game's mark still shows without its menu entry
  const KIND_NOTE = { team: 'team game: a win means your team won', coop: 'co-operative: the whole table wins or loses together' };
  const fmtDate = (iso) => { try { return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }); } catch { return ''; } };

  /** The statistics block of a profile. Bot seats and games left without a penalty are never counted (the server leaves them out). */
  /**
   * This week's board for one game (the last 7 days, opted-in players only) and the player's own switch for it, which is off
   * by default. The board is public and read-only.
   */
  /**
   * The skill-rating board for this game: lifetime, or this UTC month (Lifetime / This month). Nothing is shown while the
   * ratings are off on the server. Only people who turned on the boards appear, with at least 5 rated games in the scope.
   */
  /** The skill ratings for one game: what they mean, all-time or this month, the board, and the switch that shows you on it. */
  function ratingBoardHTML(P, meta) {
    // Hidden until the server has confirmed the ratings are on; a board that belongs to another game is never shown.
    if (P.ratingsEnabled !== true) return '';
    const b = P.ratingBoard && P.ratingBoard.game === P.game ? P.ratingBoard : null;
    const month = P.ratingScope === 'month', best = P.ratingScope === 'best';
    const seg = (scope, label) => `<button type="button" class="seg-btn" data-act="ratingScope" data-scope="${scope}" aria-pressed="${(month ? 'month' : best ? 'best' : 'lifetime') === scope}">${label}</button>`;
    const rows = !b ? skeletonRows(4, 'Loading ratings…')
      : b.failed ? '<p class="hint" style="text-align:left">Could not load the ratings. Try again in a moment.</p>'
      : (b.board || []).length ? `<ol class="board-list">${b.board.map((r, i) => `<li class="${S.username && r.username === S.username ? 'me' : ''}"><span class="bl-rank">${i + 1}</span><span class="bl-name">${esc(r.displayName)}</span><b class="bl-val">${r.rating}</b><small class="bl-sub">${r.ratedGames} games</small></li>`).join('')}</ol>`
      : `<p class="hint" style="text-align:left">Nobody has 5 rated ${esc(meta.name)} games ${month ? 'this month' : 'yet'}.</p>`;
    const on = !!(P.data && P.data.profile && P.data.profile.leaderboardOptIn);
    // Your own rating is shown even when you are not on the boards (the board lists opted-in players only).
    const when = month ? ' this month' : '';
    const mine = P.data && b && b.me !== undefined ? (b.me
      ? `<p class="hint" style="text-align:left">Your ${best ? 'best' : 'rating'}: <b>${Math.round(b.me.rating)}</b> from ${b.me.ratedGames} rated games${when}.</p>`
      : `<p class="hint" style="text-align:left">You have no rated games here${when} yet.</p>`) : '';
    const switchBtn = P.data ? `<button type="button" class="btn ghost small" data-act="boardOptIn" aria-pressed="${on}">${on ? 'On: your name is on the boards' : 'Off: your name is not on the boards'}</button>` : '';
    return `<section class="progress-card" aria-label="Skill ratings for ${esc(meta.name)}">
      <h3 class="stat-h">Skill ratings</h3>
      <p class="hint" style="text-align:left">Everyone starts at 1000. Beating stronger players raises your rating, losing to weaker ones lowers it. You get a rating after your first rated game. A player appears on the boards after 5 rated games.</p>
      <div class="seg" role="group" aria-label="Rating period">${seg('lifetime', 'All time')}${seg('best', 'Best')}${seg('month', 'This month')}</div>
      ${mine}
      ${rows}
      <div class="board-foot">${switchBtn}<small>Your results stay on your profile either way.</small></div>
    </section>`;
  }

  /** Account level (from time played) and penalised leaves. `pr` is the progress the server sends; nothing when absent. */
  function progressHTML(pr, interactive = true) {
    // Own profile: `account` carries the level bar. Another player's profile has only `level`, so it shows the level alone.
    if (!pr || (!pr.account && (pr.level === undefined || pr.level === null))) return '';
    const a = pr.account || null;
    const level = a ? a.level : pr.level;
    const pct = a && a.need ? Math.min(100, Math.round((a.into / a.need) * 100)) : 0;
    const levelBlock = a
      ? `<div class="pg-level"><span class="stat-v">Level ${a.level}</span><span class="stat-l">${a.minutes} min played · ${Math.max(0, a.need - a.into)} min to level ${a.level + 1}</span>
        <div class="pg-bar" role="progressbar" aria-valuemin="0" aria-valuemax="${a.need}" aria-valuenow="${a.into}" aria-label="Progress to level ${a.level + 1}"><span style="width:${pct}%"></span></div></div>`
      : `<div class="pg-level"><span class="stat-v">Level ${Number(level) || 0}</span></div>`;
    const left = pr.penalisedLeaves > 0 ? `<p class="hint" style="text-align:left">Left ${pr.penalisedLeaves} game${pr.penalisedLeaves === 1 ? '' : 's'} early (counted as a loss).</p>` : '';
    const levelUp = interactive && S.levelUp && S.levelUp.username === S.username ? `<div class="levelup-note" role="status"><b>Level up!</b> You reached level ${Number(S.levelUp.to)}. <button type="button" class="btn small" data-act="levelUpAck">Got it</button></div>` : '';
    return `<section class="progress-card" aria-label="Level">${levelUp}${levelBlock}${left}</section>`;
  }

  /** One game from "By game": the record, its skill ratings, and that game's recent results. */
  function gameDetailHTML(P) {
    const id = P.game;
    const meta = statsGame(id);
    const head = `<div class="pg-head"><button type="button" class="btn ghost small" data-act="closeGameStats">← All games</button><b>${gameMark(meta)} ${esc(meta.name)}</b></div>`;
    const st = P.data.stats;
    const g = (st.perGame || []).find((x) => x.gameId === id);
    if (!g) return `${head}${emptyState(ico('play'), 'Not played yet', 'Play this game and your record and ratings show up here.')}`;
    const tile = (label, value, cls = '') => `<div class="stat-tile ${cls}"><span class="stat-v">${value}</span><span class="stat-l">${label}</span></div>`;
    const hist = P.gameHistory;
    const histHTML = !hist ? skeletonRows(4, 'Loading recent games…')
      : hist.failed ? '<p class="hint" style="text-align:left">Could not load this game’s history. Try again in a moment.</p>'
      : historyHTML({ ...hist, pages: 1 });
    return `${head}
      <div class="stat-grid">
        ${tile('Played', g.played)}
        ${tile('Wins', g.wins, 'good')}
        ${tile('Losses', g.losses)}
        ${tile('Win rate', g.winRate === null ? '–' : g.winRate + '%')}
        <!-- The raw per-match score ("Highest score") is the legacy scoring and is not shown. The skill rating replaces it once it is live (design/scoring-skill-ratings.md). -->
      </div>
      ${ratingBoardHTML(P, meta)}
      <h3 class="stat-h">Recent ${esc(meta.name)} games</h3>
      ${histHTML}`;
  }

  /** Your own goals and streak in one place (own profile only): today's daily goal, your win streak, and where the boards are. */
  function goalsHTML(s) {
    const t = s.today;
    const streak = s.streak || { current: 0, best: 0 };
    const goal = t ? Number(t.goal) : 3, n = t ? Math.min(goal, Number(t.games)) : 0;
    const daily = !t ? '–' : t.done ? 'Done today' : `${Number(t.games)} of ${goal} games today`;
    return `<section class="goals-panel" aria-label="Goals and streak">
      <div class="goal-tile"><b>Daily goal</b><span>${daily}</span><i class="end-pegs" aria-hidden="true">${Array.from({ length: Math.min(goal, 10) }, (_, i) => `<i class="${i < n ? 'on' : ''}"></i>`).join('')}</i><small>Finish ${goal} games in any 24 hours.</small></div>
      <div class="goal-tile"><b>Win streak</b><span>${Number(streak.current)} now · best ${Number(streak.best)}</span><small>Wins in a row in scored games.</small></div>
      <div class="goal-tile goal-boards"><b>Rating boards</b><small>See where you stand in every game.</small><button type="button" class="btn ghost small" data-act="openLeadersPage">Open Leaders</button></div>
    </section>`;
  }

  /** The record on one card: how many games, how they went as one bar, and the favourite game. */
  function recordHTML(s, fav, own) {
    const rest = Math.max(0, s.played - s.wins - s.losses), part = (n, cls) => (n ? `<i class="${cls}" style="flex-grow:${n}"></i>` : '');
    const tile = (label, value, cls = '') => `<div class="stat-tile ${cls}"><span class="stat-v">${value}</span><span class="stat-l">${label}</span></div>`;
    return `<section class="record-card" aria-label="Record">
      <div class="stat-grid">${tile('Games played', s.played)}${tile('Wins', s.wins, 'good')}${tile('Losses', s.losses)}${tile('Win rate', s.winRate === null ? '–' : s.winRate + '%')}${own ? '' : `${tile('Win streak', s.streak.current)}${tile('Best streak', s.streak.best)}`}</div>
      <div class="record-bar" aria-hidden="true">${part(s.wins, 'w')}${part(rest, 'd')}${part(s.losses, 'l')}</div>
      ${fav ? `<p class="record-fav">${gameMark(fav)}<span>Favourite game <b>${esc(fav.name)}</b></span></p>` : ''}
      <p class="hint">Ties share the win. Leaving while others are still playing counts as a loss.</p>
    </section>`;
  }

  function statsHTML(s, interactive = true, own = false) {
    if (!s || !s.played) return (own && s ? goalsHTML(s) : '') + progressHTML(s && s.progress, interactive) + emptyState(ico('play'), 'No finished games yet', 'Finish a game with friends or bots and your record shows up here. Leaving while others are still playing counts as a loss.');
    const fav = s.favouriteGame ? statsGame(s.favouriteGame) : null;
    const games = s.perGame.map((g) => {
      const meta = statsGame(g.gameId);
      const tag = interactive ? 'button' : 'div';
      return `<${tag} class="stat-game${interactive ? ' stat-game-btn' : ''}"${interactive ? ` type="button" data-act="openGameStats" data-game="${esc(g.gameId)}" aria-label="${esc(meta.name)}: details"` : ''}><span class="stat-game-name">${gameMark(meta)} ${esc(meta.name)}${KIND_NOTE[g.kind] ? ` <small class="stat-kind" title="${esc(KIND_NOTE[g.kind])}">${g.kind === 'coop' ? 'co-op' : 'teams'}</small>` : ''}</span><span class="stat-game-rec">${g.wins}W · ${g.losses}L</span><span class="stat-bar" aria-hidden="true"><i style="width:${g.winRate || 0}%"></i></span><span class="stat-game-pct">${g.winRate === null ? '–' : g.winRate + '%'}</span>${g.best !== null && g.bestLabel ? `<span class="stat-game-best">${esc(g.bestLabel)}: <b>${esc(g.bestText)}</b></span>` : ''}</${tag}>`;
    });
    const recent = s.recent.map((r) => `<span class="stat-chip ${r.unscored ? '' : r.draw ? 'd' : r.won ? 'w' : 'l'}" title="${esc(statsGame(r.gameId).name)} · ${esc(fmtDate(r.finishedAt))}${r.unscored ? ' · solo run, no result' : ''}">${gameMark({ id: r.gameId, icon: statsGame(r.gameId).icon })}<b>${r.unscored ? '–' : r.draw ? 'D' : r.won ? 'W' : 'L'}</b></span>`).join('');
    return `
      ${progressHTML(s.progress, interactive)}
      ${own ? goalsHTML(s) : ''}
      ${recordHTML(s, fav, own)}
      <h3 class="stat-h">By game</h3>
      <div class="stat-games">${games.slice(0, 6).join('')}</div>${games.length > 6 ? `<details class="stat-more"><summary>${games.length - 6} more games</summary><div class="stat-games">${games.slice(6).join('')}</div></details>` : ''}
      ${s.recent.length ? `<h3 class="stat-h">Last ${s.recent.length} game${s.recent.length === 1 ? '' : 's'} <small>(newest first${s.history && s.history.trimmed ? `, from the last ${s.history.keptMonths} months` : ''})</small></h3>
      <div class="stat-recent">${recent}</div>` : ''}`;
  }

  function openActivityLog() {
    const entries = (S.view && (S.view.playLog || S.view.log)) || []; // playLog: lines written for the sheet (a game's log can be its feed's raw events)
    const overlay = document.createElement('div');
    overlay.className = 'overlay activity-overlay';
    overlay.innerHTML = `<div class="sheet activity-sheet" data-stop="1"><div class="row" style="justify-content:space-between"><h2>Game log</h2><button class="btn ghost small" data-log-close>Close</button></div>${entries.length ? `<ol class="activity-list">${entries.slice(-60).reverse().map((e) => `<li><span>${esc(logLine(e))}</span></li>`).join('')}</ol>` : '<p class="hint">No plays yet.</p>'}</div>`;
    overlay.addEventListener('click', (e) => { if (e.target === overlay || e.target.closest('[data-log-close]')) overlay.remove(); });
    document.body.appendChild(overlay);
  }

  /**
   * A bot is playing a seat for a person who left or went offline: a small robot on that player's seat or list row, removed
   * again when they come back. Games mark their players with data-pid; this works the same for every game.
   */
  function markStandIns(root) {
    if (!root || !S.room) return;
    const standIn = new Set((S.room.members || []).filter((m) => m.standIn).map((m) => m.id));
    root.querySelectorAll('[data-pid]').forEach((el) => {
      if (el.classList.contains('ludo-token')) return;
      const want = standIn.has(el.dataset.pid);
      const has = el.querySelector('.standin');
      if (want && !has) {
        const m = S.room.members.find((x) => x.id === el.dataset.pid);
        const badge = document.createElement('span');
        badge.className = 'standin';
        badge.setAttribute('role', 'img');
        badge.setAttribute('aria-label', `A bot is playing for ${m ? m.name : 'this player'}`);
        badge.title = `A bot is playing for ${m ? m.name : 'this player'} until they come back`;
        badge.innerHTML = '<b>bot</b>';
        (el.querySelector(':scope > .av') || el.querySelector('.sl-pname, .pr-pn > b, .ludo-player > b') || el).appendChild(badge);
      } else if (!want && has) has.remove();
    });
  }
  let standInWatch = null;
  function watchStandIns() {
    if (standInWatch || typeof MutationObserver === 'undefined') return;
    let queued = false;
    standInWatch = new MutationObserver(() => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => { queued = false; if (S.room && S.view) markStandIns($app); });
    });
    standInWatch.observe($app, { childList: true, subtree: true });
  }

  /** The Ready gate as a game sees it: whether this seat is seated and ready, and who the table still waits for (null when no gate). */
  function gateInfo() {
    const gate = S.room && S.room.status === 'playing' && S.room.gate;
    if (!gate) return null;
    const nameOf = (id) => { const m = S.room.members.find((x) => x.id === id); return m ? m.name : 'Someone'; };
    return {
      seated: S.room.members.some((m) => m.id === S.id && !m.bot),
      youReady: gate.ready.includes(S.id),
      ready: gate.ready.length,
      total: gate.ready.length + gate.waiting.length,
      waiting: gate.waiting.map(nameOf),
    };
  }

  /**
   * Ready is shown where the game's next thing happens: a game's round summary or bid panel carries its own Ready box
   * (marked data-ready-here); every other game gets it in place of the status line just above the hand. It never covers the table,
   * and while you have not pressed it the bid panels are hidden (the table accepts no moves until everybody is ready).
   */
  /* Until everybody at the table has pressed Ready, it takes no input from anybody, also not from those who have: every press, drag and key on the game is stopped before it
     reaches the game. The Ready box, the top bar, chat, and the leave, rules and player-card buttons stay usable. The server refuses moves too. */
  const GATE_OPEN_ACTS = new Set(['readyUp', 'leave', 'activityLog', 'showRules', 'playerCard', 'toggleTools', 'rules']);
  // the table's top bar (data-table-tools): leaving, rules, reactions and sound stay open; a game's own buttons in it (Resign) do not
  const TOOLBAR_OPEN = new Set(['leave', 'rules', 'emotes', 'sound', 'tableMusic', 'tableLook', 'copyLink', 'gameSettings', 'chat', 'toggleTools', 'showRules', 'activityLog', 'voiceRoster']);
  const gateGuard = (e) => {
    if (!$app.classList.contains('gate-shut')) return;
    const t = e.target;
    if (!(t instanceof Element)) return;
    if (t.closest('.ready-box, .v2-top, .v2-bar, .chat, [data-chat], [data-keep-open], .bell-panel')) return; // the bell's friend requests are app chrome, not game moves
    const act = t.closest('[data-act]');
    if (e.type === 'keydown' && e.key === 'Tab') {
      e.stopPropagation(); // keep native focus navigation, including Shift+Tab
      return;
    }
    const toolbarRules = t.closest('[data-toolbar-rules]');
    const ctl = t.closest('button, a, [role="button"]');
    const inTools = !!t.closest('[data-table-tools]');
    const toolOpen = inTools && ctl && Object.values(ctl.dataset).some((v) => TOOLBAR_OPEN.has(v));
    if (toolbarRules || toolOpen || (act && GATE_OPEN_ACTS.has(act.dataset.act))) {
      // Let these buttons generate a native click without activating game keyboard shortcuts.
      if ((toolbarRules || toolOpen || act?.dataset.act === 'toggleTools') && e.type === 'keydown' && (e.key === 'Enter' || e.key === ' ')) e.stopPropagation();
      return;
    }
    e.stopPropagation(); e.preventDefault();
  };
  ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'mousedown', 'mouseup', 'touchstart', 'touchmove', 'touchend', 'click', 'dblclick', 'keydown', 'keyup', 'beforeinput', 'paste', 'drop', 'dragstart'].forEach((type) => $app.addEventListener(type, gateGuard, { capture: true, passive: false }));

  /** Text boxes, number boxes and sliders of the game are off while the table waits for Ready (a phone's keyboard does not open on them), and on again after. */
  function shutFields(shut) {
    if (shut) $app.querySelectorAll('.wz :is(input, textarea, select):not(:disabled)').forEach((el) => { if (!el.closest('.ready-box, .chat, [data-chat], [data-keep-open], [data-table-tools]')) { el.disabled = true; el.dataset.gateShut = ''; } });
    else $app.querySelectorAll('[data-gate-shut]').forEach((el) => { el.disabled = false; delete el.dataset.gateShut; });
  }

  /** The Ready bar: shown while the table waits for everybody to press Ready (the first round, and each round between). Generic for every game. */
  function placeReady() {
    const room = S.room;
    const gate = gateInfo();
    $app.classList.toggle('ready-wait', !!gate); // while the table waits, the bid panels keep their place and stop taking input
    $app.classList.toggle('gate-locked', !!(gate && gate.seated && !gate.youReady)); // this seat must press Ready before anything else
    $app.classList.toggle('gate-shut', !!(gate && gate.seated)); // nobody plays or types before the whole table is ready
    shutFields(!!gate);
    // The Ready strip is fixed to the viewport, so the table never changes size when it comes or goes.
    // Use the app root as a fallback for a shared gate on a game without a .wz wrapper.
    const root = $app.querySelector('.wz') || (gate ? $app : null);
    if (root && !$app.querySelector('.ready-slot')) root.insertAdjacentHTML('beforeend', '<div class="ready-slot" aria-live="polite"></div>');
    const slot = $app.querySelector('.ready-slot');
    if (!slot) return;
    slot.innerHTML = '';
    if (!gate || room.status !== 'playing') return;
    if ($app.querySelector('[data-ready-here]')) return; // keep a game's own Ready box, such as a round summary
    slot.innerHTML = CardTable.readyBox({ gate }, { title: 'Ready to continue?' }).replace('data-ready-here', 'data-ready-here data-ready-placed');
  }

  // Games redraw the whole table on every state change. A sheet that was already up (same title) is marked settled, so it does
  // not replay its entrance: the shared fix for every game, instead of a per-game rule.
  let shownOverlayTitles = new Set();
  function markSettledOverlays(root, resultVisible) {
    if (!resultVisible) {
      shownOverlayTitles.clear();
      return;
    }
    const titles = new Set();
    root.querySelectorAll('.overlay').forEach((ov) => {
      const title = ((ov.querySelector('h2') || ov).textContent || '').trim().slice(0, 120);
      if (!ov.getClientRects().length) return; // hidden (not on screen yet): its first showing still animates
      titles.add(title);
      if (shownOverlayTitles.has(title)) ov.classList.add('settled');
    });
    shownOverlayTitles = titles;
  }

  function renderGame() {
    lastAppHtml = null; // the game draws the root itself, so the last home or lobby markup is no longer on screen
    const gameId = S.room.gameId;
    const unavailable = '<div class="page"><p>This game is not available in your browser version. Reload the page.</p></div>';
    // games load the first time their table opens (public/game-loader.js); draw the table again once the script is in
    if (window.TvGames && window.TvGames.knows(gameId) && !window.TvGames.isLoaded(gameId)) {
      // the game's own piece on the table, the waiting pegs, and one of its rules to read meanwhile
      const g = gameMeta(gameId), tip = g && g.rules && g.rules.length ? g.rules[Math.floor(Math.random() * g.rules.length)] : '';
      paintApp(`<div class="page load-game" role="status"><span class="load-piece" aria-hidden="true">${gameMark(g || { id: gameId, icon: "" })}</span>${HOP}<p class="lg-line">Loading the game…</p>${tip ? `<p class="lg-tip">${esc(tip)}</p>` : ''}</div>`);
      // a callback only draws if this table is still on screen with its view
      const tableCode = S.room.code;
      const stillHere = () => S.room && S.room.code === tableCode && S.room.gameId === gameId && S.view;
      window.TvGames.ensure(gameId).then(
        () => { if (stillHere()) renderGame(); },
        () => { if (stillHere()) paintApp(unavailable); },
      );
      return;
    }
    const plugin = plugins[gameId];
    if (!plugin || !S.view) {
      paintApp(unavailable);
      return;
    }
    const focusedResultAction = document.activeElement?.closest('.end-actions button, .end-bar button')?.dataset.act;
    const r = S.room;
    if (r.status === 'finished' && (!S.endFlow || S.endFlow.code !== r.code)) S.endFlow = { code: r.code, start: Date.now() - Math.max(0, (r.outcome && r.outcome.sinceMs) || 0) + Math.max(0, (r.outcome && r.outcome.playMs) || 0), timer: null };
    const resultVisible = r.status !== 'finished' || (r.outcome && r.outcome.endedEarly) || Date.now() - S.endFlow.start >= END_BOARD_MS + END_WINNER_MS; // whoever pressed End game has seen the board: the result comes at once
    plugin.render($app, S.view, {
      resultVisible,
      room: S.room,
      gate: gateInfo(),
      game: gameMeta(S.room.gameId),
      isHost: S.room.hostId === S.id,
      activityLog: () => { if (!S.room || S.room.gameId !== 'gofish') openActivityLog(); },
      // nothing is sent before everybody has pressed Ready (the page guard above and the server refuse it too)
      // a watcher can see the board but cannot play it: no action is sent (the server would refuse it anyway)
      act: (action) => { if (isSpectator()) { toast('You are watching this table'); return; } if (!gateInfo()) send({ t: 'act', action }); },
      ready: () => send({ t: 'ready' }), // this seat is ready for the next round (or the first)
      // a game that redraws its own table (Sudoku does, between app renders) calls this, so the Ready bar and the board lock come back with it
      // a game redrew its own table: the Ready bar goes back, and at the end the shared result (its actions, the XP card) with it
      refreshReady: () => { if (S.room && S.room.status === 'finished') { if (!$app.classList.contains('endhold') && !$app.querySelector('.end-actions')) endFlow('', true); } else placeReady(); },
      leave: () => (soloGame() ? send({ t: 'leave', endGame: true }) : requestLeave()), // a solo game's button ends it
      rematch: () => send({ t: 'rematch' }),
      showRules: () => showRules(S.room.gameId),
      connection: `${viewConnection}.${tableVisit}`,
      rerender: render,
      toast,
    });
    placeWatchers();
    placeVoiceRoster();
    placeReady();
    markStandIns($app);
    watchStandIns();
    watchToolbar();
    const statusText = $app.querySelector('.ludo-status b, .tm-status-guidance, .wz-status > span');
    announceStatus(statusText ? statusText.textContent : '');
    unifyToolbar();
    addSettingsChip();
    refreshVoiceUI();
    endFlow(focusedResultAction, resultVisible);
    markSettledOverlays($app, resultVisible); // endFlow has updated .endhold, so layout reflects what will be shown
    if (CardTable.feed) CardTable.feed.sync($app, S.room.gameId, S.view, S.room.code);
    const bar = $app.querySelector('.wz-status');
    if (bar) {
      bar.insertAdjacentHTML('beforeend', '<span class="ct-timer" hidden></span>');
      bar.insertAdjacentHTML('beforeend', '<div class="ct-timebar" aria-hidden="true"><i></i></div>');
    }
    updateTimer();
    autoHowTo();
    syncCoach();
  }

  // ------------------------------------------------------------ end of a game
  const END_BOARD_MS = 2600; // the finished table stays visible (the last shot plays out on top of this)
  const END_WINNER_MS = 1400; // then the "<name> won" pop-up, where the game has no result sheet of its own
  /** Board → winner pop-up → result with Leave / Play again (or a vote). Every game's own result sheet stays hidden until the last stage. */
  /**
   * Game over: per person, this match's change, the monthly rating (and this match's change in it), and the all-time rating
   * in this game. `ratings` maps player id to { rated, reason, matchDelta, monthDelta, monthRating, lifetimeRating }; a player
   * without an entry shows dashes (the answer may still be on its way).
   */
  /** state: 'loading' (asking the server), 'pending' (game saved, ratings still updating), 'ready', or 'unavailable'. */
  function endRatingHTML(rows, gameName, ratings, state = 'ready') {
    const people = rows.filter((x) => !x.isBot);
    if (!people.length) return '';
    const game = esc(gameName || 'Game');
    const mine = people.find((x) => x.id === S.id);
    const signed = (n) => (n > 0 ? '+' : n < 0 ? '−' : '±') + Math.abs(Math.round(n));
    const num = (n) => (Number.isFinite(n) ? String(Math.round(n)) : '–');
    const note = mine && !mine.saved ? '<p class="xp-note">Guest games are not kept. Sign in to keep your ratings.</p>' : '';
    const waiting = state === 'loading' || state === 'pending';
    const none = waiting ? '…' : '–';
    const body = people.map((x) => {
      const me = Boolean(mine) && x.id === S.id;
      const name = me ? 'You' : esc(x.name || 'Player');
      const guest = x.saved ? '' : '<small class="xp-tag">guest</small>';
      const left = x.penalised ? '<small class="xp-tag">left early</small>' : '';
      const q = ratings && x.saved ? ratings[x.id] : null;
      // All time shows this match's change in brackets, e.g. 1520 (+10); This month shows its own change the same way
      let allTime = none;
      let month = none;
      let best = none;
      if (q) {
        const pendingMatch = !q.rated && q.reason === null && waiting; // this match's change is still on its way
        const match = q.rated && q.matchDelta !== null ? ` (${signed(q.matchDelta)})` : pendingMatch ? ' (…)' : '';
        const unrated = !q.rated && !pendingMatch ? ' <small class="xp-tag">unrated</small>' : '';
        allTime = `${num(q.lifetimeRating)}${match}${unrated}`;
        month = q.monthRating !== null ? `${num(q.monthRating)}${q.monthDelta !== null ? ` (${signed(q.monthDelta)})` : ''}` : '–';
        best = q.bestRating !== null && q.bestRating !== undefined ? num(q.bestRating) : '–';
      }
      return `<tr${me ? ' class="me"' : ''}><th scope="row">${name} ${guest}${left}</th><td>${allTime}</td><td>${month}</td><td>${best}</td></tr>`;
    }).join('');
    const status = { loading: 'Loading ratings…', pending: 'Updating ratings…', unavailable: 'Ratings are not available right now.' }[state] || '';
    // role=status stays outside any busy region, so the loading and updating text is announced
    const statusLine = status ? `<p class="xp-status" role="status">${status}</p>` : '';
    const table = `<div class="xp-table xp-table-rating"><table class="xp-grid" aria-label="${game} ratings for each player"><thead><tr><th scope="col">Player</th><th scope="col">All time</th><th scope="col">This month</th><th scope="col">Best</th></tr></thead><tbody>${body}</tbody></table></div>`;
    return `<section class="end-xp" aria-label="${game} ratings for this game">${note}${statusLine}${table}</section>`;
  }

  const CONFETTI_COLORS = ['#ffd76e', '#ff7a7a', '#7ad7ff', '#9dffb0', '#c9a7ff', '#ffffff'];
  /** A short burst of falling pieces for the winner (CSS only; off for reduced motion). Spread by index, so it looks the same each time. */
  const CHEER_PAWNS = ['red', 'blue', 'yel', 'grn', 'pur', 'org'];
  function confettiHTML(cheer, count = 36) {
    const kind = /^cheer-[a-z]+$/.test(cheer || '') ? cheer : '';
    const pieces = Array.from({ length: kind ? 26 : count }, (_, i) => {
      const x = (i * 37) % 100;
      const d = ((i * 53) % 90) / 100;
      const dx = ((i * 29) % 60) - 30;
      const r = kind && !/stars|cards|coins/.test(kind) ? ((i * 97) % 80) - 40 : ((i * 97) % 720) - 360;
      return `<i style="--x:${x}%;--d:${d.toFixed(2)}s;--dx:${dx}px;--r:${r}deg;--c:${CONFETTI_COLORS[i % CONFETTI_COLORS.length]};--p:var(--pawn-${CHEER_PAWNS[i % CHEER_PAWNS.length]})"></i>`;
    }).join('');
    return `<div class="confetti ${kind}" aria-hidden="true">${pieces}</div>`;
  }
  function endFlow(focusedResultAction, resultVisible) {
    const r = S.room;
    if (!r || r.status !== 'finished') { $app.classList.remove('endhold', 'endpeek'); return; }
    const f = S.endFlow;
    clearTimeout(f.timer);
    if (!f.levelDone) {
      // The result is written in the background and can finish later than the screen: refresh now and again shortly after
      // (a retry may still be writing). Leaving the table does not cancel these.
      f.levelDone = true;
      scheduleLevelRefresh();
      announceCoins();
    }
    const t = Date.now() - f.start;
    const stage = resultVisible ? 'result' : t < END_BOARD_MS ? 'board' : 'winner';
    $app.classList.toggle('endhold', stage !== 'result');
    if (stage !== 'result') f.timer = setTimeout(() => { if (S.room && S.room.code === f.code && S.room.status === 'finished') render(); }, (stage === 'board' ? END_BOARD_MS : END_BOARD_MS + END_WINNER_MS) - t + 30);
    // A game that draws its own result sheet already names the winner there: a second "won!" pop-up would announce it twice.
    if (stage === 'winner' && !$app.querySelector('.overlay, .ludo-end')) {
      const w = (r.outcome && r.outcome.winners) || [];
      const names = w.map((x) => (x.id === S.id ? 'You' : x.name));
      // a solo game ended early by the player: the score counts as the game ended, nobody has won
      const text = r.outcome.endedEarly ? 'Game ended' : !names.length ? 'Game over' : names.length === 1 ? (w[0].id === S.id ? 'You won!' : `${esc(names[0])} won!`) : `${esc(names.join(' & '))} won!`;
      // a burst of confetti for a winner, once per game (a later redraw of the same pop-up does not replay it)
      const won = w.some((x) => x.id === S.id);
      const burst = won && !f.celebrated ? confettiHTML(S.cheer) : '';
      if (won) f.celebrated = true;
      $app.insertAdjacentHTML('beforeend', `<div class="end-pop" role="status" aria-live="polite">${burst}<div class="end-pop-card"><div class="end-pop-ico" aria-hidden="true"></div><b>${text}</b></div></div>`);
    }
    if (stage === 'result') {
      const spectator = isSpectator();
      const isHost = r.hostId === S.id;
      const humans = r.members.filter((m) => !m.bot);
      const voters = humans.filter((m) => m.id !== r.hostId).length;
      const votes = (r.votes || []).filter((id) => id !== r.hostId).length;
      const mine = (r.votes || []).includes(S.id);
      const again = r.cup ? '' : r.daily ? (S.daily && S.daily.mine && S.daily.day === r.daily.day ? '<button class="btn" type="button" data-act="dailyShare">Share your result</button>' : '')
        : isHost ? '<button class="btn" type="button" data-act="endAgain">Play again</button>'
        : spectator ? ''
        : `<button class="btn${mine ? ' ghost' : ''}" type="button" data-act="endVote">${mine ? 'Voted ✓ (tap to undo)' : 'Vote to play again'}</button>`;
      const count = r.cup ? '<span class="hint end-votes">The result is on the cup card in your plans.</span>' : voters ? `<span class="hint end-votes">${isHost ? 'Players who want another game' : 'Votes to play again'}: <b>${votes}/${voters}</b></span>` : '';
      const ended = r.outcome && r.outcome.endedEarly ? '<b class="end-early" role="status">Game ended</b>' : '';
      const html = `${ended}<div class="row end-actions">${again}<button class="btn ghost" type="button" data-act="endLeave">Leave game</button></div>${count}`;
      for (const b of $app.querySelectorAll('button')) {
        if (!Object.values(b.dataset).includes('again') || b.dataset.act) continue;
        const row = b.closest('.row') || b.parentElement;
        row.classList.add('end-actions-wrap');
        row.innerHTML = html;
      }
      // Games whose non-host sees only a hint (no button) are covered by the row of the host button; if none was found, add a bar.
      for (const h of $app.querySelectorAll('.overlay .hint, .ludo-end .hint')) if (/waiting for the host/i.test(h.textContent)) h.remove();
      if (!$app.querySelector('.end-actions')) {
        // No action row in this game (the non-host view): the shared actions go inside the result sheet, so they scroll with
        // the XP card. The fixed bar is only for a screen with no sheet.
        const inSheet = $app.querySelector('.overlay .sheet') || $app.querySelector('.ludo-end');
        if (inSheet) inSheet.insertAdjacentHTML('beforeend', `<div class="end-bar end-bar-in">${html}</div>`);
        else $app.insertAdjacentHTML('beforeend', `<div class="end-bar">${html}</div>`);
      }
      // A game can end while a sheet of its own (Hands, Stages) has focus: that control is replaced, so focus would fall to the page.
      // Focus a visible Stages sheet, restore the prior result action, or focus the first action on arrival.
      // A rules sheet open on the page keeps focus: the result behind it must not take it.
      if ((!document.activeElement || document.activeElement === document.body) && !document.querySelector('body > .overlay')) {
        // the action that had focus if it is still there (a redraw can replace it), otherwise the first action
        const back = (focusedResultAction && Array.from($app.querySelectorAll('.end-actions button, .end-bar button')).find((b) => b.dataset.act === focusedResultAction))
          || $app.querySelector('.end-actions button, .end-bar button');
        ($app.querySelector('[aria-labelledby="sr-phases-title"] button[data-sr="closePhases"]') || back)?.focus({ preventScroll: true });
      }
      // The game-over reminder: the one stronger prompt for a guest, placed by the end actions (never during play)
      const gameNudge = guestNudge('gameover');
      if (gameNudge) { const anchor = $app.querySelector('.end-actions-wrap, .end-bar'); (anchor || $app).insertAdjacentHTML(anchor ? 'beforebegin' : 'beforeend', gameNudge); }
      const sheetNow = $app.querySelector('.overlay .sheet') || $app.querySelector('.ludo-end');
      const winners = r.outcome.endedEarly || r.members.length < 2 ? [] : (r.outcome.winners || []).map((w) => r.members.find((m) => m.id === w.id)).filter(Boolean).slice(0, 4);
      if (sheetNow && winners.length && winners.length < r.members.length && !sheetNow.querySelector('.end-stars')) sheetNow.insertAdjacentHTML('afterbegin', `<div class="end-stars" aria-hidden="true">${winners.map((m) => `<span>${avatar(m)}</span>`).join('')}</div>`);
      if (r.daily) { const row = $app.querySelector('.end-actions-wrap'); if (row) row.insertAdjacentHTML('beforebegin', together.dailyEndHTML()); }
      const tonight = scoreHTML(r, 2), actionsRow = $app.querySelector('.end-actions-wrap');
      if (tonight && !$app.querySelector('.tonight')) { if (actionsRow) actionsRow.insertAdjacentHTML('beforebegin', tonight); else if (sheetNow) sheetNow.insertAdjacentHTML('beforeend', tonight); }
      const xpRows = (r.outcome && r.outcome.xp) || [];
      const totals = endTotalsState(f);
      if (xpRows.length && totals.askNow) {
        if (send({ t: 'gameTotals' })) {
          f.totalsAsked = { at: Date.now(), tries: totals.tries + 1 };
          f.sendFails = 0;
          // asked again in place (no full redraw) once the answer is due
          setTimeout(() => retryEndTotals(f), 5100);
        } else setTimeout(() => retryEndTotals(f), 1000); // not connected yet: try again shortly rather than leave the card loading
      }
      if (xpRows.length) {
        $app.querySelectorAll('.end-xp, .end-gains').forEach((n) => n.remove());
        const card = endGainsHTML(f) + endCardHTML(f);
        const wrap = $app.querySelector('.end-actions-wrap');
        const sheet = $app.querySelector('.overlay .sheet') || $app.querySelector('.ludo-end') || $app.querySelector('.overlay');
        if (wrap) wrap.insertAdjacentHTML('beforebegin', card);
        else if (sheet) sheet.insertAdjacentHTML('beforeend', card);
        else $app.insertAdjacentHTML('beforeend', card); // no result sheet at all: the bar is the only place
      }
      arrangeEnd(f);
    }
  }

  /**
   * One game-over screen for every game. Each game writes its own result (a heading, a line, its scores); this puts it, and what the
   * app adds, in one order: who won, what you earned, the scores, tonight at this table, the ratings, and the actions, which stay in
   * view. Two columns on a wide screen. "See the table" folds it away to look at the final board.
   */
  function arrangeEnd(f) {
    const row = $app.querySelector('.end-actions-wrap, .end-bar-in');
    const sheet = row && row.closest('.overlay .sheet, .ludo-end');
    if (!sheet || sheet.querySelector(':scope > .end-cols')) return;
    const had = document.activeElement; // moving a control takes its focus away
    if (!sheet.closest('.overlay')) { // Ludo writes its result beside the board: here it opens like every other
      const ov = document.createElement('div');
      ov.className = 'overlay';
      $app.appendChild(ov);
      ov.appendChild(sheet);
      sheet.classList.add('sheet');
    }
    const part = (cls, tag = 'div') => { const d = document.createElement(tag); d.className = cls; return d; };
    const cols = part('end-cols'), main = part('end-main'), side = part('end-side'), top = part('end-top'), score = part('end-score'), foot = part('end-foot');
    const title = sheet.querySelector(':scope > h2, :scope > b');
    if (title) {
      title.classList.add('end-title');
      // some games only say that it is over: say who won
      const w = (S.room.outcome && !S.room.outcome.endedEarly && S.room.outcome.winners) || [];
      if (/^game over!?$/i.test(title.textContent.trim()) && w.length && w.length < S.room.members.length) title.textContent = w.some((x) => x.id === S.id) ? (w.length > 1 ? 'You won, and you share it!' : 'You won!') : `${w.map((x) => x.name).join(' & ')} won`;
    }
    for (const n of [...sheet.childNodes]) {
      const el = n.nodeType === 1 ? n : null;
      if (el === row) foot.appendChild(n);
      else if (el && el.matches('.end-gains, .tonight, .end-xp, .guest-nudge, .dl-end')) side.appendChild(n);
      else if (el && (el === title || el.matches('.end-stars') || (el.matches('p') && !score.children.length))) top.appendChild(n);
      else score.appendChild(n);
    }
    // a game's own Leave button, for whoever is not the host, would be a second one beside the shared actions
    for (const b of score.querySelectorAll('button')) if (Object.values(b.dataset).includes('leave')) { const r = b.closest('.row'); if (r && r.querySelectorAll('button').length === 1) r.remove(); else b.remove(); }
    const gains = side.querySelector('.end-gains');
    if (gains) side.prepend(gains);
    main.append(top);
    if (score.textContent.trim() || score.children.length) main.append(score);
    const tonight = side.querySelector('.tonight');
    if (tonight) main.append(tonight);
    cols.append(main);
    if (side.children.length) cols.append(side);
    sheet.append(cols, foot);
    foot.insertAdjacentHTML('beforeend', `<button type="button" class="end-peek" data-act="endPeek" aria-label="See the table">${ico('eye')}<span>Table</span></button>`);
    sheet.classList.add('end-sheet');
    sheet.classList.toggle('fresh', !f.arrived); // the coins and bars run once, not on every redraw
    sheet.closest('.overlay').classList.add('end-ov');
    cols.scrollTop = f.scrolled || 0; // a redraw does not send you back to the top
    cols.addEventListener('scroll', () => { f.scrolled = cols.scrollTop; }, { passive: true });
    if (had && had !== document.activeElement && sheet.contains(had)) had.focus({ preventScroll: true });
    f.arrived = f.arrived || Date.now();
    if (Date.now() - f.arrived < 1500) sheet.classList.add('fresh');
    paintPeek(f);
  }
  /** The final board in view and the result folded away, or the other way round. */
  function paintPeek(f) {
    $app.classList.toggle('endpeek', !!f.peek);
    const pill = $app.querySelector('.end-back');
    if (f.peek && !pill) $app.insertAdjacentHTML('beforeend', '<button type="button" class="btn end-back" data-act="endPeek">Back to the result</button>');
    else if (!f.peek && pill) pill.remove();
  }

  /** Where the game-over ratings stand for this table: the answer, or whether another ask is due (at most three, five seconds apart). */
  function endTotalsState(f) {
    const r = S.room;
    const cached = S.gameTotals && S.gameTotals.code === r.code && r.outcome && S.gameTotals.id === r.outcome.id ? S.gameTotals : null;
    const gotTotals = cached && !cached.pending && !cached.failed ? cached : null; // only a successful final answer stops retries
    const tries = f.totalsAsked ? f.totalsAsked.tries : 0;
    const sinceAsk = f.totalsAsked ? Date.now() - f.totalsAsked.at : Infinity;
    const waiting = Boolean(cached && cached.pending);
    // A pending answer may take longer (the rebuild queue), so it gets more asks; the server answers each one on the socket.
    const maxTries = waiting ? 6 : 3;
    return { cached, gotTotals, waiting, sinceAsk, tries, maxTries, askNow: !gotTotals && sinceAsk >= 5000 && tries < maxTries };
  }

  /** What the server has answered so far about this table: { state, ratings, rewards }. */
  function endAnswer(f) {
    const t = endTotalsState(f);
    // out of retries with only a pending answer: say so, rather than "updating" with nothing left to ask for
    const gaveUp = !t.gotTotals && !!f.totalsAsked && t.tries >= t.maxTries && t.sinceAsk >= 5000;
    const state = t.gotTotals ? 'ready' : (gaveUp ? 'unavailable' : (t.waiting ? 'pending' : 'loading'));
    // the stored values show as soon as they arrive, also while the settled ones are still pending
    return { state, ratings: (t.cached && t.cached.ratings) || {}, rewards: t.cached && t.cached.rewards };
  }
  const endRows = () => (S.room.outcome && S.room.outcome.xp) || [];
  /** The game-over ratings card for the current answer. */
  const endCardHTML = (f) => { const a = endAnswer(f); return endRatingHTML(endRows(), statsGame(S.room.gameId).name, a.ratings, a.state); };

  /** What this game did for you, in one block: coins, rating, level and today's goal, then any new badges. Nothing for a watcher. */
  function endGainsHTML(f) {
    const a = endAnswer(f), rows = endRows(), mine = rows.find((x) => x.id === S.id && !x.isBot);
    if (!mine) return '';
    const tiles = [endRewardsHTML(a.rewards, rows, a.state)];
    if (mine.saved) {
      const q = a.ratings[S.id];
      if (q && Number.isFinite(q.lifetimeRating)) {
        const d = q.rated && q.matchDelta !== null ? Math.round(q.matchDelta) : null;
        const record = d > 0 && Number.isFinite(q.bestRating) && Math.round(q.lifetimeRating) >= Math.round(q.bestRating);
        tiles.push(`<section class="end-tile end-rate" aria-label="Your rating"><b>${d === null ? Math.round(q.lifetimeRating) : `${d > 0 ? '+' : d < 0 ? '−' : '±'}${Math.abs(d)} rating`}</b><span>${d === null ? 'your rating, this game was not rated' : record ? `${Math.round(q.lifetimeRating)} now, your best yet` : `${Math.round(q.lifetimeRating)} now`}</span></section>`);
      }
      if (S.account) {
        const { level, into, need } = S.account, up = S.levelUp && S.levelUp.username === S.username;
        const pct = need ? Math.min(100, Math.round((into / need) * 100)) : 0;
        tiles.push(`<section class="end-tile end-level${up ? ' up' : ''}" aria-label="Your level"><b>${up ? 'Level up! ' : ''}Level ${Number(level)}</b><i class="end-meter" aria-hidden="true"><i style="width:${pct}%"></i></i><span>${Math.max(0, need - into)} min to level ${Number(level) + 1}</span></section>`);
      }
      const day = S.today;
      if (day && Number(day.goal) > 0) {
        const n = Math.min(Number(day.games) || 0, Number(day.goal)), goal = Number(day.goal);
        tiles.push(`<section class="end-tile end-goal${day.done ? ' done' : ''}" aria-label="Your daily goal"><b>${day.done ? 'Goal met' : `${n} of ${goal}`}</b><i class="end-pegs" aria-hidden="true">${Array.from({ length: Math.min(goal, 10) }, (_, i) => `<i class="${i < n ? 'on' : ''}"></i>`).join('')}</i><span>games today</span></section>`);
      }
    }
    return `<div class="end-gains${tiles.length === 1 ? ' one' : ''}" aria-label="What you earned">${tiles.join('')}${mine.saved ? endBadgesHTML(a.rewards) : ''}</div>`;
  }

  /** What this game paid, always in words: the coins, the balance and today's limit, or why there were none. Nothing for somebody who only watched. */
  function endRewardsHTML(rew, rows, state) {
    const mine = rows.find((x) => x.id === S.id && !x.isBot);
    if (!mine) return '';
    const box = (line, more = '') => `<section class="end-tile end-coins" aria-label="Coins"><p class="end-coins-line">${line}</p>${more}</section>`;
    const n = (x) => Math.max(0, Math.round(Number(x) || 0));
    if (!mine.saved) return box('With a free account, games like this one earn you coins for the Shop.');
    if (!rew || typeof rew !== 'object') return box(state === 'loading' || state === 'pending' ? 'Counting your coins…' : 'Your coins could not be counted right now. Your balance is in the Shop.');
    const coins = n(rew.coins), cap = n(rew.cap), today = n(rew.today);
    const why = rows.filter((x) => !x.isBot).length < 2 ? 'Coins are for games with at least two people.'
      : S.room.outcome.endedEarly ? 'Coins are for games played to the end.'
      : mine.penalised ? 'Coins are for players who stay to the end.'
      : cap && today >= cap ? `You have earned today’s limit of ${cap} coins.` : '';
    const earned = coins > 0 ? `<b>+${coins} coins</b> from this game` : 'No coins from this game';
    const line = `${earned}<span class="end-total">You have <b>${n(rew.total)}</b></span>`;
    const day = coins > 0 && cap ? `<p class="end-coins-day">${today} of today’s ${cap} coins earned</p>` : coins <= 0 && why ? `<p class="end-coins-day">${why}</p>` : '';
    const team = n(rew.team) > 0 ? `<p class="end-team">Your team finished the table challenge: <b>+${n(rew.team)} coins</b></p>` : '';
    const spot = n(rew.gameDay) > 0 ? `<p class="end-team">${n(rew.gameDay)} of them for the game of the day</p>` : '';
    return box(line, `${day}${spot}${team}<button type="button" class="btn ghost small end-shop" data-act="endShop">Open the Shop</button>`);
  }
  /** The badges this game newly earned, each with its coins. */
  function endBadgesHTML(rew) {
    const badges = rew && Array.isArray(rew.badges) ? rew.badges : [];
    if (!badges.length) return '';
    return `<section class="end-tile end-new" aria-label="New badges"><h3 class="end-badges-title">${badges.length === 1 ? 'New badge' : 'New badges'}</h3><ul class="end-badges">${badges.map((b) => `<li>${badgeArt(b.art || b.id)}<span><b>${esc(b.name)}</b><small>${esc(b.text)}</small></span><em>+${Math.max(0, Math.round(Number(b.coins) || 0))} coins</em></li>`).join('')}</ul></section>`;
  }

  /** Asks for the ratings again while the game-over card is still waiting, and swaps only the card when the answer is final. */
  function retryEndTotals(f) {
    if (!S.room || S.room.status !== 'finished' || S.endFlow !== f) return;
    const t = endTotalsState(f);
    if (!t.gotTotals && t.askNow) {
      if (send({ t: 'gameTotals' })) {
        f.totalsAsked = { at: Date.now(), tries: t.tries + 1 };
        f.sendFails = 0;
        setTimeout(() => retryEndTotals(f), 5100);
        return;
      }
      // no connection: keep trying each second; after about 30 s give up, so the card says the ratings are unavailable
      f.sendFails = (f.sendFails || 0) + 1;
      if (f.sendFails < 30) { setTimeout(() => retryEndTotals(f), 1000); return; }
      f.totalsAsked = { at: Date.now() - 5000, tries: t.maxTries };
    }
    updateEndCard();
  }

  /** Replaces only the game-over ratings card (no redraw of the game). Falls back to a full redraw when there is no card yet. */
  function updateEndCard() {
    const f = S.endFlow;
    if (!S.room || S.room.status !== 'finished' || !f) return false;
    const old = $app.querySelector('.end-xp');
    if (!old) return false;
    const gains = $app.querySelector('.end-gains');
    if (gains) gains.outerHTML = endGainsHTML(f);
    old.outerHTML = endCardHTML(f);
    return true;
  }


  /** The rating board for the game on this profile page, for the chosen period. Public; the server says if ratings are off. */
  function loadRatingBoard(prof) {
    const id = prof.game;
    const gen = sessionGen;
    const scope = ['month', 'best'].includes(prof.ratingScope) ? prof.ratingScope : 'lifetime';
    const boardGen = prof.ratingBoardGen = (prof.ratingBoardGen || 0) + 1;
    prof.ratingBoard = null;
    const current = () => gen === sessionGen && S.profile === prof && prof.game === id && prof.ratingBoardGen === boardGen;
    getJson(`/api/ratings/board?game=${encodeURIComponent(id)}&scope=${scope}`)
      .then((b) => { if (current()) { prof.ratingsEnabled = b.enabled === true; prof.ratingBoard = { ...b, game: id }; render(); } })
      .catch((err) => {
        if (!current()) return;
        // ratings paused while the board was open: hide the section (its switch and board) instead of showing a load error
        if (err && err.code === 'feature_paused') prof.ratingsEnabled = false;
        prof.ratingBoard = { failed: true, game: id }; render();
      });
  }

  // ------------------------------------------------------------ events
  const actions = {
    endAgain: () => send({ t: 'rematch' }),
    endVote: () => send({ t: 'rematchVote', on: !(S.room.votes || []).includes(S.id) }),
    endLeave: () => requestLeave(),
    playerCard: (el) => openPlayerCard(el.dataset.pid),
    spectateFriend: (el) => send({ t: 'spectateFriend', username: el.dataset.username }),
    lookPart: async (el) => {
      const A = window.TvAvatars;
      if (!A || !S.avatar) return;
      const idx = LOOK_KEYS.indexOf(el.dataset.part);
      const base = A.baseOf(S.avatar);
      if (idx < 0 || !base || A.pets.includes(base) || isSpecial(base)) return;
      const parts = A.lookOf(S.avatar);
      parts[idx] = Number(el.dataset.v);
      const next = A.encodeLook(base, parts);
      if (next) await changeAvatar(next);
    },
    lookRandom: async () => {
      const A = window.TvAvatars, base = A && S.avatar && A.baseOf(S.avatar);
      if (!base || A.pets.includes(base) || isSpecial(base)) return;
      const any = (n) => Math.floor(Math.random() * n);
      const parts = A.lookMax.map(any);
      if (any(2)) parts[4] = 0; // glasses on half of them, a beard on a third
      if (any(3)) parts[5] = 0;
      await changeAvatar(A.encodeLook(base, parts));
      document.querySelector('[data-act="lookRandom"]')?.focus({ preventScroll: true });
    },
    avatar: async (el) => {
      S.avatarOpen = false;
      const fromWardrobe = el.classList && el.classList.contains('wd-pick');
      await changeAvatar(el.dataset.a);
      if (fromWardrobe) { const on = document.querySelector('.wd-pick.on'); if (on) on.focus({ preventScroll: true }); } // the redraw must not drop keyboard focus
    },
    shopTry: (el) => shopTry(el.dataset.kind, el.dataset.item),
    shopTable: (el) => openTablePreview(el),
    shopTryClear: () => { S.shop.trying = null; S.shop.tried = null; showTried(); paintShop('.wd-jumps .chip'); },
    shopWearSet: (el) => wearSet(el.dataset.item),
    shopJump: (el) => { const s = document.getElementById('shelf-' + el.dataset.kind); if (s) s.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); },
    shopBuy: (el) => shopCall('/api/me/shop/buy', { item: el.dataset.item }, 'buy', /^set-/.test(el.dataset.item) ? 'Bought the set. It is all yours.' : 'Bought. Wear it from the shop.'),
    shopWear: (el) => { const id = el.dataset.item || null, kind = el.dataset.kind || 'hat'; return shopCall('/api/me/shop/equip', { kind, id }, 'wear', kind === 'char' ? 'That is you now.' : id ? 'Now wearing it.' : 'Taken off.'); },
    scrollGames: () => document.getElementById('games')?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }),
    goHome: (el, e) => { if (e) e.preventDefault(); openPage('home'); },
    goGames: () => { if (S.page !== 'games') openPage('games'); requestAnimationFrame(() => { const el = document.getElementById('games'); if (el) el.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' }); }); },
    reloadProfile: () => loadProfile(),
    ratingScope: (el) => {
      const P = S.profile; if (!P) return;
      P.ratingScope = ['month', 'best'].includes(el.dataset.scope) ? el.dataset.scope : 'lifetime'; loadRatingBoard(P); render();
      // the redraw replaces the period button, so give keyboard focus back to the same period
      document.querySelector(`[data-act="ratingScope"][data-scope="${P.ratingScope}"]`)?.focus({ preventScroll: true });
    },
    linkGoogle: () => { beginBrowserGoogle('link'); },
    profileTab: (el) => { if (S.profile) { S.profile.tab = el.dataset.tab; S.profile.game = null; if (el.dataset.tab === 'account') loadAccountTab(); render(); } },
    openAccountTab: () => openAccountTab(),
    changePassword: async () => {
      const me = S.profile && S.profile.data && S.profile.data.profile; if (!me || !me.email) return;
      try { await withBusy('Sending the email…', () => postJson('/api/auth/forgot-password', { email: me.email })); toast(`We sent a link to ${me.email}. Open it to choose a new password.`); }
      catch (err) { toast(err.message || 'Could not send the link. Try again in a minute.'); }
    },
    forgetDevice: async (el) => {
      el.disabled = true;
      try { S.devices = (await postJson('/api/auth/devices/forget', { id: el.dataset.id })).devices; toast('That device is signed out.'); } catch (err) { toast(err.message || 'Could not sign that device out. Try again.'); loadDevices(); }
      render();
      const next = document.querySelector('.dev-list'); if (next) next.focus({ preventScroll: true });
    },
    // another player's page: the server finds the account from the username, so no id is needed here
    playerBlock: () => {
      const P = S.player; if (!P || !P.data) return;
      if (!(ws && ws.readyState === 1)) { toast('Connection lost. Reconnect, then open the profile again.'); return; } // nothing is shown as blocked unless it is sent
      if (playerBusy(P)) return;
      playerBlockAction++;
      send({ t: 'block', username: P.data.username }); P.data.blockedByMe = true; P.reporting = false; render();
      const el = document.querySelector('.pp-actions [data-act="playerUnblock"]'); if (el) el.focus(); // the redraw replaced the button
    },
    playerUnblock: () => {
      const P = S.player; if (!P || !P.data) return;
      if (!(ws && ws.readyState === 1)) { toast('Connection lost. Reconnect, then open the profile again.'); return; }
      if (playerBusy(P)) return;
      playerBlockAction++;
      send({ t: 'unblock', username: P.data.username }); P.data.blockedByMe = false; render();
      const el = document.querySelector('.pp-actions [data-act="playerBlock"]'); if (el) el.focus();
    },
    playerReport: () => {
      const P = S.player; if (!P || !P.data) return;
      P.reporting = !P.reporting;
      render();
      // the redraw replaces the focused button: focus the first reason when the menu opens, Report when it closes
      const el = document.querySelector(P.reporting ? '.report-menu .mod-btn' : '.pp-actions [data-act="playerReport"]');
      if (el) el.focus();
    },
    playerReportSend: (el) => {
      const P = S.player; if (!P || !P.data) return;
      send({ t: 'reportPlayer', username: P.data.username, reason: el.dataset.reason });
      P.reporting = false; render();
      const again = document.querySelector('.pp-actions [data-act="playerReport"]');
      if (again) again.focus();
    },
    unblock: (el) => {
      const id = el.dataset.id;
      S.blocked = (S.blocked || []).filter((b) => b.id !== id); // the server confirms with the full list straight after
      render();
      send({ t: 'unblock', id });
    },
    historyPage: (el) => loadProfile(Number(el.dataset.page) || 1),
    openGameStats: (el) => {
      const prof = S.profile;
      if (!prof || !prof.data) return;
      const id = el.dataset.game;
      prof.game = id; prof.gameHistory = null; render();
      // Apply the answer only to the same profile, still open on this game (a reload or a sign-out drops it).
      const gen = sessionGen; // another account signed in or out since the click: its answer is not for this screen
      const current = () => gen === sessionGen && S.profile === prof && prof.game === id;
      getJson(`/api/me/history?game=${encodeURIComponent(id)}&page=1`)
        .then((h) => { if (current()) { prof.gameHistory = h; render(); } })
        .catch(() => { if (current()) { prof.gameHistory = { failed: true }; render(); } });
      loadRatingBoard(prof);
    },
    boardOptIn: async () => {
      const prof = S.profile, own = prof && prof.data && prof.data.profile;
      if (S.boardOptInPending || (!own && typeof S.boardsOn !== 'boolean')) return;
      S.boardOptInPending = true;
      const gen = sessionGen;
      const next = !(own ? own.leaderboardOptIn : S.boardsOn);
      try {
        const out = await postJson('/api/me/leaderboard', { optIn: next });
        if (gen !== sessionGen) return;
        S.boardsOn = out.optIn === true;
        if (S.page === 'leaders' && !S.room) { if (own) own.leaderboardOptIn = S.boardsOn; loadLeaders('[data-act="boardOptIn"]'); }
        else if (own && S.profile === prof) {
          prof.data.profile.leaderboardOptIn = out.optIn === true;
          if (prof.game) loadProfileBoard(prof);
        } else if (S.page === 'profile' && !S.room) {
          // The profile screen was replaced while the save was in flight: reload it, but only if it is still the screen on show.
          await loadProfile();
        }
      } catch (e) { toast(e.message || 'Could not save that. Try again.'); }
      finally { S.boardOptInPending = false; }
      render();
    },
    closeGameStats: () => { if (S.profile) { S.profile.game = null; S.profile.gameHistory = null; S.profile.boardGen = (S.profile.boardGen || 0) + 1; render(); } },
    editProfile: () => openEditProfileDialog(),
    openDeleteAccount: () => openDeleteAccountDialog(),
    copyProfileLink: async () => {
      const u = S.profile && S.profile.data && S.profile.data.profile.username;
      if (!u) return;
      const url = `${location.origin}/#u/${u}`;
      try { await navigator.clipboard.writeText(url); toast('Profile link copied'); } catch { window.prompt('Copy this link:', url); }
    },
    toggleMenu: () => { S.menuOpen = !S.menuOpen; S.bellOpen = false; render(); },
    // opening the ⋯ menu pauses a single player's game (the server only pauses for one seated person)
    toggleTools: () => { const open = !S.toolsOpen; setTools(open); if (open && soloHere() && !S.room.paused) send({ t: 'pauseGame' }); },
    resumeGame: () => send({ t: 'resumeGame' }),
    voiceRoster: () => { S.rosterOpen = !S.rosterOpen; placeVoiceRoster(); },
    toggleBell: () => { S.bellOpen = !S.bellOpen; S.menuOpen = false; render(); if (S.bellOpen) loadSocial({ quiet: true }); },
    openProfilePage: () => { S.menuOpen = false; openPage('profile'); },
    openCharacter: () => { S.menuOpen = false; S.profile = { tab: 'character' }; openPage('profile'); },
    endPeek: () => { const f = S.endFlow; if (!f) return; f.peek = !f.peek; paintPeek(f); const b = $app.querySelector(f.peek ? '.end-back' : '.end-foot button'); if (b) b.focus({ preventScroll: true }); },
    levelUpAck: () => { // "Got it": remember this level on this device and take the notice away
      if (S.levelUp && S.levelUp.username === S.username) store.set('ct_level_seen_' + S.levelUp.username, String(S.levelUp.to));
      S.levelUp = null;
      render();
    },
    openLeadersPage: () => { S.menuOpen = false; S.bellOpen = false; openPage('leaders'); },
    leadersGame: (el) => { S.leaders.game = el.dataset.g; loadLeaders(`[data-act="leadersGame"][data-g="${CSS.escape(el.dataset.g)}"]`); },
    leadersScope: (el) => { S.leaders.scope = ['best', 'month', 'week'].includes(el.dataset.scope) ? el.dataset.scope : 'lifetime'; loadLeaders(`[data-act="leadersScope"][data-scope="${S.leaders.scope}"]`); },
    openWardrobePage: () => { S.menuOpen = false; S.bellOpen = false; openPage('wardrobe'); },
    // From the game-over card: the Shop only shows away from a table, so leave the finished table first. The page opens
    // when the server confirms the leave ('left'), the same way a profile opened from a table does.
    endShop: () => {
      if (!S.room) { openPage('wardrobe'); return; }
      if (!(ws && ws.readyState === 1)) { toast('Connection lost. Reconnect, then open the Shop again.'); return; }
      S.pendingPage = { page: 'wardrobe' };
      leaveNow();
    },
    openFriendsPage: () => { S.menuOpen = false; S.bellOpen = false; openPage('friends'); },
    openSettings: () => { S.menuOpen = false; render(); openSettingsDialog(); },
    openWhatsNew: () => { S.menuOpen = false; openWhatsNewDialog(); },
    openVersionHistory: () => { S.menuOpen = false; render(); openVersionHistoryDialog(); },
    toggleAvatars: () => { S.avatarOpen = !S.avatarOpen; render(); },
    emotes: () => toggleEmoteBar(),
    activityLog: () => { if (!S.room || S.room.gameId !== 'gofish') openActivityLog(); },
    voiceMic: () => voice.toggleMic(),
    tableVoice: () => { if (S.room && S.room.hostId === S.id) send({ t: 'tableVoice', on: S.room.voiceTable !== true }); },
    voiceSpeaker: () => voice.toggleSpeaker(),
    sound: () => { CardTable.sound.toggle(); render(); },
    tableMusic: () => { const on = !CardTable.sound.music(); CardTable.sound.setMusic(on ? 50 : 0); toast(on ? (CardTable.sound.isMuted() ? 'Music is on. Turn the sound on to hear it.' : 'Music is on.') : 'Music is off.'); render(); },
    tableLook: () => openSettingsDialog({ table: true }),
    shopView: (el) => { S.shop.view = el.dataset.kind; paintShop(`[data-act="shopView"][data-kind="${el.dataset.kind}"]`); },
    shopSave: (el) => {
      const id = el.dataset.item, on = savingFor() !== id;
      if (on) store.set(saveKey(), id); else store.remove(saveKey());
      paintShop(`.wd-hat [data-act="shopSave"][data-item="${id}"]`);
    },
    pickForUs: () => openPick(),
    changeGame: () => openChangeGame(),
    gameFilter: (el) => { S.gameSeats = el.dataset.seats === S.gameSeats ? 'all' : el.dataset.seats; $app.classList.add('no-anim'); drawGameFilters(); if (CardTable.sound) CardTable.sound.play('place'); },
    create: (el) => {
      const game = el.dataset.game;
      const meta = gameMeta(game);
      // an admin-only game says why first, before any login prompt
      if (meta && meta.access === 'admins' && !gameOpenFor(meta)) return toast(DEV_OFF_TEXT);
      if (!authed()) return gateLogin(() => actions.create(el));
      if (meta && !gameOpenFor(meta)) {
        if (guestLockedFor(meta)) return openAuthSheet('register', `Create a free account to play ${meta.name}.`);
        if (meta.access === 'admins') return toast(DEV_OFF_TEXT);
        return toast('That game is unavailable right now.');
      }
      // New tables are public by default. The host can make the table private from the table screen (Make private).
      send({ t: 'create', gameId: game, visibility: 'public', name: S.name || undefined, avatar: S.avatar || undefined });
    },
    learn: (el) => { if (authed()) learning = el.dataset.game; actions.create(el); },
    toggleVisibility: () => {
      const cur = S.room && S.room.visibility;
      if (cur === 'public' && guestLockedHere('private_tables')) return openAuthSheet('register', GUEST_LOCK_TEXT.private_tables);
      send({ t: 'setVisibility', visibility: cur === 'public' ? 'private' : 'public' });
    },
    // The server decides: your old seat if you had one (a bot is playing it), otherwise a seat in a lobby, otherwise watching.
    rejoin: (el) => {
      const mine = S.rejoin.find((x) => x.code === el.dataset.code);
      if (mine && mine.canReclaim === false) return mine.noSeatedHumans ? toast('This game cannot resume. Start a new game instead.') : actions.watch(el);
      askJoinMode(el.dataset.code, tableByCode(el.dataset.code));
    },
    watch: (el) => gateLogin(() => joinTable(el.dataset.code, 'spectate')),
    shareTable: () => {
      if (!authed()) return gateLogin(() => {});
      joinPublic(); // the host must be in the public chat for the card to post
      send({ t: 'pshareTable' });
      toast('Shared to the public chat.');
    },
    joinSharedTable: (el) => askJoinMode(el.dataset.code, tableByCode(el.dataset.code) || { status: el.dataset.status }),
    joinPublic: (el) => askJoinMode(el.dataset.code, tableByCode(el.dataset.code)),
    toggleSessions: () => { S.sessionListOpen = !S.sessionListOpen; store.set('ct_sessions_open', S.sessionListOpen ? '1' : '0'); render(); },
    leave: () => (soloGame() ? send({ t: 'leave', endGame: true }) : requestLeave()), // the toolbar's End game on a solo table
    chat: (el) => (S.chatOpen ? closeChat() : openChat(el && el.dataset.tab)),
    sit: () => send({ t: 'sit' }),
    rules: (el) => showRules(el.dataset.game),
    gameDetail: (el) => showGameSheet(el.dataset.game),
    addBot: () => send({ t: 'addBot' }),
    fillBots: () => {
      for (let i = 0; i < S.room.seats - S.room.members.length; i++) send({ t: 'addBot' });
    },
    removeBot: (el) => send({ t: 'removeBot', id: el.dataset.id }),
    makeHost: (el) => { S.pendingModalTarget = el.dataset.id; openModal('Make host', `<p class="hint">Make ${esc(el.dataset.name || 'this player')} the host of this table? You will stay at the table, but only the host can start the game and change settings.</p><div class="row" style="margin-top:12px; gap:10px"><button class="btn ghost small" data-modal-close>Cancel</button><button class="btn" data-modal-act="makeHostConfirm">Make host</button></div>`); },
    readyUp: () => send({ t: 'ready' }),
    kickPlayer: (el) => { S.pendingModalTarget = el.dataset.id; openModal('Remove player', `<p class="hint">Remove ${esc(el.dataset.name || 'this player')} from this table? They will not be able to come back.</p><div class="row" style="margin-top:12px; gap:10px"><button class="btn ghost small" data-modal-close>Cancel</button><button class="btn" data-modal-act="kickPlayerConfirm">Remove</button></div>`); },
    seats: (el) => send({ t: 'setSeats', seats: Number(el.dataset.n) }),
    shuffleSeats: () => {
      if (S.seatChange && Date.now() < S.seatChange.until) return; // one seat change at a time: a second one would start from an order the server has not confirmed (the state update that confirms it, or an error, clears the wait)
      S.seatPick = null; render();
      S.seatChange = { from: S.room.members.map((m) => m.id).join(), until: Date.now() + SEAT_CHANGE_FALLBACK_MS };
      send({ t: 'shuffleSeats' });
    },
    // the host swaps two players' seats: tap one, then the other (tapping the same one again cancels)
    pickSeat: (el) => {
      const id = el.dataset.vid;
      const first = S.seatPick;
      if (S.seatChange && Date.now() < S.seatChange.until) { S.seatPick = null; render(); return; } // wait for the last change to be confirmed
      if (!first) { S.seatPick = id; render(); const btn = $app.querySelector('[data-act="pickSeat"][data-vid="' + CSS.escape(id) + '"]'); if (btn) btn.focus({ preventScroll: true }); return; }
      S.seatPick = null;
      const ids = S.room.members.map((m) => m.id);
      const a = ids.indexOf(first); const b = ids.indexOf(id);
      if (first === id || a < 0 || b < 0) { render(); return; }
      [ids[a], ids[b]] = [ids[b], ids[a]];
      S.seatChange = { from: S.room.members.map((m) => m.id).join(), until: Date.now() + SEAT_CHANGE_FALLBACK_MS };
      send({ t: 'arrangeSeats', order: ids });
    },
    start: () => send({ t: 'start' }),
    dismissBanner: (el) => dismissBanner(el.dataset.id),
    openAdmin: () => { S.menuOpen = false; location.href = '/admin.html'; },
    openFeedback: () => { S.menuOpen = false; openFeedbackModal(); },
    dismissWelcome: () => {
      if (S.welcomeBack) store.set('ct_welcome', S.welcomeBack.since);
      S.welcomeBack = null;
      render();
    },
    dismissAnnouncement: () => {
      S.dismissedAnnouncement = S.announcement;
      store.set('ct_ann', S.announcement);
      render();
    },
    refreshSocial: () => loadSocial(),
    openProfile: (el) => openPage('player', el.dataset.username),
    sendFriend: (el) => socialPost('/api/me/friend-requests', { username: el.dataset.username }, 'Friend request sent.', 'Sending request…'),
    acceptFriend: (el) => socialPost('/api/me/friend-requests/accept', { requestId: el.dataset.id }, 'Friend request accepted.', 'Accepting…'),
    declineFriend: (el) => socialPost('/api/me/friend-requests/decline', { requestId: el.dataset.id }, undefined, 'Declining…'),
    cancelFriend: (el) => socialPost('/api/me/friend-requests/cancel', { requestId: el.dataset.id }, undefined, 'Cancelling…'),
    removeFriend: (el) => { S.pendingFriendRemovalId = el.dataset.id; openModal('Remove friend', '<p class="hint">Remove this friend? Any pending invitations between you will also be revoked.</p><div class="row" style="margin-top:12px;gap:10px"><button type="button" class="btn ghost small" data-modal-close>Cancel</button><button type="button" class="btn danger" data-modal-act="removeFriendConfirm">Remove friend</button></div>'); },
    acceptInvitation: async (el) => {
      try {
        const known = S.invitations.incoming.find((i) => String(i.id) === String(el.dataset.id)); // the list is reloaded below, so keep what we know about it
        showBusy('Joining table…');
        const out = await postJson('/api/me/table-invitations/accept', { invitationId: el.dataset.id });
        await loadSocial({ quiet: true });
        joinAcceptedInvitation({ ...(known || {}), ...(out.invitation || {}), status: (out.invitation && out.invitation.status) || 'accepted' });
      } catch (error) { hideBusy(); S.socialError = error.message || 'Could not accept invitation.'; render(); }
    },
    planNight: () => plans.lacksFriends(false) ? needFriends('Plan a game night', false) : openPlanForm('Plan a game night', plans.nightFormHTML(), 'nights', (f) => ({ gameId: f.elements.game.value, startsAt: new Date(`${f.elements.day.value}T${f.elements.time.value}`).toISOString() }), 'Your friends are asked. You see their answers in your plans.'),
    planCup: () => plans.lacksFriends(true) ? needFriends('Start a tournament', true) : openPlanForm('Start a tournament', plans.cupFormHTML(), 'cups', (f) => ({ gameId: f.elements.game.value }), 'Your friends are asked. Make the draw when four are in.'),
    nightGo: (el) => send({ t: 'night', id: el.dataset.id }),
    nightAnswer: (el) => planPost('nights/answer', { id: el.dataset.id, yes: el.dataset.yes === '1' }, el.dataset.yes === '1' ? 'You are coming.' : 'Your friend knows you can’t come.', 'Sending your answer…'),
    nightCancel: (el) => confirmPlan('Call off the game night?', 'Everybody you asked hears that it is off.', () => planPost('nights/cancel', { id: el.dataset.id }, 'The game night is off.', 'Calling it off…')),
    cupGo: (el) => send({ t: 'cup', id: el.dataset.id }),
    cupAnswer: (el) => planPost('cups/answer', { id: el.dataset.id, yes: el.dataset.yes === '1' }, el.dataset.yes === '1' ? 'You are in.' : '', 'Sending your answer…'),
    cupBegin: (el) => planPost('cups/begin', { id: el.dataset.id }, 'The draw is made. Good luck.', 'Making the draw…'),
    cupThrough: (el) => { modalActions.cupThroughYes = (b) => { closeModal(); planPost('cups/through', { id: b.dataset.id, username: b.dataset.username }, 'Done. They go on to the next round.', 'Saving…'); }; openModal('Somebody never came?', plans.throughHTML(el.dataset.id)); },
    cupCancel: (el) => confirmPlan('Call off the cup?', 'The matches played so far are not kept as a cup.', () => planPost('cups/cancel', { id: el.dataset.id }, 'The cup is off.', 'Calling it off…')),
    notifyOn: () => turnNotify(true),
    notifyLater: () => { plans.notNow(); render(); },
    dailyPlay: () => gateLogin(() => send({ t: 'daily' })),
    dailyShare: async () => {
      const text = together.shareText(), url = `${location.origin}/`;
      if (navigator.share) {
        try { await navigator.share({ title: 'Tableverse', text, url }); return; } catch (err) { if (err && err.name === 'AbortError') return; }
      }
      try { await navigator.clipboard.writeText(`${text}\n${url}`); toast('Result copied. Paste it anywhere.'); } catch { toast('Could not copy your result on this device.'); }
    },
    openInvite: () => {
      S.menuOpen = false; openPage('friends');
      let tries = 20; // the card loads after the page
      const show = () => { const el = document.querySelector('.invites'); if (el) { el.scrollIntoView({ block: 'center' }); el.querySelector('[data-act="inviteShare"]').focus({ preventScroll: true }); } else if (tries-- > 0) setTimeout(show, 250); };
      show();
    },
    inviteShare: async () => {
      const url = invites.link(), text = 'Come and play board and card games with me on Tableverse. We both get coins for it.';
      if (navigator.share) {
        try { await navigator.share({ title: 'Tableverse', text, url }); return; } catch (err) { if (err && err.name === 'AbortError') return; }
      }
      try { await navigator.clipboard.writeText(url); toast('Invite link copied. Send it to a friend.'); } catch { window.prompt('Copy this link:', url); }
    },
    challengeInvite: () => openModal('Pick your team', challenge.pickHTML(), (o) => {
      const form = o.querySelector('#challengeForm');
      if (!form) return;
      const picked = () => [...form.querySelectorAll('[name="friend"]:checked')].map((b) => b.value);
      form.addEventListener('change', () => {
        const n = picked().length, full = n >= Number(form.dataset.room);
        form.querySelectorAll('[name="friend"]').forEach((b) => { b.disabled = full && !b.checked; });
        form.querySelector('[type="submit"]').disabled = !n;
      });
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const usernames = picked();
        if (!usernames.length) return;
        closeModal();
        challengePost('invite', { usernames }, usernames.length === 1 ? 'Invitation sent.' : 'Invitations sent.', 'Asking your friends…');
      });
    }),
    challengeJoin: (el) => challengePost('join', { id: el.dataset.id }, 'You are on the team.', 'Joining the team…'),
    challengeDecline: (el) => challengePost('decline', { id: el.dataset.id }, '', 'Declining…'),
    challengeLeave: () => {
      modalActions.challengeLeaveYes = () => { closeModal(); challengePost('leave', {}, 'You left the team.', 'Leaving the team…'); };
      openModal('Leave the team?', '<p class="hint" style="text-align:left">Your games stay with the team. You can join another team this week, but the coins are paid once a week.</p><div class="row" style="gap:10px;margin-top:14px"><button type="button" class="btn" data-modal-act="challengeLeaveYes">Leave the team</button><button type="button" class="btn ghost" data-modal-close>Stay</button></div>');
    },
    declineInvitation: (el) => socialPost('/api/me/table-invitations/decline', { invitationId: el.dataset.id }, undefined, 'Declining…'),
    revokeInvitation: (el) => socialPost('/api/me/table-invitations/revoke', { invitationId: el.dataset.id }, undefined, 'Revoking…'),
    logout: () => { S.menuOpen = false; doLogout(); },
    logoutAll: () => { S.menuOpen = false; doLogoutAll(); },
    copyLink: async () => {
      send({ t: 'share', channel: 'copy' }); // counter only
      const url = safeTableUrl();
      try {
        await navigator.clipboard.writeText(url);
        toast(S.room.visibility === 'public' ? 'Table link copied' : 'Table link copied. This table is private, so friends also need an invitation from you.');
      } catch {
        window.prompt('Copy this link:', url);
      }
    },
    whatsapp: () => {
      send({ t: 'share', channel: 'whatsapp' });
      const g = gameMeta(S.room.gameId);
      const url = safeTableUrl();
      const text = S.room.visibility === 'public'
        ? `Join my ${g ? g.name : 'card'} table on Tableverse: ${url} (code ${S.room.code})`
        : `Join my private ${g ? g.name : 'card'} table on Tableverse. I will send you a friend invitation in the app.`;
      window.open('https://wa.me/?text=' + encodeURIComponent(text), '_blank', 'noopener');
    },
    shareApp: async () => {
      const url = `${location.origin}/`;
      const text = 'Come and play card games with me on Tableverse.';
      if (navigator.share) {
        try { await navigator.share({ title: 'Tableverse', text, url }); return; } catch (err) {
          if (err && err.name === 'AbortError') return; // the person closed the share sheet
          // any other failure falls through to copying the link, so the person still gets a way to share it
        }
      }
      try { await navigator.clipboard.writeText(url); toast('Tableverse link copied: send it to your friends'); } catch { window.prompt('Copy this link:', url); }
    },
    share: () => {
      send({ t: 'share', channel: 'native' });
      const url = safeTableUrl();
      const text = S.room.visibility === 'public' ? `Join my table (code ${S.room.code})` : 'I will send you a private table invitation in the app.';
      navigator.share({ title: 'Tableverse', text, url }).catch(() => {});
    },
  };

  $app.addEventListener('click', (e) => {
    const el = e.target.closest('[data-act]');
    if (el && !el.disabled && Object.hasOwn(actions, el.dataset.act)) actions[el.dataset.act](el, e);
  });
  // The chat panel sits outside $app, so its share button is routed here.
  $chat.addEventListener('click', (e) => {
    const el = e.target.closest('[data-act="shareApp"]');
    if (el && !el.disabled) actions.shareApp(el, e);
  });
  $app.addEventListener('input', (e) => {
    if (e.target.id === 'name') {
      S.name = e.target.value.trim().slice(0, 20);
      S.named = !!S.name;
      if (S.name) store.set('ct_name', S.name);
      clearTimeout(nameTimer);
      nameTimer = setTimeout(() => S.name && send({ t: 'setName', name: S.name, avatar: S.avatar || undefined }), 400);
    } else if (e.target.id === 'code') {
      e.target.value = e.target.value.toUpperCase().replace(/[^A-Z]/g, '');
      S.draftCode = e.target.value;
    }
  });
  $app.addEventListener('change', (e) => {
    if (e.target.dataset && e.target.dataset.opt && S.room) {
      const options = {};
      $app.querySelectorAll('[data-opt]').forEach((c) => { options[c.dataset.opt] = c.type === 'checkbox' ? c.checked : c.value; });
      send({ t: 'setOptions', options });
    }
  });
  $app.addEventListener('submit', async (e) => {
    if (e.target.id === 'joinForm') {
      e.preventDefault();
      if (S.draftCode.length !== 6) return toast('Enter the 6-letter table code');
      const code = S.draftCode;
      gateLogin(() => askJoinMode(code, tableByCode(code)));
    } else if (e.target.id === 'friendSearchForm') {
      e.preventDefault();
      searchFriends(document.getElementById('friendSearch')?.value || '');
    } else if (e.target.id === 'tableInviteForm') {
      e.preventDefault();
      const username = document.getElementById('tableInviteFriend')?.value;
      if (!username || !S.room) return;
      const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
      try {
        await withBusy('Sending invitation…', async () => {
          await postJson('/api/me/table-invitations', { username, gameId: S.room.gameId, roomCode: S.room.code, expiresAt });
          await loadSocial({ quiet: true });
        });
        toast('Invitation sent.');
        render();
      } catch (error) {
        S.socialError = error.message || 'Could not send invitation.';
        render();
      }
    }
  });

  // friends, requests and invitations are refreshed by the same visibility/idle-aware timer as the banners (see POLL_IDLE_MS)

})();
