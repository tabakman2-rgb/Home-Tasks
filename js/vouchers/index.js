// Pulse Duo v7.9.1 — Modular Client Entry Point (<script type="module" src="./js/vouchers/index.js"></script>)
import { imageStore } from './media-pipeline.js';
import {
  voucherState, setToastSink, subscribeState, syncAppIconBadge,
  enqueueFiles, enqueueText, retryVoucherScan,
  refreshStorageStats, refreshVouchersFromCloud
} from './queue-service.js';
import {
  showToast, acquireWakeLock, isCheckoutModalOpen,
  openSmartScannerSheet, openCheckoutModal, openReviewModal,
  updateOpenScannerSheetInPlace, renderV78Tray
} from './ui-modals.js';

if (!window.__PULSE_V78_VOUCHERS_LOADED__) {
  window.__PULSE_V78_VOUCHERS_LOADED__ = true;
  setToastSink(showToast);

  subscribeState(() => {
    renderV78Tray();
    updateOpenScannerSheetInPlace();
  });

  async function openVoucherById(voucherId, wantReview = false) {
    await refreshVouchersFromCloud();
    const target = voucherState.vouchers.find((v) => v.id === voucherId);
    if (!target) { openSmartScannerSheet(); return; }
    if (wantReview || target.status === 'needs_review') openReviewModal(target);
    else openCheckoutModal(target);
  }

  async function handleUrlDeepLinks() {
    const params = new URLSearchParams(window.location.search);
    const retryId = params.get('retryVoucher');
    const voucherId = params.get('voucherId');
    const wantReview = params.get('review') === '1';
    const openScanner = params.get('openScanner') === '1';

    if (retryId) {
      params.delete('retryVoucher');
      window.history.replaceState({}, '', `${window.location.pathname}${params.toString() ? `?${params}` : ''}${window.location.hash}`);
      await retryVoucherScan(retryId);
      return;
    }
    if (openScanner) {
      params.delete('openScanner');
      window.history.replaceState({}, '', `${window.location.pathname}${params.toString() ? `?${params}` : ''}${window.location.hash}`);
      openSmartScannerSheet();
      return;
    }
    if (voucherId) {
      await openVoucherById(voucherId, wantReview);
    }
  }

  function bindServiceWorkerMessageBridge() {
    if (!('serviceWorker' in navigator)) return;
    navigator.serviceWorker.addEventListener('message', async (event) => {
      const msg = event.data;
      if (!msg) return;

      if (msg.type === 'PULSE_VOUCHER_NAVIGATE') {
        const d = msg.data || {};
        if (d.status === 'failed' && d.jobId) await retryVoucherScan(d.jobId);
        else if (d.jobId) await openVoucherById(d.jobId, d.status === 'needs_review' || d.status === 'balance_update');
        else openSmartScannerSheet();
        return;
      }

      if (msg.type === 'PULSE_VOUCHER_PUSH') {
        const p = msg.payload || {};
        const d = p.data || {};
        refreshVouchersFromCloud();

        if (d.batchId) {
          showToast(`${p.title || 'סריקת האצווה הושלמה'} — ${p.body || ''}`, d.status === 'needs_review' ? 'info' : 'ok', {
            label: '📂 פתח רשימה',
            onClick: () => openSmartScannerSheet()
          });
        } else if (d.status === 'failed' && d.jobId) {
          showToast(p.body || 'פענוח השובר נכשל', 'error', {
            label: '🔄 נסה שוב',
            onClick: () => retryVoucherScan(d.jobId)
          });
        } else if ((d.status === 'needs_review' || d.status === 'balance_update') && d.jobId) {
          showToast(`${p.title || 'שובר לאימות'} — ${p.body || ''}`, 'info', {
            label: '✏️ בדוק',
            onClick: () => openVoucherById(d.jobId, true)
          });
        } else if (d.jobId) {
          showToast(`${p.title || 'שובר מוכן'} — ${p.body || ''}`, 'ok', {
            label: '👁️ פתח',
            onClick: () => openVoucherById(d.jobId, false)
          });
        }
      }
    });
  }

  function bindVisibilityAndTabHooks() {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        refreshVouchersFromCloud();
        if (isCheckoutModalOpen()) acquireWakeLock();
      }
    });
    window.addEventListener('hashchange', renderV78Tray);
    window.addEventListener('popstate', renderV78Tray);
  }

  window.PulseV78Vouchers = {
    version: '7.9.1',
    enqueueFiles,
    enqueueText,
    retryVoucherScan,
    openSmartScannerSheet,
    openCheckoutModal,
    openReviewModal,
    refreshStorageStats,
    refreshVouchersFromCloud,
    syncAppIconBadge,
    getDisplayImageUrl: (mediaId, createdAtMs) => imageStore.getUrl(mediaId, createdAtMs)
  };

  function boot() {
    renderV78Tray();
    bindServiceWorkerMessageBridge();
    bindVisibilityAndTabHooks();
    refreshVouchersFromCloud();
    handleUrlDeepLinks();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true });
  else boot();
}
