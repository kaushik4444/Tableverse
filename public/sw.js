/* Caches the scorecard so it opens without a connection after the first visit, and shows notifications (lib/notifier.js) while Tableverse is closed. */
const CACHE = 'ct-scorecard-v3';
const FILES = ['/scorecard.html', '/scorecard.js', '/scorecard.css', '/style.css', '/onebox.css', '/palette.js', '/icon.svg', '/fonts/jost.woff2'];
self.addEventListener('install', (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting())));
// older cache versions are removed, so they do not pile up
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || !FILES.includes(url.pathname)) return;
  // network first so updates arrive; fall back to the cache when offline
  // only a good answer replaces the cached copy (an error page during a deploy must not)
  // the scorecard's address may carry a query (?game=…): the cached copy is found without it
  e.respondWith(fetch(e.request).then((res) => { if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); } return res; }).catch(() => caches.open(CACHE).then((c) => c.match(e.request, { ignoreSearch: true }))));
});

// The browser asks that every push shows something, so a page in front of the player gets a quiet one that goes away at once.
const looking = () => self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((all) => all.some((c) => c.visibilityState === 'visible' && c.focused));
self.addEventListener('push', (e) => {
  let m = {};
  try { m = e.data.json(); } catch { /* shown with the words below */ }
  const tag = String(m.tag || 'tableverse');
  e.waitUntil(looking().then(async (watching) => {
    const here = watching && m.test !== true; // a test from Settings is meant to be seen
    await self.registration.showNotification(String(m.title || 'Tableverse'), { body: String(m.body || 'Something is waiting for you.'), tag, icon: '/icon-192.png', badge: '/icon-192.png', silent: here, data: { url: String(m.url || '/') } });
    if (here) for (const n of await self.registration.getNotifications({ tag })) n.close();
  }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const raw = (e.notification.data && e.notification.data.url) || '/';
  const url = new URL(raw, location.origin), to = url.origin === location.origin ? url : new URL('/', location.origin); // never away from Tableverse
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((all) => {
    const open = all.find((c) => new URL(c.url).pathname === '/');
    if (!open) return self.clients.openWindow(to.href);
    open.postMessage({ t: 'open', hash: to.hash });
    return open.focus();
  }));
});
