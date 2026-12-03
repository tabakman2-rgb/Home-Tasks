// Pulse Duo v6.8.5 Turbo Service Worker — Strict Waiting-Lifecycle & Content-Verified SWR
const CACHE_NAME = 'pulse-duo-v6.8.5';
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
  './js/v65-boot.js'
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
      // If a newer Service Worker is already installing or waiting, let its official waiting lifecycle notify the client
      if (self.registration && (self.registration.installing || self.registration.waiting)) {
        return;
      }
      let anyRealChange = Boolean(alreadyConfirmedChange);
      let okCount = 0;
      await Promise.all(
        CORE_ASSETS.map(async asset => {
          try {
            const u = new URL(asset, self.location.href);
            const k = canonicalUrlFor(u);
            const res = await fetch(k, { cache: 'no-cache' });
            if (res && res.status === 200) {
              okCount++;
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
      if (self.registration && (self.registration.installing || self.registration.waiting)) {
        return;
      }
      // Only notify after ALL core assets finished downloading cleanly
      if (anyRealChange && okCount >= CORE_ASSETS.length - 3 && !notifiedUpdateThisSession) {
        notifiedUpdateThisSession = true;
        await notifyClients({ type: 'PD_UPDATE_READY', version: '6.8.5', ready: true });
      }
    } finally {
      atomicRefreshPromise = null;
    }
  })();
  return atomicRefreshPromise;
}

// Install: download ALL core assets into the new versioned cache, then PAUSE in 'waiting'
// (do NOT call skipWaiting() automatically — user's click on "רענן עכשיו" triggers SKIP_WAITING cleanly!)
self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => Promise.all(
        CORE_ASSETS.map(async asset => {
          const isCritical = /\.(?:html|js|css|json)$/i.test(asset);
          const u = new URL(asset, self.location.href);
          const k = canonicalUrlFor(u);
          try {
            const res = await fetch(k, { cache: 'no-cache' });
            if (res && res.status === 200) {
              await putCanonical(cache, k, res);
            } else if (isCritical) {
              throw new Error(`Critical asset HTTP ${res ? res.status : 'ERR'}: ${asset}`);
            }
          } catch (err) {
            if (isCritical) throw err;
          }
        })
      ))
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE_NAME && !k.startsWith('pulse-duo-media')).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
      .then(() => notifyClients({ type: 'PD_SW_ACTIVATED', version: '6.8.5' }))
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

  // Never serve sw.js itself from cache so update checks always see the latest GitHub commit
  if (isSameOrigin && /\/sw\.js$/i.test(url.pathname)) return;

  const isNav = isSameOrigin && req.mode === 'navigate';
  const isAppAsset = isSameOrigin && /\.(?:html|js|css|json)$/i.test(url.pathname);
  const forceNet = isSameOrigin && (url.searchParams.has('r') || url.searchParams.has('force'));

  const indexCanonical = canonicalUrlFor(new URL('./index.html', self.location.href));
  const cacheKey = isNav ? indexCanonical : (isSameOrigin ? canonicalUrlFor(url) : req);
  const netTarget = isNav ? indexCanonical : (isAppAsset ? canonicalUrlFor(url) : req);

  if (forceNet) {
    event.respondWith(
      fetch(netTarget, { cache: 'no-cache' })
        .then(async res => {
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

  // Instant Stale-While-Revalidate; never fire early update toast while a newer SW is installing
  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const cached = (await cache.match(cacheKey)) || (isSameOrigin ? await cache.match(req, { ignoreSearch: true }) : null);

    const netPromise = fetch(netTarget, (isNav || isAppAsset) ? { cache: 'no-cache' } : undefined)
      .then(async res => {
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
