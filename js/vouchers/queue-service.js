// Pulse Duo v7.9.5 — Unlimited Batch Queue, Partial Redemption Expense Bridge & Native iOS App Badge
import { ZOMBIE_TIMEOUT_MS, getPulseConfig, rtdbFetch, sanitizeRtdbKey, todayLocalISO, parseLocaleNumber } from './config.js';
import { prepareVoucherUploadAssets, imageStore } from './media-pipeline.js';

const MAX_CONCURRENT_UPLOADS = 2;

export const voucherState = {
  queue: [],
  activeUploads: 0,
  vouchers: [],
  storageStats: null,
  pollTimer: null
};

const listeners = new Set();
const batchTrackers = new Map(); // Fix #4: Accurate multi-upload settlement & partial-failure finalize
const pendingDeletedIds = new Map(); // Fix #6: Shield Pulse Duo's 7.5s native Undo window from cloud polling resurrection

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

function isPendingDeleted(id, nowMs = Date.now()) {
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

// v7.9.5: Native iOS 16.4+ PWA App Icon Badge (shows count ONLY for actionable items: needs_review / failed / zombie)
export function syncAppIconBadge() {
  try {
    if (typeof navigator === 'undefined' || typeof navigator.setAppBadge !== 'function') return;
    const now = Date.now();
    const actionable = voucherState.vouchers.filter((v) => {
      if (!v || v.used || v.archived) return false;
      if (v.status === 'needs_review' || v.status === 'failed') return true;
      if (v.status === 'processing' && (now - (v.createdAtMs || Date.parse(v.updatedAt || 0) || now)) > ZOMBIE_TIMEOUT_MS) return true;
      return false;
    }).length;
    if (actionable > 0) navigator.setAppBadge(actionable).catch(() => {});
    else if (typeof navigator.clearAppBadge === 'function') navigator.clearAppBadge().catch(() => {});
  } catch {}
}

function generateId(prefix = 'v') {
  const rand = (crypto?.randomUUID ? crypto.randomUUID().slice(0, 6) : Math.random().toString(36).slice(2, 8));
  return `${prefix}_${Date.now()}_${rand}`;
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
    if (!edgeToken) throw new Error('חסר PULSE_EDGE_TOKEN — לחץ על גלגל השיניים להגדרה');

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
      if (item.batchTotal > 1) fd.append('batchTotal', String(item.batchTotal));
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
          batchTotal: item.batchTotal || 1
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
        ? '⏳ השובר נכנס לתור החכם ויעובד במקסימום דיוק — אפשר לנעול!'
        : '⚡ השובר נשלח לעיבוד במקסימום דיוק — אפשר לנעול!', 'info');
    } else if (item.batchId && batchTrackers.has(item.batchId)) {
      const tr = batchTrackers.get(item.batchId);
      tr.succeeded++;
      tr.settled++;
      if (tr.settled >= tr.total) {
        finalizeClientBatch(item.batchId, tr);
      }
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
      if (tr.settled >= tr.total) {
        finalizeClientBatch(item.batchId, tr);
      }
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
    }, 4000);
    processQueueNext();
  }
}

// v7.9.5: Supports unlimited file count in a single batch (automatically paced by server Cron queue)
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
    toastSink(`📤 מעלה ${batchTotal} תמונות לתור החכם (2 במקביל)...`, 'info');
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
  toastSink('🔄 שולח לסריקה חוזרת במקסימום דיוק (מקור)...', 'info');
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
    updatedAt: new Date().toISOString()
  };
  await Promise.all([
    rtdbFetch(`vouchers/${encodeURIComponent(voucher.id)}`, 'PATCH', updated),
    rtdbFetch(`_snapshots/voucher_queue/${encodeURIComponent(voucher.id)}`, 'DELETE').catch(() => {})
  ]);

  const oldCodeKey = voucher.code ? sanitizeRtdbKey(voucher.code) : '';
  const newCodeKey = patchFields.code ? sanitizeRtdbKey(patchFields.code) : '';
  if (oldCodeKey && oldCodeKey !== newCodeKey) {
    await rtdbFetch(`_snapshots/voucher_code_index/${encodeURIComponent(oldCodeKey)}`, 'DELETE').catch(() => {});
  }
  if (newCodeKey) {
    await rtdbFetch(`_snapshots/voucher_code_index/${encodeURIComponent(newCodeKey)}`, 'PUT', voucher.id).catch(() => {});
  }
  // Mirror immediately into local state so UI flips to ready without waiting for network roundtrip
  const mergedLocal = { ...voucher, ...updated };
  const idx = voucherState.vouchers.findIndex((x) => x.id === voucher.id);
  if (idx !== -1) voucherState.vouchers[idx] = mergedLocal;
  if (window.app?.vouchersMap && window.app.vouchersMap[voucher.id]) {
    window.app.vouchersMap[voucher.id] = { ...window.app.vouchersMap[voucher.id], ...mergedLocal };
    try { localStorage.setItem('ra_v68_vouchers', JSON.stringify(window.app.vouchersMap)); } catch {}
    try { window.app.renderMainPreservingFocus?.(); } catch {}
  }
  emitState('manual-save');
  toastSink('✅ פרטי השובר נשמרו והשובר פעיל', 'ok');
  refreshVouchersFromCloud();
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

// v7.9.5 Checkout 2.0: Partial Redemption + 1-Tap Expense Bridge directly into Pulse Duo expenses/
export async function applyPartialRedemption(voucher, { usedIls = 0, totalPurchaseIls = 0, recordDifferenceAsExpense = false, paymentMethod = 'personal' } = {}) {
  const prevAgorot = Math.max(0, Number(voucher.amountAgorot) || 0);
  const parsedUsed = parseLocaleNumber(usedIls);
  const parsedTotal = parseLocaleNumber(totalPurchaseIls);
  if (!Number.isFinite(parsedUsed) || parsedUsed <= 0) {
    toastSink('⚠️ נא להזין סכום מימוש חיובי תקין', 'error');
    return false;
  }
  // Fix #7: Clamp redeemed voucher amount to available voucher balance so expense difference stays exact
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

  await rtdbFetch(`vouchers/${encodeURIComponent(voucher.id)}`, 'PATCH', {
    amountAgorot: newAgorot,
    balanceHistory: history,
    used: newAgorot <= 0,
    status: newAgorot <= 0 ? 'used' : 'ready',
    ...(newAgorot <= 0 ? { usedAt: nowIso } : {}),
    updatedAt: nowIso
  });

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
    // Fix #10: Mirror immediately into native Pulse Duo local expenses state even if SSE is reconnecting
    try {
      const app = window.app;
      if (app) {
        if (app.expenses && typeof app.expenses === 'object' && !Array.isArray(app.expenses)) {
          app.expenses[expId] = expRecord;
        } else if (Array.isArray(app.expenses)) {
          app.expenses.unshift(expRecord);
        } else if (app.state?.expenses && typeof app.state.expenses === 'object') {
          if (Array.isArray(app.state.expenses)) app.state.expenses.unshift(expRecord);
          else app.state.expenses[expId] = expRecord;
        }
        if (typeof app.saveLocal === 'function') app.saveLocal();
      }
    } catch {}
    toastSink(`✅ יתרה עודכנה ל-₪${Math.round(newAgorot / 100)} ונרשמה הוצאת השלמה של ₪${diffIls}`, 'ok');
  } else {
    toastSink(newAgorot <= 0 ? '✅ השובר נוצל במלואו וסומן כמומש' : `✅ יתרת השובר עודכנה ל-₪${Math.round(newAgorot / 100)}`, 'ok');
  }
  refreshVouchersFromCloud();
  return true;
}

export async function markVoucherRedeemed(voucher, { purgeImage = false } = {}) {
  const patch = { used: true, status: 'used', usedAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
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
  toastSink(purgeImage ? '✅ סומן כמומש והתמונה נמחקה' : '✅ השובר סומן כמומש', 'ok');
  refreshVouchersFromCloud();
}

export async function deleteVoucherCompletely(voucher, { keepCodeIndex = false, skipImageDelete = false } = {}) {
  const { edgeUrl, edgeToken } = getPulseConfig();
  const mediaId = voucher.imageId || voucher.id;
  const params = new URLSearchParams({ voucherId: voucher.id });
  if (voucher.storage?.originalKey) params.set('originalKey', voucher.storage.originalKey);
  if (!keepCodeIndex && voucher.code) params.set('code', voucher.code);
  if (voucher.batchId) params.set('batchId', voucher.batchId);
  if (voucher.batchTotal > 1) params.set('batchTotal', String(voucher.batchTotal));

  // Optimistic local removal so cancelled/deleted items vanish immediately from the list
  markPendingLocalDelete(voucher.id, 10000);
  if (window.app?.vouchersMap && window.app.vouchersMap[voucher.id]) {
    delete window.app.vouchersMap[voucher.id];
    try { localStorage.setItem('ra_v68_vouchers', JSON.stringify(window.app.vouchersMap)); } catch {}
    try { window.app.renderMainPreservingFocus?.(); } catch {}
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
  refreshVouchersFromCloud();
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

export async function refreshVouchersFromCloud() {
  try {
    const [vMap, stats] = await Promise.all([
      rtdbFetch('vouchers', 'GET').catch(() => null),
      rtdbFetch('_snapshots/kv_storage_stats', 'GET').catch(() => null)
    ]);
    if (vMap && typeof vMap === 'object') {
      const nowMs = Date.now();
      const app = window.app;
      // If user clicked native Undo, app.vouchersMap[id] was restored — clear its pending-delete shield!
      if (app && app.vouchersMap) {
        for (const pid of Array.from(pendingDeletedIds.keys())) {
          if (app.vouchersMap[pid]) pendingDeletedIds.delete(pid);
        }
      }

      const list = Object.entries(vMap)
        .filter(([k, v]) => v && typeof v === 'object' && !isPendingDeleted(v.id || k, nowMs))
        .map(([k, v]) => ({ ...v, id: v.id || k }))
        .sort((a, b) => (b.createdAtMs || Date.parse(b.createdAt || 0) || 0) - (a.createdAtMs || Date.parse(a.createdAt || 0) || 0));
      voucherState.vouchers = list;
      imageStore.prefetchActive(list);

      // Keep native Pulse Duo app.vouchersMap in 100% sync (including v7.9 fields!)
      if (app && app.vouchersMap && typeof app.vouchersMap === 'object') {
        let changed = false;
        const nextIds = new Set(list.map((v) => v.id));
        for (const k of Object.keys(app.vouchersMap)) {
          if (!nextIds.has(k)) { delete app.vouchersMap[k]; changed = true; }
        }
        for (const v of list) {
          const prev = app.vouchersMap[v.id];
          if (!prev || prev.updatedAt !== v.updatedAt || prev.status !== v.status || prev.amountAgorot !== v.amountAgorot || prev.used !== v.used) {
            app.vouchersMap[v.id] = { ...(prev || {}), ...v };
            changed = true;
          }
        }
        if (changed) {
          try { localStorage.setItem('ra_v68_vouchers', JSON.stringify(app.vouchersMap)); } catch {}
          if (app.tab === 'vouchers' || app.tab === 'hub') {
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
    const hasQueued = voucherState.vouchers.some((v) => v.status === 'queued');

    // Poll every 2.5s when processing, or every 12s while server Cron queue drains a large batch
    const desiredInterval = hasProcessing ? 2500 : (hasQueued ? 12000 : 0);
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
