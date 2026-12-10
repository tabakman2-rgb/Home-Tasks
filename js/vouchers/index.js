// Pulse Duo v7.9.3 — Unified Native Vouchers Runtime + Safe Version Sync + Cold-Start Deep Links
import { APP_VERSION, ZOMBIE_TIMEOUT_MS } from './config.js';
import { imageStore } from './media-pipeline.js';
import {
  voucherState, setToastSink, subscribeState, syncAppIconBadge,
  enqueueFiles, enqueueText, retryVoucherScan, deleteVoucherCompletely,
  markPendingLocalDelete, clearPendingLocalDelete,
  refreshStorageStats, refreshVouchersFromCloud
} from './queue-service.js';
import {
  showToast, acquireWakeLock, isCheckoutModalOpen,
  triggerNativeFilePicker, navigateToVouchersTab, openSmartScannerSheet,
  openCheckoutModal, openReviewModal, renderV78Tray
} from './ui-modals.js';

if (!window.__PULSE_V79_VOUCHERS_LOADED__) {
  window.__PULSE_V79_VOUCHERS_LOADED__ = true;
  window.PULSE_APP_VERSION = APP_VERSION;
  setToastSink(showToast);

  // Fix #2: Stateless test regex (NO /g flag!) + separate replace regex; never rewrites Edge/Worker server versions
  const STALE_VER_TEST_RE = /\bv(?:6\.\d+\.\d+|7\.[0-8]\.\d+|7\.9\.[0-2])\b/;
  const STALE_VER_REPLACE_RE = /\bv(?:6\.\d+\.\d+|7\.[0-8]\.\d+|7\.9\.[0-2])\b/g;
  const EDGE_VER_CONTEXT_RE = /(?:edge|worker|cloudflare|שרת)[^\n<]{0,20}\bv7\.\d+\.\d+\b/i;

  function safeReplaceAppVersionText(txt = '') {
    if (!txt || !STALE_VER_TEST_RE.test(txt)) return txt;
    if (EDGE_VER_CONTEXT_RE.test(txt)) return txt;
    return txt.replace(STALE_VER_REPLACE_RE, `v${APP_VERSION}`);
  }

  // Safely rewrite only text segments OUTSIDE HTML tags, preserving attributes & Edge Worker version labels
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

    // Fix #11: Use ZOMBIE_TIMEOUT_MS from config.js
    const now = Date.now();
    const ageMs = now - (target.createdAtMs || Date.parse(target.updatedAt || 0) || now);
    const isZombie = target.status === 'processing' && ageMs > ZOMBIE_TIMEOUT_MS;

    if (target.status === 'failed' || isZombie) {
      await retryVoucherScan(target.id);
      return;
    }
    if (opts.wantReview || target.status === 'needs_review' || target.duplicateMatch) {
      openReviewModal(target);
      return;
    }
    if (target.status === 'queued' || target.status === 'processing') {
      showToast('⏳ השובר מעובד ברקע במקסימום דיוק — תקבל התראה בסיום', 'info', {
        label: '✏️ פרטים',
        onClick: () => openReviewModal(target)
      });
      return;
    }
    openCheckoutModal(target, { openPartial: Boolean(opts.openPartial) });
  }

  // Intercept native Pulse Duo voucher clicks cleanly in capture phase so there is ONE unified experience!
  function bindNativeActionInterceptors() {
    document.addEventListener('click', (e) => {
      const btn = e.target?.closest?.('[data-act]');
      if (!btn) return;
      const act = btn.dataset.act || '';

      // 1. Tapping any voucher row (Vouchers Tab or Hub Peek popup) -> Unified Checkout 2.0 / Review / Retry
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

      // 2. Tapping Balance button on a voucher -> Checkout 2.0 Partial Redemption + Expense Bridge
      if (act === 'v681-open-balance') {
        const id = btn.dataset.id || window.app?.activeVoucherId;
        if (!id) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        openUnifiedVoucher(id, { openPartial: true });
        return;
      }

      // 3. Tapping legacy Batch Vouchers button -> direct v7.9.3 multi-file picker (zero old modal!)
      if (/batch.*voucher|voucher.*batch/i.test(act)) {
        e.preventDefault();
        e.stopImmediatePropagation();
        triggerNativeFilePicker();
        return;
      }

      // 4. Native Delete Voucher -> shield from polling resurrection during 7.5s Undo window, then purge KV image + index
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

    const cleanParams = (...keys) => {
      for (const k of keys) params.delete(k);
      const qs = params.toString();
      window.history.replaceState({}, '', `${window.location.pathname}${qs ? `?${qs}` : ''}${window.location.hash}`);
    };

    if (retryId) {
      cleanParams('retryVoucher');
      navigateToVouchersTab();
      await retryVoucherScan(retryId);
      return;
    }
    if (openScanner) {
      cleanParams('openScanner');
      navigateToVouchersTab();
      return;
    }
    if (voucherId) {
      // Fix #4: Always clean voucherId & review so future reloads don't keep reopening the same voucher!
      cleanParams('voucherId', 'review');
      navigateToVouchersTab();
      await openUnifiedVoucher(voucherId, { wantReview });
    }
  }

  // Hook window.app render lifecycle once v65-boot finishes (zero polling overhead after hook)
  let appHooked = false;
  function tryHookPulseDuoApp(attempt = 0) {
    if (appHooked) return;
    const app = window.app;
    if (!app) {
      if (attempt < 40) {
        setTimeout(() => tryHookPulseDuoApp(attempt + 1), 100);
      } else {
        // Fallback if window.app took longer than 4s
        handleUrlDeepLinksOnce();
      }
      return;
    }
    appHooked = true;
    const Proto = Object.getPrototypeOf(app);

    if (typeof Proto.buildToolsSheet === 'function' && !Proto._v793ToolsWrapped) {
      Proto._v793ToolsWrapped = true;
      const origTools = Proto.buildToolsSheet;
      Proto.buildToolsSheet = function (...args) {
        let html = origTools.apply(this, args);
        if (typeof html === 'string') {
          html = safeReplaceAppVersionInHtml(html);
        }
        return html;
      };
    }

    if (typeof Proto.renderHeader === 'function' && !Proto._v793HeaderWrapped) {
      Proto._v793HeaderWrapped = true;
      const origHdr = Proto.renderHeader;
      Proto.renderHeader = function (...args) {
        const out = origHdr.apply(this, args);
        syncAppVersionEverywhere();
        return out;
      };
    }

    if (typeof Proto.renderMain === 'function' && !Proto._v793MainWrapped) {
      Proto._v793MainWrapped = true;
      const origMain = Proto.renderMain;
      Proto.renderMain = function (...args) {
        const out = origMain.apply(this, args);
        renderV78Tray();
        return out;
      };
    }

    if (typeof Proto.renderSheet === 'function' && !Proto._v793SheetWrapped) {
      Proto._v793SheetWrapped = true;
      const origSheet = Proto.renderSheet;
      Proto.renderSheet = function (...args) {
        const out = origSheet.apply(this, args);
        syncAppVersionEverywhere();
        renderV78Tray();
        return out;
      };
    }

    if (typeof Proto.applyCloudStreamDelta === 'function' && !Proto._v793SseWrapped) {
      Proto._v793SseWrapped = true;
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

    syncAppVersionEverywhere();
    renderV78Tray();
    // Fix #4: Process Cold-Start Push Deep Links now that window.app is ready!
    handleUrlDeepLinksOnce();
  }

  subscribeState(() => {
    renderV78Tray();
  });

  function bindServiceWorkerMessageBridge() {
    if (!('serviceWorker' in navigator)) return;
    navigator.serviceWorker.addEventListener('message', async (event) => {
      const msg = event.data;
      if (!msg) return;

      if (msg.type === 'PULSE_VOUCHER_NAVIGATE') {
        const d = msg.data || {};
        navigateToVouchersTab();
        if (d.status === 'failed' && d.jobId) await retryVoucherScan(d.jobId);
        else if (d.jobId) await openUnifiedVoucher(d.jobId, { wantReview: d.status === 'needs_review' || d.status === 'balance_update' });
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
        } else if (d.status === 'failed' && d.jobId) {
          showToast(p.body || 'פענוח השובר נכשל', 'error', {
            label: '🔄 נסה שוב',
            onClick: () => retryVoucherScan(d.jobId)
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
      }
    });
    window.addEventListener('hashchange', renderV78Tray);
    window.addEventListener('popstate', renderV78Tray);

    if (typeof MutationObserver !== 'undefined') {
      let timer = null;
      const obs = new MutationObserver(() => {
        if (timer) return;
        timer = setTimeout(() => {
          timer = null;
          syncAppVersionEverywhere();
          renderV78Tray();
        }, 70);
      });
      for (const id of ['main-root', 'header-root', 'sheet-root']) {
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
    triggerNativeFilePicker,
    navigateToVouchersTab,
    openSmartScannerSheet,
    openCheckoutModal,
    openReviewModal,
    openUnifiedVoucher,
    refreshStorageStats,
    refreshVouchersFromCloud,
    syncAppIconBadge,
    getDisplayImageUrl: (mediaId, createdAtMs) => imageStore.getUrl(mediaId, createdAtMs)
  };

  function boot() {
    bindNativeActionInterceptors();
    bindServiceWorkerMessageBridge();
    bindObserversAndLifecycle();
    tryHookPulseDuoApp(0);
    syncAppVersionEverywhere();
    renderV78Tray();
    refreshVouchersFromCloud();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true });
  else boot();
}
