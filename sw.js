// =========================================================================
// Pulse Duo v8.1.14 — Network-First (1.8s Timeout) Service Worker + Media Guard + Unified Push
// =========================================================================
const SW_VERSION = '8.1.14';
const CACHE_NAME = 'pulse-duo-v8.1.14';
const MEDIA_CACHE_PREFIX = 'pulse-duo-media';
const NET_FIRST_TIMEOUT_MS = 1800;

const CORE_ASSETS = [
  './index.html',
  './manifest.json',
  './apple-touch-icon.png',
  './icon-192.png',
  './icon-512.png',
  './css/styles.css',
  './css/v65-polish.css',
  './js/constants.js',
  './js/calendar.js',
  './js/engines.js',
  './js/nlp-ai.js',
  './js/views.js',
  './js/sheets.js',
  './js/app.js',
  './js/v65-preinit.js',
  './js/v65-hardening.js',
  './js/v65-boot.js',
  './js/v70-turbo-core.js',
  './js/v72-parallel-backend.js',
  './js/v72-batch-vouchers.js',
  './js/v74-calendar-turbo.js',
  './js/v75-web-push.js',
  './js/v76-preinit.js',
  './js/v76-voice-whisper.js',
  './js/v77-calendar-voice.js',
  './js/lazy-vouchers-vision.js',
  './js/lazy-day-studio.js',
  './js/img-compress-worker.js',
  './js/vouchers/config.js',
  './js/vouchers/barcode-gen.js',
  './js/vouchers/media-pipeline.js',
  './js/vouchers/queue-service.js',
  './js/vouchers/ui-modals.js',
  './js/vouchers/wallet-view.js',
  './js/vouchers/index.js',
  './js/itinerary/boot-tile.js',
  './js/spareeat/boot-pill.js',
  './js/spareeat/oracle.js',
  './js/spareeat/api.js',
  './js/spareeat/ui-modals.js',
  './js/spareeat/ui-radar.js'
];

async function notifyClients(payload) {
  try {
    const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of clients) c.postMessage(payload);
  } catch {}
}

function canonicalUrlFor(urlObj) {
  if (urlObj.pathname.endsWith('/')) {
    return urlObj.origin + urlObj.pathname + 'index.html';
  }
  return urlObj.origin + urlObj.pathname;
}

async function putCanonical(cache, key, res) {
  try {
    await cache.put(key, res.clone());
    if (key.endsWith('/index.html')) {
      const dirKey = key.slice(0, -'index.html'.length);
      await cache.put(dirKey, res.clone());
    }
  } catch {}
}

function fetchWithTimeout(input, init = {}, ms = NET_FIRST_TIMEOUT_MS) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  return fetch(input, { ...init, signal: ctrl.signal }).finally(() => clearTimeout(timer));
}

const PRECACHE_CONCURRENCY = 6;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(async (cache) => {
        // v8.1.14 Fix #5: Bounded concurrency (6 at a time) avoids saturating iOS Safari connection pool on weak cellular
        let cursor = 0;
        const worker = async () => {
          while (cursor < CORE_ASSETS.length) {
            const asset = CORE_ASSETS[cursor++];
            try {
              const u = new URL(asset, self.location.href);
              const k = canonicalUrlFor(u);
              const res = await fetchWithTimeout(k, { cache: 'no-cache' }, 4500);
              if (res && res.status === 200) {
                await putCanonical(cache, k, res);
              }
            } catch {}
          }
        };
        await Promise.all(Array.from({ length: Math.min(PRECACHE_CONCURRENCY, CORE_ASSETS.length) }, worker));
      })
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys
          .filter((k) => k !== CACHE_NAME && !k.startsWith(MEDIA_CACHE_PREFIX))
          .map((k) => caches.delete(k))
      ))
      .then(() => self.clients.claim())
      .then(() => notifyClients({ type: 'PD_SW_ACTIVATED', version: SW_VERSION }))
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (
    url.hostname.includes('firebaseio.com') ||
    url.hostname.includes('workers.dev') ||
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

  const isNav = isSameOrigin && (req.mode === 'navigate' || req.headers.get('accept')?.includes('text/html'));
  const isAppAsset = isSameOrigin && /\.(?:html|js|css|json)$/i.test(url.pathname);
  const indexCanonical = canonicalUrlFor(new URL('./index.html', self.location.href));
  const cacheKey = isNav ? indexCanonical : (isSameOrigin ? canonicalUrlFor(url) : req);
  const netTarget = isNav ? indexCanonical : (isAppAsset ? canonicalUrlFor(url) : req);

  // NETWORK-FIRST (with 1.8s fast timeout) for HTML navigations & JS/CSS app code:
  // Always serves the newest version on Launch #1 when online, and falls back instantly to cache offline/slow!
  if (isNav || isAppAsset) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      const timeoutMs = isNav ? 2200 : NET_FIRST_TIMEOUT_MS;
      try {
        const fresh = await fetchWithTimeout(netTarget, { cache: 'no-cache' }, timeoutMs);
        if (fresh && fresh.status === 200) {
          event.waitUntil(putCanonical(cache, cacheKey, fresh.clone()));
          return fresh;
        }
      } catch {}

      const cached = (await cache.match(cacheKey)) || (await cache.match(req, { ignoreSearch: true }));
      if (cached) return cached;
      if (isNav) {
        return (await cache.match(indexCanonical)) || (await cache.match('./')) || new Response('Offline', { status: 503 });
      }
      return new Response('', { status: 503, statusText: 'Offline' });
    })());
    return;
  }

  // Cache-first for static icons & Google Fonts (instant 0ms)
  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(cacheKey);
    if (cached) return cached;
    try {
      const fresh = await fetch(req);
      if (fresh && fresh.status === 200) {
        event.waitUntil(cache.put(cacheKey, fresh.clone()).catch(() => {}));
      }
      return fresh;
    } catch {
      return new Response('', { status: 503, statusText: 'Offline' });
    }
  })());
});

// =========================================================================
// Unified Push & Notification Click Handlers + Safe iOS App Badge (v8.1.14)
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
  const baseScope = (self.registration && self.registration.scope) || self.location.href;
  const targetUrl = new URL(data.url || './', baseScope).href;

  event.waitUntil((async () => {
    const winClients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const existing =
      winClients.find((c) => c.url.startsWith(baseScope)) ||
      winClients.find((c) => c.url.startsWith(self.location.origin));

    if (existing) {
      await existing.focus();
      if (data.kind === 'voucher_job') {
        existing.postMessage({ type: 'PULSE_VOUCHER_NAVIGATE', data });
        return;
      }
      if (data.kind === 'spareeat_alert') {
        existing.postMessage({ type: 'PULSE_SPAREEAT_NAVIGATE', data });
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
