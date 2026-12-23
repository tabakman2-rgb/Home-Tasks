// Pulse Duo — SpareEat Radar v1.1.2 API, 0ms Catalog Cache, Geo Search & LRU Photo Pipeline
import { getPulseConfig, saveEdgeOverrides, IMAGE_CACHE_NAME } from '../vouchers/config.js';

export const DEFAULT_RADAR_URL = 'https://spareeat-radar.tabakman2.workers.dev';
export const LOGO_PREFIX = 'https://api.spareeat.com/dyncontent/Restaurant/';
export const HOME_COORDS = { lat: 32.8748, lng: 35.0939 };

const RADAR_URL_KEY = 'ra_v85_spareeat_url';
const CATALOG_CACHE_KEY = 'ra_v85_se_catalog_v2';
const CATALOG_TTL_MS = 12 * 3600 * 1000;
const MAX_UPLOAD_PHOTO_BYTES = 140 * 1024;
const MAX_RAM_PHOTOS = 20;
const DEFAULT_FETCH_TIMEOUT_MS = 15_000;

const photoUrlCache = new Map();
const geocodeCache = new Map();

export function getRadarConfig() {
  const { activeUser, edgeToken } = getPulseConfig();
  const ov = (localStorage.getItem(RADAR_URL_KEY) || '').trim();
  const radarUrl = (ov || DEFAULT_RADAR_URL).replace(/\/+$/, '');
  return { radarUrl, edgeToken, activeUser };
}

export function saveRadarSettings({ radarUrl, edgeToken } = {}) {
  if (radarUrl !== undefined) {
    const clean = String(radarUrl || '').trim().replace(/\/+$/, '');
    if (clean && /^https?:\/\//i.test(clean)) localStorage.setItem(RADAR_URL_KEY, clean);
    else if (!clean) localStorage.removeItem(RADAR_URL_KEY);
  }
  if (edgeToken !== undefined) {
    saveEdgeOverrides({ edgeToken });
  }
}

export function buildLogoUrl(rel = '') {
  const s = String(rel || '').trim();
  if (!s) return '';
  if (/^https?:\/\//i.test(s)) return s.replace(/^http:\/\//i, 'https://');
  return `${LOGO_PREFIX}${s}`;
}

async function fetchWithTimeout(url, opts = {}, timeoutMs = DEFAULT_FETCH_TIMEOUT_MS) {
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
  try {
    return await fetch(url, ctrl ? { ...opts, signal: ctrl.signal } : opts);
  } catch (err) {
    if (err?.name === 'AbortError') {
      throw new Error('תם הזמן הקצוב לחיבור לשרת — נסה שוב');
    }
    throw err;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function radarFetch(path, { method = 'GET', body = null, rawBody = null, contentType = '', timeoutMs = DEFAULT_FETCH_TIMEOUT_MS, cache = '' } = {}) {
  const { radarUrl, edgeToken, activeUser } = getRadarConfig();
  if (!edgeToken) throw new Error('חסר PULSE_EDGE_TOKEN — לחץ על ⚙️ להזנה');

  const headers = {
    Authorization: `Bearer ${edgeToken}`,
    'X-Pulse-User': activeUser
  };
  let payload = undefined;
  if (rawBody !== null) {
    if (contentType) headers['Content-Type'] = contentType;
    payload = rawBody;
  } else if (body !== null) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }

  const fetchOpts = { method, headers, body: payload };
  if (cache) fetchOpts.cache = cache;
  const res = await fetchWithTimeout(`${radarUrl}${path}`, fetchOpts, timeoutMs);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = data?.error === 'max_active_watches_reached'
      ? `הגעת למקסימום ${data.limit || 10} מעקבים פעילים במקביל`
      : (data?.error === 'unauthorized' ? 'מפתח הגישה (PULSE_EDGE_TOKEN) שגוי' : (data?.error || `HTTP ${res.status}`));
    throw new Error(msg);
  }
  return data;
}

// --- Watches ---
export async function fetchWatches() {
  const data = await radarFetch('/watches', { cache: 'no-store' });
  window.PulseSpareEat?.setActiveBadgeCount?.(data.activeCount || 0);
  return data;
}

export async function armWatch(payload) {
  const { activeUser } = getRadarConfig();
  return radarFetch('/watches', {
    method: 'POST',
    body: { who: activeUser, ttlMode: '48h', ...payload }
  });
}

export async function cancelWatch(watchId, hard = false) {
  return radarFetch(`/watches/${encodeURIComponent(watchId)}${hard ? '?hard=1' : ''}`, { method: 'DELETE' });
}

export async function rearmWatch(watchId, opts = {}) {
  const { activeUser } = getRadarConfig();
  return radarFetch(`/watches/${encodeURIComponent(watchId)}/rearm`, {
    method: 'POST',
    body: { who: activeUser, ttlMode: '48h', ignoreCurrent: false, waitForZeroOrIncrease: true, ...opts }
  });
}

export async function triggerPollNow() {
  return radarFetch('/poll-now', { method: 'POST' });
}

export async function triggerCatalogRefresh() {
  return radarFetch('/catalog/refresh', { method: 'POST' });
}

// --- Catalog (0ms localStorage cache + force no-store bypass) ---
export function getCachedCatalogSync() {
  try {
    const raw = JSON.parse(localStorage.getItem(CATALOG_CACHE_KEY) || 'null');
    if (raw && Array.isArray(raw.items) && raw.items.length > 0) return raw;
  } catch {}
  return null;
}

export async function fetchCatalog({ force = false } = {}) {
  const cached = getCachedCatalogSync();
  const isFresh = cached && (Date.now() - (Number(cached.fetchedAtMs) || 0)) < CATALOG_TTL_MS;
  if (!force && isFresh) return cached;

  const qs = force ? `?_=${Date.now()}` : '';
  const data = await radarFetch(`/catalog${qs}`, { cache: 'no-store' });
  if (Array.isArray(data?.items) && data.items.length > 0) {
    const doc = {
      updatedAtMs: Number(data.updatedAtMs) || Date.now(),
      fetchedAtMs: Date.now(),
      count: data.items.length,
      items: data.items
    };
    try { localStorage.setItem(CATALOG_CACHE_KEY, JSON.stringify(doc)); } catch {}
    return doc;
  }
  return cached || { updatedAtMs: 0, fetchedAtMs: 0, count: 0, items: [] };
}

// --- Shared Journal ---
export async function fetchJournal() {
  return radarFetch('/journal', { cache: 'no-store' });
}

export async function saveJournalEntry(storeKey, payload) {
  const { activeUser } = getRadarConfig();
  return radarFetch(`/journal/${encodeURIComponent(storeKey)}`, {
    method: 'POST',
    body: { who: activeUser, ...payload }
  });
}

export async function deleteJournalEntry(storeKey) {
  const res = await radarFetch(`/journal/${encodeURIComponent(storeKey)}`, { method: 'DELETE' });
  evictStorePhotoRam(storeKey);
  return res;
}

// --- Basket Photos (iOS-Safe Canvas Compression + Consistent LRU Cache <= 20 RAM URLs) ---
function evictStorePhotoRam(storeKey) {
  const prefix = `${storeKey}_`;
  for (const [k, u] of Array.from(photoUrlCache.entries())) {
    if (k === storeKey || k.startsWith(prefix)) {
      try { URL.revokeObjectURL(u); } catch {}
      photoUrlCache.delete(k);
    }
  }
}

function storePhotoRamLru(memKey, url) {
  if (photoUrlCache.has(memKey)) {
    const old = photoUrlCache.get(memKey);
    if (old && old !== url) { try { URL.revokeObjectURL(old); } catch {} }
    photoUrlCache.delete(memKey);
  }
  photoUrlCache.set(memKey, url);
  while (photoUrlCache.size > MAX_RAM_PHOTOS) {
    const oldestKey = photoUrlCache.keys().next().value;
    if (!oldestKey || oldestKey === memKey) break;
    const oldestUrl = photoUrlCache.get(oldestKey);
    if (oldestUrl) { try { URL.revokeObjectURL(oldestUrl); } catch {} }
    photoUrlCache.delete(oldestKey);
  }
}

async function decodeImage(file) {
  if (typeof createImageBitmap === 'function') {
    try {
      const bmp = await createImageBitmap(file);
      return { src: bmp, w: bmp.width, h: bmp.height, close: () => bmp.close() };
    } catch {}
  }
  return new Promise((resolve, reject) => {
    const u = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => resolve({ src: img, w: img.naturalWidth || img.width, h: img.naturalHeight || img.height, close: () => URL.revokeObjectURL(u) });
    img.onerror = () => { URL.revokeObjectURL(u); reject(new Error('לא ניתן לקרוא את התמונה')); };
    img.src = u;
  });
}

export async function compressBasketPhoto(file) {
  const decoded = await decodeImage(file);
  const canvas = document.createElement('canvas');
  try {
    const attempts = [
      { dim: 720, q: 0.78, mime: 'image/webp' },
      { dim: 720, q: 0.65, mime: 'image/webp' },
      { dim: 700, q: 0.74, mime: 'image/jpeg' },
      { dim: 580, q: 0.65, mime: 'image/jpeg' },
      { dim: 480, q: 0.58, mime: 'image/jpeg' }
    ];
    for (const a of attempts) {
      const scale = Math.min(1, a.dim / Math.max(decoded.w || 1, decoded.h || 1));
      canvas.width = Math.max(1, Math.round(decoded.w * scale));
      canvas.height = Math.max(1, Math.round(decoded.h * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('שגיאת עיבוד תמונה בדפדפן');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(decoded.src, 0, 0, canvas.width, canvas.height);

      const blob = await new Promise((res) => canvas.toBlob(res, a.mime, a.q));
      if (!blob || blob.size === 0) continue;
      if (a.mime === 'image/webp' && blob.type !== 'image/webp') continue;
      if (blob.size <= MAX_UPLOAD_PHOTO_BYTES) {
        const finalType = ['image/webp', 'image/jpeg', 'image/png'].includes(blob.type) ? blob.type : a.mime;
        return { blob, contentType: finalType };
      }
    }
    throw new Error('התמונה גדולה מדי גם לאחר כיווץ');
  } finally {
    canvas.width = 0;
    canvas.height = 0;
    decoded.close();
  }
}

function photoCacheKey(storeKey, updatedAtMs = 0) {
  const { radarUrl } = getRadarConfig();
  return `${radarUrl}/photos/${encodeURIComponent(storeKey)}?v=${Number(updatedAtMs) || 0}`;
}

export async function uploadStorePhoto(storeKey, file) {
  const { blob, contentType } = await compressBasketPhoto(file);
  const res = await radarFetch(`/photos/${encodeURIComponent(storeKey)}`, {
    method: 'POST',
    rawBody: blob,
    contentType,
    timeoutMs: 25_000
  });
  const ts = Number(res.photoUpdatedAtMs) || Date.now();
  const cKey = photoCacheKey(storeKey, ts);
  if (typeof caches !== 'undefined') {
    try {
      const cache = await caches.open(IMAGE_CACHE_NAME);
      await cache.put(cKey, new Response(blob, { headers: { 'Content-Type': contentType } }));
    } catch {}
  }
  evictStorePhotoRam(storeKey);
  const objUrl = URL.createObjectURL(blob);
  storePhotoRamLru(`${storeKey}_${ts}`, objUrl);
  return { ...res, objectUrl: objUrl };
}

export async function getStorePhotoUrl(storeKey, updatedAtMs = 0) {
  const memKey = `${storeKey}_${Number(updatedAtMs) || 0}`;
  if (photoUrlCache.has(memKey)) {
    const existing = photoUrlCache.get(memKey);
    photoUrlCache.delete(memKey);
    photoUrlCache.set(memKey, existing);
    return existing;
  }

  const cKey = photoCacheKey(storeKey, updatedAtMs);
  if (typeof caches !== 'undefined') {
    try {
      const cache = await caches.open(IMAGE_CACHE_NAME);
      const hit = await cache.match(cKey);
      if (hit) {
        const b = await hit.blob();
        const u = URL.createObjectURL(b);
        storePhotoRamLru(memKey, u);
        return u;
      }
    } catch {}
  }

  const { radarUrl, edgeToken, activeUser } = getRadarConfig();
  if (!edgeToken) return '';
  const res = await fetchWithTimeout(`${radarUrl}/photos/${encodeURIComponent(storeKey)}`, {
    headers: { Authorization: `Bearer ${edgeToken}`, 'X-Pulse-User': activeUser }
  }, 15_000);
  if (!res.ok) return '';
  const blob = await res.blob();
  if (typeof caches !== 'undefined') {
    try {
      const cache = await caches.open(IMAGE_CACHE_NAME);
      await cache.put(cKey, new Response(blob, { headers: { 'Content-Type': blob.type || 'image/jpeg' } }));
    } catch {}
  }
  const u = URL.createObjectURL(blob);
  storePhotoRamLru(memKey, u);
  return u;
}

export async function deleteStorePhoto(storeKey) {
  const res = await radarFetch(`/photos/${encodeURIComponent(storeKey)}`, { method: 'DELETE' });
  evictStorePhotoRam(storeKey);
  return res;
}

// --- Geo & DST-Safe Time Helpers ---
export function haversineKm(lat1, lng1, lat2, lng2) {
  const R = 6371;
  const toRad = (d) => (Number(d) || 0) * (Math.PI / 180);
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export async function geocodeAddressIsrael(query) {
  const q = String(query || '').trim();
  if (q.length < 2) return null;
  const norm = q.toLowerCase();
  if (geocodeCache.has(norm)) return geocodeCache.get(norm);

  const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&countrycodes=il&accept-language=he&limit=1&q=${encodeURIComponent(q)}`;
  const res = await fetchWithTimeout(url, { headers: { Accept: 'application/json' } }, 8_000);
  if (!res.ok) throw new Error('שירות הכתובות לא זמין כרגע');
  const rows = await res.json();
  if (!Array.isArray(rows) || !rows.length) return null;

  const lat = Number(rows[0].lat);
  const lng = Number(rows[0].lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  const label = String(rows[0].name || rows[0].display_name || q).split(',').slice(0, 2).join(', ').trim();
  const out = { lat, lng, label };
  geocodeCache.set(norm, out);
  return out;
}

export function addDaysISO(iso = '', deltaDays = 0) {
  const p = String(iso || '').split('-').map(Number);
  if (p.length !== 3 || !p[0]) return iso;
  const d = new Date(Date.UTC(p[0], p[1] - 1, p[2] + deltaDays));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
}

export function todayIsraelISO(offsetDays = 0, nowMs = Date.now()) {
  let baseIso = '';
  try {
    baseIso = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit'
    }).format(new Date(nowMs));
  } catch {
    baseIso = new Date(nowMs).toISOString().slice(0, 10);
  }
  return offsetDays ? addDaysISO(baseIso, offsetDays) : baseIso;
}

export function formatNextPickupHe(isoStr = '') {
  const m = String(isoStr || '').match(/^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/);
  if (!m) return '';
  const [, dIso, hhmm] = m;
  const today = todayIsraelISO(0);
  const tomorrow = todayIsraelISO(1);
  if (dIso === today) return `היום ${hhmm}`;
  if (dIso === tomorrow) return `מחר ${hhmm}`;
  return `${dIso.slice(8, 10)}/${dIso.slice(5, 7)} ${hhmm}`;
}

export function formatWakeTimeHe(utcMs = 0) {
  const n = Number(utcMs) || 0;
  if (!n || n <= Date.now()) return '';
  try {
    const d = new Date(n);
    const dIso = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
    const rawHm = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jerusalem', hour: '2-digit', minute: '2-digit', hour12: false }).format(d);
    const hhmm = rawHm.startsWith('24:') ? `00:${rawHm.slice(3)}` : rawHm;
    const today = todayIsraelISO(0);
    const tomorrow = todayIsraelISO(1);
    if (dIso === today) return hhmm;
    if (dIso === tomorrow) return `מחר ${hhmm}`;
    return `${dIso.slice(8, 10)}/${dIso.slice(5, 7)} ${hhmm}`;
  } catch {
    return '';
  }
}

export function formatShortDateHe(dateIso = '') {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateIso)) return dateIso;
  const days = ['א׳', 'ב׳', 'ג׳', 'ד׳', 'ה׳', 'ו׳', 'ש׳'];
  const [y, m, d] = dateIso.split('-').map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return `יום ${days[dow]} ${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}`;
}
