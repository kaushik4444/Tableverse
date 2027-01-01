'use strict';
// The server never reads a .env file itself. `npm run dev` loads .env.local with its database checks and passes only that
// checked environment on; production never reads a file. (Ops scripts that use db/pool keep their existing .env behaviour.)
process.env.TABLEVERSE_SKIP_DOTENV = '1';
const http = require('http');
const zlib = require('zlib');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { WebSocketServer } = require('ws');
const { createCloseCounter } = require('./lib/closeCounter');
const { seatPlayers, arrangeMembers, shuffleMembers } = require('./lib/seatOrder');
const games = require('./games');
const daily = require('./lib/dailyPuzzle');
const { gameOfDay } = require('./lib/gameOfDay');
const { createReleaseNotes } = require('./lib/releaseNotes');
const dbDaily = require('./db/daily');
const dbNights = require('./db/gameNights');
const dbCups = require('./db/cups');
const dbNotify = require('./db/notify');
const { createSender } = require('./lib/webPush');
const { createNotifier } = require('./lib/notifier');
const { createAppSender, joinSenders } = require('./lib/appPush');
const { createReminders, releasesIn } = require('./lib/reminders');
const { createNightKeeper, REMIND_MS } = require('./lib/nightKeeper');
const pacing = require('./games/pacing');
const dbPool = require('./db/pool');
const { prepareDatabase } = require('./db/startup');
const { buildMatchRecord, buildForfeitRecord, buildShutdownForfeitRecords } = require('./db/matchRecord');
const { matchXpOf } = require('./lib/progress');
const { leaveStateOf, rejoinGraceMs, rejoinDecision, voluntaryLeave, reclaimSeat } = require('./lib/leavePolicy');
const { startPlay, stopPlay, stopAllPlay } = require('./lib/playTime');
const idlePolicy = require('./lib/idlePolicy');
const learnedWords = require('./db/learnedWords'); // words tables approved in Name Place Animal Thing
const readyGate = require('./lib/readyGate'); // everybody presses Ready before a round starts // three bot turns in a row for one person: removed with a penalty
const dbPlayers = require('./db/players');
const dbGuestTrials = require('./db/guestTrials');
const dbAuth = require('./db/auth');
const dbMatches = require('./db/matches');
const dbWallet = require('./db/wallet');
const { isAllowedAvatar, PETS, SPECIAL } = require('./lib/look');
const { INVITE_GAMES } = require('./lib/invites');
const dbInvites = require('./db/invites');
const dbRatings = require('./db/ratings');
const { createMatchQueue, defaultSpoolDir } = require('./db/matchQueue');
const gameFlags = require('./lib/gameFlags');
const sharePages = require('./lib/sharePages');
const guestFeatures = require('./lib/guestFeatures'); // what guests may do, switched by the owner (Guests tab)
const siteSwitches = require('./lib/siteSwitches'); // site-wide switches (Games & Features tab), e.g. Audio / Voice: OFF until switched on
const communityLinks = require('./lib/communityLinks'); // the WhatsApp Community link (home page; empty = hidden)
const instagramLinks = require('./lib/instagramLink'); // the Instagram link (pinned community card; empty = hidden)
const guestPolicy = require('./lib/guestPolicy');
const gameAccess = require('./public/game-access');
const { makeAuthEmailSender } = require('./lib/email');
const { createAlerts } = require('./lib/alerts');
const { cspFor } = require('./lib/googleAuth');
const { createAuthRoutes } = require('./lib/authRoutes');
const dbAccount = require('./db/account');
const { DELETED_NAME } = dbAccount;
const dbFriends = require('./db/friends');
const dbModeration = require('./db/moderation');
const dbPublicChat = require('./db/publicChat');
const moderation = require('./lib/moderation');
const publicChatLib = require('./lib/publicChat');
const chatReactions = require('./lib/chatReactions');
const { decideAccess, visibilityForNewTable } = require('./lib/roomAccess');
const { scrubText } = require('./games/scrub');
const { createStaticFiles } = require('./lib/staticFiles');
const legalPages = require('./lib/legalPages');
const wordFilter = require('./lib/wordFilter');
// The privacy notice and terms text, read once at start. A missing file just leaves its page answering 404.
const LEGAL_TEXT = Object.fromEntries(['privacy', 'terms', 'deleteAccount'].map((name) => {
  try { return [name, fs.readFileSync(path.join(__dirname, 'lib', 'legal', name + '.md'), 'utf8')]; } catch { return [name, null]; }
}));
const { enqueueSocketMessage, createBoundedSerialQueue, sendBounded, sendBoundedRaw } = require('./lib/wsLimits');
const voiceRelay = require('./lib/voiceRelay');
const { clientAddress, parseTrustProxy } = require('./lib/clientIp');
const { debugTokensEnabled, assertSafeDebugConfig } = require('./lib/debugTokens');
const { createReadinessCheck } = require('./lib/health');
const { createIdlePoller, retryWithBackoff } = require('./lib/idlePoller'); // background database reads that only run while somebody is connected
const { createAnalytics, lengthBucket } = require('./lib/analytics');
const meteredTurn = require('./lib/meteredTurn');
const { createAdminRoutes } = require('./lib/adminRoutes');
const { createBroadcastWorker } = require('./lib/broadcast');
const { createRenderLogs } = require('./lib/renderLogs');
const { createRenderDeploy } = require('./lib/renderDeploy');
const { createLogger, requestIdFrom } = require('./lib/log');
const serverLog = createLogger({ component: 'server' });
const httpLog = createLogger({ component: 'http' });
const wsLog = createLogger({ component: 'ws' });

const PUBLIC_DIR = path.join(__dirname, 'public');
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp', // rendered pieces and dolls (public/pieces, public/pegs)
  '.woff2': 'font/woff2',
  '.jpg': 'image/jpeg', // game link-preview cards (public/share)
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.ico': 'image/x-icon',
};
/** A player named by { id } (a UUID) or by { username } (a registered account, resolved here so no id is ever shown to a page). */
async function resolveTarget(msg) {
  if (!msg || msg.id !== undefined || typeof msg.username !== 'string') return msg;
  const id = await dbAccount.idForUsername(msg.username);
  return id ? { id } : null;
}

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'camera=(), microphone=(self), geolocation=()', // the microphone is for table voice chat
};
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // no I / O
const BOT_NAMES = ['Merlin', 'Morgana', 'Gandalf', 'Circe', 'Rincewind', 'Radagast', 'Elminster', 'Oz'];
const MAX_ROOMS = 500;
const DEFAULT_MAX_SPECTATORS = 20;
const CHAT_KEEP = 60; // messages remembered per table
const TIME_BONUS_CAP_MS = 60 * 1000; // trade moves add at most a minute to a turn in all, and never leave more than a minute on the clock
const AVATARS = ['🧙', '🧝', '🧛', '🧞', '🦊', '🐺', '🦉', '🐉', '🦄', '🐙', '🐸', '🦁', '🐼', '🐯', '🦅', '🐲', '🦸', '🦹', '🦇', '⚡', '🔨', '🦾', '🤖', '👽', '🎬', '🍿', '🏹', '💎', '🧲', '🌟', '👑', '🥷', ...PETS];
/** Games in which the others see a player line up a shot (the `aim` message). */
const AIMED = new Set(['bowling', 'carrom', 'pool', 'cuppong', 'darts', 'archery']);
const EMOTES = ['👍', '👏', '😂', '🤣', '😮', '😱', '😡', '🤔', '🔥', '😎', '🥳', '😜', '😭', '🙌', '💪', '🤝', '👀', '😴', '🏆', '💀', '🎉'];
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

const rand = (a, b) => a + Math.random() * (b - a);
const cleanName = (s) => (typeof s === 'string' ? s.replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 20) : '');
const cleanText = (s) => (typeof s === 'string' ? s.replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200) : '');

function start(opts = {}) {
  const port = opts.port ?? Number(process.env.PORT || 3000);
  const botDelay = opts.botDelay || [900, 1600]; // ms range a bot "thinks"
  const autoAdvanceMs = opts.autoAdvanceMs ?? 8000; // pause between rounds
  const kickTurns = opts.idleKickTurns ?? idlePolicy.IDLE_KICK_TURNS; // bot turns in a row before a person is removed (a test can raise it)
  const absentMs = opts.absentMs ?? 15000; // a disconnected human's turn is played by a bot after this
  const maxRtcPerSec = opts.maxRtcPerSec ?? 200; // table voice setup messages
  const sessionCheckMs = opts.sessionCheckMs ?? 60000; // an open socket that is in use has its session re-checked this often
  // A socket nobody is using is checked far less often: every check is a Neon query, and Neon cannot autosuspend while sockets
  // poll it. Revocations made in this process (sign-out, password change, account deletion, a role change) close sockets at once and
  // do not wait for a check; this is the backstop. The first message after a quiet spell is checked before it is acted on.
  const idleSessionCheckMs = opts.idleSessionCheckMs ?? 30 * 60 * 1000;
  const backgroundReadMs = opts.backgroundReadMs ?? 15 * 60 * 1000; // switches and queued broadcasts: re-read this often while somebody is connected
  // Somebody is "using" the site when a socket connected or sent a message in the last backgroundActiveMs. A tab left open with
  // nobody at it stops counting after that, so it does not keep the database awake; the next connection or message wakes it again.
  const backgroundActiveMs = opts.backgroundActiveMs ?? 30 * 60 * 1000;
  let lastActivityAt = Date.now();
  const siteInUse = () => wss.clients.size > 0 && Date.now() - lastActivityAt < backgroundActiveMs;
  const backgroundStaleMs = opts.backgroundStaleMs ?? 5 * 60 * 1000; // ... and when somebody connects after the last read is older than this
  const maxMsgsPerSec = opts.maxMsgsPerSec ?? 30; // per socket; humans send a handful of messages per minute
  const maxQueuedMessages = opts.maxQueuedMessages ?? 100; // bound async work queued behind slow database operations
  const maxPendingHellos = opts.maxPendingHellos ?? 250; // bound the global serial authentication queue during connection floods
  const maxBufferedBytes = opts.maxBufferedBytes ?? 1024 * 1024; // disconnect slow consumers before outbound memory grows without bound
  const botScale = opts.botDelay ? Math.min(1, opts.botDelay[1] / 1600) : 1; // tests run with fast bots; plugin-timed bots follow
  const trickPauseMs = opts.trickPauseMs ?? 2600; // time everybody gets to see a finished trick being collected
  const env = opts.env || process.env;
  // ICE servers for table voice, sent in each welcome. TURN may get a login made for that player (see lib/voiceRelay.js).
  // Metered REST credentials are read ahead of use (lib/meteredTurn.js); null unless METERED_APP_NAME, METERED_API_KEY (or METERED_SECRET_KEY) and TURN_URL are set
  // a new Metered credential is pushed to every connected signed-in player the moment it becomes usable (no reconnect needed)
  /** Sends fresh ICE to people in voice. `everyone` also tells signed-in people who are not in voice whether voice is available
   *  (iceMsg gives them no logins), so a site switch shows at once without a reload. */
  const pushIceToAll = (everyone = false) => {
    for (const ws of wss.clients) {
      const p = ws.player;
      // only a seated person who is in voice gets TURN logins; everybody else has nothing to be sent
      if (p && ws.authToken && !ws.revoked && ws.readyState === 1 && (everyone || inVoice(p))) send(ws, { t: 'ice', ...iceMsg(p.id) });
    }
  };
  // When the owner switches audio off, everybody leaves voice at once (and the TURN logins stop being handed out).
  // HTTP-only workers re-read the switches themselves (the guards refresh a stale snapshot; lib/siteSwitches.js)
  const unsubscribeSiteSwitches = siteSwitches.onChange(() => {
    if (!audioOn()) for (const room of rooms.values()) clearVoiceAt(room);
    pushIceToAll(true);
  });
  const metered = opts.metered !== undefined ? opts.metered : meteredTurn.fromEnv(env, { log: opts.log || console, onReady: () => pushIceToAll(), onChange: () => pushIceToAll() }); // no arguments: a status string must not widen who is told
  // Table voice is off unless VOICE_ENABLED=true (fail closed). While off, no TURN login or ICE list is handed out and voice messages are refused.
  const voiceOn = opts.voiceEnabled ?? voiceRelay.voiceEnabled(env); // the deployment's switch (VOICE_ENABLED=true); the admin console's switch is checked too
  /** Audio and voice are available only when the deployment allows them AND the owner has switched Audio / Voice on (default OFF). */
  const audioOn = () => voiceOn && siteSwitches.allowed('audio_voice');
  /** Why voice is off, in the words the client shows: the deployment, or the site switch. */
  const voiceOffReason = () => (!voiceOn ? 'Voice chat is not available on this server' : 'Voice chat is not available on this site');
  /** Guests never take part in voice: only a signed-in account (not a guest, not a bot) may join, and only then is it given TURN logins. */
  // A guest has a real session token and an anonymous player row (is_anonymous), whose role reads as 'user': both the flag and the
  // role are checked, so a guest session is never eligible, whatever role the database row carries.
  const voiceEligible = (p) => Boolean(p && p.ws && p.ws.authToken && p.isAnonymous !== true && p.role !== 'guest' && !p.bot);
  // The Impressum is off unless LEGAL_IMPRESSUM_PUBLISHED=true (fail closed); see lib/legalPages.js.
  // Reported as on only when the page can actually be rendered (flag on and every detail set), so the links never point at a 404.
  const impressumOn = (opts.impressumPublished ?? legalPages.impressumPublished(env)) && legalPages.impressumComplete(env);
  // The privacy notice and the terms have separate switches (LEGAL_PRIVACY_PUBLISHED, LEGAL_TERMS_PUBLISHED), each off unless
  // exactly "true". A page is live only when its switch is on AND its text is complete (see lib/legalPages.js). Google
  // sign-in is offered only while the privacy notice is live, so the Terms never block it.
  const privacyOn = opts.legalPrivacyPublished ?? legalPages.privacyPublished(env);
  const termsOn = opts.legalTermsPublished ?? legalPages.termsPublished(env);
  const privacyLive = legalPages.legalPageLive(LEGAL_TEXT.privacy, env, privacyOn);
  const termsLive = legalPages.legalPageLive(LEGAL_TEXT.terms, env, termsOn);
  // Sent to the client and in the welcome/authRequired messages, so the links only appear when the pages answer 200.
  const legalFlags = { impressumPublished: impressumOn, privacyPublished: privacyLive, termsPublished: termsLive };
  const iceFor = (playerId) => opts.iceServers ?? voiceRelay.iceServers(env, { playerId, metered });
  /** The ICE list for one player, with the time its TURN login stops working (null when it does not expire). */
  // A list given through opts (tests, or a fixed deployment) is static: nothing in it is treated as expiring.
  // turnStatus tells the browser what voice can rely on: ready | pending | unavailable | quota (Metered), static, or none
  // Metered set up but not working is 'unavailable' even when the instance could not be built (a half-set or malformed setting): never 'static'
  const turnCfg = voiceRelay.turnUrls(env);
  const relayMode = voiceRelay.relayOnly(env);
  const meteredSet = Boolean(env.METERED_APP_NAME || env.METERED_SECRET_KEY || env.METERED_API_KEY);
  const turnStatus = () => (metered ? metered.status() : meteredSet ? 'unavailable' : turnCfg.urls.length ? (env.TURN_SHARED_SECRET ? 'static' : 'unavailable') : 'none');
  if (voiceOn) {
    // one line at start-up for a setting that cannot work; it never repeats a value
    if (turnCfg.error) console.warn(`[voice] ${turnCfg.error}: no TURN relay is offered until it is fixed`);
    if (meteredSet && !metered) console.warn('[voice] Metered is only partly set up (METERED_APP_NAME, METERED_API_KEY or METERED_SECRET_KEY, and a TURN URL are all needed): no TURN relay is offered');
    if (env.METERED_API_KEY && env.METERED_SECRET_KEY && metered) console.warn('[voice] METERED_API_KEY and METERED_SECRET_KEY are both set: METERED_SECRET_KEY is ignored (the API key is the one the Free plan supports). Remove METERED_SECRET_KEY to silence this');
    if (env.METERED_API_KEY && metered) console.warn('[voice] Metered is using METERED_API_KEY: its logins are long-lived, so they are re-read on a schedule');
    if (env.TURN_USERNAME || env.TURN_CREDENTIAL) console.warn('[voice] TURN_USERNAME and TURN_CREDENTIAL are ignored: a static TURN login is never sent. Use Metered (METERED_APP_NAME, METERED_API_KEY, TURN_URLS)');
    if (env.ICE_SERVERS && /"(username|credential)"/.test(env.ICE_SERVERS)) console.warn('[voice] entries of ICE_SERVERS that carry a username or credential are ignored');
    if (relayMode.ignored) console.warn('[voice] VOICE_RELAY_ONLY is ignored outside a test environment');
    if (relayMode.on) console.warn('[voice] relay-only test mode is ON: audio must go through the TURN relay');
  }
  /** True for a seated person who is in voice at their table: the only one who is given TURN logins or may ask again. */
  const inVoice = (p) => { if (!p || !voiceEligible(p)) return false; const room = rooms.get(p.room); return Boolean(room) && room.voiceTable === true && voiceRelay.mayHaveTurn(room, p.id); };
  // iceOnJoin: the list is sent when a seated player joins voice (not in the welcome), so a browser waits for it before it calls anyone.
  // relayOnly is the server's test setting (see voiceRelay.relayOnly); a browser cannot turn it on.
  const iceMsg = (playerId) => {
    if (!audioOn()) return { ice: [], turnStatus: 'off', iceExpiresAt: null, voiceEnabled: false };
    const p = players.get(playerId);
    if (!inVoice(p)) return { ice: [], turnStatus: turnStatus(), iceExpiresAt: null, voiceEnabled: true, iceOnJoin: true, relayOnly: false };
    const ice = iceFor(playerId);
    return { ice, turnStatus: turnStatus(), iceExpiresAt: opts.iceServers ? null : voiceRelay.iceExpiresAt(ice, env, metered), voiceEnabled: true, iceOnJoin: true, relayOnly: relayMode.on };
  };
  const ICE_REFRESH_MIN_MS = 20000; // a browser may ask for fresh logins at most this often (see the 'ice' handler)
  assertSafeDebugConfig(env); // refuses test mode or a non-production NODE_ENV on a hosted deployment, before anything listens
  const production = env.NODE_ENV === 'production';
  const releaseNotes = createReleaseNotes({ env });
  const trustProxy = opts.trustProxy ?? parseTrustProxy(env.TRUST_PROXY, production); // behind Render's proxy the client address is in X-Forwarded-For
  // Origins are compared exactly as browsers send them: lower case, no trailing slash ("https://www.example.com/" never matches).
  const allowedOrigins = String(opts.allowedOrigins ?? env.ALLOWED_ORIGINS ?? '').split(',')
    .map((s) => s.trim().replace(/\/+$/, '').toLowerCase()).filter(Boolean);
  const maxSocketsPerIp = opts.maxSocketsPerIp ?? 40; // open WebSockets per client address
  const database = opts.database || { prepare: () => prepareDatabase() };
  // Finished games are saved in the background with retries; see db/matchQueue.js. `rooms` is declared below, which is fine:
  // the callback only runs later.
  const matchQueue = opts.matchQueue || createMatchQueue({
    record: opts.matchRecord || (async (rec) => {
      const out = await dbMatches.recordMatch(rec);
      // the third game of somebody who joined through a friend's link pays both of them; a failure is paid the next time either looks
      payInvites((rec.participants || []).filter((p) => !p.isBot && !p.isGuest).map((p) => p.playerId));
      return out;
    }), // opts.matchRecord / matchLog: test hooks (failure injection, quiet logs)
    log: opts.matchLog || console,
    spoolDir: dbPool.hasDatabase() ? (opts.matchSpoolDir !== undefined ? opts.matchSpoolDir : defaultSpoolDir(env)) : null, // memory mode cannot fail, so it needs no spool
    delays: opts.matchRetryDelays,
    onGiveUp: (rec) => {
      const room = rooms.get(rec.roomCode);
      if (room && room.matchKey === rec.matchKey) sys(room, '⚠ The result of this game could not be saved right now, so it may be missing from stats.');
    },
    // A result saved later by a replay (after its retries ran out) is no longer "not saved": the game-over totals must see that.
    onSaved: (rec) => {
      const room = rooms.get(rec.roomCode);
      if (room && room.matchKey === rec.matchKey) room.matchSaved = Promise.resolve({ status: 'saved' });
    },
  });
  const MAX_SPECTATORS = opts.maxSpectators ?? DEFAULT_MAX_SPECTATORS; // tests lower it
  const timeScale = opts.timeScale ?? 1; // tests shrink the turn time limit with this
  // Optional site-wide notice (set the ANNOUNCEMENT env var, or pass opts.announcement); shown as a dismissible banner on the home screen
  const announcement = cleanText(opts.announcement ?? process.env.ANNOUNCEMENT ?? '');
  const dropGraceMs = opts.dropGraceMs ?? 4000; // a lost connection is announced to the table after this
  // How long a person who left a running game on purpose may take their seat back (REJOIN_GRACE_SECONDS, default 120).
  // opts.rejoinGraceMs is the older name for the same setting (milliseconds), still accepted by the tests.
  const rejoinWindowMs = opts.rejoinWindowMs ?? opts.rejoinGraceMs ?? rejoinGraceMs(env.REJOIN_GRACE_SECONDS);
  const forcedMs = opts.forcedMs ?? 700; // delay between automatic plays in the last trick of a round

  const players = new Map(); // id -> player
  const tokens = new Map(); // secret token -> player
  const rooms = new Map(); // code -> room
  const presence = new Map(); // player id -> { online, lastSeen }; best-effort and instance-local
  // What a friend may see: online now (a live socket), when they were last seen, and WHICH GAME they are playing (never the
  // table code, so presence cannot be used to find a private table).
  const playingAt = (id) => {
    const q = players.get(id);
    const room = q && q.room ? rooms.get(q.room) : null;
    return room && room.status === 'playing' && room.members.some((m) => m.id === id && !m.bot) ? room.gameId : null;
  };
  const presenceView = {
    get: (id) => {
      const q = players.get(id);
      const online = Boolean(q && q.connected);
      return { online, lastSeen: (presence.get(id) || {}).lastSeen || null, playing: online ? playingAt(id) : null, ping: online && q ? q.pingMs ?? null : null };
    },
  };
  const presenceTimers = new Map();
  function schedulePresence(id) { // debounced: evaluated after the table state has settled
    if (!id || !dbPool.hasDatabase() || presenceTimers.has(id)) return;
    const timer = setTimeout(() => { presenceTimers.delete(id); publishPresence(id); }, 150);
    if (timer.unref) timer.unref();
    presenceTimers.set(id, timer);
  }
  let purgeTimer = null;
  let spoolTimer = null;
  let flagRetry = null; // retries a failed first read of the switches (bounded)
  let flagPoller = null; // re-reads the owner's switches while somebody is connected (lib/gameFlags.js, lib/idlePoller.js)
  let flagsStopped = false;
  let flagsReady = Promise.resolve(); // resolves after the first switch read, so no game starts before the switches are known
  let publicChatReady = Promise.resolve(); // resolves after the stored public chat is loaded (when a database is configured)
  let unsubscribeGames = () => {};
  let broadcastPoller = null;
  let shuttingDown = false; // set when the process is asked to stop: readiness fails, no new tables, players are told
  // Readiness: the database must answer within 3 s; an outage is logged once when it starts and once when it ends (lib/health.js).
  const readiness = createReadinessCheck({
    hasDatabase: () => dbPool.hasDatabase(),
    ping: () => dbPool.ping(),
    shuttingDown: () => shuttingDown,
    queueStats: () => matchQueue.stats(),
    log: createLogger({ component: 'health' }),
  });

  // ------------------------------------------------------------ http
  const readJsonBody = (req) =>
    new Promise((resolve, reject) => {
      let size = 0;
      const chunks = []; // decoded once at the end, so a character split across two chunks stays whole
      req.on('data', (chunk) => {
        size += chunk.length;
        if (size > 64 * 1024) {
          reject(new Error('payload too large'));
          req.destroy();
          return;
        }
        chunks.push(chunk);
      });
      req.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        if (!text) return resolve({});
        let body;
        try {
          body = JSON.parse(text);
        } catch {
          return reject(new Error('invalid json'));
        }
        // every route expects an object: null, an array or a bare number is refused here instead of crashing a route
        if (!body || typeof body !== 'object' || Array.isArray(body)) return reject(new Error('invalid json'));
        resolve(body);
      });
      req.on('error', reject);
    });

  const SECURITY = { ...SECURITY_HEADERS, 'Content-Security-Policy': cspFor(env) };
  const setSecurityHeaders = (res) => {
    for (const [k, v] of Object.entries(SECURITY)) res.setHeader(k, v);
    if (production) res.setHeader('Strict-Transport-Security', 'max-age=15552000; includeSubDomains');
  };
  const setCommonHeaders = (res, contentType = 'application/json; charset=utf-8') => {
    res.setHeader('Content-Type', contentType);
    setSecurityHeaders(res);
  };

  const sendJson = (res, status, body) => {
    setCommonHeaders(res);
    res.setHeader('Cache-Control', 'no-store'); // API answers can be personal: never cached by a browser or proxy
    res.writeHead(status);
    res.end(JSON.stringify(body));
  };
  // the public game list is long (every rule of every game) and holds nothing personal, so it may travel compressed; other answers are
  // not, because compressing a secret next to text somebody else chose can give the secret away
  const sendPublicJson = (req, res, body) => {
    res.setHeader('Vary', 'Accept-Encoding');
    if (!/\bgzip\b/.test(String(req.headers['accept-encoding'] || ''))) return sendJson(res, 200, body);
    zlib.gzip(JSON.stringify(body), { level: 5 }, (err, gz) => {
      if (err) return sendJson(res, 200, body);
      setCommonHeaders(res);
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Content-Encoding', 'gzip');
      res.writeHead(200);
      res.end(gz);
    });
  };
  // a file to save (the CSV exports): same security headers, never cached, and offered as a download
  const sendText = (res, status, contentType, filename, text) => {
    setCommonHeaders(res, contentType);
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.writeHead(status);
    res.end(text);
  };

  const includeDebugTokens = debugTokensEnabled(env); // only tests receive raw tokens in responses (they are not browsers)
  const emailSender = opts.emailSender || makeAuthEmailSender({ env, logger: opts.log || console });
  // Stage 20.5: privacy-light analytics (buffered, never blocks) and the admin store. Both need PostgreSQL; without it they are off.
  const dbAdmin = dbPool.hasDatabase() ? require('./db/admin') : null;
  const dbRetention = dbPool.hasDatabase() ? require('./db/retention') : null;
  // The switches re-read the rows from here when a worker only serves HTTP (lib/siteSwitches.js refreshIfStale).
  if (dbAdmin && dbAdmin.listSiteSwitches) siteSwitches.setLoader(() => dbAdmin.listSiteSwitches());
  // Stage 20.7: owner e-mail broadcasts. The worker sends queued mail in small batches; one instance sends (the provider's
  // idempotency key stops a retry from repeating a delivery). Off without PostgreSQL or without a configured mail provider.
  const broadcastStore = dbPool.hasDatabase() ? require('./db/broadcast') : null;
  const adminStore = dbAdmin && broadcastStore ? { ...dbAdmin, ...broadcastStore } : dbAdmin;
  const publicAppUrl = String(env.PUBLIC_APP_URL || '').trim().replace(/\/$/, '');
  const makeUnsubscribeUrl = (token) => (publicAppUrl ? `${publicAppUrl}/api/email/unsubscribe?token=${token}` : null);
  const broadcastWorker = broadcastStore && emailSender.enabled ? createBroadcastWorker({
    store: broadcastStore,
    makeUnsubscribeUrl,
    logger: opts.log || console,
    deliver: (m) => emailSender.sendBroadcast({
      to: m.to, subject: m.subject, html: m.html, text: m.text, idempotencyKey: m.idempotencyKey, signal: m.signal,
      headers: m.unsubscribeUrl ? { 'List-Unsubscribe': `<${m.unsubscribeUrl}>` } : {},
    }),
  }) : null;
  // One retry, at the moment a held lease ends, when a run found a broadcast another run still holds. Not a poll: it is scheduled only
  // when a lease exists, and a lease exists only while a broadcast is being sent (at most a few minutes, then it is claimed or done).
  let leaseRetry = null;
  // A failed run (the database did not answer) is retried a few times with a growing delay, then left to the periodic poller.
  const kickFailures = retryWithBackoff(() => {
    if (!broadcastWorker) return true;
    return broadcastWorker.runOnce().then((r) => {
      if (r && r.retryInMs != null && !leaseRetry) {
        leaseRetry = setTimeout(() => { leaseRetry = null; kickBroadcasts(); }, r.retryInMs + 2000);
        if (leaseRetry.unref) leaseRetry.unref();
      }
      return true;
    }, (e) => {
      if (e && e.code === 'LEASE_LOST') { setTimeout(() => kickBroadcasts(), 1000).unref(); return true; } // the owner stopped it, or another run has it: look for the next one
      (opts.log || console).error('[broadcast] sending failed: ' + e.message);
      return false;
    });
  }, [60 * 1000, 2 * 60 * 1000, 5 * 60 * 1000]);
  const kickBroadcasts = () => { void kickFailures.run(); };
  // Close this player's sockets that were opened with a session that no longer exists. `token` limits it to one
  // session (logout); `exceptToken` spares the session that was just created (a new login retires the old ones, 4002).
  // Used by the auth routes and by the admin console's sign-out.
  /** A role changed in the admin console: the live player takes it at once, so restricted games are judged by the new role. */
  // role changes per account, kept even when the account is not connected: a stored-role read that overlaps a change to
  // that same account is read again, so an older stored role cannot replace it (changes to other accounts do not matter)
  const roleVersions = new Map();
  const applyLiveRole = ({ playerId, role, unverified = false }) => {
    roleVersions.set(playerId, (roleVersions.get(playerId) || 0) + 1);
    const p = players.get(playerId);
    if (!p || typeof role !== 'string' || !role) return;
    p.role = role;
    p.roleUnverified = unverified === true; // set when the stored role could not be read back (fail closed)
    // the browser keeps the role it was given at the welcome: send the new role and the games it may now play
    send(p.ws, { t: 'role', role: roleOf(p) });
    send(p.ws, { t: 'games', ...gamesFor(p.ws, p) });
  };
  const closeSignedOutSockets = ({ playerId, token, tokenHash, exceptToken, replaced }) => {
    for (const ws of wss.clients) {
      const owner = ws.player || ws.pendingPlayer; // a socket still being checked belongs to its session too
      if (!owner || owner.id !== playerId) continue;
      if (token && ws.authToken !== token) continue;
      // tokenHash limits it to the sessions with that hash (the stored form), for sessions only known by their hash
      if (tokenHash && (!ws.authToken || require('crypto').createHash('sha256').update(String(ws.authToken)).digest('hex') !== tokenHash)) continue;
      if (exceptToken && ws.authToken === exceptToken) continue;
      const elsewhere = Boolean(exceptToken || replaced); // a newer sign-in or restore took this session's place (4002)
      revokeSocket(ws, elsewhere ? 4002 : 4001, elsewhere ? 'signed in elsewhere' : 'signed out');
    }
  };
  const analytics = createAnalytics({ store: opts.analyticsStore || dbAdmin, enabled: env.ANALYTICS_ENABLED !== '0', flushMs: opts.analyticsFlushMs || 15000, log: opts.log || console }); // opts.analyticsStore / analyticsFlushMs: tests only
  if (opts.analyticsStore) analytics.start(); // a test store has no database block to start the timer (start is safe to call twice)
  // A registered account counts as active once per UTC day: at its first authenticated message of that day, not only at login,
  // so a session that stays open across midnight is counted for the new day too.
  const markActive = (p, ws) => {
    if (!ws || !ws.authToken) return; // registered accounts only
    const day = new Date().toISOString().slice(0, 10);
    if (p.activeDay === day) return;
    p.activeDay = day;
    analytics.active(p.id); // the store keeps a keyed hash, not the id
  };
  const trackError = (code) => analytics.track('error', code);
  // Operations panel: when this process started, which commit Render built it from, and how sockets have closed since
  const deployedCommit = String(env.RENDER_GIT_COMMIT || '').slice(0, 12) || null; // the injected config, as the rest of start() reads it
  const socketCloses = createCloseCounter();
  const adminPlatform = () => ({
    uptimeSec: Math.round(process.uptime()), node: process.version, memoryMb: Math.round(process.memoryUsage().rss / 1048576),
    mode: dbPool.hasDatabase() ? 'postgres' : 'memory', rooms: rooms.size, players: players.size, sockets: wss.clients.size, shuttingDown,
    // derived from uptime, so the start time and the uptime describe the same lifetime even if start() ran earlier
    startedAt: new Date(Date.now() - process.uptime() * 1000).toISOString(), deployedCommit, socketCloses: socketCloses.stats(),
    // players with a live socket right now; `players` above also counts records kept after a disconnect
    playersConnected: [...players.values()].filter((p) => p.connected).length,
  });
  const renderDeploy = createRenderDeploy({ env }); // owner-only redeploy (admin console, Logs tab)
  const renderLogs = createRenderLogs({ env }); // Stage 20.8: Render's history for the owner (off until the RENDER_ settings exist)
  // the account no longer exists (deleted by its owner, or by the admin-console owner): leave the table, close the socket, forget the player
  // The stored public chat copy of a deleted account: a few tries, then logged. The in-memory copy is already scrubbed.
  async function scrubStoredPublicChat(playerId) {
    for (let attempt = 1; attempt <= 3; attempt++) {
      try { await dbPublicChat.scrubStored(playerId, pchat.history(), publicChatLib.KEEP); return; } catch (e) {
        if (attempt === 3) { console.error('[public chat] could not scrub the stored chat after 3 tries (the database copy keeps the old name): ' + e.message); return; }
        await new Promise((r) => setTimeout(r, attempt * 500));
      }
    }
  }
  const handleAccountDeleted = ({ playerId }) => {
    let storedChatScrub = Promise.resolve(); // set below; returned so the deletion route can wait for the database copy
    // drop this account's pseudonymous activity: pending in memory first (so no later write recreates it), then the stored rows
    if (dbAdmin) analytics.forget(playerId, () => dbAdmin.forgetActor(playerId)).catch(() => {}); // best effort
    // Finished games keep each seat's XP rows in memory until the server restarts: anonymise them as the record is.
    for (const room of rooms.values()) {
      if (room.registered) room.registered.delete(playerId); // no longer an account, so its XP is not kept
      if (!room.outcome || !Array.isArray(room.outcome.xp)) continue;
      for (const x of room.outcome.xp) if (x.id === playerId) { x.id = null; x.name = 'Player'; x.saved = false; }
      // the copied winner list shown after a game (outcomeOf copies the name): clear it too
      if (Array.isArray(room.outcome.winners)) for (const w of room.outcome.winners) if (w.id === playerId) { w.id = null; w.name = DELETED_NAME; }
    }
    // The seats at tables are anonymised whether or not this server still holds an in-memory player (one may have been
    // garbage-collected after a disconnect while its game went on), so the early return comes after that.
    const p = players.get(playerId);
    // The real name must not outlive the account anywhere: not in the table, its log or chat, and not in the match
    // record when the game finishes. Rename the seat everywhere first, then let the player leave (a bot keeps it).
    // Every name this person went by at a table: the lobby name, the name a running game started with, a stale copy.
    const oldNames = new Set(p ? [p.name] : []);
    for (const room of rooms.values()) {
      const seats = [...room.members, ...room.spectators, ...(room.seated || [])]; // seated: a departed player keeps the seat in a running game
      for (const m of seats) if (m.id === playerId) oldNames.add(m.name);
      // names their chat messages were sent under (collected before any sender name is overwritten below)
      for (const c of room.chat || []) if (c.id === playerId && typeof c.name === 'string') oldNames.add(c.name);
      for (const c of room.chat || []) if (c.reply && c.reply.id === playerId && typeof c.reply.name === 'string') oldNames.add(c.reply.name);
    }
    // and the names they used in the public chat, which may differ from any table name and outlive the in-memory player
    // (a reply quote keeps its own copy of the name, which can outlive the original message once that leaves the history)
    for (const c of pchat.history()) {
      if (c.id === playerId && typeof c.name === 'string') oldNames.add(c.name);
      if (c.reply && c.reply.id === playerId && typeof c.reply.name === 'string') oldNames.add(c.reply.name);
    }    oldNames.delete(DELETED_NAME);
    // longest first: a shorter name ("Sam") must not be replaced inside a longer one ("Sam Smith") before the longer is matched
    const nameList = [...oldNames].sort((a, b) => b.length - a.length);
    // a reply quote is a copy of someone's name and words: it is anonymised and scrubbed like the message itself
    const scrubReply = (c) => {
      if (!c.reply || c.reply.hidden) return;
      if (c.reply.id === playerId) c.reply = { ...c.reply, id: null, name: DELETED_NAME };
      if (typeof c.reply.text === 'string') c.reply = { ...c.reply, text: scrubText(c.reply.text, nameList, DELETED_NAME) };
    };
    if (p) p.name = DELETED_NAME;
    for (const room of rooms.values()) {
      // chat first, in every room: someone who left a lobby keeps their messages there without a seat
      for (const c of room.chat || []) {
        if (c.id === playerId) { c.name = DELETED_NAME; c.avatar = '🧙'; }
        if (typeof c.text === 'string') c.text = scrubText(c.text, nameList, DELETED_NAME);
        // a reply keeps its own copy of the quoted message: anonymise that copy too
        if (c.reply && typeof c.reply === 'object') {
          if (c.reply.id === playerId) { c.reply.id = null; c.reply.name = DELETED_NAME; }
          if (typeof c.reply.text === 'string') c.reply.text = scrubText(c.reply.text, nameList, DELETED_NAME);
        }
      }
      const seated = [...new Set([...room.members, ...room.spectators, ...(room.seated || [])])].filter((m) => m.id === playerId);
      if (!seated.length && (!p || p.room !== room.code)) continue;
      for (const m of seated) { m.name = DELETED_NAME; m.avatar = '🧙'; }
      // the game's own copy: players, every log line, trick records (the plugin owns its state)
      if (room.game && typeof room.game.scrub === 'function') room.game.scrub(nameList, DELETED_NAME);
    }
    // the public chat keeps its own copies of names, texts and reply quotes
    for (const c of pchat.history()) {
      if (c.id === playerId) { c.name = DELETED_NAME; c.avatar = '🧙'; }
      if (typeof c.text === 'string') c.text = scrubText(c.text, nameList, DELETED_NAME);
      scrubReply(c);
    }
    // the stored copy is scrubbed the same way, and older stored rows are trimmed away (see db/publicChat.js)
    if (dbPool.hasDatabase()) storedChatScrub = scrubStoredPublicChat(playerId);
    pLeave(playerId);
    if (!p) return storedChatScrub; // nothing else is held in memory for this account
    try { if (p.room) leaveRoom(p); } catch { /* the player is going away either way */ }
    if (p.ws) revokeSocket(p.ws, 4001, 'account deleted');
    // another device that signed in separately has its own socket (and its own player object): close those too
    // a socket still being checked for this account (its hello is awaiting the database) is closed too
    for (const ws of wss.clients) if ((ws.player || ws.pendingPlayer)?.id === playerId) revokeSocket(ws, 4001, 'account deleted');
    for (const [tok, q] of tokens) if (q.id === playerId) tokens.delete(tok);
    clearTimeout(p.dropTimer);
    players.delete(playerId);
    return storedChatScrub;
  };
  // Notifications for people who are not looking (lib/notifier.js): off without a database or without this server's push keys.
  const notifier = createNotifier({
    sender: dbPool.hasDatabase() ? (opts.pushSender || joinSenders(createSender(env), createAppSender(env))) : null, store: dbNotify, log: opts.log || console,
    isWatching: (id) => { const p = players.get(id); return Boolean(p && p.connected && !p.away); },
  });
  const reminders = createReminders({
    store: dbNotify, notifier, log: opts.log || console, dailyOn: () => gameFlags.isEnabled('sudoku', 'user'),
    releases: () => releasesIn(fs.readFileSync(path.join(__dirname, 'public', 'whats-new-data.js'), 'utf8')),
  });
  const gameName = (id) => (games.get(id) || {}).name || 'A game';
  /** A line for somebody who is here now, and a notification for somebody who is not. */
  function tellPeople(ids, kind, text, { url = '/', title = 'Tableverse', tag = kind } = {}) {
    for (const id of new Set(ids)) { const p = players.get(id); if (p && p.connected) send(p.ws, { t: 'socialNotice', kind, text }); }
    void notifier.tell(ids, 'invites', { title, body: text, url, tag }, { ttl: 3600 });
  }
  const nightKeeper = createNightKeeper({
    store: dbNights, log: opts.log || console,
    onRemind: (n) => tellPeople(n.people.filter((x) => x.answer !== 'no').map((x) => x.id), 'night-soon', `${n.hostName}’s game night with ${gameName(n.gameId)} starts in ${Math.max(1, Math.round((n.startsAt - Date.now()) / 60000))} minutes.`, { url: `/#night=${n.id}`, tag: `night-${n.id}` }),
    onOpen: async (n) => {
      // the table opens by itself for the host, or else for the first person who said yes and is here with no table of their own
      const free = (id) => { const p = players.get(id); return p && p.connected && !p.away && !rooms.get(p.room) ? p : null; };
      const first = [n.hostId, ...n.people.filter((x) => x.answer === 'yes').map((x) => x.id)].map(free).find(Boolean);
      if (first) await handlers.night(first, { id: n.id }).catch((e) => console.error('[nights] the table did not open: ' + e.message));
      tellPeople(n.people.filter((x) => x.answer !== 'no' && !(first && x.id === first.id)).map((x) => x.id), 'night-open', `${n.hostName}’s game night is on. Come to the table!`, { url: `/#night=${n.id}`, tag: `night-${n.id}` });
    },
  });
  // Tables that belong to a game night or a cup match: the key ('night:<id>', 'cup:<id>:<round>:<slot>') -> the table's code.
  const specialRooms = new Map();
  const specialTurns = new Map(); // two people arriving at once follow each other, so only one table is made
  /** Takes a player to the table of a game night or a cup match, and makes it when it is not there. */
  function toSpecialTable(p, key, { gameId, people, seats, extra }) {
    const run = async () => {
      const open = rooms.get(specialRooms.get(key));
      if (open && open.special === key && open.status !== 'finished') {
        if (p.room === open.code) return broadcast(open);
        return handlers.join(p, { code: open.code, name: p.name });
      }
      await handlers.create(p, { gameId }, (room) => {
        room.visibility = 'private';
        room.special = key;
        Object.assign(room, extra);
        for (const id of people) room.admitted.add(id); // everybody it was planned with may sit down, friends of the host or not
        const def = games.get(gameId);
        room.seats = games.fitSeats(def, seats);
        specialRooms.set(key, room.code);
      });
      const room = rooms.get(p.room);
      if (room && room.special === key) broadcast(room);
    };
    const turn = (specialTurns.get(key) || Promise.resolve()).then(run, run);
    const settled = turn.catch(() => {}).then(() => { if (specialTurns.get(key) === settled) specialTurns.delete(key); });
    specialTurns.set(key, settled);
    return turn;
  }
  /** The two people of a cup match hear that they can play. */
  const tellCupMatch = (id, gameId, ids) => tellPeople(ids, 'cup-match', `Your next cup match in ${gameName(gameId)} is ready.`, { url: `/#cup=${id}`, tag: `cup-${id}` });
  /** After a result: the next two players are told, or everybody hears who won the cup. */
  function afterCupResult(id, r) {
    if (!r) return;
    if (r.champion) {
      const w = players.get(r.champion);
      tellPeople(r.everybody.filter((x) => x !== r.champion), 'cup-done', `${w ? w.name : 'Somebody'} won the cup in ${gameName(r.gameId)}.`, { tag: `cup-${id}` });
      tellPeople([r.champion], 'cup-won', `You won the cup in ${gameName(r.gameId)}!`, { tag: `cup-${id}` });
    } else {
      if (r.next) tellCupMatch(id, r.gameId, r.next);
      for (const x of r.everybody) { const p = players.get(x); if (p && p.connected) send(p.ws, { t: 'cups' }); } // the bracket changed: ask again
    }
  }
  /** A cup match is over at its table. A tie, or a game nobody won, is played again; somebody who left has lost. */
  function finishCupMatch(room) {
    const seated = (room.seated || room.members).map((m) => m.id), left = room.leftEarly || new Set();
    const here = seated.filter((id) => !left.has(id)), won = room.outcome.winners.map((w) => w.id);
    const winner = here.length === 1 ? here[0] : won.length === 1 && !left.has(won[0]) ? won[0] : null;
    if (!winner) return;
    dbCups.result(room.cup.id, room.cup.round, room.cup.slot, winner).then((r) => afterCupResult(room.cup.id, r)).catch((e) => console.error('[cups] a result was not saved: ' + e.message));
  }
  const dailyShelf = daily.createShelf(); // the daily puzzles people have open or left half done
  const authRoutes = createAuthRoutes({
    env,
    googleVerifier: opts.googleVerifier || null, // tests only: a verifier with a local key instead of Google's
    googleExchanger: opts.googleExchanger || null, // tests only: Google's token endpoint replaced by a stub
    googleAllowed: privacyLive, // Google sign-in is offered only while the privacy notice is live
    onEvent: (metric, dim, playerId) => { analytics.track(metric, dim || ''); if (playerId) analytics.active(playerId); },
    extraRoutes: (ctx) => createAdminRoutes({
      env, store: adminStore, analytics, platform: adminPlatform, ctx, auth: dbAuth, emailSender, renderLogs, renderDeploy,
      onSignedOut: closeSignedOutSockets, onAccountDeleted: handleAccountDeleted, onRoleChanged: applyLiveRole, onBroadcastQueued: kickBroadcasts, makeUnsubscribeUrl,
    }).routes,
    production,
    trustProxy,
    emailSender,
    sendJson,
    sendText,
    readJsonBody,
    avatars: AVATARS,
    log: opts.log || console,
    // a signed-out or reset account must not keep playing on an already open socket
    // Is this table code still open on this server? ('lobby' | 'playing' | null). Used to drop stale recent tables.
    tableStatus: (code) => { const r = rooms.get(code); return r ? r.status : null; },
    friendsContext: {
      payInvites,
      presence: presenceView,
      validateRoomInvite: async (inviterId, gameId, roomCode) => {
        const room = rooms.get(roomCode);
        const player = players.get(inviterId);
        // public and private tables both take invitations: a public table is open to everyone anyway, so an invitation there is a direct link to it
        return Boolean(room && player && room.status === 'lobby' && room.gameId === gameId && player.room === roomCode
          && (room.hostId === inviterId || room.members.some((m) => m.id === inviterId && !m.bot)) // any seated player can invite, not only the host
          && ((room.hosts || (room.hosts = new Set())).add(inviterId), true)); // their accepted invitations stay valid like a host's
      },
      onEvent: (event) => (event.type === 'friend-removed' ? onFriendRemoved(event.playerId, event.friendId) : notifyAccount(event.playerId, event)),
    },
    togetherContext: {
      dailyOpen: (id) => dailyShelf.get(id), pushKey: () => notifier.publicKey, pushApp: () => notifier.app, pushTest: notifier.test,
      gameFor: (playerId, gameId) => { const p = players.get(playerId); return games.get(gameId) && gameFlags.isEnabled(gameId, p ? roleOf(p) : 'user') ? games.get(gameId) : null; },
      nightsChanged: () => nightKeeper.refresh(), tellPeople, tellCupMatch, afterCupResult,
      cupTableBusy: (id, round, slot) => { const r = rooms.get(specialRooms.get(`cup:${id}:${round}:${slot}`)); return Boolean(r && r.status === 'playing'); },
    },
    onSignedOut: closeSignedOutSockets,
    // a guest's e-mail link was used: the same player is now an account, so the live session is no longer a guest for game gates
    // A guest's account was confirmed (from the e-mail link, in any browser): the live player and every open socket of it
    // see the account at once, so the page drops its guest state and the guest restrictions stop applying.
    onGuestUpgraded: ({ playerId, username, displayName }) => {
      const p = players.get(playerId);
      if (!p) return;
      p.isAnonymous = false;
      p.username = username || p.username || null;
      if (displayName) {
        // the name chosen on the account step is the live name at once (same rule as a profile change: running seats keep theirs)
        p.name = displayName;
        const room = rooms.get(p.room);
        const m = room && room.members.find((x) => x.id === p.id);
        if (m && room.status !== 'playing') m.name = p.name;
        const s = room && room.spectators.find((x) => x.id === p.id);
        if (s) s.name = p.name;
        if (room) broadcast(room);
      }
      if (!p.role || p.role === 'guest') p.role = 'user'; // owner and admin keep their role
      for (const ws of wss.clients) {
        const owner = ws.player || ws.pendingPlayer;
        if (!owner || owner.id !== playerId) continue;
        send(ws, { t: 'identity', isGuest: false, role: roleOf(p), username: p.username, guestLocked: [] });
      }
      broadcastGames();
    },
    // the display name and/or avatar was changed over HTTP (profile page): same effect as the lobby's own change
    onProfileChanged: ({ playerId, displayName, avatar, hat, outfit, move }) => {
      // a special character comes here only after the wallet checked that it is owned (lib/accountRoutes.js)
      const p = players.get(playerId);
      if (!p) return;
      if (hat !== undefined) p.hat = hat || null; // the worn shop hat; shown through hatOf() wherever the player is listed
      if (outfit !== undefined) p.outfit = outfit || null; // the same for the worn outfit
      if (move !== undefined) p.move = move || null; // and for the character's move
      if (displayName) p.name = displayName;
      if (avatar && (SPECIAL.includes(avatar) || isAllowedAvatar(avatar, AVATARS))) p.avatar = avatar;
      const room = rooms.get(p.room);
      if (!room) return;
      const m = room.members.find((x) => x.id === p.id);
      if (m) {
        if (displayName && room.status !== 'playing') m.name = p.name; // a running game keeps the names it started with
        if (avatar && (SPECIAL.includes(avatar) || isAllowedAvatar(avatar, AVATARS))) m.avatar = p.avatar;
      }
      const s = room.spectators.find((x) => x.id === p.id);
      if (s) {
        if (displayName) s.name = p.name;
        if (avatar && (SPECIAL.includes(avatar) || isAllowedAvatar(avatar, AVATARS))) s.avatar = p.avatar;
      }
      broadcast(room);
    },
    // the account no longer exists: leave the table, close the socket, forget the player on this server
    onAccountDeleted: handleAccountDeleted,
  });

  const staticFiles = createStaticFiles();
  const activeAuthRequests = new Set();
  const handleHttp = async (req, res) => {
    setSecurityHeaders(res); // apply to success and error responses, including health checks and 404s
    let rel;
    try {
      rel = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    } catch {
      // a malformed %-escape: an unknown player page is a plain 404 (as for any other name that does not exist); anything else is a bad request
      let raw = '';
      try { raw = new URL(req.url, 'http://x').pathname; } catch { /* keep empty */ }
      if (raw.startsWith('/api/players/')) return sendJson(res, 404, { ok: false, error: 'No such player.' });
      res.writeHead(400);
      return res.end();
    }

    const authRequest = authRoutes.handle(req, res, rel);
    if (rel.startsWith('/api/auth/')) {
      activeAuthRequests.add(authRequest);
      authRequest.then(() => activeAuthRequests.delete(authRequest), () => activeAuthRequests.delete(authRequest));
    }
    if (await authRequest) return;

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { Allow: 'GET, HEAD, POST' });
      return res.end();
    }

    if (rel === '/healthz') {
      res.setHeader('Cache-Control', 'no-store');
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      return res.end('ok');
    }
    if (rel === '/readyz') {
      if (shuttingDown) { res.setHeader('Cache-Control', 'no-store'); res.writeHead(503, { 'Content-Type': 'text/plain' }); return res.end('shutting down'); }
      const respond = (status, text) => {
        res.setHeader('Cache-Control', 'no-store');
        res.writeHead(status, { 'Content-Type': 'text/plain' });
        res.end(text);
      };
      readiness().then(({ status, body }) => respond(status, body));
      return;
    }
    // Public snapshot for visitors: the home page shows the game list and the table directory without a session or a socket.
    if (rel === '/api/games') {
      return sendPublicJson(req, res, { ok: true, gamesV: gamesVersion, games: gameListFor(games.list()), tables: publicTables(), daily: daily.puzzleOf(), gameDay: gameOfDay(), announcement, guestPlay: guestPolicy.guestPlayEnabled(env), guestHours: guestPolicy.guestTtlHours(env), communityLink: communityLinks.get() || null, instagramLink: instagramLinks.get() || null, ...legalFlags });
    }
    if (rel === '/api/release-notes') return sendPublicJson(req, res, { ok: true, releases: releaseNotes.list() }); // notes written after this build
    if (rel.includes('\0')) {
      res.writeHead(400);
      return res.end();
    }
    // The privacy notice and the terms (/privacy, /terms): each shown only when its own switch is on and its text is complete
    // (fail closed). Served from lib/legal, never from public/, so the raw drafts are not reachable.
    if (rel === '/privacy' || rel === '/terms') {
      const live = rel === '/privacy' ? privacyLive : termsLive;
      const body = live ? legalPages.renderLegal(LEGAL_TEXT[rel.slice(1)], env) : null;
      if (!body) {
        res.writeHead(404, { 'Content-Type': 'text/plain' });
        return res.end('Not found');
      }
      const html = legalPages.legalPage(rel === '/privacy' ? 'Privacy notice' : 'Terms of use', body);
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache', 'Content-Length': Buffer.byteLength(html) });
      return res.end(html);
    }
    // How to delete an account, for people without the app (Google Play asks for this address). Live together with the privacy notice.
    if (rel === '/delete-account') {
      const body = privacyLive ? legalPages.renderLegal(LEGAL_TEXT.deleteAccount, env) : null;
      if (!body) { res.writeHead(404, { 'Content-Type': 'text/plain' }); return res.end('Not found'); }
      const html = legalPages.legalPage('Delete your account', body);
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache', 'Content-Length': Buffer.byteLength(html) });
      return res.end(html);
    }
    // Link-preview pages for games (/play/<game>): only games a signed-out visitor can see (lib/sharePages.js)
    const sharePage = sharePages.handle(rel, { visibleGame: (id) => gameFlags.withFlags(games.list()).find((g) => g.id === id && g.enabled) || null });
    if (sharePage) {
      res.writeHead(sharePage.status, { 'Content-Type': sharePage.type, 'Cache-Control': sharePage.cache, ...SECURITY });
      return res.end(sharePage.body);
    }
    if (rel.endsWith('/')) rel += 'index.html';
    const file = path.normalize(path.join(PUBLIC_DIR, rel));
    if (!file.startsWith(PUBLIC_DIR + path.sep)) {
      res.writeHead(403);
      return res.end();
    }
    // Checked on the normalized path, so encoded aliases (/%2fimpressum.html, /x%2f..%2fimpressum.html) cannot reach the file.
    // The raw template is never sent: it is served only when published and fully filled from env (fail closed).
    if (file === path.join(PUBLIC_DIR, 'impressum.html')) {
      if (!impressumOn) {
        res.writeHead(404, { 'Content-Type': 'text/plain' });
        return res.end('Not found');
      }
      return fs.readFile(file, 'utf8', (err, template) => {
        const html = err ? null : legalPages.renderImpressum(template, env);
        if (!html) {
          res.writeHead(404, { 'Content-Type': 'text/plain' });
          return res.end('Not found');
        }
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache', 'Content-Length': Buffer.byteLength(html) });
        res.end(html);
      });
    }
    const type = MIME[path.extname(file)] || 'application/octet-stream';
    staticFiles.load(file, type, (err, entry) => {
      if (err) {
        res.writeHead(404, { 'Content-Type': 'text/plain' });
        return res.end('Not found');
      }
      staticFiles.respond(req, res, entry, {
        'Content-Type': type,
        'Cache-Control': 'no-cache', // always revalidate; the ETag turns that into a cheap 304
        ...SECURITY,
        ...(production ? { 'Strict-Transport-Security': 'max-age=15552000; includeSubDomains' } : {}),
      });
    });
  };
  // An unexpected error in any route answers 500 (and is logged) instead of leaving the request hanging until the timeout.
  const server = http.createServer((req, res) => {
    // Every response carries an ID so a user report ("it failed at 21:40") can be matched to one log line.
    const requestId = requestIdFrom(req.headers['x-request-id']);
    res.setHeader('X-Request-Id', requestId);
    if (shuttingDown) {
      res.writeHead(503, { 'Connection': 'close' });
      return res.end('shutting down');
    }
    handleHttp(req, res).catch((err) => {
      trackError('http_unhandled');
      httpLog.error('http.unhandled', { requestId, method: req.method, path: String(req.url).split('?')[0], err });
      try {
        if (!res.headersSent) { res.writeHead(500, { 'Content-Type': 'text/plain' }); res.end('Server error'); }
        else res.destroy();
      } catch { /* the socket is gone */ }
    });
  });
  // Bound incomplete HTTP requests and idle keep-alive sockets. These are request-receive timeouts,
  // not limits on how long a completed auth/database operation may take to respond.
  server.headersTimeout = opts.headersTimeoutMs ?? 10000;
  server.requestTimeout = opts.requestTimeoutMs ?? 30000;
  server.keepAliveTimeout = opts.keepAliveTimeoutMs ?? 5000;

  // ------------------------------------------------------------ helpers
  const send = (ws, obj) => sendBounded(ws, obj, maxBufferedBytes);
  const sendError = (p, message) => send(p.ws, { t: 'error', message });
  const joinCode = (msg) => typeof msg.code === 'string' ? msg.code.trim().toUpperCase() : '';
  /**
   * invite_joined: someone newly took a seat or a place as spectator at a table after arriving through a table link
   * ("link") or an accepted friend invitation ("friend"). The page says how they arrived (msg.via); anything else is not
   * counted. Called only where a person is added to the table, never for a reconnect, a seat taken back or a join of
   * someone who is already there, so one arrival is one count.
   */
  const INVITE_VIA = new Set(['link', 'friend']);
  const trackInviteJoin = (msg) => { if (msg && INVITE_VIA.has(msg.via)) analytics.track('invite_joined', msg.via); };
  const sendJoinError = (p, tableCode, message) => send(p.ws, { t: 'error', code: 'join_failed', tableCode, message });
  // Guest play policy (lib/guestPolicy.js): a guest who taps a locked game gets a code the page turns into an account dialog.
  /** The role that decides which games this player may use (public/game-access.js): owner, admin, user or guest. */
  const roleOf = (p) => gameAccess.roleOf({ isGuest: Boolean(p.isAnonymous), role: p.role });
  /**
   * The game list for this viewer: `access` (the owner's mode for the game) and `enabled` (may this viewer play it now).
   * Without a viewer (the public /api/games call) `enabled` means open to everybody.
   */
  // The rules and options of every game are about 77 KB and change only with a release. A page that still has them (it names their version in
  // its hello) gets just each game's switches, in menu order: [id, access, enabled, beta]. Any other page gets the whole list, as always.
  const gamesVersion = crypto.createHash('sha256').update(JSON.stringify(games.list())).digest('base64url').slice(0, 12);
  const gamesFor = (ws, p) => {
    const games_ = gameListFor(games.list(), p || undefined);
    return ws && ws.gamesHave === gamesVersion ? { gamesV: gamesVersion, gameSwitches: games_.map((g) => [g.id, g.access, g.enabled, g.beta]) } : { gamesV: gamesVersion, games: games_ };
  };
  const gameListFor = (list, p) => gameFlags.withFlags(list, p ? roleOf(p) : undefined);
  const sendGuestLocked = (p, gameId, tableCode) => send(p.ws, { t: 'error', code: 'guest_locked', gameId, tableCode, message: 'Create a free account to play this game.' });
  /** Account-only for guests, always (not a switch): reporting. Sends the account prompt; true when refused. */
  const guestBarred = (p, feature) => {
    if (roleOf(p) !== 'guest') return false;
    send(p.ws, { t: 'error', code: 'guest_locked', feature, message: 'Create a free account to use this.' });
    return true;
  };
  /** A guest asks for something the owner has locked for guests (lib/guestFeatures.js). Sends the account prompt; true when refused. */
  const guestLocked = (p, feature, tableCode) => {
    if (roleOf(p) !== 'guest' || guestFeatures.allowed(feature)) return false;
    send(p.ws, { t: 'error', code: 'guest_locked', feature, tableCode, message: 'Create a free account to use this.' });
    return true;
  };
  /**
   * Refuse a game for this player when the owner's access mode excludes their role. A guest who could play the game as a
   * registered player gets the account prompt (guest_locked); anyone else gets the plain refusal. Returns true when refused.
   */
  const refuseGame = (p, gameId, tableCode) => {
    const role = roleOf(p);
    if (gameFlags.isEnabled(gameId, role)) return false;
    if (role === 'guest' && gameFlags.isEnabled(gameId, 'user')) sendGuestLocked(p, gameId, tableCode);
    else if (tableCode !== undefined) sendJoinError(p, tableCode, 'That game is not available right now.');
    else sendError(p, 'That game is not available right now.');
    return true;
  };
  /** The ids of the guests (not bots, not registered players) at a table, sorted. */
  const guestIdsAt = (room) => room.members
    .filter((m) => { if (m.bot) return false; const mp = players.get(m.id); return Boolean(mp) && roleOf(mp) === 'guest'; })
    .map((m) => m.id).sort();
  const trialRefusedTo = (ws, gameId, tableCode) => { if (ws) send(ws, { t: 'error', code: 'guest_locked', feature: 'trial', gameId, tableCode, message: 'Create a free account to keep playing.' }); };
  const trialRefused = (p, gameId, tableCode) => trialRefusedTo(p.ws, gameId, tableCode);
  /**
   * Guest game limits (Games tab): when a game starts (or rematches) every guest at the table uses one play of it, all or
   * nothing. Returns { refused, charged }: refused is the guest whose device is at its limit (or null), charged the device
   * keys whose play was reserved (given back if the start is cancelled). Registered players and games
   * with no limit are not counted. A guest with no device key (made before keys existed) is not counted either.
   */
  const trialGate = async (room) => {
    const limit = gameFlags.trialLimitOf(room.gameId);
    if (limit === null) return { refused: null, charged: [], guestIds: null }; // no limit: nothing to check or count
    const guests = guestIdsAt(room).map((id) => room.members.find((m) => m.id === id));
    if (!guests.length) return { refused: null, charged: [], guestIds: [] };
    const guestIds = guests.map((m) => m.id);
    const keys = await dbGuestTrials.trialKeysFor(guestIds);
    const byKey = new Map();
    for (const m of guests) { const k = keys.get(m.id); if (k) byKey.set(k, m); }
    if (!byKey.size) return { refused: null, charged: [], guestIds };
    const charged = [...byKey.keys()];
    // the limit may have changed while the keys were looked up: the reservation must use the limit as it is now
    if (gameFlags.trialLimitOf(room.gameId) !== limit) return { refused: null, charged: [], guestIds, stale: true };
    const r = await dbGuestTrials.reservePlays({ gameId: room.gameId, limit, trialKeys: charged });
    if (!r.ok) return { refused: byKey.get(r.trialKey) || null, charged: [], guestIds };
    // the limit may also change while the plays are reserved: give them back and ask for the start again
    if (gameFlags.trialLimitOf(room.gameId) !== limit) {
      await dbGuestTrials.releasePlays({ gameId: room.gameId, trialKeys: charged }).catch((e) => console.error('[games] could not give back guest plays: ' + e.message));
      return { refused: null, charged: [], guestIds, stale: true };
    }
    return { refused: null, charged, guestIds };
  };
  /**
   * A guest whose device has used every play of the game is told when they create or join a table, not only at the start.
   * Read only: nothing is counted here (the start check is the exact one). True when refused.
   */
  const trialBlockedAtEntry = async (p, gameId, tableCode) => {
    const limit = gameFlags.trialLimitOf(gameId);
    if (limit === null || roleOf(p) !== 'guest') return false;
    const asked = p.ws; // the socket that asked: the answer goes there, even if the connection is replaced during the checks
    const key = (await dbGuestTrials.trialKeysFor([p.id])).get(p.id);
    if (!key) return false;
    if ((await dbGuestTrials.playsOf(key, gameId)) < limit) return false;
    trialRefusedTo(asked, gameId, tableCode);
    return true;
  };
  /**
   * Human seats at a table whose current role may not play its game. Each person is judged by their live role (a demoted
   * admin or a guest who upgraded is judged as they are now). A person with no live record is treated as not allowed.
   */
  const ineligibleHumans = (room) => room.members.filter((m) => {
    if (m.bot) return false;
    const mp = players.get(m.id);
    return !mp || !gameFlags.isEnabled(room.gameId, roleOf(mp));
  });
  /** Pays the friend invites that became due for these accounts and tells everybody who got something. Never throws. */
  function payInvites(playerIds) {
    const ids = [...new Set(playerIds)].filter((id) => /^[0-9a-f-]{36}$/i.test(String(id)));
    if (!ids.length || !dbPool.hasDatabase()) return Promise.resolve();
    return dbInvites.settle(ids).then((paid) => { for (const p of paid) notifyAccount(p.playerId, { type: p.friend ? 'invite-paid' : 'invite-welcome', ...p }); })
      .catch((e) => console.error('[invites] could not be paid now:', e && e.message));
  }
  function notifyAccount(playerId, event) {
    const recipient = players.get(playerId);
    const text = {
      'friend-request': 'You have a new friend request.',
      'friend-accepted': event.by ? `${event.by} accepted your friend request.` : 'Your friend request was accepted.',
      'table-invitation': `${event.by || 'A friend'} invited you to play ${gameName(event.gameId)}.`, // the table may be public or private
      'challenge-invite': `${event.by || 'A friend'} wants you on their table challenge team this week.`,
      'invite-paid': `${event.friend} joined through your link and played ${INVITE_GAMES} games: +${event.coins} coins.${event.gift ? ` You can now play as ${event.gift}.` : ''}`,
      'invite-welcome': `Your welcome gift${event.by ? ` for joining through ${event.by}` : ''}: +${event.coins} coins.`,
      'invitation-declined': 'A friend declined your table invitation. You can invite them again.',
    }[event.type];
    if (!text) return;
    if (event.type !== 'invitation-declined') void notifier.tell(playerId, 'invites', { title: 'Tableverse', body: text, url: '/#friends', tag: event.type }, { ttl: 3600 });
    if (!recipient || !recipient.connected) return; // live-only; DB records remain authoritative
    send(recipient.ws, { t: 'socialNotice', kind: event.type, text, invitationId: event.invitationId });
  }
  /**
   * A friendship ended. Whoever could only be at a private table because of it loses access (policy: docs/PRIVATE_TABLES.md).
   * Both people are looked at wherever they are: it does not matter whether the inviter is the current host, a previous host
   * or has left. The database decides (the removal already revoked the invitations); this applies the result to live tables.
   */
  async function onFriendRemoved(a, b) {
    try {
      for (const room of [...rooms.values()]) {
        if (room.visibility !== 'private') continue;
        await enforceAccess(room, [a, b].filter((id) => players.get(id)?.room === room.code));
      }
    } catch (err) {
      console.error('[server] applying a removed friendship failed:', err.message);
    }
    publishPresence(a);
    publishPresence(b);
  }
  async function publishPresence(playerId) {
    if (!dbPool.hasDatabase()) return; // friends exist only with PostgreSQL
    await siteSwitches.refreshIfStale(); // another instance may have switched friends off: re-read a stale snapshot first
    if (!siteSwitches.allowed('friends')) return; // friends switched off: no friends list is read or sent, over WebSocket either
    try {
      const friends = await dbFriends.listFriends(playerId, presenceView);
      const owner = players.get(playerId);
      if (owner && owner.connected) send(owner.ws, { t: 'socialPresence', friends });
      for (const friend of friends) {
        const recipient = players.get(friend.id);
        if (recipient && recipient.connected) send(recipient.ws, {
          t: 'socialPresence', playerId,
          online: presenceView.get(playerId).online,
          lastSeen: presenceView.get(playerId).lastSeen,
          playing: presenceView.get(playerId).playing,
          ping: presenceView.get(playerId).ping,
        });
      }
    } catch (err) {
      console.error('[server] presence update failed:', err.message);
    }
  }
  /** Private-table access: the rule is in lib/roomAccess.js; this wires it to the database. `present` = already at the table. */
  async function canEnterRoom(p, room, { present = false } = {}) {
    if (room.removed && room.removed.has(p.id)) return false; // removed by the host
    try {
      const { allowed } = await decideAccess({
        room, playerId: p.id, isAnonymous: p.isAnonymous, hasDatabase: dbPool.hasDatabase(), present,
        invitedBy: (inviterIds, opts) => dbFriends.canJoinPrivateRoom(p.id, room.code, room.gameId, inviterIds, opts),
      });
      if (allowed && room.denied) room.denied.delete(p.id);
      return allowed;
    } catch (err) {
      console.error('[server] private room authorization failed:', err.message);
      return false;
    }
  }
  /** Re-check, against the database, everyone at this private table (or just `ids`) and apply the policy to those who lost access. */
  async function enforceAccess(room, ids = null) {
    if (room.visibility !== 'private') return;
    const here = ids || [...room.members.filter((m) => !m.bot).map((m) => m.id), ...room.spectators.map((x) => x.id)];
    for (const id of here) {
      const q = players.get(id);
      if (!q || q.room !== room.code || rooms.get(room.code) !== room) continue;
      if (!(await canEnterRoom(q, room, { present: true }))) revokeAccess(q, room);
    }
  }
  /**
   * "You may no longer be at this table". A seat in a game that is RUNNING is protected: the person finishes that game
   * (nobody's game is aborted by a friendship change) but is marked and cannot come back; everyone else leaves now.
   */
  function revokeAccess(q, room) {
    (room.denied || (room.denied = new Set())).add(q.id);
    const seated = room.members.some((m) => m.id === q.id && !m.bot);
    if (seated && room.status === 'playing') {
      if (q.connected) send(q.ws, { t: 'notice', text: 'You no longer have access to this private table. You can finish this game, but you cannot come back to the table.' });
      return;
    }
    leaveRoom(q);
    if (q.connected) {
      send(q.ws, { t: 'left' });
      send(q.ws, { t: 'notice', text: 'You no longer have access to that private table, so you left it.' });
      send(q.ws, tablesMsg(q));
    }
  }
  const CUP_FIXED = new Set(['addBot', 'removeBot', 'setOptions', 'setSeats', 'setVisibility', 'changeGame', 'kick', 'rematch']); // what a cup match does not let its host change
  const isConnected = (m) => m.bot || !!players.get(m.id)?.connected;
  /** A bot is playing this seat for a person: they left the running game, or they have been offline long enough for the server to play for them. */
  const isStandIn = (room, m) => {
    if (room.status !== 'playing') return false;
    if (m.bot) return !!((room.leftEarly && room.leftEarly.has(m.id)) || (room.leftDone && room.leftDone.has(m.id)));
    const q = players.get(m.id);
    return !!q && !q.connected && Date.now() - (q.lastSeen || 0) >= absentMs;
  };
  /** The public @handle of a registered human at the table (null for bots, guests and anonymous players). */
  const usernameOf = (m) => (m.bot ? null : (players.get(m.id) || {}).username || null);
  const moveOf = (m) => (m.bot ? undefined : (players.get(m.id) || {}).move || undefined);
  const outfitOf = (m) => (m.bot ? undefined : (players.get(m.id) || {}).outfit || undefined);
  const hatOf = (m) => (m.bot ? undefined : (players.get(m.id) || {}).hat || undefined); // the worn shop hat (undefined: none, so the field is left out)
  /** Smoothed round-trip time in ms of a connected human (null for bots and people who are offline or not measured yet). */
  const pingOf = (m) => { if (m.bot) return null; const q = players.get(m.id); return q && q.connected && Number.isFinite(q.pingMs) ? q.pingMs : null; };
  const humans = (room) => room.members.filter((m) => !m.bot);
  /** The one person at a table of bots, and only when they are seated (a watcher cannot pause or resume). */
  const soloHuman = (room, id) => { const h = humans(room); return h.length === 1 && h[0].id === id && !isSpec(room, id); };
  const isSpec = (room, id) => room.spectators.some((s) => s.id === id);
  /** Everybody who should receive table updates: seated humans and spectators. */
  const viewers = (room) => humans(room).concat(room.spectators);
  const awaitingOf = (g) => [].concat(g.awaiting() ?? []);

  function roomInfo(room) {
    const def = games.get(room.gameId);
    return {
      code: room.code,
      gameId: room.gameId,
      hostId: room.hostId,
      status: room.status,
      ...(room.daily ? { daily: room.daily } : {}), // the daily puzzle's date, number and difficulty
      ...(room.cup ? { cup: { id: room.cup.id, round: room.cup.round } } : {}), ...(room.night ? { night: room.night } : {}),
      options: room.options,
      visibility: room.visibility,
      seats: room.seats,
      voiceTable: room.voiceTable === true, // the table owner's switch for voice at this table (off until they turn it on)
      audioOn: audioOn(), // the site switch (and the deployment's): voice controls are shown only when this is true
      min: def.seats.min,
      max: def.seats.max,
      seatLabels: def.seatLabel ? Array.from({ length: room.seats }, (_, i) => def.seatLabel(i, room.seats)) : null,
      members: room.members.map((m) => ({ id: m.id, name: m.name, bot: m.bot, avatar: m.avatar, hat: hatOf(m), outfit: outfitOf(m), move: moveOf(m), connected: isConnected(m), ping: pingOf(m), username: usernameOf(m), standIn: isStandIn(room, m) })),
      spectators: room.spectators.map((s) => ({ id: s.id, name: s.name, avatar: s.avatar, hat: hatOf(s), outfit: outfitOf(s), move: moveOf(s), connected: isConnected(s), ping: pingOf(s), username: usernameOf(s) })),
      outcome: room.status === 'finished' && room.outcome ? { id: room.outcome.at, winners: room.outcome.winners, sinceMs: Date.now() - room.outcome.at, playMs: room.outcome.playMs || 0, xp: room.outcome.xp || null, endedEarly: room.outcome.endedEarly === true } : null,
      votes: room.status === 'finished' && room.votes ? [...room.votes] : [], // people who want to play again
      score: room.score ? { games: room.score.games, wins: Object.fromEntries(room.members.map((m) => [m.id, room.score.wins.get(m.id) || 0])) } : null, // tonight's games and wins, for whoever still sits here
      paused: room.status === 'playing' && !!room.paused, // a single player paused the game (pauseGame)
      deadline: room.status === 'playing' ? room.deadline : null, // epoch ms when the awaited human(s) get auto-played
      turnMs: room.status === 'playing' && room.deadline ? limitMs(room) || null : null, // the length of that turn, so clients can draw the clock as a bar
      // What leaving a running game does now, so the leave prompt says the truth: 'counts' (a loss), 'abandons' (the next
      // leaver abandons the game, nobody penalised), 'abandoned' (already abandoned: nothing counts). Null when not playing.
      leaveState: room.status === 'playing' ? leaveStateOf(room) : null,
      // Per person: who has a penalty pending, and how many times each person has left this game. The client works out what
      // leaving means for its own player from this (a rejoin does not reset the count; the third leave is final).
      gate: room.status === 'playing' ? readyGate.readyState(room, isConnected) : null,
      leaveInfo: room.status === 'playing' ? { abandoned: Boolean(room.abandoned), pending: [...(room.forfeits || [])], counts: Object.fromEntries(room.leaveCounts || []), done: room.members.filter((m) => isDone(room, m.id)).map((m) => m.id) } : null,
      rejoinWindowSeconds: Math.round(rejoinWindowMs / 1000), // how long a person who leaves may take the seat back
      now: Date.now(), // lets clients correct for clock differences
    };
  }

  /** The table directory: every public lobby or running table. A block never hides a table (blocked players may share one). */
  // Sends the game list (with each game's switch) to every connected socket when a switch changes.
  function broadcastGames() {
    // Each socket gets the list for its own player (a guest and a registered player may see different locks).
    for (const ws of wss.clients) send(ws, { t: 'games', ...gamesFor(ws, ws.player) });
  }

  function publicTables() {
    return [...rooms.values()]
      .filter((room) => room.visibility === 'public' && (room.status === 'lobby' || room.status === 'playing'))
      .map((room) => ({
        code: room.code,
        gameId: room.gameId,
        status: room.status,
        seats: room.seats,
        // A filled bot seat is still an occupied player seat, so the directory
        // always reflects the live table population rather than only humans.
        members: room.members.length,
        humans: room.members.filter((m) => !m.bot).length,
        host: room.members.find((m) => m.id === room.hostId)?.name || null,
        spectators: room.spectators.length,
      }));
  }

  /** Running games where this player still owns a seat that a bot is playing: they can take it back with one tap. */
  function rejoinFor(p) {
    const out = [];
    for (const room of rooms.values()) {
      if (room.status !== 'playing' || p.room === room.code) continue;
      if (room.denied && room.denied.has(p.id)) continue; // access revoked
      if (room.members.some((m) => m.id === p.id && m.bot)) {
        out.push(rejoinInfo(room, p.id, !humans(room).some(isConnected)));
      }
    }
    return out;
  }

  const tablesMsg = (p) => ({ t: 'tables', tables: publicTables(p.id), rejoin: rejoinFor(p) });

  const rejoinInfo = (room, playerId, paused) => ({
    code: room.code,
    gameId: room.gameId,
    paused,
    noSeatedHumans: humans(room).length === 0,
    canReclaim: Boolean(rejoinDecision(room, playerId, Date.now()).seat), // the window policy: the seat is theirs until the window closes
  });

  /** Who can return to a running game: playerId -> [{code, gameId, paused, canReclaim}], built in one pass over the rooms. */
  function rejoinIndex() {
    const index = new Map();
    for (const room of rooms.values()) {
      if (room.status !== 'playing') continue;
      let paused;
      for (const m of room.members) {
        if (!m.bot || (room.denied && room.denied.has(m.id))) continue; // access revoked
        const q = players.get(m.id);
        if (q && q.room === room.code) continue;
        if (paused === undefined) paused = !humans(room).some(isConnected);
        const list = index.get(m.id) || index.set(m.id, []).get(m.id);
        list.push(rejoinInfo(room, m.id, paused));
      }
    }
    return index;
  }

  /**
   * The table directory goes to people who are looking at it (not inside a table), at most every 120 ms however many
   * tables changed, and only when it differs from what that person already has. Every move at every table used to send
   * the whole directory to every connected player.
   */
  let tablesTimer = null;
  const rejoinExpiryTimers = new Set();
  function scheduleRejoinExpiryRefresh(ms = rejoinWindowMs + 1) {
    const timer = setTimeout(() => {
      rejoinExpiryTimers.delete(timer);
      broadcastTables();
    }, Math.max(1, ms));
    if (timer.unref) timer.unref();
    rejoinExpiryTimers.add(timer);
  }
  function broadcastTables() {
    if (tablesTimer) return;
    tablesTimer = setTimeout(flushTables, 120);
    if (tablesTimer.unref) tablesTimer.unref();
  }
  function flushTables() {
    tablesTimer = null;
    const rejoin = rejoinIndex();
    // Only people who block someone, or are blocked, can see a generic host name, so everyone else shares one listing.
    const involved = new Set();
    for (const q of players.values()) {
      const s = effectiveBlocked(q);
      if (s && s.size) { involved.add(q.id); for (const id of s) involved.add(id); }
    }
    const shared = publicTables();
    const sharedKey = JSON.stringify(shared);
    for (const p of players.values()) {
      if (!p.connected) continue;
      if (p.room) { p.tablesKey = null; continue; } // inside a table: it gets a fresh directory when it leaves
      const own = involved.has(p.id);
      const tables = own ? publicTables(p.id) : shared; // per viewer only where a block can apply
      const mine = rejoin.get(p.id) || [];
      const key = (own ? JSON.stringify(tables) : sharedKey) + '|' + JSON.stringify(mine);
      if (p.tablesKey === key) continue;
      p.tablesKey = key;
      send(p.ws, { t: 'tables', tables, rejoin: mine });
    }
  }

  // The key the game uses to build a viewer's view. A spectator whose id still names a bot-held seat (their grace period
  // has passed) must not get that seat's hand, so they are given a key that matches no seat: the spectator view.
  const viewKey = (room, m) => (room.spectators.includes(m) && room.members.some((x) => x.id === m.id) ? `watch:${m.id}` : m.id);
  function broadcast(room) {
    room.lastActivity = Date.now();
    const infoJson = JSON.stringify(roomInfo(room)); // the same for everybody at the table: serialised once
    for (const m of viewers(room)) {
      const p = players.get(m.id);
      if (p && p.connected) sendBoundedRaw(p.ws, `{"t":"state","room":${infoJson},"view":${JSON.stringify((room.game && room.game.view(viewKey(room, m))) ?? null)}}`, maxBufferedBytes);
    }
    broadcastTables();
  }

  // ------------------------------------------------------------ chat
  // Include blocks whose database writes are queued or in flight. This closes the gap between accepting a request
  // and its serialized persistence turn, including when another socket reconnects during a slow write.
  const effectiveBlocked = (p) => {
    if (!p || !p.pendingBlocks || !p.pendingBlocks.size) return p && p.blocked;
    return new Set([...(p.blocked || []), ...p.pendingBlocks.keys()]);
  };
  /** One chat message as this viewer may see it: the reply rule, plus reaction counts for them (never who reacted). */
  const chatFor = (m, p, nameOf = null) => {
    const blocked = effectiveBlocked(p);
    const view = moderation.forViewer(m, blocked);
    const { reactions, ...rest } = view; // the stored reactors are never sent
    return m.reactions ? { ...rest, reactions: chatReactions.viewOf(m, p.id, blocked, nameOf) } : rest;
  };
  /** Names of the people at a table for their reactions: the seat's name, a spectator's name, or null (never an id). */
  const tableNameOf = (room) => (id) => {
    const seat = room.members.find((x) => x.id === id && !x.bot) || room.spectators.find((s) => s.id === id);
    return (seat && seat.name) || null; // only people at this table are named; anyone else is an unnamed 'Player'
  };
  /** The chat history one player may see (blocked authors removed), with reaction counts and who reacted. */
  const chatLogFor = (room, p) => room.chat.filter((m) => moderation.shouldDeliver(m, effectiveBlocked(p))).map((m) => chatFor(m, p, tableNameOf(room)));
  /** The public chat history one player may see, with reaction counts for them. Public chat never shows names. */
  const pchatLogFor = (p) => pchat.history().filter((m) => moderation.shouldDeliver(m, effectiveBlocked(p))).map((m) => chatFor(m, p));
  function pushChat(room, m) {
    m.ts = Date.now();
    room.chat.push(m);
    if (room.chat.length > CHAT_KEEP) room.chat.shift();
    for (const v of viewers(room)) {
      const p = players.get(v.id);
      // a viewer never receives chat from an account they have blocked (server-enforced, not a client-side mute)
      if (p && p.connected && moderation.shouldDeliver(m, effectiveBlocked(p))) send(p.ws, { t: 'chat', m: chatFor(m, p) });
    }
  }
  const sys = (room, text) => pushChat(room, { sys: true, text });

  // ---- public community chat (lib/publicChat.js): in memory, separate from every table's chat. Only players who joined it
  // (pjoin) receive anything from it, and nothing here reads or writes room.chat.
  const pchat = publicChatLib.createPublicChat({ maxMembers: opts.publicChatMax }); // opts.publicChatMax: tests only, the default cap otherwise
  const TABLE_SHARE_GAP_MS = 5 * 60 * 1000; // one table card per table in this window
  const pMember = (id) => { const q = players.get(id); return q && q.connected && pchat.has(id) ? q : null; };
  // Messages and typing are hidden one way (from the person who blocked), as in table chat. The member list hides a blocked pair both ways.
  const pBlocked = (a, b) => blocksPlayer(a, b.id) || blocksPlayer(b, a.id);
  /** Sends one public message to every member who has not blocked its author (and the author's own copy). */
  function pSendMessage(m) {
    // stored before anyone is sent it, so a restart keeps what people have seen; a failed save is logged, never thrown
    if (dbPool.hasDatabase()) dbPublicChat.saveMessage(m, publicChatLib.KEEP).catch((e) => console.error('[public chat] could not save a message: ' + e.message));
    for (const id of pchat.ids()) {
      const q = pMember(id);
      if (q && moderation.shouldDeliver(m, effectiveBlocked(q))) send(q.ws, { t: 'pchat', m: chatFor(m, q) });
    }
  }
  /** Who is in the public chat, as one member sees it: signed-in players only (guests are never listed), nobody in a block with them. */
  /** Everyone connected right now (guests and members alike). Computed once per broadcast, not once per recipient. */
  function pOnlineCount() {
    let online = 0;
    for (const o of players.values()) if (o.connected) online++;
    return online;
  }
  /** The connected, signed-in members, computed once per broadcast: guests are never listed. */
  function pChatCandidates() {
    const out = [];
    for (const id of pchat.ids()) {
      const o = players.get(id);
      if (o && o.connected && roleOf(o) !== 'guest') out.push(o);
    }
    return out;
  }
  function pMembersFor(q, online = pOnlineCount(), candidates = pChatCandidates()) {
    const list = [];
    for (const o of candidates) {
      if (o.id === q.id || pBlocked(q, o)) continue;
      list.push({ id: o.id, name: o.name, avatar: o.avatar, ...(o.hat ? { hat: o.hat } : {}), ...(o.outfit ? { outfit: o.outfit } : {}), free: !o.room });
      if (list.length >= 100) break;
    }
    // the count is everyone connected right now (guests and members of the list alike), not only the people in the chat list
    return { t: 'pmembers', count: online, members: list };
  }
  let pMembersTimer = null;
  const pMembersSoon = () => {
    if (pMembersTimer) return;
    pMembersTimer = setTimeout(() => { pMembersTimer = null; const online = pOnlineCount(); const candidates = pChatCandidates(); for (const id of pchat.ids()) { const q = pMember(id); if (q) send(q.ws, pMembersFor(q, online, candidates)); } }, 400);
    if (pMembersTimer.unref) pMembersTimer.unref();
  };
  const PUBLIC_LIST_ON = new Set(['create', 'join', 'sit', 'leave', 'start', 'rematch', 'block', 'unblock', 'setName', 'spectateFriend']);
  const pLeave = (id) => { if (pchat.leave(id)) pMembersSoon(); };
  // A block in either direction keeps the pair out of each other's voice: the blocker does not hear the blocked person,
  // and the blocked person cannot reach the blocker through the table's voice chat. Nobody is told about the block.
  const blocksPlayer = (p, id) => { const s = effectiveBlocked(p); return !!s && s.has(id); };
  const pairBlocked = (a, b) => { const x = players.get(a); const y = players.get(b); return (!!x && blocksPlayer(x, b)) || (!!y && blocksPlayer(y, a)); };
  const voiceFor = (room, viewerId) => voiceRelay.voiceList(room, (id) => pairBlocked(viewerId, id), viewerId);
  /** Sends this player their list of blocked accounts (names come from the database; none without one). */
  async function sendBlocks(p) {
    const blocks = dbPool.hasDatabase() ? await dbModeration.listBlocked(p.id) : [];
    send(p.ws, { t: 'blocks', blocks });
  }
  const sendChatLog = (p, room) => { send(p.ws, { t: 'chatlog', messages: chatLogFor(room, p) }); send(p.ws, { t: 'voice', ids: voiceFor(room, p.id) }); };
  /** Re-sends this viewer's chat history after a block or unblock, so the change shows at once. */
  const resyncChat = (p) => {
    const room = rooms.get(p.room);
    if (room) send(p.ws, { t: 'chatlog', messages: chatLogFor(room, p) });
    // the public history follows the same blocks: blocking hides what is already there, unblocking brings it back
    if (pchat.has(p.id)) send(p.ws, { t: 'pchatlog', messages: pchatLogFor(p) });
  };
  /** Tell everyone at the table who is in voice (and who is muted), leaving out anyone blocked with that viewer. */
  /** Takes everybody out of voice at a table (the owner turned it off, or the site switched audio off) and tells them. */
  function clearVoiceAt(room) {
    const was = room.voice ? [...room.voice.keys()] : [];
    if (!was.length) return;
    room.voice.clear();
    for (const id of was) { const q = players.get(id); if (q && q.connected) send(q.ws, { t: 'ice', ...iceMsg(id) }); }
    broadcastVoice(room);
  }
  function broadcastVoice(room) {
    for (const v of viewers(room)) {
      const q = players.get(v.id);
      if (q && q.connected) send(q.ws, { t: 'voice', ids: voiceFor(room, v.id) });
    }
  }
  function notifyOthers(room, exceptId, text) {
    for (const v of viewers(room)) {
      if (v.id === exceptId) continue;
      const q = players.get(v.id);
      if (q && q.connected) send(q.ws, { t: 'notice', text });
    }
  }

  // ------------------------------------------------------------ turn timer
  const limitMs = (room) => {
    if (room.seats === 1) return 0; // a table of one has nobody to wait for: no turn clock
    const s = Number(room.options && room.options.timeLimit);
    if (!Number.isFinite(s) || s <= 0) return 0;
    // some moves take longer to put together than others (a trade, building groups): the game says so, and the clock is that much longer
    const factor = room.game && typeof room.game.turnTimeFactor === 'function' ? room.game.turnTimeFactor() : 1;
    return s * 1000 * timeScale * factor;
  };

  /**
   * Called after every game action: starts a fresh deadline for whoever the game now waits for.
   * During simultaneous moves (everybody bids at once) the deadline is shared and not restarted by each bid.
   */
  /** The public state the deadline logic reads (phase, multiplier, whose turn). The adapter exposes it through view(). */
  function publicState(g) {
    try { const v = g.view(null) || {}; return { phase: v.phase, multiplier: v.multiplier || 1, turn: v.turn, batch: v.batch }; } catch (_) { return {}; }
  }
  /** A game with a clock of its own (Chess) says how long the player to move has left; while it runs it takes the place of the table's turn limit. */
  const ownClockMs = (g) => (g && typeof g.clockMs === 'function' ? g.clockMs() : null);
  function touchTimer(room) {
    if (room.paused) return; // the clock is stopped; resumeGame restarts it
    const g = room.game;
    const own = ownClockMs(g);
    const limit = own === null ? limitMs(room) : own;
    const now = awaitingOf(g);
    const prev = room.waiting || [];
    // A batch is one set of people answering the same question. A change of phase or multiplier (a double, a redouble, or the
    // challenge ending) starts a new one, so the answering side is never left with a deadline that was almost up.
    const ps = publicState(g);
    const key = ps.phase + ':' + ps.multiplier + ':' + (ps.batch === undefined ? '' : ps.batch); // a game may add `batch` so each simultaneous turn gets its own deadline
    const batched = ps.batch !== undefined;
    const sameBatch = room.waitingKey === key && now.length > 0 && now.every((id) => prev.includes(id)) && (batched || prev.length > 1);
    room.waitingKey = key;
    const humanWaiting = now.some((id) => room.members.some((m) => m.id === id && !m.bot));
    if ((!limit && own === null) || !humanWaiting || room.gate) room.deadline = null; // while the table waits for Ready there is no turn clock
    else if (own !== null) room.deadline = Date.now() + own;
    else if (!sameBatch || !room.deadline) {
      const walkHold = typeof g.holdMs === 'function' ? g.holdMs() : 0;
      room.deadline = Date.now() + Math.max(0, (room.pauseUntil || 0) - Date.now(), walkHold) + limit;
    }
    room.waiting = now;
  }

  /** Who won, for the pop-up at the end of a game: seats whose result says `winner`. Empty for a draw or a co-op loss. */
  function outcomeOf(room, g) {
    let results = null;
    try { results = typeof g.results === 'function' ? g.results() : null; } catch { results = null; }
    const seated = room.seated || room.members;
    const winners = Array.isArray(results) && results.length === seated.length
      ? seated.filter((m, i) => results[i] && results[i].winner).map((m) => ({ id: m.id, name: m.name }))
      : [];
    // how long the last move is still being played out (a shot, a walk): the pop-up waits for it (see app.js endFlow)
    let playMs = 0;
    try { playMs = typeof g.holdMs === 'function' ? Math.max(0, Number(g.holdMs()) || 0) : 0; } catch { playMs = 0; }
    return { winners, at: Date.now(), playMs };
  }

  /**
   * The game is over (or ended early by a solo player, endedEarly): the table shows the finished game, the play time stops, the
   * result is saved once, and the XP each seat earned is attached to the outcome. Shared by a natural finish and a solo end.
   */
  /** A daily puzzle is over: its result is saved, and then the player is told how the day stands (their streak and their friends' times). */
  function finishDaily(room, g) {
    const id = room.hostId, day = room.daily.day, v = g.view(id);
    const solved = v.winner === v.me;
    dailyShelf.drop(id);
    const seconds = solved ? v.event.seconds : Math.max(1, Math.round((Date.now() - room.startedAt) / 1000));
    dbDaily.saveResult(id, day, { solved, seconds, mistakes: v.mistakes }).then(() => dbDaily.dailyState(id)).then((state) => {
      const p = players.get(id);
      if (p) send(p.ws, { t: 'daily', daily: { ...state, ...(state.mine || state.day !== day ? {} : { mine: { solved, seconds, mistakes: v.mistakes } }) } });
    }).catch((e) => console.error('[server] daily puzzle result not saved:', e.message));
  }
  function finishGame(room, g, { endedEarly = false } = {}) {
    room.status = 'finished';
    room.paused = false; room.pausedLeft = null; // a game ended from the pause menu is no longer paused
    analytics.track('game_finished', room.gameId);
    room.votes = new Set(); // who wants to play again (the host just starts it)
    // a solo game ended early: the game itself is over too, so its table shows the finished state and no controls
    if (endedEarly && typeof g.endEarly === 'function') g.endEarly();
    room.outcome = outcomeOf(room, g);
    if (room.daily && !endedEarly) finishDaily(room, g);
    if (room.cup) finishCupMatch(room);
    if (endedEarly) room.outcome.endedEarly = true;
    // tonight's score: games and wins at this table, over every game played at it. Kept with the table only, never stored.
    if (!endedEarly && (room.seated || room.members).length > 1) {
      const score = room.score || (room.score = { games: 0, wins: new Map() });
      score.games++;
      for (const w of room.outcome.winners) score.wins.set(w.id, (score.wins.get(w.id) || 0) + 1);
    }
    for (const m of humans(room)) schedulePresence(m.id);
    // Persist the completed match once (the status guard in afterChange plus the per-game key make a second attempt a no-op)
    {
        try {
          stopAllPlay(room, Date.now()); // play time ends with the game
          const record = buildMatchRecord(room, g);
          if (!record) console.error(`[server] ${room.gameId} cannot report results; match not recorded`);
          else {
            // never blocks the game and never rejects; failures are retried and logged by the queue. The promise is kept so the
            // game-over totals wait for this game's own save (not the whole queue).
            room.matchSaved = matchQueue.enqueue(record);
            // The XP each seat earned, from the same record: the game-over screen shows exactly what is stored
            const seats = room.seated || room.members;
            // Only signed-in accounts at the table keep their XP; guests and anonymous players are shown but not kept.
            const registered = room.registered || new Set();
            room.outcome.xp = matchXpOf(record, registered).map((x) => ({ ...x, id: seats[x.seat] ? seats[x.seat].id : null, name: seats[x.seat] ? seats[x.seat].name : 'Player' }));
          }
        } catch (e) {
          console.error('[server] Error preparing match record:', e.message);
        }
    }
  }

  /** Tells the accounts whose turn it is and who are not looking, in a game with other people. */
  function noteTurns(room) {
    if (!notifier.enabled || room.status !== 'playing' || room.paused || !room.game || humans(room).length < 2) return;
    const registered = room.registered || new Set();
    const waitsFor = (id) => rooms.get(room.code) === room && room.status === 'playing' && !room.game.isOver() && awaitingOf(room.game).includes(id) && room.members.some((m) => m.id === id && !m.bot);
    notifier.turn(room, awaitingOf(room.game).filter((id) => registered.has(id) && waitsFor(id)), { title: gameName(room.gameId), stillWaiting: waitsFor });
  }
  function afterChange(room) {
    const g = room.game;
    if (g) {
      if (g.isOver() && room.status !== 'finished') finishGame(room, g);
      if (typeof g.takeWords === 'function') { const words = g.takeWords(); if (words.length) learnedWords.note(words).catch((e) => console.error('[words] not counted: ' + e.message)); }
      // a trick just finished: give everyone a moment to see it being collected before the next card
      const lt = g.stamp ? g.stamp() : null;
      if (lt && lt !== room.lastStamp && trickPauseMs > 0) room.pauseUntil = Date.now() + trickPauseMs;
      room.lastStamp = lt;
      touchTimer(room);
    }
    broadcast(room);
    schedule(room);
    noteTurns(room);
  }

  /** A running game keeps its own copy of each seat's bot flag (Bingo plays bot seats itself): pass a seat change on to it. */
  function syncSeatBot(room, m) {
    if (room.game && typeof room.game.setSeatBot === 'function') room.game.setSeatBot(m.id, m.bot === true);
  }

  /** The running game is already over for this player (home, out of chips, bankrupt): leaving then costs nothing. */
  function isDone(room, id) {
    return Boolean(room.game && !room.abandoned && typeof room.game.isDone === 'function' && room.game.isDone(id));
  }

  /** A bot has played this person's turn (they are away, or ran out of the table's time). After three in a row they are removed. */
  function noteBotTurnFor(room, m) {
    if (!m || m.bot || !room.members.includes(m)) return;
    // the owner has switched this game off for this person: they cannot play, so a bot turn is not counted against them (no removal)
    const seated = players.get(m.id);
    if (seated && !gameFlags.isEnabled(room.gameId, roleOf(seated))) return;
    const n = idlePolicy.noteBotTurn(room, m.id);
    const q = players.get(m.id);
    if (n < kickTurns) {
      // every bot turn is a warning: the table sees it, and the person is told if they are connected
      const left = kickTurns - n;
      if (q && q.connected) send(q.ws, { t: 'notice', text: `A bot played your turn while you were away (${n} of ${kickTurns}). ${left} more in a row and you are removed from the table, with the same penalty as leaving.` });
      sys(room, `⚠ A bot played ${m.name}'s turn (${n} of ${kickTurns}).`);
      return;
    }
    const out = idlePolicy.kickIdle(room, m, Date.now());
    syncSeatBot(room, m);
    if (room.hostId === m.id) ensureHost(room, { leaving: m.id }); // the removed person was the host: someone else takes it, so the table keeps its host controls
    if (q) {
      q.room = null;
      clearTimeout(q.dropTimer);
      q.dropAnnounced = false;
      if (q.connected) {
        send(q.ws, { t: 'left' });
        send(q.ws, { t: 'notice', text: 'A bot played your last three turns while you were away, so you were removed from that table.' });
        send(q.ws, tablesMsg(q));
      }
      schedulePresence(q.id);
    }
    if (voiceRelay.dropVoice(room, m.id)) broadcastVoice(room);
    sys(room, `🚫 ${m.name} was removed for being away: a bot played their last three turns.${out.penalised ? ' That counts as a loss.' : ''}`);
  }

  /** A move ended the turn (the turn, batch or multiplier changed, or the phase moved on): several moves of one turn count as one bot turn.
   *  The Stage Rummy draw moves the same player from "draw" to "play", which is still their turn: only the discard ends it. */
  function turnPassed(a, b) {
    if (a.turn !== b.turn || a.batch !== b.batch || a.multiplier !== b.multiplier) return true;
    return a.phase !== b.phase && !(a.phase === 'draw' && b.phase === 'play');
  }

  /** A pause belongs to a single player. With two or more people seated nobody can resume it, so it is lifted. */
  function unpauseIfShared(room) {
    if (!room.paused || humans(room).length <= 1) return;
    room.paused = false;
    if (room.pausedLeft !== null && room.pausedLeft !== undefined) room.deadline = Date.now() + room.pausedLeft;
    room.pausedLeft = null;
  }

  /** Decide whether the server must act soon (bot turn, absent human, forced play, timeout, between rounds) and set one timer for it. */
  function schedule(room) {
    // a game whose timed call runs on its own clock (Bingo) keeps its pending call: a player's move does not push it back
    if (room.timer && room.game && typeof room.game.keepsAutoClock === 'function' && room.game.keepsAutoClock() && humans(room).some(isConnected)) return;
    clearTimeout(room.timer);
    room.timer = null;
    if (shuttingDown) return; // no bot or auto-play moves while the server stops
    const g = room.game;
    if (!g || room.status !== 'playing' || g.isOver()) return;
    if (room.paused) {
      // Only a single player may pause. Once a second person is seated again (a rejoin), nobody could resume it, so it resumes now.
      if (humans(room).length <= 1) return; // a paused game: no bot moves and no turn clock until the single player resumes
      unpauseIfShared(room);
    }
    // a game that paces its bots by seat (Sudoku) learns which seats are bots now, so a seat that a person left is paced too
    if (typeof g.syncBots === 'function') g.syncBots(room.members.filter((m) => m.bot).map((m) => m.id));
    if (!humans(room).some(isConnected)) { // nobody watching: pause (a clock-based game stops its clock too)
      if (typeof g.pauseClock === 'function') g.pauseClock(Date.now());
      return;
    }
    const resumed = typeof g.resumeClock === 'function' && g.resumeClock(Date.now()) === true; // someone is back: the time away is not counted
    if (room.deadline && ownClockMs(g) !== null) room.deadline = Date.now() + ownClockMs(g); // and the game's own clock went on from where it stopped
    if (resumed) broadcast(room); // a clock that is shown to the players runs again
    // Ready-up: the first round, and each round boundary (the game waits only for its "continue"), wait until everybody has pressed Ready.
    const boundaryAuto = typeof g.autoAction === 'function' ? g.autoAction() : null;
    const boundary = !!boundaryAuto && boundaryAuto.type === 'continue';
    if (!boundary) room.gatePassed = false;
    else if (!room.gatePassed && !room.gate) {
      readyGate.startGate(room);
      broadcast(room); // everybody now sees the Ready bar; nothing else would send that state until someone acts
    }
    if (room.gate) {
      if (!readyGate.gateOpen(room, isConnected)) return;
      room.gate = null;
      room.gatePassed = true;
      touchTimer(room); // the turn limit starts now, not while the table waited for Ready
    }

    const waiting = awaitingOf(g);
    // a game that is still animating a move (a token walking square by square) holds its bots back until the walk is done
    const walkHold = typeof g.holdMs === 'function' ? g.holdMs() : 0; // already scaled when it was recorded (games/pacing.js)
    const pause = Math.max(0, (room.pauseUntil || 0) - Date.now(), walkHold);
    let delay;
    let run;
    let valid;
    const forced = waiting.length && g.forcedPlay ? g.forcedPlay() : null;
    if (!waiting.length) {
      const auto = g.autoAction();
      if (!auto) return;
      delay = boundary ? Math.max(1200, pause) : (typeof g.autoDelayMs === 'function' && g.autoDelayMs() * botScale) || autoAdvanceMs; // after everybody is ready, a short pause, but never before a round-end hold has been shown
      run = () => g.act(null, auto);
      valid = () => awaitingOf(g).length === 0;
    } else if (forced) {
      // last trick of the round: after the first card the rest is automatic
      delay = Math.max(forcedMs, pause);
      run = () => g.act(forced.playerId, forced.action);
      valid = () => {
        const f = g.forcedPlay && g.forcedPlay();
        return !!f && f.playerId === forced.playerId;
      };
    } else {
      const ms = waiting.map((id) => room.members.find((x) => x.id === id)).filter(Boolean);
      const bots = ms.filter((m) => m.bot);
      // When any one of the waiting players can answer for all of them (29's double), a bot does not answer while a connected
      // human among them can still decide; the table's time limit, if there is one, covers a human who does not.
      const humanCanAnswer = typeof g.anyoneAnswers === 'function' && g.anyoneAnswers() && ms.some((m) => !m.bot && isConnected(m));
      let who = humanCanAnswer ? undefined : (bots[0] || ms.find((m) => !m.bot && !isConnected(m)));
      let botMs = null;
      if (!humanCanAnswer && bots.length && typeof g.botDelayMs === 'function') {
        // a real-time game (Silent Count) times its bots itself: the bot that wants to play soonest goes next
        const t = bots.map((m) => ({ m, d: g.botDelayMs(m.id) })).sort((x, y) => x.d - y.d)[0];
        who = t.m;
        botMs = Math.max(0, t.d * botScale);
      }
      if (who) {
        delay = Math.max(who.bot ? (botMs !== null ? botMs : rand(botDelay[0], botDelay[1])) : absentMs, pause);
        run = () => {
          const pre = publicState(g);
          // a game where a bot must not write for a person (Name Place Animal Thing) says what an absent seat does instead
          const r = g.act(who.id, !who.bot && typeof g.absentAction === 'function' ? g.absentAction(who.id) : g.botAction(who.id));
          // one bot turn, however many moves it took: counted when the person's turn ends (or they are no longer awaited, as in a simultaneous bid)
          if (r && r.ok && (turnPassed(pre, publicState(g)) || !awaitingOf(g).includes(who.id))) noteBotTurnFor(room, who);
          return r;
        };
        valid = () => awaitingOf(g).includes(who.id) && (who.bot || !isConnected(who));
      } else if (room.deadline) {
        // connected humans are thinking, but the table has a time limit
        const dl = room.deadline;
        delay = Math.max(0, dl - Date.now());
        run = () => {
          let res = { ok: true };
          const before = publicState(g);
          for (const id of awaitingOf(g)) {
            // One answer ends a batch (a double, redouble or accept): the rest of the list no longer waits, so no bot acts for it.
            const now = publicState(g);
            if (now.phase !== before.phase || now.turn !== before.turn) break;
            // an answer earlier in the list may have settled this one already (e.g. an offer withdrawn): skip it then
            if (!awaitingOf(g).includes(id)) continue;
            const m = room.members.find((x) => x.id === id);
            // a person still at the table is only skipped or given the forced moves (the game's timeoutAction); an absent seat is played in full by a bot
            const timed = m && !m.bot && isConnected(m) && typeof g.timeoutAction === 'function';
            const move = timed ? g.timeoutAction(id) : m && !m.bot && typeof g.absentAction === 'function' ? g.absentAction(id) : g.botAction(id);
            const r = g.act(id, move);
            if (!r.ok) res = r;
            else if (m && !m.bot && !(timed && move.timeUp)) { // timeUp: the time simply ended for somebody who took part, so there is nothing to tell or count
              const skipped = move.type === 'endTurn';
              sys(room, skipped ? `⏱ ${m.name} ran out of time, so the turn was skipped.` : `⏱ ${m.name} ran out of time. A bot played for them.`);
              const q = players.get(id);
              if (q && q.connected) send(q.ws, { t: 'notice', text: skipped ? 'Time is up! Your turn was skipped.' : 'Time is up! A bot played for you.' });
              // counted once per person, when their own turn ends: a simultaneous bid ends it without changing the table's turn
              if (turnPassed(before, publicState(g)) || !awaitingOf(g).includes(id)) noteBotTurnFor(room, m);
            }
          }
          return res;
        };
        valid = () => room.deadline === dl && awaitingOf(g).length > 0;
      } else return; // connected humans are thinking, no limit
    }
    room.timer = setTimeout(() => {
      room.timer = null;
      if (room.game !== g || g.isOver()) return;
      // A bug in one game must not take the whole server (and every other table) down: an exception here would
      // otherwise be an uncaught exception in a timer callback. Retry a couple of times, then close only this table.
      try {
        if (!valid()) return schedule(room);
        const res = run();
        if (!res || !res.ok) console.error('auto action failed:', res && res.error);
        room.autoFailures = 0;
        afterChange(room);
      } catch (e) {
        room.autoFailures = (room.autoFailures || 0) + 1;
        trackError('auto_play');
        console.error(`[server] table ${room.code} (${room.gameId}): automatic play failed (${room.autoFailures}/3):`, e && e.stack || e);
        if (room.autoFailures >= 3) {
          for (const m of viewers(room)) { const q = players.get(m.id); if (q && q.connected) send(q.ws, { t: 'notice', text: 'This game hit an error and had to be closed. Sorry! Please start a new table.' }); }
          destroyRoom(room);
        } else {
          try { schedule(room); } catch { /* the next gc pass closes an unhealthy table */ }
        }
      }
    }, delay);
    if (room.timer.unref) room.timer.unref();
  }

  function newCode() {
    for (;;) {
      let c = '';
      for (let i = 0; i < 6; i++) c += CODE_CHARS[crypto.randomInt(CODE_CHARS.length)];
      if (!rooms.has(c)) return c;
    }
  }

  function destroyRoom(room) {
    if (room.special && specialRooms.get(room.special) === room.code) specialRooms.delete(room.special);
    notifier.forgetRoom(room.code);
    clearTimeout(room.timer);
    rooms.delete(room.code);
    // A table closed in the middle of a game: the people who left with others still playing are recorded as losses.
    if (room.status === 'playing') {
      try { const fr = buildForfeitRecord(room); if (fr) matchQueue.enqueue(fr); } catch (e) { console.error('[server] Error preparing forfeit record:', e.message); }
    }
    for (const m of humans(room)) schedulePresence(m.id);
    if (dbPool.hasDatabase()) dbFriends.expireClosedRoomInvitations(room.code).catch((err) => console.error('[server] invitation cleanup failed:', err.message));
    broadcastTables();
    for (const m of viewers(room)) {
      const p = players.get(m.id);
      if (p && p.room === room.code) {
        p.room = null;
        clearTimeout(p.dropTimer);
        if (p.connected) {
          send(p.ws, { t: 'notice', text: 'This table was closed.' });
          send(p.ws, { t: 'left' });
        }
      }
    }
  }

  /**
   * Make sure the table has a host who is actually here. If the host left or has been offline, the host role goes to the
   * next seated human (connected ones first). Returns true when the host changed.
   */
  function ensureHost(room, { leaving } = {}) {
    const cur = room.members.find((m) => m.id === room.hostId && !m.bot);
    if (cur && cur.id !== leaving && isConnected(cur)) return false;
    const cands = humans(room).filter((m) => m.id !== leaving);
    const next = cands.find(isConnected) || (cur && cur.id !== leaving ? null : cands[0]);
    if (!next || next.id === room.hostId) return false;
    room.hostId = next.id;
    (room.hosts || (room.hosts = new Set())).add(next.id);
    sys(room, `👑 ${next.name} is now the host`);
    const q = players.get(next.id);
    if (q && q.connected) send(q.ws, { t: 'notice', text: '👑 You are now the host of this table' });
    return true;
  }

  /**
   * A player who leaves a table on purpose (leave, create, or join another table) is remembered for a guest: a guest may be
   * locked out of getting back in (feature 'rejoin'). A dropped connection never comes through here.
   */
  function leaveByChoice(p) {
    const room = rooms.get(p.room);
    if (room && roleOf(p) === 'guest') (room.guestLeavers || (room.guestLeavers = new Set())).add(p.id);
    leaveRoom(p);
  }

  function leaveRoom(p) {
    const room = rooms.get(p.room);
    p.room = null;
    clearTimeout(p.dropTimer);
    p.dropAnnounced = false;
    if (!room) return;
    if (voiceRelay.dropVoice(room, p.id)) broadcastVoice(room);
    if (room.votes) room.votes.delete(p.id);
    const si = room.spectators.findIndex((s) => s.id === p.id);
    if (si >= 0) {
      room.spectators.splice(si, 1);
      sys(room, `👁 ${p.name} stopped watching`);
      return broadcast(room);
    }
    const i = room.members.findIndex((m) => m.id === p.id);
    if (i < 0) return;
    if (room.daily && room.status === 'playing') return destroyRoom(room); // the grid waits in dailyShelf; no bot plays it on
    // Already gave up this seat (a bot plays it): the leave was counted once, so leaving again changes nothing.
    if (room.status === 'playing' && room.members[i].bot) return broadcast(room);
    const wasHost = room.hostId === p.id;
    if (room.status === 'playing') {
      // Leaving a game that other people are still playing counts as a loss for the leaver. Leaving a game against bots
      // only does not. A second leaver makes the game "abandoned": the people still playing get no result for it.
      // The window is the time left of a total: it counts while this person is away, so each leave has its own deadline.
      const deadline = voluntaryLeave(room, room.members[i], Date.now(), rejoinWindowMs, isDone(room, p.id)); // a bot takes over the seat; the player can take it back in time
      syncSeatBot(room, room.members[i]);
      scheduleRejoinExpiryRefresh(deadline - Date.now() + 1); // when this window closes, the home screens drop the "take your seat back" offer
      sys(room, `🚪 ${p.name} left the game. A bot took over the seat.`);
    } else {
      room.members.splice(i, 1);
      sys(room, `🚪 ${p.name} left the table`);
    }
    notifyOthers(room, p.id, `🚪 ${p.name} left the table`);
    if (!humans(room).length && room.status === 'playing') {
      // the last human stepped out of a running game (e.g. a solo game against bots): keep it paused so they can come
      // back with one tap; the idle collector closes it after 10 minutes if nobody does.
      // A player keeps only ONE such parked table: otherwise a create/start/leave loop fills the server (MAX_ROOMS).
      const prev = p.parkedRoom && p.parkedRoom !== room.code ? rooms.get(p.parkedRoom) : null;
      if (prev && !humans(prev).length) destroyRoom(prev);
      p.parkedRoom = room.code;
      broadcast(room);
      return;
    }
    if (!humans(room).length) {
      // nobody left at the table: in a lobby a spectator can take over the empty table, otherwise it closes
      const heir = room.status === 'lobby' && room.spectators[0];
      if (!heir || !room.spectators.length) return destroyRoom(room);
      room.spectators.shift();
      room.members.push({ id: heir.id, name: heir.name, avatar: heir.avatar, bot: false });
      room.hostId = heir.id;
      (room.hosts || (room.hosts = new Set())).add(heir.id);
      sys(room, `👑 ${heir.name} took a seat and is now the host`);
    } else if (wasHost) ensureHost(room, { leaving: p.id });
    if (room.status === 'playing' && room.game && room.game.isOver()) return afterChange(room); // the game was only waiting for the person who left
    broadcast(room);
    schedule(room);
  }

  /** A connection dropped: after a short grace period tell the table, and hand the host role on if needed. */
  function onDrop(p) {
    clearTimeout(p.dropTimer);
    p.dropTimer = setTimeout(() => {
      p.dropTimer = null;
      if (p.connected) return;
      const room = rooms.get(p.room);
      if (!room || !room.members.some((m) => m.id === p.id && !m.bot)) return;
      p.dropAnnounced = true;
      sys(room, `📡 ${p.name} lost connection`);
      if (room.hostId === p.id) ensureHost(room);
      broadcast(room);
    }, dropGraceMs);
    if (p.dropTimer.unref) p.dropTimer.unref();
  }

  // Tables a player sits at or watches are remembered on their account (shown as "Recent tables" on any device).
  const RECENT_ON = new Set(['create', 'join', 'sit', 'spectateFriend']); // spectateFriend joins the friend's table: it is recent and presence like any join
  const PRESENCE_ON = new Set(['create', 'join', 'sit', 'leave', 'start', 'rematch', 'spectateFriend']);
  const SWITCH_CHECKED_ON = new Set(['chat', 'react']); // messages that a site switch can pause (see the dispatch below)
  function trackRecent(p) {
    const room = rooms.get(p.room);
    if (!room) return;
    dbAccount.rememberTable(p.id, { code: room.code, gameId: room.gameId }).catch((e) => console.error('[server] recent table not saved:', e.message));
  }

  function addMember(room, p) {
    const m = room.members.find((x) => x.id === p.id);
    if (m) {
      m.bot = false;
      m.name = p.name;
      m.avatar = p.avatar;
      p.room = room.code;
      return;
    }
    const s = room.spectators.findIndex((x) => x.id === p.id);
    if (s >= 0) room.spectators.splice(s, 1);
    room.members.push({ id: p.id, name: p.name, avatar: p.avatar, bot: false });
    p.room = room.code;
  }

  function addSpectator(room, p) {
    // A player who is seated (not a bot-held seat they gave up) is never added as a spectator too.
    if (room.members.some((x) => x.id === p.id && !x.bot)) {
      p.room = room.code;
      return;
    }
    const s = room.spectators.find((x) => x.id === p.id);
    if (s) {
      s.name = p.name;
      s.avatar = p.avatar;
      p.room = room.code;
      return;
    }
    room.spectators.push({ id: p.id, name: p.name, avatar: p.avatar });
    p.room = room.code;
  }

  // ------------------------------------------------------------ message handlers
  // Block and unblock for one account run one at a time, in the order they were accepted, whichever socket sent them, so
  // the in-memory list ends where the database ends. A block takes effect in memory before its database write (hiding
  // more is safe, and undone if the write fails); an unblock takes effect only after its database write.
  // Block and unblock requests from one account are prepared in the order they arrive (a name is looked up in that order
  // too), and written in that order. Preparation does not wait for earlier writes, so a stalled write never delays the
  // filter for a later block. One queue per account (not per socket) keeps the order across a reconnect.
  const orderTails = new Map();
  const inArrivalOrder = (p, prepare, write) => {
    const key = p.id;
    const prepared = (orderTails.get(key) || Promise.resolve()).then(prepare);
    const settled = prepared.catch(() => {});
    orderTails.set(key, settled);
    settled.then(() => { if (orderTails.get(key) === settled) orderTails.delete(key); });
    return prepared.then((data) => (data ? inModerationTurn(p, () => write(data)) : undefined));
  };
  // One queue per account for the database writes.
  const moderationTails = new Map();
  const inModerationTurn = (p, task) => {
    const key = p.id;
    const turn = (moderationTails.get(key) || Promise.resolve()).then(task);
    const settled = turn.catch(() => {});
    moderationTails.set(key, settled);
    settled.then(() => { if (moderationTails.get(key) === settled) moderationTails.delete(key); });
    return turn;
  };
  /** True when this account blocked too recently; otherwise records the attempt. */
  function blockTooSoon(p) {
    const now = Date.now();
    if (now - (p.lastBlock || 0) < moderation.BLOCK_COOLDOWN_MS) return true;
    p.lastBlock = now;
    return false;
  }
  const BLOCK_SAVE_FAILED = 'Could not save that block. Your profile has been checked again.';
  const UNBLOCK_SAVE_FAILED = 'Could not save that unblock. Your profile has been checked again.';
  /** Hides a block target at once (pending filter) and returns the table to refresh. Must run before the database write. */
  function reserveBlock(p, target) {
    if (!p.blocked) p.blocked = new Set();
    if (!p.pendingBlocks) p.pendingBlocks = new Map();
    p.pendingBlocks.set(target, (p.pendingBlocks.get(target) || 0) + 1);
    const room = rooms.get(p.room);
    if (room) broadcastVoice(room);
    broadcastTables();
    return room;
  }
  /** The database write for a block that reserveBlock already hid. Runs inside the account's moderation turn. */
  async function writeBlock(p, target, room) {
    try {
      await writeBlockRows(p, target, room);
    } catch (e) {
      // Any other failure (database, or the refreshed list) gets an operation-specific answer, so the page can release its
      // lock and reconcile the profile. Details are not logged or sent to the player.
      console.error('Block save failed');
      sendError(p, BLOCK_SAVE_FAILED);
      try { await sendBlocks(p); } catch (_) { /* the page reloads the list from the server on its next visit */ }
    }
  }
  async function writeBlockRows(p, target, room) {
    try {
      await dbModeration.addBlock(p.id, target);
      p.blocked.add(target); // committed blocks live here; pending ones are included by effectiveBlocked()
    } catch (e) {
      if (e instanceof dbModeration.ModerationError) return sendError(p, e.message);
      throw e;
    } finally {
      const pending = (p.pendingBlocks.get(target) || 1) - 1;
      if (pending > 0) p.pendingBlocks.set(target, pending);
      else p.pendingBlocks.delete(target);
      // A failed write lifts the filter again, so the voice lists are sent again either way. The player may have moved
      // to another table while the write was pending, so that table is refreshed too.
      if (room) broadcastVoice(room);
      const current = rooms.get(p.room);
      if (current && current !== room) broadcastVoice(current);
      broadcastTables(); // refresh table labels and rejoin prompts whether the write succeeded or failed
    }
    resyncChat(p);
    await sendBlocks(p);
    const roomNow = rooms.get(p.room);
    if (roomNow) broadcastVoice(roomNow); // a voice connection to them closes now, on both sides
    send(p.ws, { t: 'notice', text: 'Blocked. You will not see their table chat, and you will not hear each other in table voice. You can still share a table.' });
  }
  /** The database write for an unblock. Runs inside the account's moderation turn. */
  async function writeUnblock(p, targetId) {
    // Check inside the serialized turn: a preceding block/unblock may have changed the cached state while this
    // request was waiting. No-op unblocks must not issue a DELETE or resend the entire chat history.
    // Still answered: the page waits for the server's list before it lets another block or unblock through.
    if (!p.blocked || !p.blocked.has(targetId)) { await sendBlocks(p); return; }
    const now = Date.now();
    if (now - (p.lastUnblock || 0) < moderation.UNBLOCK_COOLDOWN_MS) return sendError(p, 'Slow down a little');
    p.lastUnblock = now;
    try {
      // The database first: until the unblock is saved the author stays hidden, because a message delivered after a
      // failed unblock could not be taken back.
      await dbModeration.removeBlock(p.id, targetId);
      p.blocked.delete(targetId);
      broadcastTables();
      resyncChat(p);
      await sendBlocks(p);
    } catch (e) {
      // Still hidden on the server, so the list sent here is the truth; the page reconciles from it.
      console.error('Unblock save failed');
      sendError(p, UNBLOCK_SAVE_FAILED);
      try { await sendBlocks(p); } catch (_) { /* the page reloads the list from the server on its next visit */ }
      // The unblock may already be saved (it failed after the write): the voice list follows p.blocked, so send it anyway.
      const roomNow = rooms.get(p.room);
      if (roomNow) broadcastVoice(roomNow);
      return;
    }
    const roomNow = rooms.get(p.room);
    if (roomNow) broadcastVoice(roomNow); // they may be offered voice again
    send(p.ws, { t: 'notice', text: 'Unblocked.' });
  }
  const handlers = {
    setName(p, msg) {
      applyProfile(p, msg);
      dbPlayers.updateProfile(p.id, { displayName: p.name, avatar: p.avatar }).catch(() => {});
      const room = rooms.get(p.room);
      if (!room) return;
      const m = room.members.find((x) => x.id === p.id);
      if (m) {
        m.avatar = p.avatar;
        if (room.status !== 'playing') m.name = p.name;
      }
      const s = room.spectators.find((x) => x.id === p.id);
      if (s) {
        s.avatar = p.avatar;
        s.name = p.name;
      }
      broadcast(room);
    },

    /** A player shows their aim to the table while they line up a ball (Bowling), the striker (Carrom), the cue (Pool), a throw (Cup Pong, Darts) or a bow (Archery). Nothing is stored and it decides nothing. */
    aim(p, msg) {
      const room = rooms.get(p.room);
      if (!room || !AIMED.has(room.gameId) || room.status !== 'playing' || room.paused || !room.game || !awaitingOf(room.game).includes(p.id)) return;
      const now = Date.now();
      if (now - (p.lastAim || 0) < 80) return;
      const n = (key, lo) => (Number.isFinite(msg[key]) ? Math.min(1, Math.max(lo, msg[key])) : null);
      const out = { t: 'aim', id: p.id, seq: Number.isInteger(msg.seq) ? msg.seq : 0, on: msg.on === true, x: n('x', -1), angle: n('angle', -1), power: n('power', 0), hook: n('hook', -1) };
      if ([out.x, out.angle, out.power, out.hook].includes(null)) return;
      if (Number.isFinite(msg.y)) out.y = n('y', -1); // Pool: how far along the table the white is set down; Darts, Archery: how high the sight is
      p.lastAim = now;
      for (const m of viewers(room)) {
        const q = m.id !== p.id && players.get(m.id);
        if (q && q.connected) send(q.ws, out);
      }
    },
    emote(p, msg) {
      const room = rooms.get(p.room);
      if (!room || room.status === 'lobby' || !EMOTES.includes(msg.e)) return;
      const now = Date.now();
      if (now - (p.lastEmote || 0) < 700) return;
      p.lastEmote = now;
      // Every reaction says who sent it: a player's name, or a spectator's name with the 👁 mark (a spectator has no seat).
      const spectator = isSpec(room, p.id);
      // the name the table shows for this person: the seat's name during a game (a rename mid-game does not change it), else the current name
      const shown = spectator ? room.spectators.find((s) => s.id === p.id) : room.members.find((m) => m.id === p.id && !m.bot);
      const who = String((shown && shown.name) || p.name || (spectator ? 'Spectator' : 'Player')).slice(0, 32);
      for (const m of viewers(room)) {
        if (m.id !== p.id && pairBlocked(p.id, m.id)) continue; // a blocked pair does not see each other's reactions
        const q = players.get(m.id);
        if (q && q.connected) send(q.ws, { t: 'emote', id: p.id, e: msg.e, spectator, name: who });
      }
    },

    /** Join or leave the table's voice chat, or change mute. The audio itself never passes through the server. */
    voice(p, msg) {
      const room = rooms.get(p.room);
      if (!room) return;
      // joining needs audio on, voice switched on at this table, and a signed-in account; leaving is always allowed
      if (msg.on === true) {
        if (!audioOn()) return sendError(p, voiceOffReason());
        if (!room.voiceTable) return sendError(p, 'The table owner has not turned voice on for this table');
        if (!voiceEligible(p)) return sendError(p, 'Voice needs a signed-in account. Guests can play, but not talk.');
      }
      const wasIn = inVoice(p);
      const r = voiceRelay.setVoice(room, p.id, msg.on === true, msg.muted === true, msg.deaf === true);
      if (!r.ok) return sendError(p, r.error);
      // joining voice is what earns the TURN logins (sent before the list, so the browser has them when it starts calling);
      // leaving takes them away from the browser, and the server no longer answers its requests for more
      if (!wasIn && inVoice(p)) { p.lastIceRefresh = Date.now(); send(p.ws, { t: 'ice', ...iceMsg(p.id) }); }
      else if (wasIn && !inVoice(p)) send(p.ws, { t: 'ice', ...iceMsg(p.id) });
      if (r.changed) broadcastVoice(room);
    },

    /** The table owner turns voice on or off for this table. Turning it off takes everybody out of voice here. */
    tableVoice(p, msg) {
      const room = rooms.get(p.room);
      if (!room) return;
      if (room.hostId !== p.id) return sendError(p, 'Only the table owner can turn voice on for this table');
      if (!voiceEligible(p)) return sendError(p, 'Voice needs a signed-in account. Guests can play, but not talk.');
      const on = msg.on === true;
      if (on && !audioOn()) return sendError(p, voiceOffReason());
      if (room.voiceTable === on) return;
      room.voiceTable = on;
      if (!on) clearVoiceAt(room);
      broadcast(room);
    },

    /** The browser asks for fresh TURN logins before its current ones run out. Answered at most once per ICE_REFRESH_MIN_MS. */
    ice(p) {
      if (!audioOn() || !inVoice(p)) return; // not in voice: no logins, and no answer
      const now = Date.now();
      if (p.lastIceRefresh && now - p.lastIceRefresh < ICE_REFRESH_MIN_MS) return;
      p.lastIceRefresh = now;
      send(p.ws, { t: 'ice', ...iceMsg(p.id) });
    },

    /** One setup message (offer, answer, ICE) for another person in voice at the same table. */
    rtc(p, msg) {
      if (!audioOn()) return sendError(p, voiceOffReason());
      const room = rooms.get(p.room);
      if (!room) return;
      // refused with the same answer as "not in voice", so the sender cannot tell a block from an absent person
      if (typeof msg.to === 'string' && pairBlocked(p.id, msg.to)) return sendError(p, 'Not in voice');
      const r = voiceRelay.relay(room, p.id, msg.to, msg.data, (toId, m) => {
        const q = players.get(toId);
        if (q && q.connected) send(q.ws, m);
      });
      if (!r.ok) return sendError(p, r.error);
    },

    chat(p, msg) {
      const room = rooms.get(p.room);
      if (!room) return;
      if (!siteSwitches.allowed('table_chat')) return sendError(p, 'Table chat is paused on Tableverse right now.'); // kill switch (admin console)
      const text = wordFilter.mask(cleanText(msg.text));
      if (!text) return;
      const now = Date.now();
      if (now - (p.lastChat || 0) < 500) return sendError(p, 'Slow down a little');
      p.lastChat = now;
      // A reply quotes a message from this same table's chat. The server builds the quote from its own copy, so a client
      // cannot forge what someone said, and an id from another table or an old message is simply ignored.
      let reply;
      if (typeof msg.replyTo === 'string' && msg.replyTo.length <= 64) {
        const orig = room.chat.find((x) => x.mid === msg.replyTo && !x.sys);
        if (orig && !blocksPlayer(p, orig.id) && !(players.get(orig.id) && blocksPlayer(players.get(orig.id), p.id))) {
          reply = { mid: orig.mid, id: orig.id, name: orig.name, text: orig.text.slice(0, 80) };
        }
      }
      // mid identifies the message for reports; the server keeps the text, so a report cannot carry different content
      pushChat(room, { mid: crypto.randomUUID(), id: p.id, name: p.name, avatar: p.avatar, ...(p.hat ? { hat: p.hat } : {}), ...(p.outfit ? { outfit: p.outfit } : {}), text, spec: isSpec(room, p.id), ...(reply ? { reply } : {}) });
    },

    // A reaction on a table chat message or a public chat message (one tap adds it, the next takes it back). Same block rule as
    // a reply: a pair that blocks each other cannot react to each other's messages. Everyone who can see the message is sent the new counts.
    react(p, msg) {
      if (!chatReactions.isReaction(msg.e) || typeof msg.mid !== 'string' || msg.mid.length > 64) return;
      const room = rooms.get(p.room);
      const inTable = room ? room.chat.find((x) => x.mid === msg.mid && !x.sys) : null;
      const inPublic = !inTable && pchat.isActive(p.id) ? pchat.find(msg.mid) : null;
      if (inTable && !siteSwitches.allowed('table_chat')) return sendError(p, 'Table chat is paused on Tableverse right now.'); // kill switch: table reactions too
      const m = inTable || inPublic;
      if (!m) return; // no longer in a history this player can see
      const now = Date.now();
      if (now - (p.lastReact || 0) < 300) return sendError(p, 'Slow down a little');
      p.lastReact = now;
      if (blocksPlayer(p, m.id) || (players.get(m.id) && blocksPlayer(players.get(m.id), p.id))) return;
      chatReactions.toggle(m, p.id, msg.e);
      if (inTable) {
        for (const v of viewers(room)) {
          const q = players.get(v.id);
          if (q && q.connected && moderation.shouldDeliver(m, effectiveBlocked(q))) send(q.ws, { t: 'reaction', mid: m.mid, reactions: chatReactions.viewOf(m, q.id, effectiveBlocked(q), tableNameOf(room)) });
        }
      } else {
        for (const id of pchat.ids()) {
          const q = pMember(id);
          if (q && moderation.shouldDeliver(m, effectiveBlocked(q))) send(q.ws, { t: 'reaction', scope: 'public', mid: m.mid, reactions: chatReactions.viewOf(m, q.id, effectiveBlocked(q)) });
        }
      }
    },

    // "Name is typing": nothing is stored. Shown to this table only, never to someone who blocked the typist, and rate-limited.
    typing(p) {
      const room = rooms.get(p.room);
      if (!room) return;
      const now = Date.now();
      if (now - (p.typingAt || 0) < 1500) return;
      p.typingAt = now;
      for (const v of viewers(room)) {
        if (v.id === p.id) continue;
        const q = players.get(v.id);
        if (!q || !q.connected) continue;
        if (blocksPlayer(q, p.id) || blocksPlayer(p, q.id)) continue;
        send(q.ws, { t: 'typing', id: p.id, name: p.name });
      }
    },

    // ------------------------------------------------ public community chat
    // msg.passive: the welcome joins without taking one of the capped active places (see lib/publicChat.js)
    pjoin(p, msg = {}) {
      // a full active place still leaves the player a passive member; the history and member list are sent either way
      if (!publicChatLib.admitToChat(pchat, p.id, { passive: msg.passive === true }).ok) sendError(p, 'The community chat is full right now.');
      send(p.ws, { t: 'pchatlog', messages: pchatLogFor(p) });
      send(p.ws, pMembersFor(p));
      pMembersSoon();
    },
    pleave(p) { pLeave(p.id); },
    // The host of an open public table posts it to the public chat as a card with Join / Watch. The card is built here from the
    // room (never from what the client sent), and a table is shared at most once every few minutes. Joining still goes through
    // the same rules as the public table list, so the card can not let anyone into a private table.
    pshareTable(p) {
      const room = rooms.get(p.room);
      if (!room || room.hostId !== p.id || room.visibility !== 'public' || (room.status !== 'lobby' && room.status !== 'playing')) {
        return sendError(p, 'Only the host of an open public table can share it.');
      }
      if (!pchat.isActive(p.id)) return sendError(p, 'Open the community chat to share your table.');
      if (guestLocked(p, 'public_chat_post')) return sendError(p, 'Posting in the public chat is off for guests right now.');
      const now = Date.now();
      if (room.sharedAt && now - room.sharedAt < TABLE_SHARE_GAP_MS) return sendError(p, 'You shared this table a moment ago. Try again in a few minutes.');
      room.sharedAt = now;
      const def = games.get(room.gameId);
      const card = {
        kind: 'table',
        code: room.code,
        gameId: room.gameId,
        gameName: def ? def.name : room.gameId,
        status: room.status,
        seats: room.seats,
        players: room.members.filter((m) => !m.bot).length,
        spectators: room.spectators.length,
      };
      const m = pchat.add({ mid: crypto.randomUUID(), id: p.id, name: p.name, avatar: p.avatar, text: `${p.name} opened a ${card.gameName} table`, card });
      pSendMessage(m);
    },
    pchat(p, msg) {
      if (!pchat.isActive(p.id)) return;
      if (guestLocked(p, 'public_chat_post')) return;
      const text = wordFilter.mask(cleanText(msg.text));
      if (!text) return;
      const now = Date.now();
      if (now - (p.lastPublic || 0) < publicChatLib.POST_GAP_MS) return sendError(p, 'Slow down a little');
      p.lastPublic = now;
      p.pTypingAt = 0;
      let reply;
      if (typeof msg.replyTo === 'string' && msg.replyTo.length <= 64) {
        const orig = pchat.find(msg.replyTo);
        const author = orig && players.get(orig.id);
        if (orig && !blocksPlayer(p, orig.id) && !(author && blocksPlayer(author, p.id))) reply = publicChatLib.quoteOf(orig);
      }
      const m = pchat.add({ mid: crypto.randomUUID(), id: p.id, name: p.name, avatar: p.avatar, ...(p.hat ? { hat: p.hat } : {}), ...(p.outfit ? { outfit: p.outfit } : {}), text, ...(roleOf(p) === 'guest' ? { guest: true } : {}), ...(reply ? { reply } : {}) });
      pSendMessage(m);
    },
    ptyping(p) {
      if (!pchat.isActive(p.id) || (roleOf(p) === 'guest' && !guestFeatures.allowed('public_chat_post'))) return;
      const now = Date.now();
      if (now - (p.pTypingAt || 0) < publicChatLib.TYPING_GAP_MS) return;
      p.pTypingAt = now;
      for (const id of pchat.ids()) {
        const q = id === p.id ? null : pMember(id);
        if (q && !blocksPlayer(q, p.id)) send(q.ws, { t: 'ptyping', id: p.id, name: p.name }); // one way, like the messages themselves
      }
    },
    // Report a table chat message. The server looks the message up in its own copy of the table's chat.
    // A report about a player (from their card or profile). Needs an account; the reported account is checked on the server.
    async reportPlayer(p, msg) {
      const self = players.get(p.id);
      if (guestBarred(p, 'reports')) return;
      if (!self || !self.username) return sendError(p, 'Sign in to report a player.'); // guests have no account to report from
      const resolved = await resolveTarget(msg);
      const checked = moderation.validatePlayerReport(p.id, resolved ? { ...msg, id: resolved.id } : msg);
      if (!checked.ok) return sendError(p, checked.error);
      const now = Date.now();
      if (now - (p.lastReport || 0) < moderation.REPORT_COOLDOWN_MS) return sendError(p, 'Slow down a little');
      p.lastReport = now;
      try {
        const out = await dbModeration.createPlayerReport({ reporterId: p.id, reportedId: checked.reportedId, reason: checked.reason });
        send(p.ws, { t: 'notice', text: out.stored ? 'Thanks. Your report was recorded.' : 'You have already reported this player.' });
      } catch (e) {
        if (e instanceof dbModeration.ModerationError) return sendError(p, e.message);
        throw e;
      }
    },

    async report(p, msg) {
      if (guestLocked(p, 'reports')) return;
      const room = msg && msg.scope === 'public' ? null : rooms.get(p.room);
      if (msg && msg.scope === 'public' && !pchat.has(p.id)) return sendError(p, 'Open the community chat to report a message.');
      if (!room && !(msg && msg.scope === 'public')) return sendError(p, 'Join a table to report a message.');
      const checked = moderation.validateReport(msg);
      if (!checked.ok) return sendError(p, checked.error);
      const now = Date.now();
      if (now - (p.lastReport || 0) < moderation.REPORT_COOLDOWN_MS) return sendError(p, 'Slow down a little');
      p.lastReport = now;
      const m = room ? room.chat.find((x) => x.mid === checked.messageId) : pchat.find(checked.messageId);
      if (!m || m.sys) return sendError(p, 'That message is no longer available to report.');
      if (m.id === p.id) return sendError(p, 'You cannot report your own message.');
      if (!room && m.guest) return sendError(p, 'Messages from guests cannot be reported yet.');
      try {
        const out = await dbModeration.createChatReport({
          reporterId: p.id, reportedId: m.id, roomCode: room ? room.code : 'PUBLIC', messageId: checked.messageId,
          messageText: m.text, reason: checked.reason, details: checked.details,
        });
        send(p.ws, { t: 'notice', text: out.stored ? 'Thanks. Your report was recorded.' : 'You have already reported this message.' });
      } catch (e) {
        if (e instanceof dbModeration.ModerationError) return sendError(p, e.message);
        throw e;
      }
    },

    // Blocking applies to table access, seating, chat, reactions and voice in both directions; it never signs either account out.
    async block(p, msg) {
      if (guestLocked(p, 'blocking')) return;
      const byName = msg && msg.id === undefined && typeof msg.username === 'string';
      return inArrivalOrder(p, async () => {
        const id = byName ? await dbAccount.idForUsername(msg.username) : msg && msg.id;
        const checked = moderation.validateBlockTarget(p.id, id);
        if (!checked.ok) { sendError(p, checked.error); return null; }
        if (blockTooSoon(p)) { sendError(p, 'Slow down a little'); return null; }
        // Hidden at once, before any earlier write has finished (see reserveBlock).
        return { target: checked.targetId, room: reserveBlock(p, checked.targetId) };
      }, ({ target, room }) => writeBlock(p, target, room));
    },

    /** The accounts this player has blocked, with names, for the Account tab. Answered after every block or unblock too. */
    blocks(p) { return sendBlocks(p); },

    async unblock(p, msg) {
      if (guestLocked(p, 'blocking')) return;
      const byName = msg && msg.id === undefined && typeof msg.username === 'string';
      return inArrivalOrder(p, async () => {
        const id = byName ? await dbAccount.idForUsername(msg.username) : msg && msg.id;
        if (!moderation.isUuid(id)) { sendError(p, 'That player could not be found.'); return null; }
        return { id };
      }, ({ id }) => writeUnblock(p, id));
    },

    async create(p, msg, prepare = null) { // prepare: set by the server's own commands (the daily puzzle), never by a message
      const def = games.get(msg.gameId);
      if (!def) return sendError(p, 'Unknown game');
      if (refuseGame(p, msg.gameId)) return;
      if (visibilityForNewTable(msg.visibility) === 'private' && guestLocked(p, 'private_tables')) return; // the same reading as the table gets below
      const socketAtStart = p.ws;
      if (await trialBlockedAtEntry(p, msg.gameId)) return;
      if (!p.ws || p.ws !== socketAtStart) return; // a new or ended connection must not act for the one that asked // the connection ended during the check: do not seat or create for a socket that is gone
      if (refuseGame(p, msg.gameId)) return; // the game may have been restricted while the check ran
      if (shuttingDown) return sendError(p, 'The server is restarting. Please try again in a minute.');
      if (rooms.size >= MAX_ROOMS) return sendError(p, 'Server is full, try again later');
      applyProfile(p, msg);
      if (p.room) leaveByChoice(p);
      const room = {
        code: newCode(),
        createdAt: Date.now(),
        lastActivity: Date.now(),
        idleSince: null,
        // the table's voice starts at the site's default for NEW tables; later default changes never touch this table
        voiceTable: siteSwitches.allowed('voice_default'),
        gameId: def.id,
        visibility: visibilityForNewTable(msg.visibility), // public unless the request asks for private (lib/roomAccess.js)
        hostId: p.id,
        creatorId: p.id, // the person who opened the table: never loses access to it
        hosts: new Set([p.id]), // everyone who has hosted this table: their accepted invitations stay valid after a host change
        admitted: new Set(), // people already here when a public table was made private (docs/PRIVATE_TABLES.md)
        denied: new Set(), // people who lost private-table access while a game was running
        status: 'lobby',
        seats: def.seats.default,
        options: sanitizeOptions(def, {}),
        members: [],
        spectators: [],
        chat: [],
        game: null,
        timer: null,
        deadline: null,
        waiting: [],
        pauseUntil: 0,
        lastStamp: null,
      };
      if (prepare) prepare(room);
      rooms.set(room.code, room);
      addMember(room, p);
      if (!prepare) broadcast(room);
      sendChatLog(p, room);
      if (room.visibility === 'public' && !p.isAnonymous) notifier.tableOpened(p.id, () => {
        const free = room.seats - room.members.length;
        if (rooms.get(room.code) !== room || room.status !== 'lobby' || room.visibility !== 'public' || free < 1 || room.hostId !== p.id) return null;
        return { title: `${p.name} opened a table`, body: `${gameName(room.gameId)}, ${free === 1 ? 'one seat' : `${free} seats`} free.`, url: `/#${room.code}` };
      });
    },

    async join(p, msg, opts) {
      const code = joinCode(msg);
      // quiet: the reply never names the table (used when a friend's table is spectated, so a refused asker learns nothing of the code)
      const fail = (text) => sendJoinError(p, opts && opts.quiet ? undefined : code, text);
      const replyCode = opts && opts.quiet ? undefined : code; // the table code in refusals that name a game or a feature
      const room = rooms.get(code);
      applyProfile(p, msg);
      if (!room) return fail(`No table with code ${code || '?'}`);
      if (refuseGame(p, room.gameId, replyCode)) return;
      const alreadyHere = room.members.some((m) => m.id === p.id && !m.bot) || isSpec(room, p.id);
      const socketAtStart = p.ws;
      // their own seat again in the game being played, which was already paid for (not a lobby or spectator departure),
      // and only while the reclaim window is still open: after it closes they are checked like any other guest
      const reclaiming = room.status === 'playing' && Boolean(room.paidGuests && room.paidGuests.has(p.id) && room.guestLeavers && room.guestLeavers.has(p.id))
        && rejoinDecision(room, p.id, Date.now()).seat;
      if (!alreadyHere && !reclaiming && await trialBlockedAtEntry(p, room.gameId, replyCode)) return;
      if (!p.ws || p.ws !== socketAtStart) return; // the connection ended or was replaced during the check: do not seat it
      if (room.guestLeavers && room.guestLeavers.has(p.id) && guestLocked(p, 'rejoin', replyCode)) return;
      if (room.removed && room.removed.has(p.id)) return fail('The host removed you from this table.');
      const here = room.members.some((m) => m.id === p.id && !m.bot) || isSpec(room, p.id);
      if (!await canEnterRoom(p, room, { present: here })) return fail('This private table requires an accepted invitation.');
      // The socket may have closed while we waited: an offline person must not take a seat or start a play-time clock.
      if (!p.connected) return;
      // the reclaim exemption only holds while its window is open: if the window closed during the admission check, the trial check applies again
      if (reclaiming && !alreadyHere && !rejoinDecision(room, p.id, Date.now()).seat && await trialBlockedAtEntry(p, room.gameId, replyCode)) return;
      if (!p.connected || p.ws !== socketAtStart) return; // the connection ended during that lookup: do not seat it
      // The owner may restrict the game while the admission check was waiting: refuse again before any seat changes
      if (refuseGame(p, room.gameId, replyCode)) return;
      // Checked after the await: a join that resumes after the shutdown snapshot must not take a seat or clear a pending loss
      if (shuttingDown) return fail('The server is restarting. Please try again in a minute.');
      if (rooms.get(code) !== room) return fail('That table is no longer available.');
      if (room.removed && room.removed.has(p.id)) return fail('The host removed you from this table.');
      const seat = room.members.find((m) => m.id === p.id);
      // Already at this table (seated, or watching): nothing to add. This is decided BEFORE any capacity check, so a full
      // table or a full spectator list never turns away someone who is already in it, and no second "joined/watching"
      // line is written. A stale p.room that points elsewhere is repaired.
      if ((seat && !seat.bot) || isSpec(room, p.id)) {
        if (p.room === code) return broadcast(room);
        if (p.room) leaveByChoice(p);
        p.room = code;
        broadcast(room);
        return sendChatLog(p, room);
      }
      const wantsSpectate = msg.spectate === true;
      // Came back to a running game they left (a bot kept their seat): take the seat back, same player id.
      // This wins over "spectate": the home screen can only offer Spectate for a running game, and a player who
      // owns a seat must never be turned into a spectator while a bot plays their cards.
      // The window decides: after it the bot keeps the seat for the game, and the person may only watch.
      // One timestamp for the decision and the reclaim, so the window cannot close in between (leaveRoom below takes time).
      const now = Date.now();
      const seatDecision = seat && room.status === 'playing' && seat.bot ? rejoinDecision(room, p.id, now) : null;
      if (seatDecision && seatDecision.seat) {
        if (p.room && p.room !== room.code) leaveByChoice(p);
        const si = room.spectators.findIndex((s) => s.id === p.id);
        if (si >= 0) room.spectators.splice(si, 1);
        reclaimSeat(room, seat, now); // back in time: the bot gives the seat back, no loss, play resumes
        syncSeatBot(room, seat);
        unpauseIfShared(room); // a pause the remaining player set cannot be resumed by two people
        seat.avatar = p.avatar;
        p.room = room.code;
        sys(room, `🔄 ${p.name} is back and took the seat from the bot`);
        notifyOthers(room, p.id, `🔄 ${p.name} rejoined the game`);
        ensureHost(room);
        if (!room.deadline) touchTimer(room);
        broadcast(room);
        sendChatLog(p, room);
        schedule(room);
        return;
      }
      if (room.status !== 'lobby') {
        // the game is already running: the newcomer watches
        if (seatDecision && seatDecision.reason === 'expired') send(p.ws, { t: 'notice', text: 'Your time to take your seat back has passed, so the bot keeps it to the end. You can watch as a spectator.' });
        if (room.spectators.length >= MAX_SPECTATORS) return fail('Too many spectators at that table');
        if (p.room && p.room !== room.code) leaveByChoice(p);
        addSpectator(room, p);
        trackInviteJoin(msg);
        sys(room, `👁 ${p.name} is watching`);
        notifyOthers(room, p.id, `👁 ${p.name} is watching the game`);
        broadcast(room);
        sendChatLog(p, room);
        return;
      }
      if (wantsSpectate) {
        if (room.spectators.length >= MAX_SPECTATORS) return fail('Too many spectators at that table');
        if (p.room && p.room !== room.code) leaveByChoice(p);
        addSpectator(room, p);
        trackInviteJoin(msg);
        sys(room, `👁 ${p.name} is watching`);
        notifyOthers(room, p.id, `👁 ${p.name} is watching the lobby`);
        broadcast(room);
        sendChatLog(p, room);
        return;
      }
      if (room.members.length >= room.seats) return fail('That table is full');
      if (p.room) leaveByChoice(p);
      addMember(room, p);
      trackInviteJoin(msg);
      sys(room, `🙋 ${p.name} joined the table`);
      notifyOthers(room, p.id, `🙋 ${p.name} joined the table`);
      broadcast(room);
      sendChatLog(p, room);
    },

    /** The page reports a tap on a share button (copy link, WhatsApp, share sheet). A counter only: the table code and the link are not sent or stored. */
    share(p, msg) {
      if (!p.room || !['copy', 'whatsapp', 'native'].includes(msg.channel)) return;
      const now = Date.now();
      if (p.lastShareAt && now - p.lastShareAt < 1000) return; // a double tap counts once, and a script cannot inflate the counter
      p.lastShareAt = now;
      analytics.track('share_clicked', msg.channel);
    },

    async sit(p) {
      const room = rooms.get(p.room);
      if (!room || room.status !== 'lobby' || !isSpec(room, p.id)) return sendError(p, 'Not possible right now');
      if (!await canEnterRoom(p, room, { present: true })) return sendError(p, 'This private table requires an accepted invitation.');
      if (rooms.get(room.code) !== room || room.status !== 'lobby' || p.room !== room.code) return sendError(p, 'Not possible right now');
      const spectatorIndex = room.spectators.findIndex((s) => s.id === p.id);
      if (spectatorIndex < 0) return sendError(p, 'Not possible right now');

      if (room.members.length >= room.seats) return sendError(p, 'There is no open seat');
      room.spectators.splice(spectatorIndex, 1);
      addMember(room, p);
      broadcast(room);
    },

    leave(p, msg = {}) {
      // The table's "End game" button (msg.endGame) on a solo game that is still playing ends it instead of leaving: the score
      // counts as the game ended, and the player stays on the finished table to see it. Other leaves (profile, leaving a
      // finished table) are ordinary leaves.
      const room = rooms.get(p.room);
      // a repeated End game (sent before the finished table arrived, or after the game ended on its own) changes nothing
      if (msg && msg.endGame === true && room && room.seats === 1 && (room.status !== 'playing' || (room.game && room.game.isOver()))) return;
      if (msg && msg.endGame === true && room && !room.daily && room.status === 'playing' && room.seats === 1 && room.game && !room.game.isOver()) {
        const hs = humans(room);
        if (hs.length === 1 && hs[0].id === p.id) {
          try { finishGame(room, room.game, { endedEarly: true }); } catch (e) { console.error('[server] Error ending a solo game early:', e.message); }
          broadcast(room);
          schedule(room);
          return;
        }
      }
      leaveByChoice(p);
      send(p.ws, { t: 'left' });
      send(p.ws, tablesMsg(p)); // the home screen can offer "Rejoin" straight away
    },

    addBot(p) {
      const room = hostRoom(p, 'lobby');
      if (!room) return;
      if (room.members.length >= room.seats) return sendError(p, 'All seats are taken');
      addBotTo(room);
      broadcast(room);
    },

    removeBot(p, msg) {
      const room = hostRoom(p, 'lobby');
      if (!room) return;
      const i = room.members.findIndex((m) => m.id === msg.id && m.bot);
      if (i >= 0) room.members.splice(i, 1);
      broadcast(room);
    },

    setOptions(p, msg) {
      const room = hostRoom(p, 'lobby');
      if (!room) return;
      room.options = sanitizeOptions(games.get(room.gameId), msg.options);
      broadcast(room);
    },

    // In a game at this table: each signed-in seated person's current skill rating for this game. The asker must be at this
    // table (rooms.get(p.room)), and only its seated people are named. Nothing is sent when ratings are off.
    async tableRatings(p) {
      const room = rooms.get(p.room);
      const now = Date.now();
      if (!room || (p.ratingsAt && now - p.ratingsAt < 1000)) return;
      p.ratingsAt = now;
      let ratings = {};
      try {
        if (dbRatings.liveEnabled()) ratings = await dbRatings.ratingsNow({ playerIds: room.members.filter((m) => !m.bot).map((m) => m.id), gameId: room.gameId });
      } catch (err) {
        console.error('[server] table ratings failed:', err.message);
      }
      if (rooms.get(p.room) !== room) return;
      send(p.ws, { t: 'tableRatings', code: room.code, gameId: room.gameId, enabled: dbRatings.liveEnabled(), ratings });
    },

    // A friend who is at a table: spectate it, through the same join as typing the code. The friendship and blocks are checked
    // here, and the table code is never sent to the asker's client.
    async spectateFriend(p, msg) {
      const name = typeof (msg && msg.username) === 'string' ? msg.username : '';
      const friend = name ? [...players.values()].find((q) => q.username === name && q.id !== p.id && q.room) : null;
      const room = friend ? rooms.get(friend.room) : null;
      // One generic refusal for every reason it can fail (no such friend, not at a table, not a friend, blocked), so the reply
      // never shows whether someone who is not allowed to see them is at a table.
      const refuse = () => sendError(p, 'That table cannot be opened from here.');
      if (!room || !p.id) return refuse();
      let allowed = false;
      try { allowed = await dbFriends.canSpectateFriend(p.id, friend.id); } catch (err) { console.error('[server] spectate check failed:', err.message); }
      if (!allowed) return refuse();
      if (rooms.get(friend.room) !== room) return refuse();
      return handlers.join(p, { code: room.code, spectate: true }, { quiet: true });
    },

    // Game over: the skill ratings of each signed-in person at this table, for this game. Only the table's own finished game is
    // answered, so nobody can ask for ratings outside their table.
    gameTotals(p) {
      const room = rooms.get(p.room);
      if (!room || room.status !== 'finished' || !room.outcome || !Array.isArray(room.outcome.xp)) return;
      const now = Date.now();
      if (p.totalsAt && now - p.totalsAt < 1000) return;
      p.totalsAt = now;
      const gameId = room.gameId;
      const matchId = room.outcome.at;
      const matchSaved = room.matchSaved;
      const matchKey = room.matchKey; // captured now: the host may start another game while this answer is being prepared
      const ids = room.outcome.xp.filter((x) => x.saved && x.id).map((x) => x.id);
      (async () => {
        if (!ids.length) return { ratings: {} };
        // This game's own save, waited for at most three seconds. The queue resolves { status: 'failed' } when its retries run
        // out, and a missing promise means nothing was queued: both count as "not saved".
        const saved = await new Promise((resolve) => {
          const timer = setTimeout(() => resolve(null), 3000);
          Promise.resolve(matchSaved).then((res) => { clearTimeout(timer); resolve(res || null); });
        });
        // The coins and new badges this game earned for this player. Only once the game is saved, and a failure here never fails
        // the answer: the coins are simply not shown.
        const rewardsOf = () => (p.id && ids.includes(p.id) ? dbWallet.gameRewards(p.id, matchKey).catch((err) => { console.error('[server] game rewards failed:', err.message); return null; }) : null);
        // A slow save: say so now, and send the coins and ratings as a second message once it is through.
        if (!saved && matchSaved) {
          const settling = Promise.resolve(matchSaved).then((res) => (res && res.status !== 'failed' ? (dbRatings.liveEnabled() ? dbRatings.ratingsSettled() : true) : false));
          return { ratings: {}, pending: true, settling, rewards: null, rewardsOf };
        }
        const rewards = saved && saved.status !== 'failed' ? await rewardsOf() : null;
        // Ratings are off: there is nothing to wait for, so the card gets its answer straight away (the save is not needed for it).
        if (!dbRatings.liveEnabled()) return { ratings: {}, rewards };
        if (!saved || saved.status === 'failed') throw new Error('this game is not saved yet');
        // Wait for the rebuild that follows this game's save, then send this game's ratings. {} when they are not available
        // for this game; a failed rebuild leaves the stored ratings stale, so they are not shown as current.
        // The stored ratings are read at once: the card never waits for the rebuild. If the rebuild has not finished, the answer
        // is marked pending and the settled ratings follow as a second message.
        let ratings = {};
        let settling = null; // the one settlement this answer waits for; the late path reuses it, so a later rebuild cannot stand in
        if (dbRatings.liveEnabled()) {
          settling = dbRatings.ratingsSettled();
          const settled = await Promise.race([settling, new Promise((resolve) => setImmediate(() => resolve('late')))]);
          if (settled === false) throw new Error('ratings rebuild failed');
          ratings = (await dbRatings.ratingsForMatch({ matchKey, gameId, playerIds: ids })) || {};
          if (settled === 'late') return { ratings, pending: true, settling, rewards };
        }
        return { ratings, rewards };
      })().then(
        ({ ratings, pending, settling, rewards, rewardsOf }) => {
        send(p.ws, { t: 'gameTotals', code: room.code, gameId, id: matchId, ratings, pending: Boolean(pending), rewards: rewards || null });
        // The rebuild took longer than the reply window: the final ratings follow as a second message, not a client retry.
        if (pending) {
          // Every path ends with a terminal message (pending: false), even an empty one, so the client never waits on an answer
          // that will not come.
          let late = rewards || null;
          const finish = (ratings2, failed = false) => send(p.ws, { t: 'gameTotals', code: room.code, gameId, id: matchId, ratings: ratings2, pending: false, failed: Boolean(failed), rewards: late });
          settling.then(async (ok) => {
            if (rewardsOf && ok) late = await rewardsOf();
            finish(ok && dbRatings.liveEnabled() ? ((await dbRatings.ratingsForMatch({ matchKey, gameId, playerIds: ids })) || {}) : {}, !ok);
          }).catch((err) => {
            console.error('[server] final game totals failed:', err.message);
            finish({}, true);
          });
        }
      },
        (err) => {
          console.error('[server] game totals failed:', err.message);
          sendError(p, 'Game totals are unavailable right now');
        }
      );
    },

    // Profile statistics for the asking player only (nobody can request somebody else's)
    getStats(p) {
      const now = Date.now();
      if (p.statsAt && now - p.statsAt < 1000) return;
      p.statsAt = now;
      Promise.all([dbMatches.getPlayerProfile(p.id, { memberSince: p.createdAt }), dbMatches.getProgress(p.id)]).then(
        ([stats, progress]) => send(p.ws, { t: 'stats', stats: { ...stats, progress } }),
        (err) => {
          console.error('[server] stats failed:', err.message);
          sendError(p, 'Stats are unavailable right now');
        }
      );
    },

    /** Host only: hand the table to another seated human (any time). The previous host stays at the table. */
    makeHost(p, msg) {
      const room = rooms.get(p.room);
      if (!room || room.hostId !== p.id) return sendError(p, 'Only the host can do that');
      const target = room.members.find((m) => m.id === msg.id && !m.bot);
      if (!target || target.id === p.id) return sendError(p, 'Pick another player sitting at this table');
      room.hostId = target.id;
      (room.hosts || (room.hosts = new Set())).add(target.id);
      sys(room, `👑 ${p.name} made ${target.name} the host`);
      notifyOthers(room, p.id, `👑 ${target.name} is now the host`);
      broadcast(room);
    },

    /**
     * Host only, lobby only: remove a seated player, a bot or a spectator. A removed person cannot come back to this table
     * (join, sit and reconnect all refuse them) until the table closes. The host cannot remove themselves (they use Leave).
     */
    kick(p, msg) {
      const room = hostRoom(p, 'lobby');
      if (!room) return;
      if (msg.id === p.id) return sendError(p, 'You cannot remove yourself. Use Leave, or make someone else the host first.');
      const mi = room.members.findIndex((m) => m.id === msg.id);
      const si = room.spectators.findIndex((x) => x.id === msg.id);
      if (mi < 0 && si < 0) return sendError(p, 'That player is not at this table');
      if (mi >= 0 && room.members[mi].bot) { room.members.splice(mi, 1); return broadcast(room); }
      const gone = mi >= 0 ? room.members.splice(mi, 1)[0] : room.spectators.splice(si, 1)[0];
      (room.removed || (room.removed = new Set())).add(gone.id);
      const q = players.get(gone.id);
      if (q) {
        q.room = null;
        clearTimeout(q.dropTimer);
        q.dropAnnounced = false;
        if (q.connected) {
          send(q.ws, { t: 'left' });
          send(q.ws, { t: 'notice', text: 'The host removed you from that table.' });
          send(q.ws, tablesMsg(q));
        }
        schedulePresence(q.id);
      }
      // a removed player leaves voice at once: their slot is freed and the remaining table is told
      if (voiceRelay.dropVoice(room, gone.id)) broadcastVoice(room);
      sys(room, `🚫 ${gone.name} was removed by the host`);
      broadcast(room);
    },

    setVisibility(p, msg) {
      const room = hostRoom(p, 'lobby');
      if (!room) return;
      const next = msg.visibility === 'public' ? 'public' : 'private';
      if (next === 'private' && guestLocked(p, 'private_tables')) return;
      if (next === 'private' && room.visibility !== 'private') { // whoever is already here was let in as a public guest and stays
        room.admitted = new Set([...room.members.filter((m) => !m.bot).map((m) => m.id), ...room.spectators.map((x) => x.id)]);
      }
      room.visibility = next;
      broadcast(room); // also broadcasts the directory, removing private tables immediately
    },

    arrangeSeats(p, msg) {
      const room = hostRoom(p, 'lobby');
      if (!room) return;
      const arranged = arrangeMembers(room.members, msg.order);
      if (!arranged) return sendError(p, 'Those seats could not be arranged. Try again.');
      room.members.splice(0, room.members.length, ...arranged); // in place: the members array is shared with the room
      room.seatsArranged = true;
      broadcast(room);
    },

    shuffleSeats(p) {
      const room = hostRoom(p, 'lobby');
      if (!room) return;
      room.members.splice(0, room.members.length, ...shuffleMembers(room.members));
      room.seatsArranged = true;
      broadcast(room);
    },

    /**
     * Host only, lobby only: play something else with the same people. The table, its code, its chat and everybody at it stay; the
     * seats go to the new game's usual number (never fewer than the people here) and its options start at their defaults.
     */
    async changeGame(p, msg) {
      const room = hostRoom(p, 'lobby');
      if (!room) return;
      const def = games.get(msg.gameId);
      if (!def) return sendError(p, 'Unknown game');
      if (def.id === room.gameId) return;
      if (refuseGame(p, def.id)) return;
      if (room.starting) return sendError(p, 'The game is starting. Try again in a moment.');
      const socketAtStart = p.ws;
      if (await trialBlockedAtEntry(p, def.id)) return;
      // the table may have changed while the check ran
      if (!p.ws || p.ws !== socketAtStart || rooms.get(room.code) !== room || room.status !== 'lobby' || room.hostId !== p.id || room.starting) return;
      if (refuseGame(p, def.id)) return;
      const people = room.members.filter((m) => !m.bot).length;
      if (people > def.seats.max) return sendError(p, `${def.name} seats at most ${def.seats.max}, and ${people} of you are here.`);
      const seats = games.fitSeats(def, Math.max(people, def.seats.default));
      while (room.members.length > seats) room.members.splice(room.members.map((m) => m.bot).lastIndexOf(true), 1); // bots make room, people never do
      room.gameId = def.id;
      room.seats = seats;
      room.options = sanitizeOptions(def, {});
      sys(room, `🎲 ${p.name} changed the game to ${def.name}`);
      notifyOthers(room, p.id, `The game is now ${def.name}`);
      broadcast(room);
    },

    setSeats(p, msg) {
      const room = hostRoom(p, 'lobby');
      if (!room) return;
      const def = games.get(room.gameId);
      const n = msg.seats;
      if (!Number.isInteger(n) || !games.seatsOk(def, n)) return sendError(p, 'Invalid number of players');
      // checked before any bot is removed, so a refused change leaves the table as it was
      if (room.members.filter((m) => !m.bot).length > n) return sendError(p, 'Too many human players for that many seats');
      while (room.members.length > n) {
        const i = room.members.map((m) => m.bot).lastIndexOf(true);
        if (i < 0) return sendError(p, 'Too many human players for that many seats');
        room.members.splice(i, 1);
      }
      room.seats = n;
      broadcast(room);
    },

    /** Today's puzzle: a one-seat Sudoku table with the day's numbers, or the player's own grid as they left it. */
    async daily(p) {
      const socket = p.ws;
      const left = dailyShelf.get(p.id);
      const puzzle = daily.puzzleOf(left ? left.day : undefined);
      const done = left ? null : await dbDaily.resultOf(p.id, puzzle.day).catch(() => null);
      if (!p.ws || p.ws !== socket) return;
      if (done) return send(p.ws, { t: 'daily', daily: await dbDaily.dailyState(p.id) });
      const here = rooms.get(p.room);
      if (here && here.daily && here.status === 'playing') return broadcast(here); // it is on the screen already
      const before = p.room;
      await handlers.create(p, { gameId: 'sudoku' }, (room) => {
        room.visibility = 'private'; // one seat, and nobody can be invited to it
        room.daily = puzzle;
        room.seats = 1;
        room.options = { ...room.options, difficulty: puzzle.difficulty, hints: false }; // the same for everybody: no hints
      });
      const room = rooms.get(p.room);
      if (!room || p.room === before || !room.daily || room.hostId !== p.id) return; // refused: the reason was sent
      await handlers.start(p);
      if (rooms.get(room.code) === room && room.status === 'lobby') { leaveByChoice(p); send(p.ws, { t: 'left' }); } // it could not start: no half-made table stays behind
    },
    /** The page went to the background or came back: a notification is sent only to somebody who is not looking. */
    away(p, msg) {
      p.away = msg.on === true;
      const room = p.away && rooms.get(p.room);
      if (room) noteTurns(room);
    },
    /** The table of a game night: open from a quarter of an hour before until four hours after. */
    async night(p, msg) {
      const n = p.isAnonymous ? null : await dbNights.nightFor(msg.id).catch(() => null);
      const me = n && n.people.find((x) => x.id === p.id);
      if (!me) return sendError(p, 'That game night is over or was called off.');
      if (Date.now() < n.startsAt - REMIND_MS) return sendError(p, 'The table opens a quarter of an hour before the game night starts.');
      if (Date.now() > n.startsAt + dbNights.LASTS) return sendError(p, 'That game night is over.');
      const coming = n.people.filter((x) => x.answer !== 'no').length;
      await toSpecialTable(p, `night:${n.id}`, { gameId: n.gameId, people: n.people.map((x) => x.id), seats: coming, extra: { night: n.id } });
    },
    /** The table of the player's next cup match. It starts by itself when both are there. */
    async cup(p, msg) {
      const m = p.isAnonymous ? null : await dbCups.nextFor(p.id, msg.id).catch(() => null);
      if (!m) return sendError(p, 'You have no match to play in that cup right now.');
      await toSpecialTable(p, `cup:${msg.id}:${m.round}:${m.slot}`, { gameId: m.gameId, people: m.players, seats: 2, extra: { cup: { id: msg.id, round: m.round, slot: m.slot } } });
      const room = rooms.get(p.room);
      if (room && room.cup && room.status === 'lobby' && humans(room).length === 2 && players.get(room.hostId)) await handlers.start(players.get(room.hostId));
    },
    async start(p) {
      const room = hostRoom(p, 'lobby');
      if (!room) return;
      if (room.cup && humans(room).length < 2) return sendError(p, 'Your opponent is not here yet. The match starts when you are both at the table.');
      const def = games.get(room.gameId);
      if (refuseGame(p, room.gameId)) return;
      if (ineligibleHumans(room).length) return sendError(p, 'Some players at this table cannot play this game right now. Ask them to leave, then start again.');
      if (room.starting) return; // a start is already being checked
      room.starting = true;
      let gate;
      const hostSocket = p.ws; // the host's connection when the start was asked for
      try { gate = await trialGate(room); } catch (e) {
        room.starting = false;
        console.error('[games] guest play limit check failed: ' + e.message);
        return sendError(p, 'The game could not start right now. Try again.');
      }
      room.starting = false;
      if (gate.stale) return sendError(p, 'The guest play limit changed while the game was starting. Start again.');
      // a start that is cancelled from here gives back the plays it reserved
      const giveBack = () => dbGuestTrials.releasePlays({ gameId: room.gameId, trialKeys: gate.charged }).catch((e) => console.error('[games] could not give back guest plays: ' + e.message));
      // the table may have changed while the plays were checked: look again before anything starts
      if (shuttingDown) { await giveBack(); return sendError(p, 'The server is restarting. Please try again in a minute.'); }
      if (rooms.get(room.code) !== room || room.status !== 'lobby' || room.hostId !== p.id) { await giveBack(); return; }
      if (!p.connected || p.ws !== hostSocket) { await giveBack(); return; } // the host's connection ended while the plays were checked
      if (refuseGame(p, room.gameId)) { await giveBack(); return; }
      if (ineligibleHumans(room).length) { await giveBack(); return sendError(p, 'Some players at this table cannot play this game right now. Ask them to leave, then start again.'); }
      // only the guests whose plays were reserved may be seated: a guest who joined or left meanwhile means the check is stale
      if (gate.guestIds !== null && gate.guestIds.join() !== guestIdsAt(room).join()) { await giveBack(); return sendError(p, 'The table changed while the game was starting. Start again.'); }
      if (gate.refused) {
        const mp = players.get(gate.refused.id);
        if (mp) trialRefused(mp, room.gameId, room.code);
        return sendError(p, 'A guest at this table has used their free plays of this game.');
      }
      room.paidGuests = new Set(gate.charged.length ? gate.guestIds : []); // the guests this game was paid for
      while (room.members.length < room.seats) addBotTo(room); // empty seats are filled with bots
      // Players sit in the order they joined, unless the host turned on the game's shuffle option.
      const offered = def.options.some((o) => o.key === 'shuffleSeats');
      // An arrangement the host made (or a shuffle they asked for) is kept: the option does not shuffle it again
      const seats = seatPlayers(room.members, { shuffle: Boolean(room.options && room.options.shuffleSeats) && !room.seatsArranged, offered });
      room.seatsArranged = false;
      const left = room.daily ? dailyShelf.get(p.id) : null;
      room.game = left ? left.game : def.create(seats, room.options, room.daily ? daily.rngOf(room.daily.day) : Math.random);
      if (room.daily) dailyShelf.put(p.id, room.daily.day, room.game);
      // The member in each seat, in game order. Results are indexed by seat, so they are matched to people through this list.
      room.seated = seats.map((s) => room.members.find((m) => m.id === s.id)).filter(Boolean);
      // Who is a registered account, decided once at the start: a leaver becomes a bot seat, and a player may be evicted
      // from the player map, so neither can be read back from the members when the game ends.
      room.registered = new Set(room.seated.filter((m) => !m.bot && usernameOf(m)).map((m) => m.id));
      // the guests at the start: a guest who leaves becomes a bot seat, but is still a guest in the record
      room.guestSeats = new Set(room.seated.filter((m) => !m.bot && !usernameOf(m)).map((m) => m.id));
      if (typeof room.game.setPacingScale === 'function') room.game.setPacingScale(botScale);
      else pacing.setScale(room.game, botScale);
      room.status = 'playing';
      analytics.track('game_started', room.gameId);
      room.matchKey = crypto.randomUUID(); // identifies this game in the match history
      room.startedAt = Date.now();
      room.leaveDeadlines = new Map(); // while away: the deadline of a person who left on purpose
      room.leaveRemaining = new Map(); // the time left of each such person's rejoin window (a total of time away)
      room.playTime = { open: new Map(), total: new Map() };
      // Only seated people who are connected now earn time. A person who drops in the lobby starts when they come back (see hello).
      for (const m of room.seated) if (!m.bot && isConnected(m)) startPlay(room, m.id, room.startedAt);
      room.leftEarly = new Set();
      room.leftDone = new Set();
      room.idleTurns = new Map();
      if (!def.ownReadyUp && !room.daily) readyGate.startGate(room); // the first round waits until everybody has pressed Ready (a game with its own ready step does not)
      room.forfeits = new Set();
      room.finalForfeits = new Set();
      room.leaveCounts = new Map();
      room.abandoned = false;
      room.deadline = null;
      room.waiting = [];
      room.pauseUntil = 0;
      room.paused = false; room.pausedLeft = null; // a pause from the last game never carries into a new one
      room.lastStamp = null;
      afterChange(room);
    },

    act(p, msg) {
      const room = rooms.get(p.room);
      if (!room || room.status !== 'playing' || !room.game) return sendError(p, 'No game in progress');
      // Once the server is stopping, a game must not move on: the shutdown record of a running table is written as it is now
      if (shuttingDown) return sendError(p, 'The server is restarting. Please try again in a minute.');
      if (isSpec(room, p.id)) return sendError(p, 'You are watching this game');
      if (room.paused) return sendError(p, 'The game is paused');
      if (room.gate) return sendError(p, 'Everybody must press Ready before play continues');
      const res = room.game.act(p.id, msg.action);
      if (!res.ok) {
        sendError(p, res.error || 'Not allowed');
        return broadcast(room); // resync the sender's view
      }
      idlePolicy.clearIdle(room, p.id); // they acted for themselves: their streak of bot turns starts again
      // a game can give the turn more time for some of its moves (a trade needs a reply): the bonus is capped so it cannot grow for ever
      const bonus = typeof room.game.extendMs === 'function' ? room.game.extendMs(msg.action) : 0;
      // The bonus adds up to the cap over the whole turn (repeated trade moves cannot keep a turn alive for ever), and it never
      // shortens a turn that has more than the cap left.
      if (bonus && room.deadline) {
        if (room.bonusKey !== room.waitingKey) { room.bonusKey = room.waitingKey; room.bonusGiven = 0; }
        const give = Math.min(bonus, TIME_BONUS_CAP_MS - room.bonusGiven);
        if (give > 0) {
          room.bonusGiven += give;
          room.deadline = Math.max(room.deadline, Math.min(room.deadline + give, Date.now() + TIME_BONUS_CAP_MS));
        }
      }
      afterChange(room);
    },

    /** A single player at a table of bots can pause the game (the ⋯ menu does it); the turn clock stops until they resume. */
    pauseGame(p) {
      const room = rooms.get(p.room);
      if (!room || room.status !== 'playing' || !room.game || room.paused || !soloHuman(room, p.id)) return;
      room.paused = true;
      room.pausedLeft = room.deadline ? Math.max(0, room.deadline - Date.now()) : null; // the time left, kept for the resume
      room.deadline = null;
      clearTimeout(room.timer);
      room.timer = null;
      // a clock-based game (Falling Blocks) stops its own clock too: otherwise the resume makes up the whole pause at once
      if (typeof room.game.pauseClock === 'function') room.game.pauseClock(Date.now());
      broadcast(room);
    },

    resumeGame(p) {
      const room = rooms.get(p.room);
      if (!room || room.status !== 'playing' || !room.game || !room.paused || !soloHuman(room, p.id)) return;
      room.paused = false;
      if (room.pausedLeft !== null && room.pausedLeft !== undefined) room.deadline = Date.now() + room.pausedLeft;
      room.pausedLeft = null;
      schedule(room); // restarts the bots or the time limit from where they were
      broadcast(room);
    },

    /** A seated person is ready for the next round (or for the first one). */
    ready(p) {
      const room = rooms.get(p.room);
      if (!room || room.status !== 'playing' || !room.game) return;
      if (!readyGate.markReady(room, p.id)) return;
      schedule(room); // may open the gate: it clears the gate and starts the turn clock
      broadcast(room); // after the schedule, so everybody sees the cleared Ready bar and the new deadline
    },

    /** A player who is not the host asks for another game (tap again to take it back). The host sees the count and starts it. */
    rematchVote(p, msg) {
      const room = rooms.get(p.room);
      if (!room || room.status !== 'finished') return;
      if (!room.members.some((m) => m.id === p.id && !m.bot)) return sendError(p, 'Take a seat to vote');
      room.votes = room.votes || new Set();
      if (msg.on === false) room.votes.delete(p.id); else room.votes.add(p.id);
      broadcast(room);
    },

    async rematch(p) {
      const room = hostRoom(p, 'finished');
      if (!room) return;
      if (refuseGame(p, room.gameId)) return;
      if (room.daily) room.options = { ...room.options, hints: true };
      room.daily = null; // another round at this table is an ordinary Sudoku, hints included
      // Anyone who lost access to a private table while the game was running leaves now, before the next round forms.
      await enforceAccess(room);
      if (refuseGame(p, room.gameId)) return; // it may have been switched off while the access check ran
      if (ineligibleHumans(room).length) return sendError(p, 'Some players at this table cannot play this game right now. Ask them to leave, then rematch.');
      if (rooms.get(room.code) !== room || room.status !== 'finished' || room.hostId !== p.id) return; // the table changed while we checked
      clearTimeout(room.timer);
      room.game = null;
      room.status = 'lobby';
      room.deadline = null;
      room.paused = false; room.pausedLeft = null;
      room.votes = new Set(); room.outcome = null;
      // A bot-held seat whose player left during the game is no longer theirs: free it, so they can sit down.
      room.members = room.members.filter((m) => !(m.bot && ((room.leftEarly && room.leftEarly.has(m.id)) || (room.leftDone && room.leftDone.has(m.id)))));
      // Spectators stay spectators: watching is a choice. They take an open seat themselves with `sit`.
      broadcast(room);
    },
  };

  function addBotTo(room) {
    const used = new Set(room.members.map((m) => m.name));
    const name = BOT_NAMES.find((n) => !used.has(n)) || 'Bot ' + (room.members.length + 1);
    const usedAv = new Set(room.members.map((m) => m.avatar));
    const avatar = pick(AVATARS.filter((a) => !usedAv.has(a)).concat(AVATARS.slice(0, 1)));
    room.members.push({ id: 'bot_' + crypto.randomBytes(4).toString('hex'), name, avatar, bot: true });
  }

  function applyProfile(p, msg) {
    const name = cleanName(msg.name);
    if (name) p.name = name;
    if (isAllowedAvatar(msg.avatar, AVATARS)) p.avatar = msg.avatar;
  }

  function hostRoom(p, status) {
    const room = rooms.get(p.room);
    if (!room) return null;
    if (room.hostId !== p.id) return void sendError(p, 'Only the host can do that');
    if (room.status !== status) return void sendError(p, 'Not possible right now');
    return room;
  }

  function sanitizeOptions(def, given) {
    const out = {};
    for (const o of def.options) {
      const v = given ? given[o.key] : undefined;
      if (o.type === 'boolean') out[o.key] = typeof v === 'boolean' ? v : o.default;
      else if (o.type === 'select') out[o.key] = o.choices.some((c) => c.value === v) ? v : o.default;
    }
    return out;
  }

  // ------------------------------------------------------------ websocket
  // A browser sends Origin on WebSocket upgrades: refuse pages from other sites (clients without Origin, such as tests, are fine)
  const originOk = (req) => {
    const origin = req.headers.origin;
    if (!origin) return true;
    let host;
    try { host = new URL(origin).host; } catch { return false; }
    return host === req.headers.host || allowedOrigins.includes(origin.toLowerCase()) || allowedOrigins.includes(host.toLowerCase());
  };
  const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 8 * 1024, verifyClient: (info) => originOk(info.req) });

  const clientIp = (req) => clientAddress(req, trustProxy);
  const socketsByIp = new Map(); // ip -> open sockets

  const helloQueue = createBoundedSerialQueue(maxPendingHellos);
  const onHello = (ws, msg) => helloQueue.enqueue(
    () => handleHello(ws, msg),
    () => ws.close(1013, 'server busy')
  );

  async function handleHello(ws, msg) {
    ws.gamesHave = typeof msg.gamesV === 'string' ? msg.gamesV.slice(0, 24) : null;
    if (ws.readyState !== 1 || ws.revoked) return; // the socket closed or was revoked while waiting in the queue

    // Only the HttpOnly session cookie on the upgrade request authenticates a socket. A token sent inside a message is not
    // accepted: anything a page can send can then never be mistaken for a session.
    const presentedToken = ws.cookieToken || null;
    if (!presentedToken) {
      // a visitor with no session (the home page, or after logging out): the page shows the public home, without a login dialog
      send(ws, { t: 'authRequired', ...legalFlags, reason: 'visitor', message: 'Please log in to play.' });
      return ws.close(1008, 'auth required');
    }

    let p = tokens.get(presentedToken) || null;
    // a cached session whose role could not be read back is read again from the database, so a promotion is not lost
    if (p && p.roleUnverified) p = null;
    if (!p) {
      // a live role change that lands while the stored role is read is newer than what was read: read again (three tries at most)
      let dbPlayer = null;
      let liveChanged = false;
      for (let attempt = 0; attempt < 3; attempt += 1) {
        const before = new Map(roleVersions);
        dbPlayer = await dbPlayers.authenticateToken(presentedToken);
        if (ws.readyState !== 1 || ws.revoked) return; // the socket closed or was revoked during the lookup: no more lookups for it
        liveChanged = Boolean(dbPlayer) && (roleVersions.get(dbPlayer.id) || 0) !== (before.get(dbPlayer.id) || 0);
        if (!liveChanged) break;
      }
      // every read overlapped a role change to this account and no live record holds the newer role: do not guess; the client reconnects
      if (liveChanged && dbPlayer && !players.get(dbPlayer.id)) return ws.close(1013, 'role changed while signing in; reconnect');
      if (dbPlayer) {
        const known = players.get(dbPlayer.id);
        if (known) {
          p = known;
          p.token = presentedToken;
          p.name = dbPlayer.display_name;
          p.avatar = dbPlayer.avatar;
          p.hat = dbPlayer.hat || null;
          p.outfit = dbPlayer.outfit || null;
          p.move = dbPlayer.doll_move || null;
          p.username = dbPlayer.username || null;
          p.createdAt = dbPlayer.created_at;
          p.isAnonymous = Boolean(dbPlayer.is_anonymous);
          if (!liveChanged) {
            p.role = dbPlayer.role || 'user';
            p.roleUnverified = false;
          }
        } else {
          p = {
            id: dbPlayer.id,
            token: presentedToken,
            name: dbPlayer.display_name,
            avatar: dbPlayer.avatar,
            hat: dbPlayer.hat || null,
            outfit: dbPlayer.outfit || null,
            move: dbPlayer.doll_move || null,
            username: dbPlayer.username || null,
            createdAt: dbPlayer.created_at,
            isAnonymous: Boolean(dbPlayer.is_anonymous),
            role: dbPlayer.role || 'user',
            room: null,
            ws: null,
            connected: false,
            lastSeen: Date.now(),
          };
          players.set(p.id, p);
        }
        for (const [tok, who] of tokens) if (who.id === p.id && tok !== presentedToken) tokens.delete(tok);
        tokens.set(presentedToken, p);
      }
    }

    if (!p) {
      send(ws, { t: 'authRequired', ...legalFlags, message: 'Your session is invalid or expired. Please log in again.' });
      return ws.close(1008, 'invalid session');
    }

    // Tag the socket with its session and player before the first database check. A sign-out or a new login that runs from
    // now on finds this socket and closes it, even before the socket is registered below. Until registration the socket
    // cannot send commands or receive broadcasts, so a revoked session is never acted on.
    ws.authToken = presentedToken;
    ws.pendingPlayer = p;
    const auth = await dbAuth.sessionInfo(p.token);
    // A player may still be present in the in-memory token map after sign-out, password reset,
    // or session revocation from another request/server instance. Never let that cache bypass
    // the authoritative PostgreSQL session state.
    if (!auth.authenticated) {
      tokens.delete(p.token);
      send(ws, { t: 'authRequired', ...legalFlags, message: 'Your session is invalid or expired. Please log in again.' });
      return ws.close(1008, 'invalid session');
    }
    // A guest has no email to verify (its session is an is_anonymous player); the verification gate is for registered accounts.
    if (dbPool.hasDatabase() && dbAuth.isEmailVerificationRequired(env) && !auth.emailVerified && !(auth.player && auth.player.is_anonymous)) {
      send(ws, { t: 'authRequired', ...legalFlags, message: 'Please verify your email before entering the lobby.' });
      return ws.close(1008, 'email verification required');
    }

    // Blocks are stored per account and applied on every table; load them once per account on this server.
    if (!p.blocked) p.blocked = dbPool.hasDatabase() ? await dbModeration.loadBlockedIds(p.id) : new Set();
    // The first person after a quiet spell gets switches no older than backgroundStaleMs: wait for that read (nothing extra when
    // the snapshot is fresh). It is before the ownership checks below, which are re-evaluated after this await.
    if (flagPoller) await flagPoller.touch();

    // The socket may have closed while the database answered above. A closed socket must not take over the account:
    // it must not replace the open socket, and there would be nothing left to clean it up.
    if (ws.readyState !== 1 || ws.revoked) return;
    // The account may have been deleted, or its record dropped, while the checks above were pending. Only the player
    // record that is still registered on this server can be taken over.
    if (players.get(p.id) !== p) {
      send(ws, { t: 'authRequired', ...legalFlags, message: 'Your session is invalid or expired. Please log in again.' });
      return ws.close(1008, 'invalid session');
    }
    if (p.ws && p.ws !== ws) {
      p.ws.player = null;
      p.ws.close(4000, 'replaced');
    }
    for (const other of wss.clients) {
      if (other !== ws && other.player && other.player.id === p.id) {
        other.player = null;
        other.close(4000, 'replaced');
      }
    }
    pLeave(p.id); // a new socket starts outside the public chat: it must send pjoin itself, whatever the old one did
    pMembersSoon(); // the online count changed
    p.ws = ws;
    p.connected = true;
    p.away = false;
    p.pingMs = null; // measured again on this connection
    ws.player = p;
    ws.wasSignedIn = true; // kept after the player is cleared (replace, revoke), so the close log still says who was on the socket
    // Still the open socket that owns the player? A socket that closed or was replaced while an await was pending has
    // already been handled by its close handler (or by the newer socket), so this hello stops here: no welcome, no
    // cancelled drop timer, no seat, no room change.
    const stillOwner = () => ws.readyState === 1 && !ws.revoked && p.ws === ws;
    send(ws, { t: 'welcome', id: p.id, token: includeDebugTokens ? p.token : undefined, name: p.name, avatar: p.avatar, ...(p.hat ? { hat: p.hat } : {}), ...(p.outfit ? { outfit: p.outfit } : {}), ...(p.move ? { move: p.move } : {}), avatars: AVATARS, emotes: EMOTES, reactions: chatReactions.REACTIONS, role: roleOf(p), guestLocked: roleOf(p) === 'guest' ? guestFeatures.FEATURES.map((f) => f.key).filter((k) => !guestFeatures.allowed(k)) : [], ...gamesFor(ws, p), tables: publicTables(p.id), rejoin: rejoinFor(p), announcement, communityLink: communityLinks.get() || null, instagramLink: instagramLinks.get() || null, ...legalFlags, ...iceMsg(p.id) });
    markActive(p, ws);
    clearTimeout(p.dropTimer);
    const room = rooms.get(p.room);
    const allowed = room ? await canEnterRoom(p, room, { present: true }) : false;
    if (!stillOwner()) return; // closed while the room was checked: the drop its close handler scheduled stays in charge
    // Checked again after the await: the player may have moved to another table meanwhile. A move already placed them
    // there, so this stale hello changes nothing about their seat.
    if (rooms.get(p.room) !== room) {
      presence.set(p.id, { online: true, lastSeen: presence.get(p.id)?.lastSeen || null });
      publishPresence(p.id);
      return;
    }
    if (room && allowed) {
      // Back from a dropped connection in a running game: the play time resumes (no-op for spectators and bots)
      if (room.status === 'playing' && room.members.some((m) => m.id === p.id && !m.bot)) startPlay(room, p.id, Date.now());
      if (p.dropAnnounced) {
        p.dropAnnounced = false;
        sys(room, `📶 ${p.name} reconnected`);
        notifyOthers(room, p.id, `📶 ${p.name} reconnected`);
      }
      broadcast(room);
      sendChatLog(p, room);
      schedule(room);
    } else {
      if (room) {
        (room.denied || (room.denied = new Set())).add(p.id);
        leaveRoom(p); // frees the seat (a bot takes over a running game) instead of leaving a ghost player behind
        send(ws, { t: 'left' });
        send(ws, { t: 'error', message: 'This private table requires an accepted invitation.' });
      } else p.room = null;
    }
    presence.set(p.id, { online: true, lastSeen: presence.get(p.id)?.lastSeen || null });
    publishPresence(p.id);
  }

  /** The player's open socket has ended (it closed, or its session was revoked): presence, voice and the table are updated. */
  function detachSocket(p) {
    p.ws = null;
    p.connected = false;
    p.lastSeen = Date.now();
    // A lost connection pauses the play time (it is not a departure: the seat stays)
    const dropped = rooms.get(p.room);
    if (dropped && dropped.status === 'playing') stopPlay(dropped, p.id, Date.now());
    pLeave(p.id); // a dropped connection leaves the public chat; they join it again when they open it
    pMembersSoon(); // the online count changed
    presence.set(p.id, { online: false, lastSeen: new Date(p.lastSeen).toISOString() });
    dbAccount.updatePresence(p.id).catch(() => {});
    publishPresence(p.id);
    const room = rooms.get(p.room);
    if (room) {
      if (voiceRelay.dropVoice(room, p.id)) broadcastVoice(room); // a dropped connection ends their voice; they rejoin it when they are back
      broadcast(room);
      schedule(room);
      onDrop(p);
      noteTurns(room);
    }
  }

  /**
   * Ends one socket's session. The socket forgets its player first, so nothing queued behind it can act for that player,
   * and only then does the close handshake start. Used for sign-out, password reset, a new login elsewhere and failed checks.
   */
  function revokeSocket(ws, code, reason) {
    if (ws.revoked) return;
    ws.revoked = true;
    const p = ws.player || ws.pendingPlayer;
    ws.player = null;
    ws.pendingPlayer = null;
    if (p && p.ws === ws) {
      if (tokens.get(ws.authToken) === p) tokens.delete(ws.authToken);
      detachSocket(p);
    }
    ws.close(code, reason);
  }

  /**
   * Is the session behind this open socket still valid? A revoked or expired session ends the socket. Runs on an interval,
   * not for every message, so a busy socket does not add a database query per message.
   */
  async function checkSocketSession(ws) {
    const p = ws.player;
    if (!p || ws.revoked || ws.readyState !== 1) return;
    // a check already running is waited for, not skipped: a caller (the first message after a quiet spell) must get the real answer
    if (ws.sessionCheck) return ws.sessionCheck;
    ws.sessionCheck = runSocketSessionCheck(ws, p).finally(() => { ws.sessionCheck = null; });
    return ws.sessionCheck;
  }
  async function runSocketSessionCheck(ws, p) {
    try {
      const current = await dbPlayers.authenticateToken(ws.authToken);
      ws.sessionCheckedAt = Date.now();
      if (ws.revoked || ws.player !== p) return; // ended while the check was running
      if (!current || current.id !== p.id) {
        send(ws, { t: 'authRequired', ...legalFlags, message: 'Your session has ended. Please log in again.' });
        revokeSocket(ws, 4001, 'session ended');
      }
    } catch (err) {
      // a database fault does not prove the session ended: keep the socket (and admit its messages, as before). A failed check still
      // counts as the last attempt, so during a fault the next check comes one interval later, not one per message.
      ws.sessionCheckedAt = Date.now();
      // a database fault does not prove the session ended: keep the socket and check again on the next interval
      wsLog.warn('session.check_failed', { connId: ws.connId, err });
    }
  }

  // The reasons the server sends with its own closes, as logged. Anything else is logged as 'other'.
  const SERVER_CLOSE_REASONS = new Set([
    'server busy', 'auth required', 'role changed while signing in; reconnect', 'invalid session',
    'email verification required', 'replaced', 'too many connections', 'slow down', 'server error', 'server restarting',
    'signed out', 'signed in elsewhere', 'account deleted', 'session ended',
  ]);

  wss.on('connection', (ws, req) => {
    lastActivityAt = Date.now();
    if (flagPoller) void flagPoller.touch(); // starts the read early; the hello waits for it (onHello)
    // counted before admission, so a socket the per-IP limit turns away is still in the close counts
    const openedAt = Date.now();
    // Every close the server starts goes through ws.close: keep its reason on the socket. Only the fixed reasons below are
    // kept; any other text is logged as 'other', so no free text reaches the log.
    const closeFromServer = ws.close.bind(ws);
    ws.close = (code, reason) => {
      // Only the close that moves an OPEN socket out of OPEN (readyState 1) is the server's. The ws library answers a close the
      // peer started by calling close with the peer's reason as a Buffer, and a close after the peer's frame arrives is not the
      // server's either. The first server reason is kept, so a later call cannot replace it.
      if (ws.readyState === 1 && typeof reason === 'string' && ws.serverCloseReason === undefined) {
        ws.serverCloseReason = SERVER_CLOSE_REASONS.has(reason) ? reason : 'other';
      }
      return closeFromServer(code, reason);
    };
    ws.once('close', (code) => {
      socketCloses.record(code);
      // One line per closed socket: its close code, how long it lasted, whether someone was signed in, and the reason the
      // server closed it (null when the peer closed it). No address, email or token.
      wsLog.info('ws.closed', {
        connId: ws.connId || null,
        code,
        ageSec: Math.round((Date.now() - openedAt) / 1000),
        signedIn: ws.wasSignedIn === true,
        serverReason: ws.serverCloseReason || null,
      });
      const bucket = lengthBucket((Date.now() - openedAt) / 1000); // null for health checks and flapping reconnects
      if (bucket) {
        analytics.track('session_len', bucket);
        analytics.track('session_hour', String(new Date(openedAt).getUTCHours()).padStart(2, '0')); // the hour the visit opened in (UTC)
      }
    });
    analytics.track('session'); // one count per socket; no address or identity is recorded
    ws.ip = clientIp(req);
    ws.cookieToken = authRoutes.readSessionToken(req);
    const open = (socketsByIp.get(ws.ip) || 0) + 1;
    socketsByIp.set(ws.ip, open);
    ws.once('close', () => {
      const n = (socketsByIp.get(ws.ip) || 1) - 1;
      if (n <= 0) socketsByIp.delete(ws.ip);
      else socketsByIp.set(ws.ip, n);
    });
    if (open > maxSocketsPerIp) return ws.close(1013, 'too many connections');
    ws.sessionCheckedAt = Date.now();
    ws.lastMsgAt = 0;
    // The timer itself costs nothing: it asks the database only when the socket was used since its last check (or, for a socket
    // nobody is using, when the long backstop is due).
    const sessionTimer = setInterval(() => {
      const since = Date.now() - ws.sessionCheckedAt;
      if (ws.lastMsgAt > ws.sessionCheckedAt || (since >= idleSessionCheckMs && siteInUse())) void checkSocketSession(ws);
    }, sessionCheckMs);
    sessionTimer.unref();
    ws.once('close', () => clearInterval(sessionTimer));
    ws.isAlive = true;
    ws.connId = crypto.randomUUID().slice(0, 8); // correlates this socket's log lines; not a secret
    ws.player = null;
    ws.msgs = 0;
    ws.rtcMsgs = 0;
    ws.queueDepth = 0;
    ws.on('pong', (data) => {
      ws.isAlive = true;
      // a latency probe answers with the id it carried; the keep-alive ping has no payload
      const tag = data && data.length ? String(data) : '';
      if (tag === 'p' + ws.probeId && ws.probeSentAt && ws.player) {
        const ms = Math.max(0, Math.min(9999, Date.now() - ws.probeSentAt));
        const q = ws.player;
        q.pingMs = Number.isFinite(q.pingMs) ? Math.round(q.pingMs * 0.6 + ms * 0.4) : ms; // smoothed: one slow packet does not look like a bad connection
        send(ws, { t: 'latency', ms: q.pingMs });
      }
    });
    ws.on('message', (raw) => {
      if (ws.revoked || ws.readyState !== 1) return; // a revoked or closing socket is not served
      let msg;
      try {
        msg = JSON.parse(raw);
      } catch {
        return;
      }
      if (!msg || typeof msg !== 'object' || typeof msg.t !== 'string') return;
      // flood guard; counters are reset every second. Voice setup messages come in bursts (several ICE candidates per
      // person at the table), so they have their own, larger allowance and do not use up the normal one.
      if (msg.t === 'rtc') { if (++ws.rtcMsgs > maxRtcPerSec) return ws.close(1008, 'slow down'); } else if (++ws.msgs > maxMsgsPerSec) return ws.close(1008, 'slow down');
      lastActivityAt = Date.now();
      if (msg.t === 'hello') {
        // One hello per socket (the client sends it once, on open). A repeated hello would re-run the session lookup and resend
        // the full welcome, so a client could flood the shared hello queue and lock other people out of signing in.
        if (ws.helloStarted) return;
        ws.helloStarted = true;
        // onHello is async (database lookup): a failure must close this socket, not crash the process with an unhandled rejection
        onHello(ws, msg).catch((e) => {
          console.error('[server] hello failed:', e.message);
          ws.close(1011, 'server error');
        });
        return;
      }
      const p = ws.player;
      if (!p || !Object.hasOwn(handlers, msg.t)) return;
      ws.lastMsgAt = Date.now();
      lastActivityAt = ws.lastMsgAt;
      const run = async () => {
        // queued behind an earlier message: the session may have ended while it waited
        if (ws.revoked || ws.readyState !== 1 || ws.player !== p) return;
        // the first message after a quiet spell is checked before it is acted on (a revoked session is closed instead of served)
        if (Date.now() - ws.sessionCheckedAt >= sessionCheckMs) {
          await checkSocketSession(ws);
          if (ws.revoked || ws.readyState !== 1 || ws.player !== p) return;
        }
        // another instance may have paused table chat or reactions: a stale switch snapshot is re-read first (at most every 5 s, one read at a time)
        if (SWITCH_CHECKED_ON.has(msg.t)) {
          await siteSwitches.refreshIfStale();
          if (ws.revoked || ws.readyState !== 1 || ws.player !== p) return; // revoked, closed or replaced while the read was pending
        }
        markActive(p, ws); // at most one analytics mark per account per day
        try {
          const before = p.room;
          const at = rooms.get(p.room);
          if (at && at.cup && CUP_FIXED.has(msg.t)) sendError(p, msg.t === 'rematch' ? 'This match is over. Your next one waits on the cup card.' : 'A cup match has its own rules: this cannot be changed.');
          else await handlers[msg.t](p, msg);
          if (PUBLIC_LIST_ON.has(msg.t) && pchat.size()) pMembersSoon(); // the public member list shows who is free and hides blocked pairs
          if (PRESENCE_ON.has(msg.t)) {
            schedulePresence(p.id);
            const at = rooms.get(p.room);
            if (at && msg.t === 'start') for (const m of humans(at)) schedulePresence(m.id);
          }
          if (RECENT_ON.has(msg.t) && p.room && (p.room !== before || (msg.t === 'join' && String(msg.code || '').trim().toUpperCase() === p.room))) trackRecent(p);
        } catch (e) {
          trackError('ws_handler');
          wsLog.error('game.handler_failed', { connId: ws.connId, type: msg.t, room: p.room || null, err: e });
          // A block or unblock that fails before its write (a name lookup, a list fetch) gets its own failure message, so the
          // profile page releases its "Saving…" lock and checks the server again, as it does for a failed write.
          if (msg.t === 'leave') send(p.ws, { t: 'error', code: 'leave_failed', message: 'Could not leave the table. Try again.' });
          else if (msg.t === 'join') sendJoinError(p, joinCode(msg), 'Something went wrong');
          else sendError(p, msg.t === 'block' ? BLOCK_SAVE_FAILED : msg.t === 'unblock' ? UNBLOCK_SAVE_FAILED : 'Something went wrong');
        }
      };
      // one message at a time per socket: a join that waits for the database must finish before the next message
      // (act, chat, leave...) is looked at, exactly as when every handler was synchronous. Bound the waiting queue too.
      enqueueSocketMessage(ws, run, maxQueuedMessages);
    });
    ws.on('close', () => {
      const p = ws.player;
      if (!p || p.ws !== ws) return;
      detachSocket(p);
    });
    ws.on('error', (err) => wsLog.warn('ws.socket_error', { connId: ws.connId, code: err && err.code, err }));
  });

  // keep-alive, rate-limit window reset, garbage collection
  const ticker = setInterval(() => {
    for (const ws of wss.clients) {
      ws.msgs = 0;
      ws.rtcMsgs = 0;
      if (ws.player && (!ws.probeSentAt || Date.now() - ws.probeSentAt >= 8000)) {
        ws.probeId = (ws.probeId || 0) + 1;
        ws.probeSentAt = Date.now();
        try { ws.ping('p' + ws.probeId); } catch { /* the socket is closing */ }
      }
      if (!ws.pingAt || Date.now() - ws.pingAt > 30000) {
        if (ws.isAlive === false) {
          ws.terminate();
          continue;
        }
        ws.isAlive = false;
        ws.pingAt = Date.now();
        ws.ping();
      }
    }
  }, 1000);
  releaseNotes.start();
  const gc = setInterval(() => {
    const now = Date.now();
    for (const room of rooms.values()) {
      const hasConnectedHuman = humans(room).some(isConnected);
      if (hasConnectedHuman) {
        room.idleSince = null;
      } else if (!room.idleSince) {
        room.idleSince = now;
      } else if (now - room.idleSince > 10 * 60 * 1000) {
        destroyRoom(room);
        continue;
      }
      // Abandoned lobbies are short lived; a stalled game gets a longer grace period.
      const idleLimit = room.status === 'lobby' ? 15 * 60 * 1000 : 60 * 60 * 1000;
      if (now - (room.lastActivity || room.createdAt || now) > idleLimit) {
        destroyRoom(room);
        continue;
      }
      // spectators who disappeared for a while are dropped
      for (const s of room.spectators.slice()) {
        const sp = players.get(s.id);
        if (!sp || (!sp.connected && now - sp.lastSeen > 5 * 60 * 1000)) {
          room.spectators.splice(room.spectators.indexOf(s), 1);
          if (sp) sp.room = null;
        }
      }
    }
    for (const p of players.values()) {
      if (!p.connected && !rooms.has(p.room) && now - p.lastSeen > 60 * 60 * 1000) {
        players.delete(p.id);
        tokens.delete(p.token);
      }
    }
  }, 60 * 1000);
  ticker.unref();
  gc.unref();

  /** One line of operational numbers for the logs (Render's log search is the free dashboard). */
  function statusLine() {
    const q = matchQueue.stats();
    let sockets = 0; for (const ws of wss.clients) if (ws.player) sockets++;
    let playing = 0; for (const r of rooms.values()) if (r.status === 'playing') playing++;
    return `[stats] rooms=${rooms.size} playing=${playing} sockets=${sockets} players=${players.size} rssMB=${Math.round(process.memoryUsage().rss / 1048576)} matches(saved=${q.saved} pending=${q.pending} failed=${q.failed} retried=${q.retried})`;
  }
  // every 5 minutes, and every minute while a match result is pending or failed (so a database problem is easy to spot in the logs)
  let statsAt = 0;
  const statsTimer = setInterval(() => {
    const q = matchQueue.stats();
    const urgent = q.pending || q.failed;
    if (Date.now() - statsAt >= (urgent ? 55000 : 299000)) { statsAt = Date.now(); (opts.log || console).log(statusLine()); }
  }, 30000);
  statsTimer.unref();

  async function close({ drainMs = 0 } = {}) {
    clearInterval(statsTimer);
    unsubscribeSiteSwitches();
    shuttingDown = true;
    const deadline = Date.now() + drainMs;
    const httpClosed = new Promise((resolve) => server.close(resolve));
    // Tables live in memory and do not survive a restart: say so, and close sockets with 1012 ("service restart") so the
    // app shows a calm message instead of a mysterious disconnect. Running games are NOT recorded as finished.
    for (const ws of wss.clients) {
      try {
        send(ws, { t: 'notice', text: 'The server is restarting for an update. Tables are not kept across a restart, so unfinished games are lost. Please start a new table in a minute.' });
        ws.close(1012, 'server restarting');
      } catch { /* already closing */ }
    }
    nightKeeper.stop();
    reminders.stop();
    notifier.close();
    clearInterval(ticker);
    clearTimeout(tablesTimer);
    for (const timer of rejoinExpiryTimers) clearTimeout(timer);
    rejoinExpiryTimers.clear();
    clearInterval(gc);
    clearInterval(purgeTimer);
    clearInterval(spoolTimer);
    if (flagPoller) flagPoller.stop();
    if (flagRetry) flagRetry.stop();
    kickFailures.stop();
    flagsStopped = true; // a read still in flight must not publish after shutdown
    unsubscribeGames();
    if (broadcastPoller) broadcastPoller.stop();
    // Running games stop here: no timer may move them on (schedule and act refuse once shuttingDown is set), so the snapshot
    // below is the final state of each table.
    for (const room of rooms.values()) clearTimeout(room.timer);
    // People who left a running game with others still playing are losses: queue them before the drain, so the drain below waits for them.
    // Unfinished games are not recorded as finished.
    try { for (const rec of buildShutdownForfeitRecords(rooms.values())) matchQueue.enqueue(rec); } catch (e) { console.error('[server] Error preparing shutdown records:', e.message); }
    // Let auth handlers finish before taking the delivery snapshot, within one shared shutdown window.
    if (drainMs) {
      const matchDrain = matchQueue.drain(drainMs);
      let timer;
      await Promise.race([
        Promise.allSettled([...activeAuthRequests]),
        new Promise((resolve) => { timer = setTimeout(resolve, drainMs); }),
      ]);
      clearTimeout(timer);
      await Promise.all([matchDrain, authRoutes.drainDeliveries(Math.max(0, deadline - Date.now()))]);
    }
    if (metered) metered.stop();
    matchQueue.close();
    await new Promise((r) => setTimeout(r, wss.clients.size ? 300 : 0)); // let the restart notice reach the sockets
    for (const ws of wss.clients) ws.terminate();
    await new Promise((resolve) => wss.close(resolve));
    await analytics.close(2000); // last counters, after the sockets are gone so their visit lengths are in: shutdown waits at most 2 s for them
    await httpClosed;
  }

  // Verify the database and run migrations BEFORE accepting anybody. Any failure rejects start(): the process must not
  // serve players on a database it cannot use (and in production it must not silently fall back to memory).
  return database.prepare().then((info) => {
    if (production && info && info.mode === 'postgres') emailSender.assertReady();
    if (info && info.mode === 'postgres') {
      matchQueue.replaySpool(); // results a previous run could not save
      if (dbRatings.liveEnabled() && dbRatings.scheduleLiveRebuild) dbRatings.scheduleLiveRebuild(); // rate the games that were played while the ratings were off
      // a result whose retries ran out (database down for a while) is tried again every 10 minutes, not only at the next start
      spoolTimer = setInterval(() => matchQueue.replaySpool(), 10 * 60 * 1000);
      spoolTimer.unref();
      // the owner's game switches: read now and every 15 seconds (lib/gameFlags.js); a change in this process is applied at once
      if (dbAdmin && dbAdmin.listGameFlags) {
        flagsStopped = false;
        // a new server lifecycle in this process starts with no snapshot: a failed first read must not leave the last one in force
        gameFlags.reset();
        guestFeatures.reset();
        siteSwitches.reset();
        communityLinks.reset();
        instagramLinks.reset();
        // resolves true when the read worked; a failure is logged and reported as false (never thrown)
        const refreshFlags = () => {
          if (flagsStopped) return Promise.resolve(true);
          const token = gameFlags.begin(); // reads are applied in the order they started
          const gToken = guestFeatures.begin();
          const sToken = siteSwitches.begin();
          const cToken = communityLinks.begin();
          // Link reads are not part of the switch read: a failed read leaves that link hidden (fail closed) and never blocks games.
          const linkRead = dbAdmin.getCommunityLink ? dbAdmin.getCommunityLink().then((v) => { if (!flagsStopped) communityLinks.apply(v, cToken); }).catch((e) => (opts.log || console).error('[links] the WhatsApp Community link could not be read (hidden until it can): ' + e.message)) : Promise.resolve();
          const igToken = instagramLinks.begin();
          const igRead = dbAdmin.getInstagramLink ? dbAdmin.getInstagramLink().then((v) => { if (!flagsStopped) instagramLinks.apply(v, igToken); }).catch((e) => (opts.log || console).error('[links] the Instagram link could not be read (hidden until it can): ' + e.message)) : Promise.resolve();
          const siteRead = dbAdmin.listSiteSwitches ? dbAdmin.listSiteSwitches().then((rows) => { if (!flagsStopped) siteSwitches.apply(rows, sToken); }) : Promise.resolve();
          const guestRead = dbAdmin.listGuestFeatures ? dbAdmin.listGuestFeatures().then((rows) => { if (!flagsStopped) guestFeatures.apply(rows, gToken); }) : Promise.resolve();
          if (dbPool.hasDatabase()) learnedWords.load().catch((e) => (opts.log || console).error('[words] accepted words could not be read (the built-in list is used): ' + e.message));
          return Promise.all([dbAdmin.listGameFlags().then((rows) => { if (!flagsStopped) gameFlags.apply(rows, token); }), guestRead, siteRead])
            .then(() => true, (e) => {
              (opts.log || console).error('[games] switches not loaded (games stay unavailable until they are): ' + e.message);
              return false;
            });
        };
        // a failed first read is retried on a short schedule; the snapshot is only marked fresh once a read has worked
        flagRetry = retryWithBackoff(refreshFlags, [30 * 1000, 60 * 1000, 2 * 60 * 1000, 4 * 60 * 1000, 5 * 60 * 1000]);
        unsubscribeGames = gameFlags.onChange(broadcastGames); // connected players get the new list at once
        // Not a plain interval: with nobody connected this process must not query Neon (it could never autosuspend). While sockets
        // are open it reads every backgroundReadMs, and the first connection after a quiet spell reads at once when the snapshot is
        // older than backgroundStaleMs. A change made in this process is applied immediately and does not wait for any of this.
        flagPoller = createIdlePoller({ run: refreshFlags, everyMs: backgroundReadMs, staleMs: backgroundStaleMs, active: siteInUse });
        flagPoller.start();
        flagsReady = flagRetry.run().then((ok) => { if (ok && flagPoller) flagPoller.markFresh(); });
        // the newest public messages come back after a restart; a failure leaves the chat empty but the server still starts
        if (dbPool.hasDatabase()) {
          publicChatReady = dbPublicChat.loadRecent(publicChatLib.KEEP)
            .then((list) => pchat.restore(list))
            .catch((e) => console.error('[public chat] could not load the stored chat: ' + e.message));
        }
      }
      // old rate-limit rows, expired sessions and used tokens: once now, then every 6 hours (best effort)
      const purge = () => dbAuth.purgeExpired().catch((e) => (opts.log || console).error('[auth] housekeeping failed: ' + e.message));
      const purgeAdmin = () => dbAdmin.purge().catch((e) => (opts.log || console).error('[admin] retention housekeeping failed: ' + e.message));
      // Retention periods (docs/ACCOUNT_DELETION_AND_RETENTION.md): resolved reports after 12 months, finished matches after 24.
      // Counts only are logged. A failed run is logged and retried by the next one (the work is in batches, each all or nothing).
      const purgeRetention = () => dbRetention && dbRetention.runRetention().then(
        (r) => { if (r.matches || r.reports.chat || r.reports.player) (opts.log || console).log(`[retention] removed ${r.matches} finished matches (${r.archivedRows} archived player totals), ${r.reports.chat} chat reports and ${r.reports.player} player reports`); },
        (e) => (opts.log || console).error('[retention] run failed, retried next time: ' + e.message),
      );
      dbAdmin.bootstrapOwner(env).then((r) => { if (r.claimed) (opts.log || console).log('[admin] owner account set from server configuration'); }, (e) => (opts.log || console).error('[admin] owner bootstrap failed: ' + e.message));
      analytics.start();
      nightKeeper.refresh();
      reminders.start();
      purge();
      purgeAdmin();
      purgeRetention();
      purgeTimer = setInterval(() => { purge(); purgeAdmin(); purgeRetention(); }, 6 * 60 * 60 * 1000);
      purgeTimer.unref();
      // queued owner broadcasts: checked once a minute, sent in batches (a restart resumes the one that was half sent)
      if (broadcastWorker) {
        // Queued sends start at once (onBroadcastQueued) and a restart resumes the one that was half sent (the kick above); this
        // timer is only a backstop for a lease that ran out, so it runs while somebody is connected and not once a minute.
        broadcastPoller = createIdlePoller({ run: kickBroadcasts, everyMs: backgroundReadMs, staleMs: backgroundStaleMs, active: siteInUse });
        broadcastPoller.start();
        kickBroadcasts(); // a broadcast that was queued or half sent when the process stopped resumes now, without waiting for a connection
      }
    }
    // no database (memory mode): there are no switches, so every game is on; with a database the switches were read above
    if (!(info && info.mode === 'postgres')) { gameFlags.apply([]); guestFeatures.apply([]); }
    if (metered) metered.start(); // both modes: the credential is fetched ahead of the first welcome, and refreshed in the background
    return Promise.all([flagsReady, publicChatReady]).then(() => new Promise((resolve) => server.listen(port, () => resolve({ server, port: server.address().port, close, database: info, matchQueue, statusLine }))));
  });
}

module.exports = { start };

if (require.main === module) {
  // the owner hears about errors by e-mail (lib/alerts.js); on the live site only
  const alerts = process.env.NODE_ENV === 'production' ? createAlerts({ sender: makeAuthEmailSender({ env: process.env }) }) : null;
  if (alerts) alerts.watch();
  start().then(
    ({ port, database, close }) => {
      // Last-resort guards. An unhandled rejection means a code path we did not anticipate has gone wrong; the process
      // may be in an inconsistent state, so we do the same thing as uncaughtException: drain pending match writes and exit
      // (the host will restart us). We use a single `crashing` flag so that a rejection storm does not spawn multiple
      // concurrent shutdown sequences, and we give slightly more drain time (5 s) than a crash (the rejection is slower to
      // surface than a thrown exception).
      let crashing = false;
      const crashShutdown = (label, reason) => {
        serverLog.error('process.crash', { reason: label, err: reason });
        if (crashing) return;
        crashing = true;
        const told = alerts ? alerts.flush('crash') : null; // at most ten seconds, while the match results are written
        close({ drainMs: 5000 }).catch(() => {}).then(() => told).then(() => process.exit(1), () => process.exit(1));
      };
      process.on('unhandledRejection', (reason) => crashShutdown('unhandled rejection', reason));
      process.on('uncaughtException',  (err)    => crashShutdown('uncaught exception',  err));
      console.log(`Tableverse running on http://localhost:${port} (${database.mode} store)`);
      serverLog.info('server.started', { port, store: database.mode });
      // Render sends SIGTERM on deploy/restart: finish pending match writes first (it waits 30 s before killing us)
      let stopping = false;
      const stop = (sig) => {
        if (stopping) return;
        stopping = true;
        console.log(`[server] ${sig}: finishing pending match writes, then exiting`);
        serverLog.info('server.stopping', { signal: sig });
        close({ drainMs: 15000 }).then(() => process.exit(0), () => process.exit(1));
      };
      process.on('SIGTERM', () => stop('SIGTERM'));
      process.on('SIGINT', () => stop('SIGINT'));
    },
    (err) => {
      serverLog.error('server.start_failed', { err });
      console.error('[server] FATAL: refusing to start:', err.message); // operators and tests read this line
      if (!alerts) process.exit(1);
      alerts.flush('crash').then(() => process.exit(1));
    }
  );
}
