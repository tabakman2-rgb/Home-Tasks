// =========================================================================
// Pulse Duo v7.9.3 — Complete Turbo SWR Service Worker + Media Guard + Unified Push & App Badge
// =========================================================================
const SW_VERSION = '7.9.3';
const CACHE_NAME = 'pulse-duo-v7.9.3';
const MEDIA_CACHE_PREFIX = 'pulse-duo-media';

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
  './js/vouchers/media-pipeline.js',
  './js/vouchers/queue-service.js',
  './js/vouchers/ui-modals.js',
  './js/vouchers/index.js'
];

let notifiedUpdateThisSession = false;
let atomicRefreshPromise = null;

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

function normTag(res) {
  if (!res) return '';
  const et = (res.headers.get('etag') || '').replace(/^W\//i, '').trim();
  if (et) return et;
  return (res.headers.get('last-modified') || '').trim();
}

async function isTextContentDifferent(cachedRes, freshRes) {
  try {
    const [oldTxt, newTxt] = await Promise.all([
      cachedRes.clone().text(),
      freshRes.clone().text()
    ]);
    return oldTxt !== newTxt;
  } catch {
    return false;
  }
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

async function refreshAllCoreAssets(cache, alreadyConfirmedChange = false) {
  if (atomicRefreshPromise) return atomicRefreshPromise;
  atomicRefreshPromise = (async () => {
    try {
      let anyRealChange = Boolean(alreadyConfirmedChange);
      await Promise.all(
        CORE_ASSETS.map(async (asset) => {
          try {
            const u = new URL(asset, self.location.href);
            const k = canonicalUrlFor(u);
            const res = await fetch(k, { cache: 'no-cache' });
            if (res && res.status === 200) {
              if (!anyRealChange && /\.(?:html|js|css|json)$/i.test(u.pathname)) {
                const prev = await cache.match(k);
                if (prev && await isTextContentDifferent(prev, res)) {
                  anyRealChange = true;
                }
              }
              await putCanonical(cache, k, res);
            }
          } catch {}
        })
      );
      if (anyRealChange && !notifiedUpdateThisSession) {
        notifiedUpdateThisSession = true;
        await notifyClients({ type: 'PD_UPDATE_READY', version: SW_VERSION });
      }
    } finally {
      atomicRefreshPromise = null;
    }
  })();
  return atomicRefreshPromise;
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => Promise.all(
        CORE_ASSETS.map(async (asset) => {
          try {
            const u = new URL(asset, self.location.href);
            const k = canonicalUrlFor(u);
            const res = await fetch(k, { cache: 'no-cache' });
            if (res && res.status === 200) {
              await putCanonical(cache, k, res);
            }
          } catch {}
        })
      ))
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

  const isNav = isSameOrigin && req.mode === 'navigate';
  const isAppAsset = isSameOrigin && /\.(?:html|js|css|json)$/i.test(url.pathname);
  const forceNet = isSameOrigin && (url.searchParams.has('r') || url.searchParams.has('force'));

  const indexCanonical = canonicalUrlFor(new URL('./index.html', self.location.href));
  const cacheKey = isNav ? indexCanonical : (isSameOrigin ? canonicalUrlFor(url) : req);
  const netTarget = isNav ? indexCanonical : (isAppAsset ? canonicalUrlFor(url) : req);

  if (forceNet) {
    event.respondWith(
      fetch(netTarget, { cache: 'no-cache' })
        .then(async (res) => {
          if (res && res.status === 200) {
            const cache = await caches.open(CACHE_NAME);
            await putCanonical(cache, cacheKey, res);
          }
          return res;
        })
        .catch(() => caches.match(cacheKey) || caches.match(indexCanonical))
    );
    return;
  }

  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const cached = (await cache.match(cacheKey)) || (isSameOrigin ? await cache.match(req, { ignoreSearch: true }) : null);

    const netPromise = fetch(netTarget, (isNav || isAppAsset) ? { cache: 'no-cache' } : undefined)
      .then(async (res) => {
        if (res && res.status === 200) {
          let realChange = false;
          if (cached && (isNav || isAppAsset)) {
            const oldTag = normTag(cached);
            const newTag = normTag(res);
            if (!oldTag || !newTag || oldTag !== newTag) {
              realChange = await isTextContentDifferent(cached, res);
            }
          }
          await putCanonical(cache, cacheKey, res);
          if (realChange && !notifiedUpdateThisSession) {
            await refreshAllCoreAssets(cache, true);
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
      return (await cache.match(indexCanonical)) || (await cache.match('./'));
    }
    return new Response('', { status: 503, statusText: 'Offline' });
  })());
});

// =========================================================================
// Unified Push & Notification Click Handlers + Safe iOS App Badge (v7.9.3)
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
  // Fix #1: Resolve relative URLs against registration.scope (keeps /Home-Tasks/ on GitHub Pages AND / on Cloudflare!)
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
      if ('navigate' in existing && data.url) {
        try { await existing.navigate(targetUrl); } catch {}
      }
      return;
    }

    await self.clients.openWindow(targetUrl);
  })());
});
