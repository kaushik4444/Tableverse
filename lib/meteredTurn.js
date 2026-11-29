'use strict';
/**
 * TURN logins from Metered's official REST API. When both keys are configured, try the secret-key endpoint first:
 *    - METERED_SECRET_KEY: POST https://<app>.metered.live/api/v1/turn/credential?secretKey=... creates a short-lived login.
 *    - If that request fails or returns an unusable answer, fall back to METERED_API_KEY:
 *      GET https://<app>.metered.live/api/v1/turn/credentials?apiKey=... returns existing, long-lived TURN logins.
 *      These remain valid until deleted in Metered, so they are less safe to hand to browsers than short-lived ones.
 *    - If only one key is configured, use that key's endpoint directly.
 *
 *  - The key stays on the server. It is sent only to Metered, never logged, never put in a welcome message or an error.
 *  - Lifetime and rotation follow Metered's guidance: a 48-hour credential, replaced every 24 hours. The replacement is fetched
 *    at that point and is used only after its propagation time has passed. Old credentials are left to expire (Metered's
 *    expiry is a hard cutoff; nothing is deleted early). Short lifetimes (TURN_TTL_SECONDS, at least 15 minutes) rotate half-way through, and
 *    10 minutes before expiry, whichever comes first.
 *  - A new credential takes up to 2 minutes to start working, so credentials are created ahead of use.
 *  - Retries are bounded: failures back off exponentially from RETRY_BASE_MS up to RETRY_MAX_MS, and a refusal that looks like
 *    quota or access trouble (HTTP 402, 403, 429) waits QUOTA_RETRY_MS. Nothing retries in a tight loop.
 *  - status() says what voice can rely on: 'ready' (a usable login), 'pending' (first login or propagation in progress),
 *    'unavailable' (no usable login and the last request failed) or 'quota' (the last refusal looked like quota or access).
 *    Callers use it to tell players, never to block voice.
 *  - Without METERED_APP_NAME, a key (METERED_SECRET_KEY or METERED_API_KEY) and a TURN endpoint (TURN_URLS or TURN_URL), nothing here runs (see fromEnv).
 */
const PROPAGATION_MS = 2 * 60 * 1000;
const REFRESH_LEAD_MS = 10 * 60 * 1000;
const ROTATE_AFTER_MS = 24 * 60 * 60 * 1000; // replace a 48-hour credential every 24 hours (Metered's recommendation)
const EXPIRY_MARGIN_MS = 60 * 1000; // never hand out a credential in its last minute
const RETRY_BASE_MS = 30 * 1000;
const RETRY_MAX_MS = 15 * 60 * 1000;
const QUOTA_RETRY_MS = 60 * 60 * 1000;
const QUOTA_STATUSES = [402, 403, 429];
const TICK_MS = 60 * 1000;
const TTL_MIN = 15 * 60;
const TTL_MAX = 48 * 60 * 60; // Metered's recommended lifetime; a longer one is not asked for
const DEFAULT_TTL = TTL_MAX;
const APP_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i; // a plain Metered app name: it becomes part of a host name

function createMeteredTurn({
  appName, secretKey, apiKey, ttlSeconds = DEFAULT_TTL, fetchImpl = globalThis.fetch, now = () => Date.now(), timeoutMs = 5000,
  log = console, onReady = () => {}, onChange = () => {}, setTimer = setTimeout,
} = {}) {
  if (!APP_RE.test(String(appName || ''))) throw new Error('METERED_APP_NAME must be the app name only (letters, digits and dashes)');
  // Prefer the short-lived secret-key endpoint, but retain the API key for automatic fallback.
  const secret = String(secretKey || '').trim();
  const api = String(apiKey || '').trim();
  const useSecret = Boolean(secret);
  const useApi = Boolean(api);
  if (!useSecret && !useApi) throw new Error('METERED_SECRET_KEY or METERED_API_KEY is required');
  const ttl = Math.min(TTL_MAX, Math.max(TTL_MIN, Math.floor(Number(ttlSeconds) || DEFAULT_TTL)));
  const base = `https://${appName}.metered.live/api/v1/turn`;

  let current = null; // { username, password, readyAt, rotateAt, expiresAt }
  let next = null; // fetched, waiting for its propagation time
  let inflight = null;
  let retryAt = 0;
  let timer = null;
  let failures = 0; // consecutive failed requests
  let quotaHit = false; // the last failure was a refusal that looks like quota or access trouble
  const stats = { fetched: 0, failed: 0, lastFailureAt: null, lastStatus: null, lastFailureKind: null };

  /** When to ask for the replacement: 24 h after issue, but never later than 10 min before expiry, and never before half the lifetime. */
  /** Never later than the point where the replacement can still be usable before this one's margin ends (request tick + propagation). */
  const rotationPoint = (issuedAt, expiresAt) => {
    const planned = Math.max(
      issuedAt + (expiresAt - issuedAt) / 2,
      Math.min(issuedAt + ROTATE_AFTER_MS, expiresAt - REFRESH_LEAD_MS),
    );
    const latestSafe = expiresAt - EXPIRY_MARGIN_MS - PROPAGATION_MS - TICK_MS;
    return Math.max(issuedAt + TICK_MS, Math.min(planned, latestSafe));
  };

  const usable = (t) => Boolean(current && t >= current.readyAt && t < current.expiresAt - EXPIRY_MARGIN_MS);
  function statusAt(t) {
    if (usable(t)) return 'ready';
    if (failures > 0) return quotaHit ? 'quota' : 'unavailable';
    if (current) return 'unavailable'; // the old login has run out and the new one is not usable yet
    return 'pending';
  }
  let lastStatus = statusAt(now());
  /** Reports a status change once (the server pushes fresh settings to players when it changes). */
  function noteStatus() {
    const s = statusAt(now());
    if (s !== lastStatus) { lastStatus = s; try { onChange(s); } catch { /* a listener must not break TURN */ } }
    return s;
  }

  /** One request to Metered. The URL (it carries the key) is never logged; only the kind of failure is. */
  async function fetchOnce() {
    try {
      // Try the preferred short-lived credential endpoint first. Any HTTP, network, timeout,
      // JSON, or shape failure falls through to the API-key list endpoint when it is configured.
      const request = async (mode) => {
        const key = mode === 'secret' ? secret : api;
        const url = mode === 'secret'
          ? `${base}/credential?secretKey=${encodeURIComponent(key)}`
          : `${base}/credentials?apiKey=${encodeURIComponent(key)}`;
        const ctl = new AbortController();
        const requestTimer = setTimeout(() => ctl.abort(), timeoutMs);
        try {
          const r = await fetchImpl(url, {
            method: mode === 'secret' ? 'POST' : 'GET',
            headers: mode === 'secret' ? { 'Content-Type': 'application/json', Accept: 'application/json' } : { Accept: 'application/json' },
            ...(mode === 'secret' ? { body: JSON.stringify({ expiryInSeconds: ttl, label: 'tableverse-voice' }) } : {}),
            signal: ctl.signal,
          });
          stats.lastStatus = r.status;
          if (!r.ok) throw Object.assign(new Error(`Metered answered HTTP ${r.status}`), { status: r.status });
          const body = await r.json();
          const credential = mode === 'secret' ? body : Array.isArray(body) ? normaliseList(body) : null;
          if (!credential || typeof credential.username !== 'string' || typeof credential.password !== 'string' || !credential.username || !credential.password) {
            throw Object.assign(new Error('Metered answer did not contain a credential'), { badAnswer: true });
          }
          return credential;
        } finally {
          clearTimeout(requestTimer);
        }
      };
      let j;
      let secretFailure = null;
      if (useSecret) {
        try { j = await request('secret'); }
        catch (err) {
          secretFailure = err;
          if (!useApi) throw err;
          if (log && log.warn) {
            const kind = err && err.status ? `HTTP ${err.status}` : err && err.name === 'AbortError' ? 'timeout' : err && err.badAnswer ? 'bad answer' : 'network error';
            log.warn(`[turn] Metered secret-key request failed (${kind}); trying API-key fallback`);
          }
        }
      }
      if (!j && useApi) j = await request('api');
      if (!j) throw secretFailure || new Error('Metered did not return a credential');
      const issuedAt = now();
      // The provider's own expiry is what counts: it is never rounded up. A list entry has none, and a missing or unusable value
      // falls back to the requested lifetime (for a static login that is the local window before it is re-read).
      const granted = Number(j.expiryInSeconds);
      const lifetime = Number.isFinite(granted) && granted > 0 ? Math.min(TTL_MAX, granted) : ttl;
      const expiresAt = issuedAt + lifetime * 1000;
      next = {
        username: j.username,
        password: j.password,
        readyAt: issuedAt + PROPAGATION_MS,
        rotateAt: rotationPoint(issuedAt, expiresAt),
        expiresAt,
      };
      stats.fetched++;
      failures = 0;
      quotaHit = false;
      retryAt = 0;
      // tell the server as soon as the new credential is usable, so connected players get it without waiting for a poll
      // whichever comes first (this timer or a poll) promotes the credential and tells the server exactly once
      setTimer(() => { promote(now()); noteStatus(); }, PROPAGATION_MS + 50).unref?.();
      noteStatus();
      return true;
    } catch (err) {
      stats.failed++;
      failures++;
      quotaHit = false; // classify this failure on its own: an earlier refusal must not colour a later outage
      stats.lastFailureAt = new Date(now()).toISOString();
      let delay = Math.min(RETRY_MAX_MS, RETRY_BASE_MS * 2 ** Math.min(failures - 1, 10));
      let kind = 'network error';
      if (err && err.status) {
        kind = `HTTP ${err.status}`;
        if (QUOTA_STATUSES.includes(err.status)) { delay = QUOTA_RETRY_MS; quotaHit = true; kind = `HTTP ${err.status} (quota or access; waiting an hour)`; }
      } else if (err && err.name === 'AbortError') kind = 'timeout';
      else if (err && err.badAnswer) kind = 'bad answer';
      stats.lastFailureKind = kind;
      retryAt = now() + delay;
      // only the kind of failure is logged: a network error can echo the request URL, and that URL carries the secret
      if (log && log.warn) log.warn(`[turn] Metered credential request failed (${kind}); next try in ${Math.round(delay / 1000)}s`);
      noteStatus();
      return false;
    }
  }

  /** Starts one request unless one is running or the back-off has not passed (force skips the back-off only). Never throws. */
  function refresh({ force = false } = {}) {
    if (inflight) return inflight;
    if (!force && now() < retryAt) return Promise.resolve(false);
    inflight = fetchOnce().catch(() => false).finally(() => { inflight = null; });
    return inflight;
  }

  /** Moves a fetched credential into place once it has propagated, and tells the server. Returns true when one was moved. */
  function promote(t) {
    if (next && t >= next.readyAt) {
      current = next; next = null;
      try { onReady(); } catch { /* a listener must not break TURN */ }
      return true;
    }
    return false;
  }

  /** Keeps the pipeline moving: asks for a new credential when the current one is near expiry (or missing), no sooner than the back-off allows. */
  function tick() {
    const t = now();
    promote(t);
    const expiring = !current || t >= current.rotateAt;
    if (expiring && !next && !inflight) void refresh();
    noteStatus();
  }

  /**
   * The credential to hand out right now, or null while none is usable (propagating, expired, or Metered unavailable).
   * Never waits for the network: a missing or expiring credential starts a refresh in the background.
   */
  function snapshot() {
    tick();
    const t = now();
    if (!usable(t)) return null;
    return { username: current.username, password: current.password, expiresAt: current.expiresAt };
  }

  /** 'ready' | 'pending' | 'unavailable'. */
  function status() {
    tick();
    return statusAt(now());
  }

  /** Fetches the first credential now and keeps the refresh timer running. */
  function start() {
    if (timer) return;
    void refresh();
    timer = setInterval(tick, TICK_MS);
    if (timer.unref) timer.unref();
  }

  function stop() {
    if (timer) clearInterval(timer);
    timer = null;
  }

  return {
    snapshot, status, start, stop, refresh,
    stats: () => ({ ...stats, consecutiveFailures: failures, status: statusAt(now()), ready: Boolean(current), pending: Boolean(next) }),
  };
}

/** From the API-key answer: the first entry that carries a login (username and credential), in the shape the secret-key answer uses. */
function normaliseList(list) {
  const entry = list.find((s) => s && typeof s.username === 'string' && typeof s.credential === 'string' && s.username && s.credential);
  return entry ? { username: entry.username, password: entry.credential } : null;
}

/** A client for this server's environment, or null when Metered is not configured (the default). */
function fromEnv(env = process.env, opts = {}) {
  // TURN endpoints come from TURN_URLS or TURN_URL (see voiceRelay.turnUrls); without a valid one there is nothing to log in to
  if (!env.METERED_APP_NAME || !require('./voiceRelay').turnConfigured(env)) return null;
  // Pass both keys so createMeteredTurn can fall back if the preferred secret-key endpoint fails.
  const secretKey = String(env.METERED_SECRET_KEY || '').trim();
  const apiKey = String(env.METERED_API_KEY || '').trim();
  if (secretKey || apiKey) return createMeteredTurn({ appName: env.METERED_APP_NAME, secretKey, apiKey, ttlSeconds: env.TURN_TTL_SECONDS, ...opts });
  return null;
}

module.exports = { createMeteredTurn, fromEnv, PROPAGATION_MS, REFRESH_LEAD_MS, ROTATE_AFTER_MS, EXPIRY_MARGIN_MS, RETRY_BASE_MS, RETRY_MAX_MS, QUOTA_RETRY_MS, DEFAULT_TTL, TTL_MAX };
