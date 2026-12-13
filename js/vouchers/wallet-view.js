// Pulse Duo v8.1.14 — Pulse Wallet Pro (Smart 1536px Vision Compression, SHA-256 Zero-AI Dedup, Live Queue)
import {
  APP_VERSION, VOUCHER_CATEGORIES, getCategoryMeta, getBrandTheme,
  getCanonicalMerchantLabel, getCanonicalMerchantKey, getVoucherDisplayName, isVoucherZombie, isVoucherActive, isVoucherTrulyActionable,
  formatCardDisplay, getCleanCardNotes, isPlaceholderMerchant, formatIlsShort, formatBytesMB, escapeHtml, getExpiryStatus,
  todayLocalISO, getPulseConfig, saveEdgeOverrides, triggerHaptic
} from './config.js';
import { imageStore } from './media-pipeline.js';
import {
  voucherState, getActionableVouchers, enqueueFiles, enqueueText,
  toggleVoucherPin, retryVoucherScan, drainQueueNow, cancelAllVoucherProcessing, deleteVoucherCompletely, markVoucherRedeemed, restoreVoucherActive,
  bulkMarkRedeemed, bulkDeleteVouchers, purgeRedeemedImages,
  refreshStorageStats, refreshVouchersFromCloud,
  findExactDuplicateVouchers, cleanAllExactDuplicates
} from './queue-service.js';
import {
  injectModalStyles, showToast, bindAsyncButton, copyTextWithFeedback,
  openCheckoutModal, openQuickInfoModal, openMultiPayModal, openReviewModal, openCreateManualModal
} from './ui-modals.js';

const uiState = {
  viewMode: 'active',      // 'active' | 'grouped' | 'archive'
  filter: 'all',           // 'all' | 'expiring' | 'attention' | category id
  sortBy: 'expiry',        // 'expiry' | 'amount' | 'newest' | 'alpha'
  search: '',
  addMenuOpen: false,
  smsOpen: false,
  cfgOpen: false,
  insightsOpen: false,
  lastCardsSig: '',
  renderCount: 0,
  skippedCardRenders: 0,
  selectMode: false,
  bulkBusy: false,
  selectedIds: new Set(),
  groupOpenState: new Map()
};

const SORT_CYCLE = [
  { id: 'expiry', label: '⏳ תוקף קרוב' },
  { id: 'amount', label: '💰 סכום גבוה' },
  { id: 'newest', label: '🆕 חדשים תחילה' },
  { id: 'alpha',  label: '🔤 א-ב' }
];

export function setWalletFilter(filterName = 'all') {
  uiState.viewMode = 'active';
  uiState.filter = filterName || 'all';
}

let pendingPickerMode = 'instant4';

export function triggerNativeFilePicker(mode = 'instant4') {
  pendingPickerMode = (typeof mode === 'string' && mode === 'batch') ? 'batch' : 'instant4';
  let inp = document.getElementById('v80-hidden-file-input');
  if (!inp) {
    inp = document.createElement('input');
    inp.id = 'v80-hidden-file-input';
    inp.type = 'file';
    inp.accept = 'image/*,application/pdf';
    inp.multiple = true;
    inp.style.display = 'none';
    inp.addEventListener('change', (e) => {
      if (e.target.files?.length) {
        const cfg = getPulseConfig();
        if (!cfg.edgeToken) {
          uiState.cfgOpen = true;
          navigateToVouchersTab();
          showToast('⚙️ נדרש להגדיר פעם אחת את מפתח ה-Edge (PULSE_EDGE_TOKEN)', 'error');
        } else {
          const runMode = pendingPickerMode;
          Promise.allSettled(enqueueFiles(e.target.files, '', { mode: runMode, forceQueue: runMode === 'batch' }));
          if (runMode === 'instant4') {
            uiState.viewMode = 'active';
            uiState.filter = 'all';
            uiState.search = '';
            const searchInp = document.getElementById('v80-search-input');
            if (searchInp) searchInp.value = '';
            const clearBtn = document.getElementById('v80-search-clear');
            if (clearBtn) clearBtn.style.display = 'none';
            navigateToVouchersTab({ filter: 'all' });
            try { window.scrollTo({ top: 0, behavior: 'smooth' }); } catch { try { window.scrollTo(0, 0); } catch {} }
          }
        }
        e.target.value = '';
      }
    });
    document.body.appendChild(inp);
  }
  inp.value = '';
  inp.click();
}

export function navigateToVouchersTab(opts = {}) {
  if (opts.filter) setWalletFilter(opts.filter);
  const app = window.app;
  if (app && typeof app.renderMain === 'function') {
    app.userNavigated = true;
    app.sheet = null;
    app.peekActive = false;
    app.tab = 'vouchers';
    try { app.renderHeader?.(); } catch {}
    try { app.renderMain?.(); } catch {}
    try { app.renderNav?.(); } catch {}
    try { app.renderSheet?.(); } catch {}
    return true;
  }
  return false;
}

export function navigateBackToHub() {
  const app = window.app;
  if (app && typeof app.renderMain === 'function') {
    app.tab = 'hub';
    app.sheet = null;
    try { app.renderHeader?.(); } catch {}
    try { app.renderMain?.(); } catch {}
    try { app.renderNav?.(); } catch {}
    return true;
  }
  return false;
}

export function openSmartScannerSheet() {
  refreshVouchersFromCloud();
  if (!navigateToVouchersTab()) triggerNativeFilePicker();
}

function injectWalletStyles() {
  injectModalStyles();
  if (document.getElementById('v80-wallet-style')) return;
  const style = document.createElement('style');
  style.id = 'v80-wallet-style';
  style.textContent = `
    #v80-wallet-root {
      direction: rtl;
      width: 100%;
      max-width: 100%;
      min-width: 0;
      box-sizing: border-box;
      overflow-x: clip;
      padding: 6px 0 calc(104px + env(safe-area-inset-bottom));
      margin: 0;
      font-family: 'Heebo', -apple-system, BlinkMacSystemFont, sans-serif;
      position: relative;
    }
    #v80-wallet-root > * {
      max-width: 100%;
      min-width: 0;
      box-sizing: border-box;
    }
    #v80-wallet-root.drag-over::after {
      content: '📥 שחרר כאן תמונות או PDF לסריקה חכמה ברקע';
      position: fixed; inset: 16px; z-index: 99980;
      border-radius: 26px;
      border: 3px dashed #818cf8;
      background: rgba(15, 23, 42, 0.88);
      color: #ffffff;
      display: flex; align-items: center; justify-content: center;
      font-size: 20px; font-weight: 900; text-align: center; padding: 24px;
      backdrop-filter: blur(8px);
      pointer-events: none;
    }

    /* 1. Glassmorphic Wallet Hero */
    .v80-hero {
      position: relative;
      overflow: hidden;
      border-radius: 22px;
      padding: 12px 14px 12px;
      background: linear-gradient(135deg, rgba(67, 56, 202, 0.96) 0%, rgba(109, 40, 217, 0.94) 55%, rgba(15, 118, 110, 0.92) 100%);
      color: #ffffff;
      box-shadow: 0 10px 26px rgba(30, 27, 75, 0.26);
      border: 1px solid rgba(255, 255, 255, 0.22);
      margin-bottom: 10px;
    }
    .v819-hero-row {
      display: flex; flex-direction: column; align-items: stretch; gap: 11px;
      position: relative; z-index: 1;
    }
    .v819-hero-actions {
      display: flex; align-items: stretch; gap: 7px; width: 100%;
    }
    .v819-scan-primary {
      border: 0; border-radius: 13px; padding: 10px 14px; min-height: 40px;
      background: #ffffff; color: #312e81;
      font-size: 13.5px; font-weight: 900; font-family: inherit;
      cursor: pointer; display: inline-flex; align-items: center; gap: 5px;
      box-shadow: 0 4px 14px rgba(0, 0, 0, 0.18); white-space: nowrap;
      transition: transform 0.12s ease;
    }
    .v819-scan-primary:active { transform: scale(0.96); }
    .v819-more-btn {
      width: 44px; height: 44px; border-radius: 14px; flex-shrink: 0;
      border: 1px solid rgba(255, 255, 255, 0.32);
      background: rgba(255, 255, 255, 0.18); color: #ffffff;
      font-size: 20px; font-weight: 900; line-height: 1; letter-spacing: 0.04em;
      cursor: pointer; display: inline-flex; align-items: center; justify-content: center;
      backdrop-filter: blur(8px); transition: background 0.15s ease;
    }
    .v819-more-btn.active { background: rgba(255, 255, 255, 0.36); }
    .v819-quick-add-bar {
      display: flex; gap: 7px; margin-top: 9px; padding-top: 9px;
      border-top: 1px solid rgba(255, 255, 255, 0.18);
      position: relative; z-index: 1;
    }
    .v819-quick-add-btn {
      flex: 1; border: 1px solid rgba(255, 255, 255, 0.28); border-radius: 12px;
      padding: 9px 10px; min-height: 38px; background: rgba(255, 255, 255, 0.16); color: #ffffff;
      font-size: 12.5px; font-weight: 800; font-family: inherit;
      cursor: pointer; display: inline-flex; align-items: center; justify-content: center; gap: 5px;
    }
    .v819-quick-add-btn:active { background: rgba(255, 255, 255, 0.30); }
    .v819-exp-inline {
      display: inline-flex; align-items: center; gap: 3px;
      margin-right: 4px; padding: 1.5px 7px; border-radius: 999px;
      border: 1px solid rgba(253, 164, 175, 0.65);
      background: rgba(244, 63, 94, 0.32); color: #ffe4e6;
      font-size: 11px; font-weight: 800; font-family: inherit; cursor: pointer;
    }
    .v819-search-tools {
      display: flex; align-items: center; gap: 4px; flex-shrink: 0;
    }
    .v819-inline-ico-btn {
      height: 34px; padding: 0 9px; border-radius: 10px;
      border: 1px solid rgba(148, 163, 184, 0.30);
      background: rgba(148, 163, 184, 0.14); color: inherit;
      font-size: 12px; font-weight: 800; font-family: inherit;
      cursor: pointer; display: inline-flex; align-items: center; gap: 3px; white-space: nowrap;
    }
    .v819-inline-ico-btn.active {
      background: #4f46e5; color: #ffffff; border-color: #4f46e5;
    }
    .v819-attn-strip {
      width: 100%; border: 0; border-radius: 12px; padding: 9px 12px; min-height: 38px;
      background: rgba(245, 158, 11, 0.16); color: #92400e;
      font-size: 12.5px; font-weight: 800; font-family: inherit;
      display: flex; align-items: center; justify-content: space-between;
      cursor: pointer; text-align: right;
    }
    html.dark .v819-attn-strip { background: rgba(245, 158, 11, 0.24); color: #fde68a; }
    .v80-hero::before {
      content: '';
      position: absolute; top: -55px; left: -45px;
      width: 190px; height: 190px; border-radius: 50%;
      background: radial-gradient(circle, rgba(255, 255, 255, 0.22), transparent 68%);
      pointer-events: none;
    }
    .v80-hero-top {
      display: flex; align-items: center; justify-content: space-between; gap: 6px;
      margin-bottom: 8px; position: relative; z-index: 1;
    }
    .v80-hero-top-tools { display: flex; align-items: center; gap: 5px; }
    .v80-hero-nav-btn {
      background: rgba(255, 255, 255, 0.16);
      border: 1px solid rgba(255, 255, 255, 0.24);
      color: #fff; border-radius: 999px;
      padding: 6px 10px; font-size: 12px; font-weight: 800;
      cursor: pointer; backdrop-filter: blur(8px);
      transition: background 0.15s ease;
    }
    .v80-hero-nav-btn.active { background: rgba(255, 255, 255, 0.34); }
    .v80-hero-nav-btn.spinning { animation: v81Spin 0.7s linear infinite; }
    @keyframes v81Spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
    .v80-hero-eyebrow { font-size: 12.5px; font-weight: 900; opacity: 0.94; }
    .v80-hero-metrics {
      display: flex; align-items: flex-end; justify-content: space-between; gap: 10px;
      margin-bottom: 14px; position: relative; z-index: 1;
    }
    .v80-hero-total { font-size: clamp(28px, 8.5vw, 36px); font-weight: 900; line-height: 1; letter-spacing: -0.02em; }
    .v80-hero-sub { font-size: 12.5px; font-weight: 700; opacity: 0.9; margin-top: 4px; }
    .v80-hero-pills { display: flex; flex-direction: column; align-items: flex-end; gap: 5px; }
    .v80-hero-alert-pill {
      background: rgba(251, 191, 36, 0.24);
      border: 1px solid rgba(253, 224, 71, 0.55);
      color: #fef9c3; border-radius: 999px;
      padding: 4px 10px; font-size: 11.5px; font-weight: 800; cursor: pointer;
    }
    .v80-hero-alert-pill.urgent {
      background: rgba(244, 63, 94, 0.32); border-color: rgba(253, 164, 175, 0.65); color: #ffe4e6;
    }

    /* Unified 3-Button Command Dock inside Hero */
    .v80-cmd-dock {
      display: grid; grid-template-columns: minmax(0, 1.55fr) minmax(0, 0.9fr) minmax(0, 0.9fr); gap: 7px; width: 100%; box-sizing: border-box;
      position: relative; z-index: 1;
    }
    .v80-cmd-btn {
      border: 0; border-radius: 14px; padding: 10px 8px; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
      font-size: 12.5px; font-weight: 900; cursor: pointer; font-family: inherit;
      display: inline-flex; align-items: center; justify-content: center; gap: 5px;
      transition: transform 0.12s ease;
    }
    .v80-cmd-btn:active { transform: scale(0.97); }
    .v80-cmd-btn.scan { background: #ffffff; color: #312e81; box-shadow: 0 6px 18px rgba(0, 0, 0, 0.18); }
    .v80-cmd-btn.ghost {
      background: rgba(255, 255, 255, 0.17); color: #ffffff;
      border: 1px solid rgba(255, 255, 255, 0.26); backdrop-filter: blur(8px);
    }
    .v80-cmd-btn.ghost.active { background: rgba(255, 255, 255, 0.34); }

    /* Expandable SMS, KV & Insights Drawers */
    .v80-drawer {
      background: rgba(255, 255, 255, 0.94); color: #0f172a;
      border: 1px solid rgba(255, 255, 255, 0.82);
      border-radius: 20px; padding: 14px; margin-bottom: 12px;
      box-shadow: 0 8px 24px rgba(15, 23, 42, 0.12);
      backdrop-filter: blur(14px); -webkit-backdrop-filter: blur(14px);
    }
    html.dark .v80-drawer {
      background: rgba(15, 23, 42, 0.92); color: #f8fafc;
      border-color: rgba(148, 163, 184, 0.22);
    }
    .v81-cat-bar {
      height: 10px; border-radius: 99px; overflow: hidden;
      display: flex; gap: 2px; margin: 10px 0;
      background: rgba(148, 163, 184, 0.18);
    }
    .v81-insight-grid {
      display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; margin-top: 10px; width: 100%;
    }
    .v81-stat-tile {
      background: rgba(148, 163, 184, 0.10);
      border-radius: 14px; padding: 9px 10px; text-align: center;
    }
    .v81-stat-tile.warn { background: rgba(244, 63, 94, 0.12); color: #be123c; cursor: pointer; }
    html.dark .v81-stat-tile.warn { background: rgba(244, 63, 94, 0.22); color: #fda4af; }
    .v81-stat-tile.ok { background: rgba(16, 185, 129, 0.12); color: #047857; }
    html.dark .v81-stat-tile.ok { background: rgba(16, 185, 129, 0.22); color: #6ee7b7; }
    .v81-arch-total { font-size: 21px; font-weight: 900; color: #059669; }
    html.dark .v81-arch-total { color: #34d399; }
    .v80-qa-btn.queue-pill { flex: 1; justify-content: center; color: #6d28d9; border-color: rgba(139, 92, 246, 0.35); }
    html.dark .v80-qa-btn.queue-pill { color: #c4b5fd; border-color: rgba(167, 139, 250, 0.4); }
    .v81-stat-val { font-size: 17px; font-weight: 900; line-height: 1.1; }
    .v81-stat-lbl { font-size: 11px; font-weight: 700; opacity: 0.72; margin-top: 3px; }

    /* Pinned "Ready for Checkout" Horizontal Shelf */
    .v81-pinned-shelf {
      margin-bottom: 12px;
    }
    .v81-pinned-title {
      font-size: 12px; font-weight: 900;
      margin: 0 4px 7px;
      display: inline-flex; align-items: center; gap: 5px;
      background: rgba(15, 23, 42, 0.42); color: #fef08a;
      padding: 3px 10px; border-radius: 999px; backdrop-filter: blur(8px);
    }
    html[data-bg="classic"]:not(.dark) .v81-pinned-title {
      background: rgba(245, 158, 11, 0.16); color: #b45309;
    }
    .v81-pinned-row {
      display: flex; gap: 8px; overflow-x: auto; width: 100%; max-width: 100%; box-sizing: border-box; padding-bottom: 4px;
      -webkit-overflow-scrolling: touch; scrollbar-width: none;
    }
    .v81-pinned-row::-webkit-scrollbar { display: none; }
    .v81-pin-card {
      flex-shrink: 0; min-width: 158px; max-width: 210px;
      border-radius: 18px; padding: 11px 13px;
      color: #ffffff; cursor: pointer;
      box-shadow: 0 8px 20px rgba(15, 23, 42, 0.22);
      border: 1px solid rgba(255, 255, 255, 0.24);
      display: flex; flex-direction: column; justify-content: space-between; gap: 6px;
      transition: transform 0.12s ease;
    }
    .v81-pin-card:active { transform: scale(0.97); }

    /* Live Action Center */
    .v80-action-center {
      background: rgba(255, 255, 255, 0.93); color: #0f172a;
      border: 1.5px solid rgba(99, 102, 241, 0.34);
      border-radius: 18px; padding: 11px 13px; margin-bottom: 12px;
      box-shadow: 0 6px 20px rgba(15, 23, 42, 0.10);
      backdrop-filter: blur(12px);
      display: flex; flex-direction: column; gap: 8px;
    }
    html.dark .v80-action-center { background: rgba(15, 23, 42, 0.90); color: #f8fafc; border-color: rgba(129, 140, 248, 0.35); }
    .v80-ac-row { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px; font-size: 13px; font-weight: 800; }
    .v80-progress-bar { height: 5px; border-radius: 99px; background: rgba(99, 102, 241, 0.16); overflow: hidden; }
    .v80-progress-indet {
      width: 45%; height: 100%; border-radius: 99px;
      background: linear-gradient(90deg, #4f46e5, #a855f7, #06b6d4);
      animation: v80SlideBar 1.4s ease-in-out infinite;
    }
    @keyframes v80SlideBar { 0% { transform: translateX(130%); } 100% { transform: translateX(-230%); } }

    /* Segmented View Control + Instant Search */
    .v80-seg-wrap {
      display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 4px; width: 100%; box-sizing: border-box;
      background: rgba(255, 255, 255, 0.86); padding: 4px; border-radius: 15px;
      border: 1px solid rgba(255, 255, 255, 0.65);
      box-shadow: 0 4px 14px rgba(15, 23, 42, 0.08);
      backdrop-filter: blur(12px); margin-bottom: 10px;
    }
    html.dark .v80-seg-wrap { background: rgba(15, 23, 42, 0.84); border-color: rgba(148, 163, 184, 0.2); }
    .v80-seg-btn {
      border: 0; border-radius: 11px; padding: 8px 4px; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
      font-size: 12.5px; font-weight: 800;
      background: transparent; color: #475569; cursor: pointer; font-family: inherit;
    }
    html.dark .v80-seg-btn { color: #94a3b8; }
    .v80-seg-btn.active {
      background: linear-gradient(135deg, #4f46e5, #6366f1); color: #ffffff;
      box-shadow: 0 4px 12px rgba(79, 70, 229, 0.28);
    }

    .v80-search-shell {
      display: flex; align-items: center; gap: 6px;
      width: 100%; box-sizing: border-box;
      background: rgba(255, 255, 255, 0.95); color: #0f172a;
      border: 1.5px solid rgba(255, 255, 255, 0.84);
      border-radius: 15px; padding: 4px 11px 4px 6px; min-height: 44px;
      box-shadow: 0 4px 14px rgba(15, 23, 42, 0.09);
      backdrop-filter: blur(12px); margin-bottom: 9px;
      transition: border-color 0.15s ease, box-shadow 0.15s ease;
    }
    html.dark .v80-search-shell {
      background: rgba(15, 23, 42, 0.90); color: #f8fafc;
      border-color: rgba(148, 163, 184, 0.26);
    }
    .v80-search-shell:focus-within {
      border-color: #6366f1;
      box-shadow: 0 0 0 3px rgba(99, 102, 241, 0.18);
    }
    .v80-search-input {
      flex: 1; min-width: 0; width: 100%; box-sizing: border-box;
      background: transparent; color: inherit; border: 0;
      padding: 6px 2px; font-size: 16px; font-weight: 600; font-family: inherit;
    }
    .v80-search-input:focus { outline: none; }
    .v80-search-ico { font-size: 15px; opacity: 0.65; pointer-events: none; flex-shrink: 0; }
    .v80-search-clear {
      width: 28px; height: 28px; border-radius: 99px; border: 0; flex-shrink: 0;
      background: rgba(148, 163, 184, 0.25); color: inherit;
      font-size: 12px; font-weight: 900; cursor: pointer;
      display: none; align-items: center; justify-content: center;
    }

    /* Filter Strip + Meta/Sort Bar */
    .v80-filter-strip {
      display: flex; gap: 6px; overflow-x: auto; width: 100%; max-width: 100%; box-sizing: border-box; padding: 2px 0 8px; margin-bottom: 4px;
      -webkit-overflow-scrolling: touch; scrollbar-width: none;
    }
    .v80-filter-strip::-webkit-scrollbar { display: none; }
    .v80-fchip {
      flex-shrink: 0; border: 1px solid rgba(255, 255, 255, 0.72);
      background: rgba(255, 255, 255, 0.90); color: #1e293b;
      border-radius: 999px; padding: 6px 12px; font-size: 12.5px; font-weight: 800;
      cursor: pointer; font-family: inherit; display: inline-flex; align-items: center; gap: 5px;
      box-shadow: 0 2px 8px rgba(15, 23, 42, 0.08);
    }
    html.dark .v80-fchip { background: rgba(15, 23, 42, 0.84); color: #e2e8f0; border-color: rgba(148, 163, 184, 0.24); }
    .v80-fchip.active { background: #1e1b4b; color: #ffffff; border-color: #4f46e5; }
    html.dark .v80-fchip.active { background: #4f46e5; color: #ffffff; border-color: #818cf8; }
    .v80-fchip-cnt { background: rgba(99, 102, 241, 0.16); color: #4338ca; border-radius: 99px; padding: 1px 6px; font-size: 11px; font-weight: 900; }
    html.dark .v80-fchip-cnt { background: rgba(129, 140, 248, 0.25); color: #c7d2fe; }
    .v80-fchip.active .v80-fchip-cnt { background: rgba(255, 255, 255, 0.22); color: #fff; }

    .v80-meta-bar { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; margin: 2px 2px 10px; gap: 6px; width: 100%; box-sizing: border-box; }
    .v80-meta-count {
      font-size: 12.5px; font-weight: 800;
      background: rgba(15, 23, 42, 0.36); color: #ffffff;
      padding: 4px 11px; border-radius: 999px; backdrop-filter: blur(8px);
    }
    html[data-bg="classic"]:not(.dark) .v80-meta-count { background: rgba(15, 23, 42, 0.08); color: #334155; }
    .v80-sort-btn {
      background: rgba(255, 255, 255, 0.92); color: #0f172a;
      border: 1px solid rgba(255, 255, 255, 0.78);
      border-radius: 999px; padding: 5px 11px; font-size: 12px; font-weight: 800;
      cursor: pointer; font-family: inherit; box-shadow: 0 2px 10px rgba(15, 23, 42, 0.12);
    }
    html.dark .v80-sort-btn { background: rgba(15, 23, 42, 0.88); color: #f8fafc; border-color: rgba(148, 163, 184, 0.28); }
    .v80-sort-btn.active { background: #4f46e5; color: #ffffff; border-color: #4f46e5; }

    /* Tactile Apple-Wallet Brand Pass Card */
    .v80-card-list { display: flex; flex-direction: column; gap: 10px; }
    .v80-pass-card {
      position: relative; overflow: hidden;
      background: rgba(255, 255, 255, 0.95); color: #0f172a;
      border-radius: 20px; border: 1.5px solid rgba(255, 255, 255, 0.86);
      box-shadow: 0 6px 22px rgba(15, 23, 42, 0.10);
      backdrop-filter: blur(14px); -webkit-backdrop-filter: blur(14px);
      transition: transform 0.13s ease, border-color 0.15s ease;
    }
    html.dark .v80-pass-card {
      background: rgba(17, 26, 46, 0.93); color: #f8fafc;
      border-color: rgba(148, 163, 184, 0.20); box-shadow: 0 6px 24px rgba(0, 0, 0, 0.34);
    }
    .v80-pass-card:active { transform: scale(0.99); }
    .v80-pass-card.is-pressing { transform: scale(0.978); border-color: #6366f1; box-shadow: 0 0 0 3px rgba(99, 102, 241, 0.22); }
    .v81-card-benefit { font-size: 12.5px; font-weight: 700; color: #334155; margin-top: 2px; line-height: 1.3; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
    html.dark .v81-card-benefit { color: #cbd5e1; }
    .v81-info-strip { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; padding: 0 15px 10px 12px; }
    .v81-code-pill { display: inline-flex; align-items: center; gap: 5px; max-width: 100%; box-sizing: border-box; background: rgba(79, 70, 229, 0.09); border: 1px solid rgba(79, 70, 229, 0.25); color: #312e81; border-radius: 10px; padding: 5px 9px; font-size: 12.5px; font-weight: 800; cursor: pointer; font-family: inherit; }
    html.dark .v81-code-pill { background: rgba(99, 102, 241, 0.20); border-color: rgba(129, 140, 248, 0.35); color: #e0e7ff; }
    .v81-code-pill:active { transform: scale(0.96); }
    .v81-code-mono { font-family: 'JetBrains Mono', ui-monospace, SFMono-Regular, monospace; font-size: 13px; font-weight: 900; letter-spacing: 0.02em; direction: ltr; unicode-bidi: embed; overflow-wrap: anywhere; word-break: break-word; }
    .v81-cvv-pill { display: inline-flex; align-items: center; gap: 4px; background: rgba(245, 158, 11, 0.14); border: 1px solid rgba(217, 119, 6, 0.35); color: #92400e; border-radius: 10px; padding: 5px 9px; font-size: 12.5px; font-weight: 900; cursor: pointer; font-family: inherit; }
    html.dark .v81-cvv-pill { background: rgba(245, 158, 11, 0.22); border-color: rgba(251, 191, 36, 0.42); color: #fde68a; }
    .v81-notes-preview { width: 100%; font-size: 11.8px; font-weight: 600; color: #475569; line-height: 1.35; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; padding: 0 2px; }
    html.dark .v81-notes-preview { color: #94a3b8; }
    .v80-pass-card.is-used { opacity: 0.82; }
    .v80-pass-card.is-selected { border-color: #4f46e5; box-shadow: 0 0 0 3px rgba(79, 70, 229, 0.28); }
    .v80-pass-accent { position: absolute; top: 0; bottom: 0; right: 0; width: 5.5px; }

    .v80-card-main {
      display: flex; align-items: center; gap: 11px; width: 100%; box-sizing: border-box;
      padding: 13px 15px 11px 12px; cursor: pointer;
    }
    .v80-thumb-box {
      width: 56px; height: 56px; border-radius: 15px; flex-shrink: 0; overflow: hidden;
      display: flex; flex-direction: column; align-items: center; justify-content: center;
      font-size: 23px; color: #ffffff; font-weight: 900;
      border: 1px solid rgba(148, 163, 184, 0.25);
      box-shadow: 0 4px 12px rgba(15, 23, 42, 0.14);
    }
    .v80-thumb-box img { width: 100%; height: 100%; object-fit: cover; display: block; background: #fff; }
    .v80-thumb-mono { font-size: 16px; font-weight: 900; letter-spacing: 0.03em; line-height: 1; }
    .v80-thumb-box.pulse { animation: v80ThumbPulse 2.1s ease-in-out infinite; }
    @keyframes v80ThumbPulse { 0%,100% { opacity: 0.96; } 50% { opacity: 0.72; } }

    .v80-card-info { flex: 1; min-width: 0; }
    .v80-card-title { font-size: 16px; font-weight: 900; line-height: 1.25; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .v80-card-sub { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; margin-top: 4px; font-size: 12px; color: #475569; font-weight: 700; }
    html.dark .v80-card-sub { color: #94a3b8; }
    .v80-club-tag { background: rgba(79, 70, 229, 0.10); color: #4338ca; padding: 1px 7px; border-radius: 999px; font-size: 11px; font-weight: 800; }
    html.dark .v80-club-tag { background: rgba(99, 102, 241, 0.22); color: #c7d2fe; }
    .v80-tail-mono { font-family: 'JetBrains Mono', ui-monospace, monospace; font-size: 11.5px; direction: ltr; opacity: 0.85; }

    .v80-card-right { text-align: left; flex-shrink: 0; display: flex; flex-direction: column; align-items: flex-end; gap: 4px; }
    .v80-card-amount { font-size: 21px; font-weight: 900; line-height: 1; color: #0f172a; letter-spacing: -0.02em; }
    html.dark .v80-card-amount { color: #ffffff; }
    .v80-exp-pill { font-size: 11px; font-weight: 800; padding: 2.5px 8px; border-radius: 999px; white-space: nowrap; }
    .v80-exp-pill.calm { background: rgba(100, 116, 139, 0.12); color: #475569; }
    html.dark .v80-exp-pill.calm { background: rgba(148, 163, 184, 0.18); color: #cbd5e1; }
    .v80-exp-pill.soon { background: rgba(245, 158, 11, 0.16); color: #b45309; }
    html.dark .v80-exp-pill.soon { background: rgba(245, 158, 11, 0.24); color: #fcd34d; }
    .v80-exp-pill.urgent, .v80-exp-pill.expired { background: rgba(244, 63, 94, 0.15); color: #be123c; }
    html.dark .v80-exp-pill.urgent, html.dark .v80-exp-pill.expired { background: rgba(244, 63, 94, 0.26); color: #fda4af; }

    .v80-fuel-mini { height: 4px; margin: 0 16px 8px 13px; border-radius: 99px; background: rgba(148, 163, 184, 0.22); overflow: hidden; }
    .v80-fuel-mini > div { height: 100%; border-radius: 99px; }

    .v80-card-actions {
      display: flex; align-items: center; gap: 6px; flex-wrap: nowrap;
      padding: 7px 14px 8px 12px;
      border-top: 1px dashed rgba(148, 163, 184, 0.26);
      background: rgba(148, 163, 184, 0.04);
    }
    .v80-qa-btn {
      border: 1px solid rgba(148, 163, 184, 0.28); background: rgba(255, 255, 255, 0.88); color: #1e293b;
      border-radius: 10px; padding: 6px 9px; min-height: 32px; font-size: 12px; font-weight: 800;
      cursor: pointer; font-family: inherit; display: inline-flex; align-items: center; justify-content: center; gap: 4px;
      white-space: nowrap; flex-shrink: 0;
    }
    .v80-qa-btn.ico { min-width: 34px; padding: 6px 7px; }
    html.dark .v80-qa-btn { background: rgba(30, 41, 59, 0.88); color: #e2e8f0; border-color: rgba(148, 163, 184, 0.25); }
    .v80-qa-btn:active { transform: scale(0.95); }
    .v80-qa-btn.pin-on { border-color: rgba(245, 158, 11, 0.5); background: rgba(245, 158, 11, 0.16); color: #b45309; }
    html.dark .v80-qa-btn.pin-on { color: #fde68a; background: rgba(245, 158, 11, 0.24); }
    .v80-qa-btn.cvv { border-color: rgba(217, 119, 6, 0.35); color: #b45309; background: rgba(245, 158, 11, 0.10); }
    html.dark .v80-qa-btn.cvv { color: #fcd34d; background: rgba(245, 158, 11, 0.18); }
    .v80-qa-btn.ok { border-color: rgba(16, 185, 129, 0.35); color: #047857; background: rgba(16, 185, 129, 0.10); }
    html.dark .v80-qa-btn.ok { color: #6ee7b7; background: rgba(16, 185, 129, 0.18); }
    .v80-qa-btn.warn { border-color: rgba(245, 158, 11, 0.45); color: #b45309; background: rgba(245, 158, 11, 0.14); flex: 1; justify-content: center; }
    html.dark .v80-qa-btn.warn { color: #fcd34d; background: rgba(245, 158, 11, 0.22); }
    .v80-qa-btn.err { border-color: rgba(244, 63, 94, 0.45); color: #be123c; background: rgba(244, 63, 94, 0.13); flex: 1; justify-content: center; }
    html.dark .v80-qa-btn.err { color: #fda4af; background: rgba(244, 63, 94, 0.22); }
    .v80-qa-spacer { flex: 1; }

    /* Bulk Selection Sticky Bar */
    .v81-bulk-bar {
      position: fixed; bottom: calc(74px + env(safe-area-inset-bottom));
      left: 12px; right: 12px; max-width: 656px; margin: 0 auto; z-index: 99985;
      background: rgba(15, 23, 42, 0.96); color: #ffffff;
      border-radius: 18px; padding: 10px 12px;
      border: 1px solid rgba(129, 140, 248, 0.45);
      box-shadow: 0 12px 32px rgba(0, 0, 0, 0.42);
      display: flex; align-items: center; justify-content: space-between; gap: 8px;
      direction: rtl; backdrop-filter: blur(12px);
    }

    /* Merchant Stack Group Card */
    .v80-stack-card {
      background: rgba(255, 255, 255, 0.94); color: #0f172a;
      border-radius: 20px; border: 1px solid rgba(255, 255, 255, 0.8);
      box-shadow: 0 6px 20px rgba(15, 23, 42, 0.10); overflow: hidden;
    }
    html.dark .v80-stack-card { background: rgba(17, 26, 46, 0.92); color: #f8fafc; border-color: rgba(148, 163, 184, 0.2); }
    .v80-stack-hdr { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 13px 14px; cursor: pointer; }
    .v80-stack-body { padding: 10px; display: flex; flex-direction: column; gap: 8px; border-top: 1px dashed rgba(148, 163, 184, 0.28); }

    /* Archive Summary Card */
    .v80-archive-banner {
      background: rgba(255, 255, 255, 0.93); color: #0f172a;
      border-radius: 18px; padding: 13px 15px; margin-bottom: 10px;
      display: flex; align-items: center; justify-content: space-between; gap: 10px;
      box-shadow: 0 4px 14px rgba(15, 23, 42, 0.08);
    }
    html.dark .v80-archive-banner { background: rgba(17, 26, 46, 0.90); color: #f8fafc; }

    .v80-empty {
      background: rgba(255, 255, 255, 0.91); color: #334155;
      border-radius: 22px; padding: 32px 20px; text-align: center;
      box-shadow: 0 6px 22px rgba(15, 23, 42, 0.09); backdrop-filter: blur(12px);
    }
    html.dark .v80-empty { background: rgba(17, 26, 46, 0.88); color: #cbd5e1; }

    .v80-meter { height: 7px; border-radius: 99px; background: rgba(148,163,184,0.24); overflow: hidden; display: flex; margin: 7px 0; }
    .v80-meter-disp { background: #3b82f6; height: 100%; }
    .v80-meter-orig { background: #f59e0b; height: 100%; }

    /* Prominent Split Action Capsule [ ⚡ עד 4 | 📦 באץ׳ ] — Wallet Hero & Hub Tile (v8.1.14) */
    .v812-split-capsule {
      display: grid;
      grid-template-columns: minmax(0, 1.12fr) 1px minmax(0, 1fr);
      align-items: stretch;
      border-radius: 14px;
      overflow: hidden;
      direction: rtl;
      box-sizing: border-box;
    }
    .v812-split-capsule.hero {
      flex: 1;
      height: 44px;
      border: 1.5px solid rgba(255, 255, 255, 0.34);
      box-shadow: 0 6px 18px rgba(0, 0, 0, 0.20);
    }
    .v812-split-capsule.hub {
      width: 100%;
      height: 44px;
      border-radius: 14px;
      border: 1.5px solid rgba(99, 102, 241, 0.42);
      box-shadow: 0 6px 16px rgba(79, 70, 229, 0.24);
    }
    .v812-cap-half {
      border: 0;
      margin: 0;
      padding: 0 10px;
      min-width: 0;
      font-size: 14px;
      font-weight: 900;
      font-family: inherit;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 4px;
      white-space: nowrap;
      overflow: hidden;
      transition: transform 0.12s ease, opacity 0.15s ease;
    }
    .v812-cap-half:active { transform: scale(0.96); opacity: 0.9; }
    .v812-split-capsule.hero .v812-cap-half.instant {
      background: #ffffff;
      color: #312e81;
    }
    .v812-split-capsule.hero .v812-cap-half.batch {
      background: rgba(255, 255, 255, 0.22);
      color: #ffffff;
      backdrop-filter: blur(8px);
    }
    .v812-split-capsule.hero .v812-cap-div {
      background: rgba(255, 255, 255, 0.36);
    }
    .v812-split-capsule.hub .v812-cap-half {
      padding: 0 3px;
      gap: 3px;
      font-size: 12.5px;
    }
    .v812-split-capsule.hub .v812-cap-half.instant {
      background: linear-gradient(135deg, #4f46e5, #7c3aed);
      color: #ffffff;
    }
    .v812-split-capsule.hub .v812-cap-half.batch {
      background: rgba(79, 70, 229, 0.14);
      color: #312e81;
    }
    html.dark .v812-split-capsule.hub .v812-cap-half.batch {
      background: rgba(129, 140, 248, 0.24);
      color: #e0e7ff;
    }
    .v812-split-capsule.hub .v812-cap-div {
      background: rgba(99, 102, 241, 0.38);
    }

    /* Hub Tile Layout (0px status height via top-left corner pill, auto-offset when tile has mic button) */
    .v79-hub-bar { margin-top: 8px; display: flex; flex-direction: column; gap: 5px; width: 100%; direction: rtl; }
    .v812-hub-pin-inline {
      width: 100%; padding: 2px 2px; border: 0; background: transparent;
      color: #b45309; font-size: 11.5px; font-weight: 800; font-family: inherit;
      cursor: pointer; text-align: right; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
    }
    html.dark .v812-hub-pin-inline { color: #fde68a; }
    .v812-hub-corner-badge {
      position: absolute; top: 10px; left: 10px; z-index: 2;
      padding: 2px 7px; border-radius: 999px;
      font-size: 10.5px; font-weight: 900; line-height: 1.3;
      pointer-events: none; max-width: 52%; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
      background: rgba(79, 70, 229, 0.14); color: #312e81;
    }
    .v812-hub-corner-badge.offset-mic { left: 46px; max-width: calc(100% - 104px); }
    html.dark .v812-hub-corner-badge { background: rgba(129, 140, 248, 0.26); color: #e0e7ff; }
    .v812-hub-corner-badge.warn { background: rgba(244, 63, 94, 0.16); color: #be123c; }
    html.dark .v812-hub-corner-badge.warn { background: rgba(244, 63, 94, 0.28); color: #fecdd3; }
  `;
  document.head.appendChild(style);
}

function getWalletDataset() {
  const now = Date.now();
  const thisMonthPrefix = todayLocalISO().slice(0, 7);
  const active = [];
  const archived = [];
  const pinned = [];
  let activeTotalAgorot = 0;
  let archivedTotalAgorot = 0;
  let monthSavedAgorot = 0;
  let expiring30Count = 0;
  let expiring30Agorot = 0;
  let expiring7Count = 0;
  let expiring7Agorot = 0;
  const catTotals = new Map();
  const queued = [];
  const processing = [];
  const attention = [];

  for (const v of voucherState.vouchers) {
    if (!v || typeof v !== 'object') continue;
    if (!isVoucherActive(v)) {
      archived.push(v);
      const val = Math.max(Number(v.initialAmountAgorot) || 0, Number(v.amountAgorot) || 0);
      archivedTotalAgorot += val;
      if (String(v.usedAt || v.updatedAt || '').startsWith(thisMonthPrefix)) {
        monthSavedAgorot += val;
      }
      continue;
    }
    active.push(v);
    const zombie = isVoucherZombie(v, now);
    const isInFlight = (v.status === 'queued' || (v.status === 'processing' && !zombie));
    const needsAttn = isVoucherTrulyActionable(v, now);

    if (v.status === 'queued') queued.push(v);
    else if (v.status === 'processing' && !zombie) processing.push(v);
    if (needsAttn) attention.push(v);

    if (!isInFlight && v.status !== 'failed') {
      const amt = Math.max(0, Number(v.amountAgorot) || 0);
      activeTotalAgorot += amt;
      if (v.pinned) pinned.push(v);
      const catId = v.category || 'אחר';
      catTotals.set(catId, (catTotals.get(catId) || 0) + amt);
      const exp = getExpiryStatus(v.expiryDate);
      if (exp.hasExpiry && exp.daysLeft !== null) {
        if (exp.daysLeft <= 30) { expiring30Count++; expiring30Agorot += amt; }
        if (exp.daysLeft <= 7) { expiring7Count++; expiring7Agorot += amt; }
      }
    }
  }

  return {
    active, archived, pinned, activeTotalAgorot, archivedTotalAgorot, monthSavedAgorot,
    expiring30Count, expiring30Agorot, expiring7Count, expiring7Agorot, catTotals,
    uploadingQ: voucherState.queue.filter((x) => x && (x.state === 'queued' || x.state === 'preparing' || x.state === 'uploading')).length, queued, processing, attention
  };
}

function filterAndSortVouchers(list, { filter, search, sortBy, includeArchive = false }) {
  const q = String(search || '').trim().toLowerCase();
  const now = Date.now();

  const filtered = list.filter((v) => {
    if (!includeArchive) {
      if (filter === 'expiring') {
        const exp = getExpiryStatus(v.expiryDate);
        if (!exp.hasExpiry || exp.daysLeft === null || exp.daysLeft > 30) return false;
      } else if (filter === 'attention') {
        if (!isVoucherTrulyActionable(v, now)) return false;
      } else if (filter !== 'all') {
        if ((v.category || 'אחר') !== filter) return false;
      }
    }
    if (!q) return true;
    // Smart query keywords
    if (q === 'cvv' || q === 'קוד אבטחה') return Boolean(v.securityCode);
    if (q === 'מוצמד' || q === 'מוצמדים' || q === '⭐') return Boolean(v.pinned);
    if (q === 'פג' || q === 'תוקף') {
      const exp = getExpiryStatus(v.expiryDate);
      return Boolean(exp.hasExpiry && exp.daysLeft !== null && exp.daysLeft <= 30);
    }
    const hay = [v.merchant, v.provider, v.title, v.code, v.notes, v.category, v.createdBy === 'adi' ? 'עדי' : 'רונן']
      .filter(Boolean).join(' ').toLowerCase();
    return hay.includes(q);
  });

  const sorted = filtered.slice().sort((a, b) => {
    if (includeArchive) {
      return String(b.usedAt || b.updatedAt || '').localeCompare(String(a.usedAt || a.updatedAt || ''));
    }
    const rankState = (x) => {
      if (x.status === 'processing' && !isVoucherZombie(x, now)) return 0;
      if (x.status === 'queued') return 1;
      if (x.pinned) return 2;
      return 3;
    };
    const rsDiff = rankState(a) - rankState(b);
    if (rsDiff !== 0) return rsDiff;

    if (sortBy === 'amount') return (Number(b.amountAgorot) || 0) - (Number(a.amountAgorot) || 0);
    if (sortBy === 'newest') return (b.createdAtMs || Date.parse(b.createdAt || 0) || 0) - (a.createdAtMs || Date.parse(a.createdAt || 0) || 0);
    if (sortBy === 'alpha') return getVoucherDisplayName(a).localeCompare(getVoucherDisplayName(b), 'he');
    const ae = a.expiryDate || '9999-99-99';
    const be = b.expiryDate || '9999-99-99';
    if (ae !== be) return ae.localeCompare(be);
    return (Number(b.amountAgorot) || 0) - (Number(a.amountAgorot) || 0);
  });

  return sorted;
}

function buildPassCardHtml(v, { isArchive = false } = {}) {
  const now = Date.now();
  const cat = getCategoryMeta(v.category);
  const brand = getBrandTheme(v);
  const zombie = isVoucherZombie(v, now);
  const isFailed = v.status === 'failed' || zombie;
  const isQueued = v.status === 'queued';
  const isProc = v.status === 'processing' && !zombie;
  const isReview = !isArchive && isVoucherTrulyActionable(v, now) && !isFailed;
  const title = getVoucherDisplayName(v, zombie);
  const exp = getExpiryStatus(v.expiryDate);
  const agorot = Math.max(0, Number(v.amountAgorot) || 0);
  const initAgorot = Math.max(agorot, Number(v.initialAmountAgorot) || 0);
  const showFuel = !isArchive && initAgorot > 0 && agorot > 0 && agorot < initAgorot;
  const fuelPct = showFuel ? Math.round((agorot / initAgorot) * 100) : 100;
  const mediaId = v.imageId || (v.storage?.hasDisplayImage ? v.id : '');
  const fullCode = formatCardDisplay(v.code);
  const benefitSub = (!isFailed && !isQueued && !isProc && v.title && !isPlaceholderMerchant(v.title) && v.title.trim() !== title.trim())
    ? v.title.trim() : '';
  const cleanNotes = (!isFailed && !isQueued && !isProc) ? getCleanCardNotes(v) : '';
  const showInfoStrip = !isFailed && !isQueued && !isProc && Boolean(fullCode || v.securityCode || cleanNotes);
  const isSelected = uiState.selectMode && uiState.selectedIds.has(v.id);

  let accentBg = brand.accent;
  if (isArchive) accentBg = '#94a3b8';
  else if (isFailed) accentBg = '#e11d48';
  else if (isQueued || isProc) accentBg = '#8b5cf6';
  else if (isReview) accentBg = '#f59e0b';
  else if (exp.tone === 'urgent' || exp.tone === 'expired') accentBg = '#f43f5e';

  const cachedThumb = mediaId ? imageStore.objectUrls.get(mediaId) : '';
  const thumbBg = cachedThumb ? '#ffffff' : (isArchive ? 'linear-gradient(135deg,#64748b,#94a3b8)' : brand.grad);
  const thumbInner = cachedThumb
    ? `<img src="${cachedThumb}" alt="שובר" />`
    : (isProc ? '⚡' : isQueued ? '🟣' : (brand.matched ? `<span class="v80-thumb-mono">${escapeHtml(brand.mono)}</span><span style="font-size:13px;line-height:1;margin-top:2px">${brand.icon}</span>` : brand.icon));

  let actionsHtml = '';
  if (uiState.selectMode) {
    actionsHtml = `
      <span style="font-size:12px;font-weight:800;color:${isSelected ? '#4f46e5' : 'inherit'}">
        ${isSelected ? '☑️ נבחר לפעולה מרובה' : '☐ הקש על הכרטיס לבחירה'}
      </span>`;
  } else if (isArchive) {
    const usedDate = v.usedAt ? `${v.usedAt.slice(8, 10)}/${v.usedAt.slice(5, 7)}/${v.usedAt.slice(2, 4)}` : '';
    actionsHtml = `
      <span style="font-size:11.5px;font-weight:700;opacity:0.75">${usedDate ? `מומש ב-${usedDate}` : 'מומש'}</span>
      <span class="v80-qa-spacer"></span>
      <button type="button" class="v80-qa-btn" data-v80-act="restore" data-vid="${escapeHtml(v.id)}">↩️ החזר לפעילים</button>
    `;
  } else if (isFailed) {
    actionsHtml = `
      <button type="button" class="v80-qa-btn err" data-v80-act="review" data-vid="${escapeHtml(v.id)}">👁️ השלם ידנית</button>
      ${mediaId ? `<button type="button" class="v80-qa-btn" data-v80-act="retry" data-vid="${escapeHtml(v.id)}">🔄 AI</button>` : ''}
      <button type="button" class="v80-qa-btn ico" data-v80-act="cancel-single" data-vid="${escapeHtml(v.id)}" title="מחק שובר">✕</button>
    `;
  } else if (isQueued || isProc) {
    let qLabel = '⚡ מפענח כעת...';
    if (isQueued) {
      const nextAt = Number(v.nextAttemptAtMs) || 0;
      const attempts = Number(v.queueAttempts) || 0;
      const secLeft = nextAt > now ? Math.ceil((nextAt - now) / 1000) : 0;
      if (attempts > 0 && secLeft > 0) {
        const why = v.queueReason === 'daily_quota' ? ' • מכסה יומית' : (v.queueReason === 'rate_limit' ? ' • המתנה' : '');
        qLabel = `⏳ ניסיון ${attempts + 1} בעוד ${secLeft}ש׳${why}`;
      } else if (attempts > 0) {
        qLabel = `⚡ ניסיון ${attempts + 1} מוכן...`;
      } else if (secLeft > 4) {
        qLabel = `⏳ בתור (${secLeft}ש׳)...`;
      } else {
        qLabel = '⚡ ממתין לפענוח...';
      }
    }
    actionsHtml = `
      <button type="button" class="v80-qa-btn queue-pill" data-v80-act="review" data-vid="${escapeHtml(v.id)}">
        ${qLabel}
      </button>
      <button type="button" class="v80-qa-btn ico" data-v80-act="cancel-single" data-vid="${escapeHtml(v.id)}" title="בטל שובר זה">✕</button>
    `;
  } else if (isReview) {
    const dupLbl = v.duplicateMatch?.type === 'balance_update' ? '🔄 אשר עדכון יתרה' : '👁️ צפה ואמת פרטים';
    actionsHtml = `
      <button type="button" class="v80-qa-btn warn" data-v80-act="review" data-vid="${escapeHtml(v.id)}">${dupLbl}</button>
      ${v.securityCode ? `<button type="button" class="v80-qa-btn cvv" data-v80-act="copy-cvv" data-vid="${escapeHtml(v.id)}">🔐 ${escapeHtml(v.securityCode)}</button>` : ''}
    `;
  } else {
    actionsHtml = `
      <button type="button" class="v80-qa-btn ico ${v.pinned ? 'pin-on' : ''}" data-v80-act="pin" data-vid="${escapeHtml(v.id)}" title="הצמד לקופה">${v.pinned ? '⭐' : '☆'}</button>
      <button type="button" class="v80-qa-btn ico" data-v80-act="quick-info" data-vid="${escapeHtml(v.id)}" title="מידע מלא (או לחיצה ארוכה)">ℹ️</button>
      ${agorot > 0 ? `<button type="button" class="v80-qa-btn" data-v80-act="partial" data-vid="${escapeHtml(v.id)}">💳 חלקי</button>` : ''}
      <span class="v80-qa-spacer"></span>
      <button type="button" class="v80-qa-btn ok" data-v80-act="redeem" data-vid="${escapeHtml(v.id)}">✓ מומש</button>
      <button type="button" class="v80-qa-btn ico" data-v80-act="review" data-vid="${escapeHtml(v.id)}" title="ערוך">✏️</button>
    `;
  }

  return `
    <article class="v80-pass-card ${isArchive ? 'is-used' : ''} ${isSelected ? 'is-selected' : ''}" data-vid="${escapeHtml(v.id)}">
      <div class="v80-pass-accent" style="background:${accentBg}"></div>
      <div class="v80-card-main" data-v80-act="${uiState.selectMode ? 'toggle-select' : 'open'}" data-vid="${escapeHtml(v.id)}">
        <div class="v80-thumb-box ${isProc || isQueued ? 'pulse' : ''}" style="background:${thumbBg}" data-thumb-mid="${escapeHtml(mediaId)}" data-thumb-ts="${v.createdAtMs || 0}">
          ${thumbInner}
        </div>
        <div class="v80-card-info">
          <div class="v80-card-title">${escapeHtml(title)}</div>
          ${benefitSub ? `<div class="v81-card-benefit">${escapeHtml(benefitSub)}</div>` : ''}
          <div class="v80-card-sub">
            ${(isQueued || isProc)
              ? `<span style="opacity:0.75">${isProc ? 'סורק פרטים עם AI...' : 'ממתין לסלוט עיבוד'}</span>`
              : `${v.provider ? `<span class="v80-club-tag">${escapeHtml(v.provider)}</span>` : `<span>${cat.icon} ${cat.short}</span>`}
                 ${exp.hasExpiry && !isArchive ? `<span style="font-size:11.5px;opacity:0.8">📅 ${escapeHtml(exp.shortDate)}</span>` : ''}
                 ${v.aiMeta?.consensusVerified && !isArchive ? '<span title="אומת כפול">🛡️</span>' : ''}`}
          </div>
        </div>
        <div class="v80-card-right">
          <div class="v80-card-amount">
            ${agorot > 0 ? escapeHtml(formatIlsShort(agorot)) : (isFailed ? '—' : (isProc || isQueued ? '...' : '🎁'))}
          </div>
          ${exp.hasExpiry && !isArchive ? `<span class="v80-exp-pill ${exp.tone}">${escapeHtml(exp.label)}</span>` : ''}
          ${showFuel ? `<span style="font-size:10.5px;font-weight:800;opacity:0.65">מתוך ${escapeHtml(formatIlsShort(initAgorot))}</span>` : ''}
        </div>
      </div>
      ${showInfoStrip ? `
        <div class="v81-info-strip">
          ${fullCode ? `<button type="button" class="v81-code-pill" data-v80-act="copy-code" data-vid="${escapeHtml(v.id)}" title="הקש להעתקת הקוד המלא"><span>📋</span><span class="v81-code-mono">${escapeHtml(fullCode)}</span></button>` : ''}
          ${v.securityCode ? `<button type="button" class="v81-cvv-pill" data-v80-act="copy-cvv" data-vid="${escapeHtml(v.id)}" title="הקש להעתקת CVV">🔐 CVV: <span class="v81-code-mono">${escapeHtml(v.securityCode)}</span></button>` : ''}
          ${cleanNotes ? `<div class="v81-notes-preview">📝 ${escapeHtml(cleanNotes)}</div>` : ''}
        </div>` : ''}
      ${showFuel ? `<div class="v80-fuel-mini"><div style="width:${fuelPct}%;background:${brand.accent}"></div></div>` : ''}
      <div class="v80-card-actions">${actionsHtml}</div>
    </article>
  `;
}

function hydrateCardThumbnails(container) {
  if (!container) return;
  container.querySelectorAll('[data-thumb-mid]').forEach((box) => {
    const mid = box.dataset.thumbMid;
    if (!mid || box.querySelector('img') || box.dataset.loading === mid) return;
    box.dataset.loading = mid;
    imageStore.getUrl(mid, Number(box.dataset.thumbTs) || 0).then((url) => {
      if (!url || !box.isConnected) return;
      box.style.background = '#ffffff';
      box.innerHTML = `<img src="${url}" alt="שובר" />`;
    }).catch(() => {});
  });
}

function buildInsightsDrawerHtml(ds) {
  const total = Math.max(1, ds.activeTotalAgorot);
  const segs = VOUCHER_CATEGORIES
    .map((c) => ({ ...c, agorot: ds.catTotals.get(c.id) || 0 }))
    .filter((c) => c.agorot > 0)
    .sort((a, b) => b.agorot - a.agorot);

  return `
    <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:4px">
      <strong style="font-size:14px">📊 תובנות הארנק וחיסכון</strong>
      <span style="font-size:11.5px;font-weight:800;opacity:0.7">הקש על קטגוריה לסינון</span>
    </div>
    ${segs.length ? `
      <div class="v81-cat-bar">
        ${segs.map((s) => `<div style="width:${Math.max(4, Math.round((s.agorot / total) * 100))}%;background:${s.accent}" title="${s.short}: ${formatIlsShort(s.agorot)}"></div>`).join('')}
      </div>
      <div style="display:flex;gap:6px;flex-wrap:wrap">
        ${segs.map((s) => `
          <button type="button" class="v80-qa-btn" data-v80-act="set-filter" data-val="${escapeHtml(s.id)}">
            <span style="width:8px;height:8px;border-radius:99px;background:${s.accent};display:inline-block"></span>
            ${s.short}: <strong>${escapeHtml(formatIlsShort(s.agorot))}</strong> (${Math.round((s.agorot / total) * 100)}%)
          </button>
        `).join('')}
      </div>
    ` : '<div style="font-size:12.5px;opacity:0.75">אין עדיין שוברים כספיים פעילים לניתוח</div>'}

    <div class="v81-insight-grid">
      <div class="v81-stat-tile ${ds.expiring30Agorot > 0 ? 'warn' : ''}" ${ds.expiring30Agorot > 0 ? 'data-v80-act="set-filter" data-val="expiring"' : ''}>
        <div class="v81-stat-val">${escapeHtml(formatIlsShort(ds.expiring30Agorot))}</div>
        <div class="v81-stat-lbl">⏳ פג ב-30 יום</div>
      </div>
      <div class="v81-stat-tile ok">
        <div class="v81-stat-val">${escapeHtml(formatIlsShort(ds.monthSavedAgorot))}</div>
        <div class="v81-stat-lbl">🎉 מומש החודש</div>
      </div>
      <div class="v81-stat-tile">
        <div class="v81-stat-val">${escapeHtml(formatIlsShort(ds.archivedTotalAgorot))}</div>
        <div class="v81-stat-lbl">🏆 נחסך סה״כ</div>
      </div>
    </div>
  `;
}

function buildKvMeterHtml() {
  const st = voucherState.storageStats || {};
  const hardLimit = st.hardLimitBytes || (850 * 1024 * 1024);
  const dispPct = Math.min(100, ((st.displayBytes || 0) / hardLimit) * 100);
  const origPct = Math.min(100 - dispPct, ((st.originalsBytes || 0) / hardLimit) * 100);
  return `
    <div style="margin-top:10px;padding-top:10px;border-top:1px solid rgba(148,163,184,0.25);font-size:12px">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px">
        <span>📦 KV חינם: <strong>${formatBytesMB((st.displayBytes || 0) + (st.originalsBytes || 0))}</strong> / 850 MB</span>
        <button type="button" class="v80-btn ghost sm" id="v80-sweep-btn">🧹 רענן + FIFO</button>
      </div>
      <div class="v80-meter">
        <div class="v80-meter-disp" style="width:${dispPct.toFixed(1)}%"></div>
        <div class="v80-meter-orig" style="width:${origPct.toFixed(1)}%"></div>
      </div>
      <div style="font-size:11px;opacity:0.75;display:flex;justify-content:space-between">
        <span>תצוגה קבוע (${st.displayCount || 0}) • מקור 24ש׳ (${st.originalsCount || 0})</span>
        <span>Pulse Wallet Pro v${APP_VERSION}</span>
      </div>
    </div>
  `;
}

function ensureWalletShell(main) {
  let root = document.getElementById('v80-wallet-root');
  if (root && main.contains(root)) return root;

  const cfg = getPulseConfig();
  main.innerHTML = `
    <section id="v80-wallet-root">
      <header class="v80-hero">
        <div class="v80-hero-top">
          <button type="button" class="v80-hero-nav-btn" id="v80-back-hub">← בית</button>
          <span class="v80-hero-eyebrow">🎟️ ארנק שוברים Pro</span>
          <div class="v80-hero-top-tools">
            <button type="button" class="v80-hero-nav-btn" id="v81-sync-btn" title="רענן ענן">↻</button>
            <button type="button" class="v80-hero-nav-btn" id="v81-toggle-insights" title="תובנות וחיסכון">📊</button>
            <button type="button" class="v80-hero-nav-btn" id="v80-toggle-cfg" title="אחסון KV והגדרות Edge">⚙️</button>
          </div>
        </div>

        <div class="v819-hero-row">
          <div id="v80-hero-metrics" style="min-width:0"></div>
          <div class="v819-hero-actions">
            <div class="v812-split-capsule hero" role="group" aria-label="סריקת שוברים">
              <button type="button" class="v812-cap-half instant" id="v80-btn-scan" title="סריקה מיידית בלייב של עד 4 שוברים במקביל (5+ עובר לבאץ׳)">⚡ עד 4</button>
              <span class="v812-cap-div" aria-hidden="true"></span>
              <button type="button" class="v812-cap-half batch" id="v812-btn-batch" title="שליחת ערמת שוברים לרקע עם התראה אחת בסיום">📦 באץ׳</button>
            </div>
            <button type="button" class="v819-more-btn" id="v819-btn-more" title="הוספת SMS או הזנה ידנית" aria-label="אפשרויות הוספה נוספות">⋯</button>
          </div>
        </div>

        <div class="v819-quick-add-bar" id="v819-quick-add-bar" style="display:none">
          <button type="button" class="v819-quick-add-btn" id="v80-btn-sms">💬 הדבק SMS / וואטסאפ</button>
          <button type="button" class="v819-quick-add-btn" id="v80-btn-manual">✍️ הזנה ידנית</button>
        </div>
      </header>

      <div class="v80-drawer" id="v81-insights-drawer" style="display:none"></div>

      <div class="v80-drawer" id="v80-sms-drawer" style="display:none">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px">
          <strong style="font-size:13.5px">💬 פענוח שובר מ-SMS / וואטסאפ</strong>
          <button type="button" class="v80-btn ghost sm" id="v80-paste-clip">📋 הדבק מהלוח</button>
        </div>
        <textarea class="v80-textarea" id="v80-sms-text" rows="3" placeholder="הדבק כאן הודעת שובר (קוד, תוקף, סכום או קישור)..."></textarea>
        <button type="button" class="v80-btn primary" style="width:100%" id="v80-send-sms-btn">⚡ פענח ושמור ברקע</button>
      </div>

      <div class="v80-drawer" id="v80-cfg-drawer" style="display:none">
        <div style="font-size:13px;font-weight:900;margin-bottom:8px">⚙️ חיבור Cloudflare Edge ואחסון KV</div>
        <label class="v80-label">כתובת Worker</label>
        <input class="v80-input" id="v80-cfg-url" dir="ltr" value="${escapeHtml(cfg.edgeUrl)}" placeholder="https://pulse-duo-edge.tabakman2.workers.dev" />
        <label class="v80-label">מפתח גישה (PULSE_EDGE_TOKEN)</label>
        <input class="v80-input" id="v80-cfg-tok" dir="ltr" type="password" value="${escapeHtml(cfg.edgeToken)}" placeholder="PULSE_EDGE_TOKEN" />
        <button type="button" class="v80-btn ok" style="width:100%" id="v80-cfg-save-btn">💾 שמור חיבור</button>
        <div id="v80-kv-slot"></div>
      </div>

      <div id="v81-pinned-slot"></div>
      <div id="v80-action-center-slot"></div>

      <div class="v80-seg-wrap" id="v80-seg-bar">
        <button type="button" class="v80-seg-btn" data-mode="active" id="v80-seg-active">פעילים</button>
        <button type="button" class="v80-seg-btn" data-mode="grouped" id="v80-seg-grouped">לפי עסק</button>
        <button type="button" class="v80-seg-btn" data-mode="archive" id="v80-seg-archive">מומשו</button>
      </div>

      <div class="v80-search-shell">
        <span class="v80-search-ico">🔍</span>
        <input type="search" class="v80-search-input" id="v80-search-input" placeholder="חיפוש עסק, מועדון, קוד..." autocomplete="off" />
        <div class="v819-search-tools">
          <button type="button" class="v80-search-clear" id="v80-search-clear" aria-label="נקה חיפוש">✕</button>
          <button type="button" class="v819-inline-ico-btn" id="v819-inline-select" data-v80-act="toggle-select-mode" title="בחירה מרובה">☑️</button>
          <button type="button" class="v819-inline-ico-btn" id="v819-inline-sort" data-v80-act="cycle-sort" title="שנה מיון">⇅</button>
        </div>
      </div>

      <div id="v80-filter-strip-slot"></div>
      <div id="v80-meta-bar-slot"></div>
      <div id="v80-cards-slot"></div>
      <div id="v81-bulk-bar-slot"></div>
    </section>
  `;

  root = document.getElementById('v80-wallet-root');

  // Drag & Drop Photos / PDFs right onto the wallet (iPad / Desktop)
  root.addEventListener('dragover', (e) => {
    if (e.dataTransfer?.types?.includes('Files')) { e.preventDefault(); root.classList.add('drag-over'); }
  });
  root.addEventListener('dragleave', (e) => {
    if (e.target === root) root.classList.remove('drag-over');
  });
  root.addEventListener('drop', (e) => {
    e.preventDefault();
    root.classList.remove('drag-over');
    if (e.dataTransfer?.files?.length) Promise.allSettled(enqueueFiles(e.dataTransfer.files));
  });

  // Wire persistent shell handlers ONCE
  root.querySelector('#v80-back-hub').onclick = navigateBackToHub;
  root.querySelector('#v80-btn-scan').onclick = () => triggerNativeFilePicker('instant4');
  root.querySelector('#v812-btn-batch').onclick = () => triggerNativeFilePicker('batch');
  root.querySelector('#v80-btn-manual').onclick = () => {
    uiState.addMenuOpen = false;
    updateWalletDynamicSlots(root);
    openCreateManualModal();
  };
  root.querySelector('#v819-btn-more').onclick = () => {
    uiState.addMenuOpen = !uiState.addMenuOpen;
    if (!uiState.addMenuOpen) uiState.smsOpen = false;
    updateWalletDynamicSlots(root);
  };

  const syncBtn = root.querySelector('#v81-sync-btn');
  syncBtn.onclick = async () => {
    syncBtn.classList.add('spinning');
    triggerHaptic('tap');
    await refreshVouchersFromCloud();
    setTimeout(() => syncBtn.classList.remove('spinning'), 650);
    showToast('☁️ ארנק השוברים מסונכרן', 'ok');
  };

  root.querySelector('#v81-toggle-insights').onclick = () => {
    uiState.insightsOpen = !uiState.insightsOpen;
    if (uiState.insightsOpen) { uiState.smsOpen = false; uiState.cfgOpen = false; }
    updateWalletDynamicSlots(root);
  };
  root.querySelector('#v80-btn-sms').onclick = () => {
    uiState.smsOpen = !uiState.smsOpen;
    uiState.addMenuOpen = false;
    if (uiState.smsOpen) { uiState.cfgOpen = false; uiState.insightsOpen = false; }
    updateWalletDynamicSlots(root);
    if (uiState.smsOpen) setTimeout(() => root.querySelector('#v80-sms-text')?.focus(), 40);
  };
  root.querySelector('#v80-toggle-cfg').onclick = () => {
    uiState.cfgOpen = !uiState.cfgOpen;
    if (uiState.cfgOpen) {
      uiState.smsOpen = false;
      uiState.insightsOpen = false;
      const latestCfg = getPulseConfig();
      const uInp = root.querySelector('#v80-cfg-url');
      const tInp = root.querySelector('#v80-cfg-tok');
      if (uInp && document.activeElement !== uInp) uInp.value = latestCfg.edgeUrl;
      if (tInp && document.activeElement !== tInp) tInp.value = latestCfg.edgeToken;
      refreshStorageStats(false).catch(() => {});
    }
    updateWalletDynamicSlots(root);
  };

  root.querySelector('#v80-paste-clip').onclick = async () => {
    try {
      const txt = await navigator.clipboard.readText();
      const ta = root.querySelector('#v80-sms-text');
      if (ta && txt) { ta.value = txt; showToast('📋 הודבק מהלוח', 'ok'); }
      else showToast('הלוח ריק', 'info');
    } catch {
      showToast('לחץ ארוך בתיבה ← הדבק', 'info');
      root.querySelector('#v80-sms-text')?.focus();
    }
  };

  bindAsyncButton(root.querySelector('#v80-send-sms-btn'), 'שולח...', async () => {
    const ta = root.querySelector('#v80-sms-text');
    const val = ta?.value || '';
    if (!val.trim()) { showToast('נא להדביק טקסט שובר', 'error'); return; }
    await enqueueText(val);
    if (ta) ta.value = '';
    uiState.smsOpen = false;
    updateWalletDynamicSlots(root);
  });

  root.querySelector('#v80-cfg-save-btn').onclick = () => {
    saveEdgeOverrides({
      edgeUrl: root.querySelector('#v80-cfg-url').value,
      edgeToken: root.querySelector('#v80-cfg-tok').value
    });
    uiState.cfgOpen = false;
    showToast('✅ חיבור ה-Edge נשמר', 'ok');
    refreshStorageStats(false).catch(() => {});
    updateWalletDynamicSlots(root);
  };

  root.querySelectorAll('#v80-seg-bar [data-mode]').forEach((btn) => {
    btn.onclick = () => {
      uiState.viewMode = btn.dataset.mode;
      uiState.selectMode = false;
      uiState.selectedIds.clear();
      updateWalletDynamicSlots(root);
    };
  });

  const searchInp = root.querySelector('#v80-search-input');
  const clearBtn = root.querySelector('#v80-search-clear');
  searchInp.value = uiState.search;
  clearBtn.style.display = uiState.search ? 'flex' : 'none';
  searchInp.addEventListener('input', () => {
    uiState.search = searchInp.value;
    clearBtn.style.display = uiState.search ? 'flex' : 'none';
    updateWalletDynamicSlots(root);
  });
  clearBtn.onclick = () => {
    uiState.search = '';
    searchInp.value = '';
    clearBtn.style.display = 'none';
    updateWalletDynamicSlots(root);
    searchInp.focus();
  };

  // Native iOS-Style Long-Press Gesture (420ms press-and-hold on any voucher card -> Full Quick-Info Peek)
  let lpTimer = null;
  let lpPressTimer = null;
  let lpCardEl = null;
  let lpStartX = 0;
  let lpStartY = 0;
  let suppressClickUntil = 0;

  const cancelLongPress = () => {
    if (lpTimer) { clearTimeout(lpTimer); lpTimer = null; }
    if (lpPressTimer) { clearTimeout(lpPressTimer); lpPressTimer = null; }
    if (lpCardEl) { lpCardEl.classList.remove('is-pressing'); lpCardEl = null; }
  };

  root.addEventListener('pointerdown', (e) => {
    if (e.button && e.button !== 0) return;
    if (uiState.selectMode) return;
    if (e.target.closest('button, a, input, textarea')) return;
    const card = e.target.closest('.v80-pass-card[data-vid]');
    if (!card) return;
    cancelLongPress();
    lpCardEl = card;
    lpStartX = e.clientX || 0;
    lpStartY = e.clientY || 0;
    const vid = card.dataset.vid;
    lpPressTimer = setTimeout(() => {
      if (lpCardEl === card) card.classList.add('is-pressing');
    }, 140);
    lpTimer = setTimeout(() => {
      cancelLongPress();
      const targetV = voucherState.vouchers.find((x) => x.id === vid);
      if (targetV) {
        suppressClickUntil = Date.now() + 650;
        triggerHaptic('tap');
        openQuickInfoModal(targetV);
      }
    }, 420);
  }, { passive: true });

  root.addEventListener('pointermove', (e) => {
    if (!lpTimer) return;
    const dx = Math.abs((e.clientX || 0) - lpStartX);
    const dy = Math.abs((e.clientY || 0) - lpStartY);
    if (dx > 10 || dy > 10) cancelLongPress();
  }, { passive: true });

  root.addEventListener('pointerup', cancelLongPress, { passive: true });
  root.addEventListener('pointercancel', cancelLongPress, { passive: true });
  root.addEventListener('scroll', cancelLongPress, { passive: true });
  root.addEventListener('contextmenu', (e) => {
    if (e.target.closest('.v80-pass-card[data-vid]') && !e.target.closest('input, textarea')) {
      e.preventDefault();
    }
  });

  // Single delegated click handler for all dynamic cards, filters, stacks, split-pay & bulk mode
  root.addEventListener('click', async (e) => {
    if (Date.now() < suppressClickUntil) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    const target = e.target.closest('[data-v80-act]');
    if (!target) return;
    const act = target.dataset.v80Act;
    const vid = target.dataset.vid || '';
    const v = vid ? voucherState.vouchers.find((x) => x.id === vid) : null;

    if (act === 'set-filter') {
      uiState.viewMode = 'active';
      uiState.filter = target.dataset.val || 'all';
      uiState.insightsOpen = false;
      updateWalletDynamicSlots(root);
      return;
    }
    if (act === 'cycle-sort') {
      const idx = SORT_CYCLE.findIndex((s) => s.id === uiState.sortBy);
      uiState.sortBy = SORT_CYCLE[(idx + 1) % SORT_CYCLE.length].id;
      updateWalletDynamicSlots(root);
      return;
    }
    if (act === 'toggle-select-mode') {
      uiState.selectMode = !uiState.selectMode;
      uiState.selectedIds.clear();
      updateWalletDynamicSlots(root);
      return;
    }
    if (act === 'toggle-select' && vid) {
      if (uiState.selectedIds.has(vid)) uiState.selectedIds.delete(vid);
      else uiState.selectedIds.add(vid);
      triggerHaptic('tap');
      updateWalletDynamicSlots(root);
      return;
    }
    if (act === 'bulk-redeem') {
      if (uiState.bulkBusy) return;
      const chosen = voucherState.vouchers.filter((x) => uiState.selectedIds.has(x.id));
      if (!chosen.length) return;
      uiState.bulkBusy = true;
      uiState.selectMode = false;
      uiState.selectedIds.clear();
      updateWalletDynamicSlots(root);
      try { await bulkMarkRedeemed(chosen); } finally { uiState.bulkBusy = false; }
      return;
    }
    if (act === 'bulk-delete') {
      if (uiState.bulkBusy) return;
      const chosen = voucherState.vouchers.filter((x) => uiState.selectedIds.has(x.id));
      if (!chosen.length) return;
      if (!window.confirm(`למחוק לצמיתות ${chosen.length} שוברים נבחרים?`)) return;
      uiState.bulkBusy = true;
      uiState.selectMode = false;
      uiState.selectedIds.clear();
      updateWalletDynamicSlots(root);
      try { await bulkDeleteVouchers(chosen); } finally { uiState.bulkBusy = false; }
      return;
    }
    if (act === 'clean-duplicates') {
      await cleanAllExactDuplicates();
      return;
    }
    if (act === 'drain-queue') {
      await drainQueueNow();
      return;
    }
    if (act === 'cancel-all-processing') {
      if (!window.confirm('לבטל את כל השוברים שבעיבוד ובתור כרגע?')) return;
      await cancelAllVoucherProcessing();
      return;
    }
    if (act === 'blitz-review') {
      const first = getActionableVouchers()[0];
      if (first) openReviewModal(first);
      return;
    }
    if (act === 'toggle-group') {
      const gKey = target.dataset.gkey || '';
      const wasOpen = target.dataset.gopen === '1';
      uiState.groupOpenState.set(gKey, !wasOpen);
      updateWalletDynamicSlots(root);
      return;
    }
    if (act === 'open-multipay') {
      e.stopPropagation();
      const gKey = target.dataset.gkey || '';
      const gLabel = target.dataset.glabel || gKey;
      const items = voucherState.vouchers.filter((x) =>
        isVoucherActive(x) &&
        ((getCanonicalMerchantKey(x) || '__unnamed__') === gKey)
      );
      openMultiPayModal(gLabel, items);
      return;
    }
    if (act === 'purge-archive-imgs') { purgeRedeemedImages(); return; }
    if (act === 'open-scan') { triggerNativeFilePicker(); return; }
    if (act === 'open-manual') { openCreateManualModal(); return; }

    if (!v) return;
    e.stopPropagation();

    if (act === 'open') {
      if (isVoucherActive(v) && (v.status === 'queued' || v.status === 'processing' || isVoucherTrulyActionable(v))) {
        openReviewModal(v);
      } else {
        openCheckoutModal(v);
      }
    } else if (act === 'quick-info') {
      openQuickInfoModal(v);
    } else if (act === 'pin') {
      toggleVoucherPin(v);
    } else if (act === 'review') {
      openReviewModal(v);
    } else if (act === 'partial') {
      openCheckoutModal(v, { openPartial: true });
    } else if (act === 'copy-code') {
      copyTextWithFeedback(String(v.code || '').replace(/\s+/g, ''), 'קוד שובר', target);
    } else if (act === 'copy-cvv') {
      copyTextWithFeedback(v.securityCode, 'CVV', target);
    } else if (act === 'redeem') {
      markVoucherRedeemed(v, { purgeImage: false });
    } else if (act === 'restore') {
      restoreVoucherActive(v);
    } else if (act === 'retry') {
      retryVoucherScan(v.id);
    } else if (act === 'cancel-single') {
      if (v.status === 'failed' || window.confirm('לבטל ולמחוק שובר זה מהתור?')) {
        await deleteVoucherCompletely(v);
        showToast('🗑️ השובר הוסר', 'info');
      }
    }
  });

  return root;
}

function updateWalletDynamicSlots(root) {
  if (!root) return;
  uiState.renderCount++;
  const ds = getWalletDataset();
  const cfg = getPulseConfig();
  // Prune stale selectedIds against live vouchers
  if (uiState.selectedIds.size > 0) {
    const liveIds = new Set(voucherState.vouchers.map((v) => v.id));
    for (const sid of Array.from(uiState.selectedIds)) {
      if (!liveIds.has(sid)) uiState.selectedIds.delete(sid);
    }
  }
  if (uiState.groupOpenState.size > 80) uiState.groupOpenState.clear();

  // 1. Toggle Drawers
  const insDrawer = root.querySelector('#v81-insights-drawer');
  const smsDrawer = root.querySelector('#v80-sms-drawer');
  const cfgDrawer = root.querySelector('#v80-cfg-drawer');
  const showCfg = uiState.cfgOpen || !cfg.edgeToken;
  if (insDrawer) {
    insDrawer.style.display = uiState.insightsOpen ? 'block' : 'none';
    if (uiState.insightsOpen) insDrawer.innerHTML = buildInsightsDrawerHtml(ds);
  }
  const quickAddBar = root.querySelector('#v819-quick-add-bar');
  if (quickAddBar) quickAddBar.style.display = uiState.addMenuOpen ? 'flex' : 'none';
  if (smsDrawer) smsDrawer.style.display = uiState.smsOpen ? 'block' : 'none';
  if (cfgDrawer) cfgDrawer.style.display = showCfg ? 'block' : 'none';
  root.querySelector('#v819-btn-more')?.classList.toggle('active', uiState.addMenuOpen || uiState.smsOpen);
  root.querySelector('#v81-toggle-insights')?.classList.toggle('active', uiState.insightsOpen);
  root.querySelector('#v80-btn-sms')?.classList.toggle('active', uiState.smsOpen);
  root.querySelector('#v80-toggle-cfg')?.classList.toggle('active', showCfg);

  if (showCfg) {
    const kvSlot = root.querySelector('#v80-kv-slot');
    if (kvSlot) {
      kvSlot.innerHTML = buildKvMeterHtml();
      const swBtn = kvSlot.querySelector('#v80-sweep-btn');
      if (swBtn) swBtn.onclick = async () => { showToast('🧹 סורק KV ואוכף FIFO...', 'info'); await refreshStorageStats(true); };
    }
  }

  // 2. Compact Hero Metrics (Zero stacked alert pills; urgent 7d whisper badge inline only when needed)
  const heroMetrics = root.querySelector('#v80-hero-metrics');
  if (heroMetrics) {
    heroMetrics.innerHTML = `
      <div class="v80-hero-total">${escapeHtml(formatIlsShort(ds.activeTotalAgorot))}</div>
      <div class="v80-hero-sub">
        ${ds.active.length} פעילים${ds.monthSavedAgorot > 0 ? ` • נחסכו ${escapeHtml(formatIlsShort(ds.monthSavedAgorot))}` : ''}
        ${ds.expiring7Count > 0 ? `<button type="button" class="v819-exp-inline" data-v80-act="set-filter" data-val="expiring">🚨 ${ds.expiring7Count} פג השבוע</button>` : ''}
      </div>
    `;
  }

  // 3. Pinned "Ready for Checkout" Shelf (Only visible when 1+ pinned vouchers exist!)
  const pinSlot = root.querySelector('#v81-pinned-slot');
  if (pinSlot) {
    if (!ds.pinned.length || uiState.viewMode === 'archive') {
      pinSlot.innerHTML = '';
    } else {
      pinSlot.innerHTML = `
        <div class="v81-pinned-shelf">
          <div class="v81-pinned-title">⭐ מוכן לקופה עכשיו (${ds.pinned.length})</div>
          <div class="v81-pinned-row">
            ${ds.pinned.map((v) => {
              const b = getBrandTheme(v);
              const name = getVoucherDisplayName(v);
              const amt = Number(v.amountAgorot) > 0 ? formatIlsShort(v.amountAgorot) : '🎁 הטבה';
              return `
                <div class="v81-pin-card" style="background:${b.grad}" data-v80-act="open" data-vid="${escapeHtml(v.id)}">
                  <div style="display:flex;align-items:center;justify-content:space-between;gap:6px">
                    <span style="font-size:13.5px;font-weight:900;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${b.icon} ${escapeHtml(name)}</span>
                  </div>
                  <div style="display:flex;align-items:baseline;justify-content:space-between;gap:8px">
                    <strong style="font-size:21px;line-height:1">${escapeHtml(amt)}</strong>
                    <span style="font-size:11px;font-weight:800;opacity:0.9">לקופה ←</span>
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        </div>
      `;
    }
  }

  // 4. Dynamic Live Action Center
  const acSlot = root.querySelector('#v80-action-center-slot');
  if (acSlot) {
    const hasInFlight = ds.uploadingQ > 0 || ds.processing.length > 0 || ds.queued.length > 0;
    const hasAttn = ds.attention.length > 0;
    const existingDups = findExactDuplicateVouchers();
    const hasDups = existingDups.length > 0;
    if (!hasInFlight && !hasAttn && !hasDups) {
      acSlot.innerHTML = '';
    } else {
      const liveBits = [];
      if (ds.uploadingQ > 0) liveBits.push(`📤 מעלה ${ds.uploadingQ}`);
      if (ds.processing.length > 0) liveBits.push(`⚡ מפענח ${ds.processing.length}`);
      if (ds.queued.length > 0) liveBits.push(`⏳ בתור ${ds.queued.length}`);
      acSlot.innerHTML = `
        <div class="v80-action-center" style="padding:9px 11px;gap:7px">
          ${hasInFlight ? `
            <div class="v80-ac-row">
              <span>${liveBits.join(' • ')}</span>
              <div style="display:flex;align-items:center;gap:5px">
                ${ds.queued.length > 0 && ds.processing.length === 0
                  ? '<button type="button" class="v80-btn primary sm" data-v80-act="drain-queue">⚡ עבד</button>'
                  : ''}
                <button type="button" class="v80-btn danger sm" data-v80-act="cancel-all-processing">🛑 בטל הכל</button>
              </div>
            </div>
            <div class="v80-progress-bar"><div class="v80-progress-indet"></div></div>
          ` : ''}
          ${hasDups ? `
            <div class="v80-ac-row">
              <span>♻️ ${existingDups.length === 1 ? 'נמצא שובר כפול' : `נמצאו ${existingDups.length} כפולים`}</span>
              <button type="button" class="v80-btn danger sm" data-v80-act="clean-duplicates">🗑️ נקה</button>
            </div>
          ` : ''}
          ${hasAttn ? `
            <button type="button" class="v819-attn-strip" data-v80-act="blitz-review">
              <span>⚠️ ${ds.attention.length === 1 ? 'שובר אחד לאימות' : `${ds.attention.length} שוברים לאימות`}</span>
              <span>טפל ‹</span>
            </button>
          ` : ''}
        </div>
      `;
    }
  }

  // 5. Segmented Control Counters
  const segA = root.querySelector('#v80-seg-active');
  const segG = root.querySelector('#v80-seg-grouped');
  const segR = root.querySelector('#v80-seg-archive');
  if (segA) { segA.textContent = `פעילים (${ds.active.length})`; segA.classList.toggle('active', uiState.viewMode === 'active'); }
  if (segG) { segG.textContent = 'לפי עסק'; segG.classList.toggle('active', uiState.viewMode === 'grouped'); }
  if (segR) { segR.textContent = `מומשו (${ds.archived.length})`; segR.classList.toggle('active', uiState.viewMode === 'archive'); }

  // 6. Filter Strip
  const filterSlot = root.querySelector('#v80-filter-strip-slot');
  if (filterSlot) {
    if (uiState.viewMode !== 'active') {
      filterSlot.innerHTML = '';
    } else {
      const catCounts = new Map();
      for (const v of ds.active) {
        const c = v.category || 'אחר';
        catCounts.set(c, (catCounts.get(c) || 0) + 1);
      }
      const pills = [
        { val: 'all', label: 'הכל', count: ds.active.length },
        ...(ds.expiring7Count > 0
          ? [{ val: 'expiring', label: '🚨 פג השבוע', count: ds.expiring7Count }]
          : (ds.expiring30Count > 0 ? [{ val: 'expiring', label: '⏳ תוקף קרוב', count: ds.expiring30Count }] : [])),
        ...VOUCHER_CATEGORIES
          .filter((c) => (catCounts.get(c.id) || 0) > 0)
          .map((c) => ({ val: c.id, label: `${c.icon} ${c.short}`, count: catCounts.get(c.id) }))
      ];
      if (!pills.some((p) => p.val === uiState.filter)) uiState.filter = 'all';

      filterSlot.innerHTML = pills.length <= 2 && uiState.filter === 'all' ? '' : `
        <div class="v80-filter-strip">
          ${pills.map((p) => `
            <button type="button" class="v80-fchip ${uiState.filter === p.val ? 'active' : ''}" data-v80-act="set-filter" data-val="${escapeHtml(p.val)}">
              <span>${p.label}</span>
              <span class="v80-fchip-cnt">${p.count}</span>
            </button>
          `).join('')}
        </div>
      `;
    }
  }

  // 7. Bulk Bar Slot
  const bulkSlot = root.querySelector('#v81-bulk-bar-slot');
  if (bulkSlot) {
    if (!uiState.selectMode) {
      bulkSlot.innerHTML = '';
    } else {
      const n = uiState.selectedIds.size;
      bulkSlot.innerHTML = `
        <div class="v81-bulk-bar">
          <span style="font-size:13px;font-weight:900">${n === 0 ? 'בחר שוברים' : `נבחרו ${n}`}</span>
          <div style="display:flex;gap:6px">
            <button type="button" class="v80-btn ok sm" data-v80-act="bulk-redeem" ${n === 0 ? 'disabled' : ''}>✓ מומשו</button>
            <button type="button" class="v80-btn danger sm" data-v80-act="bulk-delete" ${n === 0 ? 'disabled' : ''}>🗑️ מחק</button>
            <button type="button" class="v80-btn ghost sm" style="color:#fff" data-v80-act="toggle-select-mode">ביטול</button>
          </div>
        </div>
      `;
    }
  }

  // 8. Meta + Sort Bar & Main Cards Area
  const metaSlot = root.querySelector('#v80-meta-bar-slot');
  const cardsSlot = root.querySelector('#v80-cards-slot');
  if (!metaSlot || !cardsSlot) return;

  if (uiState.viewMode !== 'active') {
    uiState.lastCardsSig = '';
    const isb = root.querySelector('#v819-inline-sort');
    const isel = root.querySelector('#v819-inline-select');
    if (isb) isb.style.display = 'none';
    if (isel) isel.style.display = 'none';
  }
  if (uiState.viewMode === 'archive') {
    const items = filterAndSortVouchers(ds.archived, { filter: 'all', search: uiState.search, sortBy: 'newest', includeArchive: true });
    const withImgs = ds.archived.filter((v) => v.imageId || v.storage?.hasDisplayImage).length;
    metaSlot.innerHTML = `
      <div class="v80-archive-banner">
        <div>
          <div style="font-size:11.5px;font-weight:800;opacity:0.7">סה״כ מומשו ונחסכו ${ds.monthSavedAgorot > 0 ? `(${formatIlsShort(ds.monthSavedAgorot)} החודש)` : ''}</div>
          <div class="v81-arch-total">${escapeHtml(formatIlsShort(ds.archivedTotalAgorot))} (${ds.archived.length} שוברים)</div>
        </div>
        ${withImgs > 0 ? `<button type="button" class="v80-btn ghost sm" data-v80-act="purge-archive-imgs">🧹 נקה ${withImgs} תמונות</button>` : ''}
      </div>
    `;
    cardsSlot.innerHTML = items.length
      ? `<div class="v80-card-list">${items.map((v) => buildPassCardHtml(v, { isArchive: true })).join('')}</div>`
      : `<div class="v80-empty"><div style="font-size:32px;margin-bottom:6px">🏆</div><strong>אין שוברים ממומשים תואמים</strong></div>`;
    hydrateCardThumbnails(cardsSlot);
    return;
  }

  if (uiState.viewMode === 'grouped') {
    const items = filterAndSortVouchers(ds.active, { filter: 'all', search: uiState.search, sortBy: 'amount' });
    const groups = new Map();
    for (const v of items) {
      const key = getCanonicalMerchantKey(v) || '__unnamed__';
      const label = getCanonicalMerchantLabel(v) || 'ללא שם עסק';
      if (!groups.has(key)) groups.set(key, { key, name: label, items: [], totalAgorot: 0, brand: getBrandTheme(v) });
      const g = groups.get(key);
      g.items.push(v);
      g.totalAgorot += Math.max(0, Number(v.amountAgorot) || 0);
    }
    const sortedGroups = Array.from(groups.values()).sort((a, b) => (b.totalAgorot - a.totalAgorot) || (b.items.length - a.items.length));
    metaSlot.innerHTML = `
      <div class="v80-meta-bar">
        <span class="v80-meta-count">${sortedGroups.length} בתי עסק • ${items.length} שוברים</span>
      </div>
    `;
    if (!sortedGroups.length) {
      cardsSlot.innerHTML = `<div class="v80-empty"><div style="font-size:32px;margin-bottom:6px">🗂️</div><strong>אין שוברים להצגה</strong></div>`;
      return;
    }
    cardsSlot.innerHTML = `
      <div class="v80-card-list">
        ${sortedGroups.map((g) => {
          const isOpen = uiState.groupOpenState.has(g.key) ? uiState.groupOpenState.get(g.key) : (sortedGroups.length <= 3);
          const moneyItems = g.items.filter((x) => Number(x.amountAgorot) > 0);
          return `
            <div class="v80-stack-card">
              <div class="v80-stack-hdr" data-v80-act="toggle-group" data-gkey="${escapeHtml(g.key)}" data-gopen="${isOpen ? '1' : '0'}">
                <div style="display:flex;align-items:center;gap:10px;min-width:0">
                  <span style="width:42px;height:42px;border-radius:13px;background:${g.brand.grad};color:#fff;display:flex;align-items:center;justify-content:center;font-size:18px;font-weight:900;flex-shrink:0">${g.brand.icon}</span>
                  <div style="min-width:0">
                    <div style="font-size:16px;font-weight:900;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escapeHtml(g.name)}</div>
                    <div style="font-size:12px;opacity:0.74;font-weight:700">${g.items.length === 1 ? 'שובר אחד' : `${g.items.length} שוברים`}</div>
                  </div>
                </div>
                <div style="display:flex;align-items:center;gap:7px;flex-shrink:0">
                  ${moneyItems.length >= 2 ? `<button type="button" class="v80-btn ok sm" data-v80-act="open-multipay" data-gkey="${escapeHtml(g.key)}" data-glabel="${escapeHtml(g.name)}">🧮 פצל קנייה</button>` : ''}
                  <strong style="font-size:19px">${g.totalAgorot > 0 ? escapeHtml(formatIlsShort(g.totalAgorot)) : '🎁'}</strong>
                  <span style="font-size:13px;opacity:0.65">${isOpen ? '▲' : '▼'}</span>
                </div>
              </div>
              ${isOpen ? `<div class="v80-stack-body">${g.items.map((v) => buildPassCardHtml(v)).join('')}</div>` : ''}
            </div>
          `;
        }).join('')}
      </div>
    `;
    hydrateCardThumbnails(cardsSlot);
    return;
  }

  // Active List Mode (v8.1.11: Zero redundant meta-bar + signature diffing skips redundant innerHTML rebuilds!)
  const items = filterAndSortVouchers(ds.active, { filter: uiState.filter, search: uiState.search, sortBy: uiState.sortBy });
  const sortMeta = SORT_CYCLE.find((s) => s.id === uiState.sortBy) || SORT_CYCLE[0];
  const shortSortMap = { expiry: '⇅ תוקף', amount: '⇅ סכום', newest: '⇅ חדש', alpha: '⇅ א-ב' };
  const inlineSortBtn = root.querySelector('#v819-inline-sort');
  const inlineSelBtn = root.querySelector('#v819-inline-select');
  if (inlineSortBtn) {
    inlineSortBtn.style.display = 'inline-flex';
    inlineSortBtn.textContent = shortSortMap[sortMeta.id] || '⇅';
  }
  if (inlineSelBtn) {
    inlineSelBtn.style.display = items.length >= 2 ? 'inline-flex' : 'none';
    inlineSelBtn.classList.toggle('active', uiState.selectMode);
  }
  metaSlot.innerHTML = '';

  const nowSecBucket = Math.floor(Date.now() / 2000);
  const cardsSig = [
    uiState.selectMode ? 'S1' : 'S0',
    uiState.filter,
    uiState.sortBy,
    uiState.search,
    ...items.map((v) => {
      const hasCountdown = v.status === 'queued' && (Number(v.nextAttemptAtMs) || 0) > Date.now();
      return `${v.id}|${v.status}|${v.updatedAt || ''}|${v.amountAgorot || 0}|${v.pinned ? 1 : 0}|${uiState.selectedIds.has(v.id) ? 1 : 0}|${hasCountdown ? nowSecBucket : 0}`;
    })
  ].join('~');

  if (cardsSig === uiState.lastCardsSig && cardsSlot.childElementCount > 0) {
    uiState.skippedCardRenders++;
    hydrateCardThumbnails(cardsSlot);
    return;
  }
  uiState.lastCardsSig = cardsSig;

  if (!items.length) {
    const isFiltered = Boolean(uiState.search || uiState.filter !== 'all');
    cardsSlot.innerHTML = `
      <div class="v80-empty">
        <div style="font-size:38px;margin-bottom:8px">${isFiltered ? '🔎' : '🎟️'}</div>
        <div style="font-size:16px;font-weight:900;margin-bottom:6px">${isFiltered ? 'לא נמצאו שוברים תואמים' : 'ארנק השוברים שלכם מוכן'}</div>
        <div style="font-size:13px;opacity:0.78;margin-bottom:14px">${isFiltered ? 'נסה לנקות את החיפוש או לשנות סינון' : 'העלה צילומי מסך, PDF או הדבק SMS — ה-AI יחלץ קוד, CVV ותוקף וייצר ברקוד Code 128 אוטומטית'}</div>
        ${isFiltered
          ? '<button type="button" class="v80-btn ghost" data-v80-act="set-filter" data-val="all">הצג את כל השוברים</button>'
          : '<div style="display:flex;gap:8px;justify-content:center"><button type="button" class="v80-btn primary" data-v80-act="open-scan">📷 סרוק שובר ראשון</button><button type="button" class="v80-btn ghost" data-v80-act="open-manual">✍️ הוסף ידנית</button></div>'}
      </div>
    `;
    return;
  }

  cardsSlot.innerHTML = `<div class="v80-card-list">${items.map((v) => buildPassCardHtml(v)).join('')}</div>`;
  hydrateCardThumbnails(cardsSlot);
}

export function renderWalletTab() {
  injectWalletStyles();
  const main = document.getElementById('main-root');
  if (!main) return;
  const root = ensureWalletShell(main);
  updateWalletDynamicSlots(root);
}

// =========================================================================
// Hub Vouchers Tile Upgrade (1-Tap Scan + 1-Tap Pinned Checkout Launch + Status)
// =========================================================================
function findHubVouchersTile() {
  const main = document.getElementById('main-root');
  if (!main) return null;
  const exact = main.querySelector('.hub-tile[data-peek="vouchers"], [data-tile="vouchers"], [data-peek="vouchers"]');
  if (exact) return exact;
  if (window.app && window.app.tab && window.app.tab !== 'hub') return null;
  for (const el of main.querySelectorAll('.hub-tile, .hub-card, .tile')) {
    const txt = (el.textContent || '').trim();
    if (txt.includes('שוברים') && txt.length < 700) return el;
  }
  return null;
}

export function enhanceHubVouchersTile() {
  injectWalletStyles();
  const tile = findHubVouchersTile();
  if (!tile) return;

  // Hide ONLY legacy add/scan/batch voucher buttons in the Hub tile (never touch open-voucher / peek-open-voucher or mic buttons!)
  tile.querySelectorAll('button, [data-act]').forEach((el) => {
    if (el.closest('#v79-hub-vouchers-bar')) return;
    const act = String(el.dataset?.act || '');
    if (act === 'v681-open-voucher' || act === 'v681-peek-open-voucher') return;
    const txt = (el.textContent || '').trim();
    const isLegacyVoucherAct = /(?:batch[-_]?voucher|add[-_]?voucher|new[-_]?voucher|scan[-_]?voucher|open[-_]?batch)/i.test(act);
    const isLegacyAddLabel = el.tagName === 'BUTTON' && txt.length <= 28 && !txt.includes('🎤') && /^(?:[+➕📷📦⚡]\s*)?(?:שובר(?:\s*חדש)?|הוסף\s*שובר|באץ׳|סרוק|עד\s*4)/.test(txt);
    if (isLegacyVoucherAct || isLegacyAddLabel) {
      el.style.display = 'none';
    }
  });
  if (getComputedStyle(tile).position === 'static') {
    tile.style.position = 'relative';
  }

  let cornerBadge = tile.querySelector('#v812-hub-corner-badge');
  if (!cornerBadge) {
    cornerBadge = document.createElement('span');
    cornerBadge.id = 'v812-hub-corner-badge';
    cornerBadge.className = 'v812-hub-corner-badge';
    cornerBadge.style.display = 'none';
    tile.appendChild(cornerBadge);
  }

  let bar = tile.querySelector('#v79-hub-vouchers-bar');
  if (!bar) {
    bar = document.createElement('div');
    bar.id = 'v79-hub-vouchers-bar';
    bar.className = 'v79-hub-bar';
    bar.innerHTML = `
      <button type="button" class="v812-hub-pin-inline" id="v81-hub-pin-trigger" style="display:none"></button>
      <div class="v812-split-capsule hub" role="group" aria-label="סריקת שוברים">
        <button type="button" class="v812-cap-half instant" id="v812-hub-scan-instant">⚡ עד 4</button>
        <span class="v812-cap-div" aria-hidden="true"></span>
        <button type="button" class="v812-cap-half batch" id="v812-hub-scan-batch">📦 באץ׳</button>
      </div>
    `;
    tile.appendChild(bar);

    const stopOnly = (e) => { e.stopPropagation(); };
    for (const sel of ['#v812-hub-scan-instant', '#v812-hub-scan-batch', '#v81-hub-pin-trigger']) {
      const btn = bar.querySelector(sel);
      btn.addEventListener('pointerdown', stopOnly);
      btn.addEventListener('touchstart', stopOnly, { passive: true });
    }
    bar.querySelector('#v812-hub-scan-instant').onclick = (e) => {
      e.preventDefault(); e.stopPropagation(); triggerNativeFilePicker('instant4');
    };
    bar.querySelector('#v812-hub-scan-batch').onclick = (e) => {
      e.preventDefault(); e.stopPropagation(); triggerNativeFilePicker('batch');
    };
    bar.querySelector('#v81-hub-pin-trigger').onclick = (e) => {
      e.preventDefault(); e.stopPropagation();
      const firstPinned = getWalletDataset().pinned[0];
      if (firstPinned) openCheckoutModal(firstPinned);
    };
  }

  // Detect any visible top-left corner action/mic button in the Hub tile so cornerBadge never overlaps it
  let hasCornerBtn = false;
  for (const b of tile.querySelectorAll('button')) {
    if (bar.contains(b)) continue;
    if (b.style.display === 'none') continue;
    const cs = getComputedStyle(b);
    if (cs.display !== 'none' && cs.visibility !== 'hidden') { hasCornerBtn = true; break; }
  }

  const ds = getWalletDataset();
  const firstPin = ds.pinned[0] || null;
  const pinLabel = firstPin
    ? `⭐ ${getVoucherDisplayName(firstPin)}${Number(firstPin.amountAgorot) > 0 ? ` (${formatIlsShort(firstPin.amountAgorot)})` : ''} ‹`
    : '';

  // Compact single-line corner badge (0px vertical height added to Hub tile!)
  let cornerText = '';
  if (ds.uploadingQ > 0) cornerText = `📤 ${ds.uploadingQ}`;
  else if (ds.processing.length > 0) cornerText = `⚡ ${ds.processing.length}`;
  else if (ds.queued.length > 0) cornerText = `⏳ ${ds.queued.length}`;
  else if (ds.attention.length > 0) cornerText = `⚠️ ${ds.attention.length}`;
  else if (ds.expiring7Count > 0) cornerText = `🚨 ${ds.expiring7Count}`;

  const hasWarn = ds.attention.length > 0 || ds.expiring7Count > 0;
  const sig = `${hasWarn ? 'W' : 'N'}|${hasCornerBtn ? 'M1' : 'M0'}|${pinLabel}|${cornerText}`;
  if (bar.dataset.sig === sig) return;
  bar.dataset.sig = sig;

  const pinBtn = bar.querySelector('#v81-hub-pin-trigger');
  if (pinBtn) {
    pinBtn.textContent = pinLabel;
    pinBtn.style.display = pinLabel ? 'block' : 'none';
  }
  cornerBadge.textContent = cornerText;
  cornerBadge.className = `v812-hub-corner-badge${hasWarn ? ' warn' : ''}${hasCornerBtn ? ' offset-mic' : ''}`;
  cornerBadge.style.display = cornerText ? 'inline-block' : 'none';
}

export function getWalletViewDiag() {
  return {
    viewMode: uiState.viewMode,
    renderCount: uiState.renderCount,
    skippedCardRenders: uiState.skippedCardRenders,
    selectedCount: uiState.selectedIds.size,
    groupOpenEntries: uiState.groupOpenState.size
  };
}

export function renderWalletOrHub() {
  const oldFab = document.getElementById('v78-fab-bar');
  if (oldFab) oldFab.remove();
  if (window.app?.tab === 'vouchers') {
    renderWalletTab();
  } else {
    enhanceHubVouchersTile();
  }
}
