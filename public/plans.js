/* What friends plan together: the cards for game nights and cups (Home and the Friends page), the sheets that start one, and notifications on
 * this device. app.js owns the state (S.plans, from GET /api/me/plans; S.notify, from GET /api/me/notify) and sends the requests. */
'use strict';
window.TVPlans = function TVPlans({ S, esc, gameMeta, store }) {
  const OPENS_MS = 15 * 60 * 1000; // a night's table opens this long before its time
  const CUP_GAMES = ['fourinarow', 'chess', 'carrom', 'pool', 'bowling'];
  const face = (p) => (window.TvAvatars ? window.TvAvatars.svg((p && p.avatar) || '🧙', '', (p && p.hat) || undefined, (p && p.outfit) || undefined, (p && p.move) || undefined) : '');
  const gameName = (id) => (gameMeta(id) || {}).name || id;
  const playable = (g) => g && g.enabled !== false;
  const time = (d) => d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const dayStart = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  function when(d) {
    const days = Math.round((dayStart(d) - dayStart(new Date())) / 86400000);
    return `${days === 0 ? 'Today' : days === 1 ? 'Tomorrow' : d.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' })} at ${time(d)}`;
  }
  const isOpen = (n) => Date.parse(n.startsAt) - Date.now() <= OPENS_MS;
  const names = (list) => (list.length < 2 ? list.join('') : `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`);
  const button = (act, text, data = {}, cls = '') => `<button type="button" class="${cls || 'btn'}" data-act="${act}"${Object.entries(data).map(([k, v]) => ` data-${k}="${esc(v)}"`).join('')}>${text}</button>`;

  // ---- game nights
  /** A leaf of a tear-off calendar. Decoration: the line beside it says the day in words. */
  const leafHTML = (d) => `<div class="gn-leaf" aria-hidden="true"><i>${esc(d.toLocaleDateString([], { weekday: 'short' }))}</i><b>${d.getDate()}</b></div>`;
  function nightHTML(n) {
    const at = new Date(n.startsAt), open = isOpen(n), yes = n.guests.filter((g) => g.answer === 'yes'), no = n.guests.filter((g) => g.answer === 'no'), wait = n.guests.filter((g) => g.answer === 'asked');
    const who = (g) => (g.me ? 'you' : esc(g.name));
    const coming = [n.mine ? 'you' : esc(n.host.name), ...yes.map(who)];
    const line = [`Coming: ${names(coming)}.`, wait.length ? `No answer yet: ${names(wait.map(who))}.` : '', no.length ? `Can’t come: ${names(no.map(who))}.` : ''].filter(Boolean).join(' ');
    const keys = open && n.answer === 'yes' ? button('nightGo', 'Go to the table', { id: n.id })
      : !n.mine && n.answer === 'asked' ? button('nightAnswer', 'I’m coming', { id: n.id, yes: '1' }) + button('nightAnswer', 'I can’t', { id: n.id }, 'btn ghost') : '';
    const quiet = n.mine ? button('nightCancel', 'Call it off', { id: n.id }, 'linklike') : n.answer === 'yes' ? button('nightAnswer', 'I can’t come', { id: n.id }, 'linklike') : '';
    return `<li class="gn-night">${leafHTML(at)}<div class="gn-text"><h3>${esc(gameName(n.gameId))}</h3><p class="gn-when">${esc(open && Date.parse(n.startsAt) <= Date.now() ? 'It is on now' : when(at))}${n.mine ? '' : `, with ${esc(n.host.name)}`}</p><p class="hint">${line}</p><div class="ch-keys">${keys}${quiet}</div></div></li>`;
  }

  // ---- cups
  /** The knockout, a column for each round. A name with a peg has won; an open place waits for a winner. */
  function bracketHTML(c) {
    const me = (c.players.find((p) => p.me) || {}).username, label = (u) => { const p = c.players.find((x) => x.username === u); return !u ? 'Winner to come' : u === me ? 'You' : esc(p ? p.name : 'Left Tableverse'); };
    const side = (m, u, first) => `<span class="${u && m.winner === u ? 'won' : u && m.winner ? 'out' : u ? '' : 'open'}">${u || !m.winner || !first ? label(u) : 'Left Tableverse'}${u && m.winner === u ? '<em class="sr-only"> won</em>' : ''}</span>`;
    return `<div class="cp-tree">${c.rounds.map((r) => `<div class="cp-round"><h4>${esc(r.name)}</h4><ul>${r.matches.map((m) => `<li>${m.bye ? `<span class="won">${label(m.winner)}</span><span class="open">Goes straight on</span>` : side(m, m.a, true) + side(m, m.b, false)}</li>`).join('')}</ul></div>`).join('')}</div>`;
  }
  function cupHTML(c) {
    const player = (u) => c.players.find((p) => p.username === u) || {}, game = esc(gameName(c.gameId)), inn = c.players.filter((p) => p.status === 'in'), asked = c.players.filter((p) => p.status === 'asked');
    let line, keys = '', body = '';
    if (c.status === 'open') {
      line = `In: ${names(inn.map((p) => (p.me ? 'you' : esc(p.name))))}.${asked.length ? ` No answer yet: ${names(asked.map((p) => (p.me ? 'you' : esc(p.name))))}.` : ''}`;
      if (c.mine) keys = `${inn.length >= 4 ? button('cupBegin', `Make the draw with ${inn.length} players`, { id: c.id }) : `<span class="hint">The draw can be made when four people are in.</span>`}${button('cupCancel', 'Call it off', { id: c.id }, 'linklike')}`;
      else keys = c.answer === 'in' ? button('cupAnswer', 'I’m out', { id: c.id }, 'linklike') : button('cupAnswer', 'I’m in', { id: c.id, yes: '1' }) + button('cupAnswer', 'Not this time', { id: c.id }, 'btn ghost');
    } else {
      body = bracketHTML(c);
      const w = player(c.winner);
      line = c.status === 'done' ? (w.me ? 'You won the cup. The badge is on your profile.' : w.name ? `${esc(w.name)} won the cup.` : 'The cup is over.')
        : c.play ? `You play <b>${esc(player(c.play.against).name || 'the next player')}</b> now.` : c.rounds.some((r) => r.matches.some((m) => m.winner && !m.bye && [m.a, m.b].includes((c.players.find((p) => p.me) || {}).username) && m.winner !== (c.players.find((p) => p.me) || {}).username)) ? 'You are out. The others play on.' : 'You are through. Your next opponent is still playing.';
      if (c.play) keys = button('cupGo', 'Go to your match', { id: c.id });
      if (c.mine && c.status === 'playing') keys += button('cupThrough', 'Somebody never came?', { id: c.id }, 'linklike') + button('cupCancel', 'Call it off', { id: c.id }, 'linklike');
    }
    return `<li class="cp-cup"><h3>${game} cup</h3><p class="gn-when">${line}</p>${body}<div class="ch-keys">${keys}</div></li>`;
  }

  const CUP_FRIENDS = 3; // a cup needs four people
  /** The cards: what is planned, and the keys that plan something new. Home puts them near the top once something is planned, and below the daily puzzle before that. */
  function cardHTML() {
    if (S.guest || S.isGuest) return '';
    const p = S.plans || { nights: [], cups: [] }, any = p.nights.length || p.cups.length;
    if (!S.plans) return ''; // not loaded, or friends are switched off
    const start = `${button('planNight', 'Plan a game night', {}, `btn small${any ? ' ghost' : ''}`)}${button('planCup', 'Start a tournament', {}, 'btn ghost small')}`;
    return `<section class="home-section challenge plans" aria-label="Plans with friends"><div class="ch-head"><h2 class="section">${any ? 'Your plans' : 'Play at a set time'}</h2></div>
      ${any ? '' : '<p class="ch-text">Pick a game, a day and a time. Your friends say if they can come, everybody gets a reminder, and the table opens by itself. Or start a tournament: a knockout cup for four to eight.</p>'}
      ${any ? `<ul class="gn-list">${p.nights.map(nightHTML).join('')}${p.cups.map(cupHTML).join('')}</ul>` : ''}
      <div class="ch-keys plan-keys">${start}${any && canAsk() ? button('openSettings', 'Turn on notifications', {}, 'linklike') : ''}</div></section>`;
  }

  // ---- the sheets
  const pad = (n) => String(n).padStart(2, '0');
  const dayValue = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const friendsHTML = () => `<ul class="ch-pick">${S.friends.map((f) => `<li><label><input type="checkbox" name="friend" value="${esc(f.username)}"><span class="social-avatar">${face(f)}</span><span><b>${esc(f.display_name || f.username)}</b><small>@${esc(f.username)}</small></span></label></li>`).join('')}</ul>`;
  function nightFormHTML() {
    const soon = new Date(Date.now() + 3600000), evening = new Date(); evening.setHours(20, 0, 0, 0);
    const first = evening - Date.now() > 1800000 ? evening : new Date(evening.getTime() + 86400000), last = new Date(Date.now() + 59 * 86400000);
    const list = (S.games || []).filter((g) => playable(g) && g.seats && g.seats.max > 1).sort((a, b) => a.name.localeCompare(b.name));
    return `<form id="planForm" class="plan-form" data-min="1" data-max="11"><label class="label" for="planGame">Game</label><select id="planGame" name="game">${list.map((g) => `<option value="${esc(g.id)}">${esc(g.name)}</option>`).join('')}</select>
      <div class="plan-when"><div><label class="label" for="planDay">Day</label><input id="planDay" name="day" type="date" required min="${dayValue(soon)}" max="${dayValue(last)}" value="${dayValue(first)}"></div><div><label class="label" for="planTime">Time</label><input id="planTime" name="time" type="time" required value="${pad(first.getHours())}:${pad(first.getMinutes())}"></div></div>
      <fieldset><legend class="label">Who do you ask?</legend>${friendsHTML()}</fieldset><p class="plan-error" role="alert" hidden></p><button type="submit" class="btn" disabled>Ask them</button></form>`;
  }
  /** Not enough friends for a plan yet: what it is, how many it needs, and the way to add them. */
  function needFriendsHTML(cup) {
    const n = S.friends.length;
    const need = cup ? `A tournament is a knockout cup for four to eight players, so you need at least ${CUP_FRIENDS} friends on Tableverse. ${n ? `You have ${n} so far.` : 'You have none yet.'}` : 'You ask friends to a game night, so add at least one friend first.';
    return `<p>${need}</p><button type="button" class="btn" data-modal-act="plansFriends">Add friends</button>`;
  }
  const lacksFriends = (cup) => S.friends.length < (cup ? CUP_FRIENDS : 1);
  function cupFormHTML() {
    const list = CUP_GAMES.map(gameMeta).filter(playable);
    return `<form id="planForm" class="plan-form" data-min="3" data-max="7"><p class="hint ch-pickline">A knockout for four to eight, two at a table. Win and you go on, lose and you are out. The winner gets a badge.</p><label class="label" for="planGame">Game</label><select id="planGame" name="game">${list.map((g) => `<option value="${esc(g.id)}">${esc(g.name)}</option>`).join('')}</select>
      <fieldset><legend class="label">Ask 3 to 7 friends</legend>${friendsHTML()}</fieldset><p class="plan-error" role="alert" hidden></p><button type="submit" class="btn" disabled>Ask them</button></form>`;
  }
  /** Who the host can send through: the people in matches that are waiting to be played. */
  function throughHTML(id) {
    const c = ((S.plans || {}).cups || []).find((x) => x.id === id);
    const open = c ? c.rounds.flatMap((r) => r.matches).filter((m) => !m.winner && m.a && m.b) : [];
    const name = (u) => esc((c.players.find((p) => p.username === u) || {}).name || u);
    if (!open.length) return '<p class="hint">No match is waiting right now.</p>';
    return `<p class="hint ch-pickline">If somebody never came, send the other player on to the next round.</p><ul class="ch-invites">${open.map((m) => `<li class="ch-ask"><span>${name(m.a)} against ${name(m.b)}</span><span class="bell-btns">${[m.a, m.b].map((u) => `<button type="button" class="btn ghost small" data-modal-act="cupThroughYes" data-id="${esc(id)}" data-username="${esc(u)}">${name(u)} goes on</button>`).join('')}</span></li>`).join('')}</ul>`;
  }

  // ---- notifications on this device
  const isApp = () => /\bTableverseApp\b/.test(navigator.userAgent || '');
  /** The Android app has no web push: it registers with Firebase itself (AppNotifications.java). The page asks it through an address the app
   *  catches, and it answers with an event: { state: 'on' | 'off' | 'blocked' | 'failed', id }. Older app versions do not say TableversePush. */
  const appCan = () => isApp() && /\bTableversePush\b/.test(navigator.userAgent || '');
  const askApp = (what, ms) => new Promise((resolve) => {
    const done = (d) => { clearTimeout(timer); window.removeEventListener('tv-app-push', hear); resolve(d); };
    const hear = (e) => { if (e.detail && e.detail.state) done(e.detail); }, timer = setTimeout(() => done({ state: 'failed' }), ms);
    window.addEventListener('tv-app-push', hear);
    location.href = `tableverse-app://push/${what}`;
  });
  const appDevice = (d) => (d && d.state === 'on' && d.id ? { endpoint: `app:${d.id}`, unsubscribe: () => askApp('off', 8000) } : null);
  /** Whether this server can reach this device at all. */
  const reachable = () => Boolean(S.notify && (isApp() ? S.notify.app && appCan() : S.notify.key));
  const blocked = () => (isApp() ? Boolean(S.notify && S.notify.blocked) : Notification.permission === 'denied');
  const canPush = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  const appleBrowser = () => /iPad|iPhone|iPod/.test(navigator.userAgent || '') && !(navigator.standalone === true);
  const canAsk = () => reachable() && !S.notify.on && (isApp() || canPush()) && !blocked();
  const bytes = (b64) => Uint8Array.from(atob(b64.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
  const sameKey = (sub, key) => { const k = sub.options && sub.options.applicationServerKey; return !k || String(new Uint8Array(k)) === String(bytes(key)); };
  const reg = () => navigator.serviceWorker.getRegistration('/');
  /** This device's subscription, if there is one. */
  const current = async () => { if (isApp()) return appCan() ? appDevice(await askApp('status', 8000)) : null; if (!canPush()) return null; const r = await reg(); return r ? r.pushManager.getSubscription() : null; };
  /** What the browser's console gets when turning on fails: the step, the error and the state of each worker. Never the key or the device's address. */
  const pushTrouble = (step, error, r) => console.warn(`[push] ${step} failed`, { error: `${(error && error.name) || 'Error'}: ${(error && error.message) || error}`, scope: r && r.scope, active: (r && r.active && r.active.state) || null, waiting: (r && r.waiting && r.waiting.state) || null, installing: (r && r.installing && r.installing.state) || null });
  /** The site's service worker, active. It waits for the worker of the registration just made, not for `navigator.serviceWorker.ready`: that
   *  settles once per page and goes on naming a registration that was removed since (cleared site data), which has no active worker and
   *  cannot subscribe. It also never settles when the worker cannot be installed. */
  async function activeWorker(ms = 20000) {
    const r = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
    const worker = r.active || r.waiting || r.installing;
    if (!worker) throw new Error('the registration has no worker');
    if (worker.state !== 'activated') await new Promise((resolve, reject) => {
      const end = (error) => { clearTimeout(timer); worker.removeEventListener('statechange', look); if (error) reject(error); else resolve(); };
      const look = () => { if (worker.state === 'activated') end(); else if (worker.state === 'redundant') { if (r.active) end(); else end(new Error('the worker could not be installed')); } };
      const timer = setTimeout(() => end(new Error(`the worker was still ${worker.state} after ${ms / 1000} seconds`)), ms);
      worker.addEventListener('statechange', look); look();
    });
    return r;
  }
  /** Asks for permission and subscribes. Must run from a tap. Throws with words for the player. */
  async function subscribe(key) {
    if (isApp()) {
      const d = await askApp('on', 120000); // Android may ask the player first
      if (d.state === 'blocked') { S.notify.blocked = true; throw new Error('Notifications are blocked for Tableverse. You can allow them in your phone’s settings, under Apps.'); }
      if (!appDevice(d)) throw new Error('Your phone could not turn notifications on. Check your connection and try again.');
      return { app: 'android', id: d.id };
    }
    const answer = await Notification.requestPermission();
    if (answer === 'denied') throw new Error('Notifications are blocked for this site. Press the icon left of the web address, allow notifications, then try again.');
    if (answer !== 'granted') throw new Error('Your browser has not allowed it yet. Try again and choose Allow. If no question appears, press the bell or the icon left of the web address.');
    let r = null, step = 'service worker';
    try {
      r = await activeWorker(); step = 'subscription';
      const old = await r.pushManager.getSubscription();
      if (old && !sameKey(old, key)) await old.unsubscribe();
      return (await r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(key) })).toJSON();
    } catch (error) {
      pushTrouble(step, error, r);
      if (step === 'subscription' && navigator.brave) throw new Error('Brave needs one more step: in its settings, under Privacy and security, turn on “Use Google services for push messaging”. Then restart Brave and try again.');
      throw new Error(step === 'subscription' ? 'Your browser could not turn notifications on. Check its notification settings and try again.' : 'Notifications could not start. Reload the page and try again.');
    }
  }
  /** A new address for a browser that already said yes, when its old one is gone or was made for another key of this server; else null. Never asks. */
  async function renew(key, sub) {
    if (isApp() || !canPush() || Notification.permission !== 'granted' || (sub && sameKey(sub, key))) return null;
    return subscribe(key);
  }
  let tested = ''; // what the last test said, until Settings is opened again
  const setTest = (text) => { tested = text; };
  const KINDS = [['turn', 'It’s your turn', 'When a game waits for you and you are not looking.'], ['friends', 'A friend opened a table', 'At most once every three hours.'], ['invites', 'Invitations and plans', 'Friend requests, table invitations, game nights and cups.'],
    ['daily', 'Daily puzzle', 'A reminder in the afternoon while today’s puzzle is open.'], ['challenge', 'Table challenge', 'On the last day of the week, when your team is not there yet.'], ['news', 'News', 'What is new in Tableverse, at most once a week.']];
  /** The rows in Settings, or nothing where notifications cannot work. */
  function settingsHTML() {
    const n = S.notify;
    if (!n || S.isGuest) return '';
    const row = (title, text, key) => `<div class="setting-row"><div><b>${title}</b><small>${text}</small></div>${key}</div>`;
    if (isApp() && n.app && !appCan()) return row('On this device', 'This version of the app cannot show them. Update Tableverse in Google Play.', '');
    if (!reachable()) return '';
    if (!isApp() && !canPush()) return appleBrowser() ? row('On this device', 'On iPhone and iPad, first add Tableverse to your Home Screen (Share, then Add to Home Screen) and open it from there.', '') : row('On this device', 'This browser window cannot show them. Private windows never can: open Tableverse in a normal window of Chrome, Edge, Firefox, Opera or Safari.', '');
    if (blocked()) return row('On this device', isApp() ? 'They are blocked for Tableverse. Allow them in your phone’s settings, under Apps, then open Tableverse again.' : 'They are blocked for this site. Press the icon left of the web address, allow notifications, then reload the page.', '');
    const sw = (on, act, extra, label) => `<button type="button" class="btn ${on ? '' : 'ghost'} small" data-modal-act="${act}" ${extra} aria-pressed="${on}" aria-label="${esc(label)}">${on ? 'On' : 'Off'}</button>`;
    return row('On this device', n.on ? 'Reach you on this device when Tableverse is closed.' : 'When Tableverse is closed: your turn, invitations, the daily puzzle, challenges and news. You choose which.', sw(n.on, n.on ? 'notifyOff' : 'notifyOn', '', 'Notifications on this device'))
      + (n.on ? row('Check that they arrive', tested || 'Sends one to this device right away.', '<button type="button" class="btn ghost small" data-modal-act="notifyTest">Send a test</button>') : '')
      + (n.on ? KINDS.map(([k, t, d]) => row(t, d, sw(n.prefs[k], 'notifyKind', `data-kind="${k}" data-theme="${k}"`, t))).join('') : '');
  }

  // ---- the question on Home: at most three times, two weeks apart
  const ASK_GAP_MS = 14 * 24 * 60 * 60 * 1000, ASK_MAX = 3;
  const asked = () => { const [n, at] = String(store.get('tv_push_ask') || '').split(':').map(Number); return { n: n || 0, at: at || 0 }; };
  function notNow() { store.set('tv_push_ask', `${asked().n + 1}:${Date.now()}`); }
  function askHTML() {
    const a = asked();
    if (S.guest || S.isGuest || !canAsk() || a.n >= ASK_MAX || Date.now() - a.at < ASK_GAP_MS) return '';
    return `<section class="notice-bar push-ask" aria-label="Notifications"><div class="welcome-text"><strong>Never miss your turn</strong><span>We can tell you on this ${isApp() ? 'phone' : 'device'} when it is your turn, when friends invite you, and about the daily puzzle, challenges and news. You choose which in Settings.</span></div>
      <div class="push-ask-keys">${button('notifyOn', 'Turn on')}${button('notifyLater', 'Not now', {}, 'btn ghost')}</div></section>`;
  }

  /** The same question inside the welcome and What's new, where the player already is reading: there on every release, until they are on. */
  function askLineHTML() {
    if (S.guest || S.isGuest || !canAsk()) return '';
    return `<div class="push-line"><p><b>Hear about it first</b><span>Get a notification on this ${isApp() ? 'phone' : 'device'} for news, your turn, invitations and the daily puzzle. You choose which in Settings.</span></p><button type="button" class="btn small" data-modal-act="pushOn">Turn on notifications</button></div>`;
  }

  return { renew, setTest, askHTML, askLineHTML, notNow, reachable, cardHTML, needFriendsHTML, lacksFriends, planned: () => Boolean(S.plans && (S.plans.nights.length || S.plans.cups.length)), nightFormHTML, cupFormHTML, throughHTML, settingsHTML, isOpen, OPENS_MS, current, subscribe, canAsk };
};
