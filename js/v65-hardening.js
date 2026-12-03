// Pulse Duo v6.8.9 — Data Integrity Hardening (P0/P1/P2) & Visual Polish Runtime
import {
  KEYS, USERS, DEFAULT_WORK_SCHEDULES, HEB_MONTHS, HEB_DOW_FULL, HEB_DOW_SHORT, CAL_CATEGORIES,
  isoFromDate, todayISO, addDaysISO, parseLocalDate, formatShortHebDate, timeToMin, minToTime,
  normTask, normExpense, normShoppingItem, normShopStat,
  normTrip, normTripExpense, normCalendarEvent, normWorkSchedule,
  evalMathExpr, formatILS, esc, uid
} from './constants.js';
import { CalendarEngine } from './calendar.js';
import { AlertEngine, CloudSyncEngine, FinanceEngine, FxEngine, FeedbackEngine } from './engines.js';
import { GeminiAIEngine, AI_PROVIDERS } from './nlp-ai.js';

const V65_VERSION = '6.8.9';
const SNAPSHOT_TS_KEY = 'ra_v65_last_snapshot_day';
const HEB_MONTHS_SHORT = ['ינו׳', 'פבר׳', 'מרץ', 'אפר׳', 'מאי', 'יוני', 'יולי', 'אוג׳', 'ספט׳', 'אוק׳', 'נוב׳', 'דצמ׳'];
const SEED_IDS = new Set(['welcome_rabbi', 'welcome_tami4']);
const VALID_COLLECTIONS = ['tasks', 'expenses', 'shopping', 'shop_stats', 'trips', 'trip_expenses', 'events', 'work_schedule', 'vouchers', 'audit'];
const VOUCHERS_LS_KEY = 'ra_v68_vouchers';
const PENDING_MEDIA_LS_KEY = 'ra_v68_pending_media';
const HUB_VOUCHERS_MIG_KEY = 'ra_v681_vouchers_hub_migrated';
const MEDIA_CACHE_NAME = 'pulse-duo-media-v1';
const VOUCHER_ARCHIVE_RETENTION_DAYS = 30;

export function normVoucher(raw = {}, actor = 'ronen') {
  const nowIso = new Date().toISOString();
  const amtAg = Number.isFinite(Number(raw?.amountAgorot))
    ? Math.max(0, Math.round(Number(raw.amountAgorot)))
    : Math.max(0, Math.round((parseFloat(raw?.amount) || 0) * 100));
  const initAg = Number.isFinite(Number(raw?.initialAmountAgorot)) && Number(raw.initialAmountAgorot) > 0
    ? Math.max(amtAg, Math.round(Number(raw.initialAmountAgorot)))
    : amtAg;
  const merchant = String(raw?.merchant || '').trim().slice(0, 60);
  const rawTitle = String(raw?.title || '').trim().slice(0, 90);
  const title = rawTitle || (merchant ? '' : 'שובר');
  const redemptions = Array.isArray(raw?.redemptions)
    ? raw.redemptions
        .filter(r => r && Number(r.amountAgorot) > 0)
        .map(r => ({
          amountAgorot: Math.round(Number(r.amountAgorot)),
          at: String(r.at || nowIso),
          by: r.by === 'adi' ? 'adi' : 'ronen'
        }))
        .slice(-25)
    : [];
  return {
    id: String(raw?.id || uid('vch')),
    merchant,
    title,
    amountAgorot: amtAg,
    initialAmountAgorot: initAg,
    redemptions,
    code: String(raw?.code || '').trim().slice(0, 80),
    expiryDate: /^\d{4}-\d{2}-\d{2}$/.test(String(raw?.expiryDate || '')) ? String(raw.expiryDate) : '',
    notes: String(raw?.notes || '').trim().slice(0, 260),
    imageId: String(raw?.imageId || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64),
    used: Boolean(raw?.used),
    usedAt: raw?.used ? (raw?.usedAt || nowIso) : '',
    addedBy: raw?.addedBy === 'adi' ? 'adi' : (raw?.addedBy === 'ronen' ? 'ronen' : (actor === 'adi' ? 'adi' : 'ronen')),
    createdAt: raw?.createdAt || nowIso,
    updatedAt: raw?.updatedAt || nowIso
  };
}

function buildV681FirebaseRules(secret = '') {
  const clean = String(secret || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32);
  const dataKey = clean ? `ronen_adi_v4_${clean}` : 'ronen_adi_v4';
  const mediaKey = `${dataKey}_media`;
  return JSON.stringify({
    rules: {
      '.read': false,
      '.write': false,
      [dataKey]: { '.read': true, '.write': true },
      [mediaKey]: { '.read': true, '.write': true }
    }
  }, null, 2);
}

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
    .map(b => {
      const lbl = String(b?.label || '').trim().slice(0, 40);
      const obj = {
        start: /^\d{2}:\d{2}$/.test(String(b?.start || '')) ? String(b.start) : '',
        end: /^\d{2}:\d{2}$/.test(String(b?.end || '')) ? String(b.end) : ''
      };
      if (lbl) obj.label = lbl;
      return obj;
    })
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


function sanitizeSharedBlocks(arr) {
  if (!Array.isArray(arr)) return [];
  return arr
    .map(b => ({
      id: String(b?.id || uid('sb')),
      title: String(b?.title || 'לוז משותף').trim().slice(0, 60) || 'לוז משותף',
      icon: String(b?.icon || '🟣').trim().slice(0, 4) || '🟣',
      start: /^\d{2}:\d{2}$/.test(String(b?.start || '')) ? String(b.start) : '',
      end: /^\d{2}:\d{2}$/.test(String(b?.end || '')) ? String(b.end) : ''
    }))
    .filter(b => {
      const sm = timeToMin(b.start), em = timeToMin(b.end);
      return sm !== null && em !== null && em > sm;
    })
    .sort((a, b) => a.start.localeCompare(b.start))
    .slice(0, 8);
}

export function decodeSharedSchedule(raw = {}) {
  const days = {};
  for (let d = 0; d < 7; d++) {
    const src = raw?.days?.[d] ?? raw?.days?.[String(d)];
    if (src && typeof src === 'object' && src.__off === true) days[d] = [];
    else if (Array.isArray(src)) days[d] = sanitizeSharedBlocks(src);
    else days[d] = [];
  }
  const overrides = {};
  if (raw && raw.overrides && typeof raw.overrides === 'object') {
    for (const [dt, val] of Object.entries(raw.overrides)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dt)) continue;
      if (val && typeof val === 'object' && val.__off === true) overrides[dt] = [];
      else if (Array.isArray(val)) overrides[dt] = sanitizeSharedBlocks(val);
    }
  }
  return {
    id: 'shared',
    enabled: raw?.enabled !== undefined ? Boolean(raw.enabled) : true,
    hasSaved: true,
    days,
    overrides,
    updatedAt: raw?.updatedAt || new Date().toISOString()
  };
}

export function encodeSharedScheduleForWire(sched = {}) {
  const clean = decodeSharedSchedule(sched);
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
    id: 'shared',
    enabled: Boolean(clean.enabled),
    hasSaved: true,
    days: wireDays,
    overrides: wireOverrides,
    updatedAt: clean.updatedAt || new Date().toISOString()
  };
}

function sharedScheduleContentHash(sched = {}) {
  const clean = decodeSharedSchedule(sched);
  const oKeys = Object.keys(clean.overrides).sort();
  const o = {};
  for (const k of oKeys) o[k] = clean.overrides[k];
  return JSON.stringify({ enabled: clean.enabled, days: clean.days, overrides: o });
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

  // --- 2.0 CRITICAL iOS Safari Fix (v6.7.6): Prevent endPeekInteraction's clearDomSelection()
  //     (window.getSelection().removeAllRanges() 85ms after every touchend) from wiping the caret inside focused inputs! ---
  try {
    if (typeof Selection !== 'undefined' && Selection.prototype && !Selection.prototype._v676Guarded) {
      const isTextControlFocused = () => {
        const ae = document.activeElement;
        if (!ae) return false;
        const tag = ae.tagName;
        return tag === 'INPUT' || tag === 'TEXTAREA' || Boolean(ae.isContentEditable);
      };
      const origRemoveAll = Selection.prototype.removeAllRanges;
      if (typeof origRemoveAll === 'function') {
        Selection.prototype.removeAllRanges = function () {
          if (isTextControlFocused()) return;
          return origRemoveAll.apply(this, arguments);
        };
      }
      const origEmpty = Selection.prototype.empty;
      if (typeof origEmpty === 'function') {
        Selection.prototype.empty = function () {
          if (isTextControlFocused()) return;
          return origEmpty.apply(this, arguments);
        };
      }
      Selection.prototype._v676Guarded = true;
    }
  } catch {}

  // Cancel any pending peek-release cleanup timer whenever the user taps or focuses a form input inside a sheet
  document.addEventListener('focusin', (e) => {
    const t = e.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) {
      clearTimeout(app._peekHoldReleaseTimer);
      document.documentElement.classList.remove('is-peeking-hold');
      document.getElementById('sheet-backdrop')?.classList.remove('is-finger-down');
    }
  }, true);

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
      app.workSchedules.shared = decodeSharedSchedule(rawWs.shared || {});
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
      ? (id === 'shared' ? encodeSharedScheduleForWire(data) : encodeWorkScheduleForWire(data, id))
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
      vouchers: this.app.vouchersMap || {},
      work_schedule: {
        ronen: encodeWorkScheduleForWire(this.app.workSchedules.ronen, 'ronen'),
        adi: encodeWorkScheduleForWire(this.app.workSchedules.adi, 'adi'),
        shared: encodeSharedScheduleForWire(this.app.workSchedules.shared)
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
            Object.keys(this.app.eventsMap).length ||
            Object.keys(this.app.vouchersMap || {}).length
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
      vouchers: this.app.vouchersMap || {},
              work_schedule: {
                ronen: encodeWorkScheduleForWire(this.app.workSchedules.ronen, 'ronen'),
                adi: encodeWorkScheduleForWire(this.app.workSchedules.adi, 'adi'),
                shared: encodeSharedScheduleForWire(this.app.workSchedules.shared)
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
    const nextTasks = {}, nextExp = {}, nextShop = {}, nextShopStats = {}, nextTrips = {}, nextTripExp = {}, nextEvents = {}, nextVouchers = {};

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
    if (root.vouchers && typeof root.vouchers === 'object') {
      Object.entries(root.vouchers).forEach(([k, v]) => {
        if (v) { const vc = normVoucher({ ...v, id: v.id || k }, this.user); nextVouchers[vc.id] = vc; }
      });
    }
    if (root.work_schedule && typeof root.work_schedule === 'object') {
      if (root.work_schedule.ronen) this.workSchedules.ronen = decodeWorkSchedule(root.work_schedule.ronen, 'ronen');
      if (root.work_schedule.adi) this.workSchedules.adi = decodeWorkSchedule(root.work_schedule.adi, 'adi');
      if (root.work_schedule.shared) this.workSchedules.shared = decodeSharedSchedule(root.work_schedule.shared);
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
    this.vouchersMap = nextVouchers;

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
        if (data.shared) this.workSchedules.shared = decodeSharedSchedule(data.shared);
      } else if (parts.length === 2 && (id === 'ronen' || id === 'adi' || id === 'shared') && data) {
        const inc = id === 'shared' ? decodeSharedSchedule(data) : decodeWorkSchedule(data, id);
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
      : col === 'vouchers' ? (this.vouchersMap || (this.vouchersMap = {}))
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
      : col === 'vouchers' ? normVoucher({ ...val, id: key }, this.user)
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
      else if (col === 'vouchers') this.vouchersMap = obj;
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
      ['vouchers', () => localStorage.setItem(VOUCHERS_LS_KEY, JSON.stringify(this.vouchersMap || {}))],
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
    const isShared = partnerId === 'shared';
    const clean = isShared
      ? decodeSharedSchedule({ ...sched, hasSaved: true, updatedAt: new Date().toISOString() })
      : decodeWorkSchedule({ ...sched, hasSaved: true, updatedAt: new Date().toISOString() }, partnerId);
    const same = prev && (isShared
      ? sharedScheduleContentHash(prev) === sharedScheduleContentHash(clean)
      : workScheduleContentHash(prev) === workScheduleContentHash(clean));
    if (same) {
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
      const vouchers = toObjList(parsed.vouchers);

      const patches = { tasks: {}, expenses: {}, shopping: {}, shop_stats: {}, trips: {}, trip_expenses: {}, events: {}, vouchers: {}, work_schedule: {} };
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
      for (const rvc of vouchers) { if (rvc.merchant || rvc.title) tryMerge('vouchers', this.vouchersMap, normVoucher(rvc, this.user), false); }

      if (parsed.work_schedule && typeof parsed.work_schedule === 'object') {
        for (const p of ['ronen', 'adi']) {
          if (parsed.work_schedule[p]) {
            const dec = decodeWorkSchedule(parsed.work_schedule[p], p);
            this.workSchedules[p] = dec;
            patches.work_schedule[p] = encodeWorkScheduleForWire(dec, p);
          }
        }
        if (parsed.work_schedule.shared) {
          const decS = decodeSharedSchedule(parsed.work_schedule.shared);
          this.workSchedules.shared = decS;
          patches.work_schedule.shared = encodeSharedScheduleForWire(decS);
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
        vouchers: this.vouchersMap || {},
        work_schedule: {
          ronen: encodeWorkScheduleForWire(this.workSchedules.ronen, 'ronen'),
          adi: encodeWorkScheduleForWire(this.workSchedules.adi, 'adi'),
          shared: encodeSharedScheduleForWire(this.workSchedules.shared)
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
      tasks.push(caches.keys().then(ks => Promise.all(ks.filter(k => !k.startsWith('pulse-duo-media')).map(k => caches.delete(k)))));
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
      return txt.replace(/(\?cloud=[^\s&]+)(?!&secret=)/g, `$1&secret=${encodeURIComponent(secret)}`);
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
      .map(it => {
        const s = Math.max(360, Math.round(it[0]));
        const e = Math.min(1410, Math.round(it[1]));
        const lbl = String(it[2] || '').trim().slice(0, 40);
        return [s, e, lbl];
      })
      .filter(([s, e]) => e > s)
      .sort((a, b) => a[0] - b[0]);
    const merged = [];
    for (const [s, e, lbl] of clean) {
      if (!merged.length || s > merged[merged.length - 1][1]) {
        merged.push([s, e, lbl]);
      } else {
        merged[merged.length - 1][1] = Math.max(merged[merged.length - 1][1], e);
        if (!merged[merged.length - 1][2] && lbl) merged[merged.length - 1][2] = lbl;
      }
    }
    return merged.slice(0, 6).map(([s, e, lbl]) => {
      const obj = { start: minToTime(s), end: minToTime(e) };
      if (lbl) obj.label = lbl;
      return obj;
    });
  };

  const shiftsToIntervals = (shifts = []) =>
    (shifts || [])
      .map(b => [timeToMin(b?.start), timeToMin(b?.end), String(b?.label || '').trim().slice(0, 40)])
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
    const lbl = String(b.label || '').trim();
    const mk = (st, en) => lbl ? { start: minToTime(st), end: minToTime(en), label: lbl } : { start: minToTime(st), end: minToTime(en) };
    const next = [
      ...shifts.slice(0, idx),
      mk(s, bStart),
      mk(bEnd, e),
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
    const next = shifts.map((x, i) => i === idx ? { ...x, start: minToTime(s), end: minToTime(e) } : x);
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

  // Scroll-safe Touch & Mouse Paint Controller (vertical swipe scrolls sheet; tap toggles; horizontal swipe paints!)
  document.addEventListener('touchmove', (e) => {
    if (paintState && paintState.painting) e.preventDefault();
  }, { passive: false });

  document.addEventListener('pointerdown', (e) => {
    const cell = e.target?.closest?.('.sh-cell[data-sh-hour]');
    if (!cell) return;
    const grid = cell.closest('.shift-hour-grid');
    if (!grid) return;
    const isTouch = e.pointerType === 'touch';
    const isLit = cell.classList.contains('is-on') || cell.classList.contains('is-partial');
    paintState = {
      grid,
      startCell: cell,
      scope: grid.dataset.shScope,
      partnerId: grid.dataset.shPartner,
      key: grid.dataset.shKey,
      turnOn: !isLit,
      visited: new Set(),
      startX: e.clientX,
      startY: e.clientY,
      painting: !isTouch
    };
    if (!isTouch) {
      e.preventDefault();
      applyPaintCell(cell);
    }
  });

  document.addEventListener('pointermove', (e) => {
    if (!paintState) return;
    if (!paintState.painting) {
      const dx = Math.abs(e.clientX - paintState.startX);
      const dy = Math.abs(e.clientY - paintState.startY);
      if (dy > 8 && dy >= dx) {
        paintState = null; // User is scrolling the sheet vertically — never accidentally toggle hours!
        return;
      }
      if (dx > 10 && dx > dy * 1.2) {
        paintState.painting = true;
        applyPaintCell(paintState.startCell);
      } else {
        return;
      }
    }
    const el = document.elementFromPoint(e.clientX, e.clientY);
    const cell = el?.closest?.('.sh-cell[data-sh-hour]');
    if (cell) applyPaintCell(cell);
  });

  const endPaint = (cancelled = false) => {
    if (!paintState) return;
    const st = paintState;
    if (!cancelled && !st.painting && st.startCell) {
      applyPaintCell(st.startCell);
    }
    paintState = null;
  };
  document.addEventListener('pointerup', () => endPaint(false));
  document.addEventListener('pointercancel', () => endPaint(true));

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
  const makeHubShiftsTappable = (html) => html;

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
  // 2.10 Pulse Duo v6.8.9 — Calendar 2.0: Day Studio (44px/hr, Live Events,
  //      Mutual Free Time, Double-Tap Bite, Copy-to-Days, Undo, Friday Work & Hub Heat-Map)
  // =========================================================================
  const V67_START_MIN = 420;  // 07:00
  const V67_END_MIN = 1380;   // 23:00
  const V67_SPAN_MIN = V67_END_MIN - V67_START_MIN; // 960 min (16 hours)
  const V67_PX_PER_HR = 44;   // 44px/hr => 22px per 30-min snap => 704px total
  const V67_HOURS = [7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23];

  app._v67UndoStack = [];
  app._v67CopyOpen = false;
  app._v67CopyWho = 'adi';
  app._v67CopyTargets = new Set();
  app._v67DayScrollTop = null;
  app._v67DayScrollDate = '';

  // Default Calendar tab to Day Studio ('day') for clean, spacious mobile UX
  if (!app._v67ModeInit) {
    app._v67ModeInit = true;
    app.calViewMode = 'day';
  }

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

  // Override CalendarEngine.getEffectiveDayShifts globally (overrides + Friday every/alternate/off)
  CalendarEngine.getEffectiveDayShifts = function (schedule, dow, dateIso = '') {
    if (!schedule || !schedule.enabled) return [];
    if (dateIso && schedule.overrides && Object.prototype.hasOwnProperty.call(schedule.overrides, dateIso)) {
      return Array.isArray(schedule.overrides[dateIso]) ? schedule.overrides[dateIso] : [];
    }
    const base = Array.isArray(schedule.days?.[dow]) ? schedule.days[dow] : [];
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

  // Also ensure getWorkLedBlocks respects dateIso whenever passed
  const origGetWorkLedBlocks = CalendarEngine.getWorkLedBlocks.bind(CalendarEngine);
  CalendarEngine.getWorkLedBlocks = function (schedule, dow, dateIso = '') {
    if (!schedule || !schedule.enabled) return [];
    const raw = dateIso
      ? this.getEffectiveDayShifts(schedule, dow, dateIso)
      : (schedule.days?.[dow] || []);
    return raw.map(b => {
      const s = timeToMin(b.start), e = timeToMin(b.end);
      if (s === null || e === null || e <= s) return null;
      const topPct = this.minToPct(s);
      const botPct = this.minToPct(e);
      const heightPct = Math.max(2, +(botPct - topPct).toFixed(2));
      return { start: b.start, end: b.end, topPct, heightPct };
    }).filter(Boolean);
  };

  // Compute mutual free windows for a single day (07:00-23:00)
  const computeDayFreeWindows = (dateIso, workSchedules, allEvents = [], allTrips = [], minDur = 30) => {
    const dObj = parseLocalDate(dateIso);
    if (!dObj) return [];
    const dow = dObj.getDay();
    if (CalendarEngine.tripsOnDate(allTrips, dateIso).length) return [];
    const busy = [];
    for (const p of ['ronen', 'adi']) {
      for (const b of CalendarEngine.getEffectiveDayShifts(workSchedules?.[p], dow, dateIso)) {
        const s = timeToMin(b.start), e = timeToMin(b.end);
        if (s !== null && e !== null && e > s) busy.push([s, e]);
      }
    }
    for (const ev of (allEvents || [])) {
      if (!CalendarEngine.occursOnDate(ev, dateIso)) continue;
      if (ev.allDay || !ev.startTime) return [];
      const s = timeToMin(ev.startTime);
      if (s === null) continue;
      const rawE = timeToMin(ev.endTime) ?? (s + 60);
      if (ev.date === dateIso) {
        busy.push([s, rawE <= s ? 1440 : Math.max(s + 30, rawE)]);
      } else if (ev.endDate === dateIso && rawE <= s) {
        busy.push([0, rawE]);
      } else {
        return [];
      }
    }
    busy.sort((a, b) => a[0] - b[0]);
    const merged = [];
    for (const [s, e] of busy) {
      const cs = Math.max(V67_START_MIN, s), ce = Math.min(V67_END_MIN, e);
      if (ce <= cs) continue;
      if (!merged.length || cs > merged[merged.length - 1][1]) merged.push([cs, ce]);
      else merged[merged.length - 1][1] = Math.max(merged[merged.length - 1][1], ce);
    }
    const free = [];
    let cur = V67_START_MIN;
    for (const [bs, be] of merged) {
      if (bs - cur >= minDur) free.push([cur, bs]);
      cur = Math.max(cur, be);
    }
    if (V67_END_MIN - cur >= minDur) free.push([cur, V67_END_MIN]);
    return free;
  };

  // Smart Double-Tap Bite: carves a 1-hour (or 30-min) break right at the tapped hour
  const biteShiftAtMinute = (shifts = [], idx, tapMin) => {
    const b = shifts[idx];
    if (!b) return null;
    const s = timeToMin(b.start), e = timeToMin(b.end);
    if (s === null || e === null || (e - s) < 90) return null;
    const dur = e - s;
    const gap = dur >= 150 ? 60 : 30;
    const snap = gap === 60 ? 60 : 30;
    let bStart = Math.floor(tapMin / snap) * snap;
    bStart = Math.max(s + 30, Math.min(e - gap - 30, bStart));
    const bEnd = bStart + gap;
    if (bStart <= s || bEnd >= e) return null;
    const lbl = String(b.label || '').trim();
    const mk = (st, en) => lbl ? { start: minToTime(st), end: minToTime(en), label: lbl } : { start: minToTime(st), end: minToTime(en) };
    const next = [
      ...shifts.slice(0, idx),
      mk(s, bStart),
      mk(bEnd, e),
      ...shifts.slice(idx + 1)
    ];
    return normalizeMergeShifts(shiftsToIntervals(next));
  };

  const pushUndo = (entry) => {
    app._v67UndoStack.push(entry);
    if (app._v67UndoStack.length > 20) app._v67UndoStack.shift();
  };

  const commitPartnerDayShifts = (dateIso, partnerId, nextShifts, toastMsg = '', recordUndo = true) => {
    const sched = decodeWorkSchedule(app.workSchedules[partnerId], partnerId);
    if (recordUndo) {
      const prevCopy = JSON.parse(JSON.stringify(sched));
      pushUndo({
        label: `שינוי משמרת ${USERS[partnerId].name}`,
        restore: () => app.saveWorkSchedule(partnerId, prevCopy)
      });
    }
    const cleanShifts = normalizeMergeShifts(shiftsToIntervals(nextShifts));
    const nextOvr = { ...(sched.overrides || {}), [dateIso]: cleanShifts };
    app.saveWorkSchedule(partnerId, { ...sched, overrides: nextOvr });
    if (toastMsg) app.toast(toastMsg, 'emerald');
  };

  const v67MinToPct = (mins) => {
    const c = Math.max(V67_START_MIN, Math.min(V67_END_MIN, mins));
    return +(((c - V67_START_MIN) / V67_SPAN_MIN) * 100).toFixed(3);
  };

  const formatTileDuration = (sMin, eMin) => {
    const hrs = +((eMin - sMin) / 60).toFixed(1);
    return hrs === 1 ? 'שעה אחת' : `${hrs} שע׳`;
  };

  // Live conflict check during shift or event drag
  const findLiveDragConflict = (dragObj, ns, ne) => {
    const dt = dragObj.dateIso;
    const dObj = parseLocalDate(dt) || new Date();
    const dow = dObj.getDay();
    if (dragObj.kind === 'shift') {
      const p = dragObj.partnerId;
      for (const ev of app.eventsList) {
        if (!CalendarEngine.occursOnDate(ev, dt) || ev.allDay || !ev.startTime) continue;
        if (ev.who !== 'both' && ev.who !== p) continue;
        const es = timeToMin(ev.startTime);
        if (es === null) continue;
        const rawEe = timeToMin(ev.endTime) ?? (es + 60);
        const ee = rawEe <= es ? 1440 : Math.max(es + 30, rawEe);
        if (ns < ee && es < ne) return ev.title;
      }
      if (CalendarEngine.getEffectiveSharedBlocks) {
        for (const sb of CalendarEngine.getEffectiveSharedBlocks(app.workSchedules?.shared, dow, dt)) {
          const bs = timeToMin(sb.start), be = timeToMin(sb.end);
          if (bs !== null && be !== null && ns < be && bs < ne) return `🟣 ${sb.title}`;
        }
      }
      return '';
    }
    // Event drag conflict check (against other events AND affected partner shifts)
    const who = dragObj.evWho || 'both';
    for (const ev of app.eventsList) {
      if (ev.id === dragObj.evId || !CalendarEngine.occursOnDate(ev, dt) || ev.allDay || !ev.startTime) continue;
      if (!CalendarEngine.participantsOverlap(who, ev.who)) continue;
      const es = timeToMin(ev.startTime);
      if (es === null) continue;
      const rawEe = timeToMin(ev.endTime) ?? (es + 60);
      const ee = rawEe <= es ? 1440 : Math.max(es + 30, rawEe);
      if (ns < ee && es < ne) return ev.title;
    }
    const partners = who === 'both' ? ['ronen', 'adi'] : [who];
    for (const p of partners) {
      for (const b of CalendarEngine.getEffectiveDayShifts(app.workSchedules[p], dow, dt)) {
        const bs = timeToMin(b.start), be = timeToMin(b.end);
        if (bs !== null && be !== null && ns < be && bs < ne) {
          return `עבודה ${USERS[p].name}`;
        }
      }
    }
    return '';
  };

  // --- Upgrade Weekly Work Schedule Sheet with Friday Work Card ---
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
          <div style="font-size:11px;color:var(--text-2);font-weight:700">שעות שישי פעילות: <span class="mono" style="color:var(--text-1)">${esc(friHoursLbl)}</span> (ניתן לערוך למטה או בגרירה בלוח)</div>
        ` : `
          <div style="font-size:11px;color:var(--text-2)">אפשר גם להדליק עבודה לשישי בודד ישירות בלוח היום.</div>
        `}
      </div>
    `;
    return html.replace('<div style="display:flex;justify-content:space-between;align-items:center;gap:6px">', `${fridayCard}<div style="display:flex;justify-content:space-between;align-items:center;gap:6px">`);
  };

  const prevInstallV65Sheets = Proto._installV64SheetWrappers;
  Proto._installV64SheetWrappers = function () {
    const out = prevInstallV65Sheets ? prevInstallV65Sheets.call(this) : undefined;
    Proto.buildWorkScheduleSheet = buildV66WorkScheduleSheet;
    return out;
  };
  if (app._sheetsLoaded) Proto.buildWorkScheduleSheet = buildV66WorkScheduleSheet;

  // --- Sticky 7-Day Strip with Shift & Event Micro-Bars ---
  Proto.buildV67DayStrip = function (visibleEvents, trips, visibleTasks) {
    const days = CalendarEngine.getWeekDays(this.calAnchorDate);
    const selIso = this.calSelectedDate;
    return `
      <div class="v67-daystrip-wrap" id="cal-swipe-area">
        <button type="button" data-act="cal-nav" data-dir="-1" class="v67-strip-nav" title="שבוע קודם">›</button>
        <div class="v67-daystrip">
          ${days.map(d => {
            const aShifts = CalendarEngine.getEffectiveDayShifts(this.workSchedules.adi, d.dow, d.iso);
            const rShifts = CalendarEngine.getEffectiveDayShifts(this.workSchedules.ronen, d.dow, d.iso);
            const hasOvr = Boolean(
              (this.workSchedules?.adi?.overrides && Object.prototype.hasOwnProperty.call(this.workSchedules.adi.overrides, d.iso)) ||
              (this.workSchedules?.ronen?.overrides && Object.prototype.hasOwnProperty.call(this.workSchedules.ronen.overrides, d.iso))
            );
            const dayEvs = visibleEvents.filter(ev => CalendarEngine.occursOnDate(ev, d.iso));
            const hasTrip = CalendarEngine.tripsOnDate(trips, d.iso).length > 0;
            const hasTask = visibleTasks.some(t => t.dueDate === d.iso);
            const dots = [];
            if (hasTrip) dots.push('<span class="v67-ds-evdot who-trip"></span>');
            if (dayEvs.some(e => e.who === 'both')) dots.push('<span class="v67-ds-evdot who-both"></span>');
            if (dayEvs.some(e => e.who === 'adi')) dots.push('<span class="v67-ds-evdot who-adi"></span>');
            if (dayEvs.some(e => e.who === 'ronen')) dots.push('<span class="v67-ds-evdot who-ronen"></span>');
            if (hasTask && dots.length < 3) dots.push('<span class="v67-ds-evdot who-task"></span>');
            return `
              <button type="button" data-act="v67-pick-day" data-date="${d.iso}" class="v67-ds-btn ${d.isToday ? 'is-today' : ''} ${selIso === d.iso ? 'is-selected' : ''}">
                ${hasOvr ? '<span class="v67-ds-ovr-dot" title="יום מותאם"></span>' : ''}
                <span class="v67-ds-dow">${d.dowShort}</span>
                <span class="v67-ds-num mono">${d.dayNum}</span>
                <span class="v67-ds-bars">
                  <span class="v67-ds-bar-row">${aShifts.length ? aShifts.slice(0, 3).map(() => '<span class="v67-ds-seg p-adi"></span>').join('') : ''}</span>
                  <span class="v67-ds-bar-row">${rShifts.length ? rShifts.slice(0, 3).map(() => '<span class="v67-ds-seg p-ronen"></span>').join('') : ''}</span>
                </span>
                <span class="v67-ds-dots">${dots.slice(0, 3).join('')}</span>
              </button>
            `;
          }).join('')}
        </div>
        <button type="button" data-act="cal-nav" data-dir="1" class="v67-strip-nav" title="שבוע הבא">‹</button>
      </div>
    `;
  };

  // --- Spacious Interactive Day Studio (44px/hr, Live Events, Mutual Free Time, Double-Tap Bite, Copy Tray, Undo) ---
  Proto.buildV67DayStudio = function (dateIso, visibleEvents, trips, visibleTasks) {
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

    const freeWins = computeDayFreeWindows(dateIso, this.workSchedules, this.eventsList, trips, 30);

    const dayTrips = CalendarEngine.tripsOnDate(trips, dateIso);
    const dayEvs = visibleEvents.filter(ev => CalendarEngine.occursOnDate(ev, dateIso));
    const dayTasks = visibleTasks.filter(t => t.dueDate === dateIso);

    // Split events into all-day vs timed (handling past-midnight properly!)
    const allDayPills = [];
    for (const tr of dayTrips) {
      allDayPills.push(`<button type="button" data-act="open-trip-view" data-id="${tr.id}" class="hub-cal-chip who-trip">✈️ ${esc(tr.name)}</button>`);
    }
    const timedEvs = [];
    for (const ev of dayEvs) {
      if (ev.allDay || !ev.startTime) {
        allDayPills.push(`<button type="button" data-act="open-cal-event" data-id="${ev.id}" class="hub-cal-chip who-${ev.who}">📅 ${esc(ev.title)}</button>`);
        continue;
      }
      const sm = timeToMin(ev.startTime);
      const rawEm = timeToMin(ev.endTime) ?? (sm !== null ? sm + 60 : null);
      const isPastMidnight = sm !== null && rawEm !== null && rawEm <= sm;
      if (ev.date === dateIso) {
        timedEvs.push({
          ev,
          startMin: sm,
          endMin: isPastMidnight ? V67_END_MIN : Math.max(sm + 30, rawEm),
          isPastMidnight,
          rawEndTime: ev.endTime || minToTime(sm + 60)
        });
      } else if (ev.endDate > ev.date && !isPastMidnight) {
        allDayPills.push(`<button type="button" data-act="open-cal-event" data-id="${ev.id}" class="hub-cal-chip who-${ev.who}">📅 ${esc(ev.title)}</button>`);
      }
    }
    const timedTasks = [];
    for (const t of dayTasks) {
      if (!t.dueTime) {
        allDayPills.push(`<button type="button" data-act="open-edit-task" data-id="${t.id}" class="hub-cal-chip who-task">📌 ${esc(t.title)}</button>`);
      } else {
        const sm = timeToMin(t.dueTime);
        if (sm !== null) timedTasks.push({ task: t, startMin: sm, endMin: sm + 45 });
      }
    }

    const now = new Date();
    const nowMin = now.getHours() * 60 + now.getMinutes();
    const showNow = isToday && nowMin >= V67_START_MIN && nowMin <= V67_END_MIN;
    const nowPct = showNow ? v67MinToPct(nowMin) : 0;

    // Build shift tiles for each lane
    const renderLaneShifts = (p, shifts) => {
      if (!shifts.length) {
        return `<div class="v67-lane-empty"><span>🏖️ חופש</span><span style="font-size:10px;opacity:.85">גע למשמרת • החזק וגרור לאירוע</span></div>`;
      }
      return shifts.map((sh, idx) => {
        const sm = timeToMin(sh.start), em = timeToMin(sh.end);
        if (sm === null || em === null || em <= sm) return '';
        const top = v67MinToPct(sm);
        const bot = v67MinToPct(em);
        const h = Math.max(4.6, +(bot - top).toFixed(3));
        const durMin = em - sm;
        const isCompact = durMin <= 60;
        const canSplit = durMin >= 90 && shifts.length < 6;
        return `
          <div class="v67-shift-tile p-${p} ${isCompact ? 'is-compact' : ''}"
               data-v67-shift="1"
               data-partner="${p}"
               data-date="${esc(dateIso)}"
               data-idx="${idx}"
               data-start="${sm}"
               data-end="${em}"
               style="top:${top}%;height:${h}%">
            <div class="v67-handle v67-handle-top" data-v67-handle="top" title="גרור לשינוי שעת התחלה"></div>
            <div class="v67-tile-acts">
              <button type="button" data-act="v675-edit-shift" data-partner="${p}" data-date="${esc(dateIso)}" data-idx="${idx}" class="v67-tile-btn" title="הוסף מלל או ערוך בלוק">✏️</button>
              ${canSplit ? `<button type="button" data-act="v67-split-shift" data-partner="${p}" data-date="${esc(dateIso)}" data-idx="${idx}" class="v67-tile-btn" title="פצל משמרת באמצע">✂️</button>` : ''}
              <button type="button" data-act="v67-del-shift" data-partner="${p}" data-date="${esc(dateIso)}" data-idx="${idx}" class="v67-tile-btn" title="מחק משמרת">✕</button>
            </div>
            ${sh.label ? `<div class="v67-tile-label">${esc(sh.label)}</div>` : ''}
            <div class="v67-tile-time" dir="ltr">${esc(sh.start)}–${esc(sh.end)}</div>
            <div class="v67-tile-dur">${esc(formatTileDuration(sm, em))}</div>
            <div class="v67-handle v67-handle-bot" data-v67-handle="bot" title="גרור לשינוי שעת סיום"></div>
          </div>
        `;
      }).join('');
    };

    // Side-by-side column allocator for overlapping events in the same slot (prevents hidden events!)
    const layoutV67OverlapColumns = (rawItems) => {
      const sorted = [...rawItems].sort((a, b) => a.startMin - b.startMin || b.endMin - a.endMin);
      const placed = [];
      let cluster = [];
      let clusterEnd = -1;
      const flushCluster = () => {
        if (!cluster.length) return;
        const colEnds = [];
        for (const it of cluster) {
          let col = colEnds.findIndex(endM => endM <= it.startMin);
          if (col === -1) { col = colEnds.length; colEnds.push(it.endMin); }
          else colEnds[col] = it.endMin;
          it._col = col;
        }
        const total = Math.max(1, colEnds.length);
        for (const it of cluster) {
          it._cols = total;
          placed.push(it);
        }
        cluster = [];
        clusterEnd = -1;
      };
      for (const it of sorted) {
        if (cluster.length && it.startMin >= clusterEnd) flushCluster();
        cluster.push(it);
        clusterEnd = Math.max(clusterEnd, it.endMin);
      }
      flushCluster();
      return placed;
    };

    // Build live interactive event tiles (spanning both lanes or single lane)
    const renderEvOverlayGroup = (slotCls, items) => {
      if (!items.length) return '';
      const laidOut = layoutV67OverlapColumns(items);
      const tiles = laidOut.map(it => {
        const top = v67MinToPct(it.startMin);
        const bot = v67MinToPct(it.endMin);
        const h = Math.max(4.8, +(bot - top).toFixed(3));
        const durMin = Math.max(30, it.endMin - it.startMin);
        const isCompact = durMin <= 45;
        const horizStyle = it._cols > 1
          ? `right:calc(${((it._col / it._cols) * 100).toFixed(2)}% + 4px);width:calc(${(100 / it._cols).toFixed(2)}% - 8px);left:auto;`
          : '';
        if (it.task) {
          const t = it.task;
          return `
            <button type="button" data-act="open-edit-task" data-id="${t.id}" class="v67-ev-tile who-task ${isCompact ? 'is-compact' : ''}" style="top:${top}%;height:${h}%;${horizStyle}text-align:right">
              <div class="v67-ev-title">📌 ${esc(t.title)}</div>
              <div class="v67-ev-meta mono" dir="ltr">${esc(t.dueTime)}</div>
            </button>
          `;
        }
        const ev = it.ev;
        const cat = CAL_CATEGORIES[ev.category] || CAL_CATEGORIES.other;
        const tmStr = it.isPastMidnight ? `${ev.startTime}–${it.rawEndTime} (+1)` : `${ev.startTime}–${it.rawEndTime}`;
        const sideHandlesHtml = ev.who === 'adi'
          ? `<div class="v67-side-handle is-left is-expand" data-v67-handle="expand-both" title="גרור שמאלה להרחבה לזוגי (שנינו)"></div>`
          : ev.who === 'ronen'
          ? `<div class="v67-side-handle is-right is-expand" data-v67-handle="expand-both" title="גרור ימינה להרחבה לזוגי (שנינו)"></div>`
          : `<div class="v67-side-handle is-left" data-v67-handle="shrink-to-adi" title="גרור פנימה לצמצום לעדי בלבד"></div>
             <div class="v67-side-handle is-right" data-v67-handle="shrink-to-ronen" title="גרור פנימה לצמצום לרונן בלבד"></div>`;
        const couplePillHtml = (ev.who === 'adi' || ev.who === 'ronen') && it._cols === 1
          ? `<button type="button" data-act="v673-ev-make-couple" data-ev-id="${esc(ev.id)}" class="v67-ev-couple-btn" title="הרחב לזוגי (גם שלי וגם שלה)">↔️ זוגי</button>`
          : '';
        return `
          <div class="v67-ev-tile who-${ev.who} ${isCompact ? 'is-compact' : ''}"
               data-v67-ev="1"
               data-ev-id="${esc(ev.id)}"
               data-ev-who="${esc(ev.who)}"
               data-date="${esc(dateIso)}"
               data-start="${it.startMin}"
               data-end="${it.endMin}"
               data-midnight="${it.isPastMidnight ? '1' : '0'}"
               data-raw-end="${esc(it.rawEndTime)}"
               style="top:${top}%;height:${h}%;${horizStyle}">
            <div class="v67-handle v67-handle-top" data-v67-handle="top" title="גרור לשינוי שעת התחלה"></div>
            ${sideHandlesHtml}
            <div class="v67-ev-head">
              <div class="v67-ev-title">${cat.icon} ${esc(ev.title)}</div>
              ${couplePillHtml}
            </div>
            <div class="v67-ev-meta mono" dir="ltr">${esc(tmStr)}${ev.location ? ` • ${esc(ev.location)}` : ''}</div>
            ${!it.isPastMidnight ? `<div class="v67-handle v67-handle-bot" data-v67-handle="bot" title="גרור לשינוי משך האירוע"></div>` : ''}
          </div>
        `;
      }).join('');
      return `<div class="v67-ev-slot ${slotCls}">${tiles}</div>`;
    };

    const evBoth = [
      ...timedEvs.filter(x => x.ev.who === 'both'),
      ...timedTasks.filter(x => x.task.assignee === 'both')
    ];
    const evAdi = [
      ...timedEvs.filter(x => x.ev.who === 'adi'),
      ...timedTasks.filter(x => x.task.assignee === 'adi')
    ];
    const evRonen = [
      ...timedEvs.filter(x => x.ev.who === 'ronen'),
      ...timedTasks.filter(x => x.task.assignee === 'ronen')
    ];

    const hLinesHtml = V67_HOURS.map((h, i) => {
      const top = v67MinToPct(h * 60);
      const isMajor = (h === 8 || h === 12 || h === 17 || h === 20);
      const half = i < V67_HOURS.length - 1
        ? `<div class="v67-hline-half" style="top:${v67MinToPct(h * 60 + 30)}%"></div>`
        : '';
      return `<div class="v67-hline ${isMajor ? 'is-major' : ''}" style="top:${top}%"></div>${half}`;
    }).join('');

    const axisHtml = V67_HOURS.map((h, i) => {
      const top = v67MinToPct(h * 60);
      const cls = i === 0 ? 'is-first' : i === V67_HOURS.length - 1 ? 'is-last' : '';
      return `<span class="v67-axis-lbl mono ${cls}" style="top:${top}%">${String(h).padStart(2, '0')}</span>`;
    }).join('');

    const freeRailsHtml = freeWins.map(([fs, fe]) => {
      const top = v67MinToPct(fs);
      const h = Math.max(1.2, +(v67MinToPct(fe) - top).toFixed(3));
      return `<div class="v67-free-rail" style="top:${top}%;height:${h}%" title="פנויים ביחד ${minToTime(fs)}–${minToTime(fe)}"></div>`;
    }).join('');

    const friQuickHtml = isFriday ? `
      <button type="button" data-act="v67-fri-quick" data-partner="adi" data-date="${esc(dateIso)}" class="exp-chip-btn is-adi ${aShifts.length ? 'is-active' : ''}">
        💼 עדי שישי ${aShifts.length ? '✓' : '(08–13)'}
      </button>
      <button type="button" data-act="v67-fri-quick" data-partner="ronen" data-date="${esc(dateIso)}" class="exp-chip-btn is-ronen ${rShifts.length ? 'is-active-ronen' : ''}">
        💼 רונן שישי ${rShifts.length ? '✓' : '(08–13)'}
      </button>
    ` : '';

    // Copy-to-Days Inline Tray
    const weekDays = CalendarEngine.getWeekDays(dateIso).filter(d => d.iso !== dateIso);
    const copyTrayHtml = this._v67CopyOpen ? `
      <div class="v67-copy-tray">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:6px">
          <strong style="font-size:12px;color:var(--cal-text-1,var(--text-1))">📋 העתק את סידור היום לימים נוספים:</strong>
          <button type="button" data-act="v67-toggle-copy" style="font-size:12px;font-weight:900;color:var(--cal-text-3,var(--text-3))">✕</button>
        </div>
        <div class="seg-bar grid-cols-3">
          <button type="button" data-act="v67-copy-who" data-val="adi" class="${this._v67CopyWho === 'adi' ? 'active-indigo' : ''}">🩷 עדי</button>
          <button type="button" data-act="v67-copy-who" data-val="ronen" class="${this._v67CopyWho === 'ronen' ? 'active-indigo' : ''}">🔵 רונן</button>
          <button type="button" data-act="v67-copy-who" data-val="both" class="${this._v67CopyWho === 'both' ? 'active-indigo' : ''}">שנינו</button>
        </div>
        <div class="v67-copy-days-grid">
          ${weekDays.map(d => `
            <button type="button" data-act="v67-copy-day" data-date="${d.iso}" class="v67-copy-day-btn ${this._v67CopyTargets.has(d.iso) ? 'is-picked' : ''}">
              <span>${d.dowShort}</span>
              <span class="mono" style="font-size:10px;opacity:.85">${d.dayNum}/${d.month + 1}</span>
            </button>
          `).join('')}
        </div>
        <button type="button" data-act="v67-copy-apply" data-date="${esc(dateIso)}" class="btn-emerald" style="width:100%;padding:8px;font-size:12px;${this._v67CopyTargets.size ? '' : 'opacity:.5'}" ${this._v67CopyTargets.size ? '' : 'disabled'}>
          ✓ העתק ל-${this._v67CopyTargets.size || 0} ימים נבחרים
        </button>
      </div>
    ` : '';

    return `
      <div class="v67-day-studio" data-v67-date="${esc(dateIso)}">
        <div class="v67-day-head">
          <div class="v67-day-nav">
            <button type="button" data-act="v67-day-step" data-dir="-1" class="v67-step-btn" title="יום קודם">›</button>
            <strong style="font-size:14px;color:var(--cal-text-1,var(--text-1))">${esc(dayTitle)}</strong>
            <button type="button" data-act="v67-day-step" data-dir="1" class="v67-step-btn" title="יום הבא">‹</button>
            ${anyOvr ? '<span class="shift-override-badge">מותאם</span>' : '<span style="font-size:10.5px;font-weight:700;color:var(--cal-text-3,var(--text-3))">(שגרה)</span>'}
          </div>
          <button type="button" data-act="open-cal-event" data-date="${esc(dateIso)}" class="exp-chip-btn is-indigo">+ אירוע</button>
        </div>

        <div class="v67-free-banner ${freeWins.length ? '' : 'is-busy'}">
          ${freeWins.length
            ? `<span>✨ פנויים ביחד:</span>${freeWins.map(([s, e]) => `<button type="button" data-act="pick-free-slot" data-date="${esc(dateIso)}" data-start="${minToTime(s)}" data-end="${minToTime(Math.min(e, s + 120))}" class="v67-free-chip" title="קבע אירוע משותף בחלון זה">${minToTime(s)}–${minToTime(e)}</button>`).join('')}`
            : '<span>🔒 אין חלון פנוי משותף בין 07:00 ל-23:00</span>'}
        </div>

        ${allDayPills.length ? `<div class="v67-allday-strip">${allDayPills.join('')}</div>` : ''}

        <div class="v67-tools-row">
          ${friQuickHtml}
          ${this._v67UndoStack.length ? `<button type="button" data-act="v67-undo" class="exp-chip-btn is-undo">↩️ בטל (${this._v67UndoStack.length})</button>` : ''}
          <button type="button" data-act="v67-toggle-copy" class="exp-chip-btn ${this._v67CopyOpen ? 'is-indigo' : ''}">📋 העתק ליום</button>
          ${anyOvr ? `<button type="button" data-act="v67-reset-day" data-date="${esc(dateIso)}" class="exp-chip-btn">↺ שגרה</button>` : ''}
          <button type="button" data-act="v67-save-routine" data-date="${esc(dateIso)}" class="exp-chip-btn" title="שמור כיום ${HEB_DOW_FULL[dow]} קבוע">📌 קבע ליום ${HEB_DOW_FULL[dow]}</button>
        </div>

        ${copyTrayHtml}

        <div id="v66-drag-hud" class="exp-drag-hud hidden mono"></div>

        <div style="font-size:10px;font-weight:700;color:var(--cal-text-3,var(--text-3))">
          ↕️ גלילה חופשית • החזק וגרור בצד עדי/רונן לבחירת זמן ורוחב (זוגי) • שחרר למילוי
        </div>

        <div class="v67-lanes-head">
          <div style="font-size:9.5px;font-weight:800;color:var(--cal-text-3,var(--text-3));text-align:center">פנוי</div>
          <div class="exp-lane-hdr p-adi">
            <button type="button" data-act="v673-lane-new-event" data-partner="adi" data-date="${esc(dateIso)}" class="exp-lane-hdr-title-btn" title="לחץ להוספת אירוע לעדי">
              <strong>🩷 עדי</strong>
              <span>${esc(formatShiftSummaryPill(aShifts))}</span>
            </button>
            <div style="display:flex;gap:3px">
              <button type="button" data-act="v67-add-hour" data-partner="adi" data-date="${esc(dateIso)}" class="exp-lane-mini" title="הוסף שעה לעדי">+</button>
              ${aShifts.length ? `<button type="button" data-act="v67-day-off" data-partner="adi" data-date="${esc(dateIso)}" class="exp-lane-mini" title="חופש לעדי">🏖️</button>` : ''}
            </div>
          </div>
          <div class="exp-lane-hdr p-ronen">
            <button type="button" data-act="v673-lane-new-event" data-partner="ronen" data-date="${esc(dateIso)}" class="exp-lane-hdr-title-btn" title="לחץ להוספת אירוע לרונן">
              <strong>🔵 רונן</strong>
              <span>${esc(formatShiftSummaryPill(rShifts))}</span>
            </button>
            <div style="display:flex;gap:3px">
              <button type="button" data-act="v67-add-hour" data-partner="ronen" data-date="${esc(dateIso)}" class="exp-lane-mini" title="הוסף שעה לרונן">+</button>
              ${rShifts.length ? `<button type="button" data-act="v67-day-off" data-partner="ronen" data-date="${esc(dateIso)}" class="exp-lane-mini" title="חופש לרונן">🏖️</button>` : ''}
            </div>
          </div>
        </div>

        <div class="v67-scroll-viewport" id="v67-scroll-box" data-date="${esc(dateIso)}">
          <div class="v67-canvas" id="v67-canvas" data-date="${esc(dateIso)}">
            <div class="v67-hlines">
              ${hLinesHtml}
              ${showNow ? `<div class="v67-now-line" style="top:${nowPct}%"></div>` : ''}
            </div>
            <div class="v67-axis">
              ${freeRailsHtml}
              ${axisHtml}
            </div>
            <div class="v67-lane-body p-adi" data-v67-lane="adi" data-date="${esc(dateIso)}">
              ${renderLaneShifts('adi', aShifts)}
            </div>
            <div class="v67-lane-body p-ronen" data-v67-lane="ronen" data-date="${esc(dateIso)}">
              ${renderLaneShifts('ronen', rShifts)}
            </div>
            <div class="v67-events-overlay">
              ${renderEvOverlayGroup('span-both', evBoth)}
              ${renderEvOverlayGroup('lane-adi', evAdi)}
              ${renderEvOverlayGroup('lane-ronen', evRonen)}
            </div>
          </div>
        </div>
      </div>
    `;
  };

  // --- Full Calendar View Override (Clean 3-Mode Topbar: יום | שבוע | חודש) ---
  Proto.buildCalendarView = function () {
    const surfCls = this.calSurfaceClass;
    const mode = ['day', 'week', 'month'].includes(this.calViewMode) ? this.calViewMode : 'day';
    const selDate = this.calSelectedDate || todayISO(0);
    const anchorDate = parseLocalDate(mode === 'day' ? selDate : this.calAnchorDate) || new Date();
    const today = todayISO(0);
    const curWeekSun = CalendarEngine.getWeekStartISO(today);
    const viewWeekSun = CalendarEngine.getWeekStartISO(this.calAnchorDate);
    const isCurrentPeriod = mode === 'day'
      ? selDate === today
      : mode === 'week'
      ? viewWeekSun === curWeekSun
      : (anchorDate.getFullYear() === new Date().getFullYear() && anchorDate.getMonth() === new Date().getMonth());

    const whoFilter = this.calOpts.who || 'all';
    const filterWho = (who) => {
      if (whoFilter === 'all') return true;
      if (whoFilter === 'both') return who === 'both';
      return who === whoFilter || who === 'both';
    };
    const visibleEvents = this.eventsList.filter(ev => filterWho(ev.who));
    const visibleTasks = this.calOpts.showTasks
      ? this.tasksList.filter(t => !t.done && t.dueDate && filterWho(t.assignee))
      : [];
    const trips = this.tripsList.filter(tr => tr.status !== 'archived' && tr.startDate);
    const avMode = this.activeVoice?.mode || '';

    const days = CalendarEngine.getWeekDays(this.calAnchorDate);
    const d0 = days[0], d6 = days[6];
    const headerLabel = mode === 'month'
      ? `${HEB_MONTHS[anchorDate.getMonth()]} ${anchorDate.getFullYear()}`
      : (d0.month === d6.month
        ? `${HEB_MONTHS[d0.month]} ${d0.year}`
        : `${HEB_MONTHS_SHORT[d0.month]}–${HEB_MONTHS_SHORT[d6.month]} ${d6.year}`);

    const savedWs = this.workSchedules;
    let bodyHtml = '';
    let belowCardHtml = '';
    try {
      if (mode === 'day') {
        bodyHtml = `${this.buildV67DayStrip(visibleEvents, trips, visibleTasks)}${this.buildV67DayStudio(selDate, visibleEvents, trips, visibleTasks)}`;
      } else if (mode === 'week') {
        this.workSchedules = this.getEffectiveWorkSchedulesForWeek(this.calAnchorDate);
        bodyHtml = this.buildCalendarWeekGrid(visibleEvents, trips, visibleTasks, whoFilter, { compact: false });
      } else {
        bodyHtml = this.buildCalendarMonthGrid(anchorDate.getFullYear(), anchorDate.getMonth(), visibleEvents, trips, visibleTasks);
        // Highlight working Fridays in Month view
        const cells = CalendarEngine.getMonthGrid(anchorDate.getFullYear(), anchorDate.getMonth());
        for (const c of cells) {
          const cd = parseLocalDate(c.iso);
          if (cd && cd.getDay() === 5) {
            const worksFri =
              CalendarEngine.getEffectiveDayShifts(savedWs.adi, 5, c.iso).length > 0 ||
              CalendarEngine.getEffectiveDayShifts(savedWs.ronen, 5, c.iso).length > 0;
            if (worksFri) {
              bodyHtml = bodyHtml.replace(
                `data-date="${c.iso}" class="cal-month-cell `,
                `data-date="${c.iso}" class="cal-month-cell has-fri-work `
              );
            }
          }
        }
        // Build accurate Day Detail card below Month view
        const dObj = parseLocalDate(selDate) || new Date();
        const dow = dObj.getDay();
        const eff = {};
        for (const p of ['ronen', 'adi']) {
          const src = savedWs[p] || decodeWorkSchedule({}, p);
          eff[p] = { ...src, days: { ...(src.days || {}), [dow]: CalendarEngine.getEffectiveDayShifts(src, dow, selDate) } };
        }
        this.workSchedules = eff;
        belowCardHtml = this.buildCalendarDayDetailCard(selDate, visibleEvents, trips, visibleTasks)
          .replace(
            `<button type="button" data-act="open-day-shift-override" data-date="${esc(selDate)}"`,
            `<button type="button" data-act="v67-open-day" data-date="${esc(selDate)}" class="mini-act indigo">⤢ פתח יום</button><button type="button" data-act="open-day-shift-override" data-date="${esc(selDate)}"`
          );
      }
    } finally {
      this.workSchedules = savedWs;
    }

    return `
      ${this.buildTileVoiceBanner()}
      <section class="v67-cal-head">
        <strong class="v67-cal-title-btn truncate">🗓️ ${esc(headerLabel)}</strong>
        <div class="v67-mode-seg" role="tablist" aria-label="מצב תצוגת לוח">
          <button type="button" data-act="v67-cal-mode" data-val="day" class="${mode === 'day' ? 'is-active' : ''}">יום</button>
          <button type="button" data-act="v67-cal-mode" data-val="week" class="${mode === 'week' ? 'is-active' : ''}">שבוע</button>
          <button type="button" data-act="v67-cal-mode" data-val="month" class="${mode === 'month' ? 'is-active' : ''}">חודש</button>
        </div>
        <div class="v67-cal-icons">
          <button type="button" data-act="open-free-slots" class="icon-btn" title="מתי שניכם פנויים?" style="color:var(--emerald);border-color:rgba(16,185,129,0.35)">✨</button>
          <button type="button" data-act="open-work-schedule" class="icon-btn" title="שגרה שבועית ושישי">🕒</button>
          <button type="button" data-act="tile-voice" data-vmode="tile-cal" class="icon-btn ${avMode === 'tile-cal' ? 'is-listening' : ''}" title="הקרא אירוע">${avMode === 'tile-cal' ? '⏹️' : '🎤'}</button>
        </div>
      </section>

      <section class="v67-cal-controls">
        <div class="v67-who-bar">
          <button type="button" data-act="cal-filter-who" data-val="all" class="v67-who-pill ${whoFilter === 'all' ? 'is-active' : ''}">הכל</button>
          <button type="button" data-act="cal-filter-who" data-val="adi" class="v67-who-pill ${whoFilter === 'adi' ? 'is-active' : ''}">🩷 עדי</button>
          <button type="button" data-act="cal-filter-who" data-val="ronen" class="v67-who-pill ${whoFilter === 'ronen' ? 'is-active' : ''}">🔵 רונן</button>
          <button type="button" data-act="cal-filter-who" data-val="both" class="v67-who-pill ${whoFilter === 'both' ? 'is-active' : ''}">🟣 שנינו</button>
        </div>
        <div style="display:flex;align-items:center;gap:4px">
          ${!isCurrentPeriod ? `<button type="button" data-act="cal-today" class="mini-act indigo">↩️ היום</button>` : ''}
          ${mode !== 'day' ? `
            <button type="button" data-act="cal-nav" data-dir="-1" class="v67-step-btn" title="קודם">›</button>
            <button type="button" data-act="cal-nav" data-dir="1" class="v67-step-btn" title="הבא">‹</button>
          ` : ''}
          <button type="button" data-act="cal-toggle-tasks" class="v67-who-pill ${this.calOpts.showTasks ? 'is-active' : ''}" title="הצג משימות בלוח">📌</button>
        </div>
      </section>

      <section ${mode !== 'day' ? 'id="cal-swipe-area"' : ''} class="card cal-shell ${surfCls}">
        ${bodyHtml}
      </section>

      ${belowCardHtml}
    `;
  };

  // --- v6.7.5 Safe Event Sheet Opener (iOS Safari keyboard & stray-click hardened) ---
  const openCalEventSafely = (over = {}) => {
    // 1. Strip any lingering iOS long-press selection / pointer-events shields BEFORE opening sheet
    document.documentElement.classList.remove('is-peeking-hold');
    app._peekPointerDown = false;
    app.suppressNextClick = false;
    clearTimeout(app._peekHoldReleaseTimer);
    clearTimeout(app._suppressClickTimer);
    app._sheetOpenedAt = Date.now();
    app._v67SheetGuardUntil = Date.now() + 460;

    app.openCalEventSheet(over);

    const ensureCleanFocus = () => {
      document.documentElement.classList.remove('is-peeking-hold');
      const bd = document.getElementById('sheet-backdrop');
      if (bd) bd.classList.remove('is-finger-down');
      if (app.sheet === 'cal-event' && !over.id) {
        const inp = document.getElementById('ce-title');
        if (inp) { try { inp.focus(); } catch {} }
      }
    };
    ensureCleanFocus();
    if (!app._sheetsLoaded && app.ensureSheetsLoaded) {
      app.ensureSheetsLoaded().then(() => setTimeout(ensureCleanFocus, 40)).catch(() => {});
    } else {
      setTimeout(ensureCleanFocus, 60);
    }
  };

  // Self-contained Shift Edit Sheet (allows adding text/label to ANY shift block OR creating an event at those hours!)
  Proto.buildV675ShiftEditSheet = function () {
    const d = this._v675ShiftEdit;
    if (!d) return '';
    const pName = d.partnerId === 'adi' ? '🩷 עדי' : '🔵 רונן';
    const dObj = parseLocalDate(d.dateIso) || new Date();
    const dateLbl = `יום ${HEB_DOW_FULL[dObj.getDay()]} ${dObj.getDate()}/${dObj.getMonth() + 1}`;
    return `
      <div class="sheet-head">
        <strong style="font-size:16px">✏️ עריכת בלוק (${pName})</strong>
        <button type="button" data-act="close-sheet" class="close-btn">✕</button>
      </div>
      <div style="font-size:12px;color:var(--text-2);font-weight:700">${esc(dateLbl)} — הוסף מלל לבלוק או הפוך אותו לאירוע בלוח</div>
      <form id="v675-shift-edit-form" class="stack-sm">
        <div>
          <span class="lbl">מלל / כותרת על הבלוק</span>
          <input type="text" id="v675-sh-label" value="${esc(d.label || '')}" placeholder='למשל: "עבודה מהבית", "רפאל", "פגישה"...' class="field" style="font-weight:800" autocomplete="off" />
        </div>
        <div class="grid-2">
          <label><span class="lbl">שעת התחלה</span><input type="time" id="v675-sh-start" value="${esc(d.start)}" required class="field field-sm mono" /></label>
          <label><span class="lbl">שעת סיום</span><input type="time" id="v675-sh-end" value="${esc(d.end)}" required class="field field-sm mono" /></label>
        </div>
        <button type="submit" class="btn-emerald" style="width:100%;padding:13px;font-size:14px">💾 שמור מלל ושעות</button>
        <div class="grid-2">
          <button type="button" data-act="v675-shift-to-event" class="btn-primary" style="font-size:12px;padding:10px">📅 אירוע חדש בשעות אלו</button>
          <button type="button" data-act="v675-shift-edit-del" class="btn-soft" style="color:var(--rose);font-size:12px;padding:10px">🗑️ מחק בלוק</button>
        </div>
      </form>
    `;
  };

  // Hook renderSheet so v675-shift-edit renders synchronously without waiting for sheets.js
  const origRenderSheetV675 = Proto.renderSheet;
  Proto.renderSheet = function (...args) {
    if (this.sheet === 'v675-shift-edit' && this._v675ShiftEdit) {
      const root = document.getElementById('sheet-root');
      if (root) {
        root.innerHTML = `<div id="sheet-backdrop" class="sheet-backdrop"><div class="sheet-panel">${this.buildV675ShiftEditSheet()}</div></div>`;
      }
      this.syncBodyScrollLock();
      document.documentElement.classList.remove('is-peeking-hold');
      setTimeout(() => { try { document.getElementById('v675-sh-label')?.focus(); } catch {} }, 30);
      return;
    }
    return origRenderSheetV675.apply(this, args);
  };

  // Fix Bug #3: Keep Day Studio red current-time line (.v67-now-line) on accurate 07:00-23:00 scale every minute!
  const origSyncClockV675 = Proto.syncLiveSkyAndClock;
  if (origSyncClockV675) {
    Proto.syncLiveSkyAndClock = function (...args) {
      const out = origSyncClockV675.apply(this, args);
      try {
        const line = document.querySelector('.v67-now-line');
        if (line) {
          const now = new Date();
          const mins = now.getHours() * 60 + now.getMinutes();
          if (mins >= V67_START_MIN && mins <= V67_END_MIN) {
            line.style.display = '';
            line.style.top = `${v67MinToPct(mins)}%`;
          } else {
            line.style.display = 'none';
          }
        }
      } catch {}
      return out;
    };
  }

  // Preserve & auto-center scroll position in Day Studio viewport on every renderMain
  // Also eagerly preload sheets.js when viewing Calendar Day Studio so opening Event Sheet is 0ms!
  const origRenderMain = Proto.renderMain;
  Proto.renderMain = function (...args) {
    if (this.tab === 'calendar' && !this._sheetsLoaded && this.ensureSheetsLoaded) {
      this.ensureSheetsLoaded().catch(() => {});
    }
    const prevScroll = document.getElementById('v67-scroll-box');
    if (prevScroll) {
      this._v67DayScrollTop = prevScroll.scrollTop;
      this._v67DayScrollDate = prevScroll.dataset.date || '';
    }
    const out = origRenderMain.apply(this, args);
    if (this.tab === 'calendar' && this.calViewMode === 'day') {
      requestAnimationFrame(() => {
        const box = document.getElementById('v67-scroll-box');
        if (!box) return;
        const dt = box.dataset.date || '';
        if (this._v67DayScrollDate === dt && this._v67DayScrollTop !== null) {
          box.scrollTop = this._v67DayScrollTop;
        } else {
          // Smart initial scroll: 08:00 (44px) or current time - 2h if today
          let targetPx = V67_PX_PER_HR; // 08:00
          if (dt === todayISO(0)) {
            const hr = new Date().getHours();
            if (hr >= 10 && hr <= 21) targetPx = Math.max(0, (hr - 9) * V67_PX_PER_HR);
          }
          box.scrollTop = targetPx;
          this._v67DayScrollTop = box.scrollTop;
          this._v67DayScrollDate = dt;
        }
      });
    }
    return out;
  };

  // Fix navigateCalendar for all 3 modes ('day', 'week', 'month') + 'hub'
  Proto.navigateCalendar = function (dir = 1) {
    this._v67CopyOpen = false;
    this._v67CopyTargets.clear();
    if (this.tab === 'hub' || this.calViewMode === 'week' || this.calViewMode === 'day') {
      this.calAnchorDate = addDaysISO(this.calAnchorDate, dir * 7);
      if (this.calViewMode === 'day' && this.tab === 'calendar') {
        this.calSelectedDate = addDaysISO(this.calSelectedDate || todayISO(0), dir * 7);
        this.calAnchorDate = this.calSelectedDate;
      } else {
        const weekSun = CalendarEngine.getWeekStartISO(this.calAnchorDate);
        const curWeekSun = CalendarEngine.getWeekStartISO(todayISO(0));
        this.calSelectedDate = weekSun === curWeekSun ? todayISO(0) : weekSun;
      }
    } else {
      const d = parseLocalDate(this.calAnchorDate) || new Date();
      const next = new Date(d.getFullYear(), d.getMonth() + dir, 1, 12, 0, 0, 0);
      this.calAnchorDate = isoFromDate(next);
      this.calSelectedDate = this.calAnchorDate;
    }
    this.renderMain();
  };

  // --- Home Hub Calendar Tile (Option B: Clean 7-Column Heat-Map + Free-Time Summary + 1-Tap Jump to Day Studio) ---
  const enhanceHubDaybarHTML = (html, selIso) => {
    const trips = app.tripsList.filter(tr => tr.status !== 'archived' && tr.startDate);
    const freeWins = computeDayFreeWindows(selIso, app.workSchedules, app.eventsList, trips, 60);
    const freeHtml = freeWins.length
      ? `<div class="v67-hub-free-line"><span>✨ פנויים ביחד:</span><span class="mono">${freeWins.slice(0, 3).map(([s, e]) => `${minToTime(s)}–${minToTime(e)}`).join(' • ')}</span></div>`
      : '';
    let out = html.replace(
      /<div class="hub-cal-shifts">([\s\S]*?)<\/div>/,
      `<button type="button" data-act="v67-open-day" data-date="${esc(selIso)}" class="hub-cal-shifts-btn" title="פתח את היום לעריכת שעות ואירועים">$1<span style="opacity:.85;margin-right:2px">⤢</span></button>`
    );
    if (freeHtml && !out.includes('v67-hub-free-line')) {
      out = out.replace(/(<div class="hub-cal-daybar-top">[\s\S]*?<\/div>)/, `$1${freeHtml}`);
    }
    return out;
  };

  const prevHubCalForV67 = Proto.buildHubCalendarTile;
  Proto.buildHubCalendarTile = function (...args) {
    let html = prevHubCalForV67.apply(this, args);
    try {
      const days = CalendarEngine.getWeekDays(this.calAnchorDate);
      const curWeekSun = CalendarEngine.getWeekStartISO(todayISO(0));
      const viewWeekSun = days[0]?.iso || curWeekSun;
      const isCurWeek = viewWeekSun === curWeekSun;
      const selInWeek = days.some(d => d.iso === this.calSelectedDate);
      const selIso = selInWeek ? this.calSelectedDate : (isCurWeek ? todayISO(0) : viewWeekSun);
      html = enhanceHubDaybarHTML(html, selIso);
    } catch {}
    return html;
  };

  const prevHubUpdateForV67 = Proto.updateHubCalendarSelectedDay;
  Proto.updateHubCalendarSelectedDay = function (dateIso) {
    const ok = prevHubUpdateForV67.call(this, dateIso);
    if (ok) {
      const daybar = document.querySelector('.hub-cal-compact .hub-cal-daybar');
      if (daybar) daybar.innerHTML = enhanceHubDaybarHTML(daybar.innerHTML, dateIso);
    }
    return ok;
  };

  // --- 2.11 Scroll-First 60fps Drag, Side-Aware Long-Press (500ms) & Horizontal Expand-to-Couple ---
  let v67Drag = null;
  let v67HoldTimer = null;
  let v67LastSnap = '';
  let v67LaneTap = null;
  let v67LaneGhostTimer = null;
  let v67LaneHoldTimer = null;
  let v67LaneSlotEl = null;
  let v67LaneGhostEl = null;
  let v67DrawAutoScroll = null;
  let v67LastShiftTap = null;
  app._v67SheetGuardUntil = 0;

  const snap30 = (mins) => Math.round(mins / 30) * 30;
  const V67_HOLD_MS = 210;
  const V67_LANE_LONG_MS = 260;

  const setV67ScrollLock = (locked) => {
    const box = document.getElementById('v67-scroll-box');
    if (box) box.classList.toggle('is-drag-locked', Boolean(locked));
    document.body.classList.toggle('v67-dragging', Boolean(locked));
  };

  const clearV67HoldTimer = () => {
    if (v67HoldTimer) {
      clearTimeout(v67HoldTimer);
      v67HoldTimer = null;
    }
  };

  const stopV67DrawAutoScroll = () => {
    if (v67DrawAutoScroll) {
      clearInterval(v67DrawAutoScroll);
      v67DrawAutoScroll = null;
    }
  };

  const clearV67LaneHold = () => {
    stopV67DrawAutoScroll();
    if (v67LaneGhostTimer) { clearTimeout(v67LaneGhostTimer); v67LaneGhostTimer = null; }
    if (v67LaneHoldTimer) { clearTimeout(v67LaneHoldTimer); v67LaneHoldTimer = null; }
    if (v67LaneSlotEl) {
      try { v67LaneSlotEl.remove(); } catch {}
      v67LaneSlotEl = null;
    }
    if (v67LaneGhostEl) {
      try { v67LaneGhostEl.remove(); } catch {}
      v67LaneGhostEl = null;
    }
  };

  const ensureV67DrawGhost = (partnerId, startMin, endMin, armed = false) => {
    const overlay = document.querySelector('#v67-canvas .v67-events-overlay');
    if (!overlay) return null;
    if (!v67LaneSlotEl || !v67LaneSlotEl.isConnected) {
      const slot = document.createElement('div');
      slot.className = `v67-ev-slot lane-${partnerId} v67-draw-slot`;
      const ghost = document.createElement('div');
      ghost.className = `v67-lane-ghost p-${partnerId}${armed ? ' is-armed' : ''}`;
      slot.appendChild(ghost);
      overlay.appendChild(slot);
      v67LaneSlotEl = slot;
      v67LaneGhostEl = ghost;
    }
    const top = v67MinToPct(startMin);
    const bot = v67MinToPct(endMin);
    const h = Math.max(4.8, +(bot - top).toFixed(3));
    v67LaneGhostEl.style.top = `${top}%`;
    v67LaneGhostEl.style.height = `${h}%`;
    return v67LaneGhostEl;
  };

  const renderV67DrawState = (st) => {
    if (!st || !st.armed) return;
    const who = st.isBoth ? 'both' : st.partnerId;
    const ghost = ensureV67DrawGhost(st.partnerId, st.startMin, st.endMin, true);
    if (!ghost || !v67LaneSlotEl) return;

    v67LaneSlotEl.className = `v67-ev-slot ${st.isBoth ? 'span-both' : `lane-${st.partnerId}`} v67-draw-slot`;
    const durMin = st.endMin - st.startMin;
    const conf = findLiveDragConflict({ kind: 'event', evId: '', evWho: who, dateIso: st.dateIso }, st.startMin, st.endMin);

    ghost.className = `v67-lane-ghost is-armed p-${who}${durMin <= 45 ? ' is-compact' : ''}${conf ? ' is-conflict' : ''}`;
    const pLbl = who === 'both' ? '🟣 שנינו (זוגי)' : who === 'adi' ? '🩷 עדי' : '🔵 רונן';
    const tmStr = `${minToTime(st.startMin)}–${minToTime(st.endMin)}`;
    const durStr = formatTileDuration(st.startMin, st.endMin);

    // Build child elements ONCE and update textContent only (zero innerHTML teardown!)
    if (!ghost._v67Parts) {
      ghost.innerHTML = '<div class="v67-lane-ghost-lbl"></div><div class="v67-lane-ghost-time" dir="ltr"></div><div class="v67-lane-ghost-sub"></div>';
      ghost._v67Parts = {
        lbl: ghost.children[0],
        time: ghost.children[1],
        sub: ghost.children[2]
      };
    }
    ghost._v67Parts.lbl.textContent = pLbl;
    ghost._v67Parts.time.textContent = tmStr;
    ghost._v67Parts.sub.textContent = `${durStr} • ${st.isBoth ? 'זוגי ✓' : '↔️ משוך לצד לזוגי'}`;
    showV67Hud(`✨ ${pLbl} ${tmStr} (${durStr}) • שחרר למילוי`, conf);
  };

  const cacheV67DrawGeometry = (st) => {
    const canvas = document.getElementById('v67-canvas');
    if (!canvas) return;
    const cRect = canvas.getBoundingClientRect();
    st.cTop = cRect.top;
    st.cHeight = Math.max(200, cRect.height);
    const startLaneEl = canvas.querySelector(`[data-v67-lane="${st.partnerId}"]`);
    const otherId = st.partnerId === 'adi' ? 'ronen' : 'adi';
    const otherLaneEl = canvas.querySelector(`[data-v67-lane="${otherId}"]`);
    if (startLaneEl && otherLaneEl) {
      st.sRect = startLaneEl.getBoundingClientRect();
      st.oRect = otherLaneEl.getBoundingClientRect();
    }
    const box = document.getElementById('v67-scroll-box');
    if (box) st.boxRect = box.getBoundingClientRect();
  };

  const updateV67DrawFromPointer = (st, refreshTop = false) => {
    if (!st || !st.armed) return;
    if (refreshTop || !st.cHeight) cacheV67DrawGeometry(st);
    if (!st.cHeight || st.cHeight <= 0) return;

    // 1. Vertical time range (30-min snaps, drag down OR up from anchor!)
    const dy = st.curClientY - st.y;
    if (!st.vertMoved && Math.abs(dy) >= 12) st.vertMoved = true;

    let ns = st.startMin, ne = st.endMin;
    if (st.vertMoved) {
      const ratio = Math.max(0, Math.min(1, (st.curClientY - st.cTop) / st.cHeight));
      const rawMin = V67_START_MIN + ratio * V67_SPAN_MIN;
      const snapped = snap30(rawMin);
      if (rawMin >= st.anchorMin) {
        ns = st.anchorMin;
        ne = Math.max(st.anchorMin + 30, Math.min(V67_END_MIN, snapped));
      } else {
        ns = Math.max(V67_START_MIN, Math.min(st.anchorMin - 30, snapped));
        ne = Math.min(V67_END_MIN, Math.max(st.anchorMin, ns + 30));
      }
    }

    // 2. Horizontal width: single partner (Adi / Ronen) vs Couple (span-both)
    let nextBoth = st.isBoth;
    if (st.sRect && st.oRect) {
      const otherIsLeft = st.oRect.left < st.sRect.left;
      const dxTowardOther = otherIsLeft ? (st.x - st.curClientX) : (st.curClientX - st.x);
      if (!st.isBoth) {
        const crossed = otherIsLeft ? (st.curClientX <= st.oRect.right + 4) : (st.curClientX >= st.oRect.left - 4);
        if (crossed || dxTowardOther >= 48) nextBoth = true;
      } else {
        const backInside = otherIsLeft ? (st.curClientX >= st.sRect.left + 16) : (st.curClientX <= st.sRect.right - 16);
        if (backInside && dxTowardOther < 24) nextBoth = false;
      }
    }

    const timeChanged = ns !== st.startMin || ne !== st.endMin;
    const widthChanged = nextBoth !== st.isBoth;
    // TURBO: Zero DOM/conflict work on sub-snap pixels!
    if (!timeChanged && !widthChanged) return;

    st.startMin = ns;
    st.endMin = ne;
    st.isBoth = nextBoth;

    renderV67DrawState(st);
    if (widthChanged) {
      if (navigator.vibrate) try { navigator.vibrate(12); } catch {}
    } else if (timeChanged) {
      if (navigator.vibrate) try { navigator.vibrate(4); } catch {}
    }
  };

  const updateEventPartnerWho = (evId, nextWho, toastMsg) => {
    const ev = app.eventsMap[evId];
    if (!ev || ev.who === nextWho) return;
    const prevEv = JSON.parse(JSON.stringify(ev));
    pushUndo({
      label: nextWho === 'both' ? `הרחבת "${ev.title}" לזוגי` : `שינוי "${ev.title}" ל${USERS[nextWho]?.name || ''}`,
      restore: () => app.saveEvent(prevEv, 'ביטול שינוי משתתפים באירוע')
    });
    app.saveEvent({ ...ev, who: nextWho }, nextWho === 'both' ? 'הרחיב/ה אירוע לזוגי' : 'עדכן/ה משתתף באירוע');
    FeedbackEngine.play('pop', app.settings.soundEnabled);
    if (toastMsg) app.toast(toastMsg, 'indigo');
  };

  const showV67Hud = (label, conflictTxt = '') => {
    const hud = document.getElementById('v66-drag-hud');
    if (!hud) return;
    if (!label) {
      hud.classList.add('hidden');
      hud.classList.remove('is-conflict');
      return;
    }
    hud.textContent = conflictTxt ? `⚠️ חופף ל: ${conflictTxt} • ${label}` : label;
    hud.classList.toggle('is-conflict', Boolean(conflictTxt));
    hud.classList.remove('hidden');
  };

  const armV67Drag = (st) => {
    if (!st || st.armed) return;
    st.armed = true;
    st.startY = st.curClientY;
    st.startX = st.curClientX;
    st.tile.classList.add('is-dragging');
    st._tEl = st.tile.querySelector('.v67-tile-time');
    st._dEl = st.tile.querySelector('.v67-tile-dur');
    st._mEl = st.tile.querySelector('.v67-ev-meta');
    setV67ScrollLock(true);
    try { st.tile.setPointerCapture(st.pointerId); } catch {}
    if (st.mode === 'expand-both') {
      showV67Hud('↔️ משוך לצד השני להרחבה לזוגי (שנינו)');
    } else if (st.mode === 'shrink-to-adi' || st.mode === 'shrink-to-ronen') {
      showV67Hud(st.mode === 'shrink-to-adi' ? '↔️ משוך פנימה לצמצום לעדי בלבד' : '↔️ משוך פנימה לצמצום לרונן בלבד');
    } else {
      const conf = findLiveDragConflict(st, st.origS, st.origE);
      st.tile.classList.toggle('is-conflict', Boolean(conf));
      if (st.kind === 'shift') {
        const pLbl = st.partnerId === 'adi' ? '🩷 עדי' : '🔵 רונן';
        showV67Hud(`↕️ ${pLbl} ${minToTime(st.origS)}–${minToTime(st.origE)} (${formatTileDuration(st.origS, st.origE)})`, conf);
      } else {
        showV67Hud(`↕️ 📅 ${minToTime(st.origS)}–${minToTime(st.origE)} (${formatTileDuration(st.origS, st.origE)})`, conf);
      }
    }
    if (navigator.vibrate) try { navigator.vibrate(14); } catch {}
  };

  // Isolate canvas touches from parent week-swipe / Peek, and lock iOS Safari scroll ONLY while armed!
  document.addEventListener('touchstart', (e) => {
    if (e.target?.closest?.('.v67-day-studio')) e.stopPropagation();
  }, true);
  document.addEventListener('touchmove', (e) => {
    if ((v67Drag && v67Drag.armed) || (v67LaneTap && v67LaneTap.armed)) {
      e.preventDefault();
    }
  }, { passive: false });
  document.addEventListener('mousedown', (e) => {
    if (e.target?.closest?.('#v67-canvas')) e.stopPropagation();
  }, true);

  document.addEventListener('pointerdown', (e) => {
    if (app.sheet || app.peekActive) return;
    if (e.target?.closest?.('.v67-tile-btn, .v67-shared-skip-btn, .v67-ev-couple-btn')) return;

    // Case A: Shift tile (Edge handles resize instantly; Body on touch scrolls freely unless held 230ms!)
    const shTile = e.target?.closest?.('[data-v67-shift="1"]');
    if (shTile) {
      const canvas = document.getElementById('v67-canvas');
      if (!canvas) return;
      const handle = e.target?.closest?.('[data-v67-handle]');
      const mode = handle ? handle.dataset.v67Handle : 'move';
      const isTouch = e.pointerType === 'touch';
      const instantArm = !isTouch || mode !== 'move';
      const box = document.getElementById('v67-scroll-box');
      const origS = Number(shTile.dataset.start);
      const origE = Number(shTile.dataset.end);
      const rect = canvas.getBoundingClientRect();

      clearV67HoldTimer();
      clearV67LaneHold();
      v67Drag = {
        kind: 'shift',
        tile: shTile,
        pointerId: e.pointerId,
        partnerId: shTile.dataset.partner === 'ronen' ? 'ronen' : 'adi',
        dateIso: shTile.dataset.date,
        idx: Number(shTile.dataset.idx),
        mode,
        startX: e.clientX,
        startY: e.clientY,
        curClientX: e.clientX,
        curClientY: e.clientY,
        startScrollTop: box ? box.scrollTop : 0,
        startWinY: window.scrollY || 0,
        canvasTop: rect.top,
        canvasH: Math.max(200, rect.height),
        origS,
        origE,
        curS: origS,
        curE: origE,
        armed: false,
        moved: false
      };
      v67LastSnap = `${origS}-${origE}`;

      if (instantArm) {
        e.preventDefault();
        e.stopPropagation();
        armV67Drag(v67Drag);
      } else {
        const ref = v67Drag;
        v67HoldTimer = setTimeout(() => {
          v67HoldTimer = null;
          if (v67Drag !== ref) return;
          const b = document.getElementById('v67-scroll-box');
          if ((b && Math.abs(b.scrollTop - ref.startScrollTop) > 3) || Math.abs((window.scrollY || 0) - ref.startWinY) > 3) {
            v67Drag = null;
            return;
          }
          armV67Drag(ref);
        }, V67_HOLD_MS);
      }
      return;
    }

    // Case B: Live Event tile (Vertical edge resizes time; Side edge expands to Couple / shrinks; Body: swipe scrolls, tap edits, hold 230ms moves!)
    const evTile = e.target?.closest?.('[data-v67-ev="1"]');
    if (evTile) {
      const canvas = document.getElementById('v67-canvas');
      if (!canvas) return;
      const handle = e.target?.closest?.('[data-v67-handle]');
      const mode = handle ? handle.dataset.v67Handle : 'move';
      const isTouch = e.pointerType === 'touch';
      const isHorizontal = mode === 'expand-both' || mode === 'shrink-to-adi' || mode === 'shrink-to-ronen';
      const instantArm = !isTouch || mode !== 'move';
      const box = document.getElementById('v67-scroll-box');
      const origS = Number(evTile.dataset.start);
      const origE = Number(evTile.dataset.end);
      const rect = canvas.getBoundingClientRect();
      const slotW = evTile.parentElement ? evTile.parentElement.getBoundingClientRect().width : 150;
      const laneW = evTile.dataset.evWho === 'both' ? Math.max(80, slotW / 2) : Math.max(80, slotW);

      clearV67HoldTimer();
      clearV67LaneHold();
      v67Drag = {
        kind: 'event',
        tile: evTile,
        pointerId: e.pointerId,
        evId: evTile.dataset.evId,
        evWho: evTile.dataset.evWho || 'both',
        dateIso: evTile.dataset.date,
        isMidnight: evTile.dataset.midnight === '1',
        rawEndTime: evTile.dataset.rawEnd || '',
        mode,
        isHorizontal,
        laneW,
        willExpandCouple: false,
        shrinkTarget: '',
        startX: e.clientX,
        startY: e.clientY,
        curClientX: e.clientX,
        curClientY: e.clientY,
        startScrollTop: box ? box.scrollTop : 0,
        startWinY: window.scrollY || 0,
        canvasH: Math.max(200, rect.height),
        origS,
        origE,
        curS: origS,
        curE: origE,
        armed: false,
        moved: false
      };
      v67LastSnap = `${origS}-${origE}`;

      if (instantArm) {
        e.preventDefault();
        e.stopPropagation();
        if (mode !== 'move') armV67Drag(v67Drag);
        else {
          v67Drag.armed = true;
          try { evTile.setPointerCapture(e.pointerId); } catch {}
        }
      } else {
        const ref = v67Drag;
        v67HoldTimer = setTimeout(() => {
          v67HoldTimer = null;
          if (v67Drag !== ref) return;
          const b = document.getElementById('v67-scroll-box');
          if ((b && Math.abs(b.scrollTop - ref.startScrollTop) > 3) || Math.abs((window.scrollY || 0) - ref.startWinY) > 3) {
            v67Drag = null;
            return;
          }
          armV67Drag(ref);
        }, V67_HOLD_MS);
      }
      return;
    }

    // Case C: Empty lane (Adi side vs Ronen side)
    // - Short tap (< 270ms, no scroll): drops a 1-hour work shift
    // - Hold (340ms, no scroll): enters LIVE DRAW-TO-CREATE mode — drag vertically for time & horizontally for Couple width, then release to fill event title!
    const lane = e.target?.closest?.('[data-v67-lane]');
    if (lane) {
      clearV67LaneHold();
      const box = document.getElementById('v67-scroll-box');
      const partnerId = lane.dataset.v67Lane === 'ronen' ? 'ronen' : 'adi';
      const dateIso = lane.dataset.date;
      const rect = lane.getBoundingClientRect();
      const ratio = rect.height > 0 ? Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height)) : 0.3;
      const rawMin = V67_START_MIN + ratio * V67_SPAN_MIN;
      const snappedStart = Math.max(V67_START_MIN, Math.min(V67_END_MIN - 30, Math.floor(rawMin / 30) * 30));
      const snappedEnd = Math.min(V67_END_MIN, snappedStart + 60);

      const tapRef = {
        lane,
        pointerId: e.pointerId,
        partnerId,
        dateIso,
        x: e.clientX,
        y: e.clientY,
        curClientX: e.clientX,
        curClientY: e.clientY,
        anchorMin: snappedStart,
        startMin: snappedStart,
        endMin: snappedEnd,
        isBoth: false,
        vertMoved: false,
        armed: false,
        scrollTop: box ? box.scrollTop : 0,
        winY: window.scrollY || 0,
        ts: Date.now()
      };
      v67LaneTap = tapRef;

      // 80ms: show charging ghost preview inside .v67-events-overlay
      v67LaneGhostTimer = setTimeout(() => {
        v67LaneGhostTimer = null;
        if (v67LaneTap !== tapRef || tapRef.armed) return;
        const b = document.getElementById('v67-scroll-box');
        if ((b && Math.abs(b.scrollTop - tapRef.scrollTop) > 3) || Math.abs((window.scrollY || 0) - tapRef.winY) > 3) {
          clearV67LaneHold();
          v67LaneTap = null;
          return;
        }
        const ghost = ensureV67DrawGhost(partnerId, snappedStart, snappedEnd, false);
        if (ghost) {
          ghost._v67Parts = null;
          const pLbl = partnerId === 'adi' ? '🩷 עדי' : '🔵 רונן';
          ghost.innerHTML = `<div class="v67-lane-ghost-lbl">${pLbl} • ${minToTime(snappedStart)}–${minToTime(snappedEnd)}</div><div class="v67-lane-ghost-bar"></div>`;
        }
      }, 80);

      // 260ms: ARM live Draw-to-Create (caches layout geometry once for silky 60fps dragging!)
      v67LaneHoldTimer = setTimeout(() => {
        v67LaneHoldTimer = null;
        if (v67LaneTap !== tapRef) return;
        const b = document.getElementById('v67-scroll-box');
        if ((b && Math.abs(b.scrollTop - tapRef.scrollTop) > 3) || Math.abs((window.scrollY || 0) - tapRef.winY) > 3) {
          clearV67LaneHold();
          v67LaneTap = null;
          return;
        }
        tapRef.armed = true;
        setV67ScrollLock(true);
        cacheV67DrawGeometry(tapRef);
        try { lane.setPointerCapture(tapRef.pointerId); } catch {}
        if (navigator.vibrate) try { navigator.vibrate(14); } catch {}
        renderV67DrawState(tapRef);
      }, V67_LANE_LONG_MS);
    }
  });

  document.addEventListener('pointermove', (e) => {
    if (v67LaneTap) {
      if (!v67LaneTap.armed) {
        if (Math.abs(e.clientX - v67LaneTap.x) > 7 || Math.abs(e.clientY - v67LaneTap.y) > 7) {
          clearV67LaneHold();
          v67LaneTap = null;
        }
      } else {
        e.preventDefault();
        v67LaneTap.curClientX = e.clientX;
        v67LaneTap.curClientY = e.clientY;
        updateV67DrawFromPointer(v67LaneTap);

        // Smooth edge auto-scroll using cached boxRect (zero reflows during normal mid-screen drag!)
        const bRect = v67LaneTap.boxRect;
        if (bRect) {
          let dir = 0;
          if (e.clientY > bRect.bottom - 36) dir = 1;
          else if (e.clientY < bRect.top + 36) dir = -1;
          if (dir !== 0) {
            if (!v67DrawAutoScroll) {
              v67DrawAutoScroll = setInterval(() => {
                if (!v67LaneTap || !v67LaneTap.armed) { stopV67DrawAutoScroll(); return; }
                const bx = document.getElementById('v67-scroll-box');
                if (!bx) { stopV67DrawAutoScroll(); return; }
                const br = v67LaneTap.boxRect || bx.getBoundingClientRect();
                let d = 0;
                if (v67LaneTap.curClientY > br.bottom - 36) d = 1;
                else if (v67LaneTap.curClientY < br.top + 36) d = -1;
                if (d === 0) { stopV67DrawAutoScroll(); return; }
                const prevTop = bx.scrollTop;
                bx.scrollTop = prevTop + d * 8;
                if (bx.scrollTop !== prevTop) updateV67DrawFromPointer(v67LaneTap, true);
              }, 28);
            }
          } else {
            stopV67DrawAutoScroll();
          }
        }
        return;
      }
    }
    if (!v67Drag) return;
    v67Drag.curClientX = e.clientX;
    v67Drag.curClientY = e.clientY;

    // If touch hold hasn't armed yet: any finger movement > 7px cancels drag immediately so user scrolls smoothly!
    if (!v67Drag.armed) {
      const dx = Math.abs(e.clientX - v67Drag.startX);
      const dy = Math.abs(e.clientY - v67Drag.startY);
      if (dx > 7 || dy > 7) {
        clearV67HoldTimer();
        v67Drag = null;
      }
      return;
    }

    e.preventDefault();

    // Horizontal Stretch-to-Couple / Shrink-to-Single on Event Tile Side Handles!
    if (v67Drag.kind === 'event' && v67Drag.isHorizontal) {
      const dx = e.clientX - v67Drag.startX;
      if (!v67Drag.moved && Math.abs(dx) >= 5) {
        v67Drag.moved = true;
        v67Drag.tile.classList.add('is-dragging');
      }
      if (!v67Drag.moved) return;

      if (v67Drag.mode === 'expand-both') {
        const pull = v67Drag.evWho === 'adi' ? Math.max(0, -dx) : Math.max(0, dx);
        const clamped = Math.min(v67Drag.laneW + 10, pull);
        if (v67Drag.evWho === 'adi') v67Drag.tile.style.left = `${6 - clamped}px`;
        else v67Drag.tile.style.right = `${6 - clamped}px`;
        const hit = pull >= 34;
        if (hit !== v67Drag.willExpandCouple) {
          v67Drag.willExpandCouple = hit;
          if (navigator.vibrate) try { navigator.vibrate(hit ? 10 : 4); } catch {}
        }
        v67Drag.tile.classList.toggle('is-expanding-couple', hit);
        showV67Hud(hit ? '🟣 שחרר להרחבה לזוגי (גם שלי וגם שלה)!' : '↔️ המשך למשוך לצד השני להרחבה לזוגי');
      } else if (v67Drag.mode === 'shrink-to-adi') {
        const pull = Math.max(0, dx);
        const clamped = Math.min(v67Drag.laneW + 6, pull);
        v67Drag.tile.style.left = `${6 + clamped}px`;
        const hit = pull >= 40;
        const nextT = hit ? 'adi' : '';
        if (nextT !== v67Drag.shrinkTarget) {
          v67Drag.shrinkTarget = nextT;
          if (navigator.vibrate) try { navigator.vibrate(hit ? 10 : 4); } catch {}
        }
        v67Drag.tile.classList.toggle('is-shrinking-single', hit);
        showV67Hud(hit ? '🩷 שחרר לצמצום לעדי בלבד' : '↔️ משוך פנימה לצמצום לעדי בלבד');
      } else if (v67Drag.mode === 'shrink-to-ronen') {
        const pull = Math.max(0, -dx);
        const clamped = Math.min(v67Drag.laneW + 6, pull);
        v67Drag.tile.style.right = `${6 + clamped}px`;
        const hit = pull >= 40;
        const nextT = hit ? 'ronen' : '';
        if (nextT !== v67Drag.shrinkTarget) {
          v67Drag.shrinkTarget = nextT;
          if (navigator.vibrate) try { navigator.vibrate(hit ? 10 : 4); } catch {}
        }
        v67Drag.tile.classList.toggle('is-shrinking-single', hit);
        showV67Hud(hit ? '🔵 שחרר לצמצום לרונן בלבד' : '↔️ משוך פנימה לצמצום לרונן בלבד');
      }
      return;
    }

    const dy = e.clientY - v67Drag.startY;
    if (!v67Drag.moved && Math.abs(dy) >= 5) {
      v67Drag.moved = true;
      v67Drag.tile.classList.add('is-dragging');
    }
    if (!v67Drag.moved) return;

    const deltaMin = (dy / v67Drag.canvasH) * V67_SPAN_MIN;
    let ns = v67Drag.origS, ne = v67Drag.origE;
    if (v67Drag.mode === 'move') {
      const dur = v67Drag.origE - v67Drag.origS;
      ns = snap30(v67Drag.origS + deltaMin);
      ns = Math.max(V67_START_MIN, Math.min(V67_END_MIN - dur, ns));
      ne = ns + dur;
    } else if (v67Drag.mode === 'top') {
      ns = snap30(v67Drag.origS + deltaMin);
      ns = Math.max(V67_START_MIN, Math.min(v67Drag.origE - 30, ns));
    } else if (v67Drag.mode === 'bot') {
      ne = snap30(v67Drag.origE + deltaMin);
      ne = Math.max(v67Drag.origS + 30, Math.min(V67_END_MIN, ne));
    }
    const snapKey = `${ns}-${ne}`;
    if (snapKey === v67LastSnap && ns === v67Drag.curS && ne === v67Drag.curE) return;
    v67LastSnap = snapKey;
    v67Drag.curS = ns;
    v67Drag.curE = ne;

    const top = v67MinToPct(ns);
    const bot = v67MinToPct(ne);
    const h = Math.max(4.6, +(bot - top).toFixed(3));
    v67Drag.tile.style.top = `${top}%`;
    v67Drag.tile.style.height = `${h}%`;

    const conf = findLiveDragConflict(v67Drag, ns, ne);
    v67Drag.tile.classList.toggle('is-conflict', Boolean(conf));

    if (v67Drag.kind === 'shift') {
      v67Drag.tile.classList.toggle('is-compact', (ne - ns) <= 60);
      const tEl = v67Drag._tEl || v67Drag.tile.querySelector('.v67-tile-time');
      if (tEl) tEl.textContent = `${minToTime(ns)}–${minToTime(ne)}`;
      const dEl = v67Drag._dEl || v67Drag.tile.querySelector('.v67-tile-dur');
      if (dEl) dEl.textContent = formatTileDuration(ns, ne);
      const pLbl = v67Drag.partnerId === 'adi' ? '🩷 עדי' : '🔵 רונן';
      showV67Hud(`↕️ ${pLbl} ${minToTime(ns)}–${minToTime(ne)} (${formatTileDuration(ns, ne)})`, conf);
    } else {
      const mEl = v67Drag._mEl || v67Drag.tile.querySelector('.v67-ev-meta');
      const endLbl = v67Drag.isMidnight && v67Drag.rawEndTime ? `${v67Drag.rawEndTime} (+1)` : minToTime(ne);
      if (mEl) mEl.textContent = `${minToTime(ns)}–${endLbl}`;
      showV67Hud(`↕️ 📅 ${minToTime(ns)}–${endLbl}${v67Drag.isMidnight ? '' : ` (${formatTileDuration(ns, ne)})`}`, conf);
    }

    if (navigator.vibrate) try { navigator.vibrate(4); } catch {}
  });

  const finishV67Drag = (e, cancelled = false) => {
    if (v67Drag?.tile && v67Drag.pointerId !== undefined) {
      try { v67Drag.tile.releasePointerCapture(v67Drag.pointerId); } catch {}
    }
    if (v67LaneTap?.lane && v67LaneTap.pointerId !== undefined) {
      try { v67LaneTap.lane.releasePointerCapture(v67LaneTap.pointerId); } catch {}
    }
    clearV67HoldTimer();
    clearV67LaneHold();
    setV67ScrollLock(false);

    // Release iOS long-press sheet guard cleanly after finger lifts
    const bd = document.getElementById('sheet-backdrop');
    if (bd && bd.classList.contains('is-finger-down')) {
      setTimeout(() => bd.classList.remove('is-finger-down'), 80);
    }

    if (v67Drag) {
      const st = v67Drag;
      v67Drag = null;
      st.tile.classList.remove('is-dragging', 'is-conflict', 'is-expanding-couple', 'is-shrinking-single');
      if (st.isHorizontal) {
        st.tile.style.left = '';
        st.tile.style.right = '';
      }
      showV67Hud('');

      // Case A: Shift tile finished
      if (st.kind === 'shift') {
        if (!cancelled && st.armed && st.moved && (st.curS !== st.origS || st.curE !== st.origE)) {
          const dObj = parseLocalDate(st.dateIso) || new Date();
          const sched = decodeWorkSchedule(app.workSchedules[st.partnerId], st.partnerId);
          const curShifts = CalendarEngine.getEffectiveDayShifts(sched, dObj.getDay(), st.dateIso).map(b => ({ ...b }));
          if (curShifts[st.idx]) {
            curShifts[st.idx] = { ...curShifts[st.idx], start: minToTime(st.curS), end: minToTime(st.curE) };
            commitPartnerDayShifts(st.dateIso, st.partnerId, curShifts);
            FeedbackEngine.play('pop', app.settings.soundEnabled);
          }
          return;
        }
        // Double-Tap Smart Bite on short tap inside shift body (when NOT scrolled)
        if (!cancelled && !st.moved && st.mode === 'move' && e) {
          const box = document.getElementById('v67-scroll-box');
          const scrolled = (box && Math.abs(box.scrollTop - st.startScrollTop) > 4) || Math.abs((window.scrollY || 0) - st.startWinY) > 4;
          if (!scrolled) {
            const nowTs = Date.now();
            const prev = v67LastShiftTap;
            if (prev && prev.partnerId === st.partnerId && prev.dateIso === st.dateIso && prev.idx === st.idx && (nowTs - prev.ts) < 380 && Math.abs(e.clientY - prev.y) < 30) {
              v67LastShiftTap = null;
              const canvas = document.getElementById('v67-canvas');
              const rect = canvas ? canvas.getBoundingClientRect() : null;
              const ratio = rect ? Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height)) : 0.5;
              const tapMin = V67_START_MIN + ratio * V67_SPAN_MIN;
              const dObj = parseLocalDate(st.dateIso) || new Date();
              const sched = decodeWorkSchedule(app.workSchedules[st.partnerId], st.partnerId);
              const curShifts = CalendarEngine.getEffectiveDayShifts(sched, dObj.getDay(), st.dateIso).map(b => ({ ...b }));
              const bitten = biteShiftAtMinute(curShifts, st.idx, tapMin);
              if (bitten) {
                commitPartnerDayShifts(st.dateIso, st.partnerId, bitten, '✂️ המשמרת פוצלה בדיוק בשעה הזו');
                FeedbackEngine.play('pop', app.settings.soundEnabled);
              } else {
                app.toast('המשמרת קצרה מדי לפיצול — גרור את הקצה כדי להאריך', 'indigo');
              }
            } else {
              v67LastShiftTap = { partnerId: st.partnerId, dateIso: st.dateIso, idx: st.idx, y: e.clientY, ts: nowTs };
            }
          }
        } else if (cancelled && st.armed && st.moved) {
          app.renderMainPreservingFocus();
        }
        return;
      }

      // Case B: Event tile finished (horizontal expand/shrink, short tap opens editor, vertical drag saves time!)
      if (st.kind === 'event') {
        if (st.isHorizontal) {
          if (!cancelled && st.mode === 'expand-both' && (st.willExpandCouple || !st.moved)) {
            updateEventPartnerWho(st.evId, 'both', '🟣 האירוע הורחב לזוגי (גם שלי וגם שלה)!');
          } else if (!cancelled && (st.mode === 'shrink-to-adi' || st.mode === 'shrink-to-ronen') && st.shrinkTarget) {
            const lbl = st.shrinkTarget === 'adi' ? '🩷 עדי בלבד' : '🔵 רונן בלבד';
            updateEventPartnerWho(st.evId, st.shrinkTarget, `האירוע צומצם ל${lbl}`);
          }
          return;
        }
        if (!cancelled && !st.moved && st.mode === 'move') {
          const box = document.getElementById('v67-scroll-box');
          const scrolled = (box && Math.abs(box.scrollTop - st.startScrollTop) > 4) || Math.abs((window.scrollY || 0) - st.startWinY) > 4;
          if (!scrolled) openCalEventSafely({ id: st.evId });
          return;
        }
        if (!cancelled && st.armed && st.moved && (st.curS !== st.origS || st.curE !== st.origE)) {
          const ev = app.eventsMap[st.evId];
          if (ev) {
            const prevEv = JSON.parse(JSON.stringify(ev));
            pushUndo({
              label: `הזזת "${ev.title}"`,
              restore: () => app.saveEvent(prevEv, 'ביטול הזזת אירוע')
            });
            const nextEv = {
              ...ev,
              startTime: minToTime(st.curS),
              endTime: st.isMidnight ? ev.endTime : minToTime(st.curE),
              endDate: st.isMidnight ? ev.endDate : ev.date
            };
            app.saveEvent(nextEv, 'הזיז/ה שעת אירוע');
            FeedbackEngine.play('pop', app.settings.soundEnabled);
          }
        } else if (cancelled && st.armed && st.moved) {
          app.renderMainPreservingFocus();
        }
        return;
      }
    }

    // Case C1: Live Draw-to-Create finished -> open Event Sheet with exact drawn time & width (Single / Couple)!
    if (v67LaneTap && v67LaneTap.armed) {
      const lt = v67LaneTap;
      v67LaneTap = null;
      showV67Hud('');
      if (!cancelled) {
        const who = lt.isBoth ? 'both' : lt.partnerId;
        openCalEventSafely({
          date: lt.dateIso,
          endDate: lt.dateIso,
          who,
          allDay: false,
          startTime: minToTime(lt.startMin),
          endTime: minToTime(lt.endMin),
          _lockDrawnTime: true
        });
        FeedbackEngine.play('pop', app.settings.soundEnabled);
      }
      return;
    }

    // Case C2: Scroll-safe short tap (< 270ms) on empty lane -> drop a 1-hour work shift
    if (!cancelled && v67LaneTap && (Date.now() - v67LaneTap.ts < 245)) {
      const lt = v67LaneTap;
      v67LaneTap = null;
      const box = document.getElementById('v67-scroll-box');
      if ((box && Math.abs(box.scrollTop - lt.scrollTop) > 4) || Math.abs((window.scrollY || 0) - lt.winY) > 4) return;
      const rect = lt.lane.getBoundingClientRect();
      if (rect.height > 0) {
        const ratio = Math.max(0, Math.min(1, (lt.y - rect.top) / rect.height));
        const rawMin = V67_START_MIN + ratio * V67_SPAN_MIN;
        const startH = Math.max(V67_START_MIN, Math.min(V67_END_MIN - 60, Math.floor(rawMin / 60) * 60));
        const endH = Math.min(V67_END_MIN, startH + 60);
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
      v67LaneTap = null;
    }
  };

  document.addEventListener('pointerup', (e) => finishV67Drag(e, false));
  document.addEventListener('pointercancel', (e) => finishV67Drag(e, true));

  // --- 2.12 Click Handlers for Calendar 2.0 Modes, Day Studio, Copy Tray, Undo, Hub & Month ---
  document.addEventListener('click', (e) => {
    // 1. Day column click in Hub OR Week view -> jump cleanly to Day Studio for that date!
    const dayCol = e.target?.closest?.('.cal-day-col[data-date]');
    if (dayCol && !e.target?.closest?.('.cal-ev-block, button')) {
      const dt = dayCol.dataset.date;
      if (dt) {
        e.preventDefault();
        e.stopImmediatePropagation();
        app.userNavigated = true;
        app.tab = 'calendar';
        app.calViewMode = 'day';
        app.calSelectedDate = dt;
        app.calAnchorDate = dt;
        app._v67CopyOpen = false;
        app.renderHeader();
        app.renderMain();
        app.renderNav();
        window.scrollTo(0, 0);
        return;
      }
    }

    // 2. Day header click in Week view (Calendar tab) -> open Day Studio for that date!
    // (In Hub, header click still selects day in Hub daybar for instant preview without leaving Home!)
    const dayHd = e.target?.closest?.('.cal-day-hd[data-date]');
    if (dayHd && app.tab === 'calendar' && app.calViewMode === 'week') {
      const dt = dayHd.dataset.date;
      if (dt) {
        e.preventDefault();
        e.stopImmediatePropagation();
        app.calViewMode = 'day';
        app.calSelectedDate = dt;
        app.calAnchorDate = dt;
        app.renderMain();
        return;
      }
    }

    // 3. Double-tap (2nd tap on selected cell) in Month view -> jump to Day Studio!
    const mCell = e.target?.closest?.('.cal-month-cell[data-date]');
    if (mCell && app.tab === 'calendar' && app.calViewMode === 'month') {
      const dt = mCell.dataset.date;
      if (dt && dt === app.calSelectedDate) {
        e.preventDefault();
        e.stopImmediatePropagation();
        app.calViewMode = 'day';
        app.calAnchorDate = dt;
        app.renderMain();
        return;
      }
    }

    const btn = e.target?.closest?.('[data-act]');
    if (!btn) return;
    const act = btn.dataset.act;

    if (act === 'v67-cal-mode') {
      e.preventDefault(); e.stopImmediatePropagation();
      const val = ['day', 'week', 'month'].includes(btn.dataset.val) ? btn.dataset.val : 'day';
      app.calViewMode = val;
      app._v67CopyOpen = false;
      if (val === 'day' && !app.calSelectedDate) app.calSelectedDate = todayISO(0);
      if (val === 'day') app.calAnchorDate = app.calSelectedDate;
      app.renderMain();
      return;
    }

    if (act === 'v67-open-day') {
      e.preventDefault(); e.stopImmediatePropagation();
      const dt = btn.dataset.date || app.calSelectedDate || todayISO(0);
      app.userNavigated = true;
      app.tab = 'calendar';
      app.calViewMode = 'day';
      app.calSelectedDate = dt;
      app.calAnchorDate = dt;
      app._v67CopyOpen = false;
      app.renderHeader();
      app.renderMain();
      app.renderNav();
      window.scrollTo(0, 0);
      return;
    }

    if (act === 'v67-pick-day') {
      e.preventDefault(); e.stopImmediatePropagation();
      const dt = btn.dataset.date;
      if (!dt) return;
      app.calSelectedDate = dt;
      app.calAnchorDate = dt;
      app._v67CopyOpen = false;
      app._v67CopyTargets.clear();
      app.renderMain();
      return;
    }

    if (act === 'v67-day-step') {
      e.preventDefault(); e.stopImmediatePropagation();
      const dir = Number(btn.dataset.dir) || 1;
      const next = addDaysISO(app.calSelectedDate || todayISO(0), dir);
      app.calSelectedDate = next;
      app.calAnchorDate = next;
      app._v67CopyOpen = false;
      app._v67CopyTargets.clear();
      app.renderMain();
      return;
    }

    if (act === 'v67-split-shift') {
      e.preventDefault(); e.stopImmediatePropagation();
      const p = btn.dataset.partner === 'ronen' ? 'ronen' : 'adi';
      const dt = btn.dataset.date;
      const idx = Number(btn.dataset.idx);
      const dObj = parseLocalDate(dt) || new Date();
      const sched = decodeWorkSchedule(app.workSchedules[p], p);
      const cur = CalendarEngine.getEffectiveDayShifts(sched, dObj.getDay(), dt).map(b => ({ ...b }));
      commitPartnerDayShifts(dt, p, splitShiftAtIdx(cur, idx));
      FeedbackEngine.play('pop', app.settings.soundEnabled);
      return;
    }

    if (act === 'v67-del-shift') {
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

    if (act === 'v67-day-off') {
      e.preventDefault(); e.stopImmediatePropagation();
      const p = btn.dataset.partner === 'ronen' ? 'ronen' : 'adi';
      const dt = btn.dataset.date;
      commitPartnerDayShifts(dt, p, [], `🏖️ הוגדר חופש ל${USERS[p].name}`);
      return;
    }

    if (act === 'v67-add-hour') {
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
          cur.push({ start: minToTime(sM), end: minToTime(Math.min(V67_END_MIN, sM + 60)) });
        }
        commitPartnerDayShifts(dt, p, cur);
        FeedbackEngine.play('pop', app.settings.soundEnabled);
      }
      return;
    }

    if (act === 'v67-fri-quick') {
      e.preventDefault(); e.stopImmediatePropagation();
      const p = btn.dataset.partner === 'ronen' ? 'ronen' : 'adi';
      const dt = btn.dataset.date;
      const sched = decodeWorkSchedule(app.workSchedules[p], p);
      const cur = CalendarEngine.getEffectiveDayShifts(sched, 5, dt);
      if (cur.length) {
        commitPartnerDayShifts(dt, p, [], `🏖️ ${USERS[p].name} בחופש בשישי זה`);
      } else {
        const friTpl = (sched.days?.[5] && sched.days[5].length) ? sched.days[5] : [{ start: '08:00', end: '13:00' }];
        commitPartnerDayShifts(dt, p, friTpl, `💼 נוספה עבודה בשישי ל${USERS[p].name}`);
      }
      FeedbackEngine.play('complete', app.settings.soundEnabled);
      return;
    }

    if (act === 'v67-reset-day') {
      e.preventDefault(); e.stopImmediatePropagation();
      const dt = btn.dataset.date;
      const snaps = {
        ronen: JSON.parse(JSON.stringify(decodeWorkSchedule(app.workSchedules.ronen, 'ronen'))),
        adi: JSON.parse(JSON.stringify(decodeWorkSchedule(app.workSchedules.adi, 'adi')))
      };
      pushUndo({
        label: 'איפוס לשגרה',
        restore: () => {
          app.saveWorkSchedule('ronen', snaps.ronen);
          app.saveWorkSchedule('adi', snaps.adi);
        }
      });
      for (const p of ['ronen', 'adi']) {
        const sched = decodeWorkSchedule(app.workSchedules[p], p);
        if (sched.overrides && Object.prototype.hasOwnProperty.call(sched.overrides, dt)) {
          const nextOvr = { ...sched.overrides };
          delete nextOvr[dt];
          app.saveWorkSchedule(p, { ...sched, overrides: nextOvr });
        }
      }
      app.toast(`↺ ${formatShortHebDate(dt)} הוחזר לשגרה`, 'indigo');
      return;
    }

    if (act === 'v67-save-routine') {
      e.preventDefault(); e.stopImmediatePropagation();
      const dt = btn.dataset.date;
      const dObj = parseLocalDate(dt) || new Date();
      const dow = dObj.getDay();
      const snaps = {
        ronen: JSON.parse(JSON.stringify(decodeWorkSchedule(app.workSchedules.ronen, 'ronen'))),
        adi: JSON.parse(JSON.stringify(decodeWorkSchedule(app.workSchedules.adi, 'adi')))
      };
      pushUndo({
        label: `שמירת שגרת יום ${HEB_DOW_FULL[dow]}`,
        restore: () => {
          app.saveWorkSchedule('ronen', snaps.ronen);
          app.saveWorkSchedule('adi', snaps.adi);
        }
      });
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
      app.toast(`📌 נשמר כשגרה הקבועה של יום ${HEB_DOW_FULL[dow]}!`, 'emerald');
      return;
    }

    if (act === 'v67-undo') {
      e.preventDefault(); e.stopImmediatePropagation();
      const item = app._v67UndoStack.pop();
      if (item && typeof item.restore === 'function') {
        item.restore();
        FeedbackEngine.play('pop', app.settings.soundEnabled);
        app.toast(`↩️ בוטל: ${item.label}`, 'indigo');
      }
      return;
    }

    if (act === 'v67-toggle-copy') {
      e.preventDefault(); e.stopImmediatePropagation();
      app._v67CopyOpen = !app._v67CopyOpen;
      if (!app._v67CopyOpen) app._v67CopyTargets.clear();
      app.renderMain();
      return;
    }

    if (act === 'v67-copy-who') {
      e.preventDefault(); e.stopImmediatePropagation();
      app._v67CopyWho = ['adi', 'ronen', 'both'].includes(btn.dataset.val) ? btn.dataset.val : 'adi';
      app.renderMain();
      return;
    }

    if (act === 'v67-copy-day') {
      e.preventDefault(); e.stopImmediatePropagation();
      const dt = btn.dataset.date;
      if (dt) {
        if (app._v67CopyTargets.has(dt)) app._v67CopyTargets.delete(dt);
        else app._v67CopyTargets.add(dt);
        app.renderMain();
      }
      return;
    }

    if (act === 'v67-copy-apply') {
      e.preventDefault(); e.stopImmediatePropagation();
      const srcDate = btn.dataset.date;
      const targets = Array.from(app._v67CopyTargets);
      if (!srcDate || !targets.length) return;
      const dObj = parseLocalDate(srcDate) || new Date();
      const dow = dObj.getDay();
      const partners = app._v67CopyWho === 'both' ? ['adi', 'ronen'] : [app._v67CopyWho];
      const snaps = {};
      for (const p of partners) snaps[p] = JSON.parse(JSON.stringify(decodeWorkSchedule(app.workSchedules[p], p)));
      pushUndo({
        label: `העתקה ל-${targets.length} ימים`,
        restore: () => {
          for (const p of partners) app.saveWorkSchedule(p, snaps[p]);
        }
      });
      for (const p of partners) {
        const sched = decodeWorkSchedule(app.workSchedules[p], p);
        const srcShifts = CalendarEngine.getEffectiveDayShifts(sched, dow, srcDate).map(b => ({ ...b }));
        const nextOvr = { ...(sched.overrides || {}) };
        for (const tDate of targets) nextOvr[tDate] = srcShifts.map(b => ({ ...b }));
        app.saveWorkSchedule(p, { ...sched, overrides: nextOvr });
      }
      app._v67CopyOpen = false;
      app._v67CopyTargets.clear();
      app.renderMain();
      FeedbackEngine.play('complete', app.settings.soundEnabled);
      app.toast(`📋 הסידור הועתק ל-${targets.length} ימים!`, 'emerald');
      return;
    }

    // Weekly Work Schedule Sheet: 6-shift add + Friday Work Mode controls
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
          arr.push({ start: minToTime(sM), end: minToTime(Math.min(V67_END_MIN, sM + 60)) });
        }
        app.workScheduleDraft[p].days[dow] = arr;
        if (dow === 5 && app.workScheduleDraft[p].fridayMode === 'off') {
          app.workScheduleDraft[p].fridayMode = 'every';
        }
        app.renderSheet();
      }
      return;
    }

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


  // =========================================================================
  // 2.13 Pulse Duo v6.8.9 — לוז משותף (חד-פעמי בנגיעה + לוז משותף קבוע חוזר)
  // =========================================================================
  if (!app.workSchedules.shared) {
    app.workSchedules.shared = decodeSharedSchedule({});
  }

  const V671_SHARED_PRESETS = [
    { icon: '🏋️', title: 'אימון משותף', start: '18:00', end: '19:30' },
    { icon: '🍽️', title: 'ארוחת ערב', start: '20:00', end: '21:30' },
    { icon: '💑', title: 'דייט זוגי', start: '20:00', end: '22:30' },
    { icon: '☕', title: 'קפה משותף', start: '09:00', end: '10:00' },
    { icon: '🎬', title: 'סרט / יציאה', start: '20:30', end: '22:30' },
    { icon: '🧹', title: 'סידורים ביחד', start: '10:00', end: '12:00' }
  ];

  CalendarEngine.getEffectiveSharedBlocks = function (sharedSched, dow, dateIso = '') {
    if (!sharedSched || !sharedSched.enabled) return [];
    if (dateIso && sharedSched.overrides && Object.prototype.hasOwnProperty.call(sharedSched.overrides, dateIso)) {
      return Array.isArray(sharedSched.overrides[dateIso]) ? sharedSched.overrides[dateIso] : [];
    }
    return Array.isArray(sharedSched.days?.[dow]) ? sharedSched.days[dow] : [];
  };

  const makeVirtualSharedEvent = (b, dateIso) => ({
    id: `__shared__${dateIso}__${b.id}`,
    title: `${b.icon || '🟣'} ${b.title} (קבוע)`,
    rawTitle: b.title,
    sharedIcon: b.icon || '🟣',
    sharedBlockId: b.id,
    isSharedRoutine: true,
    who: 'both',
    date: dateIso,
    endDate: dateIso,
    allDay: false,
    startTime: b.start,
    endTime: b.end,
    category: 'social',
    location: '',
    notes: 'לוז משותף קבוע (חוזר כל שבוע)'
  });

  const getVirtualSharedEventsForDates = (dateIsos = []) => {
    const out = [];
    const sh = app.workSchedules?.shared;
    if (!sh || !sh.enabled) return out;
    for (const iso of dateIsos) {
      const dObj = parseLocalDate(iso);
      if (!dObj) continue;
      for (const b of CalendarEngine.getEffectiveSharedBlocks(sh, dObj.getDay(), iso)) {
        out.push(makeVirtualSharedEvent(b, iso));
      }
    }
    return out;
  };

  const getSmartSharedDefaultSlot = (dateIso) => {
    const trips = app.tripsList.filter(tr => tr.status !== 'archived' && tr.startDate);
    const allEvs = [...app.eventsList, ...getVirtualSharedEventsForDates([dateIso])];
    const wins = computeDayFreeWindows(dateIso, app.workSchedules, allEvs, trips, 60);
    if (!wins.length) return { startTime: '18:00', endTime: '19:30' };
    const prime = wins.find(([s, e]) => s >= 960 || e >= 1080) || wins[0];
    const s = prime[0];
    const e = Math.min(prime[1], s + 90);
    return { startTime: minToTime(s), endTime: minToTime(e) };
  };

  // Upgrade findCoupleFreeSlots & findConflicts to always include recurring shared blocks
  const origFindCoupleFreeSlots = CalendarEngine.findCoupleFreeSlots.bind(CalendarEngine);
  CalendarEngine.findCoupleFreeSlots = function (eventsList = [], workSchedules = {}, tripsList = [], opts = {}) {
    const daysCount = opts.daysCount || 7;
    const today = todayISO(0);
    const dates = Array.from({ length: daysCount }, (_, i) => addDaysISO(today, i));
    const sh = workSchedules?.shared || app.workSchedules?.shared;
    const extra = [];
    if (sh && sh.enabled) {
      for (const iso of dates) {
        const dObj = parseLocalDate(iso);
        if (!dObj) continue;
        for (const b of CalendarEngine.getEffectiveSharedBlocks(sh, dObj.getDay(), iso)) {
          extra.push(makeVirtualSharedEvent(b, iso));
        }
      }
    }
    return origFindCoupleFreeSlots([...(eventsList || []), ...extra], workSchedules, tripsList, opts);
  };

  const origFindConflicts = CalendarEngine.findConflicts.bind(CalendarEngine);
  CalendarEngine.findConflicts = function (candidate, allEvents = [], workSchedules = {}) {
    const extra = [];
    const sh = workSchedules?.shared || app.workSchedules?.shared;
    if (sh && sh.enabled && candidate?.date) {
      const candEnd = candidate.endDate && candidate.endDate >= candidate.date ? candidate.endDate : candidate.date;
      let cur = candidate.date;
      for (let step = 0; step < 14 && cur <= candEnd; step++) {
        const dObj = parseLocalDate(cur);
        if (!dObj) break;
        for (const b of CalendarEngine.getEffectiveSharedBlocks(sh, dObj.getDay(), cur)) {
          extra.push(makeVirtualSharedEvent(b, cur));
        }
        if (cur === candEnd) break;
        cur = addDaysISO(cur, 1);
      }
    }
    return origFindConflicts(candidate, [...(allEvents || []), ...extra], workSchedules);
  };

  // Intercept openCalEventSheet so clicking any virtual shared routine block opens the 🟣 Shared tab
  const origOpenCalEventSheet = Proto.openCalEventSheet;
  Proto.openCalEventSheet = function (over = {}) {
    if (over && typeof over.id === 'string' && over.id.startsWith('__shared__')) {
      this.openWorkScheduleSheet('shared');
      return;
    }
    return origOpenCalEventSheet.call(this, over);
  };

  // Upgrade openWorkScheduleSheet to include 'shared' tab and draft
  Proto.openWorkScheduleSheet = function (partner = null) {
    this.stopVoiceRecognition(true);
    if (partner === 'ronen' || partner === 'adi' || partner === 'shared') {
      this.workScheduleTab = partner;
    }
    this.workScheduleDraft = {
      ronen: JSON.parse(JSON.stringify(decodeWorkSchedule(this.workSchedules.ronen, 'ronen'))),
      adi: JSON.parse(JSON.stringify(decodeWorkSchedule(this.workSchedules.adi, 'adi'))),
      shared: JSON.parse(JSON.stringify(decodeSharedSchedule(this.workSchedules.shared)))
    };
    this.sheet = 'work-schedule';
    this.renderSheet();
    this.renderNav();
  };

  // Upgrade Work Schedule Sheet with 3rd Tab: "🟣 לוז משותף"
  const buildV671WorkScheduleSheet = function () {
    const tab = this.workScheduleTab === 'ronen' ? 'ronen' : this.workScheduleTab === 'shared' ? 'shared' : 'adi';
    if (tab !== 'shared') {
      let html = buildV66WorkScheduleSheet.call(this);
      html = html.replace('🕒 שעות עבודה ופסי LED בלוח', '🕒 משמרות ולוז משותף קבוע');
      html = html.replace(
        `<div class="seg-bar grid-cols-2">
        <button type="button" data-act="ws-tab" data-val="adi" class="${tab === 'adi' ? 'active-indigo' : ''}">🩷 עדי</button>
        <button type="button" data-act="ws-tab" data-val="ronen" class="${tab === 'ronen' ? 'active-indigo' : ''}">🔵 רונן</button>
      </div>`,
        `<div class="seg-bar grid-cols-3">
        <button type="button" data-act="ws-tab" data-val="adi" class="${tab === 'adi' ? 'active-indigo' : ''}">🩷 עדי</button>
        <button type="button" data-act="ws-tab" data-val="ronen" class="${tab === 'ronen' ? 'active-indigo' : ''}">🔵 רונן</button>
        <button type="button" data-act="ws-tab" data-val="shared" class="">🟣 לוז משותף</button>
      </div>`
      );
      return html;
    }

    const sh = this.workScheduleDraft.shared || decodeSharedSchedule({});
    this.workScheduleDraft.shared = sh;
    return `
      <div class="sheet-head">
        <strong style="font-size:16px">🟣 לוז משותף קבוע (שבועי)</strong>
        <button type="button" data-act="close-sheet" class="close-btn">✕</button>
      </div>
      <div style="font-size:12px;color:var(--text-2);line-height:1.45">
        פעילויות קבועות של שניכם (אימון, ארוחת שישי, פילאטיס, ערב זוגי) — מופיעות אוטומטית בכל שבוע לרוחב שני המסלולים ונלקחות בחשבון ב-<strong>✨ פנויים ביחד</strong>.
      </div>
      <div class="seg-bar grid-cols-3">
        <button type="button" data-act="ws-tab" data-val="adi">🩷 עדי</button>
        <button type="button" data-act="ws-tab" data-val="ronen">🔵 רונן</button>
        <button type="button" data-act="ws-tab" data-val="shared" class="active-indigo">🟣 לוז משותף</button>
      </div>
      <button type="button" data-act="v671-sh-toggle-enabled" class="switch-row">
        <div style="text-align:right">
          <div style="font-size:12px;font-weight:800">הצג לוז משותף קבוע בלוח השנה</div>
          <div style="font-size:10px;color:var(--text-2)">ניתן לכבות זמנית בלי למחוק את הפעילויות</div>
        </div>
        <span class="toggle-pill ${sh.enabled ? 'on' : ''}"></span>
      </button>
      <div class="v67-shared-routine-card">
        <div style="font-size:11.5px;font-weight:800;color:var(--indigo)">⚡ תבניות מהירות (מוסיף ליום הנבחר או לחץ "+ לוז משותף" בכל יום):</div>
        <div class="chip-strip no-scroll">
          ${V671_SHARED_PRESETS.map((pr, idx) => `<button type="button" data-act="v671-sh-preset" data-idx="${idx}" class="chip">${pr.icon} ${esc(pr.title)}</button>`).join('')}
        </div>
      </div>
      <div class="stack-sm">
        ${[0, 1, 2, 3, 4, 5, 6].map(dow => {
          const items = sh.days[dow] || [];
          return `
            <div class="ws-day-card">
              <div style="display:flex;align-items:center;justify-content:space-between;gap:6px">
                <strong style="font-size:12.5px">יום ${HEB_DOW_FULL[dow]} ${items.length ? `<span class="badge badge-indigo">${items.length}</span>` : '<span style="color:var(--text-3);font-weight:700;font-size:11px">(אין קבוע)</span>'}</strong>
                ${items.length < 8 ? `<button type="button" data-act="v671-sh-add" data-dow="${dow}" class="mini-act indigo">+ לוז משותף</button>` : ''}
              </div>
              ${items.map((b, idx) => `
                <div class="v67-shared-row">
                  <div class="v67-shared-row-top">
                    <span style="font-size:15px">${esc(b.icon || '🟣')}</span>
                    <input type="text" data-sh-dow="${dow}" data-sh-idx="${idx}" data-sh-field="title" value="${esc(b.title)}" placeholder="שם הפעילות (למשל אימון משותף)" class="field field-sm" style="flex:1;font-weight:800" />
                    <button type="button" data-act="v671-sh-del" data-dow="${dow}" data-idx="${idx}" class="mini-act rose" title="הסר">✕</button>
                  </div>
                  <div class="v67-shared-row-times">
                    <input type="time" data-sh-dow="${dow}" data-sh-idx="${idx}" data-sh-field="start" value="${esc(b.start)}" class="field field-sm mono" />
                    <span style="font-size:11px;color:var(--text-3);font-weight:800">עד</span>
                    <input type="time" data-sh-dow="${dow}" data-sh-idx="${idx}" data-sh-field="end" value="${esc(b.end)}" class="field field-sm mono" />
                  </div>
                </div>
              `).join('')}
            </div>
          `;
        }).join('')}
      </div>
      <button type="button" data-act="ws-save" class="btn-emerald" style="width:100%;padding:13px;font-size:14px">💾 שמור משמרות ולוז משותף</button>
    `;
  };

  const wrapCalEventSheet = (origFn) => function (...args) {
    let html = origFn.apply(this, args);
    const d = this.calEventDraft;
    if (!d) return html;
    if (d.who === 'both') {
      html = html.replace(
        'data-act="ce-who" data-val="both" class="payer-card active-ronen">🟣 שנינו</button>',
        'data-act="ce-who" data-val="both" class="payer-card active-shared">🟣 שנינו (משותף)</button>'
      );
    } else {
      html = html.replace(
        'data-act="ce-who" data-val="both" class="payer-card ">🟣 שנינו</button>',
        'data-act="ce-who" data-val="both" class="payer-card ">🟣 שנינו (משותף)</button>'
      );
    }
    const coupleBarHtml = d.who === 'both'
      ? `<div id="v673-ce-couple-bar" class="v67-ce-couple-bar is-couple">
           <span>🟣 זוגי — מופיע גם אצל רונן וגם אצל עדי ✓</span>
         </div>`
      : `<div id="v673-ce-couple-bar" class="v67-ce-couple-bar">
           <span>${d.who === 'adi' ? '🩷 בצד של עדי בלבד' : '🔵 בצד של רונן בלבד'}</span>
           <button type="button" data-act="v673-ce-expand-couple" class="v67-ce-couple-cta">↔️ הרחב לזוגי (שנינו)</button>
         </div>`;
    html = html.replace(
      '<button type="submit" class="btn-primary"',
      `${coupleBarHtml}<button type="submit" class="btn-primary"`
    );
    if (!this.editingEventId) {
      const dObj = parseLocalDate(d.date || todayISO(0)) || new Date();
      const dowName = HEB_DOW_FULL[dObj.getDay()];
      const recBlock = `
        <label class="v67-ce-rec-box">
          <input type="checkbox" id="ce-shared-recurring" ${d.sharedRecurring ? 'checked' : ''} style="width:18px;height:18px;accent-color:#7c3aed" />
          <span>🔁 קבע כלוז משותף שבועי (חוזר כל יום ${dowName})</span>
        </label>
      `;
      html = html.replace(
        '<button type="submit" class="btn-primary"',
        `${recBlock}<button type="submit" class="btn-primary"`
      );
    }
    return html;
  };

  const prevInstallV67Sheets = Proto._installV64SheetWrappers;
  Proto._installV64SheetWrappers = function () {
    const out = prevInstallV67Sheets ? prevInstallV67Sheets.call(this) : undefined;
    Proto.buildWorkScheduleSheet = buildV671WorkScheduleSheet;
    if (Proto.buildCalEventSheet && !Proto.buildCalEventSheet._v671Wrapped) {
      const wrapped = wrapCalEventSheet(Proto.buildCalEventSheet);
      wrapped._v671Wrapped = true;
      Proto.buildCalEventSheet = wrapped;
    }
    return out;
  };
  if (app._sheetsLoaded) {
    Proto.buildWorkScheduleSheet = buildV671WorkScheduleSheet;
    if (Proto.buildCalEventSheet && !Proto.buildCalEventSheet._v671Wrapped) {
      const wrapped = wrapCalEventSheet(Proto.buildCalEventSheet);
      wrapped._v671Wrapped = true;
      Proto.buildCalEventSheet = wrapped;
    }
  }

  // Upgrade Day Strip, Day Studio, Full Calendar View, Week Grid, Month Grid & Hub Tile
  const prevBuildV67DayStrip = Proto.buildV67DayStrip;
  Proto.buildV67DayStrip = function (visibleEvents, trips, visibleTasks) {
    const days = CalendarEngine.getWeekDays(this.calAnchorDate);
    const virtualShared = getVirtualSharedEventsForDates(days.map(d => d.iso));
    return prevBuildV67DayStrip.call(this, [...visibleEvents, ...virtualShared], trips, visibleTasks);
  };

  const prevBuildV67DayStudio = Proto.buildV67DayStudio;
  Proto.buildV67DayStudio = function (dateIso, visibleEvents, trips, visibleTasks) {
    const dObj = parseLocalDate(dateIso) || new Date();
    const dow = dObj.getDay();
    const shBlocks = CalendarEngine.getEffectiveSharedBlocks(this.workSchedules?.shared, dow, dateIso);
    const shEvents = shBlocks.map(b => makeVirtualSharedEvent(b, dateIso));
    let html = prevBuildV67DayStudio.call(this, dateIso, visibleEvents, trips, visibleTasks);

    html = html.replace(
      `<button type="button" data-act="open-cal-event" data-date="${esc(dateIso)}" class="exp-chip-btn is-indigo">+ אירוע</button>`,
      `<button type="button" data-act="v671-add-shared" data-date="${esc(dateIso)}" class="v67-btn-shared">+ 🟣 לוז משותף</button>`
    );

    html = html.replace(
      '<button type="button" data-act="v67-toggle-copy"',
      '<button type="button" data-act="v671-open-shared-sched" class="exp-chip-btn is-indigo">🟣 לוז קבוע</button><button type="button" data-act="v67-toggle-copy"'
    );

    if (shBlocks.length) {
      const allTrips = this.tripsList.filter(tr => tr.status !== 'archived' && tr.startDate);
      const freeWins = computeDayFreeWindows(dateIso, this.workSchedules, [...this.eventsList, ...shEvents], allTrips, 30);
      const freeBannerInner = freeWins.length
        ? `<span>✨ פנויים ביחד:</span>${freeWins.map(([s, e]) => `<button type="button" data-act="pick-free-slot" data-date="${esc(dateIso)}" data-start="${minToTime(s)}" data-end="${minToTime(Math.min(e, s + 120))}" class="v67-free-chip" title="קבע אירוע משותף בחלון זה">${minToTime(s)}–${minToTime(e)}</button>`).join('')}`
        : '<span>🔒 אין חלון פנוי משותף בין 07:00 ל-23:00</span>';
      html = html.replace(
        /<div class="v67-free-banner[^"]*">[\s\S]*?<\/div>/,
        `<div class="v67-free-banner ${freeWins.length ? '' : 'is-busy'}">${freeBannerInner}</div>`
      );

      const freeRailsHtml = freeWins.map(([fs, fe]) => {
        const top = v67MinToPct(fs);
        const h = Math.max(1.2, +(v67MinToPct(fe) - top).toFixed(3));
        return `<div class="v67-free-rail" style="top:${top}%;height:${h}%" title="פנויים ביחד ${minToTime(fs)}–${minToTime(fe)}"></div>`;
      }).join('');
      html = html.replace(/(<div class="v67-axis">)[\s\S]*?(<span class="v67-axis-lbl)/, `$1\n              ${freeRailsHtml}\n              $2`);

      const shTilesHtml = shBlocks.map(b => {
        const sm = timeToMin(b.start), em = timeToMin(b.end);
        if (sm === null || em === null || em <= sm) return '';
        const top = v67MinToPct(sm);
        const bot = v67MinToPct(em);
        const h = Math.max(5.0, +(bot - top).toFixed(3));
        return `
          <div class="v67-ev-tile who-both is-shared-routine"
               data-act="v671-open-shared-sched"
               style="top:${top}%;height:${h}%"
               title="לוז משותף קבוע — לחץ לעריכה">
            <button type="button" data-act="v671-skip-shared-day" data-date="${esc(dateIso)}" data-id="${esc(b.id)}" class="v67-shared-skip-btn" title="בטל ליום זה בלבד">✕</button>
            <div class="v67-ev-title">🔁 ${esc(b.icon || '🟣')} ${esc(b.title)}</div>
            <div class="v67-ev-meta mono" dir="ltr">${esc(b.start)}–${esc(b.end)} • לוז משותף קבוע</div>
          </div>
        `;
      }).join('');

      html = html.replace(
        '<div class="v67-events-overlay">',
        `<div class="v67-events-overlay"><div class="v67-ev-slot span-both">${shTilesHtml}</div>`
      );
    }

    return html;
  };

  const prevBuildCalViewV67 = Proto.buildCalendarView;
  Proto.buildCalendarView = function () {
    const mode = ['day', 'week', 'month'].includes(this.calViewMode) ? this.calViewMode : 'day';
    let html = prevBuildCalViewV67.call(this);
    if (mode !== 'day') {
      const selDt = this.calSelectedDate || todayISO(0);
      html = html.replace(
        `<button type="button" data-act="cal-toggle-tasks"`,
        `<button type="button" data-act="v671-add-shared" data-date="${esc(selDt)}" class="v67-btn-shared" style="padding:4px 8px;font-size:11px">+ 🟣 לוז משותף</button><button type="button" data-act="cal-toggle-tasks"`
      );
    }
    return html;
  };

  const prevBuildCalWeekGrid = Proto.buildCalendarWeekGrid;
  Proto.buildCalendarWeekGrid = function (visibleEvents, trips, visibleTasks, whoFilter, opts = {}) {
    const days = CalendarEngine.getWeekDays(this.calAnchorDate);
    const virtualShared = getVirtualSharedEventsForDates(days.map(d => d.iso));
    return prevBuildCalWeekGrid.call(this, [...visibleEvents, ...virtualShared], trips, visibleTasks, whoFilter, opts);
  };

  const prevBuildCalMonthGrid = Proto.buildCalendarMonthGrid;
  Proto.buildCalendarMonthGrid = function (year, month, visibleEvents, trips, visibleTasks) {
    const cells = CalendarEngine.getMonthGrid(year, month);
    const virtualShared = getVirtualSharedEventsForDates(cells.map(c => c.iso));
    return prevBuildCalMonthGrid.call(this, year, month, [...visibleEvents, ...virtualShared], trips, visibleTasks);
  };

  const prevBuildCalDayCard = Proto.buildCalendarDayDetailCard;
  Proto.buildCalendarDayDetailCard = function (dateIso, visibleEvents, trips, visibleTasks) {
    const virtualShared = getVirtualSharedEventsForDates([dateIso]);
    return prevBuildCalDayCard.call(this, dateIso, [...visibleEvents, ...virtualShared], trips, visibleTasks);
  };

  const enhanceHubForV671 = (html, selIso) => {
    const dObj = parseLocalDate(selIso) || new Date();
    const shBlocks = CalendarEngine.getEffectiveSharedBlocks(app.workSchedules?.shared, dObj.getDay(), selIso);
    let out = html.replace(
      `<button type="button" data-act="open-cal-event" data-date="${esc(selIso)}" class="hub-cta-btn">+ אירוע</button>`,
      `<button type="button" data-act="v671-add-shared" data-date="${esc(selIso)}" class="hub-cta-btn">+ 🟣 לוז משותף</button>`
    );
    if (shBlocks.length) {
      const shChips = shBlocks.slice(0, 3).map(b =>
        `<button type="button" data-act="v671-open-shared-sched" class="hub-cal-chip who-both truncate"><span class="mono" style="opacity:.9">${esc(b.start)}</span> 🔁 ${esc(b.title)}</button>`
      ).join('');
      if (out.includes('<div class="hub-cal-chips">')) {
        out = out.replace('<div class="hub-cal-chips">', `<div class="hub-cal-chips">${shChips}`);
      } else {
        out = out.replace(
          /<div style="font-size:11px;color:var\(--cal-text-3\)">[^<]*<\/div>/,
          `<div class="hub-cal-chips">${shChips}</div>`
        );
      }
      const trips = app.tripsList.filter(tr => tr.status !== 'archived' && tr.startDate);
      const freeWins = computeDayFreeWindows(selIso, app.workSchedules, [...app.eventsList, ...shBlocks.map(b => makeVirtualSharedEvent(b, selIso))], trips, 60);
      const freeHtml = freeWins.length
        ? `<div class="v67-hub-free-line"><span>✨ פנויים ביחד:</span><span class="mono">${freeWins.slice(0, 3).map(([s, e]) => `${minToTime(s)}–${minToTime(e)}`).join(' • ')}</span></div>`
        : '';
      out = out.replace(/<div class="v67-hub-free-line">[\s\S]*?<\/div>/, freeHtml);
    }
    return out;
  };

  const prevHubCalV671 = Proto.buildHubCalendarTile;
  Proto.buildHubCalendarTile = function (...args) {
    let html = prevHubCalV671.apply(this, args);
    try {
      const days = CalendarEngine.getWeekDays(this.calAnchorDate);
      const curWeekSun = CalendarEngine.getWeekStartISO(todayISO(0));
      const viewWeekSun = days[0]?.iso || curWeekSun;
      const isCurWeek = viewWeekSun === curWeekSun;
      const selInWeek = days.some(d => d.iso === this.calSelectedDate);
      const selIso = selInWeek ? this.calSelectedDate : (isCurWeek ? todayISO(0) : viewWeekSun);
      html = enhanceHubForV671(html, selIso);
    } catch {}
    return html;
  };

  const prevHubUpdV671 = Proto.updateHubCalendarSelectedDay;
  Proto.updateHubCalendarSelectedDay = function (dateIso) {
    const ok = prevHubUpdV671.call(this, dateIso);
    if (ok) {
      const tile = document.querySelector('.hub-cal-compact');
      const daybar = tile?.querySelector('.hub-cal-daybar');
      if (daybar) daybar.innerHTML = enhanceHubForV671(daybar.innerHTML, dateIso);
      const cta = tile?.querySelector('[data-act="v671-add-shared"], [data-act="open-cal-event"]');
      if (cta) {
        cta.dataset.act = 'v671-add-shared';
        cta.dataset.date = dateIso;
        cta.textContent = '+ 🟣 לוז משותף';
      }
    }
    return ok;
  };

  // --- Event Listeners for v6.7.1 Shared Schedule & Event Sheet Recurring Checkbox ---
  // Protect user's drawn hours in #ce-title from accidental NLP overwrite (e.g. typing "ארוחת ערב")
  document.addEventListener('input', (e) => {
    const el = e.target;
    if (el?.id === 'ce-title' && app.calEventDraft && app.calEventDraft._lockDrawnTime) {
      app.calEventDraft.title = el.value;
      // Only allow NLP time parsing if user explicitly typed a numeric HH:MM time
      if (!/\b\d{1,2}:\d{2}\b/.test(el.value)) {
        e.stopImmediatePropagation();
      }
      return;
    }
    if (el?.dataset?.shDow !== undefined && app.workScheduleDraft?.shared) {
      const dow = Number(el.dataset.shDow), idx = Number(el.dataset.shIdx), f = el.dataset.shField;
      const item = app.workScheduleDraft.shared.days?.[dow]?.[idx];
      if (item && f) item[f] = el.value;
    }
  }, true);

  // Track single-day vs multi-day before #ce-date changes so moving date earlier never creates an accidental multi-day span
  document.addEventListener('change', (e) => {
    const el = e.target;
    if (el?.id === 'ce-date' && app.calEventDraft) {
      const prevDate = app.calEventDraft.date;
      const prevEnd = app.calEventDraft.endDate;
      const wasSingleDay = !prevEnd || prevEnd === prevDate;
      const nextDate = el.value || todayISO(0);
      const moreOpen = Boolean(document.querySelector('.v68-ce-more')?.open);
      if (wasSingleDay && !moreOpen) {
        app.calEventDraft.endDate = nextDate;
        const edIn = document.getElementById('ce-endDate');
        if (edIn) edIn.value = nextDate;
      }
      const dObj = parseLocalDate(nextDate);
      const recLbl = document.getElementById('ce-shared-rec-lbl');
      if (dObj && recLbl) {
        recLbl.textContent = `🔁 קבע כלוז משותף שבועי (כל יום ${HEB_DOW_FULL[dObj.getDay()]})`;
      }
    }
  }, true);

  document.addEventListener('change', (e) => {
    const el = e.target;
    if (el?.id === 'ce-shared-recurring' && app.calEventDraft) {
      app.calEventDraft.sharedRecurring = el.checked;
      if (el.checked) {
        app.calEventDraft.who = 'both';
        document.querySelectorAll('[data-act="ce-who"]').forEach(b => {
          b.className = `payer-card ${b.dataset.val === 'both' ? 'active-shared' : ''}`;
        });
        const bar = document.getElementById('v673-ce-couple-bar');
        if (bar) {
          bar.className = 'v67-ce-couple-bar is-couple';
          bar.innerHTML = '<span>🟣 זוגי — מופיע גם אצל רונן וגם אצל עדי ✓</span>';
        }
        app.updateCalEventConflictPreview?.();
      }
      return;
    }
    if (el?.dataset?.shDow !== undefined && app.workScheduleDraft?.shared) {
      const dow = Number(el.dataset.shDow), idx = Number(el.dataset.shIdx), f = el.dataset.shField;
      const item = app.workScheduleDraft.shared.days?.[dow]?.[idx];
      if (item && f) item[f] = el.value;
    }
  });

  document.addEventListener('submit', (e) => {
    const form = e.target;
    if (form?.id === 'v675-shift-edit-form' && app._v675ShiftEdit) {
      e.preventDefault();
      e.stopImmediatePropagation();
      const d = app._v675ShiftEdit;
      const label = (document.getElementById('v675-sh-label')?.value || '').trim().slice(0, 40);
      const start = document.getElementById('v675-sh-start')?.value || d.start;
      const end = document.getElementById('v675-sh-end')?.value || d.end;
      const sm = timeToMin(start), em = timeToMin(end);
      if (sm === null || em === null || em <= sm) {
        app.toast('שעת הסיום צריכה להיות אחרי שעת ההתחלה', 'amber');
        return;
      }
      const dObj = parseLocalDate(d.dateIso) || new Date();
      const sched = decodeWorkSchedule(app.workSchedules[d.partnerId], d.partnerId);
      const cur = CalendarEngine.getEffectiveDayShifts(sched, dObj.getDay(), d.dateIso).map(b => ({ ...b }));
      if (cur[d.idx]) {
        cur[d.idx] = label ? { start, end, label } : { start, end };
        commitPartnerDayShifts(d.dateIso, d.partnerId, cur, label ? `💾 נשמר: "${label}"` : '💾 שעות הבלוק עודכנו');
      }
      app.sheet = null;
      app._v675ShiftEdit = null;
      app.renderSheet();
      app.renderNav();
      FeedbackEngine.play('complete', app.settings.soundEnabled);
      return;
    }
    if (form?.id === 'cal-event-form' && app.calEventDraft && !app.editingEventId) {
      const recChk = document.getElementById('ce-shared-recurring');
      if (recChk && recChk.checked) {
        e.preventDefault();
        e.stopImmediatePropagation();
        const title = (document.getElementById('ce-title')?.value || '').trim();
        if (!title) return;
        const date = document.getElementById('ce-date')?.value || todayISO(0);
        const startTime = document.getElementById('ce-startTime')?.value || '18:00';
        const endTime = document.getElementById('ce-endTime')?.value || '19:30';
        const sm = timeToMin(startTime), em = timeToMin(endTime);
        if (sm === null || em === null || em <= sm) {
          app.toast('שעת הסיום צריכה להיות אחרי שעת ההתחלה', 'amber');
          return;
        }
        const dObj = parseLocalDate(date) || new Date();
        const dow = dObj.getDay();
        const catIcon = CAL_CATEGORIES[app.calEventDraft.category]?.icon || '🟣';
        const sh = decodeSharedSchedule(app.workSchedules.shared);
        const prevSh = JSON.parse(JSON.stringify(sh));
        pushUndo({
          label: `הוספת לוז משותף "${title}"`,
          restore: () => app.saveWorkSchedule('shared', prevSh)
        });
        const nextDays = { ...sh.days, [dow]: [...(sh.days[dow] || []), { id: uid('sb'), title, icon: catIcon, start: startTime, end: endTime }] };
        app.saveWorkSchedule('shared', { ...sh, enabled: true, days: nextDays });
        app.calAnchorDate = date;
        app.calSelectedDate = date;
        app.sheet = null;
        app.calEventDraft = null;
        app.editingEventId = null;
        app.renderSheet();
        app.renderMain();
        app.renderNav();
        FeedbackEngine.play('complete', app.settings.soundEnabled);
        app.toast(`🟣 נוסף ללוז המשותף הקבוע: "${title}" (כל יום ${HEB_DOW_FULL[dow]} ${startTime}–${endTime})`, 'indigo', {
          label: '↩️ בטל',
          onClick: () => app.saveWorkSchedule('shared', prevSh)
        }, 7000);
      }
    }
  }, true);

  document.addEventListener('click', (e) => {
    // Guard against synthetic trailing click on #sheet-backdrop immediately after pointerup opens a sheet on iOS Safari!
    if (e.target?.id === 'sheet-backdrop' && app._v67SheetGuardUntil && Date.now() < app._v67SheetGuardUntil) {
      e.preventDefault();
      e.stopImmediatePropagation();
      return;
    }
    const btn = e.target?.closest?.('[data-act]');
    if (!btn) return;
    const act = btn.dataset.act;

    if (act === 'v671-add-shared') {
      e.preventDefault(); e.stopImmediatePropagation();
      const dt = btn.dataset.date || app.calSelectedDate || todayISO(0);
      const slot = getSmartSharedDefaultSlot(dt);
      openCalEventSafely({
        date: dt,
        endDate: dt,
        who: 'both',
        allDay: false,
        startTime: slot.startTime,
        endTime: slot.endTime,
        category: 'social'
      });
      return;
    }

    if (act === 'v671-open-shared-sched') {
      e.preventDefault(); e.stopImmediatePropagation();
      app.openWorkScheduleSheet('shared');
      return;
    }

    if (act === 'v671-skip-shared-day') {
      e.preventDefault(); e.stopImmediatePropagation();
      const dt = btn.dataset.date;
      const bid = btn.dataset.id;
      if (!dt || !bid) return;
      const dObj = parseLocalDate(dt) || new Date();
      const sh = decodeSharedSchedule(app.workSchedules.shared);
      const prevSh = JSON.parse(JSON.stringify(sh));
      pushUndo({
        label: 'ביטול לוז משותף ליום זה',
        restore: () => app.saveWorkSchedule('shared', prevSh)
      });
      const curList = CalendarEngine.getEffectiveSharedBlocks(sh, dObj.getDay(), dt);
      const nextList = curList.filter(b => b.id !== bid);
      const nextOvr = { ...(sh.overrides || {}), [dt]: nextList };
      app.saveWorkSchedule('shared', { ...sh, overrides: nextOvr });
      FeedbackEngine.play('pop', app.settings.soundEnabled);
      app.toast(`בוטל ליום ${formatShortHebDate(dt)} בלבד (הקבוע נשמר)`, 'indigo');
      return;
    }

    if (act === 'close-sheet' && app._v67SheetGuardUntil && Date.now() < app._v67SheetGuardUntil) {
      e.preventDefault();
      e.stopImmediatePropagation();
      return;
    }

    if (act === 'v675-edit-shift') {
      e.preventDefault(); e.stopImmediatePropagation();
      const p = btn.dataset.partner === 'ronen' ? 'ronen' : 'adi';
      const dt = btn.dataset.date || app.calSelectedDate || todayISO(0);
      const idx = Number(btn.dataset.idx);
      const dObj = parseLocalDate(dt) || new Date();
      const sched = decodeWorkSchedule(app.workSchedules[p], p);
      const cur = CalendarEngine.getEffectiveDayShifts(sched, dObj.getDay(), dt);
      const sh = cur[idx];
      if (!sh) return;
      app._v675ShiftEdit = { partnerId: p, dateIso: dt, idx, start: sh.start, end: sh.end, label: sh.label || '' };
      app._sheetOpenedAt = Date.now();
      app._v67SheetGuardUntil = Date.now() + 420;
      app.sheet = 'v675-shift-edit';
      app.renderSheet();
      app.renderNav();
      return;
    }

    if (act === 'v675-shift-to-event' && app._v675ShiftEdit) {
      e.preventDefault(); e.stopImmediatePropagation();
      const d = app._v675ShiftEdit;
      const title = (document.getElementById('v675-sh-label')?.value || d.label || '').trim();
      const start = document.getElementById('v675-sh-start')?.value || d.start;
      const end = document.getElementById('v675-sh-end')?.value || d.end;
      app._v675ShiftEdit = null;
      openCalEventSafely({
        date: d.dateIso,
        endDate: d.dateIso,
        who: d.partnerId,
        title,
        allDay: false,
        startTime: start,
        endTime: end,
        _lockDrawnTime: true
      });
      return;
    }

    if (act === 'v675-shift-edit-del' && app._v675ShiftEdit) {
      e.preventDefault(); e.stopImmediatePropagation();
      const d = app._v675ShiftEdit;
      const dObj = parseLocalDate(d.dateIso) || new Date();
      const sched = decodeWorkSchedule(app.workSchedules[d.partnerId], d.partnerId);
      const cur = CalendarEngine.getEffectiveDayShifts(sched, dObj.getDay(), d.dateIso).map(b => ({ ...b }));
      cur.splice(d.idx, 1);
      commitPartnerDayShifts(d.dateIso, d.partnerId, cur, `הבלוק הוסר (${USERS[d.partnerId].name})`);
      app.sheet = null;
      app._v675ShiftEdit = null;
      app.renderSheet();
      app.renderNav();
      return;
    }

    if (act === 'v673-ev-make-couple') {
      e.preventDefault(); e.stopImmediatePropagation();
      const evId = btn.dataset.evId;
      if (evId) updateEventPartnerWho(evId, 'both', '🟣 האירוע הורחב לזוגי (גם שלי וגם שלה)!');
      return;
    }

    if (act === 'v673-lane-new-event') {
      e.preventDefault(); e.stopImmediatePropagation();
      const partnerId = btn.dataset.partner === 'ronen' ? 'ronen' : 'adi';
      const dt = btn.dataset.date || app.calSelectedDate || todayISO(0);
      const slot = getSmartSharedDefaultSlot(dt);
      openCalEventSafely({
        date: dt,
        endDate: dt,
        who: partnerId,
        allDay: false,
        startTime: slot.startTime,
        endTime: slot.endTime
      });
      return;
    }

    if (act === 'v673-ce-expand-couple' && app.calEventDraft) {
      e.preventDefault(); e.stopImmediatePropagation();
      app.calEventDraft.who = 'both';
      document.querySelectorAll('[data-act="ce-who"]').forEach(b => {
        b.className = `payer-card ${b.dataset.val === 'both' ? 'active-shared' : ''}`;
      });
      const bar = document.getElementById('v673-ce-couple-bar');
      if (bar) {
        bar.className = 'v67-ce-couple-bar is-couple';
        bar.innerHTML = '<span>🟣 זוגי — מופיע גם אצל רונן וגם אצל עדי ✓</span>';
      }
      app.updateCalEventConflictPreview?.();
      FeedbackEngine.play('pop', app.settings.soundEnabled);
      return;
    }

    if (act === 'ce-who' && app.calEventDraft) {
      e.preventDefault(); e.stopImmediatePropagation();
      app.calEventDraft.who = btn.dataset.val || 'both';
      document.querySelectorAll('[data-act="ce-who"]').forEach(b => {
        const v = b.dataset.val;
        b.className = `payer-card ${v === app.calEventDraft.who ? (v === 'adi' ? 'active-adi' : v === 'both' ? 'active-shared' : 'active-ronen') : ''}`;
      });
      const bar = document.getElementById('v673-ce-couple-bar');
      if (bar) {
        if (app.calEventDraft.who === 'both') {
          bar.className = 'v67-ce-couple-bar is-couple';
          bar.innerHTML = '<span>🟣 זוגי — מופיע גם אצל רונן וגם אצל עדי ✓</span>';
        } else {
          bar.className = 'v67-ce-couple-bar';
          bar.innerHTML = `<span>${app.calEventDraft.who === 'adi' ? '🩷 בצד של עדי בלבד' : '🔵 בצד של רונן בלבד'}</span><button type="button" data-act="v673-ce-expand-couple" class="v67-ce-couple-cta">↔️ הרחב לזוגי (שנינו)</button>`;
        }
      }
      if (app.calEventDraft.who !== 'both') {
        const chk = document.getElementById('ce-shared-recurring');
        if (chk) chk.checked = false;
        app.calEventDraft.sharedRecurring = false;
      }
      app.updateCalEventConflictPreview?.();
      return;
    }

    if (act === 'ws-tab' && app.workScheduleDraft) {
      e.preventDefault(); e.stopImmediatePropagation();
      const v = btn.dataset.val;
      app.workScheduleTab = (v === 'ronen' || v === 'shared') ? v : 'adi';
      app.renderSheet();
      return;
    }

    if (act === 'ws-save' && app.workScheduleDraft) {
      e.preventDefault(); e.stopImmediatePropagation();
      app.saveWorkSchedule('ronen', app.workScheduleDraft.ronen);
      app.saveWorkSchedule('adi', app.workScheduleDraft.adi);
      if (app.workScheduleDraft.shared) {
        app.saveWorkSchedule('shared', app.workScheduleDraft.shared);
      }
      app.sheet = null;
      app.workScheduleDraft = null;
      app.renderSheet();
      app.renderNav();
      FeedbackEngine.play('complete', app.settings.soundEnabled);
      app.toast('המשמרות והלוז המשותף נשמרו וסונכרנו! 🟣', 'emerald');
      return;
    }

    if (act === 'v671-sh-toggle-enabled' && app.workScheduleDraft?.shared) {
      e.preventDefault(); e.stopImmediatePropagation();
      app.workScheduleDraft.shared.enabled = !app.workScheduleDraft.shared.enabled;
      app.renderSheet();
      return;
    }

    if (act === 'v671-sh-add' && app.workScheduleDraft?.shared) {
      e.preventDefault(); e.stopImmediatePropagation();
      const dow = Number(btn.dataset.dow);
      const arr = app.workScheduleDraft.shared.days[dow] || [];
      if (arr.length < 8) {
        arr.push({ id: uid('sb'), title: 'לוז משותף', icon: '🟣', start: '18:00', end: '19:30' });
        app.workScheduleDraft.shared.days[dow] = arr;
        app.renderSheet();
      }
      return;
    }

    if (act === 'v671-sh-preset' && app.workScheduleDraft?.shared) {
      e.preventDefault(); e.stopImmediatePropagation();
      const pr = V671_SHARED_PRESETS[Number(btn.dataset.idx)];
      if (!pr) return;
      const dObj = parseLocalDate(app.calSelectedDate || todayISO(0)) || new Date();
      const dow = dObj.getDay();
      const arr = app.workScheduleDraft.shared.days[dow] || [];
      if (arr.length < 8) {
        arr.push({ id: uid('sb'), title: pr.title, icon: pr.icon, start: pr.start, end: pr.end });
        app.workScheduleDraft.shared.days[dow] = arr;
        app.renderSheet();
        app.toast(`נוסף ליום ${HEB_DOW_FULL[dow]}: ${pr.icon} ${pr.title}`, 'indigo');
      }
      return;
    }

    if (act === 'v671-sh-del' && app.workScheduleDraft?.shared) {
      e.preventDefault(); e.stopImmediatePropagation();
      const dow = Number(btn.dataset.dow), idx = Number(btn.dataset.idx);
      const arr = app.workScheduleDraft.shared.days[dow] || [];
      arr.splice(idx, 1);
      app.workScheduleDraft.shared.days[dow] = arr;
      app.renderSheet();
      return;
    }
  }, true);

  // =========================================================================
  // 2.14 Pulse Duo v6.8.9 — iPhone 15 Pro visualViewport & Compact Event Sheet
  //      + Crystal-Clear "להעביר למשותף" Unified Sheet & Quick Access (Option A)
  // =========================================================================

  // --- A. iOS visualViewport Sync (Dynamic Island + Active Software Keyboard) ---
  if (typeof window !== 'undefined' && window.visualViewport && !window._v68VVBound) {
    window._v68VVBound = true;
    const syncVisualViewport = () => {
      try {
        const vv = window.visualViewport;
        if (!vv) return;
        const root = document.documentElement;
        const kbdOpen = (window.innerHeight - vv.height) > 130;
        root.classList.toggle('is-kbd-open', kbdOpen);
        if (kbdOpen) {
          root.style.setProperty('--vv-height', `${Math.round(vv.height)}px`);
          root.style.setProperty('--vv-top', `${Math.max(0, Math.round(vv.offsetTop))}px`);
        } else {
          root.style.removeProperty('--vv-height');
          root.style.removeProperty('--vv-top');
        }
      } catch {}
    };
    window.visualViewport.addEventListener('resize', syncVisualViewport);
    window.visualViewport.addEventListener('scroll', syncVisualViewport);
    window.addEventListener('focusout', () => setTimeout(syncVisualViewport, 120));
    syncVisualViewport();
  }

  // --- B. Compact, iPhone-15-Pro-Friendly Calendar Event Sheet ---
  // Keeps Title + Who + Date + All-Day + Times + Couple/Recurring + Save ABOVE the keyboard,
  // and folds secondary fields (Category, End Date, Location, Notes) into a clean collapsible drawer.
  const buildV68CalEventSheet = function () {
    const d = this.calEventDraft;
    if (!d) return '';
    const isEdit = Boolean(this.editingEventId);
    const hasVoice = Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);
    const hasExtra = Boolean(
      (d.endDate && d.endDate > d.date) ||
      (d.location && d.location.trim()) ||
      (d.notes && d.notes.trim())
    );
    const dObj = parseLocalDate(d.date || todayISO(0)) || new Date();
    const dowName = HEB_DOW_FULL[dObj.getDay()];

    const coupleBarHtml = d.who === 'both'
      ? `<div id="v673-ce-couple-bar" class="v67-ce-couple-bar is-couple">
           <span>🟣 זוגי — מופיע גם אצל רונן וגם אצל עדי ✓</span>
         </div>`
      : `<div id="v673-ce-couple-bar" class="v67-ce-couple-bar">
           <span>${d.who === 'adi' ? '🩷 בצד של עדי בלבד' : '🔵 בצד של רונן בלבד'}</span>
           <button type="button" data-act="v673-ce-expand-couple" class="v67-ce-couple-cta">↔️ הרחב לזוגי (שנינו)</button>
         </div>`;

    const recBlock = !isEdit ? `
      <label class="v67-ce-rec-box">
        <input type="checkbox" id="ce-shared-recurring" ${d.sharedRecurring ? 'checked' : ''} style="width:18px;height:18px;accent-color:#7c3aed" />
        <span id="ce-shared-rec-lbl">🔁 קבע כלוז משותף שבועי (כל יום ${dowName})</span>
      </label>
    ` : '';

    return `
      <div class="sheet-head">
        <strong style="font-size:16px">${isEdit ? '✏️ עריכת אירוע' : '🗓️ אירוע חדש בלוח'}</strong>
        <button type="button" data-act="close-sheet" class="close-btn">✕</button>
      </div>
      <form id="cal-event-form" class="stack-sm">
        <div style="display:flex;gap:6px">
          <input type="text" id="ce-title" required value="${esc(d.title)}" placeholder='מה קורה? (למשל: "ארוחת ערב", "רופא שיניים")' class="field" style="font-weight:800;flex:1" autocomplete="off" />
          ${hasVoice ? `<button type="button" id="ce-voice-btn" data-act="cal-voice-input" class="icon-btn" style="width:44px;height:44px;font-size:18px;flex-shrink:0" title="הכתבה קולית לאירוע">🎤</button>` : ''}
        </div>

        <div id="ce-conflict-box"></div>

        <div class="grid-3">
          <button type="button" data-act="ce-who" data-val="both" class="payer-card ${d.who === 'both' ? 'active-shared' : ''}">🟣 שנינו</button>
          <button type="button" data-act="ce-who" data-val="ronen" class="payer-card ${d.who === 'ronen' ? 'active-ronen' : ''}">🔵 רונן</button>
          <button type="button" data-act="ce-who" data-val="adi" class="payer-card ${d.who === 'adi' ? 'active-adi' : ''}">🩷 עדי</button>
        </div>

        <div class="v68-ce-date-row">
          <label><span class="lbl">תאריך</span><input type="date" id="ce-date" required value="${esc(d.date)}" class="field field-sm" /></label>
          <label class="v68-allday-pill">
            <input type="checkbox" id="ce-allDay" ${d.allDay ? 'checked' : ''} />
            <span>כל היום</span>
          </label>
        </div>

        <div id="ce-time-row" class="grid-2 ${d.allDay ? 'hidden' : ''}">
          <label><span class="lbl">שעת התחלה</span><input type="time" id="ce-startTime" value="${esc(d.startTime || '18:00')}" class="field field-sm mono" /></label>
          <label><span class="lbl">שעת סיום</span><input type="time" id="ce-endTime" value="${esc(d.endTime || '19:00')}" class="field field-sm mono" /></label>
        </div>

        ${coupleBarHtml}
        ${recBlock}

        <button type="submit" class="btn-primary" style="width:100%;padding:13px;font-size:14px">${isEdit ? '💾 שמור שינויים' : '🗓️ הוסף ללוח המשותף'}</button>

        <details class="acc-box v68-ce-more" ${hasExtra ? 'open' : ''}>
          <summary>⚙️ עוד פרטים (קטגוריה, תאריך סיום, מיקום, הערות)</summary>
          <div class="acc-body">
            <div class="chip-strip no-scroll">
              ${Object.values(CAL_CATEGORIES).map(c => `<button type="button" data-act="ce-cat" data-val="${c.id}" class="chip ${d.category === c.id ? 'active-indigo' : ''}">${c.icon} ${c.label}</button>`).join('')}
            </div>
            <label><span class="lbl">תאריך סיום (לאירוע רב-יומי)</span><input type="date" id="ce-endDate" value="${esc(d.endDate || d.date)}" class="field field-sm" /></label>
            <div class="grid-2">
              <label><span class="lbl">מיקום</span><input type="text" id="ce-location" value="${esc(d.location)}" placeholder="כתובת / מסעדה" class="field field-sm" /></label>
              <label><span class="lbl">הערות</span><input type="text" id="ce-notes" value="${esc(d.notes)}" placeholder="פרטים נוספים..." class="field field-sm" /></label>
            </div>
          </div>
        </details>

        ${isEdit ? `
          <button type="button" data-act="dup-event-next-week" data-id="${esc(this.editingEventId)}" class="btn-soft" style="width:100%;color:var(--indigo)">📋 שכפל לשבוע הבא (+7 ימים)</button>
          <div class="grid-3">
            <button type="button" data-act="ics-event" data-id="${esc(this.editingEventId)}" class="btn-soft">🔔 <bdi dir="ltr" class="ltr-tok">.ics</bdi></button>
            <button type="button" data-act="gcal-event" data-id="${esc(this.editingEventId)}" class="btn-soft">🗓️ <bdi dir="ltr" class="ltr-tok">Google</bdi></button>
            <button type="button" data-act="del-event-from-sheet" data-id="${esc(this.editingEventId)}" class="btn-soft" style="color:var(--rose)">🗑️ מחק</button>
          </div>
        ` : ''}
      </form>
    `;
  };
  buildV68CalEventSheet._v671Wrapped = true;

  // --- C. Clear Personal Hebrew Copy + Unified Sheet for "להעביר למשותף" (Option A) ---
  app._v68ToJointWho = app.user === 'adi' ? 'adi' : 'ronen';

  // Option A: Shown ONLY when owedToJointTotalAgorot > 0 (disappears cleanly at ₪0), compact & zero-truncation
  Proto.formatToJointBadgeText = function (fin) {
    if (!fin || !fin.owedToJointTotalAgorot) return '';
    const r = fin.owedToJointRonenAgorot || 0;
    const a = fin.owedToJointAdiAgorot || 0;
    const parts = [];
    if (a > 0) parts.push(`עדי ${formatILS(a)}`);
    if (r > 0) parts.push(`רונן ${formatILS(r)}`);
    return `🏦 למשותף: ${parts.join(' • ')}`;
  };

  // High-contrast frosted capsule with pink badge for Adi and blue badge for Ronen (never truncates amount!)
  const buildRichToJointPillHtml = (fin, compact = false) => {
    if (!fin || !fin.owedToJointTotalAgorot) return '';
    const a = fin.owedToJointAdiAgorot || 0;
    const r = fin.owedToJointRonenAgorot || 0;
    const both = a > 0 && r > 0;
    const chips = [];
    if (a > 0) {
      chips.push(`<span class="tj-amt is-adi">${compact ? '🩷' : '🩷 עדי'} ${formatILS(a)}</span>`);
    }
    if (r > 0) {
      chips.push(`<span class="tj-amt is-ronen">${compact ? '🔵' : '🔵 רונן'} ${formatILS(r)}</span>`);
    }
    const lbl = compact ? (both ? '🏦' : '🏦 למשותף') : '🏦 למשותף';
    return `<button type="button" data-act="v68-open-tojoint" class="to-joint-pill is-rich ${compact ? 'is-compact' : ''}" title="לחץ לניהול או איפוס העברה למשותף"><span class="tj-lbl">${lbl}</span>${chips.join('')}${compact ? '' : '<span class="tj-arrow">›</span>'}</button>`;
  };

  // Unified "To Joint" Sheet: 1-tap reset (when > 0) + fast 2-sec quick-add right inside the same sheet!
  const buildV68SettleJointSheet = function () {
    const fin = FinanceEngine.computeSummary(this.expensesList);
    const rOwed = fin.owedToJointRonenAgorot || 0;
    const aOwed = fin.owedToJointAdiAgorot || 0;
    const me = this.user === 'adi' ? 'adi' : 'ronen';
    const picked = this._v68ToJointWho === 'adi' ? 'adi' : 'ronen';

    const ronenCard = rOwed > 0 ? `
      <div class="finish-step">
        <div class="finish-step-head">
          <span>${me === 'ronen' ? '👨🏻‍💻 עליך להעביר למשותף' : '👨🏻‍💻 רונן צריך להעביר למשותף'}</span>
          <span class="mono" style="color:var(--teal);font-size:18px;font-weight:900">${formatILS(rOwed)}</span>
        </div>
        <button type="button" data-act="confirm-joint-transfer" data-who="ronen" data-agorot="${rOwed}" class="btn-emerald" style="width:100%;padding:12px">
          ✅ ${me === 'ronen' ? `העברתי ${formatILS(rOwed)} למשותף (אפס)` : `רונן העביר ${formatILS(rOwed)} למשותף (אפס)`}
        </button>
      </div>
    ` : '';

    const adiCard = aOwed > 0 ? `
      <div class="finish-step">
        <div class="finish-step-head">
          <span>${me === 'adi' ? '👩🏻 עלייך להעביר למשותף' : '👩🏻 עדי צריכה להעביר למשותף'}</span>
          <span class="mono" style="color:var(--teal);font-size:18px;font-weight:900">${formatILS(aOwed)}</span>
        </div>
        <button type="button" data-act="confirm-joint-transfer" data-who="adi" data-agorot="${aOwed}" class="btn-emerald" style="width:100%;padding:12px">
          ✅ ${me === 'adi' ? `העברתי ${formatILS(aOwed)} למשותף (אפס)` : `עדי העבירה ${formatILS(aOwed)} למשותף (אפס)`}
        </button>
      </div>
    ` : '';

    return `
      <div class="sheet-head">
        <strong style="font-size:16px">🏦 כסף להעברה לחשבון המשותף</strong>
        <button type="button" data-act="close-sheet" class="close-btn">✕</button>
      </div>
      <div style="font-size:12px;color:var(--text-2);line-height:1.45">
        נכנס כסף לפרטי (מתנה, החזר, ביט) ששייך למשותף? רושמים כאן כמה צריך להעביר, ובסוף לוחצים "הועבר" כדי לאפס — <strong>לא מתערבב</strong> עם ההתחשבנות ביניכם.
      </div>

      ${(!rOwed && !aOwed)
        ? `<div class="impact-box" style="background:var(--emerald-soft);color:var(--emerald)">✨ אין כרגע כסף שממתין להעברה לחשבון המשותף!</div>`
        : `<div class="stack-sm">${me === 'adi' ? (adiCard + ronenCard) : (ronenCard + adiCard)}</div>`}

      <form id="v68-to-joint-form" class="v68-tj-form-box">
        <strong style="font-size:13px">+ הוסף סכום שצריך להעביר למשותף</strong>
        <div class="grid-2">
          <button type="button" data-act="v68-tj-who" data-val="ronen" class="payer-card ${picked === 'ronen' ? 'active-ronen' : ''}">👨🏻‍💻 ${me === 'ronen' ? 'אצלי (רונן)' : 'אצל רונן'}</button>
          <button type="button" data-act="v68-tj-who" data-val="adi" class="payer-card ${picked === 'adi' ? 'active-adi' : ''}">👩🏻 ${me === 'adi' ? 'אצלי (עדי)' : 'אצל עדי'}</button>
        </div>
        <div class="grid-2">
          <input type="number" step="0.01" min="0.01" inputmode="decimal" id="v68-tj-amount" required placeholder="סכום ב-₪" class="field mono" style="font-weight:900" />
          <input type="text" id="v68-tj-title" placeholder="על מה? (מתנה, ביט...)" class="field" autocomplete="off" />
        </div>
        <button type="submit" class="btn-teal" style="width:100%;padding:11px;font-size:13.5px">🏦 שמור להעברה למשותף</button>
      </form>

      ${fin.openToJoint.length ? `
        <div class="stack-sm">
          <span class="lbl">פירוט סכומים פתוחים להעברה (${fin.openToJoint.length})</span>
          ${fin.openToJoint.map(e => `
            <div class="peek-item">
              <div style="min-width:0;flex:1">
                <div class="truncate" style="font-weight:700">${USERS[e.paidBy]?.avatar || ''} ${esc(e.title)}</div>
                <div style="font-size:11px;color:var(--text-2)">${esc(formatShortHebDate(e.date))} • ${e.splitType === 'to_joint' ? 'צריך להעביר' : 'הועבר חלקית'}</div>
              </div>
              <strong class="mono">${formatILS(e.amountAgorot)}</strong>
              <button type="button" data-act="v68-del-tojoint" data-id="${esc(e.id)}" class="peek-act-btn is-del" title="מחק">🗑️</button>
            </div>
          `).join('')}
        </div>
      ` : ''}
    `;
  };

  Proto.buildSettleJointSheet = buildV68SettleJointSheet;

  // Render `settle-joint` synchronously (0ms) even before sheets.js finishes loading!
  const prevRenderSheetV68 = Proto.renderSheet;
  Proto.renderSheet = function (...args) {
    if (this.sheet === 'settle-joint') {
      const root = document.getElementById('sheet-root');
      if (root) {
        root.innerHTML = `<div id="sheet-backdrop" class="sheet-backdrop"><div class="sheet-panel">${this.buildSettleJointSheet()}</div></div>`;
      }
      this.syncBodyScrollLock();
      document.documentElement.classList.remove('is-peeking-hold');
      return;
    }
    return prevRenderSheetV68.apply(this, args);
  };

  // Inject clear 1-tap "🏦 להעביר למשותף" button in Wallet Hero + clearer Hebrew wording on Wallet rows
  const prevBuildWalletV68 = Proto.buildWalletView;
  Proto.buildWalletView = function (...args) {
    let html = prevBuildWalletV68.apply(this, args);
    const fin = FinanceEngine.computeSummary(this.expensesList);
    const hasOpen = fin.owedToJointTotalAgorot > 0;
    if (hasOpen) {
      const richFull = buildRichToJointPillHtml(fin, false);
      html = html.replace(/<button[^>]*class="to-joint-pill[^"]*"[^>]*>[\s\S]*?<\/button>/, richFull);
    }
    const quickJointBtn = `
      <button type="button" data-act="v68-open-tojoint" class="v68-wallet-joint-btn">
        <span>🏦</span>
        <span>${hasOpen ? `נהל / אפס העברה למשותף (${formatILS(fin.owedToJointTotalAgorot)})` : '+ הוסף כסף להעברה למשותף'}</span>
      </button>
    `;
    html = html.replace('<div class="hero-stats">', `${quickJointBtn}<div class="hero-stats">`);
    return html;
  };

  // Upgrade confusing labels inside Quick Expense Sheet ("📥 התקבל למשותף" / "🏦 הועבר למשותף") & install compact CalEventSheet
  const wrapQuickAddForV68 = (origFn) => function (...args) {
    let html = origFn.apply(this, args);
    html = html
      .replace('📥 התקבל למשותף', '🏦 צריך להעביר למשותף')
      .replace('🏦 הועבר למשותף', '✅ כבר העברתי למשותף');
    return html;
  };

  const prevInstallV68Sheets = Proto._installV64SheetWrappers;
  Proto._installV64SheetWrappers = function () {
    const out = prevInstallV68Sheets ? prevInstallV68Sheets.call(this) : undefined;
    Proto.buildCalEventSheet = buildV68CalEventSheet;
    Proto.buildSettleJointSheet = buildV68SettleJointSheet;
    if (Proto.buildQuickAddSheet && !Proto.buildQuickAddSheet._v68Wrapped) {
      const w = wrapQuickAddForV68(Proto.buildQuickAddSheet);
      w._v68Wrapped = true;
      Proto.buildQuickAddSheet = w;
    }
    return out;
  };
  if (app._sheetsLoaded) {
    Proto.buildCalEventSheet = buildV68CalEventSheet;
    Proto.buildSettleJointSheet = buildV68SettleJointSheet;
    if (Proto.buildQuickAddSheet && !Proto.buildQuickAddSheet._v68Wrapped) {
      const w = wrapQuickAddForV68(Proto.buildQuickAddSheet);
      w._v68Wrapped = true;
      Proto.buildQuickAddSheet = w;
    }
  }

  // Click & Submit Handlers for v6.8.1 "To Joint" Unified Sheet
  document.addEventListener('click', (e) => {
    const btn = e.target?.closest?.('[data-act]');
    if (!btn) return;
    const act = btn.dataset.act;

    if (act === 'v68-open-tojoint') {
      e.preventDefault(); e.stopImmediatePropagation();
      app._v68ToJointWho = app.user === 'adi' ? 'adi' : 'ronen';
      app.sheet = 'settle-joint';
      app.renderSheet();
      app.renderNav();
      return;
    }

    if (act === 'v68-tj-who') {
      e.preventDefault(); e.stopImmediatePropagation();
      const val = btn.dataset.val === 'adi' ? 'adi' : 'ronen';
      app._v68ToJointWho = val;
      document.querySelectorAll('[data-act="v68-tj-who"]').forEach(b => {
        const v = b.dataset.val;
        b.className = `payer-card ${v === val ? (v === 'adi' ? 'active-adi' : 'active-ronen') : ''}`;
      });
      return;
    }

    if (act === 'v68-del-tojoint') {
      e.preventDefault(); e.stopImmediatePropagation();
      const id = btn.dataset.id;
      if (!id) return;
      app.deleteExpense(id);
      if (app.sheet === 'settle-joint') app.renderSheet();
      return;
    }
  }, true);

  document.addEventListener('submit', (e) => {
    const form = e.target;
    if (form?.id === 'v68-to-joint-form') {
      e.preventDefault();
      e.stopImmediatePropagation();
      const amt = parseFloat(document.getElementById('v68-tj-amount')?.value || '0');
      if (!(amt > 0)) {
        app.toast('הזן סכום גדול מ-0', 'amber');
        return;
      }
      const who = app._v68ToJointWho === 'adi' ? 'adi' : 'ronen';
      const rawTitle = (document.getElementById('v68-tj-title')?.value || '').trim();
      const title = rawTitle || 'כסף להעברה למשותף';
      const agorot = Math.round(amt * 100);
      const exp = safeNormExpense({
        title,
        amountAgorot: agorot,
        originalAmount: +amt.toFixed(2),
        currency: 'ILS',
        paymentMethod: 'personal',
        paidBy: who,
        splitType: 'to_joint',
        category: 'bills',
        date: todayISO(0),
        createdBy: app.user
      });
      app.saveExpense(exp, 'הוסיף/ה סכום להעברה למשותף');
      FeedbackEngine.play('coin', app.settings.soundEnabled);
      app.sheet = null;
      app.renderSheet();
      app.renderNav();
      const whoCopy = who === app.user
        ? (app.user === 'adi' ? 'עלייך להעביר למשותף' : 'עליך להעביר למשותף')
        : `${USERS[who].name} ${who === 'adi' ? 'צריכה' : 'צריך'} להעביר למשותף`;
      app.toast(`🏦 נשמר: ${whoCopy} ${formatILS(agorot)} (${title})`, 'emerald', {
        label: '↩️ בטל',
        onClick: () => { app.deleteExpense(exp.id); }
      }, 7000);
    }
  }, true);

  // =========================================================================
  // 2.15 Pulse Duo v6.8.9 — Simple 4-Pill "למשותף" in Quick Expense
  //      + Full Vouchers Module (🎟️ שוברים) with Compressed Screenshots,
  //        Separated Firebase Media Path (/_media), Cache API & Lightbox
  // =========================================================================

  // --- A. Quick Expense Form: Practical 4-Button Row ("אני שילמתי" | "עדי שילמה" | "🏦 למשותף" | "⚙️ עוד") ---
  const upgradeQuickAddSheetForV681 = (origFn) => function (...args) {
    let html = origFn.apply(this, args);
    const ed = this.quickExpenseDraft || {};
    const me = this.user === 'adi' ? 'adi' : 'ronen';
    const other = me === 'ronen' ? 'adi' : 'ronen';
    const isToJoint = ed.splitType === 'to_joint' || ed.splitType === 'joint_transfer';
    const otherLbl = other === 'adi' ? 'עדי שילמה' : 'רונן שילם';

    const newPillsBlock = `
      <div class="qa-mini-pills v681-payer-4">
        <button type="button" data-act="v681-qa-payer-self" id="qa-pill-self" class="qa-pill-btn"><span class="qa-ico">${USERS[me].avatar}</span><span>אני שילמתי</span></button>
        <button type="button" data-act="v681-qa-payer-other" id="qa-pill-other" class="qa-pill-btn"><span class="qa-ico">${USERS[other].avatar}</span><span>${otherLbl}</span></button>
        <button type="button" data-act="v681-qa-tojoint-mode" id="v681-pill-tojoint" class="qa-pill-btn ${isToJoint ? 'active-tojoint' : ''}"><span class="qa-ico">🏦</span><span>למשותף</span></button>
        <button type="button" data-act="toggle-exp-more" id="qa-exp-more-btn" class="qa-pill-btn"><span class="qa-ico">⚙️</span><span>עוד ▾</span></button>
      </div>
      <div id="v681-qa-tojoint-bar" class="v681-qa-tojoint-bar ${isToJoint ? '' : 'hidden'}">
        <div class="v681-qa-tojoint-hdr">
          <span>🏦 כסף להעברה למשותף (נפרד מהמאזן ביניכם)</span>
        </div>
        <div class="grid-2">
          <button type="button" data-act="v681-qa-tj-who" data-val="ronen" id="v681-qa-tj-ronen" class="payer-card ${ed.paidBy === 'ronen' ? 'active-ronen' : ''}">👨🏻‍💻 ${me === 'ronen' ? 'עליי להעביר (רונן)' : 'על רונן להעביר'}</button>
          <button type="button" data-act="v681-qa-tj-who" data-val="adi" id="v681-qa-tj-adi" class="payer-card ${ed.paidBy === 'adi' ? 'active-adi' : ''}">👩🏻 ${me === 'adi' ? 'עליי להעביר (עדי)' : 'על עדי להעביר'}</button>
        </div>
        <div class="grid-2">
          <button type="button" data-act="qa-exp-split" data-val="to_joint" id="v681-qa-tj-add" class="qa-pill-btn ${ed.splitType === 'to_joint' ? 'active-tojoint' : ''}">🏦 צריך להעביר למשותף</button>
          <button type="button" data-act="qa-exp-split" data-val="joint_transfer" id="v681-qa-tj-done" class="qa-pill-btn ${ed.splitType === 'joint_transfer' ? 'active' : ''}">✅ כבר העברתי (קיזוז)</button>
        </div>
      </div>
    `;

    // Replace the 3-pill payer row inside quick-expense-form with our crisp 4-pill bar + contextual To-Joint bar
    html = html.replace(
      /<div class="qa-mini-pills">\s*<button[^>]*id="qa-pill-self"[\s\S]*?id="qa-exp-more-btn"[\s\S]*?<\/div>/,
      newPillsBlock
    );

    // Hide duplicate to_joint/joint_transfer row inside the "More" drawer so there is zero clutter/duplication
    html = html.replace(
      /<div class="grid-2" style="margin-top:6px">\s*<button[^>]*id="qa-pill-tojoint"[\s\S]*?id="qa-pill-jtr"[\s\S]*?<\/div>/,
      '<div class="hidden"><button type="button" id="qa-pill-tojoint"></button><button type="button" id="qa-pill-jtr"></button></div>'
    );
    return html;
  };

  const upgradeSyncQuickSheetForV681 = (origFn) => function (...args) {
    const out = origFn.apply(this, args);
    const ed = this.quickExpenseDraft;
    if (!ed) return out;
    const me = this.user === 'adi' ? 'adi' : 'ronen';
    const other = me === 'ronen' ? 'adi' : 'ronen';
    const isJoint = ed.paymentMethod === 'joint_card';
    const isToJoint = !isJoint && (ed.splitType === 'to_joint' || ed.splitType === 'joint_transfer');

    // Keep the 4 top pills crisp, 2-line, and mutually unambiguous
    const pSelf = document.getElementById('qa-pill-self');
    if (pSelf) {
      pSelf.innerHTML = `<span class="qa-ico">${USERS[me].avatar}</span><span>אני שילמתי</span>`;
      pSelf.className = `qa-pill-btn ${!isJoint && !isToJoint && ed.paidBy === me ? (me === 'ronen' ? 'active-ronen' : 'active-adi') : ''}`;
    }
    const pOther = document.getElementById('qa-pill-other');
    if (pOther) {
      pOther.innerHTML = `<span class="qa-ico">${USERS[other].avatar}</span><span>${other === 'adi' ? 'עדי שילמה' : 'רונן שילם'}</span>`;
      pOther.className = `qa-pill-btn ${!isJoint && !isToJoint && ed.paidBy === other ? (other === 'ronen' ? 'active-ronen' : 'active-adi') : ''}`;
    }
    const pTj = document.getElementById('v681-pill-tojoint');
    if (pTj) {
      pTj.className = `qa-pill-btn ${isToJoint ? 'active-tojoint' : ''}`;
    }
    const moreBtn = document.getElementById('qa-exp-more-btn');
    if (moreBtn) {
      const nonPayerName = ed.paidBy === 'ronen' ? 'עדי' : 'רונן';
      const isCustomDate = ed.date && ed.date !== todayISO(0);
      const nonDefault = isJoint || (!isToJoint && ed.splitType !== 'equal') || isCustomDate;
      let ico = '⚙️', txt = 'עוד';
      if (isJoint) { ico = '🏦'; txt = 'כרטיס משותף'; }
      else if (!isToJoint && ed.splitType === 'for_other') { ico = '🎁'; txt = `על ${nonPayerName}`; }
      else if (!isToJoint && ed.splitType === 'custom') { ico = '✏️'; txt = 'מותאם'; }
      else if (isCustomDate) { ico = '📅'; txt = formatShortHebDate(ed.date); }
      moreBtn.innerHTML = `<span class="qa-ico">${ico}</span><span>${esc(txt)} ${this.showExpMore ? '▴' : '▾'}</span>`;
      moreBtn.className = `qa-pill-btn ${this.showExpMore || nonDefault ? 'active-more' : ''}`;
    }

    // Contextual To-Joint bar right under the 4 pills
    const tjBar = document.getElementById('v681-qa-tojoint-bar');
    if (tjBar) tjBar.classList.toggle('hidden', !isToJoint);
    document.getElementById('v681-qa-tj-ronen')?.setAttribute('class', `payer-card ${ed.paidBy === 'ronen' ? 'active-ronen' : ''}`);
    document.getElementById('v681-qa-tj-adi')?.setAttribute('class', `payer-card ${ed.paidBy === 'adi' ? 'active-adi' : ''}`);
    document.getElementById('v681-qa-tj-add')?.setAttribute('class', `qa-pill-btn ${ed.splitType === 'to_joint' ? 'active-tojoint' : ''}`);
    document.getElementById('v681-qa-tj-done')?.setAttribute('class', `qa-pill-btn ${ed.splitType === 'joint_transfer' ? 'active' : ''}`);

    const titleIn = document.getElementById('qa-exp-title');
    if (titleIn) {
      titleIn.placeholder = isToJoint
        ? 'על מה הכסף למשותף? (למשל: מתנה, החזר, ביט...)'
        : 'על מה שילמת? (אופציונלי — ברירת מחדל: קטגוריה)';
    }
    return out;
  };

  const upgradeExpenseImpactForV681 = (origFn) => function (...args) {
    const out = origFn.apply(this, args);
    const ed = this.quickExpenseDraft;
    const subBtn = document.getElementById('qa-exp-submit-btn');
    if (!ed || !subBtn) return out;
    if (ed.paymentMethod !== 'joint_card' && (ed.splitType === 'to_joint' || ed.splitType === 'joint_transfer')) {
      const ev = evalMathExpr(ed.amountStr);
      const amt = ev.valid ? ev.value : 0;
      const rate = ed.currency === 'ILS' ? 1 : FxEngine.getRate(this.fxCache, ed.currency).rate;
      const agorot = Math.round(amt * rate * 100);
      const me = this.user === 'adi' ? 'adi' : 'ronen';
      if (agorot <= 0) {
        subBtn.textContent = ed.splitType === 'to_joint' ? '🏦 שמור כסף להעברה למשותף' : '✅ רשום שהועבר למשותף';
      } else if (ed.splitType === 'to_joint') {
        const whoTxt = ed.paidBy === me
          ? (me === 'adi' ? 'עלייך להעביר למשותף' : 'עליך להעביר למשותף')
          : `${USERS[ed.paidBy]?.name || ''} ${ed.paidBy === 'adi' ? 'צריכה' : 'צריך'} להעביר למשותף`;
        subBtn.textContent = `🏦 שמור • ${whoTxt} ${formatILS(agorot)}`;
      } else {
        subBtn.textContent = `✅ שמור • ${USERS[ed.paidBy]?.name || ''} ${ed.paidBy === 'adi' ? 'העבירה' : 'העביר'} ${formatILS(agorot)} למשותף`;
      }
    }
    return out;
  };

  // Clearer Hebrew labels on Wallet expense rows & Edit Expense sheet
  const prevBuildExpRowV681 = Proto.buildExpenseRow;
  Proto.buildExpenseRow = function (e) {
    let html = prevBuildExpRowV681.call(this, e);
    if (e && (e.splitType === 'to_joint' || e.splitType === 'joint_transfer')) {
      html = html
        .replace('התקבל אצל:', 'אצל:')
        .replace('🏦 להעברה למשותף (', '🏦 צריך להעביר למשותף (')
        .replace('✅ הועבר למשותף (', '✅ הועבר לחשבון המשותף (');
    }
    return html;
  };

  const upgradeEditExpenseForV681 = (origFn) => function (...args) {
    let html = origFn.apply(this, args);
    return html
      .replace('📥 התקבל להעברה למשותף', '🏦 צריך להעביר למשותף')
      .replace('🏦 הועבר למשותף', '✅ הועבר לחשבון המשותף');
  };

  // --- B. Vouchers State, Default Hub Tile Replacement & Separated Media Store ---
  app.vouchersMap = {};
  try {
    const rawV = JSON.parse(localStorage.getItem(VOUCHERS_LS_KEY) || 'null');
    if (rawV && typeof rawV === 'object') {
      for (const [k, v] of Object.entries(rawV)) {
        if (v) {
          const nv = normVoucher({ ...v, id: v.id || k }, app.user);
          app.vouchersMap[nv.id] = nv;
        }
      }
    }
  } catch {}

  if (!Object.getOwnPropertyDescriptor(Proto, 'vouchersList')) {
    Object.defineProperty(Proto, 'vouchersList', {
      configurable: true,
      get() {
        return Object.values(this.vouchersMap || {}).sort((a, b) => {
          if (Boolean(a.used) !== Boolean(b.used)) return a.used ? 1 : -1;
          if (!a.used) {
            const ae = a.expiryDate || '9999-99-99', be = b.expiryDate || '9999-99-99';
            if (ae !== be) return ae.localeCompare(be);
          }
          return (b.updatedAt || '').localeCompare(a.updatedAt || '');
        });
      }
    });
  }

  // One-time Home Hub migration: replace "Deadlines" (radar) tile with "Vouchers" (vouchers) by default!
  // Users can still toggle either tile ON/OFF anytime inside ⚙️ Settings -> התאמת מסך הבית.
  try {
    if (localStorage.getItem(HUB_VOUCHERS_MIG_KEY) !== '1') {
      app.hubTiles.vouchers = true;
      app.hubTiles.radar = false;
      localStorage.setItem(HUB_VOUCHERS_MIG_KEY, '1');
      localStorage.setItem(KEYS.HUB_TILES, JSON.stringify(app.hubTiles));
    } else if (app.hubTiles.vouchers === undefined) {
      app.hubTiles.vouchers = true;
    }
  } catch {
    if (app.hubTiles.vouchers === undefined) app.hubTiles.vouchers = true;
  }

  app.voucherSearch = '';
  app.voucherFilterExpiry = 'all'; // all | expiring | expired | has_expiry | has_img
  app.voucherFilterMerchant = 'all';
  app.voucherSort = 'expiry'; // expiry | amount | recent
  app.showUsedVouchers = false;
  app.voucherDraft = null;
  app.editingVoucherId = null;
  app.activeVoucherLightboxId = null;
  app.voucherLightboxZoom = false;
  app.voucherBalanceId = null;
  app._vchMediaAuthBlocked = false;
  app._vchScanSeq = 0;

  // --- B2. Voucher Display, Split-Date & AI Vision Helpers (v6.8.3) ---
  const getVoucherPrimaryName = (v) => String(v?.merchant || v?.title || 'שובר').trim() || 'שובר';
  const getVoucherDesc = (v) => {
    const m = String(v?.merchant || '').trim();
    const t = String(v?.title || '').trim();
    if (!m || !t || m.toLowerCase() === t.toLowerCase()) return '';
    return t;
  };
  const getVoucherFullLabel = (v) => {
    const p = getVoucherPrimaryName(v);
    const d = getVoucherDesc(v);
    return d ? `${p} — ${d}` : p;
  };
  const getVoucherMerchantKey = (v) => String(v?.merchant || v?.title || '').trim();

  const splitIsoDateParts = (iso = '') => {
    const s = String(iso || '').trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
      return { y: s.slice(0, 4), m: s.slice(5, 7), d: s.slice(8, 10) };
    }
    return { y: '', m: '', d: '' };
  };

  const assembleSplitDate = (dayRaw = '', monthRaw = '', yearRaw = '') => {
    const dStr = String(dayRaw || '').replace(/\D/g, '');
    const mStr = String(monthRaw || '').replace(/\D/g, '');
    const yStr = String(yearRaw || '').replace(/\D/g, '');
    if (!dStr && !mStr && !yStr) return { ok: true, iso: '' };
    if (!dStr || !mStr || !yStr) {
      return { ok: false, error: 'מלא יום, חודש ושנה לתאריך התוקף (או השאר הכל ריק)' };
    }
    const d = parseInt(dStr, 10);
    const m = parseInt(mStr, 10);
    let y = parseInt(yStr, 10);
    if (yStr.length === 2) y += 2000;
    if (!Number.isFinite(d) || !Number.isFinite(m) || !Number.isFinite(y) || y < 2020 || y > 2099 || m < 1 || m > 12 || d < 1 || d > 31) {
      return { ok: false, error: 'תאריך תוקף לא תקין — בדוק יום, חודש ושנה' };
    }
    const dt = new Date(y, m - 1, d);
    if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) {
      return { ok: false, error: `התאריך ${d}/${m}/${y} לא קיים בלוח השנה` };
    }
    return { ok: true, iso: `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}` };
  };

  const getAllSavedAIKeys = () => {
    const keys = { ...(app.aiKeys || {}) };
    try {
      const ls = JSON.parse(localStorage.getItem(KEYS.AI_KEYS) || 'null');
      if (ls && typeof ls === 'object') {
        for (const p of ['gemini', 'groq', 'openrouter']) {
          if (!keys[p] && ls[p]) keys[p] = String(ls[p]).trim();
        }
      }
      if (!keys.gemini) {
        const leg = localStorage.getItem(KEYS.GEMINI_KEY);
        if (leg && leg.trim()) keys.gemini = leg.trim();
      }
    } catch {}
    return {
      gemini: String(keys.gemini || '').trim(),
      groq: String(keys.groq || '').trim(),
      openrouter: String(keys.openrouter || '').trim()
    };
  };

  const HEB_MONTH_MAP = {
    'ינואר': 1, 'ינו': 1, 'january': 1, 'jan': 1,
    'פברואר': 2, 'פבר': 2, 'february': 2, 'feb': 2,
    'מרץ': 3, 'מרס': 3, 'march': 3, 'mar': 3,
    'אפריל': 4, 'אפר': 4, 'april': 4, 'apr': 4,
    'מאי': 5, 'may': 5,
    'יוני': 6, 'יונ': 6, 'june': 6, 'jun': 6,
    'יולי': 7, 'יול': 7, 'july': 7, 'jul': 7,
    'אוגוסט': 8, 'אוג': 8, 'august': 8, 'aug': 8,
    'ספטמבר': 9, 'ספט': 9, 'september': 9, 'sep': 9, 'sept': 9,
    'אוקטובר': 10, 'אוק': 10, 'october': 10, 'oct': 10,
    'נובמבר': 11, 'נוב': 11, 'november': 11, 'nov': 11,
    'דצמבר': 12, 'דצמ': 12, 'december': 12, 'dec': 12
  };

  const VOUCHER_CLUB_PLATFORMS = [
    'ביחד בשבילך', 'מועדון טוב', 'הייטקזון', 'hitechzone', 'htzone',
    'בהצדעה', 'מועדון חבר', 'הסתדרות המורים', 'אשמורת', 'הוט צרכנות',
    'לאומי גודיז', 'goodies', 'פיס פלוס', 'פועלים וונדר', 'wonder',
    'ישראכרט', 'כאל', 'cal', 'מקס', 'max', 'אמריקן אקספרס',
    'נופשונית', 'אקסטרה', 'easy2give', 'הסתדרות', 'מועדון שלך', 'שלך'
  ];

  const KNOWN_IL_MERCHANTS = [
    'BuyMe', 'ביי מי', 'תו הזהב', 'Dream Card', 'דרים קארד', 'LoveCard', 'LoveGift', 'Multipass',
    'ארומה', 'Aroma', 'רולדין', 'Roladin', 'גולף', 'Golf', 'פוקס', 'Fox', 'פוקס הום', 'Fox Home',
    'קסטרו', 'Castro', 'זארה', 'Zara', 'טרמינל X', 'Terminal X', 'רנואר', 'Renuar', 'הודיז', 'Hoodies',
    'אמריקן איגל', 'American Eagle', 'תמנון', 'שילב', 'ללין', 'Laline', 'סבון', 'Sabon',
    'סופר פארם', 'Super-Pharm', 'Be', 'שופרסל', 'רמי לוי', 'יוחננוף', 'אושר עד', 'קרפור', 'Carrefour',
    'ויקטורי', 'חצי חינם', 'טיב טעם', 'AM:PM', 'אלונית', 'מנטה', 'ילו', 'Yellow',
    'וולט', 'Wolt', 'תן ביס', '10bis', 'סיבוס', 'Cibus',
    'מקדונלדס', 'McDonald', 'בורגר ראנץ', 'BBB', 'מוזס', 'Moses', 'בלאק', 'Black',
    'ג׳פניקה', 'גפניקה', 'Japanika', 'ריבר', 'River', 'ג׳ירף', 'Giraffe', 'מינה טומיי',
    'דומינוס', 'Domino', 'פיצה האט', 'Pizza Hut', 'קפה גרג', 'גרג', 'קפה קפה', 'לנדוור', 'ארקפה', 'בנדיקט',
    'גולדה', 'Golda', 'אניטה', 'רביבה וסיליה', 'לחמים', 'מאפה נאמן',
    'איקאה', 'IKEA', 'הום סנטר', 'ACE', 'אייס', 'KSP', 'אייבורי', 'Ivory', 'באג', 'Bug',
    'מחסני חשמל', 'שקם אלקטריק', 'א.ל.מ', 'המשביר', 'סטימצקי', 'צומת ספרים', 'מגנוליה', 'פנדורה',
    'מגה ספורט', 'דקטלון', 'Decathlon', 'נייקי', 'Nike', 'אדידס', 'Adidas', 'פוט לוקר',
    'סינמה סיטי', 'פלאנט', 'יס פלאנט', 'מובילנד', 'הוט סינמה', 'לב',
    'ישרוטל', 'פתאל', 'דן', 'בראון', 'ספא'
  ];

  const cleanVoucherTextNoise = (s = '') =>
    String(s || '').replace(/[\u200E\u200F\u202A-\u202E\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim();

  const lastDayOfMonth = (y, m) => new Date(y, m, 0).getDate();

  const parseFlexibleIsraeliDate = (rawInput = '', allowShortMY = true) => {
    const s = cleanVoucherTextNoise(rawInput);
    if (!s) return '';

    // 1. Strict ISO YYYY-MM-DD / YYYY/MM/DD / YYYY.MM.DD
    let m = s.match(/(?:^|\D)(20\d{2})[./-](\d{1,2})[./-](\d{1,2})(?:\D|$)/);
    if (m) {
      let [, y, mo, d] = m;
      if (Number(mo) > 12 && Number(d) <= 12) [mo, d] = [d, mo];
      const chk = assembleSplitDate(d, mo, y);
      if (chk.ok && chk.iso) return chk.iso;
    }

    // 2. Israeli DD/MM/YYYY or DD.MM.YY or DD-MM-YY (supports spaces around dots/slashes)
    m = s.match(/(?:^|\D)(\d{1,2})\s*[./-]\s*(\d{1,2})\s*[./-]\s*(\d{2,4})(?:\D|$)/);
    if (m) {
      let [, d, mo, y] = m;
      if (Number(mo) > 12 && Number(d) <= 12) [d, mo] = [mo, d];
      const chk = assembleSplitDate(d, mo, y);
      if (chk.ok && chk.iso) return chk.iso;
    }

    // 3. Hebrew or English month name: "31 בדצמבר 2026" / "31 Dec 2026" / "Dec 31, 2026" / "דצמבר 2026"
    const low = s.toLowerCase();
    for (const [monName, monNum] of Object.entries(HEB_MONTH_MAP)) {
      if (!low.includes(monName)) continue;
      const escMon = monName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const r1 = new RegExp(`(\\d{1,2})\\s*(?:ב)?${escMon}[׳'.,]*\\s*(20\\d{2}|\\d{2})`, 'i');
      const r2 = new RegExp(`${escMon}[׳'.,]*\\s*(\\d{1,2})[,\\s]+(20\\d{2}|\\d{2})`, 'i');
      const r3 = new RegExp(`(?:ב)?${escMon}[׳'.,]*\\s*(20\\d{2})`, 'i');
      const m1 = low.match(r1);
      if (m1) {
        const chk = assembleSplitDate(m1[1], String(monNum), m1[2]);
        if (chk.ok && chk.iso) return chk.iso;
      }
      const m2 = low.match(r2);
      if (m2) {
        const chk = assembleSplitDate(m2[1], String(monNum), m2[2]);
        if (chk.ok && chk.iso) return chk.iso;
      }
      const m3 = low.match(r3);
      if (m3) {
        const yNum = Number(m3[1]);
        const chk = assembleSplitDate(String(lastDayOfMonth(yNum, monNum)), String(monNum), String(yNum));
        if (chk.ok && chk.iso) return chk.iso;
      }
    }

    // 4. Month/Year only: "06/2027" (always), "06/27" or "12.26" (only when expiry context confirmed, never decimal prices!)
    m = s.match(/(?:^|\D)(\d{1,2})\s*[./-]\s*(20\d{2})(?:\D|$)/) ||
        (allowShortMY ? s.match(/(?:^|\D)(\d{1,2})\s*[./-]\s*(\d{2})(?!\s*(?:₪|ש["״]?ח|שקל))(?:\D|$)/) : s.match(/(?:^|\D)(\d{1,2})\s*[/\-]\s*(\d{2})(?!\s*(?:₪|ש["״]?ח|שקל))(?:\D|$)/));
    if (m) {
      const moNum = parseInt(m[1], 10);
      let yNum = parseInt(m[2], 10);
      if (m[2].length === 2) yNum += 2000;
      if (moNum >= 1 && moNum <= 12 && yNum >= 2024 && yNum <= 2045) {
        const chk = assembleSplitDate(String(lastDayOfMonth(yNum, moNum)), String(moNum), String(yNum));
        if (chk.ok && chk.iso) return chk.iso;
      }
    }
    return '';
  };

  const NON_EXPIRY_DATE_RE = /(תאריך\s*(?:רכישה|קני[הי]ה|הזמנה|הנפקה|הפקה|קבלה|חשבונית|שליחה|יצירה|עסקה|חיוב|תשלום|מימוש)|נרכש(?:ה)?\s*ב|נקנ(?:ה|תה)\s*ב|הוזמנ(?:ה)?\s*ב|הופק(?:ה)?\s*ב|הונפק(?:ה)?\s*ב|נוצר(?:ה)?\s*ב|נשלח(?:ה)?\s*ב|התקבל(?:ה)?\s*ב|מומש(?:ה)?\s*ב|ממומש(?:ה)?\s*ב|מועד\s*(?:רכישה|הזמנה|עסקה|חיוב|ביטול)|ניתן\s*לביטול|ביטול\s*(?:חינם|הזמנה|עסקה)?\s*עד|החזר\s*עד|purchase\s*date|order\s*date|bought\s*(?:on|at)|issued(?:\s*on)?|issue\s*date|invoice\s*date|receipt\s*date|sent\s*(?:on|at)|created\s*(?:on|at)|transaction\s*date|cancel(?:lation)?\s*(?:by|until|before)|refund\s*(?:by|until)|redeemed\s*on)/i;
  const PURCHASE_OR_ISSUE_RE = /(תאריך\s*(?:רכישה|קני[הי]ה|הזמנה|הנפקה|הפקה|קבלה|חשבונית|עסקה|תשלום)|נרכש(?:ה)?\s*ב|נקנ(?:ה|תה)\s*ב|הוזמנ(?:ה)?\s*ב|הופק(?:ה)?\s*ב|הונפק(?:ה)?\s*ב|מועד\s*(?:רכישה|הזמנה|עסקה)|purchase\s*date|order\s*date|bought\s*(?:on|at)|issued(?:\s*on)?|issue\s*date|invoice\s*date|receipt\s*date)/i;
  const CANCEL_DEADLINE_RE = /(ניתן\s*לביטול|ביטול\s*(?:חינם|הזמנה|עסקה)?\s*עד|מועד\s*ביטול|החזר\s*עד|cancel(?:lation)?\s*(?:by|until|before)|refund\s*(?:by|until))/i;
  const START_ONLY_DATE_RE = /(?:(?:ב?תוקף|תקף|למימוש)\s*מ(?:\-|\s*תאריך|\s*\d)|החל\s*מ(?:\-|\s*תאריך|\s*\d)|valid\s*from|effective\s*from|starts?\s*(?:on|from))/i;
  const NO_EXPIRY_RE = /(ללא\s*(?:הגבלת\s*)?(?:תוקף|זמן)|אין\s*(?:הגבלת\s*)?תוקף|לא\s*פג\s*תוקף|ללא\s*תאריך\s*תפוגה|no\s*expir|never\s*expires|unlimited\s*validity)/i;
  const STRICT_EXPIRY_RE = /(?:(?:ב?תוקף|תקף)\s*(?:עד|למימוש\s*עד|[:\-])|תוקף\s*(?:השובר|הקופון|הכרטיס|הגיפט|מימוש)?\s*[:\-]|למימוש\s*עד|ניתן\s*למימוש\s*עד|עד\s*(?:ל?תאריך|ל?יום|ה?תאריך)|פג\s*תוקף|פג\s*ב|סיום\s*תוקף|מועד\s*פקיע|תפוגה|valid\s*(?:until|thru|through|to|by)|expir(?:es|y|ation)|exp\.?\s*[:\-]|use\s*by|redeem\s*by)/i;
  const MONETARY_VOUCHER_RE = /(שווי(?:\s*השובר)?|גיפט\s*קארד|gift\s*card|תו\s*קני[הי]ה|תו\s*הזהב|dream\s*card|דרים\s*קארד|buyme\s*all|יתרה\s*למימוש|סכום\s*למימוש|למימוש\s*בסך|טעינה|שובר\s*כספי|שובר\s*בסך|שובר\s*בשווי|זכאות\s*למימוש\s*בסך|כרטיס\s*מתנה\s*בסך)/i;
  const ITEM_VOUCHER_RE = /(שם\s*המוצר|כמות\s+סה["״]?כ|מארז|סופגניות|ארוחת\s*בוקר|ארוחה\s*זוגית|קפה\s*ומאפה|כרטיס(?:י|ים)?\s*(?:קולנוע|סרט|כניסה|הצגה|מופע)|עיסוי|ספא\s*זוגי|פופקורן|המבורגר|פיצה\s*משפחתית|מנה\s*עיקרית|שובר\s*מוצר|ביטול\s*הזמנה|פרטי\s*הזמנה)/i;

  const addRelativeDurationToIso = (baseIso = '', amount = 0, unit = '') => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(baseIso) || !(amount > 0)) return '';
    const y0 = parseInt(baseIso.slice(0, 4), 10);
    const m0 = parseInt(baseIso.slice(5, 7), 10);
    const d0 = parseInt(baseIso.slice(8, 10), 10);
    let y = y0, m = m0, d = d0;
    if (unit === 'years') {
      y += amount;
      d = Math.min(d, lastDayOfMonth(y, m));
    } else if (unit === 'months') {
      const totalM = (y * 12 + (m - 1)) + amount;
      y = Math.floor(totalM / 12);
      m = (totalM % 12) + 1;
      d = Math.min(d, lastDayOfMonth(y, m));
    } else if (unit === 'weeks') {
      return addDaysISO(baseIso, amount * 7);
    } else if (unit === 'days') {
      return addDaysISO(baseIso, amount);
    } else {
      return '';
    }
    if (y < 2024 || y > 2050) return '';
    return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  };

  const parseRelativeValidityPeriod = (text = '', requireContext = true) => {
    const s = cleanVoucherTextNoise(text);
    if (!s) return null;
    if (requireContext && !/(תוקף|בתוקף|תקף|למימוש|מיום\s*(?:ה?רכישה|ה?הנפקה|ה?הזמנה|ה?קני[הי]ה)|valid\s*for|expires?\s*(?:in|after)|from\s*(?:purchase|issue|order))/i.test(s)) {
      return null;
    }
    // Avoid mistaking "14 יום לביטול" as voucher validity
    const stripped = s.replace(/(?:ניתן\s*לביטול|ביטול\s*(?:עסקה|הזמנה)?|החזר)[^.,;\n]{0,45}/gi, ' ');
    let m = stripped.match(/(?:ל\-?|למשך\s*|עד\s*|for\s*|in\s*|after\s*)?(\d{1,3})\s*(שנים|שנה|שנות|חודשים|חודש|שבועות|שבוע|ימים|יום|years?|yrs?|months?|mos?|weeks?|days?)\b/i);
    if (m) {
      const n = parseInt(m[1], 10);
      const uRaw = m[2].toLowerCase();
      let unit = '';
      if (/^(שנ|year|yr)/.test(uRaw)) unit = 'years';
      else if (/^(חוד|month|mo)/.test(uRaw)) unit = 'months';
      else if (/^(שבוע|week)/.test(uRaw)) unit = 'weeks';
      else if (/^(ימי|יום|day)/.test(uRaw)) unit = 'days';
      const maxAllow = unit === 'years' ? 10 : unit === 'months' ? 120 : unit === 'weeks' ? 260 : 3650;
      if (unit && n >= 1 && n <= maxAllow) {
        return { amount: n, unit, label: `${n} ${m[2]}` };
      }
    }
    if (/חצי\s*שנה/.test(stripped)) return { amount: 6, unit: 'months', label: 'חצי שנה' };
    if (/שנתיים/.test(stripped)) return { amount: 2, unit: 'years', label: 'שנתיים' };
    if (/(?:שנה\s*אחת|לשנה(?:\s|$|[.,])|תוקף\s*לשנה|one\s*year|1\s*year)/i.test(stripped)) return { amount: 1, unit: 'years', label: 'שנה' };
    if (/חודשיים/.test(stripped)) return { amount: 2, unit: 'months', label: 'חודשיים' };
    if (/(?:חודש\s*אחד|לחודש(?:\s|$|[.,])|one\s*month)/i.test(stripped)) return { amount: 1, unit: 'months', label: 'חודש' };
    if (/שבועיים/.test(stripped)) return { amount: 2, unit: 'weeks', label: 'שבועיים' };
    return null;
  };

  const extractExpiryDateFromClause = (rawClause = '') => {
    const s = cleanVoucherTextNoise(rawClause);
    if (!s || NO_EXPIRY_RE.test(s) || CANCEL_DEADLINE_RE.test(s)) return '';

    // If the clause has an explicit end keyword ("עד" / "until" / "thru" / "to"), always parse AFTER it (handles ranges like "מ-01/12/26 עד 31/12/26")
    const endKw = s.match(/(?:למימוש\s*עד|בתוקף\s*עד|תוקף\s*עד|עד\s*(?:ל?תאריך|ל?יום)?|valid\s*(?:until|thru|through|to|by)|use\s*by|redeem\s*by|until|thru|through)\s*[:\-]?\s*(.+)$/i);
    if (endKw && endKw[1]) {
      const dEnd = parseFlexibleIsraeliDate(endKw[1]);
      if (dEnd) return dEnd;
    }

    // Handle explicit date ranges "01/12/26 - 31/12/26" -> take the SECOND (end) date
    const rangeM = s.match(/(\d{1,2}\s*[./-]\s*\d{1,2}\s*[./-]\s*\d{2,4})\s*[-–—]\s*(\d{1,2}\s*[./-]\s*\d{1,2}\s*[./-]\s*\d{2,4})/);
    if (rangeM && rangeM[2]) {
      const d2 = parseFlexibleIsraeliDate(rangeM[2]);
      if (d2) return d2;
    }

    // Reject start-only ("תקף מ-01/12/26") or non-expiry dates ("תאריך רכישה 03/12/26") when there is no end date
    if (START_ONLY_DATE_RE.test(s)) return '';
    if (NON_EXPIRY_DATE_RE.test(s) && !STRICT_EXPIRY_RE.test(s)) return '';

    // If both non-expiry AND strict expiry appear on the same line, slice strictly from the expiry keyword
    if (STRICT_EXPIRY_RE.test(s)) {
      const idx = s.search(STRICT_EXPIRY_RE);
      return parseFlexibleIsraeliDate(s.slice(Math.max(0, idx)));
    }
    return parseFlexibleIsraeliDate(s);
  };

  const extractNonExpiryDatesFromRawText = (rawText = '') => {
    const lines = String(rawText || '').split(/\r?\n/).map(cleanVoucherTextNoise).filter(Boolean);
    const nonExpiryDates = new Set();
    let purchaseOrIssueDate = '';

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const isNonExp = NON_EXPIRY_DATE_RE.test(line) || (START_ONLY_DATE_RE.test(line) && !/(?:עד|until|thru|through)/i.test(line));
      if (!isNonExp) continue;

      // Stop before any explicit expiry keyword on the same line so we never taint a real expiry date
      const expIdx = line.search(STRICT_EXPIRY_RE);
      const nonExpSlice = (expIdx > 0 && !CANCEL_DEADLINE_RE.test(line.slice(0, expIdx + 12)))
        ? line.slice(0, expIdx)
        : line;

      let d = parseFlexibleIsraeliDate(nonExpSlice, false);
      // Multi-line label: e.g. line i = "תאריך רכישה:", line i+1 = "03/12/26"
      if (!d && i + 1 < lines.length && !STRICT_EXPIRY_RE.test(lines[i + 1])) {
        d = parseFlexibleIsraeliDate(lines[i + 1], false);
      }
      if (d) {
        nonExpiryDates.add(d);
        if (!purchaseOrIssueDate && PURCHASE_OR_ISSUE_RE.test(nonExpSlice)) {
          purchaseOrIssueDate = d;
        }
      }
    }
    return { nonExpiryDates, purchaseOrIssueDate };
  };

  const rescueExpiryFromRawText = (rawText = '', knownPurchaseDate = '', relativeHint = '') => {
    const lines = String(rawText || '').split(/\r?\n/).map(cleanVoucherTextNoise).filter(Boolean);
    const { purchaseOrIssueDate } = extractNonExpiryDatesFromRawText(rawText);
    const basePurchase = knownPurchaseDate || purchaseOrIssueDate;

    // Pass 1 ONLY: Lines with an EXPLICIT expiry keyword (never blindly guess unlabeled dates like purchase dates!)
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (!STRICT_EXPIRY_RE.test(line)) continue;
      if (CANCEL_DEADLINE_RE.test(line)) {
        const cIdx = line.search(CANCEL_DEADLINE_RE);
        const eIdx = line.search(STRICT_EXPIRY_RE);
        if (Math.abs(cIdx - eIdx) < 22) continue;
      }
      const d1 = extractExpiryDateFromClause(line);
      if (d1) return { expiryDate: d1, fromRelative: false, relativeLabel: '' };
      if (i + 1 < lines.length && !NON_EXPIRY_DATE_RE.test(lines[i + 1]) && !CANCEL_DEADLINE_RE.test(lines[i + 1])) {
        const dNext = extractExpiryDateFromClause(lines[i + 1]);
        if (dNext) return { expiryDate: dNext, fromRelative: false, relativeLabel: '' };
      }
    }

    // Pass 2: Relative validity ("בתוקף ל-5 שנים מיום הרכישה") + valid purchase/issue date -> calculate exact expiry!
    const rel = parseRelativeValidityPeriod(relativeHint, false) || parseRelativeValidityPeriod(rawText, true);
    if (rel && basePurchase) {
      const calcIso = addRelativeDurationToIso(basePurchase, rel.amount, rel.unit);
      if (calcIso) {
        return { expiryDate: calcIso, fromRelative: true, relativeLabel: rel.label };
      }
    }

    return { expiryDate: '', fromRelative: false, relativeLabel: rel ? rel.label : '' };
  };

  const isClubPlatformName = (name = '') => {
    const low = cleanVoucherTextNoise(name).toLowerCase();
    if (!low) return false;
    return VOUCHER_CLUB_PLATFORMS.some(c => low === c.toLowerCase() || (low.includes(c.toLowerCase()) && low.length <= c.length + 6));
  };

  const rescueClubFromText = (text = '') => {
    const low = cleanVoucherTextNoise(text).toLowerCase();
    if (!low) return '';
    for (const club of VOUCHER_CLUB_PLATFORMS) {
      const cLow = club.toLowerCase();
      if (cLow.length <= 3) {
        if (new RegExp(`(?:^|[\\s\\-–—:/("'״])${cLow.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:$|[\\s\\-–—:/)"'״,.])`, 'i').test(text)) {
          return club;
        }
      } else if (low.includes(cLow)) {
        return club;
      }
    }
    return '';
  };

  const rescueMerchantFromText = (text = '') => {
    const clean = cleanVoucherTextNoise(text);
    if (!clean) return '';
    const low = clean.toLowerCase();
    for (const brand of KNOWN_IL_MERCHANTS) {
      const bLow = brand.toLowerCase();
      if (bLow.length <= 3) {
        if (new RegExp(`(?:^|[\\s\\-–—:/("'״])${bLow.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:$|[\\s\\-–—:/)"'״,.])`, 'i').test(clean)) {
          return brand;
        }
      } else if (low.includes(bLow)) {
        return brand;
      }
    }
    return '';
  };

  const rescueAmountFromRawText = (rawText = '') => {
    const lines = String(rawText || '').split(/\r?\n/).map(cleanVoucherTextNoise).filter(Boolean);
    const PAID_RE = /(שילמת|מחיר\s*מועדון|עלות\s*רכישה|במחיר|במקום\s*\d|סה["״]?כ|סך\s*הכל|לתשלום|מחיר\s*יחידה|total\s*paid|amount\s*paid)/i;
    const VAL_RE = /(שווי|יתרה|מתנה|שובר|למימוש\s*בסך|ערך|גיפט|סכום\s*השובר)/i;
    const found = [];
    for (const line of lines) {
      const isPaidOnly = PAID_RE.test(line) && !VAL_RE.test(line);
      const matches = [...line.matchAll(/(?:₪\s*([\d,]+(?:\.\d{1,2})?)|([\d,]+(?:\.\d{1,2})?)\s*(?:₪|ש"ח|ש״ח|שח|שקלים|שקל))/g)];
      for (const m of matches) {
        const num = parseFloat((m[1] || m[2] || '').replace(/,/g, ''));
        if (Number.isFinite(num) && num >= 5 && num <= 20000) {
          found.push({ num, isPaidOnly, score: (VAL_RE.test(line) ? 3 : 1) - (isPaidOnly ? 2 : 0) });
        }
      }
    }
    if (!found.length) return { valueAmount: 0, paidAmount: 0 };
    const valueCands = found.filter(x => !x.isPaidOnly).sort((a, b) => b.score - a.score || b.num - a.num);
    const paidCands = found.filter(x => x.isPaidOnly).sort((a, b) => b.num - a.num);
    const round2 = (v) => Math.round((v + Number.EPSILON) * 100) / 100;
    return {
      valueAmount: valueCands.length ? round2(valueCands[0].num) : 0,
      paidAmount: paidCands.length ? round2(paidCands[0].num) : 0
    };
  };

  const isPhoneOrDateLike = (token = '') => {
    const t = String(token || '').trim();
    if (!t) return true;
    if (/^\d{1,2}[./-]\d{1,2}[./-]\d{2,4}$/.test(t)) return true;
    if (/^20\d{2}[./-]\d{1,2}[./-]\d{1,2}$/.test(t)) return true;
    const digits = t.replace(/\D/g, '');
    // Reject Israeli mobile/landline/toll-free numbers
    if (/^05\d{8}$/.test(digits)) return true;
    if (/^0[234789]\d{7,8}$/.test(digits)) return true;
    if (/^9725\d{8}$/.test(digits)) return true;
    if (/^1[789]00\d{6}$/.test(digits)) return true;
    return false;
  };

  const rescueCodeFromRawText = (rawText = '') => {
    const lines = String(rawText || '').split(/\r?\n/).map(cleanVoucherTextNoise).filter(Boolean);
    const CODE_LABEL_RE = /(?:קוד(?:\s*(?:שובר|קופון|מימוש|מתנה))?|מספר\s*(?:שובר|קופון|כרטיס)|ברקוד|pin|code|voucher\s*#?)\s*[:#\-]?\s*([A-Z0-9][A-Z0-9\- ]{3,26})/i;
    const LABEL_ONLY_RE = /^(?:קוד(?:\s*(?:שובר|קופון|מימוש|מתנה))?|מספר\s*(?:שובר|קופון|כרטיס)|ברקוד|pin|code|voucher\s*#?)\s*[:#\-]?$/i;
    const NOISE_LINE_RE = /(טלפון|נייד|פקס|שירות\s*לקוחות|ח\.?פ\.?|ע\.?מ\.?|הזמנה|קבלה|חשבונית|phone|tel\b|support)/i;

    // Pass 1: Explicitly labeled code (same line or immediate next line)
    for (let i = 0; i < lines.length; i++) {
      const m = lines[i].match(CODE_LABEL_RE);
      if (m && m[1]) {
        const cleaned = m[1].trim().replace(/\s+/g, '');
        if (/\d{4,}/.test(cleaned) && !isPhoneOrDateLike(cleaned)) {
          return cleaned.slice(0, 40);
        }
      }
      if (LABEL_ONLY_RE.test(lines[i]) && i + 1 < lines.length) {
        const nextTok = lines[i + 1].replace(/\s+/g, '');
        if (/^[A-Z0-9\-]{5,26}$/i.test(nextTok) && /\d{4,}/.test(nextTok) && !isPhoneOrDateLike(nextTok)) {
          return nextTok.slice(0, 40);
        }
      }
    }

    // Pass 2: Standalone barcode/coupon line (e.g. "553108867" or "4829-1938-4421")
    for (const line of lines) {
      if (NOISE_LINE_RE.test(line)) continue;
      if (/(₪|ש"ח|ש״ח|שקל|https?:|www\.)/i.test(line)) continue;
      const compact = line.replace(/\s+/g, '');
      if (/^[A-Z0-9\-]{6,24}$/i.test(compact) && /\d{6,}/.test(compact) && !isPhoneOrDateLike(compact)) {
        return compact.slice(0, 40);
      }
    }
    return '';
  };

  const salvagePartialVoucherJSON = (txt = '') => {
    const s = String(txt || '').trim();
    if (!s || !s.includes('{')) return null;
    const pickStr = (key) => {
      const re = new RegExp(`"${key}"\\s*:\\s*"((?:[^"\\\\]|\\\\.)*)"`, 'i');
      const m = s.match(re);
      if (!m) return '';
      try { return JSON.parse(`"${m[1]}"`); } catch { return m[1].replace(/\\n/g, '\n').replace(/\\"/g, '"'); }
    };
    const pickNum = (key) => {
      const re = new RegExp(`"${key}"\\s*:\\s*"?(\\d+(?:\\.\\d{1,2})?)"?`, 'i');
      const m = s.match(re);
      return m ? parseFloat(m[1]) : 0;
    };
    const out = {
      merchant: pickStr('merchant') || pickStr('business') || pickStr('store'),
      platform: pickStr('platform') || pickStr('issuer'),
      voucherKind: pickStr('voucherKind') || pickStr('kind'),
      title: pickStr('title') || pickStr('description'),
      initialAmount: pickNum('initialAmount') || pickNum('amount') || pickNum('value'),
      remainingAmount: pickNum('remainingAmount') || pickNum('balance'),
      paidAmount: pickNum('paidAmount') || pickNum('cost'),
      code: pickStr('code') || pickStr('voucherCode') || pickStr('barcode'),
      purchaseOrIssueDate: pickStr('purchaseOrIssueDate') || pickStr('purchaseDate') || pickStr('issueDate'),
      purchaseOrIssueRaw: pickStr('purchaseOrIssueRaw'),
      expiryRaw: pickStr('expiryRaw') || pickStr('validUntil'),
      expiryDate: pickStr('expiryDate') || pickStr('expiry'),
      relativeValidity: pickStr('relativeValidity'),
      notes: pickStr('notes') || pickStr('terms'),
      rawText: pickStr('rawText') || pickStr('text')
    };
    const hasAny = Boolean(out.merchant || out.platform || out.title || out.initialAmount || out.remainingAmount || out.paidAmount || out.code || out.expiryRaw || out.expiryDate || out.relativeValidity || out.rawText);
    return hasAny ? out : null;
  };

  const parseVoucherFromFreeText = (rawText = '') => {
    const cleanedBlock = String(rawText || '').trim();
    if (!cleanedBlock) return null;
    const lines = cleanedBlock.split(/\r?\n/).map(cleanVoucherTextNoise).filter(Boolean);
    if (!lines.length) return null;

    const platform = rescueClubFromText(cleanedBlock);
    let merchant = rescueMerchantFromText(cleanedBlock);
    const code = rescueCodeFromRawText(cleanedBlock);
    const { purchaseOrIssueDate } = extractNonExpiryDatesFromRawText(cleanedBlock);
    const expRes = rescueExpiryFromRawText(cleanedBlock, purchaseOrIssueDate, '');
    const amtRes = rescueAmountFromRawText(cleanedBlock);
    let initialAmount = amtRes.valueAmount;
    const paidAmount = amtRes.paidAmount;
    let remainingAmount = 0;

    // Detect "נותרו X מתוך Y" or "יתרה: X"
    const remMatch = cleanedBlock.match(/(?:נותרו?|יתרה(?:\s*למימוש)?)\s*[:\-]?\s*₪?\s*([\d,]+(?:\.\d{1,2})?)\s*(?:₪|ש["״]?ח|שקל(?:ים)?)?\s*(?:מתוך\s*₪?\s*([\d,]+(?:\.\d{1,2})?))?/i);
    if (remMatch) {
      const rVal = parseFloat((remMatch[1] || '').replace(/,/g, ''));
      const iVal = parseFloat((remMatch[2] || '').replace(/,/g, ''));
      if (Number.isFinite(rVal) && rVal > 0) remainingAmount = rVal;
      if (Number.isFinite(iVal) && iVal > 0) initialAmount = iVal;
    }

    const isMonetary = MONETARY_VOUCHER_RE.test(cleanedBlock) || remainingAmount > 0;
    const isItem = !isMonetary && ITEM_VOUCHER_RE.test(cleanedBlock);
    const voucherKind = isItem ? 'item' : (isMonetary ? 'monetary' : '');

    // Heuristic merchant / title from clean descriptive lines
    const SKIP_LINE_RE = /^(?:https?:\/\/|www\.|בתוקף|תוקף|תאריך|נרכש|הוזמן|זמין\s*למימוש|ביטול\s*הזמנה|פרטי\s*הזמנה|שם\s*המוצר|כמות|סה["״]?כ|קוד|מספר|ברקוד|סכום|שווי|יתרה|טלפון|\d[\d\s./:\-₪]*$|LTE|5G|Wi-Fi)/i;
    const goodLines = lines.filter(l => l.length >= 3 && l.length <= 75 && !SKIP_LINE_RE.test(l) && (!code || !l.includes(code)));
    let title = '';
    if (!merchant && goodLines.length) {
      const nonClub = goodLines.find(l => !isClubPlatformName(l));
      if (nonClub) merchant = nonClub.slice(0, 48);
    }
    for (const l of goodLines) {
      if (merchant && l.toLowerCase() === merchant.toLowerCase()) continue;
      if (platform && l.toLowerCase() === platform.toLowerCase()) continue;
      if (STRICT_EXPIRY_RE.test(l) || NON_EXPIRY_DATE_RE.test(l)) continue;
      title = l.slice(0, 80);
      break;
    }

    return normalizeScannedVoucherJSON({
      merchant,
      platform,
      voucherKind,
      title,
      initialAmount,
      remainingAmount,
      paidAmount,
      code,
      purchaseOrIssueDate,
      expiryDate: expRes.expiryDate,
      relativeValidity: expRes.relativeLabel,
      rawText: cleanedBlock.slice(0, 1200)
    });
  };

  const VOUCHER_GEMINI_SCHEMA = {
    type: 'OBJECT',
    properties: {
      merchant: { type: 'STRING' },
      platform: { type: 'STRING' },
      voucherKind: { type: 'STRING', enum: ['monetary', 'item'] },
      title: { type: 'STRING' },
      initialAmount: { type: 'NUMBER' },
      remainingAmount: { type: 'NUMBER' },
      paidAmount: { type: 'NUMBER' },
      code: { type: 'STRING' },
      purchaseOrIssueDate: { type: 'STRING' },
      purchaseOrIssueRaw: { type: 'STRING' },
      expiryRaw: { type: 'STRING' },
      expiryDate: { type: 'STRING' },
      relativeValidity: { type: 'STRING' },
      notes: { type: 'STRING' }
    },
    required: ['merchant', 'voucherKind']
  };

  const buildVoucherVisionPrompt = () => `Extract Israeli voucher as 1 compact JSON (no markdown, omit empty fields, values in Hebrew):
Keys: merchant, platform, voucherKind("monetary"|"item"), title, initialAmount, remainingAmount, paidAmount, code, purchaseOrIssueDate("YYYY-MM-DD"), purchaseOrIssueRaw, expiryRaw, expiryDate("YYYY-MM-DD"), relativeValidity, notes(<=80ch).
Rules:
1. merchant: store/chain without "רשת". Put club/issuer (ביחד בשבילך, הייטקזון, חבר, בהצדעה, מקס, מועדון טוב) in platform; multi-brand (BuyMe, תו הזהב, Dream Card) only if no single store.
2. Dates (DD/MM/YYYY! 03/12/26=2026-12-03; MM/YYYY=month end): purchase/order/issue/SMS dates ("תאריך רכישה","הוזמן ב") go ONLY in purchaseOrIssueDate+Raw, NEVER expiryDate. Ignore "זמין למימוש", cancel ("ניתן לביטול עד"), start ("תקף מ-"). Ranges: end date only. Fill expiryDate ONLY if explicit expiry ("בתוקף עד","למימוש עד","תוקף:","Valid until"), else "". Put relative ("5 שנים מיום הרכישה") in relativeValidity.
3. Amounts: voucherKind="item" for product/meal/ticket/order-table -> initialAmount=0, cost in paidAmount. voucherKind="monetary" for giftcard/credit -> initialAmount=redeemable value, remainingAmount=balance, paidAmount=cost.
4. code: barcode/coupon digits (no spaces). Never invent unseen data.`;

  const buildVoucherPlainTextPrompt = () =>
    `תמלל שורה-אחר-שורה רק את הטקסט שעל השובר שבתמונה: שם העסק, שם המוצר/תיאור השובר, סכום/שווי, קוד או מספר מתחת לברקוד, תאריך רכישה ותאריך תוקף אם קיים. דלג על שעת הטלפון וכפתורי הדפדפן. החזר טקסט פשוט בלבד ללא JSON וללא הסברים.`;

  const normalizeScannedVoucherJSON = (raw = {}) => {
    if (!raw || typeof raw !== 'object') return null;
    const rawText = String(raw.rawText || raw.text || '').trim().slice(0, 1400);
    const platform = cleanVoucherTextNoise(raw.platform || raw.issuer || '').slice(0, 50);
    let merchant = cleanVoucherTextNoise(raw.merchant || raw.business || raw.store || raw.brand || '').slice(0, 60);
    let title = cleanVoucherTextNoise(raw.title || raw.description || '').slice(0, 90);

    // Strip leading "רשת " prefix and split promo suffixes when a known Israeli brand is inside merchant
    if (merchant) {
      merchant = merchant.replace(/^רשת\s+/, '').trim();
      const splitM = merchant.match(/^(.+?)\s*[-–—|:]\s*(.+)$/);
      if (splitM && isClubPlatformName(splitM[1]) && splitM[2].trim().length >= 2) {
        merchant = splitM[2].trim();
      } else if (splitM) {
        const knownLeft = rescueMerchantFromText(splitM[1]);
        if (knownLeft && !isClubPlatformName(knownLeft)) {
          merchant = knownLeft;
          if (!title && splitM[2].trim().length >= 3) title = splitM[2].trim().slice(0, 90);
        }
      }
    }

    // If AI put a consumer club in merchant while real store appears in title or rawText, promote the real store!
    if (isClubPlatformName(merchant)) {
      const fromTitle = rescueMerchantFromText(title);
      const fromRaw = rescueMerchantFromText(rawText);
      const better = fromTitle || fromRaw;
      if (better && !isClubPlatformName(better)) {
        merchant = better;
      } else if (title && !isClubPlatformName(title) && title.length <= 34) {
        merchant = title;
        title = '';
      }
    }
    if (!merchant) {
      merchant = rescueMerchantFromText(title) || rescueMerchantFromText(rawText) || platform;
    }
    if (merchant && title && merchant.toLowerCase() === title.toLowerCase()) title = '';

    const parseNum = (v) => {
      const n = parseFloat(String(v ?? '').replace(/,/g, '').replace(/[^\d.]/g, ''));
      return Number.isFinite(n) && n > 0 ? Math.round((n + Number.EPSILON) * 100) / 100 : 0;
    };
    const combinedText = `${merchant}\n${title}\n${rawText}`;
    let initialAmount = parseNum(raw.initialAmount ?? raw.amount ?? raw.value);
    let remainingAmount = parseNum(raw.remainingAmount ?? raw.balance);
    let paidAmount = parseNum(raw.paidAmount ?? raw.cost);

    const rawAmt = rawText ? rescueAmountFromRawText(rawText) : { valueAmount: 0, paidAmount: 0 };
    if (paidAmount === 0 && rawAmt.paidAmount > 0) paidAmount = rawAmt.paidAmount;

    const kindRaw = String(raw.voucherKind || raw.kind || '').trim().toLowerCase();
    const hasMonetaryCue = MONETARY_VOUCHER_RE.test(combinedText) || (remainingAmount > 0 && remainingAmount !== paidAmount);
    const hasOrderTableCue = /(שם\s*המוצר|כמות|ביטול\s*הזמנה|פרטי\s*הזמנה)/i.test(rawText) && /(סה["״]?כ|סך\s*הכל)/i.test(rawText);
    const isItemVoucher = kindRaw === 'item'
      || (!hasMonetaryCue && hasOrderTableCue)
      || (kindRaw !== 'monetary' && !hasMonetaryCue && ITEM_VOUCHER_RE.test(combinedText));

    if (isItemVoucher && !hasMonetaryCue) {
      // Product/experience voucher (e.g. box of donuts, breakfast, movie tickets): keep spendable balance at 0!
      if (paidAmount === 0 && initialAmount > 0) paidAmount = initialAmount;
      initialAmount = 0;
      remainingAmount = 0;
    } else {
      if (initialAmount === 0 && remainingAmount === 0 && rawAmt.valueAmount > 0) {
        initialAmount = rawAmt.valueAmount;
      }
      if (initialAmount > 0 && remainingAmount === 0) remainingAmount = initialAmount;
      if (remainingAmount > 0 && initialAmount === 0) initialAmount = remainingAmount;
      if (remainingAmount > initialAmount) initialAmount = remainingAmount;
    }
    const redeemedAmount = initialAmount > remainingAmount ? Math.round(((initialAmount - remainingAmount) + Number.EPSILON) * 100) / 100 : 0;

    // --- Strict Date Disambiguation + Relative Validity Calculation (v6.8.9) ---
    const { nonExpiryDates, purchaseOrIssueDate: rawPurchaseDate } = extractNonExpiryDatesFromRawText(rawText);
    const aiPurchaseDate = parseFlexibleIsraeliDate(raw.purchaseOrIssueRaw || '', false)
      || parseFlexibleIsraeliDate(raw.purchaseOrIssueDate || raw.purchaseDate || raw.issueDate || '', false);
    const purchaseDate = aiPurchaseDate || rawPurchaseDate;
    if (aiPurchaseDate) nonExpiryDates.add(aiPurchaseDate);

    const expiryRaw = cleanVoucherTextNoise(raw.expiryRaw || raw.validUntil || '');
    const rawExpIso = cleanVoucherTextNoise(raw.expiryDate || raw.expiry || '');
    const relativeValidity = cleanVoucherTextNoise(raw.relativeValidity || '');

    // Check explicit "no expiry"
    const explicitlyNoExpiry = NO_EXPIRY_RE.test(expiryRaw) || (NO_EXPIRY_RE.test(rawText) && !STRICT_EXPIRY_RE.test(rawText));

    let expiryDate = '';
    let calcFromRelativeLabel = '';
    if (!explicitlyNoExpiry) {
      const parsedFromRaw = extractExpiryDateFromClause(expiryRaw);
      const parsedFromIso = (!NON_EXPIRY_DATE_RE.test(expiryRaw) && !CANCEL_DEADLINE_RE.test(expiryRaw) && !START_ONLY_DATE_RE.test(expiryRaw))
        ? parseFlexibleIsraeliDate(rawExpIso)
        : '';
      const rawRescue = rescueExpiryFromRawText(rawText, purchaseDate, `${relativeValidity} ${expiryRaw}`.trim());

      // Check if an explicit expiry line in rawText actually confirms a date
      const explicitLineExp = rescueExpiryFromRawText(rawText, '', '').expiryDate;

      let candidate = parsedFromRaw || parsedFromIso || '';
      // Cross-check guard: NEVER accept a purchase/order/issue/cancel date as expiry unless an explicit expiry clause confirms it!
      if (candidate && nonExpiryDates.has(candidate) && candidate !== explicitLineExp) {
        candidate = '';
      }
      // If AI guessed a date equal to today/past when rawText has NO explicit expiry keyword and HAS a non-expiry date, reject it!
      if (candidate && !explicitLineExp && nonExpiryDates.size > 0 && !STRICT_EXPIRY_RE.test(expiryRaw)) {
        candidate = '';
      }

      if (candidate) {
        expiryDate = candidate;
      } else if (rawRescue.expiryDate) {
        expiryDate = rawRescue.expiryDate;
        if (rawRescue.fromRelative) calcFromRelativeLabel = rawRescue.relativeLabel;
      } else {
        // Fallback: relative validity phrase present even if no purchase date (keep expiry empty, surface in notes)
        const relOnly = parseRelativeValidityPeriod(`${relativeValidity} ${expiryRaw}`, false) || parseRelativeValidityPeriod(rawText, true);
        if (relOnly && purchaseDate) {
          const calcIso = addRelativeDurationToIso(purchaseDate, relOnly.amount, relOnly.unit);
          if (calcIso) {
            expiryDate = calcIso;
            calcFromRelativeLabel = relOnly.label;
          }
        }
      }
    }

    let code = cleanVoucherTextNoise(raw.code || raw.voucherCode || raw.barcode || '').replace(/\s+/g, '').slice(0, 80);
    if (code && isPhoneOrDateLike(code)) code = '';
    if (!code && rawText) {
      code = rescueCodeFromRawText(rawText);
    }

    let notes = cleanVoucherTextNoise(raw.notes || raw.terms || '').slice(0, 200);
    const appendNote = (chunk) => {
      if (!chunk) return;
      if (notes.toLowerCase().includes(chunk.toLowerCase())) return;
      notes = notes ? `${notes} • ${chunk}`.slice(0, 200) : chunk.slice(0, 200);
    };
    if (platform && merchant && !merchant.toLowerCase().includes(platform.toLowerCase()) && !notes.toLowerCase().includes(platform.toLowerCase())) {
      notes = notes ? `${platform} • ${notes}`.slice(0, 200) : `דרך ${platform}`;
    }
    if (isItemVoucher && paidAmount > 0 && !/(עלות|שילמת|₪)/.test(notes)) {
      appendNote(`עלות רכישה: ₪${paidAmount}`);
    }
    if (explicitlyNoExpiry && !/ללא תוקף/.test(notes)) {
      appendNote('ללא תוקף');
    }
    if (calcFromRelativeLabel && !/חושב מ/.test(notes)) {
      appendNote(`תוקף חושב (${calcFromRelativeLabel})`);
    }

    const hasAny = Boolean(merchant || title || initialAmount > 0 || paidAmount > 0 || code || expiryDate || notes || rawText);
    if (!hasAny) return null;
    return { merchant, title, initialAmount, remainingAmount, redeemedAmount, paidAmount, voucherKind: isItemVoucher ? 'item' : 'monetary', code, expiryDate, expiryRaw, notes, rawText };
  };

  // --- Live Vision Model Discovery, Sticky Fast Winner, Cooldown & Cold-Socket Guard (v6.8.9) ---
  const VCH_MODEL_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
  const VCH_COOLDOWN_MS = 15 * 60 * 1000;
  const vchKeyFingerprint = (key = '') => {
    const s = String(key || '').trim();
    let h = 5381;
    for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0;
    return `${s.slice(0, 3)}_${h.toString(36)}`;
  };
  const vchModelCacheKey = (provider, apiKey) => `ra_v689_vmodels_${provider}_${vchKeyFingerprint(apiKey)}`;
  const vchWinnerKey = (provider, apiKey) => `ra_v689_vwin_${provider}_${vchKeyFingerprint(apiKey)}`;
  const vchCooldownKey = (provider, apiKey) => `ra_v689_vcd_${provider}_${vchKeyFingerprint(apiKey)}`;

  const readVisionModelCache = (provider, apiKey) => {
    try {
      const obj = JSON.parse(localStorage.getItem(vchModelCacheKey(provider, apiKey)) || 'null');
      if (obj && Array.isArray(obj.models) && (Date.now() - (obj.ts || 0)) < VCH_MODEL_CACHE_TTL_MS) {
        return obj;
      }
    } catch {}
    return null;
  };
  const writeVisionModelCache = (provider, apiKey, models, extra = {}) => {
    try {
      localStorage.setItem(vchModelCacheKey(provider, apiKey), JSON.stringify({
        ts: Date.now(),
        models: Array.isArray(models) ? models.slice(0, 16) : [],
        ...extra
      }));
    } catch {}
  };

  const readStickyVisionWinner = (provider, apiKey) => {
    try {
      const obj = JSON.parse(localStorage.getItem(vchWinnerKey(provider, apiKey)) || 'null');
      if (obj && obj.model && (Date.now() - (obj.ts || 0)) < VCH_MODEL_CACHE_TTL_MS) return String(obj.model);
    } catch {}
    return '';
  };
  const saveStickyVisionWinner = (provider, apiKey, model) => {
    if (!model) return;
    try { localStorage.setItem(vchWinnerKey(provider, apiKey), JSON.stringify({ model, ts: Date.now() })); } catch {}
  };

  const readVisionCooldownMap = (provider, apiKey) => {
    try {
      const raw = JSON.parse(localStorage.getItem(vchCooldownKey(provider, apiKey)) || 'null');
      if (!raw || typeof raw !== 'object') return {};
      const now = Date.now();
      const out = {};
      for (const [m, until] of Object.entries(raw)) {
        if (Number(until) > now) out[m] = Number(until);
      }
      return out;
    } catch { return {}; }
  };
  const markVisionModelCooldown = (provider, apiKey, model, ms = VCH_COOLDOWN_MS) => {
    if (!model) return;
    try {
      const map = readVisionCooldownMap(provider, apiKey);
      map[model] = Date.now() + ms;
      localStorage.setItem(vchCooldownKey(provider, apiKey), JSON.stringify(map));
    } catch {}
  };

  // Fast-First scoring for initial scan (flash-lite first = 2-3x faster + higher free RPM);
  // Strong-First scoring when user manually clicks "סרוק שוב (HD)"
  const scoreGeminiVisionModel = (id = '', preferStrong = false) => {
    const c = String(id || '').replace(/^models\//, '').trim().toLowerCase();
    if (!c || c === 'auto' || !c.startsWith('gemini-')) return -1;
    if (/(gemma-|embedding|imagen|veo|tts|audio|live|aqa|bison|gecko|learnlm|robotics|computer-use|deep-research|nano-banana|gemini-1\.0|gemini-1\.5|vision-pro)/i.test(c)) return -1;
    if (preferStrong) {
      if (c === 'gemini-2.5-flash') return 100;
      if (/^gemini-2\.5-flash-(preview|00)/.test(c)) return 96;
      if (/^gemini-3(\.\d+)?-flash/.test(c) && !c.includes('lite')) return 94;
      if (c === 'gemini-flash-latest') return 90;
      if (/^gemini-2\.5-flash-lite/.test(c)) return 85;
      if (/^gemini-3(\.\d+)?-flash-lite/.test(c)) return 83;
      if (/^gemini-(2\.5|3(\.\d+)?)-pro/.test(c) || c === 'gemini-pro-latest') return 78;
      if (c === 'gemini-2.0-flash' || c === 'gemini-2.0-flash-001') return 68;
      if (/^gemini-2\.0-flash-lite/.test(c)) return 58;
      if (c.includes('flash')) return 48;
      return 25;
    }
    if (c === 'gemini-2.5-flash-lite') return 100;
    if (/^gemini-2\.5-flash-lite/.test(c)) return 96;
    if (/^gemini-3(\.\d+)?-flash-lite/.test(c)) return 94;
    if (c === 'gemini-2.5-flash') return 90;
    if (/^gemini-2\.5-flash-(preview|00)/.test(c)) return 86;
    if (c === 'gemini-flash-latest') return 84;
    if (/^gemini-3(\.\d+)?-flash/.test(c)) return 80;
    if (/^gemini-2\.0-flash-lite/.test(c)) return 74;
    if (c === 'gemini-2.0-flash' || c === 'gemini-2.0-flash-001') return 68;
    if (/^gemini-(2\.5|3(\.\d+)?)-pro/.test(c) || c === 'gemini-pro-latest') return 55;
    if (c.includes('flash')) return 48;
    return 25;
  };

  let _vchGeminiDiscInFlight = null;
  const discoverGeminiVisionModels = async (apiKey, forceRefresh = false) => {
    if (!forceRefresh) {
      const cached = readVisionModelCache('gemini', apiKey);
      if (cached && cached.models.length) {
        return { models: cached.models, fromCache: true, liveOk: true };
      }
      if (_vchGeminiDiscInFlight) return _vchGeminiDiscInFlight;
    }
    const job = (async () => {
      try {
        const res = await fetchWithTimeout(
          `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}&pageSize=100`,
          { method: 'GET' },
          5500
        );
        if (!res.ok) {
          let detail = '';
          try { detail = (await res.json())?.error?.message || ''; } catch {}
          if (res.status === 401 || res.status === 403) {
            const authErr = new Error(detail || `HTTP ${res.status}`);
            authErr.status = res.status;
            throw authErr;
          }
          throw new Error(detail || `HTTP ${res.status}`);
        }
        const data = await res.json();
        const rawModels = Array.isArray(data?.models) ? data.models : [];
        const ranked = rawModels
          .filter(m => Array.isArray(m?.supportedGenerationMethods) && m.supportedGenerationMethods.includes('generateContent'))
          .map(m => String(m?.name || '').replace(/^models\//, '').trim())
          .map(id => ({ id, score: scoreGeminiVisionModel(id, false) }))
          .filter(x => x.score > 0)
          .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
        const unique = [...new Set(ranked.map(x => x.id))];
        if (unique.length) {
          writeVisionModelCache('gemini', apiKey, unique);
          return { models: unique, fromCache: false, liveOk: true };
        }
      } catch (err) {
        if (err?.status === 401 || err?.status === 403) throw err;
      }
      // Fast modern fallback ONLY if discovery network call failed (never includes dead gemini-1.5!)
      const stored = (GeminiAIEngine.loadStoredModels?.() || [])
        .map(x => String(x?.id || '').replace(/^models\//, '').trim())
        .filter(id => scoreGeminiVisionModel(id, false) > 0);
      const seed = ['gemini-2.5-flash-lite', 'gemini-2.5-flash', 'gemini-flash-latest', 'gemini-2.0-flash'];
      const merged = [...new Set([...seed, ...stored])].sort((a, b) => scoreGeminiVisionModel(b, false) - scoreGeminiVisionModel(a, false));
      return { models: merged, fromCache: false, liveOk: false };
    })();
    if (!forceRefresh) {
      _vchGeminiDiscInFlight = job;
      job.finally(() => { if (_vchGeminiDiscInFlight === job) _vchGeminiDiscInFlight = null; });
    }
    return job;
  };

  const scoreGroqVisionModel = (id = '') => {
    const c = String(id || '').trim().toLowerCase();
    if (!c) return -1;
    if (/(whisper|tts|playai|guard|embed|distil|orpheus|compound|allam|deepseek|qwq)/i.test(c)) return -1;
    if (!/(llama-4-(scout|maverick)|vision|llava|pixtral|qwen.*vl|gemma-3|multimodal)/i.test(c)) return -1;
    if (c.includes('llama-4-scout')) return 100;
    if (c.includes('llama-4-maverick')) return 94;
    if (c.includes('qwen') && c.includes('vl')) return 86;
    if (c.includes('pixtral') || c.includes('vision') || c.includes('multimodal')) return 78;
    return 70;
  };

  let _vchGroqDiscInFlight = null;
  const discoverGroqVisionModels = async (apiKey, forceRefresh = false) => {
    if (!forceRefresh) {
      const cached = readVisionModelCache('groq', apiKey);
      if (cached) {
        return { models: cached.models, fromCache: true, liveOk: true, noVisionModels: cached.models.length === 0 };
      }
      if (_vchGroqDiscInFlight) return _vchGroqDiscInFlight;
    }
    const job = (async () => {
      try {
        const res = await fetchWithTimeout(
          'https://api.groq.com/openai/v1/models',
          { method: 'GET', headers: { Authorization: `Bearer ${apiKey}` } },
          5500
        );
        if (!res.ok) {
          let detail = '';
          try { const ej = await res.json(); detail = ej?.error?.message || ej?.message || ''; } catch {}
          if (res.status === 401 || res.status === 403) {
            const authErr = new Error(detail || `HTTP ${res.status}`);
            authErr.status = res.status;
            throw authErr;
          }
          throw new Error(detail || `HTTP ${res.status}`);
        }
        const data = await res.json();
        const rawModels = Array.isArray(data?.data) ? data.data : [];
        const ranked = rawModels
          .filter(m => m && m.active !== false && m.id)
          .map(m => ({ id: String(m.id).trim(), score: scoreGroqVisionModel(m.id) }))
          .filter(x => x.score > 0)
          .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
        const unique = [...new Set(ranked.map(x => x.id))];
        writeVisionModelCache('groq', apiKey, unique);
        return { models: unique, fromCache: false, liveOk: true, noVisionModels: unique.length === 0 };
      } catch (err) {
        if (err?.status === 401 || err?.status === 403) throw err;
      }
      return {
        models: ['meta-llama/llama-4-scout-17b-16e-instruct', 'meta-llama/llama-4-maverick-17b-16e-instruct'],
        fromCache: false,
        liveOk: false,
        noVisionModels: false
      };
    })();
    if (!forceRefresh) {
      _vchGroqDiscInFlight = job;
      job.finally(() => { if (_vchGroqDiscInFlight === job) _vchGroqDiscInFlight = null; });
    }
    return job;
  };

  // Silent Pre-Warming while user browses iOS Photo Library (zero extra quota, 100% free metadata GET)
  const prewarmVoucherVision = () => {
    try {
      const keys = getAllSavedAIKeys();
      if (keys.gemini && !readVisionModelCache('gemini', keys.gemini)) {
        discoverGeminiVisionModels(keys.gemini, false).catch(() => {});
      } else if (!keys.gemini && keys.groq && !readVisionModelCache('groq', keys.groq)) {
        discoverGroqVisionModels(keys.groq, false).catch(() => {});
      }
    } catch {}
  };

  const shortVisionModelName = (id = '') =>
    String(id || '')
      .replace(/^models\//, '')
      .replace(/^meta-llama\//i, '')
      .replace(/^google\//i, '')
      .replace(/-17b-16e-instruct/i, '')
      .slice(0, 32);

  const parseModelTextToVoucher = (txt = '') => {
    const cleanTxt = String(txt || '').trim().replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
    if (!cleanTxt) return null;
    const direct = GeminiAIEngine.extractJSON(cleanTxt);
    if (direct) {
      const norm = normalizeScannedVoucherJSON(direct);
      if (norm) return norm;
    }
    const salvaged = salvagePartialVoucherJSON(cleanTxt);
    if (salvaged) {
      const norm = normalizeScannedVoucherJSON(salvaged);
      if (norm) return norm;
    }
    if (cleanTxt.length >= 6) {
      return parseVoucherFromFreeText(cleanTxt);
    }
    return null;
  };

  const formatShortScanErr = (err) => {
    if (!err) return 'err';
    if (err.name === 'AbortError' || /abort|timeout/i.test(String(err.message || ''))) return 'timeout';
    if (err.status) return `HTTP ${err.status}`;
    return String(err.message || 'err').replace(/\s+/g, ' ').slice(0, 40);
  };

  // iOS Safari Photo-Picker Resume Guard: silently retries ONCE after 280ms on fast cold-socket TypeError
  const fetchVisionResilient = async (url, options, timeoutMs) => {
    const t0 = Date.now();
    try {
      return await fetchWithTimeout(url, options, timeoutMs);
    } catch (err) {
      const elapsed = Date.now() - t0;
      const isColdNetDrop = err && err.name !== 'AbortError' && elapsed < 2600 &&
        (err instanceof TypeError || /load failed|failed to fetch|network/i.test(String(err.message || '')));
      if (!isColdNetDrop) throw err;
      await new Promise(r => setTimeout(r, 280));
      return await fetchWithTimeout(url, options, timeoutMs);
    }
  };

  const callGeminiVisionVoucher = async (apiKey, dataUrl, prompt, opts = {}) => {
    const m = String(dataUrl || '').match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
    if (!m) throw new Error('bad_image');
    const mimeType = m[1], base64Data = m[2];
    const preferStrong = Boolean(opts.preferStrong);
    const reqTimeoutMs = preferStrong ? 14000 : 9500;

    const disc = await discoverGeminiVisionModels(apiKey, Boolean(opts.forceRefresh));
    const cooldowns = readVisionCooldownMap('gemini', apiKey);
    const stickyWin = !preferStrong ? readStickyVisionWinner('gemini', apiKey) : '';

    const rankedAll = [...disc.models].sort((a, b) => scoreGeminiVisionModel(b, preferStrong) - scoreGeminiVisionModel(a, preferStrong));
    const healthy = [];
    const cooled = [];
    const seen = new Set();
    const pushModel = (id) => {
      const c = String(id || '').replace(/^models\//, '').trim();
      if (!c || seen.has(c) || scoreGeminiVisionModel(c, preferStrong) <= 0 || GeminiAIEngine.isZeroQuota(c, apiKey)) return;
      seen.add(c);
      if (cooldowns[c]) cooled.push(c);
      else healthy.push(c);
    };
    if (stickyWin && !cooldowns[stickyWin] && rankedAll.includes(stickyWin)) pushModel(stickyWin);
    rankedAll.forEach(pushModel);
    const queue = [...healthy, ...cooled];
    if (!queue.length && rankedAll.length) {
      rankedAll.slice(0, 2).forEach(c => { if (!queue.includes(c)) queue.push(c); });
    }
    if (!queue.length) throw new Error('no active Gemini models');

    const tried = new Set();
    let refreshedOn404 = !disc.fromCache;
    let firstReachableModel = '';
    const attemptLogs = [];

    const executeGeminiReq = async (model, textPrompt, useSchema, useJsonMime, thinkMode) => {
      const genCfg = { temperature: 0.05, maxOutputTokens: useJsonMime ? 560 : 700 };
      if (useJsonMime) genCfg.responseMimeType = 'application/json';
      if (useJsonMime && useSchema) genCfg.responseSchema = VOUCHER_GEMINI_SCHEMA;
      if (thinkMode === 'budget0' && /^gemini-(2\.5|3)/i.test(model)) {
        genCfg.thinkingConfig = { thinkingBudget: 0 };
      } else if (thinkMode === 'minimal' && /^gemini-3/i.test(model)) {
        genCfg.thinkingConfig = { thinkingLevel: 'minimal' };
      }
      const res = await fetchVisionResilient(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{
              role: 'user',
              parts: [
                { inline_data: { mime_type: mimeType, data: base64Data } },
                { text: textPrompt }
              ]
            }],
            generationConfig: genCfg
          })
        },
        reqTimeoutMs
      );
      if (!res.ok) {
        let detail = '';
        try { detail = (await res.json())?.error?.message || ''; } catch {}
        if (res.status === 400 && thinkMode === 'budget0' && /(thinking|unknown name|budget)/i.test(detail)) {
          const nextThink = /^gemini-3/i.test(model) ? 'minimal' : 'none';
          return await executeGeminiReq(model, textPrompt, useSchema, useJsonMime, nextThink);
        }
        if (res.status === 400 && thinkMode === 'minimal' && /(thinking|unknown name|level)/i.test(detail)) {
          return await executeGeminiReq(model, textPrompt, useSchema, useJsonMime, 'none');
        }
        if (res.status === 400 && useSchema && /(schema|responseSchema|enum)/i.test(detail)) {
          return await executeGeminiReq(model, textPrompt, false, useJsonMime, thinkMode);
        }
        if (res.status === 400 && useJsonMime) {
          return await executeGeminiReq(model, textPrompt, false, false, thinkMode);
        }
        const err = new Error(detail || `HTTP ${res.status}`);
        err.status = res.status;
        if (res.status === 429 && /limit:\s*0\b/i.test(detail)) GeminiAIEngine.markZeroQuota(model, apiKey);
        throw err;
      }
      const data = await res.json();
      const parts = (data?.candidates?.[0]?.content?.parts || []).filter(p => p && !p.thought && typeof p.text === 'string');
      return parts.map(p => p.text).join('\n').trim();
    };

    for (let attempt = 0; attempt < 4 && queue.length; attempt++) {
      const model = queue.shift();
      if (tried.has(model)) continue;
      tried.add(model);
      try {
        const txt = await executeGeminiReq(model, prompt, true, true, 'budget0');
        if (!firstReachableModel) firstReachableModel = model;
        const clean = parseModelTextToVoucher(txt);
        if (clean) {
          if (!preferStrong) saveStickyVisionWinner('gemini', apiKey, model);
          return { data: clean, providerLabel: 'Gemini', modelUsed: model, attemptLogs };
        }
        attemptLogs.push(`${shortVisionModelName(model)}: empty`);
      } catch (err) {
        const shortErr = formatShortScanErr(err);
        attemptLogs.push(`${shortVisionModelName(model)}: ${shortErr}`);
        if (err.status === 401 || err.status === 403) {
          err.attemptLogs = attemptLogs;
          throw err;
        }
        if (err.status === 429 || err.status === 503 || shortErr === 'timeout') {
          markVisionModelCooldown('gemini', apiKey, model);
        }
        if (err.status === 404 && !refreshedOn404) {
          refreshedOn404 = true;
          const fresh = await discoverGeminiVisionModels(apiKey, true);
          fresh.models.forEach(id => {
            const c = String(id || '').replace(/^models\//, '').trim();
            if (c && !tried.has(c) && !queue.includes(c)) queue.push(c);
          });
        }
      }
    }

    // Automatic Plain-Text OCR Fallback ONLY on the first reachable Gemini model if JSON parsing failed
    if (firstReachableModel) {
      try {
        const plainTxt = await executeGeminiReq(firstReachableModel, buildVoucherPlainTextPrompt(), false, false, 'budget0');
        const cleanPlain = parseVoucherFromFreeText(plainTxt);
        if (cleanPlain) {
          attemptLogs.push(`${shortVisionModelName(firstReachableModel)}: plain-OCR ok`);
          return { data: cleanPlain, providerLabel: 'Gemini (OCR)', modelUsed: firstReachableModel, attemptLogs };
        }
      } catch (err) {
        attemptLogs.push(`${shortVisionModelName(firstReachableModel)}(plain): ${formatShortScanErr(err)}`);
      }
    }

    const outErr = new Error(attemptLogs.join(', ') || 'Gemini Vision failed');
    outErr.attemptLogs = attemptLogs;
    throw outErr;
  };

  const callOpenAICompatVisionVoucher = async (provider, apiKey, dataUrl, prompt, opts = {}) => {
    const cfg = AI_PROVIDERS[provider];
    if (!cfg?.endpoint) throw new Error('no_endpoint');
    const reqTimeoutMs = opts.preferStrong ? 14000 : 10000;

    let models = [];
    let refreshedOn404 = true;
    if (provider === 'groq') {
      const disc = await discoverGroqVisionModels(apiKey, Boolean(opts.forceRefresh));
      if (disc.noVisionModels) {
        const err = new Error('no active vision models');
        err.attemptLogs = ['groq: no active vision models'];
        throw err;
      }
      models = [...disc.models];
      refreshedOn404 = !disc.fromCache;
    } else {
      models = [
        'google/gemini-2.5-flash:free',
        'google/gemini-2.0-flash-exp:free',
        'meta-llama/llama-4-scout:free',
        'qwen/qwen2.5-vl-72b-instruct:free',
        'openrouter/free'
      ];
    }

    const cooldowns = readVisionCooldownMap(provider, apiKey);
    const stickyWin = readStickyVisionWinner(provider, apiKey);
    const healthy = [], cooled = [], seen = new Set();
    const pushM = (id) => {
      if (!id || seen.has(id)) return;
      seen.add(id);
      if (cooldowns[id]) cooled.push(id);
      else healthy.push(id);
    };
    if (stickyWin && !cooldowns[stickyWin] && models.includes(stickyWin)) pushM(stickyWin);
    models.forEach(pushM);
    const queue = [...healthy, ...cooled];

    const tried = new Set();
    const attemptLogs = [];
    let firstReachableModel = '';

    const executeCompatReq = async (model, textPrompt, useJsonFmt) => {
      const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` };
      if (provider === 'openrouter') {
        headers['HTTP-Referer'] = window.location.origin || 'https://tabakman2-rgb.github.io';
        headers['X-Title'] = 'Pulse Duo';
      }
      const body = {
        model,
        temperature: 0.05,
        max_tokens: 560,
        messages: [{
          role: 'user',
          content: [
            { type: 'text', text: textPrompt },
            { type: 'image_url', image_url: { url: dataUrl } }
          ]
        }]
      };
      if (useJsonFmt) body.response_format = { type: 'json_object' };
      const res = await fetchVisionResilient(cfg.endpoint, { method: 'POST', headers, body: JSON.stringify(body) }, reqTimeoutMs);
      if (!res.ok) {
        let detail = '';
        try { const ej = await res.json(); detail = ej?.error?.message || ej?.message || ''; } catch {}
        if (res.status === 400 && useJsonFmt) {
          return await executeCompatReq(model, textPrompt, false);
        }
        const err = new Error(detail || `HTTP ${res.status}`);
        err.status = res.status;
        throw err;
      }
      const data = await res.json();
      return String(data?.choices?.[0]?.message?.content || '').trim();
    };

    for (let attempt = 0; attempt < 4 && queue.length; attempt++) {
      const model = queue.shift();
      if (!model || tried.has(model)) continue;
      tried.add(model);
      try {
        const txt = await executeCompatReq(model, prompt, true);
        if (!firstReachableModel) firstReachableModel = model;
        const clean = parseModelTextToVoucher(txt);
        if (clean) {
          saveStickyVisionWinner(provider, apiKey, model);
          return { data: clean, providerLabel: cfg.name, modelUsed: model, attemptLogs };
        }
        attemptLogs.push(`${shortVisionModelName(model)}: empty`);
      } catch (err) {
        const shortErr = formatShortScanErr(err);
        attemptLogs.push(`${shortVisionModelName(model)}: ${shortErr}`);
        if (err.status === 401 || err.status === 403) {
          err.attemptLogs = attemptLogs;
          throw err;
        }
        if (err.status === 429 || err.status === 503 || shortErr === 'timeout') {
          markVisionModelCooldown(provider, apiKey, model);
        }
        if (provider === 'groq' && err.status === 404 && !refreshedOn404) {
          refreshedOn404 = true;
          const fresh = await discoverGroqVisionModels(apiKey, true);
          fresh.models.forEach(m => { if (!tried.has(m) && !queue.includes(m)) queue.push(m); });
        }
      }
    }

    if (firstReachableModel) {
      try {
        const plainTxt = await executeCompatReq(firstReachableModel, buildVoucherPlainTextPrompt(), false);
        const cleanPlain = parseVoucherFromFreeText(plainTxt);
        if (cleanPlain) {
          attemptLogs.push(`${shortVisionModelName(firstReachableModel)}: plain-OCR ok`);
          return { data: cleanPlain, providerLabel: `${cfg.name} (OCR)`, modelUsed: firstReachableModel, attemptLogs };
        }
      } catch (err) {
        attemptLogs.push(`${shortVisionModelName(firstReachableModel)}(plain): ${formatShortScanErr(err)}`);
      }
    }

    const outErr = new Error(attemptLogs.join(', ') || `${cfg.name} Vision failed`);
    outErr.attemptLogs = attemptLogs;
    throw outErr;
  };

  // Strict Sequential Quota-Saving Vision Routing: Gemini Fast-First -> Groq Fallback -> OpenRouter
  const scanVoucherImageWithAI = async (dataUrl, opts = {}) => {
    const keys = getAllSavedAIKeys();
    const order = [];
    if (keys.gemini) order.push({ provider: 'gemini', key: keys.gemini });
    if (keys.groq) order.push({ provider: 'groq', key: keys.groq });
    if (keys.openrouter) order.push({ provider: 'openrouter', key: keys.openrouter });
    if (!order.length) return { status: 'no_key', data: null, providerLabel: '', modelUsed: '', fallbackNote: '', durationMs: 0 };

    const tStart = Date.now();
    const prompt = buildVoucherVisionPrompt();
    const failedNotes = [];
    for (const item of order) {
      try {
        const res = item.provider === 'gemini'
          ? await callGeminiVisionVoucher(item.key, dataUrl, prompt, opts)
          : await callOpenAICompatVisionVoucher(item.provider, item.key, dataUrl, prompt, opts);
        if (res?.data) {
          const allNotes = [...failedNotes, ...(res.attemptLogs || [])].filter(Boolean);
          return {
            status: 'ok',
            data: res.data,
            providerLabel: res.providerLabel,
            modelUsed: res.modelUsed || '',
            fallbackNote: allNotes.join(' | '),
            durationMs: Date.now() - tStart
          };
        }
        failedNotes.push(`${item.provider}: empty`);
      } catch (err) {
        if (Array.isArray(err?.attemptLogs) && err.attemptLogs.length) {
          failedNotes.push(`${item.provider}[${err.attemptLogs.slice(0, 4).join(', ')}]`);
        } else {
          failedNotes.push(`${item.provider}: ${formatShortScanErr(err)}`);
        }
      }
    }
    const errSummary = failedNotes.join(' | ') || 'שגיאת סריקה';
    return {
      status: 'error',
      data: null,
      error: errSummary,
      providerLabel: '',
      modelUsed: '',
      fallbackNote: errSummary,
      durationMs: Date.now() - tStart
    };
  };

  // In-memory LRU map + Cache API + Firebase sibling `/_media` store
  const mediaMemCache = new Map();
  const loadPendingMediaSet = () => {
    try {
      const arr = JSON.parse(localStorage.getItem(PENDING_MEDIA_LS_KEY) || '[]');
      return new Set(Array.isArray(arr) ? arr.filter(Boolean) : []);
    } catch { return new Set(); }
  };
  const savePendingMediaSet = (set) => {
    try { localStorage.setItem(PENDING_MEDIA_LS_KEY, JSON.stringify(Array.from(set))); } catch {}
  };

  const getMediaBaseUrl = () => (app.cloud && app.cloud.base) ? `${app.cloud.base}_media` : '';
  const mediaCacheKey = (imageId) => `https://pulse-duo.local/media/${encodeURIComponent(imageId)}`;

  const putMediaLocalCache = async (imageId, dataUrl) => {
    if (!imageId || !dataUrl) return;
    mediaMemCache.set(imageId, dataUrl);
    if ('caches' in window) {
      try {
        const c = await caches.open(MEDIA_CACHE_NAME);
        await c.put(mediaCacheKey(imageId), new Response(dataUrl, { headers: { 'Content-Type': 'text/plain; charset=utf-8' } }));
      } catch {}
    }
  };

  const getMediaLocalCache = async (imageId) => {
    if (!imageId) return '';
    if (mediaMemCache.has(imageId)) return mediaMemCache.get(imageId);
    if ('caches' in window) {
      try {
        const c = await caches.open(MEDIA_CACHE_NAME);
        const res = await c.match(mediaCacheKey(imageId));
        if (res) {
          const txt = await res.text();
          if (txt && txt.startsWith('data:image/')) {
            mediaMemCache.set(imageId, txt);
            return txt;
          }
        }
      } catch {}
    }
    return '';
  };

  const removeMediaLocalCache = async (imageId) => {
    if (!imageId) return;
    mediaMemCache.delete(imageId);
    const pset = loadPendingMediaSet();
    if (pset.delete(imageId)) savePendingMediaSet(pset);
    if ('caches' in window) {
      try {
        const c = await caches.open(MEDIA_CACHE_NAME);
        await c.delete(mediaCacheKey(imageId));
      } catch {}
    }
  };

  const uploadMediaToCloud = async (imageId, dataUrl) => {
    const mBase = getMediaBaseUrl();
    if (!mBase || !imageId || !dataUrl) return { ok: false, auth: false };
    try {
      const res = await fetchWithTimeout(`${mBase}/${encodeURIComponent(imageId)}.json`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dataUrl, updatedAt: new Date().toISOString() })
      }, 15000);
      if (res.status === 401 || res.status === 403) {
        app._vchMediaAuthBlocked = true;
        const pset = loadPendingMediaSet();
        pset.add(imageId);
        savePendingMediaSet(pset);
        return { ok: false, auth: true };
      }
      if (!res.ok) throw new Error(res.status);
      app._vchMediaAuthBlocked = false;
      const pset = loadPendingMediaSet();
      if (pset.delete(imageId)) savePendingMediaSet(pset);
      return { ok: true, auth: false };
    } catch {
      const pset = loadPendingMediaSet();
      pset.add(imageId);
      savePendingMediaSet(pset);
      return { ok: false, auth: false };
    }
  };

  const loadVoucherImage = async (imageId) => {
    if (!imageId) return { dataUrl: '', error: '' };
    const local = await getMediaLocalCache(imageId);
    if (local) return { dataUrl: local, error: '' };
    const mBase = getMediaBaseUrl();
    if (!mBase) return { dataUrl: '', error: 'לא מחובר לענן Firebase' };
    try {
      const res = await fetchWithTimeout(`${mBase}/${encodeURIComponent(imageId)}.json`, {}, 12000);
      if (res.status === 401 || res.status === 403) {
        app._vchMediaAuthBlocked = true;
        return { dataUrl: '', error: 'auth' };
      }
      if (!res.ok) return { dataUrl: '', error: `HTTP ${res.status}` };
      const data = await res.json();
      const url = typeof data === 'string' ? data : (data?.dataUrl || '');
      if (!url || !url.startsWith('data:image/')) return { dataUrl: '', error: 'not_found' };
      await putMediaLocalCache(imageId, url);
      return { dataUrl: url, error: '' };
    } catch {
      return { dataUrl: '', error: 'offline' };
    }
  };

  const deleteVoucherMedia = async (imageId) => {
    if (!imageId) return;
    await removeMediaLocalCache(imageId);
    const mBase = getMediaBaseUrl();
    if (!mBase) return;
    try {
      await fetchWithTimeout(`${mBase}/${encodeURIComponent(imageId)}.json`, { method: 'DELETE' }, 8000);
    } catch {}
  };

  const getUsedVoucherDaysLeft = (v) => {
    if (!v || !v.used) return VOUCHER_ARCHIVE_RETENTION_DAYS;
    const ts = Date.parse(v.usedAt || v.updatedAt || v.createdAt || '');
    if (!Number.isFinite(ts) || ts <= 0) return VOUCHER_ARCHIVE_RETENTION_DAYS;
    const elapsedDays = Math.floor((Date.now() - ts) / 86400000);
    return Math.max(0, VOUCHER_ARCHIVE_RETENTION_DAYS - elapsedDays);
  };

  let lastVoucherPruneTs = 0;
  const pruneExpiredUsedVouchers = (force = false) => {
    const now = Date.now();
    if (!force && (now - lastVoucherPruneTs) < 3600000) return 0;
    lastVoucherPruneTs = now;
    const cutoffMs = VOUCHER_ARCHIVE_RETENTION_DAYS * 86400000;
    const expired = Object.values(app.vouchersMap || {}).filter(v => {
      if (!v || !v.used) return false;
      const ts = Date.parse(v.usedAt || v.updatedAt || v.createdAt || '');
      return Number.isFinite(ts) && ts > 0 && (now - ts) >= cutoffMs;
    });
    if (!expired.length) return 0;
    for (const v of expired) {
      delete app.vouchersMap[v.id];
      app.cloud.atomicWrite('vouchers', v.id, null);
      if (v.imageId) deleteVoucherMedia(v.imageId);
    }
    app.logAudit('ניקוי אוטומטי ארכיון שוברים', `${expired.length} שוברים (>${VOUCHER_ARCHIVE_RETENTION_DAYS} יום)`);
    app.saveLocal('vouchers', 'audit');
    if (app.tab === 'vouchers') app.renderMainPreservingFocus();
    return expired.length;
  };

  // Run automatic 30-day archive cleanup after cloud hydration (force=true so freshly synced records are never skipped)
  const prevHydrateForPrune = Proto.hydrateFromCloudRoot;
  Proto.hydrateFromCloudRoot = function (...args) {
    const out = prevHydrateForPrune.apply(this, args);
    setTimeout(() => pruneExpiredUsedVouchers(true), 1200);
    return out;
  };

  const flushPendingVoucherMedia = async (silent = true) => {
    const pset = loadPendingMediaSet();
    if (!pset.size || !getMediaBaseUrl()) return 0;
    let synced = 0;
    for (const imgId of Array.from(pset)) {
      const dataUrl = await getMediaLocalCache(imgId);
      if (!dataUrl) {
        pset.delete(imgId);
        savePendingMediaSet(pset);
        continue;
      }
      const r = await uploadMediaToCloud(imgId, dataUrl);
      if (r.ok) synced++;
      else if (r.auth) break;
    }
    if (!silent && synced > 0) {
      app.toast(`☁️ ${synced} צילומי מסך של שוברים סונכרנו לענן!`, 'emerald');
    }
    if (synced > 0 && app.tab === 'vouchers') app.renderMainPreservingFocus();
    return synced;
  };

  const origConnectForMedia = CloudSyncEngine.prototype.connect;
  CloudSyncEngine.prototype.connect = async function (...args) {
    const out = await origConnectForMedia.apply(this, args);
    if (this.app.cloudStatus === 'online') {
      flushPendingVoucherMedia(true).catch(() => {});
    }
    return out;
  };

  const detectBrightCardCrop = (img, origW, origH) => {
    let c = null;
    try {
      const sampleMax = 144;
      const sc = Math.min(1, sampleMax / Math.max(origW, origH));
      const sw = Math.max(16, Math.round(origW * sc));
      const sh = Math.max(16, Math.round(origH * sc));
      c = document.createElement('canvas');
      c.width = sw;
      c.height = sh;
      const ctx = c.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(img, 0, 0, sw, sh);
      const { data } = ctx.getImageData(0, 0, sw, sh);

      // Ignore top 7% / bottom 10% phone chrome when analyzing modal backdrop
      const yStart = Math.floor(sh * 0.07);
      const yEnd = Math.ceil(sh * 0.90);
      const isBright = new Uint8Array(sw * sh);
      let borderSum = 0, borderCnt = 0;

      for (let y = yStart; y < yEnd; y++) {
        for (let x = 0; x < sw; x++) {
          const idx = (y * sw + x) * 4;
          const r = data[idx], g = data[idx + 1], b = data[idx + 2];
          const luma = 0.299 * r + 0.587 * g + 0.114 * b;
          const spread = Math.max(r, g, b) - Math.min(r, g, b);
          if (luma >= 210 && spread <= 55) isBright[y * sw + x] = 1;
          if (x < Math.max(3, Math.floor(sw * 0.06)) || x >= sw - Math.max(3, Math.floor(sw * 0.06))) {
            borderSum += luma;
            borderCnt++;
          }
        }
      }
      // Require a dimmed/darker backdrop around the bright card
      const borderAvg = borderCnt ? (borderSum / borderCnt) : 255;
      if (borderAvg > 188) return null;

      const rowBright = new Int32Array(sh);
      const colBright = new Int32Array(sw);
      for (let y = yStart; y < yEnd; y++) {
        for (let x = 0; x < sw; x++) {
          if (isBright[y * sw + x]) {
            rowBright[y]++;
            colBright[x]++;
          }
        }
      }
      const minRowPx = Math.max(6, Math.floor(sw * 0.22));
      const minColPx = Math.max(6, Math.floor((yEnd - yStart) * 0.14));
      let minY = -1, maxY = -1, minX = -1, maxX = -1;
      for (let y = yStart; y < yEnd; y++) {
        if (rowBright[y] >= minRowPx) {
          if (minY === -1) minY = y;
          maxY = y;
        }
      }
      for (let x = 0; x < sw; x++) {
        if (colBright[x] >= minColPx) {
          if (minX === -1) minX = x;
          maxX = x;
        }
      }
      if (minX === -1 || minY === -1 || maxX <= minX || maxY <= minY) return null;

      const areaRatio = ((maxX - minX) * (maxY - minY)) / (sw * sh);
      if (areaRatio < 0.08 || areaRatio > 0.78) return null;

      const padX = Math.round(origW * 0.045);
      const padY = Math.round(origH * 0.04);
      const sx = Math.max(0, Math.round(minX / sc) - padX);
      const sy = Math.max(0, Math.round(minY / sc) - padY);
      const ex = Math.min(origW, Math.round((maxX + 1) / sc) + padX);
      const ey = Math.min(origH, Math.round((maxY + 1) / sc) + padY);
      const cw = ex - sx;
      const ch = ey - sy;
      if (cw < 120 || ch < 120) return null;
      return { sx, sy, cw, ch };
    } catch {
      return null;
    } finally {
      if (c) { c.width = 0; c.height = 0; }
    }
  };

  // Low-RAM iOS-Safe Image Decoder & Compressor (ObjectURL + createImageBitmap + explicit canvas release)
  const loadImageSourceLowRam = async (file) => {
    if (typeof createImageBitmap === 'function') {
      try {
        const bmp = await createImageBitmap(file);
        return {
          src: bmp,
          w: bmp.width || 800,
          h: bmp.height || 800,
          release: () => { try { bmp.close?.(); } catch {} }
        };
      } catch {}
    }
    const objUrl = URL.createObjectURL(file);
    try {
      const img = await new Promise((resolve, reject) => {
        const el = new Image();
        el.decoding = 'async';
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('decode_failed'));
        el.src = objUrl;
      });
      return {
        src: img,
        w: img.naturalWidth || img.width || 800,
        h: img.naturalHeight || img.height || 800,
        release: () => { try { img.src = ''; URL.revokeObjectURL(objUrl); } catch {} }
      };
    } catch (err) {
      try { URL.revokeObjectURL(objUrl); } catch {}
      throw err;
    }
  };

  const renderVoucherCanvasRegion = (imgSrc, sx, sy, sw, sh, maxDim, qHigh, qLow, maxLen) => {
    const scale = Math.min(1, maxDim / Math.max(sw, sh));
    const w = Math.max(1, Math.round(sw * scale));
    const h = Math.max(1, Math.round(sh * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    try {
      const ctx = canvas.getContext('2d');
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(imgSrc, sx, sy, sw, sh, 0, 0, w, h);
      let url = canvas.toDataURL('image/jpeg', qHigh);
      if (maxLen && url.length > maxLen) {
        url = canvas.toDataURL('image/jpeg', qLow);
      }
      const kb = Math.max(1, Math.round((url.length * 0.75) / 1024));
      return { url, w, h, kb };
    } finally {
      // Immediately release WebKit GPU backing store to prevent iOS Jetsam crashes!
      canvas.width = 0;
      canvas.height = 0;
    }
  };

  const compressVoucherImage = async (file, opts = {}) => {
    if (!file) throw new Error('no_file');
    const hdMode = Boolean(opts.hdMode);
    const loaded = await loadImageSourceLowRam(file);
    try {
      const origW = loaded.w;
      const origH = loaded.h;

      // Detect bright popup card over dimmed backdrop ONCE on a tiny 144px canvas
      const cardBox = detectBrightCardCrop(loaded.src, origW, origH);

      // 1. Storage image (skipped when re-rendering HD retry only)
      const storeRes = opts.scanOnly
        ? null
        : renderVoucherCanvasRegion(loaded.src, 0, 0, origW, origH, 1280, 0.78, 0.66, 300000);

      // 2. Optimal AI Scan image:
      //    - Fast initial scan: 1024px Q=0.76 (~35-75KB, 1-2 Gemini tiles -> 2x faster upload & Vision prefill!)
      //    - If a bright voucher card popup was detected, crop directly to it on attempt 1!
      //    - Manual HD retry: 1536px Q=0.86 (~110-220KB) for tiny/dense receipts
      const scanMaxDim = hdMode ? 1536 : 1024;
      const scanQHigh = hdMode ? 0.86 : 0.76;
      const scanQLow = hdMode ? 0.76 : 0.66;
      const scanMaxLen = hdMode ? 480000 : 185000;

      let sx = 0, sy = 0, sw = origW, sh = origH;
      if (cardBox && !opts.ignoreCrop) {
        sx = cardBox.sx; sy = cardBox.sy; sw = cardBox.cw; sh = cardBox.ch;
      } else {
        const isTallScreenshot = (origH / Math.max(1, origW)) >= 1.75 && origH >= 900;
        if (isTallScreenshot) {
          const trimTop = Math.round(origH * 0.055);
          const trimBot = Math.round(origH * 0.075);
          sy = trimTop;
          sh = Math.max(120, origH - trimTop - trimBot);
        }
      }
      const scanRes = renderVoucherCanvasRegion(loaded.src, sx, sy, sw, sh, scanMaxDim, scanQHigh, scanQLow, scanMaxLen);

      return {
        dataUrl: storeRes ? storeRes.url : '',
        scanDataUrl: scanRes.url,
        scanKb: scanRes.kb,
        scanDims: `${scanRes.w}×${scanRes.h}`,
        hasBrightCrop: Boolean(cardBox),
        width: storeRes ? storeRes.w : scanRes.w,
        height: storeRes ? storeRes.h : scanRes.h,
        kb: storeRes ? storeRes.kb : scanRes.kb
      };
    } finally {
      loaded.release();
    }
  };

  const getVoucherExpiryInfo = (expiryDate) => {
    if (!expiryDate) return { status: 'none', label: '', daysLeft: 9999 };
    const t0 = parseLocalDate(todayISO(0));
    const ed = parseLocalDate(expiryDate);
    if (!t0 || !ed) return { status: 'none', label: '', daysLeft: 9999 };
    t0.setHours(12, 0, 0, 0);
    ed.setHours(12, 0, 0, 0);
    const daysLeft = Math.round((ed - t0) / 86400000);
    const dStr = `${ed.getDate()}/${ed.getMonth() + 1}/${String(ed.getFullYear()).slice(-2)}`;
    if (daysLeft < 0) return { status: 'expired', label: `⚠️ פג תוקף (${dStr})`, daysLeft };
    if (daysLeft === 0) return { status: 'expiring', label: '⚠️ פג היום!', daysLeft: 0 };
    if (daysLeft <= 30) return { status: 'expiring', label: `⏳ עוד ${daysLeft} ימים (${dStr})`, daysLeft };
    return { status: 'ok', label: `📅 עד ${dStr}`, daysLeft };
  };

  // Sync live draft from Voucher Form inputs before re-render or AI scan
  const captureVoucherFormDraftFromDOM = () => {
    const d = app.voucherDraft;
    if (!d) return;
    const read = (id, cur) => {
      const el = document.getElementById(id);
      return el ? el.value : cur;
    };
    d.merchant = read('vch-merchant', d.merchant);
    d.title = read('vch-title', d.title);
    d.amountStr = read('vch-amount', d.amountStr);
    d.redeemedStr = read('vch-redeemed', d.redeemedStr);
    d.expDay = read('vch-exp-day', d.expDay);
    d.expMonth = read('vch-exp-month', d.expMonth);
    d.expYear = read('vch-exp-year', d.expYear);
    d.code = read('vch-code', d.code);
    d.notes = read('vch-notes', d.notes);
    d.pasteTextDraft = read('vch-paste-text-input', d.pasteTextDraft);
  };

  const updateVoucherFormRemainingPreview = () => {
    const box = document.getElementById('vch-form-rem-preview');
    if (!box) return;
    const initVal = Math.max(0, parseFloat(document.getElementById('vch-amount')?.value || '0') || 0);
    const redVal = Math.max(0, parseFloat(document.getElementById('vch-redeemed')?.value || '0') || 0);
    if (initVal > 0 && redVal > 0) {
      const remAg = Math.max(0, Math.round((initVal - redVal) * 100));
      const redAg = Math.min(Math.round(initVal * 100), Math.round(redVal * 100));
      box.classList.remove('hidden');
      box.textContent = remAg > 0
        ? `💰 נותרו למימוש: ${formatILS(remAg)} (מומשו ${formatILS(redAg)} מתוך ${formatILS(Math.round(initVal * 100))})`
        : `✅ יתרה ₪0 — השובר יישמר כנוצל במלואו`;
    } else {
      box.classList.add('hidden');
    }
  };

  const updateVoucherBalanceLivePreview = () => {
    const v = app.voucherBalanceId ? app.vouchersMap?.[app.voucherBalanceId] : null;
    if (!v) return;
    const curAg = v.amountAgorot || 0;
    const rawNew = String(document.getElementById('vch-bal-new')?.value ?? '').trim();
    const newNum = rawNew === '' ? NaN : Math.max(0, parseFloat(rawNew));
    const nextAg = Number.isFinite(newNum) ? Math.round(newNum * 100) : curAg;
    const diffAg = Math.max(0, curAg - nextAg);
    const preview = document.getElementById('vch-bal-live-preview');
    const btn = document.getElementById('vch-bal-submit-btn');
    if (preview) {
      if (diffAg > 0 && nextAg > 0) {
        preview.textContent = `💸 מומש ${formatILS(diffAg)} ← נותרו ${formatILS(nextAg)} למימוש`;
        preview.style.background = 'rgba(13,148,136,0.14)';
        preview.style.color = 'var(--teal)';
      } else if (nextAg === 0 && curAg > 0) {
        preview.textContent = `✅ השובר מומש במלואו (${formatILS(curAg)}) — יעבור לשוברים שנוצלו`;
        preview.style.background = 'var(--emerald-soft)';
        preview.style.color = 'var(--emerald)';
      } else {
        preview.textContent = `יתרה נוכחית: ${formatILS(curAg)}${v.initialAmountAgorot > curAg ? ` (מתוך ${formatILS(v.initialAmountAgorot)})` : ''}`;
        preview.style.background = '';
        preview.style.color = '';
      }
    }
    if (btn) {
      if (nextAg === 0 && curAg > 0) btn.textContent = '✅ סמן שמומש במלואו (₪0)';
      else if (diffAg > 0) btn.textContent = `💸 רשום מימוש ${formatILS(diffAg)} (נותרו ${formatILS(nextAg)})`;
      else btn.textContent = `💾 שמור יתרה (${formatILS(nextAg)})`;
    }
  };

  const applyParsedVoucherToDraft = (s, { overwriteExisting = false, providerLabel = 'AI', modelUsed = '', fallbackNote = '', modeTag = '', durationMs = 0 } = {}) => {
    const d = app.voucherDraft;
    if (!d || !s) return 0;
    let filledCount = 0;
    const setIf = (key, val) => {
      if (!val) return;
      if (overwriteExisting || !String(d[key] || '').trim()) {
        d[key] = String(val);
        filledCount++;
      }
    };
    setIf('merchant', s.merchant);
    setIf('title', s.title);
    if (s.initialAmount > 0 && (overwriteExisting || !String(d.amountStr || '').trim())) {
      d.amountStr = String(s.initialAmount);
      filledCount++;
    }
    if (s.redeemedAmount > 0 && (overwriteExisting || !String(d.redeemedStr || '').trim())) {
      d.redeemedStr = String(s.redeemedAmount);
      filledCount++;
    }
    setIf('code', s.code);
    setIf('notes', s.notes);
    if (s.expiryDate && (overwriteExisting || (!d.expDay && !d.expMonth && !d.expYear))) {
      const parts = splitIsoDateParts(s.expiryDate);
      d.expDay = parts.d;
      d.expMonth = parts.m;
      d.expYear = parts.y;
      filledCount++;
    }
    d.aiStatus = 'ok';
    d.aiProvider = providerLabel || 'AI';
    d.aiModel = shortVisionModelName(modelUsed || '');
    d.aiDurationMs = Math.max(0, Math.round(Number(durationMs) || 0));
    d.aiRawText = s.rawText || '';
    d.aiFallbackNote = fallbackNote || '';
    const secStr = d.aiDurationMs > 0 ? `${(d.aiDurationMs / 1000).toFixed(1)} שנ׳` : '';
    const suffixParts = [d.aiProvider, d.aiModel, secStr, modeTag].filter(Boolean).join(' • ');
    d.aiMessage = filledCount
      ? `✨ מולאו ${filledCount} שדות (${suffixParts}) — בדוק ואשר`
      : `✨ נסרק (${suffixParts}) — השדות הקיימים נשמרו`;
    FeedbackEngine.play('pop', app.settings.soundEnabled);
    return filledCount;
  };

  const runVoucherAIScanOnDraft = async (dataUrl, overwriteExisting = false, opts = {}) => {
    if (!dataUrl || !app.voucherDraft) return;
    const seq = ++app._vchScanSeq;
    app.voucherDraft.aiStatus = 'scanning';
    app.voucherDraft.aiMessage = opts.hdRetry
      ? '🔍 סורק שוב באיכות HD ובמודל חזק...'
      : (opts.forceRefresh ? '🔄 מרענן מודלים חיים וסורק שוב...' : '⚡ AI סורק את השובר...');
    if (!opts.skipPreRender && app.sheet === 'v681-voucher-form') app.renderSheet();

    const res = await scanVoucherImageWithAI(dataUrl, {
      forceRefresh: Boolean(opts.forceRefresh),
      preferStrong: Boolean(opts.hdRetry)
    });
    if (seq !== app._vchScanSeq || !app.voucherDraft) return;

    captureVoucherFormDraftFromDOM();
    const d = app.voucherDraft;
    if (res.status === 'ok' && res.data) {
      applyParsedVoucherToDraft(res.data, {
        overwriteExisting,
        providerLabel: res.providerLabel || 'AI',
        modelUsed: res.modelUsed || '',
        fallbackNote: res.fallbackNote || '',
        modeTag: opts.hdRetry ? 'HD' : (d.hasBrightCrop ? 'זום כרטיס' : ''),
        durationMs: res.durationMs || 0
      });
    } else if (res.status === 'no_key') {
      d.aiStatus = 'no_key';
      d.aiDurationMs = 0;
      d.aiRawText = '';
      d.aiFallbackNote = '';
      d.aiMessage = 'לסריקה אוטומטית של שוברים הגדר מפתח AI ב-⚙️ מתקדם (או הדבק טקסט למטה)';
    } else {
      d.aiStatus = 'error';
      d.aiDurationMs = res.durationMs || 0;
      d.aiRawText = '';
      d.aiFallbackNote = res.error || '';
      d.aiMessage = 'לא הצלחתי לפענח אוטומטית — אפשר לנסות שוב (HD), להדביק טקסט או למלא ידנית';
    }
    if (app.sheet === 'v681-voucher-form') {
      app.renderSheet();
      updateVoucherFormRemainingPreview();
    }
  };

  // CRUD Methods on Prototype
  Proto.saveVoucher = function (rawVoucher, verb = 'עדכן/ה שובר') {
    const clean = normVoucher({ ...rawVoucher, updatedAt: new Date().toISOString() }, this.user);
    if (!this.vouchersMap) this.vouchersMap = {};
    this.vouchersMap[clean.id] = clean;
    this.renderMainPreservingFocus();
    this.refreshPeekIfOpen();
    if (verb) this.logAudit(verb, getVoucherFullLabel(clean));
    this.saveLocal('vouchers', 'audit');
    this.cloud.atomicWrite('vouchers', clean.id, clean);
    return clean;
  };

  Proto.deleteVoucher = function (id, alsoDeleteMedia = true) {
    const prev = this.vouchersMap?.[id];
    if (!prev) return;
    delete this.vouchersMap[id];
    this.saveLocal('vouchers');
    this.cloud.atomicWrite('vouchers', id, null);
    this.renderMainPreservingFocus();
    this.refreshPeekIfOpen();

    let undone = false;
    const mediaTimer = (alsoDeleteMedia && prev.imageId)
      ? setTimeout(() => { if (!undone) deleteVoucherMedia(prev.imageId); }, 7500)
      : null;

    this.toast(`🗑️ השובר "${getVoucherFullLabel(prev)}" נמחק`, 'dark', {
      label: '↩️ בטל',
      onClick: () => {
        undone = true;
        if (mediaTimer) clearTimeout(mediaTimer);
        this.vouchersMap[prev.id] = prev;
        this.saveLocal('vouchers');
        this.cloud.atomicWrite('vouchers', prev.id, prev);
        this.renderMainPreservingFocus();
        this.refreshPeekIfOpen();
        this.toast('השובר שוחזר ✨', 'emerald');
      }
    }, 7000);
  };

  Proto.toggleVoucherUsed = function (id) {
    const v = this.vouchersMap?.[id];
    if (!v) return;
    const prev = { ...v };
    const nextUsed = !v.used;
    this.saveVoucher({ ...v, used: nextUsed, usedAt: nextUsed ? new Date().toISOString() : '' }, nextUsed ? 'סימן/ה שובר כנוצל' : 'החזיר/ה שובר לפעילים');
    FeedbackEngine.play(nextUsed ? 'complete' : 'pop', this.settings.soundEnabled);
    this.toast(nextUsed ? `✅ "${getVoucherFullLabel(v)}" סומן כנוצל` : `↺ "${getVoucherFullLabel(v)}" הוחזר לפעילים`, nextUsed ? 'emerald' : 'indigo', {
      label: '↩️ בטל',
      onClick: () => { this.saveVoucher(prev, ''); }
    }, 6000);
  };

  // --- C. Full Vouchers View (`tab === 'vouchers'`) with Always-Visible Search, Merchant & Expiry Filters + Sort ---
  Proto.buildVouchersView = function () {
    const all = this.vouchersList;
    const activeAll = all.filter(v => !v.used);
    const usedAll = all.filter(v => v.used);

    // Build dynamic merchant counts from active vouchers (case-insensitive grouping, preserving nicest casing)
    const merchantMap = new Map();
    for (const v of activeAll) {
      const mk = getVoucherMerchantKey(v);
      if (!mk) continue;
      const low = mk.toLowerCase();
      const cur = merchantMap.get(low);
      if (cur) cur.count++;
      else merchantMap.set(low, { key: low, label: mk, count: 1 });
    }
    const merchants = Array.from(merchantMap.values()).sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, 'he'));

    // Reset stale merchant filter if all vouchers of that merchant were deleted/used
    if (this.voucherFilterMerchant !== 'all' && !merchantMap.has(this.voucherFilterMerchant)) {
      this.voucherFilterMerchant = 'all';
    }

    const q = (this.voucherSearch || '').trim().toLowerCase();
    const expFilter = this.voucherFilterExpiry || 'all';
    const merFilter = this.voucherFilterMerchant || 'all';
    const sortMode = this.voucherSort || 'expiry';

    const matchesSearch = (v) => !q || `${v.merchant} ${v.title} ${v.code} ${v.notes}`.toLowerCase().includes(q);
    const matchesMerchant = (v) => merFilter === 'all' || getVoucherMerchantKey(v).toLowerCase() === merFilter;
    const matchesExpiry = (v) => {
      if (expFilter === 'all') return true;
      if (expFilter === 'has_img') return Boolean(v.imageId);
      const info = getVoucherExpiryInfo(v.expiryDate);
      if (expFilter === 'expiring') return info.status === 'expiring';
      if (expFilter === 'expired') return info.status === 'expired';
      if (expFilter === 'has_expiry') return Boolean(v.expiryDate);
      return true;
    };

    const sortVouchers = (arr) => [...arr].sort((a, b) => {
      if (sortMode === 'amount') {
        if ((b.amountAgorot || 0) !== (a.amountAgorot || 0)) return (b.amountAgorot || 0) - (a.amountAgorot || 0);
      } else if (sortMode === 'recent') {
        return (b.updatedAt || '').localeCompare(a.updatedAt || '');
      }
      const ae = a.expiryDate || '9999-99-99', be = b.expiryDate || '9999-99-99';
      if (ae !== be) return ae.localeCompare(be);
      return (b.updatedAt || '').localeCompare(a.updatedAt || '');
    });

    const active = sortVouchers(activeAll.filter(v => matchesSearch(v) && matchesMerchant(v) && matchesExpiry(v)));
    const used = usedAll.filter(v => matchesSearch(v) && matchesMerchant(v));

    const totalValAg = activeAll.reduce((acc, v) => acc + (v.amountAgorot || 0), 0);
    const filteredValAg = active.reduce((acc, v) => acc + (v.amountAgorot || 0), 0);
    const expiringOnlyCnt = activeAll.filter(v => getVoucherExpiryInfo(v.expiryDate).status === 'expiring').length;
    const expiredOnlyCnt = activeAll.filter(v => getVoucherExpiryInfo(v.expiryDate).status === 'expired').length;
    const expiringCnt = expiringOnlyCnt + expiredOnlyCnt;
    const pendingMediaCnt = loadPendingMediaSet().size;
    const isFiltered = Boolean(q || expFilter !== 'all' || merFilter !== 'all');

    const renderRow = (v) => {
      const exp = getVoucherExpiryInfo(v.expiryDate);
      const hasImg = Boolean(v.imageId);
      const primary = getVoucherPrimaryName(v);
      const desc = getVoucherDesc(v);
      const initAg = Math.max(v.initialAmountAgorot || 0, v.amountAgorot || 0);
      const usedAg = Math.max(0, initAg - (v.amountAgorot || 0));
      const isPartial = !v.used && initAg > 0 && usedAg > 0 && v.amountAgorot > 0;
      const remPct = initAg > 0 ? Math.max(4, Math.min(100, Math.round((v.amountAgorot / initAg) * 100))) : 100;

      const valHtml = v.amountAgorot > 0
        ? `<div class="mono" style="font-size:15.5px;font-weight:900;color:${v.used ? 'var(--text-3)' : 'var(--indigo)'}">${formatILS(v.amountAgorot)}</div>${isPartial ? `<div class="mono" style="font-size:10px;color:var(--teal);font-weight:800">מומש ${formatILS(usedAg)} / ${formatILS(initAg)}</div>` : ''}`
        : (initAg > 0 && v.used ? `<div class="mono" style="font-size:12px;color:var(--text-3);text-decoration:line-through">${formatILS(initAg)}</div>` : '');

      const rowCls = v.used ? 'is-used' : (exp.status === 'expired' ? 'is-expired' : exp.status === 'expiring' ? 'is-expiring' : '');
      return `
        <article class="card vch-row ${rowCls}">
          <div class="vch-row-main" data-act="v681-open-voucher" data-id="${esc(v.id)}" role="button" tabindex="0">
            <div class="vch-ico-badge ${hasImg ? 'has-img' : ''}" title="${hasImg ? 'יש צילום מסך — לחץ לפתיחה' : 'שובר מלל'}">${hasImg ? '🖼️' : '🎟️'}</div>
            <div style="min-width:0;flex:1">
              <div class="truncate vch-merchant-line" style="${v.used ? 'text-decoration:line-through;color:var(--text-3)' : ''}">${esc(primary)}</div>
              ${desc ? `<div class="truncate vch-desc-line">${esc(desc)}</div>` : ''}
              <div class="vch-row-meta">
                ${hasImg ? '<span class="vch-img-tag">🖼️ צילום</span>' : ''}
                ${v.used ? (() => { const dl = getUsedVoucherDaysLeft(v); return `<span class="vch-prune-tag">${dl <= 1 ? '🧹 יימחק בקרוב' : `🧹 יימחק בעוד ${dl} ימים`}</span>`; })() : ''}
                ${exp.label ? `<span class="badge ${exp.status === 'expired' ? 'badge-overdue' : exp.status === 'expiring' ? 'badge-today' : ''}">${esc(exp.label)}</span>` : ''}
                ${v.code ? `<span class="mono" style="font-size:10.5px;opacity:.85" dir="ltr">${esc(v.code.slice(0, 18))}</span>` : ''}
                ${(!hasImg && !exp.label && !v.code && v.notes) ? `<span class="truncate">${esc(v.notes)}</span>` : ''}
              </div>
              ${isPartial ? `<div class="vch-progress" title="נותרו ${remPct}% למימוש"><div class="vch-progress-fill" style="width:${remPct}%"></div></div>` : ''}
            </div>
          </div>
          <div class="vch-row-side">
            ${valHtml}
            <div class="vch-row-acts">
              ${(!v.used && v.amountAgorot > 0) ? `<button type="button" data-act="v681-open-balance" data-id="${esc(v.id)}" class="vch-redeem-btn" title="רשום מימוש חלקי או עדכן יתרה">💸 מומש</button>` : ''}
              <button type="button" data-act="v681-edit-voucher" data-id="${esc(v.id)}" class="peek-act-btn" title="ערוך שובר">✏️</button>
              <button type="button" data-act="v681-toggle-voucher-used" data-id="${esc(v.id)}" class="peek-act-btn is-check" title="${v.used ? 'החזר לפעילים' : 'סמן נוצל'}">${v.used ? '↺' : '✓'}</button>
            </div>
          </div>
        </article>
      `;
    };

    const sortLabels = { expiry: '📅 תוקף קרוב', amount: '💰 יתרה גבוהה', recent: '🕒 חדש ביותר' };

    return `
      <section class="vch-hero">
        <div class="vch-hero-top">
          <div style="min-width:0;flex:1">
            <div style="font-size:12px;font-weight:800;opacity:.92">🎟️ שוברים וצילומי מסך</div>
            <div class="mono" style="font-size:25px;font-weight:900;line-height:1.15;margin-top:2px">
              ${activeAll.length ? `${activeAll.length} פעילים${totalValAg > 0 ? ` • ${formatILS(totalValAg)}` : ''}` : 'אין שוברים עדיין ✨'}
            </div>
            <div style="font-size:11.5px;opacity:.90;margin-top:3px">
              ${expiringCnt ? `⚠️ ${expiringCnt} ${expiringCnt === 1 ? 'שובר עומד לפוג / פג' : 'שוברים עומדים לפוג / פגו'}` : 'צילום מסך נסרק אוטומטית עם AI ונפתח בגדול בקופה'}
            </div>
          </div>
          <button type="button" data-act="tab" data-tab="hub" class="vch-back-btn">→ בית</button>
        </div>
        <div class="vch-hero-actions">
          <button type="button" data-act="v681-open-add-voucher" class="vch-add-hero-btn">📷 הוסף שובר / צילום מסך (AI)</button>
        </div>
      </section>

      ${(pendingMediaCnt > 0 || this._vchMediaAuthBlocked) ? `
        <section class="vch-pending-banner">
          <div style="font-weight:900;color:var(--amber)">
            ${this._vchMediaAuthBlocked
              ? '🔒 צילום המסך נשמר בטלפון, אך Firebase חסם את נתיב המדיה (_media) — עדכן שורה אחת ב-Rules לסנכרון לעדי:'
              : `⏳ ${pendingMediaCnt} צילומי מסך ממתינים להעלאה לענן`}
          </div>
          <div class="grid-2">
            <button type="button" data-act="v681-copy-media-rules" class="btn-primary" style="font-size:11.5px;padding:8px">📋 העתק Firebase Rules</button>
            <button type="button" data-act="v681-sync-pending-media" class="btn-soft" style="font-size:11.5px;padding:8px">☁️ נסה לסנכרן עכשיו</button>
          </div>
        </section>
      ` : ''}

      <section class="vch-controls-stack">
        <div class="vch-search-wrap">
          <input type="search" id="vch-search-input" value="${esc(this.voucherSearch)}" placeholder="🔍 חפש לפי בית עסק, תיאור, קוד או הערה..." class="field field-sm" autocomplete="off" />
          ${q ? '<button type="button" data-act="v683-vch-clear-search" class="vch-search-clear" title="נקה חיפוש">✕</button>' : ''}
        </div>

        <div class="vch-filter-row" aria-label="סינון לפי תוקף וצילום">
          <button type="button" data-act="v683-vch-filter-exp" data-val="all" class="vch-chip ${expFilter === 'all' ? 'is-active' : ''}">הכל <span class="vch-chip-cnt">${activeAll.length}</span></button>
          <button type="button" data-act="v683-vch-filter-exp" data-val="expiring" class="vch-chip ${expFilter === 'expiring' ? 'is-active' : ''}">⏳ עומד לפוג${expiringOnlyCnt ? ` <span class="vch-chip-cnt">${expiringOnlyCnt}</span>` : ''}</button>
          ${expiredOnlyCnt > 0 || expFilter === 'expired' ? `<button type="button" data-act="v683-vch-filter-exp" data-val="expired" class="vch-chip ${expFilter === 'expired' ? 'is-active' : ''}">⚠️ פג תוקף <span class="vch-chip-cnt">${expiredOnlyCnt}</span></button>` : ''}
          <button type="button" data-act="v683-vch-filter-exp" data-val="has_expiry" class="vch-chip ${expFilter === 'has_expiry' ? 'is-active' : ''}">📅 עם תוקף</button>
          <button type="button" data-act="v683-vch-filter-exp" data-val="has_img" class="vch-chip ${expFilter === 'has_img' ? 'is-active' : ''}">🖼️ עם צילום</button>
        </div>

        ${merchants.length >= 2 || merFilter !== 'all' ? `
          <div class="vch-filter-row" aria-label="סינון לפי בית עסק">
            <button type="button" data-act="v683-vch-filter-merchant" data-val="all" class="vch-chip is-merchant ${merFilter === 'all' ? 'is-active' : ''}">🏪 כל בתי העסק</button>
            ${merchants.map(m => `<button type="button" data-act="v683-vch-filter-merchant" data-val="${esc(m.key)}" class="vch-chip is-merchant ${merFilter === m.key ? 'is-active' : ''}">${esc(m.label)} <span class="vch-chip-cnt">${m.count}</span></button>`).join('')}
          </div>
        ` : ''}

        ${activeAll.length > 0 ? `
          <div class="vch-sort-row">
            <span>${isFiltered ? `מוצגים ${active.length} מתוך ${activeAll.length}${filteredValAg > 0 ? ` (${formatILS(filteredValAg)})` : ''}` : `סה״כ ${activeAll.length} שוברים פעילים`}</span>
            <div style="display:flex;align-items:center;gap:6px">
              ${isFiltered ? '<button type="button" data-act="v683-vch-reset-filters" class="mini-act rose">✕ נקה סינון</button>' : ''}
              <button type="button" data-act="v683-vch-cycle-sort" class="mini-act indigo" title="החלף סדר מיון">מיון: ${sortLabels[sortMode] || sortLabels.expiry}</button>
            </div>
          </div>
        ` : ''}
      </section>

      <section class="stack-sm">
        ${active.length ? active.map(renderRow).join('') : `
          <div class="card empty-box">
            <div style="font-size:34px">🎟️</div>
            <strong style="font-size:15px">${isFiltered ? 'לא נמצאו שוברים תואמים לסינון' : 'האוסף מוכן לשובר הראשון!'}</strong>
            <span style="font-size:12px;color:var(--text-2);line-height:1.45">${isFiltered ? 'נסה לשנות מילת חיפוש או לנקות את הסינון.' : 'בחר צילום מסך מהגלריה — ה-AI יזהה בית עסק, סכום, קוד ותוקף אוטומטית, ובקופה נגיעה אחת פותחת אותו בגדול.'}</span>
            ${isFiltered
              ? '<button type="button" data-act="v683-vch-reset-filters" class="btn-soft" style="margin-top:8px">✕ נקה סינון</button>'
              : '<button type="button" data-act="v681-open-add-voucher" class="btn-primary" style="margin-top:8px">📷 הוסף שובר עכשיו</button>'}
          </div>
        `}
      </section>

      ${used.length ? `
        <section style="margin-top:4px">
          <div class="vch-used-bar">
            <button type="button" data-act="v681-toggle-used-vouchers" style="font-size:12px;font-weight:800;color:var(--text-3);display:flex;align-items:center;gap:6px">
              <span>${this.showUsedVouchers ? '▾' : '◂'}</span>
              <span>✅ שוברים שנוצלו (${used.length})</span>
            </button>
            ${this.showUsedVouchers ? `<button type="button" data-act="v684-clear-used-vouchers" class="mini-act rose" title="מחק את כל השוברים המנוצלים והתמונות שלהם">🧹 נקה ארכיון (${usedAll.length})</button>` : ''}
          </div>
          ${this.showUsedVouchers ? `<div class="vch-prune-note">🧹 שוברים שנוצלו (כולל צילום המסך בענן) נמחקים אוטומטית אחרי ${VOUCHER_ARCHIVE_RETENTION_DAYS} יום.</div><div class="stack-sm">${used.map(renderRow).join('')}</div>` : ''}
        </section>
      ` : ''}
    `;
  };

  // --- D. Vouchers Hub Tile Injection + Peek + Header/Nav/Main Hooks ---
  const buildVouchersHubTileHtml = () => {
    const active = app.vouchersList.filter(v => !v.used);
    const totalValAg = active.reduce((acc, v) => acc + (v.amountAgorot || 0), 0);
    const expiring = active.filter(v => {
      const st = getVoucherExpiryInfo(v.expiryDate).status;
      return st === 'expiring' || st === 'expired';
    });
    const kpi = active.length
      ? (totalValAg > 0 ? `${active.length} • ${formatILS(totalValAg)}` : `${active.length} פעילים`)
      : 'אין שוברים';
    const sub = expiring.length
      ? `⚠️ ${expiring.length} עומד לפוג • ${getVoucherPrimaryName(expiring[0])}`
      : active.length
        ? active.slice(0, 2).map(v => `${v.imageId ? '🖼️ ' : ''}${getVoucherPrimaryName(v)}`).join(' • ')
        : 'צילומי מסך לשליפה בקופה';

    return `
      <div class="hub-tile tile-vouchers" data-act="tab" data-tab="vouchers" data-peek="vouchers" role="button" tabindex="0">
        <div class="hub-tile-top">
          <div class="hub-ico">🎟️</div>
          <span class="hub-tile-arrow">לשוברים ←</span>
        </div>
        <div>
          <div class="hub-label">שוברים ומתנות</div>
          <div class="hub-kpi mono">${esc(kpi)}</div>
          <div class="hub-sub truncate" style="margin-top:4px">${esc(sub)}</div>
        </div>
        <div class="hub-cta-row">
          <button type="button" data-act="v681-open-add-voucher" class="hub-cta-btn">+ שובר / צילום</button>
        </div>
      </div>
    `;
  };

  const prevBuildHubV681 = Proto.buildHubView;
  Proto.buildHubView = function (...args) {
    let html = prevBuildHubV681.apply(this, args);
    const finHub = FinanceEngine.computeSummary(this.expensesList);
    if (finHub.owedToJointTotalAgorot > 0) {
      const richCompact = buildRichToJointPillHtml(finHub, true);
      html = html.replace(/<button[^>]*class="to-joint-pill[^"]*"[^>]*>[\s\S]*?<\/button>/, richCompact);
    }
    if (this.hubTiles.vouchers !== false) {
      const vchTile = buildVouchersHubTileHtml();
      html = html.replace(/<div class="card empty-box" style="grid-column:span 2">[\s\S]*?<\/div>/, '');
      if (html.includes('<div class="hub-tile span-2 hub-cal-compact')) {
        html = html.replace('<div class="hub-tile span-2 hub-cal-compact', `${vchTile}<div class="hub-tile span-2 hub-cal-compact`);
      } else if (html.includes('<section class="hub-grid">')) {
        const lastSecIdx = html.lastIndexOf('</section>');
        if (lastSecIdx !== -1) {
          html = html.slice(0, lastSecIdx) + vchTile + html.slice(lastSecIdx);
        }
      }
      html = html.replace(/<div class="hub-tile span-2(?=(?: (?!hub-cal-compact)|"))/g, '<div class="hub-tile');
      const nonCalMatches = [...html.matchAll(/<div class="hub-tile(?=(?: (?!span-2 hub-cal-compact)(?!hub-cal-compact)|"))/g)];
      const count = nonCalMatches.length;
      if (count === 1 || (count > 2 && count % 2 === 1)) {
        const lastM = nonCalMatches[nonCalMatches.length - 1];
        if (lastM && typeof lastM.index === 'number') {
          const ins = lastM.index + '<div class="hub-tile'.length;
          html = html.slice(0, ins) + ' span-2' + html.slice(ins);
        }
      }
    }
    return html;
  };

  const prevRenderMainV681 = Proto.renderMain;
  Proto.renderMain = function (...args) {
    if (this.tab === 'vouchers') {
      const m = document.getElementById('main-root');
      if (m) m.innerHTML = this.buildVouchersView();
      return;
    }
    return prevRenderMainV681.apply(this, args);
  };

  const prevRenderHeaderV681 = Proto.renderHeader;
  Proto.renderHeader = function (...args) {
    const out = prevRenderHeaderV681.apply(this, args);
    try {
      const nav = document.querySelector('#header-root .desk-tabs');
      if (nav && !nav.querySelector('[data-tab="vouchers"]')) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.dataset.act = 'tab';
        btn.dataset.tab = 'vouchers';
        btn.className = this.tab === 'vouchers' ? 'active' : '';
        btn.textContent = '🎟️ שוברים';
        nav.appendChild(btn);
      }
      if (this.tab === 'vouchers') {
        const deskNew = document.querySelector('#header-root .desk-new-btn');
        if (deskNew) {
          deskNew.dataset.act = 'v681-open-add-voucher';
          deskNew.textContent = '+ שובר';
        }
      }
    } catch {}
    return out;
  };

  const prevRenderNavV681 = Proto.renderNav;
  Proto.renderNav = function (...args) {
    const out = prevRenderNavV681.apply(this, args);
    if (this.tab === 'vouchers') {
      const fab = document.querySelector('#nav-root .fab-btn');
      if (fab) {
        fab.dataset.act = 'v681-open-add-voucher';
        fab.setAttribute('aria-label', 'הוסף שובר חדש');
      }
    }
    return out;
  };

  const prevOpenPeekV681 = Proto.openPeek;
  Proto.openPeek = function (key, opts = {}) {
    if (key === 'vouchers') {
      const root = document.getElementById('peek-root');
      if (!root) return;
      const active = this.vouchersList.filter(v => !v.used);
      const totalVal = active.reduce((a, v) => a + (v.amountAgorot || 0), 0);
      const rows = active.slice(0, 8).map(v => `
        <div class="peek-item">
          <div style="min-width:0;flex:1;cursor:pointer" data-act="v681-peek-open-voucher" data-id="${esc(v.id)}">
            <div class="truncate" style="font-weight:800">${v.imageId ? '🖼️ ' : '🎟️ '}${esc(getVoucherFullLabel(v))}</div>
            <div style="font-size:11px;color:var(--text-2)">${v.amountAgorot > 0 ? formatILS(v.amountAgorot) + ' • ' : ''}${v.imageId ? 'גע לפתיחת צילום מסך' : (v.code || 'גע לפרטים')}</div>
          </div>
          ${v.amountAgorot > 0 ? `<button type="button" data-act="v683-peek-redeem-voucher" data-id="${esc(v.id)}" class="vch-redeem-btn" title="מימוש חלקי">💸</button>` : ''}
          <button type="button" data-act="v681-toggle-voucher-used" data-id="${esc(v.id)}" class="peek-act-btn is-check" title="סמן נוצל">✓</button>
        </div>
      `);
      if (!rows.length) rows.push('<div style="text-align:center;font-size:13px;color:var(--text-2);padding:10px">אין שוברים פתוחים כרגע 🎟️</div>');
      const wasOpen = this.peekActive;
      this.peekActive = true;
      this.peekKey = 'vouchers';
      if (!wasOpen) this.peekOpenedAt = Date.now();
      if (!opts.silentVibrate && navigator.vibrate) try { navigator.vibrate(14); } catch {}
      root.innerHTML = `
        <div id="peek-backdrop" class="peek-backdrop">
          <div class="peek-card">
            <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:8px">
              <div style="min-width:0">
                <div style="font-size:15px;font-weight:900">🎟️ שוברים (${active.length}${totalVal > 0 ? ` • ${formatILS(totalVal)}` : ''})</div>
                <div style="font-size:11px;color:var(--text-3);margin-top:2px">גע בשורה לפתיחת צילום המסך מיד • גע ברקע לסגירה</div>
              </div>
              <button type="button" data-act="close-peek" class="close-btn" style="width:30px;height:30px;font-size:13px;flex-shrink:0" aria-label="סגור">✕</button>
            </div>
            <div class="stack-sm">${rows.join('')}</div>
            <button type="button" data-act="v681-peek-to-vouchers" class="btn-soft" style="width:100%;padding:10px;font-size:13px;font-weight:800;color:var(--indigo)">לכל השוברים ←</button>
          </div>
        </div>
      `;
      this.syncBodyScrollLock();
      return;
    }
    const out = prevOpenPeekV681.call(this, key, opts);
    if (key === 'wallet') {
      try {
        const finPk = FinanceEngine.computeSummary(this.expensesList);
        if (finPk.owedToJointTotalAgorot > 0) {
          const stack = document.querySelector('#peek-root .peek-card .stack-sm');
          if (stack && !stack.querySelector('.v685-peek-tj')) {
            const parts = [];
            if (finPk.owedToJointAdiAgorot > 0) parts.push(`<span class="tj-amt is-adi">🩷 עדי ${formatILS(finPk.owedToJointAdiAgorot)}</span>`);
            if (finPk.owedToJointRonenAgorot > 0) parts.push(`<span class="tj-amt is-ronen">🔵 רונן ${formatILS(finPk.owedToJointRonenAgorot)}</span>`);
            const tjRow = document.createElement('div');
            tjRow.className = 'peek-item v685-peek-tj';
            tjRow.style.cssText = 'cursor:pointer;border-right:3px solid var(--teal);gap:6px;flex-wrap:wrap';
            tjRow.dataset.act = 'v685-peek-open-tojoint';
            tjRow.innerHTML = `<span style="font-weight:900;font-size:12px">🏦 למשותף:</span><span style="display:inline-flex;gap:4px;flex-wrap:wrap;flex:1">${parts.join('')}</span><span style="font-size:11px;font-weight:800;color:var(--teal)">אפס ›</span>`;
            stack.prepend(tjRow);
          }
        }
      } catch {}
    }
    return out;
  };

  // --- E. Voucher Sheets: Add/Edit (AI Vision + Merchant/Desc + Split Date + Partial Redeemed), Detail, Partial Balance & Lightbox ---
  Proto.openVoucherFormSheet = function (voucherId = null) {
    this.stopVoiceRecognition(true);
    const existing = voucherId ? this.vouchersMap?.[voucherId] : null;
    this.editingVoucherId = existing ? existing.id : null;
    const expParts = splitIsoDateParts(existing?.expiryDate || '');
    const initAg = existing ? Math.max(existing.initialAmountAgorot || 0, existing.amountAgorot || 0) : 0;
    const redAg = existing ? Math.max(0, initAg - (existing.amountAgorot || 0)) : 0;
    const baseExtra = {
      newImageDataUrl: '',
      scanImageDataUrl: '',
      scanKb: 0,
      scanDims: '',
      hasBrightCrop: false,
      hdRetryUsed: false,
      _rawFile: null,
      newImageKb: 0,
      removeExistingImage: false,
      aiStatus: 'idle',
      aiMessage: '',
      aiProvider: '',
      aiModel: '',
      aiDurationMs: 0,
      aiRawText: '',
      aiFallbackNote: '',
      showTextPaste: false,
      pasteTextDraft: ''
    };
    prewarmVoucherVision();
    this.voucherDraft = existing ? {
      merchant: existing.merchant || existing.title || '',
      title: existing.merchant ? (existing.title || '') : '',
      amountStr: initAg > 0 ? String(+(initAg / 100).toFixed(2)) : '',
      redeemedStr: redAg > 0 ? String(+(redAg / 100).toFixed(2)) : '',
      expDay: expParts.d,
      expMonth: expParts.m,
      expYear: expParts.y,
      code: existing.code || '',
      notes: existing.notes || '',
      imageId: existing.imageId || '',
      ...baseExtra
    } : {
      merchant: '',
      title: '',
      amountStr: '',
      redeemedStr: '',
      expDay: '',
      expMonth: '',
      expYear: '',
      code: '',
      notes: '',
      imageId: '',
      ...baseExtra
    };
    this.sheet = 'v681-voucher-form';
    this.renderSheet();
    this.renderNav();
    updateVoucherFormRemainingPreview();
    if (existing && existing.imageId) {
      loadVoucherImage(existing.imageId).then(r => {
        const imgEl = document.getElementById('vch-form-existing-img');
        if (imgEl && r.dataUrl) {
          imgEl.src = r.dataUrl;
          imgEl.classList.remove('hidden');
          if (this.voucherDraft && !this.voucherDraft.existingImageDataUrl) {
            this.voucherDraft.existingImageDataUrl = r.dataUrl;
          }
        }
      });
    }
  };

  Proto.buildVoucherFormSheet = function () {
    const d = this.voucherDraft;
    if (!d) return '';
    const isEdit = Boolean(this.editingVoucherId);
    const hasNewImg = Boolean(d.newImageDataUrl);
    const hasExistingImg = Boolean(d.imageId && !d.removeExistingImage && !hasNewImg);
    const hasDateVal = Boolean(d.expDay || d.expMonth || d.expYear);
    const canClipPaste = Boolean(navigator.clipboard && typeof navigator.clipboard.read === 'function');

    // Autocomplete merchant list from all existing vouchers
    const uniqueMerchants = [...new Set(this.vouchersList.map(v => getVoucherMerchantKey(v)).filter(Boolean))].slice(0, 30);

    const retryLabel = d._rawFile ? '🔍 נסה שוב (HD)' : '🔄 נסה שוב';
    const rescanLabel = d._rawFile ? '🔍 סרוק HD' : '🔄 סרוק שוב';

    const aiBarHtml = d.aiStatus === 'scanning' ? `
      <div class="vch-ai-bar"><span>⚡ ${esc(d.aiMessage || 'AI סורק שובר...')}</span></div>
    ` : d.aiStatus === 'ok' ? `
      <div class="vch-ai-bar is-ok">
        <span>${esc(d.aiMessage)}</span>
        <button type="button" data-act="v683-vch-rescan-ai" class="mini-act indigo" style="flex-shrink:0">${rescanLabel}</button>
      </div>
    ` : d.aiStatus === 'error' ? `
      <div class="vch-ai-bar is-warn">
        <span>⚠️ ${esc(d.aiMessage)}</span>
        <button type="button" data-act="v683-vch-rescan-ai" class="mini-act indigo" style="flex-shrink:0">${retryLabel}</button>
      </div>
    ` : d.aiStatus === 'no_key' ? `
      <div class="vch-ai-bar is-warn"><span>💡 ${esc(d.aiMessage)}</span></div>
    ` : (hasNewImg || hasExistingImg) ? `
      <div class="vch-ai-bar">
        <span>✨ רוצה שה-AI ימלא פרטים מהצילום?</span>
        <button type="button" data-act="v683-vch-rescan-ai" class="mini-act indigo" style="flex-shrink:0">✨ סרוק עם AI</button>
      </div>
    ` : '';

    const diagDurTxt = d.aiDurationMs > 0 ? `${(d.aiDurationMs / 1000).toFixed(1)} שנ׳` : '';
    const diagImgTxt = d.scanKb > 0 ? `${d.scanKb}KB${d.scanDims ? ` (${d.scanDims})` : ''}` : '';
    const showAiDiag = Boolean(d.aiStatus === 'ok' || d.aiStatus === 'error' || d.aiRawText || d.aiFallbackNote);
    const aiDiagHtml = showAiDiag ? `
      <details class="vch-ai-diag" ${d.aiStatus === 'error' ? 'open' : ''}>
        <summary>
          <span>🔎 פרטי סריקת AI</span>
          <span style="font-size:10px;opacity:.82">${esc([d.aiProvider, d.aiModel, diagDurTxt].filter(Boolean).join(' • '))}${d.aiFallbackNote ? ' • ⚠️ פירוט' : ''}</span>
        </summary>
        <div class="vch-ai-diag-body">
          <div class="vch-ai-diag-stats">
            <span>${esc([d.aiProvider ? `${d.aiProvider}${d.aiModel ? ` (${d.aiModel})` : ''}` : 'ללא ספק פעיל', diagDurTxt ? `⏱️ ${diagDurTxt}` : '', diagImgTxt ? `🖼️ ${diagImgTxt}` : ''].filter(Boolean).join(' • '))}</span>
            <button type="button" data-act="v687-vch-copy-diag" class="mini-act" style="flex-shrink:0">📋 העתק</button>
          </div>
          ${d.aiFallbackNote ? `<div class="vch-ai-diag-err">${esc(d.aiFallbackNote)}</div>` : ''}
          ${d.aiRawText ? `<pre class="vch-ai-diag-pre">${esc(d.aiRawText)}</pre>` : ''}
        </div>
      </details>
    ` : '';

    const textPasteSection = d.showTextPaste ? `
      <div class="vch-text-paste-box">
        <span style="font-size:11.5px;font-weight:900;color:var(--indigo)">📝 הדבק טקסט שובר (SMS / וואטסאפ / העתקת טקסט מתמונה באייפון)</span>
        <textarea id="vch-paste-text-input" class="vch-text-paste-area" placeholder="הדבק כאן את הודעת השובר או טקסט שהעתקת מהתמונה...">${esc(d.pasteTextDraft || '')}</textarea>
        <div class="vch-text-paste-actions">
          <button type="button" data-act="v687-vch-close-text-paste" class="mini-act rose">✕ סגור</button>
          <button type="button" data-act="v687-vch-parse-text" class="mini-act indigo" style="padding:5px 12px">✨ פענח ומלא שדות (אופליין)</button>
        </div>
      </div>
    ` : `
      <div class="vch-text-paste-bar">
        <button type="button" data-act="v687-vch-toggle-text-paste" class="vch-text-paste-trigger">📝 או הדבק טקסט שובר (SMS / וואטסאפ / טקסט מתמונה — אופליין)</button>
      </div>
    `;

    const photoSection = (hasNewImg ? `
      <div class="vch-preview-wrap">
        <img src="${d.newImageDataUrl}" alt="תצוגה מקדימה" class="vch-preview-img" />
        <div class="vch-preview-bar">
          <span style="color:var(--emerald)">✓ צילום נדחס (${d.newImageKb}KB)${d.hasBrightCrop ? ' • 🎯 זום כרטיס' : ''}</span>
          <div style="display:flex;gap:5px">
            <label class="mini-act indigo" style="cursor:pointer">🔄 החלף<input type="file" id="vch-photo-input" accept="image/*" class="hidden" /></label>
            <button type="button" data-act="v681-vch-clear-photo" class="mini-act rose">✕ הסר</button>
          </div>
        </div>
        ${aiBarHtml}${aiDiagHtml}
      </div>
    ` : hasExistingImg ? `
      <div class="vch-preview-wrap">
        <img id="vch-form-existing-img" src="${d.existingImageDataUrl || ''}" alt="צילום שובר קיים" class="vch-preview-img ${d.existingImageDataUrl ? '' : 'hidden'}" />
        <div class="vch-preview-bar">
          <span style="color:var(--indigo)">🖼️ קיים צילום מסך מצורף</span>
          <div style="display:flex;gap:5px">
            <label class="mini-act indigo" style="cursor:pointer">🔄 החלף<input type="file" id="vch-photo-input" accept="image/*" class="hidden" /></label>
            <button type="button" data-act="v681-vch-clear-photo" class="mini-act rose">✕ הסר</button>
          </div>
        </div>
        ${aiBarHtml}${aiDiagHtml}
      </div>
    ` : `
      <div class="vch-photo-actions">
        <label class="vch-photo-drop">
          <span style="font-size:28px;line-height:1">📷</span>
          <strong style="font-size:13.5px;color:var(--indigo)">בחר צילום מסך מהגלריה</strong>
          <span style="font-size:11px;color:var(--text-2)">ה-AI ימלא אוטומטית בית עסק, סכום, קוד ותוקף • נדחס ל-~90KB</span>
          <input type="file" id="vch-photo-input" accept="image/*" class="hidden" />
        </label>
        ${canClipPaste ? '<button type="button" data-act="v683-vch-paste-photo" class="vch-paste-btn">📋 או הדבק צילום מסך מהלוח</button>' : ''}
      </div>
    `) + textPasteSection;

    return `
      <div class="sheet-head">
        <strong style="font-size:16px">${isEdit ? '✏️ עריכת שובר' : '🎟️ הוספת שובר חדש'}</strong>
        <button type="button" data-act="close-sheet" class="close-btn">✕</button>
      </div>
      <form id="v681-voucher-form" class="stack-sm">
        ${photoSection}

        <div class="grid-2">
          <label>
            <span class="lbl">בית עסק *</span>
            <input type="text" id="vch-merchant" list="vch-merchants-list" required value="${esc(d.merchant)}" placeholder='BuyMe / ארומה / גולף' class="field field-sm" style="font-weight:900" autocomplete="off" />
          </label>
          <label>
            <span class="lbl">תיאור השובר (אופ׳)</span>
            <input type="text" id="vch-title" value="${esc(d.title)}" placeholder='מסעדות שף / ארוחת בוקר' class="field field-sm" autocomplete="off" />
          </label>
        </div>
        <datalist id="vch-merchants-list">
          ${uniqueMerchants.map(m => `<option value="${esc(m)}"></option>`).join('')}
        </datalist>

        <div class="grid-2">
          <label><span class="lbl">שווי השובר (₪)</span><input type="number" step="0.01" min="0" inputmode="decimal" id="vch-amount" value="${esc(d.amountStr)}" placeholder="למשל: 200" class="field field-sm mono" style="font-weight:900" /></label>
          <label><span class="lbl">כבר מומש (₪) (אופ׳)</span><input type="number" step="0.01" min="0" inputmode="decimal" id="vch-redeemed" value="${esc(d.redeemedStr)}" placeholder="0" class="field field-sm mono" style="font-weight:800" /></label>
        </div>
        <div id="vch-form-rem-preview" class="vch-form-rem-preview hidden"></div>

        <div>
          <span class="lbl">תאריך תוקף (ידני או ממולא ע״י AI)</span>
          <div class="vch-date-split">
            <label><span class="lbl" style="font-size:10px;text-align:center">יום</span><input type="text" inputmode="numeric" maxlength="2" id="vch-exp-day" value="${esc(d.expDay)}" placeholder="31" class="field field-sm mono" autocomplete="off" /></label>
            <label><span class="lbl" style="font-size:10px;text-align:center">חודש</span><input type="text" inputmode="numeric" maxlength="2" id="vch-exp-month" value="${esc(d.expMonth)}" placeholder="12" class="field field-sm mono" autocomplete="off" /></label>
            <label><span class="lbl" style="font-size:10px;text-align:center">שנה</span><input type="text" inputmode="numeric" maxlength="4" id="vch-exp-year" value="${esc(d.expYear)}" placeholder="2026" class="field field-sm mono" autocomplete="off" /></label>
            ${hasDateVal ? '<button type="button" data-act="v683-vch-clear-date" class="vch-date-clear-btn" title="נקה תאריך">✕</button>' : '<span></span>'}
          </div>
        </div>

        <div class="grid-2">
          <label><span class="lbl">קוד שובר (אופ׳)</span><input type="text" id="vch-code" value="${esc(d.code)}" placeholder="להעתקה מהירה" class="field field-sm mono" dir="ltr" autocomplete="off" /></label>
          <label><span class="lbl">הערות / תנאים (אופ׳)</span><input type="text" id="vch-notes" value="${esc(d.notes)}" placeholder="סניפים / אמצע שבוע..." class="field field-sm" autocomplete="off" /></label>
        </div>

        <button type="submit" id="vch-submit-btn" class="btn-primary" style="width:100%;padding:13px;font-size:14px;background:linear-gradient(135deg,#7c3aed,#4f46e5)">
          ${isEdit ? '💾 שמור שינויים' : '🎟️ שמור שובר'}
        </button>

        ${isEdit ? `
          <button type="button" data-act="v681-del-voucher" data-id="${esc(this.editingVoucherId)}" class="btn-soft" style="width:100%;color:var(--rose)">🗑️ מחק שובר</button>
        ` : ''}
      </form>
    `;
  };

  Proto.buildVoucherDetailSheet = function () {
    const v = this.vouchersMap?.[this.activeVoucherDetailId];
    if (!v) return '';
    const exp = getVoucherExpiryInfo(v.expiryDate);
    const primary = getVoucherPrimaryName(v);
    const desc = getVoucherDesc(v);
    const initAg = Math.max(v.initialAmountAgorot || 0, v.amountAgorot || 0);
    const usedAg = Math.max(0, initAg - (v.amountAgorot || 0));
    return `
      <div class="sheet-head">
        <strong style="font-size:16px">🎟️ ${esc(primary)}</strong>
        <button type="button" data-act="close-sheet" class="close-btn">✕</button>
      </div>
      ${desc ? `<div style="font-size:13px;font-weight:800;color:var(--text-2)">${esc(desc)}</div>` : ''}
      <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
        ${v.amountAgorot > 0 ? `<span class="badge badge-indigo mono" style="font-size:13px;padding:4px 10px">נותרו: ${formatILS(v.amountAgorot)}</span>` : ''}
        ${usedAg > 0 ? `<span class="badge badge-emerald mono" style="font-size:11.5px;padding:3px 9px">מומש ${formatILS(usedAg)} מתוך ${formatILS(initAg)}</span>` : ''}
        ${exp.label ? `<span class="badge ${exp.status === 'expired' ? 'badge-overdue' : exp.status === 'expiring' ? 'badge-today' : ''}">${esc(exp.label)}</span>` : ''}
        ${v.used ? '<span class="badge badge-emerald">✅ נוצל</span>' : ''}
      </div>
      ${v.code ? `
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:10px 12px;border-radius:12px;background:var(--bg-elev);border:1px solid var(--border)">
          <span class="mono" dir="ltr" style="font-size:15px;font-weight:900;letter-spacing:0.5px">${esc(v.code)}</span>
          <button type="button" data-act="copy-val" data-val="${esc(v.code)}" class="mini-act indigo">📋 העתק קוד</button>
        </div>
      ` : ''}
      ${v.notes ? `<div style="font-size:13px;color:var(--text-2);white-space:pre-wrap;line-height:1.5;padding:8px 10px;border-radius:11px;background:var(--bg-elev)">📝 ${esc(v.notes)}</div>` : ''}

      <label class="vch-photo-drop" style="padding:13px 12px">
        <span style="font-size:22px;line-height:1">📷</span>
        <strong style="font-size:13px;color:var(--indigo)">צרף צילום מסך לשובר זה</strong>
        <span style="font-size:11px;color:var(--text-2)">יישמר וייפתח אוטומטית בלחיצה הבאה על השורה</span>
        <input type="file" id="vch-attach-photo-input" data-id="${esc(v.id)}" accept="image/*" class="hidden" />
      </label>

      <div class="grid-2">
        <button type="button" data-act="v681-open-balance" data-id="${esc(v.id)}" class="btn-teal">💸 מומש חלקית / יתרה</button>
        <button type="button" data-act="v681-edit-voucher" data-id="${esc(v.id)}" class="btn-soft">✏️ ערוך פרטים</button>
      </div>
      <div class="grid-2">
        <button type="button" data-act="v681-toggle-voucher-used" data-id="${esc(v.id)}" class="btn-emerald">${v.used ? '↺ החזר לפעילים' : '✅ סמן כנוצל'}</button>
        <button type="button" data-act="v681-del-voucher" data-id="${esc(v.id)}" class="btn-soft" style="color:var(--rose)">🗑️ מחק</button>
      </div>
    `;
  };

  Proto.buildVoucherBalanceSheet = function () {
    const v = this.vouchersMap?.[this.voucherBalanceId];
    if (!v) return '';
    const curAg = v.amountAgorot || 0;
    const initAg = Math.max(v.initialAmountAgorot || 0, curAg);
    const prevUsedAg = Math.max(0, initAg - curAg);
    const curStr = +(curAg / 100).toFixed(2);
    const presets = [20, 50, 100, 150, 200].filter(n => n * 100 < curAg);
    const hist = Array.isArray(v.redemptions) ? [...v.redemptions].reverse().slice(0, 5) : [];

    return `
      <div class="sheet-head">
        <strong style="font-size:16px">💸 מימוש חלקי — ${esc(getVoucherPrimaryName(v))}</strong>
        <button type="button" data-act="close-sheet" class="close-btn">✕</button>
      </div>
      <div id="vch-bal-live-preview" class="impact-box">
        יתרה נוכחית: <strong class="mono">${formatILS(curAg)}</strong>${prevUsedAg > 0 ? ` (מומשו ${formatILS(prevUsedAg)} מתוך ${formatILS(initAg)})` : ''}
      </div>
      <form id="v681-voucher-bal-form" class="stack-sm">
        ${curAg > 0 ? `
          <div>
            <span class="lbl">כמה מומש עכשיו? (₪) — יורד אוטומטית מהיתרה</span>
            <input type="number" step="0.01" min="0" inputmode="decimal" id="vch-bal-spent" placeholder="למשל: 60" class="field mono" style="font-weight:900;font-size:18px" />
          </div>
          <div class="vch-bal-presets">
            ${presets.map(n => `<button type="button" data-act="v683-bal-preset" data-val="${n}" class="vch-bal-preset-btn">−₪${n}</button>`).join('')}
            <button type="button" data-act="v683-bal-preset" data-val="${curStr}" class="vch-bal-preset-btn is-all">✅ מומש הכל (${formatILS(curAg)})</button>
          </div>
          <div style="text-align:center;font-size:11px;font-weight:800;color:var(--text-3)">— או הזן ישירות יתרה שנותרה —</div>
        ` : ''}
        <label><span class="lbl">יתרה חדשה שנותרה בשובר (₪)</span>
          <input type="number" step="0.01" min="0" inputmode="decimal" id="vch-bal-new" value="${curStr}" class="field mono" style="font-weight:900" />
        </label>
        <button type="submit" id="vch-bal-submit-btn" class="btn-emerald" style="width:100%;padding:13px;font-size:14px">💾 שמור יתרה מעודכנת</button>
      </form>
      ${hist.length ? `
        <div class="stack-sm" style="margin-top:4px">
          <span class="lbl">היסטוריית מימושים (${hist.length})</span>
          ${hist.map(h => `
            <div class="peek-item" style="padding:7px 10px">
              <span style="font-size:12px;font-weight:700">${USERS[h.by]?.avatar || ''} מומש חלקית • ${esc(formatShortHebDate(String(h.at || '').slice(0, 10)))}</span>
              <strong class="mono" style="color:var(--teal)">−${formatILS(h.amountAgorot)}</strong>
            </div>
          `).join('')}
        </div>
      ` : ''}
    `;
  };

  Proto.openVoucherLightbox = function (voucherId) {
    const v = this.vouchersMap?.[voucherId];
    if (!v) return;
    if (!v.imageId) {
      this.activeVoucherDetailId = v.id;
      this.sheet = 'v681-voucher-detail';
      this.renderSheet();
      this.renderNav();
      return;
    }
    this.activeVoucherLightboxId = v.id;
    this.voucherLightboxZoom = false;
    this.sheet = 'v681-voucher-lightbox';
    this.renderSheet();
    this.renderNav();

    loadVoucherImage(v.imageId).then(({ dataUrl, error }) => {
      if (this.sheet !== 'v681-voucher-lightbox' || this.activeVoucherLightboxId !== v.id) return;
      const stage = document.getElementById('vch-lb-stage');
      if (!stage) return;
      if (dataUrl) {
        stage.innerHTML = `<img id="vch-lb-img" src="${dataUrl}" data-act="v681-lb-toggle-zoom" alt="${esc(getVoucherFullLabel(v))}" class="vch-lb-img" />`;
      } else if (error === 'auth') {
        stage.innerHTML = `
          <div class="vch-lb-status">
            <div style="font-size:32px">🔒</div>
            <div>Firebase חסם את קריאת צילום המסך (_media).</div>
            <div style="font-size:11.5px;opacity:.85">עדכן את ה-Rules ב-Firebase Console פעם אחת בלבד:</div>
            <button type="button" data-act="v681-copy-media-rules" class="btn-primary" style="padding:10px 16px">📋 העתק Firebase Rules המעודכנים</button>
          </div>
        `;
      } else {
        stage.innerHTML = `
          <div class="vch-lb-status">
            <div style="font-size:30px">⚠️</div>
            <div>לא הצלחתי לטעון את צילום המסך (${error === 'offline' ? 'אין קליטה' : 'לא נמצא בענן'}).</div>
            <button type="button" data-act="v681-edit-voucher" data-id="${esc(v.id)}" class="btn-primary" style="padding:9px 14px">📷 צרף מחדש צילום מסך</button>
          </div>
        `;
      }
    });
  };

  Proto.buildVoucherLightboxHTML = function () {
    const v = this.vouchersMap?.[this.activeVoucherLightboxId];
    if (!v) return '';
    const exp = getVoucherExpiryInfo(v.expiryDate);
    const primary = getVoucherPrimaryName(v);
    const desc = getVoucherDesc(v);
    const initAg = Math.max(v.initialAmountAgorot || 0, v.amountAgorot || 0);
    const usedAg = Math.max(0, initAg - (v.amountAgorot || 0));
    return `
      <div id="vch-lightbox-backdrop" class="vch-lightbox-backdrop">
        <div class="vch-lb-top">
          <div style="min-width:0;flex:1">
            <div class="truncate" style="font-size:15.5px;font-weight:900">🎟️ ${esc(primary)}${desc ? ` • ${esc(desc)}` : ''}</div>
            <div style="font-size:11.5px;color:#cbd5e1;margin-top:1px">
              ${v.amountAgorot > 0 ? `נותרו: <strong class="mono" style="color:#ffffff">${formatILS(v.amountAgorot)}</strong>${usedAg > 0 ? ` (מומש ${formatILS(usedAg)})` : ''}` : 'גע בתמונה להגדלה (זום לברקוד)'}
              ${exp.label ? ` • ${esc(exp.label)}` : ''}
            </div>
          </div>
          <button type="button" data-act="close-sheet" class="close-btn" style="background:rgba(255,255,255,0.16);color:#ffffff">✕</button>
        </div>

        ${v.code ? `
          <div class="vch-lb-code-bar">
            <span class="mono truncate" dir="ltr">קוד: ${esc(v.code)}</span>
            <button type="button" data-act="copy-val" data-val="${esc(v.code)}" class="mini-act indigo" style="flex-shrink:0">📋 העתק</button>
          </div>
        ` : ''}

        <div id="vch-lb-stage" class="vch-lb-stage">
          <div class="vch-lb-status">
            <div style="font-size:28px">⏳</div>
            <div>טוען צילום מסך...</div>
          </div>
        </div>

        <div class="vch-lb-bottom">
          <button type="button" data-act="v681-open-balance" data-id="${esc(v.id)}" class="vch-lb-btn"><span>💸</span><span>מומש חלקית</span></button>
          <button type="button" data-act="v681-edit-voucher" data-id="${esc(v.id)}" class="vch-lb-btn"><span>✏️</span><span>ערוך</span></button>
          <button type="button" data-act="v681-lb-mark-used" data-id="${esc(v.id)}" class="vch-lb-btn is-emerald"><span>${v.used ? '↺' : '✅'}</span><span>${v.used ? 'החזר' : 'נוצל'}</span></button>
          <button type="button" data-act="v681-del-voucher" data-id="${esc(v.id)}" class="vch-lb-btn is-rose"><span>🗑️</span><span>מחק</span></button>
        </div>
      </div>
    `;
  };

  const prevRenderSheetV681 = Proto.renderSheet;
  Proto.renderSheet = function (...args) {
    const root = document.getElementById('sheet-root');
    if (this.sheet === 'v681-voucher-lightbox') {
      if (root) root.innerHTML = this.buildVoucherLightboxHTML();
      this.syncBodyScrollLock();
      document.documentElement.classList.remove('is-peeking-hold');
      return;
    }
    if (this.sheet === 'v681-voucher-form') {
      if (root) root.innerHTML = `<div id="sheet-backdrop" class="sheet-backdrop"><div class="sheet-panel">${this.buildVoucherFormSheet()}</div></div>`;
      this.syncBodyScrollLock();
      document.documentElement.classList.remove('is-peeking-hold');
      updateVoucherFormRemainingPreview();
      return;
    }
    if (this.sheet === 'v681-voucher-detail') {
      if (root) root.innerHTML = `<div id="sheet-backdrop" class="sheet-backdrop"><div class="sheet-panel">${this.buildVoucherDetailSheet()}</div></div>`;
      this.syncBodyScrollLock();
      document.documentElement.classList.remove('is-peeking-hold');
      return;
    }
    if (this.sheet === 'v681-voucher-balance') {
      if (root) root.innerHTML = `<div id="sheet-backdrop" class="sheet-backdrop"><div class="sheet-panel">${this.buildVoucherBalanceSheet()}</div></div>`;
      this.syncBodyScrollLock();
      document.documentElement.classList.remove('is-peeking-hold');
      updateVoucherBalanceLivePreview();
      setTimeout(() => { try { document.getElementById('vch-bal-spent')?.focus() || document.getElementById('vch-bal-new')?.focus(); } catch {} }, 40);
      return;
    }
    return prevRenderSheetV681.apply(this, args);
  };

  // --- F. Tools Sheet (Add Vouchers Toggle + Version), Cloud Sheet (Rules with `_media`), Export JSON ---
  const prevBuildToolsV681 = Proto.buildToolsSheet;
  Proto.buildToolsSheet = function (...args) {
    let html = prevBuildToolsV681.apply(this, args);
    const vchToggle = `
      <button type="button" data-act="toggle-hub-tile" data-key="vouchers" class="switch-row">
        <div style="text-align:right"><div style="font-size:12px;font-weight:800">🎟️ שוברים וצילומי מסך</div><div style="font-size:10px;color:var(--text-2)">רשימת שוברים עם צילומי מסך לשליפה מהירה בקופה</div></div>
        <span class="toggle-pill ${this.hubTiles.vouchers !== false ? 'on' : ''}"></span>
      </button>
    `;
    if (!html.includes('data-key="vouchers"')) {
      html = html.replace(
        '<button type="button" data-act="toggle-hub-tile" data-key="radar"',
        `${vchToggle}<button type="button" data-act="toggle-hub-tile" data-key="radar"`
      );
    }
    return html;
  };

  const upgradeCloudSheetForV681 = (origFn) => function (...args) {
    let html = origFn.apply(this, args);
    const rulesWithMedia = buildV681FirebaseRules(this.cloudSecret);
    // Replace any displayed Firebase rules code-box with the updated Rules that include `_media`!
    html = html.replace(
      /<div class="code-box">\{\s*&quot;rules&quot;:[\s\S]*?<\/div>/g,
      `<div class="code-box">${esc(rulesWithMedia)}</div>`
    );
    return html;
  };

  const prevInstallV681Sheets = Proto._installV64SheetWrappers;
  Proto._installV64SheetWrappers = function () {
    const out = prevInstallV681Sheets ? prevInstallV681Sheets.call(this) : undefined;
    if (Proto.buildQuickAddSheet && !Proto.buildQuickAddSheet._v681Wrapped) {
      const w = upgradeQuickAddSheetForV681(Proto.buildQuickAddSheet);
      w._v681Wrapped = true;
      Proto.buildQuickAddSheet = w;
    }
    if (Proto.syncQuickSheetUI && !Proto.syncQuickSheetUI._v681Wrapped) {
      const w = upgradeSyncQuickSheetForV681(Proto.syncQuickSheetUI);
      w._v681Wrapped = true;
      Proto.syncQuickSheetUI = w;
    }
    if (Proto.updateExpenseImpactLive && !Proto.updateExpenseImpactLive._v681Wrapped) {
      const w = upgradeExpenseImpactForV681(Proto.updateExpenseImpactLive);
      w._v681Wrapped = true;
      Proto.updateExpenseImpactLive = w;
    }
    if (Proto.buildEditExpenseSheet && !Proto.buildEditExpenseSheet._v681Wrapped) {
      const w = upgradeEditExpenseForV681(Proto.buildEditExpenseSheet);
      w._v681Wrapped = true;
      Proto.buildEditExpenseSheet = w;
    }
    if (Proto.buildCloudSheet && !Proto.buildCloudSheet._v681Wrapped) {
      const w = upgradeCloudSheetForV681(Proto.buildCloudSheet);
      w._v681Wrapped = true;
      Proto.buildCloudSheet = w;
    }
    return out;
  };
  if (app._sheetsLoaded) {
    Proto._installV64SheetWrappers();
  }

  // --- G. Event Listeners (Clicks, Inputs, File Uploads & Form Submits for v6.8.1) ---
  document.addEventListener('click', (e) => {
    const btn = e.target?.closest?.('[data-act]');
    if (!btn) return;
    const act = btn.dataset.act;

    // 1. Quick Expense 4-Pill Bar ("אני שילמתי" | "עדי שילמה" | "🏦 למשותף" | "⚙️ עוד")
    if (act === 'v681-qa-payer-self' && app.quickExpenseDraft) {
      e.preventDefault(); e.stopImmediatePropagation();
      const me = app.user === 'adi' ? 'adi' : 'ronen';
      app.quickExpenseDraft.paymentMethod = 'personal';
      app.quickExpenseDraft.paidBy = me;
      if (app.quickExpenseDraft.splitType === 'to_joint' || app.quickExpenseDraft.splitType === 'joint_transfer') {
        app.quickExpenseDraft.splitType = 'equal';
      }
      app.syncQuickSheetUI();
      return;
    }
    if (act === 'v681-qa-payer-other' && app.quickExpenseDraft) {
      e.preventDefault(); e.stopImmediatePropagation();
      const other = app.user === 'adi' ? 'ronen' : 'adi';
      app.quickExpenseDraft.paymentMethod = 'personal';
      app.quickExpenseDraft.paidBy = other;
      if (app.quickExpenseDraft.splitType === 'to_joint' || app.quickExpenseDraft.splitType === 'joint_transfer') {
        app.quickExpenseDraft.splitType = 'equal';
      }
      app.syncQuickSheetUI();
      return;
    }
    if (act === 'v681-qa-tojoint-mode' && app.quickExpenseDraft) {
      e.preventDefault(); e.stopImmediatePropagation();
      const ed = app.quickExpenseDraft;
      const isAlready = ed.paymentMethod !== 'joint_card' && (ed.splitType === 'to_joint' || ed.splitType === 'joint_transfer');
      if (isAlready) {
        ed.splitType = 'equal';
      } else {
        ed.paymentMethod = 'personal';
        ed.splitType = 'to_joint';
        if (ed.paidBy !== 'ronen' && ed.paidBy !== 'adi') {
          ed.paidBy = app.user === 'adi' ? 'adi' : 'ronen';
        }
      }
      app.syncQuickSheetUI();
      return;
    }
    if (act === 'v681-qa-tj-who' && app.quickExpenseDraft) {
      e.preventDefault(); e.stopImmediatePropagation();
      app.quickExpenseDraft.paidBy = btn.dataset.val === 'adi' ? 'adi' : 'ronen';
      app.syncQuickSheetUI();
      return;
    }

    // 2. Updated Firebase Rules Copy (always includes BOTH data path + `_media` path!)
    if (act === 'copy-firebase-rules' || act === 'copy-dynamic-firebase-rules' || act === 'v681-copy-media-rules') {
      e.preventDefault(); e.stopImmediatePropagation();
      app.copyText(buildV681FirebaseRules(app.cloudSecret));
      return;
    }

    // 3. Export JSON Backup (includes `vouchers`!)
    if (act === 'export-json') {
      e.preventDefault(); e.stopImmediatePropagation();
      const payload = JSON.stringify({
        version: V65_VERSION,
        exportedAt: new Date().toISOString(),
        tasks: app.tasksList,
        shopping: app.shoppingList,
        shop_stats: Object.values(app.shopStatsMap || {}),
        expenses: app.expensesList,
        trips: app.tripsList,
        trip_expenses: app.tripExpensesList,
        events: app.eventsList,
        work_schedule: app.workSchedules,
        vouchers: app.vouchersList
      }, null, 2);
      const fname = `pulse-duo-backup-${todayISO(0)}.json`;
      const mime = 'application/json;charset=utf-8';
      const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
      const fallbackDownload = () => {
        const blob = new Blob([payload], { type: mime });
        const a = document.createElement('a');
        const u = URL.createObjectURL(blob);
        a.href = u;
        a.download = fname;
        a.style.display = 'none';
        document.body.appendChild(a);
        a.click();
        setTimeout(() => { URL.revokeObjectURL(u); a.remove(); }, 5000);
        app.toast(`קובץ גיבוי v${V65_VERSION} ירד (כולל שוברים) 💾`, 'emerald');
      };
      if (isIOS && typeof File !== 'undefined' && navigator.share && navigator.canShare) {
        try {
          const file = new File([payload], fname, { type: mime });
          if (navigator.canShare({ files: [file] })) {
            navigator.share({ files: [file], title: `גיבוי Pulse Duo v${V65_VERSION}` }).catch(err => {
              if (!err || err.name !== 'AbortError') fallbackDownload();
            });
            return;
          }
        } catch {}
      }
      fallbackDownload();
      return;
    }

    // 3b. Strict Waiting-Only PWA update check (never prompts refresh while still downloading!)
    if (act === 'check-app-update') {
      e.preventDefault(); e.stopImmediatePropagation();
      if (!('serviceWorker' in navigator)) { app.toast('מרענן את הדף...', 'indigo'); setTimeout(() => location.reload(), 300); return; }
      app.toast('בודק עדכונים מול GitHub... 🔄', 'indigo');
      navigator.serviceWorker.getRegistration().then(reg => {
        if (!reg) { location.reload(); return; }
        app._swReg = reg;
        const watchInstalling = (worker) => {
          if (!worker) return;
          app.toast('⏳ מוריד גרסה חדשה ברקע — המתן רגע...', 'indigo', null, 4500);
          worker.addEventListener('statechange', () => {
            if (worker.state === 'installed' && navigator.serviceWorker.controller) {
              app._swUpdateNotified = false;
              app.notifyUpdateReady(true);
            }
          });
        };
        if (reg.waiting) {
          app._swUpdateNotified = false;
          app.notifyUpdateReady(true);
          return;
        }
        if (reg.installing) {
          watchInstalling(reg.installing);
          return;
        }
        return reg.update().then(() => {
          if (reg.waiting) {
            app._swUpdateNotified = false;
            app.notifyUpdateReady(true);
          } else if (reg.installing) {
            watchInstalling(reg.installing);
          } else {
            app.toast(`אתה על הגרסה העדכנית (v${V65_VERSION}) ✅`, 'emerald');
          }
        });
      }).catch(() => app.toast('לא ניתן לבדוק עדכון באופליין', 'amber'));
      return;
    }

    if (act === 'test-ntfy') {
      e.preventDefault(); e.stopImmediatePropagation();
      const topic = document.getElementById('hub-ntfy-topic')?.value.trim() || app.settings.ntfyTopic;
      if (!topic) { app.toast('הזן קודם שם ערוץ סודי', 'amber'); return; }
      AlertEngine.sendNtfyPush(topic, `⚡ בדיקת Push מ-Pulse Duo v${V65_VERSION}!`).then(ok => app.toast(ok ? 'הודעת בדיקה נשלחה! 📱' : 'שגיאה בשליחה ל-ntfy', ok ? 'emerald' : 'rose'));
      return;
    }

    if (act === 'v685-peek-open-tojoint') {
      e.preventDefault(); e.stopImmediatePropagation();
      app.closePeek({ keepScrollLock: true });
      app._v68ToJointWho = app.user === 'adi' ? 'adi' : 'ronen';
      app.sheet = 'settle-joint';
      app.renderSheet();
      app.renderNav();
      return;
    }

    if (act === 'v684-clear-used-vouchers') {
      e.preventDefault(); e.stopImmediatePropagation();
      const usedList = app.vouchersList.filter(v => v.used);
      if (!usedList.length) return;
      const backups = usedList.map(v => JSON.parse(JSON.stringify(v)));
      for (const v of backups) {
        delete app.vouchersMap[v.id];
        app.cloud.atomicWrite('vouchers', v.id, null);
      }
      app.showUsedVouchers = false;
      app.logAudit('ניקה/תה ארכיון שוברים', `${backups.length} שוברים`);
      app.saveLocal('vouchers', 'audit');
      app.renderMainPreservingFocus();
      app.refreshPeekIfOpen();
      let undone = false;
      const mediaTimer = setTimeout(() => {
        if (undone) return;
        for (const v of backups) {
          if (v.imageId) deleteVoucherMedia(v.imageId);
        }
      }, 7500);
      app.toast(`🧹 נוקו ${backups.length} שוברים מהארכיון (כולל צילומי מסך)`, 'emerald', {
        label: '↩️ בטל',
        onClick: () => {
          undone = true;
          clearTimeout(mediaTimer);
          for (const v of backups) {
            app.vouchersMap[v.id] = v;
            app.cloud.atomicWrite('vouchers', v.id, v);
          }
          app.saveLocal('vouchers');
          app.renderMainPreservingFocus();
          app.toast('ארכיון השוברים שוחזר ✨', 'indigo');
        }
      }, 7000);
      return;
    }

    // 4. Vouchers Actions (v6.8.1 + v6.8.3 Filters, AI Scan, Split Date & Partial Redemption)
    if (act === 'v683-vch-clear-search') {
      e.preventDefault(); e.stopImmediatePropagation();
      app.voucherSearch = '';
      app.renderMain();
      return;
    }
    if (act === 'v683-vch-filter-exp') {
      e.preventDefault(); e.stopImmediatePropagation();
      app.voucherFilterExpiry = btn.dataset.val || 'all';
      app.renderMain();
      return;
    }
    if (act === 'v683-vch-filter-merchant') {
      e.preventDefault(); e.stopImmediatePropagation();
      app.voucherFilterMerchant = btn.dataset.val || 'all';
      app.renderMain();
      return;
    }
    if (act === 'v683-vch-cycle-sort') {
      e.preventDefault(); e.stopImmediatePropagation();
      const order = ['expiry', 'amount', 'recent'];
      const curIdx = order.indexOf(app.voucherSort || 'expiry');
      app.voucherSort = order[(curIdx + 1) % order.length];
      app.renderMain();
      return;
    }
    if (act === 'v683-vch-reset-filters') {
      e.preventDefault(); e.stopImmediatePropagation();
      app.voucherSearch = '';
      app.voucherFilterExpiry = 'all';
      app.voucherFilterMerchant = 'all';
      app.renderMain();
      return;
    }
    if (act === 'v683-vch-clear-date' && app.voucherDraft) {
      e.preventDefault(); e.stopImmediatePropagation();
      captureVoucherFormDraftFromDOM();
      app.voucherDraft.expDay = '';
      app.voucherDraft.expMonth = '';
      app.voucherDraft.expYear = '';
      app.renderSheet();
      return;
    }
    if (act === 'v683-vch-rescan-ai' && app.voucherDraft) {
      e.preventDefault(); e.stopImmediatePropagation();
      captureVoucherFormDraftFromDOM();
      const d = app.voucherDraft;
      (async () => {
        let src = d.scanImageDataUrl || d.newImageDataUrl || d.existingImageDataUrl || '';
        const useHd = Boolean(d._rawFile);
        if (useHd) {
          try {
            d.aiStatus = 'scanning';
            d.aiMessage = '🔍 מכין גרסת HD וסורק במודל חזק...';
            if (app.sheet === 'v681-voucher-form') app.renderSheet();
            const hdComp = await compressVoucherImage(d._rawFile, { hdMode: true, scanOnly: true, ignoreCrop: Boolean(d.hdRetryUsed) });
            d.hdRetryUsed = !d.hdRetryUsed;
            d.scanImageDataUrl = hdComp.scanDataUrl;
            d.scanKb = hdComp.scanKb;
            d.scanDims = hdComp.scanDims;
            src = hdComp.scanDataUrl;
          } catch {}
        }
        if (src) {
          runVoucherAIScanOnDraft(src, true, { forceRefresh: true, hdRetry: true, skipPreRender: useHd });
        } else if (d.imageId) {
          loadVoucherImage(d.imageId).then(r => {
            if (r.dataUrl && app.voucherDraft) {
              app.voucherDraft.existingImageDataUrl = r.dataUrl;
              runVoucherAIScanOnDraft(r.dataUrl, true, { forceRefresh: true, hdRetry: true });
            } else {
              app.toast('לא ניתן לטעון את התמונה לסריקה', 'amber');
            }
          });
        }
      })();
      return;
    }
    if (act === 'v687-vch-copy-diag' && app.voucherDraft) {
      e.preventDefault(); e.stopImmediatePropagation();
      const d = app.voucherDraft;
      const payload = [
        `Pulse Duo v${V65_VERSION} Vision Diag`,
        d.aiProvider ? `Provider: ${d.aiProvider}${d.aiModel ? ` (${d.aiModel})` : ''}` : '',
        d.aiDurationMs > 0 ? `Duration: ${(d.aiDurationMs / 1000).toFixed(2)}s` : '',
        d.scanKb > 0 ? `ScanImg: ${d.scanKb}KB (${d.scanDims || ''})${d.hasBrightCrop ? ' [bright-crop]' : ''}` : '',
        d.aiFallbackNote ? `Log: ${d.aiFallbackNote}` : '',
        d.aiRawText ? `OCR:\n${d.aiRawText}` : ''
      ].filter(Boolean).join('\n');
      const doneCopy = () => app.toast('📋 הדיאגנוסטיקה הועתקה ללוח', 'emerald');
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        navigator.clipboard.writeText(payload).then(doneCopy).catch(() => {
          try {
            const ta = document.createElement('textarea');
            ta.value = payload;
            ta.style.cssText = 'position:fixed;opacity:0;pointer-events:none';
            document.body.appendChild(ta);
            ta.select();
            document.execCommand('copy');
            ta.remove();
            doneCopy();
          } catch { app.toast('לא ניתן להעתיק אוטומטית', 'amber'); }
        });
      } else {
        try {
          const ta = document.createElement('textarea');
          ta.value = payload;
          ta.style.cssText = 'position:fixed;opacity:0;pointer-events:none';
          document.body.appendChild(ta);
          ta.select();
          document.execCommand('copy');
          ta.remove();
          doneCopy();
        } catch { app.toast('לא ניתן להעתיק אוטומטית', 'amber'); }
      }
      return;
    }
    if (act === 'v687-vch-toggle-text-paste' && app.voucherDraft) {
      e.preventDefault(); e.stopImmediatePropagation();
      captureVoucherFormDraftFromDOM();
      app.voucherDraft.showTextPaste = true;
      app.renderSheet();
      const focusBox = () => {
        const ta = document.getElementById('vch-paste-text-input');
        if (ta) ta.focus();
      };
      if (navigator.clipboard && typeof navigator.clipboard.readText === 'function') {
        navigator.clipboard.readText().then(txt => {
          const clean = String(txt || '').trim();
          if (clean && clean.length >= 6 && app.voucherDraft && app.voucherDraft.showTextPaste && !app.voucherDraft.pasteTextDraft) {
            app.voucherDraft.pasteTextDraft = clean.slice(0, 1500);
            const ta = document.getElementById('vch-paste-text-input');
            if (ta) ta.value = app.voucherDraft.pasteTextDraft;
          }
          focusBox();
        }).catch(focusBox);
      } else {
        setTimeout(focusBox, 40);
      }
      return;
    }
    if (act === 'v687-vch-close-text-paste' && app.voucherDraft) {
      e.preventDefault(); e.stopImmediatePropagation();
      captureVoucherFormDraftFromDOM();
      app.voucherDraft.showTextPaste = false;
      app.renderSheet();
      return;
    }
    if (act === 'v687-vch-parse-text' && app.voucherDraft) {
      e.preventDefault(); e.stopImmediatePropagation();
      captureVoucherFormDraftFromDOM();
      const ta = document.getElementById('vch-paste-text-input');
      const rawTxt = String(ta?.value || app.voucherDraft.pasteTextDraft || '').trim();
      if (!rawTxt) {
        app.toast('הדבק קודם את טקסט השובר בתיבה', 'amber');
        return;
      }
      const parsed = parseVoucherFromFreeText(rawTxt);
      if (!parsed) {
        app.toast('לא זוהו פרטי שובר בטקסט — נסה להדביק הודעה מלאה יותר', 'amber');
        return;
      }
      app.voucherDraft.pasteTextDraft = rawTxt;
      app.voucherDraft.showTextPaste = false;
      const cnt = applyParsedVoucherToDraft(parsed, {
        overwriteExisting: true,
        providerLabel: 'פיענוח מקומי',
        modelUsed: 'אופליין',
        fallbackNote: ''
      });
      app.renderSheet();
      updateVoucherFormRemainingPreview();
      app.toast(cnt ? `✨ מולאו ${cnt} שדות מטקסט השובר (אופליין)` : 'הטקסט נקרא — השלם פרטים חסרים', 'emerald');
      return;
    }
    if (act === 'v683-vch-paste-photo' && app.voucherDraft) {
      e.preventDefault(); e.stopImmediatePropagation();
      captureVoucherFormDraftFromDOM();
      (async () => {
        try {
          if (!navigator.clipboard || typeof navigator.clipboard.read !== 'function') {
            app.toast('הדפדפן לא תומך בהדבקת תמונה מהלוח — בחר מהגלריה', 'amber');
            return;
          }
          const items = await navigator.clipboard.read();
          let imgBlob = null;
          for (const it of items) {
            const imgType = it.types.find(t => t.startsWith('image/'));
            if (imgType) { imgBlob = await it.getType(imgType); break; }
          }
          if (!imgBlob) {
            app.toast('אין צילום מסך בלוח ההעתקה — העתק תמונה קודם או בחר מהגלריה', 'amber');
            return;
          }
          const comp = await compressVoucherImage(imgBlob);
          const d = app.voucherDraft;
          d.newImageDataUrl = comp.dataUrl;
          d.scanImageDataUrl = comp.scanDataUrl || comp.dataUrl;
          d.scanKb = comp.scanKb || comp.kb;
          d.scanDims = comp.scanDims || '';
          d.hasBrightCrop = Boolean(comp.hasBrightCrop);
          d.hdRetryUsed = false;
          d._rawFile = imgBlob;
          d.newImageKb = comp.kb;
          d.removeExistingImage = false;
          d.aiStatus = 'scanning';
          d.aiDurationMs = 0;
          d.aiRawText = '';
          d.aiFallbackNote = '';
          d.aiMessage = '⚡ AI סורק את השובר...';
          app.renderSheet();
          app.toast(`📋 צילום הודבק (${comp.kb}KB) — סורק...`, 'emerald');
          runVoucherAIScanOnDraft(d.scanImageDataUrl, false, { skipPreRender: true });
        } catch {
          app.toast('אין הרשאה לקרוא מהלוח — בחר מהגלריה', 'amber');
        }
      })();
      return;
    }
    if (act === 'v683-bal-preset' && app.voucherBalanceId) {
      e.preventDefault(); e.stopImmediatePropagation();
      const v = app.vouchersMap?.[app.voucherBalanceId];
      if (!v) return;
      const spent = Math.max(0, parseFloat(btn.dataset.val || '0') || 0);
      const spIn = document.getElementById('vch-bal-spent');
      const nwIn = document.getElementById('vch-bal-new');
      if (spIn) spIn.value = String(spent);
      if (nwIn) nwIn.value = String(Math.max(0, +((v.amountAgorot / 100) - spent).toFixed(2)));
      updateVoucherBalanceLivePreview();
      FeedbackEngine.play('pop', app.settings.soundEnabled);
      return;
    }
    if (act === 'v683-peek-redeem-voucher') {
      e.preventDefault(); e.stopImmediatePropagation();
      const id = btn.dataset.id;
      app.closePeek();
      if (id && app.vouchersMap?.[id]) {
        app.voucherBalanceId = id;
        app.sheet = 'v681-voucher-balance';
        app.renderSheet();
        app.renderNav();
      }
      return;
    }
    if (act === 'v681-open-add-voucher') {
      e.preventDefault(); e.stopImmediatePropagation();
      app.openVoucherFormSheet(null);
      return;
    }
    if (act === 'v681-open-voucher') {
      e.preventDefault(); e.stopImmediatePropagation();
      const id = btn.dataset.id;
      if (id) app.openVoucherLightbox(id);
      return;
    }
    if (act === 'v681-peek-open-voucher') {
      e.preventDefault(); e.stopImmediatePropagation();
      const id = btn.dataset.id;
      app.closePeek();
      if (id) app.openVoucherLightbox(id);
      return;
    }
    if (act === 'v681-peek-to-vouchers') {
      e.preventDefault(); e.stopImmediatePropagation();
      app.closePeek();
      app.userNavigated = true;
      app.tab = 'vouchers';
      app.renderHeader();
      app.renderMain();
      app.renderNav();
      window.scrollTo(0, 0);
      return;
    }
    if (act === 'v681-edit-voucher') {
      e.preventDefault(); e.stopImmediatePropagation();
      const id = btn.dataset.id;
      if (id) app.openVoucherFormSheet(id);
      return;
    }
    if (act === 'v681-open-balance') {
      e.preventDefault(); e.stopImmediatePropagation();
      const id = btn.dataset.id;
      if (!id || !app.vouchersMap?.[id]) return;
      app.voucherBalanceId = id;
      app.sheet = 'v681-voucher-balance';
      app.renderSheet();
      app.renderNav();
      return;
    }
    if (act === 'v681-toggle-voucher-used') {
      e.preventDefault(); e.stopImmediatePropagation();
      const id = btn.dataset.id;
      if (!id) return;
      app.toggleVoucherUsed(id);
      if (app.sheet === 'v681-voucher-detail') {
        app.sheet = null;
        app.renderSheet();
        app.renderNav();
      }
      return;
    }
    if (act === 'v681-lb-mark-used') {
      e.preventDefault(); e.stopImmediatePropagation();
      const id = btn.dataset.id;
      if (!id) return;
      app.sheet = null;
      app.renderSheet();
      app.renderNav();
      app.toggleVoucherUsed(id);
      return;
    }
    if (act === 'v681-del-voucher') {
      e.preventDefault(); e.stopImmediatePropagation();
      const id = btn.dataset.id;
      if (!id) return;
      app.sheet = null;
      app.editingVoucherId = null;
      app.voucherDraft = null;
      app.activeVoucherLightboxId = null;
      app.renderSheet();
      app.renderNav();
      app.deleteVoucher(id, true);
      return;
    }
    if (act === 'v681-vch-clear-photo' && app.voucherDraft) {
      e.preventDefault(); e.stopImmediatePropagation();
      app._vchScanSeq++;
      captureVoucherFormDraftFromDOM();
      app.voucherDraft.newImageDataUrl = '';
      app.voucherDraft.scanImageDataUrl = '';
      app.voucherDraft.scanKb = 0;
      app.voucherDraft.scanDims = '';
      app.voucherDraft.hasBrightCrop = false;
      app.voucherDraft.hdRetryUsed = false;
      app.voucherDraft._rawFile = null;
      app.voucherDraft.newImageKb = 0;
      app.voucherDraft.existingImageDataUrl = '';
      app.voucherDraft.removeExistingImage = true;
      app.voucherDraft.aiStatus = 'idle';
      app.voucherDraft.aiMessage = '';
      app.voucherDraft.aiProvider = '';
      app.voucherDraft.aiModel = '';
      app.voucherDraft.aiDurationMs = 0;
      app.voucherDraft.aiRawText = '';
      app.voucherDraft.aiFallbackNote = '';
      app.renderSheet();
      return;
    }
    if (act === 'v681-lb-toggle-zoom') {
      e.preventDefault(); e.stopImmediatePropagation();
      const img = document.getElementById('vch-lb-img');
      if (img) {
        app.voucherLightboxZoom = !app.voucherLightboxZoom;
        img.classList.toggle('is-zoomed', app.voucherLightboxZoom);
      }
      return;
    }
    if (act === 'v681-toggle-used-vouchers') {
      e.preventDefault(); e.stopImmediatePropagation();
      app.showUsedVouchers = !app.showUsedVouchers;
      app.renderMain();
      return;
    }
    if (act === 'v681-sync-pending-media') {
      e.preventDefault(); e.stopImmediatePropagation();
      app.toast('מסנכרן צילומי מסך לענן... ☁️', 'indigo');
      flushPendingVoucherMedia(false).then(cnt => {
        if (cnt === 0) {
          if (app._vchMediaAuthBlocked) {
            app.toast('🔒 Firebase עדיין חוסם את _media — הדבק את ה-Rules ב-Firebase Console ולחץ Publish', 'rose', null, 7000);
          } else {
            app.toast('כל צילומי המסך כבר מסונכרנים ✨', 'emerald');
          }
        }
        if (app.tab === 'vouchers') app.renderMainPreservingFocus();
      });
      return;
    }
  }, true);

  // Input Handlers (Search Vouchers, Split Date Auto-Advance, Form Partial Preview & 2-Way Balance Sync)
  document.addEventListener('input', (e) => {
    const el = e.target;
    if (el?.id === 'vch-search-input') {
      app.voucherSearch = el.value;
      app.renderMainPreservingFocus();
      return;
    }
    if (el?.id === 'vch-exp-day') {
      const clean = el.value.replace(/\D/g, '').slice(0, 2);
      if (el.value !== clean) el.value = clean;
      if (clean.length === 2) {
        const dNum = parseInt(clean, 10);
        if (dNum >= 1 && dNum <= 31) document.getElementById('vch-exp-month')?.focus();
      }
      return;
    }
    if (el?.id === 'vch-exp-month') {
      const clean = el.value.replace(/\D/g, '').slice(0, 2);
      if (el.value !== clean) el.value = clean;
      if (clean.length === 2) {
        const mNum = parseInt(clean, 10);
        if (mNum >= 1 && mNum <= 12) document.getElementById('vch-exp-year')?.focus();
      }
      return;
    }
    if (el?.id === 'vch-exp-year') {
      const clean = el.value.replace(/\D/g, '').slice(0, 4);
      if (el.value !== clean) el.value = clean;
      return;
    }
    if (el?.id === 'vch-amount' || el?.id === 'vch-redeemed') {
      updateVoucherFormRemainingPreview();
      return;
    }
    if (el?.id === 'vch-bal-spent' && app.voucherBalanceId) {
      const v = app.vouchersMap?.[app.voucherBalanceId];
      const newIn = document.getElementById('vch-bal-new');
      if (v && newIn) {
        const spent = Math.max(0, parseFloat(el.value) || 0);
        const rem = Math.max(0, +((v.amountAgorot / 100) - spent).toFixed(2));
        newIn.value = String(rem);
      }
      updateVoucherBalanceLivePreview();
      return;
    }
    if (el?.id === 'vch-bal-new' && app.voucherBalanceId) {
      const v = app.vouchersMap?.[app.voucherBalanceId];
      const spIn = document.getElementById('vch-bal-spent');
      if (v && spIn) {
        const nw = parseFloat(el.value);
        if (Number.isFinite(nw) && nw >= 0 && nw <= (v.amountAgorot / 100)) {
          const sp = +((v.amountAgorot / 100) - nw).toFixed(2);
          spIn.value = sp > 0 ? String(sp) : '';
        } else {
          spIn.value = '';
        }
      }
      updateVoucherBalanceLivePreview();
      return;
    }
  });

  // File Input Handlers (Add/Edit Voucher Photo + Auto AI Vision Scan + Direct Attach from Detail Sheet)
  document.addEventListener('change', async (e) => {
    const el = e.target;
    if (el?.id === 'vch-photo-input' && el.files?.[0] && app.voucherDraft) {
      const file = el.files[0];
      captureVoucherFormDraftFromDOM();
      try {
        const comp = await compressVoucherImage(file);
        const d = app.voucherDraft;
        if (!d) return;
        d.newImageDataUrl = comp.dataUrl;
        d.scanImageDataUrl = comp.scanDataUrl || comp.dataUrl;
        d.scanKb = comp.scanKb || comp.kb;
        d.scanDims = comp.scanDims || '';
        d.hasBrightCrop = Boolean(comp.hasBrightCrop);
        d.hdRetryUsed = false;
        d._rawFile = file;
        d.newImageKb = comp.kb;
        d.removeExistingImage = false;
        d.aiStatus = 'scanning';
        d.aiDurationMs = 0;
        d.aiRawText = '';
        d.aiFallbackNote = '';
        d.aiMessage = '⚡ AI סורק את השובר...';
        app.renderSheet();
        app.toast(`📷 צילום נטען (${comp.kb}KB) — סורק...`, 'emerald');
        runVoucherAIScanOnDraft(d.scanImageDataUrl, false, { skipPreRender: true });
      } catch {
        app.toast('לא הצלחתי לקרוא את התמונה — נסה תמונה אחרת', 'rose');
      }
      return;
    }

    if (el?.id === 'vch-attach-photo-input' && el.files?.[0]) {
      const vid = el.dataset.id;
      const v = vid ? app.vouchersMap?.[vid] : null;
      if (!v) return;
      try {
        const comp = await compressVoucherImage(el.files[0]);
        const newImgId = uid('img');
        await putMediaLocalCache(newImgId, comp.dataUrl);
        const upRes = await uploadMediaToCloud(newImgId, comp.dataUrl);
        app.saveVoucher({ ...v, imageId: newImgId }, 'צירף/ה צילום מסך לשובר');
        FeedbackEngine.play('complete', app.settings.soundEnabled);
        app.openVoucherLightbox(v.id);
        if (upRes.auth) {
          app.toast('📷 נשמר בטלפון! עדכן Firebase Rules (_media) לסנכרון לעדי', 'amber', null, 7500);
        } else {
          app.toast(`📷 צילום מסך צורף (${comp.kb}KB) וסונכרן!`, 'emerald');
        }
      } catch {
        app.toast('שגיאה בעיבוד התמונה', 'rose');
      }
      return;
    }
  });

  // Submit Handlers (Quick Expense To-Joint Default Title, Add/Edit Voucher & Partial Redemption)
  document.addEventListener('submit', async (e) => {
    const form = e.target;
    if (form?.id === 'quick-expense-form' && app.quickExpenseDraft?.splitType === 'to_joint') {
      const tIn = document.getElementById('qa-exp-title');
      if (tIn && !tIn.value.trim()) {
        tIn.value = 'כסף להעברה למשותף';
        app.quickExpenseDraft.title = 'כסף להעברה למשותף';
      }
      return;
    }
    if (form?.id === 'v681-voucher-form' && app.voucherDraft) {
      e.preventDefault();
      e.stopImmediatePropagation();
      const merchant = (document.getElementById('vch-merchant')?.value || '').trim();
      const title = (document.getElementById('vch-title')?.value || '').trim();
      if (!merchant && !title) {
        app.toast('הזן שם בית עסק לשובר', 'amber');
        document.getElementById('vch-merchant')?.focus();
        return;
      }

      const dateRes = assembleSplitDate(
        document.getElementById('vch-exp-day')?.value,
        document.getElementById('vch-exp-month')?.value,
        document.getElementById('vch-exp-year')?.value
      );
      if (!dateRes.ok) {
        app.toast(dateRes.error, 'amber');
        return;
      }
      const expiryDate = dateRes.iso;

      const initNum = Math.max(0, parseFloat(document.getElementById('vch-amount')?.value || '0') || 0);
      const redNum = Math.max(0, parseFloat(document.getElementById('vch-redeemed')?.value || '0') || 0);
      const initialAmountAgorot = Math.round(initNum * 100);
      const redeemedAgorot = Math.min(initialAmountAgorot, Math.round(redNum * 100));
      const amountAgorot = Math.max(0, initialAmountAgorot - redeemedAgorot);
      const autoMarkUsed = initialAmountAgorot > 0 && amountAgorot === 0;

      const code = (document.getElementById('vch-code')?.value || '').trim();
      const notes = (document.getElementById('vch-notes')?.value || '').trim();

      const existing = app.editingVoucherId ? app.vouchersMap?.[app.editingVoucherId] : null;
      const d = app.voucherDraft;
      let finalImageId = existing ? (existing.imageId || '') : '';
      let oldImageToDelete = '';
      let uploadAuthWarn = false;

      const subBtn = document.getElementById('vch-submit-btn');
      if (subBtn) { subBtn.disabled = true; subBtn.textContent = '⏳ שומר...'; }

      if (d.newImageDataUrl) {
        if (finalImageId) oldImageToDelete = finalImageId;
        finalImageId = uid('img');
        await putMediaLocalCache(finalImageId, d.newImageDataUrl);
        const upRes = await uploadMediaToCloud(finalImageId, d.newImageDataUrl);
        if (upRes.auth) uploadAuthWarn = true;
      } else if (d.removeExistingImage && finalImageId) {
        oldImageToDelete = finalImageId;
        finalImageId = '';
      }

      const saved = app.saveVoucher({
        ...(existing || {}),
        merchant,
        title,
        amountAgorot,
        initialAmountAgorot,
        expiryDate,
        code,
        notes,
        imageId: finalImageId,
        used: autoMarkUsed ? true : (existing ? existing.used : false),
        usedAt: autoMarkUsed ? new Date().toISOString() : (existing ? existing.usedAt : '')
      }, existing ? 'ערך/ה שובר' : 'הוסיף/ה שובר');

      if (oldImageToDelete) deleteVoucherMedia(oldImageToDelete);

      app._vchScanSeq++;
      app.sheet = null;
      app.editingVoucherId = null;
      app.voucherDraft = null;
      app.renderSheet();
      app.renderNav();
      FeedbackEngine.play('complete', app.settings.soundEnabled);

      const label = getVoucherFullLabel(saved);
      if (uploadAuthWarn) {
        app.toast(`🎟️ "${label}" נשמר! יש לעדכן Firebase Rules (_media) לסנכרון התמונה לעדי`, 'amber', {
          label: '📋 העתק Rules',
          onClick: () => app.copyText(buildV681FirebaseRules(app.cloudSecret))
        }, 8500);
      } else {
        app.toast(`🎟️ ${existing ? 'עודכן' : 'נשמר'}: "${label}"${finalImageId ? ' 🖼️' : ''}`, 'emerald');
      }
      return;
    }

    if (form?.id === 'v681-voucher-bal-form' && app.voucherBalanceId) {
      e.preventDefault();
      e.stopImmediatePropagation();
      const v = app.vouchersMap?.[app.voucherBalanceId];
      if (!v) return;
      const rawNew = String(document.getElementById('vch-bal-new')?.value ?? '').trim();
      if (rawNew === '' || !Number.isFinite(parseFloat(rawNew))) {
        app.toast('הזן יתרה תקינה (או 0 לאיפוס השובר)', 'amber');
        return;
      }
      const prevCopy = JSON.parse(JSON.stringify(v));
      const newVal = Math.max(0, parseFloat(rawNew));
      const nextAg = Math.round(newVal * 100);
      const spentAg = Math.max(0, (v.amountAgorot || 0) - nextAg);
      const markUsed = nextAg === 0 && (v.amountAgorot || 0) > 0;
      const nextRedemptions = Array.isArray(v.redemptions) ? [...v.redemptions] : [];
      if (spentAg > 0) {
        nextRedemptions.push({
          amountAgorot: spentAg,
          at: new Date().toISOString(),
          by: app.user === 'adi' ? 'adi' : 'ronen'
        });
      }
      app.saveVoucher({
        ...v,
        amountAgorot: nextAg,
        initialAmountAgorot: Math.max(v.initialAmountAgorot || 0, v.amountAgorot || 0, nextAg),
        redemptions: nextRedemptions.slice(-25),
        used: markUsed ? true : (nextAg > 0 ? false : v.used),
        usedAt: markUsed ? new Date().toISOString() : (nextAg > 0 ? '' : v.usedAt)
      }, spentAg > 0 ? `מימוש חלקי (${formatILS(spentAg)})` : 'עדכן/ה יתרת שובר');
      app.sheet = null;
      app.voucherBalanceId = null;
      app.renderSheet();
      app.renderNav();
      FeedbackEngine.play('complete', app.settings.soundEnabled);
      const label = getVoucherPrimaryName(v);
      const msg = markUsed
        ? `✅ היתרה התאפסה — "${label}" סומן כנוצל!`
        : spentAg > 0
          ? `💸 מומשו ${formatILS(spentAg)} מ-"${label}" — נותרו ${formatILS(nextAg)}`
          : `💰 יתרת "${label}" עודכנה ל-${formatILS(nextAg)}`;
      app.toast(msg, 'emerald', {
        label: '↩️ בטל',
        onClick: () => { app.saveVoucher(prevCopy, ''); }
      }, 6500);
      return;
    }
  }, true);

  // --- 2.16 Pulse Duo v6.8.9 — Strict SW Waiting-Only Refresh & Startup Auto-Prune ---
  Proto.notifyUpdateReady = function (confirmedReady = false) {
    if (this._swUpdateNotified) return;
    const reg = this._swReg;
    // If a new SW is still actively downloading (installing) and not yet waiting, wait for it to finish!
    if (!confirmedReady && reg && reg.installing && !reg.waiting) {
      const nw = reg.installing;
      if (!nw._v684Watched) {
        nw._v684Watched = true;
        nw.addEventListener('statechange', () => {
          if (nw.state === 'installed' && navigator.serviceWorker.controller) {
            this.notifyUpdateReady(true);
          }
        });
      }
      return;
    }
    this._swUpdateNotified = true;
    this.toast('✨ גרסה חדשה ירדה ומוכנה!', 'indigo', {
      label: '🔄 רענן עכשיו',
      onClick: () => {
        this.toast('⏳ מחיל עדכון ומרענן...', 'indigo', null, 3000);
        const applyAndReload = (r) => {
          if (!('serviceWorker' in navigator) || !r) { location.reload(); return; }
          let reloaded = false;
          const doReload = () => {
            if (reloaded) return;
            reloaded = true;
            location.reload();
          };
          const activateWaiting = (w) => {
            navigator.serviceWorker.addEventListener('controllerchange', doReload, { once: true });
            w.postMessage({ type: 'SKIP_WAITING' });
            // Generous 2500ms fallback so iOS Safari always completes controllerchange first!
            setTimeout(doReload, 2500);
          };
          if (r.waiting) {
            activateWaiting(r.waiting);
          } else if (r.installing) {
            r.installing.addEventListener('statechange', () => {
              if (r.waiting) activateWaiting(r.waiting);
              else if (r.installing?.state === 'activated') doReload();
            });
            setTimeout(doReload, 4000);
          } else {
            doReload();
          }
        };
        if ('serviceWorker' in navigator) {
          navigator.serviceWorker.getRegistration().then(r => applyAndReload(r || this._swReg)).catch(() => location.reload());
        } else {
          location.reload();
        }
      }
    }, 15000);
  };

  // Detect an already-waiting OR already-installing SW on boot (handles browser auto-update before postPaint!)
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.getRegistration().then(reg => {
      if (!reg) return;
      app._swReg = reg;
      if (reg.waiting && navigator.serviceWorker.controller) {
        app.notifyUpdateReady(true);
      } else if (reg.installing && !reg.installing._v684Watched) {
        const nw = reg.installing;
        nw._v684Watched = true;
        nw.addEventListener('statechange', () => {
          if (nw.state === 'installed' && navigator.serviceWorker.controller) {
            app.notifyUpdateReady(true);
          }
        });
      }
    }).catch(() => {});
  }

  // Run 30-day used voucher archive prune gently after startup
  setTimeout(() => pruneExpiredUsedVouchers(false), 3500);

  // Honor ?tab=vouchers deep link if requested on launch
  if (window.__v682RequestedVouchersTab) {
    window.__v682RequestedVouchersTab = false;
    app.tab = 'vouchers';
    app.explicitTabFromUrl = true;
    app.renderNav();
  }

  // Apply updated theme-color & initial UI immediately
  app.applyTheme();
  app.renderHeader();
  app.renderMain();
}
