// Pulse Duo v6.6.0 — Data Integrity Hardening (P0/P1/P2) & Visual Polish Runtime
import {
  KEYS, USERS, DEFAULT_WORK_SCHEDULES, HEB_MONTHS, HEB_DOW_FULL,
  todayISO, addDaysISO, parseLocalDate, formatShortHebDate, timeToMin, minToTime,
  normTask, normExpense, normShoppingItem, normShopStat,
  normTrip, normTripExpense, normCalendarEvent, normWorkSchedule,
  esc
} from './constants.js';
import { CalendarEngine } from './calendar.js';
import { CloudSyncEngine, FxEngine, FeedbackEngine } from './engines.js';

const V65_VERSION = '6.6.0';
const SNAPSHOT_TS_KEY = 'ra_v65_last_snapshot_day';
const HEB_MONTHS_SHORT = ['ינו׳', 'פבר׳', 'מרץ', 'אפר׳', 'מאי', 'יוני', 'יולי', 'אוג׳', 'ספט׳', 'אוק׳', 'נוב׳', 'דצמ׳'];
const SEED_IDS = new Set(['welcome_rabbi', 'welcome_tami4']);
const VALID_COLLECTIONS = ['tasks', 'expenses', 'shopping', 'shop_stats', 'trips', 'trip_expenses', 'events', 'work_schedule', 'audit'];

// =========================================================================
// 1. Data-Safe Normalizers (P0-2, P0-3, P2-1, P2-2)
// =========================================================================

export function safeNormTask(raw = {}, actor = 'ronen', prev = null) {
  const base = normTask(raw, actor);
  const rawRec = raw?.recurrence !== undefined ? raw.recurrence : prev?.recurrence;
  const rec = ['weekly', 'monthly', 'yearly'].includes(rawRec) ? rawRec : '';
  return { ...base, recurrence: rec };
}

export function safeNormExpense(raw = {}, prev = null) {
  const base = normExpense(raw);
  const createdAt = raw?.createdAt || prev?.createdAt || base.updatedAt || new Date().toISOString();
  return { ...base, createdAt };
}

// P0-3: Preserve past-midnight endTime (e.g. 21:00 -> 02:00 next day) whenever endDate > date
export function safeNormCalendarEvent(raw = {}, actor = 'ronen') {
  const base = normCalendarEvent(raw, actor);
  if (base.allDay || !base.startTime) return base;
  const rawEnd = /^\d{2}:\d{2}$/.test(String(raw?.endTime || '')) ? String(raw.endTime) : '';
  const sMin = timeToMin(base.startTime);
  const eMin = timeToMin(rawEnd);
  if (sMin !== null && eMin !== null && eMin <= sMin) {
    const endDate = base.endDate > base.date ? base.endDate : addDaysISO(base.date, 1);
    return { ...base, endDate, endTime: rawEnd };
  }
  return base;
}

function sanitizeShiftBlocks(arr) {
  if (!Array.isArray(arr)) return [];
  return arr
    .map(b => ({
      start: /^\d{2}:\d{2}$/.test(String(b?.start || '')) ? String(b.start) : '',
      end: /^\d{2}:\d{2}$/.test(String(b?.end || '')) ? String(b.end) : ''
    }))
    .filter(b => {
      const sm = timeToMin(b.start), em = timeToMin(b.end);
      return sm !== null && em !== null && em > sm;
    })
    .slice(0, 6);
}

// P0-2: Decode Firebase RTDB { __off: true } sentinels & hasSaved flag so empty days NEVER revert to defaults
export function decodeWorkSchedule(raw = {}, partnerId = 'ronen') {
  const def = DEFAULT_WORK_SCHEDULES[partnerId] || DEFAULT_WORK_SCHEDULES.ronen;
  const hasSaved = Boolean(raw && (raw.hasSaved || raw.updatedAt));
  const days = {};
  for (let d = 0; d < 7; d++) {
    const src = raw?.days?.[d] ?? raw?.days?.[String(d)];
    if (src && typeof src === 'object' && src.__off === true) {
      days[d] = [];
    } else if (Array.isArray(src)) {
      days[d] = sanitizeShiftBlocks(src);
    } else if (hasSaved) {
      // Saved schedule where Firebase RTDB stripped an empty array -> explicit day off!
      days[d] = [];
    } else {
      days[d] = (def.days[d] || []).map(b => ({ ...b }));
    }
  }
  const overrides = {};
  if (raw && raw.overrides && typeof raw.overrides === 'object') {
    for (const [dt, val] of Object.entries(raw.overrides)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dt)) continue;
      if (val && typeof val === 'object' && val.__off === true) {
        overrides[dt] = [];
      } else if (Array.isArray(val)) {
        overrides[dt] = sanitizeShiftBlocks(val);
      }
    }
  }
  const rawFriMode = raw?.fridayMode;
  const fridayMode = ['off', 'every', 'alternate'].includes(rawFriMode)
    ? rawFriMode
    : ((days[5] && days[5].length) ? 'every' : 'off');
  const fridayAnchor = /^\d{4}-\d{2}-\d{2}$/.test(String(raw?.fridayAnchor || ''))
    ? String(raw.fridayAnchor)
    : '';
  return {
    id: partnerId,
    enabled: raw?.enabled !== undefined ? Boolean(raw.enabled) : true,
    hasSaved: hasSaved || true,
    days,
    overrides,
    fridayMode,
    fridayAnchor,
    updatedAt: raw?.updatedAt || new Date().toISOString()
  };
}

// P0-2: Encode empty arrays as { __off: true } before writing work_schedule to Firebase RTDB
export function encodeWorkScheduleForWire(sched = {}, partnerId = 'ronen') {
  const clean = decodeWorkSchedule(sched, partnerId);
  const wireDays = {};
  for (let d = 0; d < 7; d++) {
    const arr = Array.isArray(clean.days[d]) ? clean.days[d] : [];
    wireDays[String(d)] = arr.length ? arr : { __off: true };
  }
  const wireOverrides = {};
  if (clean.overrides && typeof clean.overrides === 'object') {
    for (const [dt, arr] of Object.entries(clean.overrides)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dt)) continue;
      wireOverrides[dt] = (Array.isArray(arr) && arr.length) ? arr : { __off: true };
    }
  }
  return {
    id: clean.id || partnerId,
    enabled: Boolean(clean.enabled),
    hasSaved: true,
    days: wireDays,
    overrides: wireOverrides,
    fridayMode: clean.fridayMode || ((clean.days[5] && clean.days[5].length) ? 'every' : 'off'),
    fridayAnchor: clean.fridayAnchor || '',
    updatedAt: clean.updatedAt || new Date().toISOString()
  };
}

function workScheduleContentHash(sched = {}) {
  const d = {};
  for (let i = 0; i < 7; i++) d[i] = sched?.days?.[i] || [];
  const oKeys = Object.keys(sched?.overrides || {}).sort();
  const o = {};
  for (const k of oKeys) o[k] = sched.overrides[k] || [];
  return JSON.stringify({
    enabled: Boolean(sched?.enabled),
    days: d,
    overrides: o,
    fridayMode: sched?.fridayMode || ((d[5] && d[5].length) ? 'every' : 'off'),
    fridayAnchor: sched?.fridayAnchor || ''
  });
}

function parseStampMs(obj) {
  if (!obj || typeof obj !== 'object') return 0;
  if (typeof obj.ts === 'number') return obj.ts;
  const iso = obj.updatedAt || obj.createdAt || '';
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : 0;
}

async function fetchWithTimeout(url, options = {}, ms = 8500) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    return await fetch(url, { ...options, signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

function hasOnlySeedTasks(tasksMap = {}) {
  const ids = Object.keys(tasksMap || {});
  return ids.length > 0 && ids.every(id => SEED_IDS.has(id));
}

// =========================================================================
// 2. Main Hardening Installer (runs synchronously right after app.js)
// =========================================================================

export function applyV65Hardening(app) {
  if (!app || app._v65Applied) return;
  app._v65Applied = true;
  const Proto = Object.getPrototypeOf(app);

  // --- 2.1 Ensure CloudSyncEngine runtime state fields exist ---
  const cloud = app.cloud;
  if (cloud) {
    if (!cloud._keyLocks) cloud._keyLocks = new Map();
    if (!cloud.inFlightWrites) cloud.inFlightWrites = new Map();
    if (!cloud._flushingPromise) cloud._flushingPromise = null;
    if (!Array.isArray(cloud.queue)) cloud.queue = [];
    // Purge any stale audit entries previously queued so they never block real data
    const filteredQ = cloud.queue.filter(it => it && it.col && it.col !== 'audit' && it.id);
    if (filteredQ.length !== cloud.queue.length) {
      cloud.queue = filteredQ;
      cloud.saveQueue();
    }
  }

  // --- 2.2 Re-hydrate raw localStorage for events, work_schedule, expenses (P0-2, P0-3, P2-2) ---
  try {
    const rawEv = JSON.parse(localStorage.getItem(KEYS.EVENTS) || 'null');
    if (rawEv && typeof rawEv === 'object') {
      const fixedEv = {};
      for (const [k, v] of Object.entries(rawEv)) {
        if (v) {
          const ev = safeNormCalendarEvent({ ...v, id: v.id || k }, app.user);
          fixedEv[ev.id] = ev;
        }
      }
      app.eventsMap = fixedEv;
    }
    const rawWs = JSON.parse(localStorage.getItem(KEYS.WORK_SCHEDULE) || 'null');
    if (rawWs && typeof rawWs === 'object') {
      if (rawWs.ronen) app.workSchedules.ronen = decodeWorkSchedule(rawWs.ronen, 'ronen');
      if (rawWs.adi) app.workSchedules.adi = decodeWorkSchedule(rawWs.adi, 'adi');
    }
    const rawExp = JSON.parse(localStorage.getItem(KEYS.EXPENSES) || 'null');
    if (rawExp && typeof rawExp === 'object') {
      const fixedExp = {};
      for (const [k, v] of Object.entries(rawExp)) {
        if (v) {
          const ex = safeNormExpense({ ...v, id: v.id || k });
          fixedExp[ex.id] = ex;
        }
      }
      app.expensesMap = fixedExp;
    }
  } catch {}

  // --- 2.3 Hardened CloudSyncEngine (P0-1, P0-2, P0-4, P1-1, P1-3, P1-4) ---
  CloudSyncEngine.prototype.enqueueWrite = function (col, id, data) {
    // P0-1: Audit logs are best-effort and NEVER enter the persistent offline queue
    if (col === 'audit') return;
    if (!Array.isArray(this.queue)) this.queue = [];
    const idx = this.queue.findIndex(it => it.col === col && it.id === id);
    const entry = { col, id, data, queuedAt: Date.now() };
    if (idx !== -1) this.queue[idx] = entry;
    else this.queue.push(entry);
    if (this.queue.length > 500) this.queue = this.queue.slice(-500);
    this.saveQueue();
    this.app.syncCloudQueueBadge();
  };

  CloudSyncEngine.prototype._sendSingleWire = async function (col, id, data) {
    if (!this.base) return { ok: false, auth: false };
    const wireData = (col === 'work_schedule' && data !== null)
      ? encodeWorkScheduleForWire(data, id)
      : data;
    this.markLocalWrite(col, id, data === null ? 'DEL' : (data.updatedAt || data.ts || ''));
    try {
      const res = await fetchWithTimeout(`${this.base}/${col}/${encodeURIComponent(id)}.json`, {
        method: wireData === null ? 'DELETE' : 'PUT',
        headers: wireData === null ? {} : { 'Content-Type': 'application/json' },
        body: wireData === null ? undefined : JSON.stringify(wireData)
      }, 8500);
      if (this.isAuthStatus(res.status)) {
        return { ok: false, auth: true };
      }
      if (!res.ok) return { ok: false, auth: false };
      this.lastActivityTs = Date.now();
      this.app.setCloudStatus('online');
      return { ok: true, auth: false };
    } catch {
      return { ok: false, auth: false };
    }
  };

  // P1-1: Strict per-key serialization + inFlightWrites tracking (P0-4)
  CloudSyncEngine.prototype.atomicWrite = function (col, id, data) {
    if (!this.base) return Promise.resolve(false);
    if (!this._keyLocks) this._keyLocks = new Map();
    if (!this.inFlightWrites) this.inFlightWrites = new Map();
    const key = `${col}/${id}`;

    // Track latest desired state immediately so concurrent connect() cannot wipe it
    if (col !== 'audit') {
      this.inFlightWrites.set(key, { col, id, data, ts: Date.now() });
    }

    const prev = this._keyLocks.get(key) || Promise.resolve();
    const job = prev.then(async () => {
      const res = await this._sendSingleWire(col, id, data);
      const curInFlight = this.inFlightWrites.get(key);
      if (curInFlight && curInFlight.data === data) {
        this.inFlightWrites.delete(key);
      }
      if (res.ok) return true;
      if (res.auth) {
        this.enqueueWrite(col, id, data);
        this.handleAuthFailure();
        return false;
      }
      this.enqueueWrite(col, id, data);
      if (col !== 'audit') this.app.setCloudStatus('error');
      return false;
    });

    const settled = job.catch(() => false);
    this._keyLocks.set(key, settled);
    settled.finally(() => {
      if (this._keyLocks.get(key) === settled) this._keyLocks.delete(key);
    });
    return job;
  };

  // P0-1: Persistent Ack-Only Flush — NEVER removes an item from localStorage before HTTP 200 ack!
  CloudSyncEngine.prototype.flushQueue = function () {
    if (this._flushingPromise) return this._flushingPromise;
    if (!this.base || !this.queue?.length || this.app.cloudStatus === 'auth_error') {
      return Promise.resolve(0);
    }

    this._flushingPromise = (async () => {
      let flushed = 0;
      let guard = 0;
      while (this.queue.length > 0 && this.app.cloudStatus !== 'auth_error' && guard < 600) {
        guard++;
        const head = this.queue[0];
        if (!head || !head.col || !head.id || head.col === 'audit') {
          this.queue.shift();
          this.saveQueue();
          continue;
        }
        const res = await this._sendSingleWire(head.col, head.id, head.data);
        if (res.auth) {
          this.handleAuthFailure();
          break;
        }
        if (!res.ok) {
          this.app.setCloudStatus('error');
          break; // Item remains intact at head of queue in localStorage!
        }
        // Remove ONLY if head is still the exact item we just acked
        if (this.queue[0] === head) {
          this.queue.shift();
          this.saveQueue();
          this.app.syncCloudQueueBadge();
        }
        flushed++;
      }
      return flushed;
    })().finally(() => {
      this._flushingPromise = null;
      this.app.syncCloudQueueBadge();
    });

    return this._flushingPromise;
  };

  // P1-3: Single-request cloud pruning of excess audit entries (>80 -> keep newest 60)
  CloudSyncEngine.prototype.pruneCloudAudit = async function (rawAuditObj) {
    if (!this.base || !rawAuditObj || typeof rawAuditObj !== 'object') return;
    const entries = Object.entries(rawAuditObj)
      .filter(([, v]) => v && typeof v === 'object')
      .sort((a, b) => (b[1].ts || 0) - (a[1].ts || 0));
    if (entries.length <= 80) return;
    const patchBody = {};
    for (const [k] of entries.slice(60)) patchBody[k] = null;
    try {
      await fetchWithTimeout(`${this.base}/audit.json`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patchBody)
      }, 6000);
    } catch {}
  };

  // Daily Cloud Safety Snapshot (free rollback point once every 24h)
  CloudSyncEngine.prototype.maybeWriteDailySnapshot = async function () {
    if (!this.base || this.app.cloudStatus !== 'online') return;
    const today = todayISO(0);
    try {
      if (localStorage.getItem(SNAPSHOT_TS_KEY) === today) return;
    } catch {}
    const totalCount =
      Object.keys(this.app.tasksMap || {}).length +
      Object.keys(this.app.expensesMap || {}).length +
      Object.keys(this.app.shoppingMap || {}).length +
      Object.keys(this.app.eventsMap || {}).length +
      Object.keys(this.app.tripsMap || {}).length;
    if (totalCount === 0 || (hasOnlySeedTasks(this.app.tasksMap) && totalCount <= 2)) return;

    const snap = {
      version: V65_VERSION,
      savedAt: new Date().toISOString(),
      savedBy: this.app.user,
      tasks: this.app.tasksMap,
      expenses: this.app.expensesMap,
      shopping: this.app.shoppingMap,
      shop_stats: this.app.shopStatsMap,
      trips: this.app.tripsMap,
      trip_expenses: this.app.tripExpensesMap,
      events: this.app.eventsMap,
      work_schedule: {
        ronen: encodeWorkScheduleForWire(this.app.workSchedules.ronen, 'ronen'),
        adi: encodeWorkScheduleForWire(this.app.workSchedules.adi, 'adi')
      }
    };
    try {
      const res = await fetchWithTimeout(`${this.base}/snapshots/latest.json`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(snap)
      }, 8500);
      if (res && res.ok) {
        try { localStorage.setItem(SNAPSHOT_TS_KEY, today); } catch {}
      }
    } catch {}
  };

  // P0-1 + P0-4: Hardened connect() — awaits flush, overlays queue+inFlight, NEVER PUT-wipes non-null root
  CloudSyncEngine.prototype.connect = async function (opts = {}) {
    const force = Boolean(opts && opts.force);
    if (!this.base) {
      this.disconnect();
      this.app.setCloudStatus('offline');
      return;
    }
    if (!force && this.es && this.es.readyState === 1 && !this.queue.length && !(this.inFlightWrites?.size) && this.app.cloudStatus === 'online' && (Date.now() - (this.lastActivityTs || 0) < 90000)) {
      return;
    }
    if (this._isConnecting) return;
    this._isConnecting = true;
    this.disconnect();
    this.app.setCloudStatus('connecting');

    try {
      // STEP 1: Wait for any in-flight flush, then flush pending offline queue BEFORE pulling root
      let flushedCount = 0;
      if (this._flushingPromise) {
        flushedCount += await this._flushingPromise;
      }
      if (this.queue.length) {
        flushedCount += await this.flushQueue();
        if (this.app.cloudStatus === 'auth_error') return;
      }

      // STEP 2: Fetch cloud root with strict timeout
      const res = await fetchWithTimeout(`${this.base}.json`, {}, 9000);
      if (this.isAuthStatus(res.status)) { this.handleAuthFailure(); return; }
      if (!res.ok) throw new Error(res.status);
      let data = await res.json();

      // P0-4: Seed ONLY if Firebase node is genuinely empty (data === null) — never wipe partial roots!
      if (data === null) {
        const mig = !this.app.cloudSecret ? await this.tryMigrateFromV3() : null;
        if (mig) {
          data = mig;
        } else {
          const realTasks = hasOnlySeedTasks(this.app.tasksMap) ? {} : this.app.tasksMap;
          const hasRealLocalData = Boolean(
            Object.keys(realTasks).length ||
            Object.keys(this.app.expensesMap).length ||
            Object.keys(this.app.shoppingMap).length ||
            Object.keys(this.app.tripsMap).length ||
            Object.keys(this.app.eventsMap).length
          );
          if (hasRealLocalData) {
            const seed = {
              tasks: realTasks,
              expenses: this.app.expensesMap,
              shopping: this.app.shoppingMap,
              shop_stats: this.app.shopStatsMap,
              trips: this.app.tripsMap,
              trip_expenses: this.app.tripExpensesMap,
              events: this.app.eventsMap,
              work_schedule: {
                ronen: encodeWorkScheduleForWire(this.app.workSchedules.ronen, 'ronen'),
                adi: encodeWorkScheduleForWire(this.app.workSchedules.adi, 'adi')
              },
              fx_cache: this.app.fxCache
            };
            const patchRes = await fetchWithTimeout(`${this.base}.json`, {
              method: 'PATCH',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(seed)
            }, 9000);
            if (this.isAuthStatus(patchRes.status)) { this.handleAuthFailure(); return; }
            data = seed;
          }
        }
      }

      // STEP 3: Overlay BOTH still-queued AND in-flight local edits onto snapshot before hydrating
      if (data && typeof data === 'object') {
        const overlayList = [
          ...(this.queue || []),
          ...Array.from((this.inFlightWrites || new Map()).values())
        ];
        for (const it of overlayList) {
          if (!it || !it.col || !it.id || it.col === 'audit') continue;
          if (!data[it.col] || typeof data[it.col] !== 'object') data[it.col] = {};
          if (it.data === null) delete data[it.col][it.id];
          else data[it.col][it.id] = it.data;
        }
        if (data.audit && typeof data.audit === 'object') {
          this.pruneCloudAudit(data.audit);
        }
        this.app.hydrateFromCloudRoot(data);
      }

      this.lastActivityTs = Date.now();
      this.app.cloudAuthAlerted = false;
      this.app.setCloudStatus('online');
      this.openEventStream();
      this.maybeWriteDailySnapshot();

      if (flushedCount > 0) {
        this.app.toast(`☁️ ${flushedCount} שינויים מאופליין סונכרנו לענן`, 'emerald');
      }
    } catch {
      this.app.setCloudStatus('error');
      this.scheduleReconnect();
    } finally {
      this._isConnecting = false;
    }
  };

  // --- 2.4 Hardened Hydration & SSE Stream Handling (P0-2, P0-3, P1-2, P1-3, P2-1, P2-2, P2-3) ---
  Proto.hydrateFromCloudRoot = function (root) {
    if (!root || typeof root !== 'object') return;
    const nextTasks = {}, nextExp = {}, nextShop = {}, nextShopStats = {}, nextTrips = {}, nextTripExp = {}, nextEvents = {};

    if (root.tasks && typeof root.tasks === 'object') {
      Object.entries(root.tasks).forEach(([k, v]) => {
        if (v) { const t = safeNormTask({ ...v, id: v.id || k }, this.user, this.tasksMap[k]); nextTasks[t.id] = t; }
      });
    }
    if (root.expenses && typeof root.expenses === 'object') {
      Object.entries(root.expenses).forEach(([k, v]) => {
        if (v) { const e = safeNormExpense({ ...v, id: v.id || k }, this.expensesMap[k]); nextExp[e.id] = e; }
      });
    }
    if (root.shopping && typeof root.shopping === 'object') {
      Object.entries(root.shopping).forEach(([k, v]) => {
        if (v) { const s = normShoppingItem({ ...v, id: v.id || k }, this.user); nextShop[s.id] = s; }
      });
    }
    if (root.shop_stats && typeof root.shop_stats === 'object') {
      Object.entries(root.shop_stats).forEach(([k, v]) => {
        if (v) { const ns = normShopStat({ ...v, id: v.id || k }, k); nextShopStats[ns.id] = ns; }
      });
    }
    if (root.trips && typeof root.trips === 'object') {
      Object.entries(root.trips).forEach(([k, v]) => {
        if (v) { const tr = normTrip({ ...v, id: v.id || k }, this.user); nextTrips[tr.id] = tr; }
      });
    }
    if (root.trip_expenses && typeof root.trip_expenses === 'object') {
      Object.entries(root.trip_expenses).forEach(([k, v]) => {
        if (v) { const te = normTripExpense({ ...v, id: v.id || k }, this.user); nextTripExp[te.id] = te; }
      });
    }
    if (root.events && typeof root.events === 'object') {
      Object.entries(root.events).forEach(([k, v]) => {
        if (v) { const ev = safeNormCalendarEvent({ ...v, id: v.id || k }, this.user); nextEvents[ev.id] = ev; }
      });
    }
    if (root.work_schedule && typeof root.work_schedule === 'object') {
      if (root.work_schedule.ronen) this.workSchedules.ronen = decodeWorkSchedule(root.work_schedule.ronen, 'ronen');
      if (root.work_schedule.adi) this.workSchedules.adi = decodeWorkSchedule(root.work_schedule.adi, 'adi');
    }
    if (root.fx_cache && root.fx_cache.rates && (!this.fxCache.date || (root.fx_cache.date || '') > (this.fxCache.date || ''))) {
      this.fxCache = root.fx_cache;
      FxEngine.saveCache(this.fxCache);
    }

    this.tasksMap = nextTasks;
    this.expensesMap = nextExp;
    this.shoppingMap = nextShop;
    this.shopStatsMap = nextShopStats;
    this.tripsMap = nextTrips;
    this.tripExpensesMap = nextTripExp;
    this.eventsMap = nextEvents;

    // P1-3: Keep only newest 60 audit entries locally so localStorage never bloats
    if (root.audit && typeof root.audit === 'object') {
      const sorted = Object.entries(root.audit)
        .filter(([, v]) => v && typeof v === 'object')
        .sort((a, b) => (b[1].ts || 0) - (a[1].ts || 0))
        .slice(0, 60);
      const nextAudit = {};
      for (const [k, v] of sorted) nextAudit[k] = v;
      this.auditMap = nextAudit;
    }

    if (!this.userNavigated && !this.explicitTabFromUrl && !this.shopMode && this.tab !== 'travel' && this.activeTrip) {
      this.tab = 'travel';
      this.travelView = 'hub';
      this.currentTripId = this.activeTrip.id;
      this.saveLocalImmediate(false);
      this.renderHeader();
      this.renderMain();
      this.renderNav();
      return;
    }
    this.saveLocalImmediate(false);
    this.renderHeader();
    this.renderNav();
    this.renderMainPreservingFocus();
    this.refreshPeekIfOpen();
  };

  // Helper for P2-3: safe single-record refresh when receiving deep SSE paths (parts.length >= 3)
  Proto._refreshSingleRecordFromCloud = async function (col, id) {
    if (!this.cloud?.base || !col || !id) return;
    try {
      const res = await fetchWithTimeout(`${this.cloud.base}/${col}/${encodeURIComponent(id)}.json`, {}, 6000);
      if (!res.ok) return;
      const fresh = await res.json();
      this.applyCloudStreamDelta(`/${col}/${id}`, fresh, false);
    } catch {}
  };

  Proto.applyCloudStreamDelta = function (path, data, isPatch) {
    if (path === '/') {
      if (isPatch && data && typeof data === 'object') {
        VALID_COLLECTIONS.forEach(col => {
          if (data[col] !== undefined) this.applyCloudStreamDelta('/' + col, data[col], false);
        });
      } else if (data) {
        this.hydrateFromCloudRoot(data);
      }
      return;
    }

    const parts = path.split('/').filter(Boolean);
    const col = parts[0], id = parts[1];
    if (parts.length === 2 && this.cloud.isEcho(col, id, data)) return;

    // P2-3: Never blindly smash nested objects/arrays on deep paths — refetch clean parent record
    if (parts.length >= 3 && id) {
      this._refreshSingleRecordFromCloud(col, id);
      return;
    }

    // P1-2: Do not let stale SSE events clobber an active local pending/in-flight edit
    if (parts.length === 2 && col !== 'audit') {
      const key = `${col}/${id}`;
      const pending = (this.cloud?.inFlightWrites?.has(key)) || (this.cloud?.queue || []).some(q => q.col === col && q.id === id);
      if (pending) return;
    }

    if (col === 'work_schedule') {
      if (parts.length === 1 && data && typeof data === 'object') {
        if (data.ronen) this.workSchedules.ronen = decodeWorkSchedule(data.ronen, 'ronen');
        if (data.adi) this.workSchedules.adi = decodeWorkSchedule(data.adi, 'adi');
      } else if (parts.length === 2 && (id === 'ronen' || id === 'adi') && data) {
        const inc = decodeWorkSchedule(data, id);
        if (parseStampMs(inc) >= parseStampMs(this.workSchedules[id]) - 1000) {
          this.workSchedules[id] = inc;
        }
      }
      this._dirtyKeys.add('work_schedule');
      this.saveLocalImmediate(true);
      if (this.tab === 'calendar' || this.tab === 'hub') this.renderMainPreservingFocus();
      return;
    }

    const map = col === 'tasks' ? this.tasksMap
      : col === 'expenses' ? this.expensesMap
      : col === 'shopping' ? this.shoppingMap
      : col === 'shop_stats' ? this.shopStatsMap
      : col === 'trips' ? this.tripsMap
      : col === 'trip_expenses' ? this.tripExpensesMap
      : col === 'events' ? this.eventsMap
      : col === 'audit' ? this.auditMap
      : null;
    if (!map) return;

    const normCol = (val, key, prev) =>
      col === 'tasks' ? safeNormTask({ ...val, id: key }, this.user, prev)
      : col === 'expenses' ? safeNormExpense({ ...val, id: key }, prev)
      : col === 'shopping' ? normShoppingItem({ ...val, id: key }, this.user)
      : col === 'shop_stats' ? normShopStat({ ...val, id: key }, key)
      : col === 'trips' ? normTrip({ ...val, id: key }, this.user)
      : col === 'trip_expenses' ? normTripExpense({ ...val, id: key }, this.user)
      : col === 'events' ? safeNormCalendarEvent({ ...val, id: key }, this.user)
      : val;

    if (parts.length === 1) {
      const obj = {};
      if (data && typeof data === 'object') {
        const entries = Object.entries(data).filter(([, v]) => Boolean(v));
        const limited = col === 'audit'
          ? entries.sort((a, b) => (b[1].ts || 0) - (a[1].ts || 0)).slice(0, 60)
          : entries;
        limited.forEach(([k, v]) => { obj[k] = normCol(v, k, map[k]); });
      }
      if (col === 'tasks') this.tasksMap = obj;
      else if (col === 'expenses') this.expensesMap = obj;
      else if (col === 'shopping') this.shoppingMap = obj;
      else if (col === 'shop_stats') this.shopStatsMap = obj;
      else if (col === 'trips') this.tripsMap = obj;
      else if (col === 'trip_expenses') this.tripExpensesMap = obj;
      else if (col === 'events') this.eventsMap = obj;
      else this.auditMap = obj;
    } else if (parts.length === 2) {
      if (data === null) {
        delete map[id];
      } else {
        const candidate = normCol(isPatch && map[id] ? { ...map[id], ...data } : data, id, map[id]);
        // P1-2: LWW check — ignore strictly older incoming records
        if (col !== 'audit' && map[id] && parseStampMs(candidate) > 0 && parseStampMs(map[id]) > parseStampMs(candidate) + 1000) {
          return;
        }
        map[id] = candidate;
        if (col === 'audit') {
          const sorted = Object.values(this.auditMap).sort((a, b) => (b.ts || 0) - (a.ts || 0));
          if (sorted.length > 60) sorted.slice(60).forEach(o => delete this.auditMap[o.id]);
        }
      }
    }

    this._dirtyKeys.add(col);
    this.saveLocalImmediate(true);
    if (col === 'audit') return;
    if (col === 'trips') { this.renderHeader(); this.renderNav(); }
    this.renderMainPreservingFocus();
    this.refreshPeekIfOpen();
  };

  // --- 2.5 Zero-Delay Persistence, Partner Isolation, CreatedAt & Quota Warning (P0-2, P1-2, P1-3, P2-1, P2-2, P2-4) ---
  const origSaveLocalImmediate = Proto.saveLocalImmediate;
  Proto.saveLocalImmediate = function (onlyDirty = false) {
    if (this.saveTimer) { clearTimeout(this.saveTimer); this.saveTimer = null; }
    const writeAll = !onlyDirty || this._dirtyKeys.has('__all__') || this._dirtyKeys.size === 0;
    const should = (k) => writeAll || this._dirtyKeys.has(k);
    const writers = [
      ['tasks', () => localStorage.setItem(KEYS.TASKS, JSON.stringify(this.tasksMap))],
      ['expenses', () => localStorage.setItem(KEYS.EXPENSES, JSON.stringify(this.expensesMap))],
      ['shopping', () => localStorage.setItem(KEYS.SHOPPING, JSON.stringify(this.shoppingMap))],
      ['shop_history', () => localStorage.setItem(KEYS.SHOP_HISTORY, JSON.stringify((this.shopHistory || []).slice(0, 150)))],
      ['shop_stats', () => localStorage.setItem(KEYS.SHOP_STATS, JSON.stringify(this.shopStatsMap))],
      ['trips', () => localStorage.setItem(KEYS.TRIPS, JSON.stringify(this.tripsMap))],
      ['trip_expenses', () => localStorage.setItem(KEYS.TRIP_EXPENSES, JSON.stringify(this.tripExpensesMap))],
      ['events', () => localStorage.setItem(KEYS.EVENTS, JSON.stringify(this.eventsMap))],
      ['work_schedule', () => localStorage.setItem(KEYS.WORK_SCHEDULE, JSON.stringify(this.workSchedules))],
      ['cal_opts', () => localStorage.setItem(KEYS.CAL_OPTS, JSON.stringify(this.calOpts))],
      ['visuals', () => localStorage.setItem(KEYS.VISUALS, JSON.stringify(this.visuals))],
      ['audit', () => localStorage.setItem(KEYS.AUDIT, JSON.stringify(this.auditMap))],
      ['settings', () => localStorage.setItem(KEYS.SETTINGS, JSON.stringify(this.settings))],
      ['start_tab', () => localStorage.setItem(KEYS.START_TAB, this.startTab)],
      ['hub_tiles', () => localStorage.setItem(KEYS.HUB_TILES, JSON.stringify(this.hubTiles))]
    ];
    const runWrites = () => {
      for (const [k, fn] of writers) {
        if (should(k)) fn();
      }
    };
    try {
      runWrites();
      this._dirtyKeys.clear();
    } catch {
      try {
        const recent = Object.values(this.auditMap || {}).sort((a, b) => (b.ts || 0) - (a.ts || 0)).slice(0, 10);
        this.auditMap = {};
        for (const a of recent) this.auditMap[a.id] = a;
        runWrites();
        this._dirtyKeys.clear();
      } catch {
        // P1-3: Never swallow localStorage failure silently!
        this.toast('⚠️ האחסון המקומי בטלפון מלא — הורד גיבוי JSON', 'rose', null, 8000);
      }
    }
  };

  // P2-4: Immediate 0ms targeted writes eliminate the 120ms loss window on iOS swipe-up
  Proto.saveLocal = function (...keys) {
    if (keys.length) {
      for (const k of keys) this._dirtyKeys.add(k);
    } else {
      this._dirtyKeys.add('__all__');
    }
    this.saveLocalImmediate(true);
  };

  // P2-2: Preserve immutable createdAt on expense edits
  const origSaveExpense = Proto.saveExpense;
  Proto.saveExpense = function (exp, verb = 'רשם/ה הוצאה') {
    const prev = exp?.id ? this.expensesMap[exp.id] : null;
    const clean = safeNormExpense({ ...exp, updatedAt: new Date().toISOString() }, prev);
    this.expensesMap[clean.id] = clean;
    this.renderMainPreservingFocus();
    this.refreshPeekIfOpen();
    if (verb) this.logAudit(verb, `${clean.title} (${(clean.amountAgorot / 100).toFixed(clean.amountAgorot % 100 ? 2 : 0)}₪)`);
    this.saveLocal('expenses', 'audit');
    this.cloud.atomicWrite('expenses', clean.id, clean);
  };

  // P2-1: Always preserve recurrence when saving tasks
  const origSaveTask = Proto.saveTask;
  Proto.saveTask = function (task, verb = 'עדכן/ה משימה') {
    const prev = task?.id ? this.tasksMap[task.id] : null;
    const patched = { ...task, recurrence: task?.recurrence !== undefined ? task.recurrence : (prev?.recurrence || '') };
    return origSaveTask.call(this, patched, verb);
  };

  // P0-2 + P1-2: Skip writing unchanged partner work schedule + encode empty days safely
  Proto.saveWorkSchedule = function (partnerId, sched) {
    const prev = this.workSchedules[partnerId];
    const clean = decodeWorkSchedule({ ...sched, hasSaved: true, updatedAt: new Date().toISOString() }, partnerId);
    if (prev && workScheduleContentHash(prev) === workScheduleContentHash(clean)) {
      return; // Unchanged partner -> do NOT overwrite partner's schedule in Firebase!
    }
    this.workSchedules[partnerId] = clean;
    this._dirtyKeys.add('work_schedule');
    this.saveLocalImmediate(true);
    this.renderMainPreservingFocus();
    this.cloud.atomicWrite('work_schedule', partnerId, clean);
  };

  // P2-4: Guard background AI task refine against overwriting manual edits made while AI was thinking
  const origBgRefine = Proto.runBackgroundTaskRefine;
  Proto.runBackgroundTaskRefine = async function (taskId, rawText, touched = {}) {
    const startSnap = this.tasksMap[taskId]?.updatedAt || '';
    const origSave = this.saveTask;
    // Intercept only if updatedAt changed before AI returns
    const guardCheck = () => {
      const latest = this.tasksMap[taskId];
      return Boolean(latest && !latest.done && (!startSnap || latest.updatedAt === startSnap));
    };
    if (!guardCheck()) return;
    const savedMapRef = this.tasksMap[taskId];
    const wrappedSave = (next, verb) => {
      if (next?.id === taskId && verb === 'טיוב חכם (AI)' && !guardCheck()) return;
      return origSave.call(this, next, verb);
    };
    this.saveTask = wrappedSave;
    try {
      return await origBgRefine.call(this, taskId, rawText, touched);
    } finally {
      if (this.saveTask === wrappedSave) this.saveTask = origSave;
    }
  };

  // --- 2.6 Hardened Backup Restore (P1-5: Schema Validation + LWW + Per-Collection PATCH) ---
  Proto.mergeExternalJSON = async function (rawStr) {
    try {
      const m = String(rawStr || '').match(/```(?:json)?\s*([\s\S]*?)```/i);
      const parsed = JSON.parse(m ? m[1] : rawStr);
      if (!parsed || typeof parsed !== 'object') throw new Error('invalid');

      const toObjList = (val) => {
        if (Array.isArray(val)) return val.filter(x => x && typeof x === 'object' && !Array.isArray(x));
        if (val && typeof val === 'object') return Object.values(val).filter(x => x && typeof x === 'object' && !Array.isArray(x));
        return [];
      };

      const tasks = Array.isArray(parsed) ? toObjList(parsed) : toObjList(parsed.tasks);
      const exps = toObjList(parsed.expenses);
      const shops = toObjList(parsed.shopping);
      const shopStats = toObjList(parsed.shop_stats);
      const trips = toObjList(parsed.trips);
      const tripExps = toObjList(parsed.trip_expenses);
      const events = toObjList(parsed.events);

      const patches = { tasks: {}, expenses: {}, shopping: {}, shop_stats: {}, trips: {}, trip_expenses: {}, events: {}, work_schedule: {} };
      let added = 0, skippedNewer = 0;

      const tryMerge = (col, map, item, requireTitle = true) => {
        if (requireTitle && (!item.title || !String(item.title).trim())) return;
        const existing = map[item.id];
        if (existing && parseStampMs(existing) > parseStampMs(item) + 1000) {
          skippedNewer++;
          return;
        }
        map[item.id] = item;
        patches[col][item.id] = item;
        added++;
      };

      for (const rt of tasks) { if (rt.title) tryMerge('tasks', this.tasksMap, safeNormTask(rt, this.user, this.tasksMap[rt.id])); }
      for (const re of exps) { if (re.title || re.amountAgorot || re.amount) tryMerge('expenses', this.expensesMap, safeNormExpense(re, this.expensesMap[re.id]), false); }
      for (const rs of shops) { if (rs.title) tryMerge('shopping', this.shoppingMap, normShoppingItem(rs, this.user)); }
      for (const rst of shopStats) { if (rst.title) tryMerge('shop_stats', this.shopStatsMap, normShopStat(rst)); }
      for (const rtr of trips) { if (rtr.name) tryMerge('trips', this.tripsMap, normTrip(rtr, this.user), false); }
      for (const rte of tripExps) { if (rte.tripId) tryMerge('trip_expenses', this.tripExpensesMap, normTripExpense(rte, this.user), false); }
      for (const rev of events) { if (rev.title) tryMerge('events', this.eventsMap, safeNormCalendarEvent(rev, this.user)); }

      if (parsed.work_schedule && typeof parsed.work_schedule === 'object') {
        for (const p of ['ronen', 'adi']) {
          if (parsed.work_schedule[p]) {
            const dec = decodeWorkSchedule(parsed.work_schedule[p], p);
            this.workSchedules[p] = dec;
            patches.work_schedule[p] = encodeWorkScheduleForWire(dec, p);
          }
        }
      }

      if (added === 0 && !Object.keys(patches.work_schedule).length) {
        this.toast(skippedNewer ? `כל ${skippedNewer} הרשומות בטלפון חדשות יותר מהגיבוי` : 'לא נמצאו רשומות תקינות בקובץ', 'amber');
        return;
      }

      this.saveLocalImmediate(false);
      this.sheet = null;
      this.renderAll();

      // Upload per collection via single PATCH (max ~8 requests instead of hundreds of parallel PUTs)
      if (this.cloud?.base) {
        for (const [col, batch] of Object.entries(patches)) {
          const keys = Object.keys(batch);
          if (!keys.length) continue;
          try {
            const res = await fetchWithTimeout(`${this.cloud.base}/${col}.json`, {
              method: 'PATCH',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(batch)
            }, 12000);
            if (!res.ok) throw new Error(res.status);
          } catch {
            // Queue failed batch items safely
            for (const [id, val] of Object.entries(batch)) {
              this.cloud.enqueueWrite(col, id, col === 'work_schedule' ? this.workSchedules[id] : val);
            }
          }
        }
      }

      this.toast(`מוזגו ${added} רשומות${skippedNewer ? ` (${skippedNewer} חדשות יותר נשמרו)` : ''} 🔀`, 'emerald');
    } catch {
      this.toast('שגיאה בקריאת JSON — ודא שהקובץ תקין', 'rose');
    }
  };

  // --- 2.7 Secret Path Migration Safety & Continuity (P2-5) ---
  Proto.migrateCloudToSecret = async function (cleanSecret) {
    if (!this.cloudUrl) { this.toast('חבר קודם כתובת Firebase', 'amber'); return; }
    this.toast('מושך עדכונים אחרונים ומעביר לנתיב הסודי... 🔐', 'indigo');
    try {
      // Pull freshest state from current path BEFORE migrating so partner's recent edits are included
      await this.cloud.connect({ force: true });
      const targetBase = `${this.cloudUrl}/ronen_adi_v4_${cleanSecret}`;
      const payload = {
        tasks: this.tasksMap,
        expenses: this.expensesMap,
        shopping: this.shoppingMap,
        shop_stats: this.shopStatsMap,
        trips: this.tripsMap,
        trip_expenses: this.tripExpensesMap,
        events: this.eventsMap,
        work_schedule: {
          ronen: encodeWorkScheduleForWire(this.workSchedules.ronen, 'ronen'),
          adi: encodeWorkScheduleForWire(this.workSchedules.adi, 'adi')
        },
        fx_cache: this.fxCache,
        audit: this.auditMap
      };
      const putRes = await fetchWithTimeout(`${targetBase}.json`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      }, 12000);
      if (!putRes.ok) {
        this.toast(`שגיאה (${putRes.status}) — ודא שעדכנת תחילה את Firebase Rules לנתיב החדש`, 'rose', null, 7500);
        return;
      }
      // Read-back verification before switching active secret
      const verifyRes = await fetchWithTimeout(`${targetBase}/work_schedule.json`, {}, 8000);
      if (!verifyRes.ok) {
        this.toast('הכתיבה הצליחה אך אימות הקריאה נכשל — בדוק Rules', 'rose', null, 7500);
        return;
      }
      this.cloudSecret = cleanSecret;
      localStorage.setItem('ra_v6_cloud_secret', cleanSecret);
      this.cloud.connect({ force: true });
      this.renderSheet();
      FeedbackEngine.play('complete', this.settings.soundEnabled);
      this.toast('🔐 הנתונים הועברו ואומתו! שלח לעדי את קישור ההתקנה המעודכן', 'emerald', null, 7500);
    } catch {
      this.toast('אין תקשורת ל-Firebase — ההעברה בוטלה (הנתונים בטוחים)', 'rose');
    }
  };

  // Preserve cloud/secret/user query params on hard-reset-cache click
  document.addEventListener('click', (e) => {
    const btn = e.target?.closest?.('[data-act="hard-reset-cache"]');
    if (!btn) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    app.toast('מנקה מטמון קוד ומרענן (הנתונים שלך נשמרים)... 🧹', 'indigo');
    const go = () => {
      const sp = new URLSearchParams(location.search);
      if (app.cloudUrl && !sp.has('cloud') && window.navigator.standalone) sp.set('cloud', app.cloudUrl);
      if (app.cloudSecret && !sp.has('secret') && window.navigator.standalone) sp.set('secret', app.cloudSecret);
      sp.set('r', String(Date.now()));
      location.replace(`${location.pathname}?${sp.toString()}`);
    };
    const tasks = [];
    if ('serviceWorker' in navigator) {
      tasks.push(navigator.serviceWorker.getRegistrations().then(rs => Promise.all(rs.map(r => r.unregister()))));
    }
    if ('caches' in window) {
      tasks.push(caches.keys().then(ks => Promise.all(ks.map(k => caches.delete(k)))));
    }
    Promise.all(tasks).then(go, go);
  }, true);

  // --- 2.8 Visual Polish Runtime Hooks (Sky theme-color, Setup Banner offset, Cross-Month Week Label) ---
  const origApplyTheme = Proto.applyTheme;
  Proto.applyTheme = function (...args) {
    const out = origApplyTheme.apply(this, args);
    const { bg, isDark } = this.resolveActiveVisuals();
    const skyTopColors = {
      classic: isDark ? '#0b1120' : '#f3f5fa',
      sunrise: isDark ? '#10132c' : '#6b93e6',
      beach:   isDark ? '#040d1c' : '#1d8ee4',
      forest:  isDark ? '#041012' : '#58beae',
      sunset:  isDark ? '#0d0a24' : '#271a58',
      night:   '#030612'
    };
    const m = document.querySelector('meta[name="theme-color"]');
    if (m) m.setAttribute('content', skyTopColors[bg] || skyTopColors.classic);
    return out;
  };

  const origRenderHeader = Proto.renderHeader;
  Proto.renderHeader = function (...args) {
    document.body.classList.toggle('has-setup-banner', Boolean(this.setupMode && !(this.tab === 'shopping' && this.shopMode)));
    return origRenderHeader.apply(this, args);
  };

  // Fix cross-month label in Hub Calendar Tile (e.g. "השבוע • נוב׳–דצמ׳")
  const origBuildHubCal = Proto.buildHubCalendarTile;
  Proto.buildHubCalendarTile = function (...args) {
    let html = origBuildHubCal.apply(this, args);
    try {
      const days = CalendarEngine.getWeekDays(this.calAnchorDate);
      const curWeekSun = CalendarEngine.getWeekStartISO(todayISO(0));
      if (days.length === 7 && days[0].iso === curWeekSun && days[0].month !== days[6].month) {
        const oldTitle = `השבוע • ${HEB_MONTHS[days[0].month]}`;
        const newTitle = `השבוע • ${HEB_MONTHS_SHORT[days[0].month]}–${HEB_MONTHS_SHORT[days[6].month]}`;
        html = html.replace(esc(oldTitle), esc(newTitle));
      }
    } catch {}
    return html;
  };

  // Update version badge in Tools sheet to v6.5.0
  const origBuildTools = Proto.buildToolsSheet;
  Proto.buildToolsSheet = function (...args) {
    return origBuildTools.apply(this, args).replace(/v6\.4\.0/g, `v${V65_VERSION}`);
  };

  // P2-5: Patch lazy-loaded sheets methods (composeWaShareMsg, composeTripSummaryText, buildShortcutsSheet)
  const origInstallV64Sheets = Proto._installV64SheetWrappers;
  Proto._installV64SheetWrappers = function () {
    const out = origInstallV64Sheets ? origInstallV64Sheets.call(this) : undefined;
    if (Proto._v65SheetsWrapped) return out;
    Proto._v65SheetsWrapped = true;

    const addSecretToLink = (txt, secret) => {
      if (!secret || !txt) return txt;
      return txt.replace(/(\?cloud=[^\s&]+)/g, `$1&secret=${encodeURIComponent(secret)}`);
    };

    if (Proto.composeWaShareMsg) {
      const origWa = Proto.composeWaShareMsg;
      Proto.composeWaShareMsg = function (...a) {
        return addSecretToLink(origWa.apply(this, a), this.cloudSecret);
      };
    }
    if (Proto.composeTripSummaryText) {
      const origTr = Proto.composeTripSummaryText;
      Proto.composeTripSummaryText = function (...a) {
        return addSecretToLink(origTr.apply(this, a), this.cloudSecret);
      };
    }
    if (Proto.buildShortcutsSheet) {
      const origSc = Proto.buildShortcutsSheet;
      Proto.buildShortcutsSheet = function (...a) {
        let html = origSc.apply(this, a);
        if (this.cloudSecret) {
          html = html.replace(/\/ronen_adi_v4\//g, `/ronen_adi_v4_${this.cloudSecret}/`);
        }
        return html;
      };
    }
    return out;
  };


  // --- 2.9 Flexible Split-Shift Visual Hour Strip & 1-Tap Split (v6.5.1) ---
  const SH_HOURS = [7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22];

  const normalizeMergeShifts = (intervals) => {
    const clean = (intervals || [])
      .map(([s, e]) => [Math.max(360, Math.round(s)), Math.min(1410, Math.round(e))])
      .filter(([s, e]) => e > s)
      .sort((a, b) => a[0] - b[0]);
    const merged = [];
    for (const [s, e] of clean) {
      if (!merged.length || s > merged[merged.length - 1][1]) merged.push([s, e]);
      else merged[merged.length - 1][1] = Math.max(merged[merged.length - 1][1], e);
    }
    return merged.slice(0, 6).map(([s, e]) => ({ start: minToTime(s), end: minToTime(e) }));
  };

  const shiftsToIntervals = (shifts = []) =>
    (shifts || [])
      .map(b => [timeToMin(b?.start), timeToMin(b?.end)])
      .filter(([s, e]) => s !== null && e !== null && e > s);

  const getHourSlotState = (shifts = [], hour) => {
    const sH = hour * 60, eH = (hour + 1) * 60;
    let covered = 0;
    for (const [s, e] of shiftsToIntervals(shifts)) {
      const ov = Math.min(e, eH) - Math.max(s, sH);
      if (ov > 0) covered += ov;
    }
    if (covered >= 59) return 'on';
    if (covered > 0) return 'partial';
    return 'off';
  };

  const applyHourSlotToggle = (shifts = [], hour, turnOn) => {
    const sH = hour * 60, eH = (hour + 1) * 60;
    const intervals = shiftsToIntervals(shifts);
    if (turnOn) {
      intervals.push([sH, eH]);
      return normalizeMergeShifts(intervals);
    }
    const out = [];
    for (const [s, e] of intervals) {
      if (e <= sH || s >= eH) {
        out.push([s, e]);
      } else {
        if (s < sH) out.push([s, sH]);
        if (e > eH) out.push([eH, e]);
      }
    }
    return normalizeMergeShifts(out);
  };

  const splitShiftAtIdx = (shifts = [], idx) => {
    const b = shifts[idx];
    if (!b) return shifts;
    const s = timeToMin(b.start), e = timeToMin(b.end);
    if (s === null || e === null || (e - s) < 90) return shifts;
    const dur = e - s;
    const gap = dur >= 120 ? 60 : 30;
    const mid = (s + e) / 2;
    const snapUnit = dur >= 180 ? 60 : 30;
    let bStart = Math.round((mid - gap / 2) / snapUnit) * snapUnit;
    bStart = Math.max(s + 30, Math.min(e - gap - 30, bStart));
    const bEnd = bStart + gap;
    const next = [
      ...shifts.slice(0, idx),
      { start: minToTime(s), end: minToTime(bStart) },
      { start: minToTime(bEnd), end: minToTime(e) },
      ...shifts.slice(idx + 1)
    ];
    return normalizeMergeShifts(shiftsToIntervals(next));
  };

  const nudgeShiftAtIdx = (shifts = [], idx, field, deltaMin) => {
    const b = shifts[idx];
    if (!b) return shifts;
    let s = timeToMin(b.start), e = timeToMin(b.end);
    if (s === null || e === null) return shifts;
    if (field === 'start') s = Math.max(360, Math.min(e - 30, s + deltaMin));
    else e = Math.max(s + 30, Math.min(1410, e + deltaMin));
    const next = shifts.map((x, i) => i === idx ? { start: minToTime(s), end: minToTime(e) } : x);
    return normalizeMergeShifts(shiftsToIntervals(next));
  };

  const formatShiftSummaryPill = (shifts = []) => {
    const ivs = shiftsToIntervals(shifts);
    if (!ivs.length) return '🏖️ חופש';
    const totalMin = ivs.reduce((acc, [s, e]) => acc + (e - s), 0);
    const hrs = +(totalMin / 60).toFixed(1);
    const hrsTxt = hrs === 1 ? 'שעה אחת' : `${hrs} שע׳`;
    return ivs.length > 1 ? `${hrsTxt} • ${ivs.length} מקטעים` : hrsTxt;
  };

  const renderHourGridHTML = (scope, partnerId, dowOrDate, shifts = []) => `
    <div class="sh-bar-wrap">
      <div class="sh-bar-hint">
        <span>גע או החלק על שעות כדי להוסיף / להוריד (גם שעה אחת)</span>
        <span class="mono" dir="ltr">07–22</span>
      </div>
      <div class="shift-hour-grid" data-sh-scope="${esc(scope)}" data-sh-partner="${esc(partnerId)}" data-sh-key="${esc(String(dowOrDate))}">
        ${SH_HOURS.map(h => {
          const st = getHourSlotState(shifts, h);
          const cls = st === 'on' ? 'is-on' : st === 'partial' ? 'is-partial' : '';
          return `<button type="button" class="sh-cell p-${partnerId} ${cls}" data-sh-hour="${h}" title="${String(h).padStart(2, '0')}:00–${String(h + 1).padStart(2, '0')}:00">${String(h).padStart(2, '0')}</button>`;
        }).join('')}
      </div>
    </div>
  `;

  const renderDsoShiftRowsHTML = (p, shifts = []) => {
    if (!shifts.length) {
      return '<div style="font-size:12px;color:var(--emerald);font-weight:800;padding:4px 2px">🏖️ חופש (אין פס עבודה ביום זה)</div>';
    }
    return shifts.map((sh, idx) => {
      const s = timeToMin(sh.start), e = timeToMin(sh.end);
      const canSplit = s !== null && e !== null && (e - s) >= 90 && shifts.length < 6;
      return `
        <div style="display:flex;flex-direction:column;gap:2px">
          <div class="v65-shift-row">
            <input type="time" data-dso-partner="${p}" data-dso-idx="${idx}" data-dso-field="start" value="${esc(sh.start)}" class="field field-sm mono" />
            <span style="font-size:11px;color:var(--text-3);font-weight:800">עד</span>
            <input type="time" data-dso-partner="${p}" data-dso-idx="${idx}" data-dso-field="end" value="${esc(sh.end)}" class="field field-sm mono" />
            ${canSplit ? `<button type="button" data-act="v65-dso-split" data-partner="${p}" data-idx="${idx}" class="mini-act indigo" title="פצל עם הפסקת שעה באמצע">✂️</button>` : '<span></span>'}
            <button type="button" data-act="dso-del-shift" data-partner="${p}" data-idx="${idx}" class="mini-act rose" title="מחק מקטע">✕</button>
          </div>
          <div class="v65-nudge-bar">
            <div class="v65-nudge-grp">
              <button type="button" data-act="v65-dso-nudge" data-partner="${p}" data-idx="${idx}" data-field="start" data-delta="-30" class="v65-nudge-btn">−30׳</button>
              <button type="button" data-act="v65-dso-nudge" data-partner="${p}" data-idx="${idx}" data-field="start" data-delta="30" class="v65-nudge-btn">+30׳</button>
            </div>
            <div class="v65-nudge-grp">
              <button type="button" data-act="v65-dso-nudge" data-partner="${p}" data-idx="${idx}" data-field="end" data-delta="-30" class="v65-nudge-btn">−30׳</button>
              <button type="button" data-act="v65-dso-nudge" data-partner="${p}" data-idx="${idx}" data-field="end" data-delta="30" class="v65-nudge-btn">+30׳</button>
            </div>
          </div>
        </div>
      `;
    }).join('');
  };

  // Upgraded Day Shift Override Sheet (v6.5.1): Visual Hour Bar + Drag Paint + 1-Tap Split + ±30m Nudge
  Proto.buildDayShiftOverrideSheet = function () {
    const dt = this.dayShiftOverrideDate;
    const dObj = parseLocalDate(dt) || new Date();
    const label = `יום ${HEB_DOW_FULL[dObj.getDay()]} • ${dObj.getDate()}/${dObj.getMonth() + 1} (${formatShortHebDate(dt)})`;
    const renderPartner = (p, title) => {
      const cur = this.dayShiftOverrideDraft[p];
      return `
        <div class="ws-day-card" id="v65-dso-card-${p}">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap">
            <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
              <strong style="font-size:13px">${title}</strong>
              <span id="v65-dso-sum-${p}" class="sh-total-pill p-${p}">${esc(formatShiftSummaryPill(cur.shifts))}</span>
              <span id="v65-dso-tag-${p}">${cur.isCustom ? '<span class="shift-override-badge">חריגה ליום זה</span>' : '<span style="font-size:10.5px;color:var(--text-3);font-weight:700">(שגרה)</span>'}</span>
            </div>
            <div style="display:flex;gap:4px">
              <button type="button" data-act="dso-set-off" data-partner="${p}" class="mini-act">🏖️ חופש</button>
              ${cur.shifts.length < 6 ? `<button type="button" data-act="v65-dso-add" data-partner="${p}" class="mini-act indigo">+ שעה</button>` : ''}
              ${cur.isCustom ? `<button type="button" data-act="dso-reset" data-partner="${p}" class="mini-act">↺ שגרה</button>` : ''}
            </div>
          </div>
          ${renderHourGridHTML('dso', p, dt, cur.shifts)}
          <div id="v65-dso-rows-${p}" class="stack-sm" style="margin-top:2px">
            ${renderDsoShiftRowsHTML(p, cur.shifts)}
          </div>
        </div>
      `;
    };
    return `
      <div class="sheet-head">
        <strong style="font-size:15px">🕒 שינוי ופיצול יום עבודה</strong>
        <button type="button" data-act="close-sheet" class="close-btn">✕</button>
      </div>
      <div style="font-size:12px;color:var(--text-2);line-height:1.45">
        <strong>${esc(label)}</strong> — לחיצה על שעה מפעילה או מפצלת אותה מיד (רק לתאריך הזה).
      </div>
      <div class="stack-sm">
        ${renderPartner('adi', '🩷 עדי')}
        ${renderPartner('ronen', '🔵 רונן')}
      </div>
      <button type="button" data-act="v65-dso-save" class="btn-emerald" style="width:100%;padding:13px;font-size:14px">💾 שמור משמרת ליום זה</button>
    `;
  };

  // Upgraded Weekly Work Schedule Sheet (also includes Visual Hour Bar + 1-Tap Split per day)
  const buildV65WorkScheduleSheet = function () {
    const p = this.workScheduleTab === 'ronen' ? 'ronen' : 'adi';
    const sched = this.workScheduleDraft[p];
    return `
      <div class="sheet-head">
        <strong style="font-size:16px">🕒 שעות עבודה ופסי LED בלוח</strong>
        <button type="button" data-act="close-sheet" class="close-btn">✕</button>
      </div>
      <div style="font-size:12px;color:var(--text-2);line-height:1.45">
        גע או החלק על השעות בכל יום כדי לבנות שגרה או לפצל משמרות — גם לשעה אחת.
      </div>
      <div class="seg-bar grid-cols-2">
        <button type="button" data-act="ws-tab" data-val="adi" class="${p === 'adi' ? 'active-indigo' : ''}">🩷 עדי</button>
        <button type="button" data-act="ws-tab" data-val="ronen" class="${p === 'ronen' ? 'active-indigo' : ''}">🔵 רונן</button>
      </div>
      <button type="button" data-act="ws-toggle-enabled" class="switch-row">
        <div style="text-align:right">
          <div style="font-size:12px;font-weight:800">הצג פס LED לשעות של ${USERS[p].name}</div>
          <div style="font-size:10px;color:var(--text-2)">ניתן להסתיר זמנית בלי למחוק את השעות</div>
        </div>
        <span class="toggle-pill ${sched.enabled ? 'on' : ''}"></span>
      </button>
      <div style="display:flex;justify-content:space-between;align-items:center;gap:6px">
        <span class="lbl" style="margin:0">ימים א׳–ש׳ (עד 6 מקטעים ליום)</span>
        <button type="button" data-act="ws-copy-sun" class="mini-act indigo">📋 העתק א׳ ← ב׳–ה׳</button>
      </div>
      <div class="stack-sm">
        ${[0, 1, 2, 3, 4, 5, 6].map(dow => {
          const shifts = sched.days[dow] || [];
          return `
            <div class="ws-day-card">
              <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap">
                <div style="display:flex;align-items:center;gap:6px">
                  <strong style="font-size:12.5px">יום ${HEB_DOW_FULL[dow]}</strong>
                  <span id="v65-ws-sum-${dow}" class="sh-total-pill p-${p}">${esc(formatShiftSummaryPill(shifts))}</span>
                </div>
                <div style="display:flex;gap:4px">
                  ${shifts.length ? `<button type="button" data-act="v65-ws-clear-day" data-dow="${dow}" class="mini-act">🏖️ חופש</button>` : ''}
                  ${shifts.length < 6 ? `<button type="button" data-act="ws-add-shift" data-dow="${dow}" class="mini-act indigo">+ משמרת</button>` : ''}
                </div>
              </div>
              ${renderHourGridHTML('ws', p, dow, shifts)}
              <div id="v65-ws-rows-${dow}" class="stack-sm">
                ${shifts.map((sh, idx) => {
                  const s = timeToMin(sh.start), e = timeToMin(sh.end);
                  const canSplit = s !== null && e !== null && (e - s) >= 90 && shifts.length < 6;
                  return `
                    <div class="v65-shift-row">
                      <input type="time" data-ws-dow="${dow}" data-ws-idx="${idx}" data-ws-field="start" value="${esc(sh.start)}" class="field field-sm mono" />
                      <span style="font-size:11px;color:var(--text-3);font-weight:800">עד</span>
                      <input type="time" data-ws-dow="${dow}" data-ws-idx="${idx}" data-ws-field="end" value="${esc(sh.end)}" class="field field-sm mono" />
                      ${canSplit ? `<button type="button" data-act="v65-ws-split" data-dow="${dow}" data-idx="${idx}" class="mini-act indigo" title="פצל באמצע">✂️</button>` : '<span></span>'}
                      <button type="button" data-act="ws-del-shift" data-dow="${dow}" data-idx="${idx}" class="mini-act rose" title="הסר משמרת">✕</button>
                    </div>
                  `;
                }).join('')}
              </div>
            </div>
          `;
        }).join('')}
      </div>
      <button type="button" data-act="ws-save" class="btn-emerald" style="width:100%;padding:13px;font-size:14px">💾 שמור שעות עבודה וסנכרן</button>
    `;
  };

  // Sync visual grid + shift rows in-place during tap/drag (zero DOM teardown of the hour grid!)
  const syncShiftGridUIInPlace = (scope, partnerId, key, shifts) => {
    const grid = document.querySelector(`.shift-hour-grid[data-sh-scope="${scope}"][data-sh-partner="${partnerId}"][data-sh-key="${key}"]`);
    if (grid) {
      grid.querySelectorAll('.sh-cell[data-sh-hour]').forEach(cell => {
        const h = Number(cell.dataset.shHour);
        const st = getHourSlotState(shifts, h);
        cell.classList.toggle('is-on', st === 'on');
        cell.classList.toggle('is-partial', st === 'partial');
      });
    }
    if (scope === 'dso') {
      const sumEl = document.getElementById(`v65-dso-sum-${partnerId}`);
      if (sumEl) sumEl.textContent = formatShiftSummaryPill(shifts);
      const tagEl = document.getElementById(`v65-dso-tag-${partnerId}`);
      if (tagEl) tagEl.innerHTML = '<span class="shift-override-badge">חריגה ליום זה</span>';
      const rowsEl = document.getElementById(`v65-dso-rows-${partnerId}`);
      if (rowsEl) rowsEl.innerHTML = renderDsoShiftRowsHTML(partnerId, shifts);
    } else if (scope === 'ws') {
      const dow = Number(key);
      const sumEl = document.getElementById(`v65-ws-sum-${dow}`);
      if (sumEl) sumEl.textContent = formatShiftSummaryPill(shifts);
      const rowsEl = document.getElementById(`v65-ws-rows-${dow}`);
      if (rowsEl) {
        rowsEl.innerHTML = shifts.map((sh, idx) => {
          const s = timeToMin(sh.start), e = timeToMin(sh.end);
          const canSplit = s !== null && e !== null && (e - s) >= 90 && shifts.length < 6;
          return `
            <div class="v65-shift-row">
              <input type="time" data-ws-dow="${dow}" data-ws-idx="${idx}" data-ws-field="start" value="${esc(sh.start)}" class="field field-sm mono" />
              <span style="font-size:11px;color:var(--text-3);font-weight:800">עד</span>
              <input type="time" data-ws-dow="${dow}" data-ws-idx="${idx}" data-ws-field="end" value="${esc(sh.end)}" class="field field-sm mono" />
              ${canSplit ? `<button type="button" data-act="v65-ws-split" data-dow="${dow}" data-idx="${idx}" class="mini-act indigo" title="פצל באמצע">✂️</button>` : '<span></span>'}
              <button type="button" data-act="ws-del-shift" data-dow="${dow}" data-idx="${idx}" class="mini-act rose" title="הסר משמרת">✕</button>
            </div>
          `;
        }).join('');
      }
    }
  };

  // Pointer Drag-Paint Controller on .shift-hour-grid (works seamlessly on iPhone Safari + Desktop)
  let paintState = null;
  const applyPaintCell = (cell) => {
    if (!paintState || !cell) return;
    const grid = cell.closest('.shift-hour-grid');
    if (!grid || grid !== paintState.grid) return;
    const h = Number(cell.dataset.shHour);
    if (!Number.isFinite(h) || paintState.visited.has(h)) return;
    paintState.visited.add(h);

    const { scope, partnerId, key, turnOn } = paintState;
    if (scope === 'dso' && app.dayShiftOverrideDraft?.[partnerId]) {
      const next = applyHourSlotToggle(app.dayShiftOverrideDraft[partnerId].shifts, h, turnOn);
      app.dayShiftOverrideDraft[partnerId].shifts = next;
      app.dayShiftOverrideDraft[partnerId].isCustom = true;
      syncShiftGridUIInPlace('dso', partnerId, key, next);
      if (navigator.vibrate) try { navigator.vibrate(5); } catch {}
    } else if (scope === 'ws' && app.workScheduleDraft?.[partnerId]) {
      const dow = Number(key);
      const cur = app.workScheduleDraft[partnerId].days[dow] || [];
      const next = applyHourSlotToggle(cur, h, turnOn);
      app.workScheduleDraft[partnerId].days[dow] = next;
      if (dow === 5) {
        if (next.length && app.workScheduleDraft[partnerId].fridayMode === 'off') app.workScheduleDraft[partnerId].fridayMode = 'every';
        else if (!next.length) app.workScheduleDraft[partnerId].fridayMode = 'off';
      }
      syncShiftGridUIInPlace('ws', partnerId, key, next);
      if (navigator.vibrate) try { navigator.vibrate(5); } catch {}
    }
  };

  document.addEventListener('pointerdown', (e) => {
    const cell = e.target?.closest?.('.sh-cell[data-sh-hour]');
    if (!cell) return;
    const grid = cell.closest('.shift-hour-grid');
    if (!grid) return;
    e.preventDefault();
    const isLit = cell.classList.contains('is-on') || cell.classList.contains('is-partial');
    paintState = {
      grid,
      scope: grid.dataset.shScope,
      partnerId: grid.dataset.shPartner,
      key: grid.dataset.shKey,
      turnOn: !isLit,
      visited: new Set()
    };
    applyPaintCell(cell);
  });

  document.addEventListener('pointermove', (e) => {
    if (!paintState) return;
    const el = document.elementFromPoint(e.clientX, e.clientY);
    const cell = el?.closest?.('.sh-cell[data-sh-hour]');
    if (cell) applyPaintCell(cell);
  });

  const endPaint = () => { paintState = null; };
  document.addEventListener('pointerup', endPaint);
  document.addEventListener('pointercancel', endPaint);

  // Keep hour grid visually synced when user edits native <input type="time"> directly
  document.addEventListener('change', (e) => {
    const el = e.target;
    if (el?.dataset?.dsoPartner && app.dayShiftOverrideDraft?.[el.dataset.dsoPartner]) {
      const p = el.dataset.dsoPartner === 'ronen' ? 'ronen' : 'adi';
      setTimeout(() => {
        if (app.dayShiftOverrideDraft?.[p]) {
          syncShiftGridUIInPlace('dso', p, app.dayShiftOverrideDate, app.dayShiftOverrideDraft[p].shifts);
        }
      }, 0);
    } else if (el?.dataset?.wsDow !== undefined && app.workScheduleDraft) {
      const p = app.workScheduleTab === 'ronen' ? 'ronen' : 'adi';
      const dow = Number(el.dataset.wsDow);
      setTimeout(() => {
        if (app.workScheduleDraft?.[p]?.days?.[dow]) {
          syncShiftGridUIInPlace('ws', p, String(dow), app.workScheduleDraft[p].days[dow]);
        }
      }, 0);
    }
  });

  // Action Handlers for v6.5.1 Shift Split, Nudge, Clear & Hardened Save
  document.addEventListener('click', (e) => {
    const btn = e.target?.closest?.('[data-act]');
    if (!btn) return;
    const act = btn.dataset.act;

    if (act === 'v65-dso-split' && app.dayShiftOverrideDraft) {
      e.preventDefault(); e.stopImmediatePropagation();
      const p = btn.dataset.partner === 'ronen' ? 'ronen' : 'adi';
      const idx = Number(btn.dataset.idx);
      const next = splitShiftAtIdx(app.dayShiftOverrideDraft[p].shifts, idx);
      app.dayShiftOverrideDraft[p].shifts = next;
      app.dayShiftOverrideDraft[p].isCustom = true;
      app.renderSheet();
      return;
    }
    if (act === 'v65-dso-nudge' && app.dayShiftOverrideDraft) {
      e.preventDefault(); e.stopImmediatePropagation();
      const p = btn.dataset.partner === 'ronen' ? 'ronen' : 'adi';
      const idx = Number(btn.dataset.idx);
      const field = btn.dataset.field === 'start' ? 'start' : 'end';
      const delta = Number(btn.dataset.delta) || 0;
      const next = nudgeShiftAtIdx(app.dayShiftOverrideDraft[p].shifts, idx, field, delta);
      app.dayShiftOverrideDraft[p].shifts = next;
      app.dayShiftOverrideDraft[p].isCustom = true;
      syncShiftGridUIInPlace('dso', p, app.dayShiftOverrideDate, next);
      return;
    }
    if (act === 'v65-dso-add' && app.dayShiftOverrideDraft) {
      e.preventDefault(); e.stopImmediatePropagation();
      const p = btn.dataset.partner === 'ronen' ? 'ronen' : 'adi';
      const cur = app.dayShiftOverrideDraft[p];
      if (cur.shifts.length < 6) {
        // Add a clean 1-hour block right after the last shift (or 17:00-18:00)
        const ivs = shiftsToIntervals(cur.shifts);
        const lastEnd = ivs.length ? ivs[ivs.length - 1][1] : 960;
        const startM = Math.min(1320, ivs.length ? lastEnd + 60 : 480);
        cur.shifts.push({ start: minToTime(startM), end: minToTime(Math.min(1380, startM + 60)) });
        cur.isCustom = true;
        app.renderSheet();
      }
      return;
    }
    if (act === 'v65-dso-save' && app.dayShiftOverrideDraft && app.dayShiftOverrideDate) {
      e.preventDefault(); e.stopImmediatePropagation();
      const dt = app.dayShiftOverrideDate;
      for (const p of ['ronen', 'adi']) {
        const sched = decodeWorkSchedule(app.workSchedules[p], p);
        const nextOvr = { ...(sched.overrides || {}) };
        if (app.dayShiftOverrideDraft[p].isCustom) {
          nextOvr[dt] = normalizeMergeShifts(shiftsToIntervals(app.dayShiftOverrideDraft[p].shifts));
        } else {
          delete nextOvr[dt];
        }
        app.saveWorkSchedule(p, { ...sched, overrides: nextOvr });
      }
      app.sheet = null;
      app.dayShiftOverrideDraft = null;
      app.renderSheet();
      app.renderNav();
      FeedbackEngine.play('complete', app.settings.soundEnabled);
      app.toast(`🕒 משמרת ${formatShortHebDate(dt)} עודכנה וסונכרנה!`, 'emerald');
      return;
    }
    if (act === 'v65-ws-split' && app.workScheduleDraft) {
      e.preventDefault(); e.stopImmediatePropagation();
      const p = app.workScheduleTab === 'ronen' ? 'ronen' : 'adi';
      const dow = Number(btn.dataset.dow), idx = Number(btn.dataset.idx);
      app.workScheduleDraft[p].days[dow] = splitShiftAtIdx(app.workScheduleDraft[p].days[dow] || [], idx);
      app.renderSheet();
      return;
    }
    if (act === 'v65-ws-clear-day' && app.workScheduleDraft) {
      e.preventDefault(); e.stopImmediatePropagation();
      const p = app.workScheduleTab === 'ronen' ? 'ronen' : 'adi';
      const dow = Number(btn.dataset.dow);
      app.workScheduleDraft[p].days[dow] = [];
      if (dow === 5) app.workScheduleDraft[p].fridayMode = 'off';
      app.renderSheet();
      return;
    }
  }, true);

  // Make the shift strip inside the Home Calendar directly tappable (1-tap to split Adi's workday!)
  const makeHubShiftsTappable = (html, selIso) => {
    return html.replace(
      /<div class="hub-cal-shifts">([\s\S]*?)<\/div>/,
      `<div style="display:flex;align-items:center;gap:4px;flex-wrap:wrap"><button type="button" data-act="v66-expand-day" data-date="${esc(selIso)}" class="hub-cal-shifts-btn" title="לחץ להרחבת היום והזזת אריחי שעות">$1<span style="opacity:.85;margin-right:2px">⤢</span></button></div>`
    );
  };

  const prevBuildHubCal = Proto.buildHubCalendarTile;
  Proto.buildHubCalendarTile = function (...args) {
    let html = prevBuildHubCal.apply(this, args);
    try {
      const days = CalendarEngine.getWeekDays(this.calAnchorDate);
      const curWeekSun = CalendarEngine.getWeekStartISO(todayISO(0));
      const viewWeekSun = days[0]?.iso || curWeekSun;
      const isCurWeek = viewWeekSun === curWeekSun;
      const selInWeek = days.some(d => d.iso === this.calSelectedDate);
      const selIso = selInWeek ? this.calSelectedDate : (isCurWeek ? todayISO(0) : viewWeekSun);
      html = makeHubShiftsTappable(html, selIso);
    } catch {}
    return html;
  };

  const prevUpdateHubCalDay = Proto.updateHubCalendarSelectedDay;
  Proto.updateHubCalendarSelectedDay = function (dateIso) {
    const ok = prevUpdateHubCalDay.call(this, dateIso);
    if (ok) {
      const daybar = document.querySelector('.hub-cal-compact .hub-cal-daybar');
      if (daybar) daybar.innerHTML = makeHubShiftsTappable(daybar.innerHTML, dateIso);
    }
    return ok;
  };

  // Override weekly work schedule sheet once sheets.js loads
  const prevInstallSheets = Proto._installV64SheetWrappers;
  Proto._installV64SheetWrappers = function () {
    const out = prevInstallSheets ? prevInstallSheets.call(this) : undefined;
    Proto.buildWorkScheduleSheet = buildV65WorkScheduleSheet;
    return out;
  };
  if (app._sheetsLoaded) {
    Proto.buildWorkScheduleSheet = buildV65WorkScheduleSheet;
  }



  // =========================================================================
  // 2.10 Friday Work Engine (off / every / alternate) & Interactive Expanded Day Studio (v6.6.0)
  // =========================================================================
  const EXP_START_MIN = 360;  // 06:00
  const EXP_END_MIN = 1380;   // 23:00
  const EXP_SPAN_MIN = EXP_END_MIN - EXP_START_MIN; // 1020 min (17 hrs)
  const EXP_HOURS = [6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23];

  const getNextFridayISO = (fromIso = todayISO(0)) => {
    const d = parseLocalDate(fromIso) || new Date();
    d.setHours(12, 0, 0, 0);
    const diff = (5 - d.getDay() + 7) % 7;
    return addDaysISO(fromIso, diff);
  };

  const isAlternateFridayWorking = (dateIso, anchorIso) => {
    if (!dateIso || !anchorIso) return true;
    const d1 = parseLocalDate(dateIso);
    const d2 = parseLocalDate(anchorIso);
    if (!d1 || !d2) return true;
    d1.setHours(12, 0, 0, 0);
    d2.setHours(12, 0, 0, 0);
    const diffDays = Math.round((d1 - d2) / 86400000);
    const diffWeeks = Math.round(diffDays / 7);
    return ((diffWeeks % 2) + 2) % 2 === 0;
  };

  // Override CalendarEngine.getEffectiveDayShifts globally to support fridayMode (every / alternate / off)
  CalendarEngine.getEffectiveDayShifts = function (schedule, dow, dateIso = '') {
    if (!schedule || !schedule.enabled) return [];
    // Priority 1: Per-date override always wins
    if (dateIso && schedule.overrides && Object.prototype.hasOwnProperty.call(schedule.overrides, dateIso)) {
      return Array.isArray(schedule.overrides[dateIso]) ? schedule.overrides[dateIso] : [];
    }
    const base = Array.isArray(schedule.days?.[dow]) ? schedule.days[dow] : [];
    // Priority 2: Friday work mode
    if (dow === 5) {
      const fm = schedule.fridayMode || (base.length ? 'every' : 'off');
      if (fm === 'off') return [];
      const friShifts = base.length ? base : [{ start: '08:00', end: '13:00' }];
      if (fm === 'alternate' && dateIso) {
        const anchor = schedule.fridayAnchor || getNextFridayISO(todayISO(0));
        return isAlternateFridayWorking(dateIso, anchor) ? friShifts : [];
      }
      return friShifts;
    }
    return base;
  };

  // Fix buildCalendarDayDetailCard so Month View also displays exact effective shifts for dateIso + Expand button
  const prevBuildDayDetail = Proto.buildCalendarDayDetailCard;
  Proto.buildCalendarDayDetailCard = function (dateIso, ...rest) {
    const saved = this.workSchedules;
    try {
      const dObj = parseLocalDate(dateIso) || new Date();
      const dow = dObj.getDay();
      const eff = {};
      for (const p of ['ronen', 'adi']) {
        const src = saved[p] || decodeWorkSchedule({}, p);
        eff[p] = { ...src, days: { ...(src.days || {}), [dow]: CalendarEngine.getEffectiveDayShifts(src, dow, dateIso) } };
      }
      this.workSchedules = eff;
      let html = prevBuildDayDetail.call(this, dateIso, ...rest);
      const expBtn = `<button type="button" data-act="v66-expand-day" data-date="${esc(dateIso)}" class="mini-act indigo" title="הרחב יום להזזת אריחי שעות">⤢ הזז שעות</button>`;
      html = html.replace(
        `<button type="button" data-act="open-day-shift-override" data-date="${esc(dateIso)}"`,
        `${expBtn}<button type="button" data-act="open-day-shift-override" data-date="${esc(dateIso)}"`
      );
      return html;
    } finally {
      this.workSchedules = saved;
    }
  };

  // Upgrade Weekly Work Schedule Sheet to include the dedicated Friday Work Control Card
  const prevBuildWsSheet = Proto.buildWorkScheduleSheet || buildV65WorkScheduleSheet;
  const buildV66WorkScheduleSheet = function () {
    let html = buildV65WorkScheduleSheet.call(this);
    const p = this.workScheduleTab === 'ronen' ? 'ronen' : 'adi';
    const sched = this.workScheduleDraft[p];
    const friShifts = sched.days[5] || [];
    const fm = sched.fridayMode || (friShifts.length ? 'every' : 'off');
    const nextFri = getNextFridayISO(todayISO(0));
    const anchor = sched.fridayAnchor || nextFri;
    const nextFriWorks = isAlternateFridayWorking(nextFri, anchor);
    const friHoursLbl = friShifts.length ? friShifts.map(s => `${s.start}–${s.end}`).join(', ') : '08:00–13:00';
    const partnerVerb = p === 'adi' ? 'עובדת' : 'עובד';

    const fridayCard = `
      <div class="v66-friday-card">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:6px">
          <strong style="font-size:13px">🗓️ עבודה בימי שישי (${USERS[p].name})</strong>
          <span class="badge ${fm === 'off' ? '' : 'badge-indigo'}">${fm === 'off' ? 'חופש' : fm === 'every' ? 'כל שישי' : 'לסירוגין'}</span>
        </div>
        <div class="seg-bar grid-cols-3">
          <button type="button" data-act="v66-ws-friday-mode" data-val="off" class="${fm === 'off' ? 'active-indigo' : ''}">🏖️ חופש</button>
          <button type="button" data-act="v66-ws-friday-mode" data-val="every" class="${fm === 'every' ? 'active-indigo' : ''}">💼 כל שישי</button>
          <button type="button" data-act="v66-ws-friday-mode" data-val="alternate" class="${fm === 'alternate' ? 'active-indigo' : ''}">🔁 לסירוגין</button>
        </div>
        ${fm === 'alternate' ? `
          <div class="v66-friday-alt-row">
            <span>השישי הקרוב (${formatShortHebDate(nextFri)} • ${nextFri.slice(8)}/${Number(nextFri.slice(5, 7))}): <strong style="color:${nextFriWorks ? 'var(--indigo)' : 'var(--emerald)'}">${nextFriWorks ? `${partnerVerb} (${friHoursLbl})` : 'חופש 🏖️'}</strong></span>
            <button type="button" data-act="v66-ws-friday-flip" class="mini-act indigo" style="flex-shrink:0">⇄ החלף</button>
          </div>
        ` : fm === 'every' ? `
          <div style="font-size:11px;color:var(--text-2);font-weight:700">שעות שישי פעילות: <span class="mono" style="color:var(--text-1)">${esc(friHoursLbl)}</span> (ניתן לשנות למטה ביום שישי או בגרירה בלוח)</div>
        ` : `
          <div style="font-size:11px;color:var(--text-2)">אפשר גם להדליק עבודה לשישי ספציפי בלבד ע״י לחיצה על יום שישי בלוח.</div>
        `}
      </div>
    `;
    return html.replace('<div style="display:flex;justify-content:space-between;align-items:center;gap:6px">', `${fridayCard}<div style="display:flex;justify-content:space-between;align-items:center;gap:6px">`);
  };

  // Keep sheets wrapper pointing to v6.6.0 Work Schedule Sheet
  const prevInstallV65Sheets = Proto._installV64SheetWrappers;
  Proto._installV64SheetWrappers = function () {
    const out = prevInstallV65Sheets ? prevInstallV65Sheets.call(this) : undefined;
    Proto.buildWorkScheduleSheet = buildV66WorkScheduleSheet;
    return out;
  };
  if (app._sheetsLoaded) {
    Proto.buildWorkScheduleSheet = buildV66WorkScheduleSheet;
  }

  // Helper: commit a partner's day shifts to overrides[dateIso] with instant undo toast option
  const commitPartnerDayShifts = (dateIso, partnerId, nextShifts, toastMsg = '') => {
    const sched = decodeWorkSchedule(app.workSchedules[partnerId], partnerId);
    const prevSchedCopy = JSON.parse(JSON.stringify(sched));
    const cleanShifts = normalizeMergeShifts(shiftsToIntervals(nextShifts));
    const nextOvr = { ...(sched.overrides || {}), [dateIso]: cleanShifts };
    app.saveWorkSchedule(partnerId, { ...sched, overrides: nextOvr });
    if (toastMsg) {
      app.toast(toastMsg, 'emerald', {
        label: '↩️ בטל',
        onClick: () => {
          app.saveWorkSchedule(partnerId, prevSchedCopy);
        }
      }, 5000);
    }
  };

  const expMinToPct = (mins) => {
    const c = Math.max(EXP_START_MIN, Math.min(EXP_END_MIN, mins));
    return +(((c - EXP_START_MIN) / EXP_SPAN_MIN) * 100).toFixed(3);
  };

  const formatTileDuration = (sMin, eMin) => {
    const hrs = +((eMin - sMin) / 60).toFixed(1);
    return hrs === 1 ? 'שעה אחת' : `${hrs} שע׳`;
  };

  // Build the Interactive Expanded Day Timeline Studio HTML
  Proto.buildExpandedDayStudio = function (dateIso, visibleEvents = [], trips = [], opts = {}) {
    const dObj = parseLocalDate(dateIso) || new Date();
    const dow = dObj.getDay();
    const isFriday = dow === 5;
    const isToday = dateIso === todayISO(0);
    const dayTitle = `יום ${HEB_DOW_FULL[dow]} ${dObj.getDate()}/${dObj.getMonth() + 1}${isToday ? ' (היום)' : ''}`;

    const aSched = this.workSchedules.adi || decodeWorkSchedule({}, 'adi');
    const rSched = this.workSchedules.ronen || decodeWorkSchedule({}, 'ronen');
    const aShifts = CalendarEngine.getEffectiveDayShifts(aSched, dow, dateIso);
    const rShifts = CalendarEngine.getEffectiveDayShifts(rSched, dow, dateIso);

    const aHasOvr = Boolean(aSched.overrides && Object.prototype.hasOwnProperty.call(aSched.overrides, dateIso));
    const rHasOvr = Boolean(rSched.overrides && Object.prototype.hasOwnProperty.call(rSched.overrides, dateIso));
    const anyOvr = aHasOvr || rHasOvr;

    const now = new Date();
    const nowMin = now.getHours() * 60 + now.getMinutes();
    const showNow = isToday && nowMin >= EXP_START_MIN && nowMin <= EXP_END_MIN;
    const nowPct = showNow ? expMinToPct(nowMin) : 0;

    const dayEvs = (visibleEvents || []).filter(ev => CalendarEngine.occursOnDate(ev, dateIso));
    const timedEvs = dayEvs.filter(ev => !ev.allDay && ev.startTime);

    const renderLaneTiles = (p, shifts) => {
      const ghosts = timedEvs
        .filter(ev => ev.who === 'both' || ev.who === p)
        .map(ev => {
          const sm = timeToMin(ev.startTime);
          if (sm === null) return '';
          const rawEm = timeToMin(ev.endTime) ?? (sm + 60);
          const em = rawEm <= sm ? EXP_END_MIN : Math.max(sm + 30, rawEm);
          const top = expMinToPct(sm);
          const bot = expMinToPct(em);
          const h = Math.max(3.5, +(bot - top).toFixed(2));
          return `<div class="exp-ev-ghost truncate" style="top:${top}%;height:${h}%">📅 ${esc(ev.title)}</div>`;
        }).join('');

      if (!shifts.length) {
        return `${ghosts}<div class="exp-lane-empty-hint"><span>🏖️ חופש</span><span style="font-size:9.5px;opacity:.85">גע בשעה כדי להוסיף אריח</span></div>`;
      }

      const tiles = shifts.map((sh, idx) => {
        const sm = timeToMin(sh.start), em = timeToMin(sh.end);
        if (sm === null || em === null || em <= sm) return '';
        const top = expMinToPct(sm);
        const bot = expMinToPct(em);
        const h = Math.max(4.4, +(bot - top).toFixed(3));
        const durMin = em - sm;
        const isTiny = durMin <= 60;
        const canSplit = durMin >= 90 && shifts.length < 6;
        return `
          <div class="exp-shift-tile p-${p} ${isTiny ? 'is-tiny' : ''}"
               data-exp-tile="1"
               data-partner="${p}"
               data-date="${esc(dateIso)}"
               data-idx="${idx}"
               data-start="${sm}"
               data-end="${em}"
               style="top:${top}%;height:${h}%">
            <div class="exp-handle exp-handle-top" data-exp-handle="top" title="גרור לשינוי שעת התחלה"></div>
            <div class="exp-tile-acts">
              ${canSplit ? `<button type="button" data-act="v66-exp-split" data-partner="${p}" data-date="${esc(dateIso)}" data-idx="${idx}" class="exp-tile-btn" title="פצל משמרת באמצע">✂️</button>` : ''}
              <button type="button" data-act="v66-exp-del" data-partner="${p}" data-date="${esc(dateIso)}" data-idx="${idx}" class="exp-tile-btn" title="מחק משמרת">✕</button>
            </div>
            <div class="exp-tile-time" dir="ltr">${esc(sh.start)}–${esc(sh.end)}</div>
            <div class="exp-tile-dur">${esc(formatTileDuration(sm, em))}</div>
            <div class="exp-handle exp-handle-bot" data-exp-handle="bot" title="גרור לשינוי שעת סיום"></div>
          </div>
        `;
      }).join('');
      return ghosts + tiles;
    };

    const hLinesHtml = EXP_HOURS.map(h => {
      const top = expMinToPct(h * 60);
      const isMajor = (h === 8 || h === 12 || h === 17 || h === 20);
      return `<div class="exp-hline ${isMajor ? 'is-major' : ''}" style="top:${top}%"></div>`;
    }).join('');

    const axisHtml = EXP_HOURS.map((h, i) => {
      const top = expMinToPct(h * 60);
      const cls = i === 0 ? 'is-first' : i === EXP_HOURS.length - 1 ? 'is-last' : '';
      return `<span class="exp-axis-lbl mono ${cls}" style="top:${top}%">${String(h).padStart(2, '0')}</span>`;
    }).join('');

    const friQuickHtml = isFriday ? `
      <button type="button" data-act="v66-exp-fri-quick" data-partner="adi" data-date="${esc(dateIso)}" class="exp-chip-btn is-adi ${aShifts.length ? 'is-active' : ''}">
        💼 עדי שישי ${aShifts.length ? '✓' : '(08–13)'}
      </button>
      <button type="button" data-act="v66-exp-fri-quick" data-partner="ronen" data-date="${esc(dateIso)}" class="exp-chip-btn is-ronen ${rShifts.length ? 'is-active-ronen' : ''}">
        💼 רונן שישי ${rShifts.length ? '✓' : '(08–13)'}
      </button>
    ` : '';

    return `
      <div class="exp-day-wrap" data-exp-date="${esc(dateIso)}">
        <div class="exp-day-bar">
          <div class="exp-day-title-grp">
            <button type="button" data-act="v66-exp-step" data-dir="-1" class="exp-day-nav-btn" title="יום קודם">›</button>
            <strong style="font-size:13px;color:var(--cal-text-1,var(--text-1))">${esc(dayTitle)}</strong>
            <button type="button" data-act="v66-exp-step" data-dir="1" class="exp-day-nav-btn" title="יום הבא">‹</button>
            ${anyOvr ? '<span class="shift-override-badge">מותאם</span>' : '<span style="font-size:10px;font-weight:700;color:var(--cal-text-3,var(--text-3))">(שגרה)</span>'}
          </div>
          <button type="button" data-act="v66-collapse-day" class="exp-day-close-btn">← חזרה לשבוע</button>
        </div>

        <div class="exp-day-tools">
          ${friQuickHtml}
          ${anyOvr ? `<button type="button" data-act="v66-exp-reset" data-date="${esc(dateIso)}" class="exp-chip-btn">↺ החזר לשגרה</button>` : ''}
          <button type="button" data-act="v66-exp-save-routine" data-date="${esc(dateIso)}" class="exp-chip-btn" title="שמור את סידור היום הזה כשגרה השבועית של יום ${HEB_DOW_FULL[dow]}">📌 הפוך לשגרת יום ${HEB_DOW_FULL[dow]}</button>
          <button type="button" data-act="open-cal-event" data-date="${esc(dateIso)}" class="exp-chip-btn">+ אירוע</button>
        </div>

        <div id="v66-drag-hud" class="exp-drag-hud hidden mono" dir="ltr"></div>

        <div class="exp-day-hint">
          <span>↕️ גרור אריח או קצוות לשינוי • ✂️ לפיצול • גע בשעה ריקה להוספה</span>
        </div>

        <div class="exp-lanes-head">
          <div style="font-size:9px;font-weight:800;color:var(--cal-text-3,var(--text-3));text-align:center">שעה</div>
          <div class="exp-lane-hdr p-adi">
            <div class="exp-lane-hdr-title">
              <strong>🩷 עדי</strong>
              <span id="v66-hdr-sum-adi">${esc(formatShiftSummaryPill(aShifts))}</span>
            </div>
            <div style="display:flex;gap:3px">
              <button type="button" data-act="v66-exp-add-hour" data-partner="adi" data-date="${esc(dateIso)}" class="exp-lane-mini" title="הוסף שעה לעדי">+</button>
              ${aShifts.length ? `<button type="button" data-act="v66-exp-off" data-partner="adi" data-date="${esc(dateIso)}" class="exp-lane-mini" title="יום חופש לעדי">🏖️</button>` : ''}
            </div>
          </div>
          <div class="exp-lane-hdr p-ronen">
            <div class="exp-lane-hdr-title">
              <strong>🔵 רונן</strong>
              <span id="v66-hdr-sum-ronen">${esc(formatShiftSummaryPill(rShifts))}</span>
            </div>
            <div style="display:flex;gap:3px">
              <button type="button" data-act="v66-exp-add-hour" data-partner="ronen" data-date="${esc(dateIso)}" class="exp-lane-mini" title="הוסף שעה לרונן">+</button>
              ${rShifts.length ? `<button type="button" data-act="v66-exp-off" data-partner="ronen" data-date="${esc(dateIso)}" class="exp-lane-mini" title="יום חופש לרונן">🏖️</button>` : ''}
            </div>
          </div>
        </div>

        <div class="exp-day-canvas" id="v66-exp-canvas" data-date="${esc(dateIso)}">
          <div class="exp-hour-lines">
            ${hLinesHtml}
            ${showNow ? `<div class="cal-now-global" style="top:${nowPct}%"></div>` : ''}
          </div>
          <div class="exp-axis">${axisHtml}</div>
          <div class="exp-lane-body p-adi" data-exp-lane="adi" data-date="${esc(dateIso)}">
            ${renderLaneTiles('adi', aShifts)}
          </div>
          <div class="exp-lane-body p-ronen" data-exp-lane="ronen" data-date="${esc(dateIso)}">
            ${renderLaneTiles('ronen', rShifts)}
          </div>
        </div>
      </div>
    `;
  };

  // Inject Expanded Day Studio seamlessly inside buildCalendarWeekGrid whenever calExpandedDate is in this week!
  const prevBuildCalWeekGrid = Proto.buildCalendarWeekGrid;
  Proto.buildCalendarWeekGrid = function (visibleEvents, trips, visibleTasks, whoFilter, opts = {}) {
    const days = CalendarEngine.getWeekDays(this.calAnchorDate);
    const expDate = this.calExpandedDate;
    if (expDate && days.some(d => d.iso === expDate)) {
      const compact = Boolean(opts.compact);
      const headHtml = `
        <div class="cal-week-head ${compact ? 'is-compact' : ''}">
          <div style="font-size:9px;font-weight:800;color:var(--cal-text-3);text-align:center">שעה</div>
          ${days.map(d => `
            <button type="button" data-act="cal-select-day" data-date="${d.iso}" class="cal-day-hd ${d.isToday ? 'is-today' : ''} ${expDate === d.iso ? 'is-selected' : ''}">
              <span class="dow">${d.dowShort}</span>
              <span class="dom mono">${d.dayNum}</span>
            </button>
          `).join('')}
        </div>
      `;
      return `${headHtml}${this.buildExpandedDayStudio(expDate, visibleEvents, trips, opts)}`;
    }
    return prevBuildCalWeekGrid.call(this, visibleEvents, trips, visibleTasks, whoFilter, opts);
  };

  // Also add a clear "⤢ הזז שעות" pill in the Home Hub day bar when not expanded
  const addHubExpandBtn = (html, selIso) => {
    if (!html || html.includes('data-act="v66-expand-day"')) return html;
    return html.replace(
      'class="hub-cal-shifts-btn"',
      'class="hub-cal-shifts-btn"'
    ).replace(
      /<div class="hub-cal-daybar-top">/,
      '<div class="hub-cal-daybar-top">'
    ).replace(
      'title="לחץ לשינוי או פיצול משמרת ליום זה">',
      `title="לחץ לפתיחת יום אינטראקטיבי להזזת שעות">`
    );
  };

  // Make tapping .hub-cal-shifts-btn open the Expanded Day directly if collapsed (or open full override sheet if already expanded)
  // And make tapping any .cal-day-col expand that day immediately!
  const prevNavigateCalendar = Proto.navigateCalendar;
  Proto.navigateCalendar = function (dir = 1) {
    this.calExpandedDate = null;
    return prevNavigateCalendar.call(this, dir);
  };

  // --- 2.11 Smooth 60fps Drag, Resize & Tap-to-Add Controller on Expanded Day Canvas ---
  let expDrag = null;
  let lastSnapKey = '';
  let laneTapStart = null;

  const snap30 = (mins) => Math.round(mins / 30) * 30;

  const updateHud = (partnerId, sMin, eMin, show = true) => {
    const hud = document.getElementById('v66-drag-hud');
    if (!hud) return;
    if (!show) {
      hud.classList.add('hidden');
      return;
    }
    const ico = partnerId === 'adi' ? '🩷 עדי' : '🔵 רונן';
    hud.textContent = `${ico} • ${minToTime(sMin)}–${minToTime(eMin)} (${formatTileDuration(sMin, eMin)})`;
    hud.classList.remove('hidden');
  };

  // Prevent week-swipe & Peek long-press in app.js from hijacking touches/holds inside Expanded Day
  document.addEventListener('touchstart', (e) => {
    if (e.target?.closest?.('.exp-day-wrap')) {
      e.stopPropagation();
    }
  }, true);
  document.addEventListener('mousedown', (e) => {
    if (e.target?.closest?.('#v66-exp-canvas')) {
      e.stopPropagation();
    }
  }, true);

  document.addEventListener('pointerdown', (e) => {
    // Never hijack clicks on tile action buttons (✂️ / ✕)
    if (e.target?.closest?.('.exp-tile-btn')) return;

    const tile = e.target?.closest?.('[data-exp-tile="1"]');
    if (tile) {
      const canvas = document.getElementById('v66-exp-canvas');
      if (!canvas) return;
      e.preventDefault();
      e.stopPropagation();
      const handle = e.target?.closest?.('[data-exp-handle]');
      const mode = handle ? handle.dataset.expHandle : 'move';
      const origS = Number(tile.dataset.start);
      const origE = Number(tile.dataset.end);
      const rect = canvas.getBoundingClientRect();
      expDrag = {
        tile,
        partnerId: tile.dataset.partner === 'ronen' ? 'ronen' : 'adi',
        dateIso: tile.dataset.date,
        idx: Number(tile.dataset.idx),
        mode,
        startY: e.clientY,
        canvasH: Math.max(120, rect.height),
        origS,
        origE,
        curS: origS,
        curE: origE,
        moved: false
      };
      lastSnapKey = `${origS}-${origE}`;
      tile.classList.add('is-dragging');
      try { tile.setPointerCapture(e.pointerId); } catch {}
      updateHud(expDrag.partnerId, origS, origE, true);
      if (navigator.vibrate) try { navigator.vibrate(8); } catch {}
      return;
    }

    // Track clean tap on empty lane space to drop a 1-hour shift tile
    const lane = e.target?.closest?.('[data-exp-lane]');
    if (lane) {
      laneTapStart = {
        lane,
        partnerId: lane.dataset.expLane === 'ronen' ? 'ronen' : 'adi',
        dateIso: lane.dataset.date,
        x: e.clientX,
        y: e.clientY,
        ts: Date.now()
      };
    }
  });

  document.addEventListener('pointermove', (e) => {
    if (laneTapStart) {
      if (Math.abs(e.clientX - laneTapStart.x) > 10 || Math.abs(e.clientY - laneTapStart.y) > 10) {
        laneTapStart = null;
      }
    }
    if (!expDrag) return;
    e.preventDefault();
    const dy = e.clientY - expDrag.startY;
    if (Math.abs(dy) > 3) expDrag.moved = true;
    const deltaMin = (dy / expDrag.canvasH) * EXP_SPAN_MIN;
    let ns = expDrag.origS, ne = expDrag.origE;
    if (expDrag.mode === 'move') {
      const dur = expDrag.origE - expDrag.origS;
      ns = snap30(expDrag.origS + deltaMin);
      ns = Math.max(EXP_START_MIN, Math.min(EXP_END_MIN - dur, ns));
      ne = ns + dur;
    } else if (expDrag.mode === 'top') {
      ns = snap30(expDrag.origS + deltaMin);
      ns = Math.max(EXP_START_MIN, Math.min(expDrag.origE - 30, ns));
    } else if (expDrag.mode === 'bot') {
      ne = snap30(expDrag.origE + deltaMin);
      ne = Math.max(expDrag.origS + 30, Math.min(EXP_END_MIN, ne));
    }
    expDrag.curS = ns;
    expDrag.curE = ne;

    // Direct 60fps DOM update (no innerHTML churn!)
    const top = expMinToPct(ns);
    const bot = expMinToPct(ne);
    const h = Math.max(4.4, +(bot - top).toFixed(3));
    expDrag.tile.style.top = `${top}%`;
    expDrag.tile.style.height = `${h}%`;
    expDrag.tile.classList.toggle('is-tiny', (ne - ns) <= 60);
    const timeEl = expDrag.tile.querySelector('.exp-tile-time');
    if (timeEl) timeEl.textContent = `${minToTime(ns)}–${minToTime(ne)}`;
    const durEl = expDrag.tile.querySelector('.exp-tile-dur');
    if (durEl) durEl.textContent = formatTileDuration(ns, ne);
    updateHud(expDrag.partnerId, ns, ne, true);

    const snapKey = `${ns}-${ne}`;
    if (snapKey !== lastSnapKey) {
      lastSnapKey = snapKey;
      if (navigator.vibrate) try { navigator.vibrate(4); } catch {}
    }
  });

  const finishExpDrag = (cancelled = false) => {
    if (expDrag) {
      const st = expDrag;
      expDrag = null;
      st.tile.classList.remove('is-dragging');
      updateHud(st.partnerId, st.curS, st.curE, false);
      if (!cancelled && (st.curS !== st.origS || st.curE !== st.origE)) {
        const dObj = parseLocalDate(st.dateIso) || new Date();
        const sched = decodeWorkSchedule(app.workSchedules[st.partnerId], st.partnerId);
        const curShifts = CalendarEngine.getEffectiveDayShifts(sched, dObj.getDay(), st.dateIso).map(b => ({ ...b }));
        if (curShifts[st.idx]) {
          curShifts[st.idx] = { start: minToTime(st.curS), end: minToTime(st.curE) };
          commitPartnerDayShifts(st.dateIso, st.partnerId, curShifts);
          FeedbackEngine.play('pop', app.settings.soundEnabled);
        }
      } else if (cancelled) {
        app.renderMainPreservingFocus();
      }
      return;
    }

    if (!cancelled && laneTapStart && (Date.now() - laneTapStart.ts < 420)) {
      const lt = laneTapStart;
      laneTapStart = null;
      const rect = lt.lane.getBoundingClientRect();
      if (rect.height > 0) {
        const ratio = Math.max(0, Math.min(1, (lt.y - rect.top) / rect.height));
        const rawMin = EXP_START_MIN + ratio * EXP_SPAN_MIN;
        const startH = Math.max(EXP_START_MIN, Math.min(EXP_END_MIN - 60, Math.floor(rawMin / 60) * 60));
        const endH = Math.min(EXP_END_MIN, startH + 60);
        const dObj = parseLocalDate(lt.dateIso) || new Date();
        const sched = decodeWorkSchedule(app.workSchedules[lt.partnerId], lt.partnerId);
        const curShifts = CalendarEngine.getEffectiveDayShifts(sched, dObj.getDay(), lt.dateIso).map(b => ({ ...b }));
        if (curShifts.length < 6) {
          curShifts.push({ start: minToTime(startH), end: minToTime(endH) });
          commitPartnerDayShifts(lt.dateIso, lt.partnerId, curShifts);
          FeedbackEngine.play('pop', app.settings.soundEnabled);
        }
      }
    } else {
      laneTapStart = null;
    }
  };

  document.addEventListener('pointerup', () => finishExpDrag(false));
  document.addEventListener('pointercancel', () => finishExpDrag(true));

  // --- 2.12 Click Handlers for Expanding Days, Tile Actions & Friday Modes ---
  document.addEventListener('click', (e) => {
    // Intercept taps on a calendar day column body (.cal-day-col) -> expand immediately!
    const dayCol = e.target?.closest?.('.cal-day-col[data-date]');
    if (dayCol && !e.target?.closest?.('.cal-ev-block, button')) {
      const dt = dayCol.dataset.date;
      if (dt) {
        e.preventDefault();
        e.stopImmediatePropagation();
        app.calSelectedDate = dt;
        app.calExpandedDate = dt;
        app.renderMain();
        return;
      }
    }

    // Intercept day header clicks when already expanded (switch days smoothly, or collapse on same day)
    const dayHd = e.target?.closest?.('.cal-day-hd[data-date]');
    if (dayHd && app.calExpandedDate) {
      const dt = dayHd.dataset.date;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (dt === app.calExpandedDate) {
        app.calExpandedDate = null;
      } else {
        app.calSelectedDate = dt;
        app.calExpandedDate = dt;
      }
      app.renderMain();
      return;
    }

    const btn = e.target?.closest?.('[data-act]');
    if (!btn) return;
    const act = btn.dataset.act;

    if (act === 'cal-toggle-mode' || act === 'cal-today') {
      app.calExpandedDate = null;
      return; // allow default handler in app.js to run
    }

    if (act === 'v66-expand-day') {
      e.preventDefault(); e.stopImmediatePropagation();
      const dt = btn.dataset.date || app.calSelectedDate || todayISO(0);
      app.calSelectedDate = dt;
      app.calAnchorDate = dt;
      app.calViewMode = 'week';
      app.calExpandedDate = dt;
      app.renderMain();
      return;
    }

    if (act === 'v66-collapse-day') {
      e.preventDefault(); e.stopImmediatePropagation();
      app.calExpandedDate = null;
      app.renderMain();
      return;
    }

    if (act === 'v66-exp-step') {
      e.preventDefault(); e.stopImmediatePropagation();
      const dir = Number(btn.dataset.dir) || 1;
      const nextIso = addDaysISO(app.calExpandedDate || app.calSelectedDate || todayISO(0), dir);
      app.calSelectedDate = nextIso;
      app.calAnchorDate = nextIso;
      app.calExpandedDate = nextIso;
      app.renderMain();
      return;
    }

    if (act === 'v66-exp-split') {
      e.preventDefault(); e.stopImmediatePropagation();
      const p = btn.dataset.partner === 'ronen' ? 'ronen' : 'adi';
      const dt = btn.dataset.date;
      const idx = Number(btn.dataset.idx);
      const dObj = parseLocalDate(dt) || new Date();
      const sched = decodeWorkSchedule(app.workSchedules[p], p);
      const cur = CalendarEngine.getEffectiveDayShifts(sched, dObj.getDay(), dt).map(b => ({ ...b }));
      const next = splitShiftAtIdx(cur, idx);
      commitPartnerDayShifts(dt, p, next);
      FeedbackEngine.play('pop', app.settings.soundEnabled);
      return;
    }

    if (act === 'v66-exp-del') {
      e.preventDefault(); e.stopImmediatePropagation();
      const p = btn.dataset.partner === 'ronen' ? 'ronen' : 'adi';
      const dt = btn.dataset.date;
      const idx = Number(btn.dataset.idx);
      const dObj = parseLocalDate(dt) || new Date();
      const sched = decodeWorkSchedule(app.workSchedules[p], p);
      const cur = CalendarEngine.getEffectiveDayShifts(sched, dObj.getDay(), dt).map(b => ({ ...b }));
      cur.splice(idx, 1);
      commitPartnerDayShifts(dt, p, cur, `המקטע הוסר (${USERS[p].name})`);
      return;
    }

    if (act === 'v66-exp-off') {
      e.preventDefault(); e.stopImmediatePropagation();
      const p = btn.dataset.partner === 'ronen' ? 'ronen' : 'adi';
      const dt = btn.dataset.date;
      commitPartnerDayShifts(dt, p, [], `🏖️ הוגדר חופש ל${USERS[p].name} ב-${formatShortHebDate(dt)}`);
      return;
    }

    if (act === 'v66-exp-add-hour') {
      e.preventDefault(); e.stopImmediatePropagation();
      const p = btn.dataset.partner === 'ronen' ? 'ronen' : 'adi';
      const dt = btn.dataset.date;
      const dObj = parseLocalDate(dt) || new Date();
      const dow = dObj.getDay();
      const sched = decodeWorkSchedule(app.workSchedules[p], p);
      const cur = CalendarEngine.getEffectiveDayShifts(sched, dow, dt).map(b => ({ ...b }));
      if (cur.length < 6) {
        if (!cur.length) {
          cur.push(dow === 5 ? { start: '08:00', end: '13:00' } : { start: '08:00', end: '09:00' });
        } else {
          const ivs = shiftsToIntervals(cur);
          const lastEnd = ivs[ivs.length - 1][1];
          const sM = Math.min(1320, lastEnd + 60);
          cur.push({ start: minToTime(sM), end: minToTime(Math.min(EXP_END_MIN, sM + 60)) });
        }
        commitPartnerDayShifts(dt, p, cur);
        FeedbackEngine.play('pop', app.settings.soundEnabled);
      }
      return;
    }

    if (act === 'v66-exp-fri-quick') {
      e.preventDefault(); e.stopImmediatePropagation();
      const p = btn.dataset.partner === 'ronen' ? 'ronen' : 'adi';
      const dt = btn.dataset.date;
      const sched = decodeWorkSchedule(app.workSchedules[p], p);
      const cur = CalendarEngine.getEffectiveDayShifts(sched, 5, dt);
      if (cur.length) {
        commitPartnerDayShifts(dt, p, [], `🏖️ ${USERS[p].name} בחופש בשישי זה`);
      } else {
        const friTpl = (sched.days?.[5] && sched.days[5].length) ? sched.days[5] : [{ start: '08:00', end: '13:00' }];
        commitPartnerDayShifts(dt, p, friTpl, `💼 נוספה עבודה בשישי ל${USERS[p].name} (${friTpl[0].start}–${friTpl[0].end})`);
      }
      FeedbackEngine.play('complete', app.settings.soundEnabled);
      return;
    }

    if (act === 'v66-exp-reset') {
      e.preventDefault(); e.stopImmediatePropagation();
      const dt = btn.dataset.date;
      for (const p of ['ronen', 'adi']) {
        const sched = decodeWorkSchedule(app.workSchedules[p], p);
        if (sched.overrides && Object.prototype.hasOwnProperty.call(sched.overrides, dt)) {
          const nextOvr = { ...sched.overrides };
          delete nextOvr[dt];
          app.saveWorkSchedule(p, { ...sched, overrides: nextOvr });
        }
      }
      app.toast(`↺ ${formatShortHebDate(dt)} הוחזר לשגרה השבועית`, 'indigo');
      return;
    }

    if (act === 'v66-exp-save-routine') {
      e.preventDefault(); e.stopImmediatePropagation();
      const dt = btn.dataset.date;
      const dObj = parseLocalDate(dt) || new Date();
      const dow = dObj.getDay();
      for (const p of ['ronen', 'adi']) {
        const sched = decodeWorkSchedule(app.workSchedules[p], p);
        const eff = CalendarEngine.getEffectiveDayShifts(sched, dow, dt).map(b => ({ ...b }));
        const nextDays = { ...(sched.days || {}), [dow]: eff };
        const nextOvr = { ...(sched.overrides || {}) };
        delete nextOvr[dt];
        const extra = dow === 5 ? { fridayMode: eff.length ? (sched.fridayMode === 'alternate' ? 'alternate' : 'every') : 'off' } : {};
        app.saveWorkSchedule(p, { ...sched, days: nextDays, overrides: nextOvr, ...extra });
      }
      FeedbackEngine.play('complete', app.settings.soundEnabled);
      app.toast(`📌 סידור יום ${HEB_DOW_FULL[dow]} נשמר כשגרה השבועית!`, 'emerald');
      return;
    }

    // Override ws-add-shift to support up to 6 shifts + smart Friday default (08:00-13:00)
    if (act === 'ws-add-shift' && app.workScheduleDraft) {
      e.preventDefault(); e.stopImmediatePropagation();
      const p = app.workScheduleTab === 'ronen' ? 'ronen' : 'adi';
      const dow = Number(btn.dataset.dow);
      const arr = app.workScheduleDraft[p].days[dow] || [];
      if (arr.length < 6) {
        if (arr.length === 0) {
          arr.push(dow === 5 ? { start: '08:00', end: '13:00' } : { start: '08:00', end: '16:00' });
        } else {
          const ivs = shiftsToIntervals(arr);
          const lastEnd = ivs.length ? ivs[ivs.length - 1][1] : 960;
          const sM = Math.min(1320, lastEnd + 60);
          arr.push({ start: minToTime(sM), end: minToTime(Math.min(EXP_END_MIN, sM + 60)) });
        }
        app.workScheduleDraft[p].days[dow] = arr;
        if (dow === 5 && app.workScheduleDraft[p].fridayMode === 'off') {
          app.workScheduleDraft[p].fridayMode = 'every';
        }
        app.renderSheet();
      }
      return;
    }

    // Friday Work Mode selector in Weekly Work Schedule Sheet
    if (act === 'v66-ws-friday-mode' && app.workScheduleDraft) {
      e.preventDefault(); e.stopImmediatePropagation();
      const p = app.workScheduleTab === 'ronen' ? 'ronen' : 'adi';
      const mode = ['off', 'every', 'alternate'].includes(btn.dataset.val) ? btn.dataset.val : 'off';
      const sched = app.workScheduleDraft[p];
      sched.fridayMode = mode;
      if (mode === 'off') {
        sched.days[5] = [];
      } else {
        if (!sched.days[5] || !sched.days[5].length) {
          sched.days[5] = [{ start: '08:00', end: '13:00' }];
        }
        if (mode === 'alternate' && !sched.fridayAnchor) {
          sched.fridayAnchor = getNextFridayISO(todayISO(0));
        }
      }
      app.renderSheet();
      return;
    }

    if (act === 'v66-ws-friday-flip' && app.workScheduleDraft) {
      e.preventDefault(); e.stopImmediatePropagation();
      const p = app.workScheduleTab === 'ronen' ? 'ronen' : 'adi';
      const sched = app.workScheduleDraft[p];
      const nextFri = getNextFridayISO(todayISO(0));
      const curAnchor = sched.fridayAnchor || nextFri;
      const curWorks = isAlternateFridayWorking(nextFri, curAnchor);
      sched.fridayAnchor = curWorks ? addDaysISO(nextFri, 7) : nextFri;
      app.renderSheet();
      return;
    }
  }, true);

  // Apply updated theme-color & initial UI immediately
  app.applyTheme();
  app.renderHeader();
  app.renderMain();
}
