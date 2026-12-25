'use strict';
const crypto = require('node:crypto');
/**
 * Table voice chat: the server never touches audio. Players talk to each other directly (WebRTC, one connection per
 * pair); the server only keeps the list of who is in voice at each table and relays the small setup messages
 * (offer, answer, ICE candidate) between two people at the same table. Pure functions, so they are tested without sockets.
 */
const MAX_VOICE = 8; // every pair is a direct connection, so the table size is capped
const DEFAULT_STUN = ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302', 'stun:stun.cloudflare.com:3478']; // several, so one being blocked or down does not stop voice
const MAX_SIGNAL_BYTES = 12000; // an SDP offer for one audio line is about 1.5 KB; this leaves a wide margin
const KINDS = new Set(['offer', 'answer', 'ice']);

const voiceOf = (room) => room.voice || (room.voice = new Map());
/** True only for a current seated human at this table (not a bot, not a spectator, not someone the host removed). */
const isSeatedHuman = (room, id) => room.members.some((m) => m.id === id && !m.bot);

/**
 * Who is in voice, as one viewer should see it. `hidden(id)` leaves someone out (a blocked pair, see server.js): a hidden
 * person is not offered to the viewer, so the browser closes its connection to them and does not open one.
 */
function voiceList(room, hidden = () => false, viewerId = null) {
  return [...voiceOf(room)]
    .filter(([id]) => id === viewerId || !hidden(id))
    .map(([id, v]) => ({ id, muted: !!v.muted, deaf: !!v.deaf }));
}

/**
 * Join, leave, or change mute or speaker. Only seated humans can talk. `deaf` is the speaker switch: a player who has silenced
 * the table is shown as not hearing it, so others can see that too. Returns { ok, changed } or { ok: false, error }.
 */
function setVoice(room, playerId, on, muted = false, deaf = false) {
  const member = room.members.find((m) => m.id === playerId && !m.bot);
  if (!member) return { ok: false, error: 'Take a seat to talk' };
  const map = voiceOf(room);
  if (!on) return { ok: true, changed: map.delete(playerId) };
  if (!map.has(playerId) && map.size >= MAX_VOICE) return { ok: false, error: `Voice is full (${MAX_VOICE} people)` };
  const before = map.get(playerId);
  map.set(playerId, { muted: !!muted, deaf: !!deaf });
  return { ok: true, changed: !before || before.muted !== !!muted || before.deaf !== !!deaf };
}

/** Remove someone (they left the table or lost their connection). True when the list changed. */
function dropVoice(room, playerId) {
  return room.voice ? room.voice.delete(playerId) : false;
}

/** Keep only what the browsers need; anything else (or anything too large) is dropped. */
function cleanSignal(data) {
  if (!data || typeof data !== 'object' || !KINDS.has(data.kind)) return null;
  if (data.kind === 'ice') {
    const c = data.candidate;
    if (c === null) return { kind: 'ice', candidate: null }; // end of candidates
    if (!c || typeof c !== 'object' || typeof c.candidate !== 'string') return null;
    const out = { kind: 'ice', candidate: { candidate: c.candidate } };
    if (typeof c.sdpMid === 'string') out.candidate.sdpMid = c.sdpMid;
    if (Number.isInteger(c.sdpMLineIndex)) out.candidate.sdpMLineIndex = c.sdpMLineIndex;
    return JSON.stringify(out).length <= MAX_SIGNAL_BYTES ? out : null;
  }
  if (typeof data.sdp !== 'string' || data.sdp.length > MAX_SIGNAL_BYTES) return null;
  // an offer may ask for an ICE restart (new TURN logins on a live call): the flag is kept, nothing else is
  if (data.kind === 'offer' && data.restart === true) return { kind: 'offer', sdp: data.sdp, restart: true };
  return { kind: data.kind, sdp: data.sdp };
}

/**
 * Pass a setup message from one person in voice to another. `deliver(toId, message)` does the sending.
 * Both people must be in voice at the same table.
 */
function relay(room, fromId, toId, data, deliver) {
  const map = voiceOf(room);
  if (typeof toId !== 'string' || toId === fromId) return { ok: false, error: 'Bad voice target' };
  // Both ends must be current seated humans at this table, not just entries left in the voice map (a kicked or left player may still be there).
  if (!isSeatedHuman(room, fromId) || !isSeatedHuman(room, toId)) return { ok: false, error: 'Not in voice' };
  if (!map.has(fromId) || !map.has(toId)) return { ok: false, error: 'Not in voice' };
  const clean = cleanSignal(data);
  if (!clean) return { ok: false, error: 'Bad voice message' };
  deliver(toId, { t: 'rtc', from: fromId, data: clean });
  return { ok: true };
}

/** Table voice is off unless VOICE_ENABLED is exactly "true" (fail closed: an unset or odd value keeps it off). */
function voiceEnabled(env) { return env.VOICE_ENABLED === 'true'; }

const TURN_TTL_DEFAULT = 3600; // one hour is ample for a voice session; a reconnect asks for a fresh welcome
const TURN_TTL_MIN = 300;
const TURN_TTL_MAX = 86400;

/**
 * A short-lived TURN login for one player, in the common TURN REST scheme: username "<expiry unix seconds>:<player id>",
 * credential base64(HMAC-SHA1(shared secret, username)). The TURN server checks the same HMAC and the expiry, so a leaked
 * credential stops working on its own, and the shared secret never leaves the server.
 */
function turnRestCredential(secret, playerId, { now = Date.now(), ttlSeconds = TURN_TTL_DEFAULT } = {}) {
  const ttl = Math.min(TURN_TTL_MAX, Math.max(TURN_TTL_MIN, Math.floor(Number(ttlSeconds) || TURN_TTL_DEFAULT)));
  const expiresAt = Math.floor(now / 1000) + ttl;
  const username = `${expiresAt}:${playerId}`;
  const credential = crypto.createHmac('sha1', secret).update(username).digest('base64');
  return { username, credential, expiresAt };
}

const MAX_TURN_URLS = 8;
const net = require('node:net');
const HOST_LABEL_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i;
/**
 * A valid turn: or turns: URL: scheme, a host (a DNS name whose labels are 1-63 letters, digits and dashes and do not start or end
 * with a dash; an IPv4 address; or an IPv6 address in brackets), an optional port 1-65535, an optional ?transport=udp|tcp.
 * No credentials ('@'), no path, no spaces.
 */
const validTurnUrl = (u) => {
  if (typeof u !== 'string' || /[\s\u0000-\u001f\u007f]/.test(u)) return false; // no spaces, line breaks or control characters anywhere
  const sch = /^turns?:/i.exec(u); // the scheme may be any case
  if (!sch) return false;
  const m = /^([^?]*)(?:\?transport=(?:udp|tcp))?$/.exec(u.slice(sch[0].length)); // the query key must be exactly "transport"
  if (!m) return false;
  let host = m[1];
  if (host.startsWith('[')) {
    const end = host.indexOf(']');
    if (end < 0) return false;
    const rest = host.slice(end + 1);
    if (rest && !/^:\d{1,5}$/.test(rest)) return false;
    if (rest && !(Number(rest.slice(1)) >= 1 && Number(rest.slice(1)) <= 65535)) return false;
    return net.isIPv6(host.slice(1, end));
  }
  const pm = /^(.*?)(?::(\d{1,5}))?$/.exec(host);
  if (!pm) return false;
  host = pm[1];
  if (pm[2] !== undefined && !(Number(pm[2]) >= 1 && Number(pm[2]) <= 65535)) return false;
  if (!host || host.length > 253) return false;
  if (/^[0-9.]+$/.test(host)) return net.isIPv4(host); // all digits and dots must be a real IPv4 address
  return host.split('.').every((l) => HOST_LABEL_RE.test(l));
};

/**
 * The TURN endpoints from the environment: { urls, error }.
 *  - TURN_URLS is a JSON array of URLs, e.g. ["turn:a.example:80","turn:a.example:80?transport=tcp","turns:a.example:443?transport=tcp"].
 *    When it is set it is the only source: a value that is not a JSON array of valid URLs is an error, and there are no
 *    TURN endpoints at all (nothing falls back to TURN_URL), so a typo never produces a half-working or different setup.
 *  - TURN_URL (the older setting) is one URL, or several separated by commas.
 * Anything that is not a valid turn: or turns: URL is an error. The error text never repeats the value.
 */
function turnUrls(env = process.env) {
  const raw = env.TURN_URLS !== undefined && String(env.TURN_URLS).trim() !== '' ? { src: 'TURN_URLS', value: String(env.TURN_URLS) }
    : env.TURN_URL !== undefined && String(env.TURN_URL).trim() !== '' ? { src: 'TURN_URL', value: String(env.TURN_URL) } : null;
  if (!raw) return { urls: [], error: null };
  let list;
  if (raw.src === 'TURN_URLS') {
    try { list = JSON.parse(raw.value); } catch { return { urls: [], error: 'TURN_URLS is not valid JSON' }; }
    if (!Array.isArray(list) || !list.length) return { urls: [], error: 'TURN_URLS must be a non-empty JSON array of strings' };
  } else list = raw.value.split(',').map((x) => x.trim()).filter(Boolean);
  if (list.length > MAX_TURN_URLS) return { urls: [], error: `${raw.src} has more than ${MAX_TURN_URLS} URLs` };
  const bad = list.findIndex((u) => !validTurnUrl(u));
  if (bad >= 0) return { urls: [], error: `${raw.src} entry ${bad + 1} is not a valid turn: or turns: URL` };
  return { urls: [...new Set(list)], error: null };
}
const turnConfigured = (env = process.env) => turnUrls(env).urls.length > 0;

/**
 * Relay-only mode (iceTransportPolicy "relay") is for testing TURN: audio then has to go through the relay or not at all.
 * It is set by the server (VOICE_RELAY_ONLY=true), never by a browser, and is honoured only outside production, or on a
 * deployment that says it is staging (APP_ENV=staging). On the live site the setting is ignored.
 */
function relayOnly(env = process.env) {
  const asked = env.VOICE_RELAY_ONLY === 'true';
  const allowed = env.APP_ENV !== 'production' && (env.NODE_ENV !== 'production' || env.APP_ENV === 'staging');
  return { on: asked && allowed, ignored: asked && !allowed };
}

/** Metered is meant to be used when either of its settings is present (even if the other is missing: that is a broken setup, not "no Metered"). */
const meteredIntended = (env, metered) => Boolean(metered || env.METERED_APP_NAME || env.METERED_SECRET_KEY || env.METERED_API_KEY);

/** True when ICE_SERVERS holds at least one usable entry (without a login): the list is then sent exactly as given, with no TURN login added. */
function usesGivenList(env) {
  if (!env.ICE_SERVERS) return false;
  try {
    const parsed = JSON.parse(env.ICE_SERVERS);
    return Array.isArray(parsed) && parsed.every((s) => s && (typeof s.urls === 'string' || Array.isArray(s.urls))) && parsed.some((s) => !hasLogin(s));
  } catch { return false; }
}
/** True for a list entry that carries a login: a TURN login must never come from a static setting. */
const hasLogin = (s) => Boolean(s && (s.username !== undefined || s.credential !== undefined));

/**
 * ICE servers sent to browsers: STUN by default, plus TURN when configured (needed on strict networks).
 *
 * A TURN entry exists only when a login can be made for the named player right now:
 *  1. Metered (lib/meteredTurn.js), when it is set up. While it has no usable login (start-up, a failure, quota, a half-set-up
 *     configuration) there is NO TURN entry: voice has STUN only until Metered works.
 *  2. TURN_SHARED_SECRET: a per-player, time-limited login (see turnRestCredential) for a TURN server that uses that scheme.
 * There is no static login: TURN_USERNAME and TURN_CREDENTIAL are ignored, and so is any entry of ICE_SERVERS that carries a
 * username or credential (a STUN-only ICE_SERVERS list is still used as given). Nothing here is ever sent without a named player.
 */
function iceServers(env = process.env, { playerId = null, now = Date.now(), metered = null } = {}) {
  if (env.ICE_SERVERS) {
    try {
      const parsed = JSON.parse(env.ICE_SERVERS);
      if (Array.isArray(parsed) && parsed.every((s) => s && (typeof s.urls === 'string' || Array.isArray(s.urls)))) {
        const clean = parsed.filter((s) => !hasLogin(s));
        if (clean.length) return clean;
      }
    } catch { /* fall through to the defaults */ }
  }
  const out = [{ urls: env.STUN_URL || DEFAULT_STUN }];
  const { urls } = turnUrls(env);
  if (!urls.length || !playerId) return out; // not configured or malformed, or nobody named: STUN only
  const turnUrl = urls.length === 1 ? urls[0] : urls;
  if (meteredIntended(env, metered)) {
    const c = metered ? metered.snapshot() : null;
    if (c) out.push({ urls: turnUrl, username: c.username, credential: c.password });
  } else if (env.TURN_SHARED_SECRET) {
    const c = turnRestCredential(env.TURN_SHARED_SECRET, playerId, { now, ttlSeconds: env.TURN_TTL_SECONDS });
    out.push({ urls: turnUrl, username: c.username, credential: c.credential });
  }
  return out;
}

/** True only for a seated human who is in voice at their table: the only people who are given TURN logins or may ask again. */
function mayHaveTurn(room, playerId) {
  return Boolean(room && isSeatedHuman(room, playerId) && room.voice && room.voice.has(playerId));
}

/**
 * When the time-limited TURN logins in an ICE list stop working, as epoch milliseconds (the earliest one), or null when the
 * list has none. Only the per-player logins made here expire: a static list (ICE_SERVERS, or a static TURN pair) never does,
 * whatever its usernames look like, so nothing is read from it.
 */
function iceExpiresAt(list, env = process.env, metered = null) {
  if (usesGivenList(env)) return null; // a custom list is used as given: nothing in it expires
  if (metered && turnConfigured(env)) {
    const c = metered.snapshot();
    if (c && Array.isArray(list) && list.some((s) => s && s.username === c.username)) return c.expiresAt;
  }
  if (!env.TURN_SHARED_SECRET) return null;
  let earliest = null;
  for (const s of Array.isArray(list) ? list : []) {
    const m = s && typeof s.username === 'string' ? /^(\d+):/.exec(s.username) : null;
    if (!m) continue;
    const at = Number(m[1]) * 1000;
    if (earliest === null || at < earliest) earliest = at;
  }
  return earliest;
}

module.exports = { turnUrls, turnConfigured, validTurnUrl, relayOnly, mayHaveTurn, MAX_TURN_URLS, DEFAULT_STUN, MAX_VOICE, MAX_SIGNAL_BYTES, voiceList, setVoice, dropVoice, isSeatedHuman, cleanSignal, relay, iceServers, turnRestCredential, iceExpiresAt, voiceEnabled };
