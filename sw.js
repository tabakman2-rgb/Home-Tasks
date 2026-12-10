// =========================================================================
// Pulse Duo v7.9.1 — Complete Service Worker (Offline Shell + Media Guard + Push + App Badge)
// =========================================================================
const CACHE_NAME = 'pulse-duo-v7.9.1';
const MEDIA_CACHE_PREFIX = 'pulse-duo-media';

const PRECACHE_URLS = [
  './',
  './index.html',
  './manifest.json',
  './css/styles.css?v=7.5.1',
  './css/v65-polish.css?v=7.5.1',
  './js/vouchers/config.js',
  './js/vouchers/media-pipeline.js',
  './js/vouchers/queue-service.js',
  './js/vouchers/ui-modals.js',
  './js/vouchers/index.js'
];

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_URLS).catch(() => {}))
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(
      keys
        .filter((k) => k !== CACHE_NAME && !k.startsWith(MEDIA_CACHE_PREFIX))
        .map((k) => caches.delete(k))
    );
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  // Never intercept Firebase, Cloudflare Worker API, or AI providers
  if (url.origin !== self.location.origin) return;

  // Network-first for HTML navigations (always get latest index.html when online, fallback to cache offline)
  if (req.mode === 'navigate' || req.headers.get('accept')?.includes('text/html')) {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((c) => c.put(req, copy)).catch(() => {});
          }
          return res;
        })
        .catch(() => caches.match(req).then((hit) => hit || caches.match('./index.html')))
    );
    return;
  }

  // Stale-while-revalidate for local JS/CSS/icons
  event.respondWith(
    caches.match(req).then((cached) => {
      const networkFetch = fetch(req).then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((c) => c.put(req, copy)).catch(() => {});
        }
        return res;
      }).catch(() => cached);
      return cached || networkFetch;
    })
  );
});

// =========================================================================
// Unified Push & Notification Click Handlers + Safe App Badge (v7.9.1)
// =========================================================================

self.addEventListener('push', (event) => {
  if (!event.data) return;
  let payload = {};
  try { payload = event.data.json(); } catch { payload = { title: 'Pulse Duo', body: event.data.text() }; }

  const isVoucherJob = payload?.data?.kind === 'voucher_job';

  event.waitUntil((async () => {
    try {
      if (self.navigator && typeof self.navigator.setAppBadge === 'function') {
        const exactCount = Number(payload?.data?.badgeCount);
        if (Number.isFinite(exactCount) && exactCount > 0) {
          await self.navigator.setAppBadge(exactCount);
        } else if (payload?.data?.incrementBadge) {
          await self.navigator.setAppBadge();
        }
      }
    } catch {}

    if (isVoucherJob) {
      const winClients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const focused = winClients.find((c) => c.focused && c.visibilityState === 'visible');
      if (focused) {
        focused.postMessage({ type: 'PULSE_VOUCHER_PUSH', payload });
        return;
      }
    }

    await self.registration.showNotification(payload.title || 'Pulse Duo', {
      body: payload.body || '',
      tag: payload.tag || (isVoucherJob ? 'pulse-duo-voucher' : 'pulse-duo-general'),
      renotify: true,
      icon: './icon-192.png',
      badge: './icon-192.png',
      data: { url: payload.url || './', ...(payload.data || {}) }
    });
  })());
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  const targetUrl = new URL(data.url || './', self.location.origin).href;

  event.waitUntil((async () => {
    const winClients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const existing = winClients.find((c) => c.url.startsWith(self.location.origin));

    if (existing) {
      await existing.focus();
      if (data.kind === 'voucher_job') {
        existing.postMessage({ type: 'PULSE_VOUCHER_NAVIGATE', data });
        return;
      }
      if ('navigate' in existing && data.url) {
        try { await existing.navigate(targetUrl); } catch {}
      }
      return;
    }

    await self.clients.openWindow(targetUrl);
  })());
});
