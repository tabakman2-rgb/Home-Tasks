// Pulse Duo v8.9.1 — Same-Order Multi-Image Upload, P0-2 Safe Duplicate Signals & Zombie-Free Delete
import {
  ZOMBIE_TIMEOUT_MS, getPulseConfig, rtdbFetch, sanitizeRtdbKey,
  todayLocalISO, parseLocaleNumber, isPlaceholderMerchant, getCanonicalMerchantKey, isVoucherZombie, isVoucherActive, isVoucherTrulyActionable, triggerHaptic, formatIlsShort
} from './config.js';
import { prepareVoucherUploadAssets, imageStore } from './media-pipeline.js';
import { setVoucherOpener, openVoucherByIdSafe, handleIncomingDuplicateSignals } from './dup-signals.js';
export { setVoucherOpener };

const MAX_CONCURRENT_UPLOADS = 2;
export const INSTANT_SLOT_LIMIT = 4;

function loadCachedVouchersSync() {
  try {
    const raw = JSON.parse(localStorage.getItem('ra_v68_vouchers') || 'null');
    if (raw && typeof raw === 'object') {
      return Object.entries(raw)
        .filter(([, v]) => v && typeof v === 'object')
        .map(([k, v]) => ({ ...v, id: v.id || k }))
        .sort((a, b) => (b.createdAtMs || Date.parse(b.createdAt || 0) || 0) - (a.createdAtMs || Date.parse(a.createdAt || 0) || 0));
    }
  } catch {}
  return [];
}

export const voucherState = {
  queue: [],
  activeUploads: 0,
  vouchers: loadCachedVouchersSync(),
  storageStats: null,
  pollTimer: null
};

const listeners = new Set();
const batchTrackers = new Map();
const pendingDeletedIds = new Map();
const activeUploadControllers = new Set();
let cancelAllInflight = false;
let localPersistTimer = null;
let cachedDupRef = null;
let cachedDupResult = [];

// v8.1.11 Fix #4: Debounced localStorage write avoids main-thread JSON.stringify jank on every 2.2s poll
export function flushLocalVouchersPersist() {
  if (localPersistTimer) {
    clearTimeout(localPersistTimer);
    localPersistTimer = null;
  }
  try {
    if (window.app?.vouchersMap && typeof window.app.vouchersMap === 'object') {
      localStorage.setItem('ra_v68_vouchers', JSON.stringify(window.app.vouchersMap));
    }
  } catch {}
}

function scheduleLocalVouchersPersist(delayMs = 350) {
  if (localPersistTimer) clearTimeout(localPersistTimer);
  localPersistTimer = setTimeout(flushLocalVouchersPersist, delayMs);
}

export function markPendingLocalDelete(id, durationMs = 8800) {
  if (!id) return;
  pendingDeletedIds.set(id, Date.now() + durationMs);
  voucherState.vouchers = voucherState.vouchers.filter((v) => v.id !== id);
  emitState('pending-delete');
}

export function clearPendingLocalDelete(id) {
  if (!id) return;
  pendingDeletedIds.delete(id);
}

export function isPendingLocalDelete(id, nowMs = Date.now()) {
  const exp = pendingDeletedIds.get(id);
  if (!exp) return false;
  if (exp <= nowMs) {
    pendingDeletedIds.delete(id);
    return false;
  }
  return true;
}

let toastSink = () => {};
export function setToastSink(fn) {
  toastSink = typeof fn === 'function' ? fn : () => {};
}

export function getLatestValidVoucher(excludeId = '') {
  return voucherState.vouchers.find((v) =>
    v && v.id !== excludeId && isVoucherActive(v) &&
    v.status !== 'failed' && v.status !== 'queued' && v.status !== 'processing' &&
    !isPlaceholderMerchant(v.merchant)
  ) || null;
}

export function subscribeState(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function emitState(reason = 'update') {
  syncAppIconBadge();
  for (const fn of listeners) {
    try { fn(voucherState, reason); } catch {}
  }
  window.dispatchEvent(new CustomEvent('pulse-v78-state', { detail: { reason } }));
}

export function syncAppIconBadge() {
  try {
    if (typeof navigator === 'undefined' || typeof navigator.setAppBadge !== 'function') return;
    const actionable = getActionableVouchers().length;
    if (actionable > 0) navigator.setAppBadge(actionable).catch(() => {});
    else if (typeof navigator.clearAppBadge === 'function') navigator.clearAppBadge().catch(() => {});
  } catch {}
}

export function getActionableVouchers(excludeId = '') {
  const now = Date.now();
  return voucherState.vouchers.filter((v) => {
    if (excludeId && v.id === excludeId) return false;
    return isVoucherTrulyActionable(v, now);
  });
}

export function getKnownMerchants() {
  const counts = new Map();
  for (const v of voucherState.vouchers) {
    const m = String(v?.merchant || '').trim();
    if (!m || isPlaceholderMerchant(m)) continue;
    counts.set(m, (counts.get(m) || 0) + 1);
  }
  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([name]) => name);
}

function generateId(prefix = 'v') {
  const rand = (crypto?.randomUUID ? crypto.randomUUID().slice(0, 6) : Math.random().toString(36).slice(2, 8));
  return `${prefix}_${Date.now()}_${rand}`;
}

export function syncFromAppVouchersMap(vouchersMap) {
  if (!vouchersMap || typeof vouchersMap !== 'object') return;
  const entries = Object.entries(vouchersMap);
  if (!entries.length && voucherState.vouchers.length > 0) return;
  const nowMs = Date.now();
  const prevById = new Map(voucherState.vouchers.map((x) => [x.id, x]));
  const cleanEntries = handleIncomingDuplicateSignals(entries, nowMs, {
    toastSink, pendingDeletedIds, scheduleLocalVouchersPersist
  });
  const list = cleanEntries
    .filter(([k, v]) => v && typeof v === 'object' && !isPendingLocalDelete(v.id || k, nowMs))
    .map(([k, v]) => {
      const id = v.id || k;
      const prev = prevById.get(id);
      if (prev && prev.updatedAt && v.updatedAt && prev.updatedAt > v.updatedAt) {
        return prev;
      }
      return prev ? { ...prev, ...v, id } : { ...v, id };
    })
    .sort((a, b) => (b.createdAtMs || Date.parse(b.createdAt || 0) || 0) - (a.createdAtMs || Date.parse(a.createdAt || 0) || 0));
  voucherState.vouchers = list;
  imageStore.prefetchActive(list);
  emitState('sse-sync');
}

function mirrorVoucherIntoApp(voucher) {
  if (!voucher?.id) return;
  const idx = voucherState.vouchers.findIndex((x) => x.id === voucher.id);
  if (idx !== -1) voucherState.vouchers[idx] = voucher;
  else voucherState.vouchers.unshift(voucher);

  if (window.app?.vouchersMap && typeof window.app.vouchersMap === 'object') {
    window.app.vouchersMap[voucher.id] = { ...(window.app.vouchersMap[voucher.id] || {}), ...voucher };
    scheduleLocalVouchersPersist();
  }
}

async function processQueueNext() {
  if (cancelAllInflight || voucherState.activeUploads >= MAX_CONCURRENT_UPLOADS) return;
  const item = voucherState.queue.find((x) => x.state === 'queued');
  if (!item) return;

  voucherState.activeUploads++;
  item.state = 'preparing';
  const uploadCtrl = new AbortController();
  item._abortCtrl = uploadCtrl;
  activeUploadControllers.add(uploadCtrl);
  emitState('queue');

  try {
    const { activeUser, edgeUrl, edgeToken } = getPulseConfig();
    if (!edgeToken) throw new Error('חסר PULSE_EDGE_TOKEN — לחץ על ⚙️ להגדרת החיבור');

    let serverQueued = false;
    let serverDup = null;
    if (item.kind === 'same_order_files') {
      const filesArr = Array.isArray(item.files) ? item.files.slice(0, 4) : [];
      const allBarcodes = new Set();
      const fd = new FormData();
      fd.append('jobId', item.jobId);
      fd.append('user', activeUser);
      fd.append('sameOrder', '1');
      for (let i = 0; i < filesArr.length; i++) {
        const { aiBlob, displayBlob, barcodes } = await prepareVoucherUploadAssets(filesArr[i], { sameOrder: true });
        const localMediaId = i === 0 ? item.jobId : `${item.jobId}_img${i}`;
        await imageStore.putLocal(localMediaId, displayBlob);
        fd.append(`ai_image_${i}`, aiBlob, filesArr[i].name || `order_${i}.jpg`);
        fd.append(`display_image_${i}`, displayBlob, `display_${i}.jpg`);
        for (const b of (barcodes || [])) allBarcodes.add(b);
      }
      fd.append('barcodes', JSON.stringify(Array.from(allBarcodes).slice(0, 10)));
      if (item.extraText) fd.append('text', item.extraText);

      item.state = 'uploading';
      emitState('queue');

      if (uploadCtrl.signal.aborted) throw new Error('aborted_by_user');
      const res = await fetch(`${edgeUrl}/vouchers/ingest`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${edgeToken}`, 'X-Pulse-User': activeUser },
        body: fd,
        signal: uploadCtrl.signal
      });
      if (!res.ok) {
        const errObj = await res.json().catch(() => ({}));
        throw new Error(errObj.error || `שגיאה ${res.status}`);
      }
      const resJson = await res.json().catch(() => ({}));
      serverQueued = Boolean(resJson.queued);
      if (resJson.duplicate) {
        serverDup = resJson;
        for (let i = 0; i < filesArr.length; i++) {
          await imageStore.evict(i === 0 ? item.jobId : `${item.jobId}_img${i}`).catch(() => {});
        }
      }
    } else if (item.kind === 'file') {
      const { aiBlob, displayBlob, barcodes } = await prepareVoucherUploadAssets(item.file);
      await imageStore.putLocal(item.jobId, displayBlob);

      item.state = 'uploading';
      emitState('queue');

      const fd = new FormData();
      fd.append('jobId', item.jobId);
      fd.append('user', activeUser);
      fd.append('ai_image', aiBlob, item.file.name || 'original.jpg');
      fd.append('display_image', displayBlob, 'display.jpg');
      fd.append('barcodes', JSON.stringify(barcodes));
      if (item.batchId) fd.append('batchId', item.batchId);
      if (item.batchTotal > 1) {
        fd.append('batchTotal', String(item.batchTotal));
        fd.append('batchIndex', String(item.batchIndex || 0));
      }
      if (item.forceQueue) fd.append('forceQueue', '1');
      if (item.extraText) fd.append('text', item.extraText);

      if (uploadCtrl.signal.aborted) throw new Error('aborted_by_user');
      const res = await fetch(`${edgeUrl}/vouchers/ingest`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${edgeToken}`, 'X-Pulse-User': activeUser },
        body: fd,
        signal: uploadCtrl.signal
      });
      if (!res.ok) {
        const errObj = await res.json().catch(() => ({}));
        throw new Error(errObj.error || `שגיאה ${res.status}`);
      }
      const resJson = await res.json().catch(() => ({}));
      serverQueued = Boolean(resJson.queued);
      if (resJson.duplicate) {
        serverDup = resJson;
        await imageStore.evict(item.jobId).catch(() => {});
      }
    } else {
      item.state = 'uploading';
      emitState('queue');

      if (uploadCtrl.signal.aborted) throw new Error('aborted_by_user');
      const res = await fetch(`${edgeUrl}/vouchers/ingest`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${edgeToken}`,
          'X-Pulse-User': activeUser,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          jobId: item.jobId,
          user: activeUser,
          text: item.text,
          batchId: item.batchId || '',
          batchTotal: item.batchTotal || 1,
          batchIndex: item.batchIndex || 0,
          forceQueue: Boolean(item.forceQueue)
        }),
        signal: uploadCtrl.signal
      });
      if (!res.ok) {
        const errObj = await res.json().catch(() => ({}));
        throw new Error(errObj.error || `שגיאה ${res.status}`);
      }
      const resJson = await res.json().catch(() => ({}));
      serverQueued = Boolean(resJson.queued);
    }

    item.state = 'handed_off';
    emitState('queue');

    if (serverDup) {
      if (item.batchTotal <= 1) {
        const dupName = serverDup.existingMerchant ? ` (${serverDup.existingMerchant})` : '';
        const usedNote = serverDup.existingUsed ? ' (כבר מומש בעבר)' : '';
        toastSink(`♻️ צילום זהה כבר קיים בארנק${dupName}${usedNote} — נחסכה סריקת AI`, 'info', serverDup.existingId ? {
          label: 'פתח קיים',
          onClick: () => openVoucherByIdSafe(serverDup.existingId)
        } : null);
      } else if (item.batchId && batchTrackers.has(item.batchId)) {
        const tr = batchTrackers.get(item.batchId);
        tr.succeeded++;
        tr.duplicates = (tr.duplicates || 0) + 1;
        tr.settled++;
        if (tr.settled >= tr.total) finalizeClientBatch(item.batchId, tr);
      }
    } else if (item.batchTotal <= 1) {
      toastSink(item.kind === 'same_order_files'
        ? `⚡ מפענח הזמנה מאוחדת (${item.files?.length || 2} צילומים) בקריאה אחת...`
        : ((item.forceQueue || serverQueued)
          ? 'השובר נשלח לעיבוד ברקע — תקבל התראה בסיום'
          : '⚡ מפענח שובר — יתעדכן אוטומטית ברשימה'), 'info');
    } else if (item.batchId && batchTrackers.has(item.batchId)) {
      const tr = batchTrackers.get(item.batchId);
      tr.succeeded++;
      if (serverQueued || item.forceQueue) tr.serverQueued = (tr.serverQueued || 0) + 1;
      else tr.immediateCount = (tr.immediateCount || 0) + 1;
      tr.settled++;
      if (tr.settled >= tr.total) finalizeClientBatch(item.batchId, tr);
    }

    refreshVouchersFromCloud();
    item.resolve({ ok: true, jobId: item.jobId, queued: serverQueued, duplicate: Boolean(serverDup) });
  } catch (err) {
    const isUserAbort = err?.name === 'AbortError' || err?.message === 'aborted_by_user';
    item.state = isUserAbort ? 'cancelled' : 'error';
    item.error = isUserAbort ? '' : (err?.message || 'שגיאה בהעלאה');
    emitState('queue');
    if (!isUserAbort) toastSink(`❌ ${item.error}`, 'error');
    if (!isUserAbort && item.batchId && batchTrackers.has(item.batchId)) {
      const tr = batchTrackers.get(item.batchId);
      tr.failed++;
      tr.settled++;
      if (tr.settled >= tr.total) finalizeClientBatch(item.batchId, tr);
    }
    if (isUserAbort) item.resolve({ ok: false, cancelled: true, jobId: item.jobId });
    else item.reject(err);
  } finally {
    activeUploadControllers.delete(uploadCtrl);
    delete item._abortCtrl;
    voucherState.activeUploads = Math.max(0, voucherState.activeUploads - 1);
    setTimeout(() => {
      const i = voucherState.queue.indexOf(item);
      if (i !== -1 && (item.state === 'handed_off' || item.state === 'error' || item.state === 'cancelled')) {
        voucherState.queue.splice(i, 1);
        emitState('queue');
      }
    }, 3800);
    processQueueNext();
  }
}

async function finalizeClientBatch(batchId, tr) {
  batchTrackers.delete(batchId);
  if (tr.failed > 0) {
    const { activeUser, edgeUrl, edgeToken } = getPulseConfig();
    if (edgeToken) {
      await fetch(`${edgeUrl}/vouchers/batch/${encodeURIComponent(batchId)}/finalize`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${edgeToken}`,
          'X-Pulse-User': activeUser,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ actualTotal: tr.succeeded, user: activeUser })
      }).catch(() => {});
    }
    if (tr.succeeded > 0) {
      toastSink(`📦 עלו ${tr.succeeded} מתוך ${tr.total} תמונות (${tr.failed} נכשלו) — תקבל התראה בסיום העיבוד.`, 'info');
    }
  } else if (tr.succeeded > 0) {
    const dupCount = Number(tr.duplicates) || 0;
    const queuedCount = Number(tr.serverQueued) || 0;
    const immCount = Number(tr.immediateCount) || 0;
    const newCount = immCount + queuedCount;
    const dupNote = dupCount > 0 ? ` (${dupCount} כפולים דולגו)` : '';
    if (newCount === 0 && dupCount > 0) {
      toastSink(`♻️ כל ${dupCount} הצילומים כבר קיימים בארנק — נחסכה סריקת AI`, 'info');
    } else if (tr.mode === 'instant4' && queuedCount === 0) {
      toastSink(`⚡ ${immCount} שוברים בעיבוד מיידי במקביל${dupNote} — יתעדכנו בשקט ברשימה.`, 'ok');
    } else if (tr.mode === 'instant4' && immCount > 0 && queuedCount > 0) {
      toastSink(`⚡ ${immCount} שוברים בעיבוד מיידי + ${queuedCount} נשלחו לבאץ׳ ברקע${dupNote} — אפשר לנעול מסך, תקבל התראה אחת בסיום.`, 'ok');
    } else {
      toastSink(`📦 ${newCount} שוברים עלו לבאץ׳ ברקע${dupNote}! תקבל התראה אחת בסיום — אפשר לנעול מסך.`, 'ok');
    }
  }
}

export function enqueueFiles(fileList, extraText = '', opts = {}) {
  const rawFiles = Array.from(fileList || []).filter(Boolean);
  if (!rawFiles.length) return [];
  // Deduplicate identical files selected twice in the same batch before compression/upload
  const seenKeys = new Set();
  const files = [];
  let dupSkipped = 0;
  for (const f of rawFiles) {
    const sig = `${f.name || ''}|${f.size || 0}|${f.lastModified || 0}`;
    if (seenKeys.has(sig)) { dupSkipped++; continue; }
    seenKeys.add(sig);
    files.push(f);
  }
  if (dupSkipped > 0) {
    toastSink(`♻️ דולגו ${dupSkipped} קבצים כפולים שנבחרו פעמיים`, 'info');
  }
  const mode = (opts?.mode === 'batch' || opts?.forceQueue) ? 'batch' : 'instant4';
  const batchTotal = files.length;
  const overflowCount = mode === 'instant4' ? Math.max(0, batchTotal - INSTANT_SLOT_LIMIT) : 0;
  const batchId = batchTotal > 1 ? generateId('b') : '';
  if (batchTotal > 1) {
    batchTrackers.set(batchId, { total: batchTotal, settled: 0, succeeded: 0, failed: 0, duplicates: 0, serverQueued: 0, immediateCount: 0, mode, overflowCount });
    if (mode === 'batch') {
      toastSink(`📦 מעלה ${batchTotal} שוברים לבאץ׳ ברקע...`, 'info');
    } else if (overflowCount > 0) {
      toastSink(`⚡ ${INSTANT_SLOT_LIMIT} שוברים בעיבוד מיידי + ${overflowCount} עוברים אוטומטית לבאץ׳ ברקע...`, 'info');
    } else {
      toastSink(`⚡ מעבד כעת ${batchTotal} שוברים במקביל...`, 'info');
    }
  }
  return files.map((file, idx) => {
    const jobId = generateId('v');
    const itemForceQueue = (mode === 'batch') || (idx >= INSTANT_SLOT_LIMIT);
    return new Promise((resolve, reject) => {
      voucherState.queue.push({
        jobId, kind: 'file', file, extraText, forceQueue: itemForceQueue,
        batchId, batchTotal, batchIndex: idx,
        label: file.name || `שובר ${idx + 1}`, state: 'queued', resolve, reject
      });
      emitState('queue');
      processQueueNext();
    });
  });
}

export function enqueueSameOrderFiles(fileList, extraText = '') {
  const rawFiles = Array.from(fileList || []).filter(Boolean);
  if (!rawFiles.length) return Promise.resolve({ ok: false, empty: true });
  const seenKeys = new Set();
  const files = [];
  for (const f of rawFiles) {
    const sig = `${f.name || ''}|${f.size || 0}|${f.lastModified || 0}`;
    if (seenKeys.has(sig)) continue;
    seenKeys.add(sig);
    files.push(f);
  }
  if (files.length <= 1) {
    const arr = enqueueFiles(files, extraText, { mode: 'instant4' });
    return arr[0] || Promise.resolve({ ok: false });
  }
  const capped = files.slice(0, 4);
  if (files.length > 4) toastSink('ניתן לאחד עד 4 צילומים להזמנה אחת — 4 הראשונים אוחדו', 'info');
  const jobId = generateId('vo');
  toastSink(`⚡ מאחד ${capped.length} צילומים של אותה הזמנה לסריקה אחת...`, 'info');
  return new Promise((resolve, reject) => {
    voucherState.queue.push({
      jobId, kind: 'same_order_files', files: capped, extraText,
      forceQueue: false, batchId: '', batchTotal: 1, batchIndex: 0,
      label: `הזמנה (${capped.length} צילומים)`, state: 'queued', resolve, reject
    });
    emitState('queue');
    processQueueNext();
  });
}

export function enqueueText(rawText) {
  const text = String(rawText || '').trim();
  if (!text) return Promise.reject(new Error('אין טקסט לשליחה'));
  const jobId = generateId('v');
  return new Promise((resolve, reject) => {
    voucherState.queue.push({
      jobId, kind: 'text', text, batchId: '', batchTotal: 1, batchIndex: 0,
      label: 'טקסט SMS', state: 'queued', resolve, reject
    });
    emitState('queue');
    processQueueNext();
  });
}

export async function retryVoucherScan(jobId) {
  const { activeUser, edgeUrl, edgeToken } = getPulseConfig();
  if (!edgeToken) { toastSink('חסר מפתח Edge בהגדרות', 'error'); return; }
  toastSink('🔄 שולח לסריקה חוזרת במקסימום דיוק...', 'info');
  const res = await fetch(`${edgeUrl}/vouchers/retry/${encodeURIComponent(jobId)}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${edgeToken}`, 'X-Pulse-User': activeUser }
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    toastSink(`❌ סריקה חוזרת נכשלה: ${body.error || res.status}`, 'error');
    return;
  }
  refreshVouchersFromCloud();
}

// Direct clean manual voucher creation: Direct clean manual voucher creation (with optional image attachment)
export async function createManualVoucher(fields, optionalFile = null) {
  const { activeUser } = getPulseConfig();
  const id = generateId('vm');
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();

  let imageId = '';
  let storage = { backend: 'none', hasDisplayImage: false };

  if (optionalFile) {
    try {
      const { displayBlob } = await prepareVoucherUploadAssets(optionalFile);
      await imageStore.putLocal(id, displayBlob);
      const dataUrl = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('File read failed'));
        reader.readAsDataURL(displayBlob);
      });
      if (dataUrl) {
        await rtdbFetch(`_media/${encodeURIComponent(id)}`, 'PUT', { dataUrl, updatedAt: nowIso });
        imageId = id;
        storage = { backend: 'firebase_media', hasDisplayImage: true, displayBytes: displayBlob.size };
      }
    } catch {}
  }

  const record = {
    id,
    merchant: String(fields.merchant || '').trim(),
    provider: String(fields.provider || '').trim(),
    title: String(fields.title || fields.merchant || 'שובר').trim(),
    voucherType: fields.voucherType || (fields.amountAgorot > 0 ? 'monetary' : 'benefit'),
    category: fields.category || 'אחר',
    amountAgorot: Math.max(0, Number(fields.amountAgorot) || 0),
    initialAmountAgorot: Math.max(0, Number(fields.amountAgorot) || 0),
    currency: 'ILS',
    code: String(fields.code || '').trim(),
    securityCode: String(fields.securityCode || '').trim(),
    expiryDate: String(fields.expiryDate || '').trim(),
    redemptionUrl: String(fields.redemptionUrl || '').trim(),
    notes: String(fields.notes || '').trim(),
    cardBox: null,
    used: false,
    archived: false,
    status: 'ready',
    confidence: 1,
    missingFields: [],
    conflictFields: [],
    needsReview: false,
    duplicateMatch: null,
    errorReason: null,
    imageId,
    storage,
    createdBy: activeUser,
    createdAt: nowIso,
    createdAtMs: nowMs,
    updatedAt: nowIso
  };

  await rtdbFetch(`vouchers/${encodeURIComponent(id)}`, 'PUT', record);
  if (record.code) {
    const idxKey = sanitizeRtdbKey(record.code);
    if (idxKey) await rtdbFetch(`_snapshots/voucher_code_index/${encodeURIComponent(idxKey)}`, 'PUT', id).catch(() => {});
  }

  mirrorVoucherIntoApp(record);
  emitState('manual-create');
  toastSink(`✅ השובר "${record.merchant || record.title}" נוסף לארנק`, 'ok');
  refreshVouchersFromCloud();
  return record;
}

export async function saveManualReview(voucher, patchFields) {
  const updated = {
    ...patchFields,
    used: false,
    archived: false,
    needsReview: false,
    missingFields: [],
    conflictFields: [],
    status: 'ready',
    errorReason: null,
    duplicateMatch: null,
    updatedAt: new Date().toISOString()
  };
  const saveOps = [
    rtdbFetch(`vouchers/${encodeURIComponent(voucher.id)}`, 'PATCH', updated),
    rtdbFetch(`_snapshots/voucher_queue/${encodeURIComponent(voucher.id)}`, 'DELETE').catch(() => {})
  ];
  if (voucher.batchId && Number(voucher.batchTotal) > 1) {
    saveOps.push(
      rtdbFetch(`_snapshots/voucher_batches/${encodeURIComponent(voucher.batchId)}/completedIds/${encodeURIComponent(voucher.id)}`, 'PUT', 'ready').catch(() => {})
    );
  }
  await Promise.all(saveOps);

  const oldCodeKey = voucher.code ? sanitizeRtdbKey(voucher.code) : '';
  const newCodeKey = patchFields.code ? sanitizeRtdbKey(patchFields.code) : '';
  if (oldCodeKey && oldCodeKey !== newCodeKey) {
    await rtdbFetch(`_snapshots/voucher_code_index/${encodeURIComponent(oldCodeKey)}`, 'DELETE').catch(() => {});
  }
  if (newCodeKey) {
    await rtdbFetch(`_snapshots/voucher_code_index/${encodeURIComponent(newCodeKey)}`, 'PUT', voucher.id).catch(() => {});
  }

  const mergedLocal = { ...voucher, ...updated };
  mirrorVoucherIntoApp(mergedLocal);
  emitState('manual-save');
  toastSink('✅ פרטי השובר נשמרו והשובר פעיל', 'ok');
  refreshVouchersFromCloud();
  return mergedLocal;
}

export async function applyBalanceUpdateMerge(newVoucher) {
  const dup = newVoucher?.duplicateMatch;
  if (!dup?.existingId) return;
  const existing = await rtdbFetch(`vouchers/${encodeURIComponent(dup.existingId)}`, 'GET');
  if (!existing) { toastSink('השובר המקורי לא נמצא', 'error'); return; }

  const history = Array.isArray(existing.balanceHistory) ? [...existing.balanceHistory] : [];
  history.push({
    previousAmountAgorot: existing.amountAgorot || 0,
    newAmountAgorot: newVoucher.amountAgorot || 0,
    updatedAt: new Date().toISOString()
  });

  const shouldTransferImage = !existing.storage?.hasDisplayImage && Boolean(newVoucher.storage?.hasDisplayImage || newVoucher.imageId);
  const patch = {
    amountAgorot: newVoucher.amountAgorot,
    expiryDate: newVoucher.expiryDate || existing.expiryDate || '',
    securityCode: newVoucher.securityCode || existing.securityCode || '',
    notes: newVoucher.notes || existing.notes || '',
    balanceHistory: history,
    used: (newVoucher.amountAgorot || 0) <= 0 ? true : Boolean(existing.used),
    updatedAt: new Date().toISOString()
  };
  if (shouldTransferImage) {
    patch.imageId = newVoucher.imageId || newVoucher.id;
    patch.storage = newVoucher.storage;
    if (newVoucher.cardBox) patch.cardBox = newVoucher.cardBox;
  }

  await rtdbFetch(`vouchers/${encodeURIComponent(dup.existingId)}`, 'PATCH', patch);
  await deleteVoucherCompletely(newVoucher, { keepCodeIndex: true, skipImageDelete: shouldTransferImage });
  toastSink(shouldTransferImage ? '✅ היתרה עודכנה וצילום הברקוד נשמר על השובר הקיים' : '✅ יתרת השובר הקיים עודכנה והכפילות נוקתה', 'ok');
  refreshVouchersFromCloud();
}

export async function applyPartialRedemption(voucher, { usedIls = 0, totalPurchaseIls = 0, recordDifferenceAsExpense = false, paymentMethod = 'personal' } = {}) {
  const prevAgorot = Math.max(0, Number(voucher.amountAgorot) || 0);
  const parsedUsed = parseLocaleNumber(usedIls);
  const parsedTotal = parseLocaleNumber(totalPurchaseIls);
  if (!Number.isFinite(parsedUsed) || parsedUsed <= 0) {
    toastSink('⚠️ נא להזין סכום מימוש חיובי תקין', 'error');
    return false;
  }
  const usedAgorot = Math.min(prevAgorot, Math.max(0, Math.round(parsedUsed * 100)));
  if (usedAgorot <= 0) {
    toastSink('⚠️ אין יתרה זמינה למימוש בשובר זה', 'error');
    return false;
  }
  const newAgorot = Math.max(0, prevAgorot - usedAgorot);
  const nowIso = new Date().toISOString();

  const history = Array.isArray(voucher.balanceHistory) ? [...voucher.balanceHistory] : [];
  history.push({
    previousAmountAgorot: prevAgorot,
    newAmountAgorot: newAgorot,
    usedAmountAgorot: usedAgorot,
    updatedAt: nowIso
  });

  const patch = {
    amountAgorot: newAgorot,
    balanceHistory: history,
    used: newAgorot <= 0,
    status: newAgorot <= 0 ? 'used' : 'ready',
    ...(newAgorot <= 0 ? { usedAt: nowIso, pinned: false } : {}),
    updatedAt: nowIso
  };
  await rtdbFetch(`vouchers/${encodeURIComponent(voucher.id)}`, 'PATCH', patch);
  mirrorVoucherIntoApp({ ...voucher, ...patch });

  const safeTotal = Number.isFinite(parsedTotal) && parsedTotal > 0 ? parsedTotal : 0;
  const diffIls = Math.max(0, Math.round((safeTotal - (usedAgorot / 100)) * 100) / 100);
  if (recordDifferenceAsExpense && diffIls > 0) {
    const { activeUser } = getPulseConfig();
    const expId = generateId('vx');
    const title = voucher.merchant || voucher.title || 'קנייה עם שובר';
    const expRecord = {
      id: expId,
      title: `${title} (השלמה אחרי שובר)`,
      amountAgorot: Math.round(diffIls * 100),
      originalAmount: diffIls,
      currency: 'ILS',
      paidBy: activeUser,
      paymentMethod: paymentMethod === 'joint_card' ? 'joint_card' : 'personal',
      splitType: 'equal',
      date: todayLocalISO(),
      category: voucher.category === 'אוכל' ? 'shopping' : 'other',
      notes: `מומשו ₪${(usedAgorot / 100).toFixed(0)} משובר ${title}`,
      createdBy: activeUser,
      createdAt: nowIso,
      updatedAt: nowIso
    };
    await rtdbFetch(`expenses/${encodeURIComponent(expId)}`, 'PUT', expRecord);
    try {
      const app = window.app;
      if (app) {
        if (app.expensesMap && typeof app.expensesMap === 'object') app.expensesMap[expId] = expRecord;
        if (app.expenses && typeof app.expenses === 'object' && !Array.isArray(app.expenses)) app.expenses[expId] = expRecord;
        else if (Array.isArray(app.expenses)) app.expenses.unshift(expRecord);
        if (typeof app.saveLocal === 'function') app.saveLocal();
      }
    } catch {}
    emitState('partial-redeem');
    toastSink(`✅ יתרה עודכנה ל-₪${Math.round(newAgorot / 100)} ונרשמה הוצאת השלמה ₪${diffIls}`, 'ok');
  } else {
    emitState('partial-redeem');
    toastSink(newAgorot <= 0 ? '✅ השובר נוצל במלואו וסומן כמומש' : `✅ יתרת השובר עודכנה ל-₪${Math.round(newAgorot / 100)}`, 'ok');
  }
  refreshVouchersFromCloud();
  return true;
}

export async function restoreVoucherActive(voucher) {
  if (!voucher?.id) return;
  const restoredAmt = (Number(voucher.amountAgorot) > 0)
    ? Number(voucher.amountAgorot)
    : (Number(voucher.initialAmountAgorot) || 0);
  const patch = {
    used: false,
    archived: false,
    status: 'ready',
    usedAt: null,
    amountAgorot: restoredAmt,
    updatedAt: new Date().toISOString()
  };
  await rtdbFetch(`vouchers/${encodeURIComponent(voucher.id)}`, 'PATCH', patch);
  mirrorVoucherIntoApp({ ...voucher, ...patch });
  emitState('restore');
  toastSink(`↩️ השובר "${voucher.merchant || voucher.title || 'שובר'}" הוחזר לפעילים`, 'ok');
  refreshVouchersFromCloud();
}

export async function markVoucherRedeemed(voucher, { purgeImage = false } = {}) {
  const prevSnapshot = { ...voucher };
  const patch = { used: true, pinned: false, status: 'used', usedAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
  if (purgeImage) {
    const { edgeUrl, edgeToken } = getPulseConfig();
    const mediaId = voucher.imageId || voucher.id;
    const params = new URLSearchParams({ voucherId: voucher.id });
    if (voucher.storage?.originalKey) params.set('originalKey', voucher.storage.originalKey);
    if (voucher.imageHash) params.set('imageHash', voucher.imageHash);
    if (edgeToken) {
      const delRes = await fetch(`${edgeUrl}/vouchers/image/${encodeURIComponent(mediaId)}?${params}`, {
        method: 'DELETE', headers: { Authorization: `Bearer ${edgeToken}` }
      }).catch(() => null);
      const delData = (delRes && delRes.ok) ? await delRes.json().catch(() => ({})) : {};
      if (!delData.sharedByAnother) await imageStore.evict(mediaId);
    }
    patch.storage = { hasDisplayImage: false, purgedAt: Date.now() };
    patch.imageId = '';
  }
  await rtdbFetch(`vouchers/${encodeURIComponent(voucher.id)}`, 'PATCH', patch);
  mirrorVoucherIntoApp({ ...voucher, ...patch });
  emitState('redeem');

  if (purgeImage) {
    toastSink('✅ סומן כמומש והתמונה נמחקה', 'ok');
  } else {
    toastSink('✅ השובר סומן כמומש', 'ok', {
      label: '↩️ בטל',
      onClick: () => restoreVoucherActive(prevSnapshot)
    });
  }
  refreshVouchersFromCloud();
}

export async function purgeRedeemedImages() {
  const { edgeUrl, edgeToken } = getPulseConfig();
  const targets = voucherState.vouchers.filter((v) =>
    v && (v.used || v.archived || v.status === 'used') && (v.imageId || v.storage?.hasDisplayImage)
  );
  if (!targets.length) {
    toastSink('✨ אין תמונות ישנות של שוברים ממומשים לניקוי', 'info');
    return 0;
  }
  let cleaned = 0;
  for (const v of targets) {
    const mediaId = v.imageId || v.id;
    const params = new URLSearchParams({ voucherId: v.id });
    if (v.storage?.originalKey) params.set('originalKey', v.storage.originalKey);
    if (v.imageHash) params.set('imageHash', v.imageHash);
    try {
      if (edgeToken) {
        const delRes = await fetch(`${edgeUrl}/vouchers/image/${encodeURIComponent(mediaId)}?${params}`, {
          method: 'DELETE', headers: { Authorization: `Bearer ${edgeToken}` }
        }).catch(() => null);
        const delData = (delRes && delRes.ok) ? await delRes.json().catch(() => ({})) : {};
        if (!delData.sharedByAnother) await imageStore.evict(mediaId);
      }
      await rtdbFetch(`vouchers/${encodeURIComponent(v.id)}`, 'PATCH', {
        imageId: '',
        storage: { hasDisplayImage: false, purgedAt: Date.now() },
        updatedAt: new Date().toISOString()
      });
      cleaned++;
    } catch {}
  }
  toastSink(`🧹 נוקו ${cleaned} תמונות משוברים ממומשים`, 'ok');
  refreshVouchersFromCloud();
  refreshStorageStats(true).catch(() => {});
  return cleaned;
}

export async function deleteVoucherCompletely(voucher, { keepCodeIndex = false, skipImageDelete = false, skipRefresh = false } = {}) {
  const { edgeUrl, edgeToken } = getPulseConfig();
  const mediaId = voucher.imageId || voucher.id;
  const params = new URLSearchParams({ voucherId: voucher.id });
  if (voucher.storage?.originalKey) params.set('originalKey', voucher.storage.originalKey);
  if (voucher.imageHash) params.set('imageHash', voucher.imageHash);
  if (!keepCodeIndex && voucher.code) params.set('code', voucher.code);
  if (voucher.batchId) params.set('batchId', voucher.batchId);
  if (voucher.batchTotal > 1) params.set('batchTotal', String(voucher.batchTotal));

  markPendingLocalDelete(voucher.id, 10000);
  if (window.app?.vouchersMap && window.app.vouchersMap[voucher.id]) {
    delete window.app.vouchersMap[voucher.id];
    scheduleLocalVouchersPersist();
  }

  const ops = [
    rtdbFetch(`vouchers/${encodeURIComponent(voucher.id)}`, 'DELETE').catch(() => {}),
    rtdbFetch(`_snapshots/voucher_queue/${encodeURIComponent(voucher.id)}`, 'DELETE').catch(() => {})
  ];
  if (!skipImageDelete && edgeToken) {
    ops.push((async () => {
      const res = await fetch(`${edgeUrl}/vouchers/image/${encodeURIComponent(mediaId)}?${params}`, {
        method: 'DELETE', headers: { Authorization: `Bearer ${edgeToken}` }
      }).catch(() => null);
      const data = (res && res.ok) ? await res.json().catch(() => ({})) : {};
      if (!data.sharedByAnother) await imageStore.evict(mediaId);
    })());
  } else {
    if (!keepCodeIndex && voucher.code) {
      const idxKey = sanitizeRtdbKey(voucher.code);
      if (idxKey) ops.push(rtdbFetch(`_snapshots/voucher_code_index/${encodeURIComponent(idxKey)}`, 'DELETE').catch(() => {}));
    }
    if (!skipImageDelete && voucher.imageHash) {
      ops.push(rtdbFetch(`_snapshots/voucher_hash_index/${encodeURIComponent(voucher.imageHash)}`, 'DELETE').catch(() => {}));
    }
  }
  await Promise.all(ops);
  if (!skipRefresh) refreshVouchersFromCloud();
}

export async function refreshStorageStats(fullSweep = true) {
  const { edgeUrl, edgeToken } = getPulseConfig();
  if (!edgeToken) return null;
  const res = await fetch(`${edgeUrl}/vouchers/stats?sweep=${fullSweep ? '1' : '0'}`, {
    headers: { Authorization: `Bearer ${edgeToken}` }
  });
  if (!res.ok) return null;
  const data = await res.json();
  voucherState.storageStats = data?.stats || null;
  emitState('stats');
  return voucherState.storageStats;
}

let autoDrainInflight = false;
let lastAutoDrainTs = 0;
const autoRetriedZombieIds = new Set();

// Fix v8.1.7: Explicit manual queue kick ("⚡ עבד עכשיו") + 65s safety-net fallback
export async function drainQueueNow() {
  const { edgeUrl, edgeToken, activeUser } = getPulseConfig();
  if (!edgeToken) { toastSink('חסר מפתח Edge בהגדרות', 'error'); return null; }
  if (autoDrainInflight) { toastSink('⚡ התור כבר מעובד כרגע...', 'info'); return null; }
  autoDrainInflight = true;
  lastAutoDrainTs = Date.now();
  toastSink('⚡ מפעיל עיבוד תור השוברים...', 'info');
  try {
    const res = await fetch(`${edgeUrl}/vouchers/queue/drain`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${edgeToken}`, 'X-Pulse-User': activeUser }
    });
    if (!res.ok) {
      toastSink(`❌ שגיאה בניקוז התור (${res.status})`, 'error');
      return null;
    }
    const data = await res.json().catch(() => ({}));
    await refreshVouchersFromCloud();
    if (data?.processed > 0) {
      toastSink(`✅ עובדו ${data.processed} שוברים מהתור`, 'ok');
    } else if (data?.totalQueued > 0) {
      toastSink('⏳ השוברים בהשהיית מכסה קצרה — יעובדו אוטומטית בטיק הקרוב', 'info');
    } else {
      toastSink('✨ התור ריק — כל השוברים מעודכנים', 'ok');
    }
    return data;
  } catch {
    toastSink('❌ לא ניתן להתחבר לשרת ה-Edge כרגע', 'error');
    return null;
  } finally {
    autoDrainInflight = false;
  }
}

// v8.1.11 Turbo-Hybrid Client Pump: Immediately drains eligible queued vouchers every ~2.5s while app is open (0 Cron wait!)
async function triggerAutoDrainIfNeeded(queuedList = [], activeProcessingCount = 0) {
  const now = Date.now();
  if (cancelAllInflight || autoDrainInflight || activeProcessingCount >= INSTANT_SLOT_LIMIT || (now - lastAutoDrainTs) < 2500) return;
  const readyToDrain = queuedList.some((v) => {
    const nextAt = Number(v.nextAttemptAtMs) || 0;
    return nextAt <= now;
  });
  if (!readyToDrain) return;
  const { edgeUrl, edgeToken, activeUser } = getPulseConfig();
  if (!edgeToken) return;
  autoDrainInflight = true;
  lastAutoDrainTs = now;
  try {
    const res = await fetch(`${edgeUrl}/vouchers/queue/drain`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${edgeToken}`, 'X-Pulse-User': activeUser }
    });
    if (res && res.ok) {
      const data = await res.json().catch(() => ({}));
      if (data?.processed > 0) {
        setTimeout(() => refreshVouchersFromCloud(), 300);
      }
    }
  } catch {} finally {
    autoDrainInflight = false;
  }
}

// v8.1.11: Stop ALL active client uploads + clear server queue/processing stubs + KV media + hash index + open batches
export async function cancelAllVoucherProcessing() {
  if (cancelAllInflight) return null;
  cancelAllInflight = true;
  try {
    for (const ctrl of Array.from(activeUploadControllers)) {
      try { ctrl.abort(); } catch {}
    }
    activeUploadControllers.clear();
    for (const qItem of voucherState.queue) {
      if (qItem.jobId) imageStore.evict(qItem.jobId).catch(() => {});
      try { qItem.resolve?.({ ok: false, cancelled: true, jobId: qItem.jobId }); } catch {}
    }
    voucherState.queue = [];
    batchTrackers.clear();

    const inFlight = voucherState.vouchers.filter((v) =>
      isVoucherActive(v) && (v.status === 'queued' || v.status === 'processing')
    );
    for (const v of inFlight) {
      markPendingLocalDelete(v.id, 15000);
      if (window.app?.vouchersMap && window.app.vouchersMap[v.id]) {
        delete window.app.vouchersMap[v.id];
      }
      imageStore.evict(v.imageId || v.id).catch(() => {});
    }
    if (inFlight.length > 0) scheduleLocalVouchersPersist();

    if (voucherState.pollTimer) {
      clearInterval(voucherState.pollTimer);
      voucherState.pollTimer = null;
      voucherState._pollMs = 0;
    }
    emitState('cancel-all');

    const { edgeUrl, edgeToken, activeUser } = getPulseConfig();
    let serverData = null;
    if (edgeToken) {
      try {
        const res = await fetch(`${edgeUrl}/vouchers/queue/cancel-all`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${edgeToken}`, 'X-Pulse-User': activeUser }
        });
        if (res && res.ok) serverData = await res.json().catch(() => null);
      } catch {}
    } else if (inFlight.length > 0) {
      await Promise.allSettled(inFlight.map((v) => rtdbFetch(`vouchers/${encodeURIComponent(v.id)}`, 'DELETE')));
    }

    triggerHaptic('warn');
    const cnt = Math.max(inFlight.length, Number(serverData?.cancelledCount) || 0);
    toastSink(cnt > 0 ? `🛑 בוטלו ${cnt} שוברים בעיבוד` : '🛑 העיבוד הפעיל בוטל', 'info');
    setTimeout(() => refreshVouchersFromCloud(), 500);
    return serverData || { ok: true, cancelledCount: cnt };
  } finally {
    cancelAllInflight = false;
  }
}

async function silentAutoRetryZombie(jobId) {
  const { edgeUrl, edgeToken, activeUser } = getPulseConfig();
  if (!edgeToken || !jobId) return;
  try {
    await fetch(`${edgeUrl}/vouchers/retry/${encodeURIComponent(jobId)}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${edgeToken}`, 'X-Pulse-User': activeUser }
    });
    setTimeout(() => refreshVouchersFromCloud(), 1500);
  } catch {}
}

let cloudRefreshSeq = 0;

export async function refreshVouchersFromCloud() {
  const mySeq = ++cloudRefreshSeq;
  try {
    const [vMap, stats] = await Promise.all([
      rtdbFetch('vouchers', 'GET').catch(() => null),
      rtdbFetch('_snapshots/kv_storage_stats', 'GET').catch(() => null)
    ]);
    if (mySeq !== cloudRefreshSeq) return;
    if (vMap && typeof vMap === 'object') {
      const nowMs = Date.now();
      const app = window.app;
      for (const pid of Array.from(pendingDeletedIds.keys())) {
        if (!vMap[pid]) pendingDeletedIds.delete(pid);
      }

      const cleanEntries = handleIncomingDuplicateSignals(Object.entries(vMap), nowMs, {
        toastSink, pendingDeletedIds, scheduleLocalVouchersPersist
      });
      const list = cleanEntries
        .filter(([k, v]) => v && typeof v === 'object' && !isPendingLocalDelete(v.id || k, nowMs))
        .map(([k, v]) => ({ ...v, id: v.id || k }))
        .sort((a, b) => (b.createdAtMs || Date.parse(b.createdAt || 0) || 0) - (a.createdAtMs || Date.parse(a.createdAt || 0) || 0));
      voucherState.vouchers = list;
      imageStore.prefetchActive(list);

      if (app && app.vouchersMap && typeof app.vouchersMap === 'object') {
        let changed = false;
        const nextIds = new Set(list.map((v) => v.id));
        for (const k of Object.keys(app.vouchersMap)) {
          if (!nextIds.has(k)) { delete app.vouchersMap[k]; changed = true; }
        }
        for (const v of list) {
          const prev = app.vouchersMap[v.id];
          const prevDupId = prev?.duplicateMatch?.existingId || '';
          const nextDupId = v.duplicateMatch?.existingId || '';
          if (
            !prev ||
            prev.updatedAt !== v.updatedAt ||
            prev.status !== v.status ||
            prev.amountAgorot !== v.amountAgorot ||
            prev.used !== v.used ||
            Boolean(prev.pinned) !== Boolean(v.pinned) ||
            prevDupId !== nextDupId ||
            Boolean(prev.errorReason) !== Boolean(v.errorReason)
          ) {
            app.vouchersMap[v.id] = {
              ...(prev || {}),
              ...v,
              securityCode: v.securityCode || '',
              cardBox: Array.isArray(v.cardBox) ? v.cardBox : null,
              conflictFields: Array.isArray(v.conflictFields) ? v.conflictFields : [],
              missingFields: Array.isArray(v.missingFields) ? v.missingFields : [],
              duplicateMatch: v.duplicateMatch || null,
              errorReason: v.errorReason || null,
              queueAttempts: Number(v.queueAttempts) || 0,
              nextAttemptAtMs: Number(v.nextAttemptAtMs) || 0,
              queueReason: v.queueReason || '',
              needsReview: Boolean(v.needsReview),
              pinned: Boolean(v.pinned)
            };
            changed = true;
          }
        }
        if (changed) {
          scheduleLocalVouchersPersist();
          if (app.tab === 'hub') {
            try { app.renderMainPreservingFocus?.(); } catch {}
          }
        }
      }
    }
    if (stats && typeof stats === 'object') voucherState.storageStats = stats;
    emitState('cloud');

    const now = Date.now();
    // Prune unbounded autoRetriedZombieIds against currently active processing vouchers
    if (autoRetriedZombieIds.size > 0) {
      const liveProcIds = new Set(voucherState.vouchers.filter((v) => isVoucherActive(v) && v.status === 'processing').map((v) => v.id));
      for (const zid of Array.from(autoRetriedZombieIds)) {
        if (!liveProcIds.has(zid)) autoRetriedZombieIds.delete(zid);
      }
    }

    const activeProcessingList = voucherState.vouchers.filter(
      (v) => isVoucherActive(v) && v.status === 'processing' && !isVoucherZombie(v, now)
    );
    const hasProcessing = activeProcessingList.length > 0;
    const queuedList = voucherState.vouchers.filter((v) => isVoucherActive(v) && v.status === 'queued');
    const hasQueued = queuedList.length > 0;

    // Turbo-Hybrid Client Pump: drains eligible queued vouchers every 2.5s while visible & auto-retries stuck zombies ONCE
    if (document.visibilityState === 'visible' && !cancelAllInflight) {
      if (hasQueued) {
        triggerAutoDrainIfNeeded(queuedList, activeProcessingList.length);
      }
      const stuckZombies = voucherState.vouchers.filter((v) =>
        isVoucherActive(v) &&
        isVoucherZombie(v, now) &&
        (v.imageId || v.storage?.hasDisplayImage) &&
        !autoRetriedZombieIds.has(v.id)
      );
      for (const z of stuckZombies.slice(0, 1)) {
        autoRetriedZombieIds.add(z.id);
        silentAutoRetryZombie(z.id);
      }
    }

    const desiredInterval = (hasProcessing || hasQueued) ? 2200 : 0;
    if (desiredInterval > 0) {
      if (!voucherState.pollTimer || voucherState._pollMs !== desiredInterval) {
        if (voucherState.pollTimer) clearInterval(voucherState.pollTimer);
        voucherState._pollMs = desiredInterval;
        voucherState.pollTimer = setInterval(refreshVouchersFromCloud, desiredInterval);
      }
    } else if (voucherState.pollTimer) {
      clearInterval(voucherState.pollTimer);
      voucherState.pollTimer = null;
      voucherState._pollMs = 0;
    }
  } catch {}
}

export function getSameMerchantVouchers(voucher) {
  if (!voucher) return [];
  const mKey = getCanonicalMerchantKey(voucher);
  if (!mKey) return [voucher];
  const peers = voucherState.vouchers.filter((v) =>
    isVoucherActive(v) &&
    getCanonicalMerchantKey(v) === mKey &&
    v.status !== 'failed' && v.status !== 'queued' && v.status !== 'processing'
  );
  if (!peers.some((p) => p.id === voucher.id)) peers.unshift(voucher);
  peers.sort((a, b) => {
    const ae = a.expiryDate || '9999-99-99';
    const be = b.expiryDate || '9999-99-99';
    if (ae !== be) return ae.localeCompare(be);
    return (Number(a.amountAgorot) || 0) - (Number(b.amountAgorot) || 0);
  });
  return peers;
}

export async function toggleVoucherPin(voucher) {
  if (!voucher?.id) return false;
  const nextPinned = !Boolean(voucher.pinned);
  const { activeUser } = getPulseConfig();
  const patch = {
    pinned: nextPinned,
    pinnedBy: nextPinned ? activeUser : null,
    updatedAt: new Date().toISOString()
  };
  mirrorVoucherIntoApp({ ...voucher, ...patch });
  emitState('pin');
  triggerHaptic('tap');
  await rtdbFetch(`vouchers/${encodeURIComponent(voucher.id)}`, 'PATCH', patch).catch(() => {});
  toastSink(nextPinned ? '⭐ הוצמד ל-"מוכן לקופה" (מסונכרן לשני הטלפונים)' : 'הוסר מהצמדה לקופה', 'info');
  return nextPinned;
}

export async function executeMultiVoucherSplit(plan, { merchantName = '', recordDifferenceAsExpense = false, paymentMethod = 'personal' } = {}) {
  if (!plan || !Array.isArray(plan.steps) || !plan.steps.length) return false;
  const nowIso = new Date().toISOString();
  const { activeUser } = getPulseConfig();

  await Promise.all(plan.steps.map(async (st) => {
    const v = st.voucher;
    const history = Array.isArray(v.balanceHistory) ? [...v.balanceHistory] : [];
    history.push({
      previousAmountAgorot: st.availAgorot,
      newAmountAgorot: st.leftAgorot,
      usedAmountAgorot: st.useAgorot,
      updatedAt: nowIso
    });
    const isDepleted = st.leftAgorot <= 0;
    const patch = {
      amountAgorot: st.leftAgorot,
      balanceHistory: history,
      used: isDepleted,
      pinned: isDepleted ? false : Boolean(v.pinned),
      status: isDepleted ? 'used' : 'ready',
      ...(isDepleted ? { usedAt: nowIso } : {}),
      updatedAt: nowIso
    };
    await rtdbFetch(`vouchers/${encodeURIComponent(v.id)}`, 'PATCH', patch);
    mirrorVoucherIntoApp({ ...v, ...patch });
  }));

  let expLogged = false;
  if (recordDifferenceAsExpense && plan.outOfPocketAgorot > 0) {
    const diffIls = Math.round(plan.outOfPocketAgorot) / 100;
    const expId = generateId('vx');
    const title = merchantName || plan.steps[0].voucher.merchant || 'קנייה עם שוברים';
    const expRecord = {
      id: expId,
      title: `${title} (השלמה אחרי ${plan.steps.length} שוברים)`,
      amountAgorot: plan.outOfPocketAgorot,
      originalAmount: diffIls,
      currency: 'ILS',
      paidBy: activeUser,
      paymentMethod: paymentMethod === 'joint_card' ? 'joint_card' : 'personal',
      splitType: 'equal',
      date: todayLocalISO(),
      category: plan.steps[0].voucher.category === 'אוכל' ? 'shopping' : 'other',
      notes: `מומשו ${formatIlsShort(plan.totalCoveredAgorot)} מתוך ${plan.steps.length} שוברים ב-${title}`,
      createdBy: activeUser,
      createdAt: nowIso,
      updatedAt: nowIso
    };
    await rtdbFetch(`expenses/${encodeURIComponent(expId)}`, 'PUT', expRecord);
    try {
      const app = window.app;
      if (app) {
        if (app.expensesMap && typeof app.expensesMap === 'object') app.expensesMap[expId] = expRecord;
        if (app.expenses && typeof app.expenses === 'object' && !Array.isArray(app.expenses)) app.expenses[expId] = expRecord;
        else if (Array.isArray(app.expenses)) app.expenses.unshift(expRecord);
        if (typeof app.saveLocal === 'function') app.saveLocal();
      }
    } catch {}
    expLogged = true;
  }

  triggerHaptic('ok');
  emitState('multi-split');
  toastSink(
    expLogged
      ? `✅ מומשו ${plan.steps.length} שוברים (${formatIlsShort(plan.totalCoveredAgorot)}) ונרשמה השלמה ${formatIlsShort(plan.outOfPocketAgorot)}`
      : `✅ בוצע תשלום משולב עם ${plan.steps.length} שוברים (${formatIlsShort(plan.totalCoveredAgorot)})`,
    'ok'
  );
  refreshVouchersFromCloud();
  return true;
}

export async function bulkMarkRedeemed(vouchers = []) {
  const list = Array.from(vouchers || []).filter((v) => v?.id && isVoucherActive(v));
  if (!list.length) return 0;
  const nowIso = new Date().toISOString();
  await Promise.all(list.map(async (v) => {
    const patch = { used: true, pinned: false, status: 'used', usedAt: nowIso, updatedAt: nowIso };
    mirrorVoucherIntoApp({ ...v, ...patch });
    await rtdbFetch(`vouchers/${encodeURIComponent(v.id)}`, 'PATCH', patch).catch(() => {});
  }));
  triggerHaptic('ok');
  emitState('bulk-redeem');
  toastSink(`✅ ${list.length} שוברים סומנו כמומשים`, 'ok');
  refreshVouchersFromCloud();
  return list.length;
}

export async function bulkDeleteVouchers(vouchers = []) {
  const list = Array.from(vouchers || []).filter((v) => v?.id);
  if (!list.length) return 0;
  for (const v of list) {
    await deleteVoucherCompletely(v, { skipRefresh: true });
  }
  triggerHaptic('warn');
  toastSink(`🗑️ נמחקו ${list.length} שוברים`, 'ok');
  refreshVouchersFromCloud();
  return list.length;
}


export function findExactDuplicateVouchers() {
  if (cachedDupRef === voucherState.vouchers) return cachedDupResult;
  const byCode = new Map();
  for (const v of voucherState.vouchers) {
    if (!v || !v.code || v.status === 'failed' || v.status === 'queued' || v.status === 'processing' || v.status === 'duplicate_deleted') continue;
    const key = sanitizeRtdbKey(v.code);
    if (!key) continue;
    if (!byCode.has(key)) byCode.set(key, []);
    byCode.get(key).push(v);
  }
  const duplicates = [];
  for (const group of byCode.values()) {
    if (group.length < 2) continue;
    // Sort: prefer active over used, with image, richest info, oldest first
    const ranked = group.slice().sort((a, b) => {
      const aAct = isVoucherActive(a) ? 0 : 1;
      const bAct = isVoucherActive(b) ? 0 : 1;
      if (aAct !== bAct) return aAct - bAct;
      const aImg = (a.imageId || a.storage?.hasDisplayImage) ? 0 : 1;
      const bImg = (b.imageId || b.storage?.hasDisplayImage) ? 0 : 1;
      if (aImg !== bImg) return aImg - bImg;
      return (Number(a.createdAtMs) || 0) - (Number(b.createdAtMs) || 0);
    });
    const keeper = ranked[0];
    const keeperAmt = Number(keeper.amountAgorot) || 0;
    for (let i = 1; i < ranked.length; i++) {
      const cand = ranked[i];
      const candAmt = Number(cand.amountAgorot) || 0;
      // Same balance (or either is 0/benefit, or duplicateMatch marked exact_duplicate)
      if (candAmt === keeperAmt || candAmt === 0 || keeperAmt === 0 || cand.duplicateMatch?.type === 'exact_duplicate') {
        duplicates.push({ duplicate: cand, keeper });
      }
    }
  }
  cachedDupRef = voucherState.vouchers;
  cachedDupResult = duplicates;
  return duplicates;
}

export async function cleanAllExactDuplicates() {
  const pairs = findExactDuplicateVouchers();
  if (!pairs.length) {
    toastSink('✨ אין כפילויות בארנק', 'info');
    return 0;
  }
  let removed = 0;
  for (const { duplicate, keeper } of pairs) {
    const keepHasImg = Boolean(keeper.imageId || keeper.storage?.hasDisplayImage);
    const dupHasImg = Boolean(duplicate.imageId || duplicate.storage?.hasDisplayImage);
    let skipImgDel = false;
    if (!keepHasImg && dupHasImg) {
      try {
        await rtdbFetch(`vouchers/${encodeURIComponent(keeper.id)}`, 'PATCH', {
          imageId: duplicate.imageId || duplicate.id,
          storage: duplicate.storage || { hasDisplayImage: true },
          ...(duplicate.cardBox ? { cardBox: duplicate.cardBox } : {}),
          updatedAt: new Date().toISOString()
        });
        skipImgDel = true;
      } catch {}
    }
    await deleteVoucherCompletely(duplicate, { keepCodeIndex: true, skipImageDelete: skipImgDel, skipRefresh: true });
    if (keeper.code) {
      const idxKey = sanitizeRtdbKey(keeper.code);
      if (idxKey) {
        await rtdbFetch(`_snapshots/voucher_code_index/${encodeURIComponent(idxKey)}`, 'PUT', keeper.id).catch(() => {});
      }
    }
    removed++;
  }
  triggerHaptic('ok');
  toastSink(`♻️ נמחקו ${removed} שוברים כפולים בהצלחה`, 'ok');
  refreshVouchersFromCloud();
  return removed;
}
