// Pulse Duo v8.9.1 — Two-Device Duplicate Tombstone & Partial-Dup Signal Handler (P0-2 Hardened)
import { getPulseConfig, rtdbFetch, triggerHaptic } from './config.js';
import { imageStore } from './media-pipeline.js';

let voucherOpener = null;
const seenDupTombstoneIds = new Set();
const seenPartialDupIds = new Set();

export function setVoucherOpener(fn) {
  voucherOpener = typeof fn === 'function' ? fn : null;
}

export function openVoucherByIdSafe(id) {
  if (!id) return;
  if (voucherOpener) {
    try { voucherOpener(id); return; } catch {}
  }
  try { window.PulseV78Vouchers?.openUnifiedVoucher?.(id); } catch {}
}

export function handleIncomingDuplicateSignals(rawEntries = [], nowMs = Date.now(), {
  toastSink = () => {},
  pendingDeletedIds = null,
  scheduleLocalVouchersPersist = () => {}
} = {}) {
  const { activeUser } = getPulseConfig();
  const cleanEntries = [];

  for (const [k, v] of rawEntries) {
    if (!v || typeof v !== 'object') continue;
    const id = v.id || k;
    const uploader = String(v.createdBy || '').trim().toLowerCase();
    const isMyUpload = !uploader || uploader === activeUser;

    if (v.status === 'duplicate_deleted') {
      if (isMyUpload && !seenDupTombstoneIds.has(id)) {
        seenDupTombstoneIds.add(id);
        const delTs = Number(v.deletedAtMs) || Date.parse(v.updatedAt || 0) || nowMs;
        if ((nowMs - delTs) < 120_000) {
          const label = String(v.duplicateMerchant || v.merchant || 'שובר').trim();
          const codeStr = String(v.duplicateCode || v.code || '').trim();
          const usedNote = v.existingUsed ? ' (כבר מומש בעבר)' : '';
          toastSink(
            `♻️ שובר כפול (${label}${codeStr ? ` • ${codeStr}` : ''}) כבר קיים בארנק${usedNote} — הכפילות הוסרה`,
            'info',
            v.existingId ? { label: 'פתח קיים', onClick: () => openVoucherByIdSafe(v.existingId) } : null
          );
          triggerHaptic('tap');
        }
        if (pendingDeletedIds) pendingDeletedIds.set(id, nowMs + 15_000);
        if (window.app?.vouchersMap && window.app.vouchersMap[id]) {
          delete window.app.vouchersMap[id];
          scheduleLocalVouchersPersist();
        }
        rtdbFetch(`vouchers/${encodeURIComponent(id)}`, 'DELETE').catch(() => {});
        imageStore.evict(id).catch(() => {});
      }
      continue;
    }

    const dupSkipped = Math.max(0, Number(v.duplicatesSkippedCount || v.aiMeta?.duplicatesSkippedCount) || 0);
    if (isMyUpload && dupSkipped > 0 && !seenPartialDupIds.has(id) && (v.status === 'ready' || v.status === 'needs_review')) {
      seenPartialDupIds.add(id);
      const updTs = Date.parse(v.updatedAt || 0) || 0;
      if (updTs > 0 && (nowMs - updTs) < 90_000) {
        const label = String(v.merchant || v.title || 'שובר').trim();
        toastSink(
          `✅ נשמר (${label}) • ♻️ ${dupSkipped === 1 ? 'כפול 1 הוסר אוטומטית' : `${dupSkipped} כפולים הוסרו אוטומטית`}`,
          'ok'
        );
      }
    }

    cleanEntries.push([k, v]);
  }

  return cleanEntries;
}
