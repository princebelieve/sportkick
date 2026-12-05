const cacheName = 'spotkick-shell-v57';
const shell = ['/', '/football-3d.html', '/football-3d.mjs', '/game-audio.mjs', '/friendly-match.mjs', '/practice.mjs', '/assets/audio/entrance.mp3', '/assets/audio/crowd.mp3', '/assets/audio/kick.mp3', '/assets/audio/goal.mp3', '/assets/audio/save.mp3', '/assets/audio/miss.mp3', '/assets/audio/whistle.mp3', '/football-scene.mjs', '/football-motion.mjs', '/stadium-3d.mjs', '/penalty-3d.mjs', '/landscape.mjs', '/vendor/babylon.js', '/kick-geometry.mjs',
  '/assets/WhatsApp%20Image%202026-12-03%20at%2012.43.12%20AM.jpeg', '/assets/wide-stadium.png', '/assets/spotkick-match-athlete.glb', '/assets/stadium-supporters.jpg', '/assets/football-kit-weave.jpg', '/athlete-model.mjs', '/vendor/babylon-loaders.js', '/assets/shooter-motion.webp', '/assets/keeper-motion.webp', '/assets/football.webp'];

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
  if (event.request.method !== 'GET' || url.origin !== self.location.origin || (!shell.includes(url.pathname) && url.pathname !== '/play')) return;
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
    const cached = await cache.match(url.pathname === '/play' ? '/football-3d.html' : url.pathname);
    if (url.pathname === '/play' && cached?.redirected) {
      return new Response(cached.body, { headers: cached.headers, status: cached.status });
    }
    return cached ?? fetch(event.request);
  })());
});
