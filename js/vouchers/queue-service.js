// Pulse Duo v8.1.2 — Pulse Wallet 3.0 State, Unlimited Queue, Manual Create, Undo Redeem & Expense Bridge
import {
  ZOMBIE_TIMEOUT_MS, getPulseConfig, rtdbFetch, sanitizeRtdbKey,
  todayLocalISO, parseLocaleNumber, isPlaceholderMerchant, getCanonicalMerchantKey, isVoucherZombie, isVoucherActive, isVoucherTrulyActionable, triggerHaptic, formatIlsShort
} from './config.js';
import { prepareVoucherUploadAssets, imageStore } from './media-pipeline.js';

const MAX_CONCURRENT_UPLOADS = 2;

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
  const list = entries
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
    try { localStorage.setItem('ra_v68_vouchers', JSON.stringify(window.app.vouchersMap)); } catch {}
  }
}

async function processQueueNext() {
  if (voucherState.activeUploads >= MAX_CONCURRENT_UPLOADS) return;
  const item = voucherState.queue.find((x) => x.state === 'queued');
  if (!item) return;

  voucherState.activeUploads++;
  item.state = 'preparing';
  emitState('queue');

  try {
    const { activeUser, edgeUrl, edgeToken } = getPulseConfig();
    if (!edgeToken) throw new Error('חסר PULSE_EDGE_TOKEN — לחץ על ⚙️ להגדרת החיבור');

    let serverQueued = false;
    if (item.kind === 'file') {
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
      if (item.extraText) fd.append('text', item.extraText);

      const res = await fetch(`${edgeUrl}/vouchers/ingest`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${edgeToken}`, 'X-Pulse-User': activeUser },
        body: fd
      });
      if (!res.ok) {
        const errObj = await res.json().catch(() => ({}));
        throw new Error(errObj.error || `שגיאה ${res.status}`);
      }
      const resJson = await res.json().catch(() => ({}));
      serverQueued = Boolean(resJson.queued);
    } else {
      item.state = 'uploading';
      emitState('queue');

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
          batchIndex: item.batchIndex || 0
        })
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

    if (item.batchTotal <= 1) {
      toastSink(serverQueued
        ? '🟣 השובר נכנס לתור החכם ויעובד במקסימום דיוק — אפשר לנעול!'
        : '⚡ השובר נשלח לעיבוד במקסימום דיוק — אפשר לנעול!', 'info');
    } else if (item.batchId && batchTrackers.has(item.batchId)) {
      const tr = batchTrackers.get(item.batchId);
      tr.succeeded++;
      tr.settled++;
      if (tr.settled >= tr.total) finalizeClientBatch(item.batchId, tr);
    }

    refreshVouchersFromCloud();
    item.resolve({ ok: true, jobId: item.jobId, queued: serverQueued });
  } catch (err) {
    item.state = 'error';
    item.error = err?.message || 'שגיאה בהעלאה';
    emitState('queue');
    toastSink(`❌ ${item.error}`, 'error');
    if (item.batchId && batchTrackers.has(item.batchId)) {
      const tr = batchTrackers.get(item.batchId);
      tr.failed++;
      tr.settled++;
      if (tr.settled >= tr.total) finalizeClientBatch(item.batchId, tr);
    }
    item.reject(err);
  } finally {
    voucherState.activeUploads--;
    setTimeout(() => {
      const i = voucherState.queue.indexOf(item);
      if (i !== -1 && (item.state === 'handed_off' || item.state === 'error')) {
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
    toastSink(`📦 כל ${tr.succeeded} התמונות עלו לתור השרת! תקבל התראה אחת בסיום — אפשר לסגור את האפליקציה.`, 'ok');
  }
}

export function enqueueFiles(fileList, extraText = '') {
  const files = Array.from(fileList || []).filter(Boolean);
  if (!files.length) return [];
  const batchTotal = files.length;
  const batchId = batchTotal > 1 ? generateId('b') : '';
  if (batchTotal > 1) {
    batchTrackers.set(batchId, { total: batchTotal, settled: 0, succeeded: 0, failed: 0 });
    toastSink(`📤 מעלה ${batchTotal} תמונות לתור החכם...`, 'info');
  }
  return files.map((file, idx) => {
    const jobId = generateId('v');
    return new Promise((resolve, reject) => {
      voucherState.queue.push({
        jobId, kind: 'file', file, extraText,
        batchId, batchTotal, batchIndex: idx,
        label: file.name || `שובר ${idx + 1}`, state: 'queued', resolve, reject
      });
      emitState('queue');
      processQueueNext();
    });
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
  if (!keepCodeIndex && voucher.code) params.set('code', voucher.code);
  if (voucher.batchId) params.set('batchId', voucher.batchId);
  if (voucher.batchTotal > 1) params.set('batchTotal', String(voucher.batchTotal));

  markPendingLocalDelete(voucher.id, 10000);
  if (window.app?.vouchersMap && window.app.vouchersMap[voucher.id]) {
    delete window.app.vouchersMap[voucher.id];
    try { localStorage.setItem('ra_v68_vouchers', JSON.stringify(window.app.vouchersMap)); } catch {}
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
  } else if (!keepCodeIndex && voucher.code) {
    const idxKey = sanitizeRtdbKey(voucher.code);
    if (idxKey) ops.push(rtdbFetch(`_snapshots/voucher_code_index/${encodeURIComponent(idxKey)}`, 'DELETE').catch(() => {}));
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

// Fix v8.1.6: Safety-net fallback only (>=75s overdue, 45s cooldown) so browser never races with 1-min Cloudflare Cron
async function triggerAutoDrainIfNeeded(queuedList = []) {
  const now = Date.now();
  if (autoDrainInflight || (now - lastAutoDrainTs) < 45000) return;
  const readyToDrain = queuedList.some((v) => {
    const nextAt = Number(v.nextAttemptAtMs) || 0;
    const dueAt = nextAt > 0 ? nextAt : (Number(v.createdAtMs) || Date.parse(v.createdAt || 0) || now);
    return (now - dueAt) >= 75000;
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
        setTimeout(() => refreshVouchersFromCloud(), 400);
      }
    }
  } catch {} finally {
    autoDrainInflight = false;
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
      if (app && app.vouchersMap) {
        for (const pid of Array.from(pendingDeletedIds.keys())) {
          if (app.vouchersMap[pid]) pendingDeletedIds.delete(pid);
        }
      }

      const list = Object.entries(vMap)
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
              needsReview: Boolean(v.needsReview),
              pinned: Boolean(v.pinned)
            };
            changed = true;
          }
        }
        if (changed) {
          try { localStorage.setItem('ra_v68_vouchers', JSON.stringify(app.vouchersMap)); } catch {}
          if (app.tab === 'hub') {
            try { app.renderMainPreservingFocus?.(); } catch {}
          }
        }
      }
    }
    if (stats && typeof stats === 'object') voucherState.storageStats = stats;
    emitState('cloud');

    const now = Date.now();
    const hasProcessing = voucherState.vouchers.some(
      (v) => v.status === 'processing' && (now - (v.createdAtMs || Date.parse(v.updatedAt || 0) || 0)) <= ZOMBIE_TIMEOUT_MS
    );
    const queuedList = voucherState.vouchers.filter((v) => isVoucherActive(v) && v.status === 'queued');
    const hasQueued = queuedList.length > 0;

    // Zero-Touch Self-Healing: silently drain queued vouchers & auto-retry any stuck zombie ONCE!
    if (document.visibilityState === 'visible') {
      if (hasQueued) {
        triggerAutoDrainIfNeeded(queuedList);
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

    const desiredInterval = hasProcessing ? 2500 : (hasQueued ? 7000 : 0);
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
  const byCode = new Map();
  for (const v of voucherState.vouchers) {
    if (!v || !v.code || v.status === 'failed' || v.status === 'queued' || v.status === 'processing') continue;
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
