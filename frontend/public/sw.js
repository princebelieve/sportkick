const cacheName = 'spotkick-shell-v24';
const shell = ['/', '/practice.mjs', '/football-scene.mjs', '/kick-geometry.mjs',
  '/assets/WhatsApp%20Image%202026-12-03%20at%2012.43.12%20AM.jpeg', '/assets/wide-stadium.png', '/assets/shooter-motion.webp', '/assets/keeper-motion.webp', '/assets/football.webp'];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(shell)));
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith('spotkick-shell-') && key !== cacheName).map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin || !shell.includes(url.pathname)) return;
  event.respondWith((async () => {
    const cache = await caches.open(cacheName);
    return await cache.match(url.pathname) ?? fetch(event.request);
  })());
});
