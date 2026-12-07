// Pulse Duo v7.7.1
const CACHE_NAME = 'pulse-duo-v7.7.1';
const MEDIA_CACHE_PREFIX = 'pulse-duo-media';
const CORE_REQUIRED_ASSETS = [
  './index.html',
  './manifest.json',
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
  './js/v76-preinit.js',
  './js/v65-hardening.js',
  './js/v70-turbo-core.js',
  './js/v72-parallel-backend.js',
  './js/v74-calendar-turbo.js',
  './js/v75-web-push.js',
  './js/v76-voice-whisper.js',
  './js/v77-calendar-voice.js',
  './js/v65-boot.js'
];
const OPTIONAL_ASSETS = [
  './js/lazy-vouchers-vision.js',
  './js/v72-batch-vouchers.js',
  './js/lazy-day-studio.js',
  './js/img-compress-worker.js',
  './apple-touch-icon.png',
  './icon-192.png',
  './icon-512.png'
];
const ALL_PRECACHE = [...CORE_REQUIRED_ASSETS, ...OPTIONAL_ASSETS];
const REQUIRED_SET = new Set(CORE_REQUIRED_ASSETS);
const inFlightNetMap = new Map();
let lastSwUpdateCheckTs = 0;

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

async function pruneMediaCacheLRU(maxEntries = 80) {
  try {
    const keys = await caches.keys();
    for (const k of keys) {
      if (!k.startsWith(MEDIA_CACHE_PREFIX)) continue;
      const mc = await caches.open(k);
      const reqs = await mc.keys();
      if (reqs.length > maxEntries) {
        const excess = reqs.length - maxEntries;
        for (let i = 0; i < excess; i++) {
          await mc.delete(reqs[i]);
        }
      }
    }
  } catch {}
}

async function triggerRealSwUpdateCheck() {
  const now = Date.now();
  if ((now - lastSwUpdateCheckTs) < 60000) return;
  lastSwUpdateCheckTs = now;
  try {
    if (self.registration && !self.registration.installing && !self.registration.waiting) {
      await self.registration.update();
    }
  } catch {}
}

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => Promise.all(
        ALL_PRECACHE.map(async asset => {
          const isRequired = REQUIRED_SET.has(asset);
          const u = new URL(asset, self.location.href);
          const k = canonicalUrlFor(u);
          try {
            const res = await fetch(k, { cache: 'reload' });
            if (res && res.status === 200) {
              await putCanonical(cache, k, res);
            } else if (isRequired) {
              throw new Error(`Required asset HTTP ${res ? res.status : 'ERR'}: ${asset}`);
            }
          } catch (err) {
            if (isRequired) throw err;
          }
        })
      ))
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE_NAME && !k.startsWith(MEDIA_CACHE_PREFIX)).map(k => caches.delete(k))))
      .then(async () => {
        try {
          if (self.registration.navigationPreload) {
            await self.registration.navigationPreload.disable();
          }
        } catch {}
      })
      .then(() => self.clients.claim())
      .then(() => notifyClients({ type: 'PD_SW_ACTIVATED', version: '7.7.1' }))
  );
});

self.addEventListener('message', event => {
  if (!event.data) return;
  if (event.data.type === 'SKIP_WAITING') {
    event.waitUntil(self.skipWaiting());
  } else if (event.data.type === 'PRUNE_MEDIA_CACHE') {
    const cap = Number(event.data.maxEntries) || 80;
    event.waitUntil(pruneMediaCacheLRU(Math.max(20, Math.min(200, cap))));
  }
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (
    url.hostname.includes('firebaseio.com') ||
    url.hostname.includes('firebasedatabase.app') ||
    url.hostname.includes('frankfurter.dev') ||
    url.hostname.includes('er-api.com') ||
    url.hostname.includes('ntfy.sh') ||
    url.hostname.includes('generativelanguage.googleapis.com') ||
    url.hostname.includes('api.groq.com') ||
    url.hostname.includes('openrouter.ai') ||
    url.hostname.endsWith('.workers.dev')
  ) {
    return;
  }

  const isSameOrigin = url.origin === self.location.origin;
  const isFont = url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com';
  if (!isSameOrigin && !isFont) return;
  if (isSameOrigin && /\/sw\.js$/i.test(url.pathname)) return;

  const isNav = isSameOrigin && req.mode === 'navigate';
  const isAppAsset = isSameOrigin && /\.(?:html|js|css|json)$/i.test(url.pathname);
  const reqVer = url.searchParams.get('v') || '';
  const versionMismatch = Boolean(isAppAsset && reqVer && !['7.7.1', '7.7.0', '7.6.2', '7.6.1', '7.6.0', '7.5.1', '6.4.0'].includes(reqVer));
  const forceNet = isSameOrigin && (url.searchParams.has('r') || url.searchParams.has('force') || versionMismatch);
  const indexCanonical = canonicalUrlFor(new URL('./index.html', self.location.href));
  const cacheKey = isNav ? indexCanonical : (isSameOrigin ? canonicalUrlFor(url) : req);
  const netTarget = isNav ? indexCanonical : (isAppAsset ? canonicalUrlFor(url) : req);

  if (forceNet) {
    event.respondWith(
      fetch(netTarget, { cache: 'reload' })
        .then(async res => {
          if (res && res.status === 200) {
            const cache = await caches.open(CACHE_NAME);
            await putCanonical(cache, cacheKey, res);
          }
          return res;
        })
        .catch(async () => (await caches.match(cacheKey)) || (await caches.match(indexCanonical)) || new Response('', { status: 503, statusText: 'Offline' }))
    );
    return;
  }

  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const cached = (await cache.match(cacheKey)) || (isSameOrigin ? await cache.match(req, { ignoreSearch: true }) : null);
    const cachedForCompare = cached ? cached.clone() : null;
    const netKey = typeof netTarget === 'string' ? netTarget : req.url;
    let netPromise = inFlightNetMap.get(netKey);
    if (!netPromise) {
      netPromise = (async () => {
        try {
          const res = await fetch(netTarget, (isNav || isAppAsset) ? { cache: 'reload' } : undefined);
          if (res && res.status === 200) {
            let realChange = false;
            if (cachedForCompare && (isNav || isAppAsset)) {
              const oldTag = normTag(cachedForCompare);
              const newTag = normTag(res);
              if (!oldTag || !newTag || oldTag !== newTag) {
                realChange = await isTextContentDifferent(cachedForCompare, res);
              }
            }
            await putCanonical(cache, cacheKey, res);
            if (realChange) {
              triggerRealSwUpdateCheck();
            }
          }
          return res;
        } catch {
          return null;
        } finally {
          inFlightNetMap.delete(netKey);
        }
      })();
      inFlightNetMap.set(netKey, netPromise);
    }
    if (cached) {
      event.waitUntil(netPromise);
      return cached;
    }
    const fresh = await netPromise;
    if (fresh) return fresh.clone();
    if (isNav) {
      return (await cache.match(indexCanonical)) || (await cache.match('./')) || new Response('', { status: 503, statusText: 'Offline' });
    }
    return new Response('', { status: 503, statusText: 'Offline' });
  })());
});

// Native iOS & Desktop Web Push Handlers (Vouchers + Urgent Calendar Reminders)
self.addEventListener('push', event => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    try { data = { title: 'Pulse Duo', body: event.data ? event.data.text() : '' }; } catch {}
  }
  const title = String(data.title || 'Pulse Duo ⚡');
  const options = {
    body: String(data.body || ''),
    icon: './icon-192.png',
    badge: './icon-192.png',
    tag: String(data.tag || 'pulse-duo-alert'),
    renotify: true,
    dir: 'rtl',
    lang: 'he',
    data: { url: String(data.url || './?tab=vouchers&filter=expiring') }
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const relUrl = event.notification?.data?.url || './?tab=vouchers&filter=expiring';
  const targetUrl = new URL(relUrl, self.location.href).href;
  event.waitUntil((async () => {
    const allClients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of allClients) {
      if (client.url.startsWith(self.location.origin)) {
        try { client.postMessage({ type: 'PD_PUSH_NAV', url: targetUrl }); } catch {}
        if ('focus' in client) return client.focus();
      }
    }
    if (self.clients.openWindow) return self.clients.openWindow(targetUrl);
  })());
});
