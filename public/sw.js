/* Caches the scorecard so it opens without a connection after the first visit. */
const CACHE = 'ct-scorecard-v2';
const FILES = ['/scorecard.html', '/scorecard.js', '/scorecard.css', '/style.css', '/icon.svg'];
self.addEventListener('install', (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting())));
// older cache versions are removed, so they do not pile up
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || !FILES.includes(url.pathname)) return;
  // network first so updates arrive; fall back to the cache when offline
  // only a good answer replaces the cached copy (an error page during a deploy must not)
  e.respondWith(fetch(e.request).then((res) => { if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); } return res; }).catch(() => caches.open(CACHE).then((c) => c.match(e.request))));
});
