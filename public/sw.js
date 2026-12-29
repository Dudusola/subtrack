// Cache only public app assets. Never cache API, calendar, or token-bearing URLs.
const CACHE = 'subtrack-v7';
const ASSETS = ['/', '/app.js', '/core.js', '/demo.js', '/styles.css', '/tokens.css', '/manifest.webmanifest', '/icon.svg', '/icon-180.png', '/icon-192.png', '/icon-512.png', '/privacy.html'];
self.addEventListener('install', (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(
  caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith('subtrack-') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())
));
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.search || !ASSETS.includes(url.pathname)) return;
  e.respondWith((async () => {
    try {
      const res = await fetch(e.request);
      if (res.ok) {
        const cache = await caches.open(CACHE);
        await cache.put(e.request, res.clone()).catch(() => {});
      }
      return res;
    } catch {
      return await caches.match(e.request) || Response.error();
    }
  })());
});
