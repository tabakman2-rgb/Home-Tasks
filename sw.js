// Pulse Duo v6.3.0 Turbo Service Worker — Instant Stale-While-Revalidate + Background Update Detection
const CACHE_NAME = 'pulse-duo-v6.3.0';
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

let notifiedUpdateThisSession = false;

async function notifyClients(payload) {
  try {
    const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of clients) c.postMessage(payload);
  } catch {}
}

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => Promise.all(
        CORE_ASSETS.map(url =>
          fetch(url, { cache: 'no-cache' })
            .then(res => (res && res.status === 200 ? cache.put(url, res) : null))
            .catch(() => null)
        )
      ))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
      .then(() => notifyClients({ type: 'PD_SW_ACTIVATED', version: '6.3.0' }))
  );
});

self.addEventListener('message', event => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  // Never cache live sync, FX APIs, push, or AI endpoints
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
  const forceNet = isSameOrigin && (url.searchParams.has('r') || url.searchParams.has('force'));
  const cacheKey = isNav ? './index.html' : (isSameOrigin ? (url.origin + url.pathname) : req);

  // Forced hard-refresh (?r=...) bypasses SWR and fetches fresh from network first
  if (forceNet) {
    event.respondWith(
      fetch(req, { cache: 'no-cache' })
        .then(res => {
          if (res && res.status === 200) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then(c => c.put(cacheKey, copy)).catch(() => {});
          }
          return res;
        })
        .catch(() => caches.match(cacheKey) || caches.match('./index.html'))
    );
    return;
  }

  // Instant Stale-While-Revalidate for App Shell, ES Modules, CSS & Fonts
  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const cached = (await cache.match(cacheKey)) || (isSameOrigin ? await cache.match(req, { ignoreSearch: true }) : null);

    const netPromise = fetch(req, (isNav || isAppAsset) ? { cache: 'no-cache' } : undefined)
      .then(res => {
        if (res && res.status === 200) {
          const copy = res.clone();
          if (cached && (isNav || isAppAsset) && !notifiedUpdateThisSession) {
            const oldTag = cached.headers.get('etag') || cached.headers.get('last-modified') || '';
            const newTag = res.headers.get('etag') || res.headers.get('last-modified') || '';
            if (oldTag && newTag && oldTag !== newTag) {
              notifiedUpdateThisSession = true;
              notifyClients({ type: 'PD_UPDATE_READY', file: url.pathname });
            }
          }
          cache.put(cacheKey, copy).catch(() => {});
        }
        return res;
      })
      .catch(() => null);

    if (cached) {
      event.waitUntil(netPromise);
      return cached;
    }

    const fresh = await netPromise;
    if (fresh) return fresh;
    if (isNav) {
      return (await cache.match('./index.html')) || (await cache.match('./'));
    }
    return new Response('', { status: 503, statusText: 'Offline' });
  })());
});
