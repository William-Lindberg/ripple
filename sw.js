/* Ripple's service worker: lets people install the site as an app and read the last edition offline.
   News must be fresh, so pages and data are always fetched from the network first; the saved copy is only
   used when there is no connection or a very slow one. The font and map library (lib/) never change, so they come from
   the saved copy. */
const CACHE = 'ripple-v18';
const SLOW = 4000; // after this many milliseconds on a bad connection, the saved copy is shown
const SHELL = ['./', './index.html', './manifest.webmanifest', './icons/icon-192.png',
  './lib/inter-latin.woff2', './lib/d3.min.js', './lib/topojson.min.js', './lib/zones.json',
  './data/news.json', './data/countries.json', './data/site.json', './data/world-110m.json', './data/laws.json', './data/elections.json'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'no-cache' })))).catch(() => {}).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  e.respondWith((async () => {
    const hit = await caches.match(req);
    if (hit && new URL(req.url).pathname.includes('/lib/')) return hit;
    // a page is always asked for again: the browser would otherwise keep its own copy for ten minutes
    const net = fetch(req.mode === 'navigate' ? new Request(req, { cache: 'no-cache' }) : req).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {}); }
      return res;
    });
    if (!hit) return net.catch(async () => (req.mode === 'navigate' && await caches.match('./index.html')) || Response.error());
    return Promise.race([net, new Promise((r) => setTimeout(() => r(hit), SLOW))]).catch(() => hit);
  })());
});
