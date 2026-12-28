// Pulse Duo v8.9.2 — Calm Wallet View (1-Tap Code Bar, Smart 3-Tier Expiry, Dynamic Descriptions, Persisted Stacking, <48 KB)
import {
  VOUCHER_CATEGORIES, getCanonicalMerchantLabel, getCanonicalMerchantKey,
  getVoucherDisplayName, isVoucherActive, isVoucherTrulyActionable,
  formatIlsShort, formatIlsWhole, escapeHtml, getPulseConfig, saveEdgeOverrides, triggerHaptic
} from './config.js';
import {
  voucherState, setVoucherOpener, getActionableVouchers, enqueueFiles, enqueueSameOrderFiles, enqueueText,
  toggleVoucherPin, retryVoucherScan, drainQueueNow, cancelAllVoucherProcessing, deleteVoucherCompletely, markVoucherRedeemed, restoreVoucherActive,
  bulkMarkRedeemed, bulkDeleteVouchers, purgeRedeemedImages,
  refreshStorageStats, refreshVouchersFromCloud,
  findExactDuplicateVouchers, cleanAllExactDuplicates
} from './queue-service.js';
import {
  showToast, bindAsyncButton, copyTextWithFeedback, closeModal, registerSubModalCleaner,
  openCheckoutModal, openQuickInfoModal, openReviewModal, openCreateManualModal
} from './ui-modals.js';
import { svgIco, injectWalletStyles } from './wallet-styles.js';
import {
  getWalletDataset, filterAndSortVouchers,
  buildCalmSingleCardHtml, buildMerchantStackCardHtml, buildInsightsDrawerHtml, buildKvMeterHtml
} from './wallet-cards.js';

const STACK_PREF_KEY = 'ra_vw_stack_v1';
function readSavedStackPref() {
  try { return localStorage.getItem(STACK_PREF_KEY) === '1'; } catch { return false; }
}

const uiState = {
  viewMode: 'active',
  stackByMerchant: readSavedStackPref(),
  filter: 'all',
  sortBy: 'expiry',
  search: '',
  menuOpen: false,
  smsOpen: false,
  cfgOpen: false,
  insightsOpen: false,
  lastCardsSig: '',
  renderCount: 0,
  skippedCardRenders: 0,
  selectMode: false,
  bulkBusy: false,
  selectedIds: new Set()
};

const SORT_CYCLE = [
  { id: 'expiry', label: 'תוקף' },
  { id: 'amount', label: 'סכום' },
  { id: 'newest', label: 'חדש' },
  { id: 'alpha',  label: 'א-ב' }
];

export function setWalletFilter(filterName = 'all') {
  uiState.viewMode = 'active';
  uiState.filter = filterName || 'all';
}

let pendingPickerMode = 'auto';
let tempSameOrderPreviewUrls = [];

function revokeSameOrderPreviews() {
  for (const u of tempSameOrderPreviewUrls) {
    try { URL.revokeObjectURL(u); } catch {}
  }
  tempSameOrderPreviewUrls = [];
}

function onSubModalKeyDown(e) {
  if (e.key === 'Escape') closeWalletSubModal();
}

function closeWalletSubModal() {
  document.removeEventListener('keydown', onSubModalKeyDown);
  revokeSameOrderPreviews();
  document.getElementById('vw-sub-modal')?.remove();
}

// Register cleaner so modal-core's closeModal() also cleans listeners + preview URLs (P1-2)
registerSubModalCleaner(closeWalletSubModal);

setVoucherOpener((id) => {
  closeWalletSubModal();
  const target = voucherState.vouchers.find((v) => v.id === id);
  if (target) openCheckoutModal(target);
});

function openSameOrderChoiceModal(files) {
  closeModal();
  const list = Array.from(files || []).filter(Boolean).slice(0, 4);
  if (list.length < 2) return;

  const thumbs = list.map((f) => {
    const isImg = /^image\//i.test(f.type || '');
    if (!isImg) return '<div class="vw-so-thumb-pdf">PDF</div>';
    const u = URL.createObjectURL(f);
    tempSameOrderPreviewUrls.push(u);
    return `<img class="vw-so-thumb" src="${u}" alt="" />`;
  }).join('');

  const wrap = document.createElement('div');
  wrap.id = 'vw-sub-modal';
  wrap.className = 'v80-backdrop';
  wrap.setAttribute('data-v82-flex-stage', '1');
  wrap.innerHTML = `
    <div class="v80-sheet vw-sheet-clean" role="dialog" aria-modal="true">
      <div class="v80-grabber"></div>
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px">
        <strong style="font-size:16px">נבחרו ${list.length} צילומים</strong>
        <button type="button" class="vw-ico-btn" id="vw-so-close" aria-label="סגור">${svgIco('close', 16)}</button>
      </div>
      <div class="vw-so-strip">${thumbs}</div>
      <div style="display:flex;flex-direction:column;gap:9px;margin-top:14px">
        <button type="button" class="vw-choice-btn primary" id="vw-so-same">
          <div class="vw-choice-ico">${svgIco('layers', 20)}</div>
          <div class="vw-choice-txt">
            <strong>צילומים של אותה הזמנה (איחוד)</strong>
            <span>מתאים לטוב+ / 2 צילומים להזמנה אחת — מפענח יחד ומסנן כפילויות</span>
          </div>
        </button>
        <button type="button" class="vw-choice-btn" id="vw-so-sep">
          <div class="vw-choice-ico">${svgIco('camera', 20)}</div>
          <div class="vw-choice-txt">
            <strong>${list.length} שוברים נפרדים</strong>
            <span>מעבד כל תמונה כשובר עצמאי במקביל</span>
          </div>
        </button>
      </div>
    </div>
  `;
  wrap.addEventListener('click', (e) => { if (e.target === wrap) closeWalletSubModal(); });
  document.body.appendChild(wrap);
  document.addEventListener('keydown', onSubModalKeyDown);

  const jumpToWalletTop = () => {
    uiState.viewMode = 'active';
    uiState.filter = 'all';
    uiState.search = '';
    const searchInp = document.getElementById('v80-search-input');
    if (searchInp) searchInp.value = '';
    const clearBtn = document.getElementById('v80-search-clear');
    if (clearBtn) clearBtn.style.display = 'none';
    navigateToVouchersTab({ filter: 'all' });
    try { window.scrollTo({ top: 0, behavior: 'smooth' }); } catch {}
  };

  wrap.querySelector('#vw-so-close').onclick = closeWalletSubModal;
  wrap.querySelector('#vw-so-same').onclick = () => {
    triggerHaptic('ok');
    closeWalletSubModal();
    enqueueSameOrderFiles(list).catch(() => {});
    jumpToWalletTop();
  };
  wrap.querySelector('#vw-so-sep').onclick = () => {
    triggerHaptic('tap');
    closeWalletSubModal();
    Promise.allSettled(enqueueFiles(list, '', { mode: 'instant4', forceQueue: false }));
    jumpToWalletTop();
  };
}

function openAddVoucherSheet() {
  closeModal();
  const wrap = document.createElement('div');
  wrap.id = 'vw-sub-modal';
  wrap.className = 'v80-backdrop';
  wrap.setAttribute('data-v82-flex-stage', '1');
  wrap.innerHTML = `
    <div class="v80-sheet vw-sheet-clean" role="dialog" aria-modal="true">
      <div class="v80-grabber"></div>
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:12px">
        <strong style="font-size:16px">הוספת שובר</strong>
        <button type="button" class="vw-ico-btn" id="vw-add-close" aria-label="סגור">${svgIco('close', 16)}</button>
      </div>
      <div style="display:flex;flex-direction:column;gap:9px">
        <button type="button" class="vw-choice-btn primary" id="vw-add-photos">
          <div class="vw-choice-ico">${svgIco('camera', 20)}</div>
          <div class="vw-choice-txt">
            <strong>צילום מסך / תמונות / PDF</strong>
            <span>תמונה 1 מיד · 2–4 עם בחירת איחוד הזמנה · 5+ אוטומטית ברקע</span>
          </div>
        </button>
        <button type="button" class="vw-choice-btn" id="vw-add-sms">
          <div class="vw-choice-ico">${svgIco('sms', 20)}</div>
          <div class="vw-choice-txt">
            <strong>הדבק הודעת SMS / וואטסאפ</strong>
            <span>חילוץ אוטומטי של קוד, סכום ותוקף מטקסט</span>
          </div>
        </button>
        <button type="button" class="vw-choice-btn" id="vw-add-manual">
          <div class="vw-choice-ico">${svgIco('edit', 20)}</div>
          <div class="vw-choice-txt">
            <strong>הזנה ידנית מהירה</strong>
            <span>הקלדת עסק, יתרה והדבקת קוד ב-3 שניות</span>
          </div>
        </button>
      </div>
    </div>
  `;
  wrap.addEventListener('click', (e) => { if (e.target === wrap) closeWalletSubModal(); });
  document.body.appendChild(wrap);
  document.addEventListener('keydown', onSubModalKeyDown);

  wrap.querySelector('#vw-add-close').onclick = closeWalletSubModal;
  wrap.querySelector('#vw-add-photos').onclick = () => {
    closeWalletSubModal();
    triggerNativeFilePicker('auto');
  };
  wrap.querySelector('#vw-add-sms').onclick = () => {
    closeWalletSubModal();
    uiState.smsOpen = true;
    uiState.cfgOpen = false;
    uiState.insightsOpen = false;
    uiState.menuOpen = false;
    navigateToVouchersTab();
    const root = document.getElementById('v80-wallet-root');
    if (root) {
      updateWalletDynamicSlots(root);
      setTimeout(() => root.querySelector('#v80-sms-text')?.focus(), 60);
    }
  };
  wrap.querySelector('#vw-add-manual').onclick = () => {
    closeWalletSubModal();
    openCreateManualModal();
  };
}

function handlePickedFilesSmart(fileList, requestedMode = 'auto') {
  const files = Array.from(fileList || []).filter(Boolean);
  if (!files.length) return;
  const cfg = getPulseConfig();
  if (!cfg.edgeToken) {
    uiState.cfgOpen = true;
    navigateToVouchersTab();
    showToast('⚙️ נדרש להגדיר פעם אחת את מפתח ה-Edge (PULSE_EDGE_TOKEN)', 'error');
    return;
  }
  const allAreImages = files.every((f) => /^image\//i.test(f.type || ''));
  if (requestedMode !== 'batch' && files.length >= 2 && files.length <= 4 && allAreImages) {
    openSameOrderChoiceModal(files);
    return;
  }
  const runMode = (requestedMode === 'batch' || files.length > 4) ? 'batch' : 'instant4';
  Promise.allSettled(enqueueFiles(files, '', { mode: runMode, forceQueue: runMode === 'batch' }));
  uiState.viewMode = 'active';
  uiState.filter = 'all';
  uiState.search = '';
  const searchInp = document.getElementById('v80-search-input');
  if (searchInp) searchInp.value = '';
  const clearBtn = document.getElementById('v80-search-clear');
  if (clearBtn) clearBtn.style.display = 'none';
  navigateToVouchersTab({ filter: 'all' });
  try { window.scrollTo({ top: 0, behavior: 'smooth' }); } catch {}
}

export function triggerNativeFilePicker(mode = 'auto') {
  pendingPickerMode = (typeof mode === 'string' && mode === 'batch') ? 'batch' : 'auto';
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
        const picked = Array.from(e.target.files);
        e.target.value = '';
        handlePickedFilesSmart(picked, pendingPickerMode);
      } else {
        e.target.value = '';
      }
    });
    document.body.appendChild(inp);
  }
  inp.value = '';
  inp.click();
}

export function navigateToVouchersTab(opts = {}) {
  document.body.classList.remove('se-tab-active');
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
  document.body.classList.remove('se-tab-active');
  closeWalletSubModal();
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
  if (!navigateToVouchersTab()) openAddVoucherSheet();
}

function ensureWalletShell(main) {
  let root = document.getElementById('v80-wallet-root');
  if (root && main.contains(root)) return root;

  const cfg = getPulseConfig();
  main.innerHTML = `
    <section id="v80-wallet-root">
      <header class="vw-hero">
        <div class="vw-hero-top">
          <span class="vw-hero-label">ארנק שוברים</span>
          <button type="button" class="vw-ico-btn" id="vw-btn-menu" title="תפריט ואפשרויות" aria-label="תפריט">${svgIco('more', 18)}</button>
        </div>
        <div class="vw-balance-block" id="v80-hero-metrics"></div>
        <button type="button" class="vw-add-btn" id="vw-btn-add">
          ${svgIco('plus', 18)}
          <span>הוסף שובר</span>
        </button>
      </header>

      <div class="vw-drawer" id="vw-menu-drawer" style="display:none">
        <div class="vw-menu-grid">
          <button type="button" class="vw-menu-item" id="v81-toggle-insights">${svgIco('chart', 16)}<span>תובנות וחיסכון</span></button>
          <button type="button" class="vw-menu-item" id="v81-sync-btn">${svgIco('refresh', 16)}<span>רענן ענן</span></button>
          <button type="button" class="vw-menu-item" id="vw-toggle-stack">${svgIco('layers', 16)}<span id="vw-stack-lbl">קיבוץ לפי עסק</span></button>
          <button type="button" class="vw-menu-item" id="v819-inline-select" data-v80-act="toggle-select-mode">${svgIco('checkSq', 16)}<span>בחירה מרובה</span></button>
          <button type="button" class="vw-menu-item" id="v80-toggle-cfg" style="grid-column:span 2">${svgIco('settings', 16)}<span>הגדרות Edge ואחסון KV</span></button>
        </div>
      </div>

      <div class="vw-drawer" id="v81-insights-drawer" style="display:none"></div>

      <div class="vw-drawer" id="v80-sms-drawer" style="display:none">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px">
          <strong style="font-size:13.5px">פענוח שובר מ-SMS / וואטסאפ</strong>
          <div style="display:flex;gap:6px">
            <button type="button" class="v80-btn ghost sm" id="v80-paste-clip">הדבק</button>
            <button type="button" class="vw-ico-btn" data-v80-act="close-drawers" aria-label="סגור">${svgIco('close', 14)}</button>
          </div>
        </div>
        <textarea class="v80-textarea" id="v80-sms-text" rows="3" placeholder="הדבק כאן הודעת שובר (קוד, תוקף, סכום או קישור)..."></textarea>
        <button type="button" class="v80-btn primary" style="width:100%" id="v80-send-sms-btn">פענח ושמור</button>
      </div>

      <div class="vw-drawer" id="v80-cfg-drawer" style="display:none">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px">
          <strong style="font-size:13.5px">חיבור Cloudflare Edge ואחסון KV</strong>
          <button type="button" class="vw-ico-btn" data-v80-act="close-drawers" aria-label="סגור">${svgIco('close', 14)}</button>
        </div>
        <label class="v80-label">כתובת Worker</label>
        <input class="v80-input" id="v80-cfg-url" dir="ltr" value="${escapeHtml(cfg.edgeUrl)}" placeholder="https://pulse-duo-edge.tabakman2.workers.dev" />
        <label class="v80-label">מפתח גישה (PULSE_EDGE_TOKEN)</label>
        <input class="v80-input" id="v80-cfg-tok" dir="ltr" type="password" value="${escapeHtml(cfg.edgeToken)}" placeholder="PULSE_EDGE_TOKEN" />
        <button type="button" class="v80-btn ok" style="width:100%" id="v80-cfg-save-btn">שמור חיבור</button>
        <div id="v80-kv-slot"></div>
      </div>

      <div id="v81-pinned-slot"></div>
      <div id="v80-action-center-slot"></div>

      <div class="vw-tabs" id="v80-seg-bar">
        <button type="button" class="vw-tab" data-mode="active" id="v80-seg-active">פעילים</button>
        <button type="button" class="vw-tab" data-mode="archive" id="v80-seg-archive">מומשו</button>
      </div>

      <div class="vw-search-bar">
        <span class="vw-search-ico">${svgIco('search', 16)}</span>
        <input type="search" class="vw-search-input" id="v80-search-input" placeholder="חיפוש עסק, מועדון או קוד..." autocomplete="off" />
        <button type="button" class="vw-search-clear" id="v80-search-clear" aria-label="נקה חיפוש">${svgIco('close', 13)}</button>
        <button type="button" class="vw-sort-pill" id="v819-inline-sort" data-v80-act="cycle-sort" title="שנה מיון">${svgIco('sort', 13)}<span id="vw-sort-lbl">תוקף</span></button>
      </div>

      <div id="v80-filter-strip-slot"></div>
      <div id="v80-meta-bar-slot"></div>
      <div id="v80-cards-slot"></div>
      <div id="v81-bulk-bar-slot"></div>
    </section>
  `;

  root = document.getElementById('v80-wallet-root');

  root.addEventListener('dragover', (e) => {
    if (e.dataTransfer?.types?.includes('Files')) { e.preventDefault(); root.classList.add('drag-over'); }
  });
  root.addEventListener('dragleave', (e) => {
    if (e.target === root) root.classList.remove('drag-over');
  });
  root.addEventListener('drop', (e) => {
    e.preventDefault();
    root.classList.remove('drag-over');
    if (e.dataTransfer?.files?.length) handlePickedFilesSmart(e.dataTransfer.files, 'auto');
  });

  root.querySelector('#vw-btn-add').onclick = () => { triggerHaptic('tap'); openAddVoucherSheet(); };
  root.querySelector('#vw-btn-menu').onclick = () => {
    uiState.menuOpen = !uiState.menuOpen;
    if (uiState.menuOpen) { uiState.smsOpen = false; uiState.insightsOpen = false; uiState.cfgOpen = false; }
    updateWalletDynamicSlots(root);
  };
  root.querySelector('#v81-sync-btn').onclick = async () => {
    uiState.menuOpen = false;
    updateWalletDynamicSlots(root);
    triggerHaptic('tap');
    await refreshVouchersFromCloud();
    showToast('☁️ ארנק השוברים מסונכרן', 'ok');
  };
  root.querySelector('#v81-toggle-insights').onclick = () => {
    uiState.insightsOpen = !uiState.insightsOpen;
    uiState.menuOpen = false;
    uiState.smsOpen = false;
    uiState.cfgOpen = false;
    updateWalletDynamicSlots(root);
  };
  root.querySelector('#vw-toggle-stack').onclick = () => {
    uiState.stackByMerchant = !uiState.stackByMerchant;
    try { localStorage.setItem(STACK_PREF_KEY, uiState.stackByMerchant ? '1' : '0'); } catch {}
    uiState.menuOpen = false;
    uiState.lastCardsSig = '';
    triggerHaptic('tap');
    updateWalletDynamicSlots(root);
  };
  root.querySelector('#v80-toggle-cfg').onclick = () => {
    uiState.cfgOpen = !uiState.cfgOpen;
    uiState.menuOpen = false;
    uiState.smsOpen = false;
    uiState.insightsOpen = false;
    if (uiState.cfgOpen) {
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
      uiState.lastCardsSig = '';
      updateWalletDynamicSlots(root);
    };
  });

  const searchInp = root.querySelector('#v80-search-input');
  const clearBtn = root.querySelector('#v80-search-clear');
  searchInp.value = uiState.search;
  clearBtn.style.display = uiState.search ? 'inline-flex' : 'none';
  searchInp.addEventListener('input', () => {
    uiState.search = searchInp.value;
    clearBtn.style.display = uiState.search ? 'inline-flex' : 'none';
    updateWalletDynamicSlots(root);
  });
  clearBtn.onclick = () => {
    uiState.search = '';
    searchInp.value = '';
    clearBtn.style.display = 'none';
    updateWalletDynamicSlots(root);
    searchInp.focus();
  };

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
    const card = e.target.closest('.vw-card[data-vid]');
    if (!card) return;
    cancelLongPress();
    lpCardEl = card;
    lpStartX = e.clientX || 0;
    lpStartY = e.clientY || 0;
    const vid = card.dataset.vid;
    lpPressTimer = setTimeout(() => { if (lpCardEl === card) card.classList.add('is-pressing'); }, 140);
    lpTimer = setTimeout(() => {
      cancelLongPress();
      const targetV = voucherState.vouchers.find((x) => x.id === vid);
      if (targetV) {
        suppressClickUntil = Date.now() + 650;
        triggerHaptic('tap');
        closeWalletSubModal();
        openQuickInfoModal(targetV);
      }
    }, 420);
  }, { passive: true });

  root.addEventListener('pointermove', (e) => {
    if (!lpTimer) return;
    if (Math.abs((e.clientX || 0) - lpStartX) > 10 || Math.abs((e.clientY || 0) - lpStartY) > 10) cancelLongPress();
  }, { passive: true });
  root.addEventListener('pointerup', cancelLongPress, { passive: true });
  root.addEventListener('pointercancel', cancelLongPress, { passive: true });
  root.addEventListener('scroll', cancelLongPress, { passive: true });
  root.addEventListener('contextmenu', (e) => {
    if (e.target.closest('.vw-card[data-vid]') && !e.target.closest('input, textarea')) e.preventDefault();
  });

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

    if (act === 'close-drawers') {
      uiState.menuOpen = false;
      uiState.insightsOpen = false;
      uiState.smsOpen = false;
      uiState.cfgOpen = false;
      updateWalletDynamicSlots(root);
      return;
    }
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
      triggerHaptic('tap');
      updateWalletDynamicSlots(root);
      return;
    }
    if (act === 'toggle-select-mode') {
      uiState.selectMode = !uiState.selectMode;
      uiState.menuOpen = false;
      uiState.selectedIds.clear();
      uiState.lastCardsSig = '';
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
    if (act === 'clean-duplicates') { await cleanAllExactDuplicates(); return; }
    if (act === 'drain-queue') { await drainQueueNow(); return; }
    if (act === 'cancel-all-processing') {
      if (!window.confirm('לבטל את כל השוברים שבעיבוד ובתור כרגע?')) return;
      await cancelAllVoucherProcessing();
      return;
    }
    if (act === 'blitz-review') {
      const first = getActionableVouchers()[0];
      if (first) { closeWalletSubModal(); openReviewModal(first); }
      return;
    }
    if (act === 'purge-archive-imgs') { purgeRedeemedImages(); return; }
    if (act === 'open-scan') { openAddVoucherSheet(); return; }
    if (act === 'open-manual') { closeWalletSubModal(); openCreateManualModal(); return; }

    if (!v) return;
    e.stopPropagation();

    if (act === 'open') {
      closeWalletSubModal();
      if (isVoucherActive(v) && (v.status === 'queued' || v.status === 'processing' || isVoucherTrulyActionable(v))) {
        openReviewModal(v);
      } else {
        openCheckoutModal(v);
      }
    } else if (act === 'quick-info') {
      closeWalletSubModal();
      openQuickInfoModal(v);
    } else if (act === 'pin') {
      toggleVoucherPin(v);
    } else if (act === 'review') {
      closeWalletSubModal();
      openReviewModal(v);
    } else if (act === 'partial') {
      closeWalletSubModal();
      openCheckoutModal(v, { openPartial: true });
    } else if (act === 'copy-code') {
      const lbl = target.querySelector('.vw-code-act') || target;
      target.classList.add('is-copied');
      setTimeout(() => { if (target.isConnected) target.classList.remove('is-copied'); }, 1450);
      copyTextWithFeedback(String(v.code || '').replace(/\s+/g, ''), 'קוד שובר', lbl);
    } else if (act === 'copy-cvv') {
      const lbl = target.querySelector('.vw-cvv-val') || target;
      target.classList.add('is-copied');
      setTimeout(() => { if (target.isConnected) target.classList.remove('is-copied'); }, 1450);
      copyTextWithFeedback(v.securityCode, 'CVV', lbl);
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

  if (uiState.selectedIds.size > 0) {
    const liveIds = new Set(voucherState.vouchers.map((v) => v.id));
    for (const sid of Array.from(uiState.selectedIds)) {
      if (!liveIds.has(sid)) uiState.selectedIds.delete(sid);
    }
  }

  const menuDrawer = root.querySelector('#vw-menu-drawer');
  const insDrawer = root.querySelector('#v81-insights-drawer');
  const smsDrawer = root.querySelector('#v80-sms-drawer');
  const cfgDrawer = root.querySelector('#v80-cfg-drawer');
  const showCfg = uiState.cfgOpen || !cfg.edgeToken;

  if (menuDrawer) menuDrawer.style.display = uiState.menuOpen ? 'block' : 'none';
  if (insDrawer) {
    insDrawer.style.display = uiState.insightsOpen ? 'block' : 'none';
    if (uiState.insightsOpen) insDrawer.innerHTML = buildInsightsDrawerHtml(ds);
  }
  if (smsDrawer) smsDrawer.style.display = uiState.smsOpen ? 'block' : 'none';
  if (cfgDrawer) cfgDrawer.style.display = showCfg ? 'block' : 'none';

  root.querySelector('#vw-btn-menu')?.classList.toggle('active', uiState.menuOpen);
  const stackBtn = root.querySelector('#vw-toggle-stack');
  const stackLbl = root.querySelector('#vw-stack-lbl');
  if (stackBtn) stackBtn.classList.toggle('active', uiState.stackByMerchant);
  if (stackLbl) stackLbl.textContent = uiState.stackByMerchant ? 'קיבוץ לפי עסק: פעיל' : 'קיבוץ לפי עסק: כבוי';

  if (showCfg) {
    const kvSlot = root.querySelector('#v80-kv-slot');
    if (kvSlot) {
      kvSlot.innerHTML = buildKvMeterHtml();
      const swBtn = kvSlot.querySelector('#v80-sweep-btn');
      if (swBtn) swBtn.onclick = async () => { showToast('🧹 סורק KV ואוכף FIFO...', 'info'); await refreshStorageStats(true); };
    }
  }

  const heroMetrics = root.querySelector('#v80-hero-metrics');
  if (heroMetrics) {
    const activeIlsNum = Math.round((Number(ds.activeTotalAgorot) || 0) / 100).toLocaleString('he-IL');
    heroMetrics.innerHTML = `
      <div class="vw-balance-num"><span class="vw-currency">₪</span>${escapeHtml(activeIlsNum)}</div>
      <div class="vw-balance-sub">
        <span>${ds.active.length} פעילים${ds.archivedTotalAgorot > 0 ? ` · נחסכו ${escapeHtml(formatIlsWhole(ds.archivedTotalAgorot))}` : ''}</span>
        ${ds.expiring7Count > 0 ? `<button type="button" class="vw-exp-whisper" data-v80-act="set-filter" data-val="expiring">${ds.expiring7Count} פג השבוע</button>` : ''}
      </div>
    `;
  }

  const pinSlot = root.querySelector('#v81-pinned-slot');
  if (pinSlot) {
    if (!ds.pinned.length || uiState.viewMode === 'archive') {
      pinSlot.innerHTML = '';
    } else {
      pinSlot.innerHTML = `
        <div class="vw-pinned-row">
          ${ds.pinned.map((v) => {
            const name = getVoucherDisplayName(v);
            const amt = Number(v.amountAgorot) > 0 ? formatIlsShort(v.amountAgorot) : 'הטבה';
            return `
              <button type="button" class="vw-pin-chip" data-v80-act="open" data-vid="${escapeHtml(v.id)}">
                <span class="vw-pin-dot"></span>
                <strong style="font-size:13px">${escapeHtml(name)}</strong>
                <span style="font-size:13px;font-weight:800;color:var(--vw-muted)">${escapeHtml(amt)}</span>
              </button>
            `;
          }).join('')}
        </div>
      `;
    }
  }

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
      if (ds.uploadingQ > 0) liveBits.push(`מעלה ${ds.uploadingQ}`);
      if (ds.processing.length > 0) liveBits.push(`מפענח ${ds.processing.length}`);
      if (ds.queued.length > 0) liveBits.push(`בתור ${ds.queued.length}`);
      acSlot.innerHTML = `
        <div class="vw-action-center">
          ${hasInFlight ? `
            <div class="vw-ac-row">
              <span>${liveBits.join(' · ')}</span>
              <div style="display:flex;align-items:center;gap:6px">
                ${ds.queued.length > 0 && ds.processing.length === 0
                  ? '<button type="button" class="v80-btn primary sm" data-v80-act="drain-queue">עבד עכשיו</button>'
                  : ''}
                <button type="button" class="v80-btn danger sm" data-v80-act="cancel-all-processing">בטל הכל</button>
              </div>
            </div>
            <div class="vw-progress-bar"><div class="vw-progress-indet"></div></div>
          ` : ''}
          ${hasDups ? `
            <div class="vw-ac-row">
              <span>${existingDups.length === 1 ? 'נמצא שובר כפול' : `נמצאו ${existingDups.length} כפולים`}</span>
              <button type="button" class="v80-btn danger sm" data-v80-act="clean-duplicates">נקה כפולים</button>
            </div>
          ` : ''}
          ${hasAttn ? `
            <button type="button" class="vw-attn-strip" data-v80-act="blitz-review">
              <span>${ds.attention.length === 1 ? 'שובר אחד ממתין לאימות' : `${ds.attention.length} שוברים ממתינים לאימות`}</span>
              ${svgIco('chevron', 15)}
            </button>
          ` : ''}
        </div>
      `;
    }
  }

  const segA = root.querySelector('#v80-seg-active');
  const segR = root.querySelector('#v80-seg-archive');
  if (segA) { segA.textContent = `פעילים (${ds.active.length})`; segA.classList.toggle('active', uiState.viewMode === 'active'); }
  if (segR) { segR.textContent = `מומשו (${ds.archived.length})`; segR.classList.toggle('active', uiState.viewMode === 'archive'); }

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
        { val: 'all', label: 'הכל' },
        ...(ds.expiring30Count > 0 ? [{ val: 'expiring', label: `פג בקרוב (${ds.expiring30Count})` }] : []),
        ...VOUCHER_CATEGORIES
          .filter((c) => (catCounts.get(c.id) || 0) > 0)
          .map((c) => ({ val: c.id, label: c.short }))
      ];
      if (!pills.some((p) => p.val === uiState.filter)) uiState.filter = 'all';
      filterSlot.innerHTML = (pills.length <= 2 && uiState.filter === 'all') ? '' : `
        <div class="vw-filter-strip">
          ${pills.map((p) => `
            <button type="button" class="vw-fchip ${uiState.filter === p.val ? 'active' : ''}" data-v80-act="set-filter" data-val="${escapeHtml(p.val)}">${escapeHtml(p.label)}</button>
          `).join('')}
        </div>
      `;
    }
  }

  const bulkSlot = root.querySelector('#v81-bulk-bar-slot');
  if (bulkSlot) {
    if (!uiState.selectMode) {
      bulkSlot.innerHTML = '';
    } else {
      const n = uiState.selectedIds.size;
      bulkSlot.innerHTML = `
        <div class="v81-bulk-bar">
          <span style="font-size:13px;font-weight:800">${n === 0 ? 'בחר שוברים' : `נבחרו ${n}`}</span>
          <div style="display:flex;gap:6px">
            <button type="button" class="v80-btn ok sm" data-v80-act="bulk-redeem" ${n === 0 ? 'disabled' : ''}>סמן מומש</button>
            <button type="button" class="v80-btn danger sm" data-v80-act="bulk-delete" ${n === 0 ? 'disabled' : ''}>מחק</button>
            <button type="button" class="v80-btn ghost sm" style="color:#fff" data-v80-act="toggle-select-mode">ביטול</button>
          </div>
        </div>
      `;
    }
  }

  const metaSlot = root.querySelector('#v80-meta-bar-slot');
  const cardsSlot = root.querySelector('#v80-cards-slot');
  const sortBtn = root.querySelector('#v819-inline-sort');
  const sortLbl = root.querySelector('#vw-sort-lbl');
  if (!metaSlot || !cardsSlot) return;

  if (uiState.viewMode === 'archive') {
    uiState.lastCardsSig = '';
    if (sortBtn) sortBtn.style.display = 'none';
    const items = filterAndSortVouchers(ds.archived, { filter: 'all', search: uiState.search, sortBy: 'newest', includeArchive: true });
    const withImgs = ds.archived.filter((v) => v.imageId || v.storage?.hasDisplayImage).length;
    metaSlot.innerHTML = `
      <div class="vw-archive-bar">
        <div>
          <div style="font-size:12px;color:var(--vw-muted)">סה״כ מומשו (${ds.archived.length})</div>
          <strong style="font-size:18px;color:var(--vw-ok);font-variant-numeric:tabular-nums">${escapeHtml(formatIlsWhole(ds.archivedTotalAgorot))}</strong>
        </div>
        ${withImgs > 0 ? `<button type="button" class="v80-btn ghost sm" data-v80-act="purge-archive-imgs">נקה ${withImgs} תמונות</button>` : ''}
      </div>
    `;
    cardsSlot.innerHTML = items.length
      ? `<div class="vw-list">${items.map((v) => buildCalmSingleCardHtml(v, { isArchive: true, selectMode: uiState.selectMode, selectedIds: uiState.selectedIds })).join('')}</div>`
      : '<div class="vw-empty"><strong>אין שוברים ממומשים תואמים</strong></div>';
    return;
  }

  metaSlot.innerHTML = '';
  const sortMeta = SORT_CYCLE.find((s) => s.id === uiState.sortBy) || SORT_CYCLE[0];
  if (sortBtn) sortBtn.style.display = 'inline-flex';
  if (sortLbl) sortLbl.textContent = sortMeta.label;

  const items = filterAndSortVouchers(ds.active, { filter: uiState.filter, search: uiState.search, sortBy: uiState.sortBy });
  const qTrim = String(uiState.search || '').trim();
  const isCodeSearch = /\d{3,}/.test(qTrim);
  const useStacking = uiState.stackByMerchant && !uiState.selectMode && !isCodeSearch;

  const nowSecBucket = Math.floor(Date.now() / 2000);
  const cardsSig = [
    uiState.selectMode ? 'S1' : 'S0',
    useStacking ? 'G1' : 'G0',
    uiState.filter,
    uiState.sortBy,
    qTrim,
    ...items.map((v) => {
      const hasCountdown = v.status === 'queued' && (Number(v.nextAttemptAtMs) || 0) > Date.now();
      return `${v.id}|${v.status}|${v.updatedAt || ''}|${v.amountAgorot || 0}|${v.code || ''}|${v.securityCode || ''}|${v.expiryDate || ''}|${v.title || ''}|${v.termsShort || ''}|${v.pinned ? 1 : 0}|${uiState.selectedIds.has(v.id) ? 1 : 0}|${hasCountdown ? nowSecBucket : 0}`;
    })
  ].join('~');

  if (cardsSig === uiState.lastCardsSig && cardsSlot.childElementCount > 0) {
    uiState.skippedCardRenders++;
    return;
  }
  uiState.lastCardsSig = cardsSig;

  if (!items.length) {
    const isFiltered = Boolean(qTrim || uiState.filter !== 'all');
    cardsSlot.innerHTML = `
      <div class="vw-empty">
        <div style="font-size:15.5px;font-weight:700;color:var(--vw-text);margin-bottom:6px">${isFiltered ? 'לא נמצאו שוברים תואמים' : 'הארנק ריק כרגע'}</div>
        <div style="font-size:13px;margin-bottom:14px">${isFiltered ? 'נסה לנקות את החיפוש או לשנות סינון' : 'הקש על "+ הוסף שובר" כדי לסרוק צילום מסך, SMS או להזין ידנית'}</div>
        ${isFiltered ? '<button type="button" class="v80-btn ghost sm" data-v80-act="set-filter" data-val="all">הצג הכל</button>' : ''}
      </div>
    `;
    return;
  }

  if (!useStacking) {
    cardsSlot.innerHTML = `<div class="vw-list">${items.map((v) => buildCalmSingleCardHtml(v, { selectMode: uiState.selectMode, selectedIds: uiState.selectedIds })).join('')}</div>`;
    return;
  }

  const now = Date.now();
  const topIndividuals = [];
  const groupsMap = new Map();

  for (const v of items) {
    const isSpecial = v.status === 'processing' || v.status === 'queued' || v.status === 'failed' || isVoucherTrulyActionable(v, now);
    const mKey = getCanonicalMerchantKey(v);
    if (isSpecial || !mKey) {
      topIndividuals.push(v);
      continue;
    }
    if (!groupsMap.has(mKey)) {
      groupsMap.set(mKey, { key: mKey, name: getCanonicalMerchantLabel(v) || getVoucherDisplayName(v), items: [], totalAgorot: 0 });
    }
    const g = groupsMap.get(mKey);
    g.items.push(v);
    g.totalAgorot += Math.max(0, Number(v.amountAgorot) || 0);
  }

  const groups = Array.from(groupsMap.values());
  for (const g of groups) {
    g.items.sort((a, b) => {
      const ae = a.expiryDate || '9999-99-99';
      const be = b.expiryDate || '9999-99-99';
      if (ae !== be) return ae.localeCompare(be);
      return (Number(a.amountAgorot) || 0) - (Number(b.amountAgorot) || 0);
    });
  }

  groups.sort((a, b) => {
    const ap = a.items.some((x) => x.pinned) ? 0 : 1;
    const bp = b.items.some((x) => x.pinned) ? 0 : 1;
    if (ap !== bp) return ap - bp;
    if (uiState.sortBy === 'amount') return b.totalAgorot - a.totalAgorot;
    if (uiState.sortBy === 'alpha') return a.name.localeCompare(b.name, 'he');
    if (uiState.sortBy === 'newest') {
      const am = Math.max(...a.items.map((x) => x.createdAtMs || Date.parse(x.createdAt || 0) || 0));
      const bm = Math.max(...b.items.map((x) => x.createdAtMs || Date.parse(x.createdAt || 0) || 0));
      return bm - am;
    }
    const ae = a.items[0]?.expiryDate || '9999-99-99';
    const be = b.items[0]?.expiryDate || '9999-99-99';
    if (ae !== be) return ae.localeCompare(be);
    return b.totalAgorot - a.totalAgorot;
  });

  const htmlParts = [
    ...topIndividuals.map((v) => buildCalmSingleCardHtml(v, { selectMode: uiState.selectMode, selectedIds: uiState.selectedIds })),
    ...groups.map((g) => (g.items.length > 1 ? buildMerchantStackCardHtml(g) : buildCalmSingleCardHtml(g.items[0], { selectMode: uiState.selectMode, selectedIds: uiState.selectedIds })))
  ];
  cardsSlot.innerHTML = `<div class="vw-list">${htmlParts.join('')}</div>`;
}

export function renderWalletTab() {
  injectWalletStyles();
  const main = document.getElementById('main-root');
  if (!main) return;
  const root = ensureWalletShell(main);
  updateWalletDynamicSlots(root);
}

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

  tile.querySelectorAll('button, [data-act]').forEach((el) => {
    if (el.closest('#v79-hub-vouchers-bar')) return;
    const act = String(el.dataset?.act || '');
    if (act === 'v681-open-voucher' || act === 'v681-peek-open-voucher') return;
    const txt = (el.textContent || '').trim();
    const isLegacyVoucherAct = /(?:batch[-_]?voucher|add[-_]?voucher|new[-_]?voucher|scan[-_]?voucher|open[-_]?batch)/i.test(act);
    const isLegacyAddLabel = el.tagName === 'BUTTON' && txt.length <= 28 && !txt.includes('🎤') && /^(?:[+➕📷📦⚡]\s*)?(?:שובר(?:\s*חדש)?|הוסף\s*שובר|באץ׳|סרוק|עד\s*4)/.test(txt);
    if (isLegacyVoucherAct || isLegacyAddLabel) el.style.display = 'none';
  });
  if (getComputedStyle(tile).position === 'static') tile.style.position = 'relative';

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
      <button type="button" class="vw-hub-add-btn" id="vw-hub-add-btn">${svgIco('plus', 16)}<span>הוסף שובר</span></button>
    `;
    tile.appendChild(bar);

    const stopOnly = (e) => { e.stopPropagation(); };
    for (const sel of ['#vw-hub-add-btn', '#v81-hub-pin-trigger']) {
      const btn = bar.querySelector(sel);
      btn.addEventListener('pointerdown', stopOnly);
      btn.addEventListener('touchstart', stopOnly, { passive: true });
    }
    bar.querySelector('#vw-hub-add-btn').onclick = (e) => {
      e.preventDefault(); e.stopPropagation(); triggerNativeFilePicker('auto');
    };
    bar.querySelector('#v81-hub-pin-trigger').onclick = (e) => {
      e.preventDefault(); e.stopPropagation();
      const firstPinned = getWalletDataset().pinned[0];
      if (firstPinned) openCheckoutModal(firstPinned);
    };
  }

  let hasCornerBtn = false;
  for (const b of tile.querySelectorAll('button')) {
    if (bar.contains(b) || b.style.display === 'none') continue;
    const cs = getComputedStyle(b);
    if (cs.display !== 'none' && cs.visibility !== 'hidden') { hasCornerBtn = true; break; }
  }

  const ds = getWalletDataset();
  const firstPin = ds.pinned[0] || null;
  const pinLabel = firstPin
    ? `${getVoucherDisplayName(firstPin)}${Number(firstPin.amountAgorot) > 0 ? ` · ${formatIlsShort(firstPin.amountAgorot)}` : ''} ‹`
    : '';

  let cornerText = '';
  if (ds.uploadingQ > 0) cornerText = `מעלה ${ds.uploadingQ}`;
  else if (ds.processing.length > 0) cornerText = `מפענח ${ds.processing.length}`;
  else if (ds.queued.length > 0) cornerText = `בתור ${ds.queued.length}`;
  else if (ds.attention.length > 0) cornerText = `${ds.attention.length} לאימות`;
  else if (ds.expiring7Count > 0) cornerText = `${ds.expiring7Count} פג השבוע`;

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
    stackByMerchant: uiState.stackByMerchant,
    renderCount: uiState.renderCount,
    skippedCardRenders: uiState.skippedCardRenders,
    selectedCount: uiState.selectedIds.size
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
