// Pulse Duo v8.5.4 — Trip Itinerary Lightweight Boot Tile, Firebase Sync & Lazy Loader (Audited)
// Replaces Travel Hub Cash tile cleanly with 0 changes to v82-travel-ui.js, index.html, sw.js or Firebase Rules.

if (!window.__PULSE_ITINERARY_BOOT__) {
  window.__PULSE_ITINERARY_BOOT__ = true;

  const ITINERARY_VER = '8.5.4';
  const LOCAL_KEY = 'ra_v85_trip_itinerary_v1';
  const QUEUE_KEY = 'ra_v85_trip_itinerary_q_v1';
  const COLORS = ['indigo', 'teal', 'amber', 'emerald', 'rose', 'slate'];
  const MIN_DAY_MIN = 300;  // 05:00 (supports early morning flights & airport arrival)
  const MAX_DAY_MIN = 1440; // 24:00
  const HEB_DOW_SHORT = ['א׳', 'ב׳', 'ג׳', 'ד׳', 'ה׳', 'ו׳', 'שבת'];

  let storeMap = loadLocalMap();
  let offlineQueue = loadQueue();
  let recentWrites = new Map();
  let itineraryModPromise = null;
  let appHooked = false;
  let flushingQueue = false;
  let syncedTrips = new Set();
  let detectedCashView = 'pool';
  const listeners = new Set();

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
    return {
      id,
      day,
      startMin: sMin,
      endMin: eMin,
      title: String(raw.title || '').trim().slice(0, 120),
      mapUrl: safeUrl(raw.mapUrl || raw.url || ''),
      note: String(raw.note || raw.notes || '').trim().slice(0, 400),
      color,
      done: Boolean(raw.done),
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
    return list.find((t) => t && (t.status === 'active' || t.isActive || t.active)) || list.find((t) => t && t.id) || null;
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

  function buildMapsLink(item, tripName = '') {
    if (item?.mapUrl && safeUrl(item.mapUrl)) return item.mapUrl;
    const q = [item?.title || '', tripName || ''].filter(Boolean).join(' ').trim();
    if (!q) return '';
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`;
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
        offlineQueue.shift();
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

  function saveItem(tripId, rawItem) {
    if (!tripId) return null;
    const clean = normalizeItem({ ...rawItem, updatedAt: Date.now() });
    if (!clean.title) return null;
    if (!storeMap[tripId] || typeof storeMap[tripId] !== 'object') storeMap[tripId] = {};
    storeMap[tripId][clean.id] = clean;
    persistLocalMap();
    markEcho(tripId, clean.id);
    notifyListeners(tripId);
    enqueueAndSend({ kind: 'item', tripId, id: clean.id, data: clean });
    return clean;
  }

  function deleteItem(tripId, itemId) {
    if (!tripId || !itemId || !storeMap[tripId]?.[itemId]) return null;
    const backup = { ...storeMap[tripId][itemId] };
    delete storeMap[tripId][itemId];
    persistLocalMap();
    markEcho(tripId, itemId);
    notifyListeners(tripId);
    enqueueAndSend({ kind: 'item', tripId, id: itemId, data: null });
    return backup;
  }

  function importItems(tripId, rawList = [], { replace = false } = {}) {
    if (!tripId || !Array.isArray(rawList)) return 0;
    const nextBag = replace ? {} : { ...(storeMap[tripId] || {}) };
    let count = 0;
    for (const r of rawList) {
      if (!r || !String(r.title || '').trim()) continue;
      const clean = normalizeItem({ ...r, updatedAt: Date.now() });
      nextBag[clean.id] = clean;
      markEcho(tripId, clean.id);
      count++;
    }
    if (count === 0) return 0;
    markEcho(tripId, '*');
    storeMap[tripId] = nextBag;
    persistLocalMap();
    notifyListeners(tripId);
    enqueueAndSend({ kind: 'replace', tripId, id: '*', data: nextBag });
    return count;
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
    if (!text) return { title: '', mapUrl: '' };

    const urlMatch = text.match(/https?:\/\/[^\s<>"']+/i);
    const mapUrl = urlMatch ? urlMatch[0].replace(/[),.;]+$/, '') : '';
    let remainder = mapUrl ? text.replace(urlMatch[0], ' ').trim() : text;
    remainder = remainder.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)[0] || '';
    remainder = remainder.replace(/^[-–—•·:\s]+|[-–—•·:\s]+$/g, '').trim();

    let title = remainder;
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

    return { title: title.slice(0, 120), mapUrl: safeUrl(mapUrl) };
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

  function refreshTravelTileInDom() {
    const app = window.app;
    if (!app || app.tab !== 'travel') return;
    const trip = resolveCurrentTrip(app);
    if (!trip) return;
    const main = document.getElementById('main-root');
    if (!main) return;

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
            ? `<button type="button" data-it-tile-act="nav" data-url="${escHtml(navUrl)}" class="hub-cta-btn">📍 נווט</button>
               <button type="button" data-it-tile-act="add" class="hub-mic-btn" title="הוסף תחנה" aria-label="הוסף תחנה">＋</button>`
            : `<button type="button" data-it-tile-act="add" class="hub-cta-btn">+ תחנה ללו״ז</button>`}
        </div>
      `;
      return;
    }

    if (app.travelView === 'expenses' || app.travelView === 'balance') {
      const subhead = main.querySelector('.travel-subhead');
      if (subhead && !subhead.querySelector('.pd-it-cash-shortcut')) {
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
            ${url ? `<button type="button" data-it-peek-act="nav" data-url="${escHtml(url)}" class="peek-act-btn" title="נווט">📍</button>` : ''}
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
      itineraryModPromise = import('./trip-itinerary.js').catch((err) => {
        itineraryModPromise = null;
        throw err;
      });
    }
    return itineraryModPromise;
  }

  async function openItineraryFull(opts = {}) {
    const app = window.app;
    const trip = resolveCurrentTrip(app);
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

  function bindGlobalEvents() {
    document.addEventListener('click', (e) => {
      const tileActBtn = e.target?.closest?.('[data-it-tile-act]');
      if (tileActBtn) {
        if (window.app?.peekActive || window.app?.suppressNextClick) return;
        e.preventDefault();
        e.stopPropagation();
        const act = tileActBtn.dataset.itTileAct;
        if (act === 'nav' && tileActBtn.dataset.url) {
          window.open(tileActBtn.dataset.url, '_blank', 'noopener,noreferrer');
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
        if (act === 'nav' && peekBtn.dataset.url) {
          window.open(peekBtn.dataset.url, '_blank', 'noopener,noreferrer');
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
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        flushQueue();
        const tid = resolveCurrentTrip(window.app)?.id;
        if (tid && window.app?.tab === 'travel') syncFromCloud(tid, true);
      }
    });

    const mainEl = document.getElementById('main-root');
    if (mainEl && typeof MutationObserver !== 'undefined') {
      let t = null;
      const obs = new MutationObserver(() => {
        if (t || window.app?.tab !== 'travel') return;
        t = setTimeout(() => { t = null; refreshTravelTileInDom(); }, 40);
      });
      obs.observe(mainEl, { childList: true, subtree: false });
    }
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
    resolveCurrentTrip,
    getTripItems,
    getTripDays,
    saveItem,
    deleteItem,
    importItems,
    syncFromCloud,
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); }
  };

  window.PulseItinerary = {
    version: ITINERARY_VER,
    open: openItineraryFull,
    refreshTile: refreshTravelTileInDom
  };

  bindGlobalEvents();
  tryHookApp(0);
}
