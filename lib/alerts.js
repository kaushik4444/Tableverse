'use strict';
/**
 * Tells the owner by e-mail when something breaks. Every error line of the server (and every error a player's page reports,
 * lib/pageErrors.js) is counted; one mail lists them, a minute after the first and then at most every six hours, however many there are.
 * The mail holds the redacted log lines only. Off without a mail provider or an address (ALERT_EMAIL, else ADMIN_OWNER_EMAIL).
 * That the whole site is down is noticed from outside: .github/workflows/site-check.yml.
 */
const { redactText } = require('./log');
const EVERY_MS = 6 * 60 * 60 * 1000, WAIT_MS = 60 * 1000, MAX_KINDS = 20;
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/** One log line as a short sentence, or '' when it is not an error (or is about these mails, which must not cause the next one). */
function sentence(line) {
  let text = String(line);
  if (text.includes('(alert)')) return '';
  if (text.startsWith('{')) {
    try {
      const e = JSON.parse(text);
      if (e.level && e.level !== 'error') return '';
      if (e.event === 'db.pool_error') return ''; // an idle connection the database closed, as Neon does when it goes to sleep; a real outage fails the queries
      text = [e.component, e.event, e.reason, (e.err && e.err.message) || e.message, e.at].filter(Boolean).join(': ');
    } catch { /* not JSON after all */ }
  }
  // no links: a page's report can come from anybody, and nobody should be led somewhere by this mail
  return redactText(text.split('\n')[0]).replace(/\b[a-z]+:\/\/\S+/gi, '[address]').replace(/\s+/g, ' ').trim().slice(0, 240);
}

function createAlerts({ env = process.env, sender, now = Date.now, everyMs = EVERY_MS, waitMs = WAIT_MS }) {
  const to = String(env.ALERT_EMAIL || env.ADMIN_OWNER_EMAIL || '').trim();
  if (!sender || !sender.enabled || !/^[^\s@,]+@[^\s@,]+$/.test(to)) return null;
  let kinds = new Map(), more = 0, timer = null, lastAt = -Infinity;

  /** Sends what has been counted. Never throws. The key lets the provider drop a second mail of the same six hours, also after a restart. */
  async function flush(why = 'errors') {
    clearTimeout(timer); timer = null;
    if (!kinds.size) return false;
    const list = [...kinds.values()].sort((a, b) => b.n - a.n), rest = more;
    kinds = new Map(); more = 0; lastAt = now();
    const total = list.reduce((n, k) => n + k.n, 0) + rest;
    const subject = why === 'crash' ? 'Tableverse stopped and is starting again' : `Tableverse: ${total} ${total === 1 ? 'error' : 'errors'}`;
    const intro = why === 'crash' ? 'The server met an error it could not handle and restarted. Running games ended.' : 'Something went wrong on the server or on a player’s page.';
    const outro = `${rest ? `And ${rest} more of other kinds. ` : ''}Details: admin console, Logs. The next mail comes in six hours at the earliest.`;
    const text = `${intro}\n\n${list.map((k) => `${k.n} × ${k.text}`).join('\n')}\n\n${outro}`;
    const html = `<p>${esc(intro)}</p><ul>${list.map((k) => `<li>${k.n} × ${esc(k.text)}</li>`).join('')}</ul><p>${esc(outro)}</p>`;
    try { await sender.sendAlert({ to, subject, html, text, idempotencyKey: `alert:${why}:${Math.floor(now() / everyMs)}` }); return true; } catch { return false; }
  }

  function note(line) {
    const text = sentence(line);
    if (!text) return;
    const key = text.replace(/[0-9a-f-]{8,}|\d+/gi, '#');
    const k = kinds.get(key);
    if (k) k.n += 1; else if (kinds.size < MAX_KINDS) kinds.set(key, { text, n: 1 }); else more += 1;
    if (!timer) { timer = setTimeout(flush, Math.max(waitMs, lastAt + everyMs - now())); if (timer.unref) timer.unref(); }
  }

  /** Reads along with everything written as an error. */
  function watch(out = console) {
    const write = out.error.bind(out);
    out.error = (...a) => { write(...a); try { note(a.map((x) => (x instanceof Error ? x.message : String(x))).join(' ')); } catch { /* logging goes on */ } };
  }
  return { note, flush, watch, stop() { clearTimeout(timer); timer = null; } };
}

module.exports = { createAlerts, sentence };
