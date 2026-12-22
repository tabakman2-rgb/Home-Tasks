// Pulse Duo v8.7.0 — Lightweight iOS Boot Guard, Universal Flex Stage ([data-v82-flex-stage="1"]),
// Select/Time Keyboard-Lock Exclusion, itineraryOnly 0ms Snapshot Guard & Lazy Module Loader.
import { USERS, formatForeign, formatRateDisplay } from './constants.js';
import { TravelFinanceEngine } from './engines.js';

const V83_VERSION = '8.7.0';
const BOOT_SNAP_KEY = 'ra_v83_boot_snap_v1';
const TRIP_META_LS_KEY = 'ra_v86_trip_meta_v1';

const CRITICAL_IOS_CSS = "html.v83-boot-freeze #ambient-bg *,html.v83-boot-freeze .hub-tile,html.v83-boot-freeze .hub-ico{animation:none!important;transition:none!important}:root{--v82-sat:env(safe-area-inset-top,0px)}.sheet-backdrop,.peek-backdrop,[data-v82-flex-stage='1']{overscroll-behavior:contain;touch-action:pan-y}@media (hover:none) and (pointer:coarse){#sheet-root .sheet-backdrop,#peek-root .peek-backdrop{backdrop-filter:none !important;-webkit-backdrop-filter:none !important;background:rgba(10,15,30,0.56) !important;transition:none !important;animation:none !important}}html.is-kbd-open #sheet-root .sheet-backdrop,#sheet-root .sheet-backdrop.v82-kbd-active,html.v82-kbd-active #sheet-root .sheet-backdrop{position:fixed !important;top:0 !important;bottom:0 !important;left:0 !important;right:0 !important;height:auto !important;min-height:100% !important;box-sizing:border-box !important;align-items:flex-start !important;justify-content:center !important;padding-top:calc(env(safe-area-inset-top,0px) + 6px) !important;padding-bottom:0 !important;padding-left:8px !important;padding-right:8px !important;background:rgba(10,15,30,0.58) !important;backdrop-filter:none !important;-webkit-backdrop-filter:none !important;transition:none !important;overflow:hidden !important;touch-action:none !important}html.is-kbd-open #sheet-root .sheet-panel,html.v82-kbd-active #sheet-root .sheet-panel,#sheet-root .sheet-backdrop.v82-kbd-active .sheet-panel{width:100% !important;max-width:520px !important;border-radius:22px !important;max-height:var(--v82-kbd-maxh,370px) !important;padding:10px 13px 10px !important;gap:6px !important;box-shadow:0 18px 46px rgba(2,6,23,0.42),0 0 0 1px rgba(255,255,255,0.14) !important;transform:none !important;transition:none !important;will-change:auto}.v82-peek-handle{width:40px;height:4px;border-radius:999px;background:var(--border-2,rgba(148,163,184,0.55));margin:-4px auto 6px auto;opacity:0.78;touch-action:none;flex-shrink:0}html.v82-kbd-active #sheet-root .sheet-panel::before{margin-bottom:2px !important;opacity:0.45 !important}.v82-sheet-dragging{transition:none !important;user-select:none;-webkit-user-select:none}.v82-sheet-spring{transition:transform 0.22s cubic-bezier(0.22,1,0.36,1) !important}@media (hover:none) and (pointer:coarse){#sheet-root input,#sheet-root select,#sheet-root textarea,#trip-select-active,[data-v82-flex-stage='1'] input,[data-v82-flex-stage='1'] select,[data-v82-flex-stage='1'] textarea{font-size:16px !important}}.top-header .brand{min-width:0;flex:1 1 auto}.top-header .brand-title{min-width:0;overflow:hidden}.top-header .brand-title > button:first-child{min-width:0;flex-shrink:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}@keyframes v827TileFloatCrisp{0%,100%{transform:translate3d(0,0px,0)}50%{transform:translate3d(0,-3px,0)}}html.amb-anim:not(.amb-paused) .hub-tile:not(.hub-cal-compact){animation-name:v827TileFloatCrisp !important;animation-timing-function:ease-in-out !important}html.amb-anim:not(.amb-paused) .hub-tile.tile-pool .hub-ico{animation:v65IconBob 4.6s ease-in-out infinite}.hub-tile-arrow{white-space:nowrap;flex-shrink:0}.hub-cta-row .hub-cta-btn{padding:0 6px;font-size:12.5px;overflow:hidden;text-overflow:ellipsis}@media (max-width:390px){.hub-tile{padding:12px}.hub-cta-row{gap:5px}.hub-mic-btn{width:44px;min-width:44px;min-height:44px;font-size:19px}.hub-cta-row .hub-cta-btn{min-height:44px;font-size:12px}}.compact-filter{min-width:0}.compact-filter .seg-bar{min-width:0;flex:1 1 auto}.compact-filter .seg-bar button{padding:6px 6px;font-size:11.5px}.compact-filter > div:last-child{flex-shrink:0;min-width:0}.compact-filter .cat-select{max-width:114px;padding:6px 7px}.shop-hero > div:first-child{min-width:0;flex:1 1 auto}.chip-strip{-webkit-overflow-scrolling:touch}.hero-stat-box{min-width:0;overflow:hidden}.hero-stat-box strong{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.v67-scroll-viewport{overscroll-behavior:contain}.v84-task-top-acts{display:inline-flex;align-items:center;gap:5px;flex-shrink:0;min-width:0}.v84-tile-cam-btn{width:36px;height:34px;border-radius:11px;display:inline-flex;align-items:center;justify-content:center;font-size:16.5px;line-height:1;background:rgba(79,70,229,0.11);border:1.5px solid rgba(79,70,229,0.24);color:var(--indigo);box-shadow:0 2px 6px rgba(79,70,229,0.10);flex-shrink:0}.v84-tile-cam-btn:active{transform:scale(0.92)}html.dark .v84-tile-cam-btn{background:rgba(99,102,241,0.22);border-color:rgba(129,140,248,0.36);color:#c7d2fe}@media (max-width:390px){.v84-tile-cam-btn{width:34px;height:34px;font-size:15.5px;border-radius:10px}.v84-task-top-acts{gap:4px}.v84-task-top-acts .hub-tile-arrow{font-size:11px}}";

if (typeof document !== 'undefined') {
  const root = document.documentElement;
  if (!root.classList.contains('v83-boot-done') && !root.classList.contains('v83-boot-freeze')) {
    root.classList.add('v83-boot-freeze');
    const release = () => {
      root.classList.remove('v83-boot-freeze');
      root.classList.add('v83-boot-done');
    };
    setTimeout(() => {
      if (typeof requestAnimationFrame === 'function') requestAnimationFrame(release);
      else release();
    }, 580);
  }
}

function injectCriticalIOSCss() {
  if (typeof document === 'undefined') return;
  if (window.__PD_TURBO_BUNDLE__) return;
  if (document.getElementById('v83-ios-core-css')) return;
  const st = document.createElement('style');
  st.id = 'v83-ios-core-css';
  st.textContent = CRITICAL_IOS_CSS;
  document.head.appendChild(st);
}

// =========================================================================
// Stage 2 + 5 Shared Guard: Active Expense Trip (Strictly Excludes itineraryOnly)
// Ensures Apple Pay (?new=auto-expense), Home Boot, and 0ms Boot Snapshot
// are NEVER hijacked by an Israeli day-trip (itineraryOnly: true).
// =========================================================================
function loadTripMetaGuardMap() {
  try {
    const raw = JSON.parse(localStorage.getItem(TRIP_META_LS_KEY) || '{}');
    return (raw && typeof raw === 'object' && !Array.isArray(raw)) ? raw : {};
  } catch { return {}; }
}

function saveTripMetaGuardMap(m) {
  try { localStorage.setItem(TRIP_META_LS_KEY, JSON.stringify(m || {})); } catch {}
}

const EXT_TRIP_FIELDS = ['itineraryOnly', 'timezone', 'morningBriefing', 'sheetId', 'salesTaxPct', 'baseCity', 'prefs', 'legs', 'vault'];

function extractExtTripMeta(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const out = {};
  let hasAny = false;
  for (const k of EXT_TRIP_FIELDS) {
    if (raw[k] !== undefined && raw[k] !== null && raw[k] !== '' && raw[k] !== false) {
      if (Array.isArray(raw[k]) && !raw[k].length) continue;
      if (typeof raw[k] === 'object' && !Array.isArray(raw[k]) && !Object.keys(raw[k]).length) continue;
      out[k] = raw[k];
      hasAny = true;
    }
  }
  return hasAny ? out : null;
}

function reattachGuardTripMeta(app) {
  if (!app?.tripsMap) return;
  const m = loadTripMetaGuardMap();
  let dirty = false;
  for (const [tid, t] of Object.entries(app.tripsMap)) {
    if (!t) continue;
    const saved = m[tid] || {};
    for (const k of EXT_TRIP_FIELDS) {
      if (t[k] === undefined && saved[k] !== undefined) {
        t[k] = saved[k];
      } else if (t[k] !== undefined && JSON.stringify(saved[k]) !== JSON.stringify(t[k])) {
        if (!m[tid]) m[tid] = {};
        m[tid][k] = t[k];
        dirty = true;
      }
    }
  }
  if (dirty) saveTripMetaGuardMap(m);
}

export function getActiveExpenseTrip(app) {
  if (!app) return null;
  reattachGuardTripMeta(app);
  if (typeof TravelFinanceEngine?.getActiveExpenseTrip === 'function') {
    return TravelFinanceEngine.getActiveExpenseTrip(app.tripsList || app.tripsMap || app.trips);
  }
  const m = loadTripMetaGuardMap();
  let list = [];
  if (Array.isArray(app.tripsList) && app.tripsList.length) {
    list = app.tripsList;
  } else if (app.tripsMap && typeof app.tripsMap === 'object') {
    list = Object.values(app.tripsMap);
  } else if (app.trips && typeof app.trips === 'object') {
    list = Array.isArray(app.trips) ? app.trips : Object.values(app.trips);
  }
  return list.find((t) => t && t.id && (t.status === 'active' || t.isActive || t.active) && !t.itineraryOnly && !m[t.id]?.itineraryOnly) || null;
}

function formatPoolSnippetQuick(trip, sum, activeUser = 'ronen') {
  const o = sum?.pool?.owners;
  if (!o) return `מתוך ${formatForeign(sum.pool.depositedCents, trip.currency)}`;
  const order = activeUser === 'adi' ? ['adi', 'ronen', 'joint'] : ['ronen', 'adi', 'joint'];
  const parts = [];
  for (const k of order) {
    const rem = o[k]?.remainingCents || 0;
    if (rem > 0) {
      const name = k === 'joint' ? 'משותף' : (k === activeUser ? 'שלך' : USERS[k].name);
      parts.push(`${name} ${formatForeign(rem, trip.currency)}`);
    }
  }
  if (!parts.length) return `אין מזומן טעון • שער ₪${formatRateDisplay(sum.pool.weightedRate)}`;
  return parts.join(' • ');
}

function installIOSPopupHardening(app) {
  if (typeof window === 'undefined' || window.__v825PopupHardeningInstalled) return;
  window.__v825PopupHardeningInstalled = true;
  window.__v82PopupHardeningInstalled = true;

  let cachedSat = -1;
  const getSafeAreaTopPx = () => {
    if (cachedSat >= 0) return cachedSat;
    try {
      const probe = document.createElement('div');
      probe.style.cssText = 'position:fixed;top:0;left:0;width:0;height:env(safe-area-inset-top, 0px);visibility:hidden;pointer-events:none;';
      document.body.appendChild(probe);
      const h = Math.round(probe.getBoundingClientRect().height || 0);
      probe.remove();
      cachedSat = h;
      return h;
    } catch {
      return 0;
    }
  };

  let lastKbdVvH = 0;
  let swapVerifyTimer = null;

  const getActiveFlexStage = () => {
    const stages = document.querySelectorAll('[data-v82-flex-stage="1"]');
    for (let i = stages.length - 1; i >= 0; i--) {
      const el = stages[i];
      if (el && el.isConnected && el.offsetParent !== null) return el;
    }
    return null;
  };

  const getModalContainer = (el) => {
    if (!el || !el.closest) return null;
    return el.closest('#sheet-root') || el.closest('[data-v82-flex-stage="1"]');
  };

  // Strictly true ONLY for text-keyboard inputs; excludes <select> and <input type="time|date|datetime-local">
  // so native iOS wheel pickers never trigger text-keyboard compression or card jumps.
  const isTextLikeModalInput = (el) => {
    if (!el || !getModalContainer(el)) return false;
    if (el.tagName === 'TEXTAREA') return !el.disabled && !el.readOnly;
    if (el.tagName !== 'INPUT' || el.disabled || el.readOnly) return false;
    const t = String(el.type || 'text').toLowerCase();
    return t === 'text' || t === 'number' || t === 'search' || t === 'tel' || t === 'email' || t === 'url' || t === 'password';
  };

  const snapWindowTopIfLocked = () => {
    const hasFlexStage = Boolean(getActiveFlexStage());
    const isLocked = (app.sheet && document.body.classList.contains('modal-open'))
      || hasFlexStage
      || document.body.classList.contains('pd-it-open');
    if (!isLocked) return;
    if (window.scrollY !== 0 || document.documentElement.scrollTop !== 0) {
      try { window.scrollTo(0, 0); } catch {}
    }
  };

  const armUniversalSwapHold = (ms = 480) => {
    const until = Date.now() + ms;
    app._v82InputSwapUntil = Math.max(app._v82InputSwapUntil || 0, until);
    app._v82KbdHoldUntil = Math.max(app._v82KbdHoldUntil || 0, until);
    if (swapVerifyTimer) clearTimeout(swapVerifyTimer);
    swapVerifyTimer = setTimeout(() => {
      swapVerifyTimer = null;
      syncViewport();
    }, ms + 35);
  };

  const syncViewport = () => {
    const vv = window.visualViewport;
    const root = document.documentElement;
    if (!vv) return;
    snapWindowTopIfLocked();

    const bd = document.querySelector('#sheet-root .sheet-backdrop');
    const flexStage = getActiveFlexStage();
    const hasSheet = Boolean(app.sheet);
    const hasModal = Boolean(hasSheet || flexStage);

    const baseH = Math.max(window.innerHeight || 0, document.documentElement.clientHeight || 0);
    const rawVvH = Math.max(220, Math.round(vv.height));
    const sat = getSafeAreaTopPx();
    const activeEl = document.activeElement;
    const textInputFocused = isTextLikeModalInput(activeEl);
    const isMobileViewport = (window.innerWidth < 768) || Boolean(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);

    const now = Date.now();
    const inputSwapActive = Boolean(hasModal && app._v82InputSwapUntil && now < app._v82InputSwapUntil);
    const holdActive = Boolean(hasModal && app._v82KbdHoldUntil && now < app._v82KbdHoldUntil);
    const heightDrop = baseH - rawVvH;

    // Select & time/date inputs do NOT open a text keyboard — ignore minor height changes when they are focused
    const pickerFocused = Boolean(
      activeEl &&
      getModalContainer(activeEl) &&
      (activeEl.tagName === 'SELECT' || (activeEl.tagName === 'INPUT' && /^(?:time|date|datetime-local|month|week)$/i.test(String(activeEl.type || ''))))
    );

    const kbdOpen = isMobileViewport && hasModal && !pickerFocused && (
      holdActive ||
      inputSwapActive ||
      heightDrop > 90 ||
      (textInputFocused && heightDrop > 45)
    );

    let effVvH = rawVvH;
    if (kbdOpen) {
      if (inputSwapActive && lastKbdVvH > 0 && rawVvH > lastKbdVvH + 60) {
        effVvH = lastKbdVvH;
      } else if (heightDrop > 90) {
        lastKbdVvH = rawVvH;
      }
    } else {
      lastKbdVvH = 0;
    }

    const maxCardH = Math.max(220, effVvH - sat - 22);
    const safeStageH = (kbdOpen && textInputFocused) ? Math.max(220, effVvH - 12) : effVvH;

    root.style.setProperty('--v82-vv-h', `${effVvH}px`);
    root.style.setProperty('--v82-vv-top', '0px');
    root.style.setProperty('--v82-kbd-maxh', `${maxCardH}px`);
    root.style.setProperty('--vv-height', `${effVvH}px`);
    root.style.setProperty('--vv-top', '0px');
    root.style.setProperty('--it-vv-h', `${safeStageH}px`);

    const sheetKbdOpen = Boolean(kbdOpen && hasSheet);
    root.classList.toggle('v82-kbd-active', sheetKbdOpen);
    if (bd) bd.classList.toggle('v82-kbd-active', sheetKbdOpen);
    root.classList.remove('is-kbd-open');

    if (flexStage) {
      flexStage.style.setProperty('--v82-vv-h', `${effVvH}px`);
      flexStage.style.setProperty('--v82-kbd-maxh', `${maxCardH}px`);
      flexStage.style.setProperty('--it-vv-h', `${safeStageH}px`);
      flexStage.classList.toggle('v82-kbd-active', Boolean(kbdOpen && textInputFocused));
      flexStage.classList.toggle('is-kbd-compact', Boolean(kbdOpen && textInputFocused));
    }
  };

  const scheduleSyncBurst = (delays = [0, 40, 120, 260, 460]) => {
    for (const ms of delays) {
      if (ms === 0) requestAnimationFrame(syncViewport);
      else setTimeout(syncViewport, ms);
    }
  };

  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', syncViewport, { passive: true });
    window.visualViewport.addEventListener('scroll', () => {
      snapWindowTopIfLocked();
      syncViewport();
    }, { passive: true });
  }
  window.addEventListener('orientationchange', () => {
    cachedSat = -1;
    lastKbdVvH = 0;
    scheduleSyncBurst([120, 320]);
  }, { passive: true });

  // Atomic text-input -> text-input focus swap (works in #sheet-root AND [data-v82-flex-stage="1"])
  let swapTapTarget = null;
  let swapTapX = 0;
  let swapTapY = 0;
  let swapTapTs = 0;

  document.addEventListener('touchstart', (e) => {
    swapTapTarget = null;
    if ((!app.sheet && !getActiveFlexStage()) || e.touches.length !== 1) return;
    const cand = e.target?.closest?.('button, a, select')
      ? null
      : (e.target?.closest?.('input, textarea') || e.target?.closest?.('label')?.control || null);
    const ae = document.activeElement;
    if (cand && cand !== ae && isTextLikeModalInput(cand) && isTextLikeModalInput(ae)) {
      swapTapTarget = cand;
      swapTapX = e.touches[0].clientX;
      swapTapY = e.touches[0].clientY;
      swapTapTs = Date.now();
      armUniversalSwapHold(480);
    }
  }, { capture: true, passive: true });

  document.addEventListener('touchend', (e) => {
    if (!swapTapTarget) return;
    const target = swapTapTarget;
    swapTapTarget = null;
    if ((!app.sheet && !getActiveFlexStage()) || !target.isConnected) return;
    const ch = e.changedTouches && e.changedTouches[0];
    if (!ch) return;
    const moved = Math.hypot(ch.clientX - swapTapX, ch.clientY - swapTapY);
    const elapsed = Date.now() - swapTapTs;
    if (moved >= 10 || elapsed > 420) return;
    if (document.activeElement === target) return;
    armUniversalSwapHold(480);
    if (e.cancelable) e.preventDefault();
    try {
      target.focus({ preventScroll: true });
    } catch {
      try { target.focus(); } catch {}
    }
    try {
      if (target.tagName === 'TEXTAREA' || target.type === 'text' || target.type === 'search' || target.type === 'tel') {
        const len = String(target.value || '').length;
        target.setSelectionRange(len, len);
      }
    } catch {}
    snapWindowTopIfLocked();
    syncViewport();
    scheduleSyncBurst([0, 40, 140, 300, 520]);
  }, { capture: true, passive: false });

  document.addEventListener('touchcancel', () => { swapTapTarget = null; }, { capture: true, passive: true });

  document.addEventListener('focusin', (e) => {
    if (getModalContainer(e.target)) {
      if (isTextLikeModalInput(e.target)) {
        snapWindowTopIfLocked();
        syncViewport();
        scheduleSyncBurst([0, 40, 120, 260, 460]);
      } else {
        // Picker (<select> or <input type="time|date">): release any stale text-keyboard hold cleanly
        app._v82KbdHoldUntil = 0;
        app._v82InputSwapUntil = 0;
        syncViewport();
      }
    }
  }, true);

  document.addEventListener('focusout', (e) => {
    if (getModalContainer(e.target)) {
      scheduleSyncBurst([80, 240, 420, 620]);
    }
  }, true);

  let lockTouchY = 0;
  let lockTouchX = 0;
  document.addEventListener('touchstart', (e) => {
    if ((!app.sheet && !getActiveFlexStage()) || e.touches.length !== 1) return;
    lockTouchY = e.touches[0].clientY;
    lockTouchX = e.touches[0].clientX;
  }, { capture: true, passive: true });

  const sheetRootEl = document.getElementById('sheet-root');
  if (sheetRootEl) {
    sheetRootEl.addEventListener('touchstart', (e) => {
      if (!app.sheet || e.touches.length !== 1) return;
      const body = e.target?.closest?.('.v82-sheet-body');
      const kbdOn = document.documentElement.classList.contains('v82-kbd-active');
      if (kbdOn || (body && body.scrollTop > 2)) {
        e.stopPropagation();
      }
    }, { passive: true });
  }

  document.addEventListener('touchmove', (e) => {
    const flexStage = getActiveFlexStage();
    if ((!app.sheet && !flexStage) || e.touches.length !== 1) return;
    const t = e.target;
    if (!t || !t.closest) return;
    const modalBox = getModalContainer(t);
    if (!modalBox) return;

    const dy = e.touches[0].clientY - lockTouchY;
    const dx = e.touches[0].clientX - lockTouchX;
    const hStrip = t.closest('.v82-cat-strip, .v82-suggest-strip, .chip-strip, .vch-filter-row, .code-box, .no-scroll, .it-dur-row');
    if (hStrip && Math.abs(dx) >= Math.abs(dy)) return;

    const findScrollable = (node) => {
      let cur = node.nodeType === 1 ? node : node.parentElement;
      const panel = cur?.closest?.('.sheet-panel, .it-modal-card');
      while (cur && cur !== document.body) {
        if (
          cur.matches?.('textarea, .v82-sheet-body, .it-modal-body, .cl-scroll-list, .vch-ai-diag-pre, .vch-text-paste-area, .code-box') ||
          (cur === panel && !cur.classList.contains('v82-flex-sheet') && !cur.classList.contains('it-modal-card'))
        ) {
          if (cur.scrollHeight > cur.clientHeight + 2) return cur;
        }
        if (cur === panel) break;
        cur = cur.parentElement;
      }
      return null;
    };

    const scroller = findScrollable(t);
    if (scroller) {
      const atTop = scroller.scrollTop <= 0;
      const atBottom = scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 1;
      if ((atTop && dy > 0) || (atBottom && dy < 0)) {
        if (e.cancelable) e.preventDefault();
      }
      return;
    }
    if (document.documentElement.classList.contains('v82-kbd-active') || modalBox.classList.contains('v82-kbd-active')) {
      if (e.cancelable) e.preventDefault();
    }
  }, { passive: false });

  app._v82SyncViewport = syncViewport;
  app._v82RecoverViewport = () => {
    const pulse = () => {
      syncViewport();
      if (!app.sheet && !app.peekActive && !getActiveFlexStage()) {
        document.documentElement.classList.remove('v82-kbd-active', 'is-kbd-open');
        if (!app._isBodyLocked && window.scrollY < 0) window.scrollTo(0, 0);
      }
    };
    setTimeout(pulse, 60);
    setTimeout(pulse, 200);
    setTimeout(pulse, 380);
  };

  // Peek card Pull-to-Dismiss
  let dragPanel = null;
  let startY = 0;
  let startX = 0;
  let startTs = 0;
  let curDy = 0;
  let dragging = false;

  const resetPanel = (panel, closeNow = false) => {
    if (!panel) return;
    panel.classList.remove('v82-sheet-dragging');
    panel.classList.add('v82-sheet-spring');
    if (closeNow) {
      panel.style.transform = 'translate3d(0, 100%, 0)';
      setTimeout(() => {
        panel.style.transform = '';
        panel.classList.remove('v82-sheet-spring');
        app.closePeek?.();
        app._v82RecoverViewport();
      }, 150);
    } else {
      panel.style.transform = '';
      setTimeout(() => panel.classList.remove('v82-sheet-spring'), 230);
    }
  };

  document.addEventListener('touchstart', (e) => {
    if (e.touches.length !== 1) return;
    const t = e.target;
    if (!t) return;
    const panel = t.closest('.peek-card');
    if (!panel) return;
    const onHandle = Boolean(t.closest('.v82-peek-handle'));
    if (!onHandle && t.closest('input, textarea, select, button, a, label')) return;
    if (!onHandle && panel.scrollTop > 2) return;
    dragPanel = panel;
    startY = e.touches[0].clientY;
    startX = e.touches[0].clientX;
    startTs = Date.now();
    curDy = 0;
    dragging = false;
  }, { passive: true });

  document.addEventListener('touchmove', (e) => {
    if (!dragPanel || e.touches.length !== 1) return;
    const dy = e.touches[0].clientY - startY;
    const dx = Math.abs(e.touches[0].clientX - startX);
    if (!dragging) {
      if (dy < 8) {
        if (dy < -8 || dx > 14) dragPanel = null;
        return;
      }
      if (dx > dy * 0.9 || dragPanel.scrollTop > 2) {
        dragPanel = null;
        return;
      }
      dragging = true;
      dragPanel.classList.remove('v82-sheet-spring');
      dragPanel.classList.add('v82-sheet-dragging');
    }
    curDy = Math.max(0, dy);
    if (e.cancelable) e.preventDefault();
    dragPanel.style.transform = `translate3d(0, ${Math.round(curDy)}px, 0)`;
  }, { passive: false });

  const endDrag = () => {
    if (!dragPanel) return;
    const panel = dragPanel;
    const wasDragging = dragging;
    const dy = curDy;
    const elapsed = Math.max(1, Date.now() - startTs);
    const velocity = dy / elapsed;
    dragPanel = null;
    dragging = false;
    curDy = 0;
    if (!wasDragging) return;
    const shouldClose = dy > 88 || (dy > 44 && velocity > 0.45);
    resetPanel(panel, shouldClose);
  };

  document.addEventListener('touchend', endDrag, { passive: true });
  document.addEventListener('touchcancel', () => {
    if (dragPanel) {
      const p = dragPanel;
      dragPanel = null;
      dragging = false;
      curDy = 0;
      resetPanel(p, false);
    }
  }, { passive: true });
}

let travelUiPromise = null;
export function ensureTravelUILoaded(app) {
  if (app && app._v82TravelVersion === V83_VERSION) return Promise.resolve(true);
  if (!travelUiPromise) {
    travelUiPromise = import('./v82-travel-ui.js?v=8.7.0')
      .then((mod) => {
        if (app && mod && typeof mod.applyV82TravelUI === 'function') {
          mod.applyV82TravelUI(app);
        }
        return true;
      })
      .catch((err) => {
        travelUiPromise = null;
        throw err;
      });
  }
  return travelUiPromise;
}

let photoTasksPromise = null;
export function ensurePhotoTasksLoaded(app) {
  if (app && app._v84PhotoTasksApplied) return Promise.resolve(true);
  if (!photoTasksPromise) {
    photoTasksPromise = import('./v84-photo-tasks.js?v=8.7.0')
      .then((mod) => {
        if (app && mod && typeof mod.applyV84PhotoTasks === 'function') {
          mod.applyV84PhotoTasks(app);
        }
        return true;
      })
      .catch((err) => {
        photoTasksPromise = null;
        throw err;
      });
  }
  return photoTasksPromise;
}

const TASK_IMGS_LS_KEY = 'ra_v84_task_imgs_v1';
let taskImgsCache = null;

function loadTaskImgsMap() {
  if (taskImgsCache) return taskImgsCache;
  try {
    const raw = JSON.parse(localStorage.getItem(TASK_IMGS_LS_KEY) || '{}');
    taskImgsCache = (raw && typeof raw === 'object' && !Array.isArray(raw)) ? raw : {};
  } catch {
    taskImgsCache = {};
  }
  return taskImgsCache;
}

function saveTaskImgsMap() {
  try { localStorage.setItem(TASK_IMGS_LS_KEY, JSON.stringify(loadTaskImgsMap())); } catch {}
}

function setTaskImageId(taskId, imgId) {
  if (!taskId) return;
  const m = loadTaskImgsMap();
  const clean = String(imgId || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
  if (clean) m[taskId] = clean;
  else delete m[taskId];
  saveTaskImgsMap();
}

function getTaskImageId(taskId) {
  if (!taskId) return '';
  return loadTaskImgsMap()[taskId] || '';
}

function injectHubTasksCameraBtn(html) {
  if (typeof html !== 'string' || html.includes('v84-quick-photo-task')) return html;
  return html.replace(
    /(<div class="hub-tile[^"]*tile-tasks[^"]*"[\s\S]*?<div class="hub-tile-top">[\s\S]*?<div class="hub-ico">[^<]*<\/div>)\s*(<span class="hub-tile-arrow">[\s\S]*?<\/span>)/,
    '$1<div class="v84-task-top-acts"><button type="button" data-act="v84-quick-photo-task" class="v84-tile-cam-btn" aria-label="משימה עם תמונה" title="משימה עם תמונה">📷</button>$2</div>'
  );
}

function patchHubTasksTileInDom() {
  try {
    const top = document.querySelector('#main-root .hub-tile.tile-tasks .hub-tile-top');
    if (!top || top.querySelector('[data-act="v84-quick-photo-task"]')) return;
    const arrow = top.querySelector('.hub-tile-arrow');
    const wrap = document.createElement('div');
    wrap.className = 'v84-task-top-acts';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.dataset.act = 'v84-quick-photo-task';
    btn.className = 'v84-tile-cam-btn';
    btn.setAttribute('aria-label', 'משימה עם תמונה');
    btn.title = 'משימה עם תמונה';
    btn.textContent = '📷';
    wrap.appendChild(btn);
    if (arrow) {
      arrow.replaceWith(wrap);
      wrap.appendChild(arrow);
    } else {
      top.appendChild(wrap);
    }
  } catch {}
}

function ensureHiddenPhotoInput(app) {
  if (typeof document === 'undefined') return null;
  let inp = document.getElementById('v84-task-photo-input');
  if (!inp) {
    inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = 'image/*';
    inp.id = 'v84-task-photo-input';
    inp.setAttribute('aria-hidden', 'true');
    inp.tabIndex = -1;
    inp.style.cssText = 'position:fixed;left:-9999px;top:0;width:1px;height:1px;opacity:0;pointer-events:none;';
    document.body.appendChild(inp);
    inp.addEventListener('change', () => {
      const file = inp.files && inp.files[0];
      const ctx = inp.dataset.v84Ctx || 'quick';
      inp.value = '';
      if (!file) return;
      ensurePhotoTasksLoaded(app).then(() => {
        app._v84HandlePickedPhoto?.(file, ctx);
      }).catch(() => {});
    });
  }
  return inp;
}

function syncVisibleVersion() {
  try {
    window.PULSE_DUO_VERSION = V83_VERSION;
    if (typeof document !== 'undefined' && document.title) {
      if (/v\d+\.\d+\.\d+/.test(document.title)) {
        document.title = document.title.replace(/v\d+\.\d+\.\d+/, `v${V83_VERSION}`);
      } else {
        document.title = `${document.title} v${V83_VERSION}`;
      }
    }
  } catch {}
}

function getLiveVersionTag() {
  return window.__PD_TURBO_BUNDLE__ ? `v${V83_VERSION} ⚡ Turbo` : `v${V83_VERSION}`;
}

function syncSettingsVersionText() {
  try {
    const root = document.getElementById('sheet-root');
    if (!root) return;
    const tag = getLiveVersionTag();
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      if (node.nodeValue && /v(?:6|7|8)\.\d+(?:\.\d+)?\b/.test(node.nodeValue)) {
        node.nodeValue = node.nodeValue.replace(/v(?:6|7|8)\.\d+(?:\.\d+)?(?:\s*⚡\s*Turbo)?\b/g, tag);
      }
    }
  } catch {}
}

function injectPeekHandle() {
  const panel = document.querySelector('#peek-root .peek-card');
  if (!panel || panel.querySelector('.v82-peek-handle')) return;
  const h = document.createElement('div');
  h.className = 'v82-peek-handle';
  h.setAttribute('aria-hidden', 'true');
  panel.insertBefore(h, panel.firstChild);
}

function saveBootSnapshot(app) {
  try {
    if (!app || (app.tab !== 'hub' && (app.tab !== 'travel' || app.travelView !== 'hub'))) return;
    // Never cache Travel Hub snapshot if no real (non-itineraryOnly) expense trip is active!
    if (app.tab === 'travel') {
      const expTrip = getActiveExpenseTrip(app);
      if (!expTrip || app.selectedTrip?.itineraryOnly) return;
    }
    const main = document.getElementById('main-root');
    if (!main || !main.innerHTML || main.innerHTML.length > 42000) return;
    localStorage.setItem(BOOT_SNAP_KEY, JSON.stringify({
      tab: app.tab,
      user: app.user || 'ronen',
      hasExpenseTrip: Boolean(getActiveExpenseTrip(app)),
      ts: Date.now(),
      html: main.innerHTML
    }));
  } catch {}
}

function sanitizeStaleBootSnapshot(app) {
  try {
    const raw = JSON.parse(localStorage.getItem(BOOT_SNAP_KEY) || 'null');
    if (raw && raw.tab === 'travel' && !getActiveExpenseTrip(app)) {
      localStorage.removeItem(BOOT_SNAP_KEY);
    }
  } catch {}
}

function patchHomeTravelTileInPlace(app) {
  try {
    const actTrip = getActiveExpenseTrip(app);
    if (!actTrip || actTrip.cashMode !== 'shared_pool') return;
    const sub = document.querySelector('#main-root .tile-travel .hub-sub, #main-root [data-peek="travel"] .hub-sub');
    if (!sub || !sub.textContent || !sub.textContent.includes('💵 בקופה ')) return;
    const tSum = TravelFinanceEngine.computeTripSummary(actTrip, app.tripExpensesList, app.fxCache);
    const snip = formatPoolSnippetQuick(actTrip, tSum, app.user);
    const oldTxt = `💵 בקופה ${formatForeign(tSum.pool.remainingCents, actTrip.currency)}`;
    const newTxt = tSum.pool.remainingCents > 0
      ? `💵 ${formatForeign(tSum.pool.remainingCents, actTrip.currency)} (${snip})`
      : `💵 מזומן ${formatForeign(0, actTrip.currency)}`;
    if (sub.textContent.includes(oldTxt)) {
      sub.textContent = sub.textContent.replace(oldTxt, newTxt);
    }
  } catch {}
}

export function applyV83BootGuard(app) {
  if (!app || app._v83BootGuardApplied) return;
  app._v83BootGuardApplied = true;
  injectCriticalIOSCss();
  installIOSPopupHardening(app);
  syncVisibleVersion();

  try {
    const prevSeen = localStorage.getItem('ra_v82_seen_ver') || '';
    if (prevSeen !== V83_VERSION) {
      localStorage.setItem('ra_v82_seen_ver', V83_VERSION);
      setTimeout(() => {
        app.toast?.(`✨ עודכן לגרסה v${V83_VERSION} (חו״ל, עוגה ולו״ז ⚡)`, 'emerald');
      }, 950);
    }
  } catch {}

  const Proto = Object.getPrototypeOf(app);

  // Enforce !t.itineraryOnly on app.activeTrip getter so Apple Pay (?new=auto-expense),
  // Home Boot, and Bottom Nav NEVER hijack daily home expenses into an Israeli day-trip!
  app.getActiveExpenseTrip = () => getActiveExpenseTrip(app);
  window.__PULSE_GET_ACTIVE_EXPENSE_TRIP__ = () => getActiveExpenseTrip(window.app);
  try {
    const desc = Object.getOwnPropertyDescriptor(Proto, 'activeTrip');
    if (desc && typeof desc.get === 'function' && !desc.get._v860ItineraryOnlyGuard) {
      const origGet = desc.get;
      const guardedGet = function () {
        const expTrip = getActiveExpenseTrip(this);
        if (expTrip) return expTrip;
        const orig = origGet.call(this);
        return (orig && !orig.itineraryOnly) ? orig : null;
      };
      guardedGet._v860ItineraryOnlyGuard = true;
      Object.defineProperty(Proto, 'activeTrip', {
        get: guardedGet,
        set: desc.set,
        configurable: true,
        enumerable: desc.enumerable
      });
    }
  } catch {}

  sanitizeStaleBootSnapshot(app);

  // If app.js auto-opened Travel Hub on boot due to an itineraryOnly day-trip before this guard ran,
  // immediately return cleanly to Home Hub (where boot-tile.js displays the thin day-trip jump capsule).
  if (app.tab === 'travel' && !app.userNavigated && !getActiveExpenseTrip(app)) {
    const sel = app.selectedTrip;
    if (sel && sel.itineraryOnly) {
      app.tab = (app.startTab && app.startTab !== 'travel') ? app.startTab : 'hub';
      app.travelView = 'hub';
      try { app.renderHeader?.(); app.renderMain?.(); app.renderNav?.(); } catch {}
    }
  }

  const origBuildHubView = Proto.buildHubView;
  if (typeof origBuildHubView === 'function' && !origBuildHubView._v822Wrapped) {
    const wrappedHub = function (...args) {
      let html = origBuildHubView.apply(this, args);
      const actTrip = getActiveExpenseTrip(this);
      if (actTrip && actTrip.cashMode === 'shared_pool' && typeof html === 'string' && html.includes('💵 בקופה ')) {
        const tSum = TravelFinanceEngine.computeTripSummary(actTrip, this.tripExpensesList, this.fxCache);
        const snip = formatPoolSnippetQuick(actTrip, tSum, this.user);
        const oldTxt = `💵 בקופה ${formatForeign(tSum.pool.remainingCents, actTrip.currency)}`;
        const newTxt = tSum.pool.remainingCents > 0
          ? `💵 ${formatForeign(tSum.pool.remainingCents, actTrip.currency)} (${snip})`
          : `💵 מזומן ${formatForeign(0, actTrip.currency)}`;
        html = html.replace(oldTxt, newTxt);
      }
      html = injectHubTasksCameraBtn(html);
      return html;
    };
    wrappedHub._v822Wrapped = true;
    Proto.buildHubView = wrappedHub;
  }

  const origRenderMain = Proto.renderMain;
  if (typeof origRenderMain === 'function' && !origRenderMain._v827ScrollReset) {
    let prevTab = app.tab;
    let prevTravelView = app.travelView;
    let snapTimer = null;
    const wrappedRenderMain = function (...args) {
      const tabChanged = this.tab !== prevTab;
      const travelSubChanged = this.tab === 'travel' && this.travelView !== prevTravelView;
      prevTab = this.tab;
      prevTravelView = this.travelView;
      if (this.tab === 'travel' && this._v82TravelVersion !== V83_VERSION) {
        ensureTravelUILoaded(this).then(() => {
          if (this.tab === 'travel') this.renderMainPreservingFocus?.();
        }).catch(() => {});
      }
      if ((this.tab === 'home' || (this.tab === 'travel' && this.travelView === 'tasks')) && !this._v84PhotoTasksApplied) {
        ensurePhotoTasksLoaded(this).catch(() => {});
      }
      const out = origRenderMain.apply(this, args);
      this._v83RenderedOnce = true;
      if ((tabChanged || travelSubChanged) && !document.body.classList.contains('modal-open') && window.scrollY > 0) {
        try { window.scrollTo(0, 0); } catch {}
      }
      if (snapTimer) clearTimeout(snapTimer);
      snapTimer = setTimeout(() => saveBootSnapshot(this), 380);
      return out;
    };
    wrappedRenderMain._v827ScrollReset = true;
    Proto.renderMain = wrappedRenderMain;
  }

  const TRAVEL_SHEETS = new Set(['trip-expense', 'edit-trip-expense', 'trip-deposit', 'trip-reconcile', 'trip-create', 'trip-closeout', 'trip-finish', 'trip-checklist', 'trip-settings', 'trip-vault']);
  const origRenderSheet = Proto.renderSheet;
  if (typeof origRenderSheet === 'function' && !origRenderSheet._v83GuardWrapped) {
    const wrappedRenderSheet = function (...args) {
      if ((this.sheet === 'quick-add' || this.sheet === 'edit-task') && !this._v84PhotoTasksApplied) {
        ensurePhotoTasksLoaded(this).catch(() => {});
      }
      if (this._v82TravelVersion === V83_VERSION) return origRenderSheet.apply(this, args);
      if (this.sheet && TRAVEL_SHEETS.has(this.sheet)) {
        ensureTravelUILoaded(this).then(() => {
          if (this.sheet && TRAVEL_SHEETS.has(this.sheet)) this.renderSheet();
        }).catch(() => origRenderSheet.apply(this, args));
        return;
      }
      const out = origRenderSheet.apply(this, args);
      if (this.sheet) {
        this._v82SyncViewport?.();
        setTimeout(() => this._v82SyncViewport?.(), 140);
        if (this.sheet === 'tools' || this.sheet === 'settings') syncSettingsVersionText();
        if (this.sheet === 'quick-add' || this.sheet === 'edit-task') ensurePhotoTasksLoaded(this).catch(() => {});
      } else {
        this._v82KbdHoldUntil = 0;
        this._v82InputSwapUntil = 0;
        this._v82RecoverViewport?.();
      }
      return out;
    };
    wrappedRenderSheet._v83GuardWrapped = true;
    Proto.renderSheet = wrappedRenderSheet;
  }

  const origOpenPeek = Proto.openPeek;
  if (typeof origOpenPeek === 'function' && !origOpenPeek._v83GuardWrapped) {
    const wrappedOpenPeek = function (key, opts = {}) {
      if (this._v82TravelVersion === V83_VERSION) return origOpenPeek.call(this, key, opts);
      const isTravelPeek = ['travel', 'travel-expenses', 'travel-balance', 'travel-pool', 'travel-tasks'].includes(key);
      if (isTravelPeek) {
        ensureTravelUILoaded(this).then(() => this.openPeek(key, opts)).catch(() => origOpenPeek.call(this, key, opts));
        return;
      }
      const out = origOpenPeek.call(this, key, opts);
      injectPeekHandle();
      this._v82SyncViewport?.();
      return out;
    };
    wrappedOpenPeek._v83GuardWrapped = true;
    Proto.openPeek = wrappedOpenPeek;
  }

  for (const methodName of ['openTripExpenseSheet', 'openTripFinish', 'exportTripCSV', 'saveVoiceTripExpenses']) {
    const origFn = Proto[methodName];
    if (typeof origFn === 'function' && !origFn._v83LazyStub) {
      const stub = function (...args) {
        if (this._v82TravelVersion === V83_VERSION) return origFn.apply(this, args);
        return ensureTravelUILoaded(this).then(() => {
          const upgraded = Proto[methodName];
          return typeof upgraded === 'function' && upgraded !== stub
            ? upgraded.apply(this, args)
            : origFn.apply(this, args);
        }).catch(() => origFn.apply(this, args));
      };
      stub._v83LazyStub = true;
      Proto[methodName] = stub;
    }
  }

  app.runV82TravelAudit = () => ensureTravelUILoaded(app).then(() => app.runV82TravelAudit());
  app._v84GetTaskImageId = getTaskImageId;
  app._v84ClearTaskImageId = (tid) => setTaskImageId(tid, '');
  app._v84TriggerFilePicker = (ctx = 'quick') => {
    const inp = ensureHiddenPhotoInput(app);
    if (!inp) return;
    inp.dataset.v84Ctx = ctx;
    inp.click();
  };

  if (!window.__v84QuickPhotoClickBound) {
    window.__v84QuickPhotoClickBound = true;
    document.addEventListener('touchstart', (e) => {
      if (e.target?.closest?.('[data-act="v84-quick-photo-task"]')) {
        e.stopPropagation();
      }
    }, { capture: true, passive: true });
    document.addEventListener('click', (e) => {
      const btn = e.target?.closest?.('[data-act="v84-quick-photo-task"]');
      if (!btn) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      app._v84TriggerFilePicker('quick');
    }, true);
  }

  const reattachAllTaskImages = (targetApp) => {
    const m = loadTaskImgsMap();
    if (!targetApp.tasksMap) return;
    for (const [tid, t] of Object.entries(targetApp.tasksMap)) {
      if (!t) continue;
      if (t.imageId) {
        if (m[tid] !== t.imageId) setTaskImageId(tid, t.imageId);
      } else if (m[tid]) {
        t.imageId = m[tid];
      }
    }
  };
  reattachAllTaskImages(app);

  const origHydrateV84 = Proto.hydrateFromCloudRoot;
  if (typeof origHydrateV84 === 'function' && !origHydrateV84._v84ImgWrapped) {
    const wrappedHydrate = function (data, ...rest) {
      let sawPhotoTask = false;
      if (data && data.tasks && typeof data.tasks === 'object') {
        const m = loadTaskImgsMap();
        let changed = false;
        const liveIds = new Set(Object.keys(data.tasks));
        for (const oldTid of Object.keys(m)) {
          if (!liveIds.has(oldTid)) { delete m[oldTid]; changed = true; }
        }
        for (const [tid, raw] of Object.entries(data.tasks)) {
          if (raw && typeof raw.imageId === 'string' && raw.imageId.trim()) {
            const clean = raw.imageId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
            if (clean) {
              sawPhotoTask = true;
              if (m[tid] !== clean) { m[tid] = clean; changed = true; }
            }
          } else if (m[tid]) {
            delete m[tid]; changed = true;
          }
        }
        if (changed) saveTaskImgsMap();
      }
      if (data && data.trips && typeof data.trips === 'object') {
        const tm = loadTripMetaGuardMap();
        let tChanged = false;
        const liveTids = new Set(Object.keys(data.trips));
        for (const oldTid of Object.keys(tm)) {
          if (!liveTids.has(oldTid)) { delete tm[oldTid]; tChanged = true; }
        }
        for (const [tid, raw] of Object.entries(data.trips)) {
          const ext = extractExtTripMeta(raw);
          if (ext) {
            if (JSON.stringify(tm[tid] || {}) !== JSON.stringify(ext)) { tm[tid] = ext; tChanged = true; }
          } else if (tm[tid] && raw && typeof raw === 'object') {
            delete tm[tid]; tChanged = true;
          }
        }
        if (tChanged) saveTripMetaGuardMap(tm);
      }
      const out = origHydrateV84.call(this, data, ...rest);
      reattachAllTaskImages(this);
      reattachGuardTripMeta(this);
      // Re-check itineraryOnly trip preservation after cloud hydration
      sanitizeStaleBootSnapshot(this);
      window.PulseItinerary?.refreshTile?.();
      if (sawPhotoTask && !this._v84PhotoTasksApplied && (this.tab === 'home' || this.tab === 'travel')) {
        ensurePhotoTasksLoaded(this).catch(() => {});
      }
      return out;
    };
    wrappedHydrate._v84ImgWrapped = true;
    Proto.hydrateFromCloudRoot = wrappedHydrate;
  }

  const origDeltaV84 = Proto.applyCloudStreamDelta;
  if (typeof origDeltaV84 === 'function' && !origDeltaV84._v84ImgWrapped) {
    const wrappedDelta = function (p, data, isPatch) {
      let sawPhotoUpdate = false;
      if (typeof p === 'string' && (p === '/' || p.startsWith('/tasks'))) {
        const m = loadTaskImgsMap();
        let changed = false;
        const syncTasksObj = (obj, fullReplace) => {
          if (!obj || typeof obj !== 'object') return;
          if (fullReplace) {
            const live = new Set(Object.keys(obj));
            for (const k of Object.keys(m)) { if (!live.has(k)) { delete m[k]; changed = true; } }
          }
          for (const [tid, raw] of Object.entries(obj)) {
            if (raw && typeof raw.imageId === 'string' && raw.imageId.trim()) {
              const clean = raw.imageId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
              if (clean) {
                sawPhotoUpdate = true;
                if (m[tid] !== clean) { m[tid] = clean; changed = true; }
              }
            } else if (raw === null || (raw && Object.prototype.hasOwnProperty.call(raw, 'imageId') && !raw.imageId) || fullReplace) {
              if (m[tid]) { delete m[tid]; changed = true; }
            }
          }
        };
        if (p === '/' && data && data.tasks) {
          syncTasksObj(data.tasks, !isPatch);
        } else if (p === '/tasks') {
          if (data === null) {
            for (const k of Object.keys(m)) { delete m[k]; changed = true; }
          } else {
            syncTasksObj(data, !isPatch);
          }
        } else if (p.startsWith('/tasks/')) {
          const parts = p.split('/').filter(Boolean);
          const tid = parts[1];
          if (tid && parts.length === 2) {
            if (data === null) { if (m[tid]) { delete m[tid]; changed = true; } }
            else if (data && typeof data === 'object') {
              if (data.imageId) {
                const clean = String(data.imageId).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
                if (clean) {
                  sawPhotoUpdate = true;
                  if (m[tid] !== clean) { m[tid] = clean; changed = true; }
                }
              } else if (Object.prototype.hasOwnProperty.call(data, 'imageId') && !data.imageId && m[tid]) {
                delete m[tid]; changed = true;
              }
            }
          }
        }
        if (changed) saveTaskImgsMap();
      }
      if (typeof p === 'string' && (p === '/' || p.startsWith('/trips'))) {
        const tm = loadTripMetaGuardMap();
        let tChanged = false;
        const syncTrips = (obj) => {
          if (!obj || typeof obj !== 'object') return;
          for (const [tid, raw] of Object.entries(obj)) {
            if (raw === null) { if (tm[tid]) { delete tm[tid]; tChanged = true; } }
            else {
              const ext = extractExtTripMeta(raw);
              if (ext && JSON.stringify(tm[tid] || {}) !== JSON.stringify(ext)) { tm[tid] = ext; tChanged = true; }
            }
          }
        };
        if (p === '/' && data?.trips) syncTrips(data.trips);
        else if (p === '/trips' && data && typeof data === 'object') syncTrips(data);
        else if (p.startsWith('/trips/')) {
          const parts = p.split('/').filter(Boolean);
          const tid = parts[1];
          if (tid && parts.length === 2) {
            if (data === null) { if (tm[tid]) { delete tm[tid]; tChanged = true; } }
            else {
              const ext = extractExtTripMeta(data);
              if (ext && JSON.stringify(tm[tid] || {}) !== JSON.stringify(ext)) { tm[tid] = ext; tChanged = true; }
            }
          } else if (tid && parts[2] === 'vault') {
            if (!tm[tid]) tm[tid] = {};
            if (parts.length === 3) {
              if (data && typeof data === 'object' && Object.keys(data).length) tm[tid].vault = data;
              else delete tm[tid].vault;
              tChanged = true;
            } else if (parts.length === 4) {
              if (!tm[tid].vault || typeof tm[tid].vault !== 'object') tm[tid].vault = {};
              if (data === null) delete tm[tid].vault[parts[3]];
              else tm[tid].vault[parts[3]] = data;
              if (!Object.keys(tm[tid].vault).length) delete tm[tid].vault;
              tChanged = true;
            }
            if (this.tripsMap && this.tripsMap[tid]) {
              if (tm[tid].vault) this.tripsMap[tid].vault = { ...tm[tid].vault };
              else delete this.tripsMap[tid].vault;
            }
          }
        }
        if (tChanged) saveTripMetaGuardMap(tm);
      }
      const out = origDeltaV84.call(this, p, data, isPatch);
      if (typeof p === 'string' && (p === '/' || p.startsWith('/tasks'))) {
        reattachAllTaskImages(this);
        if (sawPhotoUpdate && !this._v84PhotoTasksApplied && (this.tab === 'home' || this.tab === 'travel')) {
          ensurePhotoTasksLoaded(this).catch(() => {});
        }
      }
      if (typeof p === 'string' && (p === '/' || p.startsWith('/trips'))) {
        reattachGuardTripMeta(this);
        sanitizeStaleBootSnapshot(this);
        window.PulseItinerary?.refreshTile?.();
      }
      return out;
    };
    wrappedDelta._v84ImgWrapped = true;
    Proto.applyCloudStreamDelta = wrappedDelta;
  }

  const origSaveTaskV84 = Proto.saveTask;
  if (typeof origSaveTaskV84 === 'function' && !origSaveTaskV84._v84ImgWrapped) {
    const wrappedSaveTask = function (task, ...rest) {
      const tid = task?.id;
      const prevImgId = tid ? (this.tasksMap?.[tid]?.imageId || getTaskImageId(tid) || '') : '';
      let imgId = task?.imageId || '';
      let explicitImgOp = false;
      if (this._v84PendingEditImageOp && this._v84PendingEditImageOp.taskId === tid) {
        imgId = this._v84PendingEditImageOp.imageId || '';
        this._v84PendingEditImageOp = null;
        explicitImgOp = true;
      } else if (this._v84PendingTaskImageId) {
        imgId = this._v84PendingTaskImageId;
        this._v84PendingTaskImageId = '';
        explicitImgOp = true;
      } else if (!imgId && prevImgId) {
        imgId = prevImgId;
      }
      if (tid && (imgId || prevImgId)) {
        setTaskImageId(tid, imgId);
      }
      const out = origSaveTaskV84.call(this, task, ...rest);
      const saved = tid ? this.tasksMap?.[tid] : null;
      if (saved && (imgId || prevImgId || explicitImgOp)) {
        saved.imageId = imgId || '';
        setTaskImageId(saved.id, saved.imageId);
        saved.updatedAt = new Date().toISOString();
        this.cloud?.atomicWrite?.('tasks', saved.id, saved);
        this.saveLocalImmediate?.(true);
      }
      return out;
    };
    wrappedSaveTask._v84ImgWrapped = true;
    Proto.saveTask = wrappedSaveTask;
  }

  for (const mName of ['toggleTask', 'snoozeTask', 'pinTask']) {
    const origM = Proto[mName];
    if (typeof origM === 'function' && !origM._v84ImgWrapped) {
      const wrappedM = function (id, ...rest) {
        const prevImg = this.tasksMap?.[id]?.imageId || getTaskImageId(id) || '';
        const out = origM.call(this, id, ...rest);
        if (prevImg && this.tasksMap?.[id] && !this.tasksMap[id].imageId) {
          this.tasksMap[id].imageId = prevImg;
          this.cloud?.atomicWrite?.('tasks', id, this.tasksMap[id]);
        }
        return out;
      };
      wrappedM._v84ImgWrapped = true;
      Proto[mName] = wrappedM;
    }
  }

  const origDeleteTaskV84 = Proto.deleteTask;
  if (typeof origDeleteTaskV84 === 'function' && !origDeleteTaskV84._v84ImgWrapped) {
    const wrappedDelTask = function (id, ...rest) {
      const imgId = this.tasksMap?.[id]?.imageId || getTaskImageId(id) || '';
      const out = origDeleteTaskV84.call(this, id, ...rest);
      if (imgId) {
        ensurePhotoTasksLoaded(this).then(() => {
          this._v84ScheduleTaskMediaDelete?.(id, imgId);
        }).catch(() => {
          setTimeout(() => { if (!this.tasksMap?.[id]) setTaskImageId(id, ''); }, 7600);
        });
      }
      return out;
    };
    wrappedDelTask._v84ImgWrapped = true;
    Proto.deleteTask = wrappedDelTask;
  }

  const escGuardHtml = (s = '') => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const openSystemHealthModal = async (live = false) => {
    const prev = document.getElementById('pd-sys-health-modal');
    if (prev) prev.remove();
    const edgeUrl = String(localStorage.getItem('ra_v72_edge_url') || app.settings?.edgeUrl || '').trim().replace(/\/+$/, '');
    const edgeTok = String(localStorage.getItem('ra_v72_edge_token') || app.settings?.edgeToken || '').trim();
    const bd = document.createElement('div');
    bd.id = 'pd-sys-health-modal';
    bd.setAttribute('data-v82-flex-stage', '1');
    bd.style.cssText = 'position:fixed;inset:0;z-index:960;background:rgba(8,12,24,0.62);display:flex;align-items:flex-start;justify-content:center;padding:max(14px,env(safe-area-inset-top)) 12px 12px;direction:rtl;';
    bd.innerHTML = `
      <div style="width:100%;max-width:440px;background:var(--card,#fff);color:var(--text-1,#0f172a);border-radius:20px;border:1px solid var(--border,rgba(15,23,42,0.12));overflow:hidden;box-shadow:0 18px 44px rgba(15,23,42,0.34)">
        <div style="display:flex;align-items:center;justify-content:space-between;padding:12px 14px;border-bottom:1px solid var(--border,rgba(15,23,42,0.1))">
          <strong style="font-size:15px">🩺 בריאות מערכת (Watchdog v${V83_VERSION})</strong>
          <button type="button" id="pd-sh-close" class="close-btn" style="width:36px;height:36px;font-size:14px">✕</button>
        </div>
        <div id="pd-sh-body" style="padding:12px 14px;display:flex;flex-direction:column;gap:8px;max-height:68dvh;overflow-y:auto">
          <div style="text-align:center;padding:18px;font-size:13px;font-weight:700;color:var(--text-2)">בודק שירותי ענן, AI, מפות וגיבויים...</div>
        </div>
        <div style="padding:10px 14px;border-top:1px solid var(--border,rgba(15,23,42,0.1));display:flex;gap:8px">
          <button type="button" id="pd-sh-live" class="btn-primary" style="flex:1;padding:10px;font-size:13px">🔄 בדיקה חיה עכשיו</button>
        </div>
      </div>
    `;
    bd.onclick = (ev) => { if (ev.target === bd) bd.remove(); };
    bd.querySelector('#pd-sh-close').onclick = () => bd.remove();
    bd.querySelector('#pd-sh-live').onclick = () => openSystemHealthModal(true);
    document.body.appendChild(bd);
    window.app?._v82SyncViewport?.();
    const bodyEl = bd.querySelector('#pd-sh-body');
    if (!edgeUrl || !edgeTok) {
      bodyEl.innerHTML = '<div style="padding:12px;border-radius:12px;background:rgba(245,158,11,0.14);font-size:12.5px;font-weight:800">⚠️ שער Edge (Cloudflare) לא מוגדר במכשיר זה — הגדר כתובת וטוקן תחת ⚙️ מתקדם.</div>';
      return;
    }
    try {
      const res = await fetch(`${edgeUrl}/health/system${live ? '?live=1' : ''}`, { headers: { Authorization: `Bearer ${edgeTok}` } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      const labels = {
        gemini: '🤖 Gemini API', groq: '⚡ Groq Whisper & Text',
        firebase_and_snapshot: '🔥 Firebase + גיבוי יומי (<26ש׳)', vouchers_kv: '📦 VOUCHERS_KV (מול 1GB)',
        apns_push: '🔔 Apple APNs Web Push', google_maps: '🗺️ Google Maps Zero-Billing',
        spareeat_radar: '🍽️ SpareEat Radar', gas_bridge: '📊 Google Drive / Sheets Bridge'
      };
      const rows = Object.entries(data.checks || {}).map(([k, v]) => {
        const ico = v.skipped ? '⚪' : (v.ok ? '🟢' : '🔴');
        const detail = v.placesPro ? `Places ${v.placesPro} • Routes ${v.routesPro}`
          : (v.totalMB !== undefined ? `${v.totalMB}MB / 1GB`
          : (v.ageHours !== undefined ? `לפני ${v.ageHours}ש׳`
          : (v.subscriptions !== undefined ? `${v.subscriptions} מכשירים`
          : (v.detail || (v.ok ? 'תקין' : `HTTP ${v.status || 'שגיאה'}`)))));
        return `<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px 10px;border-radius:11px;background:var(--bg-elev,rgba(148,163,184,0.1));font-size:12.5px;font-weight:800"><span>${ico} ${escGuardHtml(labels[k] || k)}</span><span class="mono" style="font-size:11px;color:var(--text-2)">${escGuardHtml(detail)}</span></div>`;
      }).join('');
      bodyEl.innerHTML = `<div style="font-size:11px;color:var(--text-3);font-weight:700">Edge v${escGuardHtml(data.version || '?')} • ${data.cached ? 'מטמון אחרון' : 'בדיקה חיה'} • ${escGuardHtml(String(data.checkedAtIso || '').slice(11, 16))} UTC</div>${rows}`;
    } catch (err) {
      bodyEl.innerHTML = `<div style="padding:12px;border-radius:12px;background:rgba(225,29,72,0.12);color:#e11d48;font-size:12.5px;font-weight:800">🔴 לא ניתן להתחבר ל-/health/system (${escGuardHtml(err?.message || err)}) — ודא ש-Edge v7.9.21 פרוס.</div>`;
    }
  };
  if (!window.__v87SysHealthBound) {
    window.__v87SysHealthBound = true;
    document.addEventListener('click', (e) => {
      const btn = e.target?.closest?.('[data-act="v87-system-health"]');
      if (!btn) return;
      e.preventDefault(); e.stopImmediatePropagation();
      openSystemHealthModal(false);
    }, true);
  }
  const wrapToolsVersion = () => {
    const origTools = Proto.buildToolsSheet;
    if (typeof origTools === 'function' && !origTools._v84VerWrapped) {
      const wrappedTools = function (...args) {
        let html = origTools.apply(this, args);
        if (typeof html === 'string') {
          html = html.replace(/Pulse Duo v(?:6|7|8)\.\d+(?:\.\d+)?/g, `Pulse Duo ${getLiveVersionTag()}`);
          if (!html.includes('v87-system-health')) {
            html = html + `<div style="margin-top:8px"><button type="button" data-act="v87-system-health" class="btn-soft" style="width:100%;padding:10px;font-size:12.5px;font-weight:800">🩺 בריאות מערכת (Watchdog)</button></div>`;
          }
        }
        return html;
      };
      wrappedTools._v84VerWrapped = true;
      Proto.buildToolsSheet = wrappedTools;
    }
  };
  wrapToolsVersion();

  const origEnsSheetsGuard = Proto.ensureSheetsLoaded;
  if (typeof origEnsSheetsGuard === 'function' && !origEnsSheetsGuard._v84VerWrapped) {
    const wrappedEns = function (...args) {
      return origEnsSheetsGuard.apply(this, args).then((r) => { wrapToolsVersion(); return r; });
    };
    wrappedEns._v84VerWrapped = true;
    Proto.ensureSheetsLoaded = wrappedEns;
  }

  if (app.tab === 'travel') {
    ensureTravelUILoaded(app);
  } else {
    patchHubTasksTileInDom();
    patchHomeTravelTileInPlace(app);
    const hasLiveTrip = Boolean(getActiveExpenseTrip(app) || (Array.isArray(app.tripsList) && app.tripsList.some(t => t && t.status !== 'archived')));
    if (hasLiveTrip) {
      const prefetch = () => { ensureTravelUILoaded(app).catch(() => {}); };
      setTimeout(() => {
        if (typeof requestIdleCallback === 'function') requestIdleCallback(prefetch, { timeout: 3000 });
        else prefetch();
      }, 4500);
    }
    const hasPhotoTasks = Object.keys(loadTaskImgsMap()).length > 0;
    if (hasPhotoTasks && !app._v84PhotoTasksApplied) {
      setTimeout(() => { ensurePhotoTasksLoaded(app).catch(() => {}); }, 3200);
    }
  }
}

if (typeof navigator !== 'undefined' && navigator.serviceWorker && !window.__v83SwPromoteBound) {
  window.__v83SwPromoteBound = true;
  const promoteWaitingSw = () => {
    try {
      navigator.serviceWorker.getRegistration?.().then((reg) => {
        if (reg && reg.waiting) reg.waiting.postMessage({ type: 'SKIP_WAITING' });
      }).catch(() => {});
    } catch {}
  };
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') promoteWaitingSw();
  }, { passive: true });
  window.addEventListener('pagehide', promoteWaitingSw, { passive: true });
}

if (typeof window !== 'undefined') {
  let tries = 0;
  const boot = () => {
    if (window.app) {
      applyV83BootGuard(window.app);
      return;
    }
    if (++tries < 120) {
      if (tries < 6 && typeof requestAnimationFrame === 'function') requestAnimationFrame(boot);
      else setTimeout(boot, 30);
    }
  };
  boot();
}
