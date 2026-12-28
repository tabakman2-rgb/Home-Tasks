// Pulse Duo — SpareEat Radar v1.3.7 Lightweight Boot Pill & Lazy Router
import { getPulseConfig } from '../vouchers/config.js';

const DEFAULT_RADAR_URL = 'https://spareeat-radar.tabakman2.workers.dev';
const ACTIVE_CNT_KEY = 'ra_v85_se_active_cnt';
const RADAR_URL_KEY = 'ra_v85_spareeat_url';
const GREET_TEXT_RE = /(?:בוקר טוב|צהריים טובים|אחר הצהריים|ערב טוב|לילה טוב|שלום|היי)/;

if (!window.__PULSE_SPAREEAT_BOOT__) {
  window.__PULSE_SPAREEAT_BOOT__ = true;

  let activeCount = Math.max(0, Number(localStorage.getItem(ACTIVE_CNT_KEY) || 0) || 0);
  let lastBadgeFetchMs = 0;
  let radarModulePromise = null;
  let pendingDeepLink = null;
  let appHooked = false;

  function escHtml(s = '') {
    return String(s ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function getRadarUrl() {
    const ov = (localStorage.getItem(RADAR_URL_KEY) || '').trim();
    return (ov || DEFAULT_RADAR_URL).replace(/\/+$/, '');
  }

  function cleanupSpareEatOverlays({ leavingTab = true } = {}) {
    if (leavingTab) document.body.classList.remove('se-tab-active');
    document.getElementById('se-active-modal')?.remove();
    document.getElementById('se-photo-lightbox')?.remove();
    if (document.body.dataset.seScrollLocked === '1') {
      const restoreY = Number(document.body.dataset.seScrollY || 0) || 0;
      document.body.style.overflow = '';
      document.body.style.position = '';
      document.body.style.top = '';
      document.body.style.left = '';
      document.body.style.right = '';
      document.body.style.width = '';
      delete document.body.dataset.seScrollLocked;
      delete document.body.dataset.seScrollY;
      if (!leavingTab && restoreY > 0) {
        try { window.scrollTo(0, restoreY); } catch {}
      }
    }
  }

  function injectPillStyle() {
    if (document.getElementById('pd-se-pill-style')) return;
    const s = document.createElement('style');
    s.id = 'pd-se-pill-style';
    s.textContent = `
      .pd-se-greet-flex {
        display: flex !important;
        align-items: center !important;
        justify-content: space-between !important;
        gap: 10px !important;
      }
      #pd-spareeat-pill {
        flex-shrink: 0;
        margin-inline-start: auto;
        display: inline-flex;
        align-items: center;
        gap: 5px;
        height: 30px;
        padding: 0 10px;
        border-radius: 999px;
        border: 1px solid rgba(255, 255, 255, 0.24);
        background: rgba(15, 23, 42, 0.36);
        color: inherit;
        font-family: inherit;
        font-size: 13px;
        font-weight: 800;
        line-height: 1;
        cursor: pointer;
        opacity: 0.88;
        transition: transform 0.12s ease, opacity 0.15s ease, background 0.15s ease;
      }
      html[data-bg="classic"]:not(.dark) #pd-spareeat-pill {
        background: rgba(15, 23, 42, 0.06);
        border-color: rgba(15, 23, 42, 0.12);
        color: #334155;
      }
      #pd-spareeat-pill:active { transform: scale(0.94); opacity: 1; }
      #pd-spareeat-pill.has-active {
        opacity: 1;
        border-color: rgba(251, 191, 36, 0.55);
        background: rgba(245, 158, 11, 0.22);
      }
      #pd-spareeat-pill .pd-se-cnt {
        font-size: 11.5px;
        font-weight: 900;
        min-width: 16px;
        height: 16px;
        padding: 0 4px;
        border-radius: 999px;
        background: #f59e0b;
        color: #ffffff;
        display: inline-flex;
        align-items: center;
        justify-content: center;
      }
    `;
    document.head.appendChild(s);
  }

  function setActiveBadgeCount(n) {
    const clean = Math.max(0, Math.floor(Number(n) || 0));
    activeCount = clean;
    try { localStorage.setItem(ACTIVE_CNT_KEY, String(clean)); } catch {}
    const pill = document.getElementById('pd-spareeat-pill');
    if (pill) {
      pill.classList.toggle('has-active', clean > 0);
      pill.innerHTML = clean > 0
        ? `<span>🥐</span><span class="pd-se-cnt">${clean}</span>`
        : `<span>🥐</span>`;
      pill.setAttribute('aria-label', clean > 0 ? `SpareEat Radar (${clean} מעקבים פעילים)` : 'SpareEat Radar');
    }
  }

  function findGreetingRow() {
    const main = document.getElementById('main-root');
    if (!main) return null;
    if (window.app && window.app.tab && window.app.tab !== 'hub') return null;

    const direct = main.querySelector('.hub-greet, .hub-greeting, .greet-row, .hub-hero-hdr, [class*="greet"]');
    if (direct && !direct.closest('.hub-tile, .hub-card, .tile')) return direct;

    let best = null;
    const candidates = main.querySelectorAll('h1, h2, h3, header, div, p');
    for (const el of candidates) {
      if (el.id === 'pd-spareeat-pill' || el.closest('.hub-tile, .hub-card, .tile, #v79-hub-vouchers-bar')) continue;
      const txt = (el.textContent || '').trim();
      if (txt.length >= 4 && txt.length <= 64 && GREET_TEXT_RE.test(txt)) {
        best = el;
      }
    }
    if (!best) return null;
    const parent = best.parentElement;
    if (parent && parent !== main && parent.children.length <= 2 && (parent.textContent || '').trim().length <= 72) {
      return parent;
    }
    return best;
  }

  function injectGreetingPill() {
    if (window.app?.tab === 'spareeat') return;
    const row = findGreetingRow();
    if (!row) return;
    injectPillStyle();

    if (!row.classList.contains('pd-se-greet-flex')) {
      row.classList.add('pd-se-greet-flex');
    }

    const allPills = Array.from(document.querySelectorAll('#pd-spareeat-pill'));
    let pill = row.querySelector('#pd-spareeat-pill');
    for (const p of allPills) {
      if (p !== pill) p.remove();
    }

    if (!pill) {
      pill = document.createElement('button');
      pill.type = 'button';
      pill.id = 'pd-spareeat-pill';
      pill.title = 'SpareEat Radar';
      row.appendChild(pill);
    }

    if (pill.dataset.seBound !== '1') {
      pill.dataset.seBound = '1';
      pill.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        navigateToSpareEatTab();
      });
    }
    setActiveBadgeCount(activeCount);
  }

  async function loadRadarModule() {
    if (!radarModulePromise) {
      radarModulePromise = import('./ui-radar.js?v=1.3.7').catch((err) => {
        radarModulePromise = null;
        throw err;
      });
    }
    return radarModulePromise;
  }

  async function renderSpareEatRoute(opts = {}) {
    document.body.classList.add('se-tab-active');
    const main = document.getElementById('main-root');
    const alreadyMounted = Boolean(main && document.getElementById('se-radar-root') && main.contains(document.getElementById('se-radar-root')));
    const hasDeepLink = Boolean(opts?.watchId || pendingDeepLink?.watchId);
    if (alreadyMounted && !hasDeepLink && !opts?.forceReload) return;
    if (main && !alreadyMounted) {
      main.innerHTML = `<div style="padding:36px 16px;text-align:center;font-weight:800;opacity:0.75">🥐 טוען SpareEat Radar...</div>`;
    }
    try {
      const mod = await loadRadarModule();
      const merged = { ...(pendingDeepLink || {}), ...opts };
      pendingDeepLink = null;
      await mod.renderSpareEatTab(merged);
    } catch (err) {
      if (main) {
        main.innerHTML = `<div style="padding:24px;text-align:center;font-weight:800;color:#e11d48">⚠️ שגיאה בטעינת SpareEat Radar<div style="font-size:12px;margin-top:6px;opacity:0.8">${escHtml(err?.message || err)}</div></div>`;
      }
    }
  }

  function navigateToSpareEatTab(opts = {}) {
    if (opts && Object.keys(opts).length) pendingDeepLink = opts;
    const app = window.app;
    if (app && typeof app.renderMain === 'function') {
      app.userNavigated = true;
      app.sheet = null;
      app.peekActive = false;
      app.tab = 'spareeat';
      try { app.renderHeader?.(); } catch {}
      try { app.renderMain?.(); } catch {}
      try { app.renderNav?.(); } catch {}
      try { app.renderSheet?.(); } catch {}
      return true;
    }
    renderSpareEatRoute(opts);
    return true;
  }

  async function refreshBadgeSilently(force = false) {
    const now = Date.now();
    if (!force && (now - lastBadgeFetchMs) < 60_000) return;
    const { edgeToken, activeUser } = getPulseConfig();
    if (!edgeToken) return;
    lastBadgeFetchMs = now;
    try {
      const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timer = ctrl ? setTimeout(() => ctrl.abort(), 10_000) : null;
      try {
        const res = await fetch(`${getRadarUrl()}/watches`, {
          headers: { Authorization: `Bearer ${edgeToken}`, 'X-Pulse-User': activeUser },
          cache: 'no-store',
          signal: ctrl?.signal
        });
        if (!res.ok) return;
        const data = await res.json().catch(() => null);
        if (data && data.ok) setActiveBadgeCount(data.activeCount || 0);
      } finally {
        if (timer) clearTimeout(timer);
      }
    } catch {}
  }

  function handleDeepLinkOnce() {
    const params = new URLSearchParams(window.location.search);
    if (params.get('tab') !== 'spareeat') return;
    const watchId = params.get('watchId') || '';
    params.delete('tab');
    params.delete('watchId');
    const qs = params.toString();
    window.history.replaceState({}, '', `${window.location.pathname}${qs ? `?${qs}` : ''}${window.location.hash}`);
    navigateToSpareEatTab({ watchId });
  }

  function tryHookApp(attempt = 0) {
    if (appHooked) return;
    const app = window.app;
    if (!app) {
      if (attempt < 50) setTimeout(() => tryHookApp(attempt + 1), 100);
      else handleDeepLinkOnce();
      return;
    }
    appHooked = true;
    const Proto = Object.getPrototypeOf(app);

    if (typeof Proto.renderMain === 'function' && !Proto._seMainWrapped) {
      Proto._seMainWrapped = true;
      const origMain = Proto.renderMain;
      Proto.renderMain = function (...args) {
        if (this.tab === 'spareeat') {
          this._v70LastTab = 'spareeat';
          this._v70LastShopMode = false;
          renderSpareEatRoute();
          return;
        }
        cleanupSpareEatOverlays();
        const out = origMain.apply(this, args);
        injectGreetingPill();
        return out;
      };
    }

    if (typeof Proto.renderMainPreservingFocus === 'function' && !Proto._seMorphWrapped) {
      Proto._seMorphWrapped = true;
      const origMorph = Proto.renderMainPreservingFocus;
      Proto.renderMainPreservingFocus = function (...args) {
        if (this.tab === 'spareeat') return;
        if (document.body.classList.contains('se-tab-active')) cleanupSpareEatOverlays();
        const out = origMorph.apply(this, args);
        injectGreetingPill();
        return out;
      };
    }

    injectGreetingPill();
    handleDeepLinkOnce();
  }

  function bindLifecycle() {
    document.addEventListener('click', (e) => {
      const btn = e.target?.closest?.('#pd-spareeat-pill');
      if (!btn || btn.dataset.seBound === '1') return;
      e.preventDefault();
      e.stopPropagation();
      navigateToSpareEatTab();
    }, true);

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('message', (ev) => {
        const msg = ev?.data;
        if (msg?.type === 'PULSE_SPAREEAT_NAVIGATE') {
          navigateToSpareEatTab({ watchId: msg.data?.watchId || '' });
        }
      });
    }

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') refreshBadgeSilently(false);
    });

    const mainEl = document.getElementById('main-root');
    if (mainEl && typeof MutationObserver !== 'undefined') {
      let t = null;
      const obs = new MutationObserver(() => {
        if (t || window.app?.tab === 'spareeat') return;
        t = setTimeout(() => { t = null; injectGreetingPill(); }, 80);
      });
      obs.observe(mainEl, { childList: true, subtree: false });
    }
  }

  window.PulseSpareEat = {
    open: navigateToSpareEatTab,
    setActiveBadgeCount,
    refreshBadgeSilently,
    cleanupOverlays: cleanupSpareEatOverlays
  };

  function boot() {
    bindLifecycle();
    tryHookApp(0);
    setTimeout(() => refreshBadgeSilently(true), 2400);
    import('../itinerary/boot-tile.js').catch(() => {});
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true });
  else boot();
}
