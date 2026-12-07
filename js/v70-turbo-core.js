// Pulse Duo v7.5.1
import { KEYS, TRIP_CURRENCIES, todayISO } from './constants.js';
import { CloudSyncEngine, FinanceEngine, FxEngine } from './engines.js';
import { encodeWorkScheduleForWire, encodeSharedScheduleForWire } from './v65-hardening.js?v=7.5.1';
const V70_VERSION = '7.5.1';
const IDB_NAME = 'pulse-duo-db-v1';
const IDB_STORE = 'kv';
const HUB_SNAP_KEY = 'ra_v70_hub_snap_v1';
const SNAPSHOT_TS_KEY = 'ra_v65_last_snapshot_day';
const VOUCHERS_LS_KEY = 'ra_v68_vouchers';
const PENDING_MEDIA_LS_KEY = 'ra_v68_pending_media';
const MEDIA_CACHE_NAME = 'pulse-duo-media-v1';
const SEED_IDS = new Set(['welcome_rabbi', 'welcome_tami4']);
const SAFE_FB_KEY_RE = /^[^.#$\[\]\/]{1,128}$/;
function fnv1a32(str = '') {
let h = 0x811c9dc5;
for (let i = 0; i < str.length; i++) {
h ^= str.charCodeAt(i);
h = Math.imul(h, 0x01000193) >>> 0;
}
return h.toString(36);
}
async function fetchWithTimeout(url, options = {}, ms = 9000) {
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
function scheduleIdle(fn, delayMs = 60, timeoutMs = 800) {
if (typeof requestIdleCallback === 'function') {
return setTimeout(() => requestIdleCallback(fn, { timeout: timeoutMs }), delayMs);
}
return setTimeout(fn, delayMs);
}
function getNodeKey(node) {
if (!node || node.nodeType !== 1) return '';
if (node.id) return '#' + node.id;
const did = node.getAttribute('data-id') || node.getAttribute('data-key') || node.getAttribute('data-date');
if (did) return node.tagName + ':' + did;
return '';
}
function syncElementAttributes(oldEl, newEl, isFocusedInput) {
const oldAttrs = oldEl.attributes;
const newAttrs = newEl.attributes;
for (let i = oldAttrs.length - 1; i >= 0; i--) {
const name = oldAttrs[i].name;
if (!newEl.hasAttribute(name)) {
if (isFocusedInput && name === 'value') continue;
oldEl.removeAttribute(name);
}
}
for (let i = 0; i < newAttrs.length; i++) {
const attr = newAttrs[i];
if (isFocusedInput && attr.name === 'value') continue;
if (oldEl.getAttribute(attr.name) !== attr.value) {
oldEl.setAttribute(attr.name, attr.value);
}
}
const tag = oldEl.tagName;
if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
if (!isFocusedInput && 'value' in newEl && oldEl.value !== newEl.value) {
oldEl.value = newEl.value;
}
if (tag === 'INPUT' && (oldEl.type === 'checkbox' || oldEl.type === 'radio')) {
const wantChecked = newEl.hasAttribute('checked');
if (oldEl.checked !== wantChecked) oldEl.checked = wantChecked;
}
if ('disabled' in newEl && oldEl.disabled !== newEl.disabled) {
oldEl.disabled = newEl.disabled;
}
}
}
function morphNode(oldNode, newNode, activeEl) {
if (oldNode.nodeType !== newNode.nodeType || oldNode.nodeName !== newNode.nodeName) {
oldNode.replaceWith(newNode.cloneNode(true));
return;
}
if (oldNode.nodeType === 3 || oldNode.nodeType === 8) {
if (oldNode.nodeValue !== newNode.nodeValue) {
oldNode.nodeValue = newNode.nodeValue;
}
return;
}
if (oldNode.nodeType === 1) {
const isFocusedInput = Boolean(
activeEl && oldNode === activeEl &&
(oldNode.tagName === 'INPUT' || oldNode.tagName === 'TEXTAREA' || oldNode.tagName === 'SELECT')
);
syncElementAttributes(oldNode, newNode, isFocusedInput);
if (isFocusedInput && oldNode.tagName === 'TEXTAREA') return;
morphChildren(oldNode, newNode, activeEl);
}
}
function morphChildren(oldParent, newParent, activeEl) {
const newChildren = Array.from(newParent.childNodes);
const oldKeyMap = new Map();
for (const child of Array.from(oldParent.childNodes)) {
const k = getNodeKey(child);
if (k) oldKeyMap.set(k, child);
}
let oldCursor = oldParent.firstChild;
for (let i = 0; i < newChildren.length; i++) {
const newChild = newChildren[i];
const newKey = getNodeKey(newChild);
if (newKey && oldKeyMap.has(newKey)) {
const matched = oldKeyMap.get(newKey);
oldKeyMap.delete(newKey);
if (matched !== oldCursor) {
oldParent.insertBefore(matched, oldCursor);
} else {
oldCursor = oldCursor ? oldCursor.nextSibling : null;
}
morphNode(matched, newChild, activeEl);
continue;
}
const cursorKey = getNodeKey(oldCursor);
if (cursorKey && oldKeyMap.has(cursorKey)) {
oldParent.insertBefore(newChild.cloneNode(true), oldCursor);
continue;
}
if (oldCursor && oldCursor.nodeType === newChild.nodeType && oldCursor.nodeName === newChild.nodeName && !cursorKey) {
const nextSib = oldCursor.nextSibling;
morphNode(oldCursor, newChild, activeEl);
oldCursor = nextSib;
} else {
oldParent.insertBefore(newChild.cloneNode(true), oldCursor);
}
}
while (oldCursor) {
const next = oldCursor.nextSibling;
oldParent.removeChild(oldCursor);
oldCursor = next;
}
for (const leftover of oldKeyMap.values()) {
if (leftover.parentNode === oldParent) oldParent.removeChild(leftover);
}
}
class PulseStorageDB {
constructor() {
this._dbPromise = null;
this._supported = typeof indexedDB !== 'undefined';
}
open() {
if (!this._supported) return Promise.resolve(null);
if (this._dbPromise) return this._dbPromise;
this._dbPromise = new Promise(resolve => {
try {
const req = indexedDB.open(IDB_NAME, 1);
req.onupgradeneeded = () => {
const db = req.result;
if (!db.objectStoreNames.contains(IDB_STORE)) {
db.createObjectStore(IDB_STORE, { keyPath: 'key' });
}
};
req.onsuccess = () => resolve(req.result);
req.onerror = () => {
this._dbPromise = null;
resolve(null);
};
} catch {
this._dbPromise = null;
resolve(null);
}
});
return this._dbPromise;
}
async putBatch(entries = []) {
if (!entries.length) return false;
const db = await this.open();
if (!db) return false;
return new Promise(resolve => {
try {
const tx = db.transaction(IDB_STORE, 'readwrite');
const store = tx.objectStore(IDB_STORE);
const now = Date.now();
for (const item of entries) {
store.put({ key: item.key, value: item.value, hash: item.hash || '', updatedAt: now });
}
tx.oncomplete = () => resolve(true);
tx.onerror = () => resolve(false);
tx.onabort = () => resolve(false);
} catch {
resolve(false);
}
});
}
async getAll() {
const db = await this.open();
if (!db) return {};
return new Promise(resolve => {
try {
const tx = db.transaction(IDB_STORE, 'readonly');
const req = tx.objectStore(IDB_STORE).getAll();
req.onsuccess = () => {
const out = {};
for (const row of (req.result || [])) {
if (row && row.key) out[row.key] = row.value;
}
resolve(out);
};
req.onerror = () => resolve({});
} catch {
resolve({});
}
});
}
}
export function applyV70TurboCore(app) {
if (!app || app._v70Applied) return;
app._v70Applied = true;
const Proto = Object.getPrototypeOf(app);
const cloud = app.cloud;
const idb = new PulseStorageDB();
if (typeof document !== 'undefined' && !document.getElementById('v70-perf-css')) {
const st = document.createElement('style');
st.id = 'v70-perf-css';
st.textContent = [
'.exp-row,.trip-exp-row,.audit-row,.vch-row{content-visibility:auto;contain-intrinsic-size:auto 66px;}',
'.hub-tile{contain:style;}',
'#main-root[data-v70-snap="1"]{pointer-events:none;opacity:.96;}'
].join('');
document.head.appendChild(st);
}
const stats = {
version: V70_VERSION,
connectCalls: 0,
zeroRttSseConnects: 0,
preParseRootSkips: 0,
errorAuthProbes: 0,
fallbackFullGets: 0,
noopHydrationsSkipped: 0,
batchPatchFlushes: 0,
batchPatchItems: 0,
coalescedWriteBatches: 0,
microtaskFlushes: 0,
auditBatchesFlushed: 0,
localStorageWritesExecuted: 0,
localStorageWritesSkipped: 0,
stringifySkippedByVersion: 0,
idbBatchesWritten: 0,
idbRecoveredKeys: 0,
selectorCacheHits: 0,
selectorCacheMisses: 0,
financeCacheHits: 0,
financeCacheMisses: 0,
domMorphPatches: 0,
domFullReplaces: 0,
domMorphAvgMs: 0,
hubSnapshotsSaved: 0,
fxParallelRaces: 0,
lastConnectMs: 0,
rollingSnapshotsWritten: 0,
pendingMediaFlushed: 0
};
let morphTimeAccum = 0;
app._v70Stats = stats;
app.getBackendStats = () => ({
...stats,
queueLength: app.cloud?.queue?.length || 0,
inFlightCount: app.cloud?.inFlightWrites?.size || 0,
coalescePending: app.cloud?._coalesceBuf?.size || 0,
auditPending: Object.keys(app.cloud?._auditBuf || {}).length
});
app.inspectIndexedDB = () => idb.getAll();
const colVersions = {
tasks: 1,
expenses: 1,
shopping: 1,
shop_stats: 1,
trips: 1,
trip_expenses: 1,
events: 1,
vouchers: 1,
audit: 1
};
const bumpCol = (col) => {
if (colVersions[col] !== undefined) colVersions[col]++;
};
app._v70ColVersions = colVersions;
const proxiedMaps = new WeakSet();
const wrapMapWithVersionProxy = (col, targetObj) => {
const base = (targetObj && typeof targetObj === 'object' && !Array.isArray(targetObj)) ? targetObj : {};
if (proxiedMaps.has(base)) return base;
const px = new Proxy(base, {
set(target, prop, value) {
if (target[prop] !== value) bumpCol(col);
target[prop] = value;
return true;
},
deleteProperty(target, prop) {
if (Object.prototype.hasOwnProperty.call(target, prop)) bumpCol(col);
return delete target[prop];
}
});
proxiedMaps.add(px);
return px;
};
const mapBindings = [
['tasksMap', 'tasks'],
['expensesMap', 'expenses'],
['shoppingMap', 'shopping'],
['shopStatsMap', 'shop_stats'],
['tripsMap', 'trips'],
['tripExpensesMap', 'trip_expenses'],
['eventsMap', 'events'],
['vouchersMap', 'vouchers'],
['auditMap', 'audit']
];
for (const [propName, colName] of mapBindings) {
let backing = wrapMapWithVersionProxy(colName, app[propName]);
Object.defineProperty(app, propName, {
configurable: true,
enumerable: true,
get() { return backing; },
set(nextVal) {
backing = wrapMapWithVersionProxy(colName, nextVal);
bumpCol(colName);
}
});
}
const installMemoGetter = (getterName, colName, computeFn) => {
let cachedVer = -1;
let cachedArr = [];
Object.defineProperty(Proto, getterName, {
configurable: true,
get() {
const curVer = colVersions[colName];
if (cachedVer === curVer) {
stats.selectorCacheHits++;
return cachedArr;
}
stats.selectorCacheMisses++;
cachedArr = computeFn.call(this);
cachedVer = curVer;
return cachedArr;
}
});
};
installMemoGetter('tasksList', 'tasks', function () {
return Object.values(this.tasksMap);
});
installMemoGetter('expensesList', 'expenses', function () {
return Object.values(this.expensesMap).sort((a, b) =>
(b.date + (b.updatedAt || '')).localeCompare(a.date + (a.updatedAt || ''))
);
});
installMemoGetter('shoppingList', 'shopping', function () {
return Object.values(this.shoppingMap).sort((a, b) => {
if (Boolean(a.checked) !== Boolean(b.checked)) return a.checked ? 1 : -1;
return (b.updatedAt || '').localeCompare(a.updatedAt || '');
});
});
installMemoGetter('eventsList', 'events', function () {
return Object.values(this.eventsMap).sort((a, b) =>
(a.date + (a.allDay ? '00:00' : (a.startTime || '23:59'))).localeCompare(
b.date + (b.allDay ? '00:00' : (b.startTime || '23:59'))
)
);
});
installMemoGetter('tripsList', 'trips', function () {
const order = { active: 0, planning: 1, archived: 2 };
return Object.values(this.tripsMap).sort((a, b) => {
const oa = order[a.status] ?? 9;
const ob = order[b.status] ?? 9;
if (oa !== ob) return oa - ob;
return (b.updatedAt || '').localeCompare(a.updatedAt || '');
});
});
installMemoGetter('tripExpensesList', 'trip_expenses', function () {
return Object.values(this.tripExpensesMap).sort((a, b) =>
(b.date + (b.createdAt || b.updatedAt || '')).localeCompare(a.date + (a.createdAt || a.updatedAt || ''))
);
});
installMemoGetter('vouchersList', 'vouchers', function () {
return Object.values(this.vouchersMap || {}).sort((a, b) => {
if (Boolean(a.used) !== Boolean(b.used)) return a.used ? 1 : -1;
if (!a.used) {
const ae = a.expiryDate || '9999-99-99';
const be = b.expiryDate || '9999-99-99';
if (ae !== be) return ae.localeCompare(be);
}
return (b.updatedAt || '').localeCompare(a.updatedAt || '');
});
});
installMemoGetter('auditList', 'audit', function () {
return Object.values(this.auditMap).sort((a, b) => (b.ts || 0) - (a.ts || 0)).slice(0, 60);
});
const origComputeSummary = FinanceEngine.computeSummary.bind(FinanceEngine);
const finSummaryCache = new WeakMap();
FinanceEngine.computeSummary = function (expenses = []) {
if (Array.isArray(expenses)) {
const monthKey = todayISO(0).slice(0, 7);
const hit = finSummaryCache.get(expenses);
if (hit && hit.monthKey === monthKey) {
stats.financeCacheHits++;
return hit.result;
}
stats.financeCacheMisses++;
const res = origComputeSummary(expenses);
finSummaryCache.set(expenses, { monthKey, result: res });
return res;
}
return origComputeSummary(expenses);
};
const lastSavedVersions = new Map();
for (const col of Object.keys(colVersions)) {
lastSavedVersions.set(col, colVersions[col]);
}
const lastSavedSmallHashes = new Map();
let idbPending = new Map();
let idbFlushTimer = null;
const scheduleIdbFlush = () => {
if (idbFlushTimer) return;
idbFlushTimer = scheduleIdle(() => {
idbFlushTimer = null;
if (!idbPending.size) return;
const batch = Array.from(idbPending.values());
idbPending = new Map();
idb.putBatch(batch).then(ok => {
if (ok) stats.idbBatchesWritten++;
}).catch(() => {});
}, 50, 700);
};
Proto.saveLocalImmediate = function (onlyDirty = false) {
if (this.saveTimer) { clearTimeout(this.saveTimer); this.saveTimer = null; }
const writeAll = !onlyDirty || this._dirtyKeys.has('__all__') || this._dirtyKeys.size === 0;
const should = (k) => writeAll || this._dirtyKeys.has(k);
const specs = [
['tasks', KEYS.TASKS, true, () => JSON.stringify(this.tasksMap)],
['expenses', KEYS.EXPENSES, true, () => JSON.stringify(this.expensesMap)],
['shopping', KEYS.SHOPPING, true, () => JSON.stringify(this.shoppingMap)],
['shop_stats', KEYS.SHOP_STATS, true, () => JSON.stringify(this.shopStatsMap)],
['trips', KEYS.TRIPS, true, () => JSON.stringify(this.tripsMap)],
['trip_expenses', KEYS.TRIP_EXPENSES, true, () => JSON.stringify(this.tripExpensesMap)],
['events', KEYS.EVENTS, true, () => JSON.stringify(this.eventsMap)],
['vouchers', VOUCHERS_LS_KEY, true, () => JSON.stringify(this.vouchersMap || {})],
['audit', KEYS.AUDIT, true, () => JSON.stringify(this.auditMap)],
['shop_history', KEYS.SHOP_HISTORY, false, () => JSON.stringify((this.shopHistory || []).slice(0, 150))],
['work_schedule', KEYS.WORK_SCHEDULE, false, () => JSON.stringify(this.workSchedules)],
['cal_opts', KEYS.CAL_OPTS, false, () => JSON.stringify(this.calOpts)],
['visuals', KEYS.VISUALS, false, () => JSON.stringify(this.visuals)],
['settings', KEYS.SETTINGS, false, () => JSON.stringify(this.settings)],
['start_tab', KEYS.START_TAB, false, () => String(this.startTab || 'hub')],
['hub_tiles', KEYS.HUB_TILES, false, () => JSON.stringify(this.hubTiles)]
];
const writeSpecs = () => {
for (const [colKey, lsKey, isProxied, serializeFn] of specs) {
if (!should(colKey)) continue;
if (isProxied && lastSavedVersions.get(colKey) === colVersions[colKey]) {
stats.stringifySkippedByVersion++;
stats.localStorageWritesSkipped++;
continue;
}
const serialized = serializeFn();
if (!isProxied) {
const h = fnv1a32(serialized);
if (!lastSavedSmallHashes.has(lsKey)) {
const existing = localStorage.getItem(lsKey);
if (existing !== null) lastSavedSmallHashes.set(lsKey, fnv1a32(existing));
}
if (lastSavedSmallHashes.get(lsKey) === h) {
stats.localStorageWritesSkipped++;
continue;
}
localStorage.setItem(lsKey, serialized);
lastSavedSmallHashes.set(lsKey, h);
stats.localStorageWritesExecuted++;
idbPending.set(lsKey, { key: lsKey, value: serialized, hash: h });
} else {
localStorage.setItem(lsKey, serialized);
lastSavedVersions.set(colKey, colVersions[colKey]);
stats.localStorageWritesExecuted++;
idbPending.set(lsKey, { key: lsKey, value: serialized, hash: String(colVersions[colKey]) });
}
}
if (idbPending.size) scheduleIdbFlush();
};
try {
writeSpecs();
this._dirtyKeys.clear();
} catch {
try {
const recent = Object.values(this.auditMap || {}).sort((a, b) => (b.ts || 0) - (a.ts || 0)).slice(0, 10);
const nextAudit = {};
for (const a of recent) nextAudit[a.id] = a;
this.auditMap = nextAudit;
this.shopHistory = (this.shopHistory || []).slice(0, 80);
writeSpecs();
this._dirtyKeys.clear();
} catch {
this.toast('⚠️ האחסון המקומי בטלפון מלא — הנתונים מגובים ב-IndexedDB, מומלץ להוריד גיבוי JSON', 'rose', null, 8000);
}
}
};
const isLocalEffectivelyEmpty = () => (
(Object.keys(app.tasksMap || {}).length === 0 || hasOnlySeedTasks(app.tasksMap)) &&
Object.keys(app.expensesMap || {}).length === 0 &&
Object.keys(app.shoppingMap || {}).length === 0 &&
Object.keys(app.eventsMap || {}).length === 0 &&
Object.keys(app.vouchersMap || {}).length === 0
);
if (isLocalEffectivelyEmpty()) {
idb.getAll().then(backup => {
if (!backup || !Object.keys(backup).length || !isLocalEffectivelyEmpty()) return;
const root = {};
const keyToCol = [
[KEYS.TASKS, 'tasks'],
[KEYS.EXPENSES, 'expenses'],
[KEYS.SHOPPING, 'shopping'],
[KEYS.SHOP_STATS, 'shop_stats'],
[KEYS.TRIPS, 'trips'],
[KEYS.TRIP_EXPENSES, 'trip_expenses'],
[KEYS.EVENTS, 'events'],
[VOUCHERS_LS_KEY, 'vouchers'],
[KEYS.WORK_SCHEDULE, 'work_schedule']
];
let recovered = 0;
for (const [k, col] of keyToCol) {
if (!backup[k]) continue;
try {
const parsed = JSON.parse(backup[k]);
if (parsed && typeof parsed === 'object' && Object.keys(parsed).length) {
root[col] = parsed;
recovered++;
}
} catch {}
}
if (recovered > 0) {
stats.idbRecoveredKeys = recovered;
app.hydrateFromCloudRoot(root);
}
}).catch(() => {});
}
let hubSnapTimer = null;
const scheduleHubSnapshotSave = (user) => {
if (hubSnapTimer) clearTimeout(hubSnapTimer);
hubSnapTimer = scheduleIdle(() => {
hubSnapTimer = null;
try {
if (app.tab !== 'hub' || app.shopMode || app.setupMode) return;
const m = document.getElementById('main-root');
if (!m || m.getAttribute('data-v70-snap') === '1') return;
const html = m.innerHTML;
if (!html || html.length > 62000) return;
localStorage.setItem(HUB_SNAP_KEY, JSON.stringify({
v: V70_VERSION,
user: user || app.user || 'ronen',
ts: Date.now(),
html
}));
stats.hubSnapshotsSaved++;
} catch {}
}, 180, 1200);
};
const origHtmlDesc = typeof Element !== 'undefined'
? Object.getOwnPropertyDescriptor(Element.prototype, 'innerHTML')
: null;
app._v70LastTab = app.tab;
app._v70LastShopMode = Boolean(app.shopMode);
const prevRenderMainV70 = Proto.renderMain;
Proto.renderMain = function (...args) {
const mainRoot = typeof document !== 'undefined' ? document.getElementById('main-root') : null;
const wasBootSnap = mainRoot ? mainRoot.getAttribute('data-v70-snap') === '1' : false;
if (wasBootSnap && mainRoot) mainRoot.removeAttribute('data-v70-snap');
const sameView = (this._v70LastTab === this.tab) && (this._v70LastShopMode === Boolean(this.shopMode));
const allowMorph = Boolean(
mainRoot && origHtmlDesc && sameView && !wasBootSnap &&
this.tab !== 'calendar' && mainRoot.childNodes.length > 0
);
let out;
if (allowMorph) {
let morphedThisPass = false;
Object.defineProperty(mainRoot, 'innerHTML', {
configurable: true,
get() { return origHtmlDesc.get.call(this); },
set(nextHtml) {
const t0 = typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now();
try {
const tpl = document.createElement('template');
tpl.innerHTML = String(nextHtml ?? '');
morphChildren(this, tpl.content, document.activeElement);
morphedThisPass = true;
stats.domMorphPatches++;
const dt = (typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now()) - t0;
morphTimeAccum += dt;
stats.domMorphAvgMs = +(morphTimeAccum / stats.domMorphPatches).toFixed(2);
} catch {
origHtmlDesc.set.call(this, nextHtml);
stats.domFullReplaces++;
}
}
});
try {
out = prevRenderMainV70.apply(this, args);
} finally {
delete mainRoot.innerHTML;
}
if (!morphedThisPass) stats.domFullReplaces++;
} else {
stats.domFullReplaces++;
out = prevRenderMainV70.apply(this, args);
}
this._v70LastTab = this.tab;
this._v70LastShopMode = Boolean(this.shopMode);
if (this.tab === 'hub' && !this.shopMode && !this.setupMode) {
scheduleHubSnapshotSave(this.user);
}
return out;
};
try {
const m0 = document.getElementById('main-root');
if (m0 && m0.getAttribute('data-v70-snap') === '1') m0.removeAttribute('data-v70-snap');
} catch {}
if (app.tab === 'hub' && !app.shopMode && !app.setupMode) {
scheduleHubSnapshotSave(app.user);
}
const flushPendingVoucherMediaV70 = async (cloudInst) => {
const mBase = cloudInst?.base ? `${cloudInst.base}_media` : '';
if (!mBase || !('caches' in window)) return 0;
let arr = [];
try {
const raw = JSON.parse(localStorage.getItem(PENDING_MEDIA_LS_KEY) || '[]');
if (Array.isArray(raw)) arr = raw.filter(Boolean);
} catch { return 0; }
if (!arr.length) return 0;
const remaining = new Set(arr);
let synced = 0;
try {
const mc = await caches.open(MEDIA_CACHE_NAME);
for (const imgId of arr) {
const hit = await mc.match(`https://pulse-duo.local/media/${encodeURIComponent(imgId)}`);
if (!hit) { remaining.delete(imgId); continue; }
const dataUrl = await hit.text();
if (!dataUrl || !dataUrl.startsWith('data:image/')) { remaining.delete(imgId); continue; }
const res = await fetchWithTimeout(`${mBase}/${encodeURIComponent(imgId)}.json`, {
method: 'PUT',
headers: { 'Content-Type': 'application/json' },
body: JSON.stringify({ dataUrl, updatedAt: new Date().toISOString() })
}, 15000);
if (res.status === 401 || res.status === 403) {
app._vchMediaAuthBlocked = true;
break;
}
if (res.ok) {
app._vchMediaAuthBlocked = false;
remaining.delete(imgId);
synced++;
}
}
localStorage.setItem(PENDING_MEDIA_LS_KEY, JSON.stringify(Array.from(remaining)));
} catch {}
if (synced > 0) {
stats.pendingMediaFlushed += synced;
if (app.tab === 'vouchers') app.renderMainPreservingFocus();
}
return synced;
};
if (cloud) {
cloud._auditBuf = {};
cloud._auditTimer = null;
cloud._coalesceBuf = new Map();
cloud._coalesceScheduled = false;
cloud._coalesceWaiters = [];
cloud._coalesceInFlight = null;
cloud._lastRawRootHash = '';
cloud._sseHydrateResolver = null;
cloud._awaitingInitialSseRoot = false;
const encodeWirePayload = (col, id, data) => {
if (col === 'work_schedule' && data !== null) {
return id === 'shared' ? encodeSharedScheduleForWire(data) : encodeWorkScheduleForWire(data, id);
}
return data;
};
const origDisconnect = CloudSyncEngine.prototype.disconnect;
CloudSyncEngine.prototype.disconnect = function () {
if (this._sseHydrateResolver) {
const fn = this._sseHydrateResolver;
this._sseHydrateResolver = null;
this._awaitingInitialSseRoot = false;
fn(false);
}
return origDisconnect.call(this);
};
CloudSyncEngine.prototype.openEventStream = function () {
if (typeof window === 'undefined' || !window.EventSource || !this.base) return;
try {
this.es = new EventSource(`${this.base}.json`);
const resolveInitial = (val) => {
if (this._sseHydrateResolver) {
const fn = this._sseHydrateResolver;
this._sseHydrateResolver = null;
this._awaitingInitialSseRoot = false;
fn(val);
}
};
this.es.addEventListener('put', (ev) => {
const rawStr = typeof ev?.data === 'string' ? ev.data : '';
if (!rawStr) return;
const isRootFastPath = /^\s*\{\s*"path"\s*:\s*"\/"\s*,/.test(rawStr.slice(0, 36));
if (isRootFastPath) {
if (/^\s*\{\s*"path"\s*:\s*"\/"\s*,\s*"data"\s*:\s*null\s*\}\s*$/.test(rawStr.length < 48 ? rawStr : '')) {
this._lastRawRootHash = '';
resolveInitial('null_root');
return;
}
const rawHash = fnv1a32(rawStr);
const hasPending = Boolean((this.queue && this.queue.length) || (this.inFlightWrites && this.inFlightWrites.size) || (this._deferredMap && this._deferredMap.size));
if (this._lastRawRootHash === rawHash && !this._forceNextHydrate && !hasPending) {
stats.preParseRootSkips++;
stats.noopHydrationsSkipped++;
this.lastActivityTs = Date.now();
this.app.setCloudStatus('online');
resolveInitial(true);
return;
}
try {
const msg = JSON.parse(rawStr);
if (msg && msg.path === '/') {
if (msg.data === null) {
this._lastRawRootHash = '';
resolveInitial('null_root');
return;
}
this._lastRawRootHash = hasPending ? '' : rawHash;
this._forceNextHydrate = false;
if (msg.data && typeof msg.data === 'object') {
const overlayList = [
...(this.queue || []),
...Array.from((this.inFlightWrites || new Map()).values()),
...Array.from((this._deferredMap || new Map()).values())
];
for (const it of overlayList) {
if (!it || !it.col || !it.id || it.col === 'audit') continue;
if (!msg.data[it.col] || typeof msg.data[it.col] !== 'object') msg.data[it.col] = {};
if (it.data === null) delete msg.data[it.col][it.id];
else msg.data[it.col][it.id] = it.data;
}
if (msg.data.audit && typeof msg.data.audit === 'object' && this.pruneCloudAudit) {
this.pruneCloudAudit(msg.data.audit);
}
this.app.hydrateFromCloudRoot(msg.data);
}
this.lastActivityTs = Date.now();
this.app.setCloudStatus('online');
resolveInitial(true);
}
} catch {}
return;
}
this._lastRawRootHash = '';
try {
const msg = JSON.parse(rawStr);
if (msg && typeof msg.path === 'string') {
if (msg.path === '/' && msg.data === null) {
resolveInitial('null_root');
return;
}
this.app.applyCloudStreamDelta(msg.path, msg.data, false);
this.lastActivityTs = Date.now();
this.app.setCloudStatus('online');
if (msg.path === '/') resolveInitial(true);
}
} catch {}
});
this.es.addEventListener('patch', (ev) => {
this._lastRawRootHash = '';
try {
const msg = JSON.parse(ev.data);
if (msg && typeof msg.path === 'string') {
this.app.applyCloudStreamDelta(msg.path, msg.data, true);
this.lastActivityTs = Date.now();
this.app.setCloudStatus('online');
}
} catch {}
});
this.es.onerror = () => {
const wasAwaiting = this._awaitingInitialSseRoot;
resolveInitial(false);
this.disconnect();
if (this.app.cloudStatus === 'auth_error') return;
if (!wasAwaiting && this.base) {
stats.errorAuthProbes++;
fetchWithTimeout(`${this.base}.json?shallow=true`, {}, 5000)
.then(res => {
if (this.isAuthStatus(res.status)) {
this.handleAuthFailure();
return;
}
this.app.setCloudStatus('error');
this.scheduleReconnect();
})
.catch(() => {
this.app.setCloudStatus('error');
this.scheduleReconnect();
});
}
};
} catch {
this.scheduleReconnect();
}
};
CloudSyncEngine.prototype.flushAuditBatch = async function (useKeepalive = false) {
if (this._auditTimer) { clearTimeout(this._auditTimer); this._auditTimer = null; }
const batch = this._auditBuf || {};
const keys = Object.keys(batch);
if (!keys.length || !this.base || this.app.cloudStatus === 'auth_error') return 0;
this._auditBuf = {};
const bodyStr = JSON.stringify(batch);
try {
const opts = {
method: 'PATCH',
headers: { 'Content-Type': 'application/json' },
body: bodyStr
};
if (useKeepalive && bodyStr.length < 48000) opts.keepalive = true;
const res = useKeepalive
? await fetch(`${this.base}/audit.json`, opts)
: await fetchWithTimeout(`${this.base}/audit.json`, opts, 6000);
if (res && res.ok) {
stats.auditBatchesFlushed++;
return keys.length;
}
} catch {}
return 0;
};
CloudSyncEngine.prototype._sendMultiPathChunk = async function (items = [], useKeepalive = false) {
if (!items.length || !this.base) return { ok: false, auth: false };
const allSafeKeys = items.every(it =>
SAFE_FB_KEY_RE.test(String(it.col || '')) && SAFE_FB_KEY_RE.test(String(it.id || ''))
);
if (!allSafeKeys) return { ok: false, auth: false, badKey: true };
const patchBody = {};
for (const it of items) {
const wireData = encodeWirePayload(it.col, it.id, it.data);
const stamp = it.data === null ? 'DEL' : (it.data?.updatedAt || it.data?.ts || '');
this.markLocalWrite(it.col, it.id, stamp);
patchBody[`${it.col}/${it.id}`] = wireData;
}
const bodyStr = JSON.stringify(patchBody);
try {
const opts = {
method: 'PATCH',
headers: { 'Content-Type': 'application/json' },
body: bodyStr
};
if (useKeepalive && bodyStr.length < 48000) opts.keepalive = true;
const res = useKeepalive
? await fetch(`${this.base}.json`, opts)
: await fetchWithTimeout(`${this.base}.json`, opts, 10000);
if (this.isAuthStatus(res.status)) return { ok: false, auth: true };
if (res.status === 400) return { ok: false, auth: false, badKey: true };
if (!res.ok) return { ok: false, auth: false };
this.lastActivityTs = Date.now();
this.app.setCloudStatus('online');
stats.batchPatchFlushes++;
stats.batchPatchItems += items.length;
return { ok: true, auth: false };
} catch {
return { ok: false, auth: false };
}
};
CloudSyncEngine.prototype.flushCoalescedWrites = function (useKeepalive = false) {
this._coalesceScheduled = false;
if (!this._coalesceBuf || !this._coalesceBuf.size) {
return this._coalesceInFlight || Promise.resolve(true);
}
const entries = Array.from(this._coalesceBuf.values());
const waiters = this._coalesceWaiters.splice(0);
this._coalesceBuf.clear();
stats.microtaskFlushes++;
const run = (async () => {
if (!this.base) {
waiters.forEach(r => r(false));
return false;
}
const clearInFlight = (it) => {
const key = `${it.col}/${it.id}`;
const cur = this.inFlightWrites.get(key);
if (cur && cur.data === it.data) this.inFlightWrites.delete(key);
};
let allOk = true;
if (entries.length === 1 && !useKeepalive) {
const it = entries[0];
const res = await this._sendSingleWire(it.col, it.id, it.data);
clearInFlight(it);
if (!res.ok) {
allOk = false;
this.enqueueWrite(it.col, it.id, it.data);
if (res.auth) this.handleAuthFailure();
else this.app.setCloudStatus('error');
}
} else {
stats.coalescedWriteBatches++;
const res = await this._sendMultiPathChunk(entries, useKeepalive);
if (res.ok) {
entries.forEach(clearInFlight);
} else if (res.badKey) {
for (const it of entries) {
const sr = await this._sendSingleWire(it.col, it.id, it.data);
clearInFlight(it);
if (!sr.ok) {
allOk = false;
this.enqueueWrite(it.col, it.id, it.data);
if (sr.auth) { this.handleAuthFailure(); break; }
}
}
} else {
allOk = false;
for (const it of entries) {
clearInFlight(it);
this.enqueueWrite(it.col, it.id, it.data);
}
if (res.auth) this.handleAuthFailure();
else this.app.setCloudStatus('error');
}
}
waiters.forEach(r => r(allOk));
return allOk;
})();
this._coalesceInFlight = run;
run.finally(() => {
if (this._coalesceInFlight === run) this._coalesceInFlight = null;
});
return run;
};
const enqueueMicrotask = typeof queueMicrotask === 'function'
? queueMicrotask
: (fn) => Promise.resolve().then(fn);
CloudSyncEngine.prototype.atomicWrite = function (col, id, data) {
if (!this.base) return Promise.resolve(false);
if (col === 'audit') {
if (!this._auditBuf) this._auditBuf = {};
this._auditBuf[id] = data;
if (Object.keys(this._auditBuf).length >= 10) {
this.flushAuditBatch(false);
} else if (!this._auditTimer) {
this._auditTimer = setTimeout(() => this.flushAuditBatch(false), 3500);
}
return Promise.resolve(true);
}
this._lastRawRootHash = '';
const key = `${col}/${id}`;
if (!this.inFlightWrites) this.inFlightWrites = new Map();
this.inFlightWrites.set(key, { col, id, data, ts: Date.now() });
if (!this._coalesceBuf) this._coalesceBuf = new Map();
this._coalesceBuf.set(key, { col, id, data });
return new Promise(resolve => {
this._coalesceWaiters.push(resolve);
if (this._coalesceBuf.size >= 30) {
this.flushCoalescedWrites(false);
} else if (!this._coalesceScheduled) {
this._coalesceScheduled = true;
enqueueMicrotask(() => {
if (this._coalesceScheduled) this.flushCoalescedWrites(false);
});
}
});
};
CloudSyncEngine.prototype.flushQueue = function () {
if (this._flushingPromise) return this._flushingPromise;
if (!this.base || !this.queue?.length || this.app.cloudStatus === 'auth_error') {
return Promise.resolve(0);
}
this._flushingPromise = (async () => {
let flushed = 0;
let guard = 0;
while (this.queue.length > 0 && this.app.cloudStatus !== 'auth_error' && guard < 40) {
guard++;
while (this.queue.length && (!this.queue[0] || !this.queue[0].col || !this.queue[0].id || this.queue[0].col === 'audit')) {
this.queue.shift();
}
if (!this.queue.length) { this.saveQueue(); break; }
const chunk = [];
const seenKeys = new Set();
let estBytes = 2;
for (let i = 0; i < this.queue.length && chunk.length < 40; i++) {
const it = this.queue[i];
if (!it || !it.col || !it.id || it.col === 'audit') continue;
const k = `${it.col}/${it.id}`;
if (seenKeys.has(k)) continue;
const sz = 24 + k.length + (it.data === null ? 4 : JSON.stringify(it.data).length);
if (chunk.length > 0 && (estBytes + sz) > 180000) break;
seenKeys.add(k);
chunk.push({ col: it.col, id: it.id, data: it.data, queuedAt: it.queuedAt });
estBytes += sz;
}
if (!chunk.length) break;
const res = await this._sendMultiPathChunk(chunk, false);
if (res.auth) {
this.handleAuthFailure();
break;
}
if (res.ok) {
const ackMap = new Map(chunk.map(c => [`${c.col}/${c.id}`, c.queuedAt]));
this.queue = this.queue.filter(q => {
if (!q || !q.col || !q.id) return false;
const k = `${q.col}/${q.id}`;
return !(ackMap.has(k) && ackMap.get(k) === q.queuedAt);
});
this.saveQueue();
this.app.syncCloudQueueBadge();
flushed += chunk.length;
continue;
}
if (res.badKey) {
const head = this.queue[0];
const sr = await this._sendSingleWire(head.col, head.id, head.data);
if (sr.auth) { this.handleAuthFailure(); break; }
if (!sr.ok) { this.app.setCloudStatus('error'); break; }
if (this.queue[0] === head) {
this.queue.shift();
this.saveQueue();
this.app.syncCloudQueueBadge();
}
flushed++;
continue;
}
this.app.setCloudStatus('error');
break;
}
return flushed;
})().finally(() => {
this._flushingPromise = null;
this.app.syncCloudQueueBadge();
});
return this._flushingPromise;
};
const origDailySnap = CloudSyncEngine.prototype.maybeWriteDailySnapshot;
CloudSyncEngine.prototype.maybeWriteDailySnapshot = async function () {
if (!this.base || this.app.cloudStatus !== 'online') return;
const today = todayISO(0);
try {
if (localStorage.getItem(SNAPSHOT_TS_KEY) === today) return;
} catch {}
try {
const prevRes = await fetchWithTimeout(`${this.base}/snapshots/latest.json`, {}, 6000);
if (prevRes && prevRes.ok) {
const prevSnap = await prevRes.json();
if (prevSnap && typeof prevSnap === 'object' && String(prevSnap.savedAt || '').slice(0, 10) !== today) {
await fetchWithTimeout(`${this.base}/snapshots/prev.json`, {
method: 'PUT',
headers: { 'Content-Type': 'application/json' },
body: JSON.stringify(prevSnap)
}, 8000);
}
}
} catch {}
await origDailySnap.call(this);
stats.rollingSnapshotsWritten++;
};
const origConnectFallback = CloudSyncEngine.prototype.connect;
CloudSyncEngine.prototype.connect = async function (opts = {}) {
const t0 = typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now();
const force = Boolean(opts && opts.force);
stats.connectCalls++;
if (!this.base) {
this.disconnect();
this.app.setCloudStatus('offline');
return;
}
if (this._deferredMap?.size && typeof this.flushAllDeferred === 'function') {
this.flushAllDeferred(false);
}
if (this._coalesceBuf?.size || this._coalesceInFlight) {
await this.flushCoalescedWrites(false);
}
if (!force && this.es && this.es.readyState === 1 && !this.queue.length && !(this.inFlightWrites?.size) && !(this._deferredMap?.size) && this.app.cloudStatus === 'online' && (Date.now() - (this.lastActivityTs || 0) < 90000)) {
return;
}
if (this._isConnecting) return;
if (typeof window === 'undefined' || !window.EventSource) {
stats.fallbackFullGets++;
return origConnectFallback.call(this, opts);
}
this._isConnecting = true;
this.disconnect();
this.app.setCloudStatus('connecting');
try {
let flushedCount = 0;
if (this._flushingPromise) flushedCount += await this._flushingPromise;
if (this.queue.length) {
flushedCount += await this.flushQueue();
if (this.app.cloudStatus === 'auth_error') return;
}
if (force) this._forceNextHydrate = true;
this._awaitingInitialSseRoot = true;
const sseOutcome = await new Promise(resolve => {
const timer = setTimeout(() => {
if (this._sseHydrateResolver) {
this._sseHydrateResolver = null;
this._awaitingInitialSseRoot = false;
resolve(false);
}
}, 4500);
this._sseHydrateResolver = (val) => {
clearTimeout(timer);
resolve(val);
};
this.openEventStream();
});
if (sseOutcome === 'null_root') {
this._isConnecting = false;
stats.fallbackFullGets++;
return await origConnectFallback.call(this, opts);
}
if (sseOutcome === true) {
stats.zeroRttSseConnects++;
} else {
stats.fallbackFullGets++;
const res = await fetchWithTimeout(`${this.base}.json`, {}, 9000);
if (this.isAuthStatus(res.status)) { this.handleAuthFailure(); return; }
if (!res.ok) throw new Error(res.status);
const fullData = await res.json();
if (fullData === null) {
this._isConnecting = false;
return await origConnectFallback.call(this, opts);
}
if (fullData && typeof fullData === 'object') {
this.app.hydrateFromCloudRoot(fullData);
}
}
this.lastActivityTs = Date.now();
this.app.cloudAuthAlerted = false;
this.app.setCloudStatus('online');
this.maybeWriteDailySnapshot();
flushPendingVoucherMediaV70(this).catch(() => {});
if (flushedCount > 0) {
this.app.toast(`☁️ ${flushedCount} שינויים מאופליין סונכרנו באצווה אחת`, 'emerald');
}
} catch {
this.app.setCloudStatus('error');
this.scheduleReconnect();
} finally {
this._isConnecting = false;
const t1 = typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now();
stats.lastConnectMs = Math.round(t1 - t0);
}
};
const flushAllOnBackground = () => {
if (cloud._coalesceBuf?.size) cloud.flushCoalescedWrites(true);
if (cloud._auditBuf && Object.keys(cloud._auditBuf).length) cloud.flushAuditBatch(true);
};
window.addEventListener('pagehide', flushAllOnBackground);
document.addEventListener('visibilitychange', () => {
if (document.visibilityState === 'hidden') flushAllOnBackground();
});
}
FxEngine.refreshDailyRates = async function (currentCache, force = false) {
const today = todayISO(0);
if (!force && currentCache?.fetchedAt === today && currentCache?.source !== 'fallback') {
return { cache: currentCache, updated: false };
}
stats.fxParallelRaces++;
const baseRates = { ...(currentCache?.rates || {}) };
Object.values(TRIP_CURRENCIES).forEach(c => {
if (!baseRates[c.code]) baseRates[c.code] = c.fallback;
});
baseRates.ILS = 1;
const tryFrankfurterV2 = async () => {
const arr = await FxEngine.fetchWithTimeout('https://api.frankfurter.dev/v2/rates?base=ILS', 2800);
if (!Array.isArray(arr) || arr.length <= 5) throw new Error('bad_v2');
const next = { ...baseRates };
let apiDate = '';
for (const row of arr) {
const code = String(row.quote || '').toUpperCase();
const r = Number(row.rate);
if (code && r > 0) {
next[code] = +(1 / r).toFixed(6);
if (row.date && row.date > apiDate) apiDate = row.date;
}
}
return { rates: next, date: apiDate || today, source: 'Frankfurter (יציג)', fetchedAt: today };
};
const tryExchangeRateApi = async () => {
const data = await FxEngine.fetchWithTimeout('https://open.er-api.com/v6/latest/ILS', 2800);
if (!data || data.result !== 'success' || !data.rates) throw new Error('bad_er');
const next = { ...baseRates };
for (const [code, rVal] of Object.entries(data.rates)) {
const r = Number(rVal);
if (r > 0) next[code.toUpperCase()] = +(1 / r).toFixed(6);
}
const dStr = data.time_last_update_utc ? new Date(data.time_last_update_utc).toISOString().slice(0, 10) : today;
return { rates: next, date: dStr, source: 'ExchangeRate-API', fetchedAt: today };
};
try {
const winner = await Promise.any([tryFrankfurterV2(), tryExchangeRateApi()]);
FxEngine.saveCache(winner);
return { cache: winner, updated: true };
} catch {}
try {
const data = await FxEngine.fetchWithTimeout('https://api.frankfurter.dev/v1/latest?base=ILS', 2200);
if (data && data.rates) {
const next = { ...baseRates };
for (const [code, rVal] of Object.entries(data.rates)) {
const r = Number(rVal);
if (r > 0) next[code.toUpperCase()] = +(1 / r).toFixed(6);
}
const cache = { rates: next, date: data.date || today, source: 'ECB / Frankfurter', fetchedAt: today };
FxEngine.saveCache(cache);
return { cache, updated: true };
}
} catch {}
return { cache: currentCache, updated: false };
};
const prevBuildToolsV70 = Proto.buildToolsSheet;
Proto.buildToolsSheet = function (...args) {
let html = prevBuildToolsV70.apply(this, args).replace(/v6\.8\.9|v7\.0\.1|v7\.1\.0|v7\.2\.0|v7\.3\.0|v7\.3\.1/g, `v${V70_VERSION}`);
if (this.toolsTab === 'advanced') {
const selTotal = stats.selectorCacheHits + stats.selectorCacheMisses;
const hitPct = selTotal ? Math.round((stats.selectorCacheHits / selTotal) * 100) : 100;
const teleStrip = `<div class="dev-status-strip" style="margin-top:-4px;font-size:10.5px;opacity:.92"><span>⚡ v7.5.1: SSE (${stats.lastConnectMs}ms) • Lazy: ${app._v70LazyVouchersInstalled ? 'Vch✓' : 'Vch💤'}/${app._v70LazyDayStudioInstalled ? 'Day✓' : 'Day💤'}</span><span>•</span><span>Morph: ${stats.domMorphPatches} (${stats.domMorphAvgMs}ms)</span><span>•</span><span>Cache: ${hitPct}%</span><span>•</span><span>Zero-JSON: ${stats.stringifySkippedByVersion}</span></div>`;
html = html.replace('<div class="tool-grid">', `${teleStrip}<div class="tool-grid">`);
}
return html;
};
const prevToastV70 = Proto.toast;
if (typeof prevToastV70 === 'function') {
Proto.toast = function (msg, ...rest) {
const cleanMsg = typeof msg === 'string' ? msg.replace(/v6\.8\.9|v7\.0\.1|v7\.1\.0|v7\.2\.0|v7\.3\.0|v7\.3\.1/g, `v${V70_VERSION}`) : msg;
return prevToastV70.call(this, cleanMsg, ...rest);
};
}
app.runV70SmokeAudit = async () => {
const checks = [];
const assert = (name, ok, detail = '') => checks.push({ name, pass: Boolean(ok), detail });
const l1 = app.expensesList;
const l2 = app.expensesList;
assert('S1_SelectorMemoRefStable', l1 === l2, `hits=${stats.selectorCacheHits}`);
const beforeFinHits = stats.financeCacheHits;
const f1 = FinanceEngine.computeSummary(l1);
const f2 = FinanceEngine.computeSummary(l1);
assert('S2_FinanceWeakMapHit', f1 === f2 && stats.financeCacheHits > beforeFinHits, `finHits=${stats.financeCacheHits}`);
const beforeSkip = stats.stringifySkippedByVersion;
app.saveLocalImmediate(false);
assert('S3_ZeroStringifyVersionSkip', stats.stringifySkippedByVersion > beforeSkip, `skipped=${stats.stringifySkippedByVersion}`);
const box = document.createElement('div');
box.innerHTML = '<div data-id="a"><span class="t">1</span></div><div data-id="b"><span class="t">2</span></div>';
const refA = box.firstChild;
const tpl = document.createElement('template');
tpl.innerHTML = '<div data-id="b"><span class="t">2b</span></div><div data-id="a"><span class="t">1</span></div>';
morphChildren(box, tpl.content, null);
assert('S4_KeyedDomMorphPreservesNode', box.children[1] === refA && box.children[0].textContent === '2b', 'keyed reorder OK');
const idbData = await idb.getAll();
assert('S5_IndexedDBAccessible', idbData && typeof idbData === 'object', `keys=${Object.keys(idbData || {}).length}`);
const snapRaw = localStorage.getItem(HUB_SNAP_KEY);
assert('S6_HubSnapshotPresent', app.tab !== 'hub' || Boolean(snapRaw), snapRaw ? `${snapRaw.length}B` : 'non-hub');
assert('S7_PerfCssInjected', Boolean(document.getElementById('v70-perf-css')));
let swOk = true;
let cacheList = [];
if ('caches' in window) {
cacheList = await caches.keys();
swOk = cacheList.some(k => k.includes('7.5.1'));
}
assert('S8_SwCacheV732Active', swOk, cacheList.join(', '));
const lazyHooksOk = typeof app.ensureLazyVouchersLoaded === 'function' && typeof app.ensureLazyDayStudioLoaded === 'function';
assert('S9_LazySplitHooksReady', lazyHooksOk, `vch=${Boolean(app._v70LazyVouchersInstalled)}, day=${Boolean(app._v70LazyDayStudioInstalled)}`);
let workerCached = false;
if ('caches' in window) {
try {
const hit = await caches.match('./js/img-compress-worker.js');
workerCached = Boolean(hit);
} catch {}
}
assert('S10_ImageWorkerReady', typeof Worker !== 'undefined' && (workerCached || !navigator.serviceWorker?.controller), `offscreen=${typeof OffscreenCanvas !== 'undefined'}, cached=${workerCached}`);
const passed = checks.filter(c => c.pass).length;
const summary = { status: passed === checks.length ? 'PASS' : 'FAIL', score: `${passed}/${checks.length}`, checks, stats: app.getBackendStats() };
console.table(checks);
return summary;
};
if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator && navigator.serviceWorker.controller) {
setTimeout(() => {
try { navigator.serviceWorker.controller?.postMessage({ type: 'PRUNE_MEDIA_CACHE', maxEntries: 80 }); } catch {}
}, 6000);
}
}
