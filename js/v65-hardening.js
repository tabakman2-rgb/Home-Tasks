// Pulse Duo v7.5.1
import {
KEYS, USERS, DEFAULT_WORK_SCHEDULES, HEB_MONTHS, HEB_DOW_FULL, HEB_DOW_SHORT, CAL_CATEGORIES,
SHOPPING_STAPLES, stripLeadingShoppingQty, guessShoppingIcon, getShoppingSuggestions, highlightMatchHTML,
isoFromDate, todayISO, addDaysISO, parseLocalDate, formatShortHebDate, timeToMin, minToTime,
normTask, normExpense, normShoppingItem, normShopStat,
normTrip, normTripExpense, normCalendarEvent, normWorkSchedule,
evalMathExpr, formatILS, esc, uid
} from './constants.js';
import { CalendarEngine } from './calendar.js';
import { AlertEngine, CloudSyncEngine, FinanceEngine, FxEngine, FeedbackEngine } from './engines.js';
import { NLPEngine, GeminiAIEngine, FastAIEngine, AI_PROVIDERS } from './nlp-ai.js';
const V65_VERSION = '7.5.1';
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
isTravelPass: Boolean(raw?.isTravelPass),
tripId: String(raw?.tripId || '').slice(0, 64),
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
return JSON.stringify({
rules: {
'.read': false,
'.write': false,
[dataKey]: {
'.read': true,
'.write': 'newData.exists()',
tasks: {
'.indexOn': ['updatedAt', 'dueDate'],
'$id': {
'.validate': '!newData.exists() || (newData.hasChild("title") && newData.child("title").isString() && newData.child("title").val().length < 2000)'
}
},
expenses: { '.indexOn': ['updatedAt', 'date'] },
shopping: { '.indexOn': ['updatedAt'] },
events: { '.indexOn': ['updatedAt', 'date'] },
vouchers: { '.indexOn': ['updatedAt', 'expiryDate'] },
trips: { '.indexOn': ['updatedAt', 'status'] },
trip_expenses: { '.indexOn': ['updatedAt', 'tripId'] }
},
[`${dataKey}_media`]: { '.read': true, '.write': true },
[`${dataKey}_snapshots`]: { '.read': true, '.write': true },
[`${dataKey}_audit`]: { '.read': true, '.write': true },
[`${dataKey}_archive`]: { '.read': true, '.write': true }
}
}, null, 2);
}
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
export function applyV65Hardening(app) {
if (!app || app._v65Applied) return;
app._v65Applied = true;
const Proto = Object.getPrototypeOf(app);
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
document.addEventListener('focusin', (e) => {
const t = e.target;
if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) {
clearTimeout(app._peekHoldReleaseTimer);
document.documentElement.classList.remove('is-peeking-hold');
document.getElementById('sheet-backdrop')?.classList.remove('is-finger-down');
}
}, true);
const cloud = app.cloud;
if (cloud) {
if (!cloud._keyLocks) cloud._keyLocks = new Map();
if (!cloud.inFlightWrites) cloud.inFlightWrites = new Map();
if (!cloud._flushingPromise) cloud._flushingPromise = null;
if (!Array.isArray(cloud.queue)) cloud.queue = [];
const filteredQ = cloud.queue.filter(it => it && it.col && it.col !== 'audit' && it.id);
if (filteredQ.length !== cloud.queue.length) {
cloud.queue = filteredQ;
cloud.saveQueue();
}
}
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
CloudSyncEngine.prototype.enqueueWrite = function (col, id, data) {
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
CloudSyncEngine.prototype.atomicWrite = function (col, id, data) {
if (!this.base) return Promise.resolve(false);
if (!this._keyLocks) this._keyLocks = new Map();
if (!this.inFlightWrites) this.inFlightWrites = new Map();
const key = `${col}/${id}`;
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
break; 
}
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
let flushedCount = 0;
if (this._flushingPromise) {
flushedCount += await this._flushingPromise;
}
if (this.queue.length) {
flushedCount += await this.flushQueue();
if (this.app.cloudStatus === 'auth_error') return;
}
const res = await fetchWithTimeout(`${this.base}.json`, {}, 9000);
if (this.isAuthStatus(res.status)) { this.handleAuthFailure(); return; }
if (!res.ok) throw new Error(res.status);
let data = await res.json();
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
this._v72SawLegacyHotKeys = Boolean((root.snapshots && typeof root.snapshots === 'object') || (root.audit && typeof root.audit === 'object'));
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
if (parts.length >= 3 && id) {
this._refreshSingleRecordFromCloud(col, id);
return;
}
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
this.toast('⚠️ האחסון המקומי בטלפון מלא — הורד גיבוי JSON', 'rose', null, 8000);
}
}
};
Proto.saveLocal = function (...keys) {
if (keys.length) {
for (const k of keys) this._dirtyKeys.add(k);
} else {
this._dirtyKeys.add('__all__');
}
this.saveLocalImmediate(true);
};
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
const origSaveTask = Proto.saveTask;
Proto.saveTask = function (task, verb = 'עדכן/ה משימה') {
const prev = task?.id ? this.tasksMap[task.id] : null;
const patched = { ...task, recurrence: task?.recurrence !== undefined ? task.recurrence : (prev?.recurrence || '') };
return origSaveTask.call(this, patched, verb);
};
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
return; 
}
this.workSchedules[partnerId] = clean;
this._dirtyKeys.add('work_schedule');
this.saveLocalImmediate(true);
this.renderMainPreservingFocus();
this.cloud.atomicWrite('work_schedule', partnerId, clean);
};
const origBgRefine = Proto.runBackgroundTaskRefine;
Proto.runBackgroundTaskRefine = async function (taskId, rawText, touched = {}) {
const startSnap = this.tasksMap[taskId]?.updatedAt || '';
const origSave = this.saveTask;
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
Proto.migrateCloudToSecret = async function (cleanSecret) {
if (!this.cloudUrl) { this.toast('חבר קודם כתובת Firebase', 'amber'); return; }
this.toast('מושך עדכונים אחרונים ומעביר לנתיב הסודי... 🔐', 'indigo');
try {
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
fx_cache: this.fxCache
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
if (this.auditMap && Object.keys(this.auditMap).length) {
try {
await fetchWithTimeout(`${targetBase}_audit.json`, {
method: 'PUT',
headers: { 'Content-Type': 'application/json' },
body: JSON.stringify(this.auditMap)
}, 8000);
} catch {}
}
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
document.addEventListener('click', (e) => {
const btn = e.target?.closest?.('[data-act="hard-reset-cache"]');
if (!btn) return;
e.preventDefault();
e.stopImmediatePropagation();
try { localStorage.removeItem('ra_v70_hub_snap_v1'); } catch {}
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
const origApplyTheme = Proto.applyTheme;
Proto.applyTheme = function (...args) {
const out = origApplyTheme.apply(this, args);
const { bg, isDark } = this.resolveActiveVisuals();
const skyTopColors = {
classic: isDark ? '#0b1120' : '#f3f5fa',
sunrise: isDark ? '#10132c' : '#6b93e6',
beach: isDark ? '#040d1c' : '#1d8ee4',
forest: isDark ? '#041012' : '#58beae',
sunset: isDark ? '#0d0a24' : '#271a58',
night: '#030612'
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
const V67_START_MIN = 420; 
const V67_END_MIN = 1380; 
const V67_SPAN_MIN = V67_END_MIN - V67_START_MIN;
const V67_PX_PER_HR = 44;
const V67_HOURS = [7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23];
app._v67UndoStack = [];
app._v67CopyOpen = false;
app._v67CopyWho = 'adi';
app._v67CopyTargets = new Set();
app._v67DayScrollTop = null;
app._v67DayScrollDate = '';
if (!app._v67ModeInit) {
app._v67ModeInit = true;
app.calViewMode = 'day';
}
const pushUndo = (entry) => {
app._v67UndoStack.push(entry);
if (app._v67UndoStack.length > 20) app._v67UndoStack.shift();
};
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
const openCalEventSafely = (over = {}) => {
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
const origOpenCalEventSheet = Proto.openCalEventSheet;
Proto.openCalEventSheet = function (over = {}) {
if (over && typeof over.id === 'string' && over.id.startsWith('__shared__')) {
this.openWorkScheduleSheet('shared');
return;
}
return origOpenCalEventSheet.call(this, over);
};
const enhanceHubDaybarConsolidated = (html, selIso) => {
const dObj = parseLocalDate(selIso) || new Date();
const shBlocks = CalendarEngine.getEffectiveSharedBlocks(app.workSchedules?.shared, dObj.getDay(), selIso);
const trips = app.tripsList.filter(tr => tr.status !== 'archived' && tr.startDate);
const allEvs = shBlocks.length
? [...app.eventsList, ...shBlocks.map(b => makeVirtualSharedEvent(b, selIso))]
: app.eventsList;
const freeWins = computeDayFreeWindows(selIso, app.workSchedules, allEvs, trips, 60);
const freeHtml = freeWins.length
? `<div class="v67-hub-free-line"><span>✨ פנויים ביחד:</span><span class="mono">${freeWins.slice(0, 3).map(([s, e]) => `${minToTime(s)}–${minToTime(e)}`).join(' • ')}</span></div>`
: '';
let out = html
.replace(
/<div class="hub-cal-shifts">([\s\S]*?)<\/div>/,
`<button type="button" data-act="v67-open-day" data-date="${esc(selIso)}" class="hub-cal-shifts-btn" title="פתח את היום לעריכת שעות ואירועים">$1<span style="opacity:.85;margin-right:2px">⤢</span></button>`
)
.replace(
`<button type="button" data-act="open-cal-event" data-date="${esc(selIso)}" class="hub-cta-btn">+ אירוע</button>`,
`<button type="button" data-act="v671-add-shared" data-date="${esc(selIso)}" class="hub-cta-btn">+ 🟣 לוז משותף</button>`
);
if (freeHtml && !out.includes('v67-hub-free-line')) {
out = out.replace(/(<div class="hub-cal-daybar-top">[\s\S]*?<\/div>)/, `$1${freeHtml}`);
}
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
}
return out;
};
const origBuildHubCal = Proto.buildHubCalendarTile;
Proto.buildHubCalendarTile = function (...args) {
let html = origBuildHubCal.apply(this, args);
try {
const days = CalendarEngine.getWeekDays(this.calAnchorDate);
const curWeekSun = CalendarEngine.getWeekStartISO(todayISO(0));
const viewWeekSun = days[0]?.iso || curWeekSun;
const isCurWeek = viewWeekSun === curWeekSun;
if (days.length === 7 && isCurWeek && days[0].month !== days[6].month) {
const oldTitle = `השבוע • ${HEB_MONTHS[days[0].month]}`;
const newTitle = `השבוע • ${HEB_MONTHS_SHORT[days[0].month]}–${HEB_MONTHS_SHORT[days[6].month]}`;
html = html.replace(esc(oldTitle), esc(newTitle));
}
const selInWeek = days.some(d => d.iso === this.calSelectedDate);
const selIso = selInWeek ? this.calSelectedDate : (isCurWeek ? todayISO(0) : viewWeekSun);
html = enhanceHubDaybarConsolidated(html, selIso);
} catch {}
return html;
};
const origUpdateHubCalDay = Proto.updateHubCalendarSelectedDay;
Proto.updateHubCalendarSelectedDay = function (dateIso) {
const ok = origUpdateHubCalDay.call(this, dateIso);
if (ok) {
const tile = document.querySelector('.hub-cal-compact');
const daybar = tile?.querySelector('.hub-cal-daybar');
if (daybar) daybar.innerHTML = enhanceHubDaybarConsolidated(daybar.innerHTML, dateIso);
const cta = tile?.querySelector('[data-act="v671-add-shared"], [data-act="open-cal-event"]');
if (cta) {
cta.dataset.act = 'v671-add-shared';
cta.dataset.date = dateIso;
cta.textContent = '+ 🟣 לוז משותף';
}
}
return ok;
};
document.addEventListener('input', (e) => {
const el = e.target;
if (el?.id === 'ce-title' && app.calEventDraft && app.calEventDraft._lockDrawnTime) {
app.calEventDraft.title = el.value;
if (!/\b\d{1,2}:\d{2}\b/.test(el.value)) {
e.stopImmediatePropagation();
}
}
}, true);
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
bar.className = 'v67-ce-couple-bar is-couple hidden';
bar.innerHTML = '';
}
app.updateCalEventConflictPreview?.();
}
return;
}
});
document.addEventListener('submit', (e) => {
const form = e.target;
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
if (act === 'close-sheet' && app._v67SheetGuardUntil && Date.now() < app._v67SheetGuardUntil) {
e.preventDefault();
e.stopImmediatePropagation();
return;
}
}, true);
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
window.addEventListener('focusin', () => { setTimeout(syncVisualViewport, 120); setTimeout(syncVisualViewport, 320); });
window.addEventListener('focusout', () => setTimeout(syncVisualViewport, 120));
syncVisualViewport();
}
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
? `<div id="v673-ce-couple-bar" class="v67-ce-couple-bar is-couple hidden"></div>`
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

        <div class="v710-ce-sticky-footer">
          <button type="submit" class="btn-primary" style="width:100%;padding:12px;font-size:14px">${isEdit ? '💾 שמור שינויים' : '🗓️ הוסף ללוח המשותף'}</button>
        </div>
      </form>
    `;
};
buildV68CalEventSheet._v671Wrapped = true;
app._v68ToJointWho = app.user === 'adi' ? 'adi' : 'ronen';
Proto.formatToJointBadgeText = function (fin) {
if (!fin || !fin.owedToJointTotalAgorot) return '';
const r = fin.owedToJointRonenAgorot || 0;
const a = fin.owedToJointAdiAgorot || 0;
const parts = [];
if (a > 0) parts.push(`עדי ${formatILS(a)}`);
if (r > 0) parts.push(`רונן ${formatILS(r)}`);
return `🏦 למשותף: ${parts.join(' • ')}`;
};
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
if (this.sheet === 'cal-event' && this.calEventDraft) {
const root = document.getElementById('sheet-root');
if (root) {
root.innerHTML = `<div id="sheet-backdrop" class="sheet-backdrop"><div class="sheet-panel">${buildV68CalEventSheet.call(this)}</div></div>`;
}
this.syncBodyScrollLock();
document.documentElement.classList.remove('is-peeking-hold');
if (typeof this.updateCalEventConflictPreview === 'function') {
try { this.updateCalEventConflictPreview(); } catch {}
}
if (!this._sheetsLoaded && typeof this.ensureSheetsLoaded === 'function') {
this.ensureSheetsLoaded().catch(() => {});
}
return;
}
return prevRenderSheetV68.apply(this, args);
};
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
const wrapQuickAddForV68 = (origFn) => function (...args) {
let html = origFn.apply(this, args);
html = html
.replace('📥 התקבל למשותף', '🏦 צריך להעביר למשותף')
.replace('🏦 הועבר למשותף', '✅ כבר העברתי למשותף');
return html;
};
document.addEventListener('click', (e) => {
if (!app._v70LazyDayStudioInstalled) {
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
}
const btn = e.target?.closest?.('[data-act]');
if (!btn) return;
const act = btn.dataset.act;
if (act === 'v673-ce-expand-couple' && app.calEventDraft) {
e.preventDefault(); e.stopImmediatePropagation();
app.calEventDraft.who = 'both';
document.querySelectorAll('[data-act="ce-who"]').forEach(b => {
b.className = `payer-card ${b.dataset.val === 'both' ? 'active-shared' : ''}`;
});
const bar = document.getElementById('v673-ce-couple-bar');
if (bar) {
bar.className = 'v67-ce-couple-bar is-couple hidden';
bar.innerHTML = '';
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
bar.className = 'v67-ce-couple-bar is-couple hidden';
bar.innerHTML = '';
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
html = html.replace(
/<div class="qa-mini-pills">\s*<button[^>]*id="qa-pill-self"[\s\S]*?id="qa-exp-more-btn"[\s\S]*?<\/div>/,
newPillsBlock
);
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
app.voucherFilterExpiry = 'all'; 
app.voucherFilterMerchant = 'all';
app.voucherSort = 'expiry'; 
app.showUsedVouchers = false;
app.voucherDraft = null;
app.editingVoucherId = null;
app.activeVoucherLightboxId = null;
app.voucherLightboxZoom = false;
app.voucherBalanceId = null;
app._vchMediaAuthBlocked = false;
app._vchScanSeq = 0;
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
let _lazyVouchersPromise = null;
let _lazyDayStudioPromise = null;
app.ensureLazyVouchersLoaded = async () => {
if (app._v70LazyVouchersInstalled) return true;
if (_lazyVouchersPromise) return _lazyVouchersPromise;
_lazyVouchersPromise = import('./lazy-vouchers-vision.js?v=7.5.1')
.then(mod => {
if (typeof mod?.installLazyVouchersVision === 'function') {
mod.installLazyVouchersVision(app, {
V65_VERSION, VOUCHERS_LS_KEY, PENDING_MEDIA_LS_KEY, MEDIA_CACHE_NAME,
VOUCHER_ARCHIVE_RETENTION_DAYS, normVoucher, buildV681FirebaseRules, fetchWithTimeout,
getVoucherPrimaryName, getVoucherDesc, getVoucherFullLabel, getVoucherMerchantKey,
getVoucherExpiryInfo
});
}
return true;
})
.catch(err => {
_lazyVouchersPromise = null;
console.warn('[PulseDuo v7.5.1] lazy-vouchers load error:', err);
return false;
});
return _lazyVouchersPromise;
};
app.ensureLazyDayStudioLoaded = async () => {
if (app._v70LazyDayStudioInstalled) return true;
if (_lazyDayStudioPromise) return _lazyDayStudioPromise;
_lazyDayStudioPromise = import('./lazy-day-studio.js?v=7.5.1')
.then(mod => {
if (typeof mod?.installLazyDayStudio === 'function') {
mod.installLazyDayStudio(app, {
HEB_MONTHS_SHORT, V67_START_MIN, V67_END_MIN, V67_SPAN_MIN, V67_PX_PER_HR, V67_HOURS,
V671_SHARED_PRESETS, decodeWorkSchedule, decodeSharedSchedule,
getNextFridayISO, isAlternateFridayWorking, computeDayFreeWindows,
makeVirtualSharedEvent, getVirtualSharedEventsForDates, getSmartSharedDefaultSlot,
openCalEventSafely, pushUndo
});
}
return true;
})
.catch(err => {
_lazyDayStudioPromise = null;
console.warn('[PulseDuo v7.5.1] lazy-day-studio load error:', err);
return false;
});
return _lazyDayStudioPromise;
};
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
if (!this._v70LazyDayStudioInstalled) {
this.ensureLazyDayStudioLoaded().then(() => {
if (this.sheet === 'work-schedule') this.renderSheet();
});
}
this.renderSheet();
this.renderNav();
};
Proto.openVoucherFormSheet = function (voucherId = null) {
this.ensureLazyVouchersLoaded().then(ok => {
if (ok && this._v70LazyVouchersInstalled) this.openVoucherFormSheet(voucherId);
});
};
Proto.openVoucherLightbox = function (voucherId) {
this.ensureLazyVouchersLoaded().then(ok => {
if (ok && this._v70LazyVouchersInstalled) this.openVoucherLightbox(voucherId);
});
};
const maybePruneExpiredVouchersLazily = (force = false) => {
const now = Date.now();
const cutoffMs = VOUCHER_ARCHIVE_RETENTION_DAYS * 86400000;
const hasExpired = Object.values(app.vouchersMap || {}).some(v => {
if (!v || !v.used) return false;
const ts = Date.parse(v.usedAt || v.updatedAt || v.createdAt || '');
return Number.isFinite(ts) && ts > 0 && (now - ts) >= cutoffMs;
});
if (!hasExpired) return;
app.ensureLazyVouchersLoaded().then(ok => {
if (ok) app._v70LazyVouchersApi?.pruneExpiredUsedVouchers?.(force);
});
};
const maybeFlushPendingMediaLazily = () => {
try {
const arr = JSON.parse(localStorage.getItem(PENDING_MEDIA_LS_KEY) || '[]');
if (!Array.isArray(arr) || !arr.length) return;
} catch { return; }
app.ensureLazyVouchersLoaded().then(ok => {
if (ok) app._v70LazyVouchersApi?.flushPendingVoucherMedia?.(true);
});
};
const prevHydrateForPrune = Proto.hydrateFromCloudRoot;
Proto.hydrateFromCloudRoot = function (...args) {
const out = prevHydrateForPrune.apply(this, args);
setTimeout(() => maybePruneExpiredVouchersLazily(true), 1200);
return out;
};
const origConnectForMedia = CloudSyncEngine.prototype.connect;
CloudSyncEngine.prototype.connect = async function (...args) {
const out = await origConnectForMedia.apply(this, args);
if (this.app.cloudStatus === 'online') {
maybeFlushPendingMediaLazily();
}
return out;
};
const computeWeeklySummaryData = () => {
const today = todayISO(0);
const weekAgo = addDaysISO(today, -7);
const nextWeek = addDaysISO(today, 7);
const tasks = app.tasksList || [];
const completedWeek = tasks.filter(t => t.done && String(t.completedAt || t.updatedAt || '').slice(0, 10) >= weekAgo);
const openUrgent = tasks.filter(t => !t.done && (t.priority === 'high' || (t.dueDate && t.dueDate <= nextWeek)));
const expenses = app.expensesList || [];
const weekExpenses = expenses.filter(e => !e.isSettlement && String(e.date || e.createdAt || '').slice(0, 10) >= weekAgo);
const weekTotalAg = weekExpenses.reduce((s, e) => s + (e.amountAgorot || 0), 0);
const fin = FinanceEngine.computeSummary(expenses);
const upcomingEvents = (app.eventsList || [])
.filter(ev => ev.date && ev.date >= today && ev.date <= nextWeek)
.sort((a, b) => (a.date + (a.startTime || '')).localeCompare(b.date + (b.startTime || '')))
.slice(0, 5);
const expiringVouchers = (app.vouchersList || []).filter(v => {
if (v.used || !v.expiryDate) return false;
const st = getVoucherExpiryInfo(v.expiryDate).status;
return st === 'expiring' || st === 'expired';
});
const netAg = Number(fin.balanceAgorot) || 0;
const balText = netAg === 0
? 'מאוזנים לגמרי ⚖️'
: netAg > 0
? `עדי חייבת לרונן ${formatILS(netAg)}`
: `רונן חייב לעדי ${formatILS(Math.abs(netAg))}`;
const activeTripObj = (app.tripsList || []).find(tr => tr && tr.status === 'active' && (!tr.endDate || tr.endDate >= today));
let activeTripBrief = null;
if (activeTripObj) {
const tExps = (app.tripExpensesList || []).filter(e => e.tripId === activeTripObj.id && e.entryType !== 'settlement' && e.entryType !== 'pool_deposit' && e.entryType !== 'pool_close');
const tripTotalAg = tExps.reduce((acc, e) => acc + (e.amountAgorot || 0), 0);
const rawStart = String(activeTripObj.startDate || '').trim();
const startD = /^\d{4}-\d{2}-\d{2}$/.test(rawStart) ? rawStart : today;
const rawDays = Math.round((new Date(today + 'T12:00:00') - new Date(startD + 'T12:00:00')) / 86400000) + 1;
const daysElapsed = Number.isFinite(rawDays) && rawDays >= 1 ? rawDays : 1;
activeTripBrief = {
name: activeTripObj.name || 'טיול פעיל',
currency: activeTripObj.currency || 'EUR',
count: tExps.length,
totalAg: tripTotalAg,
dailyAvgAg: Math.round(tripTotalAg / daysElapsed),
daysElapsed
};
}
const lines = [
`📊 סיכום שבועי — Pulse Duo (${formatShortHebDate(weekAgo)}–${formatShortHebDate(today)})`,
`✅ הושלמו השבוע: ${completedWeek.length} משימות | פתוחות דחופות: ${openUrgent.length}`,
`💳 הוצאות השבוע: ${formatILS(weekTotalAg)} (${weekExpenses.length} רשומות)`,
`⚖️ מאזן זוגי: ${balText}`
];
if (fin.owedToJointTotalAgorot > 0) {
lines.push(`🏦 להעברה למשותף: ${formatILS(fin.owedToJointTotalAgorot)} (עדי ${formatILS(fin.owedToJointAdiAgorot)} | רונן ${formatILS(fin.owedToJointRonenAgorot)})`);
}
if (upcomingEvents.length) {
lines.push(`📅 קרוב בלוז: ${upcomingEvents.map(e => `${formatShortHebDate(e.date)} ${e.title}`).join(' • ')}`);
}
if (expiringVouchers.length) {
lines.push(`🎟️ שוברים בתוקף קרוב: ${expiringVouchers.length} (${expiringVouchers.slice(0, 3).map(v => getVoucherPrimaryName(v)).join(', ')})`);
}
return {
today, weekAgo, completedWeek, openUrgent, weekExpenses, weekTotalAg,
fin, balText, upcomingEvents, expiringVouchers, activeTripBrief,
shareText: (activeTripBrief ? [`✈️ טיול פעיל (${activeTripBrief.name}): ${formatILS(activeTripBrief.totalAg)} (${activeTripBrief.count} הוצאות • ממוצע ${formatILS(activeTripBrief.dailyAvgAg)}/יום)`, ...lines] : lines).join('\n')
};
};
Proto.buildWeeklySummarySheet = function () {
const s = computeWeeklySummaryData();
return `
      <div class="sheet-head">
        <div>
          <h3 style="margin:0;font-size:16px;font-weight:900">📊 סיכום שבועי מהיר</h3>
          <div style="font-size:11px;color:var(--text-2);margin-top:2px">7 ימים אחרונים • אופליין מיידי</div>
        </div>
        <button type="button" data-act="close-sheet" class="close-btn" aria-label="סגור">✕</button>
      </div>
      <div class="stack-sm">
        ${s.activeTripBrief ? `
          <div class="card" style="padding:11px 12px;border:1.5px solid rgba(14,165,233,0.42);background:linear-gradient(135deg,rgba(14,165,233,0.12),rgba(79,70,229,0.08))">
            <div style="font-size:12.5px;font-weight:900;color:#0284c7;margin-bottom:3px">✈️ תדריך טיול פעיל — ${esc(s.activeTripBrief.name)}</div>
            <div style="font-size:13px;font-weight:900">סה״כ בטיול: <span class="mono">${formatILS(s.activeTripBrief.totalAg)}</span> (${s.activeTripBrief.count} הוצאות)</div>
            <div style="font-size:11.5px;color:var(--text-2);font-weight:700;margin-top:2px">יום ${s.activeTripBrief.daysElapsed} לטיול • ממוצע יומי: <span class="mono">${formatILS(s.activeTripBrief.dailyAvgAg)}</span></div>
          </div>
        ` : ''}
        <div class="v70-wk-grid">
          <div class="v70-wk-kpi">
            <div class="v70-wk-lbl">✅ הושלמו השבוע</div>
            <div class="v70-wk-val mono">${s.completedWeek.length}</div>
            <div class="v70-wk-sub">${s.openUrgent.length} פתוחות קרובות</div>
          </div>
          <div class="v70-wk-kpi">
            <div class="v70-wk-lbl">💳 הוצאות השבוע</div>
            <div class="v70-wk-val mono">${formatILS(s.weekTotalAg)}</div>
            <div class="v70-wk-sub">${s.weekExpenses.length} רשומות</div>
          </div>
        </div>

        <div class="card" style="padding:11px 12px">
          <div style="font-size:12px;font-weight:900;margin-bottom:4px">⚖️ מצב חשבון נוכחי</div>
          <div style="font-size:13px;font-weight:800;color:var(--indigo)">${esc(s.balText)}</div>
          ${s.fin.owedToJointTotalAgorot > 0 ? `<div style="font-size:11.5px;color:var(--teal);font-weight:800;margin-top:4px">🏦 להעברה למשותף: ${formatILS(s.fin.owedToJointTotalAgorot)} (🩷 ${formatILS(s.fin.owedToJointAdiAgorot)} • 🔵 ${formatILS(s.fin.owedToJointRonenAgorot)})</div>` : ''}
        </div>

        ${s.upcomingEvents.length ? `
          <div class="card" style="padding:11px 12px">
            <div style="font-size:12px;font-weight:900;margin-bottom:6px">📅 השבוע הקרוב בלוז</div>
            <div class="stack-xs">
              ${s.upcomingEvents.map(ev => `<div style="font-size:12px;display:flex;justify-content:space-between;gap:8px"><span class="truncate" style="font-weight:700">${esc(ev.title)}</span><span class="mono" style="font-size:11px;color:var(--text-2);flex-shrink:0">${esc(formatShortHebDate(ev.date))}${ev.startTime ? ' ' + esc(ev.startTime) : ''}</span></div>`).join('')}
            </div>
          </div>
        ` : ''}

        ${s.expiringVouchers.length ? `
          <div class="card" style="padding:11px 12px;border-right:3px solid var(--amber)">
            <div style="font-size:12px;font-weight:900;color:var(--amber)">🎟️ ${s.expiringVouchers.length} שוברים שפגים בקרוב</div>
            <div style="font-size:11.5px;color:var(--text-2);margin-top:3px">${esc(s.expiringVouchers.slice(0, 4).map(v => getVoucherPrimaryName(v)).join(' • '))}</div>
          </div>
        ` : ''}

        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:4px">
          <button type="button" data-act="v70-copy-weekly-summary" class="btn-soft" style="padding:11px;font-weight:800">📋 העתק סיכום</button>
          <button type="button" data-act="v70-share-weekly-wa" class="btn-primary" style="padding:11px;font-weight:800">💬 שלח לוואטסאפ</button>
        </div>
      </div>
    `;
};
const prevRenderSheetWeekly = Proto.renderSheet;
Proto.renderSheet = function (...args) {
if (this.sheet === 'v70-weekly-summary') {
const root = document.getElementById('sheet-root');
if (root) root.innerHTML = `<div id="sheet-backdrop" class="sheet-backdrop"><div class="sheet-panel">${this.buildWeeklySummarySheet()}</div></div>`;
this.syncBodyScrollLock();
document.documentElement.classList.remove('is-peeking-hold');
return;
}
return prevRenderSheetWeekly.apply(this, args);
};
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
        <div class="hub-cta-row v731-cta-split">
          <button type="button" data-act="v681-open-add-voucher" class="hub-cta-btn"><span class="v731-lbl-short">+ שובר</span><span class="v731-lbl-wide">+ שובר / צילום</span></button>
          <button type="button" data-act="v72-open-batch-vouchers" class="hub-cta-btn v731-cta-batch" title="סריקת באץ׳ שוברים (AI)"><span class="v731-lbl-short">📸 באץ׳</span><span class="v731-lbl-wide">📸 באץ׳ שוברים</span></button>
        </div>
      </div>
    `;
};
const isOngoingActiveTrip = (tr) => {
if (!tr || tr.status !== 'active') return false;
if (tr.endDate && /^\d{4}-\d{2}-\d{2}$/.test(tr.endDate) && tr.endDate < todayISO(0)) return false;
return true;
};
try {
if (localStorage.getItem('ra_v710_travel_tile_auto') !== '1') {
if (!app.hubTiles._travelPinnedByUser) {
app.hubTiles.travel = false;
localStorage.setItem(KEYS.HUB_TILES, JSON.stringify(app.hubTiles));
}
localStorage.setItem('ra_v710_travel_tile_auto', '1');
}
} catch {}
const origSaveTripV709 = Proto.saveTrip;
if (typeof origSaveTripV709 === 'function') {
Proto.saveTrip = function (trip, verb = 'עדכן/ה טיול') {
const pinned = Boolean(this.hubTiles._travelPinnedByUser);
const out = origSaveTripV709.call(this, trip, verb);
if (this.hubTiles.travel !== pinned) {
this.hubTiles.travel = pinned;
this._dirtyKeys.add('hub_tiles');
this.saveLocalImmediate(true);
}
return out;
};
}
const origDeleteTripV709 = Proto.deleteTrip;
if (typeof origDeleteTripV709 === 'function') {
Proto.deleteTrip = function (id) {
const out = origDeleteTripV709.call(this, id);
if (!this.hubTiles._travelPinnedByUser && this.hubTiles.travel) {
this.hubTiles.travel = false;
this._dirtyKeys.add('hub_tiles');
this.saveLocalImmediate(true);
if (this.tab === 'hub') this.renderMain();
}
return out;
};
}
document.addEventListener('click', (e) => {
const btn = e.target?.closest?.('[data-act="toggle-hub-tile"]');
if (!btn || btn.dataset.key !== 'travel') return;
e.preventDefault();
e.stopImmediatePropagation();
const nextOn = !(app.hubTiles.travel === true);
app.hubTiles.travel = nextOn;
app.hubTiles._travelPinnedByUser = nextOn;
app.saveLocalImmediate(false);
app.renderSheet();
app.renderMain();
}, true);
const prevBuildHubV681 = Proto.buildHubView;
Proto.buildHubView = function (...args) {
const hasOngoingTrip = (this.tripsList || []).some(isOngoingActiveTrip);
const keepTravelTile = hasOngoingTrip || Boolean(this.hubTiles._travelPinnedByUser && this.hubTiles.travel);
const savedTravelFlag = this.hubTiles.travel;
if (!keepTravelTile) this.hubTiles.travel = false;
let html;
try {
html = prevBuildHubV681.apply(this, args);
} finally {
this.hubTiles.travel = savedTravelFlag;
}
if (html.includes('tile-travel')) {
const idx = html.indexOf('<div class="hub-tile tile-travel');
if (idx !== -1) {
let depth = 0, endPos = -1;
const tagRe = /<\/?div\b[^>]*>/gi;
tagRe.lastIndex = idx;
let m;
while ((m = tagRe.exec(html))) {
if (m[0].startsWith('</')) depth--;
else depth++;
if (depth === 0) { endPos = tagRe.lastIndex; break; }
}
if (endPos !== -1) {
if (!keepTravelTile) {
html = html.slice(0, idx) + html.slice(endPos);
} else {
let trSlice = html.slice(idx, endPos);
if (!trSlice.includes('v73-open-batch-receipts') && trSlice.includes('<div class="hub-cta-row">')) {
const batchRecBtn = '<button type="button" data-act="v73-open-batch-receipts" class="hub-cta-btn v731-cta-batch" title="סריקת באץ׳ קבלות חו״ל (AI)"><span class="v731-lbl-short">🧾 באץ׳</span><span class="v731-lbl-wide">🧾 באץ׳ קבלות</span></button>';
trSlice = trSlice.replace(/<div class="hub-cta-row">([\s\S]*?)<\/div>/, `<div class="hub-cta-row v731-cta-split">$1${batchRecBtn}</div>`);
html = html.slice(0, idx) + trSlice + html.slice(endPos);
}
}
}
}
}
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
return html;
};
const normShopTitleKey = (t = '') => String(t || '').trim().replace(/\s+/g, ' ').toLowerCase();
const buildAllInShoppingListSet = (shoppingList = []) => {
const set = new Set();
for (const s of (shoppingList || [])) {
const low = normShopTitleKey(s?.title);
if (!low) continue;
set.add(low);
const base = normShopTitleKey(stripLeadingShoppingQty(low));
if (base) set.add(base);
}
return set;
};
const rankMostBoughtRegulars = (statsMap = {}, excludeLowerSet = new Set(), minCount = 1, limit = 14) => {
const list = [];
for (const st of Object.values(statsMap || {})) {
if (!st || st.hidden || !st.title || (st.count || 0) < minCount) continue;
const low = normShopTitleKey(st.title);
const base = normShopTitleKey(stripLeadingShoppingQty(low));
if (excludeLowerSet.has(low) || (base && excludeLowerSet.has(base))) continue;
const ts = Date.parse(st.lastBoughtAt || st.updatedAt || '') || 0;
list.push({ ...st, count: Number(st.count) || 0, ts });
}
list.sort((a, b) => (b.count - a.count) || (b.ts - a.ts) || a.title.localeCompare(b.title, 'he'));
return list.slice(0, limit);
};
Proto.buildShoppingView = function () {
if (this.shopMode) return this.buildShoppingModeView();
const list = this.shoppingList;
const toBuy = list.filter(s => !s.checked);
const checked = list.filter(s => s.checked);
const hasVoice = Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);
const inListSet = buildAllInShoppingListSet(list);
const mostBought = rankMostBoughtRegulars(this.shopStatsMap, inListSet, 1, 14);
const hiddenRegularsCount = Object.values(this.shopStatsMap || {}).filter(s => s && s.hidden && s.count > 0).length;
const shownRegSet = new Set(mostBought.map(r => normShopTitleKey(r.title)));
const quickStaples = SHOPPING_STAPLES.filter(st => {
const low = normShopTitleKey(st);
return !inListSet.has(low) && !shownRegSet.has(low);
});
return `
      <section class="shop-hero">
        <div>
          <div style="font-size:12px;font-weight:800;opacity:.92">🛒 רשימת קניות משותפת</div>
          <div class="mono" style="font-size:24px;font-weight:900;line-height:1.15;margin-top:2px">${toBuy.length ? `${toBuy.length} פריטים לקנות` : 'הרשימה ריקה ✨'}</div>
          <div style="font-size:11px;opacity:.88;margin-top:2px">${checked.length ? `${checked.length} מסומנים בעגלה` : 'הקלד כמה פריטים בפסיקים (למשל: חלב, טורטיות, אנטריקוט)'}</div>
        </div>
        <div class="shop-hero-btns">
          ${list.length ? `<button type="button" data-act="start-shop-mode" class="shop-mode-launch-btn">🛍️ יצאתי לקניות</button>` : ''}
          <button type="button" data-act="wa-share-shopping" style="background:rgba(255,255,255,0.22);color:#fff;padding:6px 11px;border-radius:11px;font-size:11px;font-weight:800">📲 שתף רשימה</button>
        </div>
      </section>

      <div id="shop-add-wrap" class="shop-add-wrap">
        <form id="shop-add-form" style="display:flex;gap:6px">
          <input type="text" id="shop-add-input" placeholder='התחל להקליד פריט... (למשל "עג" ← עגבניות)' class="field" style="flex:1;font-weight:700" autocomplete="off" />
          ${hasVoice ? `<button type="button" id="shop-voice-btn" data-act="shop-voice-input" class="icon-btn" style="width:44px;height:44px;font-size:18px" title="הכתבה קולית לקניות">🎤</button>` : ''}
          <button type="submit" class="btn-primary" style="padding:0 16px;font-size:16px;font-weight:900;background:var(--amber)">+</button>
        </form>
        <div id="shop-suggest-box" class="shop-suggest-list hidden"></div>
      </div>

      ${(mostBought.length || hiddenRegularsCount > 0) ? `
        <section class="shop-reg-wrap">
          <div class="shop-reg-head">
            <span>🏆 נקנה הכי הרבה • הקבועים שלכם (${mostBought.length})</span>
            <div style="display:flex;gap:8px;align-items:center">
              ${this.editShopRegulars && hiddenRegularsCount > 0 ? `<button type="button" data-act="restore-shop-regulars" style="color:var(--indigo);font-weight:800;font-size:11px">↺ שחזר (${hiddenRegularsCount})</button>` : ''}
              <button type="button" data-act="toggle-edit-regulars" style="color:${this.editShopRegulars ? 'var(--rose)' : 'var(--text-3)'};font-weight:800;font-size:11px">${this.editShopRegulars ? '✓ סיום' : '✏️ נהל'}</button>
            </div>
          </div>
          ${mostBought.length ? `<div class="chip-strip no-scroll">${mostBought.map(r => this.editShopRegulars
? `<button type="button" data-act="hide-shop-regular" data-id="${esc(r.id)}" class="chip-regular is-editing">✕ ${esc(r.icon)} ${esc(r.title)}</button>`
: `<button type="button" data-act="shop-staple" data-val="${esc(r.title)}" class="chip-regular">+ ${esc(r.icon)} ${esc(r.title)}${r.count >= 2 ? `<span class="chip-regular-cnt mono">×${r.count}</span>` : ''}</button>`
).join('')}</div>` : `<div style="font-size:11px;color:var(--text-3);padding:2px">כל הפריטים הקבועים כבר ברשימה או מוסתרים.</div>`}
        </section>
      ` : ''}

      ${quickStaples.length ? `<div class="chip-strip no-scroll">${quickStaples.map(st => `<button type="button" data-act="shop-staple" data-val="${esc(st)}" class="chip">+ ${esc(guessShoppingIcon(st))} ${esc(st)}</button>`).join('')}</div>` : ''}

      <div class="stack-sm">
        ${toBuy.length ? toBuy.map(s => this.buildShoppingRow(s)).join('') : `<div class="card empty-box"><div style="font-size:32px">🛒</div><strong style="font-size:15px">אין פריטים פתוחים כרגע</strong><span style="font-size:12px;color:var(--text-2)">הוסף למעלה בהקלדה, במיקרופון או בנגיעה על אחד הקבועים.</span></div>`}
      </div>

      ${checked.length ? `
        <section class="stack-sm" style="margin-top:4px">
          <div class="group-head" style="color:var(--emerald)"><span>✅ כבר בעגלה (${checked.length})</span><button type="button" data-act="shop-clear-checked" style="font-size:11px;font-weight:800;color:var(--text-3)">🧹 נקה מסומנים</button></div>
          ${checked.map(s => this.buildShoppingRow(s)).join('')}
        </section>
        <div class="shop-finish-bar">
          <button type="button" data-act="open-shop-checkout" class="btn-emerald" style="flex:1;padding:11px;font-size:13px">🏁 סיימתי קניות (${checked.length} נקנו${toBuy.length ? ` • ${toBuy.length} יישארו` : ''})</button>
          <button type="button" data-act="shop-clear-checked" class="btn-soft" style="padding:11px 12px" title="נקה מסומנים מיד">🧹</button>
        </div>
      ` : ''}
    `;
};
const origBuildShopModeV709 = Proto.buildShoppingModeView;
if (typeof origBuildShopModeV709 === 'function') {
Proto.buildShoppingModeView = function (...args) {
let html = origBuildShopModeV709.apply(this, args);
if (this.shopModeShowForgot && html.includes('sm-forgot-chips')) {
const inListSet = buildAllInShoppingListSet(this.shoppingList);
const forgotItems = rankMostBoughtRegulars(this.shopStatsMap, inListSet, 2, 10);
const chipsHtml = forgotItems.map(r =>
`<button type="button" data-act="shop-mode-add-forgot" data-val="${esc(r.title)}" class="sm-forgot-chip">+ ${esc(r.icon)} ${esc(r.title)}${r.count >= 2 ? ` <span class="mono" style="opacity:.75">×${r.count}</span>` : ''}</button>`
).join('');
html = html.replace(/<div class="sm-forgot-chips">[\s\S]*?<\/div>/, `<div class="sm-forgot-chips">${chipsHtml}</div>`);
}
return html;
};
}
Proto.updateShoppingSuggestions = function (rawVal = '') {
const box = document.getElementById('shop-suggest-box');
if (!box) return;
const inListSet = buildAllInShoppingListSet(this.shoppingList);
const learnedTitles = rankMostBoughtRegulars(this.shopStatsMap, new Set(), 1, 40).map(x => x.title);
const items = getShoppingSuggestions(rawVal, [...learnedTitles, ...(this.shopHistory || [])], inListSet);
this.shopSuggestIdx = -1;
if (!items.length) { box.innerHTML = ''; box.classList.add('hidden'); return; }
box.innerHTML = items.map((it, idx) => `
      <button type="button" data-act="shop-pick-suggest" data-val="${esc(it.title)}" data-sidx="${idx}" class="shop-suggest-item ${it.inList ? 'is-in-list' : ''}">
        <span class="shop-suggest-left">
          <span style="font-size:18px;flex-shrink:0">${esc(it.icon)}</span>
          <span class="truncate">${highlightMatchHTML(it.title, rawVal)}</span>
        </span>
        <span class="shop-suggest-pill ${it.inList ? 'in-list' : ''}">${it.inList ? '✓ ברשימה' : '+ הוסף'}</span>
      </button>
    `).join('');
box.classList.remove('hidden');
};
const prevRenderMainLazy = Proto.renderMain;
Proto.renderMain = function (...args) {
if (this.tab === 'vouchers') {
const m = document.getElementById('main-root');
if (this._v70LazyVouchersInstalled && typeof this.buildVouchersView === 'function') {
if (m) m.innerHTML = this.buildVouchersView();
return;
}
if (m) m.innerHTML = '<div class="v73-skel-wrap"><div class="v73-skel-hero"></div><div class="v73-skel-row"></div><div class="v73-skel-row"></div><div class="v73-skel-row"></div></div>';
this.ensureLazyVouchersLoaded().then(ok => {
if (this.tab !== 'vouchers') return;
if (ok) this.renderMain();
else if (m) m.innerHTML = '<div class="card" style="padding:22px 16px;text-align:center"><div style="font-weight:900;margin-bottom:8px">⚠️ שגיאה בטעינת מודול השוברים</div><button type="button" data-act="hard-reset-cache" class="btn-primary" style="padding:9px 16px">🔄 רענן מטמון</button></div>';
});
return;
}
if (this.tab === 'calendar' && !this._v70LazyDayStudioInstalled) {
const m = document.getElementById('main-root');
if (m) m.innerHTML = '<div class="v73-skel-wrap"><div class="v73-skel-row"></div><div class="v73-skel-hero" style="height:340px"></div></div>';
this.ensureLazyDayStudioLoaded().then(ok => {
if (this.tab !== 'calendar') return;
if (ok) this.renderMain();
else if (m) m.innerHTML = '<div class="card" style="padding:22px 16px;text-align:center"><div style="font-weight:900;margin-bottom:8px">⚠️ שגיאה בטעינת סטודיו הלוז</div><button type="button" data-act="hard-reset-cache" class="btn-primary" style="padding:9px 16px">🔄 רענן מטמון</button></div>';
});
return;
}
const res = prevRenderMainLazy.apply(this, args);
if (this.tab === 'travel') {
const m = document.getElementById('main-root');
if (m && !m.querySelector('#v73-travel-bar')) {
const curTrip = (this.currentTripId && this.tripsMap?.[this.currentTripId]) || this.activeTrip;
const pendingQ = (this.cloud?.queue || []).filter(q => q && (q.col === 'trip_expenses' || q.col === 'trips')).length;
const bar = document.createElement('section');
bar.id = 'v73-travel-bar';
bar.className = 'v73-travel-bar';
bar.innerHTML = `
          ${curTrip ? `<button type="button" data-act="v73-open-batch-receipts" class="v73-travel-btn is-primary">🧾 באץ׳ קבלות (AI)</button>` : ''}
          <button type="button" data-act="v73-open-travel-passes" class="v73-travel-btn">✈️ כרטיסי טיול</button>
          <button type="button" data-act="v72-view-archive" class="v73-travel-btn">📦 ארכיון טיולים</button>
          ${pendingQ > 0 ? `<div class="v73-offline-pill">⏳ ${pendingQ} פעולות טיול ממתינות לסנכרון Wi-Fi</div>` : ''}
        `;
m.appendChild(bar);
}
}
return res;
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
} else if (this.tab === 'calendar') {
const deskNew = document.querySelector('#header-root .desk-new-btn');
if (deskNew) {
deskNew.dataset.act = 'v671-add-shared';
deskNew.dataset.date = this.calSelectedDate || todayISO(0);
deskNew.textContent = '+ אירוע ללוז';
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
} else if (this.tab === 'calendar') {
const fab = document.querySelector('#nav-root .fab-btn');
if (fab) {
fab.dataset.act = 'v671-add-shared';
fab.dataset.date = this.calSelectedDate || todayISO(0);
fab.setAttribute('aria-label', 'הוסף אירוע ללוז');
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
const origBuildToolsCore = Proto.buildToolsSheet;
Proto.buildToolsSheet = function (...args) {
let html = origBuildToolsCore.apply(this, args).replace(/v6\.4\.0/g, `v${V65_VERSION}`);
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
if (!html.includes('v70-open-weekly-summary') && html.includes('data-act="toggle-hub-tile"')) {
const wkBtn = `
        <button type="button" data-act="v70-open-weekly-summary" class="switch-row" style="border-color:rgba(99,102,241,.35);background:linear-gradient(135deg,rgba(99,102,241,.08),rgba(20,184,166,.06))">
          <div style="text-align:right"><div style="font-size:12px;font-weight:900">📊 סיכום שבועי מהיר</div><div style="font-size:10px;color:var(--text-2)">משימות, הוצאות, מאזן זוגי ושוברים בשיתוף מהיר</div></div>
          <span style="font-size:13px;font-weight:900;color:var(--indigo)">פתח ‹</span>
        </button>
      `;
html = html.replace(
'<button type="button" data-act="toggle-hub-tile"',
`${wkBtn}<button type="button" data-act="toggle-hub-tile"`
);
}
return html;
};
const upgradeCloudSheetForV681 = (origFn) => function (...args) {
let html = origFn.apply(this, args);
const rulesWithMedia = buildV681FirebaseRules(this.cloudSecret);
html = html.replace(
/<div class="code-box">\{\s*&quot;rules&quot;:[\s\S]*?<\/div>/g,
`<div class="code-box">${esc(rulesWithMedia)}</div>`
);
return html;
};
const origInstallV64SheetsCore = Proto._installV64SheetWrappers;
Proto._installV64SheetWrappers = function () {
const out = origInstallV64SheetsCore ? origInstallV64SheetsCore.call(this) : undefined;
if (!Proto._v65SheetsWrapped) {
Proto._v65SheetsWrapped = true;
const addSecretToLink = (txt, secret) => {
if (!secret || !txt) return txt;
return txt.replace(/(\?cloud=[^\s&]+)(?!&secret=)/g, `$1&secret=${encodeURIComponent(secret)}`);
};
if (Proto.composeWaShareMsg) {
const origWa = Proto.composeWaShareMsg;
Proto.composeWaShareMsg = function (...a) { return addSecretToLink(origWa.apply(this, a), this.cloudSecret); };
}
if (Proto.composeTripSummaryText) {
const origTr = Proto.composeTripSummaryText;
Proto.composeTripSummaryText = function (...a) { return addSecretToLink(origTr.apply(this, a), this.cloudSecret); };
}
if (Proto.buildShortcutsSheet) {
const origSc = Proto.buildShortcutsSheet;
Proto.buildShortcutsSheet = function (...a) {
let html = origSc.apply(this, a);
if (this.cloudSecret) html = html.replace(/\/ronen_adi_v4\//g, `/ronen_adi_v4_${this.cloudSecret}/`);
return html;
};
}
}
Proto.buildCalEventSheet = buildV68CalEventSheet;
Proto.buildSettleJointSheet = buildV68SettleJointSheet;
if (app._v70BuildWorkScheduleSheet) {
Proto.buildWorkScheduleSheet = app._v70BuildWorkScheduleSheet;
}
if (Proto.buildQuickAddSheet && !Proto.buildQuickAddSheet._v704Wrapped) {
const w = upgradeQuickAddSheetForV681(wrapQuickAddForV68(Proto.buildQuickAddSheet));
w._v704Wrapped = true;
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
const VOUCHER_LAZY_ACTS = new Set([
'v681-open-add-voucher', 'v681-peek-open-voucher', 'v681-peek-to-vouchers',
'v681-toggle-voucher-used', 'v683-peek-redeem-voucher', 'v684-clear-used-vouchers'
]);
const DAY_LAZY_ACT_RE = /^(v65-|v66-|v67-|v671-|v673-|v675-)/;
document.addEventListener('click', (e) => {
const btn = e.target?.closest?.('[data-act]');
if (!btn) return;
const act = btn.dataset.act;
if (act === 'v70-open-weekly-summary') {
e.preventDefault(); e.stopImmediatePropagation();
app.sheet = 'v70-weekly-summary';
app.renderSheet();
app.renderNav();
return;
}
if (act === 'v70-copy-weekly-summary') {
e.preventDefault(); e.stopImmediatePropagation();
const s = computeWeeklySummaryData();
app.copyText(s.shareText);
return;
}
if (act === 'v70-share-weekly-wa') {
e.preventDefault(); e.stopImmediatePropagation();
const s = computeWeeklySummaryData();
window.open(`https://wa.me/?text=${encodeURIComponent(s.shareText)}`, '_blank', 'noopener');
return;
}
if (!app._v70LazyVouchersInstalled && (VOUCHER_LAZY_ACTS.has(act) || act.startsWith('v681-') || act.startsWith('v683-') || act.startsWith('v684-'))) {
if (!act.startsWith('v681-qa-') && act !== 'v681-copy-media-rules') {
e.preventDefault(); e.stopImmediatePropagation();
const ds = { ...btn.dataset };
app.ensureLazyVouchersLoaded().then(ok => {
if (!ok) return;
if (act === 'v681-open-add-voucher') { app.openVoucherFormSheet(null); return; }
if (act === 'v681-peek-to-vouchers') { app.closePeek(); app.tab = 'vouchers'; app.renderHeader(); app.renderMain(); app.renderNav(); return; }
if (btn.isConnected) btn.click();
else {
const proxy = document.createElement('button');
Object.assign(proxy.dataset, ds);
document.body.appendChild(proxy);
proxy.click();
proxy.remove();
}
});
return;
}
}
if (!app._v70LazyDayStudioInstalled && DAY_LAZY_ACT_RE.test(act) && act !== 'v671-add-shared' && act !== 'v671-open-shared-sched') {
e.preventDefault(); e.stopImmediatePropagation();
const ds = { ...btn.dataset };
app.ensureLazyDayStudioLoaded().then(ok => {
if (!ok) return;
if (act === 'v67-open-day') {
if (ds.date) { app.calSelectedDate = ds.date; app.calAnchorDate = ds.date; }
app.calViewMode = 'day';
app.tab = 'calendar';
app.renderHeader();
app.renderMain();
app.renderNav();
return;
}
if (btn.isConnected) btn.click();
});
return;
}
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
if (act === 'copy-firebase-rules' || act === 'copy-dynamic-firebase-rules' || act === 'v681-copy-media-rules') {
e.preventDefault(); e.stopImmediatePropagation();
app.copyText(buildV681FirebaseRules(app.cloudSecret));
return;
}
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
}, true);
document.addEventListener('submit', (e) => {
const form = e.target;
if (form?.id === 'quick-expense-form' && app.quickExpenseDraft?.splitType === 'to_joint') {
const tIn = document.getElementById('qa-exp-title');
if (tIn && !tIn.value.trim()) {
tIn.value = 'כסף להעברה למשותף';
app.quickExpenseDraft.title = 'כסף להעברה למשותף';
}
return;
}
}, true);
Proto.registerServiceWorker = function () {};
const buildFreshReloadUrl = () => {
try {
const sp = new URLSearchParams(location.search);
if (app.cloudUrl && !sp.has('cloud') && window.navigator.standalone) sp.set('cloud', app.cloudUrl);
if (app.cloudSecret && !sp.has('secret') && window.navigator.standalone) sp.set('secret', app.cloudSecret);
sp.set('r', String(Date.now()));
return `${location.pathname}?${sp.toString()}`;
} catch {
return `${location.pathname}?r=${Date.now()}`;
}
};
const purgeCodeCachesOnlyAndNavigate = async () => {
try { localStorage.removeItem('ra_v70_hub_snap_v1'); } catch {}
if ('caches' in window) {
try {
const ks = await caches.keys();
await Promise.all(ks.filter(k => !k.startsWith('pulse-duo-media')).map(k => caches.delete(k)));
} catch {}
}
location.replace(buildFreshReloadUrl());
};
Proto.notifyUpdateReady = function (confirmedReady = false) {
if (this._swUpdateNotified) return;
const reg = this._swReg;
if (!confirmedReady) {
if (!reg) return;
if (reg.installing && !reg.waiting) {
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
if (!reg.waiting) return;
}
if (reg && !reg.waiting && !reg.installing) return;
this._swUpdateNotified = true;
this.toast('✨ גרסה חדשה ירדה ומוכנה!', 'indigo', {
label: '🔄 רענן עכשיו',
onClick: () => {
if (this._swApplyingUpdate) return;
this._swApplyingUpdate = true;
try { localStorage.removeItem('ra_v70_hub_snap_v1'); } catch {}
this.toast('⏳ מחיל עדכון ומרענן...', 'indigo', null, 3500);
const applyAndReload = async (r) => {
if (!('serviceWorker' in navigator) || !r) {
location.replace(buildFreshReloadUrl());
return;
}
let done = false;
const finishCleanNav = () => {
if (done) return;
done = true;
location.replace(buildFreshReloadUrl());
};
const finishCacheFallback = () => {
if (done) return;
done = true;
purgeCodeCachesOnlyAndNavigate();
};
const activateWaiting = (w) => {
navigator.serviceWorker.addEventListener('controllerchange', finishCleanNav, { once: true });
try {
w.addEventListener('statechange', () => {
if (w.state === 'activated') setTimeout(finishCleanNav, 80);
});
} catch {}
try { w.postMessage({ type: 'SKIP_WAITING' }); } catch {}
setTimeout(finishCacheFallback, 2600);
};
if (r.waiting) {
activateWaiting(r.waiting);
return;
}
if (r.installing) {
const nw = r.installing;
nw.addEventListener('statechange', () => {
if (r.waiting) activateWaiting(r.waiting);
else if (nw.state === 'activated') finishCleanNav();
});
setTimeout(finishCacheFallback, 4000);
return;
}
finishCleanNav();
};
if ('serviceWorker' in navigator) {
navigator.serviceWorker.getRegistration()
.then(r => applyAndReload(r || this._swReg))
.catch(() => purgeCodeCachesOnlyAndNavigate());
} else {
location.replace(buildFreshReloadUrl());
}
}
}, 15000);
};
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
const watchNewWorker = (nw) => {
if (!nw || nw._v684Watched) return;
nw._v684Watched = true;
nw.addEventListener('statechange', () => {
if (nw.state === 'installed' && navigator.serviceWorker.controller) {
app.notifyUpdateReady(true);
}
});
};
navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).then(reg => {
if (!reg) return;
app._swReg = reg;
if (!reg._v708UpdateBound) {
reg._v708UpdateBound = true;
reg.addEventListener('updatefound', () => {
watchNewWorker(reg.installing);
});
}
if (reg.waiting && navigator.serviceWorker.controller) {
app.notifyUpdateReady(true);
} else if (reg.installing) {
watchNewWorker(reg.installing);
}
}).catch(() => {});
}
setTimeout(() => maybePruneExpiredVouchersLazily(false), 3500);
if (window.__v682RequestedVouchersTab) {
window.__v682RequestedVouchersTab = false;
app.userNavigated = true;
app.tab = 'vouchers';
app.explicitTabFromUrl = true;
if (window.__v75RequestedVoucherFilter) {
app.voucherFilterExpiry = window.__v75RequestedVoucherFilter;
window.__v75RequestedVoucherFilter = '';
}
app.renderHeader?.();
app.renderMain?.();
app.renderNav?.();
}
const origBuildHomeViewV710 = Proto.buildHomeView;
if (typeof origBuildHomeViewV710 === 'function') {
Proto.buildHomeView = function (...args) {
let html = origBuildHomeViewV710.apply(this, args);
try {
const fin = FinanceEngine.computeSummary(this.expensesList);
const me = this.user === 'adi' ? 'adi' : 'ronen';
let balHtml = '';
if (!fin.balanceAgorot) {
balHtml = '<div class="v710-bento-bal"><div class="v710-bento-bal-dir" style="color:var(--emerald)">מאוזנים לגמרי ✨</div></div>';
} else {
const iOwe = fin.direction.debtor === me;
const color = iOwe ? 'var(--rose)' : 'var(--emerald)';
const dirTxt = iOwe
? (me === 'adi' ? 'את מחזירה לרונן' : 'אתה מחזיר לעדי')
: (me === 'adi' ? 'רונן מחזיר לך' : 'עדי מחזירה לך');
balHtml = `<div class="v710-bento-bal"><div class="v710-bento-bal-dir" style="color:${color}">${esc(dirTxt)}</div><div class="v710-bento-bal-amt mono" style="color:${color}">${formatILS(Math.abs(fin.balanceAgorot))}</div></div>`;
}
html = html.replace(
/(data-act="tab" data-tab="wallet"[\s\S]*?)<div class="mono truncate"[^>]*>[\s\S]*?<\/div>/,
`$1${balHtml}`
);
} catch {}
if (!html.includes('v73-tasks-arch-bar')) {
html += `<section id="v73-tasks-arch-bar" class="v73-quick-bar"><span style="font-size:11.5px;font-weight:800;color:var(--text-2)">📦 ארכיון משימות ישנות (מעל 30 יום)</span><button type="button" data-act="v72-view-archive" class="mini-act indigo">צפה / שחזר</button></section>`;
}
return html;
};
}
const TIME_OF_DAY_LEAD_RE = /^(?:ל)?(?:היום\s+|מחר\s+|מחרתיים\s+)?(?:בערב|הערב|לערב|בבוקר|הבוקר|לבוקר|בצהריים|אחה["״]?צ|אחר\s+הצהריים|בלילה|הלילה)\s*[,:\-–—]?\s+/;
const TIME_OF_DAY_TRAIL_RE = /\s+(?:ל)?(?:היום\s+|מחר\s+)?(?:בערב|הערב|לערב|בבוקר|הבוקר|לבוקר|בצהריים|אחה["״]?צ|אחר\s+הצהריים|בלילה|הלילה)$/;
const cleanTimeOfDayFromTaskTitle = (title = '', hasDueTime = false) => {
let t = String(title || '').replace(/[\u200E\u200F]/g, '').replace(/\s+/g, ' ').trim();
if (!t || !hasDueTime) return t;
const strippedLead = t.replace(TIME_OF_DAY_LEAD_RE, '').trim();
if (strippedLead.length >= 2) t = strippedLead;
const strippedTrail = t.replace(TIME_OF_DAY_TRAIL_RE, '').trim();
if (strippedTrail.length >= 2) t = strippedTrail;
return t;
};
if (NLPEngine && typeof NLPEngine.parseQuickTaskInput === 'function' && !NLPEngine._v710Wrapped) {
const origParseQuickTask = NLPEngine.parseQuickTaskInput.bind(NLPEngine);
NLPEngine.parseQuickTaskInput = function (raw, activeUser) {
const res = origParseQuickTask(raw, activeUser);
if (res && res.title && res.dueTime) {
res.title = cleanTimeOfDayFromTaskTitle(res.title, true);
}
return res;
};
const HEB_ACTION_INF_SET = new Set([
'לקנות', 'לשטוף', 'לקפל', 'להוריד', 'להכין', 'לבשל', 'לנקות', 'לסדר', 'להתקשר', 'לשלם',
'לבדוק', 'להזמין', 'לשלוח', 'לתאם', 'לקבוע', 'לאסוף', 'להחזיר', 'לתלות', 'לגהץ', 'לצלם',
'לחפש', 'לכתוב', 'לסגור', 'לעדכן', 'לתקן', 'להחליף', 'למלא', 'לפנות', 'לזרוק', 'לקחת',
'להביא', 'להוציא', 'להעביר', 'להירשם', 'להפקיד', 'לשריין', 'לארוז', 'להטעין', 'לפתוח',
'לבטל', 'להאריך', 'לחדש', 'להדפיס', 'להשקות', 'להאכיל', 'לטייל', 'למדוד', 'לחתוך',
'לפרק', 'להרכיב', 'לצבוע', 'לשאוב', 'לדבר', 'לשאול', 'לברר', 'לוודא', 'להזכיר', 'לקבל',
'להעלות', 'לשים', 'לתת', 'להכניס', 'לסרוק', 'לחבר', 'לנתק', 'לשמור', 'למחוק', 'לערוך',
'לבחור', 'להשוות', 'לעבור', 'לגשת', 'לנסוע', 'להגיע', 'לחזור', 'ליצור', 'להגיש', 'לחתום'
]);
const COMPOUND_VERB_PAIRS = new Set([
'לבדוק+לסגור', 'לבדוק+להזמין', 'לשטוף+לייבש', 'לנקות+לסדר', 'לסדר+לנקות',
'לקנות+להביא', 'להכין+לבשל', 'לכתוב+לשלוח', 'לארוז+לקחת', 'להוריד+לזרוק',
'להתקשר+לתאם', 'להתקשר+לקבוע', 'לדבר+לסגור', 'לברר+לסגור', 'לקפל+לסדר'
]);
NLPEngine.parseMultipleTasksInput = function (rawText = '', activeUser = 'ronen') {
const clean = String(rawText || '').replace(/[\u200E\u200F]/g, '').replace(/\s+/g, ' ').trim();
if (!clean) return [];
const envelope = NLPEngine.parseQuickTaskInput(clean, activeUser);
const sharedDate = envelope.dueDate || '';
const sharedTime = envelope.dueTime || '';
const sharedAssignee = envelope.assignee || activeUser;
let body = clean
.replace(/^(?:ל)?(?:היום|מחר|מחרתיים)(?:\s+(?:בערב|הערב|בבוקר|הבוקר|בצהריים|אחה["״]?צ|אחר\s+הצהריים|בלילה|הלילה))?\s*[,:\-–—]?\s+/, '')
.replace(/^(?:בערב|הערב|לערב|בבוקר|הבוקר|בצהריים|בלילה|הלילה)\s*[,:\-–—]?\s+/, '')
.trim();
if (body.length < 3) body = clean;
let rawChunks = body
.split(/\r?\n|;|•|(?:\s*,\s*)|(?:\s+(?:וגם|ועוד|ואחר\s*כך|אחר\s*כך|ובנוסף)\s+)/)
.map(s => s.trim())
.filter(Boolean);
const finalChunks = [];
for (const chunk of rawChunks) {
const words = chunk.split(/\s+/).filter(Boolean);
if (words.length < 3) {
finalChunks.push(chunk);
continue;
}
const parts = [];
let cur = [words[0]];
let lastVerb = words[0].replace(/^ו(?=ל)/, '');
for (let i = 1; i < words.length; i++) {
const w = words[i];
const baseInf = w.replace(/^ו(?=ל)/, '');
const isActionInf = HEB_ACTION_INF_SET.has(baseInf);
const isCompound = COMPOUND_VERB_PAIRS.has(`${lastVerb}+${baseInf}`) && cur.length === 1;
const prevW = words[i - 1];
const prevIsHelper = /^(?:צריך|צריכה|צריכים|רוצה|רוצים|חייב|חייבת|כדי|בלי|לא|לפני|אחרי|אפשר|לנסות|זכור|לזכור|תזכיר|תזכירי|אל\s*תשכח)$/.test(prevW);
if (isActionInf && !isCompound && !prevIsHelper && cur.length >= 2) {
parts.push(cur.join(' '));
cur = [baseInf]; 
lastVerb = baseInf;
} else {
cur.push(w);
if (isActionInf) lastVerb = baseInf;
}
}
if (cur.length) parts.push(cur.join(' '));
finalChunks.push(...parts);
}
const results = [];
const seenTitles = new Set();
for (const ch of finalChunks) {
const cleanedCh = ch.replace(/^[,:\-–—•\s]+|[,:\-–—•\s]+$/g, '').trim();
if (cleanedCh.length < 2) continue;
const parsed = NLPEngine.parseQuickTaskInput(cleanedCh, activeUser);
const finalDueDate = parsed.dueDate || sharedDate;
const finalDueTime = parsed.dueTime || sharedTime;
const finalTitle = cleanTimeOfDayFromTaskTitle(parsed.title || cleanedCh, Boolean(finalDueTime));
if (!finalTitle || finalTitle.length < 2) continue;
const key = finalTitle.toLowerCase();
if (seenTitles.has(key)) continue;
seenTitles.add(key);
results.push({
...parsed,
title: finalTitle,
dueDate: finalDueDate,
dueTime: finalDueTime,
assignee: parsed.assignee && parsed.assignee !== activeUser ? parsed.assignee : sharedAssignee
});
}
return results;
};
NLPEngine._v710Wrapped = true;
}
app._v710KeepSingleTask = false;
const syncQuickTaskSplitPreview = () => {
const inp = document.getElementById('qt-title');
if (!inp) return;
let bar = document.getElementById('v710-qt-split-bar');
const raw = String(inp.value || '').trim();
const items = (raw && !app._v710KeepSingleTask && typeof NLPEngine?.parseMultipleTasksInput === 'function')
? NLPEngine.parseMultipleTasksInput(raw, app.user)
: [];
if (items.length < 2) {
if (bar) bar.remove();
return;
}
if (!bar) {
bar = document.createElement('div');
bar.id = 'v710-qt-split-bar';
bar.className = 'v710-qt-split-bar';
const anchor = document.getElementById('qt-nlp-preview') || inp.parentElement;
anchor?.insertAdjacentElement('afterend', bar);
}
const timeTag = items[0].dueDate
? ` (${formatShortHebDate(items[0].dueDate)}${items[0].dueTime ? ` • ${items[0].dueTime}` : ''})`
: '';
bar.innerHTML = `
      <div class="v710-qt-split-head">
        <span>✂️ זוהו ${items.length} משימות${esc(timeTag)}</span>
        <button type="button" data-act="v710-qt-keep-single" class="mini-act" style="font-size:10.5px">השאר כאחת</button>
      </div>
      <div class="v710-qt-split-chips">
        ${items.slice(0, 6).map(it => `<span class="v710-qt-split-chip">${esc(it.title)}</span>`).join('')}
        ${items.length > 6 ? `<span class="v710-qt-split-chip">+${items.length - 6}</span>` : ''}
      </div>
    `;
};
document.addEventListener('input', (e) => {
if (e.target?.id === 'qt-title') {
if (!String(e.target.value || '').trim()) app._v710KeepSingleTask = false;
syncQuickTaskSplitPreview();
}
});
document.addEventListener('click', (e) => {
const btn = e.target?.closest?.('[data-act="v710-qt-keep-single"]');
if (!btn) return;
e.preventDefault();
e.stopImmediatePropagation();
app._v710KeepSingleTask = true;
document.getElementById('v710-qt-split-bar')?.remove();
app.toast('יישמר כמשימה אחת', 'indigo');
}, true);
document.addEventListener('submit', (e) => {
if (e.target?.id !== 'quick-task-form') return;
if (app.editingTaskId || app._v710KeepSingleTask) {
app._v710KeepSingleTask = false;
return;
}
const inp = document.getElementById('qt-title');
const raw = String(inp?.value || '').trim();
if (!raw || typeof NLPEngine?.parseMultipleTasksInput !== 'function') return;
const items = NLPEngine.parseMultipleTasksInput(raw, app.user);
if (items.length < 2) return;
e.preventDefault();
e.stopImmediatePropagation();
const draft = app.quickTaskDraft || {};
const created = [];
for (const it of items) {
const t = safeNormTask({
title: it.title,
category: it.category || draft.category || 'home',
assignee: draft.assignee || it.assignee || app.user,
priority: it.priority || draft.priority || 'normal',
dueDate: draft.dueDate || it.dueDate || '',
dueTime: draft.dueTime || it.dueTime || '',
notes: draft.notes || '',
recurrence: draft.recurrence || '',
tripId: draft.tripId || ''
}, app.user);
app.saveTask(t, 'הוסיף/ה משימה (פיצול)');
created.push(t);
}
app.sheet = null;
app.quickTaskDraft = null;
app._v710KeepSingleTask = false;
app.renderSheet();
app.renderNav();
FeedbackEngine.play('complete', app.settings.soundEnabled);
app.toast(`✂️ נוספו ${created.length} משימות נפרדות!`, 'emerald', {
label: '↩️ בטל הכל',
onClick: () => {
for (const c of created) {
delete app.tasksMap[c.id];
app.cloud.atomicWrite('tasks', c.id, null);
}
app.saveLocal('tasks');
app.renderMainPreservingFocus();
app.toast('המשימות בוטלו', 'indigo');
}
}, 7000);
}, true);
const prevBgRefineV710 = Proto.runBackgroundTaskRefine;
Proto.runBackgroundTaskRefine = async function (taskId, rawText, touched = {}) {
const origTask = this.tasksMap[taskId];
if (!origTask || origTask.done) return;
const startSnap = origTask.updatedAt || '';
const words = String(rawText || origTask.title || '').trim().split(/\s+/).filter(Boolean);
const hasAiKey = Boolean(this.aiKeys?.groq || this.aiKeys?.gemini || this.aiKeys?.openrouter || this.geminiKey || this.getEdgeGateway?.());
if (words.length >= 4 && !this._v710KeepSingleTask && hasAiKey && FastAIEngine && typeof FastAIEngine.call === 'function') {
const guardStillUntouched = () => {
const latest = this.tasksMap[taskId];
return Boolean(latest && !latest.done && (!startSnap || latest.updatedAt === startSnap));
};
try {
const splitPrompt = `אתה עוזר חכם לניהול משימות זוגיות בעברית (רונן ועדי). היום: ${todayISO(0)}.
טקסט המשימה שנכתב: "${String(rawText || origTask.title).slice(0, 260)}"
האם מדובר במשימה אחת או במספר משימות/פריטים נפרדים שנכתבו ברצף ללא פסיקים?
החזר JSON תקני בלבד (בלי markdown):
- אם זו משימה אחת: {"action":"single","title":"כותרת נקייה בלי שמות חיבה (מאמי/אהבה שלי/יפה שלי) ובלי מילות זמן מיותרות כמו בערב/להיום","category":"home|shopping|wedding|trip|bills|other","dueDate":"YYYY-MM-DD או ריק","dueTime":"HH:MM או ריק","assignee":"ronen|adi|both"}
- אם אלו 2 עד 8 משימות נפרדות: {"action":"split","tasks":[{"title":"...","category":"home|shopping|wedding|trip|bills|other","dueDate":"...","dueTime":"...","assignee":"ronen|adi|both"}]}
כללים קריטיים:
1. שמור צירופי סמיכות יחד! למשל: "חומרי יצירה" = 1 פריט, "ביטוח רכב" = 1 פריט, "ניקוי הספה" = 1 פריט.
2. הורש תאריך ושעה משותפים (כמו "להיום בערב" -> 19:00) לכל המשימות והסר את מילות הזמן מהכותרות.
3. אל תמציא פריטים שלא נאמרו. החזר split רק כשבאמת יש 2+ משימות/קניות מובחנות.`;
const aiRes = await FastAIEngine.call(splitPrompt, {
provider: this.aiProvider,
keys: this.aiKeys,
modelsMap: this.aiModelsMap,
geminiKey: this.geminiKey,
temperature: 0.1,
maxTokens: 480,
timeoutMs: 6500
});
if (!guardStillUntouched()) return;
const parsed = GeminiAIEngine.extractJSON(aiRes?.text || '');
if (parsed && parsed.action === 'split' && Array.isArray(parsed.tasks) && parsed.tasks.length >= 2) {
const cleanList = parsed.tasks
.map(it => ({
title: cleanTimeOfDayFromTaskTitle(String(it?.title || '').trim().slice(0, 90), Boolean(it?.dueTime || origTask.dueTime)),
category: ['home', 'shopping', 'wedding', 'trip', 'bills', 'other'].includes(it?.category) ? it.category : origTask.category,
dueDate: /^\d{4}-\d{2}-\d{2}$/.test(String(it?.dueDate || '')) ? it.dueDate : (origTask.dueDate || ''),
dueTime: /^\d{2}:\d{2}$/.test(String(it?.dueTime || '')) ? it.dueTime : (origTask.dueTime || ''),
assignee: ['ronen', 'adi', 'both'].includes(it?.assignee) ? it.assignee : origTask.assignee
}))
.filter(it => it.title.length >= 2)
.slice(0, 8);
if (cleanList.length >= 2) {
const origBackup = JSON.parse(JSON.stringify(origTask));
delete this.tasksMap[taskId];
this.cloud.atomicWrite('tasks', taskId, null);
const created = [];
for (const it of cleanList) {
const nt = safeNormTask({
...it,
priority: origTask.priority,
notes: origTask.notes,
recurrence: origTask.recurrence,
tripId: origTask.tripId
}, this.user);
this.tasksMap[nt.id] = nt;
this.cloud.atomicWrite('tasks', nt.id, nt);
created.push(nt);
}
this.logAudit('פיצול משימות חכם (AI)', `${created.length} משימות`);
this.saveLocal('tasks', 'audit');
this.renderMainPreservingFocus();
this.refreshPeekIfOpen();
FeedbackEngine.play('pop', this.settings.soundEnabled);
this.toast(`✨ פוצל אוטומטית ל-${created.length} משימות`, 'indigo', {
label: '↩️ אחד חזרה',
onClick: () => {
for (const c of created) {
delete this.tasksMap[c.id];
this.cloud.atomicWrite('tasks', c.id, null);
}
this.tasksMap[origBackup.id] = origBackup;
this.cloud.atomicWrite('tasks', origBackup.id, origBackup);
this.saveLocal('tasks');
this.renderMainPreservingFocus();
this.toast('אוחד חזרה למשימה אחת', 'emerald');
}
}, 7500);
return;
}
} else if (parsed && parsed.action === 'single' && parsed.title) {
const suggestedSplit = Array.isArray(aiRes?.splitSuggested) && aiRes.splitSuggested.length >= 2 ? aiRes.splitSuggested : null;
const strippedPet = NLPEngine?.stripPetNameResidual ? NLPEngine.stripPetNameResidual(parsed.title) : parsed.title;
const cleanTitle = cleanTimeOfDayFromTaskTitle(strippedPet, Boolean(parsed.dueTime || origTask.dueTime));
const nextCat = (!touched.category && ['home', 'shopping', 'wedding', 'trip', 'bills', 'other'].includes(parsed.category)) ? parsed.category : origTask.category;
const nextDueDate = (!touched.dueDate && /^\d{4}-\d{2}-\d{2}$/.test(String(parsed.dueDate || ''))) ? parsed.dueDate : origTask.dueDate;
const nextDueTime = (!touched.dueTime && /^\d{2}:\d{2}$/.test(String(parsed.dueTime || ''))) ? parsed.dueTime : origTask.dueTime;
const nextAssignee = (!touched.assignee && ['ronen', 'adi', 'both'].includes(parsed.assignee)) ? parsed.assignee : origTask.assignee;
const changed = (cleanTitle && cleanTitle !== origTask.title) ||
nextCat !== origTask.category ||
nextDueDate !== origTask.dueDate ||
nextDueTime !== origTask.dueTime ||
nextAssignee !== origTask.assignee;
const untouchedNow = guardStillUntouched();
if (changed && untouchedNow) {
this.saveTask({
...origTask,
title: cleanTitle || origTask.title,
category: nextCat,
dueDate: nextDueDate,
dueTime: nextDueTime,
assignee: nextAssignee
}, 'טיוב חכם (AI)');
}
if (suggestedSplit && untouchedNow) {
const cleanSug = suggestedSplit
.map(it => ({
title: cleanTimeOfDayFromTaskTitle(String(it?.title || '').trim().slice(0, 90), Boolean(it?.dueTime || origTask.dueTime)),
category: ['home', 'shopping', 'wedding', 'trip', 'bills', 'other'].includes(it?.category) ? it.category : origTask.category,
dueDate: /^\d{4}-\d{2}-\d{2}$/.test(String(it?.dueDate || '')) ? String(it.dueDate) : (origTask.dueDate || ''),
dueTime: /^\d{2}:\d{2}$/.test(String(it?.dueTime || '')) ? String(it.dueTime) : (origTask.dueTime || ''),
assignee: ['ronen', 'adi', 'both'].includes(it?.assignee) ? it.assignee : origTask.assignee
}))
.filter(it => it.title.length >= 2)
.slice(0, 8);
if (cleanSug.length >= 2) {
this.toast(`✂️ נראו כאן ${cleanSug.length} משימות — לפצל?`, 'indigo', {
label: `פצל ל-${cleanSug.length}`,
onClick: () => {
const curLatest = this.tasksMap[taskId];
if (!curLatest) return;
const origBak = JSON.parse(JSON.stringify(curLatest));
delete this.tasksMap[taskId];
this.cloud.atomicWrite('tasks', taskId, null);
const created = [];
for (const it of cleanSug) {
const nt = safeNormTask({ ...it, priority: origBak.priority, notes: origBak.notes, recurrence: origBak.recurrence, tripId: origBak.tripId }, this.user);
this.tasksMap[nt.id] = nt;
this.cloud.atomicWrite('tasks', nt.id, nt);
created.push(nt);
}
this.logAudit('פיצול משימות (בחירת משתמש)', `${created.length} משימות`);
this.saveLocal('tasks', 'audit');
this.renderMainPreservingFocus();
this.toast(`✨ פוצל ל-${created.length} משימות`, 'emerald', {
label: '↩️ אחד חזרה',
onClick: () => {
for (const c of created) { delete this.tasksMap[c.id]; this.cloud.atomicWrite('tasks', c.id, null); }
this.tasksMap[origBak.id] = origBak;
this.cloud.atomicWrite('tasks', origBak.id, origBak);
this.saveLocal('tasks');
this.renderMainPreservingFocus();
}
}, 7000);
}
}, 8000);
}
}
return;
}
} catch {}
}
return prevBgRefineV710.call(this, taskId, rawText, touched);
};
if (typeof document !== 'undefined' && !window._v73SheetDragBound) {
window._v73SheetDragBound = true;
let shDrag = null;
document.addEventListener('touchstart', (ev) => {
if (!ev.touches || ev.touches.length !== 1) return;
const head = ev.target?.closest?.('.sheet-head');
if (!head || ev.target?.closest?.('button, input, a, select, textarea, label')) return;
const panel = head.closest('.sheet-panel');
if (!panel || (panel.scrollTop || 0) > 2) return;
shDrag = { panel, startY: ev.touches[0].clientY, curDy: 0 };
}, { passive: true });
document.addEventListener('touchmove', (ev) => {
if (!shDrag || !ev.touches || ev.touches.length !== 1) return;
const dy = ev.touches[0].clientY - shDrag.startY;
if (dy > 8) {
shDrag.curDy = Math.min(260, dy);
shDrag.panel.classList.add('is-sheet-dragging');
shDrag.panel.style.transform = `translate3d(0, ${shDrag.curDy}px, 0)`;
} else {
shDrag.curDy = 0;
shDrag.panel.classList.remove('is-sheet-dragging');
shDrag.panel.style.transform = '';
}
}, { passive: true });
const endSheetDrag = () => {
if (!shDrag) return;
const { panel, curDy } = shDrag;
shDrag = null;
panel.classList.remove('is-sheet-dragging');
panel.style.transform = '';
if (curDy >= 76) {
const closeBtn = panel.querySelector('#v72-batch-close, #v73-rec-close, [data-act="close-sheet"]');
if (closeBtn) {
closeBtn.click();
} else if (app.sheet) {
app.sheet = null;
app.renderSheet();
app.renderNav();
}
}
};
document.addEventListener('touchend', endSheetDrag, { passive: true });
document.addEventListener('touchcancel', endSheetDrag, { passive: true });
}
app.applyTheme();
app.renderHeader();
app.renderMain();
}
