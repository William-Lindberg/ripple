/* Ripple's service worker: lets people install the site as an app and read the last edition offline.
   News must be fresh, so pages and data are always fetched from the network first; the saved copy is only
   used when there is no connection. Files from other sites (the 3D globe library) are left to the browser. */
const CACHE = 'ripple-v2';
const SHELL = ['./', './index.html', './globe.js', './manifest.webmanifest', './icons/icon-192.png',
  './data/news.json', './data/countries.json', './data/site.json', './data/world-110m.json'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).catch(() => {}).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  e.respondWith(
    fetch(req).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {}); }
      return res;
    }).catch(() => caches.match(req).then((hit) => hit || (req.mode === 'navigate' ? caches.match('./index.html') : Response.error())))
  );
});
