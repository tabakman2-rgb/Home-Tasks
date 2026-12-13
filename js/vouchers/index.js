// Pulse Duo v8.1.12 — Pulse Wallet 3.0 Full Native Takeover + Safe Version Sync + Deep Links
import { APP_VERSION, isVoucherTrulyActionable } from './config.js';
import { imageStore } from './media-pipeline.js';
import {
  voucherState, setToastSink, subscribeState, syncAppIconBadge,
  enqueueFiles, enqueueText, retryVoucherScan, drainQueueNow, cancelAllVoucherProcessing, flushLocalVouchersPersist, deleteVoucherCompletely,
  markPendingLocalDelete, clearPendingLocalDelete, isPendingLocalDelete,
  syncFromAppVouchersMap, refreshStorageStats, refreshVouchersFromCloud
} from './queue-service.js';
import {
  showToast, acquireWakeLock, isCheckoutModalOpen,
  openCheckoutModal, openQuickInfoModal, openMultiPayModal, openReviewModal, openCreateManualModal
} from './ui-modals.js';
import {
  triggerNativeFilePicker, navigateToVouchersTab, openSmartScannerSheet,
  setWalletFilter, renderWalletTab, renderWalletOrHub, getWalletViewDiag
} from './wallet-view.js';

if (!window.__PULSE_V80_WALLET_LOADED__) {
  window.__PULSE_V80_WALLET_LOADED__ = true;
  window.__PULSE_V79_VOUCHERS_LOADED__ = true;
  window.PULSE_APP_VERSION = APP_VERSION;
  setToastSink(showToast);

  const STALE_VER_TEST_RE = /\bv(?:6\.\d+\.\d+|7\.\d+\.\d+|8\.[01]\.\d+)\b/;
  const STALE_VER_REPLACE_RE = /\bv(?:6\.\d+\.\d+|7\.\d+\.\d+|8\.[01]\.\d+)\b/g;
  const EDGE_VER_CONTEXT_RE = /(?:edge|worker|cloudflare|שרת)[^\n<]{0,20}\bv(?:7|8)\.\d+\.\d+\b/i;

  function safeReplaceAppVersionText(txt = '') {
    if (!txt || !STALE_VER_TEST_RE.test(txt)) return txt;
    if (EDGE_VER_CONTEXT_RE.test(txt)) return txt;
    return txt.replace(STALE_VER_REPLACE_RE, `v${APP_VERSION}`);
  }

  function safeReplaceAppVersionInHtml(html = '') {
    if (!html || !STALE_VER_TEST_RE.test(html)) return html;
    return html.replace(/(>[^<]+<)/g, (seg) => safeReplaceAppVersionText(seg));
  }

  function patchVersionTextInElement(root) {
    if (!root) return;
    try {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      let node;
      while ((node = walker.nextNode())) {
        const txt = node.nodeValue || '';
        const next = safeReplaceAppVersionText(txt);
        if (next !== txt) node.nodeValue = next;
      }
    } catch {}
  }

  function syncAppVersionEverywhere() {
    const targetTitle = `Pulse Duo ⚡ רונן ועדי v${APP_VERSION}`;
    if (document.title !== targetTitle) document.title = targetTitle;
    patchVersionTextInElement(document.getElementById('header-root'));
    patchVersionTextInElement(document.getElementById('sheet-root'));
  }

  let isUpdatingDom = false;
  function safeSyncWalletUI() {
    if (isUpdatingDom) return;
    isUpdatingDom = true;
    try {
      syncAppVersionEverywhere();
      renderWalletOrHub();
    } finally {
      setTimeout(() => { isUpdatingDom = false; }, 0);
    }
  }

  function findEnrichedVoucher(id) {
    if (!id) return null;
    const fromCloud = voucherState.vouchers.find((v) => v.id === id);
    const fromApp = window.app?.vouchersMap?.[id] || null;
    if (fromCloud && fromApp) return { ...fromApp, ...fromCloud };
    return fromCloud || fromApp || null;
  }

  async function openUnifiedVoucher(voucherId, opts = {}) {
    let target = findEnrichedVoucher(voucherId);
    if (!target) {
      await refreshVouchersFromCloud();
      target = findEnrichedVoucher(voucherId);
    }
    if (!target) {
      navigateToVouchersTab();
      return;
    }
    if (
      opts.wantReview ||
      target.status === 'queued' ||
      target.status === 'processing' ||
      isVoucherTrulyActionable(target)
    ) {
      openReviewModal(target);
      return;
    }
    openCheckoutModal(target, { openPartial: Boolean(opts.openPartial) });
  }

  function bindNativeActionInterceptors() {
    document.addEventListener('click', (e) => {
      const btn = e.target?.closest?.('[data-act]');
      if (!btn) return;
      const act = btn.dataset.act || '';

      if (act === 'v681-open-voucher' || act === 'v681-peek-open-voucher') {
        const id = btn.dataset.id;
        if (!id) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        if (window.app?.peekActive) {
          window.app.peekActive = false;
          try { window.app.renderPeek?.(); } catch {}
        }
        openUnifiedVoucher(id);
        return;
      }

      if (act === 'v681-open-balance') {
        const id = btn.dataset.id || window.app?.activeVoucherId;
        if (!id) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        openUnifiedVoucher(id, { openPartial: true });
        return;
      }

      if (/batch.*voucher|voucher.*batch/i.test(act)) {
        e.preventDefault();
        e.stopImmediatePropagation();
        triggerNativeFilePicker('batch');
        return;
      }

      if (act === 'v681-add-voucher' || act === 'open-add-voucher') {
        e.preventDefault();
        e.stopImmediatePropagation();
        openCreateManualModal();
        return;
      }

      if (act === 'v681-del-voucher') {
        const id = btn.dataset.id;
        const snapshot = findEnrichedVoucher(id);
        if (id) markPendingLocalDelete(id, 8800);
        if (snapshot && (snapshot.storage?.backend === 'kv' || snapshot.batchId)) {
          setTimeout(() => {
            if (!window.app?.vouchersMap?.[id]) {
              deleteVoucherCompletely(snapshot, { keepCodeIndex: false }).catch(() => {});
            } else {
              clearPendingLocalDelete(id);
            }
          }, 8200);
        }
      }
    }, true);
  }

  let deepLinksHandled = false;
  async function handleUrlDeepLinksOnce() {
    if (deepLinksHandled) return;
    deepLinksHandled = true;

    const params = new URLSearchParams(window.location.search);
    const retryId = params.get('retryVoucher');
    const voucherId = params.get('voucherId');
    const wantReview = params.get('review') === '1';
    const openScanner = params.get('openScanner') === '1';
    const filterParam = params.get('filter');
    const tabParam = params.get('tab');

    const cleanParams = (...keys) => {
      for (const k of keys) params.delete(k);
      const qs = params.toString();
      window.history.replaceState({}, '', `${window.location.pathname}${qs ? `?${qs}` : ''}${window.location.hash}`);
    };

    if (filterParam === 'expiring') {
      setWalletFilter('expiring');
      cleanParams('filter');
      if (tabParam === 'vouchers' || !voucherId) navigateToVouchersTab({ filter: 'expiring' });
    }

    if (retryId) {
      cleanParams('retryVoucher');
      navigateToVouchersTab();
      await openUnifiedVoucher(retryId, { wantReview: true });
      return;
    }
    if (openScanner) {
      cleanParams('openScanner');
      navigateToVouchersTab();
      return;
    }
    if (voucherId) {
      cleanParams('voucherId', 'review');
      navigateToVouchersTab();
      await openUnifiedVoucher(voucherId, { wantReview });
    }
  }

  // Cleanly take over Proto.renderMain when app.tab === 'vouchers' — ZERO legacy v6.8 DOM flickering!
  let appHooked = false;
  function tryHookPulseDuoApp(attempt = 0) {
    if (appHooked) return;
    const app = window.app;
    if (!app) {
      if (attempt < 50) setTimeout(() => tryHookPulseDuoApp(attempt + 1), 100);
      else handleUrlDeepLinksOnce();
      return;
    }
    appHooked = true;
    const Proto = Object.getPrototypeOf(app);

    if (typeof Proto.buildToolsSheet === 'function' && !Proto._v80ToolsWrapped) {
      Proto._v80ToolsWrapped = true;
      const origTools = Proto.buildToolsSheet;
      Proto.buildToolsSheet = function (...args) {
        let html = origTools.apply(this, args);
        if (typeof html === 'string') html = safeReplaceAppVersionInHtml(html);
        return html;
      };
    }

    if (typeof Proto.renderHeader === 'function' && !Proto._v80HeaderWrapped) {
      Proto._v80HeaderWrapped = true;
      const origHdr = Proto.renderHeader;
      Proto.renderHeader = function (...args) {
        const out = origHdr.apply(this, args);
        syncAppVersionEverywhere();
        return out;
      };
    }

    if (typeof Proto.renderMain === 'function' && !Proto._v80MainWrapped) {
      Proto._v80MainWrapped = true;
      const origMain = Proto.renderMain;
      Proto.renderMain = function (...args) {
        if (this.tab === 'vouchers') {
          this._v70LastTab = 'vouchers';
          this._v70LastShopMode = false;
          isUpdatingDom = true;
          try {
            syncAppVersionEverywhere();
            renderWalletTab();
          } finally {
            setTimeout(() => { isUpdatingDom = false; }, 0);
          }
          return;
        }
        const out = origMain.apply(this, args);
        safeSyncWalletUI();
        return out;
      };
    }

    if (typeof Proto.renderMainPreservingFocus === 'function' && !Proto._v80MorphWrapped) {
      Proto._v80MorphWrapped = true;
      const origMorph = Proto.renderMainPreservingFocus;
      Proto.renderMainPreservingFocus = function (...args) {
        if (this.tab === 'vouchers') {
          isUpdatingDom = true;
          try { renderWalletTab(); } finally { setTimeout(() => { isUpdatingDom = false; }, 0); }
          return;
        }
        const out = origMorph.apply(this, args);
        safeSyncWalletUI();
        return out;
      };
    }

    if (typeof Proto.hydrateFromCloudRoot === 'function' && !Proto._v80HydrateWrapped) {
      Proto._v80HydrateWrapped = true;
      const origHydrate = Proto.hydrateFromCloudRoot;
      Proto.hydrateFromCloudRoot = function (root, ...rest) {
        const out = origHydrate.call(this, root, ...rest);
        if (root && root.vouchers && typeof root.vouchers === 'object' && this.vouchersMap) {
          for (const [k, rawV] of Object.entries(root.vouchers)) {
            if (!rawV || typeof rawV !== 'object') continue;
            const id = rawV.id || k;
            if (isPendingLocalDelete(id)) {
              delete this.vouchersMap[id];
              continue;
            }
            if (this.vouchersMap[id]) {
              this.vouchersMap[id] = {
                ...this.vouchersMap[id],
                ...rawV,
                id,
                status: rawV.status || '',
                securityCode: rawV.securityCode || '',
                cardBox: Array.isArray(rawV.cardBox) ? rawV.cardBox : null,
                storage: rawV.storage || this.vouchersMap[id].storage || { hasDisplayImage: false },
                aiMeta: rawV.aiMeta || null,
                conflictFields: Array.isArray(rawV.conflictFields) ? rawV.conflictFields : [],
                missingFields: Array.isArray(rawV.missingFields) ? rawV.missingFields : [],
                duplicateMatch: rawV.duplicateMatch || null,
                errorReason: rawV.errorReason || null,
                queueAttempts: Number(rawV.queueAttempts) || 0,
                nextAttemptAtMs: Number(rawV.nextAttemptAtMs) || 0,
                queueReason: rawV.queueReason || '',
                needsReview: Boolean(rawV.needsReview),
                pinned: Boolean(rawV.pinned)
              };
            }
          }
        }
        syncFromAppVouchersMap(this.vouchersMap);
        safeSyncWalletUI();
        return out;
      };
    }

    if (typeof Proto.renderSheet === 'function' && !Proto._v80SheetWrapped) {
      Proto._v80SheetWrapped = true;
      const origSheet = Proto.renderSheet;
      Proto.renderSheet = function (...args) {
        const out = origSheet.apply(this, args);
        syncAppVersionEverywhere();
        return out;
      };
    }

    if (typeof Proto.applyCloudStreamDelta === 'function' && !Proto._v80SseWrapped) {
      Proto._v80SseWrapped = true;
      const origSse = Proto.applyCloudStreamDelta;
      let sseRefreshTimer = null;
      Proto.applyCloudStreamDelta = function (path, data, isPatch) {
        const out = origSse.call(this, path, data, isPatch);
        if (typeof path === 'string' && (path === '/' || path.startsWith('/vouchers'))) {
          if (sseRefreshTimer) clearTimeout(sseRefreshTimer);
          sseRefreshTimer = setTimeout(() => { sseRefreshTimer = null; refreshVouchersFromCloud(); }, 300);
        }
        return out;
      };
    }

    safeSyncWalletUI();
    handleUrlDeepLinksOnce();
  }

  subscribeState(() => {
    safeSyncWalletUI();
  });

  function bindServiceWorkerMessageBridge() {
    if (!('serviceWorker' in navigator)) return;
    navigator.serviceWorker.addEventListener('message', async (event) => {
      const msg = event.data;
      if (!msg) return;

      if (msg.type === 'PULSE_VOUCHER_NAVIGATE') {
        const d = msg.data || {};
        navigateToVouchersTab();
        if (d.jobId) {
          await openUnifiedVoucher(d.jobId, {
            wantReview: d.status === 'failed' || d.status === 'needs_review' || d.status === 'balance_update'
          });
        }
        return;
      }

      if (msg.type === 'PULSE_VOUCHER_PUSH') {
        const p = msg.payload || {};
        const d = p.data || {};
        refreshVouchersFromCloud();

        if (d.batchId) {
          showToast(`${p.title || 'סריקת האצווה הושלמה'} — ${p.body || ''}`, d.status === 'needs_review' ? 'info' : 'ok', {
            label: '📂 לשוברים',
            onClick: () => navigateToVouchersTab()
          });
        } else if (d.status === 'duplicate_deleted') {
          showToast(`${p.title || 'שובר כפול נמחק אוטומטית'} — ${p.body || ''}`, 'info', d.jobId ? {
            label: '👁️ פתח קיים',
            onClick: () => openUnifiedVoucher(d.jobId)
          } : null);
        } else if (d.status === 'failed' && d.jobId) {
          showToast(p.body || 'פענוח השובר נכשל — לחץ לצפייה והשלמה', 'error', {
            label: '👁️ צפה והשלם',
            onClick: () => openUnifiedVoucher(d.jobId, { wantReview: true })
          });
        } else if ((d.status === 'needs_review' || d.status === 'balance_update') && d.jobId) {
          showToast(`${p.title || 'שובר לאימות'} — ${p.body || ''}`, 'info', {
            label: '✏️ בדוק',
            onClick: () => openUnifiedVoucher(d.jobId, { wantReview: true })
          });
        } else if (d.jobId) {
          showToast(`${p.title || 'שובר מוכן'} — ${p.body || ''}`, 'ok', {
            label: '👁️ פתח',
            onClick: () => openUnifiedVoucher(d.jobId)
          });
        }
      }
    });
  }

  function bindObserversAndLifecycle() {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        refreshVouchersFromCloud();
        if (isCheckoutModalOpen()) acquireWakeLock();
      } else {
        flushLocalVouchersPersist();
      }
    });
    window.addEventListener('pagehide', flushLocalVouchersPersist);
    window.addEventListener('hashchange', safeSyncWalletUI);
    window.addEventListener('popstate', safeSyncWalletUI);

    if (typeof MutationObserver !== 'undefined') {
      let timer = null;
      const obs = new MutationObserver(() => {
        if (isUpdatingDom || timer || window.app?.tab === 'vouchers') return;
        timer = setTimeout(() => {
          timer = null;
          safeSyncWalletUI();
        }, 70);
      });
      const mainEl = document.getElementById('main-root');
      // v8.1.11 Fix #4: subtree:false avoids firing on every nested DOM edit in Tasks/Calendar/Shopping!
      if (mainEl) obs.observe(mainEl, { childList: true, subtree: false });
      for (const id of ['header-root', 'sheet-root']) {
        const el = document.getElementById(id);
        if (el) obs.observe(el, { childList: true, subtree: false });
      }
    }
  }

  window.PulseV78Vouchers = {
    version: APP_VERSION,
    enqueueFiles,
    enqueueText,
    retryVoucherScan,
    drainQueueNow,
    cancelAllVoucherProcessing,
    triggerNativeFilePicker,
    navigateToVouchersTab,
    openSmartScannerSheet,
    openCheckoutModal,
    openQuickInfoModal,
    openMultiPayModal,
    openReviewModal,
    openCreateManualModal,
    openUnifiedVoucher,
    refreshStorageStats,
    refreshVouchersFromCloud,
    syncAppIconBadge,
    getDisplayImageUrl: (mediaId, createdAtMs) => imageStore.getUrl(mediaId, createdAtMs)
  };

  window.__PULSE_DIAG__ = () => ({
    version: APP_VERSION,
    imageStore: imageStore.getDiagStats(),
    walletView: getWalletViewDiag(),
    queueLen: voucherState.queue.length,
    activeUploads: voucherState.activeUploads,
    vouchersCount: voucherState.vouchers.length,
    pollMs: voucherState._pollMs || 0
  });

  // v8.1.12 Fix #1 (Fallback if index.html inline head guard was bypassed):
  // Silence duplicate page-level AlertEngine task-deadline notifications (both window.Notification & SWRegistration.showNotification).
  function installLocalDeadlineNotificationSilencer() {
    if (typeof window === 'undefined') return;
    const LOCAL_DEADLINE_RE = /(?:דדליין|באיחור|משימ(?:ה|ות)|📅|⏰)/;
    try {
      if (typeof window.Notification === 'function' && !window.Notification.__pulseV812Silenced) {
        const NativeNotification = window.Notification;
        function FilteredNotification(title, options) {
          if (typeof title === 'string' && LOCAL_DEADLINE_RE.test(title)) {
            return { title, close() {}, addEventListener() {}, removeEventListener() {} };
          }
          return new NativeNotification(title, options);
        }
        FilteredNotification.prototype = NativeNotification.prototype;
        Object.defineProperty(FilteredNotification, 'permission', { get: () => NativeNotification.permission, configurable: true });
        if (typeof NativeNotification.requestPermission === 'function') {
          FilteredNotification.requestPermission = NativeNotification.requestPermission.bind(NativeNotification);
        }
        if ('maxActions' in NativeNotification) {
          Object.defineProperty(FilteredNotification, 'maxActions', { get: () => NativeNotification.maxActions, configurable: true });
        }
        FilteredNotification.__pulseV812Silenced = true;
        window.Notification = FilteredNotification;
      }
    } catch {}
    try {
      if (typeof ServiceWorkerRegistration !== 'undefined' && ServiceWorkerRegistration.prototype && typeof ServiceWorkerRegistration.prototype.showNotification === 'function' && !ServiceWorkerRegistration.prototype.showNotification.__pulseV812Silenced) {
        const origSwShow = ServiceWorkerRegistration.prototype.showNotification;
        const wrappedSwShow = function (title, options) {
          if (typeof title === 'string' && LOCAL_DEADLINE_RE.test(title)) return Promise.resolve();
          return origSwShow.call(this, title, options);
        };
        wrappedSwShow.__pulseV812Silenced = true;
        ServiceWorkerRegistration.prototype.showNotification = wrappedSwShow;
      }
    } catch {}
  }

  function boot() {
    installLocalDeadlineNotificationSilencer();
    bindNativeActionInterceptors();
    bindServiceWorkerMessageBridge();
    bindObserversAndLifecycle();
    tryHookPulseDuoApp(0);
    safeSyncWalletUI();
    refreshVouchersFromCloud();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true });
  else boot();
}
