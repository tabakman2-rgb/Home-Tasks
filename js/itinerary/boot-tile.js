// Pulse Duo v8.8.0 — Trip Itinerary Lightweight Boot Tile, Tombstones, Day-Trip Quick Actions Capsule & Firebase Sync
// Works seamlessly with v82-ios-guard.js, v82-travel-ui.js & engines.js (v8.8.0).

if (!window.__PULSE_ITINERARY_BOOT__) {
  window.__PULSE_ITINERARY_BOOT__ = true;

  const ITINERARY_VER = '8.8.0';
  const LOCAL_KEY = 'ra_v85_trip_itinerary_v1';
  const QUEUE_KEY = 'ra_v85_trip_itinerary_q_v1';
  const TOMBSTONE_KEY = 'ra_v88_itinerary_tombstones_v1';
  const TOMBSTONE_TTL_MS = 14 * 86400 * 1000;
  const COLORS = ['indigo', 'teal', 'amber', 'emerald', 'rose', 'slate'];
  const MIN_DAY_MIN = 300;  // 05:00 (supports early morning flights & airport arrival)
  const MAX_DAY_MIN = 1440; // 24:00
  const HEB_DOW_SHORT = ['א׳', 'ב׳', 'ג׳', 'ד׳', 'ה׳', 'ו׳', 'שבת'];

  let storeMap = loadLocalMap();
  let offlineQueue = loadQueue();
  let tombstonesMap = loadTombstonesMap();
  let recentWrites = new Map();
  let itineraryModPromise = null;
  let appHooked = false;
  let flushingQueue = false;
  let syncedTrips = new Set();
  let detectedCashView = 'pool';
  const listeners = new Set();
  const mutationListeners = new Set();
  let activeSheetLinkedHandler = null;
  let activeTripUpdatedHandler = null;

  function escHtml(s = '') {
    return String(s ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function safeUrl(raw = '') {
    const s = String(raw || '').trim();
    if (!s) return '';
    if (/^https?:\/\//i.test(s)) return s;
    return '';
  }

  function todayISO(offsetDays = 0) {
    const now = new Date();
    const d = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate() + offsetDays));
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
  }

  function addDaysISO(iso, delta = 0) {
    const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return todayISO(delta);
    const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + delta));
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
  }

  function diffDaysISO(a, b) {
    const ma = String(a || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
    const mb = String(b || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!ma || !mb) return 0;
    const tA = Date.UTC(Number(ma[1]), Number(ma[2]) - 1, Number(ma[3]));
    const tB = Date.UTC(Number(mb[1]), Number(mb[2]) - 1, Number(mb[3]));
    return Math.round((tB - tA) / 86400000);
  }

  function formatDayShort(iso) {
    const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return iso || '';
    const dow = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))).getUTCDay();
    return `${HEB_DOW_SHORT[dow]} ${Number(m[3])}/${Number(m[2])}`;
  }

  function minToHHMM(mins) {
    const clamped = Math.max(0, Math.min(1440, Math.round(Number(mins) || 0)));
    const h = Math.floor(clamped / 60);
    const m = clamped % 60;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }

  function hhmmToMin(str) {
    const m = String(str || '').trim().match(/^(\d{1,2}):(\d{2})$/);
    if (!m) return null;
    const h = Number(m[1]), mi = Number(m[2]);
    if (h === 24 && mi === 0) return 1440;
    if (h < 0 || h > 23 || mi < 0 || mi > 59) return null;
    return h * 60 + mi;
  }

  function uid(prefix = 'it') {
    return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  }

  function normalizeItem(raw = {}) {
    const id = String(raw.id || uid('it')).replace(/[.#$\[\]\/]/g, '_').slice(0, 64);
    const dayRaw = String(raw.day || '').trim();
    const day = /^\d{4}-\d{2}-\d{2}$/.test(dayRaw) ? dayRaw : '';

    let sMin = (raw.startMin !== undefined && raw.startMin !== null && raw.startMin !== '' && Number.isFinite(Number(raw.startMin)))
      ? Math.round(Number(raw.startMin))
      : hhmmToMin(raw.startTime);
    let eMin = (raw.endMin !== undefined && raw.endMin !== null && raw.endMin !== '' && Number.isFinite(Number(raw.endMin)))
      ? Math.round(Number(raw.endMin))
      : hhmmToMin(raw.endTime);

    if (day) {
      if (sMin === null || !Number.isFinite(sMin)) sMin = 600; // 10:00
      sMin = Math.max(MIN_DAY_MIN, Math.min(MAX_DAY_MIN - 15, sMin));
      if (eMin === 0 && raw.endTime === '00:00') eMin = MAX_DAY_MIN;
      if (eMin === null || !Number.isFinite(eMin) || eMin <= sMin) eMin = Math.min(MAX_DAY_MIN, sMin + 60);
      eMin = Math.max(sMin + 15, Math.min(MAX_DAY_MIN, eMin));
    } else {
      sMin = 0;
      eMin = 0;
    }

    const color = COLORS.includes(raw.color) ? raw.color : 'indigo';
    const cleanMapUrl = safeUrl(raw.mapUrl || raw.url || '');
    let rawLat = raw.lat !== undefined && raw.lat !== null && raw.lat !== '' ? Number(raw.lat) : NaN;
    let rawLng = raw.lng !== undefined && raw.lng !== null && raw.lng !== '' ? Number(raw.lng) : NaN;
    if ((!isValidCoordPair(rawLat, rawLng)) && cleanMapUrl) {
      const fromUrl = extractCoordsFromUrl(cleanMapUrl);
      if (fromUrl) { rawLat = Number(fromUrl.lat); rawLng = Number(fromUrl.lng); }
    }
    const hasCoords = isValidCoordPair(rawLat, rawLng);
    const placeId = String(raw.placeId || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
    const placeType = String(raw.placeType || '').trim().slice(0, 64);
    const rowHash = String(raw.rowHash || '').trim().slice(0, 32);
    return {
      id, day, startMin: sMin, endMin: eMin,
      title: String(raw.title || '').trim().slice(0, 120),
      mapUrl: cleanMapUrl,
      note: String(raw.note || raw.notes || '').trim().slice(0, 400),
      color, done: Boolean(raw.done),
      ...(hasCoords ? { lat: rawLat, lng: rawLng } : {}),
      ...(placeId ? { placeId } : {}),
      ...(placeType ? { placeType } : {}),
      ...(rowHash ? { rowHash } : {}),
      updatedAt: Number(raw.updatedAt) || Date.now()
    };
  }

  function loadLocalMap() {
    try {
      const parsed = JSON.parse(localStorage.getItem(LOCAL_KEY) || '{}');
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
    } catch {}
    return {};
  }

  function persistLocalMap() {
    try { localStorage.setItem(LOCAL_KEY, JSON.stringify(storeMap)); } catch {}
  }

  function isValidCoordPair(lat, lng) {
    if (lat === null || lat === undefined || lat === '' || lng === null || lng === undefined || lng === '') return false;
    const la = Number(lat), ln = Number(lng);
    if (!Number.isFinite(la) || !Number.isFinite(ln)) return false;
    if (Math.abs(la) > 90 || Math.abs(ln) > 180) return false;
    if (Math.abs(la) < 0.0001 && Math.abs(ln) < 0.0001) return false;
    return true;
  }

  function loadTombstonesMap() {
    try {
      const raw = JSON.parse(localStorage.getItem(TOMBSTONE_KEY) || '{}');
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
      const cutoff = Date.now() - TOMBSTONE_TTL_MS;
      const clean = {};
      for (const [tid, bag] of Object.entries(raw)) {
        if (!bag || typeof bag !== 'object') continue;
        const nextBag = {};
        for (const [iid, ts] of Object.entries(bag)) {
          if (Number(ts) > cutoff) nextBag[iid] = Number(ts);
        }
        if (Object.keys(nextBag).length) clean[tid] = nextBag;
      }
      return clean;
    } catch { return {}; }
  }

  function persistTombstonesMap() {
    try { localStorage.setItem(TOMBSTONE_KEY, JSON.stringify(tombstonesMap)); } catch {}
  }

  function getTombstones(tripId) {
    if (!tripId || !tombstonesMap[tripId]) return {};
    return { ...tombstonesMap[tripId] };
  }

  function recordTombstone(tripId, itemId, ts = Date.now()) {
    if (!tripId || !itemId) return;
    if (!tombstonesMap[tripId]) tombstonesMap[tripId] = {};
    tombstonesMap[tripId][itemId] = ts;
    persistTombstonesMap();
  }

  function clearTombstone(tripId, itemId) {
    if (!tripId || !itemId || !tombstonesMap[tripId]?.[itemId]) return;
    delete tombstonesMap[tripId][itemId];
    if (!Object.keys(tombstonesMap[tripId]).length) delete tombstonesMap[tripId];
    persistTombstonesMap();
  }

  function notifyMutation(tripId, kind = 'edit') {
    for (const fn of mutationListeners) {
      try { fn(tripId, kind); } catch {}
    }
  }

  function loadQueue() {
    try {
      const arr = JSON.parse(localStorage.getItem(QUEUE_KEY) || '[]');
      return Array.isArray(arr) ? arr : [];
    } catch {}
    return [];
  }

  function persistQueue() {
    try { localStorage.setItem(QUEUE_KEY, JSON.stringify(offlineQueue)); } catch {}
  }

  function resolveCurrentTrip(app) {
    if (!app) return null;
    if (app.selectedTrip && typeof app.selectedTrip === 'object' && app.selectedTrip.id) return app.selectedTrip;
    if (app.activeTrip && typeof app.activeTrip === 'object' && app.activeTrip.id) return app.activeTrip;

    const tripsObj = (app.trips && typeof app.trips === 'object') ? app.trips : (app.state?.trips || null);
    const targetId = app.selectedTripId || app.activeTripId || app.currentTripId || '';
    if (targetId && tripsObj?.[targetId]) return tripsObj[targetId];

    const list = Array.isArray(app.tripsList) && app.tripsList.length
      ? app.tripsList
      : (tripsObj ? Object.values(tripsObj) : []);
    if (targetId) {
      const hit = list.find((t) => t && t.id === targetId);
      if (hit) return hit;
    }
    const expTrip = list.find((t) => t && (t.status === 'active' || t.isActive || t.active) && !t.itineraryOnly);
    return expTrip || list.find((t) => t && (t.status === 'active' || t.isActive || t.active)) || list.find((t) => t && t.id) || null;
  }

  function getActiveDayTrip(app) {
    if (!app) return null;
    let list = [];
    if (Array.isArray(app.tripsList) && app.tripsList.length) list = app.tripsList;
    else if (app.tripsMap && typeof app.tripsMap === 'object') list = Object.values(app.tripsMap);
    else if (app.trips && typeof app.trips === 'object') list = Array.isArray(app.trips) ? app.trips : Object.values(app.trips);
    let metaMap = {};
    try { metaMap = JSON.parse(localStorage.getItem('ra_v86_trip_meta_v1') || '{}') || {}; } catch {}
    return list.find((t) => t && t.id && (t.status === 'active' || t.isActive || t.active) && (Boolean(t.itineraryOnly) || Boolean(metaMap[t.id]?.itineraryOnly))) || null;
  }

  function getCloudConfig() {
    const app = window.app;
    let base = '';
    if (app?.cloud?.base && typeof app.cloud.base === 'string') {
      base = app.cloud.base.replace(/\/+$/, '');
    } else {
      const rawUrl = (app?.cloudUrl || localStorage.getItem('ra_cloud_url_v2') || '').trim().replace(/\/+$/, '');
      if (rawUrl) {
        const secret = (localStorage.getItem('ra_v6_cloud_secret') || '').trim().replace(/[^a-zA-Z0-9_-]/g, '');
        base = `${rawUrl}/ronen_adi_v4${secret ? `_${secret}` : ''}`;
      }
    }
    const auth = (app?.cloud?.auth || app?.cloud?.token || '').trim();
    return { base, auth };
  }

  function getTripItems(tripId) {
    if (!tripId) return [];
    const bag = storeMap[tripId];
    if (!bag || typeof bag !== 'object') return [];
    return Object.values(bag)
      .filter((it) => it && it.title)
      .sort((a, b) => {
        if ((a.day || '9999') !== (b.day || '9999')) return (a.day || '9999').localeCompare(b.day || '9999');
        if ((a.startMin || 0) !== (b.startMin || 0)) return (a.startMin || 0) - (b.startMin || 0);
        return (a.endMin || 0) - (b.endMin || 0);
      });
  }

  function getTripDays(trip) {
    const items = trip ? getTripItems(trip.id) : [];
    const itemDays = items.map((x) => x.day).filter(Boolean).sort();
    const rawStart = String(trip?.startDate || trip?.start || trip?.fromDate || trip?.from || '').trim().slice(0, 10);
    const rawEnd = String(trip?.endDate || trip?.end || trip?.toDate || trip?.to || '').trim().slice(0, 10);
    let start = /^\d{4}-\d{2}-\d{2}$/.test(rawStart) ? rawStart : '';
    let end = /^\d{4}-\d{2}-\d{2}$/.test(rawEnd) ? rawEnd : '';

    if (!start && itemDays.length) start = itemDays[0];
    if (!end && itemDays.length) end = itemDays[itemDays.length - 1];
    if (!start) start = todayISO(0);
    if (!end || end < start) end = addDaysISO(start, 3);

    if (itemDays.length) {
      if (itemDays[0] < start) start = itemDays[0];
      if (itemDays[itemDays.length - 1] > end) end = itemDays[itemDays.length - 1];
    }

    const span = Math.min(45, Math.max(1, diffDaysISO(start, end) + 1));
    return Array.from({ length: span }, (_, i) => addDaysISO(start, i));
  }

  const ISRAEL_TRIP_RE = /(?:ישראל|גליל|גולן|כרמל|זכרון|זיכרון|חיפה|תל\s*אביב|ת״א|ירושלים|אילת|ים\s*המלח|נגב|ערבה|צפון|דרום|כנרת|צפת|עכו|קיסריה|יפו|הרצליה|נתניה|אשדוד|באר\s*שבע|עמק|יקב|יקבים|israel|galilee|golan|haifa|tel\s*aviv|jerusalem|eilat)/i;

  function isIsraelTrip(trip) {
    if (!trip) return false;
    if (trip.itineraryOnly) return true;
    if (String(trip.currency || '').toUpperCase() === 'ILS') return true;
    return ISRAEL_TRIP_RE.test(String(trip.name || ''));
  }

  function extractCoordsFromUrl(url = '') {
    const s = String(url || '');
    if (!s) return null;
    const mAt = s.match(/@(-?\d{1,2}\.\d{3,}),(-?\d{1,3}\.\d{3,})/);
    if (mAt) return { lat: mAt[1], lng: mAt[2] };
    const mBang = s.match(/!3d(-?\d{1,2}\.\d{3,})!4d(-?\d{1,3}\.\d{3,})/);
    if (mBang) return { lat: mBang[1], lng: mBang[2] };
    const mLl = s.match(/[?&](?:ll|q|query|destination)=(-?\d{1,2}\.\d{3,}),\s*(-?\d{1,3}\.\d{3,})/);
    if (mLl) return { lat: mLl[1], lng: mLl[2] };
    return null;
  }

  function buildMapsLink(item, tripName = '') {
    if (item?.mapUrl && safeUrl(item.mapUrl)) return item.mapUrl;
    const q = [item?.title || '', tripName || ''].filter(Boolean).join(' ').trim();
    if (!q) return '';
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`;
  }

  function buildWazeLink(item, tripName = '') {
    const coords = extractCoordsFromUrl(item?.mapUrl || '');
    if (coords) {
      return `https://waze.com/ul?ll=${encodeURIComponent(`${coords.lat},${coords.lng}`)}&navigate=yes`;
    }
    const q = [item?.title || '', tripName || ''].filter(Boolean).join(' ').trim();
    if (!q) return '';
    return `https://waze.com/ul?q=${encodeURIComponent(q)}&navigate=yes`;
  }

  function launchAppSchemeWithFallback(schemeUrl, webFallbackUrl) {
    if (!schemeUrl) {
      if (webFallbackUrl) window.open(webFallbackUrl, '_blank', 'noopener,noreferrer');
      return;
    }
    let settled = false;
    let timer = null;
    const cleanup = () => {
      settled = true;
      if (timer) { clearTimeout(timer); timer = null; }
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('pagehide', onHide);
      window.removeEventListener('blur', onHide);
    };
    const onVis = () => { if (document.visibilityState === 'hidden') cleanup(); };
    const onHide = () => cleanup();
    document.addEventListener('visibilitychange', onVis, { passive: true });
    window.addEventListener('pagehide', onHide, { passive: true });
    window.addEventListener('blur', onHide, { passive: true });

    timer = setTimeout(() => {
      if (settled) return;
      cleanup();
      if (webFallbackUrl && document.visibilityState !== 'hidden') {
        window.open(webFallbackUrl, '_blank', 'noopener,noreferrer');
      }
    }, 1200);

    try {
      window.location.href = schemeUrl;
    } catch {
      cleanup();
      if (webFallbackUrl) window.open(webFallbackUrl, '_blank', 'noopener,noreferrer');
    }
  }

  function openMapsLink(item, trip = null, prefer = 'auto') {
    const tripName = typeof trip === 'string' ? trip : (trip?.name || '');
    const israel = typeof trip === 'object' ? isIsraelTrip(trip) : ISRAEL_TRIP_RE.test(tripName);
    const mode = prefer === 'waze' ? 'waze' : (prefer === 'gmaps' ? 'gmaps' : (israel ? 'waze' : 'gmaps'));
    const ua = String(navigator?.userAgent || '');
    const isIOS = /iPhone|iPad|iPod/i.test(ua) || (navigator?.platform === 'MacIntel' && (navigator?.maxTouchPoints || 0) > 1);
    const coords = extractCoordsFromUrl(item?.mapUrl || '');
    const q = [item?.title || '', tripName || ''].filter(Boolean).join(' ').trim();

    if (mode === 'waze') {
      const webUrl = buildWazeLink(item, tripName);
      if (!webUrl) return;
      if (isIOS) {
        const scheme = coords
          ? `waze://?ll=${encodeURIComponent(`${coords.lat},${coords.lng}`)}&navigate=yes`
          : `waze://?q=${encodeURIComponent(q)}&navigate=yes`;
        launchAppSchemeWithFallback(scheme, webUrl);
      } else {
        window.open(webUrl, '_blank', 'noopener,noreferrer');
      }
      return;
    }

    const webUrl = buildMapsLink(item, tripName);
    if (!webUrl) return;
    const isShortMapsLink = /^https?:\/\/(?:maps\.app\.goo\.gl|goo\.gl\/maps)\//i.test(webUrl);
    if (isIOS && !isShortMapsLink) {
      const scheme = coords
        ? `comgooglemaps://?center=${encodeURIComponent(`${coords.lat},${coords.lng}`)}&q=${encodeURIComponent(`${coords.lat},${coords.lng}`)}`
        : (q ? `comgooglemaps://?q=${encodeURIComponent(q)}` : '');
      if (scheme) {
        launchAppSchemeWithFallback(scheme, webUrl);
        return;
      }
    }
    window.open(webUrl, '_blank', 'noopener,noreferrer');
  }

  function notifyListeners(tripId) {
    for (const fn of listeners) {
      try { fn(tripId); } catch {}
    }
    refreshTravelTileInDom();
  }

  function markEcho(tripId, itemId) {
    recentWrites.set(`${tripId}/${itemId}`, Date.now());
    if (recentWrites.size > 100) {
      const cutoff = Date.now() - 4000;
      for (const [k, ts] of recentWrites.entries()) {
        if (ts < cutoff) recentWrites.delete(k);
      }
    }
  }

  function isRecentEcho(tripId, itemId) {
    const ts = recentWrites.get(`${tripId}/${itemId}`);
    if (ts && (Date.now() - ts) < 2800) return true;
    const star = recentWrites.get(`${tripId}/*`);
    return Boolean(star && (Date.now() - star) < 2800);
  }

  function applyPendingQueueToBag(tripId, baseBag) {
    let bag = { ...baseBag };
    for (const q of offlineQueue) {
      if (q.tripId !== tripId) continue;
      if (q.kind === 'replace') {
        bag = {};
        if (q.data && typeof q.data === 'object') {
          for (const [k, v] of Object.entries(q.data)) {
            if (v && typeof v === 'object' && v.title) bag[k] = normalizeItem({ ...v, id: v.id || k });
          }
        }
      } else if (q.data === null) {
        delete bag[q.id];
      } else if (q.data && typeof q.data === 'object') {
        bag[q.id] = normalizeItem({ ...q.data, id: q.id });
      }
    }
    return bag;
  }

  async function rtdbRequest(path, method = 'GET', payload = undefined, timeoutMs = 8000) {
    const { base, auth } = getCloudConfig();
    if (!base) return { ok: false, offline: true };
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
    try {
      const opts = { method };
      if (ctrl) opts.signal = ctrl.signal;
      if (payload !== undefined && method !== 'DELETE') {
        opts.headers = { 'Content-Type': 'application/json' };
        opts.body = JSON.stringify(payload);
      }
      const qs = auth ? `?auth=${encodeURIComponent(auth)}` : '';
      const res = await fetch(`${base}/${path}.json${qs}`, opts);
      if (!res.ok) return { ok: false, status: res.status };
      const data = method === 'DELETE' ? null : await res.json().catch(() => null);
      return { ok: true, data };
    } catch {
      return { ok: false, offline: true };
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  async function flushQueue() {
    if (flushingQueue || !offlineQueue.length || navigator.onLine === false) return;
    const { base } = getCloudConfig();
    if (!base) return;
    flushingQueue = true;
    try {
      while (offlineQueue.length) {
        const op = offlineQueue[0];
        const path = op.kind === 'replace'
          ? `trip_itinerary/${encodeURIComponent(op.tripId)}`
          : `trip_itinerary/${encodeURIComponent(op.tripId)}/${encodeURIComponent(op.id)}`;
        const method = op.kind === 'replace' ? 'PUT' : (op.data === null ? 'DELETE' : 'PUT');
        const res = await rtdbRequest(path, method, op.data === null ? undefined : op.data, 8000);
        if (!res.ok) break;
        if (offlineQueue[0] === op) offlineQueue.shift();
        persistQueue();
      }
    } finally {
      flushingQueue = false;
    }
  }

  function enqueueAndSend(op) {
    if (op.kind === 'replace') {
      offlineQueue = offlineQueue.filter((q) => q.tripId !== op.tripId);
    } else {
      offlineQueue = offlineQueue.filter((q) => !(q.tripId === op.tripId && q.id === op.id && q.kind !== 'replace'));
    }
    offlineQueue.push(op);
    persistQueue();
    flushQueue();
  }

  function saveItem(tripId, rawItem, { silentMutation = false } = {}) {
    if (!tripId) return null;
    const clean = normalizeItem({ ...rawItem, updatedAt: Date.now() });
    if (!clean.title) return null;
    if (!storeMap[tripId] || typeof storeMap[tripId] !== 'object') storeMap[tripId] = {};
    storeMap[tripId][clean.id] = clean;
    clearTombstone(tripId, clean.id);
    persistLocalMap();
    markEcho(tripId, clean.id);
    notifyListeners(tripId);
    enqueueAndSend({ kind: 'item', tripId, id: clean.id, data: clean });
    if (!silentMutation) notifyMutation(tripId, 'save');
    return clean;
  }

  function deleteItem(tripId, itemId, { silentMutation = false } = {}) {
    if (!tripId || !itemId || !storeMap[tripId]?.[itemId]) return null;
    const backup = { ...storeMap[tripId][itemId] };
    delete storeMap[tripId][itemId];
    recordTombstone(tripId, itemId, Date.now());
    persistLocalMap();
    markEcho(tripId, itemId);
    notifyListeners(tripId);
    enqueueAndSend({ kind: 'item', tripId, id: itemId, data: null });
    if (!silentMutation) notifyMutation(tripId, 'delete');
    return backup;
  }

  function importItems(tripId, rawList = [], { replace = false, silentMutation = false, preserveUpdatedAt = false } = {}) {
    if (!tripId || !Array.isArray(rawList)) return 0;
    const prevBag = storeMap[tripId] || {};
    const nextBag = replace ? {} : { ...prevBag };
    let count = 0;
    const nowMs = Date.now();
    for (const r of rawList) {
      if (!r || !String(r.title || '').trim()) continue;
      const ts = preserveUpdatedAt && Number(r.updatedAt) > 0 ? Number(r.updatedAt) : nowMs;
      const clean = normalizeItem({ ...r, updatedAt: ts });
      nextBag[clean.id] = clean;
      clearTombstone(tripId, clean.id);
      markEcho(tripId, clean.id);
      count++;
    }
    if (count === 0 && !replace) return 0;
    if (replace) {
      for (const oldId of Object.keys(prevBag)) {
        if (!nextBag[oldId]) recordTombstone(tripId, oldId, nowMs);
      }
    }
    markEcho(tripId, '*');
    storeMap[tripId] = nextBag;
    persistLocalMap();
    notifyListeners(tripId);
    enqueueAndSend({ kind: 'replace', tripId, id: '*', data: nextBag });
    if (!silentMutation) notifyMutation(tripId, 'import');
    return count;
  }

  // Upgrade #2: Apply server-merged Google Sheets items WITHOUT triggering Auto-Push echo loop
  function applyMergedItems(tripId, mergedList = []) {
    if (!tripId || !Array.isArray(mergedList)) return 0;
    const nextBag = {};
    for (const r of mergedList) {
      if (!r || !String(r.title || '').trim()) continue;
      const clean = normalizeItem(r);
      nextBag[clean.id] = clean;
      clearTombstone(tripId, clean.id);
      markEcho(tripId, clean.id);
    }
    markEcho(tripId, '*');
    storeMap[tripId] = nextBag;
    persistLocalMap();
    notifyListeners(tripId);
    enqueueAndSend({ kind: 'replace', tripId, id: '*', data: nextBag });
    return Object.keys(nextBag).length;
  }

  // Upgrade #3: Complete cleanup when a day-trip or abroad trip is deleted
  function deleteTripItinerary(tripId) {
    if (!tripId) return;
    delete storeMap[tripId];
    delete tombstonesMap[tripId];
    syncedTrips.delete(tripId);
    offlineQueue = offlineQueue.filter((q) => q.tripId !== tripId);
    persistLocalMap();
    persistTombstonesMap();
    persistQueue();
    markEcho(tripId, '*');
    rtdbRequest(`trip_itinerary/${encodeURIComponent(tripId)}`, 'DELETE', undefined, 5000).catch(() => {});
    notifyListeners(tripId);
  }

  async function syncFromCloud(tripId, force = false) {
    if (!tripId) return;
    if (!force && syncedTrips.has(tripId)) return;
    await flushQueue();
    const res = await rtdbRequest(`trip_itinerary/${encodeURIComponent(tripId)}`, 'GET', undefined, 8000);
    if (!res.ok) return;
    syncedTrips.add(tripId);
    const remoteBag = {};
    if (res.data && typeof res.data === 'object') {
      for (const [k, v] of Object.entries(res.data)) {
        if (v && typeof v === 'object' && v.title) {
          remoteBag[k] = normalizeItem({ ...v, id: v.id || k });
        }
      }
    }
    storeMap[tripId] = applyPendingQueueToBag(tripId, remoteBag);
    persistLocalMap();
    notifyListeners(tripId);
  }

  function ingestCloudRoot(root) {
    if (!root || typeof root !== 'object' || !('trip_itinerary' in root)) return;
    const remoteAll = (root.trip_itinerary && typeof root.trip_itinerary === 'object') ? root.trip_itinerary : {};
    const tripIds = new Set([...Object.keys(remoteAll), ...offlineQueue.map((q) => q.tripId)]);
    const nextStore = {};
    for (const tid of tripIds) {
      const bag = remoteAll[tid];
      const cleanBag = {};
      if (bag && typeof bag === 'object') {
        for (const [k, v] of Object.entries(bag)) {
          if (v && typeof v === 'object' && v.title) cleanBag[k] = normalizeItem({ ...v, id: v.id || k });
        }
      }
      nextStore[tid] = applyPendingQueueToBag(tid, cleanBag);
      syncedTrips.add(tid);
    }
    storeMap = nextStore;
    persistLocalMap();
    notifyListeners('*');
  }

  function ingestCloudDelta(path, data, isPatch) {
    const parts = String(path || '').split('/').filter(Boolean);
    if (parts[0] !== 'trip_itinerary') return false;

    // 1. /trip_itinerary
    if (parts.length === 1) {
      if (data && typeof data === 'object') {
        if (isPatch) {
          for (const [tid, bag] of Object.entries(data)) {
            ingestCloudDelta(`/trip_itinerary/${tid}`, bag, false);
          }
        } else {
          ingestCloudRoot({ trip_itinerary: data });
        }
      } else if (data === null) {
        ingestCloudRoot({ trip_itinerary: null });
      }
      return true;
    }

    // 2. /trip_itinerary/<tid>
    const tid = parts[1];
    if (parts.length === 2) {
      if (isRecentEcho(tid, '*')) return true;
      const nextBag = isPatch ? { ...(storeMap[tid] || {}) } : {};
      if (data && typeof data === 'object') {
        for (const [k, v] of Object.entries(data)) {
          if (v === null) delete nextBag[k];
          else if (v && typeof v === 'object' && v.title) nextBag[k] = normalizeItem({ ...v, id: v.id || k });
        }
      }
      storeMap[tid] = applyPendingQueueToBag(tid, nextBag);
      persistLocalMap();
      notifyListeners(tid);
      return true;
    }

    // 3. /trip_itinerary/<tid>/<itemId>
    const itemId = parts[2];
    if (isRecentEcho(tid, itemId)) return true;
    if (!storeMap[tid] || typeof storeMap[tid] !== 'object') storeMap[tid] = {};

    if (parts.length === 3) {
      if (data === null) {
        delete storeMap[tid][itemId];
      } else if (data && typeof data === 'object') {
        const merged = isPatch && storeMap[tid][itemId] ? { ...storeMap[tid][itemId], ...data } : data;
        if (merged.title) storeMap[tid][itemId] = normalizeItem({ ...merged, id: itemId });
      }
      persistLocalMap();
      notifyListeners(tid);
      return true;
    }

    // 4. /trip_itinerary/<tid>/<itemId>/<field> (field-level SSE update!)
    const field = parts[3];
    const existing = storeMap[tid][itemId];
    if (!existing) return true;
    const patched = { ...existing, [field]: data === null ? '' : data };
    if (field === 'done') patched.done = Boolean(data);
    if (patched.title) {
      storeMap[tid][itemId] = normalizeItem({ ...patched, id: itemId });
      persistLocalMap();
      notifyListeners(tid);
    }
    return true;
  }

  function parseMapsClipboardText(raw = '') {
    const text = String(raw || '').trim();
    if (!text) return { title: '', mapUrl: '', note: '' };

    const urlMatch = text.match(/https?:\/\/[^\s<>"']+/i);
    const mapUrl = urlMatch ? urlMatch[0].replace(/[),.;]+$/, '') : '';
    const cleanedBlock = mapUrl ? text.replace(urlMatch[0], '\n') : text;
    const isNoiseLine = (line) => /^(?:[★⭐]?\s*\d[.,]\d(?:\s*\([\d,]+\))?|\$+|[₪€£]{1,4}|פתוח\b|סגור\b|open\b|closed\b|shared\s+via\b|google\s+maps|waze|apple\s+maps)$/i.test(line);
    const lines = cleanedBlock
      .split(/\r?\n/)
      .map((l) => l.replace(/^[-–—•·:\s]+|[-–—•·:\s]+$/g, '').trim())
      .filter((l) => l && !isNoiseLine(l));

    let title = lines[0] || '';
    let note = lines.slice(1).join(' • ').trim();

    if (!title && mapUrl) {
      try {
        const u = new URL(mapUrl);
        const placeMatch = u.pathname.match(/\/maps\/place\/([^/]+)/i);
        if (placeMatch && placeMatch[1]) {
          title = decodeURIComponent(placeMatch[1].replace(/\+/g, ' ')).trim();
        } else {
          const q = u.searchParams.get('q') || u.searchParams.get('query') || u.searchParams.get('destination') || '';
          if (q && !/^-?\d+(\.\d+)?,\s*-?\d+(\.\d+)?$/.test(q)) {
            title = q.trim();
          }
        }
      } catch {}
    }

    return { title: title.slice(0, 120), mapUrl: safeUrl(mapUrl), note: note.slice(0, 220) };
  }

  function computeTileSummary(trip) {
    const items = getTripItems(trip.id);
    const days = getTripDays(trip);
    const today = todayISO(0);
    const now = new Date();
    const nowMin = now.getHours() * 60 + now.getMinutes();

    const todayIdx = days.indexOf(today);
    const scheduled = items.filter((it) => Boolean(it.day));

    let nextStop = null;
    if (todayIdx >= 0) {
      const todayItems = scheduled.filter((it) => it.day === today && !it.done);
      nextStop = todayItems.find((it) => it.endMin > nowMin) || todayItems[0] || null;
    }
    if (!nextStop) {
      nextStop = scheduled.find((it) => it.day >= today && !it.done) || scheduled.find((it) => !it.done) || scheduled[0] || null;
    }

    const label = todayIdx >= 0
      ? `לו״ז • יום ${todayIdx + 1}/${days.length}`
      : `לו״ז הטיול (${days.length} ימים)`;

    let kpi = 'מוכן לתכנון ✨';
    let sub = 'לחיצה לפתיחה על כל המסך';

    if (nextStop) {
      const timeTok = `<bdi dir="ltr">${minToHHMM(nextStop.startMin)}</bdi>`;
      kpi = `${timeTok} ${escHtml(nextStop.title)}`;
      if (todayIdx >= 0 && nextStop.day === today) {
        const todayTotal = scheduled.filter((it) => it.day === today).length;
        const todayDone = scheduled.filter((it) => it.day === today && it.done).length;
        sub = `היום ${todayDone}/${todayTotal} • ${minToHHMM(nextStop.startMin)}–${minToHHMM(nextStop.endMin)}`;
      } else {
        sub = `${formatDayShort(nextStop.day)} • ${scheduled.length} תחנות בטיול`;
      }
    } else if (items.length > 0) {
      kpi = `${items.length} ברשימה`;
      sub = 'שמור בבלת״ם • גע לשיבוץ';
    }

    const sig = `${trip.id}|${label}|${kpi}|${sub}|${nextStop?.id || ''}|${nextStop?.mapUrl || ''}`;
    return { label, kpi, sub, nextStop, itemsCount: items.length, daysCount: days.length, sig };
  }

  function injectBootStyle() {
    if (document.getElementById('pd-it-boot-style')) return;
    const s = document.createElement('style');
    s.id = 'pd-it-boot-style';
    s.textContent = `
      .hub-tile.tile-itinerary {
        background: linear-gradient(145deg, rgba(14, 165, 233, 0.14), rgba(99, 102, 241, 0.12)), var(--card, #ffffff);
        border-color: rgba(14, 165, 233, 0.28);
      }
      html.dark .hub-tile.tile-itinerary {
        background: linear-gradient(145deg, rgba(14, 165, 233, 0.2), rgba(79, 70, 229, 0.18)), var(--card, #111a2e);
        border-color: rgba(56, 189, 248, 0.3);
      }
      .hub-tile.tile-itinerary .hub-kpi.it-kpi-stop {
        font-size: 16px;
        line-height: 1.25;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .pd-it-cash-shortcut {
        border: 1px solid rgba(148, 163, 184, 0.32);
        background: rgba(148, 163, 184, 0.14);
        color: inherit;
        border-radius: 10px;
        padding: 6px 9px;
        font-size: 11.5px;
        font-weight: 800;
        font-family: inherit;
        cursor: pointer;
        white-space: nowrap;
        flex-shrink: 0;
      }
      .pd-daytrip-capsule {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        padding: 9px 12px;
        margin: 8px 0 2px;
        border-radius: 15px;
        background: linear-gradient(135deg, rgba(14, 165, 233, 0.15), rgba(16, 185, 129, 0.13)), var(--card, #ffffff);
        border: 1.5px solid rgba(14, 165, 233, 0.34);
        box-shadow: 0 4px 14px rgba(14, 165, 233, 0.12);
        cursor: pointer;
        direction: rtl;
        touch-action: manipulation;
      }
      html.dark .pd-daytrip-capsule {
        background: linear-gradient(135deg, rgba(14, 165, 233, 0.22), rgba(16, 185, 129, 0.16)), var(--card, #111a2e);
        border-color: rgba(56, 189, 248, 0.38);
      }
      .pd-daytrip-cap-main {
        min-width: 0;
        flex: 1;
        display: flex;
        flex-direction: column;
        gap: 2px;
      }
      .pd-daytrip-cap-title {
        font-size: 13px;
        font-weight: 900;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .pd-daytrip-cap-sub {
        font-size: 11px;
        font-weight: 700;
        color: var(--text-2, #475569);
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      html.dark .pd-daytrip-cap-sub { color: #cbd5e1; }
      .pd-daytrip-cap-acts {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        flex-shrink: 0;
      }
      .pd-daytrip-cap-btn {
        border: 0;
        border-radius: 10px;
        padding: 6px 10px;
        min-height: 36px;
        font-size: 11.5px;
        font-weight: 900;
        font-family: inherit;
        background: linear-gradient(135deg, #0284c7, #0d9488);
        color: #ffffff;
        cursor: pointer;
        white-space: nowrap;
      }
      .pd-daytrip-cap-nav {
        border: 1px solid rgba(14, 165, 233, 0.35);
        background: rgba(14, 165, 233, 0.14);
        color: #0369a1;
        border-radius: 10px;
        padding: 6px 9px;
        min-height: 36px;
        font-size: 11.5px;
        font-weight: 900;
        font-family: inherit;
        cursor: pointer;
        white-space: nowrap;
      }
      html.dark .pd-daytrip-cap-nav { color: #7dd3fc; background: rgba(56, 189, 248, 0.2); }
      .pd-daytrip-cap-gear {
        border: 1px solid rgba(148, 163, 184, 0.36);
        background: rgba(148, 163, 184, 0.14);
        color: var(--text-1, #0f172a);
        border-radius: 10px;
        width: 34px;
        min-width: 34px;
        height: 36px;
        padding: 0;
        font-size: 14px;
        font-weight: 900;
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
        touch-action: manipulation;
      }
      html.dark .pd-daytrip-cap-gear { color: #e2e8f0; background: rgba(148, 163, 184, 0.22); }
      @media (max-width: 390px) {
        .pd-daytrip-capsule { padding: 8px 9px; gap: 6px; }
        .pd-daytrip-cap-acts { gap: 4px; }
        .pd-daytrip-cap-btn { padding: 6px 8px; font-size: 11px; }
        .pd-daytrip-cap-nav { padding: 6px 7px; font-size: 11px; }
        .pd-daytrip-cap-gear { width: 32px; min-width: 32px; font-size: 13.5px; }
      }
    `;
    document.head.appendChild(s);
  }

  function findCashOrItineraryTile(main) {
    const direct = main.querySelector(
      '.tile-itinerary, .tile-pool, .tile-cash, [data-view="pool"], [data-view="cash"], [data-peek="travel-pool"], [data-peek="travel-cash"]'
    );
    if (direct && direct.closest('.hub-grid, .travel-hub-grid, #main-root')) {
      return direct.closest('.hub-tile, .travel-tile') || direct;
    }
    const candidates = main.querySelectorAll('.hub-grid .hub-tile, .travel-hub-grid .hub-tile, .hub-tile[data-act="travel-view"]');
    for (const el of candidates) {
      const txt = (el.textContent || '').trim();
      if (/(?:מזומן|קופה|ארנק|cash|pool)/i.test(txt) && !/(?:הוצאות|מאזן|אריזה|צ׳ק|רשימה)/i.test(txt)) {
        return el;
      }
    }
    return null;
  }

  function refreshHomeDayTripCapsule(app, main) {
    const existing = main.querySelector('#pd-daytrip-capsule');
    const dayTrip = getActiveDayTrip(app);
    if (!dayTrip) {
      if (existing) existing.remove();
      return;
    }
    injectBootStyle();
    syncFromCloud(dayTrip.id, false);
    const summary = computeTileSummary(dayTrip);
    const sig = `cap|${summary.sig}`;
    if (existing && existing.dataset.capSig === sig) return;

    const nextStop = summary.nextStop;
    const cap = existing || document.createElement('section');
    cap.id = 'pd-daytrip-capsule';
    cap.className = 'pd-daytrip-capsule';
    cap.dataset.capSig = sig;
    cap.dataset.daytripId = dayTrip.id;
    cap.setAttribute('role', 'button');
    cap.setAttribute('tabindex', '0');

    const subText = nextStop
      ? `${minToHHMM(nextStop.startMin)} • ${nextStop.title}`
      : summary.sub;

    cap.innerHTML = `
      <div class="pd-daytrip-cap-main">
        <div class="pd-daytrip-cap-title">🗺️ טיול יום: ${escHtml(dayTrip.name)}</div>
        <div class="pd-daytrip-cap-sub">${escHtml(subText)}</div>
      </div>
      <div class="pd-daytrip-cap-acts">
        ${nextStop ? `<button type="button" data-it-cap-act="nav" data-tid="${escHtml(dayTrip.id)}" data-item-id="${escHtml(nextStop.id)}" class="pd-daytrip-cap-nav">🚗 Waze</button>` : ''}
        <button type="button" data-it-cap-act="open" data-tid="${escHtml(dayTrip.id)}" class="pd-daytrip-cap-btn">ללו״ז ←</button>
        <button type="button" data-it-cap-act="manage" data-tid="${escHtml(dayTrip.id)}" class="pd-daytrip-cap-gear" title="ניהול / ביטול טיול יום" aria-label="ניהול וביטול טיול יום">⚙️</button>
      </div>
    `;

    if (!existing) {
      const greeting = main.querySelector('.hub-greeting');
      const grid = main.querySelector('.hub-grid');
      if (greeting && greeting.parentNode) {
        greeting.insertAdjacentElement('afterend', cap);
      } else if (grid && grid.parentNode) {
        grid.parentNode.insertBefore(cap, grid);
      } else {
        main.insertBefore(cap, main.firstChild);
      }
    }
  }

  function refreshTravelTileInDom() {
    const app = window.app;
    if (!app) return;
    const main = document.getElementById('main-root');
    if (!main) return;

    if (app.tab === 'hub') {
      refreshHomeDayTripCapsule(app, main);
      return;
    }
    if (app.tab !== 'travel') return;

    const trip = resolveCurrentTrip(app);
    if (!trip) return;

    injectBootStyle();

    const isHubView = !app.travelView || app.travelView === 'hub' || app.travelView === 'home' || app.travelView === 'overview';
    if (isHubView || main.querySelector('.hub-grid .tile-pool, .hub-grid .tile-itinerary')) {
      syncFromCloud(trip.id, false);
      const tile = findCashOrItineraryTile(main);
      if (!tile) return;

      const origView = tile.getAttribute('data-view');
      if (origView && origView !== 'itinerary') detectedCashView = origView;

      const summary = computeTileSummary(trip);
      if (tile.classList.contains('tile-itinerary') && tile.dataset.itSig === summary.sig) {
        return;
      }

      const navUrl = summary.nextStop ? buildMapsLink(summary.nextStop, trip.name) : '';
      const navLbl = isIsraelTrip(trip) ? '🚗 Waze' : '📍 נווט';

      tile.classList.remove('tile-pool', 'tile-cash');
      tile.classList.add('tile-itinerary');
      tile.setAttribute('data-act', 'open-trip-itinerary');
      tile.setAttribute('data-peek', 'travel-itinerary');
      tile.removeAttribute('data-view');
      tile.dataset.tripId = trip.id;
      tile.dataset.itSig = summary.sig;

      tile.innerHTML = `
        <div class="hub-tile-top">
          <div class="hub-ico">🗺️</div>
          <span class="hub-tile-arrow">ללו״ז ←</span>
        </div>
        <div style="min-width:0">
          <div class="hub-label truncate">${escHtml(summary.label)}</div>
          <div class="hub-kpi ${summary.nextStop ? 'it-kpi-stop' : ''}">${summary.kpi}</div>
          <div class="hub-sub truncate" style="margin-top:4px">${escHtml(summary.sub)}</div>
        </div>
        <div class="hub-cta-row">
          ${navUrl
            ? `<button type="button" data-it-tile-act="nav" data-tid="${escHtml(trip.id)}" data-item-id="${escHtml(summary.nextStop.id)}" data-url="${escHtml(navUrl)}" class="hub-cta-btn">${navLbl}</button>
               <button type="button" data-it-tile-act="add" class="hub-mic-btn" title="הוסף תחנה" aria-label="הוסף תחנה">＋</button>`
            : `<button type="button" data-it-tile-act="add" class="hub-cta-btn">+ תחנה ללו״ז</button>`}
        </div>
      `;
      return;
    }

    if (app.travelView === 'expenses' || app.travelView === 'balance') {
      const subhead = main.querySelector('.travel-subhead');
      if (subhead && !subhead.querySelector('.pd-it-cash-shortcut, .v86-cash-subhead-btn')) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'pd-it-cash-shortcut';
        btn.setAttribute('data-act', 'travel-view');
        btn.setAttribute('data-view', detectedCashView || 'pool');
        btn.title = 'ניהול ארנקי מזומן';
        btn.textContent = '💵 מזומן';
        const lastBtn = subhead.lastElementChild;
        if (lastBtn) subhead.insertBefore(btn, lastBtn);
        else subhead.appendChild(btn);
      }
    }
  }

  function renderItineraryPeek(app, opts = {}) {
    const trip = resolveCurrentTrip(app);
    const root = document.getElementById('peek-root');
    if (!trip || !root) return;

    const days = getTripDays(trip);
    const today = todayISO(0);
    const allItems = getTripItems(trip.id);
    const targetDay = days.includes(today) ? today : (allItems.find((x) => x.day)?.day || days[0]);
    const dayItems = allItems.filter((x) => x.day === targetDay);

    const title = `🗺️ לו״ז ${trip.name} • ${formatDayShort(targetDay)}`;
    const sub = dayItems.length
      ? `${dayItems.length} תחנות • גע ב-📍 לניווט או פתח מלא`
      : 'אין תחנות מתוכננות ליום זה • גע לפתיחה מלאה';

    const rows = dayItems.slice(0, 8).map((it) => {
      const url = buildMapsLink(it, trip.name);
      return `
        <div class="peek-item" style="${it.done ? 'opacity:0.55' : ''}">
          <div style="min-width:0;flex:1">
            <div class="truncate" style="font-weight:800;${it.done ? 'text-decoration:line-through' : ''}">
              <bdi dir="ltr" style="font-size:12px;opacity:.75;margin-left:4px">${minToHHMM(it.startMin)}</bdi>
              ${escHtml(it.title)}
            </div>
            <div style="font-size:10.5px;color:var(--text-2);margin-top:1px">
              <bdi dir="ltr">${minToHHMM(it.startMin)}–${minToHHMM(it.endMin)}</bdi>${it.note ? ` • ${escHtml(it.note.slice(0, 38))}` : ''}
            </div>
          </div>
          <div class="peek-act-wrap">
            ${url ? `<button type="button" data-it-peek-act="nav" data-tid="${escHtml(trip.id)}" data-item-id="${escHtml(it.id)}" data-url="${escHtml(url)}" class="peek-act-btn" title="נווט">${isIsraelTrip(trip) ? '🚗' : '📍'}</button>` : ''}
            <button type="button" data-it-peek-act="done" data-tid="${escHtml(trip.id)}" data-id="${escHtml(it.id)}" class="peek-act-btn is-check" title="סמן בוצע">✓</button>
          </div>
        </div>
      `;
    });

    if (!rows.length) {
      rows.push('<div style="text-align:center;font-size:13px;color:var(--text-2);padding:10px">יום פתוח — פתח את הלו״ז המלא כדי להוסיף תחנות ✨</div>');
    }

    const wasOpen = app.peekActive;
    app.peekActive = true;
    app.peekKey = 'travel-itinerary';
    if (!wasOpen) app.peekOpenedAt = Date.now();
    if (!opts.silentVibrate && navigator.vibrate) { try { navigator.vibrate(14); } catch {} }

    root.innerHTML = `
      <div id="peek-backdrop" class="peek-backdrop">
        <div class="peek-card">
          <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:8px">
            <div style="min-width:0">
              <div style="font-size:15px;font-weight:900">${escHtml(title)}</div>
              <div style="font-size:11px;color:var(--text-3);margin-top:2px">${escHtml(sub)}</div>
            </div>
            <button type="button" data-act="close-peek" class="close-btn" style="width:30px;height:30px;font-size:13px;flex-shrink:0" aria-label="סגור">✕</button>
          </div>
          <div class="stack-sm">${rows.join('')}</div>
          <button type="button" data-it-peek-act="open-full" class="btn-soft" style="width:100%;padding:10px;font-size:13px;font-weight:800;color:var(--indigo)">פתח לו״ז מלא ←</button>
        </div>
      </div>
    `;
    app.syncBodyScrollLock?.();
  }

  async function loadItineraryModule() {
    if (!itineraryModPromise) {
      itineraryModPromise = import('./trip-itinerary.js?v=8.8.0').catch((err) => {
        itineraryModPromise = null;
        throw err;
      });
    }
    return itineraryModPromise;
  }

  async function openItineraryFull(opts = {}) {
    const app = window.app;
    const explicitTrip = opts?.trip || (opts?.tripId && app?.tripsMap?.[opts.tripId]) || null;
    const trip = explicitTrip || resolveCurrentTrip(app) || getActiveDayTrip(app);
    if (!trip) {
      app?.toast?.('אין טיול פעיל כרגע — פתח טיול קודם ✈️', 'amber');
      return;
    }
    try {
      const mod = await loadItineraryModule();
      mod.openTripItinerary(trip, opts);
    } catch (err) {
      app?.toast?.(`שגיאה בטעינת לו״ז הטיול: ${err?.message || err}`, 'rose');
    }
  }

  function parseIncomingDeepLink() {
    let rawParams = null;
    let fromHash = false;

    const hash = String(window.location.hash || '');
    if (hash.startsWith('#itinerary-add') || hash.startsWith('#itinerary')) {
      fromHash = true;
      const qIdx = hash.indexOf('?');
      rawParams = new URLSearchParams(qIdx >= 0 ? hash.slice(qIdx + 1) : '');
    } else {
      const sp = new URLSearchParams(window.location.search);
      if (sp.get('new') === 'itinerary' || sp.get('itinerary') === '1') {
        rawParams = sp;
      }
    }

    if (!rawParams) return null;

    const rawText = rawParams.get('text') || rawParams.get('share') || '';
    const parsedShare = rawText ? parseMapsClipboardText(rawText) : { title: '', mapUrl: '' };
    const title = (rawParams.get('title') || rawParams.get('name') || parsedShare.title || '').trim();
    const mapUrl = safeUrl(rawParams.get('mapUrl') || rawParams.get('url') || parsedShare.mapUrl || '');
    const day = rawParams.get('day') || '';
    const start = rawParams.get('start') || '';
    const dur = Number(rawParams.get('dur') || 0) || 0;

    if (fromHash) {
      window.history.replaceState({}, '', `${window.location.pathname}${window.location.search}`);
    } else {
      rawParams.delete('new');
      rawParams.delete('itinerary');
      rawParams.delete('title');
      rawParams.delete('name');
      rawParams.delete('mapUrl');
      rawParams.delete('url');
      rawParams.delete('text');
      rawParams.delete('share');
      rawParams.delete('day');
      rawParams.delete('start');
      rawParams.delete('dur');
      const qs = rawParams.toString();
      window.history.replaceState({}, '', `${window.location.pathname}${qs ? `?${qs}` : ''}`);
    }

    const openAdd = hash.startsWith('#itinerary-add') || Boolean(title || mapUrl || rawText);
    return { openAdd, draft: { title, mapUrl, day, start, dur } };
  }

  function handleIncomingDeepLink() {
    const dl = parseIncomingDeepLink();
    if (!dl) return;
    const app = window.app;
    if (app && app.tab !== 'travel') {
      app.userNavigated = true;
      app.tab = 'travel';
      app.travelView = 'hub';
      try { app.renderHeader?.(); app.renderMain?.(); app.renderNav?.(); } catch {}
    }
    setTimeout(() => openItineraryFull(dl), 60);
  }

  function tryHookApp(attempt = 0) {
    if (appHooked) return;
    const app = window.app;
    if (!app) {
      if (attempt < 60) setTimeout(() => tryHookApp(attempt + 1), 80);
      return;
    }
    appHooked = true;
    const Proto = Object.getPrototypeOf(app);

    if (typeof Proto.renderMain === 'function' && !Proto._itMainWrapped) {
      Proto._itMainWrapped = true;
      const origMain = Proto.renderMain;
      Proto.renderMain = function (...args) {
        const out = origMain.apply(this, args);
        refreshTravelTileInDom();
        return out;
      };
    }

    if (typeof Proto.renderMainPreservingFocus === 'function' && !Proto._itMorphWrapped) {
      Proto._itMorphWrapped = true;
      const origMorph = Proto.renderMainPreservingFocus;
      Proto.renderMainPreservingFocus = function (...args) {
        const out = origMorph.apply(this, args);
        refreshTravelTileInDom();
        return out;
      };
    }

    if (typeof Proto.openPeek === 'function' && !Proto._itPeekWrapped) {
      Proto._itPeekWrapped = true;
      const origPeek = Proto.openPeek;
      Proto.openPeek = function (key, opts = {}) {
        if (key === 'travel-itinerary') {
          renderItineraryPeek(this, opts);
          return;
        }
        return origPeek.call(this, key, opts);
      };
    }

    if (typeof Proto.hydrateFromCloudRoot === 'function' && !Proto._itHydrateWrapped) {
      Proto._itHydrateWrapped = true;
      const origHydrate = Proto.hydrateFromCloudRoot;
      Proto.hydrateFromCloudRoot = function (root, ...rest) {
        try { ingestCloudRoot(root); } catch {}
        return origHydrate.call(this, root, ...rest);
      };
    }

    if (typeof Proto.applyCloudStreamDelta === 'function' && !Proto._itDeltaWrapped) {
      Proto._itDeltaWrapped = true;
      const origDelta = Proto.applyCloudStreamDelta;
      Proto.applyCloudStreamDelta = function (path, data, isPatch, ...rest) {
        if (typeof path === 'string') {
          if (path.startsWith('/trip_itinerary')) {
            try { ingestCloudDelta(path, data, isPatch); } catch {}
            return;
          }
          if ((path === '/' || path === '') && data && typeof data === 'object' && 'trip_itinerary' in data) {
            try { ingestCloudDelta('/trip_itinerary', data.trip_itinerary, isPatch); } catch {}
          }
        }
        return origDelta.call(this, path, data, isPatch, ...rest);
      };
    }

    refreshTravelTileInDom();
    handleIncomingDeepLink();
    flushQueue();
  }

  function triggerTripQuickManage(tripId) {
    const app = window.app;
    if (!app || !tripId) return;
    if (typeof app.openTripQuickActions === 'function') {
      app.openTripQuickActions(tripId);
      return;
    }
    if (typeof app.ensureTravelUILoaded === 'function') {
      app.ensureTravelUILoaded().then(() => {
        if (typeof app.openTripQuickActions === 'function') app.openTripQuickActions(tripId);
      }).catch(() => {});
      return;
    }
    import('../v82-travel-ui.js?v=8.8.0').then((mod) => {
      if (mod?.applyV82TravelUI) mod.applyV82TravelUI(app);
      app.openTripQuickActions?.(tripId);
    }).catch(() => {});
  }

  function bindGlobalEvents() {
    // Upgrade #3: Long-press (420ms) on #pd-daytrip-capsule opens Quick Actions sheet
    let capHoldTimer = null;
    let capHoldX = 0, capHoldY = 0;
    document.addEventListener('touchstart', (e) => {
      if (capHoldTimer) { clearTimeout(capHoldTimer); capHoldTimer = null; }
      if (e.touches.length !== 1) return;
      const cap = e.target?.closest?.('#pd-daytrip-capsule');
      if (!cap || e.target?.closest?.('button')) return;
      capHoldX = e.touches[0].clientX;
      capHoldY = e.touches[0].clientY;
      const tid = cap.dataset.daytripId || '';
      if (!tid) return;
      capHoldTimer = setTimeout(() => {
        capHoldTimer = null;
        cap._suppressTapUntil = Date.now() + 650;
        if (navigator.vibrate) { try { navigator.vibrate(14); } catch {} }
        triggerTripQuickManage(tid);
      }, 420);
    }, { passive: true });
    document.addEventListener('touchmove', (e) => {
      if (!capHoldTimer || e.touches.length !== 1) return;
      if (Math.hypot(e.touches[0].clientX - capHoldX, e.touches[0].clientY - capHoldY) > 10) {
        clearTimeout(capHoldTimer);
        capHoldTimer = null;
      }
    }, { passive: true });
    const cancelCapHold = () => { if (capHoldTimer) { clearTimeout(capHoldTimer); capHoldTimer = null; } };
    document.addEventListener('touchend', cancelCapHold, { passive: true });
    document.addEventListener('touchcancel', cancelCapHold, { passive: true });

    document.addEventListener('click', (e) => {
      const capActBtn = e.target?.closest?.('[data-it-cap-act]');
      if (capActBtn) {
        e.preventDefault();
        e.stopPropagation();
        const act = capActBtn.dataset.itCapAct;
        const tid = capActBtn.dataset.tid || '';
        const trip = window.app?.tripsMap?.[tid] || getActiveDayTrip(window.app);
        if (act === 'nav') {
          const it = storeMap[tid]?.[capActBtn.dataset.itemId];
          if (it) openMapsLink(it, trip, 'auto');
        } else if (act === 'manage') {
          if (trip) triggerTripQuickManage(trip.id);
        } else if (trip) {
          openItineraryFull({ trip });
        }
        return;
      }

      const capWrap = e.target?.closest?.('#pd-daytrip-capsule');
      if (capWrap) {
        if (capWrap._suppressTapUntil && Date.now() < capWrap._suppressTapUntil) {
          e.preventDefault();
          e.stopPropagation();
          return;
        }
        e.preventDefault();
        e.stopPropagation();
        const tid = capWrap.dataset.daytripId || '';
        const trip = window.app?.tripsMap?.[tid] || getActiveDayTrip(window.app);
        if (trip) openItineraryFull({ trip });
        return;
      }

      const tileActBtn = e.target?.closest?.('[data-it-tile-act]');
      if (tileActBtn) {
        if (window.app?.peekActive || window.app?.suppressNextClick) return;
        e.preventDefault();
        e.stopPropagation();
        const act = tileActBtn.dataset.itTileAct;
        if (act === 'nav') {
          const tid = tileActBtn.dataset.tid || resolveCurrentTrip(window.app)?.id || '';
          const trip = window.app?.tripsMap?.[tid] || resolveCurrentTrip(window.app);
          const it = storeMap[tid]?.[tileActBtn.dataset.itemId];
          if (it) openMapsLink(it, trip, 'auto');
          else if (tileActBtn.dataset.url) window.open(tileActBtn.dataset.url, '_blank', 'noopener,noreferrer');
        } else if (act === 'add') {
          openItineraryFull({ openAdd: true });
        }
        return;
      }

      const openTile = e.target?.closest?.('[data-act="open-trip-itinerary"]');
      if (openTile) {
        if (window.app?.peekActive || window.app?.suppressNextClick) return;
        e.preventDefault();
        e.stopPropagation();
        openItineraryFull();
        return;
      }

      const peekBtn = e.target?.closest?.('[data-it-peek-act]');
      if (peekBtn) {
        e.preventDefault();
        e.stopPropagation();
        const act = peekBtn.dataset.itPeekAct;
        if (act === 'nav') {
          const tid = peekBtn.dataset.tid || resolveCurrentTrip(window.app)?.id || '';
          const trip = window.app?.tripsMap?.[tid] || resolveCurrentTrip(window.app);
          const it = storeMap[tid]?.[peekBtn.dataset.itemId];
          if (it) openMapsLink(it, trip, 'auto');
          else if (peekBtn.dataset.url) window.open(peekBtn.dataset.url, '_blank', 'noopener,noreferrer');
        } else if (act === 'done') {
          const tid = peekBtn.dataset.tid;
          const id = peekBtn.dataset.id;
          const cur = storeMap[tid]?.[id];
          if (cur) {
            saveItem(tid, { ...cur, done: !cur.done });
            if (window.app?.peekActive && window.app?.peekKey === 'travel-itinerary') {
              renderItineraryPeek(window.app, { silentVibrate: true });
            }
          }
        } else if (act === 'open-full') {
          window.app?.closePeek?.();
          openItineraryFull();
        }
        return;
      }
    }, true);

    window.addEventListener('hashchange', handleIncomingDeepLink);
    window.addEventListener('online', () => {
      flushQueue();
      const tid = resolveCurrentTrip(window.app)?.id;
      if (tid) syncFromCloud(tid, true);
    });
    let lastHiddenAt = 0;
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') {
        lastHiddenAt = Date.now();
        return;
      }
      if (document.visibilityState === 'visible') {
        flushQueue();
        const tid = resolveCurrentTrip(window.app)?.id;
        const awayMs = lastHiddenAt ? (Date.now() - lastHiddenAt) : 0;
        if (tid && window.app?.tab === 'travel' && awayMs >= 30000) syncFromCloud(tid, true);
      }
    });

    const mainEl = document.getElementById('main-root');
    if (mainEl && typeof MutationObserver !== 'undefined') {
      let t = null;
      const obs = new MutationObserver(() => {
        if (t || (window.app?.tab !== 'travel' && window.app?.tab !== 'hub')) return;
        t = setTimeout(() => { t = null; refreshTravelTileInDom(); }, 40);
      });
      obs.observe(mainEl, { childList: true, subtree: false });
    }
  }

  function haversineKm(lat1, lng1, lat2, lng2) {
    const toRad = (d) => (Number(d) * Math.PI) / 180;
    const dLat = toRad(lat2 - lat1), dLng = toRad(lng2 - lng1);
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
    return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }
  function getEdgeConfig() {
    const app = window.app;
    return {
      url: String(localStorage.getItem('ra_v72_edge_url') || app?.settings?.edgeUrl || '').trim().replace(/\/+$/, ''),
      token: String(localStorage.getItem('ra_v72_edge_token') || app?.settings?.edgeToken || '').trim()
    };
  }
  async function edgeFetch(path, { method = 'GET', body = undefined } = {}, timeoutMs = 8000) {
    const { url, token } = getEdgeConfig();
    if (!url || !token) return { ok: false, error: 'edge_not_configured' };
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
    try {
      const res = await fetch(`${url}${path}`, {
        method,
        headers: { Authorization: `Bearer ${token}`, ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
        ...(ctrl ? { signal: ctrl.signal } : {})
      });
      if (!res.ok) return { ok: false, status: res.status };
      return await res.json();
    } catch (e) { return { ok: false, error: String(e?.message || e) }; } finally { if (timer) clearTimeout(timer); }
  }
  const WEATHER_LS_KEY = 'ra_v87_open_meteo_cache_v1';
  async function fetchOpenMeteoForecast(lat, lng) {
    if (!Number.isFinite(Number(lat)) || !Number.isFinite(Number(lng))) return null;
    const key = `${Number(lat).toFixed(2)},${Number(lng).toFixed(2)}`;
    const now = Date.now();
    let cache = {};
    try { cache = JSON.parse(localStorage.getItem(WEATHER_LS_KEY) || '{}') || {}; } catch {}
    if (cache[key] && (now - (cache[key].ts || 0)) < 3 * 3600 * 1000) return cache[key].data;
    const wCtrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const wTmr = wCtrl ? setTimeout(() => wCtrl.abort(), 6000) : null;
    try {
      const u = `https://api.open-meteo.com/v1/forecast?latitude=${encodeURIComponent(lat)}&longitude=${encodeURIComponent(lng)}&hourly=precipitation_probability,weather_code&daily=weather_code,temperature_2m_max,precipitation_probability_max&timezone=auto&forecast_days=14`;
      const res = await fetch(u, wCtrl ? { signal: wCtrl.signal } : {});
      if (!res.ok) return null;
      const data = await res.json();
      const pruned = {};
      for (const [ck, cv] of Object.entries(cache)) {
        if (cv && (now - (cv.ts || 0)) < 6 * 3600 * 1000) pruned[ck] = cv;
      }
      const pKeys = Object.keys(pruned);
      if (pKeys.length >= 8) delete pruned[pKeys[0]];
      pruned[key] = { ts: now, data };
      try { localStorage.setItem(WEATHER_LS_KEY, JSON.stringify(pruned)); } catch {}
      return data;
    } catch { return null; } finally { if (wTmr) clearTimeout(wTmr); }
  }
  async function saveItineraryHistorySnapshot(tripId, items, label = 'סנכרון') {
    if (!tripId || !Array.isArray(items)) return false;
    const { base, auth } = getCloudConfig(); if (!base) return false;
    const qs = auth ? `?auth=${encodeURIComponent(auth)}` : '';
    const histUrl = `${base}_snapshots/itinerary_history/${encodeURIComponent(tripId)}.json${qs}`;
    const hCtrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const hTmr = hCtrl ? setTimeout(() => hCtrl.abort(), 6500) : null;
    try {
      const sigOpt = hCtrl ? { signal: hCtrl.signal } : {};
      const prevRes = await fetch(histUrl, sigOpt).catch(() => null);
      const list = (prevRes && prevRes.ok) ? (await prevRes.json().catch(() => [])) : [];
      const arr = Array.isArray(list) ? list : [];
      arr.unshift({ ts: Date.now(), label: String(label || 'גרסה').slice(0, 60), count: items.length, items: items.map((x) => ({ ...x })) });
      const putRes = await fetch(histUrl, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(arr.slice(0, 5)), ...sigOpt });
      return Boolean(putRes && putRes.ok);
    } catch { return false; } finally { if (hTmr) clearTimeout(hTmr); }
  }
  async function loadItineraryHistorySnapshots(tripId) {
    if (!tripId) return [];
    const { base, auth } = getCloudConfig(); if (!base) return [];
    const qs = auth ? `?auth=${encodeURIComponent(auth)}` : '';
    const lCtrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const lTmr = lCtrl ? setTimeout(() => lCtrl.abort(), 6000) : null;
    try {
      const res = await fetch(`${base}_snapshots/itinerary_history/${encodeURIComponent(tripId)}.json${qs}`, lCtrl ? { signal: lCtrl.signal } : {});
      if (!res.ok) return [];
      const arr = await res.json();
      return Array.isArray(arr) ? arr : [];
    } catch { return []; } finally { if (lTmr) clearTimeout(lTmr); }
  }
  window.__PULSE_ITINERARY_STORE__ = {
    COLORS,
    MIN_DAY_MIN,
    MAX_DAY_MIN,
    HEB_DOW_SHORT,
    escHtml,
    safeUrl,
    todayISO,
    addDaysISO,
    diffDaysISO,
    formatDayShort,
    minToHHMM,
    hhmmToMin,
    normalizeItem,
    parseMapsClipboardText,
    buildMapsLink,
    buildWazeLink,
    openMapsLink,
    isIsraelTrip,
    extractCoordsFromUrl,
    resolveCurrentTrip,
    getActiveDayTrip,
    getTripItems,
    getTripDays,
    isValidCoordPair,
    saveItem,
    deleteItem,
    importItems,
    applyMergedItems,
    deleteTripItinerary,
    getTombstones,
    triggerTripQuickManage,
    haversineKm, getEdgeConfig, edgeFetch, fetchOpenMeteoForecast, saveItineraryHistorySnapshot, loadItineraryHistorySnapshots,
    syncFromCloud,
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    onMutation(fn) { mutationListeners.add(fn); return () => mutationListeners.delete(fn); },
    registerSheetLinkedHandler(fn) { activeSheetLinkedHandler = typeof fn === 'function' ? fn : null; },
    registerTripUpdatedHandler(fn) { activeTripUpdatedHandler = typeof fn === 'function' ? fn : null; }
  };

  window.PulseItinerary = {
    version: ITINERARY_VER,
    open: openItineraryFull,
    refreshTile: refreshTravelTileInDom,
    close() {
      const ov = document.getElementById('pd-it-overlay');
      if (ov) ov.querySelector('#it-close-btn')?.click();
    },
    onTripSheetLinked(tripId, sheetId, sheetUrl) {
      if (typeof activeSheetLinkedHandler === 'function') {
        try { activeSheetLinkedHandler(tripId, sheetId, sheetUrl); } catch {}
      }
    },
    syncTripMeta(updatedTrip) {
      if (updatedTrip && typeof activeTripUpdatedHandler === 'function') {
        try { activeTripUpdatedHandler(updatedTrip); } catch {}
      }
      refreshTravelTileInDom();
    }
  };

  bindGlobalEvents();
  tryHookApp(0);
}
