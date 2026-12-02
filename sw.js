// Pulse Duo v6.4.0 Turbo Service Worker — Stale-While-Revalidate + Atomic Bundle Refresh
const CACHE_NAME = 'pulse-duo-v6.4.0';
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
let atomicRefreshPromise = null;

async function notifyClients(payload) {
  try {
    const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of clients) c.postMessage(payload);
  } catch {}
}

function normalizedKeyFor(urlObj) {
  if (urlObj.pathname.endsWith('/') || urlObj.pathname.endsWith('/index.html')) return './index.html';
  return urlObj.origin + urlObj.pathname;
}

async function refreshAllCoreAssets(cache) {
  if (atomicRefreshPromise) return atomicRefreshPromise;
  atomicRefreshPromise = (async () => {
    try {
      const results = await Promise.all(
        CORE_ASSETS.map(async asset => {
          try {
            const res = await fetch(asset, { cache: 'no-cache' });
            if (res && res.status === 200) {
              const u = new URL(asset, self.location.href);
              const k = asset === './' ? './' : normalizedKeyFor(u);
              await cache.put(k, res.clone());
              if (asset === './index.html') await cache.put('./', res.clone());
              return true;
            }
          } catch {}
          return false;
        })
      );
      if (results.some(Boolean) && !notifiedUpdateThisSession) {
        notifiedUpdateThisSession = true;
        await notifyClients({ type: 'PD_UPDATE_READY', version: '6.4.0' });
      }
    } finally {
      atomicRefreshPromise = null;
    }
  })();
  return atomicRefreshPromise;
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
      .then(() => notifyClients({ type: 'PD_SW_ACTIVATED', version: '6.4.0' }))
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

  // Instant Stale-While-Revalidate + Atomic Bundle Refresh on ETag Change
  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const cached = (await cache.match(cacheKey)) || (isSameOrigin ? await cache.match(req, { ignoreSearch: true }) : null);

    const netPromise = fetch(req, (isNav || isAppAsset) ? { cache: 'no-cache' } : undefined)
      .then(res => {
        if (res && res.status === 200) {
          const copy = res.clone();
          const oldTag = cached ? (cached.headers.get('etag') || cached.headers.get('last-modified') || '') : '';
          const newTag = res.headers.get('etag') || res.headers.get('last-modified') || '';
          cache.put(cacheKey, copy).catch(() => {});
          if (cached && (isNav || isAppAsset) && oldTag && newTag && oldTag !== newTag && !notifiedUpdateThisSession) {
            return refreshAllCoreAssets(cache).then(() => res);
          }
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
