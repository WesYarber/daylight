// Lightweight PWA Service Worker for Daylight
// Keeps live API, SSE, and camera streams strictly network-only so data is never stale.
const CACHE_NAME = 'daylight-shell-v2';

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      cache.addAll(['/manifest.webmanifest', '/apple-touch-icon.png', '/icon-192.png', '/icon-512.png']).catch(() => {})
    )
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);

  // Never intercept API, SSE, cameras, or cross-origin radar/tile requests
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api/')) {
    return;
  }

  // Always fetch navigations fresh (no-store) so iOS Safari/PWAs never serve a stale index.html
  if (request.mode === 'navigate' || url.pathname === '/' || url.pathname === '/index.html') {
    event.respondWith(
      fetch(new Request(request, { cache: 'no-store' })).catch(() => caches.match(request))
    );
    return;
  }

  // Network-first for static assets; never cache HTML error/fallback responses under /assets/
  event.respondWith(
    fetch(request)
      .then((response) => {
        const ct = (response.headers.get('content-type') || '').toLowerCase();
        const isHtml = ct.includes('text/html');
        if (
          response.ok &&
          !isHtml &&
          (url.pathname.startsWith('/assets/') || url.pathname.endsWith('.png'))
        ) {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)).catch(() => {});
        }
        return response;
      })
      .catch(() => caches.match(request))
  );
});
