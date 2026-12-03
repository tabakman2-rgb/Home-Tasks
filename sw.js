// Pulse Duo v7.0.7
const CACHE_NAME = 'pulse-duo-v7.0.7';
const MEDIA_CACHE_PREFIX = 'pulse-duo-media';
const CODE_ASSETS = [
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
'./js/v65-hardening.js',
'./js/v70-turbo-core.js',
'./js/v65-boot.js',
'./js/lazy-vouchers-vision.js',
'./js/lazy-day-studio.js',
'./js/img-compress-worker.js'
];
const ICON_ASSETS = [
'./apple-touch-icon.png',
'./icon-192.png',
'./icon-512.png'
];
const CORE_ASSETS = [...CODE_ASSETS, ...ICON_ASSETS];
let notifiedUpdateThisSession = false;
let atomicRefreshPromise = null;
const inFlightNetMap = new Map();
const recentlyVerifiedMap = new Map();
const VERIFY_COOLDOWN_MS = 15000;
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
async function refreshAllCoreAssets(cache, alreadyConfirmedChange = false) {
if (atomicRefreshPromise) return atomicRefreshPromise;
atomicRefreshPromise = (async () => {
try {
if (self.registration && (self.registration.installing || self.registration.waiting)) {
return;
}
let anyRealChange = Boolean(alreadyConfirmedChange);
let okCount = 0;
const now = Date.now();
await Promise.all(
CODE_ASSETS.map(async asset => {
try {
const u = new URL(asset, self.location.href);
const k = canonicalUrlFor(u);
const lastV = recentlyVerifiedMap.get(k) || 0;
if ((now - lastV) < VERIFY_COOLDOWN_MS) {
okCount++;
return;
}
const res = await fetch(k, { cache: 'reload' });
if (res && res.status === 200) {
okCount++;
recentlyVerifiedMap.set(k, Date.now());
if (!anyRealChange) {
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
await Promise.all(
ICON_ASSETS.map(async asset => {
try {
const u = new URL(asset, self.location.href);
const k = canonicalUrlFor(u);
const prev = await cache.match(k);
if (prev) return;
const res = await fetch(k, { cache: 'reload' });
if (res && res.status === 200) await putCanonical(cache, k, res);
} catch {}
})
);
if (anyRealChange && self.registration) {
try { await self.registration.update(); } catch {}
}
if (self.registration && (self.registration.installing || self.registration.waiting)) {
return;
}
if (anyRealChange && okCount >= CODE_ASSETS.length - 1 && !notifiedUpdateThisSession) {
notifiedUpdateThisSession = true;
await notifyClients({ type: 'PD_UPDATE_READY', version: '7.0.7', ready: true });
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
CORE_ASSETS.map(async asset => {
const isCritical = /\.(?:html|js|css|json)$/i.test(asset);
const u = new URL(asset, self.location.href);
const k = canonicalUrlFor(u);
try {
const res = await fetch(k, { cache: 'reload' });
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
.then(async () => {
try {
if (self.registration.navigationPreload) {
await self.registration.navigationPreload.enable();
}
} catch {}
})
.then(() => self.clients.claim())
.then(() => notifyClients({ type: 'PD_SW_ACTIVATED', version: '7.0.7' }))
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
if (isSameOrigin && /\/sw\.js$/i.test(url.pathname)) return;
const isNav = isSameOrigin && req.mode === 'navigate';
const isAppAsset = isSameOrigin && /\.(?:html|js|css|json)$/i.test(url.pathname);
const reqVer = url.searchParams.get('v') || '';
const versionMismatch = Boolean(isAppAsset && reqVer && reqVer !== '7.0.7' && reqVer !== '6.4.0');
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
.catch(() => caches.match(cacheKey) || caches.match(indexCanonical))
);
return;
}
event.respondWith((async () => {
const cache = await caches.open(CACHE_NAME);
const cached = (await cache.match(cacheKey)) || (isSameOrigin ? await cache.match(req, { ignoreSearch: true }) : null);
const netKey = typeof netTarget === 'string' ? netTarget : req.url;
let netPromise = inFlightNetMap.get(netKey);
if (!netPromise) {
netPromise = (async () => {
try {
const rawPreload = isNav && event.preloadResponse ? await event.preloadResponse.catch(() => null) : null;
const res = (rawPreload && rawPreload.status === 200)
? rawPreload
: await fetch(netTarget, (isNav || isAppAsset) ? { cache: 'reload' } : undefined);
if (res && res.status === 200) {
recentlyVerifiedMap.set(netKey, Date.now());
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
return (await cache.match(indexCanonical)) || (await cache.match('./'));
}
return new Response('', { status: 503, statusText: 'Offline' });
})());
});
