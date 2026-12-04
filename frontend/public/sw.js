const cacheName = 'spotkick-shell-v45';
const shell = ['/', '/game-audio.mjs', '/friendly-match.mjs', '/practice.mjs', '/assets/audio/entrance.mp3', '/assets/audio/crowd.mp3', '/assets/audio/kick.mp3', '/assets/audio/goal.mp3', '/assets/audio/save.mp3', '/assets/audio/miss.mp3', '/assets/audio/whistle.mp3', '/football-scene.mjs', '/football-motion.mjs', '/kick-geometry.mjs',
  '/assets/WhatsApp%20Image%202026-12-03%20at%2012.43.12%20AM.jpeg', '/assets/wide-stadium.png', '/assets/shooter-motion.webp', '/assets/keeper-motion.webp', '/assets/football.webp'];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(shell)).then(() => self.skipWaiting()));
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
    if (event.request.mode === 'navigate' || event.request.destination === 'script') {
      try {
        const response = await fetch(event.request, { cache: 'no-cache' });
        if (response.ok || response.status < 500) return response;
      } catch {
        // The installed shell can still start without a connection.
      }
    }
    return await cache.match(url.pathname) ?? fetch(event.request);
  })());
});
