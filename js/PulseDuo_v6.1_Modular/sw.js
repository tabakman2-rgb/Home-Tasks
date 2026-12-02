// Pulse Duo v6.2.3 Modular Service Worker — Network-First (no-cache for app shell & modules) + Full Modular Offline Fallback
const CACHE_NAME = 'pulse-duo-v6.2.3';
const CORE_ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './apple-touch-icon.png',
  './icon-192.png',
  './icon-512.png',
  './css/styles.css',
  './js/constants.js',
  './js/calendar.js',
  './js/engines.js',
  './js/nlp-ai.js',
  './js/views.js',
  './js/sheets.js',
  './js/app.js'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => cache.addAll(CORE_ASSETS).catch(() => {}))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  // Never cache live sync, FX APIs, push, or AI endpoints (Groq, Gemini, OpenRouter)
  if (
    url.hostname.includes('firebaseio.com') ||
    url.hostname.includes('frankfurter.dev') ||
    url.hostname.includes('er-api.com') ||
    url.hostname.includes('ntfy.sh') ||
    url.hostname.includes('generativelanguage.googleapis.com') ||
    url.hostname.includes('api.groq.com') ||
    url.hostname.includes('openrouter.ai')
  ) {
    return;
  }

  const isSameOrigin = url.origin === self.location.origin;
  const isFont = url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com';
  if (!isSameOrigin && !isFont) return;

  const isNav = isSameOrigin && req.mode === 'navigate';
  const isAppAsset = isSameOrigin && /\.(?:html|js|css|json)$/i.test(url.pathname);
  const netFetch = (isNav || isAppAsset) ? fetch(req, { cache: 'no-cache' }) : fetch(req);

  event.respondWith(
    netFetch
      .then(res => {
        if (res && res.status === 200) {
          const copy = res.clone();
          const cacheKey = isNav ? './index.html' : (isSameOrigin ? (url.origin + url.pathname) : req);
          caches.open(CACHE_NAME).then(c => c.put(cacheKey, copy)).catch(() => {});
        }
        return res;
      })
      .catch(async () => {
        const cached = await caches.match(req, { ignoreSearch: isSameOrigin });
        if (cached) return cached;
        if (req.mode === 'navigate') {
          return (await caches.match('./index.html')) || (await caches.match('./'));
        }
        return new Response('', { status: 503, statusText: 'Offline' });
      })
  );
});
