/* Tells the server when something in Tableverse's own files breaks on this page, at most three times a visit (lib/pageErrors.js).
 * Only the error and its place in our files are sent: no name, nothing typed, no address of a page. */
'use strict';
(() => {
  let left = 3;
  const seen = new Set();
  // a lost connection, a sound the browser would not start and a closed dialog are not faults of the page
  const ordinary = /Failed to fetch|Load failed|NetworkError|network connection|aborted|AbortError|NotAllowedError|ResizeObserver loop/i;
  const ours = (s) => String(s || '').split(location.origin).join('');
  function report(error, message, file, row) {
    const text = String((error && error.message) || message || ''), name = (error && error.name) || '';
    const stack = String((error && error.stack) || ''), from = String(file || '') + stack;
    if (!left || !text || ordinary.test(name + ' ' + text) || !from.includes(location.origin + '/') || /-extension:\/\//.test(from) || seen.has(text)) return;
    const token = (/(?:^|; )ct_csrf=([^;]+)/.exec(document.cookie) || [])[1];
    if (!token) return;
    left -= 1; seen.add(text);
    const ua = navigator.userAgent, browser = (/(Firefox|Edg|OPR|Chrome|Version)\/(\d+)/.exec(ua) || ['Browser'])[0].replace('Version', 'Safari') + (/Mobile|Android/.test(ua) ? ' phone' : '');
    fetch('/api/page-error', { method: 'POST', credentials: 'same-origin', keepalive: true, headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': decodeURIComponent(token) },
      body: JSON.stringify({ message: `${name ? name + ': ' : ''}${ours(text)}`.slice(0, 200), at: file ? `${ours(file).split('?')[0]}:${row || 0}` : '', stack: ours(stack).slice(0, 800), browser }) }).catch(() => {});
  }
  window.addEventListener('error', (e) => { if (e.message) report(e.error, e.message, e.filename, e.lineno); });
  window.addEventListener('unhandledrejection', (e) => report(e.reason instanceof Error ? e.reason : null, String(e.reason)));
})();
